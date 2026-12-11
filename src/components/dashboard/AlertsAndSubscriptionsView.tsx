import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock,
  Layers,
  LayoutDashboard,
  Mail,
  MessageSquare,
  RefreshCw,
  Smartphone
} from 'lucide-react';
import { UserAccount } from '../../types/job';
import { api } from '../../services/api';
import { SubscriptionModalCategory } from '../../utils/membershipHub';
import {
  AlertSubOption,
  buildDurationFilterOptions,
  buildEligibleCommercialCatalog,
  findActiveMatchForPackage,
  getPackageCategories,
  getResolvedPackageFeatureLines,
  getUserActiveCommercialSnapshot,
  matchesAlertSubOption,
  matchesDurationFilter
} from '../../utils/subscriptionModalFilters';
import { AutoRenewDropdownPanel, AutoRenewTriggerButton } from './AutoRenewDropdownPanel';
import { ServiceAvailabilityNotice, ServiceAvailabilityNoticeGroup } from '../common/ServiceAvailabilityNotice';

interface AlertsAndSubscriptionsViewProps {
  currentUser?: UserAccount | null;
  pricingData?: any;
  renewalPackages?: any[];
  renewalPackageId?: string;
  onChangeRenewalPackageId?: (packageId: string) => void;
  isPlanExpired?: boolean;
  channelAvailability?: { email?: boolean; whatsapp?: boolean; sms?: boolean };
  onUpdateProfile?: (data: Partial<UserAccount>) => Promise<any> | boolean | void;
  onOpenDepositModal?: (suggestedAmount?: number) => void;
  onOpenSubscriptionModal: (options?: {
    category?: SubscriptionModalCategory;
    featureId?: string;
    packageId?: string;
  }) => void;
  onBack: () => void;
  onOpenUserDashboardMenu?: () => void;
}

export const AlertsAndSubscriptionsView: React.FC<AlertsAndSubscriptionsViewProps> = ({
  currentUser,
  pricingData: initialPricingData,
  renewalPackages,
  renewalPackageId,
  onChangeRenewalPackageId,
  isPlanExpired = false,
  channelAvailability,
  onUpdateProfile,
  onOpenDepositModal,
  onOpenSubscriptionModal,
  onBack,
  onOpenUserDashboardMenu
}) => {
  const [pricingData, setPricingData] = useState<any>(initialPricingData || null);
  const [liveChannelAvailability, setLiveChannelAvailability] = useState<
    { email?: boolean; whatsapp?: boolean; sms?: boolean } | undefined
  >(channelAvailability);
  const [loading, setLoading] = useState<boolean>(!initialPricingData);
  const [alertSubOption, setAlertSubOption] = useState<AlertSubOption>('all');
  const [durationFilter, setDurationFilter] = useState<string>('all');
  const [togglingChannel, setTogglingChannel] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [autoRenewOpen, setAutoRenewOpen] = useState<boolean>(false);

  useEffect(() => {
    if (channelAvailability) {
      setLiveChannelAvailability(channelAvailability);
    }
  }, [channelAvailability]);

  useEffect(() => {
    if (initialPricingData) {
      setPricingData(initialPricingData);
      setLoading(false);
    }
    let mounted = true;
    if (!initialPricingData) {
      setLoading(true);
    }
    Promise.all([
      api.pricing.get().catch(() => null),
      api.settings.getCommunication().catch(() => null)
    ])
      .then(([pricingRes, commRes]: [any, any]) => {
        if (!mounted) return;
        if (pricingRes?.success && pricingRes.pricing) {
          setPricingData(pricingRes.pricing);
        }
        if (commRes?.success && commRes.channelAvailability) {
          setLiveChannelAvailability({
            email: commRes.channelAvailability.email === true,
            whatsapp: commRes.channelAvailability.whatsapp === true,
            sms: commRes.channelAvailability.sms === true
          });
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [initialPricingData]);

  // Show channels & packages enabled by Admin (Master switch ON, Catalog feature enabled, or enabled package created)
  // while hiding any channel that Admin has not enabled and has no packages for.
  const catalogResult = useMemo(
    () => buildEligibleCommercialCatalog(pricingData, liveChannelAvailability),
    [pricingData, liveChannelAvailability]
  );

  const enabledAlertChannels = catalogResult.enabledAlertChannels;
  const enabledAlertFeatureIds = useMemo(
    () => enabledAlertChannels.map((ch) => ch.featureId),
    [enabledAlertChannels]
  );

  useEffect(() => {
    if (
      alertSubOption !== 'all' &&
      !enabledAlertChannels.some((ch) => ch.id === alertSubOption)
    ) {
      setAlertSubOption('all');
    }
  }, [alertSubOption, enabledAlertChannels]);

  const activeSnapshot = useMemo(
    () => getUserActiveCommercialSnapshot(currentUser || null, pricingData),
    [currentUser, pricingData]
  );

  // Show only alert packages belonging to at least one currently Admin-enabled channel
  const allAlertPackages = useMemo(() => {
    if (enabledAlertChannels.length === 0) return [];
    return catalogResult.eligiblePackages
      .filter(
        (pkg) =>
          getPackageCategories(pkg).has('alerts_early_access') &&
          enabledAlertChannels.some((ch) => matchesAlertSubOption(pkg, ch.id))
      )
      .sort((a, b) => Number(a.pricePkr || 0) - Number(b.pricePkr || 0));
  }, [catalogResult.eligiblePackages, enabledAlertChannels]);

  const packagesBeforeDuration = useMemo(
    () => allAlertPackages.filter((pkg) => matchesAlertSubOption(pkg, alertSubOption)),
    [allAlertPackages, alertSubOption]
  );

  const durationOptions = useMemo(
    () => buildDurationFilterOptions(packagesBeforeDuration),
    [packagesBeforeDuration]
  );

  useEffect(() => {
    if (durationFilter !== 'all' && !durationOptions.some((o) => o.key === durationFilter)) {
      setDurationFilter('all');
    }
  }, [durationFilter, durationOptions]);

  const visiblePackages = useMemo(
    () => packagesBeforeDuration.filter((pkg) => matchesDurationFilter(pkg, durationFilter)),
    [packagesBeforeDuration, durationFilter]
  );

  const handleToggleAlertPreference = async (
    field: 'whatsappAlertsEnabled' | 'emailAlertsEnabled' | 'smsAlertsEnabled',
    label: string,
    nextValue: boolean
  ) => {
    if (!currentUser || !onUpdateProfile) return;
    setTogglingChannel(field);
    setNotice(null);
    try {
      const ok = await onUpdateProfile({ [field]: nextValue });
      if (ok !== false) {
        setNotice({
          type: 'success',
          text: `${label} alerts ${nextValue ? 'turned ON' : 'paused'}.`
        });
      } else {
        setNotice({
          type: 'error',
          text: `Could not update ${label} alert setting.`
        });
      }
    } catch {
      setNotice({
        type: 'error',
        text: `Failed to update ${label} alert setting.`
      });
    } finally {
      setTogglingChannel(null);
    }
  };

  const getChannelIcon = (id: string) => {
    if (id === 'whatsapp') return MessageSquare;
    if (id === 'email') return Mail;
    return Smartphone;
  };

  const walletBalancePkr = activeSnapshot.walletBalancePkr;
  const enabledChannelLabelsText = useMemo(() => {
    if (enabledAlertChannels.length === 0) return '';
    return enabledAlertChannels.map((c) => c.label).join(', ');
  }, [enabledAlertChannels]);

  return (
    <section
      aria-label="Subscription and SMS Alerts"
      className="bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-5 text-white space-y-3.5 shadow-xl"
    >
      <div className="space-y-2">
        <ServiceAvailabilityNotice serviceId="whatsapp_alerts" config={pricingData?.availabilityNotices} location="featurePage" compact />
        <ServiceAvailabilityNotice serviceId="email_alerts" config={pricingData?.availabilityNotices} location="featurePage" compact />
        <ServiceAvailabilityNotice serviceId="sms_alerts" config={pricingData?.availabilityNotices} location="featurePage" compact />
        <ServiceAvailabilityNotice serviceId="whatsapp_alerts" config={pricingData?.availabilityNotices} location="subscriptionAlerts" compact />
        <ServiceAvailabilityNotice serviceId="email_alerts" config={pricingData?.availabilityNotices} location="subscriptionAlerts" compact />
        <ServiceAvailabilityNotice serviceId="sms_alerts" config={pricingData?.availabilityNotices} location="subscriptionAlerts" compact />
        <ServiceAvailabilityNotice serviceId="advertisements" config={pricingData?.availabilityNotices} location="subscriptionAlerts" compact />
        <ServiceAvailabilityNotice serviceId="job_posting" config={pricingData?.availabilityNotices} location="subscriptionAlerts" compact />
        <ServiceAvailabilityNotice serviceId="cv_builder" config={pricingData?.availabilityNotices} location="subscriptionAlerts" compact />
        <ServiceAvailabilityNotice serviceId="premium_membership" config={pricingData?.availabilityNotices} location="subscriptionAlerts" compact />
        <ServiceAvailabilityNotice serviceId="early_access" config={pricingData?.availabilityNotices} location="subscriptionAlerts" compact />
        <ServiceAvailabilityNoticeGroup serviceIds={['ad_placement_top-header', 'ad_placement_top-header-mini-bar', 'ad_placement_feed-inline', 'ad_placement_popup-modal', 'ad_placement_toast-float', 'ad_placement_sidebar', 'ad_placement_sms-broadcast', 'ad_placement_promo-discount-banner', 'ad_placement_dynamic-announcement-card']} config={pricingData?.availabilityNotices} location="subscriptionAlerts" compact />
      </div>
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-800 pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400 shrink-0" />
            <h2 className="text-sm sm:text-base font-black text-white truncate">
              Subscription &amp; SMS Alerts
            </h2>
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
            {enabledChannelLabelsText
              ? `Manage admin-enabled ${enabledChannelLabelsText} alerts, subscriptions & auto-renewal.`
              : 'Alert channels are controlled by administration settings.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {currentUser?.id && (
            <AutoRenewTriggerButton
              currentUser={currentUser}
              isOpen={autoRenewOpen}
              onToggle={() => setAutoRenewOpen((prev) => !prev)}
            />
          )}
          <button
            type="button"
            onClick={() => onOpenSubscriptionModal({ category: 'all_enabled' })}
            className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>All Plans</span>
          </button>
          {onOpenUserDashboardMenu && (
            <button
              type="button"
              onClick={onOpenUserDashboardMenu}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              <span>Dashboard</span>
            </button>
          )}
          <button
            type="button"
            onClick={onBack}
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
          filterFeatureIds={enabledAlertFeatureIds}
          modalCategory="alerts_early_access"
          onUpdateProfile={onUpdateProfile}
          onOpenDepositModal={onOpenDepositModal}
          onOpenSubscriptionModal={onOpenSubscriptionModal}
          onClose={() => setAutoRenewOpen(false)}
        />
      )}

      {/* Logged-in User Admin-Enabled Channel Status & Toggle Cards */}
      {currentUser?.id && enabledAlertChannels.length > 0 && (
        <div className="space-y-2">
          <div
            className={`grid gap-2 ${
              enabledAlertChannels.length === 1
                ? 'grid-cols-1'
                : enabledAlertChannels.length === 2
                  ? 'grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-1 sm:grid-cols-3'
            }`}
          >
            {enabledAlertChannels.map((ch) => {
              const Icon = getChannelIcon(ch.id);
              const activeItem = activeSnapshot.activeItems.find(
                (i) => i.featureId === ch.featureId
              );
              const toggleField: 'whatsappAlertsEnabled' | 'emailAlertsEnabled' | 'smsAlertsEnabled' =
                ch.id === 'whatsapp'
                  ? 'whatsappAlertsEnabled'
                  : ch.id === 'email'
                    ? 'emailAlertsEnabled'
                    : 'smsAlertsEnabled';
              const isToggleOn = currentUser[toggleField] === true;

              return (
                <div
                  key={ch.id}
                  className={`p-2.5 rounded-xl border flex flex-col justify-between gap-2 ${
                    activeItem
                      ? 'bg-emerald-500/[0.06] border-emerald-500/35'
                      : 'bg-slate-950/85 border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          activeItem ? 'text-emerald-400' : 'text-slate-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{ch.label} Alerts</div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {activeItem
                            ? activeItem.daysRemaining !== null
                              ? `Active · ${activeItem.daysRemaining}d left`
                              : 'Active'
                            : ch.pricePkr > 0
                              ? `From PKR ${ch.pricePkr.toLocaleString()} / ${ch.durationDays}d`
                              : 'Available to activate'}
                        </div>
                      </div>
                    </div>

                    {activeItem && onUpdateProfile ? (
                      <label className="inline-flex items-center gap-1.5 text-[10px] font-bold text-slate-300 cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          aria-label={`Toggle ${ch.label} alerts`}
                          disabled={togglingChannel === toggleField}
                          checked={isToggleOn}
                          onChange={(e) =>
                            handleToggleAlertPreference(toggleField, ch.label, e.target.checked)
                          }
                          className="accent-emerald-500 w-4 h-4 rounded cursor-pointer"
                        />
                        <span>{isToggleOn ? 'ON' : 'Paused'}</span>
                      </label>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setAlertSubOption(ch.id);
                          if (ch.count === 0) {
                            onOpenSubscriptionModal({
                              category: 'alerts_early_access',
                              featureId: ch.featureId
                            });
                          }
                        }}
                        className="px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[10px] font-bold text-emerald-300 cursor-pointer shrink-0"
                      >
                        Subscribe
                      </button>
                    )}
                  </div>

                  {activeItem && (
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-400 font-mono tabular-nums pt-1 border-t border-emerald-500/15">
                      <span>End: {activeItem.expiresAtText || 'Ongoing'}</span>
                      {activeItem.quotaText && (
                        <span className="text-sky-300 font-sans font-semibold">{activeItem.quotaText}</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {notice && (
            <div
              role="status"
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold ${
                notice.type === 'success'
                  ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border border-rose-500/30 text-rose-300'
              }`}
            >
              {notice.text}
            </div>
          )}
        </div>
      )}

      {/* Dynamic Channel Sub-Tabs (Strictly Admin-Enabled Channels Only) */}
      {enabledAlertChannels.length > 1 && (
        <div
          className={`grid gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800 ${
            enabledAlertChannels.length === 2 ? 'grid-cols-3' : 'grid-cols-4'
          }`}
        >
          <button
            type="button"
            onClick={() => setAlertSubOption('all')}
            className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer truncate tabular-nums ${
              alertSubOption === 'all'
                ? 'bg-emerald-500 text-slate-950 font-bold'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            All ({allAlertPackages.length})
          </button>
          {enabledAlertChannels.map((ch) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => setAlertSubOption(ch.id)}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer truncate tabular-nums ${
                alertSubOption === ch.id
                  ? 'bg-emerald-500 text-slate-950 font-bold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {ch.label} ({ch.count})
            </button>
          ))}
        </div>
      )}

      {/* Duration Filter */}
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

      {/* Alert Plans Grid */}
      {loading ? (
        <div className="py-8 text-center bg-slate-950/70 border border-slate-800 rounded-xl space-y-2">
          <RefreshCw className="w-5 h-5 animate-spin text-emerald-400 mx-auto" />
          <p className="text-xs text-slate-400">Loading enabled alert packages...</p>
        </div>
      ) : enabledAlertChannels.length === 0 ? (
        <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 text-center space-y-2">
          <p className="text-xs text-slate-300">No alert channels are enabled by admin right now.</p>
          <button
            type="button"
            onClick={() => onOpenSubscriptionModal({ category: 'all_enabled' })}
            className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer"
          >
            Browse All Plans
          </button>
        </div>
      ) : visiblePackages.length === 0 ? (
        <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <span className="text-xs text-slate-300">
            No standalone alert package found for {enabledChannelLabelsText}. View All Plans for bundles.
          </span>
          <button
            type="button"
            onClick={() => onOpenSubscriptionModal({ category: 'all_enabled' })}
            className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer shrink-0"
          >
            Open All Plans
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {visiblePackages.map((pkg) => {
            const price = Math.max(0, Math.round(Number(pkg.pricePkr || 0) || 0));
            const days = Math.max(1, Math.round(Number(pkg.durationDays || 30) || 30));
            const activeMatch = findActiveMatchForPackage(pkg, activeSnapshot);
            const featureLines = getResolvedPackageFeatureLines(pkg, pricingData);
            const hasSaving = Number(pkg.undiscountedPricePkr || 0) > price;
            const coversWithWallet = Boolean(currentUser?.id && price > 0 && walletBalancePkr >= price);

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
                      <h3 className="text-xs font-bold text-white truncate">{pkg.name}</h3>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {pkg.badge ? (
                          <span className="text-amber-300 font-semibold">{pkg.badge}</span>
                        ) : pkg.isIndividualFeature ? (
                          <span className="text-sky-300">Single Channel</span>
                        ) : (
                          <span className="text-emerald-300">Alert Subscription</span>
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
                      category: 'alerts_early_access',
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
                        ? 'Activate Instantly'
                        : 'Activate Plan'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
