// Shared server-side rules for ads and the admin sign-in.
// Used by the local server (server/index.mjs) and the Netlify function (netlify/functions/ads.mjs).

import crypto from 'node:crypto'

export const AD_PLACEMENTS = ['home', 'charts', 'add', 'tuner', 'song', 'events']
export const AD_SCHEDULES = ['upfront', 'per_day', 'per_week', 'per_month', 'per_click', 'per_impression']
export const AD_STATUSES = ['draft', 'active', 'paused', 'ended']
export const ADMIN_TOKEN_TTL_MS = 8 * 60 * 60 * 1000
export const MAX_ADMIN_ADS = 500

const AD_ID_RE = /^ad-[A-Za-z0-9-]{4,80}$/
const PATCH_KEYS = new Set([
  'title', 'description', 'imageUrl', 'link', 'advertiser',
  'placements', 'budget', 'paymentSchedule', 'endDate', 'status',
])

function cleanText(value, max) {
  if (typeof value !== 'string') return null
  const s = value.trim()
  if (s.length > max) return null
  return s
}

function cleanUrl(value) {
  if (value === undefined || value === null || value === '') return { value: undefined }
  if (typeof value !== 'string' || value.length > 500) return { error: 'Invalid link.' }
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { error: 'Links must start with http:// or https://.' }
    }
    return { value: url.toString() }
  } catch {
    return { error: 'Invalid link.' }
  }
}

function cleanPlacements(value) {
  if (!Array.isArray(value)) return null
  const out = []
  for (const p of value) {
    if (typeof p !== 'string' || !AD_PLACEMENTS.includes(p)) return null
    if (!out.includes(p)) out.push(p)
  }
  if (out.length === 0) return null
  return out
}

function cleanBudget(value) {
  if (value === undefined) return 0
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1_000_000) return null
  return value
}

// Keep only fields the app uses, and fill safe defaults for old records.
export function normalizeAd(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !AD_ID_RE.test(raw.id)) return null
  const placements = Array.isArray(raw.placements)
    ? raw.placements.filter((p) => AD_PLACEMENTS.includes(p))
    : []
  return {
    id: raw.id,
    title: typeof raw.title === 'string' ? raw.title : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    imageUrl: typeof raw.imageUrl === 'string' ? raw.imageUrl : undefined,
    link: typeof raw.link === 'string' ? raw.link : undefined,
    advertiser: typeof raw.advertiser === 'string' ? raw.advertiser : '',
    placements: placements.length > 0 ? Array.from(new Set(placements)) : ['home'],
    budget: typeof raw.budget === 'number' && Number.isFinite(raw.budget) ? raw.budget : 0,
    paymentSchedule: AD_SCHEDULES.includes(raw.paymentSchedule) ? raw.paymentSchedule : 'per_week',
    startDate: typeof raw.startDate === 'number' && Number.isFinite(raw.startDate) ? raw.startDate : 0,
    endDate: typeof raw.endDate === 'number' && Number.isFinite(raw.endDate) ? raw.endDate : undefined,
    status: AD_STATUSES.includes(raw.status) ? raw.status : 'paused',
    clicks: typeof raw.clicks === 'number' && Number.isFinite(raw.clicks) ? raw.clicks : 0,
    impressions: typeof raw.impressions === 'number' && Number.isFinite(raw.impressions) ? raw.impressions : 0,
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
  }
}

export function isPublicAd(ad, now = Date.now()) {
  return ad.status === 'active' && (!ad.endDate || ad.endDate > now)
}

// Public ads leave out budget, counters and dates that other users do not need.
export function publicAd(ad) {
  return {
    id: ad.id,
    title: ad.title,
    description: ad.description,
    imageUrl: ad.imageUrl,
    link: ad.link,
    advertiser: ad.advertiser,
    placements: ad.placements,
    endDate: ad.endDate,
    status: ad.status,
    clicks: 0,
    impressions: 0,
    budget: 0,
    paymentSchedule: ad.paymentSchedule,
    startDate: ad.startDate,
    createdAt: ad.createdAt,
  }
}

export function validateNewAd(input, now = Date.now()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Invalid ad.' }
  const title = cleanText(input.title, 120)
  if (!title) return { error: 'Enter an ad title (120 characters or less).' }
  const advertiser = cleanText(input.advertiser, 120)
  if (!advertiser) return { error: 'Enter an advertiser name (120 characters or less).' }
  const description = cleanText(input.description ?? '', 500)
  if (description === null) return { error: 'Description must be 500 characters or less.' }
  const image = cleanUrl(input.imageUrl)
  if (image.error) return { error: 'Image URL must start with http:// or https://.' }
  const link = cleanUrl(input.link)
  if (link.error) return { error: 'Link must start with http:// or https://.' }
  const placements = cleanPlacements(input.placements)
  if (!placements) return { error: 'Choose at least one valid place.' }
  const budget = cleanBudget(input.budget)
  if (budget === null) return { error: 'Budget must be a number from 0 to 1000000.' }
  if (!AD_SCHEDULES.includes(input.paymentSchedule)) return { error: 'Choose a valid payment schedule.' }
  let endDate
  if (input.endDate !== undefined && input.endDate !== null) {
    if (typeof input.endDate !== 'number' || !Number.isFinite(input.endDate) || input.endDate <= now) {
      return { error: 'End date must be in the future.' }
    }
    endDate = input.endDate
  }
  return {
    ad: {
      id: 'ad-' + crypto.randomUUID(),
      title,
      description,
      imageUrl: image.value,
      link: link.value,
      advertiser,
      placements,
      budget,
      paymentSchedule: input.paymentSchedule,
      startDate: now,
      endDate,
      status: 'active',
      clicks: 0,
      impressions: 0,
      createdAt: now,
    },
  }
}

export function validateAdPatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { error: 'Invalid changes.' }
  for (const key of Object.keys(patch)) {
    if (!PATCH_KEYS.has(key)) return { error: 'Invalid field: ' + key }
  }
  const out = {}
  if ('title' in patch) {
    const v = cleanText(patch.title, 120)
    if (!v) return { error: 'Enter an ad title (120 characters or less).' }
    out.title = v
  }
  if ('advertiser' in patch) {
    const v = cleanText(patch.advertiser, 120)
    if (!v) return { error: 'Enter an advertiser name (120 characters or less).' }
    out.advertiser = v
  }
  if ('description' in patch) {
    const v = cleanText(patch.description ?? '', 500)
    if (v === null) return { error: 'Description must be 500 characters or less.' }
    out.description = v
  }
  if ('imageUrl' in patch) {
    const v = cleanUrl(patch.imageUrl)
    if (v.error) return { error: 'Image URL must start with http:// or https://.' }
    out.imageUrl = v.value
  }
  if ('link' in patch) {
    const v = cleanUrl(patch.link)
    if (v.error) return { error: 'Link must start with http:// or https://.' }
    out.link = v.value
  }
  if ('placements' in patch) {
    const v = cleanPlacements(patch.placements)
    if (!v) return { error: 'Choose at least one valid place.' }
    out.placements = v
  }
  if ('budget' in patch) {
    const v = cleanBudget(patch.budget)
    if (v === null) return { error: 'Budget must be a number from 0 to 1000000.' }
    out.budget = v
  }
  if ('paymentSchedule' in patch) {
    if (!AD_SCHEDULES.includes(patch.paymentSchedule)) return { error: 'Choose a valid payment schedule.' }
    out.paymentSchedule = patch.paymentSchedule
  }
  if ('endDate' in patch) {
    if (patch.endDate === undefined || patch.endDate === null) {
      out.endDate = undefined
    } else if (typeof patch.endDate !== 'number' || !Number.isFinite(patch.endDate) || patch.endDate <= Date.now()) {
      return { error: 'End date must be in the future.' }
    } else {
      out.endDate = patch.endDate
    }
  }
  if ('status' in patch) {
    if (!AD_STATUSES.includes(patch.status)) return { error: 'Invalid status.' }
    out.status = patch.status
  }
  return { patch: out }
}

// ---------- Admin sign-in ----------
// The admin sends the password once. The server returns a signed token that expires after 8 hours.

function sign(value, secret) {
  return crypto.createHmac('sha256', secret).update(value).digest('base64url')
}

export function checkPassword(input, expected) {
  if (typeof input !== 'string' || !input || typeof expected !== 'string' || !expected) return false
  const a = crypto.createHash('sha256').update(input).digest()
  const b = crypto.createHash('sha256').update(expected).digest()
  return crypto.timingSafeEqual(a, b)
}

export function createAdminToken(secret, now = Date.now()) {
  const expiresAt = now + ADMIN_TOKEN_TTL_MS
  const payload = Buffer.from(JSON.stringify({ role: 'admin', exp: expiresAt })).toString('base64url')
  return { token: `${payload}.${sign(payload, secret)}`, expiresAt }
}

export function verifyAdminToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string' || !secret) return false
  const parts = token.split('.')
  if (parts.length !== 2) return false
  const a = Buffer.from(parts[1])
  const b = Buffer.from(sign(parts[0], secret))
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false
  try {
    const data = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'))
    return data?.role === 'admin' && typeof data.exp === 'number' && data.exp > now
  } catch {
    return false
  }
}

// ---------- Route handlers ----------
// Each store gives: load() -> Ad[], save(ads) -> Promise, exclusive(fn) -> Promise (one write at a time).

export async function handlePublicList(store) {
  const ads = await store.load()
  const now = Date.now()
  return { status: 200, body: { ads: ads.filter((ad) => isPublicAd(ad, now)).map(publicAd) } }
}

export async function handleTrack(store, body) {
  const id = body?.id
  const type = body?.type
  if (typeof id !== 'string' || !AD_ID_RE.test(id)) return { status: 400, body: { error: 'Invalid ad.' } }
  if (type !== 'impression' && type !== 'click') return { status: 400, body: { error: 'Invalid event.' } }
  return store.exclusive(async () => {
    const ads = await store.load()
    const ad = ads.find((a) => a.id === id)
    if (!ad) return { status: 404, body: { error: 'Ad not found.' } }
    if (type === 'impression') ad.impressions += 1
    else ad.clicks += 1
    await store.save(ads)
    return { status: 200, body: { ok: true } }
  })
}

export function handleLogin(body, env) {
  if (!env?.ADMIN_PASSWORD || !env?.ADMIN_SESSION_SECRET) {
    return { status: 500, body: { error: 'Admin sign-in is not configured on the server.' } }
  }
  const password = body?.password
  if (typeof password !== 'string' || password.length === 0 || password.length > 300) {
    return { status: 400, body: { error: 'Enter the admin password.' } }
  }
  if (!checkPassword(password, env.ADMIN_PASSWORD)) {
    return { status: 401, body: { error: 'Wrong password.' } }
  }
  return { status: 200, body: createAdminToken(env.ADMIN_SESSION_SECRET) }
}

export async function handleAdmin({ method, body, token, env, store }) {
  if (!env?.ADMIN_PASSWORD || !env?.ADMIN_SESSION_SECRET) {
    return { status: 500, body: { error: 'Admin is not configured on the server.' } }
  }
  if (!verifyAdminToken(token, env.ADMIN_SESSION_SECRET)) {
    return { status: 401, body: { error: 'Admin sign-in required.' } }
  }
  if (method === 'GET') {
    const ads = await store.load()
    return { status: 200, body: { ads: ads.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)) } }
  }
  if (method === 'POST') {
    const checked = validateNewAd(body)
    if (checked.error) return { status: 400, body: { error: checked.error } }
    return store.exclusive(async () => {
      const ads = await store.load()
      if (ads.length >= MAX_ADMIN_ADS) {
        return { status: 400, body: { error: 'Too many ads. Delete an old ad first.' } }
      }
      ads.unshift(checked.ad)
      await store.save(ads)
      return { status: 201, body: { ad: checked.ad } }
    })
  }
  if (method === 'PATCH' || method === 'DELETE') {
    const id = body?.id
    if (typeof id !== 'string' || !AD_ID_RE.test(id)) return { status: 400, body: { error: 'Invalid ad.' } }
    let patch = null
    if (method === 'PATCH') {
      const checked = validateAdPatch(body?.patch)
      if (checked.error) return { status: 400, body: { error: checked.error } }
      patch = checked.patch
    }
    return store.exclusive(async () => {
      const ads = await store.load()
      const index = ads.findIndex((a) => a.id === id)
      if (index === -1) return { status: 404, body: { error: 'Ad not found.' } }
      if (method === 'DELETE') {
        ads.splice(index, 1)
        await store.save(ads)
        return { status: 200, body: { ok: true } }
      }
      const updated = { ...ads[index], ...patch }
      ads[index] = updated
      await store.save(ads)
      return { status: 200, body: { ad: updated } }
    })
  }
  return { status: 405, body: { error: 'Method not allowed.' } }
}
