import React from 'react';
import {
  Advertisement,
  BannerDimensionSettings,
  DEFAULT_BANNER_DIMENSIONS,
  FeedCardAppearanceSettings,
  DEFAULT_FEED_CARD_APPEARANCE,
  FeedInlineAdSettings,
  PlacementImageLayoutConfig,
  DEFAULT_PLACEMENT_IMAGE_LAYOUTS,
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
import { Sparkles, ExternalLink, ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';

interface InlineFeedAdProps {
  ad: Advertisement;
  onAdClick: (ad: Advertisement) => void;
  onNavigateTab?: (tab: 'jobs' | 'cv' | 'alerts' | 'dashboard') => void;
  bannerDimensions?: BannerDimensionSettings;
  feedCardAppearance?: FeedCardAppearanceSettings;
  feedInlineSettings?: FeedInlineAdSettings;
  imageLayout?: PlacementImageLayoutConfig;
  onPaidAdCta?: (ad: Advertisement) => void;
  showEachCardCta?: boolean;
  withinCardCtaPosition?: AdOpportunityWithinCardPosition;
  textLimits?: CampaignCustomizationConfig['textLimits'];
  cardSettings?: PlacementCardSettings;
  previewViewport?: 'desktop' | 'mobile';
}

export const InlineFeedAd: React.FC<InlineFeedAdProps> = ({
  ad,
  onAdClick,
  onNavigateTab,
  bannerDimensions = DEFAULT_BANNER_DIMENSIONS,
  feedCardAppearance = DEFAULT_FEED_CARD_APPEARANCE,
  imageLayout,
  onPaidAdCta,
  showEachCardCta = false,
  withinCardCtaPosition = 'inline_heading',
  textLimits,
  cardSettings,
  previewViewport
}) => {
  const handleAction = () => {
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

  const themeGradients: Record<string, string> = {
    emerald: 'from-emerald-950/90 via-slate-900 to-emerald-950/60 border-emerald-500/40 hover:border-emerald-400',
    indigo: 'from-indigo-950/90 via-slate-900 to-indigo-950/60 border-indigo-500/40 hover:border-indigo-400',
    amber: 'from-amber-950/90 via-slate-900 to-amber-950/60 border-amber-500/40 hover:border-amber-400',
    rose: 'from-rose-950/90 via-slate-900 to-rose-950/60 border-rose-500/40 hover:border-rose-400',
    'gradient-purple': 'from-purple-950/90 via-slate-900 to-pink-950/60 border-purple-500/40 hover:border-purple-400',
    'gradient-ocean': 'from-teal-950/90 via-slate-900 to-blue-950/60 border-teal-500/40 hover:border-teal-400',
    slate: 'from-slate-900 via-slate-850 to-slate-900 border-slate-700 hover:border-slate-500'
  };

  const buttonThemes: Record<string, string> = {
    emerald: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-emerald-500/30',
    indigo: 'bg-indigo-500 hover:bg-indigo-400 text-slate-950 shadow-indigo-500/30',
    amber: 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-amber-500/30',
    rose: 'bg-rose-500 hover:bg-rose-400 text-white shadow-rose-500/30',
    'gradient-purple': 'bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-400 hover:to-pink-400 text-white shadow-purple-500/30',
    'gradient-ocean': 'bg-gradient-to-r from-teal-500 to-blue-500 hover:from-teal-400 hover:to-blue-400 text-slate-950 shadow-teal-500/30',
    slate: 'bg-white hover:bg-slate-200 text-slate-950 shadow-white/20'
  };

  const gradient = themeGradients[ad.theme] || themeGradients.emerald;
  const btnStyle = buttonThemes[ad.theme] || buttonThemes.emerald;

  const [isMobile, setIsMobile] = React.useState<boolean>(() => previewViewport ? previewViewport === 'mobile' : typeof window !== 'undefined' ? window.innerWidth < 640 : false);

  React.useEffect(() => {
    if (previewViewport) {
      setIsMobile(previewViewport === 'mobile');
      return;
    }
    const handleResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [previewViewport]);

  const targetWidth = isMobile
    ? (bannerDimensions?.mobileWidth && bannerDimensions.mobileWidth !== '100%' ? bannerDimensions.mobileWidth : undefined)
    : (bannerDimensions?.desktopWidth && bannerDimensions.desktopWidth !== '100%' ? bannerDimensions.desktopWidth : undefined);

  const targetHeight = isMobile
    ? (bannerDimensions?.mobileHeight && bannerDimensions.mobileHeight !== 'auto' ? bannerDimensions.mobileHeight : undefined)
    : (bannerDimensions?.desktopHeight && bannerDimensions.desktopHeight !== 'auto' ? bannerDimensions.desktopHeight : undefined);

  // Resolve card settings before container styles so the saved height and image mode are applied consistently.
  const resolvedCardSettings = resolvePlacementCardSettings({ 'feed-inline': cardSettings }, 'feed-inline');
  const cardMinHeight = isMobile ? resolvedCardSettings.mobileMinHeightPx : resolvedCardSettings.desktopMinHeightPx;
  const showImage = imageLayout?.enabled !== false && imageLayout?.layoutMode !== 'hidden' && resolvedCardSettings.contentMode !== 'text-only';
  const showText = resolvedCardSettings.contentMode !== 'image-only';
  const isFullBleed = resolvedCardSettings.imageFrameMode === 'full-bleed';
  const isImageOnlyFullBleed = resolvedCardSettings.contentMode === 'image-only' && isFullBleed;
  const containerStyle: React.CSSProperties = {
    maxWidth: targetWidth,
    minHeight: cardMinHeight ? `${cardMinHeight}px` : targetHeight,
  };

  const radiusClass = feedCardAppearance?.borderRadiusPreset === 'none' ? 'rounded-none' : feedCardAppearance?.borderRadiusPreset === 'md' ? 'rounded-md' : feedCardAppearance?.borderRadiusPreset === 'xl' ? 'rounded-xl' : 'rounded-3xl';
  const paddingClass = feedCardAppearance?.paddingPreset === 'compact' ? 'p-4 sm:p-5' : feedCardAppearance?.paddingPreset === 'spacious' ? 'p-8 sm:p-10' : 'p-6 sm:p-7';
  const ctaAlignClass = feedCardAppearance?.ctaAlignment === 'left' ? 'justify-start' : feedCardAppearance?.ctaAlignment === 'center' ? 'justify-center' : 'justify-end';

  const feedDefaults = DEFAULT_PLACEMENT_IMAGE_LAYOUTS['feed-inline'];
  const effectiveImageLayout: Required<PlacementImageLayoutConfig> = {
    enabled: imageLayout?.enabled !== undefined ? imageLayout.enabled !== false : true,
    layoutMode: imageLayout?.layoutMode || feedCardAppearance?.imagePosition || feedDefaults.layoutMode,
    imagePercent: Math.min(70, Math.max(15, Math.round(Number(imageLayout?.imagePercent ?? feedDefaults.imagePercent)))),
    imageFit: imageLayout?.imageFit || feedDefaults.imageFit,
    imageAspectPreset: imageLayout?.imageAspectPreset || feedDefaults.imageAspectPreset || 'balanced',
    backgroundOverlayOpacity: Math.min(95, Math.max(20, Math.round(Number(imageLayout?.backgroundOverlayOpacity ?? feedDefaults.backgroundOverlayOpacity ?? 68)))),
    imageFocalPosition: imageLayout?.imageFocalPosition || feedDefaults.imageFocalPosition || 'center',
    frameStyle: imageLayout?.frameStyle || feedDefaults.frameStyle || 'glass'
  };
  const effectiveShowImage = effectiveImageLayout.enabled && effectiveImageLayout.layoutMode !== 'hidden' && showImage;
  const isSideSplit = effectiveImageLayout.layoutMode === 'left' || effectiveImageLayout.layoutMode === 'right';
  const mediaRowClass = getPlacementContentRowClass(effectiveImageLayout.layoutMode, isFullBleed ? 'gap-0' : 'gap-4 sm:gap-6', 'items-center');

  const wordLimitEnabled = textLimits?.enableDisplayWordLimits === true;
  const displayHeadline = truncateDisplayWords(ad.headline, textLimits?.displayHeadingMaxWords, wordLimitEnabled);
  const displayBody = truncateDisplayWords(ad.bodyText, textLimits?.displayDescriptionMaxWords, wordLimitEnabled);
  if (resolvedCardSettings.contentMode === 'image-only' && !effectiveShowImage) return null;
  const renderEachCardCtaButton = (className = '') => (
    onPaidAdCta && showEachCardCta ? (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onPaidAdCta({
            ...ad,
            id: `demo-your-ad-here-inline-${ad.id}`,
            title: 'Your Ad Here — Inline Job Feed',
            placement: 'feed-inline',
            headline: 'Your Ad Here',
            bodyText: 'Advertise within the job listings feed. Choose an admin-configured campaign duration and package.',
            ctaText: 'Explore Inline Ad Rates',
            ctaUrl: ''
          });
        }}
        className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/65 bg-amber-400/15 px-2 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.18)] backdrop-blur-sm transition hover:border-amber-300 hover:bg-amber-400/25 cursor-pointer ${className}`}
        aria-label="Explore inline job feed advertisement rates"
      >
        <Sparkles className="h-2.5 w-2.5 text-amber-300 shrink-0" />
        <span>Your Ad Here</span>
        <ArrowRight className="h-2.5 w-2.5 shrink-0" />
      </button>
    ) : null
  );

  return (
    <div
      onClick={handleAction}
      style={containerStyle}
      className={`group relative col-span-1 md:col-span-2 lg:col-span-3 bg-gradient-to-r ${gradient} border ${radiusClass} ${isFullBleed ? 'p-0' : paddingClass} shadow-2xl transition-all duration-300 cursor-pointer overflow-hidden my-2 mx-auto w-full`}
    >
      {effectiveShowImage && (
        <PlacementBackgroundLayer
          imageUrl={ad.imageUrl}
          alt={ad.title}
          layout={effectiveImageLayout}
        />
      )}

      {withinCardCtaPosition === 'top' && renderEachCardCtaButton('absolute top-2.5 right-3 z-20')}
      {withinCardCtaPosition === 'bottom' && renderEachCardCtaButton('absolute bottom-2.5 right-3 z-20')}

      {/* Background Glow */}
      {!isFullBleed && <div className="absolute -right-20 -top-20 w-60 h-60 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />}

      <div
        style={getSplitContainerVars(effectiveImageLayout.imagePercent)}
        className={`relative z-10 flex flex-col lg:flex-row items-center justify-between ${isFullBleed ? 'gap-0 w-full' : 'gap-5 sm:gap-6'}`}
      >
        <div className={`${isImageOnlyFullBleed ? 'w-full' : `${mediaRowClass} w-full lg:flex-1 min-w-0`} ${isFullBleed && !isImageOnlyFullBleed ? 'gap-0' : ''}`}>
          {/* Banner Image / Graphic (if present & enabled) */}
          {effectiveShowImage && ad.imageUrl && effectiveImageLayout.layoutMode !== 'background' && (
            <PlacementImageBox
              imageUrl={ad.imageUrl}
              alt={ad.title}
              placement="feed-inline"
              layout={isImageOnlyFullBleed ? { ...effectiveImageLayout, layoutMode: 'top' } : effectiveImageLayout}
              frameMode={resolvedCardSettings.imageFrameMode}
              bleedInsetPx={0}
              roundedClass={isFullBleed ? 'rounded-none' : 'rounded-2xl'}
              className={isImageOnlyFullBleed ? 'w-full h-auto min-h-0' : isFullBleed ? 'rounded-none' : ''}
            />
          )}

          {/* Text & Content Block */}
          {showText && <div className={`flex-1 min-w-0 ${isSideSplit ? '' : 'w-full'} space-y-3 text-left ${isFullBleed ? 'p-6 sm:p-7' : ''}`}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center space-x-2 flex-wrap gap-y-1">
              <span className="text-[10px] uppercase tracking-wider font-extrabold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center space-x-1">
                <Sparkles className="w-3 h-3 text-emerald-400" />
                <span>{ad.badgeText || 'Sponsored Opportunity'}</span>
              </span>
              <span className="text-xs text-slate-400 font-medium">Verified Partner Campaign</span>
            </div>
            {withinCardCtaPosition === 'inline_heading' && renderEachCardCtaButton()}
          </div>

          <h3 className="text-xl sm:text-2xl font-black text-white group-hover:text-emerald-300 transition-colors leading-tight">
            {displayHeadline}
          </h3>

          <p className="text-sm text-slate-300 leading-relaxed max-w-3xl">
            {displayBody}
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-4 text-xs text-slate-400">
            <div className="flex items-center space-x-1 text-slate-300">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>High Acceptance Rate</span>
            </div>
            <div className="flex items-center space-x-1 text-slate-300">
              <ShieldCheck className="w-4 h-4 text-teal-400" />
              <span>Direct Fast-Track Contact</span>
            </div>
          </div>
          </div>}
        </div>

        {/* Call to Action Button */}
        {showText && <div className={`flex-shrink-0 w-full lg:w-auto flex ${ctaAlignClass} ${isFullBleed ? 'p-6 sm:p-7 pt-0' : ''}`}>
          <button
            onClick={handleAction}
            className={`w-full sm:w-auto px-7 py-3.5 rounded-2xl font-black text-sm shadow-xl transition-all flex items-center justify-center space-x-2 active:scale-95 cursor-pointer ${btnStyle}`}
          >
            <span>{ad.ctaText || 'Learn More'}</span>
            {ad.ctaUrl?.startsWith('http') ? (
              <ExternalLink className="w-4 h-4" />
            ) : (
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            )}
          </button>
        </div>}

      </div>
    </div>
  );
};
