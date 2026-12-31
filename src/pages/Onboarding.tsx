import React, { useRef, useState } from 'react'
import { useStore } from '../store'

const QUESTIONS = [
  { id: 'skill', q: 'What is your guitar skill level?', opts: ['Beginner', 'Intermediate', 'Advanced'] },
  { id: 'goal', q: 'What do you want to do?', opts: ['Learn new songs', 'Practice chords', 'Write songs', 'Teach students'] },
  { id: 'genre', q: 'Favorite genre?', opts: ['Pop', 'Rock', 'Country', 'Indie', 'Other'] },
]

export default function Onboarding({ onDone }: { onDone: () => void }) {
  const { user, setUser, setOnboardingDone, subscription, setSubscription } = useStore()
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState<Record<string,string>>({})
  const finishing = useRef(false)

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

  const finish = () => {
    if (finishing.current || !user) return
    finishing.current = true
    setUser({ ...user, onboarded: true, answers })
    // Start the 3-day trial once for a new account. Keep any existing plan.
    if (!subscription.active && !subscription.trial && !subscription.adFree && subscription.plan === 'free') {
      const end = Date.now() + 3*24*60*60*1000
      setSubscription({ active: false, trial: true, trialEnds: end, plan: 'unlimited', adFree: true, adFreeEnds: end })
    }
    setOnboardingDone(true)
    onDone()
  }

  return (
    <div className="onboard">
      <h2>You are ready to play</h2>
      <p style={{ color: 'var(--muted)' }}>Your answers help us pick songs and tips for you.</p>
      <div className="spacer" />
      <button className="btn btn-primary btn-block" onClick={finish}>Start free trial</button>
    </div>
  )
}
