import React, { useState } from 'react'
import { useStore, clearUserData } from '../store'
import { openBillingPortal } from '../stripe'

export default function Settings({ onGo, showToast }: any) {
  const { user, subscription, setSubscription, signOutApp } = useStore()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [billingBusy, setBillingBusy] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  const manageBilling = async () => {
    const customerId = subscription.stripeCustomerId
    if (!customerId || billingBusy) return
    setBillingBusy(true)
    try {
      const url = await openBillingPortal(customerId)
      window.location.assign(url)
    } catch (e: any) {
      showToast(e?.message || 'Could not open the billing portal. Try again later.')
      setBillingBusy(false)
    }
  }

  const cancelSub = () => {
    setSubscription({ active: false, trial: false, plan: 'free', adFree: false })
    showToast('Subscription cancelled')
  }
  const cancelAdFree = () => {
    setSubscription({ ...subscription, adFree: false, plan: subscription.active ? 'unlimited' : 'free' })
    showToast('Ad-Free cancelled')
  }

  const signOutNow = async () => {
    if (signingOut) return
    setSigningOut(true)
    try {
      await signOutApp()
    } catch {
      showToast('Could not sign out. Try again.')
      setSigningOut(false)
    }
  }

  // Remove this user's data on this device, then sign out of Firebase.
  const deleteAccount = async () => {
    if (!user) return
    clearUserData(user.uid)
    setSubscription({ active: false, trial: false, plan: 'free', adFree: false })
    setConfirmDelete(false)
    try {
      await signOutApp()
    } catch {
      showToast('Could not sign out. Try again.')
    }
  }

  return (
    <div>
      <div className="topbar"><span className="title">Settings</span></div>

      <div className="card">
        <h3>Account</h3>
        {user ? (
          <>
            <div style={{ color: 'var(--muted)', fontSize: 14 }}>Name: {user.name}</div>
            {user.email && <div style={{ color: 'var(--muted)', fontSize: 14 }}>Email: {user.email}</div>}
            {user.phone && <div style={{ color: 'var(--muted)', fontSize: 14 }}>Phone: {user.phone}</div>}
            <div style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 12 }}>Signed in with: {user.provider}</div>
            <button className="btn btn-secondary btn-block" onClick={signOutNow} disabled={signingOut}>
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </>
        ) : (
          <div style={{ color: 'var(--muted)', fontSize: 14 }}>Not signed in</div>
        )}
      </div>

      <div className="card">
        <h3>Subscription</h3>
        <div style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 8 }}>
          Plan: {subscription.plan === 'unlimited' ? 'Chordloom Unlimited' : subscription.plan === 'adfree' ? 'Ad-Free' : 'Free'}
        </div>
        <div style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 8 }}>
          Status: {subscription.active ? 'Active' : subscription.trial ? 'Trial' : subscription.adFree ? 'Ad-Free active' : 'Inactive'}
        </div>
        <div style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 12 }}>
          Ads: {subscription.adFree || subscription.plan === 'unlimited' ? 'Disabled' : 'Enabled'}
        </div>
        {subscription.stripeCustomerId && subscription.adFree && (
          <div style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 12 }}>
            {subscription.stripeCancelAtPeriodEnd
              ? 'Cancels at the end of the billing period'
              : subscription.stripeCurrentPeriodEnd
                ? `Renews on ${new Date(subscription.stripeCurrentPeriodEnd).toLocaleDateString()}`
                : 'Billed monthly via Stripe'}
          </div>
        )}
        {subscription.plan === 'unlimited' ? (
          <button className="btn btn-secondary btn-block" onClick={cancelSub}>Cancel subscription</button>
        ) : subscription.adFree && subscription.stripeCustomerId ? (
          <button className="btn btn-secondary btn-block" onClick={manageBilling} disabled={billingBusy}>
            {billingBusy ? 'Opening billing…' : 'Manage or cancel Ad-Free'}
          </button>
        ) : subscription.adFree ? (
          <button className="btn btn-secondary btn-block" onClick={cancelAdFree}>Cancel Ad-Free</button>
        ) : (
          <button className="btn btn-primary btn-block" onClick={() => onGo('paywall')}>Upgrade</button>
        )}
        {subscription.stripeCustomerId && !subscription.adFree && (
          <button className="btn btn-secondary btn-block" style={{ marginTop: 8 }} onClick={manageBilling} disabled={billingBusy}>
            {billingBusy ? 'Opening billing…' : 'Manage billing'}
          </button>
        )}
        {subscription.stripeCustomerId && (
          <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: 8 }}>
            Ad-Free billing is handled by Stripe. Use Manage to change your card or cancel.
          </p>
        )}
        <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: 8 }}>
          To manage your subscription on iOS: App Store → Account → Subscriptions.
        </p>
      </div>

      <div className="card">
        <h3>Support</h3>
        <p style={{ color: 'var(--muted)', fontSize: 13 }}>Questions? Email support@chordloom.com</p>
        <p style={{ color: 'var(--muted)', fontSize: 13 }}>contact@chordloom.com</p>
      </div>

      <div className="card">
        <h3>Admin</h3>
        <p style={{ color: 'var(--muted)', fontSize: 13 }}>Choose where ads show while the app is in use. Ads are saved on the server for all users. Ad-Free subscribers never see ads. Admin sign-in is required.</p>
        <button className="btn btn-secondary btn-block" onClick={() => onGo('ads')}>Manage ads</button>
      </div>

      <div className="card">
        <h3>Danger zone</h3>
        {!confirmDelete ? (
          <button className="btn btn-secondary btn-block" onClick={() => setConfirmDelete(true)}>Delete account</button>
        ) : (
          <>
            <p style={{ color: 'var(--muted)', fontSize: 13 }}>This removes your data on this device and signs you out. Continue?</p>
            <button className="btn btn-primary btn-block" onClick={deleteAccount}>Yes, delete</button>
            <button className="btn btn-secondary btn-block" style={{ marginTop: 8 }} onClick={() => setConfirmDelete(false)}>Cancel</button>
          </>
        )}
      </div>

      <div className="card">
        <h3>Legal</h3>
        <a href="https://www.chordloom.com/terms" target="_blank" rel="noopener" style={{ display: 'block', padding: '6px 0' }}>Terms of Service</a>
        <a href="https://www.chordloom.com/privacy" target="_blank" rel="noopener" style={{ display: 'block', padding: '6px 0' }}>Privacy Policy</a>
      </div>
    </div>
  )
}