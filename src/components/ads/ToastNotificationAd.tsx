import React, { useState, useEffect, useMemo } from 'react';
import {
  Advertisement,
  AdTargetPage,
  PlacementRotationConfig,
  DEFAULT_PLACEMENT_ROTATION_CONFIG,
  PlacementImageLayoutConfig,
  PlacementViewport,
  DEFAULT_PLACEMENT_IMAGE_LAYOUTS,
  resolvePlacementImageLayout,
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
  getSplitContainerVars,
  usePlacementViewport
} from './PlacementImageFrame';
import { getRotatedItems } from '../../utils/adRotation';
import { X, ArrowRight, Zap, ChevronLeft, ChevronRight } from 'lucide-react';

interface ToastNotificationAdProps {
  ads: Advertisement[];
  currentPage: AdTargetPage;
  isEnabled?: boolean;
  showAdOpportunity?: boolean;
  adOpportunityDisplay?: AdOpportunityDisplayConfig;
  imageLayout?: PlacementImageLayoutConfig;
  onAdClick: (ad: Advertisement) => void;
  onNavigateTab?: (tab: 'jobs' | 'cv' | 'alerts' | 'dashboard') => void;
  rotationSettings?: PlacementRotationConfig;
  textLimits?: CampaignCustomizationConfig['textLimits'];
  cardSettings?: PlacementCardSettings;
  previewViewport?: PlacementViewport;
}

export const ToastNotificationAd: React.FC<ToastNotificationAdProps> = ({
  ads,
  currentPage,
  isEnabled = true,
  showAdOpportunity = true,
  adOpportunityDisplay,
  imageLayout,
  onAdClick,
  onNavigateTab,
  rotationSettings = DEFAULT_PLACEMENT_ROTATION_CONFIG,
  textLimits,
  cardSettings,
  previewViewport
}) => {
  const activeViewport = usePlacementViewport(previewViewport);
  const effectiveImageLayout = resolvePlacementImageLayout(
    imageLayout ? { 'toast-float': imageLayout } : { 'toast-float': DEFAULT_PLACEMENT_IMAGE_LAYOUTS['toast-float'] },
    'toast-float',
    activeViewport
  );
  const toastCardSettings = resolvePlacementCardSettings({ 'toast-float': cardSettings }, 'toast-float');
  const showToastText = toastCardSettings.contentMode !== 'image-only';
  const showToastImage = effectiveImageLayout.enabled && effectiveImageLayout.layoutMode !== 'hidden' && toastCardSettings.contentMode !== 'text-only';
  const toastRule = adOpportunityDisplay?.adPlacements?.['toast-float'];
  const showToastOpportunityCta = showAdOpportunity && toastRule?.enabled !== false && (
    !toastRule ||
    toastRule.displayMode === 'each_card' ||
    toastRule.displayMode === 'placement_level' ||
    toastRule.displayMode === 'whole_category' ||
    (toastRule.displayMode === 'manual' && (toastRule.showOnEachCard || toastRule.showOnPlacement || toastRule.showOnCategory))
  );
  const toastWithinCardPos: AdOpportunityWithinCardPosition = toastRule?.withinCardCtaPosition || 'inline_heading';
  const wordLimitEnabled = textLimits?.enableDisplayWordLimits === true;
  const [dismissedToastIds, setDismissedToastIds] = useState<string[]>([]);
  const [isReady, setIsReady] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  const orderedCandidates = useMemo(() => {
    const filtered = ads.filter(
      (ad) =>
        isAdCurrentlyRunning(ad) &&
        (ad.type === 'notification' || ad.placement === 'toast-float') &&
        (ad.targetPages.includes('all') || ad.targetPages.includes(currentPage)) &&
        !dismissedToastIds.includes(ad.id)
    );
    const rotationEnabled = rotationSettings?.enabled !== false;
    const seqMode = rotationEnabled ? (rotationSettings?.sequenceMode || 'sequential_per_visit') : 'fixed';
    return getRotatedItems(filtered, 'ad_toast-float', seqMode);
  }, [ads, currentPage, dismissedToastIds, rotationSettings?.enabled, rotationSettings?.sequenceMode]);

  useEffect(() => {
    if (!isEnabled || orderedCandidates.length === 0) {
      setIsReady(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setIsReady(true);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [isEnabled, orderedCandidates.length]);

  const rotationEnabled = rotationSettings?.enabled !== false;
  const isAutoRotate = rotationEnabled && rotationSettings?.autoRotateTimed !== false;
  const intervalMs = Math.max(2, Math.min(120, Number(rotationSettings?.intervalSeconds) || 6)) * 1000;

  useEffect(() => {
    if (!isReady || orderedCandidates.length <= 1 || !isAutoRotate || isPaused) return;
    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % orderedCandidates.length);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isReady, orderedCandidates.length, isAutoRotate, isPaused, intervalMs]);

  if (!isEnabled || orderedCandidates.length === 0 || !isReady) return null;

  const safeIndex = currentIndex % orderedCandidates.length;
  const visibleAd = orderedCandidates[safeIndex];
  if (!visibleAd) return null;

  const handleDismiss = (e: React.MouseEvent) => {
    e.stopPropagation();
    setDismissedToastIds((prev) => [...prev, visibleAd.id]);
    setCurrentIndex(0);
  };

  const handleAction = () => {
    onAdClick(visibleAd);

    if (visibleAd.ctaUrl) {
      if (visibleAd.ctaUrl.startsWith('#') && onNavigateTab) {
        const tab = visibleAd.ctaUrl.replace('#', '') as 'jobs' | 'cv' | 'alerts' | 'dashboard';
        if (['jobs', 'cv', 'alerts', 'dashboard'].includes(tab)) {
          onNavigateTab(tab);
          return;
        }
      }

      if (visibleAd.ctaUrl.startsWith('http')) {
        window.open(visibleAd.ctaUrl, '_blank', 'noopener,noreferrer');
      }
    }
  };

  const hasToastMedia = showToastImage && Boolean(visibleAd.imageUrl);
  const isSideSplit = effectiveImageLayout.layoutMode === 'left' || effectiveImageLayout.layoutMode === 'right';
  const toastRowClass = hasToastMedia
    ? getPlacementContentRowClass(effectiveImageLayout.layoutMode, 'gap-3', 'items-center')
    : 'flex flex-row items-start gap-3';

  const renderToastEachCta = (extraClass = '') => (
    showToastOpportunityCta ? (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onAdClick({
            id: 'demo-your-ad-here-toast',
            title: 'Your Ad Here — Floating Notification',
            type: 'notification',
            placement: 'toast-float',
            targetPages: ['all'],
            status: 'active',
            approvalStatus: 'Approved',
            submittedByUserId: 'system-demo',
            submittedByUserName: 'Platform Promotion',
            headline: 'Your Ad Here',
            bodyText: 'Reach candidates with floating alert ads.',
            badgeText: 'Advertise Here',
            ctaText: 'Choose Ad Package',
            ctaUrl: '',
            theme: 'amber',
            dismissable: true,
            impressions: 0,
            clicks: 0,
            createdAt: new Date().toISOString(),
            durationUnit: 'days',
            durationValue: 1
          } as Advertisement);
        }}
        className={`px-2 py-0.5 rounded-full border border-amber-400/60 bg-amber-400/15 text-[9px] font-black text-amber-200 hover:bg-amber-400/25 cursor-pointer shrink-0 ${extraClass}`}
      >
        Your Ad Here →
      </button>
    ) : null
  );
  const displayHeadline = truncateDisplayWords(visibleAd.headline, textLimits?.displayHeadingMaxWords, wordLimitEnabled);
  const displayBody = truncateDisplayWords(visibleAd.bodyText, textLimits?.displayDescriptionMaxWords, wordLimitEnabled);

  return (
    <div
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onClick={handleAction}
      className={`fixed bottom-6 right-6 z-40 max-w-sm w-full bg-slate-900/95 backdrop-blur-md border border-emerald-500/40 hover:border-emerald-400 rounded-2xl ${toastCardSettings.contentMode === 'image-only' && toastCardSettings.imageFrameMode === 'full-bleed' ? 'p-0' : 'p-4'} shadow-2xl transition-all duration-300 cursor-pointer group hover:scale-[1.02] animate-slideInRight overflow-hidden`}
    >
      {showToastImage && (
        <PlacementBackgroundLayer
          imageUrl={visibleAd.imageUrl}
          alt={visibleAd.title}
          layout={effectiveImageLayout}
        />
      )}
      {toastWithinCardPos === 'top' && renderToastEachCta('absolute top-3 right-11 z-20')}
      <div
        style={getSplitContainerVars(effectiveImageLayout.imagePercent)}
        className={`relative z-10 ${toastRowClass}`}
      >
        {/* Uploaded Image (when enabled & present) or Glowing Icon */}
        {hasToastMedia && effectiveImageLayout.layoutMode !== 'background' ? (
          <PlacementImageBox
            imageUrl={visibleAd.imageUrl}
            alt={visibleAd.title}
            placement="toast-float"
            layout={effectiveImageLayout}
            frameMode={toastCardSettings.imageFrameMode}
            bleedInsetPx={toastCardSettings.contentMode === 'image-only' ? 0 : 16}
            roundedClass="rounded-xl"
          />
        ) : !hasToastMedia && showToastText ? (
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-600 p-0.5 shadow-lg shadow-emerald-500/20 flex-shrink-0">
            <div className="w-full h-full bg-slate-950 rounded-[10px] flex items-center justify-center">
              <Zap className="w-5 h-5 text-emerald-400 animate-pulse" />
            </div>
          </div>
        ) : null}

        {/* Text Content */}
        <div className={`flex-1 min-w-0 ${isSideSplit && hasToastMedia ? '' : 'w-full'} pr-5`} style={{ display: showToastText ? undefined : 'none' }}>
          <div className="flex items-center justify-between gap-1.5 mb-1 flex-wrap">
            <div className="flex items-center space-x-2">
              <span className="text-[10px] uppercase font-black px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                {visibleAd.badgeText || 'Job Alert'}
              </span>
              {orderedCandidates.length > 1 ? (
                <span className="text-[10px] text-slate-400 font-mono font-bold">
                  {safeIndex + 1}/{orderedCandidates.length}
                </span>
              ) : (
                <span className="text-[10px] text-slate-500">Just now</span>
              )}
            </div>
            {toastWithinCardPos === 'inline_heading' && renderToastEachCta()}
          </div>

          <h4 className="text-xs font-bold text-white group-hover:text-emerald-300 transition-colors line-clamp-2">
            {displayHeadline}
          </h4>

          {displayBody && (
            <p className="text-[11px] text-slate-300 mt-1 line-clamp-2 leading-tight">
              {displayBody}
            </p>
          )}

          <div className="mt-2.5 flex items-center justify-between gap-2">
            {visibleAd.ctaText ? (
              <div className="flex items-center space-x-1 text-xs font-bold text-emerald-400 group-hover:underline">
                <span>{visibleAd.ctaText}</span>
                <ArrowRight className="w-3 h-3 group-hover:translate-x-1 transition-transform" />
              </div>
            ) : <span />}

            {toastWithinCardPos === 'bottom' && renderToastEachCta()}

            {orderedCandidates.length > 1 && (
              <div className="flex items-center space-x-1" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => setCurrentIndex((prev) => (prev - 1 + orderedCandidates.length) % orderedCandidates.length)}
                  className="p-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
                  title="Previous alert"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentIndex((prev) => (prev + 1) % orderedCandidates.length)}
                  className="p-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
                  title="Next alert"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Dismiss Button */}
        <button
          onClick={handleDismiss}
          className="absolute top-3 right-3 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-all cursor-pointer"
          title="Dismiss notification"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
