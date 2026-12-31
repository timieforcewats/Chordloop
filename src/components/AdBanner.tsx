import React, { useEffect } from 'react'
import { useStore, isAdFree } from '../store'
import { activeAdsForPlacement } from '../ads'
import { trackAd } from '../adsApi'
import type { AdPlacement } from '../types'

export default function AdBanner({ placement }: { placement: AdPlacement }) {
  const { subscription, ads } = useStore()
  // Ad-Free subscribers never see ads. This check covers every placed ad.
  const ad = isAdFree(subscription) ? null : activeAdsForPlacement(ads, placement)[0] || null
  const adId = ad?.id

  useEffect(() => {
    if (!adId) return
    // Count one impression on the server each time a placed ad appears.
    trackAd(adId, 'impression')
  }, [adId])

  if (!ad) return null
  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 12 }}>
      {ad.imageUrl && <img src={ad.imageUrl} alt={ad.title} style={{ width: '100%', height: 90, objectFit: 'cover' }} />}
      <div style={{ padding: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>{ad.title}</div>
          <div style={{ color: 'var(--muted)', fontSize: 11 }}>Sponsored · {ad.advertiser}</div>
        </div>
        {ad.link && (
          <a href={ad.link} target="_blank" rel="noopener" onClick={() => trackAd(ad.id, 'click')} style={{ color: 'var(--accent)', fontWeight: 600, fontSize: 12, whiteSpace: 'nowrap' }}>
            Open
          </a>
        )}
      </div>
    </div>
  )
}
