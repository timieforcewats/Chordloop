// Helpers for Firebase sign-in: email and password, phone number, and Google.
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth'
import { auth } from './firebase'

export type AuthProviderId = 'password' | 'phone' | 'google.com' | 'unknown'

export function providerLabel(user: FirebaseUser): string {
  const ids = user.providerData.map((p) => p.providerId)
  if (ids.includes('phone')) return 'Phone'
  if (ids.includes('google.com')) return 'Google'
  if (ids.includes('password')) return 'Email'
  return 'Account'
}

export function firebaseDisplayName(user: FirebaseUser): string {
  if (user.displayName) return user.displayName
  if (user.email) return user.email.split('@')[0]
  if (user.phoneNumber) return user.phoneNumber
  return 'Guitarist'
}

export function authErrorMessage(err: any): string {
  const code = typeof err?.code === 'string' ? err.code : ''
  switch (code) {
    case 'auth/invalid-email':
      return 'Enter a valid email address.'
    case 'auth/missing-email':
      return 'Enter your email address.'
    case 'auth/missing-password':
      return 'Enter your password.'
    case 'auth/weak-password':
      return 'Use a password with at least 6 characters.'
    case 'auth/email-already-in-use':
      return 'This email is already registered. Sign in instead.'
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email or password is not correct.'
    case 'auth/too-many-requests':
      return 'Too many tries. Wait a minute and try again.'
    case 'auth/user-disabled':
      return 'This account is disabled.'
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was closed. Try again.'
    case 'auth/popup-blocked':
      return 'The browser blocked the sign-in window. Allow pop-ups and try again.'
    case 'auth/account-exists-with-different-credential':
      return 'This email uses another sign-in method. Use that method first.'
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled in the Firebase console yet.'
    case 'auth/unauthorized-domain':
      return 'This web address is not allowed in the Firebase console.'
    case 'auth/invalid-phone-number':
      return 'Enter a valid phone number with country code, for example +14155550123.'
    case 'auth/missing-phone-number':
      return 'Enter your phone number.'
    case 'auth/invalid-verification-code':
      return 'The code is not correct. Check the SMS and try again.'
    case 'auth/code-expired':
      return 'The code expired. Send a new code.'
    case 'auth/credential-already-in-use':
      return 'This phone number is already linked to another account.'
    case 'auth/network-request-failed':
      return 'No network connection. Check your connection and try again.'
    case 'auth/requires-recent-login':
      return 'Sign in again, then try this action.'
    default:
      return 'Sign-in failed. Try again.'
  }
}

export async function signInEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim(), password)
}

export async function signUpEmail(name: string, email: string, password: string) {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password)
  const cleanName = name.trim()
  if (cleanName) {
    await updateProfile(cred.user, { displayName: cleanName }).catch(() => {})
  }
  return cred
}

export async function resetPassword(email: string) {
  await sendPasswordResetEmail(auth, email.trim())
}

export async function signInGoogle() {
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  return signInWithPopup(auth, provider)
}

export async function signOutUser() {
  await signOut(auth)
}
