// Client helpers for the ads and admin routes. Ads live on the server, so every user sees the same ads.

import type { Ad, AdPlacement, AdPaymentSchedule } from './types'

const TOKEN_KEY = 'chordloom_admin_token'

export interface AdminSession {
  token: string
  expiresAt: number
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

function readToken(): string | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY)
    if (!raw) return null
    const data = JSON.parse(raw)
    if (typeof data?.token !== 'string' || typeof data?.expiresAt !== 'number' || data.expiresAt <= Date.now()) {
      sessionStorage.removeItem(TOKEN_KEY)
      return null
    }
    return data.token
  } catch {
    return null
  }
}

export function getAdminToken(): string | null {
  return readToken()
}

export function clearAdminToken() {
  try {
    sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    // Storage is not available.
  }
}

async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null } = {},
): Promise<T> {
  const { method = 'GET', body, token } = options
  let res: Response
  try {
    res = await fetch(path, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError('Could not reach the server. Check your connection.', 0)
  }
  const data = await res.json().catch(() => null) as any
  if (!res.ok) {
    throw new ApiError(typeof data?.error === 'string' ? data.error : 'Request failed. Try again.', res.status)
  }
  return data as T
}

export async function fetchPublicAds(): Promise<Ad[]> {
  const data = await api<{ ads?: Ad[] }>('/api/ads')
  return Array.isArray(data.ads) ? data.ads : []
}

// Count a view or a click on the server. Do not block the page or the link on this request.
export function trackAd(id: string, type: 'impression' | 'click'): void {
  fetch('/api/ads/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, type }),
    keepalive: true,
  }).catch(() => {})
}

export async function adminLogin(password: string): Promise<AdminSession> {
  const data = await api<AdminSession>('/api/admin/login', { method: 'POST', body: { password } })
  if (typeof data?.token !== 'string' || typeof data?.expiresAt !== 'number') {
    throw new ApiError('Could not sign in.', 500)
  }
  try {
    sessionStorage.setItem(TOKEN_KEY, JSON.stringify(data))
  } catch {
    // The sign-in still works for this page.
  }
  return data
}

export async function adminFetchAds(): Promise<Ad[]> {
  const data = await api<{ ads?: Ad[] }>('/api/admin/ads', { token: getAdminToken() })
  return Array.isArray(data.ads) ? data.ads : []
}

export interface NewAdInput {
  title: string
  description: string
  imageUrl: string
  link: string
  advertiser: string
  placements: AdPlacement[]
  budget: number
  paymentSchedule: AdPaymentSchedule
  endDate: number
}

export async function adminCreateAd(ad: NewAdInput): Promise<Ad> {
  const data = await api<{ ad: Ad }>('/api/admin/ads', { method: 'POST', token: getAdminToken(), body: ad })
  return data.ad
}

export async function adminUpdateAd(id: string, patch: Partial<Ad>): Promise<Ad> {
  const data = await api<{ ad: Ad }>('/api/admin/ads', {
    method: 'PATCH',
    token: getAdminToken(),
    body: { id, patch },
  })
  return data.ad
}

export async function adminDeleteAd(id: string): Promise<void> {
  await api('/api/admin/ads', { method: 'DELETE', token: getAdminToken(), body: { id } })
}
