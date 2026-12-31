// Netlify Function (Functions 2.0): Stripe Checkout, status, and Billing Portal.
// netlify.toml routes /api/stripe/<action> here as /.netlify/functions/stripe?action=<action>.
// Set STRIPE_SECRET_KEY and STRIPE_PRICE_ID in the Netlify site environment.
// The secret key stays on the server; the browser only receives Stripe's hosted URL and status fields.

const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY
const STRIPE_PRICE_ID = process.env.STRIPE_PRICE_ID
const ACTIONS = new Set(['checkout', 'session', 'status', 'portal'])
const MAX_BODY_BYTES = 4096
const RATE_LIMIT_MAX = Math.max(1, Number(process.env.STRIPE_RATE_LIMIT_PER_MIN) || 30)
const RATE_LIMIT_WINDOW_MS = 60_000
const STRIPE_TIMEOUT_MS = 15_000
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

async function handleCheckout(req) {
  const origin = req.headers.get('origin')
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
    return json(req, 502, { error: 'Could not start checkout. Try again later.' })
  }
  return json(req, 200, { url: result.data.url })
}

async function handleSession(req, body) {
  const sessionId = body.sessionId
  if (typeof sessionId !== 'string' || !/^cs_(test|live)_[A-Za-z0-9_]{10,200}$/.test(sessionId)) {
    return json(req, 400, { error: 'Invalid checkout session.' })
  }
  const result = await stripeRequest(`/v1/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=subscription`)
  if (result.status === 404) return json(req, 404, { error: 'Checkout session not found.' })
  if (!result.ok) throw new Error('Stripe session lookup failed (' + result.status + ')')
  const session = result.data
  if (
    session?.mode !== 'subscription' ||
    session?.status !== 'complete' ||
    (session?.payment_status !== 'paid' && session?.payment_status !== 'no_payment_required')
  ) {
    return json(req, 200, publicSubscription({ status: 'incomplete' }))
  }
  const sub = typeof session.subscription === 'string'
    ? await getStripeSubscription(session.subscription)
    : session.subscription
  if (!sub || !subscriptionPriceMatches(sub)) {
    return json(req, 404, { error: 'Subscription not found.' })
  }
  return json(req, 200, publicSubscription(sub))
}

async function handleStatus(req, body) {
  const subscriptionId = body.subscriptionId
  if (typeof subscriptionId !== 'string' || !/^sub_[A-Za-z0-9]{5,200}$/.test(subscriptionId)) {
    return json(req, 400, { error: 'Invalid subscription.' })
  }
  const sub = await getStripeSubscription(subscriptionId)
  if (!sub || !subscriptionPriceMatches(sub)) {
    return json(req, 200, publicSubscription({ status: 'not_found' }, subscriptionId))
  }
  return json(req, 200, publicSubscription(sub))
}

async function handlePortal(req, body) {
  const customerId = body.customerId
  if (typeof customerId !== 'string' || !/^cus_[A-Za-z0-9]{5,200}$/.test(customerId)) {
    return json(req, 400, { error: 'Invalid customer.' })
  }
  const list = await stripeRequest('/v1/subscriptions?' + new URLSearchParams({
    customer: customerId,
    price: STRIPE_PRICE_ID,
    status: 'all',
    limit: '1',
  }))
  if (!list.ok) {
    if (list.data?.error?.code === 'resource_missing') {
      return json(req, 404, { error: 'No subscription found for this account.' })
    }
    throw new Error('Stripe subscription list failed (' + list.status + ')')
  }
  if (!Array.isArray(list.data?.data) || list.data.data.length === 0) {
    return json(req, 404, { error: 'No subscription found for this account.' })
  }
  const result = await stripeRequest('/v1/billing_portal/sessions', {
    method: 'POST',
    params: {
      customer: customerId,
      return_url: `${req.headers.get('origin')}/?portal=return`,
    },
  })
  if (!result.ok || !result.data?.url) {
    console.error('Stripe portal error:', result.status, result.data?.error?.message || 'no url')
    return json(req, 502, { error: 'Could not open the billing portal. Try again later.' })
  }
  return json(req, 200, { url: result.data.url })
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
  if (!STRIPE_SECRET_KEY || !STRIPE_PRICE_ID) {
    return json(req, 500, { error: 'Stripe is not configured on the server.' })
  }

  const url = new URL(req.url)
  let action = url.searchParams.get('action')
  if (!action) {
    const match = url.pathname.match(/\/(checkout|session|status|portal)\/?$/)
    if (match) action = match[1]
  }
  if (!ACTIONS.has(action)) {
    return json(req, 404, { error: 'Not found.' })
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
  let body = {}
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

  try {
    if (action === 'checkout') return await handleCheckout(req)
    if (action === 'session') return await handleSession(req, body)
    if (action === 'status') return await handleStatus(req, body)
    return await handlePortal(req, body)
  } catch (err) {
    console.error('Stripe error:', err.message)
    return json(req, 502, { error: 'Payment service unavailable. Try again later.' })
  }
}
