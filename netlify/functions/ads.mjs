// Netlify Function (Functions 2.0): ads feed, tracking, admin sign-in, and the admin ad manager.
// Ads and placements are stored in Netlify Blobs, so every user sees the same ads.
// netlify.toml routes /api/ads, /api/ads/track, /api/admin/login and /api/admin/ads here.
// Set ADMIN_PASSWORD and ADMIN_SESSION_SECRET in the Netlify site environment.

import { getStore } from '@netlify/blobs'
import {
  handleAdmin,
  handleLogin,
  handlePublicList,
  handleTrack,
  normalizeAd,
} from '../../shared/ads-core.mjs'

const MAX_BODY_BYTES = 4096
const RATE_WINDOW_MS = 60_000
const RATE_LIMITS = { list: 120, track: 240, login: 10, admin: 120 }
const STORE_NAME = 'chordloom'
const ADS_KEY = 'ads'
const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
)
const ADMIN_ENV = {
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET,
}

// Best-effort counter for one warm function instance. Serverless instances do not share memory.
const rateBuckets = new Map()
let chain = Promise.resolve()

const store = {
  async load() {
    const data = await getStore(STORE_NAME).get(ADS_KEY, { type: 'json' })
    return Array.isArray(data) ? data.map(normalizeAd).filter(Boolean) : []
  },
  async save(ads) {
    await getStore(STORE_NAME).setJSON(ADS_KEY, ads)
  },
  exclusive(fn) {
    const next = chain.then(fn, fn)
    chain = next.then(() => {}, () => {})
    return next
  },
}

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

function checkRateLimit(req, action) {
  const ip =
    req.headers.get('x-nf-client-connection-ip') ||
    (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'unknown'
  const key = `${action}:${ip}`
  const max = RATE_LIMITS[action] || 60
  const now = Date.now()
  let entry = rateBuckets.get(key)
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + RATE_WINDOW_MS }
    rateBuckets.set(key, entry)
  }
  entry.count += 1
  if (rateBuckets.size > 5000) {
    for (const [k, value] of rateBuckets) {
      if (now >= value.resetAt) rateBuckets.delete(k)
    }
  }
  return {
    allowed: entry.count <= max,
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

function bearerToken(req) {
  const header = req.headers.get('authorization') || ''
  return header.startsWith('Bearer ') ? header.slice(7) : ''
}

function resolveAction(url) {
  const fromQuery = url.searchParams.get('action')
  if (fromQuery) return fromQuery
  const map = {
    '/api/ads': 'list',
    '/api/ads/track': 'track',
    '/api/admin/login': 'login',
    '/api/admin/ads': 'admin',
  }
  return map[url.pathname.replace(/\/+$/, '')] || null
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    if (!isOriginAllowed(req)) return new Response(null, { status: 403 })
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': req.headers.get('origin'),
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Max-Age': '600',
        Vary: 'Origin',
      },
    })
  }

  const url = new URL(req.url)
  const action = resolveAction(url)
  if (!action || !Object.prototype.hasOwnProperty.call(RATE_LIMITS, action)) {
    return json(req, 404, { error: 'Not found.' })
  }

  const method = req.method
  const allowed =
    action === 'admin' ? ['GET', 'POST', 'PATCH', 'DELETE'] :
    action === 'list' ? ['GET'] : ['POST']
  if (!allowed.includes(method)) {
    return json(req, 405, { error: 'Method not allowed.' }, { Allow: allowed.join(', ') + ', OPTIONS' })
  }
  if (method !== 'GET' && !isOriginAllowed(req)) {
    return json(req, 403, { error: 'Origin not allowed.' })
  }
  const limit = checkRateLimit(req, action)
  if (!limit.allowed) {
    return json(req, 429, { error: 'Too many requests. Try again later.' }, {
      'Retry-After': String(limit.retryAfter),
    })
  }

  let body = {}
  if (method !== 'GET') {
    let raw
    try {
      raw = await readBody(req, MAX_BODY_BYTES)
    } catch (err) {
      if (err.status === 413) return json(req, 413, { error: 'Request body is too large.' })
      return json(req, 400, { error: 'Could not read request body.' })
    }
    if (raw.trim()) {
      try {
        body = JSON.parse(raw)
      } catch {
        return json(req, 400, { error: 'Invalid JSON body.' })
      }
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return json(req, 400, { error: 'Body must be a JSON object.' })
    }
  }

  try {
    let result
    if (action === 'list') result = await handlePublicList(store)
    else if (action === 'track') result = await handleTrack(store, body)
    else if (action === 'login') result = handleLogin(body, ADMIN_ENV)
    else result = await handleAdmin({ method, body, token: bearerToken(req), env: ADMIN_ENV, store })
    return json(req, result.status, result.body, result.headers || {})
  } catch (err) {
    console.error('Ads error:', err.message)
    return json(req, 502, { error: 'Ads service unavailable. Try again later.' })
  }
}
