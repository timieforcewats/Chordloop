import React from 'react'
import { chordFrets } from '../chords'

export default function ChordDiagram({ chord }: { chord: string }) {
  const frets = chordFrets(chord)
  const numFrets = 4
  const w = 80, h = 100
  const padX = 12, padY = 16
  const stringSpacing = (w - padX*2) / 5
  const fretSpacing = (h - padY*2 - 10) / numFrets

  // find base fret (if any fret > 4)
  const maxFret = Math.max(...frets.filter(f=>f>0))
  const baseFret = maxFret > numFrets ? Math.min(...frets.filter(f=>f>0)) : 1
  const displayFrets = frets.map(f => f === -1 ? -1 : (f === 0 ? 0 : f - baseFret + 1))

  const dots: { string: number; fret: number }[] = []
  displayFrets.forEach((f, si) => {
    if (f > 0) dots.push({ string: si, fret: f })
  })

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      {/* nut or fret number */}
      {baseFret > 1 && <text x={2} y={padY - 4} fontSize="9" fill="#333">{baseFret}</text>}
      {baseFret === 1 && <rect x={padX} y={padY - 3} width={w - padX*2} height={3} fill="#333" />}
      {/* strings */}
      {[0,1,2,3,4,5].map(si => (
        <line key={si} x1={padX + si*stringSpacing} y1={padY} x2={padX + si*stringSpacing} y2={padY + numFrets*fretSpacing} stroke="#999" strokeWidth={1} />
      ))}
      {/* frets */}
      {[0,1,2,3,4].map(fi => (
        <line key={fi} x1={padX} y1={padY + fi*fretSpacing} x2={w-padX} y2={padY + fi*fretSpacing} stroke="#999" strokeWidth={1} />
      ))}
      {/* muted/open markers */}
      {displayFrets.map((f, si) => {
        if (f === -1) return <text key={si} x={padX + si*stringSpacing} y={padY - 6} fontSize="10" textAnchor="middle" fill="#333">x</text>
        if (f === 0) return <circle key={si} cx={padX + si*stringSpacing} cy={padY - 6} r={3} fill="none" stroke="#333" strokeWidth={1} />
        return null
      })}
      {/* dots */}
      {dots.map((d, i) => (
        <circle key={i} cx={padX + d.string*stringSpacing} cy={padY + (d.fret - 0.5)*fretSpacing} r={5} fill="#333" />
      ))}
    </svg>
  )
}