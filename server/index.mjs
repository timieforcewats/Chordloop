import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import path from 'node:path'
import { handleAdmin, handleLogin, handlePublicList, handleTrack } from '../shared/ads-core.mjs'
import { createFileAdStore } from './ads-store.mjs'

const PORT = Number(process.env.PORT) || 8787
const HOST = process.env.HOST || '127.0.0.1'
const GEMINI_KEY = process.env.GEMINI_API_KEY
const GEMINI_MODEL = 'gemini-3-flash-preview'

const DIST_DIR = path.resolve(process.cwd(), 'dist')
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
  (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',').map((s) => s.trim()).filter(Boolean),
)
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY
const STRIPE_PRICE_ID = process.env.STRIPE_PRICE_ID
const STRIPE_PATHS = new Set(['/api/stripe/checkout', '/api/stripe/session', '/api/stripe/status', '/api/stripe/portal'])
const STRIPE_BODY_LIMIT = 4096
const STRIPE_RATE_LIMIT_MAX = Math.max(1, Number(process.env.STRIPE_RATE_LIMIT_PER_MIN) || 30)
const STRIPE_TIMEOUT_MS = 15_000
const ADMIN_ENV = {
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET,
}
const ADS_PATHS = new Set(['/api/ads', '/api/ads/track', '/api/admin/login', '/api/admin/ads'])
const adsStore = createFileAdStore(path.resolve(process.cwd(), '.data', 'ads.json'))
const adsRateBuckets = new Map()
const BODY_TOO_LARGE = { error: 'Request body is too large.' }

// Per-IP fixed window counters (Gemini and Stripe each have their own).
const rateBuckets = new Map()
const stripeRateBuckets = new Map()

function isOriginAllowed(req) {
  const origin = req.headers.origin
  if (!origin) return false
  if (ALLOWED_ORIGINS.has(origin)) return true
  try {
    const url = new URL(origin)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
    return url.host === req.headers.host
  } catch {
    return false
  }
}

function responseHeaders(req, extra = {}) {
  const headers = { 'Cache-Control': 'no-store', ...extra }
  if (isOriginAllowed(req)) {
    headers['Access-Control-Allow-Origin'] = req.headers.origin
    headers['Vary'] = 'Origin'
  }
  return headers
}

function sendJson(req, res, status, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(status, responseHeaders(req, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  }))
  res.end(body)
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let done = false
    req.on('data', (chunk) => {
      if (done) return
      size += chunk.length
      if (size > limit) {
        done = true
        reject(Object.assign(new Error('Request body is too large.'), { status: 413 }))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (done) return
      done = true
      resolve(Buffer.concat(chunks).toString('utf8'))
    })
    req.on('error', (err) => {
      if (done) return
      done = true
      reject(err)
    })
  })
}

function checkRateLimit(req, buckets = rateBuckets, max = RATE_LIMIT_MAX) {
  const ip = req.socket.remoteAddress || 'unknown'
  const now = Date.now()
  let entry = buckets.get(ip)
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS }
    buckets.set(ip, entry)
  }
  entry.count += 1
  if (buckets.size > 5000) {
    for (const [key, value] of buckets) {
      if (now >= value.resetAt) buckets.delete(key)
    }
  }
  return {
    allowed: entry.count <= max,
    retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
  }
}

function bearerToken(header) {
  return typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : ''
}

function methodNotAllowed(req, res, allow) {
  res.setHeader('Allow', allow + ', OPTIONS')
  return sendJson(req, res, 405, { error: 'Method not allowed.' })
}

function adsRateBucket(pathname) {
  if (!adsRateBuckets.has(pathname)) adsRateBuckets.set(pathname, new Map())
  return adsRateBuckets.get(pathname)
}

// ---------- Stripe: Checkout, status, and Billing Portal ----------
// The secret key and price ID come from the server environment and never reach the browser.

async function stripeRequest(path, { method = 'GET', params } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), STRIPE_TIMEOUT_MS)
  try {
    const res = await fetch('https://api.stripe.com' + path, {
      method,
      headers: {
        Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
        ...(params ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      body: params ? new URLSearchParams(params).toString() : undefined,
      signal: controller.signal,
    })
    const data = await res.json().catch(() => null)
    return { ok: res.ok, status: res.status, data }
  } finally {
    clearTimeout(timer)
  }
}

function subscriptionPriceMatches(sub) {
  return Boolean(sub?.items?.data?.some((item) => item?.price?.id === STRIPE_PRICE_ID))
}

function publicSubscription(sub, fallbackId) {
  const rawEnd = typeof sub.current_period_end === 'number'
    ? sub.current_period_end
    : sub?.items?.data?.[0]?.current_period_end
  const status = typeof sub.status === 'string' ? sub.status : 'unknown'
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id || null
  return {
    active: status === 'active' || status === 'trialing',
    status,
    customerId,
    subscriptionId: typeof sub.id === 'string' ? sub.id : fallbackId,
    currentPeriodEnd: typeof rawEnd === 'number' ? rawEnd * 1000 : null,
    // Newer Stripe API versions set cancel_at when a plan will end at the period end.
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end) ||
      (typeof sub.cancel_at === 'number' && sub.cancel_at > 0 && status !== 'canceled'),
  }
}

async function getStripeSubscription(id) {
  const result = await stripeRequest(`/v1/subscriptions/${encodeURIComponent(id)}`)
  if (result.status === 404) return null
  if (!result.ok) throw new Error('Stripe subscription lookup failed (' + result.status + ')')
  return result.data
}

async function handleStripeCheckout(req, res) {
  const origin = req.headers.origin
  const result = await stripeRequest('/v1/checkout/sessions', {
    method: 'POST',
    params: {
      mode: 'subscription',
      'adaptive_pricing[enabled]': 'false',
      'line_items[0][price]': STRIPE_PRICE_ID,
      'line_items[0][quantity]': '1',
      success_url: `${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?checkout=cancel`,
      'metadata[app]': 'chordloom',
      'metadata[plan]': 'adfree',
      'subscription_data[metadata][app]': 'chordloom',
      'subscription_data[metadata][plan]': 'adfree',
    },
  })
  if (!result.ok || !result.data?.url) {
    console.error('Stripe checkout error:', result.status, result.data?.error?.message || 'no url')
    return sendJson(req, res, 502, { error: 'Could not start checkout. Try again later.' })
  }
  return sendJson(req, res, 200, { url: result.data.url })
}

async function handleStripeSession(req, res, body) {
  const sessionId = body.sessionId
  if (typeof sessionId !== 'string' || !/^cs_(test|live)_[A-Za-z0-9_]{10,200}$/.test(sessionId)) {
    return sendJson(req, res, 400, { error: 'Invalid checkout session.' })
  }
  const result = await stripeRequest(`/v1/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=subscription`)
  if (result.status === 404) return sendJson(req, res, 404, { error: 'Checkout session not found.' })
  if (!result.ok) throw new Error('Stripe session lookup failed (' + result.status + ')')
  const session = result.data
  if (
    session?.mode !== 'subscription' ||
    session?.status !== 'complete' ||
    (session?.payment_status !== 'paid' && session?.payment_status !== 'no_payment_required')
  ) {
    return sendJson(req, res, 200, publicSubscription({ status: 'incomplete' }))
  }
  const sub = typeof session.subscription === 'string'
    ? await getStripeSubscription(session.subscription)
    : session.subscription
  if (!sub || !subscriptionPriceMatches(sub)) {
    return sendJson(req, res, 404, { error: 'Subscription not found.' })
  }
  return sendJson(req, res, 200, publicSubscription(sub))
}

async function handleStripeStatus(req, res, body) {
  const subscriptionId = body.subscriptionId
  if (typeof subscriptionId !== 'string' || !/^sub_[A-Za-z0-9]{5,200}$/.test(subscriptionId)) {
    return sendJson(req, res, 400, { error: 'Invalid subscription.' })
  }
  const sub = await getStripeSubscription(subscriptionId)
  if (!sub || !subscriptionPriceMatches(sub)) {
    return sendJson(req, res, 200, publicSubscription({ status: 'not_found' }, subscriptionId))
  }
  return sendJson(req, res, 200, publicSubscription(sub))
}

async function handleStripePortal(req, res, body) {
  const customerId = body.customerId
  if (typeof customerId !== 'string' || !/^cus_[A-Za-z0-9]{5,200}$/.test(customerId)) {
    return sendJson(req, res, 400, { error: 'Invalid customer.' })
  }
  const list = await stripeRequest('/v1/subscriptions?' + new URLSearchParams({
    customer: customerId,
    price: STRIPE_PRICE_ID,
    status: 'all',
    limit: '1',
  }))
  if (!list.ok) {
    if (list.data?.error?.code === 'resource_missing') {
      return sendJson(req, res, 404, { error: 'No subscription found for this account.' })
    }
    throw new Error('Stripe subscription list failed (' + list.status + ')')
  }
  if (!Array.isArray(list.data?.data) || list.data.data.length === 0) {
    return sendJson(req, res, 404, { error: 'No subscription found for this account.' })
  }
  const result = await stripeRequest('/v1/billing_portal/sessions', {
    method: 'POST',
    params: {
      customer: customerId,
      return_url: `${req.headers.origin}/?portal=return`,
    },
  })
  if (!result.ok || !result.data?.url) {
    console.error('Stripe portal error:', result.status, result.data?.error?.message || 'no url')
    return sendJson(req, res, 502, { error: 'Could not open the billing portal. Try again later.' })
  }
  return sendJson(req, res, 200, { url: result.data.url })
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

function resolveStaticFile(rawUrl) {
  if (!rawUrl) return null
  let pathname
  try {
    pathname = decodeURIComponent(new URL(rawUrl, 'http://localhost').pathname)
  } catch {
    return null
  }
  if (pathname === '/') pathname = '/index.html'
  if (pathname.includes('\0')) return null
  const relative = pathname.replace(/^\/+/, '')
  if (!relative) return null
  const candidate = path.resolve(DIST_DIR, relative)
  try {
    const realDist = fs.realpathSync(DIST_DIR)
    const realFile = fs.realpathSync(candidate)
    const rel = path.relative(realDist, realFile)
    if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
      return null
    }
    if (!fs.statSync(realFile).isFile()) return null
    return realFile
  } catch {
    return null
  }
}

const server = http.createServer(async (req, res) => {
  let pathname = null
  try {
    pathname = new URL(req.url, 'http://localhost').pathname
  } catch {
    pathname = null
  }

  if (req.method === 'OPTIONS') {
    if ((pathname === '/api/gemini' || STRIPE_PATHS.has(pathname) || ADS_PATHS.has(pathname)) && isOriginAllowed(req)) {
      res.writeHead(204, responseHeaders(req, {
        'Access-Control-Allow-Methods': ADS_PATHS.has(pathname) ? 'GET, POST, PATCH, DELETE, OPTIONS' : 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Max-Age': '600',
      }))
      return res.end()
    }
    res.writeHead(403)
    return res.end()
  }

  if (STRIPE_PATHS.has(pathname) && req.method === 'POST') {
    if (!isOriginAllowed(req)) {
      return sendJson(req, res, 403, { error: 'Origin not allowed.' })
    }
    const limit = checkRateLimit(req, stripeRateBuckets, STRIPE_RATE_LIMIT_MAX)
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfter))
      return sendJson(req, res, 429, { error: 'Too many requests. Try again later.' })
    }
    if (!STRIPE_SECRET_KEY || !STRIPE_PRICE_ID) {
      return sendJson(req, res, 500, { error: 'Stripe is not configured on the server.' })
    }
    let raw
    try {
      raw = await readBody(req, STRIPE_BODY_LIMIT)
    } catch (err) {
      if (err.status === 413) {
        req.resume()
        res.setHeader('Connection', 'close')
        return sendJson(req, res, 413, { error: 'Request body is too large.' })
      }
      return sendJson(req, res, 400, { error: 'Could not read request body.' })
    }
    let body = {}
    if (raw.trim()) {
      try {
        body = JSON.parse(raw)
      } catch {
        return sendJson(req, res, 400, { error: 'Invalid JSON body.' })
      }
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendJson(req, res, 400, { error: 'Body must be a JSON object.' })
    }
    try {
      if (pathname === '/api/stripe/checkout') return await handleStripeCheckout(req, res)
      if (pathname === '/api/stripe/session') return await handleStripeSession(req, res, body)
      if (pathname === '/api/stripe/status') return await handleStripeStatus(req, res, body)
      return await handleStripePortal(req, res, body)
    } catch (err) {
      console.error('Stripe error:', err.message)
      return sendJson(req, res, 502, { error: 'Payment service unavailable. Try again later.' })
    }
  }
  if (STRIPE_PATHS.has(pathname)) {
    res.setHeader('Allow', 'POST, OPTIONS')
    return sendJson(req, res, 405, { error: 'Method not allowed.' })
  }

  // ---------- Ads: public feed, tracking, admin sign-in, admin ad manager ----------
  // Ads and placements live on the server, so every user sees the same ads.
  if (ADS_PATHS.has(pathname)) {
    const method = req.method
    const allow =
      pathname === '/api/admin/ads' ? 'GET, POST, PATCH, DELETE' :
      pathname === '/api/ads' ? 'GET' : 'POST'
    if (!allow.split(', ').includes(method)) {
      return methodNotAllowed(req, res, allow)
    }
    if (method !== 'GET' && !isOriginAllowed(req)) {
      return sendJson(req, res, 403, { error: 'Origin not allowed.' })
    }
    const max = pathname === '/api/admin/login' ? 10 : pathname === '/api/ads/track' ? 240 : 120
    const limit = checkRateLimit(req, adsRateBucket(pathname), max)
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfter))
      return sendJson(req, res, 429, { error: 'Too many requests. Try again later.' })
    }

    let body = {}
    if (method !== 'GET') {
      let raw
      try {
        raw = await readBody(req, STRIPE_BODY_LIMIT)
      } catch (err) {
        if (err.status === 413) {
          req.resume()
          res.setHeader('Connection', 'close')
          return sendJson(req, res, 413, BODY_TOO_LARGE)
        }
        return sendJson(req, res, 400, { error: 'Could not read request body.' })
      }
      if (raw.trim()) {
        try {
          body = JSON.parse(raw)
        } catch {
          return sendJson(req, res, 400, { error: 'Invalid JSON body.' })
        }
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return sendJson(req, res, 400, { error: 'Body must be a JSON object.' })
      }
    }

    try {
      let result
      if (pathname === '/api/ads') {
        result = await handlePublicList(adsStore)
      } else if (pathname === '/api/ads/track') {
        result = await handleTrack(adsStore, body)
      } else if (pathname === '/api/admin/login') {
        result = handleLogin(body, ADMIN_ENV)
      } else {
        result = await handleAdmin({
          method,
          body,
          token: bearerToken(req.headers.authorization),
          env: ADMIN_ENV,
          store: adsStore,
        })
      }
      return sendJson(req, res, result.status, result.body)
    } catch (err) {
      console.error('Ads error:', err.message)
      return sendJson(req, res, 502, { error: 'Ads service unavailable. Try again later.' })
    }
  }

  if (pathname === '/api/gemini' && req.method === 'POST') {
    if (!isOriginAllowed(req)) {
      return sendJson(req, res, 403, { error: 'Origin not allowed.' })
    }
    const limit = checkRateLimit(req)
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfter))
      return sendJson(req, res, 429, { error: 'Too many requests. Try again later.' })
    }
    if (!GEMINI_KEY) {
      return sendJson(req, res, 500, { error: 'GEMINI_API_KEY not configured on the server.' })
    }
    let raw
    try {
      raw = await readBody(req, MAX_BODY_BYTES)
    } catch (err) {
      if (err.status === 413) {
        req.resume()
        res.setHeader('Connection', 'close')
        return sendJson(req, res, 413, { error: 'Request body is too large.' })
      }
      return sendJson(req, res, 400, { error: 'Could not read request body.' })
    }

    let body
    try {
      body = JSON.parse(raw)
    } catch {
      return sendJson(req, res, 400, { error: 'Invalid JSON body.' })
    }
    const checked = validateParts(body)
    if (checked.error) {
      return sendJson(req, res, 400, { error: checked.error })
    }

    let finished = false
    const reply = (status, obj) => {
      if (finished) return
      finished = true
      sendJson(req, res, status, obj)
    }

    const upstream = https.request({
      hostname: 'generativelanguage.googleapis.com',
      path: `/v1beta/models/${GEMINI_MODEL}:generateContent`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': GEMINI_KEY,
      },
    }, (up) => {
      let data = ''
      up.setEncoding('utf8')
      up.on('data', (chunk) => { data += chunk })
      up.on('error', (err) => {
        console.error('Gemini response error:', err.message)
        reply(502, { error: 'Upstream request failed.' })
      })
      up.on('end', () => {
        let parsed
        try {
          parsed = JSON.parse(data)
        } catch {
          parsed = null
        }
        const text = parsed?.candidates?.[0]?.content?.parts?.[0]?.text
        if (!text) {
          console.error('Gemini returned no text (status ' + up.statusCode + ')')
          return reply(502, { error: 'Gemini returned no usable response.' })
        }
        reply(200, { text })
      })
    })

    upstream.setTimeout(UPSTREAM_TIMEOUT_MS, () => {
      upstream.destroy(new Error('Gemini request timed out'))
    })
    upstream.on('error', (err) => {
      console.error('Gemini upstream error:', err.message)
      reply(502, { error: 'Upstream request failed.' })
    })
    upstream.end(JSON.stringify({
      contents: [{ parts: checked.parts }],
      generationConfig: { responseMimeType: 'application/json' },
    }))
    return
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(req, res, 404, { error: 'Not found' })
  }

  // Serve built frontend if present (production).
  const filePath = resolveStaticFile(req.url)
  if (!filePath) {
    return sendJson(req, res, 404, { error: 'Not found' })
  }
  const ext = path.extname(filePath)
  const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }
  res.writeHead(200, {
    'Content-Type': types[ext] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
  })
  if (req.method === 'HEAD') return res.end()
  fs.createReadStream(filePath).on('error', () => res.destroy()).pipe(res)
})

server.listen(PORT, HOST, () => {
  console.log(`Chordloom server listening on http://${HOST}:${PORT}`)
})
