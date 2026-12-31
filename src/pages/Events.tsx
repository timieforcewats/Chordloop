import React from 'react'
import { HOLIDAY_SONGS } from '../data/songs'
import AdBanner from '../components/AdBanner'

export default function Events({ onOpenSong }: any) {
  return (
    <div>
      <div className="topbar"><span className="title">Events</span></div>
      <AdBanner placement="events" />
      <div className="card eventcard">
        <h3>🎄 Holiday Classics</h3>
        <p style={{ color: 'var(--muted)', margin: '4px 0 12px' }}>Learn the chords to Christmas classics and play along on Chordloom.</p>
        {HOLIDAY_SONGS.map((s, i) => (
          <div key={i} className="songrow" style={{ background: 'transparent', border: 'none', padding: '8px 0' }}>
            <div style={{ width: 40, height: 40, borderRadius: 8, background: 'var(--card2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>🎁</div>
            <div className="meta">
              <div className="title">{s.title}</div>
              <div className="artist">{s.artist}</div>
            </div>
            <span className={`badge ${s.difficulty.toLowerCase()}`}>{s.difficulty}</span>
          </div>
        ))}
      </div>
      <div className="card">
        <h3>Challenges</h3>
        <p style={{ color: 'var(--muted)', fontSize: 13 }}>Complete a song each day to keep your streak. (Coming soon)</p>
      </div>
    </div>
  )
}