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
  AdOpportunityDisplayConfig,
  AdOpportunityWithinCardPosition,
  CampaignCustomizationConfig,
  PlacementCardSettings,
  resolvePlacementCardSettings,
  truncateDisplayWords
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
  textLimits?: CampaignCustomizationConfig['textLimits'];
  cardSettings?: PlacementCardSettings;
  previewViewport?: 'desktop' | 'mobile';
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
  inlineMiniBarPosition = 'right',
  textLimits,
  cardSettings,
  previewViewport
}) => {
  const topCardSettings = resolvePlacementCardSettings({ 'top-header': cardSettings }, 'top-header');
  const showTopCardText = topCardSettings.contentMode !== 'image-only';
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() => previewViewport ? previewViewport === 'mobile' : typeof window !== 'undefined' ? window.innerWidth < 640 : false);

  useEffect(() => {
    if (previewViewport) {
      setIsMobile(previewViewport === 'mobile');
      return;
    }
    const handleResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [previewViewport]);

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
  const withinCardCtaPosition: AdOpportunityWithinCardPosition = topRule?.withinCardCtaPosition || 'inline_heading';
  const wordLimitEnabled = textLimits?.enableDisplayWordLimits === true;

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

  const realVisibleBanners = useMemo(
    () => visibleBanners.filter((banner) => banner.id !== 'demo-your-ad-here'),
    [visibleBanners]
  );
  const hasRealVisibleBanners = realVisibleBanners.length > 0;
  const shouldShowCategoryCta = Boolean(
    showTopCategoryCta && (hasRealVisibleBanners || !suppressEmptyPlaceholder)
  );
  const hasOpportunityRow = Boolean(shouldShowCategoryCta || inlineMiniBar);

  if (!isEnabled) return null;
  if (!hasRealVisibleBanners && !hasOpportunityRow) return null;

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

  const rawHeight = isMobile
    ? (bannerDimensions?.mobileHeight && bannerDimensions.mobileHeight !== 'auto' ? bannerDimensions.mobileHeight : undefined)
    : (bannerDimensions?.desktopHeight && bannerDimensions.desktopHeight !== 'auto' ? bannerDimensions.desktopHeight : undefined);

  const numericHeight = rawHeight ? parseInt(rawHeight, 10) : NaN;
  const isExplicitHeight = !isNaN(numericHeight) && numericHeight > 0;
  const configuredCardMinHeight = isMobile ? topCardSettings.mobileMinHeightPx : topCardSettings.desktopMinHeightPx;
  const effectiveBannerMinHeight = Math.max(isExplicitHeight ? numericHeight : 0, configuredCardMinHeight || 0);
  const hasResponsiveHeight = effectiveBannerMinHeight > 0;

  // Both legacy banner dimensions and the new placement minimum-height control
  // share the same responsive sizing scale. Height remains a minimum to avoid
  // clipping long copy or wrapped buttons on narrow screens.
  const isMicro = hasResponsiveHeight && effectiveBannerMinHeight <= 42;
  const isCompact = hasResponsiveHeight && effectiveBannerMinHeight > 42 && effectiveBannerMinHeight <= 54;
  const isStandardSlim = hasResponsiveHeight && effectiveBannerMinHeight > 54 && effectiveBannerMinHeight <= 68;
  const isSpacious = hasResponsiveHeight && effectiveBannerMinHeight > 68;
  const titleFontSize = hasResponsiveHeight
    ? Math.max(10, Math.min(22, Math.round(effectiveBannerMinHeight * 0.22)))
    : 14;
  const descriptionFontSize = hasResponsiveHeight
    ? Math.max(10, Math.min(14, Math.round(effectiveBannerMinHeight * 0.16)))
    : 12;

  const rootContainerStyle: React.CSSProperties = {
    maxWidth: targetWidth
  };
  const bannerContentStyle: React.CSSProperties = hasResponsiveHeight
    ? {
        minHeight: effectiveBannerMinHeight ? `${effectiveBannerMinHeight}px` : undefined,
        '--top-banner-title-size': `${titleFontSize}px`,
        '--top-banner-description-size': `${descriptionFontSize}px`
      } as React.CSSProperties
    : {
        '--top-banner-title-size': '14px',
        '--top-banner-description-size': '12px'
      } as React.CSSProperties;

  const paddingClass = isMicro
    ? 'px-2 py-0.5 sm:px-3'
    : isCompact
    ? 'px-2.5 py-1 sm:px-4'
    : isStandardSlim
    ? 'px-3 py-1.5 sm:px-4'
    : isSpacious
    ? 'px-4 py-2 sm:px-6'
    : bannerAppearance?.paddingPreset === 'compact'
    ? 'px-3 py-1.5 sm:py-2'
    : bannerAppearance?.paddingPreset === 'spacious'
    ? 'px-6 py-4 sm:py-5'
    : 'px-4 py-2.5 sm:py-3';

  const radiusClass = bannerAppearance?.borderRadiusPreset === 'none' ? 'rounded-none' : bannerAppearance?.borderRadiusPreset === 'sm' ? 'rounded-sm' : bannerAppearance?.borderRadiusPreset === 'md' ? 'rounded-md' : bannerAppearance?.borderRadiusPreset === 'lg' ? 'rounded-lg' : bannerAppearance?.borderRadiusPreset === 'xl' ? 'rounded-xl' : bannerAppearance?.borderRadiusPreset === '2xl' ? 'rounded-2xl' : bannerAppearance?.borderRadiusPreset === 'full' ? 'rounded-full' : 'rounded-none';
  const textAlignClass = bannerAppearance?.textAlignment === 'center' ? 'text-center' : bannerAppearance?.textAlignment === 'right' ? 'text-right' : 'text-left';

  const topDefaults = DEFAULT_PLACEMENT_IMAGE_LAYOUTS['top-header'];
  const rawLayoutMode = imageLayout?.layoutMode || (bannerAppearance?.imagePosition === 'right' ? 'right' : bannerAppearance?.imagePosition === 'top' ? 'top' : topDefaults.layoutMode);
  // In compact heights, force side-by-side (left) so image doesn't stack vertically and cause clipping
  const effectiveLayoutMode = (isMicro || isCompact) && rawLayoutMode === 'top' ? 'left' : rawLayoutMode;

  const effectiveImageLayout: Required<PlacementImageLayoutConfig> = {
    enabled: imageLayout?.enabled !== undefined ? imageLayout.enabled !== false : (bannerAppearance?.showBannerImage !== false),
    layoutMode: effectiveLayoutMode,
    imagePercent: Math.min(70, Math.max(15, Math.round(Number(imageLayout?.imagePercent ?? topDefaults.imagePercent)))),
    imageFit: imageLayout?.imageFit || bannerAppearance?.imageFit || topDefaults.imageFit,
    imageAspectPreset: imageLayout?.imageAspectPreset || topDefaults.imageAspectPreset || 'compact',
    backgroundOverlayOpacity: Math.min(95, Math.max(20, Math.round(Number(imageLayout?.backgroundOverlayOpacity ?? topDefaults.backgroundOverlayOpacity ?? 70)))),
    imageFocalPosition: imageLayout?.imageFocalPosition || topDefaults.imageFocalPosition || 'center',
    frameStyle: imageLayout?.frameStyle || topDefaults.frameStyle || 'glass'
  };
  const showCreativeImage = effectiveImageLayout.enabled && effectiveImageLayout.layoutMode !== 'hidden' && topCardSettings.contentMode !== 'text-only';
  const isSideSplit = effectiveImageLayout.layoutMode === 'left' || effectiveImageLayout.layoutMode === 'right';
  const imgRowClass = getPlacementContentRowClass(effectiveImageLayout.layoutMode, isMicro ? 'gap-1.5' : isCompact ? 'gap-2' : 'gap-2.5');

  const scaledImageHeight = isMicro
    ? Math.max(18, effectiveBannerMinHeight - 8)
    : isCompact
    ? Math.max(24, effectiveBannerMinHeight - 12)
    : isStandardSlim
    ? Math.max(32, effectiveBannerMinHeight - 16)
    : isSpacious
    ? Math.max(44, effectiveBannerMinHeight - 20)
    : undefined;

  const hasMorePages = activeCount > visibleSlotsCount;

  const renderTopOpportunityRow = (keySuffix: string) => {
    const showBtn = shouldShowCategoryCta;
    const showMini = Boolean(inlineMiniBar);

    if (!showBtn && !showMini) return null;

    const btn = showBtn ? (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); handleAction(demoBannerAd); }}
        className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/65 bg-amber-400/15 px-2.5 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.16)] transition-all hover:border-amber-300 hover:bg-amber-400/25 whitespace-nowrap cursor-pointer ${showMini ? '' : 'ml-auto'}`}
        aria-label="Advertise in the top banner placement"
      >
        <Crown className="h-2.5 w-2.5 text-amber-300 shrink-0" />
        <span>Your Ad Here</span>
        <ArrowRight className="h-2.5 w-2.5 shrink-0" />
      </button>
    ) : null;

    return (
      <div
        key={`top-opportunity-${keySuffix}`}
        className="w-full bg-slate-950/90 border-b border-slate-800/70"
      >
        <div className="max-w-7xl mx-auto w-full px-3 sm:px-6 flex items-center justify-between gap-2 py-1 text-white">
          {showMini ? (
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
          ) : (
            btn
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      style={rootContainerStyle}
      className="relative w-full z-30 mx-auto space-y-0"
    >
      {/* 1. Above Opportunity / Mini Bar Row (Own dedicated space) */}
      {topCtaPosition === 'top' && hasOpportunityRow && hasRealVisibleBanners && renderTopOpportunityRow('above')}

      {/* 2. Real Banner Cards (Height-controlled & proportionally scaled) */}
      {realVisibleBanners.map((activeBanner, slotIdx) => {
        const style = themeClasses[activeBanner.theme] || themeClasses.indigo;
        const displayHeadline = truncateDisplayWords(activeBanner.headline, textLimits?.displayHeadingMaxWords, wordLimitEnabled);
        const displayBody = truncateDisplayWords(activeBanner.bodyText, textLimits?.displayDescriptionMaxWords, wordLimitEnabled);
        const eachCardCtaBtn = showTopEachCardCta ? (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); handleAction(demoBannerAd); }}
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300/65 bg-slate-950/90 font-black text-amber-200 hover:border-amber-200 cursor-pointer ${
              isMicro ? 'px-1.5 py-0 text-[8px] leading-tight' : 'px-2 py-0.5 text-[9px] leading-tight'
            }`}
          >
            <Crown className="h-2.5 w-2.5 text-amber-300 shrink-0" />
            <span>Your Ad Here</span>
          </button>
        ) : null;

        return (
          <div
            key={`${activeBanner.id}-${slotIdx}`}
            onClick={() => handleAction(activeBanner)}
            style={bannerContentStyle}
            className={`relative w-full min-w-0 ${style.bg} border-b ${style.border} ${topCardSettings.contentMode === 'image-only' && topCardSettings.imageFrameMode === 'full-bleed' ? 'p-0' : paddingClass} ${radiusClass} transition-all duration-300 cursor-pointer group shadow-lg overflow-hidden flex flex-col items-stretch justify-center`}
          >
            {showCreativeImage && (
              <PlacementBackgroundLayer
                imageUrl={activeBanner.imageUrl}
                alt={activeBanner.title}
                layout={effectiveImageLayout}
              />
            )}
            {showTopEachCardCta && withinCardCtaPosition === 'top' && (
              <div className="relative z-20 w-full max-w-7xl mx-auto flex justify-end pb-1">
                {eachCardCtaBtn}
              </div>
            )}
            <div className="relative z-10 max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-white w-full min-w-0">
              {/* Left/Top/Right Media + Headline + Body */}
              <div
                style={getSplitContainerVars(effectiveImageLayout.imagePercent)}
                className={`${imgRowClass} w-full sm:flex-1 min-w-0 flex items-center`}
              >
                {showCreativeImage && activeBanner.imageUrl ? (
                  effectiveImageLayout.layoutMode !== 'background' && (
                    <PlacementImageBox
                      imageUrl={activeBanner.imageUrl}
                      alt={activeBanner.title}
                      placement="top-header"
                      layout={effectiveImageLayout}
                      frameMode={topCardSettings.imageFrameMode}
                      bleedInsetPx={topCardSettings.contentMode === 'image-only' ? 0 : 16}
                      maxHeight={scaledImageHeight}
                      roundedClass={isMicro ? 'rounded-md' : 'rounded-lg'}
                    />
                  )
                ) : (
                  bannerAppearance?.showBannerImage !== false && effectiveImageLayout.layoutMode !== 'hidden' && (
                    <div className={`rounded-lg flex items-center justify-center flex-shrink-0 shadow-md bg-white/10 text-emerald-400 ${
                      isMicro ? 'w-5 h-5' : isCompact ? 'w-6 h-6' : isStandardSlim ? 'w-7 h-7' : 'w-9 h-9 rounded-xl'
                    }`}>
                      <Megaphone className={`animate-bounce ${
                        isMicro ? 'w-2.5 h-2.5' : isCompact ? 'w-3 h-3' : isStandardSlim ? 'w-3.5 h-3.5' : 'w-4 h-4'
                      }`} />
                    </div>
                  )
                )}

                <div className={`flex-1 min-w-0 ${isSideSplit ? '' : 'w-full'} ${textAlignClass}`} style={{ display: showTopCardText ? undefined : 'none' }}>
                  <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                    {bannerAppearance?.showBadge !== false && activeBanner.badgeText && (
                      <span className={`uppercase tracking-wider font-extrabold border shrink-0 ${style.badge} ${
                        isMicro
                          ? 'text-[8px] sm:text-[9px] px-1 py-0 leading-tight rounded'
                          : isCompact
                          ? 'text-[9px] sm:text-[10px] px-1.5 py-0.5 leading-none rounded-full'
                          : 'text-[10px] px-2 py-0.5 rounded-full'
                      }`}>
                        {activeBanner.badgeText}
                      </span>
                    )}
                    <h4
                      className="min-w-0 flex-1 font-bold text-white group-hover:text-amber-300 transition-colors leading-tight line-clamp-2 break-words"
                      style={{ fontSize: 'var(--top-banner-title-size, 14px)' }}
                    >
                      {displayHeadline}
                    </h4>
                    {showTopEachCardCta && withinCardCtaPosition === 'inline_heading' && (
                      <span className="ml-auto shrink-0">{eachCardCtaBtn}</span>
                    )}
                  </div>
                  {!isMicro && displayBody && (
                    <p
                      className="mt-0.5 max-w-3xl text-slate-300 leading-snug line-clamp-2 break-words"
                      style={{ fontSize: 'var(--top-banner-description-size, 12px)' }}
                    >
                      {displayBody}
                    </p>
                  )}
                </div>
              </div>

              {/* Right Side: Navigation Dots / Arrows (only on primary slot if multi) + CTA Button + Dismiss Button */}
              <div className={`flex min-w-0 max-w-full flex-wrap items-center gap-1.5 sm:gap-2.5 shrink-0 ${
                bannerAppearance?.ctaAlignment === 'left'
                  ? 'justify-start'
                  : bannerAppearance?.ctaAlignment === 'center'
                  ? 'justify-center'
                  : 'justify-end'
              }`}>
                {slotIdx === 0 && hasMorePages && (
                  <div className="flex items-center space-x-1.5 mr-1" onClick={(e) => e.stopPropagation()}>
                    {bannerBehavior?.showNavigationArrows !== false && (
                      <button
                        type="button"
                        onClick={handlePrev}
                        className={`${isMicro ? 'p-0.5 rounded-md' : isCompact ? 'p-1 rounded-md' : 'p-1 rounded-lg'} bg-black/30 hover:bg-black/50 text-slate-300 hover:text-white transition-all cursor-pointer`}
                        title="Previous Announcement"
                      >
                        <ChevronLeft className={isMicro ? 'w-2.5 h-2.5' : isCompact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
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
                            className={`${isMicro ? 'h-1' : 'h-1.5'} rounded-full transition-all cursor-pointer ${
                              idx === safeIndex
                                ? (isMicro ? 'w-2.5 bg-white' : 'w-4 bg-white')
                                : (isMicro ? 'w-1 bg-white/40 hover:bg-white/70' : 'w-1.5 bg-white/40 hover:bg-white/70')
                            }`}
                          />
                        ))}
                      </div>
                    )}

                    {bannerBehavior?.showNavigationArrows !== false && (
                      <button
                        type="button"
                        onClick={handleNext}
                        className={`${isMicro ? 'p-0.5 rounded-md' : isCompact ? 'p-1 rounded-md' : 'p-1 rounded-lg'} bg-black/30 hover:bg-black/50 text-slate-300 hover:text-white transition-all cursor-pointer`}
                        title="Next Announcement"
                      >
                        <ChevronRight className={isMicro ? 'w-2.5 h-2.5' : isCompact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                      </button>
                    )}
                  </div>
                )}

                {showTopCardText && bannerAppearance?.showCtaButton !== false && activeBanner.ctaText && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAction(activeBanner);
                    }}
                    className={`font-black transition-all flex items-center active:scale-95 cursor-pointer shrink-0 ${style.button} ${
                      isMicro
                        ? 'px-2 py-0.5 text-[9px] sm:text-[10px] rounded-md shadow-none leading-tight gap-1'
                        : isCompact
                        ? 'px-2.5 py-1 text-[10px] sm:text-[11px] rounded-lg shadow-sm leading-tight gap-1'
                        : isStandardSlim
                        ? 'px-3 py-1 text-xs rounded-xl shadow-md gap-1.5'
                        : bannerAppearance?.ctaSizePreset === 'small'
                        ? 'px-2.5 py-1 text-[11px] rounded-xl shadow-md gap-1.5'
                        : bannerAppearance?.ctaSizePreset === 'large'
                        ? 'px-4 py-2 text-xs rounded-xl shadow-md gap-1.5'
                        : 'px-3.5 py-1.5 text-xs rounded-xl shadow-md gap-1.5'
                    }`}
                  >
                    <span>{activeBanner.ctaText}</span>
                    {activeBanner.ctaUrl?.startsWith('http') ? (
                      <ExternalLink className={isMicro ? 'w-2 h-2' : isCompact ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
                    ) : (
                      <ArrowRight className={`${isMicro ? 'w-2 h-2' : isCompact ? 'w-2.5 h-2.5' : 'w-3 h-3'} group-hover:translate-x-0.5 transition-transform`} />
                    )}
                  </button>
                )}

                {bannerAppearance?.showDismissButton !== false && bannerBehavior?.allowDismiss !== false && activeBanner.dismissable && (
                  <button
                    onClick={(e) => handleDismiss(e, activeBanner.id)}
                    className={`${isMicro ? 'p-0.5' : isCompact ? 'p-1' : 'p-1.5'} rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-all cursor-pointer`}
                    title="Dismiss announcement banner"
                  >
                    <X className={isMicro ? 'w-3 h-3' : isCompact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
                  </button>
                )}
              </div>
            </div>
            {showTopEachCardCta && withinCardCtaPosition === 'bottom' && (
              <div className="relative z-20 w-full max-w-7xl mx-auto flex justify-end pt-1">
                {eachCardCtaBtn}
              </div>
            )}
          </div>
        );
      })}

      {/* 3. Standalone Opportunity / Mini Bar Row when no real banner cards are visible */}
      {!hasRealVisibleBanners && hasOpportunityRow && renderTopOpportunityRow('standalone')}

      {/* 4. Below Opportunity / Mini Bar Row (Own dedicated space) */}
      {topCtaPosition === 'bottom' && hasOpportunityRow && hasRealVisibleBanners && renderTopOpportunityRow('below')}
    </div>
  );
};
