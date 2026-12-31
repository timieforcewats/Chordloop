import React, { useState, useRef } from 'react'
import { analyzeFile, analyzeUrl } from '../audioAnalysis'
import type { Song } from '../types'
import AdBanner from '../components/AdBanner'

export default function Upload({ onOpenSong, showToast, requireAccess }: any) {
  const [ytUrl, setYtUrl] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [progress, setProgress] = useState(0)
  const [detected, setDetected] = useState<Song | null>(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const audioUrlRef = useRef<string | null>(null)

  const runAnalysis = (label: string, task: (onProgress: (p: number, s: string) => void) => Promise<any>) => {
    requireAccess(async () => {
      setBusy(true)
      setStatus('Preparing audio…')
      setProgress(5)
      setDetected(null)
      try {
        const result = await task((p, s) => { setProgress(p); setStatus(s) })
        const song: Song = {
          id: 'det-' + Date.now(),
          title: result.title || label,
          artist: result.artist || 'Detected',
          duration: result.duration,
          durationSec: result.durationSec,
          difficulty: result.difficulty,
          chords: result.chords,
          lyrics: result.lyrics,
          source: result.source,
          audioUrl: audioUrlRef.current || undefined,
        }
        setDetected(song)
        showToast('Chords ready!')
      } catch (e: any) {
        setStatus(null)
        setProgress(0)
        showToast(e?.message || 'Analysis failed')
      } finally {
        setBusy(false)
      }
    })
  }

  const handleYt = () => {
    if (!ytUrl.trim()) { showToast('Paste a YouTube link'); return }
    const url = ytUrl.trim()
    audioUrlRef.current = /youtube\.com|youtu\.be/.test(url) ? null : url
    runAnalysis('YouTube: ' + url.slice(0, 30), (onProgress) => analyzeUrl(url, onProgress))
  }

  const handleFile = (f: File) => {
    audioUrlRef.current = URL.createObjectURL(f)
    runAnalysis(f.name.replace(/\.[^.]+$/, ''), (onProgress) => analyzeFile(f, onProgress))
  }

  return (
    <div>
      <div className="topbar"><span className="title">Add a song</span></div>
      <AdBanner placement="add" />

      <div className="card">
        <h3>YouTube Integration</h3>
        <p style={{ color: 'var(--muted)', fontSize: 13 }}>Paste a YouTube music link. In-browser analysis needs the audio file; YouTube audio cannot be read directly, so download the audio and upload it below for real chord detection.</p>
        <input className="input" placeholder="https://www.youtube.com/watch?v=…" value={ytUrl} onChange={e=>setYtUrl(e.target.value)} style={{ marginBottom: 10 }} />
        <button className="btn btn-primary btn-block" onClick={handleYt} disabled={busy}>Get chords from YouTube</button>
      </div>

      <div className="card">
        <h3>File Upload</h3>
        <p style={{ color: 'var(--muted)', fontSize: 13 }}>Upload your own audio files (MP3, WAV, M4A) for real chord detection via Web Audio analysis.</p>
        <input ref={fileRef} type="file" accept="audio/*,.mp3,.wav,.m4a" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f) }} />
        <button className="btn btn-secondary btn-block" onClick={() => fileRef.current?.click()} disabled={busy}>Choose audio file</button>
      </div>

      {status && (
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="spinner" />
            <div>
              <div style={{ fontWeight: 600 }}>{status}</div>
              <div className="progressbar" style={{ width: 200, marginTop: 6 }}>
                <div style={{ width: `${progress}%` }} />
              </div>
            </div>
          </div>
        </div>
      )}

      {detected && (
        <div className="card">
          <h3>Chords ready</h3>
          <p>{detected.title}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '8px 0' }}>
            {detected.chords.map((c, i) => <span key={i} className="chip">{c}</span>)}
          </div>
          <button className="btn btn-primary btn-block" onClick={() => onOpenSong(detected.id, detected)}>Open chart</button>
        </div>
      )}
    </div>
  )
}
