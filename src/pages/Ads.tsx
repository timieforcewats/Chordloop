import React, { useCallback, useEffect, useState } from 'react'
import { useStore } from '../store'
import type { Ad, AdPaymentSchedule, AdPlacement } from '../types'
import { AD_PLACEMENTS, adPlacements, placementLabel } from '../ads'
import {
  adminCreateAd,
  adminDeleteAd,
  adminFetchAds,
  adminLogin,
  adminUpdateAd,
  clearAdminToken,
  getAdminToken,
} from '../adsApi'

const SCHEDULES: { value: AdPaymentSchedule; label: string }[] = [
  { value: 'upfront', label: 'Pay upfront (one-time)' },
  { value: 'per_day', label: 'Pay per day' },
  { value: 'per_week', label: 'Pay per week' },
  { value: 'per_month', label: 'Pay per month' },
  { value: 'per_click', label: 'Pay per click' },
  { value: 'per_impression', label: 'Pay per 1000 impressions' },
]

function scheduleLabel(s: AdPaymentSchedule) {
  return SCHEDULES.find(x => x.value === s)?.label || s
}

const EMPTY_FORM = {
  title: '',
  description: '',
  imageUrl: '',
  link: '',
  advertiser: '',
  budget: 10,
  paymentSchedule: 'per_week' as AdPaymentSchedule,
  days: 7,
  placements: ['home'] as AdPlacement[],
}

export default function Ads({ onBack, showToast }: any) {
  const { refreshAds } = useStore()
  const [token, setToken] = useState<string | null>(() => getAdminToken())
  const [ads, setAds] = useState<Ad[]>([])
  const [loading, setLoading] = useState(false)
  const [password, setPassword] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const [tab, setTab] = useState<'manage' | 'new'>('manage')
  const [form, setForm] = useState(EMPTY_FORM)
  const [busy, setBusy] = useState<string | null>(null)

  const handleAuthError = useCallback((e: any) => {
    if (e?.status === 401) {
      clearAdminToken()
      setToken(null)
      setAds([])
      showToast('Admin session ended. Sign in again.')
      return true
    }
    return false
  }, [showToast])

  const loadAdminAds = useCallback(async () => {
    setLoading(true)
    try {
      setAds(await adminFetchAds())
    } catch (e: any) {
      if (!handleAuthError(e)) showToast(e?.message || 'Could not load ads.')
    } finally {
      setLoading(false)
    }
  }, [handleAuthError, showToast])

  useEffect(() => {
    if (token) loadAdminAds()
  }, [token, loadAdminAds])

  const signIn = async () => {
    if (signingIn) return
    if (!password) {
      showToast('Enter the admin password.')
      return
    }
    setSigningIn(true)
    try {
      const session = await adminLogin(password)
      setPassword('')
      setToken(session.token)
    } catch (e: any) {
      showToast(e?.message || 'Could not sign in.')
    } finally {
      setSigningIn(false)
    }
  }

  const signOut = () => {
    clearAdminToken()
    setToken(null)
    setAds([])
    setPassword('')
    showToast('Signed out')
  }

  if (!token) {
    return (
      <div>
        <div className="topbar">
          <button className="iconbtn" onClick={onBack} aria-label="Back to Settings">←</button>
          <span className="title">Ad manager</span>
          <span style={{ width: 36 }} />
        </div>
        <div className="card" style={{ marginTop: 12 }}>
          <h3>Admin sign in</h3>
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>
            Only the admin can change ads. Enter the admin password to continue.
          </p>
          <input
            className="input"
            type="password"
            placeholder="Admin password"
            autoComplete="current-password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') signIn() }}
            style={{ marginBottom: 8 }}
          />
          <button className="btn btn-primary btn-block" onClick={signIn} disabled={signingIn}>
            {signingIn ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
      </div>
    )
  }

  const runAdmin = async (key: string, fn: () => Promise<void>) => {
    if (busy) return
    setBusy(key)
    try {
      await fn()
    } catch (e: any) {
      if (!handleAuthError(e)) showToast(e?.message || 'Could not save the ad.')
    } finally {
      setBusy(null)
      refreshAds()
    }
  }

  const toggleFormPlacement = (p: AdPlacement) => {
    setForm(f => ({
      ...f,
      placements: f.placements.includes(p) ? f.placements.filter(x => x !== p) : [...f.placements, p],
    }))
  }

  const toggleAdPlacement = (ad: Ad, p: AdPlacement) => {
    const current = adPlacements(ad)
    const next = current.includes(p) ? current.filter(x => x !== p) : [...current, p]
    if (next.length === 0) {
      showToast('Choose at least one place, or pause the ad.')
      return
    }
    runAdmin('place-' + ad.id, async () => {
      const saved = await adminUpdateAd(ad.id, { placements: next })
      setAds(list => list.map(a => a.id === ad.id ? saved : a))
    })
  }

  const setAdStatus = (ad: Ad, status: Ad['status']) => {
    runAdmin('status-' + ad.id, async () => {
      const saved = await adminUpdateAd(ad.id, { status })
      setAds(list => list.map(a => a.id === ad.id ? saved : a))
    })
  }

  const deleteAd = (ad: Ad) => {
    runAdmin('delete-' + ad.id, async () => {
      await adminDeleteAd(ad.id)
      setAds(list => list.filter(a => a.id !== ad.id))
      showToast('Ad deleted for all users')
    })
  }

  const submit = () => {
    if (!form.title.trim() || !form.advertiser.trim()) {
      showToast('Title and advertiser are required')
      return
    }
    if (form.placements.length === 0) {
      showToast('Choose at least one place to show the ad.')
      return
    }
    const days = Number(form.days)
    if (!Number.isFinite(days) || days < 1 || days > 3650) {
      showToast('Enter a run time from 1 to 3650 days.')
      return
    }
    const now = Date.now()
    runAdmin('new', async () => {
      const created = await adminCreateAd({
        title: form.title.trim(),
        description: form.description.trim(),
        imageUrl: form.imageUrl.trim(),
        link: form.link.trim(),
        advertiser: form.advertiser.trim(),
        placements: form.placements,
        budget: Number(form.budget) || 0,
        paymentSchedule: form.paymentSchedule,
        endDate: now + days * 24 * 60 * 60 * 1000,
      })
      setAds(list => [created, ...list])
      setForm(EMPTY_FORM)
      setTab('manage')
      showToast('Ad saved for all users')
    })
  }

  return (
    <div>
      <div className="topbar">
        <button className="iconbtn" onClick={onBack} aria-label="Back to Settings">←</button>
        <span className="title">Ad manager</span>
        <button className="chip" onClick={signOut}>Sign out</button>
      </div>
      <p style={{ color: 'var(--muted)', fontSize: 12, margin: '8px 0 0' }}>
        Admin only. Choose where each ad shows while the app is in use. Changes are saved on the server and apply to all users. Ad-Free subscribers never see ads.
      </p>
      <div style={{ display: 'flex', gap: 8, margin: '12px 0' }}>
        <button className={`chip ${tab === 'manage' ? 'active' : ''}`} onClick={() => setTab('manage')}>Ads</button>
        <button className={`chip ${tab === 'new' ? 'active' : ''}`} onClick={() => setTab('new')}>New ad</button>
      </div>

      {tab === 'manage' && (
        <>
          {loading && ads.length === 0 && <div className="empty">Loading ads…</div>}
          {!loading && ads.length === 0 && <div className="empty">No ads yet. Use "New ad" to add one.</div>}
          {ads.map(ad => {
            const current = adPlacements(ad)
            return (
              <div key={ad.id} className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontWeight: 700 }}>{ad.title}</div>
                  <span className={`badge ${ad.status === 'active' ? 'easy' : ''}`}>{ad.status}</span>
                </div>
                <div style={{ color: 'var(--muted)', fontSize: 13, margin: '4px 0' }}>{ad.description}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  {scheduleLabel(ad.paymentSchedule)} · Budget ${ad.budget} · {ad.clicks} clicks · {ad.impressions} impr.
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10 }}>Show this ad on</div>
                <div style={{ marginTop: 4 }}>
                  {AD_PLACEMENTS.map(p => (
                    <button
                      key={p.value}
                      type="button"
                      className={`chip ${current.includes(p.value) ? 'active' : ''}`}
                      aria-pressed={current.includes(p.value)}
                      disabled={busy !== null}
                      onClick={() => toggleAdPlacement(ad, p.value)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>
                  Shown on: {placementLabel(current)}
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  {ad.status === 'active' ? (
                    <button className="btn btn-secondary" disabled={busy !== null} onClick={() => setAdStatus(ad, 'paused')}>Pause</button>
                  ) : ad.status === 'paused' ? (
                    <button className="btn btn-primary" disabled={busy !== null} onClick={() => setAdStatus(ad, 'active')}>Resume</button>
                  ) : null}
                  <button className="btn btn-secondary" disabled={busy !== null} onClick={() => deleteAd(ad)}>Delete</button>
                </div>
              </div>
            )
          })}
        </>
      )}

      {tab === 'new' && (
        <div className="card">
          <h3>New ad</h3>
          <input className="input" placeholder="Ad title" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} style={{ marginBottom: 8 }} />
          <textarea className="input" placeholder="Description" rows={3} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} style={{ marginBottom: 8 }} />
          <input className="input" placeholder="Image URL (optional)" value={form.imageUrl} onChange={e => setForm({ ...form, imageUrl: e.target.value })} style={{ marginBottom: 8 }} />
          <input className="input" placeholder="Link (optional)" value={form.link} onChange={e => setForm({ ...form, link: e.target.value })} style={{ marginBottom: 8 }} />
          <input className="input" placeholder="Advertiser name" value={form.advertiser} onChange={e => setForm({ ...form, advertiser: e.target.value })} style={{ marginBottom: 8 }} />
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 13, color: 'var(--muted)' }}>Show this ad on</div>
            <div style={{ marginTop: 4 }}>
              {AD_PLACEMENTS.map(p => (
                <button
                  key={p.value}
                  type="button"
                  className={`chip ${form.placements.includes(p.value) ? 'active' : ''}`}
                  aria-pressed={form.placements.includes(p.value)}
                  onClick={() => toggleFormPlacement(p.value)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div style={{ marginBottom: 8 }}>
            <label style={{ fontSize: 13, color: 'var(--muted)' }}>Budget (USD)</label>
            <input className="input" type="number" min={0} value={form.budget} onChange={e => setForm({ ...form, budget: Number(e.target.value) })} />
          </div>
          <div style={{ marginBottom: 8 }}>
            <label style={{ fontSize: 13, color: 'var(--muted)' }}>Payment schedule (when the ad is paid)</label>
            <select className="input" value={form.paymentSchedule} onChange={e => setForm({ ...form, paymentSchedule: e.target.value as AdPaymentSchedule })}>
              {SCHEDULES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: 13, color: 'var(--muted)' }}>Run for (days)</label>
            <input className="input" type="number" min={1} value={form.days} onChange={e => setForm({ ...form, days: Number(e.target.value) })} />
          </div>
          <button className="btn btn-primary btn-block" disabled={busy !== null} onClick={submit}>
            {busy === 'new' ? 'Saving…' : 'Save ad'}
          </button>
        </div>
      )}
    </div>
  )
}
