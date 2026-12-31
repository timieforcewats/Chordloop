import React, { createContext, useCallback, useContext, useState, useEffect } from 'react'
import type { User, Subscription, Ad } from './types'
import { fetchStripeStatus } from './stripe'
import { fetchPublicAds } from './adsApi'

interface Store {
  user: User | null
  setUser: (u: User | null) => void
  subscription: Subscription
  setSubscription: (s: Subscription) => void
  saved: string[]
  toggleSaved: (id: string) => void
  history: string[]
  pushHistory: (id: string) => void
  onboardingDone: boolean
  setOnboardingDone: (b: boolean) => void
  ads: Ad[]
  refreshAds: () => Promise<void>
}

const Ctx = createContext<Store | null>(null)

const load = <T,>(k: string, def: T): T => {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def } catch { return def }
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(() => load('chordloom_user', null))
  const [subscription, setSubscription] = useState<Subscription>(() => load('chordloom_sub', { active: false, trial: false, plan: 'free', adFree: false }))
  const [saved, setSaved] = useState<string[]>(() => load('chordloom_saved', []))
  const [history, setHistory] = useState<string[]>(() => load('chordloom_history', []))
  const [onboardingDone, setOnboardingDone] = useState<boolean>(() => load('chordloom_onboarded', false))
  const [ads, setAds] = useState<Ad[]>([])

  useEffect(() => { localStorage.setItem('chordloom_user', JSON.stringify(user)) }, [user])
  useEffect(() => { localStorage.setItem('chordloom_sub', JSON.stringify(subscription)) }, [subscription])
  useEffect(() => { localStorage.setItem('chordloom_saved', JSON.stringify(saved)) }, [saved])
  useEffect(() => { localStorage.setItem('chordloom_history', JSON.stringify(history)) }, [history])
  useEffect(() => { localStorage.setItem('chordloom_onboarded', JSON.stringify(onboardingDone)) }, [onboardingDone])
  // Ads are no longer kept in this browser. Remove the old local copy.
  useEffect(() => { try { localStorage.removeItem('chordloom_ads') } catch { /* ignore */ } }, [])

  const refreshAds = useCallback(async () => {
    try {
      setAds(await fetchPublicAds())
    } catch {
      // Keep the last list when the server is not reachable.
    }
  }, [])

  // Load placed ads from the server with the same result for every user.
  useEffect(() => {
    refreshAds()
    const timer = setInterval(refreshAds, 60_000)
    const onVisible = () => { if (document.visibilityState === 'visible') refreshAds() }
    window.addEventListener('focus', refreshAds)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refreshAds)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refreshAds])

  // Refresh the Stripe subscription when the app opens or after the billing portal.
  useEffect(() => {
    const subId = subscription.stripeSubscriptionId
    if (!subId) return
    let cancelled = false
    fetchStripeStatus(subId)
      .then((res) => {
        if (cancelled) return
        setSubscription((prev) => {
          if (prev.stripeSubscriptionId !== subId) return prev
          return {
            ...prev,
            adFree: res.active,
            plan: res.active ? 'adfree' : prev.active ? 'unlimited' : 'free',
            adFreeEnds: undefined,
            stripeCustomerId: res.customerId || prev.stripeCustomerId,
            stripeSubscriptionId: res.subscriptionId || prev.stripeSubscriptionId,
            stripeStatus: res.status,
            stripeCurrentPeriodEnd: res.currentPeriodEnd ?? undefined,
            stripeCancelAtPeriodEnd: res.cancelAtPeriodEnd,
          }
        })
      })
      .catch(() => {
        // Keep the last known status when the server or network is unavailable.
      })
    return () => { cancelled = true }
    // Only re-run when the Stripe subscription ID appears or changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscription.stripeSubscriptionId])

  const toggleSaved = (id: string) => setSaved(s => s.includes(id) ? s.filter(x=>x!==id) : [id, ...s])
  const pushHistory = (id: string) => setHistory(s => [id, ...s.filter(x=>x!==id)].slice(0,20))

  return (
    <Ctx.Provider value={{ user, setUser, subscription, setSubscription, saved, toggleSaved, history, pushHistory, onboardingDone, setOnboardingDone, ads, refreshAds }}>
      {children}
    </Ctx.Provider>
  )
}

export function useStore() {
  const v = useContext(Ctx)
  if (!v) throw new Error('no store')
  return v
}

export function hasAccess(sub: Subscription): boolean {
  if (sub.active) return true
  if (sub.trial && sub.trialEnds && Date.now() < sub.trialEnds) return true
  return false
}

export function isAdFree(sub: Subscription): boolean {
  if (sub.plan === 'unlimited' && sub.active) return true
  if (sub.adFree && (!sub.adFreeEnds || Date.now() < sub.adFreeEnds)) return true
  return false
}
