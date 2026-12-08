import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  Crown,
  Layers,
  Lock,
  Package,
  Plus,
  RefreshCw,
  ShieldCheck,
  Wallet
} from 'lucide-react';
import { Job, PaymentTransaction, UserAccount } from '../../types/job';
import { Advertisement } from '../../types/ad';
import {
  buildDynamicAutoRenewCycleOptions,
  computeCycleSelectionEstimate,
  computeMembershipHubSnapshot,
  computeWalletAutoRenewCoverage,
  getPurchasedRenewablePackages,
  SubscriptionModalCategory
} from '../../utils/membershipHub';
import { api } from '../../services/api';

type HubPillarKey = 'membership' | 'packages' | 'subscriptions' | 'mega_packages';

export interface MembershipPackagesHubProps {
  currentUser: UserAccount;
  renewalPackages: any[];
  renewalPackageId: string;
  onChangeRenewalPackageId: (packageId: string) => void;
  userAds: Advertisement[];
  userJobs: Job[];
  readyCampaignPurchases: PaymentTransaction[];
  readyJobPurchases: PaymentTransaction[];
  daysRemaining: number | null;
  isPlanExpired: boolean;
  membershipStatusLabel: string;
  expiryTimeStr: string;
  activationTimeStr: string;
  channelAvailability?: { email?: boolean; whatsapp?: boolean; sms?: boolean };
  onRenewSubscription: () => void;
  onOpenSubscriptionModal: (options?: {
    category?: SubscriptionModalCategory;
    featureId?: string;
    packageId?: string;
  }) => void;
  onOpenDepositModal: (suggestedAmount?: number) => void;
  onNavigateDashboardTab: (tab: 'campaigns' | 'post-job' | 'my-jobs' | 'wallet') => void;
  onUpdateProfile?: (updated: Partial<UserAccount> | UserAccount) => Promise<boolean> | boolean | void;
  compact?: boolean;
  showAutoRenewCard?: boolean;
}

export const MembershipPackagesHub: React.FC<MembershipPackagesHubProps> = ({
  currentUser,
  renewalPackages,
  renewalPackageId,
  onChangeRenewalPackageId,
  userAds,
  userJobs,
  readyCampaignPurchases,
  readyJobPurchases,
  daysRemaining,
  isPlanExpired,
  membershipStatusLabel,
  expiryTimeStr,
  activationTimeStr,
  channelAvailability,
  onRenewSubscription,
  onOpenSubscriptionModal,
  onOpenDepositModal,
  onNavigateDashboardTab,
  onUpdateProfile,
  compact = false,
  showAutoRenewCard = true
}) => {
  const [expandedPillar, setExpandedPillar] = useState<HubPillarKey | null>(null);
  const [autoRenewPanelOpen, setAutoRenewPanelOpen] = useState<boolean>(Boolean(currentUser.autoRenew));
  const [selectedMaxCycles, setSelectedMaxCycles] = useState<number | null>(() => {
    const stored = currentUser.autoRenewCyclesRemaining ?? currentUser.autoRenewMaxCycles;
    return typeof stored === 'number' && Number.isFinite(stored) && stored > 0 ? stored : 1;
  });
  const [consentChecked, setConsentChecked] = useState<boolean>(Boolean(currentUser.autoRenew));
  const [busyAutoRenew, setBusyAutoRenew] = useState<boolean>(false);
  const [autoRenewFeedback, setAutoRenewFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [togglingChannel, setTogglingChannel] = useState<string | null>(null);

  const hub = useMemo(
    () =>
      computeMembershipHubSnapshot({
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
        channelAvailability
      }),
    [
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
      channelAvailability
    ]
  );

  const purchasedRenewalPackages = useMemo(
    () => getPurchasedRenewablePackages(currentUser, renewalPackages || [], isPlanExpired),
    [currentUser, renewalPackages, isPlanExpired]
  );

  const selectedPackage = useMemo(() => {
    if (!hub.isPaidMember || purchasedRenewalPackages.length === 0) return null;
    return (
      purchasedRenewalPackages.find((pkg: any) => pkg?.id === renewalPackageId) ||
      purchasedRenewalPackages.find((pkg: any) => pkg?.id === currentUser.autoRenewPackageId) ||
      purchasedRenewalPackages[0] ||
      null
    );
  }, [hub.isPaidMember, purchasedRenewalPackages, renewalPackageId, currentUser.autoRenewPackageId]);

  const walletCoverage = useMemo(
    () =>
      computeWalletAutoRenewCoverage(
        hub.walletBalancePkr,
        selectedPackage?.pricePkr ?? 0,
        selectedPackage?.durationDays ?? 30
      ),
    [hub.walletBalancePkr, selectedPackage?.pricePkr, selectedPackage?.durationDays]
  );

  const dynamicCycleOptions = useMemo(
    () => buildDynamicAutoRenewCycleOptions(walletCoverage),
    [walletCoverage]
  );

  const cycleEstimate = useMemo(
    () => computeCycleSelectionEstimate(walletCoverage, selectedMaxCycles),
    [walletCoverage, selectedMaxCycles]
  );

  const togglePillar = (key: HubPillarKey) => {
    setExpandedPillar((prev) => (prev === key ? null : key));
  };

  const handleToggleAlertChannel = async (
    field: 'emailAlertsEnabled' | 'whatsappAlertsEnabled' | 'smsAlertsEnabled',
    enabled: boolean
  ) => {
    setTogglingChannel(field);
    try {
      await api.users.updateProfile(currentUser.id, { [field]: enabled });
      if (onUpdateProfile) {
        await onUpdateProfile({ ...currentUser, [field]: enabled });
      }
    } catch {
      // Silently preserve existing state on transient errors
    } finally {
      setTogglingChannel(null);
    }
  };

  const handleSaveAutoRenew = async (enable: boolean) => {
    if (busyAutoRenew) return;
    setAutoRenewFeedback(null);

    if (enable) {
      if (!selectedPackage?.id) {
        setAutoRenewFeedback({ type: 'error', message: 'Please select a renewal package first.' });
        return;
      }
      if (!hub.isPaidMember) {
        setAutoRenewFeedback({
          type: 'error',
          message: 'Auto-renewal activates only after an active subscription plan is purchased. Subscribe first or add wallet funds.'
        });
        return;
      }
      if (!consentChecked) {
        setAutoRenewFeedback({
          type: 'error',
          message: 'Please confirm automatic wallet deduction consent before enabling auto-renewal.'
        });
        return;
      }
    }

    setBusyAutoRenew(true);
    try {
      const res = await api.users.updateRenewalPreference(
        enable
          ? {
              enabled: true,
              packageId: String(selectedPackage.id),
              consent: true,
              maxCycles: selectedMaxCycles
            }
          : { enabled: false }
      );
      if (!res?.success) {
        setAutoRenewFeedback({
          type: 'error',
          message: res?.message || 'Could not update auto-renewal settings.'
        });
        return;
      }

      if (onUpdateProfile) {
        await onUpdateProfile({
          ...currentUser,
          autoRenew: Boolean(res.autoRenew),
          autoRenewPackageId: enable ? String(selectedPackage.id) : currentUser.autoRenewPackageId,
          autoRenewPaymentMethod: enable ? 'Wallet Balance' : currentUser.autoRenewPaymentMethod,
          autoRenewMaxAmountPkr: enable ? Number(selectedPackage.pricePkr || 0) : currentUser.autoRenewMaxAmountPkr,
          autoRenewMaxCycles: enable ? (res.maxCycles ?? null) : null,
          autoRenewCyclesRemaining: enable ? (res.cyclesRemaining ?? null) : null,
          autoRenewConsentAt: enable ? (res.consentAt || new Date().toISOString()) : currentUser.autoRenewConsentAt
        });
      }

      setAutoRenewFeedback({
        type: 'success',
        message: res.message || (enable ? 'Wallet auto-renewal updated.' : 'Wallet auto-renewal turned off.')
      });
    } catch (error: any) {
      setAutoRenewFeedback({
        type: 'error',
        message: error?.message || 'Network error saving auto-renewal setting.'
      });
    } finally {
      setBusyAutoRenew(false);
    }
  };

  const renderToneTextClass = (tone: 'active' | 'pending' | 'muted' | 'warning') => {
    if (tone === 'active') return 'text-emerald-400';
    if (tone === 'pending' || tone === 'warning') return 'text-amber-300';
    return 'text-slate-400';
  };

  return (
    <section
      aria-label="Membership, Packages and Wallet Auto-Renewal Hub"
      className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 text-white space-y-4"
    >
      {/* 1. HEADER: Free Member vs Paid Member Status + Primary Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 pb-4 border-b border-slate-800">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
              hub.isPaidMember
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-slate-800 border-slate-700 text-amber-400'
            }`}
          >
            <Crown className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <h3 className="text-base sm:text-lg font-black text-white tracking-tight truncate">
                {hub.memberBadgeLabel}
              </h3>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span
                className={`text-xs font-bold ${
                  hub.statusTone === 'active'
                    ? 'text-emerald-400'
                    : hub.statusTone === 'warning'
                      ? 'text-amber-300'
                      : 'text-slate-300'
                }`}
              >
                {hub.statusText}
              </span>
              {hub.daysLeftText && (
                <>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-xs font-mono tabular-nums text-slate-300">{hub.daysLeftText}</span>
                </>
              )}
            </div>
            <p className="text-xs text-slate-400 leading-snug">{hub.planSubtitle}</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400 pt-0.5 tabular-nums">
              <span>
                Wallet: <strong className="text-emerald-400 font-mono">PKR {hub.walletBalancePkr.toLocaleString()}</strong>
              </span>
              {hub.isPaidMember && hub.startedText && (
                <span>
                  Started: <strong className="text-slate-200 font-mono">{hub.startedText}</strong>
                </span>
              )}
              {hub.isPaidMember && (
                <span>
                  Expiry: <strong className="text-slate-200 font-mono">{hub.expiryText}</strong>
                </span>
              )}
              {!hub.isPaidMember && activationTimeStr !== 'Not recorded' && (
                <span>
                  Last Plan: <strong className="text-slate-300 font-mono">{activationTimeStr}</strong>
                </span>
              )}
              <span>
                Auto-Renew:{' '}
                <strong className={currentUser.autoRenew ? 'text-emerald-400' : 'text-slate-300'}>
                  {currentUser.autoRenew
                    ? currentUser.autoRenewCyclesRemaining
                      ? `ON (${currentUser.autoRenewCyclesRemaining} cycles left)`
                      : 'ON (While balance lasts)'
                    : 'OFF'}
                </strong>
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hub.isPaidMember ? (
            <>
              <button
                type="button"
                onClick={onRenewSubscription}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Renew Plan</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenSubscriptionModal({ category: 'membership_plans' })}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Crown className="w-3.5 h-3.5" />
                <span>Membership Plans</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onOpenSubscriptionModal({ category: 'membership_plans' })}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Crown className="w-3.5 h-3.5" />
              <span>Upgrade Plan</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenSubscriptionModal({ category: 'all_enabled' })}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <span>All Packages ({renewalPackages.length})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 2. FOUR STRUCTURED EXPANDABLE PILLARS: Membership, Packages, Subscriptions, Mega Packages */}
      <div className={`grid grid-cols-1 ${compact ? 'gap-2.5' : 'md:grid-cols-2 gap-3'}`}>
        {/* PILLAR 1: MEMBERSHIP (Early Access + Premium Membership) */}
        <div className="bg-slate-950/60 border border-slate-800 rounded-xl overflow-hidden">
          <button
            type="button"
            aria-expanded={expandedPillar === 'membership'}
            onClick={() => togglePillar('membership')}
            className="w-full min-h-[48px] px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-800/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-black text-white truncate">Membership</div>
                <div className="text-[11px] text-slate-400 truncate">Early Access &amp; Premium Membership</div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-xs font-bold tabular-nums ${
                  hub.membership.activeCount > 0 ? 'text-emerald-400' : 'text-slate-400'
                }`}
              >
                {hub.membership.summaryText}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform ${
                  expandedPillar === 'membership' ? 'rotate-180 text-emerald-400' : ''
                }`}
              />
            </div>
          </button>

          {expandedPillar === 'membership' && (
            <div className="border-t border-slate-800 divide-y divide-slate-800/80 px-3.5 py-1.5">
              {hub.membership.items.map((item) => (
                <div key={item.id} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      {item.tone === 'active' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      )}
                      <span className="text-xs font-bold text-white">{item.label}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug">{item.detail}</p>
                    {(item.startedText || item.expiresText) && (
                      <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                        {item.startedText ? `Started ${item.startedText}` : ''}
                        {item.startedText && item.expiresText ? ' · ' : ''}
                        {item.expiresText ? `Ends ${item.expiresText}` : ''}
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <div className={`text-[11px] font-bold ${renderToneTextClass(item.tone)}`}>{item.statusLabel}</div>
                    {item.actionLabel && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenSubscriptionModal({
                            category: item.modalCategory,
                            featureId: item.modalFeatureId
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 font-bold text-[11px] cursor-pointer whitespace-nowrap"
                      >
                        {item.actionLabel}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* PILLAR 2: PACKAGES (Ad Campaign, CV Package, Job Posting Package) */}
        <div className="bg-slate-950/60 border border-slate-800 rounded-xl overflow-hidden">
          <button
            type="button"
            aria-expanded={expandedPillar === 'packages'}
            onClick={() => togglePillar('packages')}
            className="w-full min-h-[48px] px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-800/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Package className="w-4 h-4 text-sky-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-black text-white truncate">Packages</div>
                <div className="text-[11px] text-slate-400 truncate">Ad Campaigns, CV Builder &amp; Job Posts</div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-xs font-bold tabular-nums ${
                  hub.packages.readyEscrowCount > 0
                    ? 'text-amber-300'
                    : hub.packages.activeCount > 0
                      ? 'text-emerald-400'
                      : 'text-slate-400'
                }`}
              >
                {hub.packages.summaryText}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform ${
                  expandedPillar === 'packages' ? 'rotate-180 text-sky-400' : ''
                }`}
              />
            </div>
          </button>

          {expandedPillar === 'packages' && (
            <div className="border-t border-slate-800 divide-y divide-slate-800/80 px-3.5 py-1.5">
              {hub.packages.items.map((item) => (
                <div key={item.id} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <Briefcase className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="text-xs font-bold text-white">{item.label}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug">{item.detail}</p>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <div className={`text-[11px] font-bold tabular-nums ${renderToneTextClass(item.tone)}`}>
                      {item.statusLabel}
                    </div>
                    {item.actionLabel && (
                      <button
                        type="button"
                        onClick={() => {
                          if (item.dashboardTab) {
                            onNavigateDashboardTab(item.dashboardTab);
                          } else {
                            onOpenSubscriptionModal({
                              category: item.modalCategory,
                              featureId: item.modalFeatureId
                            });
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-[11px] cursor-pointer whitespace-nowrap"
                      >
                        {item.actionLabel}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* PILLAR 3: SUBSCRIPTIONS (SMS, WhatsApp, Email Alerts) */}
        <div className="bg-slate-950/60 border border-slate-800 rounded-xl overflow-hidden">
          <button
            type="button"
            aria-expanded={expandedPillar === 'subscriptions'}
            onClick={() => togglePillar('subscriptions')}
            className="w-full min-h-[48px] px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-800/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Bell className="w-4 h-4 text-amber-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-black text-white truncate">Subscriptions</div>
                <div className="text-[11px] text-slate-400 truncate">SMS, WhatsApp &amp; Email Alerts</div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-xs font-bold tabular-nums ${
                  hub.subscriptions.activeCount > 0 ? 'text-emerald-400' : 'text-slate-400'
                }`}
              >
                {hub.subscriptions.summaryText}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform ${
                  expandedPillar === 'subscriptions' ? 'rotate-180 text-amber-400' : ''
                }`}
              />
            </div>
          </button>

          {expandedPillar === 'subscriptions' && (
            <div className="border-t border-slate-800 divide-y divide-slate-800/80 px-3.5 py-1.5">
              {hub.subscriptions.items.map((item) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-bold text-white">{item.label}</div>
                    <p className="text-[11px] text-slate-400 leading-snug">{item.detail}</p>
                    {(item.startedText || item.expiresText) && (
                      <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                        {item.startedText ? `Started ${item.startedText}` : ''}
                        {item.startedText && item.expiresText ? ' · ' : ''}
                        {item.expiresText ? `Ends ${item.expiresText}` : ''}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[11px] font-bold ${renderToneTextClass(item.tone)}`}>
                      {item.statusLabel}
                    </span>
                    {item.actionLabel ? (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenSubscriptionModal({
                            category: item.modalCategory,
                            featureId: item.modalFeatureId
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 font-bold text-[11px] cursor-pointer whitespace-nowrap"
                      >
                        {item.actionLabel}
                      </button>
                    ) : (
                      item.alertField && (
                        <input
                          type="checkbox"
                          aria-label={`Toggle ${item.label}`}
                          disabled={togglingChannel === item.alertField}
                          checked={item.alertChecked === true}
                          onChange={(e) => handleToggleAlertChannel(item.alertField!, e.target.checked)}
                          className="accent-emerald-500 w-4 h-4 rounded cursor-pointer"
                        />
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* PILLAR 4: MEGA PACKAGES (Admin-Added All-in-One Bundles) */}
        <div className="bg-slate-950/60 border border-slate-800 rounded-xl overflow-hidden">
          <button
            type="button"
            aria-expanded={expandedPillar === 'mega_packages'}
            onClick={() => togglePillar('mega_packages')}
            className="w-full min-h-[48px] px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-800/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-black text-white truncate">Mega Packages</div>
                <div className="text-[11px] text-slate-400 truncate">All-in-One Admin Bundles</div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-xs font-bold tabular-nums ${
                  hub.megaPackages.holdsMegaPlan ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                {hub.megaPackages.summaryText}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform ${
                  expandedPillar === 'mega_packages' ? 'rotate-180 text-emerald-400' : ''
                }`}
              />
            </div>
          </button>

          {expandedPillar === 'mega_packages' && (
            <div className="border-t border-slate-800 divide-y divide-slate-800/80 px-3.5 py-1.5">
              {hub.megaPackages.packages.length === 0 ? (
                <div className="py-3 flex items-center justify-between gap-3 text-xs text-slate-400">
                  <span>Browse all active admin-configured plans and feature bundles.</span>
                  <button
                    type="button"
                    onClick={() => onOpenSubscriptionModal({ category: 'mega_packages' })}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] cursor-pointer whitespace-nowrap"
                  >
                    Open Catalog
                  </button>
                </div>
              ) : (
                hub.megaPackages.packages.map((mp) => (
                  <div key={mp.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-white">{mp.name}</span>
                        {mp.badge && <span className="text-[10px] font-bold text-amber-300">· {mp.badge}</span>}
                        {mp.isCurrentPlan && <span className="text-[10px] font-bold text-emerald-400">· Current Plan</span>}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        <span className="font-mono font-bold text-emerald-400">PKR {mp.pricePkr.toLocaleString()}</span>
                        <span> / {mp.durationDays}d · {mp.featureCount} features</span>
                        {mp.savingsPkr > 0 && (
                          <span className="text-emerald-300"> · Save PKR {mp.savingsPkr.toLocaleString()}</span>
                        )}
                      </div>
                      {mp.featureNames.length > 0 && (
                        <div className="text-[10px] text-slate-500 truncate">
                          Includes: {mp.featureNames.slice(0, 3).join(', ')}
                          {mp.featureNames.length > 3 ? ` +${mp.featureNames.length - 3} more` : ''}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`text-[10px] font-bold tabular-nums ${mp.coversWithWallet ? 'text-emerald-400' : 'text-amber-300'}`}>
                        {mp.coversWithWallet ? 'Wallet Ready' : `Short PKR ${mp.shortfallPkr.toLocaleString()}`}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenSubscriptionModal({
                            category: 'mega_packages',
                            packageId: mp.id
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] cursor-pointer whitespace-nowrap"
                      >
                        {mp.isCurrentPlan ? 'Extend' : 'Select Plan'}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* 3. SMART WALLET AUTO-RENEWAL & CYCLE COVERAGE CALCULATOR */}
      {showAutoRenewCard !== false && (
        <div className="border-t border-slate-800 pt-3.5 space-y-3">
        {!hub.isPaidMember ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl bg-slate-950/70 border border-slate-800 px-3.5 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <Wallet className="w-4 h-4 text-slate-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-black text-white">
                  Wallet Auto-Renewal · Unlocks After Purchase
                </div>
                <p className="text-[11px] text-slate-400">
                  You are currently on the Free Plan. Purchase a membership or plan first to schedule automatic renewals.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenSubscriptionModal({ category: 'membership_plans' })}
              className="min-h-[34px] px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap self-start sm:self-center shrink-0"
            >
              <span>Buy / Upgrade Plan</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
        <>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={autoRenewPanelOpen}
            onClick={() => setAutoRenewPanelOpen((prev) => !prev)}
            className="flex items-center gap-2.5 text-left cursor-pointer group"
          >
            <Wallet className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <div className="text-xs font-black text-white group-hover:text-emerald-300 transition-colors flex items-center gap-2">
                <span>Wallet Auto-Renewal &amp; Cycle Planner</span>
                <span className={`text-[11px] font-bold ${currentUser.autoRenew ? 'text-emerald-400' : 'text-amber-300'}`}>
                  · {currentUser.autoRenew ? 'Auto-Renew ON' : 'Manual'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                {selectedPackage
                  ? walletCoverage.coversAtLeastOneCycle
                    ? `Current wallet balance (PKR ${walletCoverage.walletBalancePkr.toLocaleString()}) covers ${walletCoverage.affordableCycles} renewal cycle${walletCoverage.affordableCycles > 1 ? 's' : ''} (~${walletCoverage.affordableDays} days) for ${selectedPackage.name}.`
                    : `Selected plan is PKR ${walletCoverage.packagePricePkr.toLocaleString()} — add PKR ${walletCoverage.shortfallPkr.toLocaleString()} to wallet to cover auto-renewal.`
                  : 'Your active plan does not have a matching recurring catalog package.'}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
            {selectedPackage && !walletCoverage.coversAtLeastOneCycle && (
              <button
                type="button"
                onClick={() => onOpenDepositModal(Math.max(500, walletCoverage.shortfallPkr))}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Balance (PKR {walletCoverage.shortfallPkr.toLocaleString()})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setAutoRenewPanelOpen((prev) => !prev)}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>{autoRenewPanelOpen ? 'Hide Settings' : 'Configure Auto-Renew'}</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${autoRenewPanelOpen ? 'rotate-180' : ''}`} />
            </button>
          </div>
        </div>

        {autoRenewPanelOpen && (
          <div className="p-3.5 sm:p-4 bg-slate-950/70 border border-slate-800 rounded-xl space-y-3.5">
            {purchasedRenewalPackages.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                <span>Your current plan ({hub.memberBadgeLabel}) is active without a matching recurring catalog package.</span>
                <button
                  type="button"
                  onClick={() => onOpenSubscriptionModal({ category: 'membership_plans' })}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] cursor-pointer"
                >
                  Explore Plans →
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* Purchased Package Selector */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`auto-renew-pkg-${currentUser.id}`}
                        className="block text-[11px] font-bold uppercase tracking-wider text-slate-400"
                      >
                        Your Active Package
                      </label>
                      <button
                        type="button"
                        onClick={() => onOpenSubscriptionModal({ category: 'membership_plans' })}
                        className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                      >
                        Browse Other Plans
                      </button>
                    </div>
                    {purchasedRenewalPackages.length === 1 && selectedPackage ? (
                      <div className="w-full min-h-[42px] px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-semibold text-white">
                        {selectedPackage.name} — PKR {Number(selectedPackage.pricePkr || 0).toLocaleString()} / {selectedPackage.durationDays || 30} days
                      </div>
                    ) : (
                      <select
                        id={`auto-renew-pkg-${currentUser.id}`}
                        value={selectedPackage?.id || ''}
                        onChange={(e) => {
                          onChangeRenewalPackageId(e.target.value);
                          setAutoRenewFeedback(null);
                        }}
                        className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-semibold text-white focus:outline-none focus:border-emerald-500"
                      >
                        {purchasedRenewalPackages.map((pkg: any) => (
                          <option key={pkg.id} value={pkg.id}>
                            {pkg.name} — PKR {Number(pkg.pricePkr || 0).toLocaleString()} / {pkg.durationDays || 30} days
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* Wallet Coverage KPI Summary */}
                  <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-3 tabular-nums">
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Wallet Coverage Capacity
                      </div>
                      <div className="text-sm font-black text-white mt-0.5 font-mono">
                        {walletCoverage.coversAtLeastOneCycle
                          ? `${walletCoverage.affordableCycles} Cycle${walletCoverage.affordableCycles > 1 ? 's' : ''} (~${walletCoverage.affordableDays} days)`
                          : 'Insufficient Balance'}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Available PKR {walletCoverage.walletBalancePkr.toLocaleString()} ÷ PKR{' '}
                        {walletCoverage.packagePricePkr.toLocaleString()} per cycle
                      </div>
                    </div>
                    {!walletCoverage.coversAtLeastOneCycle && (
                      <button
                        type="button"
                        onClick={() => onOpenDepositModal(Math.max(500, walletCoverage.shortfallPkr))}
                        className="px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] cursor-pointer shrink-0"
                      >
                        Top Up
                      </button>
                    )}
                  </div>
                </div>

                {/* Auto-Renew Cycles / Months Selector */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Choose renewal duration
                    </span>
                    {selectedMaxCycles !== null && cycleEstimate.estimatedCostPkr !== null && (
                      <span className="text-[11px] text-slate-300 font-mono tabular-nums">
                        Est. Total: PKR {cycleEstimate.estimatedCostPkr.toLocaleString()} ({cycleEstimate.estimatedDurationDays} days)
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Auto-renewal cycles limit">
                    {dynamicCycleOptions.map((opt) => {
                      const active = selectedMaxCycles === opt.cycles;
                      return (
                        <button
                          key={opt.cycles === null ? 'unlimited' : `hub-cycle-${opt.cycles}`}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setSelectedMaxCycles(opt.cycles);
                            setAutoRenewFeedback(null);
                          }}
                          className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                            active
                              ? 'bg-emerald-500 text-slate-950 font-black'
                              : 'bg-slate-900 border border-slate-700 text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  {selectedMaxCycles !== null && !cycleEstimate.coveredByWallet && (
                    <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200">
                      <span className="flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span>
                          Your current wallet needs{' '}
                          <strong className="font-mono">PKR {cycleEstimate.topUpNeededPkr.toLocaleString()}</strong> more
                          to fund all {selectedMaxCycles} cycles upfront.
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenDepositModal(Math.max(500, cycleEstimate.topUpNeededPkr))}
                        className="px-2.5 py-1 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-[11px] cursor-pointer"
                      >
                        Deposit Shortfall
                      </button>
                    </div>
                  )}
                </div>

                {/* Consent & Action Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-800">
                  <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentChecked}
                      onChange={(e) => setConsentChecked(e.target.checked)}
                      className="accent-emerald-500 w-4 h-4 mt-0.5 rounded shrink-0"
                    />
                    <span className="leading-snug">
                      Authorize automatic wallet deduction (max{' '}
                      <span className="font-mono font-bold text-white">
                        PKR {walletCoverage.packagePricePkr.toLocaleString()}
                      </span>
                      /renewal) on expiry{selectedMaxCycles ? ` for up to ${selectedMaxCycles} cycles` : ' while wallet balance lasts'}.
                    </span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {currentUser.autoRenew && (
                      <button
                        type="button"
                        disabled={busyAutoRenew}
                        onClick={() => handleSaveAutoRenew(false)}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer disabled:opacity-50"
                      >
                        Turn Off Auto-Renew
                      </button>
                    )}

                    {!hub.isPaidMember ? (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenSubscriptionModal({
                            category: 'all_enabled',
                            packageId: selectedPackage?.id
                          })
                        }
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer"
                      >
                        Activate Plan to Enable
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyAutoRenew || !selectedPackage}
                        onClick={() => handleSaveAutoRenew(true)}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer disabled:opacity-50"
                      >
                        {busyAutoRenew
                          ? 'Saving...'
                          : currentUser.autoRenew
                            ? 'Update Auto-Renew'
                            : 'Enable Auto-Renew'}
                      </button>
                    )}
                  </div>
                </div>

                {autoRenewFeedback && (
                  <div
                    role="status"
                    className={`p-2.5 rounded-lg text-xs font-semibold ${
                      autoRenewFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
                        : 'bg-rose-500/10 border border-rose-500/30 text-rose-300'
                    }`}
                  >
                    {autoRenewFeedback.message}
                  </div>
                )}
              </>
            )}
          </div>
        )}
        </>
        )}
        </div>
      )}
    </section>
  );
};
