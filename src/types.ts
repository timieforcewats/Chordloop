export type Difficulty = 'Beginner' | 'Intermediate' | 'Advanced'

export interface LyricLine {
  time: number // seconds from start
  chord?: string
  text: string
}

export interface Song {
  id: string
  title: string
  artist: string
  duration: string
  durationSec: number
  difficulty: Difficulty
  chords: string[]
  capo?: number
  lyrics: LyricLine[]
  spotifyUrl?: string
  youtubeUrl?: string
  audioUrl?: string
  source?: 'library' | 'youtube' | 'upload'
}

export interface User {
  uid: string
  email: string
  name: string
  phone?: string
  provider: string // Sign-in method: Email, Phone, or Google
  onboarded: boolean
  answers: Record<string, string>
}

export type AdPaymentSchedule = 'upfront' | 'per_day' | 'per_week' | 'per_month' | 'per_click' | 'per_impression'

export type AdPlacement = 'home' | 'charts' | 'add' | 'tuner' | 'song' | 'events'

export interface Ad {
  id: string
  title: string
  description: string
  imageUrl?: string
  link?: string
  advertiser: string
  placements?: AdPlacement[] // screens where the ad shows
  budget: number // USD
  paymentSchedule: AdPaymentSchedule
  startDate: number // timestamp ms
  endDate?: number // timestamp ms
  status: 'draft' | 'active' | 'paused' | 'ended'
  clicks: number
  impressions: number
  createdAt: number
}

export interface Subscription {
  active: boolean
  trial: boolean
  trialEnds?: number
  plan: 'free' | 'unlimited' | 'adfree'
  adFree: boolean
  adFreeEnds?: number
  stripeCustomerId?: string
  stripeSubscriptionId?: string
  stripeStatus?: string
  stripeCurrentPeriodEnd?: number
  stripeCancelAtPeriodEnd?: boolean
}
