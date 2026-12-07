import { getPlacementDisplayName, AdPlacement } from '../types/ad';
import { PaymentTransaction } from '../types/job';

export type PaymentTypeFilter =
  | 'all'
  | 'deposit'
  | 'subscription'
  | 'job'
  | 'ad'
  | 'cv'
  | 'refund'
  | 'escrow';

export type PaymentStatusFilter =
  | 'all'
  | 'approved'
  | 'pending'
  | 'refunded'
  | 'rejected';

export type PaymentDateRangeFilter = 'all' | 'today' | '7d' | '30d' | 'custom';

export type PaymentSortOrder = 'newest' | 'oldest' | 'amount_desc' | 'amount_asc';

export interface PaymentHistoryFilterState {
  search: string;
  type: PaymentTypeFilter;
  status: PaymentStatusFilter;
  method: string; // 'all' or normalized payment method label
  dateRange: PaymentDateRangeFilter;
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
  sort: PaymentSortOrder;
}

export const DEFAULT_PAYMENT_HISTORY_FILTERS: PaymentHistoryFilterState = {
  search: '',
  type: 'all',
  status: 'all',
  method: 'all',
  dateRange: 'all',
  fromDate: '',
  toDate: '',
  sort: 'newest'
};

export function hasActivePaymentFilters(filters: PaymentHistoryFilterState): boolean {
  return Boolean(
    filters.search.trim() ||
    filters.type !== 'all' ||
    filters.status !== 'all' ||
    filters.method !== 'all' ||
    filters.dateRange !== 'all' ||
    filters.fromDate ||
    filters.toDate ||
    filters.sort !== 'newest'
  );
}

export function resolveTransactionItemLabel(tx: PaymentTransaction | any): string {
  if (!tx) return '—';
  if (tx.jobTitleRef) return String(tx.jobTitleRef);
  if (tx.adTitleRef) return String(tx.adTitleRef);
  if (tx.requestedJobPurchase?.tierName) return String(tx.requestedJobPurchase.tierName);
  if (tx.jobPurchaseSnapshot?.tierName) return String(tx.jobPurchaseSnapshot.tierName);
  if (tx.requestedCampaignPurchase?.placement) {
    return getPlacementDisplayName(tx.requestedCampaignPurchase.placement as AdPlacement);
  }
  if (tx.campaignPurchaseSnapshot?.placement) {
    return getPlacementDisplayName(tx.campaignPurchaseSnapshot.placement as AdPlacement);
  }
  if (tx.cvPurchaseSnapshot?.templateName) return String(tx.cvPurchaseSnapshot.templateName);
  if (tx.requestedPlanName) return String(tx.requestedPlanName);
  if (tx.requestedPackageSnapshot?.name) return String(tx.requestedPackageSnapshot.name);
  if (tx.packageSnapshot?.name) return String(tx.packageSnapshot.name);
  if (tx.plan) return String(tx.plan);
  if (tx.type === 'Subscription') return 'Subscription';
  if (tx.type === 'Wallet Deposit') return 'Wallet Deposit';
  if (tx.type === 'Refund') return 'Wallet Refund';
  return String(tx.type || '—');
}

export function getTransactionTimestampMs(tx: PaymentTransaction | any): number {
  const candidates = [tx?.createdAt, tx?.verifiedAt, tx?.dateTime];
  for (const raw of candidates) {
    if (!raw) continue;
    const str = String(raw).trim();
    if (!str) continue;
    // Handle "YYYY-MM-DD HH:MM" reliably across timezones
    const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(str)
      ? str.replace(' ', 'T')
      : str;
    const ms = Date.parse(normalized);
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

export function extractAvailablePaymentMethods(transactions: PaymentTransaction[]): string[] {
  const map = new Map<string, string>();
  for (const tx of Array.isArray(transactions) ? transactions : []) {
    const raw = String(tx?.paymentMethod || '').trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (!map.has(key)) {
      map.set(key, raw);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
}

export function matchesTransactionTypeFilter(tx: any, typeFilter: PaymentTypeFilter): boolean {
  if (typeFilter === 'all') return true;
  const type = String(tx?.type || '').trim().toLowerCase();
  const escrow = String(tx?.escrowStatus || '').trim().toUpperCase();
  const status = String(tx?.status || '').trim().toLowerCase();

  switch (typeFilter) {
    case 'deposit':
      return type === 'wallet deposit';
    case 'subscription':
      return type === 'subscription' || Boolean(tx?.requestedPlanId || tx?.requestedPackageSnapshot || tx?.packageSnapshot);
    case 'job':
      return (
        type === 'job posting' ||
        type === 'job posting fee' ||
        Boolean(tx?.jobIdRef || tx?.jobTitleRef || tx?.requestedJobPurchase || tx?.jobPurchaseSnapshot)
      );
    case 'ad':
      return (
        type === 'advertisement' ||
        type === 'ad campaign fee' ||
        Boolean(tx?.adIdRef || tx?.adTitleRef || tx?.requestedCampaignPurchase || tx?.campaignPurchaseSnapshot)
      );
    case 'cv':
      return (
        type.includes('cv') ||
        Boolean(tx?.cvTemplateId || tx?.cvPurchaseSnapshot || tx?.cvEntitlementGranted)
      );
    case 'refund':
      return (
        type === 'refund' ||
        status === 'refunded' ||
        escrow === 'RELEASED' ||
        tx?.refunded === true ||
        tx?.compensated === true
      );
    case 'escrow':
      return (
        escrow === 'HELD' ||
        escrow === 'HOLDING' ||
        tx?.jobPurchaseStatus === 'READY_FOR_JOB' ||
        tx?.jobPurchaseStatus === 'NEEDS_TOP_UP' ||
        tx?.campaignPurchaseStatus === 'READY_FOR_CAMPAIGN' ||
        tx?.campaignPurchaseStatus === 'NEEDS_TOP_UP'
      );
    default:
      return true;
  }
}

export function matchesTransactionStatusFilter(tx: any, statusFilter: PaymentStatusFilter): boolean {
  if (statusFilter === 'all') return true;
  const status = String(tx?.status || '').trim().toLowerCase();
  const escrow = String(tx?.escrowStatus || '').trim().toUpperCase();

  switch (statusFilter) {
    case 'approved':
      return status === 'success';
    case 'pending':
      return status === 'pending' || status === 'verifying' || status === 'verificationuncertain';
    case 'refunded':
      return status === 'refunded' || escrow === 'RELEASED' || tx?.refunded === true;
    case 'rejected':
      return status === 'failed' || status === 'rejected' || status === 'cancelled';
    default:
      return true;
  }
}

export function filterAndSortPaymentTransactions(
  transactions: PaymentTransaction[],
  filters: PaymentHistoryFilterState,
  nowMs: number = Date.now()
): PaymentTransaction[] {
  const query = filters.search.trim().toLowerCase();
  const methodFilter = filters.method.trim().toLowerCase();

  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  const todayStartMs = startOfToday.getTime();

  const fromMs = filters.fromDate ? Date.parse(`${filters.fromDate}T00:00:00`) : NaN;
  const toMs = filters.toDate ? Date.parse(`${filters.toDate}T23:59:59.999`) : NaN;

  const filtered = (Array.isArray(transactions) ? transactions : []).filter((rawTx) => {
    if (!rawTx) return false;
    const tx: any = rawTx;

    if (!matchesTransactionTypeFilter(tx, filters.type)) return false;
    if (!matchesTransactionStatusFilter(tx, filters.status)) return false;

    if (methodFilter && methodFilter !== 'all') {
      const txMethod = String(tx.paymentMethod || '').trim().toLowerCase();
      if (txMethod !== methodFilter) return false;
    }

    if (filters.dateRange !== 'all') {
      const txMs = getTransactionTimestampMs(tx);
      if (!txMs) return false;
      if (filters.dateRange === 'today') {
        if (txMs < todayStartMs) return false;
      } else if (filters.dateRange === '7d') {
        if (txMs < nowMs - 7 * 24 * 60 * 60 * 1000) return false;
      } else if (filters.dateRange === '30d') {
        if (txMs < nowMs - 30 * 24 * 60 * 60 * 1000) return false;
      } else if (filters.dateRange === 'custom') {
        if (Number.isFinite(fromMs) && txMs < fromMs) return false;
        if (Number.isFinite(toMs) && txMs > toMs) return false;
      }
    }

    if (query) {
      const itemLabel = resolveTransactionItemLabel(tx);
      const haystack = [
        tx.id,
        tx.transactionId,
        tx.type,
        tx.status,
        tx.paymentMethod,
        tx.depositBankOrWalletName,
        tx.senderName,
        tx.senderPhoneOrAccount,
        tx.dateTime,
        itemLabel,
        String(tx.amount ?? '')
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a: any, b: any) => {
    switch (filters.sort) {
      case 'oldest':
        return getTransactionTimestampMs(a) - getTransactionTimestampMs(b);
      case 'amount_desc':
        return Number(b?.amount || 0) - Number(a?.amount || 0);
      case 'amount_asc':
        return Number(a?.amount || 0) - Number(b?.amount || 0);
      case 'newest':
      default:
        return getTransactionTimestampMs(b) - getTransactionTimestampMs(a);
    }
  });

  return sorted;
}

export interface FilteredPaymentSummary {
  count: number;
  totalAmountPkr: number;
  approvedCount: number;
  pendingCount: number;
  escrowCount: number;
}

export function computeFilteredPaymentSummary(
  transactions: PaymentTransaction[]
): FilteredPaymentSummary {
  let totalAmountPkr = 0;
  let approvedCount = 0;
  let pendingCount = 0;
  let escrowCount = 0;

  for (const tx of Array.isArray(transactions) ? transactions : []) {
    if (!tx) continue;
    const amt = Number(tx.amount || 0);
    if (Number.isFinite(amt) && amt > 0) totalAmountPkr += amt;
    const status = String(tx.status || '').trim().toLowerCase();
    const escrow = String((tx as any).escrowStatus || '').trim().toUpperCase();
    if (status === 'success') approvedCount += 1;
    else if (status === 'pending' || status === 'verifying' || status === 'verificationuncertain') pendingCount += 1;
    if (escrow === 'HELD' || escrow === 'HOLDING') escrowCount += 1;
  }

  return {
    count: transactions.length,
    totalAmountPkr,
    approvedCount,
    pendingCount,
    escrowCount
  };
}
