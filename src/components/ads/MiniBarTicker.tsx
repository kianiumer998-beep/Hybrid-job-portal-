import React, { useEffect, useMemo, useState } from 'react';
import { Advertisement, AdTargetPage, PlacementRotationConfig, DEFAULT_PLACEMENT_ROTATION_CONFIG, isAdCurrentlyRunning } from '../../types/ad';
import { getRotatedItems } from '../../utils/adRotation';

interface MiniBarTickerProps {
  ads: Advertisement[];
  currentPage: AdTargetPage;
  onAdClick: (ad: Advertisement) => void;
  enabled: boolean;
  rotationSettings?: PlacementRotationConfig;
  scrollDirection?: 'left-to-right' | 'right-to-left';
  scrollDurationSeconds?: number;
  showSponsoredLabel?: boolean;
  desktopFontSize?: 'compact' | 'standard';
  mobileFontSize?: 'compact' | 'standard';
}

/**
 * Independent, text-only Mini Bar. It intentionally does not consume any of the
 * legacy Top Header banner's appearance, dimensions, CTA or rotation settings.
 */
export const MiniBarTicker: React.FC<MiniBarTickerProps> = ({
  ads,
  currentPage,
  onAdClick,
  enabled,
  rotationSettings = DEFAULT_PLACEMENT_ROTATION_CONFIG,
  scrollDirection = 'right-to-left',
  scrollDurationSeconds = 18,
  showSponsoredLabel = true,
  desktopFontSize = 'compact',
  mobileFontSize = 'compact'
}) => {
  const [campaignIndex, setCampaignIndex] = useState(0);
  const miniBarAds = useMemo(() => ads.filter((ad) =>
    isAdCurrentlyRunning(ad) &&
    ad.placement === 'top-header-mini-bar' &&
    ((ad.targetPages || []).includes('all') || (ad.targetPages || []).includes(currentPage))
  ), [ads, currentPage]);

  const sequenceMode = rotationSettings.enabled !== false
    ? (rotationSettings.sequenceMode || 'sequential_per_visit')
    : 'fixed';
  const rotatedAds = useMemo(
    () => getRotatedItems(miniBarAds, 'ad_top-header-mini-bar', sequenceMode),
    [miniBarAds, sequenceMode]
  );
  const activeAd = rotatedAds.length > 0 ? rotatedAds[campaignIndex % rotatedAds.length] : null;

  useEffect(() => {
    const rotationEnabled = rotationSettings.enabled !== false && (rotationSettings.autoRotateTimed ?? true);
    if (!rotationEnabled || rotatedAds.length <= 1) return;
    const intervalSeconds = Math.max(2, Math.min(120, Number(rotationSettings.intervalSeconds) || 8));
    const timer = window.setInterval(() => setCampaignIndex((previous) => (previous + 1) % rotatedAds.length), intervalSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [rotatedAds.length, rotationSettings.enabled, rotationSettings.autoRotateTimed, rotationSettings.intervalSeconds]);

  if (!enabled || !activeAd) return null;

  const directionClass = scrollDirection === 'left-to-right' ? 'mini-bar-ticker-ltr' : 'mini-bar-ticker-rtl';
  const duration = Math.max(8, Math.min(60, Number(scrollDurationSeconds) || 18));
  const text = [activeAd.headline || activeAd.title, activeAd.bodyText]
    .filter((part, index, parts) => Boolean(part?.trim()) && parts.indexOf(part) === index)
    .join(' · ');

  const renderSegment = (duplicate = false) => (
    <button
      type="button"
      onClick={() => onAdClick(activeAd)}
      className={`mini-bar-ticker-segment mini-bar-ticker-mobile-${mobileFontSize} mini-bar-ticker-desktop-${desktopFontSize}`}
      title={activeAd.title}
      aria-label={duplicate ? undefined : `Open sponsored campaign: ${activeAd.title}`}
      aria-hidden={duplicate || undefined}
      tabIndex={duplicate ? -1 : undefined}
    >
      {showSponsoredLabel && <span className="mini-bar-ticker-sponsored">Sponsored&nbsp;·&nbsp;</span>}
      <span>{text}</span>
    </button>
  );

  return (
    <div
      className="mini-bar-ticker-shell"
      role="region"
      aria-label="Sponsored Mini Bar"
      style={{ width: '100vw', marginLeft: 'calc(50% - 50vw)' }}
    >
      <style>{`
        @keyframes miniBarTickerRTL { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        @keyframes miniBarTickerLTR { from { transform: translateX(-50%); } to { transform: translateX(0); } }
        .mini-bar-ticker-shell { position: relative; z-index: 30; height: 32px; overflow: hidden; border-top: 1px solid rgba(16,185,129,.35); border-bottom: 1px solid rgba(16,185,129,.35); background: linear-gradient(90deg,#071f1b,#0f2925,#071f1b); color: #d1fae5; }
        .mini-bar-ticker-track { display: flex; width: max-content; height: 100%; align-items: center; white-space: nowrap; will-change: transform; animation-timing-function: linear; animation-iteration-count: infinite; }
        .mini-bar-ticker-rtl { animation-name: miniBarTickerRTL; }
        .mini-bar-ticker-ltr { animation-name: miniBarTickerLTR; }
        .mini-bar-ticker-segment { display: inline-flex; flex: 0 0 100vw; min-width: 100vw; height: 100%; align-items: center; justify-content: center; gap: .2rem; overflow: hidden; padding: 0 .75rem; border: 0; background: transparent; color: inherit; font-weight: 700; line-height: 1; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
        .mini-bar-ticker-mobile-compact { font-size: 10px; } .mini-bar-ticker-mobile-standard { font-size: 12px; }
        .mini-bar-ticker-sponsored { color: #6ee7b7; font-size: 9px; font-weight: 900; letter-spacing: .06em; text-transform: uppercase; }
        @media (min-width: 640px) { .mini-bar-ticker-desktop-compact { font-size: 11px; } .mini-bar-ticker-desktop-standard { font-size: 13px; } }
        @media (prefers-reduced-motion: reduce) { .mini-bar-ticker-track { animation: none !important; transform: translateX(0) !important; } }
      `}</style>
      <div className={`mini-bar-ticker-track ${directionClass}`} style={{ animationDuration: `${duration}s` }}>
        {renderSegment()}
        {renderSegment(true)}
      </div>
    </div>
  );
};

export default MiniBarTicker;
