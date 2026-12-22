import React, { useState, useEffect, useMemo } from 'react';
import {
  Advertisement,
  AdTargetPage,
  PlacementRotationConfig,
  PromoDiscountBanner,
  DEFAULT_PLACEMENT_ROTATION_CONFIG,
  PlacementImageLayoutConfig,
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
import { CustomLandingCard } from '../../types/landing';
import { getRotatedItems, getVisibleWindow, getNextStepSize } from '../../utils/adRotation';
import { ArrowRight, ChevronLeft, ChevronRight, ExternalLink, Sparkles } from 'lucide-react';

interface RotatingPaidPromoAdsProps {
  ads: Advertisement[];
  activeBanners: PromoDiscountBanner[];
  rotationSettings?: PlacementRotationConfig;
  maxConcurrentSlots?: number;
  showAdOpportunity?: boolean;
  adOpportunityDisplay?: AdOpportunityDisplayConfig;
  imageLayout?: PlacementImageLayoutConfig;
  cardSettings?: PlacementCardSettings;
  onPaidAdCta: (ad: Advertisement) => void;
  onPromoBannerCta: (banner: PromoDiscountBanner) => void;
  inlineMiniBar?: React.ReactNode;
  inlineMiniBarPosition?: 'left' | 'right';
  textLimits?: CampaignCustomizationConfig['textLimits'];
  previewViewport?: 'desktop' | 'mobile';
}

export const RotatingPromoBannersSection: React.FC<RotatingPaidPromoAdsProps> = ({
  ads,
  activeBanners,
  rotationSettings = DEFAULT_PLACEMENT_ROTATION_CONFIG,
  maxConcurrentSlots = 1,
  showAdOpportunity = true,
  adOpportunityDisplay,
  imageLayout,
  cardSettings,
  onPaidAdCta,
  onPromoBannerCta,
  inlineMiniBar,
  inlineMiniBarPosition = 'right',
  textLimits,
  previewViewport
}) => {
  const activeViewport = usePlacementViewport(previewViewport);
  const effectivePromoImageLayout = resolvePlacementImageLayout(
    imageLayout ? { 'promo-discount-banner': imageLayout } : { 'promo-discount-banner': DEFAULT_PLACEMENT_IMAGE_LAYOUTS['promo-discount-banner'] },
    'promo-discount-banner',
    activeViewport
  );
  const promoCardSettings = resolvePlacementCardSettings({ 'promo-discount-banner': cardSettings }, 'promo-discount-banner');
  const promoDesktopCols = promoCardSettings.desktopGridColumns === 1 ? 1 : 2;
  const promoGridClass =
    promoDesktopCols === 1 || previewViewport === 'mobile'
      ? 'grid-cols-1'
      : 'grid-cols-1 md:grid-cols-2';
  const showPromoText = promoCardSettings.contentMode !== 'image-only';
  const showPromoImage = effectivePromoImageLayout.enabled && effectivePromoImageLayout.layoutMode !== 'hidden' && promoCardSettings.contentMode !== 'text-only';
  const promoRule = adOpportunityDisplay?.adPlacements?.['promo-discount-banner'];
  const promoRuleEnabled = showAdOpportunity && promoRule?.enabled !== false;
  const showPromoCategoryCta = promoRuleEnabled && (
    !promoRule ||
    promoRule.displayMode === 'whole_category' ||
    promoRule.displayMode === 'placement_level' ||
    (promoRule.displayMode === 'manual' && (promoRule.showOnCategory || promoRule.showOnPlacement))
  );
  const showPromoEachCardCta = promoRuleEnabled && Boolean(
    promoRule && (promoRule.displayMode === 'each_card' || (promoRule.displayMode === 'manual' && promoRule.showOnEachCard))
  );
  const promoWithinCardPosition: AdOpportunityWithinCardPosition = promoRule?.withinCardCtaPosition || 'inline_heading';
  const wordLimitEnabled = textLimits?.enableDisplayWordLimits === true;
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  const orderedPaidAds = useMemo(() => {
    const enabled = rotationSettings?.enabled !== false;
    const mode = enabled ? (rotationSettings?.sequenceMode || 'sequential_per_visit') : 'fixed';
    return getRotatedItems(ads, 'ad_promo-discount-banner', mode);
  }, [ads, rotationSettings?.enabled, rotationSettings?.sequenceMode]);

  const totalPaid = orderedPaidAds.length;
  const visibleCount = totalPaid > 0 ? Math.min(totalPaid, Math.max(1, Math.min(10, Number(maxConcurrentSlots) || 1))) : 0;
  const stepSize = getNextStepSize(totalPaid, visibleCount);
  const isAutoRotate = rotationSettings?.enabled !== false && rotationSettings?.autoRotateTimed !== false;
  const intervalMs = Math.max(2, Math.min(120, Number(rotationSettings?.intervalSeconds) || 6)) * 1000;

  useEffect(() => {
    if (totalPaid <= visibleCount || !isAutoRotate || isPaused) return;
    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => (prev + stepSize) % totalPaid);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [totalPaid, visibleCount, stepSize, isAutoRotate, isPaused, intervalMs]);

  const visiblePaidAds = useMemo(
    () => getVisibleWindow(orderedPaidAds, currentIndex, visibleCount),
    [orderedPaidAds, currentIndex, visibleCount]
  );

  const promoCtaPosition: 'top' | 'bottom' = promoRule?.ctaPosition === 'bottom' ? 'bottom' : 'top';
  const renderPromoOpportunityRow = () => {
    const btn = (
      <button
        type="button"
        onClick={() => onPromoBannerCta({
          id: 'promo-ad-opportunity',
          title: 'Your Ad Here — Promotional Banner',
          description: 'Promote your campaign in the promotional banner placement.',
          discountPercent: 0,
          ctaText: 'Choose Ad Package'
        } as PromoDiscountBanner)}
        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/65 bg-amber-400/15 px-2.5 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.16)] transition-all hover:border-amber-300 hover:bg-amber-400/25 whitespace-nowrap cursor-pointer"
      >
        <Sparkles className="h-2.5 w-2.5 text-amber-300 shrink-0" /> Your Ad Here <ArrowRight className="h-2.5 w-2.5 shrink-0" />
      </button>
    );
    return (
      <div className={`flex items-center gap-2 ${inlineMiniBar ? 'justify-between' : 'justify-end'}`}>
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

  if (activeBanners.length === 0 && visiblePaidAds.length === 0) {
    if (!showPromoCategoryCta) return null;
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {renderPromoOpportunityRow()}
      </div>
    );
  }

  return (
    <div
      className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-3"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {showPromoCategoryCta && promoCtaPosition === 'top' && renderPromoOpportunityRow()}
      <div className={`grid ${promoGridClass} gap-3 items-stretch`}>
      {activeBanners.map((banner) => (
        <div
          key={banner.id}
          className={`relative overflow-hidden rounded-2xl p-4 sm:p-5 bg-gradient-to-r ${banner.bgGradient || 'from-amber-600 via-rose-600 to-indigo-700'} text-white shadow-xl shadow-amber-500/10 flex flex-col items-start justify-between gap-3 border border-white/20 h-full`}
        >
          <div className="space-y-1">
            <div className="flex items-center space-x-2">
              <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-black/30 backdrop-blur-sm border border-white/30 text-white">
                {banner.badgeText || '🔥 SPECIAL OFFER'}
              </span>
              <span className="text-xs font-black font-mono bg-white/20 px-2 py-0.5 rounded text-white">
                {banner.discountPercent}% OFF
              </span>
              {banner.promoCode && (
                <span className="text-xs font-mono font-bold bg-black/40 px-2 py-0.5 rounded border border-white/20">
                  Use Code: {banner.promoCode}
                </span>
              )}
            </div>
            <h4 className="text-sm sm:text-base font-black tracking-tight">{banner.title}</h4>
            <p className="text-xs text-white/90 max-w-2xl">{banner.description}</p>
          </div>
          <button
            onClick={() => onPromoBannerCta(banner)}
            className="px-5 py-2.5 rounded-xl bg-white text-slate-950 hover:bg-slate-100 font-black text-xs shadow-lg transition-all active:scale-95 cursor-pointer shrink-0"
          >
            {banner.ctaText || 'Book Discount Ad'} →
          </button>
        </div>
      ))}
      </div>

      {visiblePaidAds.length > 0 && (
        <div className={`grid ${promoGridClass} gap-3 items-stretch`}>
          {visiblePaidAds.map((ad) => {
            const hasImage = showPromoImage && Boolean(ad.imageUrl);
            const isSideSplit = hasImage && (effectivePromoImageLayout.layoutMode === 'left' || effectivePromoImageLayout.layoutMode === 'right');
            const isTop = hasImage && effectivePromoImageLayout.layoutMode === 'top';
            const displayHeadline = truncateDisplayWords(ad.headline, textLimits?.displayHeadingMaxWords, wordLimitEnabled);
            const displayBody = truncateDisplayWords(ad.bodyText, textLimits?.displayDescriptionMaxWords, wordLimitEnabled);
            const renderPromoEachCta = (extraClass = '') => (
              showPromoEachCardCta ? (
                <button
                  type="button"
                  onClick={() => onPromoBannerCta({
                    id: 'promo-ad-opportunity',
                    title: 'Your Ad Here — Promotional Banner',
                    description: 'Promote your campaign in the promotional banner placement.',
                    discountPercent: 0,
                    ctaText: 'Choose Ad Package'
                  } as PromoDiscountBanner)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300/70 bg-slate-950/90 px-2 py-0.5 text-[9px] font-black text-amber-200 cursor-pointer ${extraClass}`}
                >
                  <Sparkles className="h-2.5 w-2.5 text-amber-300 shrink-0" /> Your Ad Here
                </button>
              ) : null
            );
            return (
              <div
                key={ad.id}
                style={{ ...getSplitContainerVars(effectivePromoImageLayout.imagePercent), minHeight: (activeViewport === 'mobile' ? promoCardSettings.mobileMinHeightPx : promoCardSettings.desktopMinHeightPx) || undefined }}
                className={`relative overflow-hidden rounded-2xl ${promoCardSettings.contentMode === 'image-only' && promoCardSettings.imageFrameMode === 'full-bleed' ? 'p-0' : 'p-4 sm:p-5'} bg-gradient-to-r from-rose-700 via-amber-600 to-indigo-700 text-white shadow-xl border border-white/20 transition-all`}
              >
                {showPromoImage && (
                  <PlacementBackgroundLayer
                    imageUrl={ad.imageUrl}
                    alt={ad.title || ad.headline}
                    layout={effectivePromoImageLayout}
                  />
                )}
                {promoWithinCardPosition === 'top' && renderPromoEachCta('absolute top-2 right-3 z-20')}
                {promoWithinCardPosition === 'bottom' && renderPromoEachCta('absolute bottom-2 right-3 z-20')}
                <div
                  className={`relative z-10 ${
                    isSideSplit
                      ? getPlacementContentRowClass(effectivePromoImageLayout.layoutMode, 'gap-3 sm:gap-4', 'items-center')
                      : isTop
                      ? 'flex flex-col items-stretch gap-4'
                      : 'flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4'
                  }`}
                >
                  {hasImage && effectivePromoImageLayout.layoutMode !== 'background' && (
                    <PlacementImageBox
                      imageUrl={ad.imageUrl}
                      alt={ad.title || ad.headline}
                      placement="promo-discount-banner"
                      layout={effectivePromoImageLayout}
                      frameMode={promoCardSettings.imageFrameMode}
                      bleedInsetPx={promoCardSettings.contentMode === 'image-only' ? 0 : 16}
                      roundedClass="rounded-xl"
                    />
                  )}
                  {showPromoText && <div className={`${isSideSplit ? 'flex-1 min-w-0' : 'flex-1 min-w-0 w-full'} flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4`}>
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-black/30 border border-white/30">
                          {ad.badgeText || 'SPECIAL OFFER'}
                        </span>
                        {Number(ad.discountPercent || 0) > 0 && (
                          <span className="text-xs font-black font-mono bg-white/20 px-2 py-0.5 rounded">
                            {ad.discountPercent}% OFF
                          </span>
                        )}
                        {ad.promoCode && (
                          <span className="text-xs font-mono font-bold bg-black/40 px-2 py-0.5 rounded">
                            Use Code: {ad.promoCode}
                          </span>
                        )}
                        {promoWithinCardPosition === 'inline_heading' && renderPromoEachCta('ml-auto')}
                      </div>
                      <h4 className="text-sm sm:text-base font-black tracking-tight">{displayHeadline}</h4>
                      <p className="text-xs text-white/90 max-w-2xl">{displayBody}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => onPaidAdCta(ad)}
                        className="px-5 py-2.5 rounded-xl bg-white text-slate-950 hover:bg-slate-100 font-black text-xs shadow-lg transition-all active:scale-95 cursor-pointer shrink-0"
                      >
                        {ad.ctaText || 'Claim Offer'} →
                      </button>
                    </div>
                  </div>}
                </div>
              </div>
            );
          })}

          {totalPaid > visibleCount && (
            <div className="col-span-full flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setCurrentIndex((prev) => (prev - stepSize + totalPaid) % totalPaid)}
                className="p-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                title="Previous promotional banner"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="text-[10px] text-slate-400 font-mono">
                {(currentIndex % totalPaid) + 1} / {totalPaid}
              </span>
              <button
                type="button"
                onClick={() => setCurrentIndex((prev) => (prev + stepSize) % totalPaid)}
                className="p-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                title="Next promotional banner"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
      {showPromoCategoryCta && promoCtaPosition === 'bottom' && renderPromoOpportunityRow()}
    </div>
  );
};

interface RotatingAnnouncementCardsSectionProps {
  activeCards: CustomLandingCard[];
  paidAnnouncementAds: Advertisement[];
  activePromo?: PromoDiscountBanner;
  showPromoDesktop: boolean;
  showPromoMobile: boolean;
  rotationSettings?: PlacementRotationConfig;
  maxConcurrentSlots?: number;
  showAdOpportunity?: boolean;
  adOpportunityDisplay?: AdOpportunityDisplayConfig;
  imageLayout?: PlacementImageLayoutConfig;
  cardSettings?: PlacementCardSettings;
  onPaidAdCta: (ad: Advertisement) => void;
  onAdDestination: (url: string) => void;
  inlineMiniBar?: React.ReactNode;
  inlineMiniBarPosition?: 'left' | 'right';
  textLimits?: CampaignCustomizationConfig['textLimits'];
  previewViewport?: 'desktop' | 'mobile';
}

export const RotatingAnnouncementCardsSection: React.FC<RotatingAnnouncementCardsSectionProps> = ({
  activeCards,
  paidAnnouncementAds,
  activePromo,
  showPromoDesktop,
  showPromoMobile,
  rotationSettings = DEFAULT_PLACEMENT_ROTATION_CONFIG,
  maxConcurrentSlots = 2,
  showAdOpportunity = true,
  adOpportunityDisplay,
  imageLayout,
  cardSettings,
  onPaidAdCta,
  onAdDestination,
  inlineMiniBar,
  inlineMiniBarPosition = 'right',
  textLimits,
  previewViewport
}) => {
  const activeViewport = usePlacementViewport(previewViewport);
  const effectiveAnnouncementLayout = resolvePlacementImageLayout(
    imageLayout ? { 'dynamic-announcement-card': imageLayout } : { 'dynamic-announcement-card': DEFAULT_PLACEMENT_IMAGE_LAYOUTS['dynamic-announcement-card'] },
    'dynamic-announcement-card',
    activeViewport
  );
  const announcementCardSettings = resolvePlacementCardSettings({ 'dynamic-announcement-card': cardSettings }, 'dynamic-announcement-card');
  const annDesktopCols = announcementCardSettings.desktopGridColumns === 1 ? 1 : 2;
  const annIsTwoColDesktop = annDesktopCols === 2 && previewViewport !== 'mobile';
  const annGridClass = annIsTwoColDesktop ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1';
  const showAnnouncementText = announcementCardSettings.contentMode !== 'image-only';
  const showAnnouncementImage = effectiveAnnouncementLayout.enabled && effectiveAnnouncementLayout.layoutMode !== 'hidden' && announcementCardSettings.contentMode !== 'text-only';
  const annRule = adOpportunityDisplay?.adPlacements?.['dynamic-announcement-card'];
  const annRuleEnabled = showAdOpportunity && annRule?.enabled !== false;
  const showAnnCategoryCta = annRuleEnabled && (
    !annRule ||
    annRule.displayMode === 'whole_category' ||
    annRule.displayMode === 'placement_level' ||
    (annRule.displayMode === 'manual' && (annRule.showOnCategory || annRule.showOnPlacement))
  );
  const showAnnEachCardCta = annRuleEnabled && Boolean(
    annRule && (annRule.displayMode === 'each_card' || (annRule.displayMode === 'manual' && annRule.showOnEachCard))
  );
  const annWithinCardPosition: AdOpportunityWithinCardPosition = annRule?.withinCardCtaPosition || 'inline_heading';
  const wordLimitEnabled = textLimits?.enableDisplayWordLimits === true;
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  const orderedPaidAds = useMemo(() => {
    const enabled = rotationSettings?.enabled !== false;
    const mode = enabled ? (rotationSettings?.sequenceMode || 'sequential_per_visit') : 'fixed';
    return getRotatedItems(paidAnnouncementAds, 'ad_dynamic-announcement-card', mode);
  }, [paidAnnouncementAds, rotationSettings?.enabled, rotationSettings?.sequenceMode]);

  const totalPaid = orderedPaidAds.length;
  const visibleCount = totalPaid > 0 ? Math.min(totalPaid, Math.max(1, Math.min(10, Number(maxConcurrentSlots) || 1))) : 0;
  const stepSize = getNextStepSize(totalPaid, visibleCount);
  const isAutoRotate = rotationSettings?.enabled !== false && rotationSettings?.autoRotateTimed !== false;
  const intervalMs = Math.max(2, Math.min(120, Number(rotationSettings?.intervalSeconds) || 6)) * 1000;

  useEffect(() => {
    if (totalPaid <= visibleCount || !isAutoRotate || isPaused) return;
    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => (prev + stepSize) % totalPaid);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [totalPaid, visibleCount, stepSize, isAutoRotate, isPaused, intervalMs]);

  const visiblePaidAds = useMemo(
    () => getVisibleWindow(orderedPaidAds, currentIndex, visibleCount),
    [orderedPaidAds, currentIndex, visibleCount]
  );

  const effectiveShowPromoDesktop =
    showPromoDesktop && (activeCards.length + visiblePaidAds.length) % 2 === 1 && Boolean(activePromo);

  const annCtaPosition: 'top' | 'bottom' = annRule?.ctaPosition === 'bottom' ? 'bottom' : 'top';
  const renderAnnOpportunityRow = () => {
    const btn = (
      <button
        type="button"
        onClick={() => onPaidAdCta({
          id: 'demo-your-ad-here-announcement',
          title: 'Your Ad Here — Announcement Card',
          type: 'banner',
          placement: 'dynamic-announcement-card',
          targetPages: ['jobs'],
          status: 'active',
          approvalStatus: 'Approved',
          submittedByUserId: 'system-demo',
          submittedByUserName: 'Platform Promotion',
          headline: 'Your Ad Here',
          bodyText: 'Promote your company or campaign in a featured announcement card.',
          badgeText: 'Advertise Here',
          ctaText: 'Explore Ad Plans',
          ctaUrl: '',
          theme: 'amber',
          dismissable: false,
          impressions: 0,
          clicks: 0,
          createdAt: new Date().toISOString(),
          durationUnit: 'days',
          durationValue: 1
        } as Advertisement)}
        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/65 bg-amber-400/15 px-2.5 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.16)] transition-all hover:border-amber-300 hover:bg-amber-400/25 whitespace-nowrap cursor-pointer"
      >
        <Sparkles className="h-2.5 w-2.5 text-amber-300 shrink-0" /> Your Ad Here <ArrowRight className="h-2.5 w-2.5 shrink-0" />
      </button>
    );
    return (
      <div className={`flex items-center gap-2 ${inlineMiniBar ? 'justify-between' : 'justify-end'}`}>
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

  if (activeCards.length === 0 && visiblePaidAds.length === 0 && !showPromoMobile && !effectiveShowPromoDesktop && !showAnnCategoryCta) {
    return null;
  }

  return (
    <div
      className="w-full max-w-7xl mx-auto px-2 sm:px-4 md:px-6 lg:px-8 space-y-2"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {showAnnCategoryCta && annCtaPosition === 'top' && renderAnnOpportunityRow()}
      <div className={`grid ${annGridClass} gap-2.5 sm:gap-3 items-stretch`}>
        {activeCards.map((card, index) => (
          <div
            key={card.id}
            className={`min-w-0 p-3 sm:p-4 rounded-xl bg-gradient-to-r ${card.bgGradient || 'from-slate-900 to-indigo-950'} border border-white/10 text-white flex flex-col justify-between gap-3 shadow-lg ${annIsTwoColDesktop && index === activeCards.length - 1 && (activeCards.length + visiblePaidAds.length) % 2 === 1 && !effectiveShowPromoDesktop && visiblePaidAds.length === 0 ? 'md:col-span-2' : ''}`}
          >
            <div className="min-w-0 space-y-1.5">
              {card.imageUrl && (
                <img
                  src={card.imageUrl}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="w-full max-h-32 sm:max-h-36 rounded-lg object-cover border border-white/10"
                />
              )}
              {card.badge && (
                <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-black/40 text-amber-300 border border-white/20 inline-block">
                  {card.badge}
                </span>
              )}
              <h4 className="text-base sm:text-lg font-black leading-snug">{card.title}</h4>
              <p className="text-xs text-slate-300 leading-snug">{card.description}</p>
            </div>
            <button
              onClick={() => onAdDestination(card.buttonUrl)}
              className="self-start px-3.5 py-2 rounded-lg bg-white text-slate-950 font-bold text-xs hover:bg-slate-100 transition-all cursor-pointer shadow-md"
            >
              {card.buttonText} →
            </button>
          </div>
        ))}

        {visiblePaidAds.map((ad, idx) => {
          const hasImage = showAnnouncementImage && Boolean(ad.imageUrl);
          const isSideSplit = hasImage && (effectiveAnnouncementLayout.layoutMode === 'left' || effectiveAnnouncementLayout.layoutMode === 'right');
          const displayHeadline = truncateDisplayWords(ad.headline, textLimits?.displayHeadingMaxWords, wordLimitEnabled);
          const displayBody = truncateDisplayWords(ad.bodyText, textLimits?.displayDescriptionMaxWords, wordLimitEnabled);
          const renderAnnEachCta = (extraClass = '') => (
            showAnnEachCardCta ? (
              <button
                type="button"
                onClick={() => onPaidAdCta({
                  id: 'demo-your-ad-here-announcement',
                  title: 'Your Ad Here — Announcement Card',
                  type: 'banner',
                  placement: 'dynamic-announcement-card',
                  targetPages: ['jobs'],
                  status: 'active',
                  approvalStatus: 'Approved',
                  submittedByUserId: 'system-demo',
                  submittedByUserName: 'Platform Promotion',
                  headline: 'Your Ad Here',
                  bodyText: 'Promote your company or campaign in a featured announcement card.',
                  badgeText: 'Advertise Here',
                  ctaText: 'Explore Ad Plans',
                  ctaUrl: '',
                  theme: 'amber',
                  dismissable: false,
                  impressions: 0,
                  clicks: 0,
                  createdAt: new Date().toISOString(),
                  durationUnit: 'days',
                  durationValue: 1
                } as Advertisement)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/65 bg-amber-400/15 px-2 py-0.5 text-[9px] font-black text-amber-200 cursor-pointer ${extraClass}`}
              >
                <Sparkles className="h-2.5 w-2.5 text-amber-300 shrink-0" /> Your Ad Here
              </button>
            ) : null
          );
          return (
            <div
              key={`${ad.id}-${idx}`}
              style={{ ...getSplitContainerVars(effectiveAnnouncementLayout.imagePercent), minHeight: (activeViewport === 'mobile' ? announcementCardSettings.mobileMinHeightPx : announcementCardSettings.desktopMinHeightPx) || undefined }}
              className={`relative overflow-hidden min-w-0 ${announcementCardSettings.contentMode === 'image-only' && announcementCardSettings.imageFrameMode === 'full-bleed' ? 'p-0' : 'p-3 sm:p-4'} rounded-xl bg-gradient-to-r from-slate-900 to-indigo-950 border border-white/10 text-white flex flex-col justify-between gap-3 shadow-lg ${annIsTwoColDesktop && idx === visiblePaidAds.length - 1 && (activeCards.length + visiblePaidAds.length) % 2 === 1 && !effectiveShowPromoDesktop ? 'md:col-span-2' : ''}`}
            >
              {showAnnouncementImage && (
                <PlacementBackgroundLayer
                  imageUrl={ad.imageUrl}
                  alt={ad.title || ad.headline}
                  layout={effectiveAnnouncementLayout}
                />
              )}
              {annWithinCardPosition === 'top' && renderAnnEachCta('absolute top-2.5 right-3 z-20')}
              {annWithinCardPosition === 'bottom' && renderAnnEachCta('absolute bottom-2.5 right-3 z-20')}
              <div
                className={`relative z-10 ${
                  isSideSplit
                    ? getPlacementContentRowClass(effectiveAnnouncementLayout.layoutMode, 'gap-3 sm:gap-3.5', 'items-center')
                    : 'flex flex-col gap-2.5'
                } flex-1`}
              >
                {hasImage && effectiveAnnouncementLayout.layoutMode !== 'background' && (
                  <PlacementImageBox
                    imageUrl={ad.imageUrl}
                    alt={ad.title || ad.headline}
                    placement="dynamic-announcement-card"
                    layout={effectiveAnnouncementLayout}
                    frameMode={announcementCardSettings.imageFrameMode}
                    bleedInsetPx={announcementCardSettings.contentMode === 'image-only' ? 0 : 12}
                    roundedClass="rounded-lg"
                  />
                )}
                {showAnnouncementText && <div className={`${isSideSplit ? 'flex-1 min-w-0' : 'flex-1 min-w-0 w-full'} flex flex-col justify-between gap-3`}>
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-black/40 text-amber-300 border border-white/20 inline-block">
                        {ad.badgeText || 'SPONSORED ANNOUNCEMENT'}
                      </span>
                      {annWithinCardPosition === 'inline_heading' && renderAnnEachCta()}
                    </div>
                    <h4 className="text-base sm:text-lg font-black leading-snug">{displayHeadline}</h4>
                    <p className="text-xs text-slate-300 leading-snug">{displayBody}</p>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      onClick={() => onPaidAdCta(ad)}
                      className="self-start px-3.5 py-2 rounded-lg bg-white text-slate-950 font-bold text-xs hover:bg-slate-100 transition-all cursor-pointer shadow-md"
                    >
                      {ad.ctaText || 'Learn More'} →
                    </button>
                  </div>
                </div>}
              </div>
            </div>
          );
        })}

        {activePromo && (effectiveShowPromoDesktop || showPromoMobile) && (
          <article
            className={`min-w-0 p-3 sm:p-4 rounded-xl bg-gradient-to-r from-rose-950 via-slate-900 to-amber-950 border border-rose-400/30 text-white flex flex-col justify-between gap-3 shadow-lg ${showPromoMobile ? (effectiveShowPromoDesktop ? 'flex' : 'flex md:hidden') : (effectiveShowPromoDesktop ? 'hidden md:flex' : 'hidden')}`}
          >
            <div className="min-w-0 space-y-1.5">
              <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-200 border border-rose-300/30 inline-block">
                {activePromo.badgeText || 'SPECIAL PROMOTION'}
              </span>
              <h4 className="text-base sm:text-lg font-black leading-snug">{activePromo.title}</h4>
              <p className="text-xs text-slate-200 leading-snug">{activePromo.description}</p>
              {activePromo.discountPercent > 0 && (
                <p className="text-xl font-black text-amber-300">{activePromo.discountPercent}% OFF</p>
              )}
              {activePromo.promoCode && (
                <p className="text-[11px] text-rose-100">
                  Code: <strong>{activePromo.promoCode}</strong>
                </p>
              )}
            </div>
            {activePromo.ctaText && (
              <button
                onClick={() => activePromo.ctaUrl ? onAdDestination(activePromo.ctaUrl) : undefined}
                className="self-start px-3.5 py-2 rounded-lg bg-rose-500 text-white font-bold text-xs hover:bg-rose-400 transition-all cursor-pointer shadow-md"
              >
                {activePromo.ctaText} →
              </button>
            )}
          </article>
        )}
      </div>

      {totalPaid > visibleCount && (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setCurrentIndex((prev) => (prev - stepSize + totalPaid) % totalPaid)}
            className="p-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
            title="Previous announcement card"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10px] text-slate-400 font-mono">
            {(currentIndex % totalPaid) + 1} / {totalPaid}
          </span>
          <button
            type="button"
            onClick={() => setCurrentIndex((prev) => (prev + stepSize) % totalPaid)}
            className="p-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
            title="Next announcement card"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {showAnnCategoryCta && annCtaPosition === 'bottom' && renderAnnOpportunityRow()}
    </div>
  );
};

interface RotatingSidebarAdsProps {
  ads: Advertisement[];
  currentPage: AdTargetPage;
  isEnabled?: boolean;
  rotationSettings?: PlacementRotationConfig;
  maxConcurrentSlots?: number;
  showAdOpportunity?: boolean;
  adOpportunityDisplay?: AdOpportunityDisplayConfig;
  imageLayout?: PlacementImageLayoutConfig;
  cardSettings?: PlacementCardSettings;
  onAdClick: (ad: Advertisement) => void;
  onPaidAdCta?: (ad: Advertisement) => void;
  onNavigateTab?: (tab: 'jobs' | 'cv' | 'alerts' | 'dashboard') => void;
  textLimits?: CampaignCustomizationConfig['textLimits'];
  previewViewport?: 'desktop' | 'mobile';
}

export const RotatingSidebarAds: React.FC<RotatingSidebarAdsProps> = ({
  ads,
  currentPage,
  isEnabled = true,
  rotationSettings = DEFAULT_PLACEMENT_ROTATION_CONFIG,
  maxConcurrentSlots = 1,
  showAdOpportunity = true,
  adOpportunityDisplay,
  imageLayout,
  cardSettings,
  onAdClick,
  onPaidAdCta,
  onNavigateTab,
  textLimits,
  previewViewport
}) => {
  const activeViewport = usePlacementViewport(previewViewport);
  const effectiveSidebarImageLayout = resolvePlacementImageLayout(
    imageLayout ? { sidebar: imageLayout } : { sidebar: DEFAULT_PLACEMENT_IMAGE_LAYOUTS.sidebar },
    'sidebar',
    activeViewport
  );
  const sidebarCardSettings = resolvePlacementCardSettings({ sidebar: cardSettings }, 'sidebar');
  const showSidebarText = sidebarCardSettings.contentMode !== 'image-only';
  const showSidebarImage = effectiveSidebarImageLayout.enabled && effectiveSidebarImageLayout.layoutMode !== 'hidden' && sidebarCardSettings.contentMode !== 'text-only';
  const sidebarRule = adOpportunityDisplay?.adPlacements?.['sidebar'];
  const sidebarRuleEnabled = showAdOpportunity && sidebarRule?.enabled !== false;
  const showSidebarCategoryCta = sidebarRuleEnabled && (
    !sidebarRule ||
    sidebarRule.displayMode === 'whole_category' ||
    sidebarRule.displayMode === 'placement_level' ||
    (sidebarRule.displayMode === 'manual' && (sidebarRule.showOnCategory || sidebarRule.showOnPlacement))
  );
  const showSidebarEachCardCta = sidebarRuleEnabled && Boolean(
    sidebarRule && (sidebarRule.displayMode === 'each_card' || (sidebarRule.displayMode === 'manual' && sidebarRule.showOnEachCard))
  );
  const sidebarWithinCardPosition: AdOpportunityWithinCardPosition = sidebarRule?.withinCardCtaPosition || 'inline_heading';
  const wordLimitEnabled = textLimits?.enableDisplayWordLimits === true;
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  const orderedAds = useMemo(() => {
    if (!isEnabled) return [];
    const filtered = ads.filter(
      (ad) =>
        isAdCurrentlyRunning(ad) &&
        ad.placement === 'sidebar' &&
        (ad.targetPages.includes('all') || ad.targetPages.includes(currentPage))
    );
    const enabled = rotationSettings?.enabled !== false;
    const mode = enabled ? (rotationSettings?.sequenceMode || 'sequential_per_visit') : 'fixed';
    return getRotatedItems(filtered, 'ad_sidebar', mode);
  }, [ads, currentPage, isEnabled, rotationSettings?.enabled, rotationSettings?.sequenceMode]);

  const total = orderedAds.length;
  const sidebarSlotLimit = Math.max(1, Math.min(6, Number(maxConcurrentSlots) || 1));
  const visibleCount = total > 0 ? Math.min(total, sidebarSlotLimit) : 0;
  const stepSize = getNextStepSize(total, visibleCount);
  const isAutoRotate = rotationSettings?.enabled !== false && rotationSettings?.autoRotateTimed !== false;
  const intervalMs = Math.max(2, Math.min(120, Number(rotationSettings?.intervalSeconds) || 6)) * 1000;

  useEffect(() => {
    if (total <= visibleCount || !isAutoRotate || isPaused) return;
    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => (prev + stepSize) % total);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [total, visibleCount, stepSize, isAutoRotate, isPaused, intervalMs]);

  const visibleAds = useMemo(
    () => getVisibleWindow(orderedAds, currentIndex, visibleCount),
    [orderedAds, currentIndex, visibleCount]
  );

  if (!isEnabled || visibleAds.length === 0) return null;

  const handleAction = (ad: Advertisement) => {
    onAdClick(ad);
    if (ad.ctaUrl) {
      if (ad.ctaUrl.startsWith('#') && onNavigateTab) {
        const tab = ad.ctaUrl.replace('#', '') as 'jobs' | 'cv' | 'alerts' | 'dashboard';
        if (['jobs', 'cv', 'alerts', 'dashboard'].includes(tab)) {
          onNavigateTab(tab);
          return;
        }
      }
      if (ad.ctaUrl.startsWith('http')) {
        window.open(ad.ctaUrl, '_blank', 'noopener,noreferrer');
      }
    }
  };

  const sidebarCtaPosition: 'top' | 'bottom' = sidebarRule?.ctaPosition === 'bottom' ? 'bottom' : 'top';

  return (
    <div
      className="space-y-3"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {sidebarCtaPosition === 'top' && showSidebarCategoryCta && visibleAds.length < sidebarSlotLimit && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => (onPaidAdCta || onAdClick)({
              id: 'demo-your-ad-here',
              title: 'Your Ad Here — Sidebar Advertisement',
              type: 'banner',
              placement: 'sidebar',
              targetPages: ['all'],
              status: 'active',
              approvalStatus: 'Approved',
              submittedByUserId: 'system-demo',
              submittedByUserName: 'Platform Promotion',
              headline: 'Your Ad Here',
              bodyText: 'Promote your business in the sidebar placement.',
              badgeText: 'Advertise Here',
              ctaText: 'Choose Ad Package',
              ctaUrl: '',
              theme: 'amber',
              dismissable: false,
              impressions: 0,
              clicks: 0,
              createdAt: new Date().toISOString(),
              durationUnit: 'days',
              durationValue: 1
            } as Advertisement)}
            className="inline-flex items-center gap-1 rounded-full border border-amber-400/65 bg-amber-400/15 px-2 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.16)] transition-all hover:border-amber-300 hover:bg-amber-400/25 cursor-pointer"
          >
            <Sparkles className="h-2.5 w-2.5 text-amber-300" /> Your Ad Here <ArrowRight className="h-2.5 w-2.5" />
          </button>
        </div>
      )}
      {visibleAds.map((ad, idx) => {
        const hasImage = showSidebarImage && Boolean(ad.imageUrl);
        const isSideSplit = hasImage && (effectiveSidebarImageLayout.layoutMode === 'left' || effectiveSidebarImageLayout.layoutMode === 'right');
        const displayHeadline = truncateDisplayWords(ad.headline, textLimits?.displayHeadingMaxWords, wordLimitEnabled);
        const displayBody = truncateDisplayWords(ad.bodyText, textLimits?.displayDescriptionMaxWords, wordLimitEnabled);
        const renderSidebarEachCta = (extraClass = '') => (
          showSidebarEachCardCta ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                (onPaidAdCta || onAdClick)({
                  id: 'demo-your-ad-here',
                  title: 'Your Ad Here — Sidebar Advertisement',
                  type: 'banner',
                  placement: 'sidebar',
                  targetPages: ['all'],
                  status: 'active',
                  approvalStatus: 'Approved',
                  submittedByUserId: 'system-demo',
                  submittedByUserName: 'Platform Promotion',
                  headline: 'Your Ad Here',
                  bodyText: 'Promote your business in the sidebar placement.',
                  badgeText: 'Advertise Here',
                  ctaText: 'Choose Ad Package',
                  ctaUrl: '',
                  theme: 'amber',
                  dismissable: false,
                  impressions: 0,
                  clicks: 0,
                  createdAt: new Date().toISOString(),
                  durationUnit: 'days',
                  durationValue: 1
                } as Advertisement);
              }}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/65 bg-amber-400/15 px-2 py-0.5 text-[9px] font-black text-amber-200 cursor-pointer ${extraClass}`}
            >
              <Sparkles className="h-2.5 w-2.5 text-amber-300 shrink-0" /> Your Ad Here
            </button>
          ) : null
        );
        return (
          <div
            key={`${ad.id}-${idx}`}
            onClick={() => handleAction(ad)}
            style={{ ...getSplitContainerVars(effectiveSidebarImageLayout.imagePercent), minHeight: (activeViewport === 'mobile' ? sidebarCardSettings.mobileMinHeightPx : sidebarCardSettings.desktopMinHeightPx) || undefined }}
            className={`relative overflow-hidden rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/60 ${sidebarCardSettings.contentMode === 'image-only' && sidebarCardSettings.imageFrameMode === 'full-bleed' ? 'p-0' : 'p-4'} shadow-xl hover:border-indigo-400/60 transition-all cursor-pointer group space-y-2.5`}
          >
            {showSidebarImage && (
              <PlacementBackgroundLayer
                imageUrl={ad.imageUrl}
                alt={ad.title}
                layout={effectiveSidebarImageLayout}
              />
            )}
            {sidebarWithinCardPosition === 'top' && renderSidebarEachCta('absolute top-2 right-2.5 z-20')}
            {sidebarWithinCardPosition === 'bottom' && renderSidebarEachCta('absolute bottom-2 right-2.5 z-20')}
            {(showSidebarText || hasImage) && <div className="relative z-10 space-y-2.5">
              {showSidebarText && <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  <span>{ad.badgeText || 'Sponsored'}</span>
                </span>
                <div className="flex items-center gap-1.5 ml-auto">
                  {sidebarWithinCardPosition === 'inline_heading' && renderSidebarEachCta()}
                  {total > visibleCount && idx === 0 && (
                    <span className="text-[10px] font-mono text-slate-400">
                      {(currentIndex % total) + 1}/{total}
                    </span>
                  )}
                </div>
              </div>}

              <div
                className={
                  isSideSplit
                    ? getPlacementContentRowClass(effectiveSidebarImageLayout.layoutMode, 'gap-3', 'items-start')
                    : 'flex flex-col gap-2.5'
                }
              >
                {hasImage && effectiveSidebarImageLayout.layoutMode !== 'background' && (
                  <PlacementImageBox
                    imageUrl={ad.imageUrl}
                    alt={ad.title}
                    placement="sidebar"
                    layout={effectiveSidebarImageLayout}
                    frameMode={sidebarCardSettings.imageFrameMode}
                    bleedInsetPx={sidebarCardSettings.contentMode === 'image-only' ? 0 : 16}
                    roundedClass="rounded-xl"
                  />
                )}

                {showSidebarText && <div className={`${isSideSplit ? 'flex-1 min-w-0' : 'flex-1 min-w-0 w-full'} space-y-2`}>
                  <h4 className="text-sm font-black text-white group-hover:text-indigo-300 transition-colors leading-snug">
                    {displayHeadline}
                  </h4>

                  {displayBody && (
                    <p className="text-xs text-slate-300 leading-relaxed line-clamp-3">
                      {displayBody}
                    </p>
                  )}
                </div>}
              </div>

          {showSidebarText && <div className="pt-1 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleAction(ad);
              }}
              className="px-3.5 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-black text-xs inline-flex items-center gap-1.5 shadow-md cursor-pointer"
            >
              <span>{ad.ctaText || 'Learn More'}</span>
              {ad.ctaUrl?.startsWith('http') ? <ExternalLink className="w-3 h-3" /> : <ArrowRight className="w-3 h-3" />}
            </button>

            {total > visibleCount && idx === 0 && (
              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => setCurrentIndex((prev) => (prev - stepSize + total) % total)}
                  className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
                  title="Previous sponsored card"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentIndex((prev) => (prev + stepSize) % total)}
                  className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
                  title="Next sponsored card"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>}
            </div>}
        </div>
        );
      })}
      {sidebarCtaPosition === 'bottom' && showSidebarCategoryCta && visibleAds.length < sidebarSlotLimit && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => (onPaidAdCta || onAdClick)({
              id: 'demo-your-ad-here',
              title: 'Your Ad Here — Sidebar Advertisement',
              type: 'banner',
              placement: 'sidebar',
              targetPages: ['all'],
              status: 'active',
              approvalStatus: 'Approved',
              submittedByUserId: 'system-demo',
              submittedByUserName: 'Platform Promotion',
              headline: 'Your Ad Here',
              bodyText: 'Promote your business in the sidebar placement.',
              badgeText: 'Advertise Here',
              ctaText: 'Choose Ad Package',
              ctaUrl: '',
              theme: 'amber',
              dismissable: false,
              impressions: 0,
              clicks: 0,
              createdAt: new Date().toISOString(),
              durationUnit: 'days',
              durationValue: 1
            } as Advertisement)}
            className="inline-flex items-center gap-1 rounded-full border border-amber-400/65 bg-amber-400/15 px-2 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.16)] transition-all hover:border-amber-300 hover:bg-amber-400/25 cursor-pointer"
          >
            <Sparkles className="h-2.5 w-2.5 text-amber-300" /> Your Ad Here <ArrowRight className="h-2.5 w-2.5" />
          </button>
        </div>
      )}
    </div>
  );
};
