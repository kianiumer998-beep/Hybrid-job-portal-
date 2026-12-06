export const SUBSCRIPTION_FEATURES = [
  { id: 'early_access', label: 'Premium Early Access' },
  { id: 'candidate_premium_membership', label: 'Premium Membership (Job Details & Apply Unlock)' },
  { id: 'whatsapp_alerts', label: 'WhatsApp Job Alerts' },
  { id: 'email_alerts', label: 'Email Job Alerts' },
  { id: 'sms_alerts', label: 'SMS Job Alerts' },
  { id: 'cv_builder', label: 'Premium CV Builder' },
  { id: 'urgent_job_posting', label: 'Urgent Job Posting' },
  { id: 'featured_job_posting', label: 'Featured Job Posting' },
  { id: 'pinned_job_posting', label: 'Pinned Top #1 Job Posting' },
  { id: 'vip_job_posting', label: 'VIP Ultimate Job Posting' },
  { id: 'future_job_posting', label: 'Future Job (Advance Intake)' },
  { id: 'premium_job_posting', label: 'Premium Job Posting' },
  { id: 'campaign_credits', label: 'Advertisement Campaign Credits' }
] as const;

export type SubscriptionFeatureId = typeof SUBSCRIPTION_FEATURES[number]['id'];

export interface SubscriptionFeatureConfig {
  id: SubscriptionFeatureId;
  label: string;
  enabled: boolean;
  pricePkr: number;
  durationDays: number;
  includedSlots: number;
  slotDurationDays: number;
  unlimitedMessages?: boolean;
  monthlyMessageQuota?: number;
  campaignCredits?: Array<{ placement: string; durationHours: number; quantity: number; smsRecipientsCount?: number }>;
}

const FEATURE_IDS = new Set<string>(SUBSCRIPTION_FEATURES.map((item) => item.id));
const CAMPAIGN_PLACEMENTS = new Set(['top-header', 'feed-inline', 'sidebar', 'popup-modal', 'toast-float', 'sms-broadcast', 'promo-discount-banner', 'dynamic-announcement-card']);

function normalizeCampaignCreditsList(rawCredits: unknown) {
  if (!Array.isArray(rawCredits)) return [];
  return rawCredits
    .filter((credit: any) =>
      CAMPAIGN_PLACEMENTS.has(String(credit?.placement || '')) &&
      Number.isInteger(Number(credit.durationHours)) && Number(credit.durationHours) >= 1 && Number(credit.durationHours) <= 8760 &&
      Number.isInteger(Number(credit.quantity)) && Number(credit.quantity) >= 1 && Number(credit.quantity) <= 1000 &&
      (credit.placement !== 'sms-broadcast' || (Number.isInteger(Number(credit.smsRecipientsCount)) && Number(credit.smsRecipientsCount) >= 1 && Number(credit.smsRecipientsCount) <= 100000))
    )
    .map((credit: any) => ({
      placement: String(credit.placement),
      durationHours: Number(credit.durationHours),
      quantity: Number(credit.quantity),
      ...(credit.placement === 'sms-broadcast' ? { smsRecipientsCount: Number(credit.smsRecipientsCount) } : {})
    }))
    .filter((credit: any, index: number, all: any[]) => all.findIndex((other: any) =>
      other.placement === credit.placement && other.durationHours === credit.durationHours &&
      Number(other.smsRecipientsCount || 0) === Number(credit.smsRecipientsCount || 0)
    ) === index);
}

export function normalizeSubscriptionFeatureCatalog(raw: unknown): SubscriptionFeatureConfig[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.filter((item: any) => {
    const id = String(item?.id || '').trim();
    if (!FEATURE_IDS.has(id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  }).map((item: any) => ({
    id: String(item.id) as SubscriptionFeatureId,
    label: (String(item.id) === 'candidate_premium_membership' ? 'Premium Membership (Job Details & Apply Unlock)' : String(item.label || SUBSCRIPTION_FEATURES.find((feature) => feature.id === item.id)?.label || item.id)).trim().slice(0, 80),
    enabled: item.enabled === true,
    pricePkr: Number.isSafeInteger(Number(item.pricePkr)) && Number(item.pricePkr) >= 0 ? Number(item.pricePkr) : 0,
    durationDays: Number.isInteger(Number(item.durationDays)) && Number(item.durationDays) > 0 && Number(item.durationDays) <= 3650 ? Number(item.durationDays) : 30,
    includedSlots: Number.isInteger(Number(item.includedSlots)) && Number(item.includedSlots) >= 0 && Number(item.includedSlots) <= 1000 ? Number(item.includedSlots) : 0,
    slotDurationDays: Number.isInteger(Number(item.slotDurationDays)) && Number(item.slotDurationDays) > 0 && Number(item.slotDurationDays) <= 3650 ? Number(item.slotDurationDays) : 30,
    // Missing values are preserved as legacy settings; new admin saves must explicitly choose Unlimited or a quota.
    unlimitedMessages: typeof item.unlimitedMessages === 'boolean' ? item.unlimitedMessages : undefined,
    monthlyMessageQuota: Number.isInteger(Number(item.monthlyMessageQuota)) && Number(item.monthlyMessageQuota) >= 1 && Number(item.monthlyMessageQuota) <= 1000000 ? Number(item.monthlyMessageQuota) : undefined,
    campaignCredits: normalizeCampaignCreditsList(item.campaignCredits)
  }));
}

export function resolveEffectiveFeatureConfig(
  baseFeature: SubscriptionFeatureConfig,
  override: any
): SubscriptionFeatureConfig {
  if (!override || typeof override !== 'object') return { ...baseFeature };
  const hasPrice = override.pricePkr !== undefined && override.pricePkr !== null && override.pricePkr !== '';
  const parsedPrice = Number(override.pricePkr);
  const pricePkr = hasPrice && Number.isSafeInteger(parsedPrice) && parsedPrice >= 0 && parsedPrice <= 10000000
    ? parsedPrice
    : baseFeature.pricePkr;
  const parsedDuration = Number(override.durationDays);
  const durationDays = Number.isInteger(parsedDuration) && parsedDuration > 0 && parsedDuration <= 3650
    ? parsedDuration
    : baseFeature.durationDays;
  const parsedSlots = Number(override.includedSlots);
  const includedSlots = Number.isInteger(parsedSlots) && parsedSlots >= 0 && parsedSlots <= 1000
    ? parsedSlots
    : baseFeature.includedSlots;
  const parsedSlotDays = Number(override.slotDurationDays);
  const slotDurationDays = Number.isInteger(parsedSlotDays) && parsedSlotDays > 0 && parsedSlotDays <= 3650
    ? parsedSlotDays
    : baseFeature.slotDurationDays;
  const unlimitedMessages = typeof override.unlimitedMessages === 'boolean'
    ? override.unlimitedMessages
    : baseFeature.unlimitedMessages;
  const parsedQuota = Number(override.monthlyMessageQuota);
  const monthlyMessageQuota = Number.isInteger(parsedQuota) && parsedQuota >= 1 && parsedQuota <= 1000000
    ? parsedQuota
    : baseFeature.monthlyMessageQuota;
  const campaignCredits = Array.isArray(override.campaignCredits)
    ? normalizeCampaignCreditsList(override.campaignCredits)
    : baseFeature.campaignCredits;

  return {
    ...baseFeature,
    pricePkr,
    durationDays,
    includedSlots,
    slotDurationDays,
    unlimitedMessages,
    monthlyMessageQuota,
    campaignCredits
  };
}

export function resolveSubscriptionPackage(pkg: any, pricing: any): {
  pricePkr: number;
  featureIds: SubscriptionFeatureId[];
  featureSnapshots: Array<SubscriptionFeatureConfig>;
  bundleDiscountPercent: number;
  undiscountedPricePkr: number;
} {
  const catalog = normalizeSubscriptionFeatureCatalog(pricing?.subscriptionFeatureCatalog);
  const requestedIds = Array.isArray(pkg?.featureIds)
    ? Array.from(new Set(pkg.featureIds.map((value: any) => String(value || '').trim())))
    : [];
  if (pkg?.pricingMode === 'catalog' && requestedIds.length === 0) throw new Error('Select at least one enabled feature for a catalog-priced package.');
  const overrides = pkg?.featureOverrides && typeof pkg.featureOverrides === 'object' ? pkg.featureOverrides : {};
  const selected = requestedIds.map((id: string) => {
    if (!FEATURE_IDS.has(id)) throw new Error(`Unsupported subscription feature "${id}".`);
    const feature = catalog.find((entry) => entry.id === id && entry.enabled);
    if (!feature) throw new Error(`Subscription feature "${id}" is unavailable or disabled.`);
    return resolveEffectiveFeatureConfig(feature, overrides[id]);
  });
  if (selected.some((item) =>
    ['email_alerts', 'whatsapp_alerts', 'sms_alerts'].includes(item.id) &&
    item.unlimitedMessages !== true &&
    (!Number.isInteger(item.monthlyMessageQuota) || Number(item.monthlyMessageQuota) < 1)
  )) {
    throw new Error('Configure a positive monthly message quota or explicitly enable Unlimited for every selected notification channel.');
  }
  if (selected.some((item) => item.id === 'campaign_credits' && (!Array.isArray(item.campaignCredits) || item.campaignCredits.length === 0))) {
    throw new Error('Configure at least one placement and duration credit before including Campaign Credits in a subscription.');
  }
  const undiscountedPricePkr = selected.reduce((sum, item) => sum + item.pricePkr, 0);
  const rawDiscount = Number(pkg?.bundleDiscountPercent ?? pricing?.subscriptionBundleDiscountPercent ?? 0);
  let bundleDiscountPercent = Number.isFinite(rawDiscount) ? Math.min(100, Math.max(0, rawDiscount)) : 0;
  let calculatedPrice = Math.max(0, Math.round(undiscountedPricePkr * (1 - bundleDiscountPercent / 100)));

  if (pkg?.pricingMode === 'catalog' && pkg?.discountMode === 'target_price' && pkg?.targetPriceOverridePkr !== undefined && pkg?.targetPriceOverridePkr !== null && pkg?.targetPriceOverridePkr !== '') {
    const target = Number(pkg.targetPriceOverridePkr);
    if (Number.isSafeInteger(target) && target >= 0 && undiscountedPricePkr > 0 && target <= undiscountedPricePkr) {
      calculatedPrice = target;
      bundleDiscountPercent = Math.round(((undiscountedPricePkr - target) / undiscountedPricePkr) * 10000) / 100;
    }
  }

  const pricePkr = pkg?.pricingMode === 'catalog' && selected.length > 0
    ? calculatedPrice
    : Number(pkg?.configuredPricePkr ?? pkg?.pricePkr);
  if (!Number.isSafeInteger(pricePkr) || pricePkr < 0) {
    throw new Error('Subscription package price must be a non-negative whole PKR amount.');
  }
  return {
    pricePkr,
    featureIds: selected.map((item) => item.id),
    featureSnapshots: selected.map((item) => ({ ...item })),
    bundleDiscountPercent,
    undiscountedPricePkr
  };
}

export async function hasActiveSubscriptionFeature(userId: string | undefined, featureId: SubscriptionFeatureId, now = Date.now()): Promise<boolean> {
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId) return false;
  const { UserRepository } = await import('../db/repositories/UserRepository');
  const user = await UserRepository.getByIdAsync(cleanUserId);
  if (!user || user.membershipStatus !== 'Active') return false;
  const expiry = Date.parse(String(user.subscriptionExpiresAt || ''));
  if (!Number.isFinite(expiry) || expiry <= now) return false;
  // Legacy records without a feature snapshot may retain Premium access only when
  // their stored plan name clearly identifies the existing Premium Membership.
  // Never infer Early Access from a generic active subscription.
  if (!Array.isArray(user.subscriptionFeatureIds) || user.subscriptionFeatureIds.length === 0) {
    const legacyTier = String(user.membershipTier || user.subscriptionPlanName || '').trim().toLowerCase();
    const isLegacyPremium = ['premium', 'premium membership', 'premium plan', 'premium member'].includes(legacyTier);
    return featureId === 'candidate_premium_membership' && isLegacyPremium;
  }
  if (!user.subscriptionFeatureIds.includes(featureId)) return false;
  const entitlement = user.subscriptionEntitlements?.[featureId];
  if (!entitlement || entitlement.enabled !== true) return false;
  const featureExpiry = Date.parse(String(entitlement.expiresAt || ''));
  return Number.isFinite(featureExpiry) && featureExpiry > now;
}
