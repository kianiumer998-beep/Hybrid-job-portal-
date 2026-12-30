import { UserAccount } from '../types/job';

export type CommercialCategoryId =
  | 'ads_campaigns'
  | 'job_posting'
  | 'alerts_early_access'
  | 'membership_plans'
  | 'cv_career'
  | 'mega_packages'
  | 'all_enabled';

export type ModalHubFilterTab =
  | 'all'
  | 'subscriptions_alerts'
  | 'membership'
  | 'ads_jobs'
  | 'cv_tools';

export type AdSubOption = 'all' | 'campaign_ads' | 'banners' | 'advertisements';
export type AlertChannelKey = 'whatsapp' | 'email' | 'sms';
export type AlertSubOption = 'all' | AlertChannelKey | 'early_access';
export type MembershipSubOption = 'all' | 'early_access' | 'candidate_premium_membership';
export type JobPriorityTierId =
  | 'standard'
  | 'urgent'
  | 'featured'
  | 'featured_top'
  | 'future_job'
  | 'vip_bundle';
export type JobTierFilterOption = 'all' | JobPriorityTierId;

export const AD_PLACEMENT_GROUP_MAP: Record<string, Exclude<AdSubOption, 'all'>> = {
  'feed-inline': 'campaign_ads',
  'popup-modal': 'campaign_ads',
  'toast-float': 'campaign_ads',
  'sms-broadcast': 'campaign_ads',
  'top-header': 'banners',
  'top-header-mini-bar': 'banners',
  'promo-discount-banner': 'banners',
  sidebar: 'advertisements',
  'dynamic-announcement-card': 'advertisements'
};

export const AD_PLACEMENT_SHORT_LABELS: Record<string, string> = {
  'top-header': 'Top Header Banner',
  'top-header-mini-bar': 'Mini Scrolling Bar',
  'feed-inline': 'Inline Feed Ad',
  'promo-discount-banner': 'Promo Banner',
  'dynamic-announcement-card': 'Announcement Card',
  'popup-modal': 'Pop-up Modal',
  'toast-float': 'Floating Toast',
  sidebar: 'Sidebar Card',
  'sms-broadcast': 'SMS Broadcast'
};

export function getPlacementShortLabel(placementId: string, fallbackName?: string): string {
  const mapped = AD_PLACEMENT_SHORT_LABELS[String(placementId || '')];
  if (mapped) return mapped;
  const clean = String(fallbackName || '').trim();
  if (clean) return clean.length > 22 ? `${clean.slice(0, 20).trim()}…` : clean;
  return String(placementId || 'Ad Slot')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export const JOB_TIER_MAP: Record<
  string,
  {
    priorityTier: JobPriorityTierId;
    featureId: string;
    shortLabel: string;
  }
> = {
  standard: { priorityTier: 'standard', featureId: 'premium_job_posting', shortLabel: 'Standard' },
  urgent: { priorityTier: 'urgent', featureId: 'urgent_job_posting', shortLabel: 'Urgent' },
  featured: { priorityTier: 'featured', featureId: 'featured_job_posting', shortLabel: 'Featured' },
  pinned: { priorityTier: 'featured_top', featureId: 'pinned_job_posting', shortLabel: 'Pinned #1' },
  featured_top: { priorityTier: 'featured_top', featureId: 'pinned_job_posting', shortLabel: 'Pinned #1' },
  future: { priorityTier: 'future_job', featureId: 'future_job_posting', shortLabel: 'Future' },
  future_job: { priorityTier: 'future_job', featureId: 'future_job_posting', shortLabel: 'Future' },
  vip: { priorityTier: 'vip_bundle', featureId: 'vip_job_posting', shortLabel: 'VIP Bundle' },
  vip_bundle: { priorityTier: 'vip_bundle', featureId: 'vip_job_posting', shortLabel: 'VIP Bundle' }
};

export function getPackageTextCorpus(pkg: any): string {
  return [
    pkg?.name,
    pkg?.badge,
    pkg?.cvBenefitsDescription,
    ...(Array.isArray(pkg?.features) ? pkg.features : []),
    ...(Array.isArray(pkg?.featureLabels) ? pkg.featureLabels : [])
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function resolveRequestedFeatureId(rawFeatureId?: string): string | undefined {
  if (!rawFeatureId) return undefined;
  if (rawFeatureId.startsWith('job_tier:')) {
    const key = rawFeatureId.slice('job_tier:'.length);
    return JOB_TIER_MAP[key]?.featureId || rawFeatureId;
  }
  return rawFeatureId;
}

export function resolveRequestedJobPriorityTier(rawFeatureId?: string): JobPriorityTierId | undefined {
  if (!rawFeatureId) return undefined;
  if (rawFeatureId.startsWith('job_tier:')) {
    const key = rawFeatureId.slice('job_tier:'.length);
    return JOB_TIER_MAP[key]?.priorityTier;
  }
  const found = Object.values(JOB_TIER_MAP).find((entry) => entry.featureId === rawFeatureId);
  return found?.priorityTier;
}

export function resolveInitialModalTarget(options: {
  initialCategory?: CommercialCategoryId;
  initialFeatureId?: string;
  initialPlacement?: string;
}): {
  category: CommercialCategoryId;
  alertSubOption: AlertSubOption;
  membershipSubOption: MembershipSubOption;
  adSubOption: AdSubOption;
} {
  const { initialCategory, initialFeatureId, initialPlacement } = options;
  const resolvedFeature = resolveRequestedFeatureId(initialFeatureId);
  const adSubOption: AdSubOption = initialPlacement
    ? AD_PLACEMENT_GROUP_MAP[initialPlacement] || 'all'
    : 'all';

  if (
    resolvedFeature === 'early_access' ||
    resolvedFeature === 'candidate_premium_membership' ||
    initialCategory === 'membership_plans'
  ) {
    return {
      category: 'membership_plans',
      alertSubOption: 'all',
      membershipSubOption:
        resolvedFeature === 'early_access'
          ? 'early_access'
          : resolvedFeature === 'candidate_premium_membership'
          ? 'candidate_premium_membership'
          : 'all',
      adSubOption
    };
  }

  const alertSubOption: AlertSubOption =
    resolvedFeature === 'whatsapp_alerts'
      ? 'whatsapp'
      : resolvedFeature === 'sms_alerts'
      ? 'sms'
      : resolvedFeature === 'email_alerts'
      ? 'email'
      : 'all';

  return {
    category: initialCategory || 'mega_packages',
    alertSubOption,
    membershipSubOption: 'all',
    adSubOption
  };
}

export function getPackageCategories(pkg: any): Set<CommercialCategoryId> {
  const cats = new Set<CommercialCategoryId>();
  const featureIds: string[] = Array.isArray(pkg?.featureIds)
    ? pkg.featureIds.map((id: any) => String(id)).filter((id: string) => id && id !== '__no_features__')
    : [];
  const hasExplicitFeatures = featureIds.length > 0;
  const corpus = hasExplicitFeatures ? '' : getPackageTextCorpus(pkg);

  if (
    featureIds.includes('campaign_credits') ||
    (!hasExplicitFeatures && /\b(campaign|banner|advert|promo|announcement|popup|toast)\b/i.test(corpus))
  ) {
    cats.add('ads_campaigns');
  }

  if (
    featureIds.some((id) => id.endsWith('_job_posting')) ||
    (!hasExplicitFeatures &&
      /\b(job post|job posting|urgent|featured|pinned|vip.*post|future.*job|advance intake)\b/i.test(corpus))
  ) {
    cats.add('job_posting');
  }

  if (
    featureIds.some((id) => ['whatsapp_alerts', 'sms_alerts', 'email_alerts'].includes(id)) ||
    (!hasExplicitFeatures && /\b(whatsapp|sms|email|job alert|instant alert|alerts)\b/i.test(corpus))
  ) {
    cats.add('alerts_early_access');
  }

  if (
    featureIds.some((id) => ['early_access', 'candidate_premium_membership'].includes(id)) ||
    (!hasExplicitFeatures && /\b(early access|candidate premium|premium membership|membership)\b/i.test(corpus))
  ) {
    cats.add('membership_plans');
  }

  if (
    featureIds.includes('cv_builder') ||
    pkg?.cvBenefitsEnabled === true ||
    (!hasExplicitFeatures && /\b(cv|resume|ats|watermark)\b/i.test(corpus))
  ) {
    cats.add('cv_career');
  }

  if (!pkg?.isIndividualFeature) {
    cats.add('mega_packages');
  }

  cats.add('all_enabled');
  return cats;
}

const ALERT_CHANNEL_FEATURE_ID: Record<AlertChannelKey, 'whatsapp_alerts' | 'email_alerts' | 'sms_alerts'> = {
  whatsapp: 'whatsapp_alerts',
  email: 'email_alerts',
  sms: 'sms_alerts'
};

export function isCatalogPackageEligibleByPricing(pkg: any, pricingData: any): boolean {
  if (!pkg || pkg.enabled === false) return false;
  if (pkg.pricingMode !== 'catalog') return true;
  const fids: string[] = Array.isArray(pkg.featureIds)
    ? pkg.featureIds.map(String).filter((id: string) => id && id !== '__no_features__')
    : [];
  if (fids.length === 0) return false;
  const catalog: any[] = Array.isArray(pricingData?.subscriptionFeatureCatalog)
    ? pricingData.subscriptionFeatureCatalog
    : [];
  if (catalog.length === 0) return true;
  return fids.every((fid) => {
    const entry = catalog.find((item) => item?.id === fid);
    return !entry || entry.enabled === true;
  });
}

export function hasEnabledPricingPackageForAlertChannel(
  channel: AlertChannelKey,
  pricingData: any
): boolean {
  const rawPackages: any[] = Array.isArray(pricingData?.subscriptionPackages)
    ? pricingData.subscriptionPackages
    : [];
  const featureId = ALERT_CHANNEL_FEATURE_ID[channel];
  return rawPackages.some((pkg) => {
    if (!isCatalogPackageEligibleByPricing(pkg, pricingData)) return false;
    const fids: string[] = Array.isArray(pkg.featureIds)
      ? pkg.featureIds.map(String).filter((id: string) => id && id !== '__no_features__')
      : [];
    if (fids.includes(featureId)) return true;
    return fids.length === 0 && matchesAlertSubOption(pkg, channel);
  });
}

/**
 * Resolves channel availability for the commercial plans modal:
 * whenever Admin explicitly enables a channel in subscriptionFeatureCatalog
 * OR enables a commercial package for that channel in subscriptionPackages,
 * the modal keeps that channel & its packages visible even if the global
 * broadcast feature flag (FeatureFlagsRepository) defaults to false.
 */
export function resolveModalChannelAvailability(
  pricingData: any,
  channelAvailability?: { email?: boolean; whatsapp?: boolean; sms?: boolean }
): { email: boolean; whatsapp: boolean; sms: boolean } {
  const catalog: any[] = Array.isArray(pricingData?.subscriptionFeatureCatalog)
    ? pricingData.subscriptionFeatureCatalog
    : [];

  const resolveChannel = (ch: AlertChannelKey): boolean => {
    const featureId = ALERT_CHANNEL_FEATURE_ID[ch];
    const entry = catalog.find((item) => item?.id === featureId);
    if (entry?.enabled === true || hasEnabledPricingPackageForAlertChannel(ch, pricingData)) {
      return true;
    }
    if (channelAvailability && typeof channelAvailability[ch] === 'boolean') {
      return Boolean(channelAvailability[ch]);
    }
    if (entry && entry.enabled === false) {
      return false;
    }
    return true;
  };

  return {
    whatsapp: resolveChannel('whatsapp'),
    email: resolveChannel('email'),
    sms: resolveChannel('sms')
  };
}

export function isAlertChannelEnabledByAdmin(
  channel: AlertChannelKey,
  pricingData: any,
  channelAvailability?: { email?: boolean; whatsapp?: boolean; sms?: boolean }
): boolean {
  if (channelAvailability && channelAvailability[channel] === false) {
    return false;
  }
  const catalog: any[] = Array.isArray(pricingData?.subscriptionFeatureCatalog)
    ? pricingData.subscriptionFeatureCatalog
    : [];
  const featureId = ALERT_CHANNEL_FEATURE_ID[channel];
  const entry = catalog.find((item) => item?.id === featureId);
  if (entry?.enabled === true || hasEnabledPricingPackageForAlertChannel(channel, pricingData)) {
    return true;
  }
  if (entry && entry.enabled === false) {
    return false;
  }
  return true;
}

export type AllEnabledSubFilter =
  | 'all'
  | 'alerts_early_access'
  | 'whatsapp'
  | 'email'
  | 'sms'
  | 'membership_plans'
  | 'ads_campaigns'
  | 'job_posting'
  | 'cv_career'
  | 'mega_packages';

export function matchesAllEnabledSubFilter(pkg: any, filter: AllEnabledSubFilter): boolean {
  if (!filter || filter === 'all') return true;
  if (filter === 'whatsapp' || filter === 'email' || filter === 'sms') {
    return matchesAlertSubOption(pkg, filter);
  }
  return getPackageCategories(pkg).has(filter);
}

/**
 * Resolve the customer-facing package price from the authoritative pricing mode.
 * Fixed/manual plans must prefer configuredPricePkr over stale legacy pricePkr.
 * Catalog plans must prefer the server-computed pricePkr.
 */
export function resolveCommercialPackagePrice(pkg: any): number {
  const fields = pkg?.pricingMode === 'catalog'
    ? [pkg?.pricePkr, pkg?.displayPricePkr, pkg?.configuredPricePkr]
    : [pkg?.configuredPricePkr, pkg?.displayPricePkr, pkg?.pricePkr];
  for (const value of fields) {
    if (value === undefined || value === null || value === '') continue;
    const amount = Number(value);
    if (Number.isFinite(amount) && amount >= 0) return Math.round(amount);
  }
  return 0;
}

export function deduplicateCommercialPackages(packages: any[]): any[] {
  const list = Array.isArray(packages) ? packages.filter(Boolean) : [];
  const seenIds = new Set<string>();
  const explicitSingleFeatureKeys = new Set<string>();

  for (const pkg of list) {
    if (pkg.isIndividualFeature) continue;
    const fids: string[] = Array.isArray(pkg.featureIds)
      ? pkg.featureIds.map(String).filter((id: string) => id && id !== '__no_features__')
      : [];
    if (fids.length === 1) {
      const price = resolveCommercialPackagePrice(pkg);
      const days = Math.round(Number(pkg.durationDays || 30));
      explicitSingleFeatureKeys.add(`${fids[0]}::${price}::${days}`);
    }
  }

  const deduped: any[] = [];
  for (const pkg of list) {
    const pkgId = String(pkg.id || '');
    if (pkgId && seenIds.has(pkgId)) continue;

    if (pkg.isIndividualFeature && pkgId.startsWith('feature:')) {
      const fid = String(pkg.featureIds?.[0] || pkgId.slice('feature:'.length));
      const price = resolveCommercialPackagePrice(pkg);
      const days = Math.round(Number(pkg.durationDays || 30));
      if (explicitSingleFeatureKeys.has(`${fid}::${price}::${days}`)) {
        continue;
      }
    }

    if (pkgId) seenIds.add(pkgId);
    deduped.push(pkg);
  }
  return deduped;
}

export function filterAdminEligiblePackages(
  packages: any[],
  pricingData: any,
  channelAvailability?: { email?: boolean; whatsapp?: boolean; sms?: boolean }
): any[] {
  const alertFeatureToChannel: Record<string, AlertChannelKey> = {
    whatsapp_alerts: 'whatsapp',
    email_alerts: 'email',
    sms_alerts: 'sms'
  };

  return deduplicateCommercialPackages(packages).filter((pkg) => {
    if (!isCatalogPackageEligibleByPricing(pkg, pricingData)) return false;
    const featureIds: string[] = Array.isArray(pkg.featureIds)
      ? pkg.featureIds.map(String).filter((id: string) => id && id !== '__no_features__')
      : [];
    if (featureIds.length === 0) return true;

    const alertFeatures = featureIds.filter((id) => Boolean(alertFeatureToChannel[id]));
    const nonAlertFeatures = featureIds.filter((id) => !alertFeatureToChannel[id]);
    if (alertFeatures.length > 0 && nonAlertFeatures.length === 0) {
      return alertFeatures.some((fid) =>
        isAlertChannelEnabledByAdmin(alertFeatureToChannel[fid], pricingData, channelAvailability)
      );
    }
    return true;
  });
}

/**
 * Resolve a checkout package strictly from the already-filtered, currently visible list.
 * Returns null for stale, hidden, disabled, or category-mismatched selections.
 */
export function findEligiblePackageForCheckout(packages: any[], selectedPackageId?: string): any | null {
  if (!Array.isArray(packages) || !selectedPackageId) return null;
  return packages.find((pkg) => String(pkg?.id || '') === String(selectedPackageId)) || null;
}

export function matchesAdSubOption(pkg: any, subOption: AdSubOption, catalog: any[] = []): boolean {
  if (subOption === 'all') return true;
  const corpus = getPackageTextCorpus(pkg);
  const directCredits = Array.isArray(pkg?.campaignCredits)
    ? pkg.campaignCredits
    : Array.isArray(pkg?.featureOverrides?.campaign_credits?.campaignCredits)
    ? pkg.featureOverrides.campaign_credits.campaignCredits
    : null;
  const catalogCredits = catalog.find((item: any) => item?.id === 'campaign_credits')?.campaignCredits;
  const effectiveCredits = Array.isArray(directCredits)
    ? directCredits
    : Array.isArray(catalogCredits)
    ? catalogCredits
    : [];
  const matchesCreditsGroup = effectiveCredits.some(
    (credit: any) =>
      Number(credit?.quantity || 0) > 0 && AD_PLACEMENT_GROUP_MAP[String(credit?.placement || '')] === subOption
  );
  if (matchesCreditsGroup) return true;
  if (subOption === 'banners') {
    return /\b(banner|top-header|promo-discount-banner|header)\b/i.test(corpus);
  }
  if (subOption === 'advertisements') {
    return /\b(advert|sidebar|dynamic-announcement-card|display)\b/i.test(corpus);
  }
  return /\b(campaign|feed-inline|popup|toast|sms-broadcast|credit)\b/i.test(corpus);
}

export function packageIncludesPlacement(pkg: any, placementId: string, catalog: any[]): boolean {
  if (!pkg || !placementId) return false;
  const featureIds: string[] = Array.isArray(pkg.featureIds) ? pkg.featureIds.map(String) : [];
  if (!featureIds.includes('campaign_credits')) return false;
  const directCredits = Array.isArray(pkg.campaignCredits)
    ? pkg.campaignCredits
    : Array.isArray(pkg?.featureOverrides?.campaign_credits?.campaignCredits)
    ? pkg.featureOverrides.campaign_credits.campaignCredits
    : null;
  const catalogCredits = catalog.find((item: any) => item?.id === 'campaign_credits')?.campaignCredits;
  const effectiveCredits = Array.isArray(directCredits)
    ? directCredits
    : Array.isArray(catalogCredits)
    ? catalogCredits
    : [];
  return effectiveCredits.some(
    (credit: any) => String(credit?.placement || '') === String(placementId) && Number(credit?.quantity || 0) > 0
  );
}

export function matchesAlertSubOption(pkg: any, subOption: AlertSubOption): boolean {
  if (subOption === 'all') return true;
  const featureIds: string[] = Array.isArray(pkg?.featureIds)
    ? pkg.featureIds.map(String).filter((id: string) => id && id !== '__no_features__')
    : [];
  const hasExplicit = featureIds.length > 0;
  const corpus = hasExplicit ? '' : getPackageTextCorpus(pkg);
  if (subOption === 'whatsapp') return featureIds.includes('whatsapp_alerts') || (!hasExplicit && corpus.includes('whatsapp'));
  if (subOption === 'sms') return featureIds.includes('sms_alerts') || (!hasExplicit && corpus.includes('sms'));
  if (subOption === 'email') return featureIds.includes('email_alerts') || (!hasExplicit && corpus.includes('email'));
  return featureIds.includes('early_access') || (!hasExplicit && corpus.includes('early access'));
}

export function matchesMembershipSubOption(pkg: any, subOption: MembershipSubOption): boolean {
  if (subOption === 'all') return true;
  const featureIds: string[] = Array.isArray(pkg?.featureIds) ? pkg.featureIds.map(String) : [];
  const hasExplicit = featureIds.length > 0;
  const corpus = hasExplicit ? '' : getPackageTextCorpus(pkg);
  if (subOption === 'early_access') {
    return featureIds.includes('early_access') || (!hasExplicit && /\bearly access\b/i.test(corpus));
  }
  return (
    featureIds.includes('candidate_premium_membership') ||
    (!hasExplicit && /\b(candidate premium|premium membership)\b/i.test(corpus))
  );
}

export function matchesJobTierPackage(pkg: any, tierFilter: JobTierFilterOption): boolean {
  if (tierFilter === 'all') return true;
  const featureIds: string[] = Array.isArray(pkg?.featureIds) ? pkg.featureIds.map(String) : [];
  const expectedFeatureId = JOB_TIER_MAP[tierFilter]?.featureId;
  if (expectedFeatureId && featureIds.includes(expectedFeatureId)) return true;
  if (featureIds.length > 0) return false;
  const corpus = getPackageTextCorpus(pkg);
  if (tierFilter === 'featured_top') return /\b(pinned|top #1|featured top)\b/i.test(corpus);
  if (tierFilter === 'future_job') return /\b(future job|advance intake|future)\b/i.test(corpus);
  if (tierFilter === 'vip_bundle') return /\b(vip)\b/i.test(corpus);
  if (tierFilter === 'standard') return /\b(standard job|standard post|premium_job_posting)\b/i.test(corpus);
  return corpus.includes(tierFilter);
}

export interface EnabledAlertChannelOption {
  id: AlertChannelKey;
  featureId: 'whatsapp_alerts' | 'email_alerts' | 'sms_alerts';
  label: string;
  catalogLabel: string;
  count: number;
  catalogEnabled: boolean;
  pricePkr: number;
  durationDays: number;
  unlimitedMessages: boolean;
  monthlyMessageQuota?: number;
  reminderEnabled: boolean;
  reminderDaysBefore: number;
}

export function getEnabledAlertChannels(
  pricingData: any,
  packages: any[],
  channelAvailability?: { email?: boolean; whatsapp?: boolean; sms?: boolean }
): EnabledAlertChannelOption[] {
  const definitions: Array<{
    id: AlertChannelKey;
    featureId: 'whatsapp_alerts' | 'email_alerts' | 'sms_alerts';
    label: string;
  }> = [
    { id: 'whatsapp', featureId: 'whatsapp_alerts', label: 'WhatsApp' },
    { id: 'email', featureId: 'email_alerts', label: 'Email' },
    { id: 'sms', featureId: 'sms_alerts', label: 'SMS' }
  ];

  const catalog: any[] = Array.isArray(pricingData?.subscriptionFeatureCatalog)
    ? pricingData.subscriptionFeatureCatalog
    : [];
  const reminders = pricingData?.subscriptionReminderSettings || {};
  const alertPkgs = packages.filter((pkg) => getPackageCategories(pkg).has('alerts_early_access'));

  return definitions
    .filter((def) => isAlertChannelEnabledByAdmin(def.id, pricingData, channelAvailability))
    .map((def) => {
      const catEntry = catalog.find((item) => item?.id === def.featureId) || {};
      const reminderKey = `${def.id}Enabled`;
      const reminderDaysKey = `${def.id}DaysBefore`;
      return {
        ...def,
        catalogLabel: String(catEntry.label || `${def.label} Job Alerts`),
        count: alertPkgs.filter((pkg) => matchesAlertSubOption(pkg, def.id)).length,
        catalogEnabled: catEntry.enabled === true,
        pricePkr: Math.max(0, Math.round(Number(catEntry.pricePkr || 0) || 0)),
        durationDays: Math.max(1, Math.round(Number(catEntry.durationDays || 30) || 30)),
        unlimitedMessages: catEntry.unlimitedMessages === true,
        monthlyMessageQuota:
          Number.isFinite(Number(catEntry.monthlyMessageQuota)) && Number(catEntry.monthlyMessageQuota) > 0
            ? Math.round(Number(catEntry.monthlyMessageQuota))
            : undefined,
        reminderEnabled: reminders[reminderKey] === true,
        reminderDaysBefore: Math.max(
          1,
          Math.round(Number(reminders[reminderDaysKey] ?? reminders.daysBefore ?? 3) || 3)
        )
      };
    });
}

export function getResolvedPackageFeatureLines(pkg: any, pricingData?: any): string[] {
  const catalog: any[] = Array.isArray(pricingData?.subscriptionFeatureCatalog)
    ? pricingData.subscriptionFeatureCatalog
    : [];
  const featureIds: string[] = Array.isArray(pkg?.featureIds)
    ? pkg.featureIds.map(String).filter((id: string) => id && id !== '__no_features__')
    : [];
  const overrides = pkg?.featureOverrides && typeof pkg.featureOverrides === 'object' ? pkg.featureOverrides : {};
  const dynamicLines: string[] = [];

  for (const fid of featureIds) {
    const base = catalog.find((c) => c?.id === fid) || {};
    const ov = overrides[fid] && typeof overrides[fid] === 'object' ? overrides[fid] : {};
    const label = String(base.label || FEATURE_DISPLAY_META[fid]?.label || fid);

    if (fid === 'whatsapp_alerts' || fid === 'email_alerts' || fid === 'sms_alerts') {
      const unlimited = typeof ov.unlimitedMessages === 'boolean' ? ov.unlimitedMessages : base.unlimitedMessages === true;
      const quotaRaw = ov.monthlyMessageQuota ?? base.monthlyMessageQuota;
      const quota = Number.isFinite(Number(quotaRaw)) && Number(quotaRaw) > 0 ? Math.round(Number(quotaRaw)) : null;
      const quotaDesc = unlimited ? 'Unlimited alerts/mo' : quota ? `${quota} alerts/mo quota` : null;
      dynamicLines.push(quotaDesc ? `${label} (${quotaDesc})` : label);
    } else if (fid === 'campaign_credits') {
      const credits = Array.isArray(ov.campaignCredits)
        ? ov.campaignCredits
        : Array.isArray(pkg?.campaignCredits)
        ? pkg.campaignCredits
        : Array.isArray(base.campaignCredits)
        ? base.campaignCredits
        : [];
      if (credits.length > 0) {
        for (const c of credits) {
          dynamicLines.push(
            `${c.quantity}× ${getPlacementShortLabel(c.placement)} · ${c.durationHours}h${
              c.placement === 'sms-broadcast' && c.smsRecipientsCount ? ` (${c.smsRecipientsCount} SMS)` : ''
            }`
          );
        }
      } else {
        dynamicLines.push(label);
      }
    } else if (fid.endsWith('_job_posting')) {
      const slots = Math.max(0, Math.round(Number(ov.includedSlots ?? base.includedSlots ?? 0) || 0));
      const slotDays = Math.max(1, Math.round(Number(ov.slotDurationDays ?? base.slotDurationDays ?? 30) || 30));
      dynamicLines.push(slots > 0 ? `${label} (${slots} slot${slots === 1 ? '' : 's'} · ${slotDays}d)` : label);
    } else if (fid === 'early_access') {
      const hours = Math.max(1, Math.round(Number(pricingData?.earlyAccess?.durationHours || 24) || 24));
      dynamicLines.push(`${label} (${hours}h early window)`);
    } else if (fid !== 'cv_builder' || pkg?.cvBenefitsEnabled !== true) {
      dynamicLines.push(label);
    }
  }

  const customFeatures = Array.isArray(pkg?.features)
    ? pkg.features.map((s: any) => String(s || '').trim()).filter(Boolean)
    : [];
  const rawFeatureLabels = Array.isArray(pkg?.featureLabels)
    ? pkg.featureLabels.map((s: any) => String(s || '').trim()).filter(Boolean)
    : [];

  // When live resolved feature lines exist for alert channels, skip stale auto-generated alert quota/validity lines
  const hasLiveAlertFeature = featureIds.some((id) =>
    ['whatsapp_alerts', 'email_alerts', 'sms_alerts'].includes(id)
  );
  const filteredCustomFeatures = customFeatures.filter((line) => {
    if (!hasLiveAlertFeature) return true;
    const lower = line.toLowerCase();
    if (/^\d+\s+(whatsapp|email|sms)\s+alerts?\s*\/\s*month$/i.test(lower)) return false;
    if (/^unlimited\s+(whatsapp|email|sms)\s+alerts?$/i.test(lower)) return false;
    if (/^\d+-day\s+active\s+validity$/i.test(lower)) return false;
    return true;
  });

  const combined = [
    ...(dynamicLines.length > 0 ? dynamicLines : rawFeatureLabels),
    ...filteredCustomFeatures
  ];
  const seen = new Set<string>();
  return combined.filter((line) => {
    const key = line.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export interface EnabledMembershipOption {
  id: Exclude<MembershipSubOption, 'all'>;
  label: string;
  count: number;
}

export function getEnabledMembershipOptions(
  pricingData: any,
  packages: any[]
): EnabledMembershipOption[] {
  const catalog: any[] = Array.isArray(pricingData?.subscriptionFeatureCatalog)
    ? pricingData.subscriptionFeatureCatalog
    : [];
  const membershipPkgs = packages.filter((pkg) => getPackageCategories(pkg).has('membership_plans'));

  const earlyCatalog = catalog.find((item) => item?.id === 'early_access');
  const premiumCatalog = catalog.find((item) => item?.id === 'candidate_premium_membership');

  const earlyCount = membershipPkgs.filter((pkg) => matchesMembershipSubOption(pkg, 'early_access')).length;
  const premiumCount = membershipPkgs.filter((pkg) =>
    matchesMembershipSubOption(pkg, 'candidate_premium_membership')
  ).length;

  const earlyEnabled =
    pricingData?.earlyAccess?.enabled !== false &&
    (!earlyCatalog || earlyCatalog.enabled !== false || earlyCount > 0);
  const premiumEnabled = !premiumCatalog || premiumCatalog.enabled !== false || premiumCount > 0;

  const list: EnabledMembershipOption[] = [];
  if (earlyEnabled) {
    list.push({ id: 'early_access', label: 'Early Access', count: earlyCount });
  }
  if (premiumEnabled) {
    list.push({
      id: 'candidate_premium_membership',
      label: 'Premium Membership',
      count: premiumCount
    });
  }
  return list;
}

export function computeAdSubGroupCounts(
  enabledAdPlacements: Array<{ group: Exclude<AdSubOption, 'all'> }>,
  packages: any[],
  catalog: any[] = []
): Record<Exclude<AdSubOption, 'all'>, number> {
  const adPkgs = packages.filter((pkg) => getPackageCategories(pkg).has('ads_campaigns'));
  const countFor = (group: Exclude<AdSubOption, 'all'>) => {
    const placementCount = enabledAdPlacements.filter((p) => p.group === group).length;
    const pkgCount = adPkgs.filter((pkg) => matchesAdSubOption(pkg, group, catalog)).length;
    return placementCount + pkgCount;
  };
  return {
    campaign_ads: countFor('campaign_ads'),
    banners: countFor('banners'),
    advertisements: countFor('advertisements')
  };
}

export function computeAdPlacementOptionCounts(
  enabledAdPlacements: Array<{ id: string; durationOptions?: any[] }>,
  packages: any[],
  catalog: any[] = []
): Record<string, number> {
  const adPkgs = packages.filter((pkg) => getPackageCategories(pkg).has('ads_campaigns'));
  const counts: Record<string, number> = {};
  for (const pl of enabledAdPlacements) {
    const durationCount = Array.isArray(pl.durationOptions) ? pl.durationOptions.length : 0;
    const pkgCount = adPkgs.filter((pkg) => packageIncludesPlacement(pkg, pl.id, catalog)).length;
    counts[pl.id] = durationCount + pkgCount;
  }
  return counts;
}

export interface EnabledPaidCvToolItem {
  id: string;
  kind: 'package' | 'template';
  name: string;
  pricePkr: number;
  durationDays: number | null;
  detailText: string;
}

export function getEnabledPaidCvTools(pricingData: any): EnabledPaidCvToolItem[] {
  const cv = pricingData?.cvBuilder;
  if (!cv) return [];
  const items: EnabledPaidCvToolItem[] = [];

  const cvPackages = Array.isArray(cv.packages) ? cv.packages : [];
  for (const p of cvPackages) {
    if (!p || p.enabled === false) continue;
    const price = Math.round(Number(p.pricePkr || 0));
    if (price <= 0) continue;
    items.push({
      id: `cvpkg:${String(p.id || p.name)}`,
      kind: 'package',
      name: String(p.name || 'CV Package'),
      pricePkr: price,
      durationDays: Math.max(1, Math.round(Number(p.durationDays || 30))),
      detailText: `${Number(p.cvCreateLimit || 0)} CVs · ${Number(p.pdfExportLimit || 0)} PDF · ${Number(p.atsExportLimit || 0)} ATS${p.noWatermark ? ' · No Watermark' : ''}`
    });
  }

  const cvTemplates = Array.isArray(cv.templates) ? cv.templates : [];
  for (const t of cvTemplates) {
    if (!t || t.enabled !== true || t.free === true) continue;
    const price = Math.round(Number(t.pricePkr || 0));
    if (price <= 0) continue;
    items.push({
      id: `cvtpl:${String(t.id || t.name)}`,
      kind: 'template',
      name: `${String(t.name || 'Premium CV Design')} Design`,
      pricePkr: price,
      durationDays: null,
      detailText: `${Number(t.cvCreateLimit || 0)} CVs · ${Number(t.pdfExportLimit || 0)} PDF · ${Number(t.atsExportLimit || 0)} ATS${t.exportWatermarkMode === 'never' ? ' · No Watermark' : ''}`
    });
  }

  return items.sort((a, b) => a.pricePkr - b.pricePkr);
}

export interface DurationFilterOption {
  key: string;
  days: number | null;
  label: string;
  count: number;
}

export function formatDurationBadgeLabel(days: number): string {
  if (days === 7) return 'Weekly (7d)';
  if (days === 14) return '2 Weeks (14d)';
  if (days === 15) return '15 Days';
  if (days === 30) return 'Monthly (30d)';
  if (days === 45) return '45 Days';
  if (days === 60) return '2 Months (60d)';
  if (days === 90) return 'Quarterly (90d)';
  if (days === 180) return '6 Months (180d)';
  if (days === 365) return 'Yearly (365d)';
  return `${days} Days`;
}

export function buildDurationFilterOptions(packages: any[]): DurationFilterOption[] {
  const map = new Map<number, number>();
  for (const pkg of packages) {
    const rawDays = Number(pkg?.durationDays || 0);
    if (!Number.isFinite(rawDays) || rawDays <= 0) continue;
    const days = Math.round(rawDays);
    map.set(days, (map.get(days) || 0) + 1);
  }
  const sortedDays = Array.from(map.keys()).sort((a, b) => a - b);
  if (sortedDays.length <= 1) return [];
  return [
    { key: 'all', days: null, label: 'All Durations', count: packages.length },
    ...sortedDays.map((days) => ({
      key: String(days),
      days,
      label: formatDurationBadgeLabel(days),
      count: map.get(days) || 0
    }))
  ];
}

export function matchesDurationFilter(pkg: any, durationKey: string): boolean {
  if (!durationKey || durationKey === 'all') return true;
  const target = Number(durationKey);
  if (!Number.isFinite(target) || target <= 0) return true;
  return Math.round(Number(pkg?.durationDays || 0)) === target;
}

export interface MegaPackagesSummary {
  count: number;
  maxDiscountPercent: number;
  maxSavingsPkr: number;
  minPricePkr: number | null;
  topPackages: Array<{ id: string; name: string; pricePkr: number; discountPercent: number }>;
}

export function computeMegaPackagesSummary(packages: any[]): MegaPackagesSummary {
  const megaPkgs = packages
    .filter((pkg) => !pkg?.isIndividualFeature && getPackageCategories(pkg).has('mega_packages'))
    .sort((a, b) => Number(a.pricePkr || 0) - Number(b.pricePkr || 0));

  let maxDiscountPercent = 0;
  let maxSavingsPkr = 0;

  for (const pkg of megaPkgs) {
    const discount = Number(pkg?.bundleDiscountPercent || 0);
    if (discount > maxDiscountPercent) maxDiscountPercent = discount;
    const price = Number(pkg?.pricePkr || 0);
    const undiscounted = Number(pkg?.undiscountedPricePkr || 0);
    if (undiscounted > price) {
      const savings = undiscounted - price;
      if (savings > maxSavingsPkr) maxSavingsPkr = savings;
    }
  }

  return {
    count: megaPkgs.length,
    maxDiscountPercent,
    maxSavingsPkr,
    minPricePkr: megaPkgs.length > 0 ? Number(megaPkgs[0]?.pricePkr || 0) : null,
    topPackages: megaPkgs.slice(0, 3).map((pkg) => ({
      id: String(pkg.id),
      name: String(pkg.name || 'Mega Bundle'),
      pricePkr: Number(pkg.pricePkr || 0),
      discountPercent: Number(pkg.bundleDiscountPercent || 0)
    }))
  };
}

export interface ActiveCommercialEntitlement {
  id: string;
  featureId: string;
  label: string;
  categoryId: CommercialCategoryId;
  subOption?: string;
  startedAtText: string | null;
  expiresAtText: string | null;
  daysRemaining: number | null;
  quotaText: string | null;
}

export interface UserActiveCommercialSnapshot {
  isPaidMember: boolean;
  planName: string;
  statusLabel: string;
  startedAtText: string | null;
  expiresAtText: string | null;
  daysRemaining: number | null;
  autoRenew: boolean;
  autoRenewPackageId?: string;
  autoRenewMaxCycles: number | null;
  autoRenewCyclesRemaining: number | null;
  walletBalancePkr: number;
  activeItems: ActiveCommercialEntitlement[];
  activeCountByCategory: Record<CommercialCategoryId, number>;
}

const FEATURE_DISPLAY_META: Record<
  string,
  { label: string; categoryId: CommercialCategoryId; subOption?: string }
> = {
  whatsapp_alerts: { label: 'WhatsApp Job Alerts', categoryId: 'alerts_early_access', subOption: 'whatsapp' },
  email_alerts: { label: 'Email Job Alerts', categoryId: 'alerts_early_access', subOption: 'email' },
  sms_alerts: { label: 'SMS Job Alerts', categoryId: 'alerts_early_access', subOption: 'sms' },
  early_access: { label: 'Early Access Jobs', categoryId: 'membership_plans', subOption: 'early_access' },
  candidate_premium_membership: {
    label: 'Candidate Premium Membership',
    categoryId: 'membership_plans',
    subOption: 'candidate_premium_membership'
  },
  campaign_credits: { label: 'Ad Campaign Credits', categoryId: 'ads_campaigns', subOption: 'all' },
  cv_builder: { label: 'Premium CV Builder', categoryId: 'cv_career', subOption: 'all' },
  premium_job_posting: { label: 'Standard Job Post', categoryId: 'job_posting', subOption: 'standard' },
  urgent_job_posting: { label: 'Urgent Job Post', categoryId: 'job_posting', subOption: 'urgent' },
  featured_job_posting: { label: 'Featured Job Post', categoryId: 'job_posting', subOption: 'featured' },
  pinned_job_posting: { label: 'Pinned Top #1 Job Post', categoryId: 'job_posting', subOption: 'featured_top' },
  future_job_posting: { label: 'Future Job Intake', categoryId: 'job_posting', subOption: 'future_job' },
  vip_job_posting: { label: 'VIP Ultimate Job Post', categoryId: 'job_posting', subOption: 'vip_bundle' }
};

export function formatCommercialDate(rawDate: string | undefined | null): string | null {
  if (!rawDate) return null;
  const trimmed = String(rawDate).trim();
  if (!trimmed || trimmed === 'Not recorded' || trimmed === 'Not set') return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return trimmed;
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function computeDaysRemaining(rawExpiry: string | undefined | null, nowMs: number): number | null {
  if (!rawExpiry) return null;
  const ms = Date.parse(String(rawExpiry));
  if (!Number.isFinite(ms)) return null;
  const diff = ms - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / 86400000);
}

export function getUserActiveCommercialSnapshot(
  currentUser: UserAccount | null | undefined,
  pricingData?: any,
  nowMs: number = Date.now()
): UserActiveCommercialSnapshot {
  const emptyCounts: Record<CommercialCategoryId, number> = {
    ads_campaigns: 0,
    job_posting: 0,
    alerts_early_access: 0,
    membership_plans: 0,
    cv_career: 0,
    mega_packages: 0,
    all_enabled: 0
  };

  if (!currentUser?.id) {
    return {
      isPaidMember: false,
      planName: 'Free Member',
      statusLabel: 'Guest',
      startedAtText: null,
      expiresAtText: null,
      daysRemaining: null,
      autoRenew: false,
      autoRenewMaxCycles: null,
      autoRenewCyclesRemaining: null,
      walletBalancePkr: 0,
      activeItems: [],
      activeCountByCategory: emptyCounts
    };
  }

  const membershipStatusLower = String(currentUser.membershipStatus || '').trim().toLowerCase();
  const mainExpiryRaw = currentUser.subscriptionExpiresAt || currentUser.expiryDate;
  const mainExpiryMs = Date.parse(String(mainExpiryRaw || ''));
  const mainNotExpired = !Number.isFinite(mainExpiryMs) || mainExpiryMs > nowMs;
  const isPaidActive =
    currentUser.plan !== 'Free' &&
    membershipStatusLower === 'active' &&
    mainNotExpired;

  const catalog: any[] = Array.isArray(pricingData?.subscriptionFeatureCatalog)
    ? pricingData.subscriptionFeatureCatalog
    : [];

  const entitlements = currentUser.subscriptionEntitlements || {};
  const featureIdSet = new Set<string>(Object.keys(entitlements));
  if (isPaidActive && Array.isArray(currentUser.subscriptionFeatureIds)) {
    currentUser.subscriptionFeatureIds.forEach((fid) => {
      if (fid && fid !== '__no_features__') featureIdSet.add(String(fid));
    });
  }

  const activeItems: ActiveCommercialEntitlement[] = [];
  let earliestStartRaw: string | null = currentUser.activationDate || null;

  for (const featureId of featureIdSet) {
    const ent = entitlements[featureId];
    const hasMainFallback =
      isPaidActive &&
      Array.isArray(currentUser.subscriptionFeatureIds) &&
      currentUser.subscriptionFeatureIds.includes(featureId);

    const isEntEnabled = ent ? ent.enabled === true : hasMainFallback;
    if (!isEntEnabled) continue;

    const expiryRaw = ent?.expiresAt || mainExpiryRaw;
    const expMs = Date.parse(String(expiryRaw || ''));
    if (Number.isFinite(expMs) && expMs <= nowMs) continue;

    const startRaw = ent?.grantedAt || currentUser.activationDate || null;
    if (!earliestStartRaw && startRaw) earliestStartRaw = startRaw;

    const meta: { label: string; categoryId: CommercialCategoryId; subOption?: string } =
      FEATURE_DISPLAY_META[featureId] || {
        label:
          catalog.find((c) => c?.id === featureId)?.label ||
          featureId.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
        categoryId: 'all_enabled'
      };

    let quotaText: string | null = null;
    if (featureId === 'campaign_credits' && Array.isArray(ent?.campaignCredits)) {
      const rem = ent.campaignCredits.reduce((sum: number, c: any) => sum + Math.max(0, Number(c?.remaining ?? c?.quantity ?? 0)), 0);
      quotaText = `${rem} placement credit${rem === 1 ? '' : 's'} left`;
    } else if (featureId.endsWith('_job_posting') && typeof ent?.remainingSlots === 'number') {
      quotaText = `${Math.max(0, ent.remainingSlots)} slot${ent.remainingSlots === 1 ? '' : 's'} left`;
    } else if (ent?.unlimitedMessages) {
      quotaText = 'Unlimited alerts';
    } else if (typeof ent?.monthlyMessageQuota === 'number' && ent.monthlyMessageQuota > 0) {
      quotaText = `${ent.monthlyMessageQuota}/mo quota`;
    }

    activeItems.push({
      id: `ent:${featureId}`,
      featureId,
      label: catalog.find((c) => c?.id === featureId)?.label || meta.label,
      categoryId: meta.categoryId,
      subOption: meta.subOption,
      startedAtText: formatCommercialDate(startRaw),
      expiresAtText: formatCommercialDate(expiryRaw),
      daysRemaining: computeDaysRemaining(expiryRaw, nowMs),
      quotaText
    });
  }

  // Also include active CV Package Entitlements
  const activeCvPackages = Array.isArray(currentUser.cvPackageEntitlements)
    ? currentUser.cvPackageEntitlements.filter((entry: any) => {
        if (!entry || entry.status === 'Revoked') return false;
        const exp = Date.parse(String(entry.expiresAt || ''));
        return !Number.isFinite(exp) || exp > nowMs;
      })
    : [];

  for (const cvPkg of activeCvPackages) {
    const totalCreates = Math.max(0, Number(cvPkg?.limits?.cvCreateLimit || 0));
    const usedCreates = Math.max(0, Number(cvPkg?.usage?.cvCreateLimit || 0));
    const left = Math.max(0, totalCreates - usedCreates);
    activeItems.push({
      id: `cvpkg:${cvPkg.packageId || cvPkg.packageName}`,
      featureId: 'cv_builder',
      label: String(cvPkg.packageName || 'CV Package'),
      categoryId: 'cv_career',
      subOption: 'all',
      startedAtText: formatCommercialDate(cvPkg.grantedAt || currentUser.activationDate),
      expiresAtText: formatCommercialDate(cvPkg.expiresAt),
      daysRemaining: computeDaysRemaining(cvPkg.expiresAt, nowMs),
      quotaText: totalCreates > 0 ? `${left}/${totalCreates} CVs left` : null
    });
  }

  const activeCountByCategory: Record<CommercialCategoryId, number> = { ...emptyCounts };
  for (const item of activeItems) {
    activeCountByCategory[item.categoryId] = (activeCountByCategory[item.categoryId] || 0) + 1;
  }
  activeCountByCategory.all_enabled = activeItems.length;
  if (isPaidActive && String(currentUser.membershipTier || '').trim()) {
    activeCountByCategory.mega_packages = activeItems.length >= 2 ? 1 : 0;
  }

  const hasAnyActive = isPaidActive || activeItems.length > 0;
  const planName = isPaidActive
    ? String(currentUser.membershipTier || '').trim() || 'Premium Member'
    : activeItems.length > 0
      ? 'Active Add-on Plan'
      : 'Free Member';

  const statusLabel = isPaidActive
    ? 'Active'
    : activeItems.length > 0
      ? 'Active Add-ons'
      : membershipStatusLower === 'expired'
        ? 'Expired'
        : 'Free Tier';

  return {
    isPaidMember: hasAnyActive,
    planName,
    statusLabel,
    startedAtText: formatCommercialDate(earliestStartRaw),
    expiresAtText: formatCommercialDate(mainExpiryRaw),
    daysRemaining: isPaidActive ? computeDaysRemaining(mainExpiryRaw, nowMs) : null,
    autoRenew: Boolean(currentUser.autoRenew),
    autoRenewPackageId: currentUser.autoRenewPackageId,
    autoRenewMaxCycles: currentUser.autoRenewMaxCycles ?? null,
    autoRenewCyclesRemaining: currentUser.autoRenewCyclesRemaining ?? null,
    walletBalancePkr: Math.max(0, Math.floor(Number(currentUser.walletBalance ?? 0) || 0)),
    activeItems,
    activeCountByCategory
  };
}

export function findActiveMatchForPackage(
  pkg: any,
  snapshot: UserActiveCommercialSnapshot
): {
  isActive: boolean;
  startedAtText: string | null;
  expiresAtText: string | null;
  daysRemaining: number | null;
} {
  if (!pkg || !snapshot || snapshot.activeItems.length === 0) {
    return { isActive: false, startedAtText: null, expiresAtText: null, daysRemaining: null };
  }

  const tierLower = snapshot.planName.trim().toLowerCase();
  const pkgNameLower = String(pkg.name || '').trim().toLowerCase();
  if (snapshot.isPaidMember && tierLower && pkgNameLower && tierLower === pkgNameLower) {
    return {
      isActive: true,
      startedAtText: snapshot.startedAtText,
      expiresAtText: snapshot.expiresAtText,
      daysRemaining: snapshot.daysRemaining
    };
  }

  const featureIds: string[] = Array.isArray(pkg.featureIds)
    ? pkg.featureIds.map(String).filter((id: string) => id && id !== '__no_features__')
    : [];
  if (featureIds.length === 0) {
    return { isActive: false, startedAtText: null, expiresAtText: null, daysRemaining: null };
  }

  const matchingActive = snapshot.activeItems.filter((item) => featureIds.includes(item.featureId));
  const isAllIncludedActive =
    matchingActive.length > 0 && matchingActive.length >= featureIds.length;

  if (!isAllIncludedActive) {
    return { isActive: false, startedAtText: null, expiresAtText: null, daysRemaining: null };
  }

  return {
    isActive: true,
    startedAtText: matchingActive[0].startedAtText || snapshot.startedAtText,
    expiresAtText: matchingActive[0].expiresAtText || snapshot.expiresAtText,
    daysRemaining: matchingActive[0].daysRemaining ?? snapshot.daysRemaining
  };
}

/** Resolve the server-computed price without allowing a stale zero configuredPricePkr to mask catalog pricing. */
export function resolveCommercialPackagePrice(pkg: any): number {
  const isAlertPackage = Array.isArray(pkg?.featureIds) &&
    pkg.featureIds.some((id: any) => ['whatsapp_alerts', 'email_alerts', 'sms_alerts'].includes(String(id)));
  const candidates = pkg?.pricingMode === 'catalog'
    ? [pkg?.displayPricePkr, pkg?.pricePkr, pkg?.configuredPricePkr]
    : isAlertPackage
      ? [pkg?.configuredPricePkr, pkg?.displayPricePkr, pkg?.pricePkr]
      : [pkg?.pricePkr, pkg?.displayPricePkr, pkg?.configuredPricePkr];
  const selected = candidates.find((value) => value !== null && value !== undefined && Number.isFinite(Number(value)));
  return Math.max(0, Number(selected ?? 0) || 0);
}

export function buildEligibleCommercialCatalog(
  pricingData: any,
  channelAvailability?: { email?: boolean; whatsapp?: boolean; sms?: boolean },
  options?: { strictChannelFlags?: boolean }
) {
  const strictFlags = options?.strictChannelFlags === true;
  if (!pricingData || typeof pricingData !== 'object') {
    return {
      eligiblePackages: [] as any[],
      enabledAlertChannels: [] as EnabledAlertChannelOption[],
      enabledMembershipOptions: [] as EnabledMembershipOption[],
      resolvedAvailability: {
        email: strictFlags ? channelAvailability?.email === true : channelAvailability?.email !== false,
        whatsapp: strictFlags ? channelAvailability?.whatsapp === true : channelAvailability?.whatsapp !== false,
        sms: channelAvailability?.sms !== false
      }
    };
  }

  const reminders = pricingData.subscriptionReminderSettings || {};
  const enabledPkgs = (Array.isArray(pricingData.subscriptionPackages) ? pricingData.subscriptionPackages : [])
    .filter((p: any) => isCatalogPackageEligibleByPricing(p, pricingData))
    .map((p: any) => ({
      ...p,
      pricePkr: resolveCommercialPackagePrice(p)
    }))
    .sort((a: any, b: any) => Number(a.pricePkr || 0) - Number(b.pricePkr || 0));

  const individualFeatures = (
    Array.isArray(pricingData.subscriptionFeatureCatalog) ? pricingData.subscriptionFeatureCatalog : []
  )
    .filter((feature: any) => feature?.enabled === true)
    .map((feature: any) => {
      const quotaDesc =
        feature.id === 'whatsapp_alerts' || feature.id === 'email_alerts' || feature.id === 'sms_alerts'
          ? feature.unlimitedMessages === true
            ? 'Unlimited alerts/mo'
            : Number(feature.monthlyMessageQuota) > 0
            ? `${Math.round(Number(feature.monthlyMessageQuota))} alerts/mo quota`
            : null
          : null;
      const channelPrefix =
        feature.id === 'whatsapp_alerts'
          ? 'whatsapp'
          : feature.id === 'email_alerts'
          ? 'email'
          : feature.id === 'sms_alerts'
          ? 'sms'
          : null;
      const reminderEnabled = channelPrefix ? reminders[`${channelPrefix}Enabled`] === true : false;
      const reminderDays = channelPrefix
        ? Math.max(1, Math.round(Number(reminders[`${channelPrefix}DaysBefore`] ?? reminders.daysBefore ?? 3) || 3))
        : null;

      return {
        id: `feature:${feature.id}`,
        name: feature.label,
        description: feature.description ? String(feature.description).trim() : undefined,
        pricePkr: Math.max(0, Math.round(Number(feature.pricePkr || 0))),
        durationDays: Math.max(1, Math.round(Number(feature.durationDays || 30))),
        unlimitedMessages: feature.unlimitedMessages === true,
        monthlyMessageQuota:
          Number.isFinite(Number(feature.monthlyMessageQuota)) && Number(feature.monthlyMessageQuota) > 0
            ? Math.round(Number(feature.monthlyMessageQuota))
            : undefined,
        featureIds: [feature.id],
        featureLabels: [
          quotaDesc ? `${feature.label} (${quotaDesc})` : feature.label,
          ...(reminderEnabled && reminderDays ? [`Expiry reminder ${reminderDays}d before`] : []),
          ...(feature.id === 'campaign_credits'
            ? (feature.campaignCredits || []).map(
                (credit: any) =>
                  `${credit.placement} · ${credit.durationHours}h × ${credit.quantity}${
                    credit.placement === 'sms-broadcast' ? ` · ${credit.smsRecipientsCount} recipients` : ''
                  }`
              )
            : [])
        ],
        features: [],
        campaignCredits: Array.isArray(feature.campaignCredits) ? feature.campaignCredits : undefined,
        isIndividualFeature: true,
        enabled: true
      };
    })
    .filter((feature: any) => Number.isSafeInteger(feature.pricePkr) && feature.pricePkr > 0)
    .sort((a: any, b: any) => Number(a.pricePkr || 0) - Number(b.pricePkr || 0));

  const applyCentralPackageDiscount = (pkg: any) => {
    const featureIds = Array.isArray(pkg.featureIds) ? pkg.featureIds : [];
    const discountService = featureIds.length === 1 && featureIds[0] === 'early_access' ? 'earlyAccess' : 'subscriptions';
    const discountConfig = pricingData.paidServiceDiscounts;
    const serviceConfig = discountConfig?.services?.[discountService];
    const originalPrice = pkg.pricingMode === 'catalog'
      ? Math.max(0, Number(pkg.undiscountedPricePkr ?? pkg.pricePkr) || 0)
      : resolveCommercialPackagePrice(pkg);
    const legacyFinalPrice = Math.max(0, Math.min(originalPrice, resolveCommercialPackagePrice(pkg)));
    const legacyDiscount = originalPrice - legacyFinalPrice;
    const percent =
      discountConfig?.enabled === true && serviceConfig?.enabled === true
        ? Math.min(99, Math.max(0, Number(serviceConfig.percent) || 0))
        : 0;
    const centralDiscount = Math.round((originalPrice * percent) / 100);
    const adminDiscountApplied = centralDiscount > legacyDiscount;
    const discountAmount = Math.min(originalPrice, Math.max(legacyDiscount, centralDiscount));
    return {
      ...pkg,
      pricePkr: Math.max(0, originalPrice - discountAmount),
      undiscountedPricePkr: originalPrice,
      adminDiscountPercent: adminDiscountApplied ? percent : 0,
      adminDiscountAmountPkr: adminDiscountApplied ? centralDiscount : 0
    };
  };

  const availablePackages = deduplicateCommercialPackages([...enabledPkgs, ...individualFeatures]).map(
    applyCentralPackageDiscount
  );
  const resolvedAvailability = strictFlags
    ? {
        whatsapp: isAlertChannelEnabledByAdmin('whatsapp', pricingData, channelAvailability),
        email: isAlertChannelEnabledByAdmin('email', pricingData, channelAvailability),
        sms: isAlertChannelEnabledByAdmin('sms', pricingData, channelAvailability)
      }
    : resolveModalChannelAvailability(pricingData, channelAvailability);
  const eligiblePackages = filterAdminEligiblePackages(availablePackages, pricingData, resolvedAvailability);

  return {
    eligiblePackages,
    enabledAlertChannels: getEnabledAlertChannels(pricingData, eligiblePackages, resolvedAvailability),
    enabledMembershipOptions: getEnabledMembershipOptions(pricingData, eligiblePackages),
    resolvedAvailability
  };
}

