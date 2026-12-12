import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, Crown, Layers, Lock, RefreshCw, Sparkles } from 'lucide-react';
import { UserAccount } from '../../types/job';
import { ServiceAvailabilityNotice } from '../common/ServiceAvailabilityNotice';
import { api } from '../../services/api';
import { SubscriptionModalCategory } from '../../utils/membershipHub';
import {
  buildDurationFilterOptions,
  buildEligibleCommercialCatalog,
  findActiveMatchForPackage,
  getPackageCategories,
  getResolvedPackageFeatureLines,
  getUserActiveCommercialSnapshot,
  matchesDurationFilter,
  matchesMembershipSubOption,
  MembershipSubOption
} from '../../utils/subscriptionModalFilters';

interface MembershipPlansViewProps {
  currentUser: UserAccount;
  pricingData?: any;
  channelAvailability?: { email?: boolean; whatsapp?: boolean; sms?: boolean };
  onOpenSubscriptionModal: (options?: {
    category?: SubscriptionModalCategory;
    featureId?: string;
    packageId?: string;
  }) => void;
  onBackToOverview: () => void;
}

export const MembershipPlansView: React.FC<MembershipPlansViewProps> = ({
  currentUser,
  pricingData: initialPricingData,
  channelAvailability,
  onOpenSubscriptionModal,
  onBackToOverview
}) => {
  const [pricingData, setPricingData] = useState<any>(initialPricingData || null);
  const [loading, setLoading] = useState<boolean>(!initialPricingData);
  const [membershipSubOption, setMembershipSubOption] = useState<MembershipSubOption>('all');
  const [durationFilter, setDurationFilter] = useState<string>('all');

  useEffect(() => {
    if (initialPricingData) {
      setPricingData(initialPricingData);
      setLoading(false);
      return;
    }
    let mounted = true;
    setLoading(true);
    api.pricing
      .get()
      .then((res: any) => {
        if (mounted && res?.success && res.pricing) {
          setPricingData(res.pricing);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [initialPricingData]);

  const catalogResult = useMemo(
    () => buildEligibleCommercialCatalog(pricingData, channelAvailability),
    [pricingData, channelAvailability]
  );

  const activeSnapshot = useMemo(
    () => getUserActiveCommercialSnapshot(currentUser, pricingData),
    [currentUser, pricingData]
  );

  const membershipPackagesBeforeDuration = useMemo(() => {
    return catalogResult.eligiblePackages
      .filter((pkg) => getPackageCategories(pkg).has('membership_plans'))
      .filter((pkg) => matchesMembershipSubOption(pkg, membershipSubOption))
      .sort((a, b) => Number(a.pricePkr || 0) - Number(b.pricePkr || 0));
  }, [catalogResult.eligiblePackages, membershipSubOption]);

  const durationOptions = useMemo(
    () => buildDurationFilterOptions(membershipPackagesBeforeDuration),
    [membershipPackagesBeforeDuration]
  );

  useEffect(() => {
    if (durationFilter !== 'all' && !durationOptions.some((o) => o.key === durationFilter)) {
      setDurationFilter('all');
    }
  }, [durationFilter, durationOptions]);

  const visibleMembershipPackages = useMemo(
    () => membershipPackagesBeforeDuration.filter((pkg) => matchesDurationFilter(pkg, durationFilter)),
    [membershipPackagesBeforeDuration, durationFilter]
  );

  const allMembershipPackagesCount = useMemo(
    () => catalogResult.eligiblePackages.filter((pkg) => getPackageCategories(pkg).has('membership_plans')).length,
    [catalogResult.eligiblePackages]
  );

  const walletBalancePkr = activeSnapshot.walletBalancePkr;
  const enabledOptions = catalogResult.enabledMembershipOptions;

  const coreMembershipCards = useMemo(() => {
    const definitions: Array<{
      id: 'early_access' | 'candidate_premium_membership';
      title: string;
      subtitle: string;
      extraMeta?: string;
    }> = [
      {
        id: 'early_access',
        title: 'Early Access Jobs',
        subtitle:
          String(pricingData?.earlyAccess?.description || '').trim() ||
          'View verified new jobs ahead of public release.',
        extraMeta:
          pricingData?.earlyAccess?.enabled !== false && pricingData?.earlyAccess?.durationHours
            ? `${Math.max(1, Math.round(Number(pricingData.earlyAccess.durationHours)))}h early window`
            : undefined
      },
      {
        id: 'candidate_premium_membership',
        title: 'Premium Membership',
        subtitle: 'Unlock premium-only job contact info, locked sections & direct 1-click apply.'
      }
    ];

    const visibleDefs =
      enabledOptions.length > 0
        ? definitions.filter((def) => enabledOptions.some((opt) => opt.id === def.id))
        : definitions;

    return visibleDefs.map((def) => {
      const activeItem = activeSnapshot.activeItems.find((item) => item.featureId === def.id);
      const matchingCatalog = (
        Array.isArray(pricingData?.subscriptionFeatureCatalog) ? pricingData.subscriptionFeatureCatalog : []
      ).find((item: any) => item?.id === def.id);
      const pricePkr = Math.max(0, Math.round(Number(matchingCatalog?.pricePkr || 0) || 0));
      const durationDays = Math.max(1, Math.round(Number(matchingCatalog?.durationDays || 30) || 30));

      return {
        ...def,
        isActive: Boolean(activeItem),
        startedAtText: activeItem?.startedAtText || null,
        expiresAtText: activeItem?.expiresAtText || null,
        daysRemaining: activeItem?.daysRemaining ?? null,
        pricePkr,
        durationDays
      };
    });
  }, [enabledOptions, activeSnapshot.activeItems, pricingData]);

  return (
    <section
      aria-label="Membership and Plans"
      className="bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-5 text-white space-y-3.5 shadow-xl"
    >
      <ServiceAvailabilityNotice serviceId="premium_membership" location="featurePage" compact />
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-800 pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Crown className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400 shrink-0" />
            <h2 className="text-sm sm:text-base font-black text-white truncate">Membership &amp; Plans</h2>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-md tabular-nums ${
                activeSnapshot.isPaidMember
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : 'bg-slate-800 text-slate-300 border border-slate-700'
              }`}
            >
              {activeSnapshot.isPaidMember ? activeSnapshot.planName : 'Free Tier'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
            Manage Early Access &amp; Premium Membership or open All Packages anytime.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenSubscriptionModal({ category: 'all_enabled' })}
            className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>All Packages</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenSubscriptionModal({ category: 'membership_plans' })}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Quick Popup</span>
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

      {/* Core 2 Membership Tracks: Early Access & Premium Membership */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {coreMembershipCards.map((card) => (
          <div
            key={card.id}
            className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 ${
              card.isActive
                ? 'bg-emerald-500/[0.06] border-emerald-500/35'
                : 'bg-slate-950/90 border-slate-800'
            }`}
          >
            <div className="space-y-1">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {card.isActive ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                  )}
                  <h3 className="text-xs sm:text-sm font-bold text-white truncate">{card.title}</h3>
                </div>
                <span
                  className={`text-[10px] font-bold shrink-0 tabular-nums ${
                    card.isActive ? 'text-emerald-300' : 'text-slate-400'
                  }`}
                >
                  {card.isActive
                    ? card.daysRemaining !== null
                      ? `Active · ${card.daysRemaining}d left`
                      : 'Active'
                    : 'Not Active'}
                </span>
              </div>

              <p className="text-[11px] text-slate-400 leading-snug">{card.subtitle}</p>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-slate-400 font-mono tabular-nums pt-0.5">
                {card.isActive ? (
                  <>
                    <span>Start: {card.startedAtText || 'Active'}</span>
                    <span>· End: {card.expiresAtText || 'Ongoing'}</span>
                  </>
                ) : (
                  <>
                    {card.pricePkr > 0 && (
                      <span className="text-emerald-400 font-bold">
                        From PKR {card.pricePkr.toLocaleString()} / {card.durationDays}d
                      </span>
                    )}
                    {card.extraMeta && <span>· {card.extraMeta}</span>}
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
              <button
                type="button"
                onClick={() => setMembershipSubOption(card.id)}
                className="text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer"
              >
                Filter plans
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenSubscriptionModal({
                    category: 'membership_plans',
                    featureId: card.id
                  })
                }
                className={`px-3 py-1.5 rounded-lg text-[11px] font-black inline-flex items-center gap-1 cursor-pointer ${
                  card.isActive
                    ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-200'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                }`}
              >
                <span>{card.isActive ? 'Renew / Extend' : card.id === 'early_access' ? 'Unlock Early Access' : 'Upgrade'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Membership Filter Tabs & Duration Filter */}
      {enabledOptions.length > 0 && (
        <div
          className={`grid gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800 ${
            enabledOptions.length === 1 ? 'grid-cols-2' : 'grid-cols-3'
          }`}
        >
          <button
            type="button"
            onClick={() => setMembershipSubOption('all')}
            className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer truncate tabular-nums ${
              membershipSubOption === 'all'
                ? 'bg-emerald-500 text-slate-950 font-bold'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            All ({allMembershipPackagesCount})
          </button>
          {enabledOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setMembershipSubOption(opt.id)}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer truncate tabular-nums ${
                membershipSubOption === opt.id
                  ? 'bg-emerald-500 text-slate-950 font-bold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {opt.label} ({opt.count})
            </button>
          ))}
        </div>
      )}

      {durationOptions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800">
          <span className="text-[10px] font-semibold text-slate-400 mr-1">Duration:</span>
          {durationOptions.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setDurationFilter(opt.key)}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                durationFilter === opt.key
                  ? 'bg-emerald-500 text-slate-950 font-bold'
                  : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
              }`}
            >
              {opt.label} ({opt.count})
            </button>
          ))}
        </div>
      )}

      {/* Membership Plans Grid */}
      {loading ? (
        <div className="py-8 text-center bg-slate-950/70 border border-slate-800 rounded-xl space-y-2">
          <RefreshCw className="w-5 h-5 animate-spin text-emerald-400 mx-auto" />
          <p className="text-xs text-slate-400">Loading membership packages...</p>
        </div>
      ) : visibleMembershipPackages.length === 0 ? (
        <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-300">
            No membership package matched this filter right now. Open All Packages to view every active offer.
          </div>
          <button
            type="button"
            onClick={() => onOpenSubscriptionModal({ category: 'all_enabled' })}
            className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer shrink-0"
          >
            Open All Packages
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-bold uppercase tracking-wider tabular-nums">
              Membership Packages ({visibleMembershipPackages.length})
            </span>
            <button
              type="button"
              onClick={() => onOpenSubscriptionModal({ category: 'all_enabled' })}
              className="font-bold text-emerald-400 hover:text-emerald-300 cursor-pointer"
            >
              View All Packages →
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {visibleMembershipPackages.map((pkg) => {
              const price = Math.max(0, Math.round(Number(pkg.pricePkr || 0) || 0));
              const days = Math.max(1, Math.round(Number(pkg.durationDays || 30) || 30));
              const activeMatch = findActiveMatchForPackage(pkg, activeSnapshot);
              const featureLines = getResolvedPackageFeatureLines(pkg, pricingData);
              const hasSaving = Number(pkg.undiscountedPricePkr || 0) > price;
              const coversWithWallet = price > 0 && walletBalancePkr >= price;

              return (
                <div
                  key={pkg.id}
                  className={`p-3 rounded-xl border flex flex-col justify-between gap-2.5 ${
                    activeMatch.isActive
                      ? 'bg-emerald-500/[0.06] border-emerald-500/35'
                      : 'bg-slate-950/90 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="text-xs font-bold text-white truncate">{pkg.name}</h4>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {pkg.badge ? (
                            <span className="text-amber-300 font-semibold">{pkg.badge}</span>
                          ) : pkg.isIndividualFeature ? (
                            <span className="text-sky-300">Single Feature</span>
                          ) : (
                            <span className="text-emerald-300">Membership Bundle</span>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <div className="text-sm font-black text-emerald-400">PKR {price.toLocaleString()}</div>
                        <div className="text-[10px] text-slate-400 flex items-center justify-end gap-0.5">
                          <Clock className="w-2.5 h-2.5" />
                          <span>{days}d</span>
                        </div>
                      </div>
                    </div>

                    {String(pkg.description || '').trim() && (
                      <p className="text-[11px] text-slate-400 leading-snug line-clamp-2">
                        {String(pkg.description).trim()}
                      </p>
                    )}

                    {hasSaving && (
                      <div className="text-[10px] font-semibold text-emerald-300 tabular-nums">
                        Save PKR {(Number(pkg.undiscountedPricePkr) - price).toLocaleString()}
                      </div>
                    )}

                    {activeMatch.isActive && (
                      <div className="px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[10px] text-emerald-200 tabular-nums">
                        Active{activeMatch.expiresAtText ? ` · Ends ${activeMatch.expiresAtText}` : ''}
                      </div>
                    )}

                    {featureLines.length > 0 && (
                      <ul className="space-y-1 pt-1.5 border-t border-slate-800/80 text-[10px] text-slate-300">
                        {featureLines.slice(0, 4).map((line, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0 mt-0.5" />
                            <span className="leading-tight line-clamp-1">{line}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onOpenSubscriptionModal({
                        category: 'membership_plans',
                        packageId: pkg.id
                      })
                    }
                    className={`w-full py-2 px-3 rounded-lg text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      activeMatch.isActive
                        ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-200'
                        : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                    }`}
                  >
                    <span>
                      {activeMatch.isActive
                        ? 'Renew / Extend'
                        : coversWithWallet
                          ? 'Buy & Activate'
                          : 'Select & Buy'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
