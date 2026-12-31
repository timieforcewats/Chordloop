import type { Ad, AdPlacement } from './types'

// Screens where the admin can place an ad while a user moves through the app.
export const AD_PLACEMENTS: { value: AdPlacement; label: string }[] = [
  { value: 'home', label: 'Home' },
  { value: 'charts', label: 'Charts' },
  { value: 'add', label: 'Add a song' },
  { value: 'tuner', label: 'Tuner' },
  { value: 'song', label: 'Song view' },
  { value: 'events', label: 'Events' },
]

const DEFAULT_PLACEMENTS: AdPlacement[] = ['home']

// Ads saved before placements existed keep showing on Home only.
export function adPlacements(ad: Ad): AdPlacement[] {
  return Array.isArray(ad.placements) && ad.placements.length > 0 ? ad.placements : DEFAULT_PLACEMENTS
}

export function placementLabel(placements: AdPlacement[]): string {
  return placements.map((p) => AD_PLACEMENTS.find((x) => x.value === p)?.label || p).join(', ')
}

export function activeAdsForPlacement(ads: Ad[], placement: AdPlacement): Ad[] {
  const now = Date.now()
  return ads.filter(
    (ad) =>
      ad.status === 'active' &&
      (!ad.endDate || ad.endDate > now) &&
      adPlacements(ad).includes(placement),
  )
}
