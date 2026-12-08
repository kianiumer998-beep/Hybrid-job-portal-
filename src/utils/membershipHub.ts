import { Job, PaymentTransaction, UserAccount } from '../types/job';
import { Advertisement } from '../types/ad';

export type SubscriptionModalCategory =
  | 'ads_campaigns'
  | 'job_posting'
  | 'alerts_early_access'
  | 'membership_plans'
  | 'cv_career'
  | 'mega_packages'
  | 'all_enabled';

export interface WalletAutoRenewCoverage {
  walletBalancePkr: number;
  packagePricePkr: number;
  durationDays: number;
  affordableCycles: number;
  affordableDays: number;
  affordableMonthsApprox: number;
  shortfallPkr: number;
  coversAtLeastOneCycle: boolean;
}

export interface CycleSelectionEstimate {
  cycles: number | null;
  estimatedCostPkr: number | null;
  estimatedDurationDays: number | null;
  coveredByWallet: boolean;
  topUpNeededPkr: number;
  remainingBalanceAfterPkr: number;
}

export interface HubDetailItem {
  id: string;
  label: string;
  statusLabel: string;
  tone: 'active' | 'pending' | 'muted' | 'warning';
  detail: string;
  startedText?: string | null;
  expiresText?: string | null;
  actionLabel?: string;
  modalCategory?: SubscriptionModalCategory;
  modalFeatureId?: string;
  dashboardTab?: 'campaigns' | 'post-job' | 'my-jobs' | 'wallet';
  alertField?: 'emailAlertsEnabled' | 'whatsappAlertsEnabled' | 'smsAlertsEnabled';
  alertChecked?: boolean;
}

export interface MembershipHubSnapshot {
  isPaidMember: boolean;
  memberBadgeLabel: string;
  planSubtitle: string;
  statusText: string;
  statusTone: 'active' | 'warning' | 'muted';
  startedText: string | null;
  expiryText: string;
  daysLeftText: string | null;
  walletBalancePkr: number;
  escrowHeldPkr: number;
  renewalCount: number;
  membership: {
    activeCount: number;
    totalCount: number;
    summaryText: string;
    items: HubDetailItem[];
  };
  packages: {
    activeCount: number;
    readyEscrowCount: number;
    summaryText: string;
    items: HubDetailItem[];
  };
  subscriptions: {
    activeCount: number;
    totalCount: number;
    summaryText: string;
    items: HubDetailItem[];
  };
  megaPackages: {
    availableCount: number;
    holdsMegaPlan: boolean;
    activeMegaPackageName: string | null;
    summaryText: string;
    packages: Array<{
      id: string;
      name: string;
      badge?: string;
      pricePkr: number;
      durationDays: number;
      featureCount: number;
      featureNames: string[];
      savingsPkr: number;
      coversWithWallet: boolean;
      shortfallPkr: number;
      isCurrentPlan: boolean;
    }>;
  };
}

export function computeWalletAutoRenewCoverage(
  walletBalance: number | undefined | null,
  packagePrice: number | undefined | null,
  durationDaysRaw: number | undefined | null = 30
): WalletAutoRenewCoverage {
  const walletBalancePkr = Math.max(0, Math.floor(Number(walletBalance || 0) || 0));
  const packagePricePkr = Math.max(0, Math.round(Number(packagePrice || 0) || 0));
  const durationDays = Math.max(1, Math.round(Number(durationDaysRaw || 30) || 30));

  if (packagePricePkr <= 0) {
    return {
      walletBalancePkr,
      packagePricePkr: 0,
      durationDays,
      affordableCycles: 0,
      affordableDays: 0,
      affordableMonthsApprox: 0,
      shortfallPkr: 0,
      coversAtLeastOneCycle: false
    };
  }

  const affordableCycles = Math.floor(walletBalancePkr / packagePricePkr);
  const affordableDays = affordableCycles * durationDays;
  const affordableMonthsApprox = Math.round((affordableDays / 30) * 10) / 10;
  const shortfallPkr = Math.max(0, packagePricePkr - walletBalancePkr);

  return {
    walletBalancePkr,
    packagePricePkr,
    durationDays,
    affordableCycles,
    affordableDays,
    affordableMonthsApprox,
    shortfallPkr,
    coversAtLeastOneCycle: affordableCycles >= 1
  };
}

export function computeCycleSelectionEstimate(
  coverage: WalletAutoRenewCoverage,
  cycles: number | null
): CycleSelectionEstimate {
  if (cycles === null) {
    return {
      cycles: null,
      estimatedCostPkr: null,
      estimatedDurationDays: null,
      coveredByWallet: coverage.coversAtLeastOneCycle,
      topUpNeededPkr: coverage.shortfallPkr,
      remainingBalanceAfterPkr: coverage.coversAtLeastOneCycle
        ? Math.max(0, coverage.walletBalancePkr - coverage.packagePricePkr)
        : coverage.walletBalancePkr
    };
  }

  const safeCycles = Math.max(1, Math.floor(cycles));
  const estimatedCostPkr = safeCycles * coverage.packagePricePkr;
  const estimatedDurationDays = safeCycles * coverage.durationDays;
  const coveredByWallet = coverage.packagePricePkr > 0 && coverage.walletBalancePkr >= estimatedCostPkr;
  const topUpNeededPkr = Math.max(0, estimatedCostPkr - coverage.walletBalancePkr);
  const remainingBalanceAfterPkr = Math.max(0, coverage.walletBalancePkr - estimatedCostPkr);

  return {
    cycles: safeCycles,
    estimatedCostPkr,
    estimatedDurationDays,
    coveredByWallet,
    topUpNeededPkr,
    remainingBalanceAfterPkr
  };
}

export interface DynamicAutoRenewCycleOption {
  cycles: number | null;
  label: string;
  shortLabel: string;
  subLabel: string;
  coveredByWallet: boolean;
}

export function buildDynamicAutoRenewCycleOptions(
  coverage: WalletAutoRenewCoverage
): DynamicAutoRenewCycleOption[] {
  if (coverage.packagePricePkr <= 0) return [];

  const isMonthly = coverage.durationDays % 30 === 0;
  const isWeekly = !isMonthly && coverage.durationDays % 7 === 0;
  const monthsPerCycle = isMonthly ? Math.max(1, Math.round(coverage.durationDays / 30)) : 0;
  const weeksPerCycle = isWeekly ? Math.max(1, Math.round(coverage.durationDays / 7)) : 0;

  const formatDurationLabel = (c: number) => {
    if (isMonthly) {
      const m = c * monthsPerCycle;
      return {
        label: `${m} ${m === 1 ? 'Month' : 'Months'}`,
        shortLabel: `${m} mo`
      };
    }
    const d = c * coverage.durationDays;
    if (isWeekly) {
      const w = c * weeksPerCycle;
      return {
        label: `${w} ${w === 1 ? 'Week' : 'Weeks'} (${d}d)`,
        shortLabel: `${d}d`
      };
    }
    return {
      label: `${d} Days`,
      shortLabel: `${d}d`
    };
  };

  const affordable = Math.max(0, coverage.affordableCycles);
  const maxConsecutive = Math.min(12, Math.max(1, affordable));
  const options: DynamicAutoRenewCycleOption[] = [];

  for (let c = 1; c <= maxConsecutive; c += 1) {
    const { label, shortLabel } = formatDurationLabel(c);
    const est = computeCycleSelectionEstimate(coverage, c);
    options.push({
      cycles: c,
      label,
      shortLabel,
      subLabel: `PKR ${(est.estimatedCostPkr ?? 0).toLocaleString()}`,
      coveredByWallet: est.coveredByWallet
    });
  }

  if (affordable > 12) {
    const maxCap = Math.min(120, affordable);
    const { label, shortLabel } = formatDurationLabel(maxCap);
    const est = computeCycleSelectionEstimate(coverage, maxCap);
    options.push({
      cycles: maxCap,
      label: `Max ${label}`,
      shortLabel: `Max ${shortLabel}`,
      subLabel: `PKR ${(est.estimatedCostPkr ?? 0).toLocaleString()}`,
      coveredByWallet: est.coveredByWallet
    });
  }

  options.push({
    cycles: null,
    label: 'While Balance Lasts',
    shortLabel: 'While Balance Lasts',
    subLabel: `PKR ${coverage.packagePricePkr.toLocaleString()}/cycle`,
    coveredByWallet: coverage.coversAtLeastOneCycle
  });

  return options;
}

export interface ActiveMembershipSummary {
  isPaidMember: boolean;
  canEnableAutoRenew: boolean;
  primaryPlanLabel: string;
  hasEarlyAccess: boolean;
  hasPremiumMembership: boolean;
  earlyAccessExpiresText: string | null;
  premiumMembershipExpiresText: string | null;
  activeMembershipLabels: string[];
}

function formatShortDate(rawDate: string | undefined | null): string | null {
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

function hasActiveFeature(
  user: UserAccount,
  featureId: string,
  nowMs: number
): { active: boolean; startedText: string | null; expiresText: string | null; remainingSlots: number } {
  const entitlement = user.subscriptionEntitlements?.[featureId];
  const membershipActive = String(user.membershipStatus || '').trim().toLowerCase() === 'active';
  const mainExpiryMs = Date.parse(String(user.subscriptionExpiresAt || user.expiryDate || ''));
  const mainNotExpired = !Number.isFinite(mainExpiryMs) || mainExpiryMs > nowMs;

  if (entitlement && entitlement.enabled === true) {
    const expMs = Date.parse(String(entitlement.expiresAt || ''));
    const valid = !Number.isFinite(expMs) || expMs > nowMs;
    if (valid) {
      return {
        active: true,
        startedText: formatShortDate(entitlement.grantedAt || user.activationDate),
        expiresText: formatShortDate(entitlement.expiresAt || user.subscriptionExpiresAt || user.expiryDate),
        remainingSlots: Math.max(0, Number(entitlement.remainingSlots || 0))
      };
    }
  }

  if (
    membershipActive &&
    mainNotExpired &&
    Array.isArray(user.subscriptionFeatureIds) &&
    user.subscriptionFeatureIds.includes(featureId)
  ) {
    return {
      active: true,
      startedText: formatShortDate(entitlement?.grantedAt || user.activationDate),
      expiresText: formatShortDate(user.subscriptionExpiresAt || user.expiryDate),
      remainingSlots: Math.max(0, Number(entitlement?.remainingSlots || 0))
    };
  }

  // Legacy Premium Membership fallback only (never infer Early Access from generic plan)
  if (
    featureId === 'candidate_premium_membership' &&
    membershipActive &&
    mainNotExpired &&
    user.plan === 'Premium' &&
    (!Array.isArray(user.subscriptionFeatureIds) || user.subscriptionFeatureIds.length === 0)
  ) {
    return {
      active: true,
      startedText: formatShortDate(user.activationDate),
      expiresText: formatShortDate(user.subscriptionExpiresAt || user.expiryDate),
      remainingSlots: 0
    };
  }

  return { active: false, startedText: null, expiresText: null, remainingSlots: 0 };
}

export function getActiveMembershipSummary(
  user: UserAccount,
  isPlanExpired = false,
  nowMs = Date.now()
): ActiveMembershipSummary {
  const earlyAccessState = hasActiveFeature(user, 'early_access', nowMs);
  const premiumState = hasActiveFeature(user, 'candidate_premium_membership', nowMs);
  const membershipActive = String(user.membershipStatus || '').trim().toLowerCase() === 'active';
  const subExpiryMs = Date.parse(String(user.subscriptionExpiresAt || user.expiryDate || ''));
  const hasFutureExpiry = Number.isFinite(subExpiryMs) && subExpiryMs > nowMs;
  const mainNotExpired = !isPlanExpired && (!Number.isFinite(subExpiryMs) || subExpiryMs > nowMs);

  const activeMembershipLabels: string[] = [];
  if (earlyAccessState.active) activeMembershipLabels.push('Early Access');
  if (premiumState.active) activeMembershipLabels.push('Premium Membership');

  const isPaidMember =
    (user.plan !== 'Free' && membershipActive && mainNotExpired) ||
    earlyAccessState.active ||
    premiumState.active;

  const canEnableAutoRenew =
    String(user.membershipStatus || '').trim() === 'Active' &&
    Boolean(user.subscriptionExpiresAt) &&
    Date.parse(String(user.subscriptionExpiresAt)) > nowMs;

  const customTier = String(user.membershipTier || '').trim();
  const primaryPlanLabel = !isPaidMember
    ? 'Free Member'
    : customTier && customTier.toLowerCase() !== 'free' && customTier.toLowerCase() !== 'free member'
      ? customTier
      : activeMembershipLabels.length > 0
        ? activeMembershipLabels.join(' + ')
        : 'Premium Member';

  return {
    isPaidMember,
    canEnableAutoRenew: canEnableAutoRenew && (isPaidMember || hasFutureExpiry),
    primaryPlanLabel,
    hasEarlyAccess: earlyAccessState.active,
    hasPremiumMembership: premiumState.active,
    earlyAccessExpiresText: earlyAccessState.expiresText,
    premiumMembershipExpiresText: premiumState.expiresText,
    activeMembershipLabels
  };
}

/**
 * Returns only the enabled paid renewal packages that the user currently holds
 * (Free-tier users receive an empty list so unpurchased catalog plans are never
 * presented as active auto-renewal choices).
 */
export function getPurchasedRenewablePackages<T extends { id?: string; name?: string; enabled?: boolean; pricePkr?: number; featureIds?: string[] }>(
  user: UserAccount,
  allPackages: T[],
  isPlanExpired = false,
  nowMs = Date.now()
): T[] {
  const summary = getActiveMembershipSummary(user, isPlanExpired, nowMs);
  if (!summary.isPaidMember || !Array.isArray(allPackages) || allPackages.length === 0) {
    return [];
  }

  const enabledPaid = allPackages.filter(
    (pkg) => Boolean(pkg && pkg.id && pkg.enabled !== false && Number(pkg.pricePkr || 0) > 0)
  );
  if (enabledPaid.length === 0) return [];

  const activeFeatureSet = new Set<string>();
  const entitlements = user.subscriptionEntitlements || {};
  for (const [fid, ent] of Object.entries(entitlements)) {
    if (!ent || ent.enabled !== true) continue;
    const expMs = Date.parse(String(ent.expiresAt || ''));
    if (!Number.isFinite(expMs) || expMs > nowMs) {
      activeFeatureSet.add(fid);
    }
  }
  const mainExpiryMs = Date.parse(String(user.subscriptionExpiresAt || user.expiryDate || ''));
  const mainValid = !Number.isFinite(mainExpiryMs) || mainExpiryMs > nowMs;
  if (mainValid && Array.isArray(user.subscriptionFeatureIds)) {
    for (const fid of user.subscriptionFeatureIds) {
      if (fid) activeFeatureSet.add(String(fid));
    }
  }
  if (summary.hasEarlyAccess) activeFeatureSet.add('early_access');
  if (summary.hasPremiumMembership) activeFeatureSet.add('candidate_premium_membership');

  const boundPackageId = String(user.autoRenewPackageId || '').trim();
  const tierLower = String(user.membershipTier || '').trim().toLowerCase();
  const hasExplicitTierName = Boolean(tierLower && tierLower !== 'free' && tierLower !== 'free member');

  const scored: Array<{ pkg: T; score: number }> = [];
  for (const pkg of enabledPaid) {
    const pkgId = String(pkg.id || '').trim();
    const pkgNameLower = String(pkg.name || '').trim().toLowerCase();
    const pkgFeatures = Array.isArray(pkg.featureIds)
      ? pkg.featureIds.map((f) => String(f || '').trim()).filter(Boolean)
      : [];

    const isBound = Boolean(boundPackageId && pkgId === boundPackageId);
    const isExactTierMatch = Boolean(hasExplicitTierName && pkgNameLower === tierLower);
    const holdsAllPackageFeatures =
      pkgFeatures.length > 0 && pkgFeatures.every((fid) => activeFeatureSet.has(fid));

    if (!isBound && !isExactTierMatch && !holdsAllPackageFeatures) {
      continue;
    }

    let score = 0;
    if (isBound) score += 1000;
    if (isExactTierMatch) score += 500;
    if (holdsAllPackageFeatures) score += 100 + pkgFeatures.length * 10;
    scored.push({ pkg, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.pkg);
}

export function isMegaBundlePackage(pkg: any): boolean {
  if (!pkg) return false;
  if (pkg.isIndividualFeature === false) return true;
  if (pkg.isIndividualFeature === true) return false;
  const featureCount = Array.isArray(pkg.featureIds) ? pkg.featureIds.length : 0;
  return featureCount >= 2;
}

export function computeMembershipHubSnapshot(params: {
  currentUser: UserAccount;
  renewalPackages: any[];
  userAds: Advertisement[];
  userJobs: Job[];
  readyCampaignPurchases: PaymentTransaction[];
  readyJobPurchases: PaymentTransaction[];
  daysRemaining: number | null;
  isPlanExpired: boolean;
  membershipStatusLabel: string;
  expiryTimeStr: string;
  channelAvailability?: { email?: boolean; whatsapp?: boolean; sms?: boolean };
  nowMs?: number;
}): MembershipHubSnapshot {
  const {
    currentUser,
    renewalPackages,
    userAds,
    userJobs,
    readyCampaignPurchases,
    readyJobPurchases,
    daysRemaining,
    isPlanExpired,
    membershipStatusLabel,
    expiryTimeStr,
    channelAvailability,
    nowMs = Date.now()
  } = params;

  const walletBalancePkr = Math.max(0, Math.floor(Number(currentUser.walletBalance ?? 0) || 0));
  const escrowHeldPkr = Math.max(0, Math.floor(Number(currentUser.walletEscrowBalance ?? 0) || 0));
  const renewalCount = typeof currentUser.renewalCount === 'number' && Number.isFinite(currentUser.renewalCount)
    ? Math.max(0, currentUser.renewalCount)
    : 0;

  const membershipStatusLower = String(currentUser.membershipStatus || '').trim().toLowerCase();
  const isPaidActive =
    currentUser.plan !== 'Free' &&
    membershipStatusLower === 'active' &&
    !isPlanExpired;

  const earlyAccessState = hasActiveFeature(currentUser, 'early_access', nowMs);
  const premiumMemberState = hasActiveFeature(currentUser, 'candidate_premium_membership', nowMs);

  const hasAnyActiveSubscriptionFeature =
    earlyAccessState.active ||
    premiumMemberState.active ||
    (membershipStatusLower === 'active' && !isPlanExpired && currentUser.plan === 'Premium');

  const memberBadgeLabel = hasAnyActiveSubscriptionFeature || isPaidActive
    ? (String(currentUser.membershipTier || '').trim() || (currentUser.plan === 'Premium' ? 'Premium Member' : 'Active Member'))
    : 'Free Member';

  const statusText = isPaidActive
    ? 'Active & Verified'
    : isPlanExpired || membershipStatusLower === 'expired'
      ? 'Plan Expired (Free Tier)'
      : membershipStatusLower === 'revoked'
        ? 'Revoked (Free Tier)'
        : 'Free Account';

  const statusTone: 'active' | 'warning' | 'muted' = isPaidActive
    ? 'active'
    : isPlanExpired || membershipStatusLower === 'expired' || membershipStatusLower === 'revoked'
      ? 'warning'
      : 'muted';

  const planSubtitle = isPaidActive
    ? `Active plan: ${memberBadgeLabel}`
    : 'No paid membership plan purchased yet — using standard Free Member access';

  const daysLeftText = isPaidActive && daysRemaining !== null && daysRemaining > 0
    ? `${daysRemaining}d remaining`
    : null;

  // 1. Membership Pillar (Early Access + Premium Membership)
  const membershipItems: HubDetailItem[] = [
    {
      id: 'early_access',
      label: 'Early Access Jobs',
      statusLabel: earlyAccessState.active ? 'Active' : 'Free Tier (Locked)',
      tone: earlyAccessState.active ? 'active' : 'muted',
      startedText: earlyAccessState.startedText,
      expiresText: earlyAccessState.expiresText,
      detail: earlyAccessState.active
        ? `Early job feed unlocked${earlyAccessState.expiresText ? ` until ${earlyAccessState.expiresText}` : ''}`
        : 'Upgrade to view Early Access jobs before public release',
      actionLabel: earlyAccessState.active ? undefined : 'Unlock Early Access',
      modalCategory: 'membership_plans',
      modalFeatureId: 'early_access'
    },
    {
      id: 'candidate_premium_membership',
      label: 'Premium Membership',
      statusLabel: premiumMemberState.active ? 'Active' : 'Free Member',
      tone: premiumMemberState.active ? 'active' : 'muted',
      startedText: premiumMemberState.startedText,
      expiresText: premiumMemberState.expiresText,
      detail: premiumMemberState.active
        ? `Locked job fields & 1-click apply unlocked${premiumMemberState.expiresText ? ` until ${premiumMemberState.expiresText}` : ''}`
        : 'Unlock premium-only job details, contact info & direct apply',
      actionLabel: premiumMemberState.active ? undefined : 'Upgrade Membership',
      modalCategory: 'membership_plans',
      modalFeatureId: 'candidate_premium_membership'
    }
  ];
  const membershipActiveCount = [earlyAccessState.active, premiumMemberState.active].filter(Boolean).length;

  // 2. Packages Pillar (Ad Campaigns, CV Packages/Designs, Job Posting Packages)
  const activeOrPendingAds = (userAds || []).filter((ad) =>
    ['active', 'pending_approval', 'scheduled', 'paused'].includes(String(ad?.status || '').toLowerCase())
  );
  const campaignEntitlement = hasActiveFeature(currentUser, 'campaign_credits', nowMs);
  const campaignCreditsList = Array.isArray(currentUser.subscriptionEntitlements?.campaign_credits?.campaignCredits)
    ? currentUser.subscriptionEntitlements.campaign_credits.campaignCredits
    : [];
  const totalCampaignCreditSlots = campaignCreditsList.reduce(
    (sum: number, c: any) => sum + Math.max(0, Number(c?.quantity || 0)),
    0
  );
  const adPackagesCount = activeOrPendingAds.length + readyCampaignPurchases.length + (campaignEntitlement.active ? 1 : 0);

  const cvBuilderEnt = hasActiveFeature(currentUser, 'cv_builder', nowMs);
  const activeCvPackages = (currentUser.cvPackageEntitlements || []).filter((pkg: any) => pkg && pkg.status !== 'Revoked');
  const activeCvDesigns = (currentUser.cvDesignEntitlements || []).filter((des: any) => des && des.status !== 'Revoked');
  const cvPackagesTotal = activeCvPackages.length + activeCvDesigns.length + (cvBuilderEnt.active ? 1 : 0);

  const jobTierFeatureIds = [
    'urgent_job_posting',
    'featured_job_posting',
    'pinned_job_posting',
    'vip_job_posting',
    'future_job_posting',
    'premium_job_posting'
  ];
  const activeJobSlotEntitlements = jobTierFeatureIds
    .map((fid) => ({ fid, state: hasActiveFeature(currentUser, fid, nowMs) }))
    .filter((entry) => entry.state.active);
  const totalJobPackageSlots = activeJobSlotEntitlements.reduce((sum, e) => sum + Math.max(1, e.state.remainingSlots), 0);
  const paidJobsCount = (userJobs || []).filter((j) => j && j.paymentStatus === 'Paid' && j.status === 'Approved').length;
  const jobPackagesCount = readyJobPurchases.length + activeJobSlotEntitlements.length;

  const packageItems: HubDetailItem[] = [
    {
      id: 'pkg-ads',
      label: 'Ad Campaign Packages',
      statusLabel:
        readyCampaignPurchases.length > 0
          ? `${readyCampaignPurchases.length} Ready in Escrow`
          : activeOrPendingAds.length > 0 || campaignEntitlement.active
            ? `${activeOrPendingAds.length} Campaigns${totalCampaignCreditSlots > 0 ? ` · ${totalCampaignCreditSlots} Credits` : ''}`
            : 'None Purchased',
      tone: readyCampaignPurchases.length > 0 ? 'pending' : (activeOrPendingAds.length > 0 || campaignEntitlement.active) ? 'active' : 'muted',
      detail:
        readyCampaignPurchases.length > 0
          ? 'Escrow budget reserved — complete ad creative details to submit.'
          : campaignEntitlement.active
            ? `Subscription campaign credits active (${totalCampaignCreditSlots} placement slots).`
            : 'Launch banner, popup, or inline feed campaigns from your wallet.',
      actionLabel: readyCampaignPurchases.length > 0 ? 'Complete Campaign' : adPackagesCount > 0 ? 'Manage Ads' : 'Buy Ad Package',
      ...(readyCampaignPurchases.length > 0 || adPackagesCount > 0
        ? { dashboardTab: 'campaigns' as const }
        : { modalCategory: 'ads_campaigns' as const })
    },
    {
      id: 'pkg-cv',
      label: 'CV Packages & Designs',
      statusLabel:
        cvPackagesTotal > 0
          ? `${cvPackagesTotal} Active`
          : 'Free Tier Only',
      tone: cvPackagesTotal > 0 ? 'active' : 'muted',
      detail:
        cvPackagesTotal > 0
          ? [
              cvBuilderEnt.active ? 'Premium CV Builder' : null,
              activeCvPackages.length > 0 ? `${activeCvPackages.length} CV Export Package${activeCvPackages.length > 1 ? 's' : ''}` : null,
              activeCvDesigns.length > 0 ? `${activeCvDesigns.length} Designer Template${activeCvDesigns.length > 1 ? 's' : ''}` : null
            ].filter(Boolean).join(' · ')
          : 'Purchase ATS un-watermarked PDF exports or premium CV templates.',
      actionLabel: cvPackagesTotal > 0 ? 'Upgrade CV Plan' : 'Buy CV Package',
      modalCategory: 'cv_career',
      modalFeatureId: 'cv_builder'
    },
    {
      id: 'pkg-jobs',
      label: 'Job Posting Packages',
      statusLabel:
        readyJobPurchases.length > 0
          ? `${readyJobPurchases.length} Ready in Escrow`
          : activeJobSlotEntitlements.length > 0
            ? `${totalJobPackageSlots} Slot${totalJobPackageSlots > 1 ? 's' : ''} Active`
            : paidJobsCount > 0
              ? `${paidJobsCount} Paid Job${paidJobsCount > 1 ? 's' : ''}`
              : 'None Purchased',
      tone: readyJobPurchases.length > 0 ? 'pending' : activeJobSlotEntitlements.length > 0 ? 'active' : 'muted',
      detail:
        readyJobPurchases.length > 0
          ? 'Posting fee locked in escrow — complete your job listing to publish.'
          : activeJobSlotEntitlements.length > 0
            ? `${activeJobSlotEntitlements.length} tier allowance active for priority job posts.`
            : 'Boost hiring visibility with Urgent, Featured, Pinned, or VIP job tiers.',
      actionLabel: readyJobPurchases.length > 0 ? 'Complete Job Post' : 'Buy Job Package',
      ...(readyJobPurchases.length > 0
        ? { dashboardTab: 'post-job' as const }
        : { modalCategory: 'job_posting' as const })
    }
  ];
  const packagesActiveCount =
    (adPackagesCount > 0 ? 1 : 0) +
    (cvPackagesTotal > 0 ? 1 : 0) +
    (jobPackagesCount > 0 || paidJobsCount > 0 ? 1 : 0);

  // 3. Subscriptions Pillar (SMS, WhatsApp, Email Alerts)
  const emailEnt = hasActiveFeature(currentUser, 'email_alerts', nowMs);
  const waEnt = hasActiveFeature(currentUser, 'whatsapp_alerts', nowMs);
  const smsEnt = hasActiveFeature(currentUser, 'sms_alerts', nowMs);

  const subscriptionItems: HubDetailItem[] = [
    {
      id: 'sub-whatsapp',
      label: 'WhatsApp Alerts',
      statusLabel: waEnt.active
        ? (currentUser.whatsappAlertsEnabled ? 'Active · On' : 'Entitled · Paused')
        : (channelAvailability?.whatsapp === false ? 'Unavailable' : 'Not Subscribed'),
      tone: waEnt.active && currentUser.whatsappAlertsEnabled ? 'active' : waEnt.active ? 'pending' : 'muted',
      startedText: waEnt.startedText,
      expiresText: waEnt.expiresText,
      detail: waEnt.active
        ? 'Instant job alerts delivered to your WhatsApp number.'
        : 'Receive instant WhatsApp broadcasts when matching jobs go live.',
      actionLabel: waEnt.active ? undefined : 'Subscribe',
      modalCategory: 'alerts_early_access',
      modalFeatureId: 'whatsapp_alerts',
      alertField: 'whatsappAlertsEnabled',
      alertChecked: currentUser.whatsappAlertsEnabled === true
    },
    {
      id: 'sub-sms',
      label: 'SMS Alerts',
      statusLabel: smsEnt.active
        ? (currentUser.smsAlertsEnabled ? 'Active · On' : 'Entitled · Paused')
        : (channelAvailability?.sms === false ? 'Unavailable' : 'Not Subscribed'),
      tone: smsEnt.active && currentUser.smsAlertsEnabled ? 'active' : smsEnt.active ? 'pending' : 'muted',
      startedText: smsEnt.startedText,
      expiresText: smsEnt.expiresText,
      detail: smsEnt.active
        ? 'Direct SMS alerts for urgent & priority openings.'
        : 'Get fast SMS job notifications even without internet data.',
      actionLabel: smsEnt.active ? undefined : 'Subscribe',
      modalCategory: 'alerts_early_access',
      modalFeatureId: 'sms_alerts',
      alertField: 'smsAlertsEnabled',
      alertChecked: currentUser.smsAlertsEnabled === true
    },
    {
      id: 'sub-email',
      label: 'Email Alerts',
      statusLabel: emailEnt.active
        ? (currentUser.emailAlertsEnabled ? 'Active · On' : 'Entitled · Paused')
        : 'Not Subscribed',
      tone: emailEnt.active && currentUser.emailAlertsEnabled ? 'active' : emailEnt.active ? 'pending' : 'muted',
      startedText: emailEnt.startedText,
      expiresText: emailEnt.expiresText,
      detail: emailEnt.active
        ? 'Daily & instant curated job digests to your email inbox.'
        : 'Unlock instant curated email digests tailored to your profile.',
      actionLabel: emailEnt.active ? undefined : 'Subscribe',
      modalCategory: 'alerts_early_access',
      modalFeatureId: 'email_alerts',
      alertField: 'emailAlertsEnabled',
      alertChecked: currentUser.emailAlertsEnabled === true
    }
  ];
  const subscriptionsActiveCount = [waEnt.active, smsEnt.active, emailEnt.active].filter(Boolean).length;

  // 4. Mega Packages Pillar (Admin-enabled All-in-One Bundles)
  const adminMegaPackages = (renewalPackages || []).filter(isMegaBundlePackage);
  const currentTierLower = String(currentUser.membershipTier || '').trim().toLowerCase();
  const matchedMegaPkg = isPaidActive
    ? adminMegaPackages.find((pkg: any) => String(pkg?.name || '').trim().toLowerCase() === currentTierLower)
    : undefined;

  const megaPackagesList = adminMegaPackages.map((pkg: any) => {
    const pricePkr = Math.max(0, Math.round(Number(pkg?.pricePkr || 0) || 0));
    const durationDays = Math.max(1, Math.round(Number(pkg?.durationDays || 30) || 30));
    const undiscounted = Math.max(0, Math.round(Number(pkg?.undiscountedPricePkr || 0) || 0));
    const savingsPkr = undiscounted > pricePkr ? undiscounted - pricePkr : 0;
    const featureNames: string[] = [
      ...(Array.isArray(pkg?.featureLabels) ? pkg.featureLabels : []),
      ...(Array.isArray(pkg?.features) ? pkg.features : [])
    ].filter(Boolean);
    const featureCount = Array.isArray(pkg?.featureIds) ? pkg.featureIds.length : featureNames.length;
    const coversWithWallet = pricePkr > 0 && walletBalancePkr >= pricePkr;
    const shortfallPkr = Math.max(0, pricePkr - walletBalancePkr);
    const isCurrentPlan = Boolean(matchedMegaPkg && matchedMegaPkg.id === pkg.id);

    return {
      id: String(pkg.id),
      name: String(pkg.name || 'Mega Package'),
      badge: pkg.badge ? String(pkg.badge) : undefined,
      pricePkr,
      durationDays,
      featureCount,
      featureNames,
      savingsPkr,
      coversWithWallet,
      shortfallPkr,
      isCurrentPlan
    };
  });

  return {
    isPaidMember: isPaidActive,
    memberBadgeLabel,
    planSubtitle,
    statusText: isPaidActive ? membershipStatusLabel : statusText,
    statusTone,
    startedText: formatShortDate(currentUser.activationDate),
    expiryText: isPaidActive ? expiryTimeStr : 'No active paid expiry',
    daysLeftText,
    walletBalancePkr,
    escrowHeldPkr,
    renewalCount,
    membership: {
      activeCount: membershipActiveCount,
      totalCount: membershipItems.length,
      summaryText: membershipActiveCount > 0 ? `${membershipActiveCount}/2 Active` : 'Free Tier',
      items: membershipItems
    },
    packages: {
      activeCount: packagesActiveCount,
      readyEscrowCount: readyCampaignPurchases.length + readyJobPurchases.length,
      summaryText:
        readyCampaignPurchases.length + readyJobPurchases.length > 0
          ? `${readyCampaignPurchases.length + readyJobPurchases.length} Ready in Escrow`
          : packagesActiveCount > 0
            ? `${packagesActiveCount} Active Category`
            : 'None Purchased',
      items: packageItems
    },
    subscriptions: {
      activeCount: subscriptionsActiveCount,
      totalCount: subscriptionItems.length,
      summaryText: subscriptionsActiveCount > 0 ? `${subscriptionsActiveCount}/3 Active` : 'Not Subscribed',
      items: subscriptionItems
    },
    megaPackages: {
      availableCount: megaPackagesList.length,
      holdsMegaPlan: Boolean(matchedMegaPkg),
      activeMegaPackageName: matchedMegaPkg ? String(matchedMegaPkg.name) : null,
      summaryText: matchedMegaPkg
        ? `Active: ${matchedMegaPkg.name}`
        : megaPackagesList.length > 0
          ? `${megaPackagesList.length} All-in-One Plan${megaPackagesList.length > 1 ? 's' : ''}`
          : 'Check Catalog',
      packages: megaPackagesList
    }
  };
}
