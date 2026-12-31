// Fret positions for 6 strings (low E, A, D, G, B, high e). -1 = muted, 0 = open.
export const CHORDS: Record<string, number[]> = {
  'C': [ -1, 3, 2, 0, 1, 0 ],
  'Cmaj': [ -1, 3, 2, 0, 1, 0 ],
  'D': [ -1, -1, 0, 2, 3, 2 ],
  'Dm': [ -1, -1, 0, 2, 3, 1 ],
  'E': [ 0, 2, 2, 1, 0, 0 ],
  'Em': [ 0, 2, 2, 0, 0, 0 ],
  'F': [ 1, 3, 3, 2, 1, 1 ],
  'Fm': [ 1, 3, 3, 1, 1, 1 ],
  'G': [ 3, 2, 0, 0, 0, 3 ],
  'Am': [ -1, 0, 2, 2, 1, 0 ],
  'A': [ -1, 0, 2, 2, 2, 0 ],
  'B': [ -1, 2, 4, 4, 4, 2 ],
  'Bm': [ -1, 2, 4, 4, 3, 2 ],
  'C#maj': [ -1, 4, 6, 6, 6, 4 ],
  'G#maj': [ 4, 6, 6, 5, 4, 4 ],
  'D#maj': [ -1, -1, 1, 3, 4, 3 ], // simplified
  'Fmaj': [ 1, 3, 3, 2, 1, 1 ],
  'A#m': [ -1, 1, 3, 3, 2, 1 ],
  'F#m': [ 2, 4, 4, 2, 2, 2 ],
  'Gm': [ 3, 5, 5, 3, 3, 3 ],
  'Bb': [ -1, 1, 3, 3, 3, 1 ],
  'Eb': [ -1, -1, 1, 3, 4, 3 ],
  'Ab': [ 4, 6, 6, 5, 4, 4 ],
  'Db': [ -1, 4, 6, 6, 6, 4 ],
}

export const CHORD_NAMES = Object.keys(CHORDS)

// Semitone values for roots
const ROOTS = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B']
const ROOT_ALT: Record<string,string> = { 'Db':'C#','Eb':'D#','Gb':'F#','Ab':'G#','Bb':'A#','Cb':'B' }

export function parseChord(chord: string): { root: string; quality: string } {
  // root may be like C#, Bb, C
  let root = chord.slice(0,1)
  let i = 1
  if (chord[1] === '#' || chord[1] === 'b') { root = chord.slice(0,2); i = 2 }
  const quality = chord.slice(i)
  const r = ROOT_ALT[root] || root
  return { root: r, quality }
}

export function transposeChord(chord: string, semitones: number): string {
  const { root, quality } = parseChord(chord)
  const idx = ROOTS.indexOf(root)
  if (idx === -1) return chord
  const newIdx = (idx + semitones + 120) % 12
  return ROOTS[newIdx] + quality
}

export function transposeChords(chords: string[], semitones: number): string[] {
  return chords.map(c => transposeChord(c, semitones))
}

export function chordFrets(chord: string): number[] {
  if (CHORDS[chord]) return CHORDS[chord]
  // try transpose to known? just return open C
  return CHORDS['C']
}