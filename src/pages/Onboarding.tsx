import React, { useState } from 'react'
import { useStore } from '../store'

const QUESTIONS = [
  { id: 'skill', q: 'What is your guitar skill level?', opts: ['Beginner', 'Intermediate', 'Advanced'] },
  { id: 'goal', q: 'What do you want to do?', opts: ['Learn new songs', 'Practice chords', 'Write songs', 'Teach students'] },
  { id: 'genre', q: 'Favorite genre?', opts: ['Pop', 'Rock', 'Country', 'Indie', 'Other'] },
]

export default function Onboarding({ onDone }: { onDone: () => void }) {
  const { setUser, setOnboardingDone, setSubscription } = useStore()
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState<Record<string,string>>({})
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')

  if (step < QUESTIONS.length) {
    const q = QUESTIONS[step]
    return (
      <div className="onboard">
        <div className="spacer" />
        <h2>{q.q}</h2>
        {q.opts.map(o => (
          <button key={o} className={`option ${answers[q.id]===o?'selected':''}`} onClick={() => {
            const a = { ...answers, [q.id]: o }
            setAnswers(a)
            setTimeout(() => setStep(s => s+1), 250)
          }}>{o}</button>
        ))}
        <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 12 }}>Step {step+1} of {QUESTIONS.length}</div>
      </div>
    )
  }

  return (
    <div className="onboard">
      <h2>Create your account</h2>
      <p style={{ color: 'var(--muted)' }}>Start your 3-day free trial of Chordloom Unlimited.</p>
      <div className="spacer" />
      <input className="input" placeholder="Your name" value={name} onChange={e=>setName(e.target.value)} style={{ marginBottom: 10 }} />
      <input className="input" placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)} style={{ marginBottom: 16 }} />
      <button className="btn btn-primary btn-block" onClick={() => {
        setUser({ email: email || 'guest@chordloom.app', name: name || 'Guitarist', onboarded: true, answers })
        setSubscription({ active: false, trial: true, trialEnds: Date.now() + 3*24*60*60*1000, plan: 'unlimited', adFree: true, adFreeEnds: Date.now() + 3*24*60*60*1000 })
        setOnboardingDone(true)
        onDone()
      }}>Start free trial</button>
      <button className="btn btn-secondary btn-block" style={{ marginTop: 8 }} onClick={() => {
        setUser({ email: 'guest@chordloom.app', name: 'Guest', onboarded: true, answers })
        setOnboardingDone(true)
        onDone()
      }}>Continue as guest</button>
    </div>
  )
}