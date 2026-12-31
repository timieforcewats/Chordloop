import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getAnalytics, isSupported } from 'firebase/analytics'

// Firebase web config is public by design. Keep the real security in Firebase rules
// and in the list of authorized domains in the Firebase console.
const firebaseConfig = {
  apiKey: 'AIzaSyCZJygE4AlAAffrR4TeohdhfQLY_U3xu4k',
  authDomain: 'chordloop-33cb9.firebaseapp.com',
  projectId: 'chordloop-33cb9',
  storageBucket: 'chordloop-33cb9.firebasestorage.app',
  messagingSenderId: '267174501000',
  appId: '1:267174501000:web:3c393b139e73c90ac89d3d',
  measurementId: 'G-QE4HM00TH1',
}

export const firebaseApp = initializeApp(firebaseConfig)
export const auth = getAuth(firebaseApp)

// Analytics is optional. Some browsers and test tools do not support it.
isSupported()
  .then((ok) => {
    if (ok) getAnalytics(firebaseApp)
  })
  .catch(() => {
    // Analytics is not available. The app works without it.
  })
