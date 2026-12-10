import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crown,
  Plus,
  RefreshCw,
  Wallet
} from 'lucide-react';
import { UserAccount } from '../../types/job';
import { api } from '../../services/api';
import {
  buildDynamicAutoRenewCycleOptions,
  computeCycleSelectionEstimate,
  computeWalletAutoRenewCoverage,
  getActiveMembershipSummary,
  getPurchasedRenewablePackages,
  SubscriptionModalCategory
} from '../../utils/membershipHub';

interface AutoRenewTriggerButtonProps {
  currentUser?: UserAccount | null;
  isOpen: boolean;
  onToggle: () => void;
}

export const AutoRenewTriggerButton: React.FC<AutoRenewTriggerButtonProps> = ({
  currentUser,
  isOpen,
  onToggle
}) => {
  const isEnabled = Boolean(currentUser?.autoRenew);
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={isOpen}
      className={`px-2.5 py-1.5 rounded-lg border font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
        isOpen
          ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-black'
          : isEnabled
            ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/35 text-emerald-300'
            : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
      }`}
    >
      <RefreshCw className="w-3.5 h-3.5 shrink-0" />
      <span>Auto-Renew · {isEnabled ? 'ON' : 'OFF'}</span>
      {isOpen ? (
        <ChevronUp className="w-3.5 h-3.5 shrink-0" />
      ) : (
        <ChevronDown className="w-3.5 h-3.5 shrink-0" />
      )}
    </button>
  );
};

interface AutoRenewDropdownPanelProps {
  currentUser?: UserAccount | null;
  pricingData?: any;
  renewalPackages?: any[];
  selectedPackageId?: string;
  onChangeSelectedPackageId?: (packageId: string) => void;
  isPlanExpired?: boolean;
  filterFeatureIds?: string[];
  modalCategory?: SubscriptionModalCategory;
  onUpdateProfile?: (data: Partial<UserAccount>) => Promise<any> | boolean | void;
  onOpenDepositModal?: (suggestedAmount?: number) => void;
  onOpenSubscriptionModal?: (options?: {
    category?: SubscriptionModalCategory;
    featureId?: string;
    packageId?: string;
  }) => void;
  onClose?: () => void;
}

export const AutoRenewDropdownPanel: React.FC<AutoRenewDropdownPanelProps> = ({
  currentUser,
  pricingData,
  renewalPackages,
  selectedPackageId,
  onChangeSelectedPackageId,
  isPlanExpired = false,
  filterFeatureIds,
  modalCategory = 'membership_plans',
  onUpdateProfile,
  onOpenDepositModal,
  onOpenSubscriptionModal,
  onClose
}) => {
  const [internalPkgId, setInternalPkgId] = useState<string>(
    String(selectedPackageId || currentUser?.autoRenewPackageId || '')
  );
  const [autoRenewCycles, setAutoRenewCycles] = useState<number | null>(() => {
    const raw = currentUser?.autoRenewCyclesRemaining ?? currentUser?.autoRenewMaxCycles;
    return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 1;
  });
  const [autoRenewConsent, setAutoRenewConsent] = useState<boolean>(Boolean(currentUser?.autoRenew));
  const [autoRenewBusy, setAutoRenewBusy] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (selectedPackageId) {
      setInternalPkgId(selectedPackageId);
    }
  }, [selectedPackageId]);

  const effectivePackageId = selectedPackageId ?? internalPkgId;
  const setEffectivePackageId = (id: string) => {
    setInternalPkgId(id);
    onChangeSelectedPackageId?.(id);
    setFeedback(null);
  };

  // Real backend-valid subscriptionPackages (positive PKR & enabled)
  const rawCreatedPackages = useMemo(() => {
    const fromProp = Array.isArray(renewalPackages) ? renewalPackages : [];
    const fromPricing = Array.isArray(pricingData?.subscriptionPackages)
      ? pricingData.subscriptionPackages
      : [];
    const merged = new Map<string, any>();
    for (const pkg of [...fromProp, ...fromPricing]) {
      if (!pkg || !pkg.id || pkg.enabled !== true) continue;
      const price = Math.max(
        0,
        Math.round(Number(pkg.pricePkr ?? pkg.displayPricePkr ?? pkg.configuredPricePkr ?? 0) || 0)
      );
      if (price <= 0) continue;
      if (!merged.has(String(pkg.id))) {
        merged.set(String(pkg.id), { ...pkg, pricePkr: price });
      }
    }
    return Array.from(merged.values()).sort((a, b) => Number(a.pricePkr || 0) - Number(b.pricePkr || 0));
  }, [renewalPackages, pricingData]);

  const purchasedRenewable = useMemo(() => {
    if (!currentUser?.id) return [];
    return getPurchasedRenewablePackages(currentUser, rawCreatedPackages, isPlanExpired);
  }, [currentUser, rawCreatedPackages, isPlanExpired]);

  const purchasedIdSet = useMemo(
    () => new Set(purchasedRenewable.map((p: any) => String(p.id))),
    [purchasedRenewable]
  );

  // Build ordered dropdown choices: Active purchased plans first, then other created plans
  const dropdownPackages = useMemo(() => {
    let baseList = rawCreatedPackages;
    if (Array.isArray(filterFeatureIds) && filterFeatureIds.length > 0) {
      const featureSet = new Set(filterFeatureIds);
      const filtered = rawCreatedPackages.filter((pkg: any) => {
        if (purchasedIdSet.has(String(pkg.id))) return true;
        const fids = Array.isArray(pkg.featureIds) ? pkg.featureIds.map(String) : [];
        return fids.some((fid) => featureSet.has(fid));
      });
      if (filtered.length > 0) {
        baseList = filtered;
      }
    }
    const activeOnes = baseList.filter((p) => purchasedIdSet.has(String(p.id)));
    const otherOnes = baseList.filter((p) => !purchasedIdSet.has(String(p.id)));
    return [...activeOnes, ...otherOnes];
  }, [rawCreatedPackages, filterFeatureIds, purchasedIdSet]);

  const selectedPackage = useMemo(() => {
    if (dropdownPackages.length === 0) return null;
    return (
      dropdownPackages.find((p: any) => String(p.id) === String(effectivePackageId)) ||
      dropdownPackages.find((p: any) => String(p.id) === String(currentUser?.autoRenewPackageId)) ||
      dropdownPackages[0]
    );
  }, [dropdownPackages, effectivePackageId, currentUser?.autoRenewPackageId]);

  const membershipSummary = useMemo(() => {
    if (!currentUser?.id) return null;
    return getActiveMembershipSummary(currentUser, isPlanExpired);
  }, [currentUser, isPlanExpired]);

  const canEnableAutoRenew = Boolean(membershipSummary?.canEnableAutoRenew);
  const walletBalancePkr = Math.max(0, Math.floor(Number(currentUser?.walletBalance ?? 0) || 0));

  const coverage = useMemo(
    () =>
      computeWalletAutoRenewCoverage(
        walletBalancePkr,
        selectedPackage?.pricePkr ?? 0,
        selectedPackage?.durationDays ?? 30
      ),
    [walletBalancePkr, selectedPackage?.pricePkr, selectedPackage?.durationDays]
  );

  const cycleOptions = useMemo(() => buildDynamicAutoRenewCycleOptions(coverage), [coverage]);
  const cycleEstimate = useMemo(
    () => computeCycleSelectionEstimate(coverage, autoRenewCycles),
    [coverage, autoRenewCycles]
  );

  const handleSaveAutoRenew = async (enable: boolean) => {
    if (!currentUser?.id) return;
    if (enable && !selectedPackage) {
      setFeedback({ type: 'error', text: 'Please select a plan from the dropdown first.' });
      return;
    }
    if (enable && !canEnableAutoRenew) {
      setFeedback({
        type: 'error',
        text: 'Activate this plan first, then auto-renewal will renew it automatically upon expiry.'
      });
      return;
    }
    if (enable && !autoRenewConsent) {
      setFeedback({ type: 'error', text: 'Please confirm automatic renewal deduction first.' });
      return;
    }

    setAutoRenewBusy(true);
    setFeedback(null);
    try {
      const result: any = await api.users.updateRenewalPreference(
        enable
          ? {
              enabled: true,
              packageId: String(selectedPackage?.id || ''),
              consent: true,
              maxCycles: autoRenewCycles
            }
          : { enabled: false }
      );
      if (result?.success) {
        if (result.user && onUpdateProfile) {
          await onUpdateProfile(result.user);
        }
        setFeedback({
          type: 'success',
          text: result.message || (enable ? 'Plan auto-renewal saved.' : 'Plan auto-renewal turned off.')
        });
      } else {
        setFeedback({
          type: 'error',
          text: result?.error || result?.message || 'Could not update auto-renewal settings.'
        });
      }
    } catch {
      setFeedback({ type: 'error', text: 'Network error while saving auto-renewal preference.' });
    } finally {
      setAutoRenewBusy(false);
    }
  };

  return (
    <div className="p-3 sm:p-3.5 rounded-xl bg-slate-950 border border-emerald-500/30 space-y-2.5 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
        <div className="flex items-center gap-2 min-w-0">
          <RefreshCw className="w-4 h-4 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs font-black text-white truncate">Plan Auto-Renewal</h3>
            <p className="text-[10px] text-slate-400">
              Select a created plan to check cycle cost, balance coverage &amp; auto-renewal.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono tabular-nums">
          {currentUser?.id && (
            <span className="text-slate-300">
              Wallet: <strong className="text-emerald-400">PKR {walletBalancePkr.toLocaleString()}</strong>
            </span>
          )}
          <span
            className={`font-sans font-bold px-2 py-0.5 rounded-md border text-[10px] ${
              currentUser?.autoRenew
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : 'bg-slate-900 text-slate-400 border-slate-800'
            }`}
          >
            {currentUser?.autoRenew
              ? currentUser.autoRenewCyclesRemaining
                ? `ON (${currentUser.autoRenewCyclesRemaining} left)`
                : 'ON'
              : 'OFF'}
          </span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] font-sans font-bold text-slate-300 cursor-pointer"
            >
              Close
            </button>
          )}
        </div>
      </div>

      {!currentUser?.id ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-300">
          <span>Sign in to configure plan auto-renewal for your active subscriptions.</span>
          {onOpenSubscriptionModal && (
            <button
              type="button"
              onClick={() => onOpenSubscriptionModal({ category: modalCategory })}
              className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] cursor-pointer shrink-0"
            >
              View Plans
            </button>
          )}
        </div>
      ) : dropdownPackages.length === 0 || !selectedPackage ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-300">
          <span>No paid renewable packages are currently configured in pricing.</span>
          {onOpenSubscriptionModal && (
            <button
              type="button"
              onClick={() => onOpenSubscriptionModal({ category: modalCategory })}
              className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] cursor-pointer shrink-0"
            >
              Browse Packages
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[10px] font-bold text-slate-400 mb-1">
                Select Plan for Auto-Renewal
              </label>
              <select
                value={selectedPackage.id}
                onChange={(e) => setEffectivePackageId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
              >
                {dropdownPackages.map((pkg: any) => {
                  const isActiveOwned = purchasedIdSet.has(String(pkg.id));
                  return (
                    <option key={pkg.id} value={pkg.id}>
                      {isActiveOwned ? '[Active] ' : ''}
                      {pkg.name} — PKR {Number(pkg.pricePkr || 0).toLocaleString()} / {pkg.durationDays || 30}d
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-2 tabular-nums">
              <div className="min-w-0">
                <div className="text-[10px] text-slate-400">
                  Plan Price: <strong className="text-white font-mono">PKR {Number(selectedPackage.pricePkr || 0).toLocaleString()}</strong> / {selectedPackage.durationDays || 30}d
                </div>
                <div
                  className={`text-xs font-black font-mono truncate mt-0.5 ${
                    coverage.coversAtLeastOneCycle ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {coverage.coversAtLeastOneCycle
                    ? `Covers ${coverage.affordableCycles} cycle${coverage.affordableCycles > 1 ? 's' : ''} (~${coverage.affordableDays}d)`
                    : `Short PKR ${coverage.shortfallPkr.toLocaleString()}`}
                </div>
              </div>
              {!coverage.coversAtLeastOneCycle && onOpenDepositModal && (
                <button
                  type="button"
                  onClick={() => onOpenDepositModal(Math.max(500, coverage.shortfallPkr))}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-[10px] inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-3 h-3" />
                  <span>Top Up</span>
                </button>
              )}
            </div>
          </div>

          {cycleOptions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {cycleOptions.map((opt) => (
                <button
                  key={String(opt.cycles)}
                  type="button"
                  onClick={() => {
                    setAutoRenewCycles(opt.cycles);
                    setFeedback(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold cursor-pointer tabular-nums transition-colors ${
                    autoRenewCycles === opt.cycles
                      ? 'bg-emerald-500 text-slate-950 font-bold'
                      : 'bg-slate-900 border border-slate-700 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {opt.shortLabel} · {opt.subLabel}
                </button>
              ))}
            </div>
          )}

          {autoRenewCycles !== null && cycleEstimate.estimatedCostPkr !== null && (
            <div className="text-[11px] text-slate-400 font-mono tabular-nums">
              Selected {autoRenewCycles} cycle{autoRenewCycles > 1 ? 's' : ''}:{' '}
              <strong className="text-white">PKR {cycleEstimate.estimatedCostPkr.toLocaleString()}</strong> (
              {cycleEstimate.estimatedDurationDays} days)
            </div>
          )}

          {canEnableAutoRenew ? (
            <label className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoRenewConsent}
                onChange={(e) => setAutoRenewConsent(e.target.checked)}
                className="accent-emerald-500 mt-0.5 rounded cursor-pointer"
              />
              <span>
                Allow automatic deduction upon expiry when wallet balance covers the selected plan.
              </span>
            </label>
          ) : (
            <div className="px-2.5 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span>
                Activate this plan first to enable automatic expiry renewal.
              </span>
              {onOpenSubscriptionModal && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenSubscriptionModal({
                      category: modalCategory,
                      packageId: selectedPackage.id
                    })
                  }
                  className="px-2.5 py-1 rounded-md bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-[10px] inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Crown className="w-3 h-3" />
                  <span>Activate Plan</span>
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            {currentUser.autoRenew && (
              <button
                type="button"
                disabled={autoRenewBusy}
                onClick={() => handleSaveAutoRenew(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 cursor-pointer disabled:opacity-50"
              >
                Turn Off
              </button>
            )}
            {canEnableAutoRenew && (
              <button
                type="button"
                disabled={autoRenewBusy}
                onClick={() => handleSaveAutoRenew(true)}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>
                  {autoRenewBusy ? 'Saving...' : currentUser.autoRenew ? 'Update Auto-Renew' : 'Enable Auto-Renew'}
                </span>
              </button>
            )}
          </div>

          {feedback && (
            <div
              role="status"
              className={`p-2 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 ${
                feedback.type === 'success'
                  ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border border-rose-500/30 text-rose-300'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
