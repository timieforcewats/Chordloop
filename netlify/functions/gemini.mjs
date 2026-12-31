// Netlify Function (Functions 2.0): POST /api/gemini
// netlify.toml routes /api/gemini here. Set GEMINI_API_KEY in the Netlify site environment.
// The local dev server (server/index.mjs) applies the same checks.

const GEMINI_KEY = process.env.GEMINI_API_KEY
const GEMINI_MODEL = 'gemini-3-flash-preview'

const MAX_BODY_BYTES = 18 * 1024 * 1024 // 12 MB audio is about 16 MB as base64.
const MAX_TEXT_CHARS = 4000
const MAX_PARTS = 2
const MAX_AUDIO_BYTES = 12 * 1024 * 1024
const UPSTREAM_TIMEOUT_MS = 60_000
const RATE_LIMIT_MAX = Math.max(1, Number(process.env.GEMINI_RATE_LIMIT_PER_MIN) || 20)
const RATE_LIMIT_WINDOW_MS = 60_000
const AUDIO_MIME_TYPES = new Set([
  'audio/aac', 'audio/flac', 'audio/m4a', 'audio/mp3', 'audio/mp4', 'audio/mpeg',
  'audio/ogg', 'audio/wav', 'audio/wave', 'audio/webm', 'audio/x-flac', 'audio/x-m4a',
  'audio/x-wav', 'video/mp4',
])
const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
)

// Best-effort counter for one warm function instance. Serverless instances do not share memory.
const rateBuckets = new Map()

function requestHosts(req) {
  const hosts = [
    req.headers.get('host'),
    ...(req.headers.get('x-forwarded-host') || '').split(','),
    new URL(req.url).host,
  ]
  return hosts.map((h) => h && h.trim()).filter(Boolean)
}

function isOriginAllowed(req) {
  const origin = req.headers.get('origin')
  if (!origin) return false
  if (ALLOWED_ORIGINS.has(origin)) return true
  try {
    const url = new URL(origin)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
    return requestHosts(req).includes(url.host)
  } catch {
    return false
  }
}

function json(req, status, body, extraHeaders = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  })
  if (isOriginAllowed(req)) {
    headers.set('Access-Control-Allow-Origin', req.headers.get('origin'))
    headers.append('Vary', 'Origin')
  }
  return new Response(JSON.stringify(body), { status, headers })
}

function checkRateLimit(req) {
  const ip =
    req.headers.get('x-nf-client-connection-ip') ||
    (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'unknown'
  const now = Date.now()
  let entry = rateBuckets.get(ip)
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS }
    rateBuckets.set(ip, entry)
  }
  entry.count += 1
  if (rateBuckets.size > 5000) {
    for (const [key, value] of rateBuckets) {
      if (now >= value.resetAt) rateBuckets.delete(key)
    }
  }
  return {
    allowed: entry.count <= RATE_LIMIT_MAX,
    retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
  }
}

async function readBody(req, limit) {
  if (!req.body) return ''
  const declared = Number(req.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > limit) {
    throw Object.assign(new Error('Request body is too large.'), { status: 413 })
  }
  const reader = req.body.getReader()
  const chunks = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      size += value.byteLength
      if (size > limit) {
        await reader.cancel().catch(() => {})
        throw Object.assign(new Error('Request body is too large.'), { status: 413 })
      }
      chunks.push(value)
    }
  } finally {
    try {
      reader.releaseLock()
    } catch {
      // The stream is already closed.
    }
  }
  return Buffer.concat(chunks).toString('utf8')
}

// Accept only the two part shapes the app sends: plain text and one audio clip.
function validateParts(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Body must be a JSON object.' }
  }
  const parts = body.parts
  if (!Array.isArray(parts) || parts.length < 1 || parts.length > MAX_PARTS) {
    return { error: 'parts must be an array with 1 or 2 items.' }
  }
  const clean = []
  let audioBytes = 0
  for (const part of parts) {
    if (!part || typeof part !== 'object' || Array.isArray(part)) {
      return { error: 'Invalid part.' }
    }
    const keys = Object.keys(part)
    if (keys.length === 1 && keys[0] === 'text') {
      if (typeof part.text !== 'string' || part.text.length < 1 || part.text.length > MAX_TEXT_CHARS) {
        return { error: 'Text part is invalid or too long.' }
      }
      clean.push({ text: part.text })
    } else if (keys.length === 1 && keys[0] === 'inline_data') {
      const data = part.inline_data
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return { error: 'Invalid audio part.' }
      }
      if (Object.keys(data).some((k) => k !== 'mime_type' && k !== 'data')) {
        return { error: 'Invalid audio part.' }
      }
      if (typeof data.mime_type !== 'string' || !AUDIO_MIME_TYPES.has(data.mime_type.toLowerCase())) {
        return { error: 'Unsupported audio type.' }
      }
      if (
        typeof data.data !== 'string' ||
        data.data.length === 0 ||
        data.data.length % 4 !== 0 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(data.data)
      ) {
        return { error: 'Invalid audio data.' }
      }
      const padding = data.data.endsWith('==') ? 2 : data.data.endsWith('=') ? 1 : 0
      audioBytes += (data.data.length * 3) / 4 - padding
      if (audioBytes > MAX_AUDIO_BYTES) {
        return { error: 'Audio is too large.' }
      }
      clean.push({ inline_data: { mime_type: data.mime_type, data: data.data } })
    } else {
      return { error: 'Unsupported part.' }
    }
  }
  return { parts: clean }
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    if (!isOriginAllowed(req)) return new Response(null, { status: 403 })
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': req.headers.get('origin'),
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '600',
        Vary: 'Origin',
      },
    })
  }

  if (req.method !== 'POST') {
    return json(req, 405, { error: 'Method not allowed.' }, { Allow: 'POST, OPTIONS' })
  }
  if (!isOriginAllowed(req)) {
    return json(req, 403, { error: 'Origin not allowed.' })
  }
  const limit = checkRateLimit(req)
  if (!limit.allowed) {
    return json(req, 429, { error: 'Too many requests. Try again later.' }, {
      'Retry-After': String(limit.retryAfter),
    })
  }
  if (!GEMINI_KEY) {
    return json(req, 500, { error: 'GEMINI_API_KEY not configured on the server.' })
  }

  let raw
  try {
    raw = await readBody(req, MAX_BODY_BYTES)
  } catch (err) {
    if (err.status === 413) {
      return json(req, 413, { error: 'Request body is too large.' })
    }
    return json(req, 400, { error: 'Could not read request body.' })
  }

  let body
  try {
    body = JSON.parse(raw)
  } catch {
    return json(req, 400, { error: 'Invalid JSON body.' })
  }
  const checked = validateParts(body)
  if (checked.error) {
    return json(req, 400, { error: checked.error })
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS)
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': GEMINI_KEY,
      },
      body: JSON.stringify({
        contents: [{ parts: checked.parts }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
      signal: controller.signal,
    })
    const data = await res.json().catch(() => null)
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text
    if (!text) {
      console.error('Gemini returned no text (status ' + res.status + ')')
      return json(req, 502, { error: 'Gemini returned no usable response.' })
    }
    return json(req, 200, { text })
  } catch (err) {
    console.error('Gemini upstream error:', err.message)
    return json(req, 502, { error: 'Upstream request failed.' })
  } finally {
    clearTimeout(timer)
  }
}
