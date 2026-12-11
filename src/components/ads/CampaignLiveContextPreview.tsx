import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Advertisement,
  AdPlacement,
  AdTheme,
  AdTargetPage,
  PortalPageConfig,
  CampaignCustomizationConfig,
  getPlacementDisplayName,
  getPageDisplayName,
  truncateDisplayWords,
  PlacementImageLayoutKey,
  resolvePlacementImageLayout,
  resolvePlacementCardSettings
} from '../../types/ad';
import { PlacementBackgroundLayer, PlacementImageBox, getPlacementContentRowClass, getSplitContainerVars } from './PlacementImageFrame';
import { TopBannerAd } from './TopBannerAd';
import { InlineFeedAd } from './InlineFeedAd';
import { PopupAdModal } from './PopupAdModal';
import { ToastNotificationAd } from './ToastNotificationAd';
import { RotatingPromoBannersSection, RotatingAnnouncementCardsSection, RotatingSidebarAds } from './RotatingPlacementWidgets';
import { getCampaignImageSpec } from './campaignImageSpecs';
import {
  Smartphone,
  Monitor,
  Tablet,
  Bell,
  Briefcase,
  FileText,
  Users,
  Globe,
  CheckCircle2,
  X,
  Search,
  Filter,
  ArrowRight,
  Layers,
  Megaphone,
  Eye,
  Lock,
  Image as ImageIcon,
  Maximize2,
  Minimize2
} from 'lucide-react';

export interface CampaignLiveContextPreviewProps {
  campaign?: Partial<Advertisement>;
  headline?: string;
  bodyText?: string;
  imageUrl?: string;
  ctaText?: string;
  ctaUrl?: string;
  badgeText?: string;
  theme?: AdTheme;
  placement?: AdPlacement;
  targetPages?: AdTargetPage[];
  dismissable?: boolean;
  smsSenderId?: string;
  smsAudience?: string;
  selectedPreviewPage?: string;
  onSelectPreviewPage?: (page: string) => void;
  portalPages?: PortalPageConfig[];
  textLimits?: CampaignCustomizationConfig['textLimits'];
  placementImageLayouts?: CampaignCustomizationConfig['placementImageLayouts'];
  placementCardSettings?: CampaignCustomizationConfig['placementCardSettings'];
  bannerDimensions?: CampaignCustomizationConfig['bannerDimensions'];
  bannerAppearance?: CampaignCustomizationConfig['bannerAppearance'];
  bannerBehavior?: CampaignCustomizationConfig['bannerBehavior'];
  adOpportunityDisplay?: CampaignCustomizationConfig['adOpportunityDisplay'];
  feedCardAppearance?: CampaignCustomizationConfig['feedCardAppearance'];
  feedInlineSettings?: CampaignCustomizationConfig['feedInlineSettings'];
  popupSettings?: CampaignCustomizationConfig['popupSettings'];
  popupAppearance?: CampaignCustomizationConfig['popupAppearance'];
}

export const CampaignLiveContextPreview: React.FC<CampaignLiveContextPreviewProps> = ({
  campaign,
  headline: propHeadline,
  bodyText: propBodyText,
  imageUrl: propImageUrl,
  ctaText: propCtaText,
  ctaUrl: propCtaUrl,
  badgeText: propBadgeText,
  theme: propTheme,
  placement: propPlacement,
  targetPages: propTargetPages,
  dismissable: propDismissable,
  smsSenderId: propSmsSenderId,
  smsAudience: propSmsAudience,
  selectedPreviewPage: externalPreviewPage,
  onSelectPreviewPage,
  textLimits,
  placementImageLayouts,
  placementCardSettings,
  bannerDimensions,
  bannerAppearance,
  bannerBehavior,
  adOpportunityDisplay,
  feedCardAppearance,
  feedInlineSettings,
  popupSettings,
  popupAppearance
}) => {
  const rawHeadline = campaign?.headline ?? propHeadline ?? '';
  const rawBodyText = campaign?.bodyText ?? propBodyText ?? '';
  const wordLimitEnabled = textLimits?.enableDisplayWordLimits === true;
  const headline = rawHeadline
    ? truncateDisplayWords(rawHeadline, textLimits?.displayHeadingMaxWords, wordLimitEnabled)
    : '';
  const bodyText = rawBodyText
    ? truncateDisplayWords(rawBodyText, textLimits?.displayDescriptionMaxWords, wordLimitEnabled)
    : '';
  const imageUrl = campaign?.imageUrl ?? propImageUrl;
  const ctaText = campaign?.ctaText ?? propCtaText ?? 'Learn More';
  const ctaUrl = campaign?.ctaUrl ?? propCtaUrl ?? '#jobs';
  const badgeText = campaign?.badgeText ?? propBadgeText ?? 'Featured Partner';
  const theme = (campaign?.theme ?? propTheme ?? 'indigo') as AdTheme;
  const placement = (campaign?.placement ?? propPlacement ?? 'top-header') as AdPlacement;
  const targetPages = (campaign?.targetPages ?? propTargetPages ?? ['jobs']) as AdTargetPage[];
  const dismissable = campaign?.dismissable ?? propDismissable ?? true;
  const smsSenderId = campaign?.smsSenderId ?? propSmsSenderId ?? 'HybridJobs';
  const smsAudience = campaign?.smsAudience ?? propSmsAudience ?? 'All Registered Users';

  const [deviceViewport, setDeviceViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [isFullScreenPreview, setIsFullScreenPreview] = useState(false);
  const [isHighlightOn, setIsHighlightOn] = useState<boolean>(true);
  const [isDismissedInPreview, setIsDismissedInPreview] = useState<boolean>(false);
  const [failedImageUrl, setFailedImageUrl] = useState<string>('');
  const [lastActionToast, setLastActionToast] = useState<string | null>(null);
  const [previewPortalTarget, setPreviewPortalTarget] = useState<HTMLElement | null>(null);
  const previewFrameWidth = deviceViewport === 'mobile' ? 360 : deviceViewport === 'tablet' ? 768 : 1280;
  const handlePreviewFrameLoad = (event: React.SyntheticEvent<HTMLIFrameElement>) => {
    const frameDocument = event.currentTarget.contentDocument;
    if (!frameDocument) return;
    frameDocument.documentElement.className = document.documentElement.className;
    frameDocument.body.className = document.body.className;
    frameDocument.documentElement.style.background = '#020617';
    frameDocument.body.style.margin = '0';
    frameDocument.body.style.minHeight = '100%';
    frameDocument.body.style.background = '#020617';
    Array.from(document.head.querySelectorAll('link[rel="stylesheet"], style')).forEach((node) => {
      frameDocument.head.appendChild(node.cloneNode(true));
    });
    const resetStyle = frameDocument.createElement('style');
    resetStyle.textContent = 'html,body{margin:0;min-height:100%;background:#020617}body{overflow-x:hidden}';
    frameDocument.head.appendChild(resetStyle);
    const portalRoot = frameDocument.createElement('div');
    portalRoot.id = 'campaign-live-preview-root';
    portalRoot.style.width = '100%';
    portalRoot.style.minHeight = '100vh';
    frameDocument.body.appendChild(portalRoot);
    setPreviewPortalTarget(portalRoot);
  };

  useEffect(() => {
    setIsDismissedInPreview(false);
  }, [placement, headline, bodyText]);

  const allPreviewPageOptions = useMemo(
    () => [
      { id: 'all', label: 'All Pages (Entire Site)', icon: Globe },
      { id: 'jobs', label: 'Jobs & Home Page', icon: Briefcase },
      { id: 'alerts', label: 'Job Alerts Page', icon: Bell },
      { id: 'cv', label: 'CV Builder Page', icon: FileText },
      { id: 'dashboard', label: 'User Dashboard', icon: Users },
      { id: 'detail-modal', label: 'Job Details Popup', icon: Layers }
    ],
    []
  );

  // Strictly show ONLY the page(s) the user actually selected so Display Location is never confusing.
  const selectablePreviewPages = useMemo(() => {
    if (placement === 'sms-broadcast') return [];
    if (targetPages.includes('all')) {
      return allPreviewPageOptions.filter((pg) => pg.id === 'all');
    }
    const filtered = allPreviewPageOptions.filter((pg) => targetPages.includes(pg.id as AdTargetPage));
    return filtered.length > 0 ? filtered : allPreviewPageOptions.filter((pg) => pg.id === 'jobs');
  }, [placement, targetPages, allPreviewPageOptions]);

  const [internalPreviewPage, setInternalPreviewPage] = useState<string>(() => {
    if (targetPages.includes('all')) return 'all';
    if (targetPages.includes('jobs')) return 'jobs';
    if (targetPages.includes('alerts')) return 'alerts';
    if (targetPages.includes('cv')) return 'cv';
    if (targetPages.includes('dashboard')) return 'dashboard';
    if (targetPages.includes('detail-modal')) return 'detail-modal';
    return 'jobs';
  });

  useEffect(() => {
    if (selectablePreviewPages.length === 0) return;
    const current = externalPreviewPage || internalPreviewPage;
    if (!selectablePreviewPages.some((p) => p.id === current)) {
      const nextDefault = selectablePreviewPages[0].id;
      if (onSelectPreviewPage) onSelectPreviewPage(nextDefault);
      else setInternalPreviewPage(nextDefault);
    }
  }, [selectablePreviewPages, externalPreviewPage, internalPreviewPage, onSelectPreviewPage]);

  const activePreviewPage = externalPreviewPage || internalPreviewPage;
  const setActivePreviewPage = (p: string) => {
    if (onSelectPreviewPage) onSelectPreviewPage(p);
    else setInternalPreviewPage(p);
  };

  const handleSimulateClick = () => {
    setLastActionToast(`Preview click: "${ctaUrl || '#jobs'}"`);
    setTimeout(() => setLastActionToast(null), 2600);
  };

  const hasRenderableImage = Boolean(imageUrl && imageUrl.trim() && failedImageUrl !== imageUrl);
  const isVisualPlacement = ['top-header','feed-inline','popup-modal','toast-float','sidebar','promo-discount-banner','dynamic-announcement-card'].includes(placement);
  const cardSettings = isVisualPlacement ? resolvePlacementCardSettings(placementCardSettings, placement as PlacementImageLayoutKey) : null;
  const previewMinHeight = cardSettings ? (deviceViewport === 'mobile' ? cardSettings.mobileMinHeightPx : cardSettings.desktopMinHeightPx) : null;

  const getThemeClasses = () => {
    switch (theme) {
      case 'emerald':
        return {
          bannerBg: 'bg-gradient-to-r from-emerald-950 via-slate-900 to-teal-950 border-emerald-500/40 text-white',
          badgeText: 'text-emerald-300',
          btnBg: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold',
          highlightRing: 'ring-2 ring-emerald-400/80 ring-offset-2 ring-offset-slate-950'
        };
      case 'indigo':
        return {
          bannerBg: 'bg-gradient-to-r from-indigo-950 via-slate-900 to-blue-950 border-indigo-500/40 text-white',
          badgeText: 'text-indigo-300',
          btnBg: 'bg-indigo-500 hover:bg-indigo-400 text-white font-bold',
          highlightRing: 'ring-2 ring-indigo-400/80 ring-offset-2 ring-offset-slate-950'
        };
      case 'amber':
        return {
          bannerBg: 'bg-gradient-to-r from-amber-950 via-slate-900 to-orange-950 border-amber-500/40 text-white',
          badgeText: 'text-amber-300',
          btnBg: 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold',
          highlightRing: 'ring-2 ring-amber-400/80 ring-offset-2 ring-offset-slate-950'
        };
      case 'rose':
        return {
          bannerBg: 'bg-gradient-to-r from-rose-950 via-slate-900 to-pink-950 border-rose-500/40 text-white',
          badgeText: 'text-rose-300',
          btnBg: 'bg-rose-500 hover:bg-rose-400 text-white font-bold',
          highlightRing: 'ring-2 ring-rose-400/80 ring-offset-2 ring-offset-slate-950'
        };
      case 'gradient-purple':
        return {
          bannerBg: 'bg-gradient-to-r from-purple-900 via-indigo-950 to-slate-950 border-purple-500/40 text-white',
          badgeText: 'text-purple-300',
          btnBg: 'bg-gradient-to-r from-purple-500 to-indigo-500 hover:from-purple-400 hover:to-indigo-400 text-white font-bold',
          highlightRing: 'ring-2 ring-purple-400/80 ring-offset-2 ring-offset-slate-950'
        };
      case 'gradient-ocean':
        return {
          bannerBg: 'bg-gradient-to-r from-cyan-950 via-blue-950 to-slate-900 border-cyan-500/40 text-white',
          badgeText: 'text-cyan-300',
          btnBg: 'bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-bold',
          highlightRing: 'ring-2 ring-cyan-400/80 ring-offset-2 ring-offset-slate-950'
        };
      case 'slate':
      default:
        return {
          bannerBg: 'bg-slate-900 border-slate-700 text-white',
          badgeText: 'text-emerald-300',
          btnBg: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold',
          highlightRing: 'ring-2 ring-emerald-400/80 ring-offset-2 ring-offset-slate-950'
        };
    }
  };

  const themeStyle = getThemeClasses();

  const renderAdGraphic = (className: string) => {
    if (hasRenderableImage) {
      return (
        <img
          src={imageUrl}
          alt={headline || 'Campaign Graphic'}
          referrerPolicy="no-referrer"
          onError={() => setFailedImageUrl(imageUrl || '')}
          className={className}
        />
      );
    }
    return (
      <div className={`${className} bg-white/10 flex items-center justify-center`}>
        <Megaphone className="w-5 h-5 text-white/80" />
      </div>
    );
  };

  const renderActualAdComponent = (contextLabel: string) => {
    // Define shared render state before any placement-specific early return.
    // The production-renderer branches below use this value too.
    const highlightClass = isHighlightOn ? themeStyle.highlightRing : '';
    if (isDismissedInPreview) {
      return (
        <div className="p-3 bg-slate-900/60 border border-dashed border-slate-700 rounded-xl text-center text-xs text-slate-400 flex items-center justify-center gap-2">
          <span>Dismissed in preview.</span>
          <button type="button" onClick={() => setIsDismissedInPreview(false)} className="text-emerald-400 underline font-semibold cursor-pointer">Restore</button>
        </div>
      );
    }
    const previewAd = campaign as Advertisement;
    const currentPreviewPage = (activePreviewPage === 'all' ? 'jobs' : activePreviewPage) as AdTargetPage;
    const selectedImageLayout = isVisualPlacement
      ? resolvePlacementImageLayout(placementImageLayouts, placement as PlacementImageLayoutKey)
      : undefined;

    // Use the same production renderer for the placements whose live components
    // have their own responsive composition, instead of approximating their card.
    if (placement === 'top-header') {
      return (
        <div className={highlightClass}>
        <TopBannerAd
          ads={[previewAd]}
          currentPage={currentPreviewPage}
          onAdClick={() => undefined}
          showDemoCardIfEmpty
          suppressEmptyPlaceholder
          bannerDimensions={bannerDimensions}
          bannerAppearance={bannerAppearance}
          bannerBehavior={bannerBehavior}
          adOpportunityDisplay={adOpportunityDisplay}
          imageLayout={selectedImageLayout}
          cardSettings={cardSettings || undefined}
          textLimits={textLimits}
          previewViewport={deviceViewport === 'mobile' ? 'mobile' : 'desktop'}
          maxConcurrentSlots={1}
        />
        </div>
      );
    }

    if (placement === 'feed-inline') {
      const feedRule = adOpportunityDisplay?.adPlacements?.['feed-inline'];
      const showEachCardCta = feedRule?.enabled !== false && Boolean(
        feedRule && (feedRule.displayMode === 'each_card' || (feedRule.displayMode === 'manual' && feedRule.showOnEachCard))
      );
      return (
        <div className={highlightClass}>
          <InlineFeedAd
            ad={previewAd}
            onAdClick={() => undefined}
            bannerDimensions={bannerDimensions}
            feedCardAppearance={feedCardAppearance}
            feedInlineSettings={feedInlineSettings}
            imageLayout={selectedImageLayout}
            onPaidAdCta={() => undefined}
            showEachCardCta={showEachCardCta}
            withinCardCtaPosition={feedRule?.withinCardCtaPosition || 'inline_heading'}
            textLimits={textLimits}
            cardSettings={cardSettings || undefined}
            previewViewport={deviceViewport === 'mobile' ? 'mobile' : 'desktop'}
          />
        </div>
      );
    }

    if (placement === 'sidebar') {
      return (
        <div className={highlightClass}>
          <RotatingSidebarAds
            ads={[previewAd]}
            currentPage={currentPreviewPage}
            isEnabled
            maxConcurrentSlots={1}
            showAdOpportunity
            adOpportunityDisplay={adOpportunityDisplay}
            imageLayout={selectedImageLayout}
            cardSettings={cardSettings || undefined}
            onAdClick={() => undefined}
            onPaidAdCta={() => undefined}
            textLimits={textLimits}
            previewViewport={deviceViewport === 'mobile' ? 'mobile' : 'desktop'}
          />
        </div>
      );
    }

    if (placement === 'popup-modal') {
      return (
        <div className={highlightClass}>
          <PopupAdModal
            ads={[previewAd]}
            currentPage={currentPreviewPage}
            popupSettings={popupSettings}
            isEnabled
            showAdOpportunity
            popupAppearance={popupAppearance}
            previewMode
            imageLayout={selectedImageLayout}
            onAdClick={() => undefined}
            adOpportunityDisplay={adOpportunityDisplay}
            textLimits={textLimits}
            cardSettings={cardSettings || undefined}
          />
        </div>
      );
    }

    if (placement === 'toast-float') {
      return (
        <div className={highlightClass}>
          <ToastNotificationAd
            ads={[previewAd]}
            currentPage={currentPreviewPage}
            isEnabled
            showAdOpportunity
            adOpportunityDisplay={adOpportunityDisplay}
            imageLayout={selectedImageLayout}
            onAdClick={() => undefined}
            textLimits={textLimits}
            cardSettings={cardSettings || undefined}
          />
        </div>
      );
    }

    if (placement === 'promo-discount-banner') {
      return (
        <div className={highlightClass}>
        <RotatingPromoBannersSection
          ads={[previewAd]}
          activeBanners={[]}
          showAdOpportunity
          adOpportunityDisplay={adOpportunityDisplay}
          maxConcurrentSlots={1}
          imageLayout={selectedImageLayout}
          cardSettings={cardSettings || undefined}
          onPaidAdCta={() => undefined}
          onPromoBannerCta={() => undefined}
          textLimits={textLimits}
          previewViewport={deviceViewport === 'mobile' ? 'mobile' : 'desktop'}
        />
        </div>
      );
    }

    if (placement === 'dynamic-announcement-card') {
      return (
        <div className={highlightClass}>
        <RotatingAnnouncementCardsSection
          activeCards={[]}
          paidAnnouncementAds={[previewAd]}
          showPromoDesktop={false}
          showPromoMobile={false}
          showAdOpportunity
          adOpportunityDisplay={adOpportunityDisplay}
          maxConcurrentSlots={1}
          imageLayout={selectedImageLayout}
          cardSettings={cardSettings || undefined}
          onPaidAdCta={() => undefined}
          onAdDestination={() => undefined}
          textLimits={textLimits}
          previewViewport={deviceViewport === 'mobile' ? 'mobile' : 'desktop'}
        />
        </div>
      );
    }
    if (isDismissedInPreview) {
      return (
        <div className="p-3 bg-slate-900/60 border border-dashed border-slate-700 rounded-xl text-center text-xs text-slate-400 flex items-center justify-center gap-2">
          <span>Dismissed in preview.</span>
          <button
            type="button"
            onClick={() => setIsDismissedInPreview(false)}
            className="text-emerald-400 underline font-semibold cursor-pointer"
          >
            Restore
          </button>
        </div>
      );
    }

    const isPreviewMobile = deviceViewport === 'mobile';

    // Use the exact Admin-saved image layout resolver and shared media frame
    // for every image-based paid placement. Mini-bar and SMS remain text-only.
    const imagePlacementKeys: PlacementImageLayoutKey[] = [
      'top-header', 'feed-inline', 'popup-modal', 'toast-float',
      'sidebar', 'promo-discount-banner', 'dynamic-announcement-card'
    ];
    if (imagePlacementKeys.includes(placement as PlacementImageLayoutKey)) {
      const imagePlacement = placement as PlacementImageLayoutKey;
      const imageLayout = resolvePlacementImageLayout(placementImageLayouts, imagePlacement);
      const imageSlotActive = imageLayout.enabled && imageLayout.layoutMode !== 'hidden' && cardSettings?.contentMode !== 'text-only';
      const showImage = hasRenderableImage && imageSlotActive;
      const showText = cardSettings?.contentMode !== 'image-only';
      const isImageOnly = cardSettings?.contentMode === 'image-only';
      const isFullBleed = cardSettings?.imageFrameMode === 'full-bleed';
      const isBackgroundLayout = imageLayout.layoutMode === 'background';
      const effectiveCardLayout = isImageOnly && !isBackgroundLayout
        ? { ...imageLayout, layoutMode: 'top' as const }
        : imageLayout;
      const isTopLayout = effectiveCardLayout.layoutMode === 'top';
      const isSideSplit = !isBackgroundLayout && !isTopLayout && effectiveCardLayout.layoutMode !== 'hidden';
      const spec = getCampaignImageSpec(placement);

      const cardPaddingClass = isImageOnly && isFullBleed
        ? 'p-0'
        : placement === 'top-header'
        ? (isPreviewMobile ? 'p-2.5' : 'p-3')
        : (isPreviewMobile ? 'p-3' : 'p-4');

      const cardSurfaceClass = placement === 'promo-discount-banner' && theme === 'indigo'
        ? 'bg-gradient-to-r from-rose-700 via-amber-600 to-indigo-700 border-white/20 text-white'
        : themeStyle.bannerBg;

      const cardWidthClass = placement === 'popup-modal'
        ? (isPreviewMobile ? 'max-w-[330px] mx-auto w-full' : 'max-w-md mx-auto w-full')
        : placement === 'toast-float'
        ? (isPreviewMobile ? 'max-w-[290px] ml-auto w-full' : 'max-w-xs ml-auto w-full')
        : 'w-full';

      const imagePlaceholder = !hasRenderableImage && imageSlotActive && !isBackgroundLayout ? (
        <div
          style={
            isSideSplit
              ? {
                  width: `${Math.min(70, Math.max(15, Math.round(Number(effectiveCardLayout.imagePercent) || 25)))}%`,
                  flexBasis: `${Math.min(70, Math.max(15, Math.round(Number(effectiveCardLayout.imagePercent) || 25)))}%`
                }
              : undefined
          }
          className={`shrink-0 rounded-lg border border-dashed border-white/25 bg-slate-950/45 flex flex-col items-center justify-center text-center px-2 py-3 ${
            isImageOnly
              ? (placement === 'top-header' ? 'min-h-[72px]' : 'min-h-[120px]')
              : (isSideSplit ? 'min-h-[64px]' : 'min-h-[84px] w-full')
          }`}
        >
          <ImageIcon className="w-4 h-4 text-slate-300/80 mb-1" />
          <span className="text-[10px] font-semibold text-slate-200/90 leading-tight">
            {isImageOnly ? 'Image-Only Ad Preview' : 'Image Slot'}
          </span>
          {spec && (
            <span className="text-[9px] text-slate-400 font-mono mt-0.5">
              {spec.width}×{spec.height} ({spec.aspectRatio})
            </span>
          )}
        </div>
      ) : null;

      const content = showText ? (
        <div className="relative z-10 flex-1 min-w-0 space-y-1.5 text-left">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className={`text-[10px] font-bold ${placement === 'promo-discount-banner' && theme === 'indigo' ? 'text-amber-200' : themeStyle.badgeText}`}>
              {badgeText || 'Sponsored Campaign'}
            </span>
            <span className="text-[10px] text-slate-300/80">Sponsored · {contextLabel}</span>
          </div>
          <h4 className={`${isPreviewMobile ? 'text-xs' : 'text-sm'} font-bold text-white leading-snug break-words`}>
            {headline || 'Enter your campaign headline'}
          </h4>
          {(bodyText || !headline) && (
            <p className={`${isPreviewMobile ? 'text-[11px]' : 'text-xs'} text-slate-200/90 leading-relaxed line-clamp-2 break-words`}>
              {bodyText || 'Your campaign description appears here.'}
            </p>
          )}
          <div className="pt-0.5">
            <button
              type="button"
              onClick={handleSimulateClick}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                placement === 'promo-discount-banner' && theme === 'indigo'
                  ? 'bg-white text-slate-950 hover:bg-slate-100'
                  : themeStyle.btnBg
              }`}
            >
              <span>{ctaText || 'Learn More'}</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      ) : null;

      return (
        <div
          id={`ad-live-preview-${placement}`}
          className={`group relative isolate overflow-hidden rounded-xl border ${cardPaddingClass} ${cardWidthClass} shadow-lg transition-all ${cardSurfaceClass} ${highlightClass}`}
          style={{ ...getSplitContainerVars(effectiveCardLayout.imagePercent), minHeight: previewMinHeight || undefined }}
        >
          {isBackgroundLayout && showImage && (
            <PlacementBackgroundLayer imageUrl={imageUrl} alt={headline || 'Campaign image'} layout={effectiveCardLayout} />
          )}
          {isBackgroundLayout || effectiveCardLayout.layoutMode === 'hidden' ? (
            content || (
              <div className="relative z-10 min-h-[96px] flex items-center justify-center text-center p-3">
                <span className="text-[11px] font-medium text-slate-300">
                  {hasRenderableImage ? '' : 'Upload an image to preview background banner'}
                </span>
              </div>
            )
          ) : isTopLayout ? (
            <div className={`relative z-10 flex flex-col ${isImageOnly ? 'gap-0' : 'gap-2.5'}`}>
              {showImage ? (
                <PlacementImageBox
                  imageUrl={imageUrl}
                  alt={headline || 'Campaign image'}
                  placement={imagePlacement}
                  layout={effectiveCardLayout}
                  frameMode={cardSettings?.imageFrameMode}
                  bleedInsetPx={isImageOnly && isFullBleed ? 0 : 12}
                  roundedClass={isImageOnly && isFullBleed ? 'rounded-none' : 'rounded-lg'}
                  className={isImageOnly ? 'w-full' : ''}
                />
              ) : imagePlaceholder}
              {content}
            </div>
          ) : (
            <div className={`relative z-10 ${getPlacementContentRowClass(effectiveCardLayout.layoutMode, isPreviewMobile ? 'gap-2.5' : 'gap-3', 'items-center')}`}>
              {showImage ? (
                <PlacementImageBox
                  imageUrl={imageUrl}
                  alt={headline || 'Campaign image'}
                  placement={imagePlacement}
                  layout={effectiveCardLayout}
                  frameMode={cardSettings?.imageFrameMode}
                  bleedInsetPx={isImageOnly && isFullBleed ? 0 : 12}
                  roundedClass="rounded-lg"
                />
              ) : imagePlaceholder}
              {content}
            </div>
          )}
          {dismissable && (
            <button
              type="button"
              onClick={() => setIsDismissedInPreview(true)}
              className="absolute right-2 top-2 z-20 p-1 rounded-md bg-black/40 text-slate-200 hover:text-white cursor-pointer"
              aria-label="Dismiss campaign preview"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      );
    }

    // 1. TOP HEADER BANNER
    if (placement === 'top-header') {
      return (
        <div
          id="ad-live-preview-top-header"
          className={`rounded-xl border p-3.5 shadow-lg transition-all ${themeStyle.bannerBg} ${highlightClass}`}
        >
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              {renderAdGraphic('w-11 h-11 rounded-lg object-contain bg-slate-950/30 border border-white/10 shrink-0')}
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 text-[11px] text-slate-300">
                  <span className={`font-semibold ${themeStyle.badgeText}`}>{badgeText || 'Sponsored'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{contextLabel}</span>
                </div>
                <h4 className="text-xs sm:text-sm font-bold text-white leading-snug">
                  {headline || 'Enter your campaign headline'}
                </h4>
                <p className="text-[11px] text-slate-300 line-clamp-1">
                  {bodyText || 'Your campaign description appears concisely below the headline.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end shrink-0">
              <button
                type="button"
                onClick={handleSimulateClick}
                className={`px-3.5 py-1.5 rounded-lg text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${themeStyle.btnBg}`}
              >
                <span>{ctaText || 'Learn More'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              {dismissable && (
                <button
                  type="button"
                  onClick={() => setIsDismissedInPreview(true)}
                  className="p-1.5 rounded-lg bg-black/25 hover:bg-black/45 text-slate-300 hover:text-white transition-colors cursor-pointer"
                  aria-label="Dismiss preview banner"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    // 2. INLINE FEED CARD
    if (placement === 'feed-inline') {
      const feedCard = resolvePlacementCardSettings(placementCardSettings, 'feed-inline');
      const feedImageLayout = resolvePlacementImageLayout(placementImageLayouts, 'feed-inline');
      const previewImageEnabled = hasRenderableImage && feedImageLayout.enabled && feedImageLayout.layoutMode !== 'hidden' && feedCard.contentMode !== 'text-only';
      const previewImageOnly = feedCard.contentMode === 'image-only';
      const previewFullBleed = feedCard.imageFrameMode === 'full-bleed';
      if (previewImageOnly && !previewImageEnabled) return null;
      if (previewImageOnly) {
        return (
          <div id="ad-live-preview-feed-inline" className={`rounded-xl border shadow-lg overflow-hidden transition-all ${previewFullBleed ? 'p-0' : 'p-4'} ${themeStyle.bannerBg} ${highlightClass}`}>
            {renderAdGraphic(`block w-full ${previewFullBleed ? 'h-auto rounded-none' : 'h-48 rounded-lg'} object-contain bg-slate-950/30 ${previewFullBleed ? '' : 'border border-white/10'}`)}
          </div>
        );
      }
      return (
        <div
          id="ad-live-preview-feed-inline"
          className={`rounded-xl border shadow-lg overflow-hidden transition-all ${previewFullBleed ? 'p-0' : 'p-4'} ${themeStyle.bannerBg} ${highlightClass}`}
        >
          <div className={`flex flex-col sm:flex-row ${previewFullBleed ? 'gap-0' : 'gap-3.5'} items-start`}>
            {previewImageEnabled &&
              renderAdGraphic(`w-full sm:w-32 h-24 ${previewFullBleed ? 'rounded-none' : 'rounded-lg'} object-contain bg-slate-950/30 ${previewFullBleed ? '' : 'border border-white/10'} shrink-0`)}
            <div className={`flex-1 min-w-0 space-y-1.5 ${previewFullBleed ? 'p-4' : ''}`}>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                <span className={`font-semibold ${themeStyle.badgeText}`}>{badgeText || 'Featured Employer'}</span>
                <span className="text-slate-400">Sponsored · {contextLabel}</span>
              </div>
              <h4 className="text-sm font-bold text-white leading-snug">
                {headline || 'Featured Hiring or Training Opportunity'}
              </h4>
              <p className="text-xs text-slate-300 leading-relaxed line-clamp-2">
                {bodyText || 'Inline details appear seamlessly between job cards in the main feed.'}
              </p>
              <div className="flex items-center justify-between pt-2 border-t border-white/10 gap-2">
                <span className="text-[11px] text-slate-400 font-mono truncate">{ctaUrl || '#jobs'}</span>
                <button
                  type="button"
                  onClick={handleSimulateClick}
                  className={`px-3.5 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${themeStyle.btnBg}`}
                >
                  <span>{ctaText || 'Apply Now'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    // 3. FLOATING TOAST NOTIFICATION
    if (placement === 'toast-float') {
      return (
        <div
          id="ad-live-preview-toast"
          className={`rounded-xl border p-3.5 shadow-xl transition-all max-w-sm ml-auto ${themeStyle.bannerBg} ${highlightClass}`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-white/80" />
              <span className={`font-semibold ${themeStyle.badgeText}`}>{badgeText || 'Instant Alert'}</span>
              <span className="text-slate-400">· Corner Toast</span>
            </div>
            {dismissable && (
              <button
                type="button"
                onClick={() => setIsDismissedInPreview(true)}
                className="text-slate-400 hover:text-white cursor-pointer"
                aria-label="Dismiss toast preview"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <h5 className="text-xs font-bold text-white mt-1.5 leading-snug">
            {headline || 'Instant Job Opportunity Notification'}
          </h5>
          <p className="text-[11px] text-slate-300 line-clamp-2 mt-0.5">
            {bodyText || 'Compact notification shown in the bottom-right corner.'}
          </p>
          <div className="mt-2.5 pt-2 border-t border-white/10 flex justify-end">
            <button
              type="button"
              onClick={handleSimulateClick}
              className={`px-3 py-1 rounded-lg text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${themeStyle.btnBg}`}
            >
              <span>{ctaText || 'Check Now'}</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      );
    }

    // 4. CENTERED POPUP MODAL
    if (placement === 'popup-modal') {
      return (
        <div
          id="ad-live-preview-popup"
          className={`rounded-2xl border p-5 shadow-2xl max-w-md mx-auto my-2 transition-all ${themeStyle.bannerBg} ${highlightClass}`}
        >
          <div className="flex justify-between items-center mb-3">
            <div className="text-[11px] text-slate-300">
              <span className={`font-semibold ${themeStyle.badgeText}`}>{badgeText || 'Special Announcement'}</span>
              <span className="text-slate-400"> · Centered Popup</span>
            </div>
            {dismissable && (
              <button
                type="button"
                onClick={() => setIsDismissedInPreview(true)}
                className="p-1 rounded-lg bg-black/30 hover:bg-black/50 text-slate-300 cursor-pointer"
                aria-label="Close popup preview"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {hasRenderableImage &&
            renderAdGraphic('w-full h-32 rounded-xl object-contain bg-slate-950/30 border border-white/10 mb-3.5')}

          <div className="space-y-1.5 text-center">
            <h3 className="text-sm sm:text-base font-bold text-white leading-snug">
              {headline || 'Special Announcement Title'}
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {bodyText || 'Centered lightbox modal visible when visitors open selected pages.'}
            </p>
          </div>

          <div className="mt-4 space-y-2">
            <button
              type="button"
              onClick={handleSimulateClick}
              className={`w-full py-2 rounded-lg text-xs flex items-center justify-center gap-1.5 cursor-pointer ${themeStyle.btnBg}`}
            >
              <span>{ctaText || 'Claim Opportunity'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            {dismissable && (
              <button
                type="button"
                onClick={() => setIsDismissedInPreview(true)}
                className="w-full py-1 text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      );
    }

    // 5. SIDEBAR CARD
    if (placement === 'sidebar') {
      return (
        <div
          id="ad-live-preview-sidebar"
          className={`rounded-xl border p-3.5 shadow-lg transition-all ${themeStyle.bannerBg} ${highlightClass}`}
        >
          <div className="space-y-2">
            <div className="text-[11px] text-slate-300 flex items-center justify-between">
              <span className={`font-semibold ${themeStyle.badgeText}`}>{badgeText || 'Sponsored Service'}</span>
              <span className="text-slate-400">Sidebar</span>
            </div>
            {hasRenderableImage &&
              renderAdGraphic('w-full h-24 rounded-lg object-contain bg-slate-950/30 border border-white/10')}
            <h5 className="text-xs font-bold text-white leading-snug">
              {headline || 'Career Acceleration Service'}
            </h5>
            <p className="text-[11px] text-slate-300 line-clamp-2 leading-relaxed">
              {bodyText || 'Displayed neatly beside search filters on desktop & tablet views.'}
            </p>
            <button
              type="button"
              onClick={handleSimulateClick}
              className={`w-full py-1.5 rounded-lg text-[11px] flex items-center justify-center gap-1.5 cursor-pointer ${themeStyle.btnBg}`}
            >
              <span>{ctaText || 'Learn More'}</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      );
    }

    // 6. MINI SCROLLING BAR
    if (placement === 'top-header-mini-bar') {
      return (
        <div
          id="ad-live-preview-mini-bar"
          className={`rounded-lg border px-3 py-1.5 shadow-md flex items-center justify-between gap-2 ${themeStyle.bannerBg} ${highlightClass}`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
            <span className="shrink-0 text-[10px] font-bold text-emerald-300">Sponsored ·</span>
            <span className="text-[11px] font-semibold text-white truncate">
              {[headline || 'Your Short Headline', bodyText || 'Scrolling announcement message'].filter(Boolean).join(' · ')}
            </span>
          </div>
          {ctaText && (
            <button
              type="button"
              onClick={handleSimulateClick}
              className="shrink-0 px-2.5 py-0.5 rounded-md border border-emerald-400/50 bg-emerald-500/15 text-[10px] font-bold text-emerald-200 cursor-pointer whitespace-nowrap"
            >
              {ctaText}
            </button>
          )}
        </div>
      );
    }

    // 7. HOME PAGE PROMO BANNER
    if (placement === 'promo-discount-banner') {
      return (
        <div
          id="ad-live-preview-promo"
          className={`rounded-xl border p-4 bg-gradient-to-r from-rose-700 via-amber-600 to-indigo-700 text-white shadow-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${highlightClass}`}
        >
          <div className="space-y-1 min-w-0">
            <span className="text-[10px] font-bold text-white/90">
              {badgeText || 'Special Offer'} · Promo Banner
            </span>
            <h4 className="text-sm font-bold text-white leading-tight">{headline || 'Promotional Offer Headline'}</h4>
            <p className="text-xs text-white/90 line-clamp-2">{bodyText || 'Displayed prominently on the Jobs & Home page.'}</p>
          </div>
          <button
            type="button"
            onClick={handleSimulateClick}
            className="px-3.5 py-1.5 rounded-lg bg-white text-slate-950 font-bold text-xs shrink-0 cursor-pointer whitespace-nowrap"
          >
            {ctaText || 'Claim Offer'} →
          </button>
        </div>
      );
    }

    // 8. HOME PAGE ANNOUNCEMENT CARD
    if (placement === 'dynamic-announcement-card') {
      return (
        <div
          id="ad-live-preview-announcement"
          className={`rounded-xl border p-4 shadow-lg transition-all ${themeStyle.bannerBg} ${highlightClass}`}
        >
          <div className="space-y-2">
            {hasRenderableImage &&
              renderAdGraphic('w-full h-24 rounded-lg object-contain bg-slate-950/30 border border-white/10')}
            <div className="text-[11px] text-slate-300">
              <span className={`font-semibold ${themeStyle.badgeText}`}>{badgeText || 'Featured Notice'}</span>
              <span className="text-slate-400"> · Announcement Card</span>
            </div>
            <h4 className="text-sm font-bold text-white leading-snug">{headline || 'Featured Announcement Headline'}</h4>
            <p className="text-xs text-slate-300 leading-snug">{bodyText || 'Announcement card shown on the Jobs & Home page.'}</p>
            <button
              type="button"
              onClick={handleSimulateClick}
              className={`px-3.5 py-1.5 rounded-lg text-xs cursor-pointer whitespace-nowrap ${themeStyle.btnBg}`}
            >
              {ctaText || 'Learn More'} →
            </button>
          </div>
        </div>
      );
    }

    // 9. SMS TEXT MESSAGE BROADCAST
    return (
      <div id="ad-live-preview-sms" className="p-4 bg-slate-900 border border-emerald-500/40 rounded-xl space-y-2.5">
        <div className="flex items-center justify-between text-xs text-slate-300">
          <span className="font-semibold text-emerald-400">Mobile SMS Preview</span>
          <span className="font-mono text-[11px] text-slate-400">
            From: {smsSenderId} · {smsAudience}
          </span>
        </div>
        <div className="p-3 bg-slate-950 rounded-lg border border-slate-800 text-xs text-slate-100 leading-relaxed">
          {headline && <strong className="text-white">{headline}: </strong>}
          {bodyText || 'Registered recipients receive this direct SMS alert on their mobile phones.'}
        </div>
      </div>
    );
  };

  // When 'all' is selected, show the Jobs & Home layout as representative portal backdrop
  const effectiveRenderPage = activePreviewPage === 'all' ? 'jobs' : activePreviewPage;

  const liveDeviceCanvas = (
      <div className="w-full">
        <div className="bg-slate-950 border border-slate-800 rounded-xl shadow-xl overflow-hidden">
          {/* Clean Browser Address Bar */}
          <div className="bg-slate-900 px-3.5 py-2 border-b border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-400">
            <div className="flex items-center gap-1.5 font-mono truncate">
              <Lock className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="text-slate-300">hybridjobs.pk</span>
              <span className="text-slate-500">
                {placement === 'sms-broadcast'
                  ? '/sms'
                  : activePreviewPage === 'alerts'
                  ? '/job-alerts'
                  : activePreviewPage === 'cv'
                  ? '/cv-builder'
                  : activePreviewPage === 'dashboard'
                  ? '/dashboard'
                  : activePreviewPage === 'detail-modal'
                  ? '/jobs/detail'
                  : activePreviewPage === 'all'
                  ? ' (All Pages)'
                  : '/jobs'}
              </span>
            </div>
            <span className="text-[11px] font-medium text-slate-400 capitalize shrink-0">
              {deviceViewport === 'mobile' ? 'mobile · 360px' : deviceViewport === 'tablet' ? 'tablet · 768px' : 'desktop · 1280px'}
            </span>
          </div>

          {/* Page Content Canvas */}
          <div className={`${deviceViewport === 'mobile' ? 'p-2.5 space-y-3' : 'p-3.5 sm:p-4 space-y-4'} bg-slate-950 min-h-[320px] relative`}>
            {/* Top Header Banner / Mini Bar sits ABOVE the Portal Navbar just like on the live site */}
            {(placement === 'top-header' || placement === 'top-header-mini-bar') && (
              <div>{renderActualAdComponent(getPageDisplayName(activePreviewPage as AdTargetPage))}</div>
            )}

            {/* Minimal Portal Nav */}
            {placement !== 'sms-broadcast' && (
              <div className="pb-2.5 border-b border-slate-800/80 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-md bg-emerald-500 flex items-center justify-center font-bold text-slate-950 text-[11px]">
                    HJ
                  </div>
                  <span className="font-bold text-white text-xs">HybridJobs</span>
                </div>
                {deviceViewport !== 'mobile' && (
                  <div className="flex items-center gap-3 text-slate-400 text-[11px]">
                    <span className={effectiveRenderPage === 'jobs' ? 'text-emerald-400 font-semibold' : ''}>Jobs</span>
                    <span className={effectiveRenderPage === 'alerts' ? 'text-emerald-400 font-semibold' : ''}>Alerts</span>
                    <span className={effectiveRenderPage === 'cv' ? 'text-emerald-400 font-semibold' : ''}>CV Builder</span>
                    <span className={effectiveRenderPage === 'dashboard' ? 'text-emerald-400 font-semibold' : ''}>Dashboard</span>
                  </div>
                )}
                <span className="px-2.5 py-1 bg-emerald-500 text-slate-950 rounded-md font-bold text-[10px] shrink-0">
                  Post a Job
                </span>
              </div>
            )}

            {/* Promo / Announcement placements when previewing non-jobs pages */}
            {(placement === 'promo-discount-banner' || placement === 'dynamic-announcement-card') && effectiveRenderPage !== 'jobs' && (
              <div>{renderActualAdComponent(getPageDisplayName(activePreviewPage as AdTargetPage))}</div>
            )}

            {/* Direct SMS Preview */}
            {placement === 'sms-broadcast' && (
              <div className="py-4 max-w-md mx-auto">{renderActualAdComponent('Mobile SMS')}</div>
            )}

            {/* Job Alerts Page Context */}
            {placement !== 'sms-broadcast' && effectiveRenderPage === 'alerts' && (
              <div className="space-y-3.5">
                <div className="text-center space-y-1">
                  <h2 className="text-sm font-bold text-white">Job Alerts &amp; Notifications</h2>
                  <p className="text-[11px] text-slate-400">Daily and weekly role alerts via Email and WhatsApp.</p>
                </div>

                {placement === 'popup-modal' && (
                  <div className="rounded-xl bg-slate-950/75 border border-slate-800/80 p-3">
                    {renderActualAdComponent('Job Alerts Page')}
                  </div>
                )}

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2.5">
                  <div className="text-xs font-semibold text-white">Create Keyword Alert</div>
                  <div className={`grid ${deviceViewport === 'mobile' ? 'grid-cols-1' : 'grid-cols-2'} gap-2`}>
                    <div className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-[11px] text-slate-300">
                      Software Engineer, Remote
                    </div>
                    <div className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-[11px] text-slate-300">
                      candidate@example.com
                    </div>
                  </div>
                </div>

                {placement === 'feed-inline' && renderActualAdComponent('Job Alerts Page')}
                {placement === 'sidebar' && <div className={deviceViewport === 'mobile' ? '' : 'max-w-sm mx-auto'}>{renderActualAdComponent('Job Alerts Page')}</div>}
              </div>
            )}

            {/* Jobs & Home (and All Pages representative view) */}
            {placement !== 'sms-broadcast' && effectiveRenderPage === 'jobs' && (
              <div className="space-y-3">
                <div className="bg-slate-900 border border-slate-800 p-2 rounded-xl flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 px-1.5 text-slate-400 text-[11px] truncate">
                    <Search className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">Search verified jobs across Pakistan &amp; remote...</span>
                  </div>
                  <span className="px-3 py-1 bg-emerald-500 text-slate-950 font-bold text-[11px] rounded-lg shrink-0">
                    Search
                  </span>
                </div>

                {/* Promo Banner & Dynamic Announcement sit below Hero/Search on Home/Jobs page */}
                {(placement === 'promo-discount-banner' || placement === 'dynamic-announcement-card') && (
                  <div>{renderActualAdComponent(getPageDisplayName(activePreviewPage as AdTargetPage))}</div>
                )}

                {placement === 'popup-modal' && (
                  <div className="rounded-xl bg-slate-950/75 border border-slate-800/80 p-3">
                    {renderActualAdComponent(getPageDisplayName(activePreviewPage as AdTargetPage))}
                  </div>
                )}

                <div className={`grid ${deviceViewport === 'mobile' ? 'grid-cols-1 gap-2.5' : 'grid-cols-3 gap-3'}`}>
                  <div className={`${deviceViewport === 'mobile' ? '' : 'col-span-2'} space-y-2.5`}>
                    <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white truncate">Senior React &amp; Next.js Engineer</span>
                        <span className="text-[11px] font-mono text-emerald-400 shrink-0 tabular-nums">$3,500/mo</span>
                      </div>
                      <div className="text-[11px] text-slate-400">DevsHub Global · Remote</div>
                    </div>

                    {placement === 'feed-inline' && renderActualAdComponent(getPageDisplayName(activePreviewPage as AdTargetPage))}

                    <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white truncate">DevOps Cloud Architect</span>
                        <span className="text-[11px] font-mono text-slate-300 shrink-0 tabular-nums">PKR 350k</span>
                      </div>
                      <div className="text-[11px] text-slate-400">TechLogix · Lahore</div>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {placement === 'sidebar' ? (
                      renderActualAdComponent(getPageDisplayName(activePreviewPage as AdTargetPage))
                    ) : (
                      <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl space-y-2 text-[11px]">
                        <div className="font-semibold text-white flex items-center gap-1.5">
                          <Filter className="w-3 h-3 text-emerald-400" />
                          <span>Filters</span>
                        </div>
                        <div className="space-y-1 text-slate-400">
                          <div>• Remote Roles</div>
                          <div>• USD Contracts</div>
                          <div>• Govt BPS-17+</div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* CV Builder Page Context */}
            {placement !== 'sms-broadcast' && effectiveRenderPage === 'cv' && (
              <div className="space-y-3.5">
                <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs sm:text-sm font-bold text-white">ATS Resume Builder</h3>
                    <p className="text-[11px] text-slate-400">Formatted for local and international ATS screening.</p>
                  </div>
                  <span className="px-2.5 py-1 bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 rounded-lg text-[11px] font-semibold shrink-0">
                    Export PDF
                  </span>
                </div>

                {placement === 'popup-modal' && (
                  <div className="rounded-xl bg-slate-950/75 border border-slate-800/80 p-3">
                    {renderActualAdComponent('CV Builder Page')}
                  </div>
                )}
                {placement === 'feed-inline' && renderActualAdComponent('CV Builder Page')}
                {placement === 'sidebar' && <div className={deviceViewport === 'mobile' ? '' : 'max-w-sm mx-auto'}>{renderActualAdComponent('CV Builder Page')}</div>}

                <div className={`grid ${deviceViewport === 'mobile' ? 'grid-cols-1' : 'grid-cols-2'} gap-2.5 text-[11px]`}>
                  <div className="p-2.5 bg-slate-900/70 rounded-xl border border-slate-800">
                    <div className="font-semibold text-white">Modern Executive</div>
                    <div className="text-slate-400">2-Column ATS Layout</div>
                  </div>
                  <div className="p-2.5 bg-slate-900/70 rounded-xl border border-slate-800">
                    <div className="font-semibold text-white">Engineering &amp; Gulf</div>
                    <div className="text-slate-400">Structured Technical CV</div>
                  </div>
                </div>
              </div>
            )}

            {/* User Dashboard Context */}
            {placement !== 'sms-broadcast' && effectiveRenderPage === 'dashboard' && (
              <div className="space-y-3.5">
                <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between">
                  <div>
                    <div className="text-xs sm:text-sm font-bold text-white">Candidate Dashboard</div>
                    <div className="text-[11px] text-slate-400">Applications · Saved Jobs · Alerts</div>
                  </div>
                </div>
                {placement === 'popup-modal' && (
                  <div className="rounded-xl bg-slate-950/75 border border-slate-800/80 p-3">
                    {renderActualAdComponent('User Dashboard')}
                  </div>
                )}
                {placement === 'feed-inline' && renderActualAdComponent('User Dashboard')}
                {placement === 'sidebar' && <div className={deviceViewport === 'mobile' ? '' : 'max-w-sm mx-auto'}>{renderActualAdComponent('User Dashboard')}</div>}
              </div>
            )}

            {/* Job Details Modal Context */}
            {placement !== 'sms-broadcast' && effectiveRenderPage === 'detail-modal' && (
              <div className="space-y-3.5">
                <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl space-y-2">
                  <div className="text-xs sm:text-sm font-bold text-white">Job Details Dialog</div>
                  <div className="text-[11px] text-slate-400">Full-Stack Developer · Islamabad · PKR 250k – 350k</div>
                </div>
                {placement === 'popup-modal' && (
                  <div className="rounded-xl bg-slate-950/75 border border-slate-800/80 p-3">
                    {renderActualAdComponent('Job Details Popup')}
                  </div>
                )}
                {placement === 'feed-inline' && renderActualAdComponent('Job Details Popup')}
                {placement === 'sidebar' && <div className={deviceViewport === 'mobile' ? '' : 'max-w-sm mx-auto'}>{renderActualAdComponent('Job Details Popup')}</div>}
              </div>
            )}

            {/* Floating Toast Placement anchored at bottom-right */}
            {placement === 'toast-float' && (
              <div className="pt-2 flex justify-end">{renderActualAdComponent(getPageDisplayName(activePreviewPage as AdTargetPage))}</div>
            )}
          </div>

          <div className="bg-slate-900 px-3.5 py-2 border-t border-slate-800 text-[11px] text-slate-400 flex items-center justify-between">
            <span>{getPlacementDisplayName(placement)}</span>
            <span className="text-emerald-400 font-semibold capitalize">{deviceViewport} Preview</span>
          </div>
        </div>
      </div>

  );

  return (
    <div className={isFullScreenPreview ? "fixed inset-0 z-[110] overflow-y-auto bg-slate-950 p-3 sm:p-5 text-white" : "space-y-3 text-white"}>
      {/* Top Controls Bar: Display Location (strictly selected) + Highlight + Device */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1 mr-1 shrink-0">
            <Globe className="w-3.5 h-3.5 text-emerald-400" />
            <span>{placement === 'sms-broadcast' ? 'Delivery:' : 'Display Location:'}</span>
          </span>

          {placement === 'sms-broadcast' ? (
            <span className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 whitespace-nowrap">
              Mobile SMS Inbox
            </span>
          ) : (
            selectablePreviewPages.map((page) => {
              const Icon = page.icon;
              const isCurrent = activePreviewPage === page.id;
              return (
                <button
                  key={page.id}
                  type="button"
                  onClick={() => setActivePreviewPage(page.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                    isCurrent
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-950 hover:bg-slate-800 text-slate-200 border border-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{page.label}</span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setIsHighlightOn((prev) => !prev)}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 border ${
              isHighlightOn
                ? 'bg-slate-800 text-emerald-300 border-emerald-500/40'
                : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
            title="Highlight ad position in preview"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Highlight</span>
          </button>

          <button
            type="button"
            onClick={() => setIsFullScreenPreview((value) => !value)}
            className="px-2.5 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 text-xs font-semibold flex items-center gap-1.5"
            aria-label={isFullScreenPreview ? 'Exit full screen preview' : 'Open full screen preview'}
            title={isFullScreenPreview ? 'Exit full screen' : 'View full page preview'}
          >
            {isFullScreenPreview ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{isFullScreenPreview ? 'Exit' : 'Full Screen'}</span>
          </button>
          <div className="p-0.5 bg-slate-950 border border-slate-800 rounded-lg flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setDeviceViewport('desktop')}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                deviceViewport === 'desktop' ? 'bg-slate-800 text-emerald-400' : 'text-slate-400 hover:text-white'
              }`}
              aria-label="Desktop preview"
              title="Desktop view"
            >
              <Monitor className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setDeviceViewport('tablet')}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                deviceViewport === 'tablet' ? 'bg-slate-800 text-emerald-400' : 'text-slate-400 hover:text-white'
              }`}
              aria-label="Tablet preview"
              title="Tablet view"
            >
              <Tablet className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setDeviceViewport('mobile')}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                deviceViewport === 'mobile' ? 'bg-slate-800 text-emerald-400' : 'text-slate-400 hover:text-white'
              }`}
              aria-label="Mobile preview"
              title="Mobile view"
            >
              <Smartphone className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      <p className="text-[10px] leading-relaxed text-slate-500">
        Production placement renderer with saved responsive settings. The surrounding portal page is a representative context preview.
      </p>
      <div className="w-full overflow-x-auto rounded-xl border border-slate-800 bg-slate-950">
        <iframe
          title={`HybridJobs ${deviceViewport} live campaign preview`}
          srcDoc="<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'></head><body></body></html>"
          onLoad={handlePreviewFrameLoad}
          sandbox="allow-same-origin"
          style={{
            display: 'block',
            width: `${previewFrameWidth}px`,
            maxWidth: 'none',
            height: isFullScreenPreview ? 'calc(100vh - 190px)' : '620px',
            border: 0,
            background: '#020617'
          }}
        />
        {previewPortalTarget && createPortal(liveDeviceCanvas, previewPortalTarget)}
      </div>

      {/* Simulated Click Toast */}
      {lastActionToast && (
        <div className="px-3 py-2 bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 rounded-lg text-xs font-semibold flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{lastActionToast}</span>
          </span>
          <span className="text-[11px] text-emerald-300">Live Simulation</span>
        </div>
      )}



    </div>
  );
};
