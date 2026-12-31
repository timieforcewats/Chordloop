import React, { useState } from 'react'
import { useStore } from '../store'
import { startAdFreeCheckout } from '../stripe'

export default function Paywall({ onBack, showToast }: { onBack: () => void; showToast: (m: string) => void }) {
  const { subscription, setSubscription } = useStore()
  const [checkoutBusy, setCheckoutBusy] = useState(false)

  const startTrial = () => {
    setSubscription({ active: false, trial: true, trialEnds: Date.now() + 3*24*60*60*1000, plan: 'unlimited', adFree: true, adFreeEnds: Date.now() + 3*24*60*60*1000 })
    showToast('3-day free trial started!')
    onBack()
  }
  const subscribeUnlimited = () => {
    setSubscription({ active: true, trial: false, plan: 'unlimited', adFree: true })
    showToast('Subscribed to Chordloom Unlimited')
    onBack()
  }
  const subscribeAdFree = async () => {
    if (checkoutBusy) return
    setCheckoutBusy(true)
    try {
      const url = await startAdFreeCheckout()
      window.location.assign(url)
    } catch (e: any) {
      showToast(e?.message || 'Could not start checkout. Try again later.')
      setCheckoutBusy(false)
    }
  }

  return (
    <div className="paywall">
      <button className="btn btn-secondary" onClick={onBack} style={{ float: 'left' }}>← Back</button>
      <div style={{ clear: 'both' }} />
      <div className="spacer" />
      <h2>Chordloom Unlimited</h2>
      <p style={{ color: 'var(--muted)' }}>Unlock every feature and play any song.</p>
      <div className="price">$6.99<span style={{ fontSize: 16, color: 'var(--muted)' }}>/week</span></div>
      <div className="spacer" />
      {subscription.plan === 'adfree' && subscription.adFree ? (
        <p style={{ color: 'var(--green)', fontSize: 14 }}>Ad-Free is active on this device.</p>
      ) : (
        <>
          <button className="btn btn-secondary btn-block" onClick={subscribeAdFree} disabled={checkoutBusy}>
            {checkoutBusy ? 'Opening secure checkout…' : 'Ad-Free only — $5/month'}
          </button>
          <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: 8 }}>
            Billed monthly by Stripe. Cancel anytime in Settings.
          </p>
        </>
      )}
      <ul className="featurelist">
        <li>✓ YouTube Integration - paste any link</li>
        <li>✓ File Upload - MP3, WAV, M4A detection</li>
        <li>✓ Top Charts Library - trending songs</li>
        <li>✓ Top Quality Chords - AI chord recognition</li>
        <li>✓ Practice Mode - loop & speed control</li>
        <li>✓ Built-in guitar tuner</li>
        <li>✓ Transpose & capo</li>
        <li>✓ Auto-scroll synced lyrics</li>
      </ul>
      <button className="btn btn-primary btn-block" onClick={startTrial}>Start 3-day free trial</button>
      <div className="spacer" />
      <button className="btn btn-secondary btn-block" onClick={subscribeUnlimited}>Subscribe now</button>
      <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: 12 }}>
        ** Access to all features requires a paid subscription to Chordloom Unlimited. **
      </p>
      <p style={{ color: 'var(--muted)', fontSize: 12 }}>
        Cancel anytime in Settings. All purchases non-refundable.
      </p>
    </div>
  )
}