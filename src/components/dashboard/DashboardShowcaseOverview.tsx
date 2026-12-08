import React, { useEffect, useMemo, useState } from 'react';
import './DashboardShowcaseOverview.css';
import {
  ArrowRight,
  BriefcaseBusiness,
  Check,
  ChevronDown,
  Crown,
  FileText,
  LayoutGrid,
  Megaphone,
  Menu,
  Package,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserRound,
  Wallet
} from 'lucide-react';
import { UserDashboardFinancialSummary } from '../../utils/dashboardFinance';
import { PaymentStatusFilter, PaymentTypeFilter } from '../../utils/paymentHistoryFilters';
import { UserAccount } from '../../types/job';
import { api } from '../../services/api';
import {
  SubscriptionModalCategory,
  buildDynamicAutoRenewCycleOptions,
  computeCycleSelectionEstimate,
  computeWalletAutoRenewCoverage,
  getActiveMembershipSummary,
  getPurchasedRenewablePackages
} from '../../utils/membershipHub';

export type DashboardShowcaseDesign =
  | 'showcase_1'
  | 'showcase_2'
  | 'showcase_3'
  | 'showcase_4'
  | 'showcase_3_refined';

export interface ShowcaseCvMetrics {
  cvDocumentsCount: number;
  userDocumentsCount: number;
  activeCvPackagesCount: number;
  remainingCvCreates: number;
  remainingCvExports: number;
}

interface DashboardShowcaseOverviewProps {
  desktopDesign: string;
  mobileDesign: string;
  currentUser: UserAccount;
  isPlanExpired?: boolean;
  renewalPackages?: any[];
  renewalPackageId?: string;
  onChangeRenewalPackageId?: (pkgId: string) => void;
  userName: string;
  userEmail: string;
  avatarUrl?: string | null;
  planName: string;
  walletBalance: number;
  escrowBalance: number;
  jobsCount: number;
  campaignsCount: number;
  financialSummary: UserDashboardFinancialSummary;
  activeFeatureCount: number;
  cvMetrics: ShowcaseCvMetrics;
  summaryContent: React.ReactNode;
  membershipContent: React.ReactNode;
  escrowContent: React.ReactNode;
  promoContent: React.ReactNode;
  recommendationsContent: React.ReactNode;
  historyContent: React.ReactNode;
  showMembershipHub?: boolean;
  showAutoRenewCard?: boolean;
  showPromoBannerCard?: boolean;
  onAddFunds: () => void;
  onOpenDepositModal?: (suggestedAmount?: number) => void;
  onPostJob: () => void;
  onLaunchCampaign: () => void;
  onMyAds: () => void;
  onViewJobs: () => void;
  onOpenEscrowDetails: () => void;
  onOpenEscrowFiltered?: (filter: 'all' | 'campaigns' | 'jobs') => void;
  onViewDepositHistory: () => void;
  onViewPaymentHistory: () => void;
  onViewFilteredHistory?: (type: PaymentTypeFilter, status?: PaymentStatusFilter) => void;
  onOpenCvBuilder: () => void;
  onOpenCvPackages?: () => void;
  onViewDocuments: () => void;
  onOpenPackages: () => void;
  onOpenCategory?: (category: SubscriptionModalCategory) => void;
  onUpgradePlan: () => void;
  onRenewSubscription?: () => void;
  onViewPackages: () => void;
  onOpenMenu?: () => void;
  onCompleteReadyJobPurchase?: () => void;
  onCompleteReadyCampaignPurchase?: () => void;
  onUpdateProfile?: (updated: Partial<UserAccount> | UserAccount) => Promise<boolean> | boolean | void;
}

const DESIGNS: Record<
  DashboardShowcaseDesign,
  { name: string; shell: string; hero: string; accent: string; card: string; muted: string }
> = {
  showcase_1: {
    name: 'Clean SaaS',
    shell: 'ds-theme-clean bg-slate-950 text-slate-100',
    hero: 'bg-slate-900 border-slate-800',
    accent: 'bg-emerald-500 text-slate-950',
    card: 'bg-slate-900 border-slate-800',
    muted: 'text-slate-400'
  },
  showcase_2: {
    name: 'Elegant Dark',
    shell: 'ds-theme-dark bg-[#080d18] text-slate-100',
    hero: 'bg-gradient-to-br from-[#111827] via-[#101827] to-[#17251f] border-amber-500/25',
    accent: 'bg-amber-400 text-slate-950',
    card: 'bg-[#111827] border-slate-700/80',
    muted: 'text-slate-400'
  },
  showcase_3: {
    name: 'Soft Delicate',
    shell: 'ds-theme-soft bg-[#f2f6f3] text-slate-800',
    hero: 'bg-gradient-to-r from-white to-[#e8f2eb] border-[#d5e5d9]',
    accent: 'bg-emerald-700 text-white',
    card: 'bg-white border-[#dbe7de] shadow-sm',
    muted: 'text-slate-500'
  },
  showcase_4: {
    name: 'Modern Managed',
    shell: 'ds-theme-managed bg-[#0c1725] text-slate-100',
    hero: 'bg-gradient-to-r from-[#14283a] to-[#10251f] border-emerald-500/25',
    accent: 'bg-emerald-400 text-[#07130f]',
    card: 'bg-[#132235] border-[#294052]',
    muted: 'text-slate-400'
  },
  showcase_3_refined: {
    name: 'Soft Delicate — Refined',
    shell: 'ds-theme-refined bg-[#f5f3ed] text-[#24342d]',
    hero: 'bg-gradient-to-br from-white via-[#f1f5ee] to-[#e8eee5] border-[#d7e2d4]',
    accent: 'bg-[#286247] text-white',
    card: 'bg-white border-[#dce5d9] shadow-sm',
    muted: 'text-[#65766b]'
  }
};

const isShowcase = (value: string): value is DashboardShowcaseDesign =>
  Object.prototype.hasOwnProperty.call(DESIGNS, value);

const money = (value: number) => `PKR ${Math.max(0, Math.round(Number(value) || 0)).toLocaleString()}`;
const num = (value: number) => Math.max(0, Math.round(Number(value) || 0)).toLocaleString();
export const isDashboardShowcaseDesign = isShowcase;

type WalletSubTabId = 'deposited' | 'escrow' | 'spent';
type OverviewCardId = 'jobs' | 'campaigns' | 'cv' | 'packages';

export const DashboardShowcaseOverview: React.FC<DashboardShowcaseOverviewProps> = (props) => {
  const [expandedWalletTab, setExpandedWalletTab] = useState<WalletSubTabId | null>(null);
  const [expandedOverviewId, setExpandedOverviewId] = useState<OverviewCardId | null>(null);
  const [localSelectedPackageId, setLocalSelectedPackageId] = useState<string>(
    String(props.currentUser?.autoRenewPackageId || props.renewalPackageId || '')
  );
  const [selectedCycles, setSelectedCycles] = useState<number | null>(
    typeof props.currentUser?.autoRenewMaxCycles === 'number' && props.currentUser.autoRenewMaxCycles > 0
      ? props.currentUser.autoRenewMaxCycles
      : 1
  );
  const [consentChecked, setConsentChecked] = useState<boolean>(Boolean(props.currentUser?.autoRenew));
  const [busyAutoRenew, setBusyAutoRenew] = useState<boolean>(false);
  const [autoRenewFeedback, setAutoRenewFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [showAutoRenewPanel, setShowAutoRenewPanel] = useState<boolean>(false);

  const s = props.financialSummary;
  const availableRenewalPackages = useMemo(
    () => (Array.isArray(props.renewalPackages) ? props.renewalPackages.filter((p) => p && p.id && p.enabled !== false) : []),
    [props.renewalPackages]
  );

  const membershipSummary = useMemo(
    () => getActiveMembershipSummary(props.currentUser, Boolean(props.isPlanExpired)),
    [props.currentUser, props.isPlanExpired]
  );

  const purchasedRenewalPackages = useMemo(
    () => getPurchasedRenewablePackages(props.currentUser, availableRenewalPackages, Boolean(props.isPlanExpired)),
    [props.currentUser, availableRenewalPackages, props.isPlanExpired]
  );

  useEffect(() => {
    if (!membershipSummary.isPaidMember) {
      setShowAutoRenewPanel(false);
    }
  }, [membershipSummary.isPaidMember]);

  useEffect(() => {
    const preferred = String(props.currentUser?.autoRenewPackageId || props.renewalPackageId || '').trim();
    if (preferred && purchasedRenewalPackages.some((p) => String(p.id) === preferred)) {
      setLocalSelectedPackageId(preferred);
    } else if (
      purchasedRenewalPackages.length > 0 &&
      !purchasedRenewalPackages.some((p) => String(p.id) === localSelectedPackageId)
    ) {
      setLocalSelectedPackageId(String(purchasedRenewalPackages[0].id));
    } else if (purchasedRenewalPackages.length === 0 && localSelectedPackageId) {
      setLocalSelectedPackageId('');
    }
  }, [props.currentUser?.autoRenewPackageId, props.renewalPackageId, purchasedRenewalPackages, localSelectedPackageId]);

  useEffect(() => {
    setConsentChecked(Boolean(props.currentUser?.autoRenew));
    if (typeof props.currentUser?.autoRenewMaxCycles === 'number' && props.currentUser.autoRenewMaxCycles > 0) {
      setSelectedCycles(props.currentUser.autoRenewMaxCycles);
    } else if (props.currentUser?.autoRenew) {
      setSelectedCycles(null);
    }
  }, [props.currentUser?.autoRenew, props.currentUser?.autoRenewMaxCycles]);

  const selectedRenewalPackage = useMemo(() => {
    if (!membershipSummary.isPaidMember || purchasedRenewalPackages.length === 0) return null;
    return (
      purchasedRenewalPackages.find((p) => String(p.id) === localSelectedPackageId) ||
      purchasedRenewalPackages[0]
    );
  }, [membershipSummary.isPaidMember, purchasedRenewalPackages, localSelectedPackageId]);

  const renewalCoverage = useMemo(
    () =>
      computeWalletAutoRenewCoverage(
        s.availableWallet,
        Number(selectedRenewalPackage?.pricePkr || 0),
        Number(selectedRenewalPackage?.durationDays || 30)
      ),
    [s.availableWallet, selectedRenewalPackage]
  );

  const dynamicCycleOptions = useMemo(
    () => buildDynamicAutoRenewCycleOptions(renewalCoverage),
    [renewalCoverage]
  );

  const cycleEstimate = useMemo(
    () => computeCycleSelectionEstimate(renewalCoverage, selectedCycles),
    [renewalCoverage, selectedCycles]
  );

  const handleSaveAutoRenew = async (enable: boolean, overrideCycles?: number | null) => {
    if (busyAutoRenew) return;
    setAutoRenewFeedback(null);

    if (!enable && !props.currentUser?.autoRenew) {
      setShowAutoRenewPanel(false);
      return;
    }

    if (enable) {
      if (!selectedRenewalPackage?.id) {
        setAutoRenewFeedback({ type: 'error', message: 'Please select a renewal package first.' });
        return;
      }
      if (!membershipSummary.canEnableAutoRenew) {
        setAutoRenewFeedback({
          type: 'error',
          message: 'Activate Early Access, Premium Membership, or another active plan first to enable wallet auto-renew.'
        });
        return;
      }
      if (!consentChecked) {
        setAutoRenewFeedback({
          type: 'error',
          message: 'Confirm wallet auto-deduction consent first before enabling auto-renewal.'
        });
        return;
      }
    }

    const nextCycles = overrideCycles !== undefined ? overrideCycles : selectedCycles;
    setBusyAutoRenew(true);
    try {
      const res = await api.users.updateRenewalPreference(
        enable
          ? {
              enabled: true,
              packageId: String(selectedRenewalPackage.id),
              consent: true,
              maxCycles: nextCycles
            }
          : { enabled: false }
      );
      if (!res?.success) {
        setAutoRenewFeedback({
          type: 'error',
          message: res?.message || 'Could not update auto-renewal preference.'
        });
        return;
      }

      if (props.onUpdateProfile) {
        await props.onUpdateProfile({
          ...props.currentUser,
          autoRenew: Boolean(res.autoRenew),
          autoRenewPackageId: enable ? String(selectedRenewalPackage.id) : props.currentUser.autoRenewPackageId,
          autoRenewPaymentMethod: enable ? 'Wallet Balance' : props.currentUser.autoRenewPaymentMethod,
          autoRenewMaxAmountPkr: enable
            ? Number(selectedRenewalPackage.pricePkr || 0)
            : props.currentUser.autoRenewMaxAmountPkr,
          autoRenewMaxCycles: enable ? (res.maxCycles ?? null) : null,
          autoRenewCyclesRemaining: enable ? (res.cyclesRemaining ?? null) : null,
          autoRenewConsentAt: enable ? (res.consentAt || new Date().toISOString()) : props.currentUser.autoRenewConsentAt
        });
      }

      setAutoRenewFeedback({
        type: 'success',
        message: res.message || (enable ? 'Wallet auto-renewal enabled.' : 'Switched to manual renewal.')
      });
    } catch (error: any) {
      setAutoRenewFeedback({
        type: 'error',
        message: error?.message || 'Failed to update auto-renewal preference.'
      });
    } finally {
      setBusyAutoRenew(false);
    }
  };

  const toggleWalletTab = (tab: WalletSubTabId) => {
    setExpandedWalletTab((prev) => (prev === tab ? null : tab));
  };

  const toggleOverviewCard = (id: OverviewCardId) => {
    setExpandedOverviewId((prev) => (prev === id ? null : id));
  };

  const renderShowcase1BalanceCard = () => {
    const miniTabs: Array<{
      id: WalletSubTabId;
      label: string;
      shortLabel: string;
      amount: number;
      tone: string;
    }> = [
      {
        id: 'deposited',
        label: 'Total Deposited',
        shortLabel: 'Deposited',
        amount: s.totalDeposited,
        tone: 'text-emerald-400'
      },
      {
        id: 'escrow',
        label: 'Escrow Held',
        shortLabel: 'Escrow',
        amount: s.escrowHeld,
        tone: 'text-amber-300'
      },
      {
        id: 'spent',
        label: 'Total Spent',
        shortLabel: 'Spent',
        amount: s.totalSpent,
        tone: 'text-white'
      }
    ];

    return (
      <section
        aria-label="Available Wallet Balance and Breakdown"
        className="rounded-2xl bg-slate-900 border border-slate-800 p-3 sm:p-4 space-y-3 relative overflow-hidden"
      >
        {/* Subtle Highlight Header Bar */}
        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-emerald-500 via-teal-400 to-indigo-500" aria-hidden="true" />

        {/* Top Row: Label + Currency Indicator */}
        <div className="flex items-start justify-between gap-3 pt-0.5 border-b border-slate-800/80 pb-2.5">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
              <div className="text-xs font-black uppercase tracking-wider text-emerald-400">Available Balance</div>
            </div>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-3xl sm:text-4xl font-black font-mono tabular-nums tracking-tight text-white">
                {num(s.availableWallet)}
              </span>
              <span className="text-sm sm:text-base font-extrabold text-slate-400">PKR</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-black font-mono text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.18)]">
              Spendable PKR
            </span>
          </div>
        </div>

        {/* 3 Interactive Mini Sub-Cards in One Row */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {miniTabs.map((tab) => {
            const isOpen = expandedWalletTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => toggleWalletTab(tab.id)}
                aria-expanded={isOpen}
                aria-label={`Toggle ${tab.label} details`}
                className={`min-h-[66px] rounded-xl border p-2.5 sm:p-3.5 text-left transition-colors cursor-pointer flex flex-col justify-between gap-1.5 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  isOpen
                    ? 'bg-slate-950 border-emerald-500/70'
                    : 'bg-slate-950/70 border-slate-800/90 hover:border-slate-700 hover:bg-slate-950'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] sm:text-xs font-bold text-slate-400 truncate">
                    <span className="sm:hidden">{tab.shortLabel}</span>
                    <span className="hidden sm:inline">{tab.label}</span>
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 transition-transform duration-150 ${
                      isOpen ? 'rotate-180 text-emerald-400' : 'text-slate-400'
                    }`}
                  />
                </div>
                <div className={`text-sm sm:text-lg font-black font-mono tabular-nums truncate ${tab.tone}`}>
                  <span className="hidden sm:inline text-[11px] font-bold text-slate-400 mr-1">PKR</span>
                  {num(tab.amount)}
                </div>
              </button>
            );
          })}
        </div>

        {/* Expanded Dropdown Details for Selected Mini Card */}
        {expandedWalletTab === 'deposited' && (
          <div
            role="region"
            aria-label="Total Deposited Breakdown"
            className="rounded-xl bg-slate-950 border border-emerald-500/40 p-3 sm:p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-black text-white flex items-center gap-2">
                  <span>Deposit Breakdown</span>
                  <span className="text-slate-500" aria-hidden="true">·</span>
                  <span className="text-emerald-400 font-mono tabular-nums">{money(s.totalDeposited)}</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Only approved deposits count toward Total Deposited. Pending and rejected requests are excluded.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExpandedWalletTab(null)}
                className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer shrink-0"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Approved Deposits</div>
                <div className="text-sm font-black font-mono tabular-nums text-emerald-400 mt-0.5">
                  {money(s.totalDeposited)}
                </div>
                <div className="flex items-center justify-between gap-2 mt-0.5">
                  <span className="text-[11px] text-slate-400 tabular-nums truncate">{s.approvedDepositCount} verified</span>
                  <button
                    type="button"
                    onClick={() =>
                      props.onViewFilteredHistory
                        ? props.onViewFilteredHistory('deposit', 'approved')
                        : props.onViewDepositHistory()
                    }
                    className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>View Details</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Pending Verification</div>
                <div className="text-sm font-black font-mono tabular-nums text-amber-300 mt-0.5">
                  {money(s.pendingDepositAmount)}
                </div>
                <div className="flex items-center justify-between gap-2 mt-0.5">
                  <span className="text-[11px] text-slate-400 tabular-nums truncate">{s.pendingDepositCount} excluded</span>
                  <button
                    type="button"
                    onClick={() =>
                      props.onViewFilteredHistory
                        ? props.onViewFilteredHistory('deposit', 'pending')
                        : props.onViewDepositHistory()
                    }
                    className="text-[11px] font-bold text-amber-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>View Details</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Rejected / Failed</div>
                <div className="text-sm font-black font-mono tabular-nums text-rose-300 mt-0.5">
                  {money(s.rejectedDepositAmount)}
                </div>
                <div className="flex items-center justify-between gap-2 mt-0.5">
                  <span className="text-[11px] text-slate-400 tabular-nums truncate">{s.rejectedDepositCount} excluded</span>
                  <button
                    type="button"
                    onClick={() =>
                      props.onViewFilteredHistory
                        ? props.onViewFilteredHistory('deposit', 'rejected')
                        : props.onViewDepositHistory()
                    }
                    className="text-[11px] font-bold text-rose-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>View Details</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={props.onAddFunds}
                className="min-h-[38px] px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
                <span>Add Funds</span>
              </button>
              <button
                type="button"
                onClick={props.onViewDepositHistory}
                className="min-h-[38px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>View Details</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {expandedWalletTab === 'escrow' && (
          <div
            role="region"
            aria-label="Escrow Held Breakdown"
            className="rounded-xl bg-slate-950 border border-amber-500/40 p-3 sm:p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-black text-white flex items-center gap-2">
                  <span>Escrow Reserved Funds</span>
                  <span className="text-slate-500" aria-hidden="true">·</span>
                  <span className="text-amber-300 font-mono tabular-nums">{money(s.escrowHeld)}</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Reserved for active or pending campaigns and jobs. Released back to wallet if declined.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExpandedWalletTab(null)}
                className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer shrink-0"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Ad Campaigns in Escrow</div>
                <div className="text-sm font-black font-mono tabular-nums text-amber-300 mt-0.5">
                  {money(s.campaignsInEscrowAmount)}
                </div>
                <div className="flex items-center justify-between gap-2 mt-0.5">
                  <span className="text-[11px] text-slate-400 tabular-nums truncate">
                    {s.campaignsInEscrowCount} campaign{s.campaignsInEscrowCount === 1 ? '' : 's'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      props.onOpenEscrowFiltered
                        ? props.onOpenEscrowFiltered('campaigns')
                        : props.onOpenEscrowDetails()
                    }
                    className="text-[11px] font-bold text-amber-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>View Details</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Job Postings in Escrow</div>
                <div className="text-sm font-black font-mono tabular-nums text-sky-300 mt-0.5">
                  {money(s.jobsInEscrowAmount)}
                </div>
                <div className="flex items-center justify-between gap-2 mt-0.5">
                  <span className="text-[11px] text-slate-400 tabular-nums truncate">
                    {s.jobsInEscrowCount} job{s.jobsInEscrowCount === 1 ? '' : 's'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      props.onOpenEscrowFiltered
                        ? props.onOpenEscrowFiltered('jobs')
                        : props.onOpenEscrowDetails()
                    }
                    className="text-[11px] font-bold text-sky-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>View Details</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Top-Up / Action Needed</div>
                <div className="text-sm font-black font-mono tabular-nums text-white mt-0.5">
                  {s.topUpNeededCount}
                </div>
                <div className="flex items-center justify-between gap-2 mt-0.5">
                  <span className="text-[11px] text-slate-400 truncate">
                    {s.topUpNeededCount > 0 ? 'Partial packages' : 'All covered'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      props.onOpenEscrowFiltered
                        ? props.onOpenEscrowFiltered('all')
                        : props.onOpenEscrowDetails()
                    }
                    className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>View Details</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={props.onOpenEscrowDetails}
                className="min-h-[38px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>View All Escrow Items</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {expandedWalletTab === 'spent' && (
          <div
            role="region"
            aria-label="Total Spent Breakdown"
            className="rounded-xl bg-slate-950 border border-emerald-500/40 p-3 sm:p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-black text-white flex items-center gap-2">
                  <span>Where Your Funds Were Spent</span>
                  <span className="text-slate-500" aria-hidden="true">·</span>
                  <span className="text-emerald-400 font-mono tabular-nums">{money(s.totalSpent)}</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Confirmed spend across {s.totalSpentCount} transaction{s.totalSpentCount === 1 ? '' : 's'} (excludes held escrow &amp; refunds).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExpandedWalletTab(null)}
                className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer shrink-0"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Ad Campaigns</div>
                <div className="text-sm font-black font-mono tabular-nums text-sky-300 mt-0.5">
                  {money(s.campaignsSpent)}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 tabular-nums truncate">
                    {s.campaignsSpentCount} {s.campaignsSpentCount === 1 ? 'ad' : 'ads'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      props.onViewFilteredHistory
                        ? props.onViewFilteredHistory('ad', 'all')
                        : props.onViewPaymentHistory()
                    }
                    className="text-[11px] font-bold text-sky-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>View Details</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Job Postings</div>
                <div className="text-sm font-black font-mono tabular-nums text-white mt-0.5">
                  {money(s.jobsSpent)}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 tabular-nums truncate">
                    {s.jobsSpentCount} {s.jobsSpentCount === 1 ? 'job' : 'jobs'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      props.onViewFilteredHistory
                        ? props.onViewFilteredHistory('job', 'all')
                        : props.onViewPaymentHistory()
                    }
                    className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>View Details</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Subscriptions</div>
                <div className="text-sm font-black font-mono tabular-nums text-emerald-400 mt-0.5">
                  {money(s.subscriptionsSpent)}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 tabular-nums truncate">
                    {s.subscriptionsSpentCount} {s.subscriptionsSpentCount === 1 ? 'plan' : 'plans'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      props.onViewFilteredHistory
                        ? props.onViewFilteredHistory('subscription', 'all')
                        : props.onViewPaymentHistory()
                    }
                    className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>View Details</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">CV Builder</div>
                <div className="text-sm font-black font-mono tabular-nums text-amber-300 mt-0.5">
                  {money(s.cvSpent + s.otherSpent)}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 tabular-nums truncate">
                    {s.cvSpentCount + s.otherSpentCount} {s.cvSpentCount + s.otherSpentCount === 1 ? 'item' : 'items'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      props.onViewFilteredHistory
                        ? props.onViewFilteredHistory('cv', 'all')
                        : props.onViewPaymentHistory()
                    }
                    className="text-[11px] font-bold text-amber-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>View Details</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <span className="text-slate-400 tabular-nums">
                Total Confirmed Spend: <strong className="text-white font-mono">{money(s.totalSpent)}</strong>
              </span>
              <button
                type="button"
                onClick={props.onViewPaymentHistory}
                className="min-h-[38px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>View Full History</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>
    );
  };

  const renderShowcase1QuickActions = () => {
    const quickActionItems = [
      {
        id: 'add-funds',
        label: 'Add Funds',
        icon: Plus,
        iconBg: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
        onClick: props.onAddFunds
      },
      {
        id: 'post-job',
        label: 'Post Job',
        icon: BriefcaseBusiness,
        iconBg: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
        onClick: props.onPostJob
      },
      {
        id: 'campaign',
        label: 'Campaign',
        icon: Megaphone,
        iconBg: 'bg-sky-500/15 text-sky-300 border-sky-500/25',
        onClick: props.onLaunchCampaign
      },
      {
        id: 'my-ads',
        label: 'My Ads',
        icon: LayoutGrid,
        iconBg: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
        onClick: props.onMyAds
      }
    ];

    return (
      <section aria-label="Quick Actions" className="space-y-1.5">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 px-0.5">
          Quick Actions
        </h3>
        <div className="grid grid-cols-4 gap-2 sm:gap-3">
          {quickActionItems.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.id}
                type="button"
                onClick={action.onClick}
                className="min-h-[78px] sm:min-h-[88px] rounded-2xl bg-slate-900 border border-slate-800 hover:border-emerald-500/45 hover:bg-slate-900/90 p-2 sm:p-3 flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <span
                  className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full border flex items-center justify-center shrink-0 ${action.iconBg}`}
                >
                  <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                </span>
                <span className="text-[11px] sm:text-xs font-bold text-white whitespace-nowrap truncate max-w-full">
                  {action.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    );
  };

  const renderShowcase1Overview = () => {
    const cvReadyCount = props.cvMetrics.cvDocumentsCount;
    const overviewCards: Array<{
      id: OverviewCardId;
      count: number;
      title: string;
      subtext: string;
      subtextTone: string;
    }> = [
      {
        id: 'jobs',
        count: s.postedJobsTotal,
        title: 'Posted Jobs',
        subtext:
          s.paidJobsCount > 0
            ? `${s.paidJobsCount} paid · ${s.standardJobsCount} free`
            : s.readyJobPackagesCount > 0
            ? `${s.readyJobPackagesCount} ready to post`
            : `${s.standardJobsCount} standard`,
        subtextTone: s.paidJobsCount > 0 || s.readyJobPackagesCount > 0 ? 'text-amber-300' : 'text-slate-400'
      },
      {
        id: 'campaigns',
        count: s.campaignsTotal,
        title: 'Campaigns',
        subtext:
          s.readyCampaignPackagesCount > 0
            ? `${s.readyCampaignPackagesCount} to set up`
            : `${s.activeAdsCount} active`,
        subtextTone: s.readyCampaignPackagesCount > 0 ? 'text-amber-300' : 'text-emerald-400'
      },
      {
        id: 'cv',
        count: cvReadyCount,
        title: 'CV Builder',
        subtext:
          props.cvMetrics.activeCvPackagesCount > 0
            ? `${props.cvMetrics.activeCvPackagesCount} active pack`
            : props.cvMetrics.userDocumentsCount > 0
            ? `${props.cvMetrics.userDocumentsCount} documents`
            : 'Resume & ATS',
        subtextTone: props.cvMetrics.activeCvPackagesCount > 0 ? 'text-emerald-400' : 'text-slate-400'
      },
      {
        id: 'packages',
        count: props.activeFeatureCount + s.readyCampaignPackagesCount + s.readyJobPackagesCount,
        title: 'Packages',
        subtext: membershipSummary.primaryPlanLabel,
        subtextTone: membershipSummary.isPaidMember ? 'text-emerald-400' : 'text-slate-400'
      }
    ];

    return (
      <section aria-label="Activity Overview" className="space-y-1.5">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 px-0.5">
          Overview
        </h3>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
          {overviewCards.map((card) => {
            const isOpen = expandedOverviewId === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => toggleOverviewCard(card.id)}
                aria-expanded={isOpen}
                aria-label={`Toggle ${card.title} overview details`}
                className={`min-h-[96px] rounded-2xl border p-3 sm:p-4 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  isOpen
                    ? 'bg-slate-900 border-emerald-500/70'
                    : 'bg-slate-900 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2 w-full">
                  <span className="text-2xl sm:text-3xl font-black font-mono tabular-nums text-white leading-none">
                    {num(card.count)}
                  </span>
                  <span
                    className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${
                      isOpen
                        ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-150 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </span>
                </div>

                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-white truncate">{card.title}</div>
                  <div className={`text-[11px] font-semibold truncate mt-0.5 tabular-nums ${card.subtextTone}`}>
                    {card.subtext}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Expanded Overview Breakdown Panels */}
        {expandedOverviewId === 'jobs' && (
          <div
            role="region"
            aria-label="Posted Jobs Overview Breakdown"
            className="rounded-2xl bg-slate-900 border border-emerald-500/40 p-3.5 sm:p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <div className="text-xs sm:text-sm font-black text-white flex items-center gap-2">
                <BriefcaseBusiness className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Posted Jobs — Standard vs Paid</span>
              </div>
              <button
                type="button"
                onClick={() => setExpandedOverviewId(null)}
                className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Standard / Free</div>
                <div className="text-sm font-black font-mono tabular-nums text-white mt-0.5">
                  {s.standardJobsCount}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 truncate">Free tier</span>
                  <button
                    type="button"
                    onClick={props.onPostJob}
                    className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>Post Free</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Paid / Boosted Jobs</div>
                <div className="text-sm font-black font-mono tabular-nums text-amber-300 mt-0.5">
                  {s.paidJobsCount}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-emerald-400 font-mono tabular-nums truncate">
                    {money(s.paidJobsAmount)}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      props.onOpenCategory ? props.onOpenCategory('job_posting') : props.onPostJob()
                    }
                    className="text-[11px] font-bold text-amber-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>Boost Plans</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Live / Pending</div>
                <div className="text-sm font-black font-mono tabular-nums text-emerald-400 mt-0.5">
                  {s.approvedJobsCount} / {s.pendingJobsCount}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 truncate">Live / Review</span>
                  <button
                    type="button"
                    onClick={props.onViewJobs}
                    className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>Manage</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div
                className={`p-2.5 rounded-lg bg-slate-950 border ${
                  s.readyJobPackagesCount > 0 ? 'border-sky-500/45' : 'border-slate-800'
                }`}
              >
                <div className="text-[11px] font-semibold text-slate-400">Ready Paid Slots</div>
                <div className="text-sm font-black font-mono tabular-nums text-sky-300 mt-0.5">
                  {s.readyJobPackagesCount}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 truncate">Paid &amp; ready</span>
                  {s.readyJobPackagesCount > 0 && props.onCompleteReadyJobPurchase ? (
                    <button
                      type="button"
                      onClick={props.onCompleteReadyJobPurchase}
                      className="text-[11px] font-extrabold text-sky-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <span>{s.readyJobPackagesCount === 1 ? 'Complete' : 'View Slots'}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        props.onOpenCategory ? props.onOpenCategory('job_posting') : props.onOpenPackages()
                      }
                      className="text-[11px] font-bold text-sky-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <span>Buy Slot</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={props.onViewJobs}
                className="min-h-[38px] px-3.5 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                My Job Listings
              </button>
              <button
                type="button"
                onClick={props.onPostJob}
                className="min-h-[38px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>Post a Job</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {expandedOverviewId === 'campaigns' && (
          <div
            role="region"
            aria-label="Ad Campaigns Overview Breakdown"
            className="rounded-2xl bg-slate-900 border border-emerald-500/40 p-3.5 sm:p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <div className="text-xs sm:text-sm font-black text-white flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-sky-400 shrink-0" />
                <span>Ad Campaigns — Paid Status &amp; Spend</span>
              </div>
              <button
                type="button"
                onClick={() => setExpandedOverviewId(null)}
                className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Active / Scheduled</div>
                <div className="text-sm font-black font-mono tabular-nums text-emerald-400 mt-0.5">
                  {s.activeAdsCount}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 truncate">Running</span>
                  <button
                    type="button"
                    onClick={props.onMyAds}
                    className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>My Ads</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Pending Approval</div>
                <div className="text-sm font-black font-mono tabular-nums text-amber-300 mt-0.5">
                  {s.pendingAdsCount}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 truncate">In review</span>
                  <button
                    type="button"
                    onClick={props.onMyAds}
                    className="text-[11px] font-bold text-amber-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>Check</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Paid Spend + Escrow</div>
                <div className="text-sm font-black font-mono tabular-nums text-white mt-0.5">
                  {money(s.campaignsSpent + s.campaignsInEscrowAmount)}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 tabular-nums truncate">
                    {money(s.campaignsInEscrowAmount)} held
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      props.onViewFilteredHistory
                        ? props.onViewFilteredHistory('ad', 'all')
                        : props.onViewPaymentHistory()
                    }
                    className="text-[11px] font-bold text-sky-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>View Spend</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div
                className={`p-2.5 rounded-lg bg-slate-950 border ${
                  s.readyCampaignPackagesCount > 0 ? 'border-emerald-500/45' : 'border-slate-800'
                }`}
              >
                <div className="text-[11px] font-semibold text-slate-400">Ready to Set Up</div>
                <div className="text-sm font-black font-mono tabular-nums text-sky-300 mt-0.5">
                  {s.readyCampaignPackagesCount}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 truncate">Escrow slots</span>
                  {s.readyCampaignPackagesCount > 0 && props.onCompleteReadyCampaignPurchase ? (
                    <button
                      type="button"
                      onClick={props.onCompleteReadyCampaignPurchase}
                      className="text-[11px] font-extrabold text-emerald-400 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <span>{s.readyCampaignPackagesCount === 1 ? 'Complete' : 'View Slots'}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        props.onOpenCategory ? props.onOpenCategory('ads_campaigns') : props.onLaunchCampaign()
                      }
                      className="text-[11px] font-bold text-sky-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <span>Ad Packs</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={props.onMyAds}
                className="min-h-[38px] px-3.5 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                My Ads
              </button>
              <button
                type="button"
                onClick={props.onLaunchCampaign}
                className="min-h-[38px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>Launch Campaign</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {expandedOverviewId === 'cv' && (
          <div
            role="region"
            aria-label="CV Builder Overview Breakdown"
            className="rounded-2xl bg-slate-900 border border-emerald-500/40 p-3.5 sm:p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <div className="text-xs sm:text-sm font-black text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>CV Builder &amp; Documents</span>
              </div>
              <button
                type="button"
                onClick={() => setExpandedOverviewId(null)}
                className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Saved CVs</div>
                <div className="text-sm font-black font-mono tabular-nums text-white mt-0.5">
                  {props.cvMetrics.cvDocumentsCount}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 truncate">CV drafts</span>
                  <button
                    type="button"
                    onClick={props.onOpenCvBuilder}
                    className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>Builder</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Uploaded Docs</div>
                <div className="text-sm font-black font-mono tabular-nums text-sky-300 mt-0.5">
                  {props.cvMetrics.userDocumentsCount}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 truncate">Stored files</span>
                  <button
                    type="button"
                    onClick={props.onViewDocuments}
                    className="text-[11px] font-bold text-sky-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>My Docs</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div
                className={`p-2.5 rounded-lg bg-slate-950 border ${
                  props.cvMetrics.activeCvPackagesCount > 0 ? 'border-emerald-500/45' : 'border-slate-800'
                }`}
              >
                <div className="text-[11px] font-semibold text-slate-400">Active CV Packs</div>
                <div className="text-sm font-black font-mono tabular-nums text-emerald-400 mt-0.5">
                  {props.cvMetrics.activeCvPackagesCount}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 tabular-nums truncate">
                    {props.cvMetrics.activeCvPackagesCount > 0
                      ? `${props.cvMetrics.remainingCvExports} exports`
                      : 'No pack'}
                  </span>
                  {props.cvMetrics.activeCvPackagesCount > 0 ? (
                    <button
                      type="button"
                      onClick={props.onOpenCvBuilder}
                      className="text-[11px] font-extrabold text-emerald-400 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <span>Use Pack</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={props.onOpenCvPackages || props.onOpenPackages}
                      className="text-[11px] font-bold text-amber-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <span>Get Pack</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">CV Spend</div>
                <div className="text-sm font-black font-mono tabular-nums text-amber-300 mt-0.5">
                  {money(s.cvSpent)}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 tabular-nums truncate">
                    {s.cvSpentCount} {s.cvSpentCount === 1 ? 'order' : 'orders'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      props.onViewFilteredHistory
                        ? props.onViewFilteredHistory('cv', 'all')
                        : props.onViewPaymentHistory()
                    }
                    className="text-[11px] font-bold text-amber-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>View Details</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={props.onViewDocuments}
                className="min-h-[38px] px-3.5 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                My Documents
              </button>
              <button
                type="button"
                onClick={props.onOpenCvBuilder}
                className="min-h-[38px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>Open CV Builder</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {expandedOverviewId === 'packages' && (
          <div
            role="region"
            aria-label="Packages and Alerts Overview Breakdown"
            className="rounded-2xl bg-slate-900 border border-emerald-500/40 p-3.5 sm:p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <div className="text-xs sm:text-sm font-black text-white flex items-center gap-2">
                <Crown className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Membership, Alerts &amp; Packages</span>
              </div>
              <button
                type="button"
                onClick={() => setExpandedOverviewId(null)}
                className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Current Plan</div>
                <div className={`text-sm font-black truncate mt-0.5 ${membershipSummary.isPaidMember ? 'text-emerald-400' : 'text-slate-200'}`}>
                  {membershipSummary.primaryPlanLabel}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 tabular-nums truncate">
                    {props.activeFeatureCount} active
                  </span>
                  <button
                    type="button"
                    onClick={props.onUpgradePlan}
                    className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>{membershipSummary.isPaidMember ? 'Manage' : 'Upgrade'}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div
                className={`p-2.5 rounded-lg bg-slate-950 border ${
                  s.readyCampaignPackagesCount > 0 ? 'border-sky-500/45' : 'border-slate-800'
                }`}
              >
                <div className="text-[11px] font-semibold text-slate-400">Ad Escrow Slots</div>
                <div className="text-sm font-black font-mono tabular-nums text-sky-300 mt-0.5">
                  {s.readyCampaignPackagesCount}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 truncate">Ready slots</span>
                  {s.readyCampaignPackagesCount > 0 && props.onCompleteReadyCampaignPurchase ? (
                    <button
                      type="button"
                      onClick={props.onCompleteReadyCampaignPurchase}
                      className="text-[11px] font-extrabold text-sky-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <span>{s.readyCampaignPackagesCount === 1 ? 'Complete' : 'View Slots'}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        props.onOpenCategory ? props.onOpenCategory('ads_campaigns') : props.onLaunchCampaign()
                      }
                      className="text-[11px] font-bold text-sky-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <span>Buy Ad Pack</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
              <div
                className={`p-2.5 rounded-lg bg-slate-950 border ${
                  s.readyJobPackagesCount > 0 ? 'border-amber-500/45' : 'border-slate-800'
                }`}
              >
                <div className="text-[11px] font-semibold text-slate-400">Job Escrow Slots</div>
                <div className="text-sm font-black font-mono tabular-nums text-amber-300 mt-0.5">
                  {s.readyJobPackagesCount}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 truncate">Ready slots</span>
                  {s.readyJobPackagesCount > 0 && props.onCompleteReadyJobPurchase ? (
                    <button
                      type="button"
                      onClick={props.onCompleteReadyJobPurchase}
                      className="text-[11px] font-extrabold text-amber-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <span>{s.readyJobPackagesCount === 1 ? 'Complete' : 'View Slots'}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        props.onOpenCategory ? props.onOpenCategory('job_posting') : props.onPostJob()
                      }
                      className="text-[11px] font-bold text-amber-300 hover:text-white inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <span>Buy Job Pack</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-400">Subscription Spend</div>
                <div className="text-sm font-black font-mono tabular-nums text-white mt-0.5">
                  {money(s.subscriptionsSpent)}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-400 tabular-nums truncate">
                    {s.subscriptionsSpentCount} plan{s.subscriptionsSpentCount === 1 ? '' : 's'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      props.onViewFilteredHistory
                        ? props.onViewFilteredHistory('subscription', 'all')
                        : props.onViewPaymentHistory()
                    }
                    className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>View Details</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={props.onViewPackages}
                className="min-h-[38px] px-3.5 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                My Packages
              </button>
              <button
                type="button"
                onClick={props.onOpenPackages}
                className="min-h-[38px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>Browse All Plans</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>
    );
  };

  const renderActions = (compact = false) => (
    <div className={compact ? 'grid grid-cols-2 gap-2' : 'flex flex-wrap gap-2'}>
      <button type="button" onClick={props.onAddFunds} className="ds-action-primary">
        <Wallet className="h-4 w-4" />
        Add Funds
      </button>
      <button type="button" onClick={props.onPostJob} className="ds-action">
        <BriefcaseBusiness className="h-4 w-4" />
        Post Job
      </button>
      <button type="button" onClick={props.onLaunchCampaign} className="ds-action">
        <Megaphone className="h-4 w-4" />
        Launch Ad
      </button>
      <button type="button" onClick={props.onMyAds} className="ds-action">
        My Ads <ArrowRight className="h-4 w-4" />
      </button>
    </div>
  );

  const renderMetrics = (layout: 'row' | 'grid' | 'stack' = 'row') => {
    const items = [
      { label: 'Available wallet', value: money(props.walletBalance), icon: Wallet },
      { label: 'Escrow held', value: money(props.escrowBalance), icon: ShieldCheck },
      { label: 'Job posts', value: props.jobsCount.toLocaleString(), icon: BriefcaseBusiness },
      { label: 'Campaigns', value: props.campaignsCount.toLocaleString(), icon: Megaphone }
    ];
    return (
      <div
        className={
          layout === 'row'
            ? 'grid grid-cols-2 xl:grid-cols-4 gap-2.5'
            : layout === 'stack'
            ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5'
            : 'grid grid-cols-2 gap-2.5'
        }
      >
        {items.map(({ label, value, icon: Icon }) => (
          <div key={label} className="ds-metric">
            <div className="flex items-center justify-between gap-2">
              <span className="ds-label">{label}</span>
              <Icon className="h-4 w-4 shrink-0 ds-icon" />
            </div>
            <div className="mt-2 text-base sm:text-lg font-black tabular-nums tracking-tight">{value}</div>
          </div>
        ))}
      </div>
    );
  };

  const renderShowcase1Welcome = () => {
    const isPaidMember = membershipSummary.isPaidMember;
    const isAutoRenewOn = isPaidMember && Boolean(props.currentUser?.autoRenew);
    const remainingCycles = props.currentUser?.autoRenewCyclesRemaining;
    const userInitial = (props.userName || props.userEmail || '?').trim().charAt(0).toUpperCase() || 'U';
    const cycleUnit =
      renewalCoverage.durationDays % 30 === 0
        ? 'mo'
        : renewalCoverage.durationDays % 7 === 0
        ? 'wk'
        : 'x';
    const shortRenewalStatus = !isAutoRenewOn
      ? 'Manual Renewal'
      : typeof remainingCycles === 'number' && remainingCycles > 0
      ? `Auto-Renew ON · ${remainingCycles} ${cycleUnit === 'mo' ? (remainingCycles === 1 ? 'Month' : 'Months') : `${renewalCoverage.durationDays}d`} left`
      : 'Auto-Renew ON · Balance Lasts';
    const shortCoverageText =
      selectedRenewalPackage && renewalCoverage.packagePricePkr > 0
        ? renewalCoverage.coversAtLeastOneCycle
          ? `${renewalCoverage.affordableCycles}x (${renewalCoverage.affordableDays}d) wallet cover`
          : `Top up +${money(renewalCoverage.shortfallPkr)} for next cycle`
        : null;

    return (
      <header
        aria-label="Account Welcome, Active Membership, and Renewal Controls"
        className="rounded-2xl bg-slate-900 border border-slate-800 p-2.5 sm:p-3.5 space-y-2"
      >
        {/* Top Row: Compact Gradient Initial Icon + Identity + Active Memberships + Upgrade & Packages */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
            {props.onOpenMenu && (
              <button
                type="button"
                onClick={props.onOpenMenu}
                aria-label="Open Navigation Menu"
                className="lg:hidden w-9 h-9 rounded-xl bg-slate-950 border border-slate-800 text-emerald-400 hover:text-white flex items-center justify-center shrink-0 mt-0.5 cursor-pointer"
              >
                <Menu className="w-4 h-4" />
              </button>
            )}
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-emerald-500 via-teal-400 to-indigo-600 p-0.5 flex items-center justify-center shrink-0 mt-0.5">
              <div className="relative w-full h-full bg-slate-950 rounded-[9px] sm:rounded-[10px] flex items-center justify-center overflow-hidden font-black text-sm sm:text-base text-emerald-400">
                <span>{userInitial}</span>
                {props.avatarUrl && (
                  <img
                    src={props.avatarUrl}
                    alt={props.userName || 'Profile'}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                )}
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-400 leading-tight">
                Welcome back
              </div>
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                <h2 className="text-lg sm:text-2xl font-black tracking-tight text-white truncate">
                  {props.userName || 'User'}
                </h2>
                {props.userEmail && (
                  <span className="text-[11px] sm:text-xs text-slate-400 truncate max-w-full">
                    {props.userEmail}
                  </span>
                )}
              </div>

              {/* Dynamic Membership Status: Free Member / Early Access / Premium Membership */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5 text-[11px] sm:text-xs">
                <span
                  className={`inline-flex items-center gap-1 font-extrabold ${
                    isPaidMember ? 'text-emerald-400' : 'text-slate-300'
                  }`}
                >
                  <Crown className="w-3.5 h-3.5 shrink-0" />
                  <span>{membershipSummary.primaryPlanLabel}</span>
                </span>

                {membershipSummary.hasEarlyAccess && (
                  <>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                      <Check className="w-3 h-3" />
                      <span>
                        Early Access
                        {membershipSummary.earlyAccessExpiresText ? ` (${membershipSummary.earlyAccessExpiresText})` : ' Active'}
                      </span>
                    </span>
                  </>
                )}

                {membershipSummary.hasPremiumMembership && (
                  <>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-bold text-sky-300">
                      <Check className="w-3 h-3" />
                      <span>
                        Premium Membership
                        {membershipSummary.premiumMembershipExpiresText ? ` (${membershipSummary.premiumMembershipExpiresText})` : ' Active'}
                      </span>
                    </span>
                  </>
                )}

                {!isPaidMember && (
                  <>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="text-slate-400">Early Access &amp; Premium on upgrade</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Upgrade Plan / Renew & All Packages Integrated Inside Welcome Card */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={props.onUpgradePlan}
              className="min-h-[36px] sm:min-h-[38px] px-3 sm:px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Crown className="w-3.5 h-3.5" />
              <span>{isPaidMember ? 'Upgrade / Renew' : 'Upgrade Plan'}</span>
            </button>

            <button
              type="button"
              onClick={props.onOpenPackages}
              className="min-h-[36px] sm:min-h-[38px] px-3 sm:px-3.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Package className="w-3.5 h-3.5 text-emerald-400" />
              <span>All Packages{availableRenewalPackages.length > 0 ? ` (${availableRenewalPackages.length})` : ''}</span>
            </button>
          </div>
        </div>

        {/* Professional Renewal Bar: Free Plan prompts Purchase/Upgrade (no package dropdown); Paid Plan configures Purchased Plan Renewal */}
        {props.showAutoRenewCard !== false && (
          <div className="border-t border-slate-800/90 pt-2">
          {!isPaidMember ? (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/75 border border-slate-800 px-3 py-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-6 h-6 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center shrink-0">
                  <RefreshCw className="w-3.5 h-3.5 text-slate-400" />
                </span>
                <div className="min-w-0">
                  <div className="text-[11px] sm:text-xs font-bold text-white truncate">
                    Auto-Renewal · Available After Purchase
                  </div>
                  <div className="text-[10px] sm:text-[11px] text-slate-400 truncate">
                    You are on the Free Plan. Buy a membership or plan first to schedule wallet auto-renewals.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={props.onUpgradePlan}
                className="min-h-[32px] px-2.5 sm:px-3 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Buy / Upgrade</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950/75 border border-slate-800 px-3 py-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span
                    className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 ${
                      isAutoRenewOn
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                        : 'bg-slate-900 border-slate-800 text-amber-300'
                    }`}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-extrabold truncate">
                      <span className={isAutoRenewOn ? 'text-emerald-400' : 'text-amber-300'}>
                        {shortRenewalStatus}
                      </span>
                      {selectedRenewalPackage && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="text-slate-200 font-bold truncate">
                            {selectedRenewalPackage.name}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="text-[10px] sm:text-[11px] text-slate-400 truncate tabular-nums">
                      {shortCoverageText || 'Wallet balance can renew your active plan automatically at expiry.'}
                    </div>
                  </div>
                </div>

                <div
                  role="group"
                  aria-label="Renewal mode selector"
                  className="inline-flex items-center bg-slate-900 p-0.5 rounded-lg border border-slate-800 shrink-0"
                >
                  <button
                    type="button"
                    disabled={busyAutoRenew}
                    onClick={() => {
                      if (isAutoRenewOn) {
                        void handleSaveAutoRenew(false);
                      } else {
                        setShowAutoRenewPanel(false);
                      }
                    }}
                    className={`min-h-[30px] px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                      !isAutoRenewOn
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Manual
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAutoRenewPanel((prev) => !prev)}
                    aria-expanded={showAutoRenewPanel}
                    className={`min-h-[30px] px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                      isAutoRenewOn || showAutoRenewPanel
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <span>{isAutoRenewOn ? 'Auto-Renew' : 'Configure Auto'}</span>
                    <ChevronDown className={`w-3 h-3 transition-transform ${showAutoRenewPanel ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              </div>

              {showAutoRenewPanel && (
                <div
                  role="region"
                  aria-label="Wallet Auto-Renewal Cycles and Active Plan Settings"
                  className="rounded-xl bg-slate-950 border border-slate-800 p-3 space-y-2.5"
                >
                  {purchasedRenewalPackages.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-300">
                        Your active plan (<strong>{membershipSummary.primaryPlanLabel}</strong>) has no matching recurring package in catalog.
                      </span>
                      <button
                        type="button"
                        onClick={props.onUpgradePlan}
                        className="min-h-[34px] px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <span>Browse Plans</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                        {purchasedRenewalPackages.length === 1 && selectedRenewalPackage ? (
                          <div className="rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-xs space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-slate-400">Your Active Package</span>
                              <button
                                type="button"
                                onClick={props.onUpgradePlan}
                                className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                              >
                                Switch Plan
                              </button>
                            </div>
                            <div className="font-extrabold text-white truncate">
                              {selectedRenewalPackage.name} — {money(Number(selectedRenewalPackage.pricePkr || 0))} /{' '}
                              {Number(selectedRenewalPackage.durationDays || 30)}d
                            </div>
                          </div>
                        ) : (
                          <label className="space-y-1 text-xs block">
                            <span className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-400">
                              <span>Your Active Package</span>
                              <button
                                type="button"
                                onClick={props.onUpgradePlan}
                                className="text-emerald-400 hover:text-emerald-300 font-bold cursor-pointer"
                              >
                                Browse Other Plans
                              </button>
                            </span>
                            <select
                              value={selectedRenewalPackage ? String(selectedRenewalPackage.id) : ''}
                              onChange={(e) => {
                                const nextId = e.target.value;
                                setLocalSelectedPackageId(nextId);
                                if (props.onChangeRenewalPackageId) props.onChangeRenewalPackageId(nextId);
                              }}
                              className="w-full min-h-[38px] rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
                            >
                              {purchasedRenewalPackages.map((pkg) => (
                                <option key={String(pkg.id)} value={String(pkg.id)}>
                                  {pkg.name} — {money(Number(pkg.pricePkr || 0))} / {Number(pkg.durationDays || 30)}d
                                </option>
                              ))}
                            </select>
                          </label>
                        )}

                        <div className="rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-xs space-y-0.5 tabular-nums">
                          <div className="text-[11px] font-bold text-slate-400">Wallet Capacity Summary</div>
                          {renewalCoverage.coversAtLeastOneCycle ? (
                            <div className="text-emerald-400 font-bold">
                              {money(s.availableWallet)} covers {renewalCoverage.affordableCycles}x ({renewalCoverage.affordableDays} days)
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-2 text-amber-300 font-bold">
                              <span>Shortfall: {money(renewalCoverage.shortfallPkr)} for 1 cycle</span>
                              <button
                                type="button"
                                onClick={() =>
                                  props.onOpenDepositModal
                                    ? props.onOpenDepositModal(renewalCoverage.shortfallPkr)
                                    : props.onAddFunds()
                                }
                                className="text-[11px] underline text-white hover:text-emerald-300 cursor-pointer"
                              >
                                Add {money(renewalCoverage.shortfallPkr)}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {dynamicCycleOptions.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold text-slate-400">
                            Choose Auto-Renew Duration (calculated from your PKR {num(s.availableWallet)} balance)
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {dynamicCycleOptions.map((opt) => {
                              const active = selectedCycles === opt.cycles;
                              return (
                                <button
                                  key={opt.cycles === null ? 'unlimited' : `cycle-${opt.cycles}`}
                                  type="button"
                                  onClick={() => setSelectedCycles(opt.cycles)}
                                  className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-left transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-emerald-500/15 border-emerald-500 text-white'
                                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                                  }`}
                                >
                                  <div className="text-[11px] font-extrabold whitespace-nowrap">{opt.label}</div>
                                  <div
                                    className={`text-[10px] font-mono tabular-nums whitespace-nowrap ${
                                      opt.coveredByWallet ? 'text-emerald-400' : 'text-amber-300'
                                    }`}
                                  >
                                    {opt.subLabel}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-t border-slate-800 pt-2.5">
                        {membershipSummary.canEnableAutoRenew ? (
                          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={consentChecked}
                              onChange={(e) => setConsentChecked(e.target.checked)}
                              className="w-4 h-4 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500"
                            />
                            <span>
                              Allow automatic wallet deduction
                              {cycleEstimate.estimatedCostPkr !== null
                                ? ` (${money(cycleEstimate.estimatedCostPkr)} total)`
                                : ` (${money(renewalCoverage.packagePricePkr)}/cycle)`}
                            </span>
                          </label>
                        ) : (
                          <span className="text-[11px] text-amber-300">
                            Your current active membership expiry must be in the future to schedule auto-renewal.
                          </span>
                        )}

                        <div className="flex items-center gap-2 shrink-0">
                          {isAutoRenewOn && (
                            <button
                              type="button"
                              disabled={busyAutoRenew}
                              onClick={() => handleSaveAutoRenew(false)}
                              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold cursor-pointer whitespace-nowrap"
                            >
                              Switch to Manual
                            </button>
                          )}
                          {membershipSummary.canEnableAutoRenew && (
                            <button
                              type="button"
                              disabled={busyAutoRenew}
                              onClick={() => handleSaveAutoRenew(true)}
                              className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 text-xs font-black cursor-pointer whitespace-nowrap"
                            >
                              {busyAutoRenew ? 'Saving...' : isAutoRenewOn ? 'Update Auto-Renew' : 'Enable Auto-Renew'}
                            </button>
                          )}
                        </div>
                      </div>

                      {autoRenewFeedback && (
                        <div
                          role="status"
                          className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                            autoRenewFeedback.type === 'success'
                              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                              : 'bg-rose-500/10 border-rose-500/40 text-rose-300'
                          }`}
                        >
                          {autoRenewFeedback.message}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      </header>
    );
  };

  const renderWelcome = (design: typeof DESIGNS[DashboardShowcaseDesign], compact = false) => (
    <header className={`ds-hero ${design.hero} ${compact ? 'ds-hero-compact' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="ds-label uppercase tracking-[0.16em]">Welcome back</p>
          <h2 className="mt-1 text-xl sm:text-2xl font-black tracking-tight truncate">
            {props.userName || 'User'}
          </h2>
          <p className={`mt-1 text-xs truncate ${design.muted}`}>{props.userEmail}</p>
          <span
            className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-extrabold ${design.accent}`}
          >
            <Crown className="h-3.5 w-3.5" />
            {props.planName || 'Free Plan'}
          </span>
        </div>
        <div className={`ds-profile-mark ${design.accent}`}>
          <UserRound className="h-6 w-6" />
        </div>
      </div>
    </header>
  );

  const renderDesign = (designId: string, device: 'desktop' | 'mobile') => {
    if (!isShowcase(designId)) return null;
    const design = DESIGNS[designId];
    const mobile = device === 'mobile';

    let body: React.ReactNode;

    if (designId === 'showcase_1') {
      // Clean SaaS: Welcome + Balance + Quick Actions + Overview + Escrow Highlight + Recommended Jobs + Recent Transactions + Membership & Promo.
      body = (
        <>
          {renderShowcase1Welcome()}
          {renderShowcase1BalanceCard()}
          {renderShowcase1QuickActions()}
          {renderShowcase1Overview()}
          {props.escrowContent}
          {props.recommendationsContent}
          {props.historyContent}
          {(props.showMembershipHub !== false || props.showPromoBannerCard !== false) && (
            <div className={`grid grid-cols-1 ${props.showMembershipHub !== false && props.showPromoBannerCard !== false && props.membershipContent && props.promoContent ? 'xl:grid-cols-2' : ''} gap-3`}>
              {props.showMembershipHub !== false && props.membershipContent && <div className="space-y-3">{props.membershipContent}</div>}
              {props.showPromoBannerCard !== false && props.promoContent && <div className="space-y-3">{props.promoContent}</div>}
            </div>
          )}
        </>
      );
    } else if (designId === 'showcase_2') {
      body = (
        <>
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.5fr)_minmax(260px,0.85fr)] gap-3">
            <div className="space-y-3">
              {renderWelcome(design)}
              <div className="ds-feature-metric">
                <span className="ds-label">AVAILABLE WALLET</span>
                <div className="mt-2 text-2xl sm:text-3xl font-black">{money(props.walletBalance)}</div>
                <p className={`mt-1 text-xs ${design.muted}`}>Your spendable account balance</p>
                {renderActions(mobile)}
              </div>
              {props.summaryContent}
              {props.historyContent}
            </div>
            <aside className="space-y-3">
              {renderMetrics('stack')}
              {props.membershipContent}
              {props.escrowContent}
              {props.promoContent}
              {props.recommendationsContent}
            </aside>
          </div>
        </>
      );
    } else if (designId === 'showcase_3') {
      body = (
        <>
          {renderWelcome(design, true)}
          <div className="ds-soft-intro">
            <Sparkles className="h-5 w-5" />
            <div>
              <strong>Your account, made simple</strong>
              <p>Membership, balance and activity in one friendly space.</p>
            </div>
          </div>
          {renderMetrics('grid')}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="space-y-3">
              {props.membershipContent}
              {props.promoContent}
              {props.recommendationsContent}
            </div>
            <div className="space-y-3">
              {props.escrowContent}
              {props.summaryContent}
              {props.historyContent}
            </div>
          </div>
          {renderActions(mobile)}
        </>
      );
    } else if (designId === 'showcase_4') {
      body = (
        <>
          <div className="ds-managed-heading">
            <div>
              <p className="ds-label uppercase tracking-widest">WORKSPACE / OVERVIEW</p>
              <h2 className="mt-1 text-xl sm:text-2xl font-black">Dashboard Command Center</h2>
              <p className={`mt-1 text-xs ${design.muted}`}>Your jobs, campaigns and account activity at a glance.</p>
            </div>
            <span className="ds-live-pill">
              <span />
              Account overview
            </span>
          </div>
          {renderMetrics('row')}
          <div className="ds-managed-actions">{renderActions(mobile)}</div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2 space-y-3">
              {props.summaryContent}
              {props.recommendationsContent}
              {props.historyContent}
            </div>
            <aside className="space-y-3">
              {renderWelcome(design, true)}
              {props.membershipContent}
              {props.escrowContent}
              {props.promoContent}
            </aside>
          </div>
        </>
      );
    } else {
      body = (
        <>
          <div className="ds-refined-top">
            <div className="min-w-0">
              <p className="ds-label uppercase tracking-[0.15em]">PERSONAL WORKSPACE</p>
              <h2 className="mt-1 text-xl sm:text-2xl font-black truncate">Hello, {props.userName || 'there'}</h2>
              <p className={`mt-1 text-xs ${design.muted}`}>{props.userEmail}</p>
            </div>
            <span
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-[11px] font-extrabold ${design.accent}`}
            >
              <Crown className="h-3.5 w-3.5" />
              {props.planName || 'Free Plan'}
            </span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.9fr)] gap-3">
            <div className="space-y-3">
              <div className="ds-refined-wallet">
                <span className="ds-label">AVAILABLE WALLET</span>
                <div className="mt-2 text-2xl font-black">{money(props.walletBalance)}</div>
                {renderActions(mobile)}
              </div>
              {props.membershipContent}
              {props.escrowContent}
            </div>
            <div className="space-y-3">
              {renderMetrics('row')}
              {props.summaryContent}
              {props.promoContent}
              {props.recommendationsContent}
              {props.historyContent}
            </div>
          </div>
        </>
      );
    }

    return (
      <section
        className={`dashboard-showcase-${designId} ${design.shell} rounded-2xl px-1 pt-0 pb-1.5 sm:px-2.5 sm:pt-0 sm:pb-2.5 space-y-1.5 sm:space-y-2`}
        aria-label={`${design.name} user dashboard`}
      >
        {body}
        <div className={`flex items-center gap-2 text-[10px] ${design.muted}`}>
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>Live account information · Existing wallet, escrow and campaign controls</span>
        </div>
      </section>
    );
  };

  const desktop = isShowcase(props.desktopDesign);
  const mobileDesign = props.mobileDesign === 'responsive' && desktop ? props.desktopDesign : props.mobileDesign;
  const mobile = isShowcase(mobileDesign);
  return (
    <>
      {desktop && <div className="hidden md:block">{renderDesign(props.desktopDesign, 'desktop')}</div>}
      {mobile && <div className="md:hidden">{renderDesign(mobileDesign, 'mobile')}</div>}
    </>
  );
};
