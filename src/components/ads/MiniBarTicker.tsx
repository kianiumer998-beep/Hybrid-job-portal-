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
  heightPx?: number;
}

/** Independent Mini Bar. It does not use or modify legacy Top Header Banner settings. */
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
  mobileFontSize = 'compact',
  heightPx = 28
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
    setCampaignIndex(0);
  }, [rotatedAds.length]);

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
  const height = Math.max(20, Math.min(64, Math.floor(Number(heightPx) || 28)));
  const text = [activeAd.headline || activeAd.title, activeAd.bodyText]
    .filter((part, index, parts) => Boolean(part?.trim()) && parts.indexOf(part) === index)
    .join(' · ');
  const safeUrl = typeof activeAd.ctaUrl === 'string' && /^(https?:\/\/|#)/i.test(activeAd.ctaUrl.trim())
    ? activeAd.ctaUrl.trim()
    : '';
  const ctaLabel = activeAd.ctaText?.trim() || 'Click Now';

  const renderItem = (duplicate: boolean, index: number) => (
    <span className="mini-bar-ticker-item" key={index}>
      {showSponsoredLabel && <span className="mini-bar-ticker-sponsored">Sponsored&nbsp;·&nbsp;</span>}
      <span className="mini-bar-ticker-copy">{text}</span>
      {safeUrl && (
        <a
          href={safeUrl}
          onClick={(e) => { e.preventDefault(); if (!duplicate) onAdClick(activeAd); }}
          tabIndex={duplicate ? -1 : undefined}
          className="mini-bar-ticker-cta"
          aria-label={duplicate ? undefined : ctaLabel}
        >{ctaLabel}</a>
      )}
    </span>
  );

  // Repeat the message inside each track group so even a short campaign fills
  // the viewport and the loop does not expose a long blank gap.
  const renderSegment = (duplicate = false) => (
    <div className="mini-bar-ticker-group" aria-hidden={duplicate || undefined}>
      {Array.from({ length: 4 }, (_, index) => renderItem(duplicate, index))}
    </div>
  );

  return (
    <div className="mini-bar-ticker-shell" role="region" aria-label="Sponsored Mini Bar"
      style={{ width: '100vw', marginLeft: 'calc(50% - 50vw)', height: `${height}px` }}>
      <style>{`
        @keyframes miniBarTickerRTL { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        @keyframes miniBarTickerLTR { from { transform: translateX(-50%); } to { transform: translateX(0); } }
        .mini-bar-ticker-shell { position: relative; z-index: 30; overflow: hidden; border-top: 1px solid rgba(16,185,129,.35); border-bottom: 1px solid rgba(16,185,129,.35); background: linear-gradient(90deg,#071f1b,#0f2925,#071f1b); color: #d1fae5; }
        .mini-bar-ticker-track { display: flex; width: max-content; height: 100%; align-items: center; white-space: nowrap; will-change: transform; animation-timing-function: linear; animation-iteration-count: infinite; }
        .mini-bar-ticker-rtl { animation-name: miniBarTickerRTL; }
        .mini-bar-ticker-ltr { animation-name: miniBarTickerLTR; }
        .mini-bar-ticker-group { display: flex; flex: 0 0 auto; width: max-content; height: 100%; align-items: center; gap: 2rem; padding: 0 1rem; white-space: nowrap; }
        .mini-bar-ticker-item { display: inline-flex; flex: 0 0 auto; align-items: center; gap: .65rem; white-space: nowrap; }
        .mini-bar-ticker-copy { font-weight: 700; line-height: 1.1; }
        .mini-bar-ticker-mobile-compact { font-size: 10px; } .mini-bar-ticker-mobile-standard { font-size: 12px; }
        .mini-bar-ticker-sponsored { color: #6ee7b7; font-size: 9px; font-weight: 900; letter-spacing: .06em; text-transform: uppercase; }
        .mini-bar-ticker-cta { display: inline-flex; flex: 0 0 auto; align-items: center; border: 1px solid rgba(110,231,183,.45); border-radius: 999px; background: rgba(16,185,129,.12); padding: .15rem .55rem; color: #a7f3d0; font-size: .95em; font-weight: 900; text-decoration: underline; cursor: pointer; }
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
