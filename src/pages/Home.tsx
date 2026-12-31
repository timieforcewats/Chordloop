import React, { useState } from 'react'
import { useStore } from '../store'
import AdBanner from '../components/AdBanner'
import { SONGS, TOP_CHARTS } from '../data/songs'
import type { Song } from '../types'

export default function Home({ onOpenSong, onGo, showToast, requireAccess }: any) {
  const { history, saved, toggleSaved } = useStore()
  const [q, setQ] = useState('')

  const filtered = q.trim()
    ? SONGS.filter(s => (s.title + ' ' + s.artist).toLowerCase().includes(q.toLowerCase()))
    : null

  const recentSongs = history.map(id => SONGS.find(s => s.id === id)).filter(Boolean) as Song[]

  return (
    <div>
      <AdBanner placement="home" />
      <div className="topbar">
        <span className="title">Chordloom · Play Guitar</span>
        <button className="iconbtn" onClick={() => onGo('events')}>🎉</button>
      </div>

      <div className="searchbar" style={{ margin: '12px 0' }}>
        <span>🔍</span>
        <input placeholder="Search songs and artists…" value={q} onChange={e=>setQ(e.target.value)} />
      </div>

      {filtered ? (
        <div>
          <h3 style={{ margin: '8px 0' }}>Results</h3>
          {filtered.length === 0 && <div className="empty">No songs found.</div>}
          {filtered.map(s => <SongRow key={s.id} song={s} onOpen={onOpenSong} saved={saved.includes(s.id)} onToggle={()=>toggleSaved(s.id)} />)}
        </div>
      ) : (
        <>
          {recentSongs.length > 0 && (
            <>
              <h3 style={{ margin: '8px 0' }}>Recently played</h3>
              {recentSongs.slice(0,4).map(s => <SongRow key={s.id} song={s} onOpen={onOpenSong} saved={saved.includes(s.id)} onToggle={()=>toggleSaved(s.id)} />)}
            </>
          )}
          <h3 style={{ margin: '12px 0 8px' }}>Top Charts</h3>
          {TOP_CHARTS.map(s => <SongRow key={s.id} song={s} onOpen={onOpenSong} saved={saved.includes(s.id)} onToggle={()=>toggleSaved(s.id)} />)}

          <div className="card eventcard" style={{ marginTop: 16 }} onClick={() => onGo('events')}>
            <h3>🎄 Holiday Classics</h3>
            <p style={{ color: 'var(--muted)', margin: 0 }}>Learn the chords to Christmas classics and play along on Chordloom.</p>
          </div>

          <div className="card" style={{ marginTop: 8 }}>
            <h3>Play any song</h3>
            <p style={{ color: 'var(--muted)', margin: '4px 0 12px' }}>Paste a YouTube link or upload your own audio to get instant chords.</p>
            <button className="btn btn-primary btn-block" onClick={() => onGo('upload')}>Add a song</button>
          </div>
        </>
      )}
    </div>
  )
}

function SongRow({ song, onOpen, saved, onToggle }: any) {
  return (
    <div className="songrow" onClick={() => onOpen(song.id)}>
      <div style={{ width: 44, height: 44, borderRadius: 8, background: 'var(--card2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>🎵</div>
      <div className="meta">
        <div className="title">{song.title}</div>
        <div className="artist">{song.artist}</div>
      </div>
      <div className="dur">{song.duration}</div>
      <button onClick={(e) => { e.stopPropagation(); onToggle() }} style={{ fontSize: 18, color: saved ? 'var(--accent)' : 'var(--muted)' }}>
        {saved ? '♥' : '♡'}
      </button>
    </div>
  )
}