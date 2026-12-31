import React, { useState, useRef, useEffect, useCallback } from 'react'
import AdBanner from '../components/AdBanner'

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

// Standard guitar tuning (low to high): E2 A2 D3 G3 B3 E4
const STRINGS = [
  { name: 'E2', freq: 82.41 },
  { name: 'A2', freq: 110.0 },
  { name: 'D3', freq: 146.83 },
  { name: 'G3', freq: 196.0 },
  { name: 'B3', freq: 246.94 },
  { name: 'E4', freq: 329.63 },
]

function autoCorrelate(buf: Float32Array, sampleRate: number): number {
  const size = buf.length
  let rms = 0
  for (let i = 0; i < size; i++) rms += buf[i] * buf[i]
  rms = Math.sqrt(rms / size)
  if (rms < 0.015) return -1

  // Trim leading/trailing silence using a threshold.
  let r1 = 0
  let r2 = size - 1
  const thres = 0.2
  for (let i = 0; i < size / 2; i++) {
    if (Math.abs(buf[i]) < thres) { r1 = i; break }
  }
  for (let i = 1; i < size / 2; i++) {
    if (Math.abs(buf[size - i]) < thres) { r2 = size - i; break }
  }
  const trimmed = buf.slice(r1, r2)
  const n = trimmed.length
  if (n < 256) return -1

  const c = new Array(n).fill(0)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n - i; j++) {
      c[i] += trimmed[j] * trimmed[j + i]
    }
  }

  // Find the first dip, then the peak after it.
  let d = 0
  while (d < n - 1 && c[d] > c[d + 1]) d++
  let maxval = -1
  let maxpos = -1
  for (let i = d; i < n; i++) {
    if (c[i] > maxval) { maxval = c[i]; maxpos = i }
  }
  if (maxpos <= 0) return -1

  // Parabolic interpolation for finer period.
  let T0 = maxpos
  const x1 = c[T0 - 1] ?? c[T0]
  const x2 = c[T0]
  const x3 = c[T0 + 1] ?? c[T0]
  const a = (x1 + x3 - 2 * x2) / 2
  const b = (x3 - x1) / 2
  if (a !== 0) T0 = T0 - b / (2 * a)

  const freq = sampleRate / T0
  // Guitar range: ~70 Hz (low E) to ~1400 Hz (high E harmonic).
  if (freq < 70 || freq > 1400) return -1
  return freq
}

function freqToNote(freq: number): { note: string; cents: number; midi: number } {
  const midi = 12 * (Math.log(freq / 440) / Math.log(2)) + 69
  const rounded = Math.round(midi)
  const note = NOTES[((rounded % 12) + 12) % 12]
  const oct = Math.floor(rounded / 12) - 1
  const cents = Math.round((midi - rounded) * 100)
  return { note: `${note}${oct}`, cents, midi: rounded }
}

function nearestString(freq: number): { name: string; freq: number; cents: number } | null {
  if (freq <= 0) return null
  let best: { name: string; freq: number; cents: number } | null = null
  let bestDist = Infinity
  for (const s of STRINGS) {
    const cents = 1200 * (Math.log(freq / s.freq) / Math.log(2))
    const dist = Math.abs(cents)
    if (dist < bestDist) {
      bestDist = dist
      best = { name: s.name, freq: s.freq, cents: Math.round(cents) }
    }
  }
  return best
}

export default function TunerPage() {
  const [running, setRunning] = useState(false)
  const [freq, setFreq] = useState<number>(0)
  const [note, setNote] = useState<string>('--')
  const [cents, setCents] = useState<number>(0)
  const [target, setTarget] = useState<string | null>(null) // selected string name
  const [error, setError] = useState<string | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const rafRef = useRef<number | null>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const stop = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {})
      audioCtxRef.current = null
    }
    analyserRef.current = null
    setRunning(false)
  }, [])

  const start = async () => {
    setError(null)
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone is not supported in this browser.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      streamRef.current = stream
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
      audioCtxRef.current = ctx
      const src = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 4096
      analyser.smoothingTimeConstant = 0.8
      src.connect(analyser)
      analyserRef.current = analyser
      setRunning(true)

      const buf = new Float32Array(analyser.fftSize)
      let lastFreq = 0
      const loop = () => {
        const a = analyserRef.current
        const c = audioCtxRef.current
        if (!a || !c) return
        a.getFloatTimeDomainData(buf)
        const f = autoCorrelate(buf, c.sampleRate)
        if (f > 0) {
          // Smooth frequency to reduce jitter.
          lastFreq = lastFreq > 0 ? lastFreq * 0.6 + f * 0.4 : f
          setFreq(Math.round(lastFreq * 10) / 10)
          const { note: n, cents: cs } = freqToNote(lastFreq)
          setNote(n)
          setCents(cs)
        } else {
          // Keep last reading briefly; if silence persists, reset.
          // (No reset here; the next valid reading overwrites.)
        }
        rafRef.current = requestAnimationFrame(loop)
      }
      loop()
    } catch (e: any) {
      setError(e?.message || 'Microphone access denied or unavailable.')
      stop()
    }
  }

  useEffect(() => () => stop(), [stop])

  const inTune = freq > 0 && Math.abs(cents) <= 5

  const selectedString = target ? STRINGS.find((s) => s.name === target) : null
  const targetCents = selectedString && freq > 0
    ? Math.round(1200 * (Math.log(freq / selectedString.freq) / Math.log(2)))
    : cents
  const displayCents = selectedString ? targetCents : cents

  const nearest = !target && freq > 0 ? nearestString(freq) : null

  const needlePos = 50 + Math.max(-50, Math.min(50, displayCents))

  return (
    <div>
      <div className="topbar"><span className="title">Guitar Tuner</span></div>
      <AdBanner placement="tuner" />
      <div className="tuner-display">
        <div className="tuner-note" style={{ color: inTune ? 'var(--green)' : 'var(--accent)' }}>{note}</div>
        <div className="tuner-cents">
          {freq > 0 ? `${freq} Hz` : '—'} · {displayCents > 0 ? '+' : ''}{displayCents} cents
          {inTune && <span style={{ color: 'var(--green)', marginLeft: 6 }}>✓ in tune</span>}
        </div>
        <div className="tuner-gauge">
          <div className="needle" style={{ left: `${needlePos}%`, background: inTune ? 'var(--green)' : 'var(--accent)' }} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)' }}>
          <span>flat</span><span>in tune</span><span>sharp</span>
        </div>

        <div className="spacer" />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center', marginBottom: 12 }}>
          {STRINGS.map((s) => (
            <button
              key={s.name}
              className={`chip ${target === s.name ? 'active' : ''}`}
              onClick={() => setTarget(target === s.name ? null : s.name)}
            >
              {s.name}
            </button>
          ))}
        </div>
        {target && (
          <p style={{ color: 'var(--muted)', fontSize: 12, margin: '0 0 12px' }}>
            Target: {selectedString?.name} ({selectedString?.freq} Hz)
          </p>
        )}
        {!target && nearest && (
          <p style={{ color: 'var(--muted)', fontSize: 12, margin: '0 0 12px' }}>
            Nearest string: {nearest.name} ({nearest.freq} Hz)
          </p>
        )}

        {!running ? (
          <button className="btn btn-primary btn-block" onClick={start}>Start tuner</button>
        ) : (
          <button className="btn btn-secondary btn-block" onClick={stop}>Stop</button>
        )}
        {error && <p style={{ color: '#e74c3c', fontSize: 12, marginTop: 12 }}>{error}</p>}
        <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: 16 }}>
          Standard tuning: E A D G B E. Play one string at a time.
        </p>
      </div>
    </div>
  )
}