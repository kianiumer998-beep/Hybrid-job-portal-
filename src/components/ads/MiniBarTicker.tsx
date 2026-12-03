import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Crown } from 'lucide-react';
import { Advertisement, AdTargetPage, PlacementRotationConfig, DEFAULT_PLACEMENT_ROTATION_CONFIG, CampaignCustomizationConfig, isAdCurrentlyRunning, truncateDisplayWords } from '../../types/ad';
import { getRotatedItems } from '../../utils/adRotation';

export type MiniBarTheme = 'emerald' | 'amber' | 'indigo' | 'slate';

interface MiniBarTickerProps {
  ads: Advertisement[];
  currentPage: AdTargetPage;
  onAdClick: (ad: Advertisement) => void;
  enabled: boolean;
  showYourAdHere?: boolean;
  onYourAdHereClick?: () => void;
  yourAdHerePosition?: 'right' | 'left';
  yourAdHereLabel?: string;
  theme?: MiniBarTheme;
  showFallbackTicker?: boolean;
  rotationSettings?: PlacementRotationConfig;
  scrollDirection?: 'left-to-right' | 'right-to-left';
  scrollDurationSeconds?: number;
  showSponsoredLabel?: boolean;
  desktopFontSize?: 'compact' | 'standard';
  mobileFontSize?: 'compact' | 'standard';
  heightPx?: number;
  inlineSideBySide?: boolean;
  textLimits?: CampaignCustomizationConfig['textLimits'];
}

const MINI_BAR_THEMES: Record<MiniBarTheme, { bg: string; border: string; text: string; badge: string; ctaBorder: string; ctaBg: string; ctaText: string; tabBg: string }> = {
  emerald: {
    bg: 'linear-gradient(90deg,#071f1b,#0f2925,#071f1b)',
    border: 'rgba(16,185,129,.35)',
    text: '#d1fae5',
    badge: '#6ee7b7',
    ctaBorder: 'rgba(110,231,183,.45)',
    ctaBg: 'rgba(16,185,129,.12)',
    ctaText: '#a7f3d0',
    tabBg: 'rgba(6, 20, 18, 0.96)'
  },
  amber: {
    bg: 'linear-gradient(90deg,#1f1505,#2c1e08,#1f1505)',
    border: 'rgba(245,158,11,.38)',
    text: '#fef3c7',
    badge: '#fcd34d',
    ctaBorder: 'rgba(252,211,77,.45)',
    ctaBg: 'rgba(245,158,11,.14)',
    ctaText: '#fde68a',
    tabBg: 'rgba(24, 15, 4, 0.96)'
  },
  indigo: {
    bg: 'linear-gradient(90deg,#0f132e,#19204a,#0f132e)',
    border: 'rgba(129,140,248,.38)',
    text: '#e0e7ff',
    badge: '#a5b4fc',
    ctaBorder: 'rgba(165,180,252,.45)',
    ctaBg: 'rgba(99,102,241,.15)',
    ctaText: '#c7d2fe',
    tabBg: 'rgba(12, 16, 38, 0.96)'
  },
  slate: {
    bg: 'linear-gradient(90deg,#090d16,#131b2c,#090d16)',
    border: 'rgba(148,163,184,.32)',
    text: '#e2e8f0',
    badge: '#94a3b8',
    ctaBorder: 'rgba(148,163,184,.4)',
    ctaBg: 'rgba(148,163,184,.12)',
    ctaText: '#f1f5f9',
    tabBg: 'rgba(9, 13, 22, 0.96)'
  }
};

/** Independent Mini Bar. It does not use or modify legacy Top Header Banner settings. */
export const MiniBarTicker: React.FC<MiniBarTickerProps> = ({
  ads,
  currentPage,
  onAdClick,
  enabled,
  showYourAdHere = false,
  onYourAdHereClick,
  yourAdHerePosition = 'right',
  yourAdHereLabel = 'Your Ad Here',
  theme = 'emerald',
  showFallbackTicker = true,
  rotationSettings = DEFAULT_PLACEMENT_ROTATION_CONFIG,
  scrollDirection = 'right-to-left',
  scrollDurationSeconds = 18,
  showSponsoredLabel = true,
  desktopFontSize = 'compact',
  mobileFontSize = 'compact',
  heightPx = 28,
  inlineSideBySide = false,
  textLimits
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

  const hasTickerContent = Boolean(activeAd) || ((showYourAdHere || inlineSideBySide) && showFallbackTicker);
  if (!enabled || (!activeAd && !showYourAdHere && !(inlineSideBySide && showFallbackTicker))) return null;

  const palette = MINI_BAR_THEMES[theme] || MINI_BAR_THEMES.emerald;
  const directionClass = scrollDirection === 'left-to-right' ? 'mini-bar-ticker-ltr' : 'mini-bar-ticker-rtl';
  const duration = Math.max(8, Math.min(60, Number(scrollDurationSeconds) || 18));
  const height = Math.max(20, Math.min(64, Math.floor(Number(heightPx) || 28)));
  const isOpportunityFallback = !activeAd;
  const resolvedYourAdLabel = String(yourAdHereLabel || '').trim() || 'Your Ad Here';

  const wordLimitEnabled = textLimits?.enableDisplayWordLimits === true;
  const activeHeadline = activeAd
    ? truncateDisplayWords(activeAd.headline || activeAd.title, textLimits?.displayHeadingMaxWords, wordLimitEnabled)
    : '';
  const activeBody = activeAd
    ? truncateDisplayWords(activeAd.bodyText, textLimits?.displayDescriptionMaxWords, wordLimitEnabled)
    : '';

  const text = activeAd
    ? ([activeHeadline, activeBody]
        .filter((part, index, parts) => Boolean(part?.trim()) && parts.indexOf(part) === index)
        .join(' · ') || 'Sponsored Mini Bar Campaign')
    : 'Promote your brand, job notice, or urgent campaign in this Mini Bar slot';

  const safeUrl = activeAd && typeof activeAd.ctaUrl === 'string' && /^(https?:\/\/|#)/i.test(activeAd.ctaUrl.trim())
    ? activeAd.ctaUrl.trim()
    : '';
  const ctaLabel = activeAd
    ? (activeAd.ctaText?.trim() || (safeUrl ? 'Click Now' : ''))
    : 'Book Mini Bar';

  const handleTickerClick = () => {
    if (activeAd) {
      onAdClick(activeAd);
    } else {
      onYourAdHereClick?.();
    }
  };

  const renderItem = (duplicate: boolean, index: number) => (
    <span className="mini-bar-ticker-item" key={index}>
      {showSponsoredLabel && (
        <span className="mini-bar-ticker-sponsored" style={{ color: palette.badge }}>
          {isOpportunityFallback ? 'Ad Slot' : 'Sponsored'}&nbsp;·&nbsp;
        </span>
      )}
      <span
        className="mini-bar-ticker-copy"
        onClick={() => { if (!duplicate) handleTickerClick(); }}
        style={{ cursor: 'pointer' }}
      >
        {text}
      </span>
      {ctaLabel && (
        safeUrl && activeAd ? (
          <a
            href={safeUrl}
            onClick={(e) => { e.preventDefault(); if (!duplicate) onAdClick(activeAd); }}
            tabIndex={duplicate ? -1 : undefined}
            className="mini-bar-ticker-cta"
            style={{ borderColor: palette.ctaBorder, background: palette.ctaBg, color: palette.ctaText }}
            aria-label={duplicate ? undefined : ctaLabel}
          >
            {ctaLabel}
          </a>
        ) : (
          <button
            type="button"
            onClick={() => { if (!duplicate) handleTickerClick(); }}
            tabIndex={duplicate ? -1 : undefined}
            className="mini-bar-ticker-cta"
            style={{ borderColor: palette.ctaBorder, background: palette.ctaBg, color: palette.ctaText }}
            aria-label={duplicate ? undefined : ctaLabel}
          >
            {ctaLabel}
          </button>
        )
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

  const yourAdHereTab = !inlineSideBySide && showYourAdHere ? (
    <div
      className={`mini-bar-your-ad-tab ${yourAdHerePosition === 'left' ? 'mini-bar-your-ad-tab-left' : 'mini-bar-your-ad-tab-right'}`}
      style={{ background: palette.tabBg }}
    >
      <button
        type="button"
        onClick={() => onYourAdHereClick?.()}
        className="inline-flex items-center gap-1 rounded-full border border-amber-400/65 bg-amber-400/15 px-2 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.16)] transition-all hover:border-amber-300 hover:bg-amber-400/25 whitespace-nowrap cursor-pointer"
        aria-label="Advertise in Mini Bar placement"
      >
        <Crown className="h-2.5 w-2.5 text-amber-300 shrink-0" />
        <span>{resolvedYourAdLabel}</span>
        <ArrowRight className="h-2.5 w-2.5 shrink-0" />
      </button>
    </div>
  ) : null;

  return (
    <div
      className={`mini-bar-ticker-shell ${inlineSideBySide ? 'flex-1 min-w-0 rounded-full' : 'w-full'}`}
      role="region"
      aria-label="Sponsored Mini Bar"
      style={{
        height: `${height}px`,
        borderTop: `1px solid ${palette.border}`,
        borderBottom: `1px solid ${palette.border}`,
        ...(inlineSideBySide ? { borderLeft: `1px solid ${palette.border}`, borderRight: `1px solid ${palette.border}` } : {}),
        background: palette.bg,
        color: palette.text
      }}
    >
      <style>{`
        @keyframes miniBarTickerRTL { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        @keyframes miniBarTickerLTR { from { transform: translateX(-50%); } to { transform: translateX(0); } }
        .mini-bar-ticker-shell { position: relative; z-index: 30; display: flex; align-items: stretch; overflow: hidden; }
        .mini-bar-your-ad-tab { display: inline-flex; flex: 0 0 auto; align-items: center; height: 100%; padding: 0 0.5rem; }
        .mini-bar-your-ad-tab-left { border-right: 1px solid rgba(251,191,36,.35); }
        .mini-bar-your-ad-tab-right { border-left: 1px solid rgba(251,191,36,.35); }
        .mini-bar-ticker-viewport { flex: 1 1 0%; min-width: 0; height: 100%; overflow: hidden; display: flex; align-items: center; }
        .mini-bar-ticker-viewport:hover .mini-bar-ticker-track { animation-play-state: paused; }
        .mini-bar-ticker-track { display: flex; width: max-content; height: 100%; align-items: center; white-space: nowrap; will-change: transform; animation-timing-function: linear; animation-iteration-count: infinite; }
        .mini-bar-ticker-rtl { animation-name: miniBarTickerRTL; }
        .mini-bar-ticker-ltr { animation-name: miniBarTickerLTR; }
        .mini-bar-ticker-group { display: flex; flex: 0 0 auto; width: max-content; height: 100%; align-items: center; gap: 2rem; padding: 0 1rem; white-space: nowrap; }
        .mini-bar-ticker-item { display: inline-flex; flex: 0 0 auto; align-items: center; gap: .55rem; white-space: nowrap; }
        .mini-bar-ticker-copy { font-weight: 700; line-height: 1.1; }
        .mini-bar-ticker-mobile-compact { font-size: 10px; } .mini-bar-ticker-mobile-standard { font-size: 12px; }
        .mini-bar-ticker-sponsored { font-size: 9px; font-weight: 900; letter-spacing: .06em; text-transform: uppercase; }
        .mini-bar-ticker-cta { display: inline-flex; flex: 0 0 auto; align-items: center; border: 1px solid; border-radius: 999px; padding: .12rem .5rem; font-size: .92em; font-weight: 900; text-decoration: underline; cursor: pointer; }
        @media (min-width: 640px) { .mini-bar-ticker-desktop-compact { font-size: 11px; } .mini-bar-ticker-desktop-standard { font-size: 13px; } }
        @media (prefers-reduced-motion: reduce) { .mini-bar-ticker-track { animation: none !important; transform: translateX(0) !important; } }
      `}</style>
      {yourAdHerePosition === 'left' && yourAdHereTab}
      <div className="mini-bar-ticker-viewport">
        {hasTickerContent && (
          <div
            className={`mini-bar-ticker-track ${directionClass} mini-bar-ticker-mobile-${mobileFontSize} mini-bar-ticker-desktop-${desktopFontSize}`}
            style={{ animationDuration: `${duration}s` }}
          >
            {renderSegment()}
            {renderSegment(true)}
          </div>
        )}
      </div>
      {yourAdHerePosition !== 'left' && yourAdHereTab}
    </div>
  );
};

export default MiniBarTicker;


