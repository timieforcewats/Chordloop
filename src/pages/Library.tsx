import React, { useState } from 'react'
import { useStore } from '../store'
import { SONGS } from '../data/songs'
import AdBanner from '../components/AdBanner'

export default function Library({ onOpenSong }: any) {
  const { saved } = useStore()
  const [tab, setTab] = useState<'charts' | 'saved'>('charts')

  const savedSongs = saved.map(id => SONGS.find(s => s.id === id)).filter(Boolean)

  return (
    <div>
      <div className="topbar"><span className="title">Library</span></div>
      <AdBanner placement="charts" />
      <div style={{ display: 'flex', gap: 8, margin: '12px 0' }}>
        <button className={`chip ${tab==='charts'?'active':''}`} onClick={() => setTab('charts')}>Top Charts</button>
        <button className={`chip ${tab==='saved'?'active':''}`} onClick={() => setTab('saved')}>Saved</button>
      </div>

      {tab === 'charts' && SONGS.map(s => (
        <div key={s.id} className="songrow" onClick={() => onOpenSong(s.id)}>
          <div style={{ width: 44, height: 44, borderRadius: 8, background: 'var(--card2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>📈</div>
          <div className="meta">
            <div className="title">{s.title}</div>
            <div className="artist">{s.artist}</div>
          </div>
          <span className={`badge ${s.difficulty.toLowerCase()}`}>{s.difficulty}</span>
        </div>
      ))}

      {tab === 'saved' && (
        savedSongs.length === 0 ? <div className="empty">No saved songs yet. Tap ♡ to save.</div> :
        savedSongs.map((s: any) => (
          <div key={s.id} className="songrow" onClick={() => onOpenSong(s.id)}>
            <div style={{ width: 44, height: 44, borderRadius: 8, background: 'var(--card2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>♥</div>
            <div className="meta">
              <div className="title">{s.title}</div>
              <div className="artist">{s.artist}</div>
            </div>
            <div className="dur">{s.duration}</div>
          </div>
        ))
      )}
    </div>
  )
}