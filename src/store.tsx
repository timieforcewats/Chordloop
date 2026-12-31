import React, { createContext, useCallback, useContext, useState, useEffect } from 'react'
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth'
import type { User, Subscription, Ad } from './types'
import { fetchStripeStatus } from './stripe'
import { fetchPublicAds } from './adsApi'
import { auth } from './firebase'
import { firebaseDisplayName, providerLabel, signOutUser } from './auth'

interface Store {
  authReady: boolean // True after Firebase reports the signed-in user (or no user).
  user: User | null
  setUser: (u: User | null) => void
  signOutApp: () => Promise<void>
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
const save = (k: string, v: unknown) => {
  try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* storage is full or blocked */ }
}

const FREE_SUB: Subscription = { active: false, trial: false, plan: 'free', adFree: false }

// Each signed-in user has their own local data on this device.
const keysFor = (uid: string) => ({
  profile: `chordloom_profile_${uid}`,
  sub: `chordloom_sub_${uid}`,
  saved: `chordloom_saved_${uid}`,
  history: `chordloom_history_${uid}`,
})

// Remove keys from the old fake-login version of the app.
const LEGACY_KEYS = ['chordloom_user', 'chordloom_sub', 'chordloom_saved', 'chordloom_history', 'chordloom_onboarded', 'chordloom_ads']

interface Profile {
  onboarded: boolean
  answers: Record<string, string>
}

function toUser(fbUser: FirebaseUser, profile: Profile): User {
  return {
    uid: fbUser.uid,
    email: fbUser.email || '',
    name: firebaseDisplayName(fbUser),
    phone: fbUser.phoneNumber || undefined,
    provider: providerLabel(fbUser),
    onboarded: !!profile.onboarded,
    answers: profile.answers || {},
  }
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false)
  const [user, setUser] = useState<User | null>(null)
  const [subscription, setSubscription] = useState<Subscription>(FREE_SUB)
  const [saved, setSaved] = useState<string[]>([])
  const [history, setHistory] = useState<string[]>([])
  const [onboardingDone, setOnboardingDone] = useState<boolean>(false)
  const [ads, setAds] = useState<Ad[]>([])

  // Follow the Firebase sign-in state. Load this user's data when they sign in.
  useEffect(() => {
    const stop = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser) {
        const keys = keysFor(fbUser.uid)
        const profile = load<Profile>(keys.profile, { onboarded: false, answers: {} })
        setUser(toUser(fbUser, profile))
        setSubscription(load<Subscription>(keys.sub, FREE_SUB))
        setSaved(load<string[]>(keys.saved, []))
        setHistory(load<string[]>(keys.history, []))
        setOnboardingDone(!!profile.onboarded)
      } else {
        setUser(null)
        setSubscription(FREE_SUB)
        setSaved([])
        setHistory([])
        setOnboardingDone(false)
      }
      setAuthReady(true)
    })
    return stop
  }, [])

  useEffect(() => {
    for (const k of LEGACY_KEYS) {
      try { localStorage.removeItem(k) } catch { /* ignore */ }
    }
  }, [])

  // Save data only after Firebase gives us the user, so we never write defaults into a new user's keys.
  useEffect(() => {
    if (!authReady || !user) return
    save(keysFor(user.uid).profile, { onboarded: user.onboarded, answers: user.answers } satisfies Profile)
  }, [authReady, user])

  useEffect(() => {
    if (!authReady || !user) return
    save(keysFor(user.uid).sub, subscription)
    // Save when the subscription changes for the current signed-in user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user?.uid, subscription])

  useEffect(() => {
    if (!authReady || !user) return
    save(keysFor(user.uid).saved, saved)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user?.uid, saved])

  useEffect(() => {
    if (!authReady || !user) return
    save(keysFor(user.uid).history, history)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user?.uid, history])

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

  const signOutApp = useCallback(async () => {
    await signOutUser()
  }, [])

  const toggleSaved = (id: string) => setSaved(s => s.includes(id) ? s.filter(x=>x!==id) : [id, ...s])
  const pushHistory = (id: string) => setHistory(s => [id, ...s.filter(x=>x!==id)].slice(0,20))

  return (
    <Ctx.Provider value={{ authReady, user, setUser, signOutApp, subscription, setSubscription, saved, toggleSaved, history, pushHistory, onboardingDone, setOnboardingDone, ads, refreshAds }}>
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

// Remove the local data for one user (used by Delete account).
export function clearUserData(uid: string) {
  const keys = keysFor(uid)
  for (const k of [keys.profile, keys.sub, keys.saved, keys.history]) {
    try { localStorage.removeItem(k) } catch { /* ignore */ }
  }
}
