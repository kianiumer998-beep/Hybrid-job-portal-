export type PaidJobCategoryKey =
  | 'vip_bundle'
  | 'featured_top'
  | 'featured'
  | 'urgent'
  | 'future_job'
  | 'standard_paid'
  | 'free';

export type PaidJobCategoryFilter =
  | 'all'
  | 'all_paid'
  | 'vip_bundle'
  | 'featured_top'
  | 'featured'
  | 'urgent'
  | 'future_job'
  | 'standard_paid'
  | 'escrow_paid'
  | 'subscription_slot'
  | 'free_only';

export type JobLifecycleFilter = 'all' | 'active' | 'inactive' | 'expired';

export type PendingPaymentStateFilter =
  | 'all'
  | 'escrow_held'
  | 'paid'
  | 'subscription_slot'
  | 'unpaid'
  | 'refunded'
  | 'free_exempt';

export interface PaidJobClassification {
  isPaid: boolean;
  category: PaidJobCategoryKey;
  categoryLabel: string;
  isVip: boolean;
  isPinnedTop: boolean;
  isFeatured: boolean;
  isUrgent: boolean;
  isFuture: boolean;
  isStandardPaid: boolean;
  isEscrowPaid: boolean;
  isEscrowHeld: boolean;
  isSubscriptionSlot: boolean;
  isSlotExpired: boolean;
  isSuspendedInactive: boolean;
  isPaymentInactive: boolean;
  isExpired: boolean;
  lifecycleStatus: 'active' | 'inactive' | 'expired';
  lifecycleLabel: string;
  paymentState: Exclude<PendingPaymentStateFilter, 'all'>;
  paymentStateLabel: string;
  amountPkr: number;
}

export const PAID_JOB_CATEGORY_LABELS: Record<PaidJobCategoryKey, string> = {
  vip_bundle: 'VIP Ultimate Bundle',
  featured_top: 'Pinned Top #1',
  featured: 'Featured Placement',
  urgent: 'Urgent Hiring',
  future_job: 'Future / Advance Intake',
  standard_paid: 'Standard Paid',
  free: 'Free / Standard'
};

export const PAID_JOB_CATEGORY_OPTIONS: Array<{ value: PaidJobCategoryFilter; label: string }> = [
  { value: 'all', label: 'All Jobs (Paid & Free)' },
  { value: 'all_paid', label: 'All Paid Jobs' },
  { value: 'vip_bundle', label: 'VIP Ultimate Bundle' },
  { value: 'featured_top', label: 'Pinned Top #1' },
  { value: 'featured', label: 'Featured Placement' },
  { value: 'urgent', label: 'Urgent Hiring' },
  { value: 'future_job', label: 'Future / Advance Intake' },
  { value: 'standard_paid', label: 'Standard Paid Job' },
  { value: 'escrow_paid', label: 'Escrow / Direct Paid' },
  { value: 'subscription_slot', label: 'Subscription Slot Paid' },
  { value: 'free_only', label: 'Free / Unpaid / Exempt Only' }
];

export const JOB_LIFECYCLE_FILTER_OPTIONS: Array<{ value: JobLifecycleFilter; label: string }> = [
  { value: 'all', label: 'All Statuses (Active, Inactive & Expired)' },
  { value: 'active', label: 'Active (Live & Running)' },
  { value: 'inactive', label: 'Inactive (Suspended / Slot Expired / Payment Inactive)' },
  { value: 'expired', label: 'Expired (Deadline / Validity Passed)' }
];

export const PENDING_PAYMENT_STATE_OPTIONS: Array<{ value: PendingPaymentStateFilter; label: string }> = [
  { value: 'all', label: 'All Payment States' },
  { value: 'escrow_held', label: 'Escrow Held (Paid — Ready to Approve)' },
  { value: 'paid', label: 'Paid / Captured' },
  { value: 'subscription_slot', label: 'Subscription Slot Applied' },
  { value: 'unpaid', label: 'Unpaid / Awaiting Payment' },
  { value: 'refunded', label: 'Refunded / Escrow Released' },
  { value: 'free_exempt', label: 'Free / Exempt' }
];

function parseDateMs(raw: unknown): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const dmy = trimmed.match(/^(\d{1,2})[-\/\.](\d{1,2})[-\/\.](\d{4})$/);
  if (dmy) {
    const day = parseInt(dmy[1], 10);
    const month = parseInt(dmy[2], 10) - 1;
    const year = parseInt(dmy[3], 10);
    const d = new Date(year, month, day, 23, 59, 59);
    if (d.getFullYear() === year && d.getMonth() === month && d.getDate() === day) {
      return d.getTime();
    }
  }
  const ts = Date.parse(trimmed);
  if (!Number.isFinite(ts)) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const d = new Date(ts);
    d.setHours(23, 59, 59, 999);
    return d.getTime();
  }
  return ts;
}

export function isClientJobDeadlineExpired(job: any, now = Date.now()): boolean {
  if (!job || typeof job !== 'object') return false;
  if (job.status === 'Expired' || job.isExpired === true) return true;
  if (job.restoredAt && job.isExpired === false && (job.status === 'Approved' || !job.status)) {
    return false;
  }
  const deadlineRaw = job.deadlineDate || job.deadline || job.closingDeadline;
  const deadlineMs = parseDateMs(deadlineRaw);
  if (deadlineMs !== null && now > deadlineMs + 86400000) return true;
  const expiryMs = parseDateMs(job.expiryDate);
  if (expiryMs !== null && now > expiryMs) return true;
  return false;
}

export function classifyPaidJob(job: any, now = Date.now()): PaidJobClassification {
  const safeJob = job && typeof job === 'object' ? job : {};
  const tier = String(safeJob.priorityTier || '').trim().toLowerCase();
  const slotFeature = String(safeJob.subscriptionSlotFeatureId || '').trim().toLowerCase();
  const paymentStatus = String(safeJob.paymentStatus || '').trim();
  const escrowStatus = String(safeJob.escrowStatus || '').trim().toUpperCase();

  const snapshotCost = Number(safeJob.paidJobPricingSnapshot?.totalCostPkr || 0);
  const escrowAmt = Number(safeJob.escrowAmountPkr || 0);
  const amountPkr = Math.max(
    Number.isFinite(escrowAmt) ? escrowAmt : 0,
    Number.isFinite(snapshotCost) ? snapshotCost : 0
  );

  const isSubscriptionSlot = Boolean(slotFeature);
  const slotExpiresMs = parseDateMs(safeJob.subscriptionSlotExpiresAt);
  const isSlotExpired = Boolean(
    safeJob.subscriptionSlotExpired === true ||
      (isSubscriptionSlot && slotExpiresMs !== null && slotExpiresMs <= now)
  );

  const hasTxEvidence = Boolean(
    safeJob.paymentTransactionId ||
      safeJob.walletTxId ||
      safeJob.transactionRef ||
      safeJob.paidJobPricingSnapshot ||
      amountPkr > 0
  );
  const isEscrowHeld = paymentStatus === 'Escrow' && (escrowStatus === 'HELD' || !escrowStatus);
  const isEscrowPaid =
    paymentStatus === 'Escrow' ||
    paymentStatus === 'Paid' ||
    escrowStatus === 'HELD' ||
    escrowStatus === 'CAPTURED' ||
    hasTxEvidence;

  // Determine primary paid tier category.
  // Check subscriptionSlotFeatureId as fallback because expired subscription slots reset priorityTier to 'standard' on read.
  const isVip =
    tier === 'vip_bundle' ||
    safeJob.vipBundle === true ||
    slotFeature === 'vip_job_posting' ||
    slotFeature === 'premium_job_posting' ||
    Boolean(safeJob.isPinnedTop && safeJob.featured && safeJob.urgent);

  const isPinnedTop =
    !isVip &&
    (tier === 'featured_top' ||
      safeJob.isPinnedTop === true ||
      slotFeature === 'pinned_job_posting');

  const isFeatured =
    !isVip &&
    !isPinnedTop &&
    (tier === 'featured' ||
      safeJob.featured === true ||
      slotFeature === 'featured_job_posting');

  const isUrgent =
    !isVip &&
    !isPinnedTop &&
    !isFeatured &&
    (tier === 'urgent' ||
      safeJob.urgent === true ||
      slotFeature === 'urgent_job_posting');

  const isFuture =
    !isVip &&
    !isPinnedTop &&
    !isFeatured &&
    !isUrgent &&
    (tier === 'future_job' ||
      safeJob.isFutureJob === true ||
      slotFeature === 'future_job_posting');

  const hasPaidTier = isVip || isPinnedTop || isFeatured || isUrgent || isFuture;
  const isStandardPaid =
    !hasPaidTier &&
    (paymentStatus === 'Paid' ||
      paymentStatus === 'Escrow' ||
      paymentStatus === 'Refunded' ||
      hasTxEvidence ||
      isSubscriptionSlot);

  const category: PaidJobCategoryKey = isVip
    ? 'vip_bundle'
    : isPinnedTop
    ? 'featured_top'
    : isFeatured
    ? 'featured'
    : isUrgent
    ? 'urgent'
    : isFuture
    ? 'future_job'
    : isStandardPaid
    ? 'standard_paid'
    : 'free';

  const isPaid = category !== 'free';

  const isSuspendedInactive =
    safeJob.isSuspended === true || String(safeJob.status || '') === 'Suspended';
  const isExpired = isClientJobDeadlineExpired(safeJob, now);
  const isPaymentInactive =
    paymentStatus === 'Refunded' ||
    paymentStatus === 'Unpaid' ||
    paymentStatus === 'Overdue' ||
    escrowStatus === 'RELEASED';

  const lifecycleStatus: 'active' | 'inactive' | 'expired' = isSuspendedInactive
    ? 'inactive'
    : isSlotExpired || (isPaid && isPaymentInactive)
    ? 'inactive'
    : isExpired
    ? 'expired'
    : 'active';

  const lifecycleLabel = isSuspendedInactive
    ? 'Inactive (Suspended)'
    : isSlotExpired
    ? 'Inactive (Slot Expired)'
    : isPaid && isPaymentInactive
    ? paymentStatus === 'Refunded' || escrowStatus === 'RELEASED'
      ? 'Inactive (Refunded)'
      : `Inactive (${paymentStatus || 'Unpaid'})`
    : isExpired
    ? 'Expired'
    : 'Active';

  let paymentState: Exclude<PendingPaymentStateFilter, 'all'> = 'free_exempt';
  let paymentStateLabel = 'Free / Exempt';
  if (isEscrowHeld) {
    paymentState = 'escrow_held';
    paymentStateLabel = 'Escrow HELD';
  } else if (paymentStatus === 'Refunded' || escrowStatus === 'RELEASED') {
    paymentState = 'refunded';
    paymentStateLabel = 'Refunded';
  } else if (isSubscriptionSlot) {
    paymentState = 'subscription_slot';
    paymentStateLabel = isSlotExpired ? 'Slot Expired' : 'Subscription Slot';
  } else if (paymentStatus === 'Paid' || escrowStatus === 'CAPTURED') {
    paymentState = 'paid';
    paymentStateLabel = 'Paid';
  } else if (paymentStatus === 'Unpaid' || paymentStatus === 'Overdue' || paymentStatus === 'Pending') {
    paymentState = 'unpaid';
    paymentStateLabel = paymentStatus;
  } else if (hasPaidTier && paymentStatus !== 'Exempt') {
    paymentState = isEscrowPaid ? 'paid' : 'unpaid';
    paymentStateLabel = isEscrowPaid ? 'Paid' : 'Paid Tier';
  }

  return {
    isPaid,
    category,
    categoryLabel: PAID_JOB_CATEGORY_LABELS[category],
    isVip,
    isPinnedTop,
    isFeatured,
    isUrgent,
    isFuture,
    isStandardPaid,
    isEscrowPaid,
    isEscrowHeld,
    isSubscriptionSlot,
    isSlotExpired,
    isSuspendedInactive,
    isPaymentInactive,
    isExpired,
    lifecycleStatus,
    lifecycleLabel,
    paymentState,
    paymentStateLabel,
    amountPkr
  };
}

export function matchesPaidJobCategory(job: any, filter: PaidJobCategoryFilter | string): boolean {
  if (!filter || filter === 'all') return true;
  const info = classifyPaidJob(job);
  switch (filter) {
    case 'all_paid':
      return info.isPaid;
    case 'vip_bundle':
      return info.category === 'vip_bundle';
    case 'featured_top':
      return info.category === 'featured_top';
    case 'featured':
      return info.category === 'featured';
    case 'urgent':
      return info.category === 'urgent';
    case 'future_job':
      return info.category === 'future_job';
    case 'standard_paid':
      return info.category === 'standard_paid';
    case 'escrow_paid':
      return info.isPaid && info.isEscrowPaid;
    case 'subscription_slot':
      return info.isSubscriptionSlot;
    case 'free_only':
      return !info.isPaid;
    default:
      return true;
  }
}

export function matchesJobLifecycleFilter(job: any, filter: JobLifecycleFilter | string): boolean {
  if (!filter || filter === 'all') return true;
  const info = classifyPaidJob(job);
  const rawStatus = String(job?.status || 'Approved');
  if (filter === 'active') return info.lifecycleStatus === 'active' && rawStatus !== 'Suspended';
  if (filter === 'inactive') return info.lifecycleStatus === 'inactive';
  if (filter === 'expired') return info.lifecycleStatus === 'expired';
  // Backwards-compatible preset values ('Approved', 'Suspended', 'Expired')
  if (filter === 'Approved') return info.lifecycleStatus === 'active';
  if (filter === 'Suspended') return info.isSuspendedInactive;
  if (filter === 'Expired') return info.lifecycleStatus === 'expired';
  return rawStatus === filter;
}

export function matchesPendingPaymentState(job: any, filter: PendingPaymentStateFilter | string): boolean {
  if (!filter || filter === 'all') return true;
  const info = classifyPaidJob(job);
  return info.paymentState === filter;
}
