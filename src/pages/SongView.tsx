import React, { useState, useEffect, useRef } from 'react'
import { useStore } from '../store'
import { SONGS } from '../data/songs'
import { transposeChord, chordFrets } from '../chords'
import { hasAccess } from '../store'
import ChordDiagram from '../components/ChordDiagram'
import AdBanner from '../components/AdBanner'

export default function SongView({ songId, extraSongs, onBack, showToast, requireAccess }: any) {
  const { pushHistory, toggleSaved, saved, subscription } = useStore()
  const song = SONGS.find(s => s.id === songId) || extraSongs?.[songId]
  const [transpose, setTranspose] = useState(0)
  const [capo, setCapo] = useState(song?.capo ?? 0)
  const [playing, setPlaying] = useState(false)
  const [pos, setPos] = useState(0) // seconds, driven by audio or timer
  const [speed, setSpeed] = useState(1)
  const [loopStart, setLoopStart] = useState<number | null>(null)
  const [loopEnd, setLoopEnd] = useState<number | null>(null)
  const [showDiagrams, setShowDiagrams] = useState(true)
  const scrollRef = useRef<HTMLDivElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)

  useEffect(() => { if (song) pushHistory(song.id) }, [song])

  // Set up audio element when song changes
  useEffect(() => {
    const audio = audioRef.current
    if (!audio || !song?.audioUrl) {
      // fallback: hide timer, stop audio
      setPlaying(false)
      return
    }
    audio.src = song.audioUrl
    audio.load()
    // listen for playback position changes
    const onTimeUpdate = () => {
      let t = audio.currentTime
      if (loopStart !== null && loopEnd !== null && t >= loopEnd) {
        audio.currentTime = loopStart
        t = loopStart
      }
      if (t >= (song.durationSec || 1)) {
        setPlaying(false)
        t = (song.durationSec || 1)
      }
      setPos(t)
    }
    const onEnded = () => {
      setPlaying(false)
      setPos(song.durationSec || 0)
    }
    audio.addEventListener('timeupdate', onTimeUpdate)
    audio.addEventListener('ended', onEnded)
    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate)
      audio.removeEventListener('ended', onEnded)
    }
  }, [song?.id, song?.audioUrl, loopStart, loopEnd])

  // keep speed in sync with audio playbackRate
  useEffect(() => {
    const audio = audioRef.current
    if (audio && song?.audioUrl) {
      audio.playbackRate = speed
    }
  }, [speed, song?.audioUrl])

  // timer fallback when no audio (library songs without audioUrl)
  useEffect(() => {
    if (!playing || !song || song.audioUrl) return
    const id = setInterval(() => {
      setPos(p => {
        let next = p + 0.5 * speed
        const dur = song.durationSec || 120
        if (loopStart !== null && loopEnd !== null && next >= loopEnd) next = loopStart
        if (next >= dur) { setPlaying(false); return dur }
        return next
      })
    }, 500)
    return () => clearInterval(id)
  }, [playing, speed, loopStart, loopEnd, song, song?.audioUrl])

  // auto-scroll
  useEffect(() => {
    const lines = (scrollRef.current?.querySelectorAll('[data-line]') || []) as NodeListOf<HTMLElement>
    let target: HTMLElement | null = null
    lines.forEach(l => {
      const t = Number(l.dataset.time || 0)
      if (t <= pos) target = l
    })
    if (target) (target as any).scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [pos])

  if (!song) return <div className="empty">Song not found.</div>

  const displayChords = (c: string) => transposeChord(c, transpose)

  const currentLineIdx = song.lyrics.reduce((acc: number, l: any, i: number) => (l.time <= pos ? i : acc), 0)

  const togglePlay = () => {
    if (!hasAccess(subscription)) { requireAccess(() => {}); return }
    if (song.audioUrl) {
      // audio playback
      const audio = audioRef.current
      if (!audio) return
      if (playing) {
        audio.pause()
        setPlaying(false)
      } else {
        audio.playbackRate = speed
        audio.play().then(() => setPlaying(true)).catch(() => {})
      }
    } else {
      // timer fallback
      setPlaying(p => !p)
    }
  }

  const reset = () => {
    setPlaying(false)
    setPos(0)
    const audio = audioRef.current
    if (audio) { audio.pause(); audio.currentTime = 0 }
  }

  const setLoop = () => {
    if (loopStart === null) { setLoopStart(pos); showToast('Loop start set') }
    else if (loopEnd === null) { setLoopEnd(pos); showToast('Loop end set') }
    else { setLoopStart(null); setLoopEnd(null); showToast('Loop cleared') }
  }

  const uniqueChords = Array.from(new Set(song.chords.map((c: string) => displayChords(c)))) as string[]

  return (
    <div>
      <div className="topbar">
        <button className="iconbtn" onClick={onBack}>←</button>
        <span className="title" style={{ fontSize: 14 }}>{song.title}</span>
        <button className="iconbtn" onClick={() => toggleSaved(song.id)} style={{ color: saved.includes(song.id) ? 'var(--accent)' : 'inherit' }}>
          {saved.includes(song.id) ? '♥' : '♡'}
        </button>
      </div>

      <AdBanner placement="song" />
      <div style={{ padding: '8px 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 56, height: 56, borderRadius: 10, background: 'var(--card2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28 }}>🎵</div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 18 }}>{song.title}</div>
            <div style={{ color: 'var(--muted)', fontSize: 14 }}>{song.artist}</div>
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              <span className={`badge ${song.difficulty.toLowerCase()}`}>{song.difficulty}</span>
              <span className="badge">{song.duration}</span>
              {capo > 0 && <span className="badge">Capo {capo}</span>}
            </div>
          </div>
        </div>
      </div>

      <audio ref={audioRef} style={{ display: 'none' }} />
      {/* Transport */}
      <div className="card">
        <div className="progressbar"><div style={{ width: `${(pos / (song.durationSec || 1)) * 100}%` }} /></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
          <span>{fmt(pos)}</span><span>{song.duration}</span>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12, justifyContent: 'center' }}>
          <button className="btn btn-secondary" onClick={reset}>⏮</button>
          <button className="btn btn-primary" onClick={togglePlay}>{playing ? '⏸' : '▶'}</button>
          <button className="btn btn-secondary" onClick={setLoop}>{loopStart===null ? '🔁 Loop' : loopEnd===null ? 'Set end' : 'Clear loop'}</button>
        </div>
        <div style={{ marginTop: 12 }}>
          <label style={{ fontSize: 13, color: 'var(--muted)' }}>Speed: {speed.toFixed(2)}x</label>
          <input type="range" min="0.5" max="1.5" step="0.05" value={speed} onChange={e=>setSpeed(Number(e.target.value))} style={{ width: '100%' }} />
        </div>
      </div>

      {/* Controls */}
      <div className="card">
        <div className="toggle">
          <span>Transpose: {transpose > 0 ? '+' : ''}{transpose}</span>
          <div>
            <button className="btn btn-secondary" style={{ padding: '4px 10px' }} onClick={() => setTranspose((t: number) => t-1)}>−</button>
            <button className="btn btn-secondary" style={{ padding: '4px 10px', marginLeft: 4 }} onClick={() => setTranspose((t: number) => t+1)}>+</button>
          </div>
        </div>
        <div className="toggle">
          <span>Capo: {capo}</span>
          <div>
            <button className="btn btn-secondary" style={{ padding: '4px 10px' }} onClick={() => setCapo((c: number) => Math.max(0, c-1))}>−</button>
            <button className="btn btn-secondary" style={{ padding: '4px 10px', marginLeft: 4 }} onClick={() => setCapo((c: number) => Math.min(12, c+1))}>+</button>
          </div>
        </div>
        <div className="toggle">
          <span>Show chord diagrams</span>
          <button className={`chip ${showDiagrams?'active':''}`} onClick={() => setShowDiagrams(d=>!d)}>{showDiagrams?'On':'Off'}</button>
        </div>
      </div>

      {/* Lyrics + chords */}
      <div className="card">
        <h3>Chords & Lyrics</h3>
        <div ref={scrollRef} style={{ maxHeight: 300, overflowY: 'auto' }}>
          {song.lyrics.map((l: any, i: number) => (
            <div key={i} data-line data-time={l.time} style={{ padding: '8px 4px', borderRadius: 6, background: i === currentLineIdx ? 'rgba(255,107,53,0.15)' : 'transparent' }}>
              {l.chord && <span className="chordtag">{displayChords(l.chord)}</span>}
              <span className="lyric">{l.text}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Chord diagrams */}
      {showDiagrams && (
        <div className="card">
          <h3>Chord shapes</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap' }}>
            {uniqueChords.map((c: string) => (
              <div key={c} style={{ textAlign: 'center', margin: 8 }}>
                <ChordDiagram chord={c} />
                <div style={{ fontSize: 13, marginTop: 4, fontWeight: 600 }}>{c}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Links */}
      <div className="card">
        <h3>Song info</h3>
        <div style={{ color: 'var(--muted)', fontSize: 14 }}>
          <div>Chords: {song.chords.join(', ')}</div>
          <div style={{ marginTop: 6 }}>Capo on fret {song.capo ?? 0} is popular for this song.</div>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          {song.spotifyUrl && <a className="btn btn-secondary" href={song.spotifyUrl} target="_blank" rel="noopener">🎧 Spotify</a>}
          {song.youtubeUrl && <a className="btn btn-secondary" href={song.youtubeUrl} target="_blank" rel="noopener">▶ YouTube</a>}
        </div>
      </div>

      {/* Full arrangement upsell */}
      <div className="card" style={{ background: 'linear-gradient(135deg,#2a1f1a,#1a1f2b)', border: '1px solid var(--accent)' }}>
        <h3>Full arrangement in the app</h3>
        <p style={{ color: 'var(--muted)', margin: '4px 0 12px' }}>Get the complete chord chart synced to the music, auto-scroll, and a built-in guitar tuner.</p>
        <button className="btn btn-primary btn-block" onClick={() => {}}>Download on App Store</button>
      </div>
    </div>
  )
}

function fmt(s: number) {
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${sec.toString().padStart(2, '0')}`
}