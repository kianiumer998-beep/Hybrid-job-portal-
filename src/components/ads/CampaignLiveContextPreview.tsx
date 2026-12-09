import React, { useState, useEffect, useMemo } from 'react';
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
  Lock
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
  placementCardSettings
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
  const [isHighlightOn, setIsHighlightOn] = useState<boolean>(true);
  const [isDismissedInPreview, setIsDismissedInPreview] = useState<boolean>(false);
  const [failedImageUrl, setFailedImageUrl] = useState<string>('');
  const [lastActionToast, setLastActionToast] = useState<string | null>(null);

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

    const highlightClass = isHighlightOn ? themeStyle.highlightRing : '';

    // Use the exact Admin-saved image layout resolver and shared media frame
    // for every image-based paid placement. Mini-bar and SMS remain text-only.
    const imagePlacementKeys: PlacementImageLayoutKey[] = [
      'top-header', 'feed-inline', 'popup-modal', 'toast-float',
      'sidebar', 'promo-discount-banner', 'dynamic-announcement-card'
    ];
    if (imagePlacementKeys.includes(placement as PlacementImageLayoutKey)) {
      const imagePlacement = placement as PlacementImageLayoutKey;
      const imageLayout = resolvePlacementImageLayout(placementImageLayouts, imagePlacement);
      const showImage = hasRenderableImage && imageLayout.enabled && imageLayout.layoutMode !== 'hidden' && cardSettings?.contentMode !== 'text-only';
      const showText = cardSettings?.contentMode !== 'image-only';
      const isBackgroundLayout = imageLayout.layoutMode === 'background';
      const content = (
        <div className="relative z-10 flex-1 min-w-0 space-y-2 text-left">
          {showText && <>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className={`text-[10px] font-bold ${themeStyle.badgeText}`}>{badgeText || 'Sponsored Campaign'}</span>
            <span className="text-[10px] text-slate-400">Sponsored · {contextLabel}</span>
          </div>
          <h4 className="text-sm sm:text-base font-bold text-white leading-snug">{headline || 'Enter your campaign headline'}</h4>
          <p className="text-xs text-slate-300 leading-relaxed">{bodyText || 'Your campaign description appears here.'}</p>
          <button type="button" onClick={handleSimulateClick}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${themeStyle.btnBg}`}>
            <span>{ctaText || 'Learn More'}</span><ArrowRight className="w-3.5 h-3.5" />
          </button>
          </>}
        </div>
      );

      return (
        <div
          id={`ad-live-preview-${placement}`}
          className={`group relative isolate overflow-hidden rounded-xl border ${cardSettings?.contentMode === 'image-only' && cardSettings?.imageFrameMode === 'full-bleed' ? 'p-0' : 'p-4'} shadow-lg transition-all ${themeStyle.bannerBg} ${highlightClass}`}
          style={{ ...getSplitContainerVars(imageLayout.imagePercent), minHeight: previewMinHeight || undefined }}
        >
          {isBackgroundLayout && showImage && (
            <PlacementBackgroundLayer imageUrl={imageUrl} alt={headline || 'Campaign image'} layout={imageLayout} />
          )}
          {isBackgroundLayout || imageLayout.layoutMode === 'hidden' ? (
            content
          ) : imageLayout.layoutMode === 'top' ? (
            <div className="relative z-10 flex flex-col gap-3">
              {showImage && <PlacementImageBox imageUrl={imageUrl} alt={headline || 'Campaign image'} placement={imagePlacement} layout={imageLayout} frameMode={cardSettings?.imageFrameMode} bleedInsetPx={cardSettings?.contentMode === 'image-only' ? 0 : 16} roundedClass="rounded-lg" />}
              {content}
            </div>
          ) : (
            <div className={`relative z-10 ${getPlacementContentRowClass(imageLayout.layoutMode, 'gap-3', 'items-center')}`}>
              {showImage && <PlacementImageBox imageUrl={imageUrl} alt={headline || 'Campaign image'} placement={imagePlacement} layout={imageLayout} frameMode={cardSettings?.imageFrameMode} bleedInsetPx={cardSettings?.contentMode === 'image-only' ? 0 : 16} roundedClass="rounded-lg" />}
              {content}
            </div>
          )}
          {dismissable && (
            <button type="button" onClick={() => setIsDismissedInPreview(true)}
              className="absolute right-2 top-2 z-20 p-1 rounded-md bg-black/30 text-slate-300 hover:text-white"
              aria-label="Dismiss campaign preview"><X className="w-3.5 h-3.5" /></button>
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

  return (
    <div className="space-y-3 text-white">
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

      {/* Live Device Canvas */}
      <div
        className={`mx-auto transition-all duration-200 ${
          deviceViewport === 'mobile'
            ? 'max-w-[390px]'
            : deviceViewport === 'tablet'
            ? 'max-w-[680px]'
            : 'w-full'
        }`}
      >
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
              {deviceViewport}
            </span>
          </div>

          {/* Page Content Canvas */}
          <div className="p-3.5 sm:p-4 bg-slate-950 space-y-4 min-h-[340px]">
            {/* Minimal Portal Nav */}
            {placement !== 'sms-broadcast' && (
              <div className="pb-2.5 border-b border-slate-800/80 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-md bg-emerald-500 flex items-center justify-center font-bold text-slate-950 text-[11px]">
                    HJ
                  </div>
                  <span className="font-bold text-white text-xs">HybridJobs</span>
                </div>
                <div className="hidden sm:flex items-center gap-3 text-slate-400 text-[11px]">
                  <span className={effectiveRenderPage === 'jobs' ? 'text-emerald-400 font-semibold' : ''}>Jobs</span>
                  <span className={effectiveRenderPage === 'alerts' ? 'text-emerald-400 font-semibold' : ''}>Alerts</span>
                  <span className={effectiveRenderPage === 'cv' ? 'text-emerald-400 font-semibold' : ''}>CV Builder</span>
                  <span className={effectiveRenderPage === 'dashboard' ? 'text-emerald-400 font-semibold' : ''}>Dashboard</span>
                </div>
                <span className="px-2.5 py-1 bg-emerald-500 text-slate-950 rounded-md font-bold text-[10px]">
                  Post a Job
                </span>
              </div>
            )}

            {/* Top Header / Mini Bar / Promo / Announcement Placements */}
            {(placement === 'top-header' ||
              placement === 'top-header-mini-bar' ||
              placement === 'promo-discount-banner' ||
              placement === 'dynamic-announcement-card') && (
              <div>{renderActualAdComponent(getPageDisplayName(activePreviewPage as AdTargetPage))}</div>
            )}

            {/* Direct SMS Preview */}
            {placement === 'sms-broadcast' && (
              <div className="py-4 max-w-md mx-auto">{renderActualAdComponent('Mobile SMS')}</div>
            )}

            {/* Job Alerts Page Context */}
            {placement !== 'sms-broadcast' && effectiveRenderPage === 'alerts' && (
              <div className="space-y-4">
                <div className="text-center space-y-1">
                  <h2 className="text-sm sm:text-base font-bold text-white">Job Alerts &amp; Notifications</h2>
                  <p className="text-[11px] text-slate-400">Daily and weekly role alerts via Email and WhatsApp.</p>
                </div>

                {placement === 'popup-modal' && renderActualAdComponent('Job Alerts Page')}

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2.5">
                  <div className="text-xs font-semibold text-white">Create Keyword Alert</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-[11px] text-slate-300">
                      Software Engineer, Remote
                    </div>
                    <div className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-[11px] text-slate-300">
                      candidate@example.com
                    </div>
                  </div>
                </div>

                {placement === 'feed-inline' && renderActualAdComponent('Job Alerts Page')}
                {placement === 'sidebar' && <div className="max-w-sm mx-auto">{renderActualAdComponent('Job Alerts Page')}</div>}
              </div>
            )}

            {/* Jobs & Home (and All Pages representative view) */}
            {placement !== 'sms-broadcast' && effectiveRenderPage === 'jobs' && (
              <div className="space-y-3.5">
                <div className="bg-slate-900 border border-slate-800 p-2.5 rounded-xl flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 px-1.5 text-slate-400 text-[11px] truncate">
                    <Search className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">Search verified jobs across Pakistan &amp; remote...</span>
                  </div>
                  <span className="px-3 py-1 bg-emerald-500 text-slate-950 font-bold text-[11px] rounded-lg shrink-0">
                    Search
                  </span>
                </div>

                {placement === 'popup-modal' && renderActualAdComponent(getPageDisplayName(activePreviewPage as AdTargetPage))}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2 space-y-2.5">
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

                  <div className="space-y-3">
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
                <div className="p-3.5 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs sm:text-sm font-bold text-white">ATS Resume Builder</h3>
                    <p className="text-[11px] text-slate-400">Formatted for local and international ATS screening.</p>
                  </div>
                  <span className="px-2.5 py-1 bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 rounded-lg text-[11px] font-semibold shrink-0">
                    Export PDF
                  </span>
                </div>

                {placement === 'popup-modal' && renderActualAdComponent('CV Builder Page')}
                {placement === 'feed-inline' && renderActualAdComponent('CV Builder Page')}
                {placement === 'sidebar' && renderActualAdComponent('CV Builder Page')}

                <div className="grid grid-cols-2 gap-2.5 text-[11px]">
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
                <div className="p-3.5 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between">
                  <div>
                    <div className="text-xs sm:text-sm font-bold text-white">Candidate Dashboard</div>
                    <div className="text-[11px] text-slate-400">Applications · Saved Jobs · Alerts</div>
                  </div>
                </div>
                {placement === 'popup-modal' && renderActualAdComponent('User Dashboard')}
                {placement === 'feed-inline' && renderActualAdComponent('User Dashboard')}
                {placement === 'sidebar' && renderActualAdComponent('User Dashboard')}
              </div>
            )}

            {/* Job Details Modal Context */}
            {placement !== 'sms-broadcast' && effectiveRenderPage === 'detail-modal' && (
              <div className="space-y-3.5">
                <div className="p-3.5 bg-slate-900 border border-slate-800 rounded-xl space-y-2">
                  <div className="text-xs sm:text-sm font-bold text-white">Job Details Dialog</div>
                  <div className="text-[11px] text-slate-400">Full-Stack Developer · Islamabad · PKR 250k – 350k</div>
                </div>
                {placement === 'popup-modal' && renderActualAdComponent('Job Details Popup')}
                {placement === 'feed-inline' && renderActualAdComponent('Job Details Popup')}
                {placement === 'sidebar' && renderActualAdComponent('Job Details Popup')}
              </div>
            )}

            {/* Floating Toast Placement */}
            {placement === 'toast-float' && (
              <div className="pt-2">{renderActualAdComponent(getPageDisplayName(activePreviewPage as AdTargetPage))}</div>
            )}
          </div>

          <div className="bg-slate-900 px-3.5 py-2 border-t border-slate-800 text-[11px] text-slate-400 flex items-center justify-between">
            <span>{getPlacementDisplayName(placement)}</span>
            <span className="text-emerald-400 font-semibold">Live Preview</span>
          </div>
        </div>
      </div>
    </div>
  );
};
