// Audio analysis: Gemini (primary) with local FFT chroma fallback.

import { SONGS } from './data/songs'

const ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

export interface AnalysisResult {
  title: string
  artist: string
  duration: string
  durationSec: number
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced'
  chords: string[]
  lyrics: { time: number; chord: string; text: string }[]
  source: 'youtube' | 'upload'
}

// ---------- Gemini ----------

const GEMINI_PROXY_URL = (import.meta as any).env?.VITE_GEMINI_PROXY_URL || '/api/gemini'

const PROMPT = `Analyze this audio and identify the song. Return ONLY valid JSON (no markdown, no code fences) with this shape:
{
  "title": string,
  "artist": string,
  "durationSec": number,
  "difficulty": "Beginner" | "Intermediate" | "Advanced",
  "chords": string[],
  "lyrics": [{"time": number, "chord": string, "text": string}]
}
Rules:
- chords: unique chord names in order of first appearance.
- lyrics: one entry per chord change with its timestamp in seconds; text may be empty if lyrics unknown.
- Use standard chord names (C, Cm, G7, etc.).
- difficulty must be one of Beginner, Intermediate, Advanced.`

const YOUTUBE_PROMPT = (url: string) => `Identify the song at this YouTube URL: ${url}. Provide its chord progression. Return ONLY valid JSON (no markdown) with:
{
  "title": string,
  "artist": string,
  "durationSec": number,
  "difficulty": "Beginner" | "Intermediate" | "Advanced",
  "chords": string[],
  "lyrics": [{"time": number, "chord": string, "text": string}]
}
Use standard chord names. If you cannot identify the song, still return your best guess. difficulty must be Beginner/Intermediate/Advanced.`

const YOUTUBE_FALLBACK_PROMPT = (url: string) => `Identify the song at this YouTube URL: ${url}. If you know it, provide its chord progression. Return ONLY JSON with {"title": string, "artist": string, "durationSec": number, "difficulty": "Beginner"|"Intermediate"|"Advanced", "chords": string[], "lyrics": [{"time": number, "chord": string, "text": string}]}. Use standard chord names. If you cannot identify the song or its chords, return {"title":"Unknown","artist":"Unknown","chords":[]}.`

async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer()
  const bytes = new Uint8Array(buf)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, i + chunk)
    for (let j = 0; j < sub.length; j++) binary += String.fromCharCode(sub[j])
  }
  return btoa(binary)
}

async function callGemini(parts: any[]): Promise<string> {
  const res = await fetch(GEMINI_PROXY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ parts }),
  })
  if (!res.ok) {
    const t = await res.text().catch(() => '')
    throw new Error('Gemini request failed (' + res.status + '): ' + t.slice(0, 200))
  }
  const data = await res.json()
  const text = data?.text
  if (!text) throw new Error('Gemini returned no text')
  return text
}

function normalizeDifficulty(d: any): 'Beginner' | 'Intermediate' | 'Advanced' {
  const s = String(d || '').toLowerCase()
  if (s.includes('adv')) return 'Advanced'
  if (s.includes('inter') || s.includes('med')) return 'Intermediate'
  if (s.includes('begin') || s.includes('easy') || s.includes('novice')) return 'Beginner'
  return 'Intermediate'
}

function fmtDuration(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

function parseGeminiJson(text: string, titleFallback: string, source: 'youtube' | 'upload'): AnalysisResult {
  let jsonStr = text.trim()
  const fence = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) jsonStr = fence[1].trim()
  // fallback: extract first { ... last }
  const start = jsonStr.indexOf('{')
  const end = jsonStr.lastIndexOf('}')
  if (start !== -1 && end !== -1) jsonStr = jsonStr.slice(start, end + 1)
  const obj: any = JSON.parse(jsonStr)
  const durationSec = Math.max(1, Math.round(Number(obj.durationSec) || 120))
  const chords: string[] = Array.isArray(obj.chords) ? obj.chords.map((c: any) => String(c)) : []
  const unique = Array.from(new Set(chords))
  const lyrics = Array.isArray(obj.lyrics)
    ? obj.lyrics.map((l: any) => ({
        time: Math.round((Number(l.time) || 0) * 10) / 10,
        chord: String(l.chord || ''),
        text: String(l.text || ''),
      }))
    : []
  if (lyrics.length === 0 && unique.length > 0) {
    lyrics.push({ time: 0, chord: unique[0], text: '' })
  }
  return {
    title: String(obj.title || titleFallback),
    artist: String(obj.artist || 'Detected'),
    duration: fmtDuration(durationSec),
    durationSec,
    difficulty: normalizeDifficulty(obj.difficulty),
    chords: unique.length ? unique : ['C'],
    lyrics,
    source,
  }
}

// ---------- Local FFT fallback ----------

const FFT_SIZE = 4096
const HOP = 2048
const TARGET_SR = 22050
const MIN_CHORD_SEC = 0.8
const SCORE_THRESHOLD = 0.55

function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr
      const ti = im[i]; im[i] = im[j]; im[j] = ti
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wRe = Math.cos(ang)
    const wIm = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let curRe = 1
      let curIm = 0
      const half = len >> 1
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j]
        const uIm = im[i + j]
        const vRe = re[i + j + half] * curRe - im[i + j + half] * curIm
        const vIm = re[i + j + half] * curIm + im[i + j + half] * curRe
        re[i + j] = uRe + vRe
        im[i + j] = uIm + vIm
        re[i + j + half] = uRe - vRe
        im[i + j + half] = uIm - vIm
        const nRe = curRe * wRe - curIm * wIm
        curIm = curRe * wIm + curIm * wRe
        curRe = nRe
      }
    }
  }
}

function normalizeVec(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1
  return v.map((x) => x / n)
}

const TEMPLATES: { name: string; vec: number[] }[] = (() => {
  const out: { name: string; vec: number[] }[] = []
  for (let r = 0; r < 12; r++) {
    const maj = new Array(12).fill(0)
    maj[r] = 1; maj[(r + 4) % 12] = 1; maj[(r + 7) % 12] = 1
    const min = new Array(12).fill(0)
    min[r] = 1; min[(r + 3) % 12] = 1; min[(r + 7) % 12] = 1
    out.push({ name: ROOTS[r], vec: normalizeVec(maj) })
    out.push({ name: ROOTS[r] + 'm', vec: normalizeVec(min) })
  }
  return out
})()

function chromaForFrame(frame: Float32Array, sampleRate: number): number[] {
  const re = new Float64Array(FFT_SIZE)
  const im = new Float64Array(FFT_SIZE)
  for (let i = 0; i < FFT_SIZE; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)))
    re[i] = (frame[i] || 0) * w
  }
  fft(re, im)
  const chroma = new Array(12).fill(0)
  const binHz = sampleRate / FFT_SIZE
  for (let k = 1; k < FFT_SIZE / 2; k++) {
    const freq = k * binHz
    if (freq < 80 || freq > 5000) continue
    const mag = Math.hypot(re[k], im[k])
    const midi = 69 + 12 * Math.log2(freq / 440)
    const pc = ((Math.round(midi) % 12) + 12) % 12
    chroma[pc] += mag * mag
  }
  return normalizeVec(chroma)
}

function bestChord(chroma: number[]): string | null {
  let bestName: string | null = null
  let bestScore = -1
  for (const t of TEMPLATES) {
    let dot = 0
    for (let i = 0; i < 12; i++) dot += chroma[i] * t.vec[i]
    if (dot > bestScore) {
      bestScore = dot
      bestName = t.name
    }
  }
  if (bestScore < SCORE_THRESHOLD) return null
  return bestName
}

async function decodeToBuffer(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return await new Promise<AudioBuffer>((resolve, reject) => {
    ctx.decodeAudioData(data, resolve, reject)
  })
}

async function downsample(buffer: AudioBuffer): Promise<{ samples: Float32Array; sampleRate: number }> {
  const offline = new OfflineAudioContext(1, Math.ceil(buffer.duration * TARGET_SR), TARGET_SR)
  const src = offline.createBufferSource()
  src.buffer = buffer
  src.connect(offline.destination)
  src.start(0)
  const rendered = await offline.startRendering()
  const ch = rendered.getChannelData(0)
  return { samples: new Float32Array(ch), sampleRate: TARGET_SR }
}

function analyzeBufferLocal(samples: Float32Array, sampleRate: number, title: string, source: 'youtube' | 'upload'): AnalysisResult {
  const frames: { time: number; chord: string | null }[] = []
  let offset = 0
  const total = samples.length
  while (offset + FFT_SIZE <= total) {
    const frame = samples.subarray(offset, offset + FFT_SIZE)
    const chroma = chromaForFrame(frame, sampleRate)
    const chord = bestChord(chroma)
    frames.push({ time: offset / sampleRate, chord })
    offset += HOP
  }
  const changes: { time: number; chord: string }[] = []
  let prevChord: string | null = null
  let lastChangeTime = -Infinity
  for (const f of frames) {
    if (f.chord && f.chord !== prevChord) {
      if (f.time - lastChangeTime >= MIN_CHORD_SEC) {
        changes.push({ time: f.time, chord: f.chord })
        prevChord = f.chord
        lastChangeTime = f.time
      }
    }
  }
  if (changes.length === 0) changes.push({ time: 0, chord: 'C' })
  if (changes[0].time > 0.5) changes.unshift({ time: 0, chord: changes[0].chord })
  const unique = Array.from(new Set(changes.map((c) => c.chord)))
  const durationSec = samples.length / sampleRate
  let difficulty: 'Beginner' | 'Intermediate' | 'Advanced' = 'Beginner'
  if (unique.length > 8 || changes.length > 24) difficulty = 'Advanced'
  else if (unique.length > 4 || changes.length > 12) difficulty = 'Intermediate'
  const lyrics = changes.map((c) => ({
    time: Math.round(c.time * 10) / 10,
    chord: c.chord,
    text: '',
  }))
  return {
    title,
    artist: 'Detected',
    duration: fmtDuration(durationSec),
    durationSec: Math.round(durationSec),
    difficulty,
    chords: unique,
    lyrics,
    source,
  }
}

async function analyzeAudioBufferLocal(buffer: AudioBuffer, title: string, source: 'youtube' | 'upload', onProgress?: (p: number, status: string) => void): Promise<AnalysisResult> {
  onProgress?.(10, 'Decoding audio…')
  const { samples, sampleRate } = await downsample(buffer)
  onProgress?.(30, 'Analyzing chords…')
  const result = analyzeBufferLocal(samples, sampleRate, title, source)
  onProgress?.(90, 'Building chart…')
  return result
}

async function analyzeFileLocal(file: File, onProgress?: (p: number, status: string) => void): Promise<AnalysisResult> {
  onProgress?.(5, 'Reading file…')
  const arrayBuffer = await file.arrayBuffer()
  const ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
  onProgress?.(15, 'Decoding audio…')
  const buffer = await decodeToBuffer(ctx, arrayBuffer)
  await ctx.close()
  const title = file.name.replace(/\.[^.]+$/, '')
  return analyzeAudioBufferLocal(buffer, title, 'upload', onProgress)
}

async function analyzeUrlLocal(url: string, onProgress?: (p: number, status: string) => void): Promise<AnalysisResult> {
  const isYT = /youtube\.com|youtu\.be/.test(url)
  if (isYT) {
    throw new Error('YouTube audio cannot be read in the browser. Download the audio file and upload it instead.')
  }
  onProgress?.(5, 'Fetching audio…')
  const res = await fetch(url, { mode: 'cors' })
  if (!res.ok) throw new Error('Could not fetch audio (' + res.status + ')')
  const arrayBuffer = await res.arrayBuffer()
  const ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
  onProgress?.(15, 'Decoding audio…')
  const buffer = await decodeToBuffer(ctx, arrayBuffer)
  await ctx.close()
  let title = 'Detected song'
  try { title = decodeURIComponent(new URL(url).pathname.split('/').pop() || title).replace(/\.[^.]+$/, '') } catch {}
  return analyzeAudioBufferLocal(buffer, title, 'youtube', onProgress)
}

// ---------- Public API (Gemini primary, local fallback) ----------

export async function analyzeFile(file: File, onProgress?: (p: number, status: string) => void): Promise<AnalysisResult> {
  onProgress?.(5, 'Reading file…')
  // Netlify Functions accept request bodies up to 6 MB. 4 MB of audio is about 5.3 MB as base64.
  if (file.size <= 4 * 1024 * 1024) {
    try {
      onProgress?.(10, 'Sending to Gemini…')
      const base64 = await fileToBase64(file)
      const text = await callGemini([
        { inline_data: { mime_type: file.type || 'audio/wav', data: base64 } },
        { text: PROMPT },
      ])
      onProgress?.(80, 'Parsing chords…')
      const result = parseGeminiJson(text, file.name.replace(/\.[^.]+$/, ''), 'upload')
      onProgress?.(100, 'Done')
      return result
    } catch (e) {
      console.warn('Gemini failed, falling back to local analysis', e)
    }
  }
  return analyzeFileLocal(file, onProgress)
}

export async function analyzeUrl(url: string, onProgress?: (p: number, status: string) => void): Promise<AnalysisResult> {
  const isYT = /youtube\.com|youtu\.be/.test(url)
  if (isYT) {
    // Step 1: full Gemini analysis.
    onProgress?.(10, 'Asking Gemini…')
    try {
      const text = await callGemini([{ text: YOUTUBE_PROMPT(url) }])
      onProgress?.(80, 'Parsing chords…')
      const result = parseGeminiJson(text, 'YouTube song', 'youtube')
      onProgress?.(100, 'Done')
      return result
    } catch (e) {
      console.warn('Gemini full analysis failed', e)
    }

    // Step 2: single fallback call: identify title + chords.
    onProgress?.(20, 'Identifying song…')
    let title = 'Unknown'
    let artist = 'Unknown'
    let chordResult: AnalysisResult | null = null
    try {
      const text = await callGemini([{ text: YOUTUBE_FALLBACK_PROMPT(url) }])
      const parsed = parseGeminiJson(text, 'YouTube song', 'youtube')
      if (parsed.title && parsed.title !== 'YouTube song') title = parsed.title
      if (parsed.artist && parsed.artist !== 'Detected') artist = parsed.artist
      const hasChords = parsed.chords.length > 0 && !(parsed.chords.length === 1 && parsed.chords[0] === 'C')
      if (title !== 'Unknown' && hasChords) {
        parsed.title = title
        if (artist !== 'Unknown') parsed.artist = artist
        chordResult = parsed
      }
    } catch (e) {
      console.warn('Gemini fallback failed', e)
    }

    if (chordResult) {
      onProgress?.(100, 'Done')
      return chordResult
    }

    // Step 3: match a known library song by title.
    if (title !== 'Unknown') {
      const match = SONGS.find((s) => s.title.toLowerCase() === title.toLowerCase())
      if (match) {
        onProgress?.(100, 'Done')
        return {
          title: match.title,
          artist: match.artist,
          duration: match.duration,
          durationSec: match.durationSec,
          difficulty: match.difficulty,
          chords: match.chords,
          lyrics: match.lyrics.map((l) => ({ time: l.time, chord: l.chord || '', text: l.text })),
          source: 'youtube',
        }
      }
    }

    // Step 4: clear error with next step.
    const label = title !== 'Unknown' ? ` (${title})` : ''
    throw new Error(`Could not analyze this YouTube link${label}. Download the audio and upload it, or open a matching song in the library.`)
  }
  // direct audio URL: fetch then Gemini
  onProgress?.(5, 'Fetching audio…')
  try {
    const res = await fetch(url, { mode: 'cors' })
    if (!res.ok) throw new Error('Could not fetch audio (' + res.status + ')')
    const blob = await res.blob()
    const file = new File([blob], 'audio', { type: blob.type || 'audio/mpeg' })
    const result = await analyzeFile(file, onProgress)
    result.source = 'youtube'
    let title = result.title
    try { title = decodeURIComponent(new URL(url).pathname.split('/').pop() || title).replace(/\.[^.]+$/, '') } catch {}
    if (title && title !== 'audio') result.title = title
    return result
  } catch (e) {
    return analyzeUrlLocal(url, onProgress)
  }
}

