import React, { useEffect, useRef, useState } from 'react'
import { StoreProvider, useStore, hasAccess } from './store'
import { verifyCheckoutSession } from './stripe'
import Home from './pages/Home'
import SongView from './pages/SongView'
import Library from './pages/Library'
import Upload from './pages/Upload'
import TunerPage from './pages/TunerPage'
import Settings from './pages/Settings'
import Events from './pages/Events'
import Ads from './pages/Ads'
import Onboarding from './pages/Onboarding'
import Paywall from './pages/Paywall'
import Auth from './pages/Auth'

type View = 'home' | 'library' | 'upload' | 'tuner' | 'settings' | 'events' | 'ads' | 'song' | 'paywall'

function Shell() {
  const { authReady, user, onboardingDone, subscription, setSubscription } = useStore()
  const [view, setView] = useState<View>('home')
  const [songId, setSongId] = useState<string | null>(null)
  const [extraSongs, setExtraSongs] = useState<Record<string, any>>({})
  const [toast, setToast] = useState<string | null>(null)
  const returnHandled = useRef(false)

  const showToast = (m: string) => { setToast(m); setTimeout(()=>setToast(null), 2200) }

  // Start at Home each time a different user signs in.
  const uid = user?.uid
  useEffect(() => {
    setView('home')
    setSongId(null)
  }, [uid])

  // Handle the return from Stripe Checkout (success/cancel) or the Billing Portal.
  useEffect(() => {
    if (returnHandled.current) return
    returnHandled.current = true
    const params = new URLSearchParams(window.location.search)
    const checkout = params.get('checkout')
    const portal = params.get('portal')
    if (!checkout && !portal) return
    const cleanUrl = () => window.history.replaceState({}, '', window.location.pathname)

    if (checkout === 'success') {
      const sessionId = params.get('session_id')
      if (!sessionId) {
        cleanUrl()
        showToast('Payment return is missing a session ID.')
        return
      }
      verifyCheckoutSession(sessionId)
        .then((res) => {
          cleanUrl()
          if (!res.active) {
            showToast('Payment is not active yet. Check Settings or contact support.')
            return
          }
          setSubscription({
            active: false,
            trial: false,
            plan: 'adfree',
            adFree: true,
            stripeCustomerId: res.customerId ?? undefined,
            stripeSubscriptionId: res.subscriptionId ?? undefined,
            stripeStatus: res.status,
            stripeCurrentPeriodEnd: res.currentPeriodEnd ?? undefined,
            stripeCancelAtPeriodEnd: res.cancelAtPeriodEnd,
          })
          setView('settings')
          showToast('Ad-Free is active. Thank you!')
        })
        .catch((err: any) => {
          cleanUrl()
          showToast(err?.message || 'Could not confirm payment. Contact support.')
        })
      return
    }

    cleanUrl()
    if (checkout === 'cancel') showToast('Checkout cancelled. No charge was made.')
    else if (portal === 'return') setView('settings')
  }, [])

  const openSong = (id: string, song?: any) => { if (song) setExtraSongs(prev => ({ ...prev, [id]: song })); setSongId(id); setView('song') }
  const go = (v: View) => setView(v)

  // Gate features behind subscription
  const requireAccess = (cb: () => void) => {
    if (hasAccess(subscription)) cb()
    else { setView('paywall') }
  }

  if (!authReady) {
    return <div className="loading"><div className="spinner" /><p>Loading…</p></div>
  }

  // Sign-in is required before the app can be used.
  if (!user) {
    return <Auth />
  }

  if (!onboardingDone) {
    return <Onboarding onDone={() => { setView('home') }} />
  }

  const navItems: { key: View; label: string; icon: string }[] = [
    { key: 'home', label: 'Home', icon: '🏠' },
    { key: 'library', label: 'Charts', icon: '📊' },
    { key: 'upload', label: 'Add', icon: '➕' },
    { key: 'tuner', label: 'Tuner', icon: '🎸' },
    { key: 'settings', label: 'Settings', icon: '⚙️' },
  ]

  return (
    <div className="app">
      <div className="content">
        {view === 'home' && <Home onOpenSong={openSong} onGo={go} showToast={showToast} requireAccess={requireAccess} />}
        {view === 'library' && <Library onOpenSong={openSong} />}
        {view === 'upload' && <Upload onOpenSong={openSong} showToast={showToast} requireAccess={requireAccess} />}
        {view === 'tuner' && <TunerPage />}
        {view === 'settings' && <Settings onGo={go} showToast={showToast} />}
        {view === 'events' && <Events onOpenSong={openSong} />}
        {view === 'ads' && <Ads onBack={() => setView('settings')} showToast={showToast} />}
        {view === 'song' && songId && <SongView songId={songId} extraSongs={extraSongs} onBack={() => setView('home')} showToast={showToast} requireAccess={requireAccess} />}
        {view === 'paywall' && <Paywall onBack={() => setView('home')} showToast={showToast} />}
      </div>
      {view !== 'song' && view !== 'paywall' && view !== 'ads' && (
        <div className="bottomnav">
          {navItems.map(n => (
            <button key={n.key} className={view === n.key ? 'active' : ''} onClick={() => setView(n.key)}>
              <span className="ico">{n.icon}</span>
              <span>{n.label}</span>
            </button>
          ))}
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  )
}
