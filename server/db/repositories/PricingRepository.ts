import { Database } from '../database';
import { DEFAULT_AUTO_JOB_BROADCAST_SETTINGS, normalizeAutoJobBroadcastSettings } from '../../services/autoJobBroadcastService';
import {
  AdPlacement,
  AdDurationUnit,
  AdTargetPage,
  AdType,
  AdPricingConfig,
  CampaignCustomizationConfig,
  DEFAULT_AD_PRICING_CONFIG,
  DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG,
  DEFAULT_AD_OPPORTUNITY_DISPLAY_CONFIG,
  DEFAULT_PLACEMENT_IMAGE_LAYOUTS,
  PlacementImageLayoutKey,
  calculateCampaignCost,
  resolveCampaignDuration,
  getPlacementDisplayName
} from '../../../src/types/ad';
import {
  DEFAULT_CATEGORY_POSTING_FEES,
  DEFAULT_LANDING_PAGE_CONFIG,
  createDefaultLandingDesignSystem,
  normalizeLandingDesignSystem,
  normalizeLandingBottomShowcase,
  normalizeFooterAlertsCard
} from '../../../src/types/landing';
import {
  DEFAULT_JOB_POSTING_PRICING_CONFIG,
  DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG,
  DEFAULT_TIER_EXPIRY_REMINDER,
  DEFAULT_JOB_TIER_REMINDER_SETTINGS
} from '../../../src/types/job';
import { getMongoDb, isMongoConfigured, withMongoTimeout } from '../mongodb';
import { normalizeSubscriptionFeatureCatalog, resolveEffectiveFeatureConfig, SUBSCRIPTION_FEATURES } from '../../services/subscriptionEntitlements';

const ALLOWED_REMINDER_PERCENTAGES = [10, 20, 30, 50, 70, 75, 80, 90];
function normalizeReminderPercentages(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map(Number).filter((item: number) =>
    Number.isInteger(item) && ALLOWED_REMINDER_PERCENTAGES.includes(item)
  ))).sort((a, b) => b - a).slice(0, 6);
}

export interface JobPriceCalculationRequest {
  jobPlan?: 'Standard' | 'Urgent' | 'Featured' | 'Top' | 'Future' | 'VIP Bundle' | string;
  priorityTier?: 'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle' | string;
  featured?: boolean;
  urgent?: boolean;
  pinnedTop?: boolean;
  futureJob?: boolean;
  vipBundle?: boolean;
  government?: boolean;
  newspaper?: boolean;
  jobCategory?: string;
  categoryId?: string;
  userEmail?: string;
  userId?: string;
  durationDays?: number;
  highlightColor?: boolean;
  whatsappBlast?: boolean;
  socialShare?: boolean;
  discountCode?: string;
}

export interface AdPriceCalculationRequest {
  placement?: AdPlacement | 'Banner' | 'Top Banner' | 'Popup' | 'Feed Ad' | 'Featured Employer' | string;
  type?: AdType | string;
  durationUnit?: AdDurationUnit;
  durationValue?: number;
  durationPresetId?: string;
  selectedDurationId?: string;
  durationDays?: number;
  targetPages?: AdTargetPage[] | string[];
  smsRecipientsCount?: number;
  targetedRegion?: string;
  impressionsCap?: number;
}

function validateNonNegativeNumber(val: any, fieldName: string, max?: number): number {
  if (val === undefined || val === null) return 0;
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`Invalid value for "${fieldName}": must be a finite number >= 0 (received ${val})`);
  }
  if (max !== undefined && num > max) {
    throw new Error(`Invalid value for "${fieldName}": exceeds maximum allowed ${max} (received ${val})`);
  }
  return num;
}

function sanitizeSlotLimit(tierCfg: any, defaultMax: number): { enabled: boolean; maxSlots: number; rotateOrder: 'latest' | 'sequential' | 'shuffle' } {
  let max = tierCfg?.maxSlots;
  if (typeof max !== 'number' || !Number.isFinite(max) || max < 0) {
    max = Math.max(0, Math.min(100, Math.floor(Number(max) || defaultMax)));
  } else {
    max = Math.min(100, Math.max(0, Math.floor(max)));
  }
  const rawOrder = String(tierCfg?.rotateOrder || 'sequential');
  const rotateOrder: 'latest' | 'sequential' | 'shuffle' =
    rawOrder === 'latest' || rawOrder === 'shuffle' || rawOrder === 'sequential'
      ? rawOrder
      : 'sequential';
  return {
    enabled: tierCfg?.enabled !== false,
    maxSlots: max,
    rotateOrder
  };
}

function normalizeExemptEmailsList(list: any): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const norm = item.trim().toLowerCase();
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    cleaned.push(norm);
  }
  return cleaned;
}

function sanitizeCategoryList(list: any[]): any[] {
  const seen = new Set<string>();
  const cleaned: any[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const categoryId = String(item.categoryId || '').trim();
    if (!categoryId || seen.has(categoryId)) continue;
    seen.add(categoryId);
    cleaned.push({
      categoryId,
      categoryName: typeof item.categoryName === 'string' ? item.categoryName : categoryId,
      feePkr: Math.max(0, Number(item.feePkr ?? 0) || 0),
      isFree: Boolean(item.isFree),
      discountPercent: Math.min(100, Math.max(0, Number(item.discountPercent ?? 0) || 0))
    });
  }
  return cleaned;
}

function buildAuthoritativeDefaults(): any {
  return {
    currency: 'PKR',
    paidServiceDiscounts: {
      enabled: false,
      bulkPercent: 0,
      services: {
        jobPosting: { enabled: false, percent: 0 },
        advertisement: { enabled: false, percent: 0 },
        subscriptions: { enabled: false, percent: 0 },
        cvBuilder: { enabled: false, percent: 0 },
        earlyAccess: { enabled: false, percent: 0 },
        addons: { enabled: false, percent: 0 }
      }
    },
    jobPosting: {
      ...DEFAULT_JOB_POSTING_PRICING_CONFIG,
      homepagePrioritySlotConfig: {
        ...DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG,
        vip: { ...DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG.vip },
        pinned: { ...DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG.pinned },
        featured: { ...DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG.featured },
        urgent: { ...DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG.urgent },
        future: { ...(DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG.future || { enabled: true, maxSlots: 4 }) }
      },
      categoryPostingFees: DEFAULT_CATEGORY_POSTING_FEES.map((c) => ({ ...c })),
      exemptUserEmails: [],
      isFreeAllPostings: false,
      globalDiscount: 0,
      extraWeekRate: 500
    },
    landingPageConfig: {
      ...DEFAULT_LANDING_PAGE_CONFIG,
      hero: { ...DEFAULT_LANDING_PAGE_CONFIG.hero },
      sections: DEFAULT_LANDING_PAGE_CONFIG.sections.map((s) => ({ ...s })),
      customCards: DEFAULT_LANDING_PAGE_CONFIG.customCards.map((c) => ({ ...c })),
      categoryPostingFees: DEFAULT_CATEGORY_POSTING_FEES.map((c) => ({ ...c })),
      exemptUserIds: [],
      exemptUserEmails: [],
      jobCardDesign: {
        ...DEFAULT_LANDING_PAGE_CONFIG.jobCardDesign,
        theme: { ...DEFAULT_LANDING_PAGE_CONFIG.jobCardDesign.theme },
        visibility: { ...DEFAULT_LANDING_PAGE_CONFIG.jobCardDesign.visibility },
        labels: { ...DEFAULT_LANDING_PAGE_CONFIG.jobCardDesign.labels },
        limits: { ...DEFAULT_LANDING_PAGE_CONFIG.jobCardDesign.limits }
      }
    },
    landingPageDesignSystem: createDefaultLandingDesignSystem(DEFAULT_LANDING_PAGE_CONFIG),
    advertisements: {
      bannerPerDayPkr: 1500,
      topBannerPerDayPkr: 3000,
      popupPerDayPkr: 4500,
      feedAdPerDayPkr: 2000,
      featuredEmployerPerMonthPkr: 25000,
      allowDiscounts: true,
      defaultDiscountPercent: 10,
      minCampaignDurationDays: 3,
      maxCampaignDurationDays: 90
    },
    subscriptions: {
      freeTierPrice: 0,
      proMonthlyPkr: 1200,
      vipMonthlyPkr: 3000,
      govtAlertsWeeklyPkr: 400
    },
    subscriptionPackages: [],
    subscriptionFeatureCatalog: SUBSCRIPTION_FEATURES.map((feature) => ({ id: feature.id, label: feature.label, enabled: false, pricePkr: 0, durationDays: 30, includedSlots: 0, slotDurationDays: 30, ...(feature.id === 'campaign_credits' ? { campaignCredits: [] } : {}) })),
    subscriptionBundleDiscountPercent: 0,
    smsJobBroadcastSettings: { ...DEFAULT_AUTO_JOB_BROADCAST_SETTINGS },
    subscriptionReminderSettings: {
      enabled: false,
      daysBefore: 3,
      inAppEnabled: true,
      inAppDaysBefore: 3,
      emailEnabled: false,
      emailDaysBefore: 3,
      whatsappEnabled: false,
      whatsappDaysBefore: 3,
      smsEnabled: false,
      smsDaysBefore: 3,
      emailPercentRemaining: [],
      whatsappPercentRemaining: [],
      smsPercentRemaining: [],
      providers: { Email: 'system', WhatsApp: 'qr-gateway', SMS: 'system' }
    },
    earlyAccess: {
      enabled: false,
      sourceTypes: ['scraped', 'user_posted', 'admin_created'],
      includePaidJobs: true,
      durationHours: 24,
      showOnLanding: true,
      displayPosition: 'above_filters',
      showJobCount: true,
      showCountdown: true,
      maxJobs: 10,
      heading: 'Premium Early Access',
      description: 'Explore selected jobs before they become available to other members.',
      displayFields: ['title', 'company', 'department', 'city', 'deadlineDate'],
      showSource: true,
      jobOverrides: [],
      reminderSettings: {
        enabled: false,
        notifyOnNewEarlyAccess: false,
        notifyBeforePublicRelease: false,
        hoursBeforeRelease: 2,
        inAppEnabled: true,
        emailEnabled: false,
        whatsappEnabled: false,
        smsEnabled: false,
        customSubject: '',
        customMessage: ''
      }
    },
    cvBuilder: {
      standardPdfExportPkr: 0, pdfExportEnabled: true, pdfExportPkr: 0,
      atsTextExportEnabled: true, atsTextExportPkr: 0,
      premiumAiOptimizerPkr: 500, unlimitedTemplatesPkr: 1000,
      freeDesignLimit: 2, freeCvLimit: 1, premiumCvLimit: 10, watermarkEnabled: true, watermarkFreeOnly: true,
      watermarkText: 'Hybrid Job Portal', watermarkOpacity: 0.16,
      atsCompatibilityEnabled: true, aiWritingAssistantEnabled: false,
      templates: [
        { id: 'modern', name: 'Modern Clean', enabled: true, free: true, pricePkr: 0 },
        { id: 'executive', name: 'Executive Dark Sidebar', enabled: true, free: false, pricePkr: 300 },
        { id: 'tech', name: 'Tech Minimalist', enabled: true, free: false, pricePkr: 300 },
        { id: 'classic', name: 'Classic Corporate', enabled: true, free: false, pricePkr: 200 },
        { id: 'ats', name: 'ATS Plain Text', enabled: true, free: true, pricePkr: 0 }
      ]
    },
    addons: {
      highlightColor: 1000,
      whatsappBlast: 3000,
      socialShare: 2000,
      extraWeekRate: 500
    },
    adPricingConfig: {
      ...DEFAULT_AD_PRICING_CONFIG,
      placementMultipliers: { ...DEFAULT_AD_PRICING_CONFIG.placementMultipliers },
      pageMultipliers: { ...DEFAULT_AD_PRICING_CONFIG.pageMultipliers }
    },
    campaignCustomizationConfig: {
      ...DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG,
      portalPages: [...DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG.portalPages],
      durationPresets: [...DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG.durationPresets],
      placementOptions: [...DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG.placementOptions]
    }
  };
}

function deepMergePricing(base: any, incoming: any): any {
  const src = incoming && typeof incoming === 'object' ? incoming : {};
  const syncedCategories = Array.isArray(src.jobPosting?.categoryPostingFees)
    ? sanitizeCategoryList(src.jobPosting.categoryPostingFees)
    : Array.isArray(src.landingPageConfig?.categoryPostingFees)
    ? sanitizeCategoryList(src.landingPageConfig.categoryPostingFees)
    : Array.isArray(base.jobPosting?.categoryPostingFees)
    ? sanitizeCategoryList(base.jobPosting.categoryPostingFees)
    : DEFAULT_CATEGORY_POSTING_FEES.map((c) => ({ ...c }));

  const syncedExemptEmails = Array.isArray(src.jobPosting?.exemptUserEmails)
    ? normalizeExemptEmailsList(src.jobPosting.exemptUserEmails)
    : Array.isArray(src.landingPageConfig?.exemptUserEmails)
    ? normalizeExemptEmailsList(src.landingPageConfig.exemptUserEmails)
    : normalizeExemptEmailsList(base.jobPosting?.exemptUserEmails || base.landingPageConfig?.exemptUserEmails);

  const srcSlot = src.jobPosting?.homepagePrioritySlotConfig || {};
  const baseSlot = base.jobPosting?.homepagePrioritySlotConfig || DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG;
  const baseCvBuilder = base.cvBuilder || {};
  const srcCvBuilder = src.cvBuilder && typeof src.cvBuilder === 'object' ? src.cvBuilder : {};
  const defaultCvTemplates = [
    { id: 'modern', name: 'Modern Clean', enabled: true, free: true, pricePkr: 0 },
    { id: 'executive', name: 'Executive Dark Sidebar', enabled: true, free: false, pricePkr: 300 },
    { id: 'tech', name: 'Tech Minimalist', enabled: true, free: false, pricePkr: 300 },
    { id: 'classic', name: 'Classic Corporate', enabled: true, free: false, pricePkr: 200 },
    { id: 'ats', name: 'ATS Plain Text', enabled: true, free: true, pricePkr: 0 }
  ];
  const templateDefaults = Array.isArray(baseCvBuilder.templates) && baseCvBuilder.templates.length
    ? baseCvBuilder.templates
    : defaultCvTemplates;
  const requestedTemplates = Array.isArray(srcCvBuilder.templates) ? srcCvBuilder.templates : templateDefaults;
  const allowedCvTemplateIds = new Set(['modern', 'executive', 'tech', 'classic', 'ats']);
  const cvTemplates = templateDefaults
    .filter((entry: any) => entry && allowedCvTemplateIds.has(String(entry.id)))
    .map((fallback: any) => {
      const item = requestedTemplates.find((entry: any) => entry && String(entry.id) === String(fallback.id)) || fallback;
      const price = Number(item.pricePkr ?? fallback.pricePkr ?? 0);
      return {
        id: String(fallback.id),
        name: String(item.name || fallback.name || fallback.id).trim().slice(0, 80) || String(fallback.id),
        enabled: item.enabled === undefined ? fallback.enabled !== false : item.enabled === true,
        free: item.free === undefined ? fallback.free === true : item.free === true,
        pricePkr: Number.isFinite(price) ? Math.min(10000000, Math.max(0, price)) : 0,
        pdfExportEnabled: item.pdfExportEnabled !== false,
        atsExportEnabled: item.atsExportEnabled !== false,
        exportWatermarkMode: ['inherit', 'always', 'never'].includes(String(item.exportWatermarkMode))
          ? String(item.exportWatermarkMode)
          : 'inherit',
        watermarkText: typeof item.watermarkText === 'string' ? item.watermarkText.trim().slice(0, 80) : '',
        watermarkOpacity: Number.isFinite(Number(item.watermarkOpacity))
          ? Math.min(0.35, Math.max(0.05, Number(item.watermarkOpacity)))
          : Number(baseCvBuilder.watermarkOpacity ?? 0.16),
        editMode: ['disabled', 'limited', 'unlimited'].includes(String(item.editMode)) ? String(item.editMode) : 'unlimited',
        cvCreateLimit: Number.isInteger(Number(item.cvCreateLimit)) ? Math.min(1000, Math.max(0, Number(item.cvCreateLimit))) : 0,
        editLimit: Number.isInteger(Number(item.editLimit)) ? Math.min(1000, Math.max(0, Number(item.editLimit))) : 0,
        pdfExportLimit: Number.isInteger(Number(item.pdfExportLimit)) ? Math.min(1000, Math.max(0, Number(item.pdfExportLimit))) : 0,
        atsExportLimit: Number.isInteger(Number(item.atsExportLimit)) ? Math.min(1000, Math.max(0, Number(item.atsExportLimit))) : 0,
        shareEnabled: item.shareEnabled === true,
        shareLimit: Number.isInteger(Number(item.shareLimit)) ? Math.min(1000, Math.max(0, Number(item.shareLimit))) : 0
      };
    });
  const cvPackages = Array.isArray(srcCvBuilder.packages) ? srcCvBuilder.packages.slice(0, 30).map((pkg: any, index: number) => ({
    id: String(pkg?.id || `cv-package-${index + 1}`).slice(0, 80),
    name: String(pkg?.name || 'CV Package').trim().slice(0, 80),
    enabled: pkg?.enabled !== false,
    pricePkr: Number.isFinite(Number(pkg?.pricePkr)) ? Math.min(10000000, Math.max(0, Number(pkg.pricePkr))) : 0,
    durationDays: Number.isInteger(Number(pkg?.durationDays)) ? Math.min(3650, Math.max(1, Number(pkg.durationDays))) : 30,
    cvCreateLimit: Number.isInteger(Number(pkg?.cvCreateLimit)) ? Math.min(100, Math.max(0, Number(pkg.cvCreateLimit))) : 1,
    editLimit: Number.isInteger(Number(pkg?.editLimit)) ? Math.min(1000, Math.max(0, Number(pkg.editLimit))) : 0,
    pdfExportLimit: Number.isInteger(Number(pkg?.pdfExportLimit)) ? Math.min(1000, Math.max(0, Number(pkg.pdfExportLimit))) : 0,
    atsExportLimit: Number.isInteger(Number(pkg?.atsExportLimit)) ? Math.min(1000, Math.max(0, Number(pkg.atsExportLimit))) : 0,
    shareLimit: Number.isInteger(Number(pkg?.shareLimit)) ? Math.min(1000, Math.max(0, Number(pkg.shareLimit))) : 0,
    noWatermark: pkg?.noWatermark === true,
    premiumDesignIds: Array.isArray(pkg?.premiumDesignIds) ? Array.from(new Set(pkg.premiumDesignIds.filter((id: any) => typeof id === 'string').map((id: string) => id.trim()).filter((id: string) => /^[a-zA-Z0-9_-]{1,80}$/.test(id)))).slice(0, 30) : []
  })) : (Array.isArray(baseCvBuilder.packages) ? baseCvBuilder.packages : []);
  const cvBuilder = {
    ...baseCvBuilder,
    ...srcCvBuilder,
    freeCvLimit: Number.isFinite(Number(srcCvBuilder.freeCvLimit)) ? Math.min(10, Math.max(0, Math.floor(Number(srcCvBuilder.freeCvLimit)))) : Math.min(10, Math.max(0, Math.floor(Number(baseCvBuilder.freeCvLimit ?? 1)))),
    premiumCvLimit: Number.isFinite(Number(srcCvBuilder.premiumCvLimit)) ? Math.min(10, Math.max(1, Math.floor(Number(srcCvBuilder.premiumCvLimit)))) : Math.min(10, Math.max(1, Math.floor(Number(baseCvBuilder.premiumCvLimit ?? 10)))),
    freeDesignLimit: Number.isFinite(Number(srcCvBuilder.freeDesignLimit))
      ? Math.min(5, Math.max(0, Math.floor(Number(srcCvBuilder.freeDesignLimit))))
      : Math.min(5, Math.max(0, Math.floor(Number(baseCvBuilder.freeDesignLimit ?? 2)))),
    pdfExportEnabled: srcCvBuilder.pdfExportEnabled === undefined ? baseCvBuilder.pdfExportEnabled !== false : srcCvBuilder.pdfExportEnabled === true,
    pdfExportPkr: Math.min(10000000, Math.max(0, Number(srcCvBuilder.pdfExportPkr ?? srcCvBuilder.standardPdfExportPkr ?? baseCvBuilder.pdfExportPkr ?? 0) || 0)),
    atsTextExportEnabled: srcCvBuilder.atsTextExportEnabled === undefined ? baseCvBuilder.atsTextExportEnabled !== false : srcCvBuilder.atsTextExportEnabled === true,
    atsTextExportPkr: Math.min(10000000, Math.max(0, Number(srcCvBuilder.atsTextExportPkr ?? baseCvBuilder.atsTextExportPkr ?? 0) || 0)),
    atsCompatibilityEnabled: srcCvBuilder.atsCompatibilityEnabled === undefined ? baseCvBuilder.atsCompatibilityEnabled !== false : srcCvBuilder.atsCompatibilityEnabled === true,
    aiWritingAssistantEnabled: srcCvBuilder.aiWritingAssistantEnabled === true,
    watermarkEnabled: srcCvBuilder.watermarkEnabled === undefined ? baseCvBuilder.watermarkEnabled !== false : srcCvBuilder.watermarkEnabled === true,
    watermarkFreeOnly: srcCvBuilder.watermarkFreeOnly === undefined ? baseCvBuilder.watermarkFreeOnly !== false : srcCvBuilder.watermarkFreeOnly === true,
    watermarkText: typeof srcCvBuilder.watermarkText === 'string'
      ? srcCvBuilder.watermarkText.trim().slice(0, 80)
      : String(baseCvBuilder.watermarkText || 'Hybrid Job Portal').slice(0, 80),
    watermarkOpacity: Number.isFinite(Number(srcCvBuilder.watermarkOpacity))
      ? Math.min(0.35, Math.max(0.05, Number(srcCvBuilder.watermarkOpacity)))
      : Math.min(0.35, Math.max(0.05, Number(baseCvBuilder.watermarkOpacity ?? 0.16))),
    packages: cvPackages,
    templates: cvTemplates.length ? cvTemplates : templateDefaults
  };

  const srcLanding = src.landingPageConfig || {};
  const baseLanding = base.landingPageConfig || DEFAULT_LANDING_PAGE_CONFIG;

  return {
    ...base,
    ...src,
    currency: src.currency || base.currency || 'PKR',
    jobPosting: {
      ...(base.jobPosting || {}),
      ...(src.jobPosting || {}),
      standardFeePkr: src.jobPosting?.standardFeePkr ?? base.jobPosting?.standardFeePkr ?? 1000,
      urgentFeePkr: src.jobPosting?.urgentFeePkr ?? base.jobPosting?.urgentFeePkr ?? 500,
      featuredFeePkr: src.jobPosting?.featuredFeePkr ?? base.jobPosting?.featuredFeePkr ?? 1000,
      featuredTopFeePkr: src.jobPosting?.featuredTopFeePkr ?? base.jobPosting?.featuredTopFeePkr ?? 1500,
      futureJobFeePkr: src.jobPosting?.futureJobFeePkr ?? base.jobPosting?.futureJobFeePkr ?? 800,
      vipBundleFeePkr: src.jobPosting?.vipBundleFeePkr ?? base.jobPosting?.vipBundleFeePkr ?? 2500,
      enableFeatured:
        src.jobPosting?.enableFeatured !== undefined
          ? Boolean(src.jobPosting.enableFeatured)
          : base.jobPosting?.enableFeatured !== false,
      featuredDurationDays:
        src.jobPosting?.featuredDurationDays ?? base.jobPosting?.featuredDurationDays ?? 30,
      isFreeAllPostings:
        src.jobPosting?.isFreeAllPostings !== undefined
          ? Boolean(src.jobPosting.isFreeAllPostings)
          : Boolean(base.jobPosting?.isFreeAllPostings),
      globalDiscount:
        src.jobPosting?.globalDiscount !== undefined
          ? Math.min(100, Math.max(0, Number(src.jobPosting.globalDiscount) || 0))
          : Number(base.jobPosting?.globalDiscount ?? 0),
      extraWeekRate: src.jobPosting?.extraWeekRate ?? base.jobPosting?.extraWeekRate ?? 500,
      categoryPostingFees: syncedCategories,
      exemptUserEmails: syncedExemptEmails,
      homepagePrioritySlotConfig: {
        ...baseSlot,
        ...srcSlot,
        enabled: srcSlot.enabled !== undefined ? srcSlot.enabled !== false : baseSlot.enabled !== false,
        vip: sanitizeSlotLimit({ ...(baseSlot.vip || { enabled: true, maxSlots: 2, rotateOrder: 'sequential' }), ...(srcSlot.vip || {}) }, 2),
        pinned: sanitizeSlotLimit({ ...(baseSlot.pinned || { enabled: true, maxSlots: 2, rotateOrder: 'sequential' }), ...(srcSlot.pinned || {}) }, 2),
        featured: sanitizeSlotLimit({ ...(baseSlot.featured || { enabled: true, maxSlots: 4, rotateOrder: 'sequential' }), ...(srcSlot.featured || {}) }, 4),
        urgent: sanitizeSlotLimit({ ...(baseSlot.urgent || { enabled: true, maxSlots: 4, rotateOrder: 'sequential' }), ...(srcSlot.urgent || {}) }, 4),
        future: sanitizeSlotLimit({ ...(baseSlot.future || { enabled: true, maxSlots: 4, rotateOrder: 'sequential' }), ...(srcSlot.future || {}) }, 4)
      },
      tierReminderSettings: (['vip', 'pinned', 'featured', 'urgent', 'future'] as const).reduce((acc: any, tierKey) => {
        const baseTier = base.jobPosting?.tierReminderSettings?.[tierKey] || DEFAULT_JOB_TIER_REMINDER_SETTINGS[tierKey] || DEFAULT_TIER_EXPIRY_REMINDER;
        const srcTier = src.jobPosting?.tierReminderSettings?.[tierKey] || {};
        acc[tierKey] = {
          ...DEFAULT_TIER_EXPIRY_REMINDER,
          ...baseTier,
          ...srcTier,
          enabled: srcTier.enabled !== undefined ? srcTier.enabled === true : baseTier.enabled === true,
          daysBefore: Number.isInteger(Number(srcTier.daysBefore))
            ? Math.min(30, Math.max(1, Number(srcTier.daysBefore)))
            : (Number.isInteger(Number(baseTier.daysBefore)) ? Math.min(30, Math.max(1, Number(baseTier.daysBefore))) : 3),
          inAppEnabled: srcTier.inAppEnabled !== undefined ? srcTier.inAppEnabled === true : baseTier.inAppEnabled !== false,
          emailEnabled: srcTier.emailEnabled !== undefined ? srcTier.emailEnabled === true : baseTier.emailEnabled === true,
          whatsappEnabled: srcTier.whatsappEnabled !== undefined ? srcTier.whatsappEnabled === true : baseTier.whatsappEnabled === true,
          smsEnabled: srcTier.smsEnabled !== undefined ? srcTier.smsEnabled === true : baseTier.smsEnabled === true
        };
        return acc;
      }, {})
    },
    landingPageDesignSystem: normalizeLandingDesignSystem(
      src.landingPageDesignSystem ?? createDefaultLandingDesignSystem({ ...baseLanding, ...srcLanding }),
      { ...baseLanding, ...srcLanding }
    ),
    landingPageConfig: {
      ...baseLanding,
      ...srcLanding,
      hero: {
        ...(baseLanding.hero || {}),
        ...(srcLanding.hero || {})
      },
      sections: Array.isArray(srcLanding.sections)
        ? srcLanding.sections
        : (baseLanding.sections || []),
      customCards: Array.isArray(srcLanding.customCards)
        ? srcLanding.customCards
        : (baseLanding.customCards || []),
      jobCardDesign: {
        ...(baseLanding.jobCardDesign || {}),
        ...(srcLanding.jobCardDesign || {}),
        theme: {
          ...(baseLanding.jobCardDesign?.theme || {}),
          ...(srcLanding.jobCardDesign?.theme || {})
        },
        visibility: {
          ...(baseLanding.jobCardDesign?.visibility || {}),
          ...(srcLanding.jobCardDesign?.visibility || {})
        },
        labels: {
          ...(baseLanding.jobCardDesign?.labels || {}),
          ...(srcLanding.jobCardDesign?.labels || {})
        },
        limits: {
          ...(baseLanding.jobCardDesign?.limits || {}),
          ...(srcLanding.jobCardDesign?.limits || {})
        }
      },
      categoryPostingFees: syncedCategories,
      exemptUserEmails: syncedExemptEmails,
      bottomShowcase: normalizeLandingBottomShowcase(
        srcLanding.bottomShowcase ?? baseLanding.bottomShowcase ?? DEFAULT_LANDING_PAGE_CONFIG.bottomShowcase
      ),
      footerAlertsCard: normalizeFooterAlertsCard(
        srcLanding.footerAlertsCard ?? baseLanding.footerAlertsCard ?? DEFAULT_LANDING_PAGE_CONFIG.footerAlertsCard
      )
    },
    subscriptionFeatureCatalog: normalizeSubscriptionFeatureCatalog(
      SUBSCRIPTION_FEATURES.map((feature: any) => {
        const baseFeature = (Array.isArray(base.subscriptionFeatureCatalog) ? base.subscriptionFeatureCatalog : []).find((item: any) => item?.id === feature.id) || {};
        const savedFeature = (Array.isArray(src.subscriptionFeatureCatalog) ? src.subscriptionFeatureCatalog : []).find((item: any) => item?.id === feature.id) || {};
        return { ...baseFeature, ...savedFeature, id: feature.id, label: savedFeature.label || baseFeature.label || feature.label };
      })
    ),
    subscriptionPackages: Array.isArray(src.subscriptionPackages)
      ? src.subscriptionPackages.map((pkg: any) => ({
          ...pkg,
          discountMode: pkg?.discountMode === 'target_price' ? 'target_price' : 'percent',
          bundleDiscountPercent: pkg?.bundleDiscountPercent !== undefined && Number.isFinite(Number(pkg.bundleDiscountPercent))
            ? Math.min(100, Math.max(0, Number(pkg.bundleDiscountPercent)))
            : undefined,
          targetPriceOverridePkr: pkg?.targetPriceOverridePkr !== undefined && pkg?.targetPriceOverridePkr !== null && pkg?.targetPriceOverridePkr !== '' && Number.isSafeInteger(Number(pkg.targetPriceOverridePkr)) && Number(pkg.targetPriceOverridePkr) >= 0
            ? Number(pkg.targetPriceOverridePkr)
            : undefined,
          featureOverrides: pkg?.featureOverrides && typeof pkg.featureOverrides === 'object' && !Array.isArray(pkg.featureOverrides)
            ? pkg.featureOverrides
            : undefined,
          cvBenefitsEnabled: pkg?.cvBenefitsEnabled === true,
          cvBenefits: {
            cvCreateLimit: Math.min(10000, Math.max(0, Math.floor(Number(pkg?.cvBenefits?.cvCreateLimit) || 0))),
            editLimit: Math.min(10000, Math.max(0, Math.floor(Number(pkg?.cvBenefits?.editLimit) || 0))),
            pdfExportLimit: Math.min(10000, Math.max(0, Math.floor(Number(pkg?.cvBenefits?.pdfExportLimit) || 0))),
            atsExportLimit: Math.min(10000, Math.max(0, Math.floor(Number(pkg?.cvBenefits?.atsExportLimit) || 0))),
            shareLimit: Math.min(10000, Math.max(0, Math.floor(Number(pkg?.cvBenefits?.shareLimit) || 0))),
            noWatermark: pkg?.cvBenefits?.noWatermark === true,
            premiumDesignIds: Array.isArray(pkg?.cvBenefits?.premiumDesignIds) ? Array.from(new Set(pkg.cvBenefits.premiumDesignIds.filter((id: any) => typeof id === 'string').map((id: string) => id.trim()).filter(Boolean))).slice(0, 30) : []
          }
        }))
      : (base.subscriptionPackages || []),
    earlyAccess: {
      ...(base.earlyAccess || {}),
      ...(src.earlyAccess || {}),
      enabled: src.earlyAccess?.enabled === undefined ? base.earlyAccess?.enabled === true : src.earlyAccess.enabled === true,
      sourceTypes: Array.isArray(src.earlyAccess?.sourceTypes)
        ? Array.from(new Set(src.earlyAccess.sourceTypes.filter((value: any) => ['scraped', 'user_posted', 'admin_created'].includes(value))))
        : (base.earlyAccess?.sourceTypes || ['scraped', 'user_posted', 'admin_created']),
      includePaidJobs: src.earlyAccess?.includePaidJobs === undefined ? base.earlyAccess?.includePaidJobs !== false : src.earlyAccess.includePaidJobs === true,
      durationHours: Number.isInteger(Number(src.earlyAccess?.durationHours))
        ? Math.min(8760, Math.max(1, Number(src.earlyAccess.durationHours)))
        : (base.earlyAccess?.durationHours || 24),
      showOnLanding: src.earlyAccess?.showOnLanding === undefined ? base.earlyAccess?.showOnLanding !== false : src.earlyAccess.showOnLanding === true,
      displayPosition: ['above_filters', 'below_filters', 'below_hero', 'above_promo', 'above_announcements'].includes(src.earlyAccess?.displayPosition)
        ? src.earlyAccess.displayPosition
        : (['above_filters', 'below_filters', 'below_hero', 'above_promo', 'above_announcements'].includes(src.earlyAccess?.displayLocation)
          ? src.earlyAccess.displayLocation
          : (['above_filters', 'below_filters', 'below_hero', 'above_promo', 'above_announcements'].includes(base.earlyAccess?.displayPosition)
            ? base.earlyAccess.displayPosition
            : 'above_filters')),
      showJobCount: src.earlyAccess?.showJobCount === undefined ? base.earlyAccess?.showJobCount !== false : src.earlyAccess.showJobCount === true,
      showCountdown: src.earlyAccess?.showCountdown === undefined ? base.earlyAccess?.showCountdown !== false : src.earlyAccess.showCountdown === true,
      maxJobs: Number.isInteger(Number(src.earlyAccess?.maxJobs)) ? Math.min(100, Math.max(1, Number(src.earlyAccess.maxJobs))) : (base.earlyAccess?.maxJobs || 10),
      heading: typeof src.earlyAccess?.heading === 'string' ? src.earlyAccess.heading.trim().slice(0, 100) : (base.earlyAccess?.heading || 'Premium Early Access'),
      description: typeof src.earlyAccess?.description === 'string' ? src.earlyAccess.description.trim().slice(0, 300) : (base.earlyAccess?.description || ''),
      displayFields: Array.isArray(src.earlyAccess?.displayFields)
        ? Array.from(new Set(src.earlyAccess.displayFields.filter((value: any) => ['title', 'company', 'department', 'city', 'province', 'jobType', 'deadlineDate', 'salary', 'totalVacancies', 'experienceLevel', 'jobCategory'].includes(value))))
        : (base.earlyAccess?.displayFields || ['title', 'company', 'department', 'city', 'deadlineDate']),
      showSource: src.earlyAccess?.showSource === undefined ? base.earlyAccess?.showSource !== false : src.earlyAccess.showSource === true,
      unpaidPreviewFields: Array.isArray(src.earlyAccess?.unpaidPreviewFields)
        ? Array.from(new Set(src.earlyAccess.unpaidPreviewFields.filter((value: any) => ['title', 'company', 'department', 'city', 'province', 'jobType', 'deadlineDate', 'salary', 'totalVacancies', 'experienceLevel', 'jobCategory'].includes(value))))
        : (Array.isArray(base.earlyAccess?.unpaidPreviewFields) ? base.earlyAccess.unpaidPreviewFields : []),
      unpaidShowSource: src.earlyAccess?.unpaidShowSource === undefined
        ? base.earlyAccess?.unpaidShowSource === true
        : src.earlyAccess.unpaidShowSource === true,
      updatedAt: typeof src.earlyAccess?.updatedAt === 'string' ? src.earlyAccess.updatedAt : (typeof src.updatedAt === 'string' ? src.updatedAt : (typeof base.earlyAccess?.updatedAt === 'string' ? base.earlyAccess.updatedAt : (typeof base.updatedAt === 'string' ? base.updatedAt : undefined))),
      jobOverrides: Array.isArray(src.earlyAccess?.jobOverrides)
        ? src.earlyAccess.jobOverrides.slice(0, 1000).filter((item: any) => item && typeof item.jobId === 'string' && item.jobId.trim()).map((item: any) => {
            const jobId = item.jobId.trim().slice(0, 200);
            const baseItem = Array.isArray(base.earlyAccess?.jobOverrides)
              ? base.earlyAccess.jobOverrides.find((b: any) => b && b.jobId === jobId)
              : undefined;
            const enabled = item.enabled !== false;
            const rawActivatedAt = typeof item.activatedAt === 'string' && !Number.isNaN(Date.parse(item.activatedAt))
              ? item.activatedAt
              : (baseItem && typeof baseItem.activatedAt === 'string' && !Number.isNaN(Date.parse(baseItem.activatedAt))
                ? baseItem.activatedAt
                : (typeof src.updatedAt === 'string' ? src.updatedAt : (typeof base.updatedAt === 'string' ? base.updatedAt : undefined)));
            return {
              jobId,
              enabled,
              ...(enabled && rawActivatedAt ? { activatedAt: rawActivatedAt } : {}),
              ...(typeof item.displayTitle === 'string' && item.displayTitle.trim() ? { displayTitle: item.displayTitle.trim().slice(0, 120) } : {})
            };
          })
        : (base.earlyAccess?.jobOverrides || []),
      reminderSettings: {
        ...(base.earlyAccess?.reminderSettings || {}),
        ...(src.earlyAccess?.reminderSettings || {}),
        enabled: src.earlyAccess?.reminderSettings?.enabled !== undefined
          ? src.earlyAccess.reminderSettings.enabled === true
          : base.earlyAccess?.reminderSettings?.enabled === true,
        notifyOnNewEarlyAccess: src.earlyAccess?.reminderSettings?.notifyOnNewEarlyAccess !== undefined
          ? src.earlyAccess.reminderSettings.notifyOnNewEarlyAccess === true
          : base.earlyAccess?.reminderSettings?.notifyOnNewEarlyAccess === true,
        notifyBeforePublicRelease: src.earlyAccess?.reminderSettings?.notifyBeforePublicRelease !== undefined
          ? src.earlyAccess.reminderSettings.notifyBeforePublicRelease === true
          : base.earlyAccess?.reminderSettings?.notifyBeforePublicRelease === true,
        hoursBeforeRelease: Number.isInteger(Number(src.earlyAccess?.reminderSettings?.hoursBeforeRelease))
          ? Math.min(168, Math.max(1, Number(src.earlyAccess.reminderSettings.hoursBeforeRelease)))
          : (Number.isInteger(Number(base.earlyAccess?.reminderSettings?.hoursBeforeRelease))
            ? Math.min(168, Math.max(1, Number(base.earlyAccess.reminderSettings.hoursBeforeRelease)))
            : 2),
        inAppEnabled: src.earlyAccess?.reminderSettings?.inAppEnabled !== undefined
          ? src.earlyAccess.reminderSettings.inAppEnabled === true
          : base.earlyAccess?.reminderSettings?.inAppEnabled !== false,
        emailEnabled: src.earlyAccess?.reminderSettings?.emailEnabled !== undefined
          ? src.earlyAccess.reminderSettings.emailEnabled === true
          : base.earlyAccess?.reminderSettings?.emailEnabled === true,
        whatsappEnabled: src.earlyAccess?.reminderSettings?.whatsappEnabled !== undefined
          ? src.earlyAccess.reminderSettings.whatsappEnabled === true
          : base.earlyAccess?.reminderSettings?.whatsappEnabled === true,
        smsEnabled: src.earlyAccess?.reminderSettings?.smsEnabled !== undefined
          ? src.earlyAccess.reminderSettings.smsEnabled === true
          : base.earlyAccess?.reminderSettings?.smsEnabled === true,
        customSubject: typeof src.earlyAccess?.reminderSettings?.customSubject === 'string'
          ? src.earlyAccess.reminderSettings.customSubject.trim().slice(0, 140)
          : String(base.earlyAccess?.reminderSettings?.customSubject || '').slice(0, 140),
        customMessage: typeof src.earlyAccess?.reminderSettings?.customMessage === 'string'
          ? src.earlyAccess.reminderSettings.customMessage.trim().slice(0, 400)
          : String(base.earlyAccess?.reminderSettings?.customMessage || '').slice(0, 400)
      }
    },
    smsJobBroadcastSettings: normalizeAutoJobBroadcastSettings(src.smsJobBroadcastSettings, base.smsJobBroadcastSettings),
    subscriptionReminderSettings: {
      ...(base.subscriptionReminderSettings || {}),
      ...(src.subscriptionReminderSettings || {}),
      enabled: src.subscriptionReminderSettings?.enabled !== undefined
        ? src.subscriptionReminderSettings.enabled === true
        : base.subscriptionReminderSettings?.enabled === true,
      daysBefore: Number.isInteger(Number(src.subscriptionReminderSettings?.daysBefore))
        ? Math.min(30, Math.max(1, Number(src.subscriptionReminderSettings.daysBefore)))
        : (Number.isInteger(Number(base.subscriptionReminderSettings?.daysBefore))
          ? Math.min(30, Math.max(1, Number(base.subscriptionReminderSettings.daysBefore)))
          : 3),
      inAppEnabled: src.subscriptionReminderSettings?.inAppEnabled !== undefined
        ? src.subscriptionReminderSettings.inAppEnabled === true
        : (base.subscriptionReminderSettings?.inAppEnabled !== undefined ? base.subscriptionReminderSettings.inAppEnabled === true : true),
      inAppDaysBefore: Number.isInteger(Number(src.subscriptionReminderSettings?.inAppDaysBefore))
        ? Math.min(30, Math.max(1, Number(src.subscriptionReminderSettings.inAppDaysBefore)))
        : (Number.isInteger(Number(base.subscriptionReminderSettings?.inAppDaysBefore))
          ? Math.min(30, Math.max(1, Number(base.subscriptionReminderSettings.inAppDaysBefore)))
          : Number(src.subscriptionReminderSettings?.daysBefore ?? base.subscriptionReminderSettings?.daysBefore ?? 3)),
      emailEnabled: src.subscriptionReminderSettings?.emailEnabled !== undefined
        ? src.subscriptionReminderSettings.emailEnabled === true
        : (base.subscriptionReminderSettings?.emailEnabled !== undefined ? base.subscriptionReminderSettings.emailEnabled === true : base.subscriptionReminderSettings?.enabled === true),
      emailDaysBefore: Number.isInteger(Number(src.subscriptionReminderSettings?.emailDaysBefore))
        ? Math.min(30, Math.max(1, Number(src.subscriptionReminderSettings.emailDaysBefore)))
        : (Number.isInteger(Number(base.subscriptionReminderSettings?.emailDaysBefore))
          ? Math.min(30, Math.max(1, Number(base.subscriptionReminderSettings.emailDaysBefore)))
          : Number(src.subscriptionReminderSettings?.daysBefore ?? base.subscriptionReminderSettings?.daysBefore ?? 3)),
      whatsappEnabled: src.subscriptionReminderSettings?.whatsappEnabled !== undefined
        ? src.subscriptionReminderSettings.whatsappEnabled === true
        : base.subscriptionReminderSettings?.whatsappEnabled === true,
      whatsappDaysBefore: Number.isInteger(Number(src.subscriptionReminderSettings?.whatsappDaysBefore))
        ? Math.min(30, Math.max(1, Number(src.subscriptionReminderSettings.whatsappDaysBefore)))
        : (Number.isInteger(Number(base.subscriptionReminderSettings?.whatsappDaysBefore))
          ? Math.min(30, Math.max(1, Number(base.subscriptionReminderSettings.whatsappDaysBefore)))
          : Number(src.subscriptionReminderSettings?.daysBefore ?? base.subscriptionReminderSettings?.daysBefore ?? 3)),
      smsEnabled: src.subscriptionReminderSettings?.smsEnabled !== undefined
        ? src.subscriptionReminderSettings.smsEnabled === true
        : base.subscriptionReminderSettings?.smsEnabled === true,
      smsDaysBefore: Number.isInteger(Number(src.subscriptionReminderSettings?.smsDaysBefore))
        ? Math.min(30, Math.max(1, Number(src.subscriptionReminderSettings.smsDaysBefore)))
        : (Number.isInteger(Number(base.subscriptionReminderSettings?.smsDaysBefore))
          ? Math.min(30, Math.max(1, Number(base.subscriptionReminderSettings.smsDaysBefore)))
          : Number(src.subscriptionReminderSettings?.daysBefore ?? base.subscriptionReminderSettings?.daysBefore ?? 3)),
      emailPercentRemaining: normalizeReminderPercentages(src.subscriptionReminderSettings?.emailPercentRemaining ?? base.subscriptionReminderSettings?.emailPercentRemaining),
      whatsappPercentRemaining: normalizeReminderPercentages(src.subscriptionReminderSettings?.whatsappPercentRemaining ?? base.subscriptionReminderSettings?.whatsappPercentRemaining),
      smsPercentRemaining: normalizeReminderPercentages(src.subscriptionReminderSettings?.smsPercentRemaining ?? base.subscriptionReminderSettings?.smsPercentRemaining),
      providers: {
        Email: ['system', 'resend', 'sendgrid'].includes(String(src.subscriptionReminderSettings?.providers?.Email)) ? String(src.subscriptionReminderSettings.providers.Email) : (base.subscriptionReminderSettings?.providers?.Email || 'system'),
        WhatsApp: ['system', 'qr-gateway', 'twilio', 'meta-cloud'].includes(String(src.subscriptionReminderSettings?.providers?.WhatsApp)) ? String(src.subscriptionReminderSettings.providers.WhatsApp) : (base.subscriptionReminderSettings?.providers?.WhatsApp || 'qr-gateway'),
        SMS: ['system', 'android-sim', 'twilio'].includes(String(src.subscriptionReminderSettings?.providers?.SMS)) ? String(src.subscriptionReminderSettings.providers.SMS) : (base.subscriptionReminderSettings?.providers?.SMS || 'system')
      },
      autoSendUsageSummary: src.subscriptionReminderSettings?.autoSendUsageSummary !== undefined
        ? src.subscriptionReminderSettings.autoSendUsageSummary === true
        : (base.subscriptionReminderSettings?.autoSendUsageSummary !== undefined ? base.subscriptionReminderSettings.autoSendUsageSummary === true : true),
      includeRenewalMessage: src.subscriptionReminderSettings?.includeRenewalMessage !== undefined
        ? src.subscriptionReminderSettings.includeRenewalMessage === true
        : (base.subscriptionReminderSettings?.includeRenewalMessage !== undefined ? base.subscriptionReminderSettings.includeRenewalMessage === true : true),
      includeRenewalLink: src.subscriptionReminderSettings?.includeRenewalLink !== undefined
        ? src.subscriptionReminderSettings.includeRenewalLink === true
        : (base.subscriptionReminderSettings?.includeRenewalLink !== undefined ? base.subscriptionReminderSettings.includeRenewalLink === true : true),
      renewalMessageMode: src.subscriptionReminderSettings?.renewalMessageMode === 'separate' ? 'separate' : 'combined',
      renewalPath: typeof src.subscriptionReminderSettings?.renewalPath === 'string' && src.subscriptionReminderSettings.renewalPath.trim()
        ? src.subscriptionReminderSettings.renewalPath.trim().slice(0, 240)
        : (typeof base.subscriptionReminderSettings?.renewalPath === 'string' ? base.subscriptionReminderSettings.renewalPath : '/dashboard?tab=subscription'),
      templateSubject: typeof src.subscriptionReminderSettings?.templateSubject === 'string'
        ? src.subscriptionReminderSettings.templateSubject.slice(0, 300)
        : String(base.subscriptionReminderSettings?.templateSubject || ''),
      templateBody: typeof src.subscriptionReminderSettings?.templateBody === 'string'
        ? src.subscriptionReminderSettings.templateBody.slice(0, 4000)
        : String(base.subscriptionReminderSettings?.templateBody || ''),
      expiryTemplateSubject: typeof src.subscriptionReminderSettings?.expiryTemplateSubject === 'string'
        ? src.subscriptionReminderSettings.expiryTemplateSubject.slice(0, 300)
        : String(base.subscriptionReminderSettings?.expiryTemplateSubject || ''),
      expiryTemplateBody: typeof src.subscriptionReminderSettings?.expiryTemplateBody === 'string'
        ? src.subscriptionReminderSettings.expiryTemplateBody.slice(0, 4000)
        : String(base.subscriptionReminderSettings?.expiryTemplateBody || ''),
      usageTemplateSubject: typeof src.subscriptionReminderSettings?.usageTemplateSubject === 'string'
        ? src.subscriptionReminderSettings.usageTemplateSubject.slice(0, 300)
        : String(base.subscriptionReminderSettings?.usageTemplateSubject || ''),
      usageTemplateBody: typeof src.subscriptionReminderSettings?.usageTemplateBody === 'string'
        ? src.subscriptionReminderSettings.usageTemplateBody.slice(0, 4000)
        : String(base.subscriptionReminderSettings?.usageTemplateBody || ''),
      renewalTemplateSubject: typeof src.subscriptionReminderSettings?.renewalTemplateSubject === 'string'
        ? src.subscriptionReminderSettings.renewalTemplateSubject.slice(0, 300)
        : String(base.subscriptionReminderSettings?.renewalTemplateSubject || ''),
      renewalTemplateBody: typeof src.subscriptionReminderSettings?.renewalTemplateBody === 'string'
        ? src.subscriptionReminderSettings.renewalTemplateBody.slice(0, 4000)
        : String(base.subscriptionReminderSettings?.renewalTemplateBody || '')
    },
    adPricingConfig: {
      ...(base.adPricingConfig || {}),
      ...(src.adPricingConfig || {}),
      placementMultipliers: {
        ...(base.adPricingConfig?.placementMultipliers || {}),
        ...(src.adPricingConfig?.placementMultipliers || {})
      },
      pageMultipliers: {
        ...(base.adPricingConfig?.pageMultipliers || {}),
        ...(src.adPricingConfig?.pageMultipliers || {})
      }
    },
    campaignCustomizationConfig: {
      ...(base.campaignCustomizationConfig || {}),
      ...(src.campaignCustomizationConfig || {}),
      portalPages: Array.isArray(src.campaignCustomizationConfig?.portalPages)
        ? src.campaignCustomizationConfig.portalPages
        : (base.campaignCustomizationConfig?.portalPages || []),
      durationPresets: Array.isArray(src.campaignCustomizationConfig?.durationPresets)
        ? src.campaignCustomizationConfig.durationPresets
        : (base.campaignCustomizationConfig?.durationPresets || []),
      placementOptions: Array.isArray(src.campaignCustomizationConfig?.placementOptions)
        ? [
            ...(base.campaignCustomizationConfig?.placementOptions || []).map((defaultOption: any) => {
              const savedOption = src.campaignCustomizationConfig.placementOptions.find((option: any) => option?.id === defaultOption.id);
              return savedOption
                ? {
                    ...defaultOption,
                    ...savedOption,
                    expiryReminder: {
                      enabled: false,
                      hoursBefore: 24,
                      inAppEnabled: true,
                      emailEnabled: false,
                      whatsappEnabled: false,
                      smsEnabled: false,
                      ...(defaultOption.expiryReminder || {}),
                      ...(savedOption.expiryReminder || {})
                    },
                    ...(defaultOption.rotationSettings || savedOption.rotationSettings
                      ? {
                          rotationSettings: {
                            enabled: true,
                            autoRotateTimed: true,
                            intervalSeconds: 6,
                            sequenceMode: 'sequential_per_visit',
                            ...(defaultOption.rotationSettings || {}),
                            ...(savedOption.rotationSettings || {})
                          }
                        }
                      : {})
                  }
                : defaultOption;
            }),
            ...src.campaignCustomizationConfig.placementOptions.filter((savedOption: any) =>
              !(base.campaignCustomizationConfig?.placementOptions || []).some((defaultOption: any) => defaultOption.id === savedOption?.id)
            )
          ]
        : (base.campaignCustomizationConfig?.placementOptions || []),
      feedInlineSettings: {
        ...(base.campaignCustomizationConfig?.feedInlineSettings || DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG.feedInlineSettings),
        ...(src.campaignCustomizationConfig?.feedInlineSettings || {})
      },
      textLimits: {
        ...(base.campaignCustomizationConfig?.textLimits || DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG.textLimits),
        ...(src.campaignCustomizationConfig?.textLimits || {})
      },
      adOpportunityDisplay: (() => {
        const baseDisplay = base.campaignCustomizationConfig?.adOpportunityDisplay || DEFAULT_AD_OPPORTUNITY_DISPLAY_CONFIG;
        const srcDisplay = src.campaignCustomizationConfig?.adOpportunityDisplay || {};
        const mergedJobTiers: Record<string, any> = {};
        for (const key of Object.keys(DEFAULT_AD_OPPORTUNITY_DISPLAY_CONFIG.jobTiers) as Array<keyof typeof DEFAULT_AD_OPPORTUNITY_DISPLAY_CONFIG.jobTiers>) {
          mergedJobTiers[key] = {
            ...DEFAULT_AD_OPPORTUNITY_DISPLAY_CONFIG.jobTiers[key],
            ...(baseDisplay.jobTiers?.[key] || {}),
            ...(srcDisplay.jobTiers?.[key] || {})
          };
        }
        const mergedAdPlacements: Record<string, any> = {};
        const allPlacementKeys = new Set([
          ...Object.keys(DEFAULT_AD_OPPORTUNITY_DISPLAY_CONFIG.adPlacements),
          ...Object.keys(baseDisplay.adPlacements || {}),
          ...Object.keys(srcDisplay.adPlacements || {})
        ]);
        for (const key of allPlacementKeys) {
          mergedAdPlacements[key] = {
            ...(DEFAULT_AD_OPPORTUNITY_DISPLAY_CONFIG.adPlacements[key] || { enabled: true, displayMode: 'whole_category', showOnCategory: true, showOnPlacement: false, showOnEachCard: false, ctaPosition: 'top' }),
            ...(baseDisplay.adPlacements?.[key] || {}),
            ...(srcDisplay.adPlacements?.[key] || {})
          };
        }
        return { jobTiers: mergedJobTiers, adPlacements: mergedAdPlacements };
      })(),
      placementImageLayouts: (() => {
        const mergedLayouts: Record<string, any> = {};
        const baseLayouts = base.campaignCustomizationConfig?.placementImageLayouts || {};
        const srcLayouts = src.campaignCustomizationConfig?.placementImageLayouts || {};
        for (const key of Object.keys(DEFAULT_PLACEMENT_IMAGE_LAYOUTS) as PlacementImageLayoutKey[]) {
          const baseEntry = baseLayouts[key] || {};
          const srcEntry = srcLayouts[key] || {};
          const hasDesktop = Boolean(baseEntry.desktop || srcEntry.desktop);
          const hasMobile = Boolean(baseEntry.mobile || srcEntry.mobile);
          mergedLayouts[key] = {
            ...DEFAULT_PLACEMENT_IMAGE_LAYOUTS[key],
            ...baseEntry,
            ...srcEntry,
            ...(hasDesktop
              ? { desktop: { ...(baseEntry.desktop || {}), ...(srcEntry.desktop || {}) } }
              : {}),
            ...(hasMobile
              ? { mobile: { ...(baseEntry.mobile || {}), ...(srcEntry.mobile || {}) } }
              : {})
          };
        }
        return mergedLayouts;
      })(),
      ...(base.campaignCustomizationConfig?.placementCardSettings || src.campaignCustomizationConfig?.placementCardSettings
        ? {
            placementCardSettings: (() => {
              const mergedCards: Record<string, any> = {};
              const baseCards = base.campaignCustomizationConfig?.placementCardSettings || {};
              const srcCards = src.campaignCustomizationConfig?.placementCardSettings || {};
              for (const key of Object.keys(DEFAULT_PLACEMENT_IMAGE_LAYOUTS) as PlacementImageLayoutKey[]) {
                if (baseCards[key] || srcCards[key]) {
                  mergedCards[key] = {
                    ...(baseCards[key] || {}),
                    ...(srcCards[key] || {})
                  };
                }
              }
              return mergedCards;
            })()
          }
        : {})
    },
    addons: {
      ...(base.addons || {}),
      ...(src.addons || {})
    },
    cvBuilder,
    advertisements: {
      ...(base.advertisements || {}),
      ...(src.advertisements || {})
    },
    subscriptions: {
      ...(base.subscriptions || {}),
      ...(src.subscriptions || {})
    }
  };
}

const JOB_SECTOR_ALIAS_TO_CAT_ID: Record<string, string> = {
  'private corporate': 'cat-corp',
  'corporate / private': 'cat-corp',
  'government sector': 'cat-govt',
  'government / fpsc': 'cat-govt',
  'newspaper classified': 'cat-news',
  'newspaper clipping': 'cat-news',
  'international remote': 'cat-remote',
  'global remote': 'cat-remote'
};

function withComputedSubscriptionPrices(pricing: any): any {
  const catalog = normalizeSubscriptionFeatureCatalog(pricing?.subscriptionFeatureCatalog);
  const globalDiscount = Math.min(100, Math.max(0, Number(pricing?.subscriptionBundleDiscountPercent) || 0));
  const subscriptionPackages = (Array.isArray(pricing?.subscriptionPackages) ? pricing.subscriptionPackages : []).map((pkg: any) => {
    const configuredPricePkr = Number(pkg?.configuredPricePkr ?? pkg?.pricePkr ?? 0);
    const ids = Array.isArray(pkg.featureIds) ? Array.from(new Set(pkg.featureIds.map((id: any) => String(id)))) : [];
    const overrides = pkg?.featureOverrides && typeof pkg.featureOverrides === 'object' ? pkg.featureOverrides : {};
    const selectedRaw = ids.map((id: string) => {
      const baseItem = catalog.find((item) => item.id === id && item.enabled);
      return baseItem ? resolveEffectiveFeatureConfig(baseItem, overrides[id]) : undefined;
    });
    const complete = ids.length > 0 && selectedRaw.every(Boolean);
    const selected = complete ? (selectedRaw as any[]) : [];
    const buildFeatureLabels = (items: any[]) => items.flatMap((item: any) => [
      item.includedSlots > 0 ? `${item.label} (${item.includedSlots} slot${item.includedSlots > 1 ? 's' : ''} · ${item.slotDurationDays}d)` : item.label,
      ...(item.id === 'campaign_credits' ? (item.campaignCredits || []).map((credit: any) => credit.placement + ' · ' + credit.durationHours + 'h × ' + credit.quantity + (credit.placement === 'sms-broadcast' ? ' · ' + credit.smsRecipientsCount + ' recipients' : '')) : [])
    ]);
    const subtotal = complete ? selected.reduce((sum: number, item: any) => sum + Number(item.pricePkr || 0), 0) : 0;

    if (pkg?.pricingMode !== 'catalog') {
      return {
        ...pkg,
        configuredPricePkr,
        pricePkr: configuredPricePkr,
        displayPricePkr: configuredPricePkr,
        undiscountedPricePkr: configuredPricePkr,
        featureLabels: complete ? buildFeatureLabels(selected) : []
      };
    }

    const rawDiscount = Number(pkg?.bundleDiscountPercent ?? globalDiscount);
    let discount = Number.isFinite(rawDiscount) ? Math.min(100, Math.max(0, rawDiscount)) : globalDiscount;
    let calculated = complete ? Math.max(0, Math.round(subtotal * (1 - discount / 100))) : 0;

    if (complete && pkg?.discountMode === 'target_price' && pkg?.targetPriceOverridePkr !== undefined && pkg?.targetPriceOverridePkr !== null && pkg?.targetPriceOverridePkr !== '') {
      const target = Number(pkg.targetPriceOverridePkr);
      if (Number.isSafeInteger(target) && target >= 0 && subtotal > 0 && target <= subtotal) {
        calculated = target;
        discount = Math.round(((subtotal - target) / subtotal) * 10000) / 100;
      }
    }

    return {
      ...pkg,
      configuredPricePkr,
      pricePkr: calculated,
      displayPricePkr: calculated,
      featureLabels: complete ? buildFeatureLabels(selected) : [],
      undiscountedPricePkr: subtotal,
      bundleDiscountPercent: discount,
      discountAmountPkr: Math.max(0, subtotal - calculated)
    };
  });
  return { ...pricing, subscriptionPackages };
}

export class PricingRepository {
  private static mockCollection: any = null;
  private static inFlightGetPromise: Promise<any> | null = null;
  private static lastKnownGoodSettings: any = null;
  private static readRouteCache: { data: any; fetchedAt: number } | null = null;
  private static readonly READ_ROUTE_CACHE_TTL_MS = 15_000;

  /**
   * Test-only helper to exercise MongoDB query/update/failure behavior without mutating a live database.
   * Strictly rejected outside test mode (IS_TEST !== 'true').
   */
  static setMockCollection(coll: any): void {
    if (coll !== null && process.env.IS_TEST !== 'true') {
      throw new Error('Security violation: Mock collection injection is strictly prohibited outside test mode (IS_TEST !== true).');
    }
    PricingRepository.mockCollection = coll;
    PricingRepository.inFlightGetPromise = null;
    PricingRepository.lastKnownGoodSettings = null;
    PricingRepository.readRouteCache = null;
  }

  static clearReadCacheForTests(): void {
    if (process.env.IS_TEST !== 'true') return;
    PricingRepository.lastKnownGoodSettings = null;
    PricingRepository.readRouteCache = null;
    PricingRepository.inFlightGetPromise = null;
  }

  private static useMongoBackend(): boolean {
    return isMongoConfigured() || (process.env.IS_TEST === 'true' && PricingRepository.mockCollection !== null);
  }

  private static async getCollection(): Promise<any> {
    if (process.env.IS_TEST === 'true' && PricingRepository.mockCollection !== null) {
      return PricingRepository.mockCollection;
    }
    const db = await getMongoDb();
    return db.collection('payment_settings');
  }

  /**
   * Retrieves complete authoritative pricing configuration.
   * Single source of truth is MongoDB payment_settings collection (key: 'authoritative_pricing_config').
   * Fails closed whenever MongoDB is configured and unavailable.
   */
  static async get(): Promise<any> {
    if (PricingRepository.useMongoBackend()) {
      if (PricingRepository.inFlightGetPromise) {
        return PricingRepository.inFlightGetPromise;
      }
      const fetchPromise = (async () => {
        try {
          const coll = await PricingRepository.getCollection();
          const doc = await withMongoTimeout<any>(
            coll.findOne({ key: 'authoritative_pricing_config' }, { maxTimeMS: 8000 }),
            10000,
            'fetch authoritative pricing config',
            { collection: 'payment_settings', slowThresholdMs: 300 }
          );
          if (doc && doc.settings) {
            const hydrated = {
              ...withComputedSubscriptionPrices(deepMergePricing(buildAuthoritativeDefaults(), doc.settings)),
              isPersistedToMongo: true
            };
            PricingRepository.lastKnownGoodSettings = hydrated;
            PricingRepository.readRouteCache = { data: hydrated, fetchedAt: Date.now() };
            return hydrated;
          }
          const initialFallback = {
            ...withComputedSubscriptionPrices(deepMergePricing(buildAuthoritativeDefaults(), PricingRepository.mockCollection ? {} : Database.getPricing())),
            isPersistedToMongo: false,
            isFirstRun: true
          };
          PricingRepository.lastKnownGoodSettings = initialFallback;
          PricingRepository.readRouteCache = { data: initialFallback, fetchedAt: Date.now() };
          return initialFallback;
        } catch (err: any) {
          console.warn('[PricingRepository] MongoDB fetch failed:', err.message);
          throw new Error(`Authoritative configuration database is unavailable: ${err.message}`);
        } finally {
          if (PricingRepository.inFlightGetPromise === fetchPromise) {
            PricingRepository.inFlightGetPromise = null;
          }
        }
      })();
      PricingRepository.inFlightGetPromise = fetchPromise;
      return fetchPromise;
    }
    const localPricing = withComputedSubscriptionPrices(deepMergePricing(buildAuthoritativeDefaults(), Database.getPricing()));
    PricingRepository.lastKnownGoodSettings = localPricing;
    PricingRepository.readRouteCache = { data: localPricing, fetchedAt: Date.now() };
    return localPricing;
  }

  /**
   * Non-financial resilient pricing read for public job listing / Early Access routes.
   * Uses bounded short-lived cache in non-test traffic and immediately reflects update() calls.
   * On transient MongoDB failures, preserves last-known-good admin configuration or falls back
   * to a conservative fail-safe Early Access policy (locking <24h scraped/user jobs while keeping
   * ordinary public jobs available).
   */
  static async getResilientReadOnlyConfig(): Promise<{
    pricing: any;
    degraded: boolean;
    source: 'authoritative' | 'read_cache' | 'last_known_good' | 'failsafe_default';
  }> {
    if (
      process.env.IS_TEST !== 'true' &&
      PricingRepository.readRouteCache &&
      Date.now() - PricingRepository.readRouteCache.fetchedAt < PricingRepository.READ_ROUTE_CACHE_TTL_MS
    ) {
      return {
        pricing: PricingRepository.readRouteCache.data,
        degraded: false,
        source: 'read_cache'
      };
    }

    try {
      const authoritative = await PricingRepository.get();
      return {
        pricing: authoritative,
        degraded: false,
        source: 'authoritative'
      };
    } catch (err: any) {
      if (PricingRepository.lastKnownGoodSettings) {
        console.warn('[PricingRepository] Serving last-known-good config for public job read during pricing outage:', err?.message || err);
        return {
          pricing: PricingRepository.lastKnownGoodSettings,
          degraded: true,
          source: 'last_known_good'
        };
      }
      console.warn('[PricingRepository] Serving conservative fail-safe Early Access policy during cold pricing outage:', err?.message || err);
      const defaults = withComputedSubscriptionPrices(buildAuthoritativeDefaults());
      return {
        pricing: {
          ...defaults,
          earlyAccess: {
            ...(defaults.earlyAccess || {}),
            enabled: true,
            sourceTypes: ['scraped', 'user_posted'],
            durationHours: Number(defaults.earlyAccess?.durationHours || 24),
            showOnLanding: true
          }
        },
        degraded: true,
        source: 'failsafe_default'
      };
    }
  }

  /**
   * Updates authoritative pricing configuration in MongoDB with deep merge & numerical validation.
   */
  static async update(updates: any): Promise<any> {
    if (!updates || typeof updates !== 'object') {
      throw new Error('Update payload must be a non-null object');
    }

    const current = await this.get();

    if (updates.paidServiceDiscounts !== undefined) {
      const config = updates.paidServiceDiscounts;
      if (!config || typeof config !== 'object' || Array.isArray(config)) {
        throw new Error('paidServiceDiscounts must be an object');
      }
      if (config.enabled !== undefined && typeof config.enabled !== 'boolean') {
        throw new Error('paidServiceDiscounts.enabled must be a boolean');
      }
      if (config.bulkPercent !== undefined) {
        const bulk = Number(config.bulkPercent);
        if (!Number.isFinite(bulk) || bulk < 0 || bulk > 99) throw new Error('paidServiceDiscounts.bulkPercent must be between 0 and 99');
      }
      if (config.services !== undefined) {
        if (!config.services || typeof config.services !== 'object' || Array.isArray(config.services)) throw new Error('paidServiceDiscounts.services must be an object');
        const allowedServices = ['jobPosting', 'advertisement', 'subscriptions', 'cvBuilder', 'earlyAccess', 'addons'];
        for (const service of allowedServices) {
          const entry = config.services[service];
          if (entry === undefined) continue;
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`paidServiceDiscounts.services.${service} must be an object`);
          if (entry.enabled !== undefined && typeof entry.enabled !== 'boolean') throw new Error(`paidServiceDiscounts.services.${service}.enabled must be a boolean`);
          if (entry.percent !== undefined) {
            const percent = Number(entry.percent);
            if (!Number.isFinite(percent) || percent < 0 || percent > 99) throw new Error(`paidServiceDiscounts.services.${service}.percent must be between 0 and 99`);
          }
        }
        for (const key of Object.keys(config.services)) {
          if (!allowedServices.includes(key)) throw new Error(`Unsupported paid service discount category: ${key}`);
        }
      }
    }

    if (updates.campaignCustomizationConfig?.feedInlineSettings) {
      const feed = updates.campaignCustomizationConfig.feedInlineSettings;
      const validatePositiveInteger = (value: unknown, field: string, max: number) => {
        const numeric = Number(value);
        if (!Number.isInteger(numeric) || numeric < 1 || numeric > max) {
          throw new Error(`campaignCustomizationConfig.feedInlineSettings.${field} must be an integer between 1 and ${max}`);
        }
      };
      if (feed.insertionMode !== undefined && !['cadence', 'custom_indices'].includes(feed.insertionMode)) {
        throw new Error('feedInlineSettings.insertionMode must be cadence or custom_indices');
      }
      if (feed.repeatEveryNJobs !== undefined) validatePositiveInteger(feed.repeatEveryNJobs, 'repeatEveryNJobs', 100);
      if (feed.standardJobsPerPage !== undefined) validatePositiveInteger(feed.standardJobsPerPage, 'standardJobsPerPage', 100);
      if (feed.maxAdsPerPage !== undefined) {
        const maxAds = Number(feed.maxAdsPerPage);
        if (!Number.isInteger(maxAds) || maxAds < 0 || maxAds > 10) {
          throw new Error('feedInlineSettings.maxAdsPerPage must be an integer between 0 and 10');
        }
      }
      for (const field of ['customIndices', 'page1SpecificIndices'] as const) {
        if (feed[field] !== undefined) {
          if (!Array.isArray(feed[field]) || feed[field].some((value: unknown) => !Number.isInteger(Number(value)) || Number(value) < 1 || Number(value) > 100)) {
            throw new Error(`feedInlineSettings.${field} must contain job positions from 1 to 100`);
          }
          feed[field] = Array.from(new Set(feed[field].map(Number))).sort((a: number, b: number) => a - b);
        }
      }
      if (feed.rotateMultipleAds !== undefined && typeof feed.rotateMultipleAds !== 'boolean') {
        throw new Error('feedInlineSettings.rotateMultipleAds must be a boolean');
      }
    }

    if (updates.campaignCustomizationConfig?.placementCardSettings !== undefined) {
      const settings = updates.campaignCustomizationConfig.placementCardSettings;
      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
        throw new Error('campaignCustomizationConfig.placementCardSettings must be an object');
      }
      const allowedPlacementKeys = new Set(Object.keys(DEFAULT_PLACEMENT_IMAGE_LAYOUTS));
      for (const [key, cfg] of Object.entries(settings) as Array<[string, any]>) {
        if (!allowedPlacementKeys.has(key)) throw new Error(`Invalid placementCardSettings key: ${key}`);
        if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error(`placementCardSettings.${key} must be an object`);
        if (cfg.contentMode !== undefined && !['image-only', 'text-only', 'image-text'].includes(String(cfg.contentMode))) {
          throw new Error(`placementCardSettings.${key}.contentMode must be image-only, text-only, or image-text`);
        }
        for (const field of ['desktopMinHeightPx', 'mobileMinHeightPx'] as const) {
          if (cfg[field] !== undefined && cfg[field] !== null) {
            const height = Number(cfg[field]);
            if (!Number.isInteger(height) || height < 80 || height > 720) {
              throw new Error(`placementCardSettings.${key}.${field} must be null or an integer between 80 and 720`);
            }
          }
        }
        if (cfg.desktopGridColumns !== undefined && cfg.desktopGridColumns !== 1 && cfg.desktopGridColumns !== 2) {
          throw new Error(`placementCardSettings.${key}.desktopGridColumns must be 1 or 2`);
        }
      }
    }

    if (updates.campaignCustomizationConfig?.placementImageLayouts !== undefined) {
      const layouts = updates.campaignCustomizationConfig.placementImageLayouts;
      if (!layouts || typeof layouts !== 'object' || Array.isArray(layouts)) {
        throw new Error('campaignCustomizationConfig.placementImageLayouts must be an object');
      }
      const allowedLayoutKeys = new Set(Object.keys(DEFAULT_PLACEMENT_IMAGE_LAYOUTS));
      const allowedAspectRatios = new Set(['auto', '16/9', '4/3', '3/2', '1/1', '4/5', '21/9']);
      const validateLayoutFields = (cfg: any, pathPrefix: string) => {
        if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
          throw new Error(`${pathPrefix} must be an object`);
        }
        if (cfg.enabled !== undefined && typeof cfg.enabled !== 'boolean') {
          throw new Error(`${pathPrefix}.enabled must be a boolean`);
        }
        if (cfg.layoutMode !== undefined && !['left', 'right', 'top', 'background', 'hidden'].includes(String(cfg.layoutMode))) {
          throw new Error(`${pathPrefix}.layoutMode must be left, right, top, background, or hidden`);
        }
        if (cfg.imagePercent !== undefined) {
          const pct = Number(cfg.imagePercent);
          if (!Number.isFinite(pct) || pct < 15 || pct > 70) {
            throw new Error(`${pathPrefix}.imagePercent must be between 15 and 70`);
          }
        }
        if (cfg.imageFit !== undefined && !['contain', 'cover'].includes(String(cfg.imageFit))) {
          throw new Error(`${pathPrefix}.imageFit must be contain or cover`);
        }
        if (cfg.imageAspectPreset !== undefined && !['auto', 'compact', 'balanced', 'tall'].includes(String(cfg.imageAspectPreset))) {
          throw new Error(`${pathPrefix}.imageAspectPreset must be auto, compact, balanced, or tall`);
        }
        if (cfg.imageAspectRatio !== undefined && !allowedAspectRatios.has(String(cfg.imageAspectRatio))) {
          throw new Error(`${pathPrefix}.imageAspectRatio must be auto, 16/9, 4/3, 3/2, 1/1, 4/5, or 21/9`);
        }
        if (cfg.imageHeightPx !== undefined && cfg.imageHeightPx !== null) {
          const h = Number(cfg.imageHeightPx);
          if (!Number.isFinite(h) || h < 60 || h > 600) {
            throw new Error(`${pathPrefix}.imageHeightPx must be null or between 60 and 600`);
          }
        }
        if (cfg.backgroundOverlayOpacity !== undefined) {
          const opacity = Number(cfg.backgroundOverlayOpacity);
          if (!Number.isFinite(opacity) || opacity < 20 || opacity > 95) {
            throw new Error(`${pathPrefix}.backgroundOverlayOpacity must be between 20 and 95`);
          }
        }
        if (cfg.imageFocalPosition !== undefined && !['center', 'top', 'bottom'].includes(String(cfg.imageFocalPosition))) {
          throw new Error(`${pathPrefix}.imageFocalPosition must be center, top, or bottom`);
        }
        if (cfg.frameStyle !== undefined && !['clean', 'glass', 'bordered'].includes(String(cfg.frameStyle))) {
          throw new Error(`${pathPrefix}.frameStyle must be clean, glass, or bordered`);
        }
      };

      for (const [key, cfg] of Object.entries(layouts) as Array<[string, any]>) {
        if (!allowedLayoutKeys.has(key)) {
          throw new Error(`Invalid placementImageLayouts key: ${key}`);
        }
        validateLayoutFields(cfg, `placementImageLayouts.${key}`);
        if (cfg.desktop !== undefined) {
          validateLayoutFields(cfg.desktop, `placementImageLayouts.${key}.desktop`);
        }
        if (cfg.mobile !== undefined) {
          validateLayoutFields(cfg.mobile, `placementImageLayouts.${key}.mobile`);
        }
      }
    }

    if (Array.isArray(updates.campaignCustomizationConfig?.placementOptions)) {
      for (const option of updates.campaignCustomizationConfig.placementOptions) {
        if (!option || typeof option.id !== 'string' || !option.id.trim()) throw new Error('Every campaign placement option must have a valid id.');
        if (option.maxConcurrentSlots !== undefined) {
          const slots = Number(option.maxConcurrentSlots);
          if (!Number.isInteger(slots) || slots < 1 || slots > 50) throw new Error(`Placement ${option.id} maxConcurrentSlots must be an integer between 1 and 50.`);
        }
        if (option.fixedPriceOverridePkr !== undefined) validateNonNegativeNumber(option.fixedPriceOverridePkr, `campaignPlacement.${option.id}.fixedPriceOverridePkr`, 10000000);
        if (option.minDurationHours !== undefined) {
          const minHours = Number(option.minDurationHours);
          if (!Number.isInteger(minHours) || minHours < 1 || minHours > 2160) throw new Error(`Placement ${option.id} minDurationHours must be an integer between 1 and 2160.`);
        }
        if (option.allowedDurationIds !== undefined) {
          if (!Array.isArray(option.allowedDurationIds) || option.allowedDurationIds.some((id: unknown) => typeof id !== 'string' || !id.trim())) {
            throw new Error(`Placement ${option.id} allowedDurationIds must be an array of valid duration package ids.`);
          }
        }
        if (option.allowedPageIds !== undefined) {
          const validPageIds = new Set(['all', 'jobs', 'blogs', 'about', 'post-job', 'cv-builder', 'ad-campaign', 'cv', 'alerts', 'dashboard', 'detail-modal']);
          if (!Array.isArray(option.allowedPageIds) || option.allowedPageIds.some((id: unknown) => typeof id !== 'string' || !validPageIds.has(id.trim()))) {
            throw new Error(`Placement ${option.id} allowedPageIds contains an invalid target page id.`);
          }
        }
        if (option.percentageUpliftPercent !== undefined) validateNonNegativeNumber(option.percentageUpliftPercent, `campaignPlacement.${option.id}.percentageUpliftPercent`, 1000);
        if (option.multiplier !== undefined) validateNonNegativeNumber(option.multiplier, `campaignPlacement.${option.id}.multiplier`, 100);
        if (option.isEnabled !== undefined && typeof option.isEnabled !== 'boolean') throw new Error(`Placement ${option.id} isEnabled must be a boolean.`);
        if (option.rateEditMode !== undefined && !['multiplier', 'manual'].includes(String(option.rateEditMode))) {
          throw new Error(`Placement ${option.id} rateEditMode must be multiplier or manual.`);
        }
        if (option.timeframeFixedRatesPkr !== undefined) {
          if (!option.timeframeFixedRatesPkr || typeof option.timeframeFixedRatesPkr !== 'object') {
            throw new Error(`Placement ${option.id} timeframeFixedRatesPkr must be an object.`);
          }
          for (const unitKey of ['hourly', 'daily', 'weekly', 'monthly'] as const) {
            if (option.timeframeFixedRatesPkr[unitKey] !== undefined) {
              validateNonNegativeNumber(option.timeframeFixedRatesPkr[unitKey], `campaignPlacement.${option.id}.timeframeFixedRatesPkr.${unitKey}`, 10000000);
            }
          }
        }
        if (option.expiryReminder !== undefined) {
          if (!option.expiryReminder || typeof option.expiryReminder !== 'object' || Array.isArray(option.expiryReminder)) {
            throw new Error(`Placement ${option.id} expiryReminder must be an object.`);
          }
          for (const boolField of ['enabled', 'inAppEnabled', 'emailEnabled', 'whatsappEnabled', 'smsEnabled'] as const) {
            if (option.expiryReminder[boolField] !== undefined && typeof option.expiryReminder[boolField] !== 'boolean') {
              throw new Error(`Placement ${option.id} expiryReminder.${boolField} must be a boolean.`);
            }
          }
          if (option.expiryReminder.hoursBefore !== undefined) {
            const hrs = Number(option.expiryReminder.hoursBefore);
            if (!Number.isInteger(hrs) || hrs < 1 || hrs > 720) {
              throw new Error(`Placement ${option.id} expiryReminder.hoursBefore must be an integer between 1 and 720.`);
            }
          }
        }
        if (option.reminderSchedule !== undefined) {
          if (!Array.isArray(option.reminderSchedule) || option.reminderSchedule.length > 5) {
            throw new Error(`Placement ${option.id} reminderSchedule must contain no more than five reminders.`);
          }
          const reminderIds = new Set<string>();
          for (const reminder of option.reminderSchedule) {
            if (!reminder || typeof reminder.id !== 'string' || !reminder.id.trim() || reminder.id.length > 80 || reminderIds.has(reminder.id)) {
              throw new Error(`Placement ${option.id} reminderSchedule entries need unique valid IDs.`);
            }
            reminderIds.add(reminder.id);
            if (reminder.trigger !== undefined && !['before_expiry', 'after_previous'].includes(String(reminder.trigger))) {
              throw new Error(`Placement ${option.id} reminderSchedule trigger must be before_expiry or after_previous.`);
            }
            const unit = reminder.offsetUnit === 'days' ? 'days' : 'hours';
            if (reminder.offsetUnit !== undefined && !['hours', 'days'].includes(String(reminder.offsetUnit))) {
              throw new Error(`Placement ${option.id} reminderSchedule offsetUnit must be hours or days.`);
            }
            const rawValue = Number(reminder.offsetValue ?? reminder.hoursBefore);
            const maxValue = unit === 'days' ? 30 : 720;
            if (!Number.isInteger(rawValue) || rawValue < 1 || rawValue > maxValue) {
              throw new Error(`Placement ${option.id} reminderSchedule offsetValue must be an integer between 1 and ${maxValue} ${unit}.`);
            }
            for (const field of ['inAppEnabled', 'emailEnabled', 'whatsappEnabled', 'smsEnabled'] as const) {
              if (reminder[field] !== undefined && typeof reminder[field] !== 'boolean') {
                throw new Error(`Placement ${option.id} reminderSchedule.${field} must be a boolean.`);
              }
            }
            if (reminder.customMessage !== undefined && (typeof reminder.customMessage !== 'string' || reminder.customMessage.length > 500)) {
              throw new Error(`Placement ${option.id} reminderSchedule.customMessage must be text up to 500 characters.`);
            }
          }
        }
        if (option.miniBarDesktopMaxWidthPx !== undefined) {
          const width = Number(option.miniBarDesktopMaxWidthPx);
          if (!Number.isInteger(width) || width < 160 || width > 900) throw new Error(`Placement ${option.id} miniBarDesktopMaxWidthPx must be an integer between 160 and 900.`);
        }
        if (option.miniBarMobileMaxWidthPercent !== undefined) {
          const width = Number(option.miniBarMobileMaxWidthPercent);
          if (!Number.isInteger(width) || width < 30 || width > 90) throw new Error(`Placement ${option.id} miniBarMobileMaxWidthPercent must be an integer between 30 and 90.`);
        }
        for (const field of ['miniBarDesktopFontSize', 'miniBarMobileFontSize'] as const) {
          if (option[field] !== undefined && !['compact', 'standard'].includes(String(option[field]))) {
            throw new Error(`Placement ${option.id} ${field} must be compact or standard.`);
          }
        }
        if (option.miniBarShowSponsoredLabel !== undefined && typeof option.miniBarShowSponsoredLabel !== 'boolean') {
          throw new Error(`Placement ${option.id} miniBarShowSponsoredLabel must be a boolean.`);
        }
        if (option.miniBarYourAdHerePosition !== undefined && !['left', 'right'].includes(String(option.miniBarYourAdHerePosition))) {
          throw new Error(`Placement ${option.id} miniBarYourAdHerePosition must be left or right.`);
        }
        if (option.miniBarYourAdHereText !== undefined && (typeof option.miniBarYourAdHereText !== 'string' || option.miniBarYourAdHereText.trim().length > 40)) {
          throw new Error(`Placement ${option.id} miniBarYourAdHereText must be text up to 40 characters.`);
        }
        if (option.miniBarTheme !== undefined && !['emerald', 'amber', 'indigo', 'slate'].includes(String(option.miniBarTheme))) {
          throw new Error(`Placement ${option.id} miniBarTheme must be emerald, amber, indigo, or slate.`);
        }
        if (option.miniBarShowFallbackTicker !== undefined && typeof option.miniBarShowFallbackTicker !== 'boolean') {
          throw new Error(`Placement ${option.id} miniBarShowFallbackTicker must be a boolean.`);
        }
        if (option.miniBarLocations !== undefined) {
          const validMiniBarLocs = new Set([
            'top-header', 'below-top-header', 'below-navbar', 'below-announcement',
            'above-promo-banner', 'below-promo-banner',
            'above-announcement-campaign', 'below-announcement-campaign',
            'before-job-feed', 'inline-job-feed'
          ]);
          if (!Array.isArray(option.miniBarLocations) || option.miniBarLocations.some((loc: any) => !validMiniBarLocs.has(String(loc)))) {
            throw new Error(`Placement ${option.id} miniBarLocations contains an unsupported display location.`);
          }
        }
        if (option.miniBarSyncWithYourAdHere !== undefined && typeof option.miniBarSyncWithYourAdHere !== 'boolean') {
          throw new Error(`Placement ${option.id} miniBarSyncWithYourAdHere must be a boolean.`);
        }
        if (option.miniBarYourAdHereSyncLocations !== undefined) {
          const validSyncLocs = new Set(['top-header', 'below-navbar', 'promo-discount-banner', 'dynamic-announcement-card', 'feed-inline']);
          if (!Array.isArray(option.miniBarYourAdHereSyncLocations) || option.miniBarYourAdHereSyncLocations.some((loc: any) => !validSyncLocs.has(String(loc)))) {
            throw new Error(`Placement ${option.id} miniBarYourAdHereSyncLocations contains an unsupported placement id.`);
          }
        }
        if (option.rotationSettings !== undefined) {
          if (!option.rotationSettings || typeof option.rotationSettings !== 'object' || Array.isArray(option.rotationSettings)) {
            throw new Error(`Placement ${option.id} rotationSettings must be an object.`);
          }
          for (const boolField of ['enabled', 'autoRotateTimed'] as const) {
            if (option.rotationSettings[boolField] !== undefined && typeof option.rotationSettings[boolField] !== 'boolean') {
              throw new Error(`Placement ${option.id} rotationSettings.${boolField} must be a boolean.`);
            }
          }
          if (option.rotationSettings.intervalSeconds !== undefined) {
            const secs = Number(option.rotationSettings.intervalSeconds);
            if (!Number.isInteger(secs) || secs < 2 || secs > 120) {
              throw new Error(`Placement ${option.id} rotationSettings.intervalSeconds must be an integer between 2 and 120.`);
            }
          }
          if (
            option.rotationSettings.sequenceMode !== undefined &&
            !['fixed', 'sequential_per_visit', 'shuffle_per_visit'].includes(String(option.rotationSettings.sequenceMode))
          ) {
            throw new Error(`Placement ${option.id} rotationSettings.sequenceMode must be fixed, sequential_per_visit, or shuffle_per_visit.`);
          }
        }
      }
    }

    if (updates.campaignCustomizationConfig?.adOpportunityDisplay !== undefined) {
      const display = updates.campaignCustomizationConfig.adOpportunityDisplay;
      if (!display || typeof display !== 'object' || Array.isArray(display)) {
        throw new Error('campaignCustomizationConfig.adOpportunityDisplay must be an object.');
      }
      for (const group of [display.jobTiers, display.adPlacements]) {
        if (!group || typeof group !== 'object') continue;
        for (const [ruleKey, rule] of Object.entries(group) as Array<[string, any]>) {
          if (!rule || typeof rule !== 'object') continue;
          if (rule.ctaPosition !== undefined && !['top', 'bottom'].includes(String(rule.ctaPosition))) {
            throw new Error(`adOpportunityDisplay.${ruleKey}.ctaPosition must be top or bottom.`);
          }
          if (rule.withinCardCtaPosition !== undefined && !['inline_heading', 'top', 'bottom'].includes(String(rule.withinCardCtaPosition))) {
            throw new Error(`adOpportunityDisplay.${ruleKey}.withinCardCtaPosition must be inline_heading, top, or bottom.`);
          }
        }
      }
    }

    if (updates.campaignCustomizationConfig?.textLimits !== undefined) {
      const tl = updates.campaignCustomizationConfig.textLimits;
      if (!tl || typeof tl !== 'object' || Array.isArray(tl)) {
        throw new Error('campaignCustomizationConfig.textLimits must be an object.');
      }
      if (tl.enableDisplayWordLimits !== undefined && typeof tl.enableDisplayWordLimits !== 'boolean') {
        throw new Error('textLimits.enableDisplayWordLimits must be a boolean.');
      }
      if (tl.displayHeadingMaxWords !== undefined) {
        const hw = Number(tl.displayHeadingMaxWords);
        if (!Number.isInteger(hw) || hw < 1 || hw > 50) {
          throw new Error('textLimits.displayHeadingMaxWords must be an integer between 1 and 50.');
        }
      }
      if (tl.displayDescriptionMaxWords !== undefined) {
        const dw = Number(tl.displayDescriptionMaxWords);
        if (!Number.isInteger(dw) || dw < 2 || dw > 150) {
          throw new Error('textLimits.displayDescriptionMaxWords must be an integer between 2 and 150.');
        }
      }
    }

    if (updates.jobPosting) {
      const jp = updates.jobPosting;
      if (jp.standardFeePkr !== undefined) validateNonNegativeNumber(jp.standardFeePkr, 'jobPosting.standardFeePkr');
      if (jp.urgentFeePkr !== undefined) validateNonNegativeNumber(jp.urgentFeePkr, 'jobPosting.urgentFeePkr');
      if (jp.featuredFeePkr !== undefined) validateNonNegativeNumber(jp.featuredFeePkr, 'jobPosting.featuredFeePkr');
      if (jp.featuredTopFeePkr !== undefined) validateNonNegativeNumber(jp.featuredTopFeePkr, 'jobPosting.featuredTopFeePkr');
      if (jp.futureJobFeePkr !== undefined) validateNonNegativeNumber(jp.futureJobFeePkr, 'jobPosting.futureJobFeePkr');
      if (jp.vipBundleFeePkr !== undefined) validateNonNegativeNumber(jp.vipBundleFeePkr, 'jobPosting.vipBundleFeePkr');
      if (jp.standardDurationDays !== undefined) validateNonNegativeNumber(jp.standardDurationDays, 'jobPosting.standardDurationDays', 365);
      if (jp.urgentDurationDays !== undefined) validateNonNegativeNumber(jp.urgentDurationDays, 'jobPosting.urgentDurationDays', 365);
      if (jp.featuredDurationDays !== undefined) validateNonNegativeNumber(jp.featuredDurationDays, 'jobPosting.featuredDurationDays', 365);
      if (jp.featuredTopDurationDays !== undefined) validateNonNegativeNumber(jp.featuredTopDurationDays, 'jobPosting.featuredTopDurationDays', 365);
      if (jp.futureJobDurationDays !== undefined) validateNonNegativeNumber(jp.futureJobDurationDays, 'jobPosting.futureJobDurationDays', 365);
      if (jp.vipBundleDurationDays !== undefined) validateNonNegativeNumber(jp.vipBundleDurationDays, 'jobPosting.vipBundleDurationDays', 365);
      if (jp.globalDiscount !== undefined) validateNonNegativeNumber(jp.globalDiscount, 'jobPosting.globalDiscount', 100);
      if (jp.extraWeekRate !== undefined) validateNonNegativeNumber(jp.extraWeekRate, 'jobPosting.extraWeekRate');

      if (Array.isArray(jp.categoryPostingFees)) {
        for (const cat of jp.categoryPostingFees) {
          if (cat.feePkr !== undefined) validateNonNegativeNumber(cat.feePkr, `categoryPostingFees.${cat.categoryId || 'unknown'}.feePkr`);
          if (cat.discountPercent !== undefined) validateNonNegativeNumber(cat.discountPercent, `categoryPostingFees.${cat.categoryId || 'unknown'}.discountPercent`, 100);
        }
      }

      if (jp.homepagePrioritySlotConfig) {
        const slotCfg = jp.homepagePrioritySlotConfig;
        jp.homepagePrioritySlotConfig = {
          enabled: slotCfg.enabled !== false,
          vip: sanitizeSlotLimit(slotCfg.vip, 2),
          pinned: sanitizeSlotLimit(slotCfg.pinned, 2),
          featured: sanitizeSlotLimit(slotCfg.featured, 4),
          urgent: sanitizeSlotLimit(slotCfg.urgent, 4),
          future: sanitizeSlotLimit(slotCfg.future, 4)
        };
      }
    }

    if (updates.landingPageConfig && Array.isArray(updates.landingPageConfig.categoryPostingFees)) {
      for (const cat of updates.landingPageConfig.categoryPostingFees) {
        if (cat.feePkr !== undefined) validateNonNegativeNumber(cat.feePkr, `landingPageConfig.categoryPostingFees.${cat.categoryId || 'unknown'}.feePkr`);
        if (cat.discountPercent !== undefined) validateNonNegativeNumber(cat.discountPercent, `landingPageConfig.categoryPostingFees.${cat.categoryId || 'unknown'}.discountPercent`, 100);
      }
    }

    if (updates.landingPageConfig?.bottomShowcase !== undefined) {
      const bs = updates.landingPageConfig.bottomShowcase;
      if (!bs || typeof bs !== 'object' || Array.isArray(bs)) {
        throw new Error('landingPageConfig.bottomShowcase must be an object.');
      }
      if (bs.enabled !== undefined && typeof bs.enabled !== 'boolean') {
        throw new Error('landingPageConfig.bottomShowcase.enabled must be a boolean.');
      }
      if (bs.heading !== undefined && (typeof bs.heading !== 'string' || bs.heading.trim().length > 140)) {
        throw new Error('landingPageConfig.bottomShowcase.heading must be 140 characters or fewer.');
      }
      if (bs.subtitle !== undefined && (typeof bs.subtitle !== 'string' || bs.subtitle.trim().length > 300)) {
        throw new Error('landingPageConfig.bottomShowcase.subtitle must be 300 characters or fewer.');
      }
      if (bs.enabledItemIds !== undefined) {
        if (!Array.isArray(bs.enabledItemIds) || bs.enabledItemIds.length > 120 || bs.enabledItemIds.some((id: unknown) => typeof id !== 'string' || !id.trim() || id.length > 120)) {
          throw new Error('landingPageConfig.bottomShowcase.enabledItemIds must contain up to 120 valid item keys.');
        }
      }
      updates.landingPageConfig.bottomShowcase = normalizeLandingBottomShowcase(bs);
    }

    if (updates.landingPageConfig?.footerAlertsCard !== undefined) {
      const fa = updates.landingPageConfig.footerAlertsCard;
      if (!fa || typeof fa !== 'object' || Array.isArray(fa)) {
        throw new Error('landingPageConfig.footerAlertsCard must be an object.');
      }
      if (fa.enabled !== undefined && typeof fa.enabled !== 'boolean') {
        throw new Error('landingPageConfig.footerAlertsCard.enabled must be a boolean.');
      }
      if (fa.heading !== undefined && (typeof fa.heading !== 'string' || fa.heading.trim().length > 120)) {
        throw new Error('landingPageConfig.footerAlertsCard.heading must be 120 characters or fewer.');
      }
      if (fa.description !== undefined && (typeof fa.description !== 'string' || fa.description.trim().length > 260)) {
        throw new Error('landingPageConfig.footerAlertsCard.description must be 260 characters or fewer.');
      }
      if (fa.whatsappDescription !== undefined && (typeof fa.whatsappDescription !== 'string' || fa.whatsappDescription.trim().length > 260)) {
        throw new Error('landingPageConfig.footerAlertsCard.whatsappDescription must be 260 characters or fewer.');
      }
      if (fa.buttonText !== undefined && (typeof fa.buttonText !== 'string' || fa.buttonText.length > 100)) {
        throw new Error('landingPageConfig.footerAlertsCard.buttonText must be 100 characters or fewer.');
      }
      updates.landingPageConfig.footerAlertsCard = normalizeFooterAlertsCard(fa);
    }

    if (updates.earlyAccess !== undefined) {
      const early = updates.earlyAccess;
      if (!early || typeof early !== 'object' || Array.isArray(early)) throw new Error('earlyAccess must be an object.');
      for (const field of ['enabled', 'includePaidJobs', 'showOnLanding', 'showJobCount', 'showCountdown', 'showSource'] as const) {
        if (early[field] !== undefined && typeof early[field] !== 'boolean') throw new Error(`earlyAccess.${field} must be a boolean.`);
      }
      if (early.displayPosition !== undefined && !['above_filters', 'below_filters', 'below_hero', 'above_promo', 'above_announcements'].includes(early.displayPosition)) {
        throw new Error('earlyAccess.displayPosition must be one of: above_filters, below_filters, below_hero, above_promo, above_announcements.');
      }
      if (early.displayLocation !== undefined && !['above_filters', 'below_filters', 'below_hero', 'above_promo', 'above_announcements'].includes(early.displayLocation)) {
        throw new Error('earlyAccess.displayLocation must be one of: above_filters, below_filters, below_hero, above_promo, above_announcements.');
      }
      if (early.durationHours !== undefined && (!Number.isInteger(Number(early.durationHours)) || Number(early.durationHours) < 1 || Number(early.durationHours) > 8760)) {
        throw new Error('earlyAccess.durationHours must be a whole number between 1 and 8760.');
      }
      if (early.maxJobs !== undefined && (!Number.isInteger(Number(early.maxJobs)) || Number(early.maxJobs) < 1 || Number(early.maxJobs) > 100)) {
        throw new Error('earlyAccess.maxJobs must be a whole number between 1 and 100.');
      }
      if (early.sourceTypes !== undefined && (!Array.isArray(early.sourceTypes) || early.sourceTypes.length > 3 || early.sourceTypes.some((value: any) => !['scraped', 'user_posted', 'admin_created'].includes(value)))) {
        throw new Error('earlyAccess.sourceTypes contains an unsupported job source.');
      }
      if (early.displayFields !== undefined && (!Array.isArray(early.displayFields) || early.displayFields.length > 20 || early.displayFields.some((value: any) => !['title', 'company', 'department', 'city', 'province', 'jobType', 'deadlineDate', 'salary', 'totalVacancies', 'experienceLevel', 'jobCategory'].includes(value)))) {
        throw new Error('earlyAccess.displayFields contains an unsupported display field.');
      }
      if (early.heading !== undefined && (typeof early.heading !== 'string' || early.heading.trim().length > 100)) throw new Error('earlyAccess.heading must be 100 characters or fewer.');
      if (early.description !== undefined && (typeof early.description !== 'string' || early.description.length > 300)) throw new Error('earlyAccess.description must be 300 characters or fewer.');
      if (early.jobOverrides !== undefined) {
        if (!Array.isArray(early.jobOverrides) || early.jobOverrides.length > 1000) throw new Error('earlyAccess.jobOverrides must contain no more than 1000 jobs.');
        const seenJobIds = new Set<string>();
        const nowIso = new Date().toISOString();
        const existingOverrides: any[] = Array.isArray(current.earlyAccess?.jobOverrides) ? current.earlyAccess.jobOverrides : [];
        early.jobOverrides = early.jobOverrides.map((item: any) => {
          const jobId = typeof item?.jobId === 'string' ? item.jobId.trim() : '';
          if (!jobId || jobId.length > 200 || seenJobIds.has(jobId)) throw new Error('earlyAccess.jobOverrides contains an invalid or duplicate job ID.');
          seenJobIds.add(jobId);
          if (item.enabled !== undefined && typeof item.enabled !== 'boolean') throw new Error(`earlyAccess.jobOverrides.${jobId}.enabled must be a boolean.`);
          if (item.displayTitle !== undefined && (typeof item.displayTitle !== 'string' || item.displayTitle.trim().length > 120)) throw new Error(`earlyAccess.jobOverrides.${jobId}.displayTitle must be 120 characters or fewer.`);
          if (item.activatedAt !== undefined && (typeof item.activatedAt !== 'string' || Number.isNaN(Date.parse(item.activatedAt)))) {
            throw new Error(`earlyAccess.jobOverrides.${jobId}.activatedAt must be a valid ISO timestamp.`);
          }
          const prevItem = existingOverrides.find((prev: any) => prev && prev.jobId === jobId);
          const nextEnabled = item.enabled !== false;
          const activatedAt = nextEnabled
            ? (item.activatedAt || (prevItem?.enabled === true ? prevItem.activatedAt : undefined) || nowIso)
            : undefined;
          return {
            ...item,
            jobId,
            enabled: nextEnabled,
            ...(activatedAt ? { activatedAt } : {})
          };
        });
      }
      if (early.reminderSettings !== undefined) {
        const er = early.reminderSettings;
        if (!er || typeof er !== 'object' || Array.isArray(er)) throw new Error('earlyAccess.reminderSettings must be an object.');
        for (const field of ['enabled', 'notifyOnNewEarlyAccess', 'notifyBeforePublicRelease', 'inAppEnabled', 'emailEnabled', 'whatsappEnabled', 'smsEnabled'] as const) {
          if (er[field] !== undefined && typeof er[field] !== 'boolean') throw new Error(`earlyAccess.reminderSettings.${field} must be a boolean.`);
        }
        if (er.hoursBeforeRelease !== undefined && (!Number.isInteger(Number(er.hoursBeforeRelease)) || Number(er.hoursBeforeRelease) < 1 || Number(er.hoursBeforeRelease) > 168)) {
          throw new Error('earlyAccess.reminderSettings.hoursBeforeRelease must be a whole number between 1 and 168.');
        }
        if (er.customSubject !== undefined && (typeof er.customSubject !== 'string' || er.customSubject.length > 140)) {
          throw new Error('earlyAccess.reminderSettings.customSubject must be 140 characters or fewer.');
        }
        if (er.customMessage !== undefined && (typeof er.customMessage !== 'string' || er.customMessage.length > 400)) {
          throw new Error('earlyAccess.reminderSettings.customMessage must be 400 characters or fewer.');
        }
      }
    }

    if (updates.jobPosting?.tierReminderSettings !== undefined) {
      const tr = updates.jobPosting.tierReminderSettings;
      if (!tr || typeof tr !== 'object' || Array.isArray(tr)) {
        throw new Error('jobPosting.tierReminderSettings must be an object.');
      }
      for (const tierKey of ['vip', 'pinned', 'featured', 'urgent', 'future'] as const) {
        if (tr[tierKey] === undefined) continue;
        const cfg = tr[tierKey];
        if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
          throw new Error(`jobPosting.tierReminderSettings.${tierKey} must be an object.`);
        }
        for (const boolField of ['enabled', 'inAppEnabled', 'emailEnabled', 'whatsappEnabled', 'smsEnabled'] as const) {
          if (cfg[boolField] !== undefined && typeof cfg[boolField] !== 'boolean') {
            throw new Error(`jobPosting.tierReminderSettings.${tierKey}.${boolField} must be a boolean.`);
          }
        }
        if (cfg.daysBefore !== undefined && (!Number.isInteger(Number(cfg.daysBefore)) || Number(cfg.daysBefore) < 1 || Number(cfg.daysBefore) > 30)) {
          throw new Error(`jobPosting.tierReminderSettings.${tierKey}.daysBefore must be an integer between 1 and 30.`);
        }
      }
    }

    if (updates.subscriptionBundleDiscountPercent !== undefined) validateNonNegativeNumber(updates.subscriptionBundleDiscountPercent, 'subscriptionBundleDiscountPercent', 100);
    if (updates.subscriptionReminderSettings !== undefined) {
      const reminder = updates.subscriptionReminderSettings;
      if (!reminder || typeof reminder !== 'object' || Array.isArray(reminder)) throw new Error('subscriptionReminderSettings must be an object.');
      if (reminder.enabled !== undefined && typeof reminder.enabled !== 'boolean') throw new Error('subscriptionReminderSettings.enabled must be a boolean.');
      if (reminder.daysBefore !== undefined && (!Number.isInteger(Number(reminder.daysBefore)) || Number(reminder.daysBefore) < 1 || Number(reminder.daysBefore) > 30)) throw new Error('subscriptionReminderSettings.daysBefore must be a whole number between 1 and 30.');
      for (const boolField of ['inAppEnabled', 'emailEnabled', 'whatsappEnabled', 'smsEnabled'] as const) {
        if (reminder[boolField] !== undefined && typeof reminder[boolField] !== 'boolean') throw new Error(`subscriptionReminderSettings.${boolField} must be a boolean.`);
      }
      for (const daysField of ['inAppDaysBefore', 'emailDaysBefore', 'whatsappDaysBefore', 'smsDaysBefore'] as const) {
        if (reminder[daysField] !== undefined && (!Number.isInteger(Number(reminder[daysField])) || Number(reminder[daysField]) < 1 || Number(reminder[daysField]) > 30)) {
          throw new Error(`subscriptionReminderSettings.${daysField} must be a whole number between 1 and 30.`);
        }
      }
      if (reminder.providers !== undefined) {
        if (!reminder.providers || typeof reminder.providers !== 'object' || Array.isArray(reminder.providers)) throw new Error('subscriptionReminderSettings.providers must be an object.');
        const allowed: Record<string, string[]> = {
          Email: ['system', 'resend', 'sendgrid'],
          WhatsApp: ['system', 'qr-gateway', 'twilio', 'meta-cloud'],
          SMS: ['system', 'android-sim', 'twilio']
        };
        for (const channel of ['Email', 'WhatsApp', 'SMS']) {
          if (reminder.providers[channel] !== undefined && !allowed[channel].includes(String(reminder.providers[channel]))) {
            throw new Error(`subscriptionReminderSettings.providers.${channel} is not supported.`);
          }
        }
      }
    }
    if (updates.subscriptionFeatureCatalog !== undefined) {
      if (!Array.isArray(updates.subscriptionFeatureCatalog) || updates.subscriptionFeatureCatalog.length > SUBSCRIPTION_FEATURES.length) throw new Error(`subscriptionFeatureCatalog must contain no more than ${SUBSCRIPTION_FEATURES.length} supported features.`);
      const normalized = normalizeSubscriptionFeatureCatalog(updates.subscriptionFeatureCatalog);
      if (normalized.length !== updates.subscriptionFeatureCatalog.length) throw new Error('subscriptionFeatureCatalog contains an unsupported or duplicate feature ID.');
      for (const feature of normalized) {
        if (!feature.label || !feature.label.trim()) throw new Error('Every subscription feature requires a label.');
        validateNonNegativeNumber(feature.pricePkr, `subscriptionFeatureCatalog.${feature.id}.pricePkr`, 10000000);
      }
      updates.subscriptionFeatureCatalog = normalized;
    }
    if (Array.isArray(updates.subscriptionPackages)) {
      for (const pkg of updates.subscriptionPackages) {
        if (!pkg.id || typeof pkg.id !== 'string') {
          throw new Error('Each subscription package must have a valid string "id"');
        }
        if (pkg.pricePkr !== undefined) validateNonNegativeNumber(pkg.pricePkr, `subscriptionPackage.${pkg.id}.pricePkr`);
        if (pkg.bundleDiscountPercent !== undefined) validateNonNegativeNumber(pkg.bundleDiscountPercent, `subscriptionPackage.${pkg.id}.bundleDiscountPercent`, 100);
        if (pkg.targetPriceOverridePkr !== undefined && pkg.targetPriceOverridePkr !== null && pkg.targetPriceOverridePkr !== '') {
          validateNonNegativeNumber(pkg.targetPriceOverridePkr, `subscriptionPackage.${pkg.id}.targetPriceOverridePkr`, 10000000);
        }
        if (pkg.durationDays !== undefined) {
          const days = Number(pkg.durationDays);
          if (!Number.isInteger(days) || days <= 0) {
            throw new Error(`Subscription package "${pkg.id}" durationDays must be a positive integer`);
          }
        }
        if (pkg.cvBenefitsEnabled !== undefined && typeof pkg.cvBenefitsEnabled !== 'boolean') {
          throw new Error(`Subscription package "${pkg.id}" cvBenefitsEnabled must be a boolean`);
        }
        if (pkg.cvBenefitsDescription !== undefined && (typeof pkg.cvBenefitsDescription !== 'string' || pkg.cvBenefitsDescription.length > 240)) {
          throw new Error(`Subscription package "${pkg.id}" cvBenefitsDescription must be text up to 240 characters`);
        }
        if (pkg.cvBenefitsEnabled === true) {
          const benefits = pkg.cvBenefits || {};
          for (const field of ['cvCreateLimit', 'editLimit', 'pdfExportLimit', 'atsExportLimit', 'shareLimit']) {
            const value = Number(benefits[field] ?? 0);
            if (!Number.isInteger(value) || value < 0 || value > 10000) {
              throw new Error(`Subscription package "${pkg.id}" CV benefit ${field} must be a whole number from 0 to 10000`);
            }
          }
          if (benefits.premiumDesignIds !== undefined && (!Array.isArray(benefits.premiumDesignIds) || benefits.premiumDesignIds.length > 30 || benefits.premiumDesignIds.some((id: any) => typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)))) {
            throw new Error(`Subscription package "${pkg.id}" CV premiumDesignIds must be up to 30 valid design IDs.`);
          }
          if (benefits.noWatermark !== undefined && typeof benefits.noWatermark !== 'boolean') {
            throw new Error(`Subscription package "${pkg.id}" CV noWatermark must be a boolean`);
          }
        }
      }
    }

    if (updates.addons) {
      if (updates.addons.highlightColor !== undefined) validateNonNegativeNumber(updates.addons.highlightColor, 'addons.highlightColor');
      if (updates.addons.whatsappBlast !== undefined) validateNonNegativeNumber(updates.addons.whatsappBlast, 'addons.whatsappBlast');
      if (updates.addons.socialShare !== undefined) validateNonNegativeNumber(updates.addons.socialShare, 'addons.socialShare');
      if (updates.addons.extraWeekRate !== undefined) validateNonNegativeNumber(updates.addons.extraWeekRate, 'addons.extraWeekRate');
    }

    if (updates.cvBuilder) {
      const cv = updates.cvBuilder;
      for (const field of ['standardPdfExportPkr', 'pdfExportPkr', 'atsTextExportPkr', 'premiumAiOptimizerPkr', 'unlimitedTemplatesPkr'] as const) {
        if (cv[field] !== undefined) validateNonNegativeNumber(cv[field], `cvBuilder.${field}`, 10000000);
      }
      if (cv.freeCvLimit !== undefined && (!Number.isInteger(Number(cv.freeCvLimit)) || Number(cv.freeCvLimit) < 0 || Number(cv.freeCvLimit) > 10)) {
        throw new Error('cvBuilder.freeCvLimit must be a whole number between 0 and 10.');
      }
      if (cv.freeDesignLimit !== undefined && (!Number.isInteger(Number(cv.freeDesignLimit)) || Number(cv.freeDesignLimit) < 0 || Number(cv.freeDesignLimit) > 5)) {
        throw new Error('cvBuilder.freeDesignLimit must be a whole number between 0 and 5.');
      }
      if (cv.premiumCvLimit !== undefined && (!Number.isInteger(Number(cv.premiumCvLimit)) || Number(cv.premiumCvLimit) < 1 || Number(cv.premiumCvLimit) > 10)) {
        throw new Error('cvBuilder.premiumCvLimit must be a whole number between 1 and 10.');
      }
      if (cv.watermarkOpacity !== undefined && (!Number.isFinite(Number(cv.watermarkOpacity)) || Number(cv.watermarkOpacity) < 0.05 || Number(cv.watermarkOpacity) > 0.35)) {
        throw new Error('cvBuilder.watermarkOpacity must be between 0.05 and 0.35.');
      }
      if (cv.watermarkText !== undefined && (typeof cv.watermarkText !== 'string' || cv.watermarkText.length > 80)) {
        throw new Error('cvBuilder.watermarkText must be text with a maximum of 80 characters.');
      }
      for (const field of ['atsCompatibilityEnabled', 'aiWritingAssistantEnabled', 'pdfExportEnabled', 'atsTextExportEnabled', 'watermarkEnabled', 'watermarkFreeOnly'] as const) {
        if (cv[field] !== undefined && typeof cv[field] !== 'boolean') {
          throw new Error(`cvBuilder.${field} must be a boolean.`);
        }
      }
      if (cv.templates !== undefined) {
        if (!Array.isArray(cv.templates) || cv.templates.length > 5) throw new Error('cvBuilder.templates must be an array with no more than five designs.');
        const allowed = new Set(['modern', 'executive', 'tech', 'classic', 'ats']);
        const seen = new Set<string>();
        for (const template of cv.templates) {
          if (!template || typeof template !== 'object' || !allowed.has(String(template.id)) || seen.has(String(template.id))) {
            throw new Error('Each CV design must use a unique supported design ID.');
          }
          seen.add(String(template.id));
          if (template.name !== undefined && (typeof template.name !== 'string' || !template.name.trim() || template.name.length > 80)) throw new Error(`CV design ${template.id} name must contain 1 to 80 characters.`);
          if (template.enabled !== undefined && typeof template.enabled !== 'boolean') throw new Error(`CV design ${template.id} enabled must be a boolean.`);
          if (template.free !== undefined && typeof template.free !== 'boolean') throw new Error(`CV design ${template.id} free must be a boolean.`);
          if (template.pricePkr !== undefined) validateNonNegativeNumber(template.pricePkr, `cvBuilder.templates.${template.id}.pricePkr`, 10000000);
          for (const field of ['pdfExportEnabled', 'atsExportEnabled'] as const) {
            if (template[field] !== undefined && typeof template[field] !== 'boolean') throw new Error(`cvBuilder.templates.${template.id}.${field} must be a boolean.`);
          }
          if (template.exportWatermarkMode !== undefined && !['inherit', 'always', 'never'].includes(String(template.exportWatermarkMode))) {
            throw new Error(`cvBuilder.templates.${template.id}.exportWatermarkMode is invalid.`);
          }
          if (template.watermarkText !== undefined && (typeof template.watermarkText !== 'string' || template.watermarkText.length > 80)) {
            throw new Error(`cvBuilder.templates.${template.id}.watermarkText must be text up to 80 characters.`);
          }
          if (template.watermarkOpacity !== undefined) {
            const opacity = Number(template.watermarkOpacity);
            if (!Number.isFinite(opacity) || opacity < 0.05 || opacity > 0.35) throw new Error(`cvBuilder.templates.${template.id}.watermarkOpacity must be between 0.05 and 0.35.`);
          }
          if (template.editMode !== undefined && !['disabled', 'limited', 'unlimited'].includes(String(template.editMode))) throw new Error(`cvBuilder.templates.${template.id}.editMode is invalid.`);
          for (const field of ['cvCreateLimit', 'editLimit', 'pdfExportLimit', 'atsExportLimit', 'shareLimit'] as const) {
            if (template[field] !== undefined && (!Number.isInteger(Number(template[field])) || Number(template[field]) < 0 || Number(template[field]) > 1000)) throw new Error(`cvBuilder.templates.${template.id}.${field} must be a whole number from 0 to 1000.`);
          }
          if (template.shareEnabled !== undefined && typeof template.shareEnabled !== 'boolean') throw new Error(`cvBuilder.templates.${template.id}.shareEnabled must be a boolean.`);
        }
      }
      if (cv.packages !== undefined) {
        if (!Array.isArray(cv.packages) || cv.packages.length > 30) throw new Error('cvBuilder.packages must contain no more than 30 packages.');
        const seenPackageIds = new Set<string>();
        for (const pkg of cv.packages) {
          if (!pkg || typeof pkg.id !== 'string' || !pkg.id.trim() || seenPackageIds.has(pkg.id)) throw new Error('Each CV package must have a unique ID.');
          seenPackageIds.add(pkg.id);
          if (typeof pkg.name !== 'string' || !pkg.name.trim() || pkg.name.length > 80) throw new Error(`CV package ${pkg.id} needs a valid name.`);
          for (const field of ['pricePkr', 'durationDays', 'cvCreateLimit', 'editLimit', 'pdfExportLimit', 'atsExportLimit', 'shareLimit'] as const) {
            if (!Number.isInteger(Number(pkg[field])) || Number(pkg[field]) < (field === 'durationDays' ? 1 : 0) || Number(pkg[field]) > (field === 'durationDays' ? 3650 : field === 'pricePkr' ? 10000000 : 1000)) throw new Error(`CV package ${pkg.id} has an invalid ${field}.`);
          }
          if (pkg.noWatermark !== undefined && typeof pkg.noWatermark !== 'boolean') throw new Error(`CV package ${pkg.id} noWatermark must be a boolean.`);
          if (pkg.enabled !== undefined && typeof pkg.enabled !== 'boolean') throw new Error(`CV package ${pkg.id} enabled must be a boolean.`);
        }
      }
    }

    // Category fees update precedence without resurrecting deleted entries from stale current fields
    const hasJobCatsUpdate = Array.isArray(updates?.jobPosting?.categoryPostingFees);
    const hasLandingCatsUpdate = Array.isArray(updates?.landingPageConfig?.categoryPostingFees);
    let resolvedCategoryPostingFees: any[];

    if (hasJobCatsUpdate && hasLandingCatsUpdate) {
      const catMap = new Map<string, any>();
      for (const c of updates.landingPageConfig.categoryPostingFees) {
        if (c && c.categoryId) catMap.set(c.categoryId, { ...c });
      }
      for (const c of updates.jobPosting.categoryPostingFees) {
        if (c && c.categoryId) {
          catMap.set(c.categoryId, { ...(catMap.get(c.categoryId) || {}), ...c });
        }
      }
      resolvedCategoryPostingFees = sanitizeCategoryList(Array.from(catMap.values()));
    } else if (hasJobCatsUpdate) {
      resolvedCategoryPostingFees = sanitizeCategoryList(updates.jobPosting.categoryPostingFees);
    } else if (hasLandingCatsUpdate) {
      resolvedCategoryPostingFees = sanitizeCategoryList(updates.landingPageConfig.categoryPostingFees);
    } else if (Array.isArray(current.jobPosting?.categoryPostingFees)) {
      resolvedCategoryPostingFees = sanitizeCategoryList(current.jobPosting.categoryPostingFees);
    } else if (Array.isArray(current.landingPageConfig?.categoryPostingFees)) {
      resolvedCategoryPostingFees = sanitizeCategoryList(current.landingPageConfig.categoryPostingFees);
    } else {
      resolvedCategoryPostingFees = DEFAULT_CATEGORY_POSTING_FEES.map((c) => ({ ...c }));
    }

    const rawExemptUserEmails = Array.isArray(updates?.jobPosting?.exemptUserEmails)
      ? updates.jobPosting.exemptUserEmails
      : Array.isArray(updates?.exemptUserEmails)
      ? updates.exemptUserEmails
      : Array.isArray(updates?.landingPageConfig?.exemptUserEmails)
      ? updates.landingPageConfig.exemptUserEmails
      : current.jobPosting?.exemptUserEmails || current.landingPageConfig?.exemptUserEmails || [];
    const mergedExemptUserEmails = normalizeExemptEmailsList(rawExemptUserEmails);

    const resolvedIsFreeAllPostings =
      updates?.jobPosting?.isFreeAllPostings !== undefined
        ? Boolean(updates.jobPosting.isFreeAllPostings)
        : Boolean(current.jobPosting?.isFreeAllPostings);

    const resolvedGlobalDiscount =
      updates?.jobPosting?.globalDiscount !== undefined
        ? Math.min(100, Math.max(0, Number(updates.jobPosting.globalDiscount) || 0))
        : updates?.globalDiscount !== undefined
        ? Math.min(100, Math.max(0, Number(updates.globalDiscount) || 0))
        : Number(current.jobPosting?.globalDiscount ?? current.landingPageConfig?.globalDiscount ?? 0);

    const mergedRaw = deepMergePricing(current, {
      ...updates,
      currency: updates?.currency || current.currency || 'PKR',
      globalDiscount: resolvedGlobalDiscount,
      isFreeAllPostings: resolvedIsFreeAllPostings,
      jobPosting: {
        ...(current.jobPosting || {}),
        ...(updates?.jobPosting || {}),
        isFreeAllPostings: resolvedIsFreeAllPostings,
        globalDiscount: resolvedGlobalDiscount,
        categoryPostingFees: resolvedCategoryPostingFees,
        exemptUserEmails: mergedExemptUserEmails
      },
      landingPageConfig: {
        ...(current.landingPageConfig || {}),
        ...(updates?.landingPageConfig || {}),
        isFreeAllPostings: resolvedIsFreeAllPostings,
        globalDiscount: resolvedGlobalDiscount,
        categoryPostingFees: resolvedCategoryPostingFees,
        exemptUserEmails: mergedExemptUserEmails
      }
    });

    const hasPlacementMultipliersUpdate = Boolean(
      updates?.adPricingConfig?.placementMultipliers &&
      typeof updates.adPricingConfig.placementMultipliers === 'object'
    );
    const hasPlacementOptionsUpdate = Array.isArray(updates?.campaignCustomizationConfig?.placementOptions);

    if (mergedRaw.adPricingConfig?.placementMultipliers && Array.isArray(mergedRaw.campaignCustomizationConfig?.placementOptions)) {
      if (hasPlacementMultipliersUpdate) {
        const multiplierMap = mergedRaw.adPricingConfig.placementMultipliers;
        mergedRaw.campaignCustomizationConfig.placementOptions = mergedRaw.campaignCustomizationConfig.placementOptions.map((option: any) => {
          const nextMultiplier = Number(multiplierMap?.[option.id]);
          return Number.isFinite(nextMultiplier) && nextMultiplier > 0
            ? { ...option, multiplier: nextMultiplier }
            : option;
        });
      } else if (hasPlacementOptionsUpdate) {
        const nextMultipliers = { ...mergedRaw.adPricingConfig.placementMultipliers };
        for (const option of mergedRaw.campaignCustomizationConfig.placementOptions) {
          const nextMultiplier = Number(option?.multiplier);
          if (option?.id && Number.isFinite(nextMultiplier) && nextMultiplier > 0) {
            nextMultipliers[option.id] = nextMultiplier;
          }
        }
        mergedRaw.adPricingConfig.placementMultipliers = nextMultipliers;
      }
    }

    const updated = {
      ...mergedRaw,
      updatedAt: new Date().toISOString()
    };
    delete updated.isFirstRun;

    if (PricingRepository.useMongoBackend()) {
      PricingRepository.inFlightGetPromise = null;
      try {
        const coll = await PricingRepository.getCollection();
        const result = await withMongoTimeout<any>(
          coll.updateOne(
            { key: 'authoritative_pricing_config' },
            {
              $set: {
                key: 'authoritative_pricing_config',
                settings: updated,
                updatedAt: updated.updatedAt
              }
            },
            { upsert: true, maxTimeMS: 10000 }
          ),
          12000,
          'save authoritative pricing config',
          { collection: 'payment_settings', slowThresholdMs: 500 }
        );
        if (result && result.acknowledged === false) {
          throw new Error('Write not acknowledged by MongoDB');
        }
        PricingRepository.inFlightGetPromise = null;
        updated.isPersistedToMongo = true;
      } catch (err: any) {
        console.error('[PricingRepository] Failed to persist pricing to MongoDB:', err.message);
        throw new Error(`Durable persistence failed: ${err.message}`);
      }
    }

    // Do not write local JSON when running under isolated test mock collection
    if (!(process.env.IS_TEST === 'true' && PricingRepository.mockCollection !== null)) {
      Database.savePricing(updated);
    }
    PricingRepository.lastKnownGoodSettings = updated;
    PricingRepository.readRouteCache = { data: updated, fetchedAt: Date.now() };
    return updated;
  }

  /**
   * Calculates job posting price server-side using authoritative configuration.
   * Enforces plan enable/disable flags, category resolution, exemptions, add-ons, and discount safety.
   */
  /**
   * Applies the centralized service discount without stacking it on top of an
   * existing service/package discount. The larger single discount wins.
   */
  static resolvePaidServiceDiscount(
    pricing: any,
    service: 'jobPosting' | 'advertisement' | 'subscriptions' | 'cvBuilder' | 'earlyAccess' | 'addons',
    originalPrice: number,
    existingFinalPrice?: number
  ): { originalPrice: number; discountAmount: number; finalPrice: number; discountPercent: number; centralApplied: boolean } {
    const base = Math.max(0, Number(originalPrice) || 0);
    const existingFinal = Number.isFinite(Number(existingFinalPrice))
      ? Math.max(0, Math.min(base, Number(existingFinalPrice)))
      : base;
    const existingDiscount = Math.max(0, base - existingFinal);
    const config = pricing?.paidServiceDiscounts;
    const serviceConfig = config?.services?.[service];
    const percent = config?.enabled === true && serviceConfig?.enabled === true
      ? Math.min(99, Math.max(0, Number(serviceConfig.percent) || 0))
      : 0;
    const centralDiscount = Math.round(base * percent / 100);
    const centralApplied = centralDiscount > existingDiscount;
    const discountAmount = base > 0 ? Math.min(base - 1, Math.max(existingDiscount, centralDiscount)) : 0;
    return {
      originalPrice: base,
      discountAmount,
      finalPrice: Math.max(0, base - discountAmount),
      discountPercent: base > 0 ? Math.round((discountAmount / base) * 10000) / 100 : 0,
      centralApplied
    };
  }

  static async calculateJobPostingPrice(req: JobPriceCalculationRequest): Promise<{
    basePrice: number;
    addonsTotal: number;
    originalPrice: number;
    discountPercent: number;
    discountAmount: number;
    finalPrice: number;
    currency: string;
    breakdown: Array<{ name: string; amount: number }>;
  }> {
    const pricing = await this.get();
    const currency = pricing.currency || 'PKR';
    const breakdown: Array<{ name: string; amount: number }> = [];

    // 1. VIP Employer Exemption Check (100% Free)
    const exemptEmails: string[] = [
      ...(pricing.jobPosting?.exemptUserEmails || []),
      ...(pricing.landingPageConfig?.exemptUserEmails || [])
    ]
      .map((e: string) => String(e || '').toLowerCase().trim())
      .filter(Boolean);

    const userEmailClean = req.userEmail ? String(req.userEmail).toLowerCase().trim() : '';
    if (userEmailClean && exemptEmails.includes(userEmailClean)) {
      return {
        basePrice: 0,
        addonsTotal: 0,
        originalPrice: 0,
        discountPercent: 0,
        discountAmount: 0,
        finalPrice: 0,
        currency,
        breakdown: [
          { name: '👑 VIP Employer 100% Fee Exemption', amount: 0 }
        ]
      };
    }

    // 2. Master Free Mode Check
    const isMasterFree = Boolean(pricing.jobPosting?.isFreeAllPostings);

    // 3. Category Pricing Resolution without resurrecting deleted categories
    const hasConfiguredCategories =
      Array.isArray(pricing.jobPosting?.categoryPostingFees) ||
      Array.isArray(pricing.landingPageConfig?.categoryPostingFees);

    const rawCategoryFees = hasConfiguredCategories
      ? [
          ...(Array.isArray(pricing.jobPosting?.categoryPostingFees) ? pricing.jobPosting.categoryPostingFees : []),
          ...(Array.isArray(pricing.landingPageConfig?.categoryPostingFees) ? pricing.landingPageConfig.categoryPostingFees : [])
        ]
      : DEFAULT_CATEGORY_POSTING_FEES;

    const categoryMap = new Map<string, any>();
    for (const c of rawCategoryFees) {
      if (c && c.categoryId && !categoryMap.has(c.categoryId)) {
        categoryMap.set(c.categoryId, c);
      }
    }
    const categoryFees = Array.from(categoryMap.values());

    let baseStandardFee = pricing.jobPosting?.standardFeePkr ?? 1000;
    let categoryDiscountPercent = 0;
    let appliedCategoryName: string | null = null;

    const categoryKey = String(req.jobCategory || req.categoryId || '').toLowerCase().trim();
    if (categoryKey) {
      const aliasId = JOB_SECTOR_ALIAS_TO_CAT_ID[categoryKey];
      const match =
        categoryFees.find(
          (c: any) =>
            String(c.categoryId || '').toLowerCase().trim() === categoryKey ||
            String(c.categoryName || '').toLowerCase().trim() === categoryKey
        ) ||
        (aliasId
          ? categoryFees.find((c: any) => String(c.categoryId || '').toLowerCase().trim() === aliasId)
          : undefined);
      if (match) {
        appliedCategoryName = match.categoryName;
        if (match.isFree) {
          baseStandardFee = 0;
        } else if (typeof match.feePkr === 'number' && match.feePkr >= 0) {
          baseStandardFee = match.feePkr;
        }
        if (typeof match.discountPercent === 'number' && match.discountPercent > 0) {
          categoryDiscountPercent = Math.min(100, Math.max(0, match.discountPercent));
        }
      }
    } else if (req.government) {
      const match = categoryFees.find((c: any) => String(c.categoryId || '').includes('govt'));
      if (match) {
        appliedCategoryName = match.categoryName;
        baseStandardFee = match.isFree ? 0 : (match.feePkr ?? 0);
        if (typeof match.discountPercent === 'number' && match.discountPercent > 0) {
          categoryDiscountPercent = Math.min(100, Math.max(0, match.discountPercent));
        }
      }
    } else if (req.newspaper) {
      const match = categoryFees.find((c: any) => String(c.categoryId || '').includes('news'));
      if (match) {
        appliedCategoryName = match.categoryName;
        baseStandardFee = match.isFree ? 0 : (match.feePkr ?? 0);
        if (typeof match.discountPercent === 'number' && match.discountPercent > 0) {
          categoryDiscountPercent = Math.min(100, Math.max(0, match.discountPercent));
        }
      }
    }

    if (isMasterFree || (pricing.jobPosting?.freePostingAllowed && baseStandardFee === 0)) {
      baseStandardFee = 0;
    }

    // 4. Plan & Priority Tier Resolution with Enable/Disable Enforcement
    const isVip = Boolean(
      req.vipBundle ||
      req.priorityTier === 'vip_bundle' ||
      req.jobPlan === 'VIP Bundle'
    );
    const isPinnedTop = Boolean(
      req.pinnedTop ||
      req.priorityTier === 'featured_top' ||
      req.jobPlan === 'Top'
    );
    const isFeaturedOnly = Boolean(
      !isPinnedTop &&
      (req.priorityTier === 'featured' ||
        req.jobPlan === 'Featured' ||
        req.featured)
    );
    const isUrgent = Boolean(
      req.urgent ||
      req.priorityTier === 'urgent' ||
      req.jobPlan === 'Urgent'
    );
    const isFuture = Boolean(
      req.futureJob ||
      req.priorityTier === 'future_job' ||
      req.jobPlan === 'Future'
    );

    let basePrice = 0;

    if (isVip) {
      if (pricing.jobPosting?.enableVipBundle === false) {
        throw new Error('VIP Bundle job placement plan is currently disabled by administrator.');
      }
      basePrice = isMasterFree ? 0 : (pricing.jobPosting?.vipBundleFeePkr ?? 2500);
      breakdown.push({
        name: `${pricing.jobPosting?.vipBadgeText || '👑 VIP Ultimate Placement'} (Flat Fee)`,
        amount: basePrice
      });
    } else if (isPinnedTop) {
      if (pricing.jobPosting?.enableFeaturedTop === false) {
        throw new Error('Pinned Top job placement plan is currently disabled by administrator.');
      }
      const surcharge = isMasterFree ? 0 : (pricing.jobPosting?.featuredTopFeePkr ?? 1500);
      basePrice = baseStandardFee + surcharge;
      if (baseStandardFee > 0) {
        breakdown.push({
          name: appliedCategoryName ? `${appliedCategoryName} Base Rate` : 'Standard Listing Base',
          amount: baseStandardFee
        });
      }
      if (surcharge > 0) {
        breakdown.push({
          name: pricing.jobPosting?.pinnedBadgeText || pricing.jobPosting?.featuredBadgeText || '📌 Pinned Top #1 Surcharge',
          amount: surcharge
        });
      }
      if (basePrice === 0) {
        breakdown.push({ name: 'Pinned Top Placement (Free)', amount: 0 });
      }
    } else if (isFeaturedOnly) {
      if (pricing.jobPosting?.enableFeatured === false) {
        throw new Error('Featured job placement plan is currently disabled by administrator.');
      }
      const surcharge = isMasterFree ? 0 : (pricing.jobPosting?.featuredFeePkr ?? 1000);
      basePrice = baseStandardFee + surcharge;
      if (baseStandardFee > 0) {
        breakdown.push({
          name: appliedCategoryName ? `${appliedCategoryName} Base Rate` : 'Standard Listing Base',
          amount: baseStandardFee
        });
      }
      if (surcharge > 0) {
        breakdown.push({
          name: pricing.jobPosting?.featuredBadgeText || '⭐ Featured Placement Surcharge',
          amount: surcharge
        });
      }
      if (basePrice === 0) {
        breakdown.push({ name: 'Featured Placement (Free)', amount: 0 });
      }
    } else if (isUrgent) {
      if (pricing.jobPosting?.enableUrgent === false) {
        throw new Error('Urgent Hiring job placement plan is currently disabled by administrator.');
      }
      const surcharge = isMasterFree ? 0 : (pricing.jobPosting?.urgentFeePkr ?? 500);
      basePrice = baseStandardFee + surcharge;
      if (baseStandardFee > 0) {
        breakdown.push({
          name: appliedCategoryName ? `${appliedCategoryName} Base Rate` : 'Standard Listing Base',
          amount: baseStandardFee
        });
      }
      if (surcharge > 0) {
        breakdown.push({
          name: pricing.jobPosting?.urgentBadgeText || '🔥 Urgent Hiring Surcharge',
          amount: surcharge
        });
      }
      if (basePrice === 0) {
        breakdown.push({ name: 'Urgent Placement (Free)', amount: 0 });
      }
    } else if (isFuture) {
      if (pricing.jobPosting?.enableFutureJob === false) {
        throw new Error('Future Job Intake job placement plan is currently disabled by administrator.');
      }
      const surcharge = isMasterFree ? 0 : (pricing.jobPosting?.futureJobFeePkr ?? 800);
      basePrice = baseStandardFee + surcharge;
      if (baseStandardFee > 0) {
        breakdown.push({
          name: appliedCategoryName ? `${appliedCategoryName} Base Rate` : 'Standard Listing Base',
          amount: baseStandardFee
        });
      }
      if (surcharge > 0) {
        breakdown.push({
          name: pricing.jobPosting?.futureBadgeText || '🚀 Advance Intake Surcharge',
          amount: surcharge
        });
      }
      if (basePrice === 0) {
        breakdown.push({ name: 'Future Job Intake (Free)', amount: 0 });
      }
    } else {
      if (pricing.jobPosting?.enableStandard === false) {
        throw new Error('Standard job posting plan is currently disabled by administrator.');
      }
      basePrice = baseStandardFee;
      breakdown.push({
        name: appliedCategoryName ? `${appliedCategoryName} Base Rate` : 'Standard Listing Base',
        amount: basePrice
      });
    }

    // 5. Add-ons (using nullish coalescing ?? so explicit 0 is preserved)
    let addonsTotal = 0;
    if (req.highlightColor) {
      const addonFee = pricing.addons?.highlightColor ?? 1000;
      addonsTotal += addonFee;
      breakdown.push({ name: 'Highlight Color Accent', amount: addonFee });
    }
    if (req.whatsappBlast) {
      const addonFee = pricing.addons?.whatsappBlast ?? 3000;
      addonsTotal += addonFee;
      breakdown.push({ name: 'WhatsApp Broadcast to Candidates', amount: addonFee });
    }
    if (req.socialShare) {
      const addonFee = pricing.addons?.socialShare ?? 2000;
      addonsTotal += addonFee;
      breakdown.push({ name: 'Social Media Distribution', amount: addonFee });
    }

    const standardDays = pricing.jobPosting?.standardDurationDays ?? 30;
    const duration = Math.max(1, Math.min(180, req.durationDays || standardDays));
    if (duration > standardDays) {
      const extraWeeks = Math.ceil((duration - standardDays) / 7);
      const weeklyRate = pricing.addons?.extraWeekRate ?? pricing.jobPosting?.extraWeekRate ?? 500;
      const extraDurationFee = extraWeeks * weeklyRate;
      addonsTotal += extraDurationFee;
      breakdown.push({ name: `Extended Duration (${extraWeeks} extra week(s))`, amount: extraDurationFee });
    }

    // 6. Discounts
    let discountAmount = 0;
    const subtotal = basePrice + addonsTotal;

    if (categoryDiscountPercent > 0 && baseStandardFee > 0) {
      const catDiscount = Math.round(baseStandardFee * (categoryDiscountPercent / 100));
      discountAmount += catDiscount;
      breakdown.push({ name: `Category Discount (${categoryDiscountPercent}% Off Base)`, amount: -catDiscount });
    }

    const globalDiscount = Math.min(100, Math.max(0, pricing.jobPosting?.globalDiscount ?? 0));
    if (globalDiscount > 0 && subtotal > discountAmount) {
      const globalDiscountAmt = Math.round((subtotal - discountAmount) * (globalDiscount / 100));
      discountAmount += globalDiscountAmt;
      breakdown.push({ name: `Site-Wide Promotional Markdown (${globalDiscount}% Off)`, amount: -globalDiscountAmt });
    }

    const jobCentralDiscount = this.resolvePaidServiceDiscount(pricing, 'jobPosting', subtotal);
    const addonCentralDiscount = this.resolvePaidServiceDiscount(pricing, 'addons', addonsTotal);
    const bestCentralDiscount = Math.max(jobCentralDiscount.discountAmount, addonCentralDiscount.discountAmount);
    const centralApplied = bestCentralDiscount > discountAmount;
    const effectiveDiscountAmount = bestCentralDiscount > discountAmount && subtotal > 0
      ? Math.min(subtotal - 1, bestCentralDiscount)
      : discountAmount;
    const effectiveDiscountPercent = subtotal > 0 ? Math.round((effectiveDiscountAmount / subtotal) * 10000) / 100 : 0;
    if (centralApplied) {
      for (let i = breakdown.length - 1; i >= 0; i--) {
        if (/Category Discount|Site-Wide Promotional Markdown/.test(String(breakdown[i]?.name || ''))) breakdown.splice(i, 1);
      }
      if (effectiveDiscountAmount > 0) {
        const sourceLabel = addonCentralDiscount.discountAmount > jobCentralDiscount.discountAmount ? 'Paid Add-on' : 'Job Posting';
        breakdown.push({ name: `Central ${sourceLabel} Discount (${effectiveDiscountPercent}% effective)`, amount: -effectiveDiscountAmount });
      }
    }
    discountAmount = effectiveDiscountAmount;
    const finalPrice = Math.max(0, subtotal - discountAmount);

    return {
      basePrice,
      addonsTotal,
      originalPrice: subtotal,
      discountPercent: effectiveDiscountPercent,
      discountAmount,
      finalPrice,
      currency,
      breakdown
    };
  }

  /**
   * Calculates advertisement campaign cost server-side using active adPricingConfig & campaignConfig.
   */
  static async calculateAdPrice(req: AdPriceCalculationRequest): Promise<{
    basePrice: number;
    baseCost: number;
    placement: AdPlacement;
    durationUnit: AdDurationUnit;
    durationValue: number;
    durationHours: number;
    durationDays: number;
    durationDisplay: string;
    placementMultiplier: number;
    pageMultiplier: number;
    targetPages: AdTargetPage[];
    smsRecipientsCount: number;
    smsFee: number;
    isFreeOverride?: boolean;
    fixedPriceOverridePkr?: number;
    percentageUpliftPercent?: number;
    totalCostPkr: number;
    originalPrice: number;
    discountPercent: number;
    discountAmount: number;
    finalPrice: number;
    currency: string;
    breakdown: Array<{ name: string; amount: number }>;
  }> {
    const pricing = await this.get();
    const currency = pricing.currency || 'PKR';
    const adPricingConfig: AdPricingConfig = pricing.adPricingConfig || DEFAULT_AD_PRICING_CONFIG;
    const campaignConfig: CampaignCustomizationConfig =
      pricing.campaignCustomizationConfig || DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG;

    const validPlacements: AdPlacement[] = [
      'top-header',
      'top-header-mini-bar',
      'feed-inline',
      'sidebar',
      'popup-modal',
      'toast-float',
      'sms-broadcast',
      'promo-discount-banner',
      'dynamic-announcement-card'
    ];

    let resolvedPlacement: AdPlacement = 'top-header';
    const rawPlacement = typeof req?.placement === 'string' ? req.placement.trim() : '';
    if (validPlacements.includes(rawPlacement as AdPlacement)) {
      resolvedPlacement = rawPlacement as AdPlacement;
    } else if (req?.type === 'sms') {
      resolvedPlacement = 'sms-broadcast';
    } else if (rawPlacement === 'Top Banner' || rawPlacement === 'Banner') {
      resolvedPlacement = 'top-header';
    } else if (rawPlacement === 'Feed Ad') {
      resolvedPlacement = 'feed-inline';
    } else if (rawPlacement === 'Popup') {
      resolvedPlacement = 'popup-modal';
    } else if (rawPlacement === 'Featured Employer') {
      resolvedPlacement = 'sidebar';
    } else if (req?.type === 'popup') {
      resolvedPlacement = 'popup-modal';
    } else if (req?.type === 'notification') {
      resolvedPlacement = 'toast-float';
    } else if (req?.type === 'text') {
      resolvedPlacement = 'sidebar';
    }

    const placementOption = campaignConfig.placementOptions?.find((option) => option.id === resolvedPlacement);
    const isLandingCommercialPlacement = resolvedPlacement === 'promo-discount-banner' || resolvedPlacement === 'dynamic-announcement-card' || resolvedPlacement === 'top-header-mini-bar';
    if (placementOption?.isEnabled === false || (isLandingCommercialPlacement && !placementOption)) {
      const placementError: any = new Error('This campaign placement is currently disabled or unavailable. Please select another placement.');
      placementError.statusCode = 409;
      throw placementError;
    }
    if (isLandingCommercialPlacement) {
      const maxSlots = Number(placementOption?.maxConcurrentSlots || 0);
      if (!Number.isInteger(maxSlots) || maxSlots < 1 || maxSlots > 50) {
        const slotConfigError: any = new Error('This campaign placement does not have a valid slot limit configured by the administrator.');
        slotConfigError.statusCode = 409;
        throw slotConfigError;
      }
      const now = Date.now();
      let candidateAds: any[] = [];
      if (isMongoConfigured() && process.env.IS_TEST !== 'true') {
        const db = await getMongoDb();
        let cursor = db.collection('ads').find(
          { placement: resolvedPlacement, status: { $in: ['active', 'pending', 'pending_approval'] } },
          {
            maxTimeMS: 10000,
            projection: {
              _id: 0,
              placement: 1,
              status: 1,
              approvalStatus: 1,
              paymentStatus: 1,
              scheduledEndAt: 1,
              endDate: 1
            }
          }
        );
        // This is an unsorted find cursor; MongoDB only permits allowDiskUse for sorted finds.
        // No disk-spilling sort is needed for this bounded placement-capacity projection.
        candidateAds = await withMongoTimeout(
          cursor.toArray(),
          15000,
          'campaign slot capacity check',
          { cursor, collection: 'ads', slowThresholdMs: 300 }
        );
      } else {
        candidateAds = Database.getAds() || [];
      }
      const occupiedCount = (candidateAds || []).filter((ad: any) => {
        if (ad?.placement !== resolvedPlacement || !['active', 'pending', 'pending_approval'].includes(String(ad.status))) return false;
        if (ad.approvalStatus === 'Rejected' || ad.paymentStatus === 'Refunded') return false;
        const endValue = ad.scheduledEndAt || ad.endDate;
        if (endValue) {
          const endMs = new Date(String(endValue).replace(' ', 'T')).getTime();
          if (Number.isFinite(endMs) && endMs < now) return false;
        }
        return true;
      }).length;
      if (occupiedCount >= maxSlots) {
        const slotError: any = new Error('All campaign slots for this placement are currently reserved. Please try again when a slot becomes available.');
        slotError.statusCode = 409;
        throw slotError;
      }
    }

    const presetId =
      typeof req?.durationPresetId === 'string' && req.durationPresetId.trim()
        ? req.durationPresetId.trim()
        : typeof req?.selectedDurationId === 'string' && req.selectedDurationId.trim()
        ? req.selectedDurationId.trim()
        : undefined;

    const validUnits: AdDurationUnit[] = ['hours', 'days', 'weeks', 'months'];
    const rawUnit: AdDurationUnit =
      req?.durationUnit && validUnits.includes(req.durationUnit) ? req.durationUnit : 'days';
    const rawValue: number =
      req?.durationValue !== undefined && req?.durationValue !== null
        ? Number(req.durationValue)
        : req?.durationDays !== undefined && req?.durationDays !== null
        ? Number(req.durationDays)
        : 1;

    const durationPresetAliases: Record<string, string> = {
      '6h': 'flash-6h',
      '12h': 'halfday-12h',
      '24h': 'fullday-24h',
      '3d': 'weekend-3d',
      '1w': 'week-1w',
      '2w': 'biweekly-2w',
      '1m': 'month-1m',
      '2m': 'quarter-2m'
    };
    const canonicalPresetId = presetId ? (durationPresetAliases[presetId] || presetId) : undefined;
    if (canonicalPresetId && canonicalPresetId !== 'custom') {
      const selectedPreset = campaignConfig.durationPresets?.find((preset) => String(preset.id) === canonicalPresetId);
      if (!selectedPreset || selectedPreset.isEnabled === false) {
        const durationDisabledError: any = new Error('The selected campaign duration package is no longer enabled. Please choose an enabled duration.');
        durationDisabledError.statusCode = 400;
        throw durationDisabledError;
      }
    }
    if (canonicalPresetId === 'custom') {
      const customAllowedPlacements = campaignConfig.formRules?.allowCustomDateRangePlacementIds;
      const customAllowed = campaignConfig.formRules?.allowCustomDateRange === true &&
        placementOption?.isEnabled === true && placementOption?.isFreeOverride !== true &&
        Array.isArray(customAllowedPlacements) && customAllowedPlacements.includes(resolvedPlacement);
      if (!customAllowed) {
        const customDurationError: any = new Error('Custom campaign duration is not enabled for this placement by the administrator. Please select an enabled duration package.');
        customDurationError.statusCode = 400;
        throw customDurationError;
      }
    }
    const resolvedDuration = resolveCampaignDuration(presetId, rawUnit, rawValue, campaignConfig);
    if (canonicalPresetId && Array.isArray(placementOption.allowedDurationIds) && !placementOption.allowedDurationIds.includes(canonicalPresetId)) {
      const allowlistError: any = new Error('The selected duration package is not enabled for this ad placement.');
      allowlistError.statusCode = 400;
      throw allowlistError;
    }
    const resolvedDurationHours =
      resolvedDuration.unit === 'hours' ? resolvedDuration.value :
      resolvedDuration.unit === 'days' ? resolvedDuration.value * 24 :
      resolvedDuration.unit === 'weeks' ? resolvedDuration.value * 7 * 24 :
      resolvedDuration.value * 30 * 24;
    const minimumDurationHours = Math.max(1, Math.floor(Number(placementOption?.minDurationHours) || 1));
    if (!Number.isFinite(resolvedDurationHours) || resolvedDurationHours < minimumDurationHours) {
      const durationError: any = new Error(`The minimum campaign duration for this placement is ${minimumDurationHours} hour(s). Please choose a longer duration.`);
      durationError.statusCode = 400;
      throw durationError;
    }

    const resolvedTargetPages: AdTargetPage[] =
      Array.isArray(req?.targetPages) && req.targetPages.length > 0
        ? (req.targetPages
            .map((p) => (typeof p === 'string' ? p.trim() : ''))
            .filter(Boolean) as AdTargetPage[])
        : ['all'];
    if (resolvedTargetPages.length === 0) {
      resolvedTargetPages.push('all');
    }
    // feed-inline is physically rendered only inside the Jobs listings feed. Keep this
    // invariant even for older persisted placement configs that have no allowedPageIds.
    const allowedPages = resolvedPlacement === 'feed-inline'
      ? ['jobs']
      : (placementOption?.allowedPageIds?.length ? placementOption.allowedPageIds : undefined);
    if (allowedPages?.length && resolvedTargetPages.some((page) => !allowedPages.includes(page))) {
      const pageError: any = new Error('This placement is only available on the landing page jobs section. Please select the permitted page.');
      pageError.statusCode = 400;
      throw pageError;
    }

    const resolvedSmsRecipientsCount =
      resolvedPlacement === 'sms-broadcast' || req?.type === 'sms'
        ? Math.max(0, Math.round(Number(req?.smsRecipientsCount) || 0))
        : 0;

    const calc = calculateCampaignCost(
      adPricingConfig,
      resolvedDuration.unit,
      resolvedDuration.value,
      resolvedPlacement,
      resolvedTargetPages,
      resolvedSmsRecipientsCount,
      {
        campaignConfig,
        durationPresetId: presetId
      }
    );

    const breakdown: Array<{ name: string; amount: number }> = [];
    const placementLabel = getPlacementDisplayName(resolvedPlacement);
    const subtotal = Math.max(0, calc.totalCostPkr - calc.smsFee);
    const adDiscount = calc.isFreeOverride
      ? { originalPrice: calc.totalCostPkr, discountAmount: 0, finalPrice: 0, discountPercent: 0, centralApplied: false }
      : this.resolvePaidServiceDiscount(pricing, 'advertisement', calc.totalCostPkr);

    if (calc.isFreeOverride) {
      breakdown.push({
        name: `${placementLabel} (${calc.durationDisplay}) - Free Placement Override`,
        amount: 0
      });
    } else if (calc.fixedPriceOverridePkr && calc.fixedPriceOverridePkr > 0) {
      breakdown.push({
        name: `${placementLabel} (${calc.durationDisplay}) - Fixed Price Override`,
        amount: subtotal
      });
    } else {
      breakdown.push({
        name: `${placementLabel} (${calc.durationDisplay} @ ${calc.placementMultiplier}x placement, ${calc.pageMultiplier}x pages, ${calc.percentageUpliftPercent || 0}% uplift)`,
        amount: subtotal
      });
    }

    if (calc.smsFee > 0) {
      breakdown.push({
        name: `SMS Contacts Dispatch Fee (${resolvedSmsRecipientsCount} recipients)`,
        amount: calc.smsFee
      });
    }

    return {
      basePrice: calc.baseCost,
      baseCost: calc.baseCost,
      placement: resolvedPlacement,
      durationUnit: resolvedDuration.unit,
      durationValue: resolvedDuration.value,
      durationHours: calc.durationHours,
      durationDays: Math.max(1, Math.ceil(calc.durationHours / 24)),
      durationDisplay: calc.durationDisplay,
      placementMultiplier: calc.placementMultiplier,
      pageMultiplier: calc.pageMultiplier,
      targetPages: resolvedTargetPages,
      smsRecipientsCount: resolvedSmsRecipientsCount,
      smsFee: calc.smsFee,
      isFreeOverride: calc.isFreeOverride,
      fixedPriceOverridePkr: calc.fixedPriceOverridePkr,
      percentageUpliftPercent: calc.percentageUpliftPercent,
      totalCostPkr: adDiscount.finalPrice,
      originalPrice: calc.totalCostPkr,
      discountPercent: adDiscount.discountPercent,
      discountAmount: adDiscount.discountAmount,
      finalPrice: adDiscount.finalPrice,
      currency,
      breakdown: adDiscount.discountAmount > 0
        ? [...breakdown, { name: `Central Paid-Service Discount (${adDiscount.discountPercent}% Off)`, amount: -adDiscount.discountAmount }]
        : breakdown
    };
  }
}
