export type AdType = 'banner' | 'text' | 'popup' | 'notification' | 'sms';

export type AdTargetPage = 'all' | 'jobs' | 'cv' | 'alerts' | 'dashboard' | 'detail-modal';

export type AdPlacement = 
  | 'top-header'      // Top Announcement Banner (above header)
  | 'top-header-mini-bar' // Independent text-only full-width scrolling commercial ticker
  | 'feed-inline'     // Clean Card between job posts in listings
  | 'sidebar'         // Sidebar / Filter widget
  | 'popup-modal'     // Centered Modal popup overlay
  | 'toast-float'     // Bottom-right toast notification
  | 'sms-broadcast'          // Direct SMS text message broadcast
  | 'promo-discount-banner'  // Paid promotional discount banner in landing page promo section
  | 'dynamic-announcement-card'; // Paid announcement card in landing page announcements section

export type MiniBarDisplayLocation =
  | 'top-header'
  | 'below-top-header'
  | 'below-navbar'
  | 'below-announcement'
  | 'above-promo-banner'
  | 'below-promo-banner'
  | 'above-announcement-campaign'
  | 'below-announcement-campaign'
  | 'before-job-feed'
  | 'inline-job-feed';

export type MiniBarYourAdHereSyncLocation =
  | 'top-header'
  | 'below-navbar'
  | 'promo-discount-banner'
  | 'dynamic-announcement-card'
  | 'feed-inline';

export type AdStatus = 'active' | 'paused' | 'pending' | 'pending_approval' | 'rejected' | 'completed' | 'draft';

export type AdDurationUnit = 'hours' | 'days' | 'weeks' | 'months';

export type AdTheme = 'emerald' | 'indigo' | 'amber' | 'rose' | 'slate' | 'gradient-purple' | 'gradient-ocean';

export interface WalletTransaction {
  id: string;
  userId: string;
  dateTime: string; // "YYYY-MM-DD HH:MM"
  type: 'Deposit' | 'Campaign Payment' | 'Campaign Refund' | 'Subscription' | 'Adjustment';
  amount: number; // PKR
  balanceBefore: number;
  balanceAfter: number;
  description: string;
  campaignId?: string;
  campaignTitle?: string;
  paymentMethod?: string;
  status: 'Completed' | 'Pending' | 'Failed';
  receiptNo?: string;
}

export interface PortalPageConfig {
  id: string; // 'all' | 'jobs' | 'cv' | 'alerts' | 'dashboard' | 'detail-modal' | string
  name: string;
  description: string;
  routePath?: string;
  iconName?: string;
  isEnabled: boolean; // Admin can toggle enable/disable
  multiplier: number;
  
  // Timeframe and Duration controls configured by Admin
  scheduleMode: 'always_active' | 'time_window' | 'date_range' | 'disabled';
  activeTimeStart?: string; // "09:00"
  activeTimeEnd?: string;   // "21:00"
  activeDateStart?: string; // "2026-08-01"
  activeDateEnd?: string;   // "2026-12-31"
  allowedDurationIds?: string[]; // IDs of allowed duration presets
  minDurationHours?: number;
  maxDurationHours?: number;
  disabledReason?: string; // e.g. "Reserved for FPSC CSS exam schedule"
}

export interface CampaignDurationPreset {
  id: string;
  label: string;
  subLabel: string;
  unit: AdDurationUnit;
  value: number;
  isPopular?: boolean;
  badge?: string;
  discountPercent?: number;
  fixedPriceOverridePkr?: number;
  isEnabled: boolean;
}

export interface PopupDisplaySettings {
  displayMode: 'single' | 'sequential' | 'stacked_dual';
  maxPopupsPerVisit: number; // 1, 2, 3, 5, or 99 (unlimited)
  delayBetweenPopupsSec: number; // Delay between sequential popups (in seconds, e.g. 0.5 or 1.2)
  showStackedDualOnDesktop: boolean; // Show top & bottom simultaneously if mode is stacked_dual
  allowUnlimitedQueue: boolean; // Allow admin to queue unlimited popups on cross
}

export interface FeedInlineAdSettings {
  insertionMode: 'cadence' | 'custom_indices'; // 'cadence' = every N jobs, 'custom_indices' = after specific job numbers
  repeatEveryNJobs: number; // e.g. 2, 3, 4, 5
  standardJobsPerPage?: number; // Admin-defined default count for standard jobs; priority jobs are separate
  customIndices: number[]; // e.g. [2, 5, 8] -> after 2nd job, after 5th job, after 8th job
  page1SpecificIndices?: number[]; // Optional different indices for page 1
  maxAdsPerPage: number; // e.g. 3
  rotateMultipleAds: boolean; // Rotate through different active feed ads
}

export interface BannerDimensionSettings {
  desktopWidth: string;  // e.g. "100%", "1280px", "728px"
  desktopHeight: string; // e.g. "auto", "192px", "60px"
  mobileWidth: string;   // e.g. "100%", "360px", "320px"
  mobileHeight: string;  // e.g. "auto", "176px", "50px"
}

export const DEFAULT_BANNER_DIMENSIONS: BannerDimensionSettings = {
  desktopWidth: '100%',
  desktopHeight: 'auto',
  mobileWidth: '100%',
  mobileHeight: 'auto'
};

export interface BannerAppearanceSettings {
  borderRadiusPreset?: 'none' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | 'full';
  paddingPreset?: 'compact' | 'standard' | 'spacious';
  showBannerImage?: boolean;
  imageSizePreset?: 'small' | 'medium' | 'large';
  imageFit?: 'cover' | 'contain';
  imagePosition?: 'left' | 'right' | 'top';
  showCtaButton?: boolean;
  ctaSizePreset?: 'small' | 'medium' | 'large';
  ctaAlignment?: 'left' | 'center' | 'right';
  textAlignment?: 'left' | 'center' | 'right';
  showBadge?: boolean;
  showDismissButton?: boolean;
}

export const DEFAULT_BANNER_APPEARANCE: BannerAppearanceSettings = {
  borderRadiusPreset: '3xl',
  paddingPreset: 'standard',
  showBannerImage: true,
  imageSizePreset: 'medium',
  imageFit: 'cover',
  imagePosition: 'left',
  showCtaButton: true,
  ctaSizePreset: 'medium',
  ctaAlignment: 'right',
  textAlignment: 'left',
  showBadge: true,
  showDismissButton: true
};

export interface BannerBehaviorSettings {
  autoRotate?: boolean;
  rotationIntervalSeconds?: number;
  pauseOnHover?: boolean;
  showNavigationArrows?: boolean;
  showNavigationDots?: boolean;
  allowDismiss?: boolean;
}

export const DEFAULT_BANNER_BEHAVIOR: BannerBehaviorSettings = {
  autoRotate: true,
  rotationIntervalSeconds: 6,
  pauseOnHover: true,
  showNavigationArrows: true,
  showNavigationDots: true,
  allowDismiss: true
};

export interface PopupAppearanceSettings {
  popupWidthPreset?: 'compact' | 'standard' | 'wide';
  popupMaxHeightPreset?: 'standard' | 'tall' | 'fullscreen';
  overlayOpacityPreset?: 'light' | 'standard' | 'dark';
  showCloseButton?: boolean;
  initialDisplayDelaySeconds?: number;
}

export const DEFAULT_POPUP_APPEARANCE: PopupAppearanceSettings = {
  popupWidthPreset: 'standard',
  popupMaxHeightPreset: 'standard',
  overlayOpacityPreset: 'standard',
  showCloseButton: true,
  initialDisplayDelaySeconds: 1
};

export interface FeedCardAppearanceSettings {
  cardSizePreset?: 'compact' | 'standard' | 'large';
  imageSizePreset?: 'small' | 'medium' | 'large';
  imagePosition?: 'left' | 'right' | 'top';
  ctaAlignment?: 'left' | 'center' | 'right';
  borderRadiusPreset?: 'none' | 'md' | 'xl' | '3xl';
  paddingPreset?: 'compact' | 'standard' | 'spacious';
}

export const DEFAULT_FEED_CARD_APPEARANCE: FeedCardAppearanceSettings = {
  cardSizePreset: 'standard',
  imageSizePreset: 'medium',
  imagePosition: 'left',
  ctaAlignment: 'right',
  borderRadiusPreset: '3xl',
  paddingPreset: 'standard'
};

export type PlacementImageLayoutKey =
  | 'top-header'
  | 'feed-inline'
  | 'popup-modal'
  | 'toast-float'
  | 'sidebar'
  | 'promo-discount-banner'
  | 'dynamic-announcement-card';

export type CreativeImageMode = 'left' | 'right' | 'top' | 'background' | 'hidden';
export type CreativeImageFit = 'contain' | 'cover';
export type CreativeImageAspectRatio = 'auto' | '16/9' | '4/3' | '3/2' | '1/1' | '4/5' | '21/9';
export type PlacementViewport = 'desktop' | 'mobile';

export const ALLOWED_IMAGE_ASPECT_RATIOS: ReadonlyArray<CreativeImageAspectRatio> = [
  'auto',
  '16/9',
  '4/3',
  '3/2',
  '1/1',
  '4/5',
  '21/9'
];

export interface ResponsiveImageLayoutOverride {
  enabled?: boolean;
  layoutMode?: CreativeImageMode;
  imagePercent?: number; // 15 to 70
  imageFit?: CreativeImageFit;
  imageAspectPreset?: 'auto' | 'compact' | 'balanced' | 'tall';
  imageAspectRatio?: CreativeImageAspectRatio;
  imageHeightPx?: number | null; // Optional explicit height in px (60 to 600); null uses preset/auto
  backgroundOverlayOpacity?: number; // 20 to 95
  imageFocalPosition?: 'center' | 'top' | 'bottom';
  frameStyle?: 'clean' | 'glass' | 'bordered';
}

export interface PlacementImageLayoutConfig {
  enabled?: boolean;
  layoutMode: CreativeImageMode;
  imagePercent: number; // 15 to 70 (% allocated to image vs 100 - imagePercent % written content)
  imageFit: CreativeImageFit; // 'contain' shows full image without cropping; 'cover' fills frame
  imageAspectPreset?: 'auto' | 'compact' | 'balanced' | 'tall';
  imageAspectRatio?: CreativeImageAspectRatio;
  imageHeightPx?: number | null;
  backgroundOverlayOpacity?: number; // 20 to 95 (% dark gradient overlay in background mode)
  imageFocalPosition?: 'center' | 'top' | 'bottom';
  frameStyle?: 'clean' | 'glass' | 'bordered';
  desktop?: ResponsiveImageLayoutOverride;
  mobile?: ResponsiveImageLayoutOverride;
}

export interface ResolvedPlacementImageLayout {
  enabled: boolean;
  layoutMode: CreativeImageMode;
  imagePercent: number;
  imageFit: CreativeImageFit;
  imageAspectPreset: 'auto' | 'compact' | 'balanced' | 'tall';
  imageAspectRatio: CreativeImageAspectRatio;
  imageHeightPx: number | null;
  backgroundOverlayOpacity: number;
  imageFocalPosition: 'center' | 'top' | 'bottom';
  frameStyle: 'clean' | 'glass' | 'bordered';
}

export const DEFAULT_PLACEMENT_IMAGE_LAYOUTS: Record<PlacementImageLayoutKey, PlacementImageLayoutConfig> = {
  'top-header': {
    enabled: true,
    layoutMode: 'left',
    imagePercent: 20,
    imageFit: 'contain',
    imageAspectPreset: 'compact',
    backgroundOverlayOpacity: 70,
    imageFocalPosition: 'center',
    frameStyle: 'glass'
  },
  'feed-inline': {
    enabled: true,
    layoutMode: 'left',
    imagePercent: 30,
    imageFit: 'contain',
    imageAspectPreset: 'balanced',
    backgroundOverlayOpacity: 68,
    imageFocalPosition: 'center',
    frameStyle: 'glass'
  },
  'popup-modal': {
    enabled: true,
    layoutMode: 'top',
    imagePercent: 35,
    imageFit: 'contain',
    imageAspectPreset: 'balanced',
    backgroundOverlayOpacity: 72,
    imageFocalPosition: 'center',
    frameStyle: 'clean'
  },
  'toast-float': {
    enabled: true,
    layoutMode: 'left',
    imagePercent: 25,
    imageFit: 'contain',
    imageAspectPreset: 'compact',
    backgroundOverlayOpacity: 75,
    imageFocalPosition: 'center',
    frameStyle: 'glass'
  },
  sidebar: {
    enabled: true,
    layoutMode: 'top',
    imagePercent: 35,
    imageFit: 'contain',
    imageAspectPreset: 'balanced',
    backgroundOverlayOpacity: 70,
    imageFocalPosition: 'center',
    frameStyle: 'glass'
  },
  'promo-discount-banner': {
    enabled: true,
    layoutMode: 'right',
    imagePercent: 25,
    imageFit: 'contain',
    imageAspectPreset: 'compact',
    backgroundOverlayOpacity: 65,
    imageFocalPosition: 'center',
    frameStyle: 'glass'
  },
  'dynamic-announcement-card': {
    enabled: true,
    layoutMode: 'left',
    imagePercent: 30,
    imageFit: 'contain',
    imageAspectPreset: 'balanced',
    backgroundOverlayOpacity: 68,
    imageFocalPosition: 'center',
    frameStyle: 'glass'
  }
};

export function resolvePlacementImageLayout(
  layouts: Partial<Record<PlacementImageLayoutKey, PlacementImageLayoutConfig>> | undefined,
  placement: PlacementImageLayoutKey,
  viewport?: PlacementViewport
): ResolvedPlacementImageLayout {
  const defaults = DEFAULT_PLACEMENT_IMAGE_LAYOUTS[placement];
  const saved = layouts?.[placement];
  const vpOverride = viewport ? saved?.[viewport] : undefined;

  const pick = <T,>(key: keyof ResponsiveImageLayoutOverride): T | undefined => {
    if (vpOverride && vpOverride[key] !== undefined) return vpOverride[key] as T;
    if (saved && (saved as any)[key] !== undefined) return (saved as any)[key] as T;
    return (defaults as any)[key] as T | undefined;
  };

  const rawPercent = Number(pick<number>('imagePercent') ?? defaults.imagePercent);
  const clampedPercent = Number.isFinite(rawPercent) ? Math.min(70, Math.max(15, Math.round(rawPercent))) : defaults.imagePercent;
  const rawOverlay = Number(pick<number>('backgroundOverlayOpacity') ?? defaults.backgroundOverlayOpacity ?? 68);
  const clampedOverlay = Number.isFinite(rawOverlay) ? Math.min(95, Math.max(20, Math.round(rawOverlay))) : 68;

  const rawAspectRatio = pick<CreativeImageAspectRatio>('imageAspectRatio');
  const imageAspectRatio: CreativeImageAspectRatio =
    rawAspectRatio && ALLOWED_IMAGE_ASPECT_RATIOS.includes(rawAspectRatio) ? rawAspectRatio : 'auto';

  const rawHeightPx = pick<number | null>('imageHeightPx');
  let imageHeightPx: number | null = null;
  if (rawHeightPx !== null && rawHeightPx !== undefined && rawHeightPx !== 0) {
    const parsed = Number(rawHeightPx);
    if (Number.isFinite(parsed) && parsed > 0) {
      imageHeightPx = Math.min(600, Math.max(60, Math.round(parsed)));
    }
  }

  const rawEnabled = pick<boolean>('enabled');
  const rawMode = pick<CreativeImageMode>('layoutMode');
  const layoutMode: CreativeImageMode =
    rawMode === 'left' || rawMode === 'right' || rawMode === 'top' || rawMode === 'background' || rawMode === 'hidden'
      ? rawMode
      : defaults.layoutMode;

  const rawFit = pick<CreativeImageFit>('imageFit');
  const imageFit: CreativeImageFit = rawFit === 'cover' || rawFit === 'contain' ? rawFit : defaults.imageFit;

  const rawAspectPreset = pick<'auto' | 'compact' | 'balanced' | 'tall'>('imageAspectPreset');
  const imageAspectPreset =
    rawAspectPreset === 'auto' || rawAspectPreset === 'compact' || rawAspectPreset === 'balanced' || rawAspectPreset === 'tall'
      ? rawAspectPreset
      : defaults.imageAspectPreset || 'balanced';

  const rawFocal = pick<'center' | 'top' | 'bottom'>('imageFocalPosition');
  const imageFocalPosition =
    rawFocal === 'center' || rawFocal === 'top' || rawFocal === 'bottom'
      ? rawFocal
      : defaults.imageFocalPosition || 'center';

  const rawFrameStyle = pick<'clean' | 'glass' | 'bordered'>('frameStyle');
  const frameStyle =
    rawFrameStyle === 'clean' || rawFrameStyle === 'glass' || rawFrameStyle === 'bordered'
      ? rawFrameStyle
      : defaults.frameStyle || 'glass';

  return {
    enabled: rawEnabled !== undefined ? rawEnabled !== false : defaults.enabled !== false,
    layoutMode,
    imagePercent: clampedPercent,
    imageFit,
    imageAspectPreset,
    imageAspectRatio,
    imageHeightPx,
    backgroundOverlayOpacity: clampedOverlay,
    imageFocalPosition,
    frameStyle
  };
}

export interface PromoDiscountBanner {
  id: string;
  isEnabled: boolean;
  title: string;
  description: string;
  discountPercent: number; // e.g. 50%
  badgeText: string; // e.g. "🔥 50% OFF FLASH PROMO"
  promoCode?: string; // e.g. "CAREER50"
  targetPlacement?: AdPlacement | 'all';
  validUntil?: string; // e.g. "2026-09-30"
  bgGradient?: string;
  ctaText?: string;
  ctaUrl?: string;
}

export interface JobPostingFeeSettings {
  isFreeAll: boolean; // If true, all job postings are 100% Free
  customStandardFeePkr: number;
  globalDiscountPercent: number; // 0 - 100
  promoBannerText?: string;
}

export interface PlacementExpiryReminderScheduleItem {
  id: string;
  hoursBefore?: number; // Legacy value retained for backward compatibility
  offsetValue?: number; // Admin-editable reminder lead time
  offsetUnit?: 'hours' | 'days';
  trigger?: 'before_expiry' | 'after_previous';
  inAppEnabled?: boolean;
  emailEnabled?: boolean;
  whatsappEnabled?: boolean;
  smsEnabled?: boolean;
  customMessage?: string;
}

export interface PlacementExpiryReminderConfig {
  enabled: boolean;
  hoursBefore: number;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  whatsappEnabled: boolean;
  smsEnabled: boolean;
}

export type PlacementSequenceMode = 'fixed' | 'sequential_per_visit' | 'shuffle_per_visit';

export interface PlacementRotationConfig {
  enabled: boolean;
  autoRotateTimed: boolean;
  intervalSeconds: number;
  sequenceMode: PlacementSequenceMode;
}

export const DEFAULT_PLACEMENT_ROTATION_CONFIG: PlacementRotationConfig = {
  enabled: true,
  autoRotateTimed: true,
  intervalSeconds: 6,
  sequenceMode: 'sequential_per_visit'
};

export interface CampaignPlacementOption {
  id: AdPlacement;
  name: string;
  description: string;
  type: AdType;
  multiplier: number;
  iconName: string;
  badge?: string;
  isEnabled: boolean;
  isFreeOverride?: boolean; // Admin can make this specific placement completely free
  rateEditMode?: 'multiplier' | 'manual'; // Edit placement pricing by weight multiplier or simple manual PKR numbers
  fixedPriceOverridePkr?: number; // Override dynamic calculation with a single flat fee
  timeframeFixedRatesPkr?: {
    hourly?: number;
    daily?: number;
    weekly?: number;
    monthly?: number;
  }; // Optional per-timeframe manual PKR rates (Hourly, 24h/Day, Week, Month)
  minDurationHours?: number; // Minimum bookable duration for this placement
  percentageUpliftPercent?: number; // Additional percentage on top of the existing multiplier
  maxConcurrentSlots?: number; // e.g. 3 simultaneous banners
  allowedPageIds?: string[];
  allowedDurationIds?: string[]; // Optional admin allowlist of duration packages for this placement
  expiryReminder?: PlacementExpiryReminderConfig;
  reminderSchedule?: PlacementExpiryReminderScheduleItem[]; // Optional multi-stage reminders; legacy expiryReminder remains supported
  miniBarHeightPx?: number; // Admin adjustable compact height; defaults to the Your Ad Here control height (28px)
  miniBarLocations?: MiniBarDisplayLocation[]; // Mini Bar locations; defaults to top-header only
  miniBarDesktopMaxWidthPx?: number; // Mini-bar only; horizontal size, never changes row height
  miniBarMobileMaxWidthPercent?: number; // Mini-bar only; responsive horizontal size
  miniBarDesktopFontSize?: 'compact' | 'standard';
  miniBarMobileFontSize?: 'compact' | 'standard';
  miniBarShowSponsoredLabel?: boolean;
  miniBarScrollDirection?: 'left-to-right' | 'right-to-left';
  miniBarScrollDurationSeconds?: number;
  miniBarYourAdHerePosition?: 'right' | 'left';
  miniBarYourAdHereText?: string;
  miniBarTheme?: 'emerald' | 'amber' | 'indigo' | 'slate';
  miniBarShowFallbackTicker?: boolean;
  miniBarSyncWithYourAdHere?: boolean;
  miniBarYourAdHereSyncLocations?: MiniBarYourAdHereSyncLocation[];
  rotationSettings?: PlacementRotationConfig;
}

export type AdOpportunityDisplayMode = 'whole_category' | 'each_card' | 'placement_level' | 'manual';
export type AdOpportunityWithinCardPosition = 'inline_heading' | 'top' | 'bottom';
export interface AdOpportunityPlacementRule {
  enabled: boolean;
  displayMode: AdOpportunityDisplayMode;
  showOnCategory: boolean;
  showOnPlacement: boolean;
  showOnEachCard: boolean;
  ctaPosition?: 'top' | 'bottom';
  withinCardCtaPosition?: AdOpportunityWithinCardPosition;
}
export interface AdOpportunityDisplayConfig { jobTiers: Record<'vip' | 'pinned' | 'featured' | 'urgent' | 'future', AdOpportunityPlacementRule>; adPlacements: Record<string, AdOpportunityPlacementRule>; }
export const DEFAULT_AD_OPPORTUNITY_DISPLAY_CONFIG: AdOpportunityDisplayConfig = {
 jobTiers: {
  vip: { enabled: true, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top' },
  pinned: { enabled: true, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top' },
  featured: { enabled: true, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top' },
  urgent: { enabled: true, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top' },
  future: { enabled: true, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top' }
 },
 adPlacements: {
  'top-header': { enabled: true, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top', withinCardCtaPosition: 'inline_heading' },
  'below-navbar': { enabled: false, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top', withinCardCtaPosition: 'inline_heading' },
  'top-header-mini-bar': { enabled: true, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top', withinCardCtaPosition: 'inline_heading' },
  'feed-inline': { enabled: true, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top', withinCardCtaPosition: 'inline_heading' },
  sidebar: { enabled: true, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top', withinCardCtaPosition: 'inline_heading' },
  'popup-modal': { enabled: true, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top', withinCardCtaPosition: 'inline_heading' },
  'toast-float': { enabled: true, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top', withinCardCtaPosition: 'inline_heading' },
  'promo-discount-banner': { enabled: true, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top', withinCardCtaPosition: 'inline_heading' },
  'dynamic-announcement-card': { enabled: true, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top', withinCardCtaPosition: 'inline_heading' },
 }
};
export type PlacementContentMode = 'image-only' | 'text-only' | 'image-text';

export type PlacementImageFrameMode = 'inset' | 'full-bleed';

export type PlacementDesktopGridColumns = 1 | 2;

export interface PlacementCardSettings {
  contentMode?: PlacementContentMode;
  imageFrameMode?: PlacementImageFrameMode;
  desktopMinHeightPx?: number | null;
  mobileMinHeightPx?: number | null;
  desktopGridColumns?: PlacementDesktopGridColumns;
}

export const DEFAULT_PLACEMENT_CARD_SETTINGS: Record<PlacementImageLayoutKey, Required<PlacementCardSettings>> = {
  'top-header': { contentMode: 'image-text', imageFrameMode: 'inset', desktopMinHeightPx: null, mobileMinHeightPx: null, desktopGridColumns: 1 },
  'feed-inline': { contentMode: 'image-text', imageFrameMode: 'inset', desktopMinHeightPx: null, mobileMinHeightPx: null, desktopGridColumns: 1 },
  'popup-modal': { contentMode: 'image-text', imageFrameMode: 'inset', desktopMinHeightPx: null, mobileMinHeightPx: null, desktopGridColumns: 1 },
  'toast-float': { contentMode: 'image-text', imageFrameMode: 'inset', desktopMinHeightPx: null, mobileMinHeightPx: null, desktopGridColumns: 1 },
  sidebar: { contentMode: 'image-text', imageFrameMode: 'inset', desktopMinHeightPx: null, mobileMinHeightPx: null, desktopGridColumns: 1 },
  'promo-discount-banner': { contentMode: 'image-text', imageFrameMode: 'inset', desktopMinHeightPx: null, mobileMinHeightPx: null, desktopGridColumns: 2 },
  'dynamic-announcement-card': { contentMode: 'image-text', imageFrameMode: 'inset', desktopMinHeightPx: null, mobileMinHeightPx: null, desktopGridColumns: 2 }
};

export function resolvePlacementCardSettings(
  settings: Partial<Record<PlacementImageLayoutKey, PlacementCardSettings>> | undefined,
  placement: PlacementImageLayoutKey
): Required<PlacementCardSettings> {
  const saved = settings?.[placement];
  const defaults = DEFAULT_PLACEMENT_CARD_SETTINGS[placement];
  const normalizeHeight = (value: number | null | undefined) => {
    if (value === null || value === undefined || value === 0) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.min(720, Math.max(80, Math.round(parsed))) : null;
  };
  const mode = saved?.contentMode;
  const rawCols = saved?.desktopGridColumns;
  const desktopGridColumns: PlacementDesktopGridColumns =
    rawCols === 1 || rawCols === 2 ? rawCols : defaults.desktopGridColumns;
  return {
    contentMode: mode === 'image-only' || mode === 'text-only' || mode === 'image-text' ? mode : 'image-text',
    imageFrameMode: saved?.imageFrameMode === 'full-bleed' ? 'full-bleed' : 'inset',
    desktopMinHeightPx: normalizeHeight(saved?.desktopMinHeightPx),
    mobileMinHeightPx: normalizeHeight(saved?.mobileMinHeightPx),
    desktopGridColumns
  };
}

export interface CampaignCustomizationConfig {
  adOpportunityDisplay?: AdOpportunityDisplayConfig;
  portalPages: PortalPageConfig[];
  durationPresets: CampaignDurationPreset[];
  placementOptions: CampaignPlacementOption[];
  badgePresets: string[];
  ctaPresets: { label: string; defaultUrl?: string }[];
  popupSettings: PopupDisplaySettings;
  feedInlineSettings: FeedInlineAdSettings;
  bannerDimensions?: BannerDimensionSettings;
  bannerAppearance?: BannerAppearanceSettings;
  bannerBehavior?: BannerBehaviorSettings;
  popupAppearance?: PopupAppearanceSettings;
  feedCardAppearance?: FeedCardAppearanceSettings;
  placementImageLayouts?: Partial<Record<PlacementImageLayoutKey, PlacementImageLayoutConfig>>;
  placementCardSettings?: Partial<Record<PlacementImageLayoutKey, PlacementCardSettings>>;
  promoBanners: PromoDiscountBanner[];
  jobPostingFeeSettings?: JobPostingFeeSettings;
  formRules: {
    requireImage: boolean;
    requireAdminApproval: boolean;
    allowCustomDateRange: boolean;
    allowCustomDateRangePlacementIds?: AdPlacement[];
    maxCampaignDays: number;
    allowDirectSms: boolean;
    instantPublishForPro: boolean;
    adminFreeCampaignBypass: boolean; // Admin can create campaigns 100% free
    showLiveSlotAvailability?: boolean;
    showBadgeField?: boolean;
    showDurationSelector?: boolean;
    showFastTrackPresets?: boolean;
    showCampaignFormat?: boolean;
  };
  textLimits?: {
    headingMaxLength: number;
    descriptionMaxLength: number;
    badgeMaxLength: number;
    ctaLabelMaxLength: number;
    enabled: boolean;
    enableDisplayWordLimits?: boolean;
    displayHeadingMaxWords?: number;
    displayDescriptionMaxWords?: number;
  };
}

export const DEFAULT_PORTAL_PAGES_CONFIG: PortalPageConfig[] = [
  {
    id: 'all',
    name: 'All Pages (Entire Site)',
    description: 'Shown across all pages of the website.',
    routePath: '#all',
    iconName: 'Globe',
    isEnabled: true,
    multiplier: 1.4,
    scheduleMode: 'always_active',
    activeTimeStart: '00:00',
    activeTimeEnd: '23:59',
    minDurationHours: 6,
    maxDurationHours: 2160
  },
  {
    id: 'alerts',
    name: 'Job Alerts Page',
    description: 'Shown on the Job Alerts subscription page.',
    routePath: '#alerts',
    iconName: 'Bell',
    isEnabled: true,
    multiplier: 0.85,
    scheduleMode: 'always_active',
    activeTimeStart: '08:00',
    activeTimeEnd: '23:00',
    minDurationHours: 6,
    maxDurationHours: 720
  },
  {
    id: 'jobs',
    name: 'Jobs & Home Page',
    description: 'Shown on the main Jobs & Landing page.',
    routePath: '#jobs',
    iconName: 'Briefcase',
    isEnabled: true,
    multiplier: 1.0,
    scheduleMode: 'always_active',
    activeTimeStart: '00:00',
    activeTimeEnd: '23:59',
    minDurationHours: 6,
    maxDurationHours: 2160
  },
  {
    id: 'cv',
    name: 'CV Builder Page',
    description: 'Shown on the Resume & CV Builder page.',
    routePath: '#cv',
    iconName: 'FileText',
    isEnabled: true,
    multiplier: 0.9,
    scheduleMode: 'always_active',
    activeTimeStart: '00:00',
    activeTimeEnd: '23:59',
    minDurationHours: 6,
    maxDurationHours: 1440
  },
  {
    id: 'dashboard',
    name: 'User Dashboard',
    description: 'Shown inside user and employer account dashboards.',
    routePath: '#dashboard',
    iconName: 'Users',
    isEnabled: true,
    multiplier: 0.75,
    scheduleMode: 'always_active',
    activeTimeStart: '00:00',
    activeTimeEnd: '23:59',
    minDurationHours: 6,
    maxDurationHours: 720
  },
  {
    id: 'detail-modal',
    name: 'Job Details Popup',
    description: 'Shown when a visitor opens a job details window.',
    routePath: '#jobs',
    iconName: 'Layers',
    isEnabled: true,
    multiplier: 0.65,
    scheduleMode: 'always_active',
    activeTimeStart: '00:00',
    activeTimeEnd: '23:59',
    minDurationHours: 6,
    maxDurationHours: 720
  }
];

export const DEFAULT_DURATION_PRESETS: CampaignDurationPreset[] = [
  {
    id: 'flash-6h',
    label: '6 Hours',
    subLabel: 'Flash Slot',
    unit: 'hours',
    value: 6,
    badge: '⚡ Flash Alert',
    isEnabled: true
  },
  {
    id: 'halfday-12h',
    label: '12 Hours',
    subLabel: 'Half Day',
    unit: 'hours',
    value: 12,
    badge: 'Quick Boost',
    isEnabled: true
  },
  {
    id: 'fullday-24h',
    label: '24 Hours (1 Day)',
    subLabel: 'Standard Daily',
    unit: 'days',
    value: 1,
    isPopular: true,
    badge: '🔥 Most Popular',
    isEnabled: true
  },
  {
    id: 'weekend-3d',
    label: '3 Days',
    subLabel: 'Weekend Sprint',
    unit: 'days',
    value: 3,
    badge: 'Sprint Slot',
    isEnabled: true
  },
  {
    id: 'week-1w',
    label: '1 Week (7 Days)',
    subLabel: 'Full Hiring Week',
    unit: 'weeks',
    value: 1,
    isPopular: true,
    badge: '⭐ High Impact',
    isEnabled: true
  },
  {
    id: 'biweekly-2w',
    label: '2 Weeks (14 Days)',
    subLabel: 'Extended Run',
    unit: 'weeks',
    value: 2,
    discountPercent: 10,
    badge: '10% Discount',
    isEnabled: true
  },
  {
    id: 'days-15d',
    label: '15 Days',
    subLabel: 'Mid-Month Package',
    unit: 'days',
    value: 15,
    discountPercent: 12,
    badge: '⚡ 15-Day Boost',
    isEnabled: true
  },
  {
    id: 'days-20d',
    label: '20 Days',
    subLabel: 'Strategic Hiring Window',
    unit: 'days',
    value: 20,
    discountPercent: 15,
    badge: '⭐ 20-Day Pro Run',
    isEnabled: true
  },
  {
    id: 'month-1m',
    label: '1 Month (30 Days)',
    subLabel: 'Maximum Reach',
    unit: 'months',
    value: 1,
    discountPercent: 20,
    badge: '💎 Best Value (20% Off)',
    isEnabled: true
  },
  {
    id: 'quarter-2m',
    label: '2 Months (60 Days)',
    subLabel: 'Enterprise Sponsor',
    unit: 'months',
    value: 2,
    discountPercent: 30,
    badge: 'Enterprise Plan',
    isEnabled: true
  }
];

export const DEFAULT_PLACEMENT_OPTIONS: CampaignPlacementOption[] = [
  {
    id: 'top-header',
    name: 'Top Header Announcement Banner',
    description: 'Banner displayed at the very top of portal pages.',
    type: 'banner',
    multiplier: 1.25,
    iconName: 'Megaphone',
    badge: 'High CTR',
    isEnabled: true,
    allowedPageIds: ['all', 'jobs', 'alerts', 'cv', 'dashboard', 'detail-modal'],
    rotationSettings: { enabled: true, autoRotateTimed: true, intervalSeconds: 6, sequenceMode: 'sequential_per_visit' }
  },
  {
    id: 'top-header-mini-bar',
    name: 'Mini Scrolling Bar (Top / Sticky Header)',
    description: 'Slim scrolling text bar beside or below the header without expanding bar height.',
    type: 'banner',
    multiplier: 0.85,
    iconName: 'Megaphone',
    badge: 'Compact Header Slot',
    isEnabled: false,
    maxConcurrentSlots: 1,
    allowedPageIds: ['all', 'jobs', 'alerts', 'cv', 'dashboard'],
    miniBarHeightPx: 28,
    miniBarLocations: ['top-header'],
    miniBarScrollDirection: 'right-to-left',
    miniBarScrollDurationSeconds: 18,
    miniBarYourAdHerePosition: 'right',
    miniBarYourAdHereText: 'Your Ad Here',
    miniBarTheme: 'emerald',
    miniBarShowFallbackTicker: true,
    rotationSettings: { enabled: true, autoRotateTimed: true, intervalSeconds: 8, sequenceMode: 'sequential_per_visit' }
  },
  {
    id: 'feed-inline',
    name: 'Jobs Feed Inline Card',
    description: 'Appears between job listings on the Jobs & Home page.',
    type: 'banner',
    multiplier: 1.0,
    iconName: 'Layers',
    badge: 'Native Feed',
    isEnabled: true,
    allowedPageIds: ['jobs'],
    rotationSettings: { enabled: true, autoRotateTimed: false, intervalSeconds: 8, sequenceMode: 'sequential_per_visit' }
  },
  {
    id: 'popup-modal',
    name: 'Pop-up Window Ad',
    description: 'Centered pop-up window when visitors open selected pages.',
    type: 'popup',
    multiplier: 1.5,
    iconName: 'Sparkles',
    badge: 'Maximum Impact',
    isEnabled: true,
    allowedPageIds: ['all', 'jobs', 'alerts', 'cv', 'dashboard'],
    rotationSettings: { enabled: true, autoRotateTimed: false, intervalSeconds: 8, sequenceMode: 'sequential_per_visit' }
  },
  {
    id: 'toast-float',
    name: 'Corner Floating Notification',
    description: 'Small floating alert box in the bottom-right corner.',
    type: 'notification',
    multiplier: 0.9,
    iconName: 'Bell',
    badge: 'Subtle Alert',
    isEnabled: true,
    allowedPageIds: ['all', 'jobs', 'alerts', 'cv', 'dashboard'],
    rotationSettings: { enabled: true, autoRotateTimed: true, intervalSeconds: 6, sequenceMode: 'sequential_per_visit' }
  },
  {
    id: 'sidebar',
    name: 'Sidebar Ad Card',
    description: 'Pinned side card next to job listings on the Jobs & Home page.',
    type: 'text',
    multiplier: 0.75,
    iconName: 'Smartphone',
    badge: 'Desktop & Tablet',
    isEnabled: true,
    allowedPageIds: ['jobs'],
    rotationSettings: { enabled: true, autoRotateTimed: true, intervalSeconds: 6, sequenceMode: 'sequential_per_visit' }
  },
  {
    id: 'sms-broadcast',
    name: 'Direct SMS Broadcast',
    description: 'Direct mobile SMS sent to registered job seeker phone numbers.',
    type: 'sms',
    multiplier: 1.1,
    iconName: 'Send',
    badge: 'Direct Phone',
    isEnabled: true,
    allowedPageIds: ['all']
  },
  {
    id: 'promo-discount-banner',
    name: 'Home Page Promo Banner',
    description: 'Discount promotion banner shown on the Jobs & Home page.',
    type: 'banner',
    multiplier: 1.15,
    iconName: 'Tag',
    badge: 'Landing Promotion',
    isEnabled: false,
    maxConcurrentSlots: 1,
    allowedPageIds: ['jobs'],
    rotationSettings: { enabled: true, autoRotateTimed: true, intervalSeconds: 6, sequenceMode: 'sequential_per_visit' }
  },
  {
    id: 'dynamic-announcement-card',
    name: 'Home Page Announcement Card',
    description: 'Featured announcement card shown on the Jobs & Home page.',
    type: 'banner',
    multiplier: 1.0,
    iconName: 'Layers',
    badge: 'Landing Announcement',
    isEnabled: false,
    maxConcurrentSlots: 1,
    allowedPageIds: ['jobs'],
    rotationSettings: { enabled: true, autoRotateTimed: true, intervalSeconds: 6, sequenceMode: 'sequential_per_visit' }
  }
];

export const DEFAULT_BADGE_PRESETS: string[] = [
  'Featured Partner',
  'Sponsored',
  'Urgent Hiring',
  'Special Offer',
  'Verified Employer',
  'Public Notice',
  'Direct Relocation',
  'Flash Discount',
  'Govt Exam Prep',
  'Top Rated Academy'
];

export const DEFAULT_CTA_PRESETS: { label: string; defaultUrl?: string }[] = [
  { label: 'Apply Now', defaultUrl: '#jobs' },
  { label: 'Build ATS CV Free', defaultUrl: '#cv' },
  { label: 'Set Instant Job Alert', defaultUrl: '#alerts' },
  { label: 'Explore Remote Roles', defaultUrl: '#jobs' },
  { label: 'Enroll with 40% Off', defaultUrl: 'https://example.com' },
  { label: 'Download Exam Guide', defaultUrl: 'https://example.com/govt-exam' },
  { label: 'Contact on WhatsApp', defaultUrl: 'https://wa.me/923001234567' },
  { label: 'Claim Relocation Bonus', defaultUrl: '#jobs' },
  { label: 'Learn More', defaultUrl: 'https://example.com' }
];

export const DEFAULT_PROMO_BANNERS: PromoDiscountBanner[] = [
  {
    id: 'promo-flash-50',
    isEnabled: true,
    title: '50% Flash Discount On All High-Impact Placements',
    description: 'Book Top Header, Native Feed, or Lightbox Popups at flat 50% discount for the next 7 days.',
    discountPercent: 50,
    badgeText: '🔥 50% OFF FLASH PROMO',
    promoCode: 'CAREER50',
    targetPlacement: 'all',
    validUntil: '2026-09-30',
    bgGradient: 'from-amber-600 via-rose-600 to-indigo-700',
    ctaText: 'Claim 50% Discount Slot',
    ctaUrl: '#dashboard'
  },
  {
    id: 'promo-free-postings',
    isEnabled: false,
    title: 'Free Employer Job Posting Week',
    description: 'Post unlimited verified openings at 0 PKR standard publishing fee.',
    discountPercent: 100,
    badgeText: '🆓 100% FREE POSTING',
    promoCode: 'FREEPOST',
    targetPlacement: 'all',
    validUntil: '2026-09-15',
    bgGradient: 'from-emerald-600 via-teal-600 to-cyan-700',
    ctaText: 'Post Free Job Now',
    ctaUrl: '#dashboard'
  }
];

export const DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG: CampaignCustomizationConfig = {
  portalPages: DEFAULT_PORTAL_PAGES_CONFIG,
  durationPresets: DEFAULT_DURATION_PRESETS,
  placementOptions: DEFAULT_PLACEMENT_OPTIONS,
  adOpportunityDisplay: DEFAULT_AD_OPPORTUNITY_DISPLAY_CONFIG,
  badgePresets: DEFAULT_BADGE_PRESETS,
  ctaPresets: DEFAULT_CTA_PRESETS,
  popupSettings: {
    displayMode: 'sequential',
    maxPopupsPerVisit: 99, // Unlimited queue on cross
    delayBetweenPopupsSec: 0.8,
    showStackedDualOnDesktop: true,
    allowUnlimitedQueue: true
  },
  feedInlineSettings: {
    insertionMode: 'custom_indices',
    repeatEveryNJobs: 3,
    standardJobsPerPage: 10,
    customIndices: [2, 5, 8, 12], // After 2nd job, after 5th job, after 8th job
    page1SpecificIndices: [2, 5, 8],
    maxAdsPerPage: 3,
    rotateMultipleAds: true
  },
  bannerDimensions: DEFAULT_BANNER_DIMENSIONS,
  bannerAppearance: DEFAULT_BANNER_APPEARANCE,
  bannerBehavior: DEFAULT_BANNER_BEHAVIOR,
  popupAppearance: DEFAULT_POPUP_APPEARANCE,
  feedCardAppearance: DEFAULT_FEED_CARD_APPEARANCE,
  placementImageLayouts: DEFAULT_PLACEMENT_IMAGE_LAYOUTS,
  promoBanners: DEFAULT_PROMO_BANNERS,
  jobPostingFeeSettings: {
    isFreeAll: false,
    customStandardFeePkr: 500,
    globalDiscountPercent: 0,
    promoBannerText: ''
  },
  formRules: {
    requireImage: false,
    requireAdminApproval: true,
    allowCustomDateRange: false,
    allowCustomDateRangePlacementIds: [],
    maxCampaignDays: 90,
    allowDirectSms: true,
    instantPublishForPro: false,
    adminFreeCampaignBypass: true,
    showLiveSlotAvailability: true,
    showBadgeField: true,
    showDurationSelector: true,
    showFastTrackPresets: false,
    showCampaignFormat: true
  },
  textLimits: {
    headingMaxLength: 60,
    descriptionMaxLength: 200,
    badgeMaxLength: 30,
    ctaLabelMaxLength: 30,
    enabled: true,
    enableDisplayWordLimits: false,
    displayHeadingMaxWords: 10,
    displayDescriptionMaxWords: 20
  }
};

export interface AdPricingConfig {
  hourlyRatePkr: number;    // Base PKR per hour (e.g. 100)
  dailyRatePkr: number;     // Base PKR for 24 Hours / 1 Day (e.g. 800)
  weeklyRatePkr: number;    // Base PKR for 1 Week / 7 Days (e.g. 4,500)
  monthlyRatePkr: number;   // Base PKR for 1 Month / 30 Days (e.g. 15,000)
  
  placementMultipliers: Record<AdPlacement, number>;
  pageMultipliers: Record<AdTargetPage, number>;
  
  smsPerContactRatePkr: number; // e.g. 1.5 PKR per contact
  minDepositAmountPkr: number; // e.g. 500 PKR
  timeframeMultipliers?: {
    hourly?: number;
    daily?: number;
    weekly?: number;
    monthly?: number;
  };
}

export const DEFAULT_AD_PRICING_CONFIG: AdPricingConfig = {
  hourlyRatePkr: 80,
  dailyRatePkr: 800,
  weeklyRatePkr: 4500,
  monthlyRatePkr: 16000,
  timeframeMultipliers: {
    hourly: 1.0,
    daily: 1.0,
    weekly: 0.85,
    monthly: 0.65
  },
  placementMultipliers: {
    'top-header': 1.25,
    'top-header-mini-bar': 0.85,
    'feed-inline': 1.0,
    'popup-modal': 1.5,
    'toast-float': 0.9,
    'sidebar': 0.75,
    'sms-broadcast': 1.1,
    'promo-discount-banner': 1.15,
    'dynamic-announcement-card': 1.0
  },
  pageMultipliers: {
    'all': 1.4,
    'jobs': 1.0,
    'cv': 0.9,
    'alerts': 0.85,
    'dashboard': 0.75,
    'detail-modal': 0.65
  },
  smsPerContactRatePkr: 1.5,
  minDepositAmountPkr: 500
};

export interface Advertisement {
  id: string;
  title: string; // Campaign Internal Title
  type: AdType;
  targetPages: AdTargetPage[]; // e.g. ['all'] or ['jobs', 'cv']
  placement: AdPlacement;
  status: AdStatus;
  
  // User & Submission Details
  submittedByUserId?: string; // If submitted by regular user (or 'admin' / 'system')
  submittedByUserName?: string;
  submittedByUserEmail?: string;
  submittedByUserPhone?: string;
  
  // Approval / Rejection Workflow
  approvalStatus?: 'Approved' | 'Pending' | 'Rejected';
  rejectionReason?: string;
  approvedAt?: string;
  rejectedAt?: string;
  approvedBy?: string;
  
  // Timeframe, Duration & Scheduling
  durationUnit?: AdDurationUnit;
  durationValue?: number;
  durationDisplay?: string; // e.g. "24 Hours (1 Day)", "1 Week", "12 Hours", "2 Months"
  scheduledStartAt?: string; // "YYYY-MM-DD HH:MM"
  scheduledEndAt?: string;   // "YYYY-MM-DD HH:MM"
  
  // Financial & Wallet
  campaignCostPkr?: number;
  paymentStatus?: 'Paid' | 'Pending Wallet Deduction' | 'Escrow' | 'Refunded' | 'Exempt' | 'Subscription Credit';
  escrowStatus?: 'HELD' | 'CAPTURED' | 'RELEASED' | string;
  escrowAmountPkr?: number;
  walletTxId?: string;
  subscriptionCreditRedemption?: { featureId: 'campaign_credits'; placement: AdPlacement; durationHours: number; durationDisplay?: string; idempotencyKey: string; creditValuePkr: number; redeemedAt: string; creditRestoredAt?: string };
  
  // Visual & Content Details
  headline: string;
  bodyText: string;
  imageUrl?: string; // Banner graphic / Sponsor logo
  ctaText?: string; // e.g. "Apply Now", "Claim 50% Discount", "Join Live Masterclass"
  ctaUrl?: string; // External URL or internal tab link (e.g. '#cv', '#alerts', 'https://...')
  badgeText?: string; // e.g. "Sponsored", "Featured Partner", "Urgent Notice", "Special Offer"
  discountPercent?: number; // Advertiser-supplied discount for promotional discount banner campaigns
  promoCode?: string; // Optional advertiser-supplied promotional code
  
  // Style / Colors
  theme: AdTheme;
  customBgColor?: string;
  customTextColor?: string;
  
  // Settings
  dismissable: boolean;
  autoCloseDelay?: number; // In seconds (for popups/toasts)
  priority?: 'high' | 'normal' | 'low';
  
  // SMS Broadcast specific
  smsSenderId?: string; // e.g., "HybridJobsPK", "PakCareers", "GovtExamPrep"
  smsAudience?: 'All Registered Users' | 'Pro Subscribers Only' | 'Job Seekers' | 'Employers';
  smsRecipientsCount?: number;
  smsSentAt?: string;
  smsStatus?: 'Sent' | 'Scheduled' | 'Draft';
  
  // Analytics Tracking
  impressions: number;
  clicks: number;
  createdAt: string;
  updatedAt?: string;
}

export interface AdPresetBanner {
  id: string;
  name: string;
  category: string;
  imageUrl: string;
  headline: string;
  bodyText: string;
  ctaText: string;
  ctaUrl: string;
  badgeText: string;
  theme: AdTheme;
}

export const AD_BANNER_PRESETS: AdPresetBanner[] = [
  {
    id: 'preset-tech-bootcamp',
    name: 'Silicon Valley Remote Tech Bootcamp',
    category: 'Education & Tech',
    imageUrl: 'https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=1200&auto=format&fit=crop&q=80',
    headline: 'Accelerate Your Global Remote Tech Career',
    bodyText: 'Fast-track your transition into high-paying US & European tech positions with 1-on-1 mentorship and mock technical interviews.',
    ctaText: 'Apply for Cohort',
    ctaUrl: 'https://example.com/tech-bootcamp',
    badgeText: 'Featured Academy',
    theme: 'indigo'
  },
  {
    id: 'preset-ats-cv',
    name: 'Executive ATS Resume & LinkedIn Revamp',
    category: 'Career Services',
    imageUrl: 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?w=1200&auto=format&fit=crop&q=80',
    headline: 'Double Your Interview Callbacks in 14 Days',
    bodyText: 'Get your CV scored and rewritten by ex-FAANG & top recruitment leaders with automated keyword optimization for Pakistani & international hiring ATS.',
    ctaText: 'Build Pro CV Now',
    ctaUrl: '#cv',
    badgeText: 'Top Rated Pro Tool',
    theme: 'emerald'
  },
  {
    id: 'preset-fpsc-govt',
    name: 'FPSC & PPSC Public Sector Examination Prep',
    category: 'Government Exams',
    imageUrl: 'https://images.unsplash.com/photo-1434030216411-0b793f4b4173?w=1200&auto=format&fit=crop&q=80',
    headline: 'Comprehensive BPS-17 & CSS Preparation 2026',
    bodyText: 'Access official past papers, screening mock tests, and subject matter masterclasses compiled by senior retired civil officers.',
    ctaText: 'Get Exam Guide',
    ctaUrl: 'https://example.com/govt-exam-guide',
    badgeText: 'Govt Portal Partner',
    theme: 'amber'
  },
  {
    id: 'preset-gulf-relocation',
    name: 'Dubai & Saudi Arabia Tax-Free Relocation Package',
    category: 'International Hiring',
    imageUrl: 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?w=1200&auto=format&fit=crop&q=80',
    headline: 'High-Paying UAE & Saudi Healthcare and Engineering Roles',
    bodyText: 'Direct visa sponsorship, family relocation allowances, and tax-free remuneration packages for experienced Pakistani professionals.',
    ctaText: 'Explore Gulf Roles',
    ctaUrl: '#jobs',
    badgeText: 'Direct Sponsorship',
    theme: 'gradient-ocean'
  },
  {
    id: 'preset-remote-devs',
    name: 'Global Employer Talent Network',
    category: 'Recruiter Sponsor',
    imageUrl: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=1200&auto=format&fit=crop&q=80',
    headline: 'Hiring Remote Developers, Designers & Product Leads',
    bodyText: 'Over 85 venture-backed startups are hiring remote Pakistani talent with USD compensation contracts.',
    ctaText: 'View Open Roles',
    ctaUrl: '#jobs',
    badgeText: 'Sponsored Recruiter',
    theme: 'slate'
  },
  {
    id: 'preset-ai-cert',
    name: 'AI Engineering & Data Science Certification',
    category: 'Certifications',
    imageUrl: 'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?w=1200&auto=format&fit=crop&q=80',
    headline: 'Master Generative AI, LLMs & Cloud Pipelines',
    bodyText: 'Earn globally recognized credentials and build real-world AI production systems with industry verified certificates.',
    ctaText: 'Enroll with 40% Off',
    ctaUrl: 'https://example.com/ai-certification',
    badgeText: 'Special Discount',
    theme: 'gradient-purple'
  }
];

export const INITIAL_ADVERTISEMENTS: Advertisement[] = [
  {
    id: 'ad-top-banner-1',
    title: 'Global Tech & Gulf Career Acceleration Banner',
    type: 'banner',
    targetPages: ['all'],
    placement: 'top-header',
    status: 'active',
    approvalStatus: 'Approved',
    submittedByUserId: 'admin',
    submittedByUserName: 'System Admin',
    durationUnit: 'months',
    durationValue: 1,
    durationDisplay: '1 Month (30 Days)',
    scheduledStartAt: '2026-08-20 00:00',
    scheduledEndAt: '2026-09-20 23:59',
    campaignCostPkr: 28000,
    paymentStatus: 'Paid',
    headline: '🚀 Fast-Track Your International Tech Career: Top US, UK & Gulf Remote Openings',
    bodyText: 'Verified positions with direct USD & AED contracts. Join 12,000+ Pakistani professionals working globally.',
    imageUrl: 'https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=1200&auto=format&fit=crop&q=80',
    ctaText: 'Explore Remote Roles',
    ctaUrl: '#jobs',
    badgeText: 'Featured Partner',
    theme: 'indigo',
    dismissable: true,
    impressions: 1420,
    clicks: 184,
    createdAt: '2026-08-20 10:00'
  },
  {
    id: 'ad-feed-inline-1',
    title: 'ATS Resume Review & Optimization Feed Banner',
    type: 'banner',
    targetPages: ['jobs'],
    placement: 'feed-inline',
    status: 'active',
    approvalStatus: 'Approved',
    submittedByUserId: 'admin',
    submittedByUserName: 'System Admin',
    durationUnit: 'weeks',
    durationValue: 2,
    durationDisplay: '2 Weeks (14 Days)',
    scheduledStartAt: '2026-08-21 00:00',
    scheduledEndAt: '2026-09-04 23:59',
    campaignCostPkr: 9000,
    paymentStatus: 'Paid',
    headline: 'Stand Out to Recruiters with an ATS-Optimized Professional CV',
    bodyText: 'Over 75% of resumes are rejected before human review. Use our built-in ATS formatting engine to double your interview callbacks.',
    imageUrl: 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?w=1200&auto=format&fit=crop&q=80',
    ctaText: 'Build Your Free ATS CV',
    ctaUrl: '#cv',
    badgeText: 'Pro Career Service',
    theme: 'emerald',
    dismissable: false,
    impressions: 2840,
    clicks: 412,
    createdAt: '2026-08-21 14:30'
  },
  {
    id: 'ad-popup-modal-1',
    title: 'FPSC & PPSC Public Sector Examination Masterclass Popup',
    type: 'popup',
    targetPages: ['jobs', 'alerts'],
    placement: 'popup-modal',
    status: 'active',
    approvalStatus: 'Approved',
    submittedByUserId: 'user-demo-1',
    submittedByUserName: 'Tariq Mehmood',
    submittedByUserEmail: 'tariq.academy@gmail.com',
    durationUnit: 'weeks',
    durationValue: 1,
    durationDisplay: '1 Week (7 Days)',
    scheduledStartAt: '2026-08-22 00:00',
    scheduledEndAt: '2026-08-29 23:59',
    campaignCostPkr: 6750,
    paymentStatus: 'Paid',
    headline: '📢 Official Federal & Provincial Public Service Exam Alert 2026',
    bodyText: 'New consolidated BPS-16 through BPS-19 recruitment quotas announced for Federal Ministries, Revenue Authority, and Education boards. Download screening test syllabi, past solved papers, and apply before deadline.',
    imageUrl: 'https://images.unsplash.com/photo-1434030216411-0b793f4b4173?w=1200&auto=format&fit=crop&q=80',
    ctaText: 'Access Govt Syllabus & Papers',
    ctaUrl: 'https://example.com/govt-exam-guide',
    badgeText: 'Public Notice',
    theme: 'amber',
    dismissable: true,
    autoCloseDelay: 0,
    impressions: 980,
    clicks: 135,
    createdAt: '2026-08-22 09:15'
  },
  {
    id: 'ad-notification-toast-1',
    title: 'Instant Job Alert Toast Notification',
    type: 'notification',
    targetPages: ['all'],
    placement: 'toast-float',
    status: 'active',
    approvalStatus: 'Approved',
    submittedByUserId: 'admin',
    submittedByUserName: 'System Admin',
    durationUnit: 'days',
    durationValue: 7,
    durationDisplay: '7 Days',
    scheduledStartAt: '2026-08-23 00:00',
    scheduledEndAt: '2026-08-30 23:59',
    campaignCostPkr: 5040,
    paymentStatus: 'Paid',
    headline: '⚡ 24 New Verified Remote Developer Positions Added Today!',
    bodyText: 'Silicon Valley and London companies are actively hiring Node.js, React, and Python developers with remote Pakistani contracts.',
    ctaText: 'View Opportunities',
    ctaUrl: '#jobs',
    badgeText: 'Urgent Hiring',
    theme: 'emerald',
    dismissable: true,
    autoCloseDelay: 12,
    impressions: 3120,
    clicks: 348,
    createdAt: '2026-08-23 11:45'
  },
  {
    id: 'ad-pending-sample-1',
    title: 'Fast-Track Cloud & DevOps Certification 2026',
    type: 'banner',
    targetPages: ['jobs', 'cv'],
    placement: 'top-header',
    status: 'pending_approval',
    approvalStatus: 'Pending',
    submittedByUserId: 'user-2',
    submittedByUserName: 'CloudSkills Academy',
    submittedByUserEmail: 'info@cloudskills.pk',
    durationUnit: 'days',
    durationValue: 3,
    durationDisplay: '3 Days',
    scheduledStartAt: '2026-08-26 00:00',
    scheduledEndAt: '2026-08-29 00:00',
    campaignCostPkr: 2880,
    paymentStatus: 'Paid',
    headline: 'Become an AWS & Kubernetes Certified Cloud Engineer in 6 Weeks',
    bodyText: '100% live interactive labs, guaranteed project portfolio, and hiring partner referrals in Lahore, Karachi & Islamabad.',
    imageUrl: 'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?w=1200&auto=format&fit=crop&q=80',
    ctaText: 'View Syllabus & Enroll',
    ctaUrl: 'https://example.com/devops',
    badgeText: 'Certification Partner',
    theme: 'indigo',
    dismissable: true,
    impressions: 0,
    clicks: 0,
    createdAt: '2026-08-25 01:20'
  },
  {
    id: 'ad-sms-broadcast-1',
    title: 'Weekly Premium Remote Job Openings SMS Broadcast',
    type: 'sms',
    targetPages: ['all'],
    placement: 'sms-broadcast',
    status: 'active',
    approvalStatus: 'Approved',
    submittedByUserId: 'admin',
    submittedByUserName: 'System Admin',
    durationUnit: 'hours',
    durationValue: 24,
    durationDisplay: '24 Hours (1 Day)',
    scheduledStartAt: '2026-08-24 18:00',
    scheduledEndAt: '2026-08-25 18:00',
    campaignCostPkr: 6375,
    paymentStatus: 'Paid',
    headline: 'Weekly Career Digest SMS',
    bodyText: 'HybridJobs Alert: 18 high-paying Remote & Gulf software engineer jobs matching your profile were posted today. Apply now at https://hybridjobs.pk/jobs',
    smsSenderId: 'HybridJobsPK',
    smsAudience: 'All Registered Users',
    smsRecipientsCount: 4250,
    smsSentAt: '2026-08-24 18:00',
    smsStatus: 'Sent',
    badgeText: 'SMS Dispatch',
    theme: 'emerald',
    dismissable: false,
    impressions: 4250,
    clicks: 680,
    createdAt: '2026-08-24 18:00'
  }
];

export interface CampaignCostCalculationOptions {
  campaignConfig?: CampaignCustomizationConfig;
  durationPresetId?: string;
}

/**
 * Resolves campaign duration unit, value, and matching preset from a preset ID or custom duration input.
 */
export function resolveCampaignDuration(
  durationPresetId?: string,
  customUnit: AdDurationUnit = 'days',
  customValue: number = 1,
  campaignConfig: CampaignCustomizationConfig = DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG
): { unit: AdDurationUnit; value: number; preset?: CampaignDurationPreset } {
  if (durationPresetId && durationPresetId !== 'custom') {
    const matchedPreset = campaignConfig?.durationPresets?.find((d) => d.id === durationPresetId);
    if (matchedPreset) {
      return { unit: matchedPreset.unit, value: matchedPreset.value, preset: matchedPreset };
    }
    // Fallback standard presets
    if (durationPresetId === '6h' || durationPresetId === 'flash-6h') return { unit: 'hours', value: 6 };
    if (durationPresetId === '12h' || durationPresetId === 'halfday-12h') return { unit: 'hours', value: 12 };
    if (durationPresetId === '24h' || durationPresetId === 'fullday-24h') return { unit: 'days', value: 1 };
    if (durationPresetId === '3d' || durationPresetId === 'weekend-3d') return { unit: 'days', value: 3 };
    if (durationPresetId === '1w' || durationPresetId === 'week-1w') return { unit: 'weeks', value: 1 };
    if (durationPresetId === '2w' || durationPresetId === 'biweekly-2w') return { unit: 'weeks', value: 2 };
    if (durationPresetId === '1m' || durationPresetId === 'month-1m') return { unit: 'months', value: 1 };
    if (durationPresetId === '2m' || durationPresetId === 'quarter-2m') return { unit: 'months', value: 2 };
  }

  const safeUnit: AdDurationUnit =
    customUnit && ['hours', 'days', 'weeks', 'months'].includes(customUnit) ? customUnit : 'days';
  return {
    unit: safeUnit,
    value: Math.max(1, Number(customValue) || 1)
  };
}

export function getDurationPresetHours(preset: { unit: AdDurationUnit; value: number }): number {
  const val = Math.max(1, Number(preset?.value) || 1);
  if (preset?.unit === 'hours') return val;
  if (preset?.unit === 'days') return val * 24;
  if (preset?.unit === 'weeks') return val * 7 * 24;
  if (preset?.unit === 'months') return val * 30 * 24;
  return val * 24;
}

export function getAllowedDurationPresetsForPlacement(
  durationPresets: CampaignDurationPreset[] | undefined | null,
  placementOpt?: Partial<CampaignPlacementOption> | null
): CampaignDurationPreset[] {
  const presets = Array.isArray(durationPresets) ? durationPresets : [];
  const allowedIds = Array.isArray(placementOpt?.allowedDurationIds)
    ? placementOpt.allowedDurationIds.map((id) => String(id))
    : null;
  const minHours = Math.max(1, Math.floor(Number(placementOpt?.minDurationHours) || 1));

  return presets.filter((preset) => {
    if (!preset || preset.isEnabled !== true) return false;
    if (allowedIds !== null && !allowedIds.includes(String(preset.id))) return false;
    return getDurationPresetHours(preset) >= minHours;
  });
}

/**
 * Robust Dynamic Pricing Calculator Function
 */
export function calculateCampaignCost(
  pricing: AdPricingConfig,
  durationUnit: AdDurationUnit,
  durationValue: number,
  placement: AdPlacement,
  targetPages: AdTargetPage[],
  smsRecipientsCount: number = 0,
  options?: CampaignCostCalculationOptions | CampaignCustomizationConfig,
  durationPresetIdArg?: string
): {
  baseCost: number;
  placementMultiplier: number;
  pageMultiplier: number;
  smsFee: number;
  totalCostPkr: number;
  durationHours: number;
  durationDisplay: string;
  isFreeOverride?: boolean;
  fixedPriceOverridePkr?: number;
  percentageUpliftPercent?: number;
} {
  const effectivePricing: AdPricingConfig = pricing || DEFAULT_AD_PRICING_CONFIG;
  const campaignConfig: CampaignCustomizationConfig | undefined =
    options && 'portalPages' in options
      ? (options as CampaignCustomizationConfig)
      : (options as CampaignCostCalculationOptions | undefined)?.campaignConfig;
  const durationPresetId: string | undefined =
    durationPresetIdArg ??
    (options && !('portalPages' in options)
      ? (options as CampaignCostCalculationOptions)?.durationPresetId
      : undefined);

  const resolvedDuration =
    durationPresetId && durationPresetId !== 'custom'
      ? resolveCampaignDuration(
          durationPresetId,
          durationUnit,
          durationValue,
          campaignConfig || DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG
        )
      : {
          unit: durationUnit || 'days',
          value: Math.max(1, durationValue || 1),
          preset: campaignConfig?.durationPresets?.find(
            (d) => d.unit === durationUnit && d.value === Math.max(1, durationValue || 1)
          )
        };

  const effectiveUnit: AdDurationUnit = resolvedDuration.unit;
  const cleanVal = Math.max(1, resolvedDuration.value || 1);

  let durationHours = 24;
  let baseRate = 0;
  let durationDisplay = '';

  if (effectiveUnit === 'hours') {
    durationHours = cleanVal;
    baseRate = effectivePricing.hourlyRatePkr * cleanVal;
    durationDisplay = `${cleanVal} Hour${cleanVal > 1 ? 's' : ''}`;
  } else if (effectiveUnit === 'days') {
    durationHours = cleanVal * 24;
    // If exactly 1 day, use dailyRate, else daily rate * days
    baseRate = effectivePricing.dailyRatePkr * cleanVal;
    durationDisplay = cleanVal === 1 ? '24 Hours (1 Day)' : `${cleanVal} Days`;
  } else if (effectiveUnit === 'weeks') {
    durationHours = cleanVal * 7 * 24;
    baseRate = effectivePricing.weeklyRatePkr * cleanVal;
    durationDisplay = cleanVal === 1 ? '1 Week (7 Days)' : `${cleanVal} Weeks`;
  } else if (effectiveUnit === 'months') {
    durationHours = cleanVal * 30 * 24;
    baseRate = effectivePricing.monthlyRatePkr * cleanVal;
    durationDisplay = cleanVal === 1 ? '1 Month (30 Days)' : `${cleanVal} Months`;
  }

  if (
    typeof resolvedDuration.preset?.fixedPriceOverridePkr === 'number' &&
    resolvedDuration.preset.fixedPriceOverridePkr > 0
  ) {
    baseRate = resolvedDuration.preset.fixedPriceOverridePkr;
  }

  const matchedPlacementOption = campaignConfig?.placementOptions?.find((p) => p.id === placement);
  const pMultiplier =
    effectivePricing.placementMultipliers?.[placement] ?? matchedPlacementOption?.multiplier ?? 1.0;

  // Compute page multiplier (max of individual page multipliers or 'all' multiplier)
  const safeTargetPages: AdTargetPage[] =
    Array.isArray(targetPages) && targetPages.length > 0 ? targetPages : ['all'];
  let pageMultiplier = 1.0;
  if (safeTargetPages.includes('all')) {
    pageMultiplier =
      effectivePricing.pageMultipliers?.['all'] ??
      campaignConfig?.portalPages?.find((p) => p.id === 'all')?.multiplier ??
      1.4;
  } else {
    const multipliers = safeTargetPages.map(
      (p) =>
        effectivePricing.pageMultipliers?.[p] ??
        campaignConfig?.portalPages?.find((pg) => pg.id === p)?.multiplier ??
        1.0
    );
    // Highest multiplier + 10% for each extra page
    const maxM = Math.max(...multipliers, 1.0);
    const extraCount = Math.max(0, safeTargetPages.length - 1);
    pageMultiplier = parseFloat((maxM + extraCount * 0.15).toFixed(2));
  }

  let smsFee = 0;
  if (placement === 'sms-broadcast') {
    smsFee = Math.round(
      Math.max(0, Number(smsRecipientsCount) || 0) * effectivePricing.smsPerContactRatePkr
    );
  }

  const isFreeOverride = Boolean(matchedPlacementOption?.isFreeOverride);
  const rateEditMode = matchedPlacementOption?.rateEditMode;
  const timeframeFixed = matchedPlacementOption?.timeframeFixedRatesPkr;
  const rawTimeframeFixed =
    effectiveUnit === 'hours'
      ? timeframeFixed?.hourly
      : effectiveUnit === 'days'
      ? timeframeFixed?.daily
      : effectiveUnit === 'weeks'
      ? timeframeFixed?.weekly
      : timeframeFixed?.monthly;
  const timeframeManualUnitRate =
    rateEditMode !== 'multiplier' &&
    typeof rawTimeframeFixed === 'number' &&
    Number.isFinite(rawTimeframeFixed) &&
    rawTimeframeFixed > 0
      ? rawTimeframeFixed
      : undefined;
  const fixedPriceOverridePkr =
    rateEditMode !== 'multiplier' &&
    typeof matchedPlacementOption?.fixedPriceOverridePkr === 'number' &&
    matchedPlacementOption.fixedPriceOverridePkr > 0
      ? matchedPlacementOption.fixedPriceOverridePkr
      : undefined;
  const percentageUpliftPercent = Math.min(1000, Math.max(0, Number(matchedPlacementOption?.percentageUpliftPercent) || 0));

  let totalCostPkr: number;
  let resolvedFixedOverride = fixedPriceOverridePkr;
  if (isFreeOverride) {
    totalCostPkr = 0;
  } else if (timeframeManualUnitRate !== undefined) {
    resolvedFixedOverride = Math.round(timeframeManualUnitRate * cleanVal);
    totalCostPkr = resolvedFixedOverride + smsFee;
  } else if (fixedPriceOverridePkr !== undefined) {
    totalCostPkr = Math.round(fixedPriceOverridePkr) + smsFee;
  } else {
    const calculatedSubtotal = Math.round(baseRate * pMultiplier * pageMultiplier * (1 + percentageUpliftPercent / 100));
    totalCostPkr = Math.max(effectivePricing.hourlyRatePkr, calculatedSubtotal + smsFee);
  }

  return {
    baseCost: Math.round(baseRate),
    placementMultiplier: pMultiplier,
    pageMultiplier,
    smsFee,
    totalCostPkr,
    durationHours,
    durationDisplay,
    isFreeOverride,
    fixedPriceOverridePkr: resolvedFixedOverride,
    percentageUpliftPercent
  };
}

export function getPlacementDisplayName(placement: AdPlacement): string {
  switch (placement) {
    case 'top-header':
      return 'Top Header Announcement Banner';
    case 'top-header-mini-bar':
      return 'Your Ad Here Mini Commercial Bar';
    case 'feed-inline':
      return 'Job Listings Feed Inline Card';
    case 'popup-modal':
      return 'Centered Pop-up Lightbox Modal';
    case 'toast-float':
      return 'Floating Toast Alert (Bottom-Right)';
    case 'sidebar':
      return 'Sidebar / Filter Widget Card';
    case 'sms-broadcast':
      return 'Direct SMS Text Message Broadcast';
    case 'promo-discount-banner':
      return 'Promotional Discount Banner';
    case 'dynamic-announcement-card':
      return 'Dynamic Announcement Card';
    default:
      return placement;
  }
}

export function getPageDisplayName(page: AdTargetPage): string {
  switch (page) {
    case 'all':
      return 'All Pages (Entire Site)';
    case 'jobs':
      return 'Jobs & Home Page';
    case 'cv':
      return 'CV Builder Page';
    case 'alerts':
      return 'Job Alerts Page';
    case 'dashboard':
      return 'User Dashboard';
    case 'detail-modal':
      return 'Job Details Popup';
    default:
      return page;
  }
}

export function truncateDisplayWords(
  text: string | undefined | null,
  maxWords?: number,
  enabled: boolean = true
): string {
  const raw = typeof text === 'string' ? text.trim() : '';
  if (!raw || !enabled) return raw;
  const limit = Math.floor(Number(maxWords) || 0);
  if (limit <= 0) return raw;
  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length <= limit) return raw;
  return `${words.slice(0, limit).join(' ')}…`;
}

export function getAllowedPageIdsForPlacement(
  placement: AdPlacement,
  placementOption?: Partial<CampaignPlacementOption> | null
): string[] | undefined {
  if (placement === 'feed-inline') return ['jobs'];
  if (Array.isArray(placementOption?.allowedPageIds) && placementOption.allowedPageIds.length > 0) {
    return placementOption.allowedPageIds;
  }
  const fallback = DEFAULT_PLACEMENT_OPTIONS.find((item) => item.id === placement);
  return fallback?.allowedPageIds;
}

/**
 * Checks whether a specific target portal page is currently enabled and within its scheduled time frame and duration window.
 */
export function isPageScheduledActive(pageConfig: PortalPageConfig, targetDate: Date = new Date()): { isActive: boolean; reason?: string } {
  if (!pageConfig.isEnabled) {
    return { isActive: false, reason: pageConfig.disabledReason || 'Ad placements on this page are currently disabled by the administrator.' };
  }

  if (pageConfig.scheduleMode === 'disabled') {
    return { isActive: false, reason: pageConfig.disabledReason || 'Page disabled for ad campaigns.' };
  }

  if (pageConfig.scheduleMode === 'time_window' && pageConfig.activeTimeStart && pageConfig.activeTimeEnd) {
    const currentHours = targetDate.getHours().toString().padStart(2, '0');
    const currentMins = targetDate.getMinutes().toString().padStart(2, '0');
    const currentTimeStr = `${currentHours}:${currentMins}`;
    
    if (currentTimeStr < pageConfig.activeTimeStart || currentTimeStr > pageConfig.activeTimeEnd) {
      return { 
        isActive: false, 
        reason: `Page ads are active only between ${pageConfig.activeTimeStart} and ${pageConfig.activeTimeEnd} daily.` 
      };
    }
  }

  if (pageConfig.scheduleMode === 'date_range' && pageConfig.activeDateStart && pageConfig.activeDateEnd) {
    const currentDateStr = targetDate.toISOString().slice(0, 10);
    if (currentDateStr < pageConfig.activeDateStart || currentDateStr > pageConfig.activeDateEnd) {
      return { 
        isActive: false, 
        reason: `Page campaign schedule is restricted to the window ${pageConfig.activeDateStart} to ${pageConfig.activeDateEnd}.` 
      };
    }
  }

  return { isActive: true };
}

/**
 * Validates selected target pages against portal configuration rules
 */
export function validateCampaignTargetPages(selectedPages: string[], portalConfigs: PortalPageConfig[]): { 
  valid: boolean; 
  blockedPages: { id: string; name: string; reason: string }[];
} {
  const blockedPages: { id: string; name: string; reason: string }[] = [];

  for (const pId of selectedPages) {
    const cfg = portalConfigs.find(c => c.id === pId);
    if (cfg) {
      const check = isPageScheduledActive(cfg);
      if (!check.isActive) {
        blockedPages.push({ id: cfg.id, name: cfg.name, reason: check.reason || 'Disabled' });
      }
    }
  }

  return {
    valid: blockedPages.length === 0,
    blockedPages
  };
}

export function isAdCurrentlyRunning(ad: Advertisement, nowIso?: string): boolean {
  if (ad.status !== 'active') return false;
  // Preserve legacy admin-created ads with omitted fields, but never display
  // campaigns explicitly awaiting approval or payment.
  if (ad.approvalStatus && ad.approvalStatus !== 'Approved') return false;
  if (ad.paymentStatus && !['Paid', 'Exempt', 'Subscription Credit'].includes(ad.paymentStatus)) return false;

  // Preserve legacy admin ads with no schedule, but enforce whichever
  // boundary is supplied. A malformed explicit date must fail closed.
  if (!ad.scheduledStartAt && !ad.scheduledEndAt) return true;

  const now = nowIso ? new Date(nowIso).getTime() : Date.now();
  if (!Number.isFinite(now)) return false;

  const start = ad.scheduledStartAt
    ? new Date(ad.scheduledStartAt.replace(' ', 'T')).getTime()
    : undefined;
  const end = ad.scheduledEndAt
    ? new Date(ad.scheduledEndAt.replace(' ', 'T')).getTime()
    : undefined;

  if (start !== undefined && !Number.isFinite(start)) return false;
  if (end !== undefined && !Number.isFinite(end)) return false;
  if (start !== undefined && now < start) return false;
  if (end !== undefined && now > end) return false;
  if (start !== undefined && end !== undefined && start > end) return false;

  return true;
}

/**
 * Formats time remaining until an expiration date
 */
export function formatTimeRemaining(endString?: string): string {
  if (!endString) return 'Ongoing';
  const end = new Date(endString.replace(' ', 'T')).getTime();
  const now = Date.now();
  const diffMs = end - now;

  if (diffMs <= 0) return 'Expired';

  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffHours / 24);
  const remainingHours = diffHours % 24;

  if (diffDays > 0) {
    return `${diffDays}d ${remainingHours}h remaining`;
  }
  const diffMinutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  return `${diffHours}h ${diffMinutes}m remaining`;
}

export interface SlotDateRange {
  adId: string;
  title: string;
  placement: AdPlacement;
  advertiserName: string;
  startDate: string; // YYYY-MM-DD or YYYY-MM-DD HH:MM
  endDate: string;
  isCurrent: boolean;
}

/**
 * Returns all booked / occupied date ranges for a given placement
 */
export function getOccupiedSlotRangesForPlacement(
  ads: Advertisement[],
  placement: AdPlacement
): SlotDateRange[] {
  const now = Date.now();
  return ads
    .filter(
      (a) =>
        a.placement === placement &&
        String(a.status || '').toLowerCase() === 'active' &&
        String(a.approvalStatus || '').toLowerCase() !== 'rejected' &&
        String(a.paymentStatus || '').toLowerCase() !== 'refunded' &&
        a.scheduledStartAt &&
        a.scheduledEndAt
    )
    .map((a) => {
      const endMs = new Date(a.scheduledEndAt!.replace(' ', 'T')).getTime();
      const startMs = new Date(a.scheduledStartAt!.replace(' ', 'T')).getTime();
      return {
        adId: a.id,
        title: a.title,
        placement: a.placement,
        advertiserName: a.submittedByUserName || 'Portal Advertiser',
        startDate: a.scheduledStartAt!,
        endDate: a.scheduledEndAt!,
        isCurrent: now >= startMs && now <= endMs
      };
    })
    .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());
}

/**
 * Checks if a requested date range is free or occupied for a placement
 */
export function checkSlotDateAvailability(
  ads: Advertisement[],
  placement: AdPlacement,
  reqStartStr: string,
  reqEndStr: string,
  excludeAdId?: string,
  maxConcurrent: number = 2
): {
  isAvailable: boolean;
  conflictingAds: SlotDateRange[];
  nextAvailableDate?: string;
  message: string;
} {
  const reqStart = new Date(reqStartStr.replace(' ', 'T')).getTime();
  const reqEnd = new Date(reqEndStr.replace(' ', 'T')).getTime();

  if (isNaN(reqStart) || isNaN(reqEnd) || reqStart >= reqEnd) {
    return {
      isAvailable: true,
      conflictingAds: [],
      message: 'Valid date window selected.'
    };
  }

  const occupied = getOccupiedSlotRangesForPlacement(ads, placement).filter(
    (s) => s.adId !== excludeAdId
  );

  const conflicts: SlotDateRange[] = [];

  for (const slot of occupied) {
    const slotStart = new Date(slot.startDate.replace(' ', 'T')).getTime();
    const slotEnd = new Date(slot.endDate.replace(' ', 'T')).getTime();

    // Check overlap
    if (reqStart < slotEnd && reqEnd > slotStart) {
      conflicts.push(slot);
    }
  }

  if (conflicts.length >= maxConcurrent) {
    // Find when the earliest conflict ends
    const latestEndMs = Math.max(...conflicts.map(c => new Date(c.endDate.replace(' ', 'T')).getTime()));
    const nextDate = new Date(latestEndMs + 60000).toISOString().slice(0, 10);
    return {
      isAvailable: false,
      conflictingAds: conflicts,
      nextAvailableDate: nextDate,
      message: `Slot is fully booked from ${conflicts[0].startDate.slice(0, 10)} to ${conflicts[0].endDate.slice(0, 10)}. Next open slot is available from ${nextDate}.`
    };
  }

  return {
    isAvailable: true,
    conflictingAds: conflicts,
    message: 'Slot is open and ready for immediate campaign booking!'
  };
}

/**
 * Calculates next available open date for any placement
 */
export function getNextAvailableDateForPlacement(ads: Advertisement[], placement: AdPlacement): string {
  const occupied = getOccupiedSlotRangesForPlacement(ads, placement);
  if (occupied.length === 0) {
    return new Date().toISOString().slice(0, 10);
  }
  const maxEndMs = Math.max(...occupied.map(s => new Date(s.endDate.replace(' ', 'T')).getTime()));
  if (maxEndMs <= Date.now()) {
    return new Date().toISOString().slice(0, 10);
  }
  return new Date(maxEndMs + 86400000).toISOString().slice(0, 10);
}
