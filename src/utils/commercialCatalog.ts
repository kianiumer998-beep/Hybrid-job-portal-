import {
  AdPlacement,
  AdPricingConfig,
  AdTargetPage,
  CampaignCustomizationConfig,
  DEFAULT_AD_PRICING_CONFIG,
  calculateCampaignCost,
  getAllowedDurationPresetsForPlacement,
  getPlacementDisplayName
} from '../types/ad';
import { DEFAULT_JOB_POSTING_PRICING_CONFIG, JobPostingPricingConfig } from '../types/job';

export type CommercialCategoryId =
  | 'ads_campaigns'
  | 'job_posting'
  | 'alerts_early_access'
  | 'cv_career'
  | 'mega_packages';

export type CommercialItemKind = 'package' | 'feature' | 'placement' | 'job_tier';

export interface ActivatedCommercialItem {
  key: string;
  kind: CommercialItemKind;
  title: string;
  subtitle: string;
  badge?: string;
  pricePkr: number;
  isFree?: boolean;
  hasMultiplePlans?: boolean;
  durationLabel?: string;
  categoryId: CommercialCategoryId;
  packageId?: string;
  featureId?: string;
  placementId?: string;
  priorityTier?: 'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle';
}

function resolveCategoryFromFeatureIds(featureIds: string[], textCorpus: string, cvBenefitsEnabled?: boolean): CommercialCategoryId {
  if (featureIds.includes('campaign_credits') || /\b(campaign|banner|advert|promo|announcement|popup|toast)\b/i.test(textCorpus)) {
    return 'ads_campaigns';
  }
  if (featureIds.some((id) => id.endsWith('_job_posting') || id === 'candidate_premium_membership') || /\b(job post|job posting|candidate premium|membership|urgent|featured|pinned|vip.*post|future.*job|advance intake)\b/i.test(textCorpus)) {
    return 'job_posting';
  }
  if (featureIds.some((id) => ['whatsapp_alerts', 'sms_alerts', 'email_alerts', 'early_access'].includes(id)) || /\b(whatsapp|sms|email|alert|early access|instant)\b/i.test(textCorpus)) {
    return 'alerts_early_access';
  }
  if (featureIds.includes('cv_builder') || cvBenefitsEnabled === true || /\b(cv|resume|ats|watermark)\b/i.test(textCorpus)) {
    return 'cv_career';
  }
  return 'mega_packages';
}

export function computeAuthoritativeJobTierPricePkr(
  jp: JobPostingPricingConfig | null | undefined,
  priorityTier: 'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle',
  userEmail?: string | null
): number {
  const cfg = jp || DEFAULT_JOB_POSTING_PRICING_CONFIG;
  const cleanEmail = String(userEmail || '').toLowerCase().trim();
  if (cleanEmail && Array.isArray(cfg.exemptUserEmails)) {
    const isExempt = cfg.exemptUserEmails.some((e) => String(e || '').toLowerCase().trim() === cleanEmail);
    if (isExempt) return 0;
  }
  const isMasterFree = Boolean(cfg.isFreeAllPostings);
  if (isMasterFree) return 0;

  let baseStandardFee = Number(cfg.standardFeePkr ?? 1000);
  if (cfg.freePostingAllowed && baseStandardFee === 0) {
    baseStandardFee = 0;
  }

  let basePrice = 0;
  if (priorityTier === 'vip_bundle') {
    basePrice = Number(cfg.vipBundleFeePkr ?? 2500);
  } else if (priorityTier === 'featured_top') {
    basePrice = baseStandardFee + Number(cfg.featuredTopFeePkr ?? 1500);
  } else if (priorityTier === 'featured') {
    basePrice = baseStandardFee + Number(cfg.featuredFeePkr ?? 1000);
  } else if (priorityTier === 'urgent') {
    basePrice = baseStandardFee + Number(cfg.urgentFeePkr ?? 500);
  } else if (priorityTier === 'future_job') {
    basePrice = baseStandardFee + Number(cfg.futureJobFeePkr ?? 800);
  } else {
    basePrice = baseStandardFee;
  }

  const globalDiscount = Math.min(100, Math.max(0, Number(cfg.globalDiscount ?? 0)));
  let discountAmount = 0;
  if (globalDiscount > 0 && basePrice > 0) {
    discountAmount = Math.round(basePrice * (globalDiscount / 100));
  }

  return Math.max(0, Math.round(basePrice - discountAmount));
}

export function buildActivatedCommercialCatalog(params: {
  subscriptionPackages?: any[];
  subscriptionFeatureCatalog?: any[];
  campaignConfig?: CampaignCustomizationConfig | null;
  pricingConfig?: AdPricingConfig | null;
  jobPostingPricing?: JobPostingPricingConfig | null;
}): ActivatedCommercialItem[] {
  const items: ActivatedCommercialItem[] = [];
  const pkgs = Array.isArray(params.subscriptionPackages) ? params.subscriptionPackages : [];
  const features = Array.isArray(params.subscriptionFeatureCatalog) ? params.subscriptionFeatureCatalog : [];
  const campaignConfig = params.campaignConfig;
  const adPricing = params.pricingConfig || DEFAULT_AD_PRICING_CONFIG;
  const jp = params.jobPostingPricing || DEFAULT_JOB_POSTING_PRICING_CONFIG;

  // 1. Activated Subscription Packages
  for (const pkg of pkgs) {
    if (!pkg || pkg.enabled !== true || !pkg.id) continue;
    const featureIds = Array.isArray(pkg.featureIds) ? pkg.featureIds.map(String) : [];
    const corpus = [pkg.name, pkg.badge, pkg.cvBenefitsDescription, ...(pkg.features || []), ...(pkg.featureLabels || [])]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    const pricePkr = Number(pkg.displayPricePkr ?? pkg.pricePkr ?? 0);
    const featurePreview = Array.isArray(pkg.featureLabels) && pkg.featureLabels.length > 0
      ? pkg.featureLabels.slice(0, 2).join(' · ')
      : Array.isArray(pkg.features) && pkg.features.length > 0
      ? pkg.features.slice(0, 2).join(' · ')
      : `${Number(pkg.durationDays || 30)} days subscription access`;

    items.push({
      key: `pkg:${String(pkg.id)}`,
      kind: 'package',
      title: String(pkg.name || pkg.id),
      subtitle: featurePreview,
      badge: pkg.badge ? String(pkg.badge) : 'Package',
      pricePkr: Number.isFinite(pricePkr) ? pricePkr : 0,
      isFree: pricePkr === 0,
      durationLabel: `${Number(pkg.durationDays || 30)} days`,
      categoryId: featureIds.length > 1 ? 'mega_packages' : resolveCategoryFromFeatureIds(featureIds, corpus, pkg.cvBenefitsEnabled === true),
      packageId: String(pkg.id)
    });
  }

  // 2. Activated Individual Subscription Features
  for (const feat of features) {
    if (!feat || feat.enabled !== true || !feat.id) continue;
    const pricePkr = Number(feat.pricePkr || 0);
    if (!Number.isFinite(pricePkr) || pricePkr <= 0) continue;
    const featureId = String(feat.id);
    const categoryId = resolveCategoryFromFeatureIds([featureId], String(feat.label || '').toLowerCase());
    items.push({
      key: `feature:${featureId}`,
      kind: 'feature',
      title: String(feat.label || featureId),
      subtitle: feat.includedSlots > 0
        ? `Includes ${feat.includedSlots} slot${feat.includedSlots > 1 ? 's' : ''} (${Number(feat.slotDurationDays || 30)}d)`
        : `Standalone activation · ${Number(feat.durationDays || 30)} days`,
      badge: 'Single Plan',
      pricePkr,
      durationLabel: `${Number(feat.durationDays || 30)} days`,
      categoryId,
      packageId: `feature:${featureId}`,
      featureId
    });
  }

  // 3. Activated Ad & Banner Placements
  if (campaignConfig && Array.isArray(campaignConfig.placementOptions)) {
    const durationPresets = Array.isArray(campaignConfig.durationPresets) ? campaignConfig.durationPresets : [];
    for (const opt of campaignConfig.placementOptions) {
      if (!opt || opt.isEnabled !== true || !opt.id) continue;
      const allowedPresets = getAllowedDurationPresetsForPlacement(durationPresets, opt);
      if (allowedPresets.length === 0) continue;
      const defaultTargetPages: AdTargetPage[] =
        Array.isArray(opt.allowedPageIds) && opt.allowedPageIds.length > 0 ? (opt.allowedPageIds as AdTargetPage[]) : ['jobs'];
      const prices = allowedPresets.map((preset: any) => {
        const calc = calculateCampaignCost(
          adPricing,
          preset.unit,
          Number(preset.value || 1),
          opt.id as AdPlacement,
          defaultTargetPages,
          0,
          { campaignConfig, durationPresetId: preset.id }
        );
        return Number(calc.totalCostPkr || 0);
      });
      const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
      items.push({
        key: `placement:${String(opt.id)}`,
        kind: 'placement',
        title: String(opt.name || getPlacementDisplayName(opt.id as AdPlacement)),
        subtitle: String(opt.description || `${allowedPresets.length} duration plan${allowedPresets.length === 1 ? '' : 's'} enabled`),
        badge: opt.badge ? String(opt.badge) : 'Ad Placement',
        pricePkr: minPrice,
        isFree: minPrice === 0,
        hasMultiplePlans: allowedPresets.length > 1,
        durationLabel: `${allowedPresets.length} plan${allowedPresets.length === 1 ? '' : 's'}`,
        categoryId: 'ads_campaigns',
        placementId: String(opt.id)
      });
    }
  }

  // 4. Activated Job Posting Priority Tiers
  const tierDefs: Array<{
    key: string;
    priorityTier: 'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle';
    enabled: boolean;
    title: string;
    subtitle: string;
    badge?: string;
    pricePkr: number;
    days: number;
  }> = [
    {
      key: 'job_tier:standard',
      priorityTier: 'standard',
      enabled: jp.enableStandard !== false,
      title: 'Standard Job Post',
      subtitle: jp.standardDescription || 'Listed in main live job feed',
      badge: 'Job Post',
      pricePkr: computeAuthoritativeJobTierPricePkr(jp, 'standard'),
      days: Number(jp.standardDurationDays || 30)
    },
    {
      key: 'job_tier:urgent',
      priorityTier: 'urgent',
      enabled: jp.enableUrgent !== false,
      title: 'Urgent Job Post',
      subtitle: jp.urgentDescription || 'Priority urgent hiring highlight',
      badge: jp.urgentBadgeText || 'Urgent Tier',
      pricePkr: computeAuthoritativeJobTierPricePkr(jp, 'urgent'),
      days: Number(jp.urgentDurationDays || 15)
    },
    {
      key: 'job_tier:featured',
      priorityTier: 'featured',
      enabled: jp.enableFeatured !== false,
      title: 'Featured Job Post',
      subtitle: jp.featuredDescription || 'Highlighted featured placement on homepage',
      badge: jp.featuredBadgeText || 'Featured Tier',
      pricePkr: computeAuthoritativeJobTierPricePkr(jp, 'featured'),
      days: Number(jp.featuredDurationDays || 30)
    },
    {
      key: 'job_tier:featured_top',
      priorityTier: 'featured_top',
      enabled: jp.enableFeaturedTop !== false,
      title: 'Pinned Top #1 Job Post',
      subtitle: jp.featuredTopDescription || 'Locks top slot on homepage & search results',
      badge: jp.pinnedBadgeText || 'Pinned Top',
      pricePkr: computeAuthoritativeJobTierPricePkr(jp, 'featured_top'),
      days: Number(jp.featuredTopDurationDays || 30)
    },
    {
      key: 'job_tier:future_job',
      priorityTier: 'future_job',
      enabled: jp.enableFutureJob !== false,
      title: 'Future Job (Advance Intake)',
      subtitle: jp.futureJobDescription || 'Upcoming hiring pipeline slot',
      badge: jp.futureBadgeText || 'Future Job',
      pricePkr: computeAuthoritativeJobTierPricePkr(jp, 'future_job'),
      days: Number(jp.futureJobDurationDays || 60)
    },
    {
      key: 'job_tier:vip_bundle',
      priorityTier: 'vip_bundle',
      enabled: jp.enableVipBundle !== false,
      title: 'VIP Ultimate Job Bundle',
      subtitle: jp.vipBundleDescription || 'Top Pinned + Urgent + Featured highlight',
      badge: jp.vipBadgeText || 'VIP Bundle',
      pricePkr: computeAuthoritativeJobTierPricePkr(jp, 'vip_bundle'),
      days: Number(jp.vipBundleDurationDays || 45)
    }
  ];

  for (const tier of tierDefs) {
    if (!tier.enabled) continue;
    items.push({
      key: tier.key,
      kind: 'job_tier',
      title: tier.title,
      subtitle: tier.subtitle,
      badge: tier.badge,
      pricePkr: Number.isFinite(tier.pricePkr) ? tier.pricePkr : 0,
      isFree: tier.pricePkr === 0,
      durationLabel: `${tier.days} days`,
      categoryId: 'job_posting',
      priorityTier: tier.priorityTier
    });
  }

  return items;
}
