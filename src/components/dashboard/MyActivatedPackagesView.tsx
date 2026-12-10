import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Clock,
  Crown,
  History,
  Layers,
  PackageCheck
} from 'lucide-react';
import { Job, PaymentTransaction, UserAccount } from '../../types/job';
import { Advertisement } from '../../types/ad';
import { SubscriptionModalCategory } from '../../utils/membershipHub';
import { getUserActiveCommercialSnapshot } from '../../utils/subscriptionModalFilters';
import { AutoRenewDropdownPanel, AutoRenewTriggerButton } from './AutoRenewDropdownPanel';

interface MyActivatedPackagesViewProps {
  currentUser: UserAccount;
  pricingData?: any;
  renewalPackages: any[];
  renewalPackageId: string;
  onChangeRenewalPackageId: (packageId: string) => void;
  userTransactions: PaymentTransaction[];
  userAds: Advertisement[];
  userJobs: Job[];
  readyCampaignPurchases: PaymentTransaction[];
  readyJobPurchases: PaymentTransaction[];
  daysRemaining: number | null;
  isPlanExpired: boolean;
  membershipStatusLabel: string;
  expiryTimeStr: string;
  activationTimeStr: string;
  onOpenSubscriptionModal: (options?: {
    category?: SubscriptionModalCategory;
    featureId?: string;
    packageId?: string;
  }) => void;
  onOpenDepositModal: (suggestedAmount?: number) => void;
  onUpdateProfile: (data: Partial<UserAccount>) => Promise<any> | boolean | void;
  onViewPaymentHistory: () => void;
  onOpenMembershipPlans: () => void;
  onCompleteReadyCampaign?: (tx: PaymentTransaction) => void;
  onCompleteReadyJob?: (tx: PaymentTransaction) => void;
  onBackToOverview: () => void;
}

interface ActivatedPackageRecord {
  id: string;
  name: string;
  categoryLabel: string;
  statusLabel: string;
  statusTone: 'active' | 'expired' | 'pending' | 'escrow';
  startDateText: string;
  endDateText: string;
  remainingText: string;
  paymentAmountPkr: number | null;
  paymentStatusText: string;
  paymentMethodText: string;
  cycleOrQuotaText: string | null;
  actionLabel?: string;
  onAction?: () => void;
}

function formatDateDisplay(raw: string | undefined | null, fallback = '—'): string {
  if (!raw) return fallback;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === 'Not recorded' || trimmed === 'Not set' || trimmed === '—') return fallback;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return trimmed;
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function formatTxStatus(status: string | undefined): string {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'success' || s === 'approved' || s === 'completed') return 'Paid';
  if (s === 'pending') return 'Pending Verification';
  if (s === 'verifying' || s === 'verificationuncertain') return 'Verifying';
  if (s === 'refunded') return 'Refunded';
  if (s === 'failed' || s === 'rejected') return 'Rejected';
  return status ? String(status) : 'Recorded';
}

function findMatchingTransaction(
  transactions: PaymentTransaction[],
  keywords: string[],
  allowedTypes?: string[]
): PaymentTransaction | undefined {
  const cleanKeywords = keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (cleanKeywords.length === 0 && (!allowedTypes || allowedTypes.length === 0)) return undefined;

  const sorted = [...transactions].sort((a, b) => {
    const tB = Date.parse(String(b.dateTime || '')) || 0;
    const tA = Date.parse(String(a.dateTime || '')) || 0;
    return tB - tA;
  });

  return sorted.find((tx) => {
    const typeLower = String(tx.type || '').toLowerCase();
    if (allowedTypes && allowedTypes.length > 0 && !allowedTypes.some((t) => typeLower.includes(t))) {
      return false;
    }
    if (cleanKeywords.length === 0) return true;
    const blob = [tx.jobTitleRef, tx.type, (tx as any).plan, (tx as any).packageId, (tx as any).featureId]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return cleanKeywords.some((kw) => blob.includes(kw));
  });
}

export const MyActivatedPackagesView: React.FC<MyActivatedPackagesViewProps> = ({
  currentUser,
  pricingData,
  renewalPackages,
  renewalPackageId,
  onChangeRenewalPackageId,
  userTransactions,
  userAds,
  userJobs,
  readyCampaignPurchases,
  readyJobPurchases,
  daysRemaining,
  isPlanExpired,
  membershipStatusLabel,
  expiryTimeStr,
  activationTimeStr,
  onOpenSubscriptionModal,
  onOpenDepositModal,
  onUpdateProfile,
  onViewPaymentHistory,
  onOpenMembershipPlans,
  onCompleteReadyCampaign,
  onCompleteReadyJob,
  onBackToOverview
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expired' | 'pending'>('all');
  const [autoRenewOpen, setAutoRenewOpen] = useState<boolean>(false);

  const snapshot = useMemo(
    () => getUserActiveCommercialSnapshot(currentUser, pricingData),
    [currentUser, pricingData]
  );

  const purchasedRecords = useMemo<ActivatedPackageRecord[]>(() => {
    const records: ActivatedPackageRecord[] = [];
    const seenIds = new Set<string>();
    const nowMs = Date.now();

    const addRecord = (rec: ActivatedPackageRecord) => {
      if (seenIds.has(rec.id)) return;
      seenIds.add(rec.id);
      records.push(rec);
    };

    const latestSubTx = findMatchingTransaction(
      userTransactions,
      [String(currentUser.membershipTier || ''), 'subscription', 'membership'],
      ['subscription']
    );

    const hasPrimaryHistory =
      snapshot.isPaidMember ||
      currentUser.plan !== 'Free' ||
      Boolean(currentUser.subscriptionExpiresAt || currentUser.expiryDate) ||
      isPlanExpired;

    if (hasPrimaryHistory && (snapshot.isPaidMember || isPlanExpired || String(currentUser.membershipTier || '').trim())) {
      const matchedCatalogPkg = renewalPackages.find(
        (p) =>
          p?.id === currentUser.autoRenewPackageId ||
          String(p?.name || '').trim().toLowerCase() === String(currentUser.membershipTier || '').trim().toLowerCase()
      );
      const isActive = snapshot.isPaidMember && !isPlanExpired;
      addRecord({
        id: 'primary-membership',
        name:
          String(currentUser.membershipTier || '').trim() ||
          (currentUser.plan !== 'Free' ? `${currentUser.plan} Plan` : 'Membership Plan'),
        categoryLabel: 'Membership Plan',
        statusLabel: isActive ? membershipStatusLabel || 'Active' : isPlanExpired ? 'Expired' : String(currentUser.membershipStatus || 'Inactive'),
        statusTone: isActive ? 'active' : 'expired',
        startDateText: formatDateDisplay(currentUser.activationDate, activationTimeStr || '—'),
        endDateText: formatDateDisplay(currentUser.subscriptionExpiresAt || currentUser.expiryDate, expiryTimeStr || '—'),
        remainingText:
          isActive && daysRemaining !== null
            ? `${daysRemaining} days remaining`
            : isPlanExpired
              ? 'Expired — ready to renew'
              : 'Active',
        paymentAmountPkr: latestSubTx?.amount ?? (matchedCatalogPkg ? Number(matchedCatalogPkg.pricePkr || 0) : null),
        paymentStatusText: latestSubTx ? formatTxStatus(latestSubTx.status) : isActive ? 'Paid' : 'Recorded',
        paymentMethodText: latestSubTx?.paymentMethod || 'Wallet / Verified',
        cycleOrQuotaText: [
          typeof currentUser.renewalCount === 'number' ? `Renewals: ${currentUser.renewalCount}` : null,
          currentUser.autoRenew ? 'Auto-Renew ON' : 'Auto-Renew OFF'
        ]
          .filter(Boolean)
          .join(' · '),
        actionLabel: isActive ? 'Extend / Upgrade' : 'Renew Now',
        onAction: () =>
          onOpenSubscriptionModal({
            category: 'membership_plans',
            packageId: matchedCatalogPkg?.id
          })
      });
    }

    // Entitlements (active or expired) from subscriptionEntitlements
    const entitlements = currentUser.subscriptionEntitlements || {};
    for (const [fid, ent] of Object.entries(entitlements)) {
      if (!ent || !ent.enabled) continue;
      const expMs = Date.parse(String(ent.expiresAt || ''));
      const expired = Number.isFinite(expMs) && expMs <= nowMs;
      const daysLeft = Number.isFinite(expMs) ? Math.max(0, Math.ceil((expMs - nowMs) / 86400000)) : null;

      const labelMap: Record<string, { label: string; cat: SubscriptionModalCategory; categoryLabel: string }> = {
        early_access: { label: 'Early Access Jobs', cat: 'membership_plans', categoryLabel: 'Membership' },
        candidate_premium_membership: { label: 'Premium Membership', cat: 'membership_plans', categoryLabel: 'Membership' },
        whatsapp_alerts: { label: 'WhatsApp Job Alerts', cat: 'alerts_early_access', categoryLabel: 'Alert Subscription' },
        email_alerts: { label: 'Email Job Alerts', cat: 'alerts_early_access', categoryLabel: 'Alert Subscription' },
        sms_alerts: { label: 'SMS Job Alerts', cat: 'alerts_early_access', categoryLabel: 'Alert Subscription' },
        cv_builder: { label: 'CV Builder Access', cat: 'cv_career', categoryLabel: 'CV Package' },
        campaign_credits: { label: 'Ad Campaign Credits', cat: 'ads_campaigns', categoryLabel: 'Ad Credits' },
        urgent_job_posting: { label: 'Urgent Job Slots', cat: 'job_posting', categoryLabel: 'Job Posting' },
        featured_job_posting: { label: 'Featured Job Slots', cat: 'job_posting', categoryLabel: 'Job Posting' },
        pinned_job_posting: { label: 'Pinned Top Job Slots', cat: 'job_posting', categoryLabel: 'Job Posting' },
        vip_job_posting: { label: 'VIP Job Slots', cat: 'job_posting', categoryLabel: 'Job Posting' },
        future_job_posting: { label: 'Future Job Slots', cat: 'job_posting', categoryLabel: 'Job Posting' },
        premium_job_posting: { label: 'Standard Job Slots', cat: 'job_posting', categoryLabel: 'Job Posting' }
      };

      const meta = labelMap[fid] || {
        label: fid.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        cat: 'all_enabled' as SubscriptionModalCategory,
        categoryLabel: 'Feature Package'
      };

      const matchedTx = findMatchingTransaction(userTransactions, [meta.label, fid.replace(/_/g, ' ')]);

      const quotaParts: string[] = [];
      if (typeof ent.remainingSlots === 'number') quotaParts.push(`${ent.remainingSlots} slots left`);
      if (ent.unlimitedMessages) quotaParts.push('Unlimited alerts/mo');
      else if (typeof ent.monthlyMessageQuota === 'number' && ent.monthlyMessageQuota > 0) {
        const used = Math.max(0, Number(ent.messagesSentThisCycle || 0));
        quotaParts.push(`${Math.max(0, ent.monthlyMessageQuota - used)}/${ent.monthlyMessageQuota} alerts left`);
      }

      addRecord({
        id: `ent:${fid}`,
        name: meta.label,
        categoryLabel: meta.categoryLabel,
        statusLabel: expired ? 'Expired' : 'Active',
        statusTone: expired ? 'expired' : 'active',
        startDateText: formatDateDisplay(ent.grantedAt || currentUser.activationDate),
        endDateText: formatDateDisplay(ent.expiresAt || currentUser.subscriptionExpiresAt, 'Ongoing'),
        remainingText: expired ? 'Expired' : daysLeft !== null ? `${daysLeft}d left` : 'Ongoing',
        paymentAmountPkr: matchedTx?.amount ?? latestSubTx?.amount ?? null,
        paymentStatusText: matchedTx ? formatTxStatus(matchedTx.status) : 'Paid',
        paymentMethodText: matchedTx?.paymentMethod || latestSubTx?.paymentMethod || 'Subscription',
        cycleOrQuotaText: quotaParts.join(' · ') || null,
        actionLabel: expired ? 'Renew' : 'Extend',
        onAction: () => onOpenSubscriptionModal({ category: meta.cat, featureId: fid })
      });
    }

    // CV Packages
    for (const cvPkg of currentUser.cvPackageEntitlements || []) {
      const pkgAny = cvPkg as any;
      if (!cvPkg || pkgAny.status === 'Revoked') continue;
      const expMs = Date.parse(String(cvPkg.expiresAt || ''));
      const expired = Number.isFinite(expMs) && expMs <= nowMs;
      const daysLeft = Number.isFinite(expMs) ? Math.max(0, Math.ceil((expMs - nowMs) / 86400000)) : null;
      const totalCreates = Math.max(0, Number(cvPkg?.limits?.cvCreateLimit || 0));
      const usedCreates = Math.max(0, Number(cvPkg?.usage?.cvCreateLimit || 0));
      const txMatch = findMatchingTransaction(userTransactions, [String(cvPkg.packageName || ''), 'cv']);

      addRecord({
        id: `cvpkg:${cvPkg.packageId || cvPkg.packageName}`,
        name: String(cvPkg.packageName || 'CV Package'),
        categoryLabel: 'CV Export Package',
        statusLabel: expired ? 'Expired' : String(pkgAny.status || 'Active'),
        statusTone: expired ? 'expired' : 'active',
        startDateText: formatDateDisplay(cvPkg.grantedAt),
        endDateText: formatDateDisplay(cvPkg.expiresAt, 'Ongoing'),
        remainingText: expired ? 'Expired' : daysLeft !== null ? `${daysLeft}d left` : 'Active',
        paymentAmountPkr: txMatch?.amount ?? null,
        paymentStatusText: txMatch ? formatTxStatus(txMatch.status) : 'Paid',
        paymentMethodText: txMatch?.paymentMethod || 'Wallet / Verified',
        cycleOrQuotaText: totalCreates > 0 ? `${Math.max(0, totalCreates - usedCreates)}/${totalCreates} CVs left` : null,
        actionLabel: 'Renew / Upgrade',
        onAction: () => onOpenSubscriptionModal({ category: 'cv_career' })
      });
    }

    // CV Design Entitlements
    for (const des of currentUser.cvDesignEntitlements || []) {
      const desAny = des as any;
      if (!des || desAny.status === 'Revoked') continue;
      const txMatch = findMatchingTransaction(userTransactions, [String(des.templateName || ''), 'cv design']);
      addRecord({
        id: `cvdes:${des.templateId || des.templateName}`,
        name: `${String(des.templateName || 'Premium CV Design')} Template`,
        categoryLabel: 'CV Design',
        statusLabel: String(desAny.status || 'Active'),
        statusTone: 'active',
        startDateText: formatDateDisplay(desAny.grantedAt),
        endDateText: formatDateDisplay(desAny.expiresAt, 'Lifetime / Active'),
        remainingText: 'Unlocked',
        paymentAmountPkr: txMatch?.amount ?? null,
        paymentStatusText: txMatch ? formatTxStatus(txMatch.status) : 'Paid',
        paymentMethodText: txMatch?.paymentMethod || 'Wallet / Verified',
        cycleOrQuotaText: null
      });
    }

    // Ready-in-Escrow Campaign Purchases
    for (const tx of readyCampaignPurchases || []) {
      addRecord({
        id: `escrow-ad:${tx.id}`,
        name: tx.jobTitleRef || 'Ad Campaign Escrow Credit',
        categoryLabel: 'Escrow Ad Package',
        statusLabel: 'Ready in Escrow',
        statusTone: 'escrow',
        startDateText: formatDateDisplay(tx.dateTime),
        endDateText: 'Awaiting Launch',
        remainingText: 'Escrow Reserved',
        paymentAmountPkr: Number(tx.amount || 0),
        paymentStatusText: formatTxStatus(tx.status),
        paymentMethodText: tx.paymentMethod || 'Wallet / Escrow',
        cycleOrQuotaText: 'Complete creative details to publish',
        actionLabel: 'Complete Campaign',
        onAction: () => onCompleteReadyCampaign?.(tx)
      });
    }

    // Ready-in-Escrow Job Purchases
    for (const tx of readyJobPurchases || []) {
      addRecord({
        id: `escrow-job:${tx.id}`,
        name: tx.jobTitleRef || 'Job Posting Escrow Slot',
        categoryLabel: 'Escrow Job Package',
        statusLabel: 'Ready in Escrow',
        statusTone: 'escrow',
        startDateText: formatDateDisplay(tx.dateTime),
        endDateText: 'Awaiting Post',
        remainingText: 'Escrow Reserved',
        paymentAmountPkr: Number(tx.amount || 0),
        paymentStatusText: formatTxStatus(tx.status),
        paymentMethodText: tx.paymentMethod || 'Wallet / Escrow',
        cycleOrQuotaText: 'Complete job form to publish',
        actionLabel: 'Complete Job Post',
        onAction: () => onCompleteReadyJob?.(tx)
      });
    }

    // Pending package / subscription / campaign / job purchase transactions
    for (const tx of userTransactions || []) {
      const statusLower = String(tx.status || '').toLowerCase();
      if (!['pending', 'verifying', 'verificationuncertain'].includes(statusLower)) continue;
      const typeLower = String(tx.type || '').toLowerCase();
      if (typeLower.includes('deposit') && !typeLower.includes('subscription') && !typeLower.includes('package')) {
        continue;
      }
      addRecord({
        id: `pending-tx:${tx.id}`,
        name: tx.jobTitleRef || tx.type || 'Package Order',
        categoryLabel: tx.type || 'Order',
        statusLabel: formatTxStatus(tx.status),
        statusTone: 'pending',
        startDateText: formatDateDisplay(tx.dateTime),
        endDateText: 'Pending Activation',
        remainingText: 'Awaiting Approval',
        paymentAmountPkr: Number(tx.amount || 0),
        paymentStatusText: formatTxStatus(tx.status),
        paymentMethodText: tx.paymentMethod || 'Manual Transfer',
        cycleOrQuotaText: tx.transactionId ? `Ref: ${tx.transactionId}` : null
      });
    }

    // Paid Approved / Active Ads & Jobs summary items if purchased directly
    for (const ad of userAds || []) {
      const adAny = ad as any;
      const st = String(ad?.status || '').toLowerCase();
      if (!['active', 'pending_approval', 'scheduled', 'paused'].includes(st)) continue;
      const adTx = findMatchingTransaction(userTransactions, [String(ad.title || ''), String(ad.placement || '')]);
      addRecord({
        id: `ad:${ad.id}`,
        name: String(ad.title || ad.placement || 'Ad Campaign'),
        categoryLabel: 'Ad Campaign',
        statusLabel: st === 'pending_approval' ? 'Pending Approval' : st.charAt(0).toUpperCase() + st.slice(1),
        statusTone: st === 'pending_approval' ? 'pending' : 'active',
        startDateText: formatDateDisplay(adAny.startDate || adAny.startsAt || ad.createdAt),
        endDateText: formatDateDisplay(adAny.endDate || adAny.expiresAt, 'Scheduled'),
        remainingText: adAny.durationHours ? `${adAny.durationHours}h duration` : 'Active',
        paymentAmountPkr: adTx?.amount ?? (typeof adAny.costPkr === 'number' ? adAny.costPkr : typeof adAny.pricePaidPkr === 'number' ? adAny.pricePaidPkr : null),
        paymentStatusText: adTx ? formatTxStatus(adTx.status) : ad.paymentStatus || 'Paid',
        paymentMethodText: adTx?.paymentMethod || 'Wallet / Verified',
        cycleOrQuotaText: ad.placement ? `Placement: ${ad.placement}` : null
      });
    }

    for (const job of userJobs || []) {
      if (!job || job.paymentStatus !== 'Paid') continue;
      const jobAny = job as any;
      const jobTx = findMatchingTransaction(userTransactions, [String(job.title || '')]);
      const isPending = job.status === 'Pending';
      addRecord({
        id: `job:${job.id}`,
        name: String(job.title || 'Paid Job Listing'),
        categoryLabel: 'Paid Job Listing',
        statusLabel: String(job.status || 'Paid'),
        statusTone: isPending ? 'pending' : job.status === 'Approved' ? 'active' : 'expired',
        startDateText: formatDateDisplay(job.postedAt || job.createdAt),
        endDateText: formatDateDisplay(jobAny.expiryDate || jobAny.deadline || jobAny.expiresAt, 'Ongoing'),
        remainingText: job.priorityTier ? `Tier: ${job.priorityTier}` : 'Paid Post',
        paymentAmountPkr: jobTx?.amount ?? null,
        paymentStatusText: jobTx ? formatTxStatus(jobTx.status) : 'Paid',
        paymentMethodText: jobTx?.paymentMethod || 'Wallet / Verified',
        cycleOrQuotaText: null
      });
    }

    return records;
  }, [
    currentUser,
    snapshot,
    renewalPackages,
    userTransactions,
    userAds,
    userJobs,
    readyCampaignPurchases,
    readyJobPurchases,
    daysRemaining,
    isPlanExpired,
    membershipStatusLabel,
    expiryTimeStr,
    activationTimeStr,
    onOpenSubscriptionModal,
    onCompleteReadyCampaign,
    onCompleteReadyJob
  ]);

  const filteredRecords = useMemo(() => {
    if (statusFilter === 'all') return purchasedRecords;
    if (statusFilter === 'pending') {
      return purchasedRecords.filter((r) => r.statusTone === 'pending' || r.statusTone === 'escrow');
    }
    return purchasedRecords.filter((r) => r.statusTone === statusFilter);
  }, [purchasedRecords, statusFilter]);

  const counts = useMemo(
    () => ({
      all: purchasedRecords.length,
      active: purchasedRecords.filter((r) => r.statusTone === 'active').length,
      expired: purchasedRecords.filter((r) => r.statusTone === 'expired').length,
      pending: purchasedRecords.filter((r) => r.statusTone === 'pending' || r.statusTone === 'escrow').length
    }),
    [purchasedRecords]
  );

  const walletBalancePkr = Math.max(0, Math.floor(Number(currentUser.walletBalance ?? 0) || 0));

  return (
    <section
      aria-label="My Activated Packages"
      className="bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-5 text-white space-y-3.5 shadow-xl"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-800 pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <PackageCheck className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400 shrink-0" />
            <h2 className="text-sm sm:text-base font-black text-white truncate">My Packages</h2>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-800 text-slate-200 border border-slate-700 tabular-nums">
              {purchasedRecords.length} Total
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
            Only packages, memberships, credits &amp; subscriptions you have activated or purchased.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <AutoRenewTriggerButton
            currentUser={currentUser}
            isOpen={autoRenewOpen}
            onToggle={() => setAutoRenewOpen((prev) => !prev)}
          />
          <button
            type="button"
            onClick={onOpenMembershipPlans}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] inline-flex items-center gap-1 cursor-pointer"
          >
            <Crown className="w-3.5 h-3.5" />
            <span>Membership &amp; Plans</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenSubscriptionModal({ category: 'all_enabled' })}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>All Packages</span>
          </button>
          <button
            type="button"
            onClick={onBackToOverview}
            className="px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
        </div>
      </div>

      {/* Top Expandable Plan Auto-Renew Panel */}
      {autoRenewOpen && (
        <AutoRenewDropdownPanel
          currentUser={currentUser}
          pricingData={pricingData}
          renewalPackages={renewalPackages}
          selectedPackageId={renewalPackageId}
          onChangeSelectedPackageId={onChangeRenewalPackageId}
          isPlanExpired={isPlanExpired}
          modalCategory="membership_plans"
          onUpdateProfile={onUpdateProfile}
          onOpenDepositModal={onOpenDepositModal}
          onOpenSubscriptionModal={onOpenSubscriptionModal}
          onClose={() => setAutoRenewOpen(false)}
        />
      )}

      {/* Compact Summary Strip (Plan · Wallet · Active · Renewals) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
          <div className="text-[10px] font-bold uppercase text-slate-400">Current Plan</div>
          <div className="text-xs font-black text-white truncate mt-0.5">{snapshot.planName}</div>
        </div>
        <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
          <div className="text-[10px] font-bold uppercase text-slate-400">Wallet Balance</div>
          <div className="text-xs font-black font-mono text-emerald-400 tabular-nums mt-0.5">
            PKR {walletBalancePkr.toLocaleString()}
          </div>
        </div>
        <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
          <div className="text-[10px] font-bold uppercase text-slate-400">Active / Total</div>
          <div className="text-xs font-black text-white tabular-nums mt-0.5">
            {counts.active} Active · {counts.expired} Expired
          </div>
        </div>
        <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
          <div className="text-[10px] font-bold uppercase text-slate-400">Renewals</div>
          <div className="text-xs font-black text-slate-200 tabular-nums mt-0.5">
            {Number(currentUser.renewalCount || 0)} Done · {currentUser.autoRenew ? 'Auto ON' : 'Manual'}
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      {purchasedRecords.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800">
            {(
              [
                { id: 'all', label: `All (${counts.all})` },
                { id: 'active', label: `Active (${counts.active})` },
                { id: 'expired', label: `Expired (${counts.expired})` },
                { id: 'pending', label: `Pending / Escrow (${counts.pending})` }
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer tabular-nums transition-colors ${
                  statusFilter === tab.id
                    ? 'bg-emerald-500 text-slate-950 font-bold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onViewPaymentHistory}
            className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            <span>Full Payment Receipts</span>
          </button>
        </div>
      )}

      {/* Activated / Purchased Packages List ONLY */}
      {filteredRecords.length === 0 ? (
        <div className="p-5 rounded-xl bg-slate-950/80 border border-slate-800 text-center space-y-2.5">
          <p className="text-xs text-slate-300">
            {purchasedRecords.length === 0
              ? 'You have not activated or purchased any packages yet.'
              : 'No purchased packages match this filter.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onOpenMembershipPlans}
              className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer"
            >
              Explore Membership &amp; Plans
            </button>
            <button
              type="button"
              onClick={() => onOpenSubscriptionModal({ category: 'all_enabled' })}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-xs cursor-pointer"
            >
              Browse All Packages
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {filteredRecords.map((rec) => {
            const toneClass =
              rec.statusTone === 'active'
                ? 'text-emerald-300 bg-emerald-500/12 border-emerald-500/30'
                : rec.statusTone === 'pending' || rec.statusTone === 'escrow'
                  ? 'text-amber-300 bg-amber-500/12 border-amber-500/30'
                  : 'text-rose-300 bg-rose-500/12 border-rose-500/30';

            return (
              <div
                key={rec.id}
                className="p-3 rounded-xl bg-slate-950/90 border border-slate-800 space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  {/* Title + Status */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-xs sm:text-sm font-bold text-white truncate">{rec.name}</h3>
                      <div className="text-[10px] text-slate-400">{rec.categoryLabel}</div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${toneClass}`}>
                      {rec.statusLabel}
                    </span>
                  </div>

                  {/* Key Metadata Grid */}
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-1.5 border-t border-slate-800/80 text-[11px] font-mono tabular-nums">
                    <div>
                      <span className="text-[10px] text-slate-500 block font-sans">Start Date</span>
                      <span className="text-slate-200 font-semibold inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>{rec.startDateText}</span>
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block font-sans">End / Expiry</span>
                      <span className="text-slate-200 font-semibold inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>{rec.endDateText}</span>
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block font-sans">Remaining</span>
                      <span
                        className={`font-bold ${
                          rec.statusTone === 'active'
                            ? 'text-emerald-300'
                            : rec.statusTone === 'expired'
                              ? 'text-rose-300'
                              : 'text-amber-300'
                        }`}
                      >
                        {rec.remainingText}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block font-sans">Payment</span>
                      <span className="text-slate-200 font-semibold">
                        {rec.paymentAmountPkr !== null && rec.paymentAmountPkr > 0
                          ? `PKR ${Number(rec.paymentAmountPkr).toLocaleString()} · ${rec.paymentStatusText}`
                          : rec.paymentStatusText}
                      </span>
                    </div>
                  </div>

                  {/* Method + Cycles/Quota line */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 pt-1 border-t border-slate-800/60">
                    <span>Method: <strong className="text-slate-200">{rec.paymentMethodText}</strong></span>
                    {rec.cycleOrQuotaText && <span className="text-sky-300 font-semibold">{rec.cycleOrQuotaText}</span>}
                  </div>
                </div>

                {rec.actionLabel && rec.onAction && (
                  <button
                    type="button"
                    onClick={rec.onAction}
                    className="w-full py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-emerald-300 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <span>{rec.actionLabel}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
