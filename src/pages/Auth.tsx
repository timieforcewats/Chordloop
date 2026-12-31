import React, { useEffect, useRef, useState } from 'react'
import {
  RecaptchaVerifier,
  signInWithPhoneNumber,
  type ConfirmationResult,
} from 'firebase/auth'
import { auth } from '../firebase'
import {
  authErrorMessage,
  resetPassword,
  signInEmail,
  signInGoogle,
  signUpEmail,
} from '../auth'

type Mode = 'signin' | 'signup'
type Method = 'email' | 'phone'

export default function Auth() {
  const [mode, setMode] = useState<Mode>('signin')
  const [method, setMethod] = useState<Method>('email')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  const [busy, setBusy] = useState<'' | 'email' | 'google' | 'phone' | 'code' | 'reset'>('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null)
  const confirmationRef = useRef<ConfirmationResult | null>(null)

  // Clear the reCAPTCHA widget when the page closes.
  useEffect(() => {
    return () => {
      try { recaptchaRef.current?.clear() } catch { /* already cleared */ }
      recaptchaRef.current = null
    }
  }, [])

  const resetMessages = () => { setError(''); setInfo('') }

  const switchMode = (m: Mode) => {
    if (busy) return
    setMode(m)
    resetMessages()
  }
  const switchMethod = (m: Method) => {
    if (busy) return
    setMethod(m)
    resetMessages()
  }

  const submitEmail = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    resetMessages()
    if (!email.trim()) return setError('Enter your email address.')
    if (mode === 'signup' && !name.trim()) return setError('Enter your name.')
    if (!password) return setError('Enter your password.')
    setBusy('email')
    try {
      if (mode === 'signup') await signUpEmail(name, email, password)
      else await signInEmail(email, password)
      // The app moves to the next screen when Firebase reports the user.
    } catch (err: any) {
      setError(authErrorMessage(err))
      setBusy('')
    }
  }

  const submitGoogle = async () => {
    if (busy) return
    resetMessages()
    setBusy('google')
    try {
      await signInGoogle()
    } catch (err: any) {
      setError(authErrorMessage(err))
      setBusy('')
    }
  }

  const submitReset = async () => {
    if (busy) return
    resetMessages()
    if (!email.trim()) return setError('Enter your email address first.')
    setBusy('reset')
    try {
      await resetPassword(email)
      setInfo('Password reset link sent. Check your email.')
    } catch (err: any) {
      setError(authErrorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const sendCode = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (busy) return
    resetMessages()
    if (!phone.trim()) return setError('Enter your phone number with country code, for example +14155550123.')
    setBusy('phone')
    try {
      if (!recaptchaRef.current) {
        recaptchaRef.current = new RecaptchaVerifier(auth, 'recaptcha-container', { size: 'invisible' })
      }
      const result = await signInWithPhoneNumber(auth, phone.trim(), recaptchaRef.current)
      confirmationRef.current = result
      setCodeSent(true)
      setInfo('Code sent. Check your SMS messages.')
    } catch (err: any) {
      setError(authErrorMessage(err))
      try { recaptchaRef.current?.clear() } catch { /* ignore */ }
      recaptchaRef.current = null
      confirmationRef.current = null
      setCodeSent(false)
    } finally {
      setBusy('')
    }
  }

  const verifyCode = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    resetMessages()
    const clean = code.replace(/\s+/g, '')
    if (!confirmationRef.current) return setError('Send a code first.')
    if (clean.length < 4) return setError('Enter the code from the SMS.')
    setBusy('code')
    try {
      await confirmationRef.current.confirm(clean)
      // The app moves to the next screen when Firebase reports the user.
    } catch (err: any) {
      setError(authErrorMessage(err))
      setBusy('')
    }
  }

  const changeNumber = () => {
    if (busy) return
    confirmationRef.current = null
    setCodeSent(false)
    setCode('')
    setInfo('')
    setError('')
  }

  return (
    <div className="auth">
      <div className="auth-hero">
        <div className="auth-logo">🎸</div>
        <h1>Chordloom</h1>
        <p>Chords, tuner, and practice in one place.</p>
      </div>

      <div className="card">
        <button className="btn btn-secondary btn-block" onClick={submitGoogle} disabled={!!busy}>
          {busy === 'google' ? 'Opening Google…' : 'Continue with Google'}
        </button>

        <div className="auth-divider"><span>or</span></div>

        <div className="auth-tabs" role="tablist" aria-label="Choose email or phone">
          <button
            type="button"
            role="tab"
            aria-selected={method === 'email'}
            className={method === 'email' ? 'active' : ''}
            onClick={() => switchMethod('email')}
            disabled={!!busy}
          >
            Email
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={method === 'phone'}
            className={method === 'phone' ? 'active' : ''}
            onClick={() => switchMethod('phone')}
            disabled={!!busy}
          >
            Phone
          </button>
        </div>

        {method === 'email' ? (
          <>
            <div className="auth-tabs auth-tabs-sub" role="tablist" aria-label="Sign in or create account">
              <button
                type="button"
                className={mode === 'signin' ? 'active' : ''}
                onClick={() => switchMode('signin')}
                disabled={!!busy}
              >
                Sign in
              </button>
              <button
                type="button"
                className={mode === 'signup' ? 'active' : ''}
                onClick={() => switchMode('signup')}
                disabled={!!busy}
              >
                Create account
              </button>
            </div>

            <form onSubmit={submitEmail} noValidate>
              {mode === 'signup' && (
                <input
                  className="input auth-field"
                  placeholder="Your name"
                  autoComplete="name"
                  value={name}
                  onChange={e => setName(e.target.value)}
                />
              )}
              <input
                className="input auth-field"
                type="email"
                placeholder="Email"
                autoComplete="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
              />
              <input
                className="input auth-field"
                type="password"
                placeholder={mode === 'signup' ? 'Password (at least 6 characters)' : 'Password'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
              <button className="btn btn-primary btn-block" type="submit" disabled={!!busy}>
                {busy === 'email'
                  ? (mode === 'signup' ? 'Creating account…' : 'Signing in…')
                  : (mode === 'signup' ? 'Create account' : 'Sign in')}
              </button>
            </form>

            {mode === 'signin' && (
              <button className="auth-link" type="button" onClick={submitReset} disabled={!!busy}>
                {busy === 'reset' ? 'Sending reset link…' : 'Forgot password?'}
              </button>
            )}
          </>
        ) : !codeSent ? (
          <form onSubmit={sendCode} noValidate>
            <input
              className="input auth-field"
              type="tel"
              placeholder="Phone number, for example +14155550123"
              autoComplete="tel"
              value={phone}
              onChange={e => setPhone(e.target.value)}
            />
            <div id="recaptcha-container" />
            <button className="btn btn-primary btn-block" type="submit" disabled={!!busy}>
              {busy === 'phone' ? 'Sending code…' : 'Send code'}
            </button>
          </form>
        ) : (
          <form onSubmit={verifyCode} noValidate>
            <p className="auth-note">We sent a code to {phone.trim()}.</p>
            <input
              className="input auth-field"
              type="text"
              inputMode="numeric"
              placeholder="6-digit code"
              autoComplete="one-time-code"
              value={code}
              onChange={e => setCode(e.target.value)}
            />
            <button className="btn btn-primary btn-block" type="submit" disabled={!!busy}>
              {busy === 'code' ? 'Checking code…' : 'Verify and sign in'}
            </button>
            <button className="auth-link" type="button" onClick={changeNumber} disabled={!!busy}>
              Use another number
            </button>
          </form>
        )}

        {error && <div className="auth-error" role="alert">{error}</div>}
        {info && <div className="auth-info" role="status">{info}</div>}
      </div>

      <p className="auth-foot">
        By continuing, you agree to the Terms of Service and Privacy Policy.
      </p>
    </div>
  )
}
