import React, { useState, useEffect, useMemo } from 'react';
import {
  Advertisement,
  AdTargetPage,
  BannerDimensionSettings,
  DEFAULT_BANNER_DIMENSIONS,
  BannerAppearanceSettings,
  DEFAULT_BANNER_APPEARANCE,
  BannerBehaviorSettings,
  DEFAULT_BANNER_BEHAVIOR,
  PlacementRotationConfig,
  DEFAULT_PLACEMENT_ROTATION_CONFIG,
  PlacementImageLayoutConfig,
  DEFAULT_PLACEMENT_IMAGE_LAYOUTS,
  isAdCurrentlyRunning,
  AdOpportunityDisplayConfig
} from '../../types/ad';
import {
  PlacementBackgroundLayer,
  PlacementImageBox,
  getPlacementContentRowClass,
  getSplitContainerVars
} from './PlacementImageFrame';
import { getRotatedItems, getVisibleWindow, getNextStepSize } from '../../utils/adRotation';
import {
  X,
  ExternalLink,
  ArrowRight,
  Megaphone,
  ChevronLeft,
  ChevronRight,
  Crown
} from 'lucide-react';

interface TopBannerAdProps {
  adOpportunityDisplay?: AdOpportunityDisplayConfig;
  ads: Advertisement[];
  currentPage: AdTargetPage;
  onAdClick: (ad: Advertisement) => void;
  onNavigateTab?: (tab: 'jobs' | 'cv' | 'alerts' | 'dashboard') => void;
  autoPlayIntervalMs?: number;
  showDemoCardIfEmpty?: boolean;
  suppressEmptyPlaceholder?: boolean;
  isEnabled?: boolean;
  bannerDimensions?: BannerDimensionSettings;
  bannerAppearance?: BannerAppearanceSettings;
  bannerBehavior?: BannerBehaviorSettings;
  imageLayout?: PlacementImageLayoutConfig;
  rotationSettings?: PlacementRotationConfig;
  maxConcurrentSlots?: number;
  inlineMiniBar?: React.ReactNode;
  inlineMiniBarPosition?: 'left' | 'right';
}

export const TopBannerAd: React.FC<TopBannerAdProps> = ({
  ads,
  currentPage,
  onAdClick,
  onNavigateTab,
  autoPlayIntervalMs = 6000,
  showDemoCardIfEmpty = true,
  suppressEmptyPlaceholder = false,
  isEnabled = true,
  bannerDimensions = DEFAULT_BANNER_DIMENSIONS,
  bannerAppearance = DEFAULT_BANNER_APPEARANCE,
  bannerBehavior = DEFAULT_BANNER_BEHAVIOR,
  imageLayout,
  rotationSettings = DEFAULT_PLACEMENT_ROTATION_CONFIG,
  maxConcurrentSlots = 1,
  adOpportunityDisplay,
  inlineMiniBar,
  inlineMiniBarPosition = 'right'
}) => {
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() => typeof window !== 'undefined' ? window.innerWidth < 640 : false);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Demo fallback ad if no active banner is available
  const demoBannerAd: Advertisement = useMemo(() => ({
    id: 'demo-your-ad-here',
    title: 'Your Ad Here Commercial Banner',
    type: 'banner',
    targetPages: ['all'],
    placement: 'top-header',
    status: 'active',
    approvalStatus: 'Approved',
    submittedByUserId: 'system-demo',
    submittedByUserName: 'Platform Promotion',
    headline: '🌟 Promote Your Brand, Job Notice, or Service Here',
    bodyText: 'Place your urgent hiring campaigns, corporate hiring drives, or commercial services at the top of all pages.',
    badgeText: '👑 Advertise Here',
    ctaText: 'Post Banner Campaign',
    ctaUrl: '',
    theme: 'amber',
    dismissable: true,
    impressions: 0,
    clicks: 0,
    createdAt: '2026-08-20',
    durationUnit: 'days',
    durationValue: 30
  }), []);

  // Find all active banners matching the current page
  const matchingBanners = useMemo(() => {
    const filtered = ads.filter(
      (ad) =>
        isAdCurrentlyRunning(ad) &&
        ((ad.placement as string) === 'top-header' || (ad.type === 'banner' && (ad.placement as string) === 'top-header')) &&
        (ad.targetPages.includes('all') || ad.targetPages.includes(currentPage)) &&
        !dismissedIds.includes(ad.id)
    );
    const rotationEnabled = rotationSettings?.enabled !== false;
    const seqMode = rotationEnabled ? (rotationSettings?.sequenceMode || 'sequential_per_visit') : 'fixed';
    return getRotatedItems(filtered, 'ad_top-header', seqMode);
  }, [ads, currentPage, dismissedIds, rotationSettings?.enabled, rotationSettings?.sequenceMode]);

  // A real top-header campaign owns this placement even while pending, scheduled,
  // paused or awaiting its start time. Do not replace it with synthetic demo creative.
  const hasConfiguredBannerCampaign = ads.some((ad) =>
    ad && ad.placement === 'top-header' && Boolean(ad.id) && !String(ad.id).startsWith('demo-')
  );

  const topRule = adOpportunityDisplay?.adPlacements?.['top-header'];
  const showTopCategoryCta = showDemoCardIfEmpty && topRule?.enabled !== false && (
    !topRule ||
    topRule.displayMode === 'whole_category' ||
    topRule.displayMode === 'placement_level' ||
    (topRule.displayMode === 'manual' && (topRule.showOnCategory || topRule.showOnPlacement))
  );
  const showTopEachCardCta = showDemoCardIfEmpty && topRule?.enabled !== false && (
    topRule?.displayMode === 'each_card' ||
    (topRule?.displayMode === 'manual' && topRule.showOnEachCard)
  );
  const topCtaPosition: 'top' | 'bottom' = topRule?.ctaPosition === 'bottom' ? 'bottom' : 'top';

  // Show the opportunity placeholder only when category/placement rule allows it,
  // no real top-header campaign exists, and Mini Bar is not already hosting it.
  const activeBannerList = useMemo(() => {
    const configuredSlots = Math.max(1, Math.min(4, Math.floor(Number(maxConcurrentSlots) || 1)));
    const canShowPlaceholder =
      !suppressEmptyPlaceholder &&
      showTopCategoryCta &&
      matchingBanners.length === 0 &&
      !hasConfiguredBannerCampaign &&
      !dismissedIds.includes('demo-your-ad-here');
    if (matchingBanners.length > 0) {
      return canShowPlaceholder && matchingBanners.length < configuredSlots
        ? [...matchingBanners, demoBannerAd]
        : matchingBanners;
    }
    return canShowPlaceholder ? [demoBannerAd] : [];
  }, [matchingBanners, suppressEmptyPlaceholder, showTopCategoryCta, hasConfiguredBannerCampaign, dismissedIds, demoBannerAd, maxConcurrentSlots]);

  const activeCount = activeBannerList.length;
  const slotsLimit = Math.max(1, Math.min(4, Math.floor(Number(maxConcurrentSlots) || 1)));
  const visibleSlotsCount = activeCount > 0 ? Math.min(activeCount, slotsLimit) : 0;
  const safeIndex = activeCount > 0 ? (currentIndex % activeCount) : 0;
  const visibleBanners = useMemo(
    () => getVisibleWindow(activeBannerList, safeIndex, visibleSlotsCount),
    [activeBannerList, safeIndex, visibleSlotsCount]
  );

  // Auto-play timer
  const rotationEnabled = rotationSettings?.enabled !== false;
  const isAutoRotate = rotationEnabled && (rotationSettings?.autoRotateTimed ?? bannerBehavior?.autoRotate) !== false && bannerBehavior?.autoRotate !== false;
  const configuredIntervalSec = rotationSettings?.intervalSeconds ?? bannerBehavior?.rotationIntervalSeconds ?? (autoPlayIntervalMs / 1000) ?? 6;
  const effectiveInterval = Math.max(2, Math.min(120, Number(configuredIntervalSec) || 6)) * 1000;
  const isPauseOnHover = bannerBehavior?.pauseOnHover !== false;
  const stepSize = getNextStepSize(activeCount, visibleSlotsCount);

  useEffect(() => {
    if (activeCount <= visibleSlotsCount || !isAutoRotate || (isPauseOnHover && isPaused)) return;

    const timer = setInterval(() => {
      setCurrentIndex((prev) => (prev + stepSize) % activeCount);
    }, effectiveInterval);

    return () => clearInterval(timer);
  }, [activeCount, visibleSlotsCount, stepSize, isPaused, isAutoRotate, isPauseOnHover, effectiveInterval]);

  if (!isEnabled || visibleBanners.length === 0) return null;

  const handleDismiss = (e: React.MouseEvent, bannerId: string) => {
    e.stopPropagation();
    setDismissedIds((prev) => [...prev, bannerId]);
  };

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentIndex((prev) => (prev + stepSize) % activeCount);
  };

  const handlePrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentIndex((prev) => (prev - stepSize + activeCount) % activeCount);
  };

  const handleAction = (banner: Advertisement) => {
    // The empty-slot promotion is a purchase entry point, not a demo navigation.
    if (banner.id === 'demo-your-ad-here') {
      onAdClick(banner);
      return;
    }
    onAdClick(banner);

    if (banner.ctaUrl) {
      if (banner.ctaUrl.startsWith('#') && onNavigateTab) {
        const tab = banner.ctaUrl.replace('#', '') as 'jobs' | 'cv' | 'alerts' | 'dashboard';
        if (['jobs', 'cv', 'alerts', 'dashboard'].includes(tab)) {
          onNavigateTab(tab);
          return;
        }
      }

      if (banner.ctaUrl.startsWith('http')) {
        window.open(banner.ctaUrl, '_blank', 'noopener,noreferrer');
      }
    }
  };

  // Theme styling map
  const themeClasses: Record<string, { bg: string; border: string; badge: string; text: string; button: string }> = {
    indigo: {
      bg: 'bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-950',
      border: 'border-indigo-500/40',
      badge: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
      text: 'text-indigo-200',
      button: 'bg-indigo-500 hover:bg-indigo-400 text-slate-950 shadow-indigo-500/25'
    },
    emerald: {
      bg: 'bg-gradient-to-r from-emerald-950 via-slate-900 to-emerald-950',
      border: 'border-emerald-500/40',
      badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
      text: 'text-emerald-200',
      button: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-emerald-500/25'
    },
    amber: {
      bg: 'bg-gradient-to-r from-amber-950 via-slate-900 to-amber-950',
      border: 'border-amber-500/40',
      badge: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
      text: 'text-amber-200',
      button: 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-amber-500/25'
    },
    rose: {
      bg: 'bg-gradient-to-r from-rose-950 via-slate-900 to-rose-950',
      border: 'border-rose-500/40',
      badge: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
      text: 'text-rose-200',
      button: 'bg-rose-500 hover:bg-rose-400 text-white shadow-rose-500/25'
    },
    'gradient-purple': {
      bg: 'bg-gradient-to-r from-purple-950 via-slate-900 to-pink-950',
      border: 'border-purple-500/40',
      badge: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
      text: 'text-purple-200',
      button: 'bg-purple-500 hover:bg-purple-400 text-white shadow-purple-500/25'
    },
    'gradient-ocean': {
      bg: 'bg-gradient-to-r from-teal-950 via-slate-900 to-blue-950',
      border: 'border-teal-500/40',
      badge: 'bg-teal-500/20 text-teal-300 border-teal-500/30',
      text: 'text-teal-200',
      button: 'bg-teal-500 hover:bg-teal-400 text-slate-950 shadow-teal-500/25'
    },
    slate: {
      bg: 'bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900',
      border: 'border-slate-700',
      badge: 'bg-slate-800 text-slate-300 border-slate-700',
      text: 'text-slate-300',
      button: 'bg-white hover:bg-slate-200 text-slate-950 shadow-white/20'
    }
  };

  const targetWidth = isMobile
    ? (bannerDimensions?.mobileWidth && bannerDimensions.mobileWidth !== '100%' ? bannerDimensions.mobileWidth : undefined)
    : (bannerDimensions?.desktopWidth && bannerDimensions.desktopWidth !== '100%' ? bannerDimensions.desktopWidth : undefined);

  const targetHeight = isMobile
    ? (bannerDimensions?.mobileHeight && bannerDimensions.mobileHeight !== 'auto' ? bannerDimensions.mobileHeight : undefined)
    : (bannerDimensions?.desktopHeight && bannerDimensions.desktopHeight !== 'auto' ? bannerDimensions.desktopHeight : undefined);

  const containerStyle: React.CSSProperties = {
    maxWidth: targetWidth,
    minHeight: targetHeight
  };

  const paddingClass = bannerAppearance?.paddingPreset === 'compact' ? 'px-3 py-1.5 sm:py-2' : bannerAppearance?.paddingPreset === 'spacious' ? 'px-6 py-4 sm:py-5' : 'px-4 py-2.5 sm:py-3';
  const radiusClass = bannerAppearance?.borderRadiusPreset === 'none' ? 'rounded-none' : bannerAppearance?.borderRadiusPreset === 'sm' ? 'rounded-sm' : bannerAppearance?.borderRadiusPreset === 'md' ? 'rounded-md' : bannerAppearance?.borderRadiusPreset === 'lg' ? 'rounded-lg' : bannerAppearance?.borderRadiusPreset === 'xl' ? 'rounded-xl' : bannerAppearance?.borderRadiusPreset === '2xl' ? 'rounded-2xl' : bannerAppearance?.borderRadiusPreset === 'full' ? 'rounded-full' : 'rounded-none';
  const textAlignClass = bannerAppearance?.textAlignment === 'center' ? 'text-center' : bannerAppearance?.textAlignment === 'right' ? 'text-right' : 'text-left';

  const topDefaults = DEFAULT_PLACEMENT_IMAGE_LAYOUTS['top-header'];
  const effectiveImageLayout: Required<PlacementImageLayoutConfig> = {
    enabled: imageLayout?.enabled !== undefined ? imageLayout.enabled !== false : (bannerAppearance?.showBannerImage !== false),
    layoutMode: imageLayout?.layoutMode || (bannerAppearance?.imagePosition === 'right' ? 'right' : bannerAppearance?.imagePosition === 'top' ? 'top' : topDefaults.layoutMode),
    imagePercent: Math.min(70, Math.max(15, Math.round(Number(imageLayout?.imagePercent ?? topDefaults.imagePercent)))),
    imageFit: imageLayout?.imageFit || bannerAppearance?.imageFit || topDefaults.imageFit,
    imageAspectPreset: imageLayout?.imageAspectPreset || topDefaults.imageAspectPreset || 'compact',
    backgroundOverlayOpacity: Math.min(95, Math.max(20, Math.round(Number(imageLayout?.backgroundOverlayOpacity ?? topDefaults.backgroundOverlayOpacity ?? 70)))),
    imageFocalPosition: imageLayout?.imageFocalPosition || topDefaults.imageFocalPosition || 'center',
    frameStyle: imageLayout?.frameStyle || topDefaults.frameStyle || 'glass'
  };
  const showCreativeImage = effectiveImageLayout.enabled && effectiveImageLayout.layoutMode !== 'hidden';
  const isSideSplit = effectiveImageLayout.layoutMode === 'left' || effectiveImageLayout.layoutMode === 'right';
  const imgRowClass = getPlacementContentRowClass(effectiveImageLayout.layoutMode, 'gap-3');

  const hasMorePages = activeCount > visibleSlotsCount;
  const hasRealBanners = activeBannerList.some((banner) => banner.id !== 'demo-your-ad-here');
  const hasDemoOnly = activeBannerList.length > 0 && !hasRealBanners;

  const renderTopOpportunityRow = (keySuffix: string) => {
    const btn = (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); handleAction(demoBannerAd); }}
        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/65 bg-amber-400/15 px-2.5 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.16)] transition-all hover:border-amber-300 hover:bg-amber-400/25 whitespace-nowrap cursor-pointer"
        aria-label="Advertise in the top banner placement"
      >
        <Crown className="h-2.5 w-2.5 text-amber-300 shrink-0" />
        <span>Your Ad Here</span>
        <ArrowRight className="h-2.5 w-2.5 shrink-0" />
      </button>
    );
    return (
      <div key={`top-cta-${keySuffix}`} className={`max-w-7xl mx-auto w-full px-3 sm:px-6 flex items-center gap-2 py-1 ${inlineMiniBar ? 'justify-between' : 'justify-end'}`}>
        {inlineMiniBar ? (
          inlineMiniBarPosition === 'left' ? (
            <>
              {btn}
              {inlineMiniBar}
            </>
          ) : (
            <>
              {inlineMiniBar}
              {btn}
            </>
          )
        ) : btn}
      </div>
    );
  };

  return (
    <div
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      style={containerStyle}
      className="relative w-full z-30 mx-auto space-y-0"
    >
      {topCtaPosition === 'top' && showTopCategoryCta && hasRealBanners && renderTopOpportunityRow('above')}
      {visibleBanners.map((activeBanner, slotIdx) => {
        const style = themeClasses[activeBanner.theme] || themeClasses.indigo;
        const isDemo = activeBanner.id === 'demo-your-ad-here';

        if (isDemo) {
          return renderTopOpportunityRow(`demo-${slotIdx}`);
        }

        return (
          <div
            key={`${activeBanner.id}-${slotIdx}`}
            onClick={() => handleAction(activeBanner)}
            className={`relative w-full ${style.bg} border-b ${style.border} ${paddingClass} ${radiusClass} transition-all duration-300 cursor-pointer group shadow-lg overflow-hidden`}
          >
            {showCreativeImage && (
              <PlacementBackgroundLayer
                imageUrl={activeBanner.imageUrl}
                alt={activeBanner.title}
                layout={effectiveImageLayout}
              />
            )}
            <div className="relative z-10 max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-white">
              {/* Left/Top/Right Media + Headline + Body */}
              <div
                style={getSplitContainerVars(effectiveImageLayout.imagePercent)}
                className={`${imgRowClass} w-full sm:flex-1 min-w-0`}
              >
                {showCreativeImage && activeBanner.imageUrl ? (
                  effectiveImageLayout.layoutMode !== 'background' && (
                    <PlacementImageBox
                      imageUrl={activeBanner.imageUrl}
                      alt={activeBanner.title}
                      placement="top-header"
                      layout={effectiveImageLayout}
                      roundedClass="rounded-xl"
                    />
                  )
                ) : (
                  bannerAppearance?.showBannerImage !== false && effectiveImageLayout.layoutMode !== 'hidden' && (
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 shadow-md bg-white/10 text-emerald-400">
                      <Megaphone className="w-4 h-4 animate-bounce" />
                    </div>
                  )
                )}

                <div className={`flex-1 min-w-0 ${isSideSplit ? '' : 'w-full'} ${textAlignClass}`}>
                  <div className="flex items-center space-x-2 flex-wrap">
                    {bannerAppearance?.showBadge !== false && activeBanner.badgeText && (
                      <span className={`text-[10px] uppercase tracking-wider font-extrabold px-2 py-0.5 rounded-full border ${style.badge}`}>
                        {activeBanner.badgeText}
                      </span>
                    )}
                    <h4 className="text-xs sm:text-sm font-bold text-white group-hover:text-amber-300 transition-colors truncate">
                      {activeBanner.headline}
                    </h4>
                  </div>
                  {activeBanner.bodyText && (
                    <p className="text-[11px] text-slate-300 hidden md:block truncate mt-0.5 max-w-2xl">
                      {activeBanner.bodyText}
                    </p>
                  )}
                </div>
              </div>

              {/* Right Side: Navigation Dots / Arrows (only on primary slot if multi) + CTA Button + Dismiss Button */}
              <div className="flex items-center space-x-2.5 flex-shrink-0 self-end sm:self-auto">
                {slotIdx === 0 && hasMorePages && (
                  <div className="flex items-center space-x-1.5 mr-1" onClick={(e) => e.stopPropagation()}>
                    {bannerBehavior?.showNavigationArrows !== false && (
                      <button
                        type="button"
                        onClick={handlePrev}
                        className="p-1 rounded-lg bg-black/30 hover:bg-black/50 text-slate-300 hover:text-white transition-all cursor-pointer"
                        title="Previous Announcement"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {/* Dots */}
                    {bannerBehavior?.showNavigationDots !== false && (
                      <div className="flex items-center space-x-1">
                        {activeBannerList.map((_, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setCurrentIndex(idx)}
                            className={`h-1.5 rounded-full transition-all cursor-pointer ${
                              idx === safeIndex ? 'w-4 bg-white' : 'w-1.5 bg-white/40 hover:bg-white/70'
                            }`}
                          />
                        ))}
                      </div>
                    )}

                    {bannerBehavior?.showNavigationArrows !== false && (
                      <button
                        type="button"
                        onClick={handleNext}
                        className="p-1 rounded-lg bg-black/30 hover:bg-black/50 text-slate-300 hover:text-white transition-all cursor-pointer"
                        title="Next Announcement"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {!isDemo && showTopEachCardCta && (
                  <button type="button" onClick={(e) => { e.stopPropagation(); handleAction(demoBannerAd); }} className="rounded-full border border-amber-300/60 bg-slate-950/90 px-2.5 py-1 text-[10px] font-black text-amber-200">Your Ad Here →</button>
                )}
                {bannerAppearance?.showCtaButton !== false && activeBanner.ctaText && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAction(activeBanner);
                    }}
                    className={`rounded-xl font-black text-xs shadow-md transition-all flex items-center space-x-1.5 active:scale-95 cursor-pointer ${style.button} ${
                      bannerAppearance?.ctaSizePreset === 'small' ? 'px-2.5 py-1 text-[11px]' :
                      bannerAppearance?.ctaSizePreset === 'large' ? 'px-4 py-2 text-xs' : 'px-3.5 py-1.5'
                    }`}
                  >
                    <span>{activeBanner.ctaText}</span>
                    {activeBanner.ctaUrl?.startsWith('http') ? (
                      <ExternalLink className="w-3 h-3" />
                    ) : (
                      <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                    )}
                  </button>
                )}

                {bannerAppearance?.showDismissButton !== false && bannerBehavior?.allowDismiss !== false && activeBanner.dismissable && (
                  <button
                    onClick={(e) => handleDismiss(e, activeBanner.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-all cursor-pointer"
                    title="Dismiss announcement banner"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
      {topCtaPosition === 'bottom' && showTopCategoryCta && hasRealBanners && !hasDemoOnly && renderTopOpportunityRow('below')}
    </div>
  );
};
