import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Zap,
  Lock,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Upload,
  AlertCircle,
  Building,
  Smartphone,
  RefreshCw,
  Wallet,
  Copy,
  Check,
  Megaphone,
  Briefcase,
  Bell,
  FileText,
  Layers,
  Crown,
  Calendar
} from 'lucide-react';
import { Subscriber, UserAccount } from '../types/job';
import { PublicPaymentMethodConfig, PublicPaymentSettings } from '../types/adminPayment';
import {
  AdPlacement,
  DEFAULT_AD_PRICING_CONFIG,
  calculateCampaignCost,
  getAllowedDurationPresetsForPlacement,
  getPlacementDisplayName
} from '../types/ad';
import { api } from '../services/api';
import { WalletDepositModal, AttachedDepositPlan } from './ads/WalletDepositModal';
import { computeAuthoritativeJobTierPricePkr } from '../utils/commercialCatalog';
import { readAndCompressReceiptImage } from '../utils/imageCompression';
import { ServiceAvailabilityNotice } from './common/ServiceAvailabilityNotice';
import {
  computeCycleSelectionEstimate,
  computeWalletAutoRenewCoverage,
  getPurchasedRenewablePackages
} from '../utils/membershipHub';
import {
  AD_PLACEMENT_GROUP_MAP,
  JOB_TIER_MAP,
  AdSubOption,
  AlertSubOption,
  AllEnabledSubFilter,
  CommercialCategoryId,
  JobPriorityTierId,
  JobTierFilterOption,
  MembershipSubOption,
  ModalHubFilterTab,
  buildDurationFilterOptions,
  computeAdPlacementOptionCounts,
  computeMegaPackagesSummary,
  deduplicateCommercialPackages,
  filterAdminEligiblePackages,
  findEligiblePackageForCheckout,
  findActiveMatchForPackage,
  getEnabledAlertChannels,
  getEnabledMembershipOptions,
  getEnabledPaidCvTools,
  getPackageCategories,
  getPlacementShortLabel,
  getResolvedPackageFeatureLines,
  getUserActiveCommercialSnapshot,
  isCatalogPackageEligibleByPricing,
  matchesAdSubOption,
  matchesAlertSubOption,
  matchesAllEnabledSubFilter,
  matchesDurationFilter,
  matchesJobTierPackage,
  matchesMembershipSubOption,
  packageIncludesPlacement,
  resolveInitialModalTarget,
  resolveModalChannelAvailability,
  resolveCommercialPackagePrice,
  resolveRequestedFeatureId,
  resolveRequestedJobPriorityTier
} from '../utils/subscriptionModalFilters';

interface SubscriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubscribeSuccess: (subscriberData: Subscriber) => void;
  initialSelectedJobTitle?: string;
  initialCategory?: CommercialCategoryId;
  initialFeatureId?: string;
  initialPlacement?: string;
  initialPackageId?: string;
  initialDurationPresetId?: string;
  initialOpenCheckout?: boolean;
  currentUser?: UserAccount | null;
  whatsappEnabledGlobal?: boolean;
  channelAvailability?: { email: boolean; whatsapp: boolean; sms?: boolean };
  onDepositWallet?: (depositData: {
    amount: number;
    paymentMethod: string;
    transactionId?: string;
    proofScreenshotUrl?: string;
    senderName?: string;
    senderPhoneOrAccount?: string;
    depositBankOrWalletName?: string;
    proofNote?: string;
    requestedPlanId?: string;
  }) => Promise<{ success: boolean; transaction?: any; message?: string } | boolean | void> | void;
  onWalletPurchaseSuccess?: () => Promise<void> | void;
  onNavigateToCampaigns?: (placement?: string, durationPresetId?: string) => void;
  onRequestLoginForPackage?: (
    packageId: string,
    category: CommercialCategoryId,
    placement?: string,
    durationPresetId?: string,
    priorityTier?: JobPriorityTierId
  ) => void;
  onNavigateToPostJob?: (priorityTier?: JobPriorityTierId) => void;
  onNavigateToCv?: () => void;
}

type ModalStage = 'categories' | 'plans' | 'checkout' | 'deposit' | 'activated';



export const SubscriptionModal: React.FC<SubscriptionModalProps> = ({
  isOpen,
  onClose,
  onSubscribeSuccess,
  initialSelectedJobTitle,
  initialCategory,
  initialFeatureId,
  initialPlacement,
  initialPackageId,
  initialDurationPresetId,
  initialOpenCheckout,
  currentUser,
  whatsappEnabledGlobal = false,
  channelAvailability,
  onDepositWallet,
  onWalletPurchaseSuccess,
  onNavigateToCampaigns,
  onRequestLoginForPackage,
  onNavigateToPostJob,
  onNavigateToCv
}) => {
  const initialTarget = resolveInitialModalTarget({
    initialCategory,
    initialFeatureId,
    initialPlacement
  });
  const opensMainCategoriesHub =
    !initialOpenCheckout &&
    !initialFeatureId &&
    !initialPlacement &&
    (!initialCategory || initialCategory === 'all_enabled');
  const [stage, setStage] = useState<ModalStage>(
    initialOpenCheckout ? 'checkout' : opensMainCategoriesHub ? 'categories' : 'plans'
  );
  const [hubFilterTab, setHubFilterTab] = useState<ModalHubFilterTab>('all');
  const [selectedCategory, setSelectedCategory] = useState<CommercialCategoryId>(initialTarget.category);
  const [adSubOption, setAdSubOption] = useState<AdSubOption>(initialTarget.adSubOption);
  const [alertSubOption, setAlertSubOption] = useState<AlertSubOption>(initialTarget.alertSubOption);
  const [membershipSubOption, setMembershipSubOption] = useState<MembershipSubOption>(initialTarget.membershipSubOption);
  const [jobTierFilter, setJobTierFilter] = useState<JobTierFilterOption>(
    () => resolveRequestedJobPriorityTier(initialFeatureId) || 'all'
  );
  const [allSubFilter, setAllSubFilter] = useState<AllEnabledSubFilter>('all');
  const [durationFilter, setDurationFilter] = useState<string>('all');
  const [confirmWalletPay, setConfirmWalletPay] = useState(false);
  const [selectedPlacementId, setSelectedPlacementId] = useState<string | undefined>(initialPlacement);
  const [selectedCampaignDurationPresetId, setSelectedCampaignDurationPresetId] = useState<string | undefined>(initialDurationPresetId);
  const [pendingPostCheckoutAction, setPendingPostCheckoutAction] = useState<{
    type: 'campaign' | 'job_posting';
    placement?: string;
    durationPresetId?: string;
    priorityTier?: JobPriorityTierId;
  } | null>(null);
  const [selectedJobTierId, setSelectedJobTierId] = useState<JobPriorityTierId>(
    () => resolveRequestedJobPriorityTier(initialFeatureId) || 'standard'
  );
  const [walletActivationSummary, setWalletActivationSummary] = useState<{
    planName: string;
    amountPaid: number;
    remainingBalance: number;
  } | null>(null);

  const [name, setName] = useState(currentUser?.name || '');
  const [phone, setPhone] = useState(currentUser?.phone || '');
  const [email, setEmail] = useState(currentUser?.email || '');
  const [senderName, setSenderName] = useState('');
  const [senderPhone, setSenderPhone] = useState('');
  const [trxId, setTrxId] = useState('');
  const [proofScreenshotUrl, setProofScreenshotUrl] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isWalletPurchasing, setIsWalletPurchasing] = useState(false);
  const [submittedTx, setSubmittedTx] = useState<any | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [syncError, setSyncError] = useState('');
  const [isRetryingSync, setIsRetryingSync] = useState(false);
  const [copiedGuestField, setCopiedGuestField] = useState<'account' | 'iban' | null>(null);

  const [pricingData, setPricingData] = useState<any | null>(null);
  const [packages, setPackages] = useState<any[]>([]);
  const [selectedPackageId, setSelectedPackageId] = useState<string>('');
  const [isLoadingPackages, setIsLoadingPackages] = useState(true);

  const [paymentSettings, setPaymentSettings] = useState<PublicPaymentSettings | null>(null);
  const [isSettingsConfigured, setIsSettingsConfigured] = useState<boolean>(false);
  const [isLoadingSettings, setIsLoadingSettings] = useState<boolean>(true);
  const [selectedMethodKey, setSelectedMethodKey] = useState<string>('');
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, string>>({});
  const [modalCustoms, setModalCustoms] = useState<Record<string, string>>({});
  const [activeViewMode, setActiveViewMode] = useState<'explore' | 'active'>('explore');
  const [autoRenewPackageId, setAutoRenewPackageId] = useState<string>(currentUser?.autoRenewPackageId || '');
  const [autoRenewCycles, setAutoRenewCycles] = useState<number | null>(() => {
    const stored = currentUser?.autoRenewCyclesRemaining ?? currentUser?.autoRenewMaxCycles;
    return typeof stored === 'number' && Number.isFinite(stored) && stored > 0 ? stored : 1;
  });
  const [autoRenewSaving, setAutoRenewSaving] = useState(false);
  const [autoRenewFeedback, setAutoRenewFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [expandedActiveCardIds, setExpandedActiveCardIds] = useState<string[]>([]);

  const toggleExpandedActiveCard = (cardId: string) => {
    setExpandedActiveCardIds((prev) =>
      prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId]
    );
  };

  useEffect(() => {
    if (!isOpen) return;
    const target = resolveInitialModalTarget({
      initialCategory,
      initialFeatureId,
      initialPlacement
    });
    const shouldOpenHub =
      !initialOpenCheckout &&
      !initialFeatureId &&
      !initialPlacement &&
      (!initialCategory || initialCategory === 'all_enabled');
    setStage(initialOpenCheckout ? 'checkout' : shouldOpenHub ? 'categories' : 'plans');
    setActiveViewMode('explore');
    setAutoRenewFeedback(null);
    if (currentUser?.autoRenewPackageId) {
      setAutoRenewPackageId(currentUser.autoRenewPackageId);
    }
    const storedCycles = currentUser?.autoRenewCyclesRemaining ?? currentUser?.autoRenewMaxCycles;
    setAutoRenewCycles(
      typeof storedCycles === 'number' && Number.isFinite(storedCycles) && storedCycles > 0 ? storedCycles : 1
    );
    setHubFilterTab('all');
    setSelectedCategory(target.category);
    setAdSubOption(target.adSubOption);
    setAlertSubOption(target.alertSubOption);
    setMembershipSubOption(target.membershipSubOption);
    setAllSubFilter('all');
    setDurationFilter('all');
    setConfirmWalletPay(false);
    setSelectedPlacementId(initialPlacement);
    if (initialDurationPresetId) {
      setSelectedCampaignDurationPresetId(initialDurationPresetId);
    }
    const resolvedTier = resolveRequestedJobPriorityTier(initialFeatureId);
    setJobTierFilter(resolvedTier || 'all');
    if (resolvedTier) {
      setSelectedJobTierId(resolvedTier);
    }
    if (initialOpenCheckout && initialPlacement) {
      setPendingPostCheckoutAction({
        type: 'campaign',
        placement: initialPlacement,
        durationPresetId: initialDurationPresetId
      });
    } else if (initialOpenCheckout && resolvedTier) {
      setPendingPostCheckoutAction({
        type: 'job_posting',
        priorityTier: resolvedTier
      });
    } else {
      setPendingPostCheckoutAction(null);
    }
    setWalletActivationSummary(null);
    setSubmittedTx(null);
    setErrorMessage('');
    setSyncError('');
    setName(currentUser?.name || '');
    setPhone(currentUser?.phone || '');
    setEmail(currentUser?.email || '');
    setSenderName('');
    setSenderPhone('');
    setTrxId('');
    setProofScreenshotUrl('');
    setProofNote('');
    setCustomFieldValues({});

    setIsLoadingPackages(true);
    setPricingData(null);
    // Clear any prior selection before loading the authoritative, admin-eligible package list.
    setSelectedPackageId('');
    api.pricing
      .get()
      .then((res) => {
        if (res && res.success && res.pricing) {
          setPricingData(res.pricing);
          const reminders = res.pricing.subscriptionReminderSettings || {};
          const enabledPkgs = (Array.isArray(res.pricing.subscriptionPackages) ? res.pricing.subscriptionPackages : [])
            .filter((p: any) => isCatalogPackageEligibleByPricing(p, res.pricing))
            .map((p: any) => ({
              ...p,
              pricePkr: resolveCommercialPackagePrice(p)
            }))
            .sort((a: any, b: any) => Number(a.pricePkr || 0) - Number(b.pricePkr || 0));

          const individualFeatures = (
            Array.isArray(res.pricing.subscriptionFeatureCatalog) ? res.pricing.subscriptionFeatureCatalog : []
          )
            .filter((feature: any) => feature?.enabled === true)
            .map((feature: any) => {
              const quotaDesc =
                feature.id === 'whatsapp_alerts' || feature.id === 'email_alerts' || feature.id === 'sms_alerts'
                  ? feature.unlimitedMessages === true
                    ? 'Unlimited alerts/mo'
                    : Number(feature.monthlyMessageQuota) > 0
                    ? `${Math.round(Number(feature.monthlyMessageQuota))} alerts/mo quota`
                    : null
                  : null;
              const channelPrefix =
                feature.id === 'whatsapp_alerts'
                  ? 'whatsapp'
                  : feature.id === 'email_alerts'
                  ? 'email'
                  : feature.id === 'sms_alerts'
                  ? 'sms'
                  : null;
              const reminderEnabled = channelPrefix ? reminders[`${channelPrefix}Enabled`] === true : false;
              const reminderDays = channelPrefix
                ? Math.max(1, Math.round(Number(reminders[`${channelPrefix}DaysBefore`] ?? reminders.daysBefore ?? 3) || 3))
                : null;

              return {
                id: `feature:${feature.id}`,
                name: feature.label,
                description: feature.description ? String(feature.description).trim() : undefined,
                pricePkr: Math.max(0, Math.round(Number(feature.pricePkr || 0))),
                durationDays: Math.max(1, Math.round(Number(feature.durationDays || 30))),
                unlimitedMessages: feature.unlimitedMessages === true,
                monthlyMessageQuota:
                  Number.isFinite(Number(feature.monthlyMessageQuota)) && Number(feature.monthlyMessageQuota) > 0
                    ? Math.round(Number(feature.monthlyMessageQuota))
                    : undefined,
                featureIds: [feature.id],
                featureLabels: [
                  quotaDesc ? `${feature.label} (${quotaDesc})` : feature.label,
                  ...(reminderEnabled && reminderDays ? [`Expiry reminder ${reminderDays}d before`] : []),
                  ...(feature.id === 'campaign_credits'
                    ? (feature.campaignCredits || []).map(
                        (credit: any) =>
                          `${credit.placement} · ${credit.durationHours}h × ${credit.quantity}${
                            credit.placement === 'sms-broadcast' ? ` · ${credit.smsRecipientsCount} recipients` : ''
                          }`
                      )
                    : [])
                ],
                features: [],
                campaignCredits: Array.isArray(feature.campaignCredits) ? feature.campaignCredits : undefined,
                isIndividualFeature: true,
                enabled: true
              };
            })
            .filter((feature: any) => Number.isSafeInteger(feature.pricePkr) && feature.pricePkr > 0)
            .sort((a: any, b: any) => Number(a.pricePkr || 0) - Number(b.pricePkr || 0));

          const applyCentralPackageDiscount = (pkg: any) => {
            const featureIds = Array.isArray(pkg.featureIds) ? pkg.featureIds : [];
            const discountService = featureIds.length === 1 && featureIds[0] === 'early_access' ? 'earlyAccess' : 'subscriptions';
            const discountConfig = res.pricing.paidServiceDiscounts;
            const serviceConfig = discountConfig?.services?.[discountService];
            const originalPrice = pkg.pricingMode === 'catalog'
              ? Math.max(0, Number(pkg.undiscountedPricePkr ?? pkg.pricePkr) || 0)
              : resolveCommercialPackagePrice(pkg);
            const legacyFinalPrice = Math.max(0, Math.min(originalPrice, resolveCommercialPackagePrice(pkg)));
            const legacyDiscount = originalPrice - legacyFinalPrice;
            const percent = discountConfig?.enabled === true && serviceConfig?.enabled === true
              ? Math.min(99, Math.max(0, Number(serviceConfig.percent) || 0))
              : 0;
            const centralDiscount = Math.round(originalPrice * percent / 100);
            const adminDiscountApplied = centralDiscount > legacyDiscount;
            const discountAmount = Math.min(originalPrice, Math.max(legacyDiscount, centralDiscount));
            return {
              ...pkg,
              pricePkr: Math.max(0, originalPrice - discountAmount),
              undiscountedPricePkr: originalPrice,
              adminDiscountPercent: adminDiscountApplied ? percent : 0,
              adminDiscountAmountPkr: adminDiscountApplied ? centralDiscount : 0
            };
          };
          const availablePackages = deduplicateCommercialPackages([...enabledPkgs, ...individualFeatures]).map(applyCentralPackageDiscount);
          setPackages(availablePackages);
          const resolvedAvailability = resolveModalChannelAvailability(res.pricing, channelAvailability);
          const targetPool = filterAdminEligiblePackages(availablePackages, res.pricing, resolvedAvailability);
          let targetPkg: any = null;

          if (initialPackageId) {
            targetPkg = targetPool.find((p: any) => String(p.id) === String(initialPackageId)) || null;
          }
          if (!targetPkg && initialFeatureId) {
            const targetFeatureId = resolveRequestedFeatureId(initialFeatureId);
            targetPkg = targetPool.find((p: any) => {
              const featureIds = Array.isArray(p.featureIds) ? p.featureIds.map(String) : [];
              return (
                (targetFeatureId && featureIds.includes(targetFeatureId)) ||
                featureIds.includes(initialFeatureId) ||
                (targetFeatureId === 'premium_job_posting' && featureIds.includes('candidate_premium_membership'))
              );
            }) || null;
          }
          if (!targetPkg && initialCategory) {
            targetPkg = targetPool.find((p: any) => getPackageCategories(p).has(target.category)) || null;
          }
          // Only use a default package when the user did not request a specific package,
          // feature, or category. Never silently select a disabled/ineligible fallback.
          if (!targetPkg && !initialPackageId && !initialFeatureId && !initialCategory) {
            targetPkg = targetPool[0] || null;
          }
          setSelectedPackageId(targetPkg ? String(targetPkg.id) : '');
        }
      })
      .finally(() => {
        setIsLoadingPackages(false);
      });

    api.applySettings
      .get()
      .then((res) => {
        if (res && res.success && res.settings && res.settings.modalSettings?.subscription) {
          setModalCustoms(res.settings.modalSettings.subscription);
        }
      })
      .catch(() => {});
  }, [isOpen, currentUser?.id, currentUser?.name, currentUser?.email, currentUser?.phone, initialPlacement, initialCategory, initialFeatureId, initialPackageId, initialOpenCheckout]);

  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;
    setIsLoadingSettings(true);

    api.paymentSettings
      .get()
      .then((res) => {
        if (!isMounted) return;
        if (res && res.success && res.configured && res.settings && res.settings.methods) {
          setPaymentSettings(res.settings);
          setIsSettingsConfigured(true);

          const enabledKeys = Object.entries(res.settings.methods)
            .filter(([_, m]: [string, any]) => m && m.enabled && m.accountNumber)
            .map(([k]) => k);

          if (res.settings.defaultMethod && enabledKeys.includes(res.settings.defaultMethod)) {
            setSelectedMethodKey(res.settings.defaultMethod);
          } else if (enabledKeys.length > 0) {
            setSelectedMethodKey(enabledKeys[0]);
          }
        } else {
          setPaymentSettings(null);
          setIsSettingsConfigured(false);
        }
      })
      .catch(() => {
        if (isMounted) {
          setPaymentSettings(null);
          setIsSettingsConfigured(false);
        }
      })
      .finally(() => {
        if (isMounted) setIsLoadingSettings(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  const modalChannelAvailability = useMemo(
    () => resolveModalChannelAvailability(pricingData, channelAvailability),
    [pricingData, channelAvailability]
  );

  const eligiblePackages = useMemo(
    () => filterAdminEligiblePackages(packages, pricingData, modalChannelAvailability),
    [packages, pricingData, modalChannelAvailability]
  );

  const activeSnapshot = useMemo(
    () => getUserActiveCommercialSnapshot(currentUser, pricingData),
    [currentUser, pricingData]
  );

  const packagesWithCategories = useMemo(
    () =>
      eligiblePackages.map((pkg) => ({
        pkg,
        categories: getPackageCategories(pkg)
      })),
    [eligiblePackages]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<CommercialCategoryId, number> = {
      ads_campaigns: 0,
      job_posting: 0,
      alerts_early_access: 0,
      membership_plans: 0,
      cv_career: 0,
      mega_packages: 0,
      all_enabled: 0
    };
    for (const item of packagesWithCategories) {
      item.categories.forEach((cat) => {
        counts[cat] += 1;
      });
    }
    return counts;
  }, [packagesWithCategories]);

  const enabledAlertChannels = useMemo(
    () => getEnabledAlertChannels(pricingData, eligiblePackages, modalChannelAvailability),
    [pricingData, eligiblePackages, modalChannelAvailability]
  );

  const enabledMembershipOptions = useMemo(
    () => getEnabledMembershipOptions(pricingData, eligiblePackages),
    [pricingData, eligiblePackages]
  );

  const megaPackagesSummary = useMemo(
    () => computeMegaPackagesSummary(eligiblePackages),
    [eligiblePackages]
  );

  useEffect(() => {
    if (alertSubOption !== 'all' && !enabledAlertChannels.some((ch) => ch.id === alertSubOption)) {
      setAlertSubOption('all');
    }
  }, [alertSubOption, enabledAlertChannels]);

  const enabledAdPlacements = useMemo(() => {
    // Show only placements and duration packages explicitly enabled in admin settings.
    const savedOptions = pricingData?.campaignCustomizationConfig?.placementOptions;
    const baseOptions = Array.isArray(savedOptions) ? savedOptions : [];
    const durationPresets = Array.isArray(pricingData?.campaignCustomizationConfig?.durationPresets)
      ? pricingData.campaignCustomizationConfig.durationPresets
      : [];
    const adPricing = pricingData?.adPricingConfig || DEFAULT_AD_PRICING_CONFIG;

    return baseOptions
      .filter((opt: any) => opt && opt.isEnabled === true)
      .map((opt: any) => {
        const allowedPresets = getAllowedDurationPresetsForPlacement(durationPresets, opt);
        const defaultTargetPages =
          Array.isArray(opt.allowedPageIds) && opt.allowedPageIds.length > 0
            ? opt.allowedPageIds
            : ['jobs'];

        const durationOptions = allowedPresets.map((preset: any) => {
          const calc = calculateCampaignCost(
            adPricing,
            preset.unit,
            Number(preset.value || 1),
            opt.id as AdPlacement,
            defaultTargetPages,
            0,
            {
              campaignConfig: pricingData?.campaignCustomizationConfig,
              durationPresetId: preset.id
            }
          );
          const adDiscountSettings = pricingData?.paidServiceDiscounts;
          const adDiscountService = adDiscountSettings?.services?.advertisement;
          const adDiscountRate = adDiscountSettings?.enabled === true && adDiscountService?.enabled === true && !calc.isFreeOverride
            ? Math.min(99, Math.max(0, Number(adDiscountService.percent) || 0))
            : 0;
          const adDiscountAmount = Math.min(Math.max(0, Number(calc.totalCostPkr || 0) - 1), Math.round(Number(calc.totalCostPkr || 0) * adDiscountRate / 100));

          return {
            id: String(preset.id),
            label: String(preset.label || preset.id),
            subLabel: String(preset.subLabel || ''),
            badge: String(preset.badge || ''),
            unit: String(preset.unit),
            value: Number(preset.value || 1),
            pricePkr: Math.max(0, Number(calc.totalCostPkr || 0) - adDiscountAmount),
            originalPricePkr: calc.totalCostPkr,
            discountAmountPkr: adDiscountAmount,
            discountPercent: adDiscountAmount > 0 ? adDiscountRate : 0,
            isFreeOverride: Boolean(calc.isFreeOverride)
          };
        });

        return {
          id: String(opt.id),
          name: String(opt.name || getPlacementDisplayName(opt.id as AdPlacement)),
          description: String(opt.description || ''),
          badge: String(opt.badge || ''),
          group: AD_PLACEMENT_GROUP_MAP[String(opt.id)] || 'advertisements',
          durationOptions
        };
      });
  }, [pricingData]);
  const enabledJobTiers = useMemo(() => {
    const jp = pricingData?.jobPosting;
    if (!jp) return [];
    const resolveJobTierOriginalPrice = (tier: 'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle') =>
      computeAuthoritativeJobTierPricePkr({ ...jp, globalDiscount: 0 }, tier, currentUser?.email);
    const resolveJobTierPrice = (tier: 'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle') => {
      const baseFee = computeAuthoritativeJobTierPricePkr({ ...jp, globalDiscount: 0 }, tier, currentUser?.email);
      const legacyFee = computeAuthoritativeJobTierPricePkr(jp, tier, currentUser?.email);
      const legacyDiscount = Math.max(0, baseFee - legacyFee);
      const cfg = pricingData?.paidServiceDiscounts;
      const service = cfg?.services?.jobPosting;
      const percent = cfg?.enabled === true && service?.enabled === true ? Math.min(100, Math.max(0, Number(service.percent) || 0)) : 0;
      const centralDiscount = Math.round(baseFee * percent / 100);
      return Math.max(0, baseFee - Math.max(legacyDiscount, centralDiscount));
    };
    const tiers: Array<{
      id: string;
      priorityTier: 'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle';
      name: string;
      enabled: boolean;
      feePkr: number;
      originalFeePkr: number;
      days: number;
      desc: string;
      badgeText?: string;
    }> = [
      {
        id: 'standard',
        priorityTier: 'standard',
        name: 'Standard Job Post',
        enabled: jp.enableStandard !== false,
        feePkr: resolveJobTierPrice('standard'),
        originalFeePkr: resolveJobTierOriginalPrice('standard'),
        days: Number(jp.standardDurationDays || 30),
        desc: jp.standardDescription || 'Listed in main job feed'
      },
      {
        id: 'urgent',
        priorityTier: 'urgent',
        name: 'Urgent Job Post',
        enabled: jp.enableUrgent !== false,
        feePkr: resolveJobTierPrice('urgent'),
        originalFeePkr: resolveJobTierOriginalPrice('urgent'),
        days: Number(jp.urgentDurationDays || 15),
        desc: jp.urgentDescription || 'Priority urgent hiring highlight',
        badgeText: jp.urgentBadgeText
      },
      {
        id: 'featured',
        priorityTier: 'featured',
        name: 'Featured Job Post',
        enabled: jp.enableFeatured !== false,
        feePkr: resolveJobTierPrice('featured'),
        originalFeePkr: resolveJobTierOriginalPrice('featured'),
        days: Number(jp.featuredDurationDays || 30),
        desc: jp.featuredDescription || 'Highlighted Featured placement on homepage & board',
        badgeText: jp.featuredBadgeText
      },
      {
        id: 'featured_top',
        priorityTier: 'featured_top',
        name: 'Pinned Top #1 Job Post',
        enabled: jp.enableFeaturedTop !== false,
        feePkr: resolveJobTierPrice('featured_top'),
        originalFeePkr: resolveJobTierOriginalPrice('featured_top'),
        days: Number(jp.featuredTopDurationDays || 30),
        desc: jp.featuredTopDescription || 'Locks position at the top of search results and homepage cards',
        badgeText: jp.pinnedBadgeText
      },
      {
        id: 'future_job',
        priorityTier: 'future_job',
        name: 'Future Job (Advance Intake)',
        enabled: jp.enableFutureJob !== false,
        feePkr: resolveJobTierPrice('future_job'),
        originalFeePkr: resolveJobTierOriginalPrice('future_job'),
        days: Number(jp.futureJobDurationDays || 60),
        desc: jp.futureJobDescription || 'Upcoming hiring pipeline slot with pre-registration',
        badgeText: jp.futureBadgeText
      },
      {
        id: 'vip_bundle',
        priorityTier: 'vip_bundle',
        name: 'VIP Ultimate Job Bundle',
        enabled: jp.enableVipBundle !== false,
        feePkr: resolveJobTierPrice('vip_bundle'),
        originalFeePkr: resolveJobTierOriginalPrice('vip_bundle'),
        days: Number(jp.vipBundleDurationDays || 45),
        desc: jp.vipBundleDescription || 'Maximum visibility: Top Pinned + Urgent + Featured Highlight',
        badgeText: jp.vipBadgeText
      }
    ];
    return tiers.filter((t) => t.enabled && Number(t.feePkr || 0) > 0);
  }, [pricingData, currentUser?.email]);

  const packagesBeforeDurationFilter = useMemo(() => {
    if (selectedCategory === 'all_enabled') {
      return eligiblePackages
        .filter((pkg) => matchesAllEnabledSubFilter(pkg, allSubFilter))
        .sort((a, b) => Number(a.pricePkr || 0) - Number(b.pricePkr || 0));
    }
    const list = packagesWithCategories
      .filter((item) => item.categories.has(selectedCategory))
      .map((item) => item.pkg);
    const catalog = Array.isArray(pricingData?.subscriptionFeatureCatalog) ? pricingData.subscriptionFeatureCatalog : [];

    if (selectedCategory === 'ads_campaigns') {
      const placementFilterId = initialPlacement || selectedPlacementId;
      if (placementFilterId) {
        return list.filter((pkg) => packageIncludesPlacement(pkg, placementFilterId, catalog));
      }
      return list.filter((pkg) => matchesAdSubOption(pkg, adSubOption, catalog));
    }
    if (selectedCategory === 'alerts_early_access') {
      return list.filter((pkg) => matchesAlertSubOption(pkg, alertSubOption));
    }
    if (selectedCategory === 'membership_plans') {
      return list.filter((pkg) => matchesMembershipSubOption(pkg, membershipSubOption));
    }
    if (selectedCategory === 'job_posting') {
      return list.filter((pkg) => matchesJobTierPackage(pkg, jobTierFilter));
    }
    if (selectedCategory === 'mega_packages') {
      return [...list].sort((a, b) => {
        const aScore = (Array.isArray(a.featureIds) ? a.featureIds.length : 0) + (Number(a.bundleDiscountPercent || 0) > 0 ? 5 : 0);
        const bScore = (Array.isArray(b.featureIds) ? b.featureIds.length : 0) + (Number(b.bundleDiscountPercent || 0) > 0 ? 5 : 0);
        if (bScore !== aScore) return bScore - aScore;
        return Number(a.pricePkr || 0) - Number(b.pricePkr || 0);
      });
    }
    return list;
  }, [
    eligiblePackages,
    packagesWithCategories,
    selectedCategory,
    allSubFilter,
    adSubOption,
    selectedPlacementId,
    alertSubOption,
    membershipSubOption,
    jobTierFilter,
    initialPlacement,
    pricingData?.subscriptionFeatureCatalog
  ]);

  const durationFilterOptions = useMemo(
    () => buildDurationFilterOptions(packagesBeforeDurationFilter),
    [packagesBeforeDurationFilter]
  );

  useEffect(() => {
    if (durationFilter !== 'all' && !durationFilterOptions.some((opt) => opt.key === durationFilter)) {
      setDurationFilter('all');
    }
  }, [durationFilter, durationFilterOptions]);

  const filteredCategoryPackages = useMemo(
    () => packagesBeforeDurationFilter.filter((pkg) => matchesDurationFilter(pkg, durationFilter)),
    [packagesBeforeDurationFilter, durationFilter]
  );

  const filteredJobTiers = useMemo(() => {
    if (jobTierFilter === 'all') return enabledJobTiers;
    return enabledJobTiers.filter((t) => t.priorityTier === jobTierFilter);
  }, [enabledJobTiers, jobTierFilter]);

  const jobTierOptionCounts = useMemo(() => {
    const jobPkgs = packagesWithCategories
      .filter((item) => item.categories.has('job_posting'))
      .map((item) => item.pkg);
    const map: Record<string, number> = {};
    for (const tier of enabledJobTiers) {
      map[tier.priorityTier] = 1 + jobPkgs.filter((pkg) => matchesJobTierPackage(pkg, tier.priorityTier)).length;
    }
    return map;
  }, [enabledJobTiers, packagesWithCategories]);

  const adPlacementCounts = useMemo(() => {
    const catalog = Array.isArray(pricingData?.subscriptionFeatureCatalog) ? pricingData.subscriptionFeatureCatalog : [];
    return computeAdPlacementOptionCounts(enabledAdPlacements, eligiblePackages, catalog);
  }, [enabledAdPlacements, eligiblePackages, pricingData?.subscriptionFeatureCatalog]);

  const paidCvTools = useMemo(() => getEnabledPaidCvTools(pricingData), [pricingData]);

  const filteredPlacementsForAdSubOption = useMemo(() => {
    if (!initialPlacement && selectedPlacementId) {
      return enabledAdPlacements.filter((p) => p.id === selectedPlacementId);
    }
    if (adSubOption === 'all') return enabledAdPlacements;
    return enabledAdPlacements.filter((p) => p.group === adSubOption);
  }, [enabledAdPlacements, adSubOption, initialPlacement, selectedPlacementId]);

  const effectivePlacementId = initialPlacement || selectedPlacementId;
  const selectedPlacementInfo = useMemo(
    () => enabledAdPlacements.find((placement) => placement.id === effectivePlacementId) || null,
    [enabledAdPlacements, effectivePlacementId]
  );

  const renewalPackageChoices = useMemo(() => {
    if (!currentUser?.id) return [];
    return getPurchasedRenewablePackages(currentUser, eligiblePackages);
  }, [currentUser, eligiblePackages]);

  const selectedAutoRenewPkg = useMemo(() => {
    if (renewalPackageChoices.length === 0) return null;
    return (
      renewalPackageChoices.find((p) => p.id === autoRenewPackageId) ||
      renewalPackageChoices.find((p) => p.id === currentUser?.autoRenewPackageId) ||
      renewalPackageChoices[0]
    );
  }, [renewalPackageChoices, autoRenewPackageId, currentUser?.autoRenewPackageId]);

  const modalAutoRenewCoverage = useMemo(
    () =>
      computeWalletAutoRenewCoverage(
        activeSnapshot.walletBalancePkr,
        selectedAutoRenewPkg?.pricePkr ?? 0,
        selectedAutoRenewPkg?.durationDays ?? 30
      ),
    [activeSnapshot.walletBalancePkr, selectedAutoRenewPkg?.pricePkr, selectedAutoRenewPkg?.durationDays]
  );

  const modalCycleEstimate = useMemo(
    () => computeCycleSelectionEstimate(modalAutoRenewCoverage, autoRenewCycles),
    [modalAutoRenewCoverage, autoRenewCycles]
  );

  useEffect(() => {
    if (initialPlacement || selectedCategory !== 'ads_campaigns' || !selectedPlacementId) return;
    const stillVisible = enabledAdPlacements.some((p) => p.id === selectedPlacementId);
    if (!stillVisible) {
      setSelectedPlacementId(undefined);
    }
  }, [initialPlacement, selectedCategory, enabledAdPlacements, selectedPlacementId]);

  useEffect(() => {
    if (initialDurationPresetId && selectedPlacementInfo?.durationOptions?.some((d: any) => d.id === initialDurationPresetId)) {
      setSelectedCampaignDurationPresetId(initialDurationPresetId);
      return;
    }
    if (selectedPlacementInfo?.durationOptions?.length) {
      setSelectedCampaignDurationPresetId((prev) => {
        if (prev && selectedPlacementInfo.durationOptions.some((d: any) => d.id === prev)) {
          return prev;
        }
        return selectedPlacementInfo.durationOptions[0].id;
      });
    }
  }, [effectivePlacementId, isOpen, selectedPlacementInfo?.durationOptions, initialDurationPresetId]);

  useEffect(() => {
    if (enabledJobTiers.length === 0) return;
    const requested = resolveRequestedJobPriorityTier(initialFeatureId);
    if (requested && enabledJobTiers.some((t) => t.priorityTier === requested)) {
      setSelectedJobTierId(requested);
    } else if (!enabledJobTiers.some((t) => t.priorityTier === selectedJobTierId)) {
      setSelectedJobTierId(enabledJobTiers[0].priorityTier);
    }
  }, [enabledJobTiers, initialFeatureId, isOpen]);

  if (!isOpen) return null;

  const campaignPlacement = pendingPostCheckoutAction?.type === 'campaign' && pendingPostCheckoutAction.placement
    ? enabledAdPlacements.find((p) => p.id === pendingPostCheckoutAction.placement)
    : null;
  const campaignDuration = campaignPlacement && pendingPostCheckoutAction?.durationPresetId
    ? campaignPlacement.durationOptions.find((d: any) => d.id === pendingPostCheckoutAction.durationPresetId) || campaignPlacement.durationOptions[0]
    : campaignPlacement?.durationOptions?.[0] || null;

  const jobTierOption = pendingPostCheckoutAction?.type === 'job_posting' && pendingPostCheckoutAction.priorityTier
    ? enabledJobTiers.find((t) => t.priorityTier === pendingPostCheckoutAction.priorityTier)
    : null;

  // Checkout must use only a package that is visible in the currently selected category
  // and passed the admin-eligibility checks. Do not fall back to a hidden/stale package.
  const activePackage = findEligiblePackageForCheckout(packagesBeforeDurationFilter, selectedPackageId);

  const amountPaid = campaignDuration
    ? Number(campaignDuration.pricePkr || 0)
    : jobTierOption
      ? Number(jobTierOption.feePkr || 0)
      : (activePackage ? Number(activePackage.pricePkr || 0) : 0);

  const plan = campaignPlacement && campaignDuration
    ? `ad_${campaignPlacement.id}_${campaignDuration.id}`
    : jobTierOption
      ? `job_tier_${jobTierOption.priorityTier}`
      : (activePackage ? activePackage.id : '');

  const planName = campaignPlacement && campaignDuration
    ? `${campaignPlacement.name} (${campaignDuration.label})`
    : jobTierOption
      ? `${jobTierOption.name} Job Posting`
      : (activePackage ? activePackage.name : 'Selected Plan');

  const walletBalance = Number((currentUser as any)?.walletBalance || 0);
  const safeWalletBalance = Number.isFinite(walletBalance) ? Math.max(0, walletBalance) : 0;
  const isWalletSufficient = Boolean(
    currentUser?.id && (activePackage || campaignDuration || jobTierOption) && amountPaid > 0 && safeWalletBalance >= amountPaid
  );
  const walletShortfall = Math.max(0, amountPaid - safeWalletBalance);

  const attachedDepositPlan: AttachedDepositPlan | null = (campaignPlacement && campaignDuration) || jobTierOption || activePackage
    ? {
        id: plan,
        name: planName,
        pricePkr: amountPaid,
        durationDays: campaignDuration
          ? Number(campaignDuration.value || 1) * (campaignDuration.unit === 'months' ? 30 : campaignDuration.unit === 'weeks' ? 7 : 1)
          : jobTierOption
            ? Number(jobTierOption.days || 30)
            : Number(activePackage?.durationDays || 30)
      }
    : null;

  const handleCloseAll = () => {
    setStage('categories');
    setConfirmWalletPay(false);
    setSubmittedTx(null);
    setWalletActivationSummary(null);
    setErrorMessage('');
    onClose();
  };

  const handleOpenCategory = (
    cat: CommercialCategoryId,
    options?: {
      adSub?: AdSubOption;
      alertSub?: AlertSubOption;
      membershipSub?: MembershipSubOption;
      jobTier?: JobTierFilterOption;
      placementId?: string;
    }
  ) => {
    setSelectedCategory(cat);
    setAdSubOption(options?.adSub ?? 'all');
    setAlertSubOption(options?.alertSub ?? 'all');
    setMembershipSubOption(options?.membershipSub ?? 'all');
    setJobTierFilter(options?.jobTier ?? 'all');
    setAllSubFilter('all');
    if (options?.jobTier && options.jobTier !== 'all') {
      setSelectedJobTierId(options.jobTier);
    }
    setDurationFilter('all');
    if (!initialPlacement) {
      setSelectedPlacementId(options?.placementId);
    }
    setErrorMessage('');
    setStage('plans');
  };

  const handleChoosePlan = (pkgId: string) => {
    setSelectedPackageId(pkgId);
    setPendingPostCheckoutAction(null);
    setErrorMessage('');
    setConfirmWalletPay(false);
    setStage('checkout');
  };

  const handleBuyCampaign = (placementId: string, durationId: string) => {
    if (!currentUser?.id) {
      if (onRequestLoginForPackage) {
        onRequestLoginForPackage('', 'ads_campaigns', placementId, durationId);
      } else {
        onNavigateToCampaigns?.(placementId, durationId);
      }
      return;
    }
    setPendingPostCheckoutAction({ type: 'campaign', placement: placementId, durationPresetId: durationId });
    const foundPkg = packages.find((p: any) => p.featureIds?.includes('campaign_credits')) || packages[0];
    if (foundPkg) setSelectedPackageId(foundPkg.id);
    setErrorMessage('');
    setConfirmWalletPay(false);
    setStage('checkout');
  };

  const handleBuyJobTier = (priorityTier: 'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle') => {
    if (!currentUser?.id) {
      if (onRequestLoginForPackage) {
        onRequestLoginForPackage('', 'job_posting', undefined, undefined, priorityTier);
      } else {
        onNavigateToPostJob?.(priorityTier);
      }
      return;
    }
    const chosenTier = enabledJobTiers.find((t) => t.priorityTier === priorityTier);
    if (chosenTier && Number(chosenTier.feePkr || 0) <= 0) {
      handleCloseAll();
      onNavigateToPostJob?.(priorityTier);
      return;
    }
    setPendingPostCheckoutAction({ type: 'job_posting', priorityTier });
    const foundPkg = packages.find((p: any) => p.featureIds?.includes(priorityTier + '_job_posting') || p.featureIds?.some((id: string) => id.includes(priorityTier))) || packages[0];
    if (foundPkg) setSelectedPackageId(foundPkg.id);
    setErrorMessage('');
    setConfirmWalletPay(false);
    setStage('checkout');
  };

  const handleDepositSubmitFallback = async (depositData: {
    amount: number;
    paymentMethod: string;
    transactionId?: string;
    proofScreenshotUrl?: string;
    senderName?: string;
    senderPhoneOrAccount?: string;
    depositBankOrWalletName?: string;
    proofNote?: string;
    requestedPlanId?: string;
  }) => {
    if (onDepositWallet) {
      return onDepositWallet(depositData);
    }
    if (!currentUser?.id) {
      return { success: false, message: 'Please log in to submit a wallet deposit.' };
    }
    const txRes = await api.transactions.submit({
      amount: depositData.amount,
      currency: 'PKR',
      type: 'Wallet Deposit',
      paymentMethod: depositData.paymentMethod,
      transactionId: depositData.transactionId || undefined,
      senderName: depositData.senderName || currentUser.name,
      senderPhoneOrAccount: depositData.senderPhoneOrAccount || undefined,
      depositBankOrWalletName: depositData.depositBankOrWalletName || undefined,
      proofScreenshotUrl: depositData.proofScreenshotUrl || undefined,
      proofNote: depositData.proofNote || undefined,
      requestedPlanId: depositData.requestedPlanId || undefined,
      userId: currentUser.id,
      userName: currentUser.name,
      userEmail: currentUser.email,
      idempotencyKey: `dep-${currentUser.id}-${depositData.transactionId || Date.now()}`
    });
    if (txRes && txRes.success && txRes.transaction) {
      void Promise.resolve(onWalletPurchaseSuccess?.()).catch(() => undefined);
      return {
        success: true,
        transaction: txRes.transaction,
        message: txRes.message
      };
    }
    return {
      success: false,
      message: txRes?.message || 'Failed to submit deposit request.'
    };
  };

  if (stage === 'deposit' && attachedDepositPlan) {
    return (
      <WalletDepositModal
        isOpen={true}
        initialAmount={walletShortfall > 0 ? walletShortfall : amountPaid}
        attachedPlan={attachedDepositPlan}
        currentWalletBalance={safeWalletBalance}
        onBackToPlans={() => setStage('checkout')}
        onClose={handleCloseAll}
        onDepositWallet={handleDepositSubmitFallback}
      />
    );
  }

  const enabledMethods: [string, PublicPaymentMethodConfig][] = paymentSettings?.methods
    ? (Object.entries(paymentSettings.methods).filter(
        ([_, m]) => m && m.enabled && m.accountNumber && m.accountTitle
      ) as [string, PublicPaymentMethodConfig][])
    : [];

  const selectedMethod: PublicPaymentMethodConfig | null =
    selectedMethodKey && paymentSettings?.methods
      ? (paymentSettings.methods[selectedMethodKey] as PublicPaymentMethodConfig) || null
      : enabledMethods.length > 0
      ? enabledMethods[0][1]
      : null;

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setErrorMessage('Receipt screenshot file size must be under 5MB.');
      return;
    }
    try {
      const dataUrl = await readAndCompressReceiptImage(file, 5 * 1024 * 1024);
      setProofScreenshotUrl(dataUrl);
      setErrorMessage('');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to read receipt screenshot.');
    }
  };

  const handleCopyGuestText = async (value: string, field: 'account' | 'iban') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedGuestField(field);
      setTimeout(() => {
        setCopiedGuestField((prev) => (prev === field ? null : prev));
      }, 1800);
    } catch {}
  };

  const handleRetrySync = async () => {
    const internalTxId = submittedTx?.id;
    if (!internalTxId) return;
    setIsRetryingSync(true);
    setSyncError('');
    try {
      const subRes = await api.subscribers.createPending({
        paymentTransactionId: internalTxId,
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        whatsappEnabled: Boolean(whatsappEnabledGlobal),
        senderPhoneOrAccount: senderPhone.trim() || undefined
      });

      if (subRes && subRes.success && subRes.subscriber) {
        setSyncError('');
        setIsRetryingSync(false);
        onSubscribeSuccess(subRes.subscriber);
      } else {
        setSyncError(
          subRes?.message || 'Subscriber synchronization retry failed. Payment remains logged in Pending status.'
        );
        setIsRetryingSync(false);
      }
    } catch (err: any) {
      setSyncError(
        err?.message || 'Subscriber synchronization retry error. Payment remains logged in Pending status.'
      );
      setIsRetryingSync(false);
    }
  };

  const handleWalletPurchase = async () => {
    if (!currentUser?.id || (!activePackage && !campaignDuration && !jobTierOption) || !Number.isSafeInteger(amountPaid) || amountPaid <= 0) {
      setErrorMessage('Please sign in and select a valid paid package.');
      return;
    }
    if (safeWalletBalance < amountPaid) {
      setErrorMessage(
        `Insufficient wallet balance. Required PKR ${amountPaid.toLocaleString()}, available PKR ${safeWalletBalance.toLocaleString()}.`
      );
      return;
    }

    setIsWalletPurchasing(true);
    setErrorMessage('');
    try {
      // Campaign wallet checkout is finalized when the user submits the completed creative.
      // This avoids misclassifying an ad_<placement>_<duration> intent as a subscription plan
      // and ensures the exact campaign amount is charged into escrow only once.
      if (pendingPostCheckoutAction?.type === 'campaign') {
        setWalletActivationSummary({
          planName: `${planName} — campaign details pending`,
          amountPaid: 0,
          remainingBalance: safeWalletBalance
        });
        setConfirmWalletPay(false);
        setStage('activated');
        await onWalletPurchaseSuccess?.();
        return;
      }
      // Paid job tier wallet checkout avoids misclassifying job_tier_<priorityTier> as a Subscription.
      if (pendingPostCheckoutAction?.type === 'job_posting') {
        setWalletActivationSummary({
          planName: `${planName} — job details pending`,
          amountPaid: 0,
          remainingBalance: safeWalletBalance
        });
        setConfirmWalletPay(false);
        setStage('activated');
        await onWalletPurchaseSuccess?.();
        return;
      }
      const result: any = await api.transactions.submit({
        amount: amountPaid,
        currency: 'PKR',
        type: 'Subscription',
        plan,
        paymentMethod: 'Wallet Balance',
        userId: currentUser.id,
        userEmail: currentUser.email,
        userName: currentUser.name,
        idempotencyKey: 'sub-wallet-' + currentUser.id + '-' + plan + '-' + Date.now()
      });
      if (!result?.success || result?.transaction?.status !== 'Success') {
        throw new Error(result?.message || 'Wallet purchase could not be confirmed.');
      }
      const updatedBalance = Number(result.transaction.balanceAfter);
      const remaining = Number.isFinite(updatedBalance) ? updatedBalance : Math.max(0, safeWalletBalance - amountPaid);
      setWalletActivationSummary({
        planName,
        amountPaid,
        remainingBalance: remaining
      });
      setConfirmWalletPay(false);
      setStage('activated');
      await onWalletPurchaseSuccess?.();
    } catch (error: any) {
      setErrorMessage(error?.message || 'Wallet purchase failed. Please try again.');
    } finally {
      setIsWalletPurchasing(false);
    }
  };

  const handleGuestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSyncError('');
    if (!plan) {
      setErrorMessage('Please select a valid subscription package.');
      return;
    }

    if (!isSettingsConfigured || !selectedMethod) {
      setErrorMessage('Payment details are currently unavailable. Please check back later.');
      return;
    }

    if (!name.trim() || (whatsappEnabledGlobal && !phone.trim()) || !email.trim()) {
      setErrorMessage(
        whatsappEnabledGlobal
          ? 'Please fill out your Full Name, Phone (WhatsApp), and Email address.'
          : 'Please fill out your Full Name and Email address.'
      );
      return;
    }

    if (selectedMethod.senderNameRequired && !senderName.trim()) {
      setErrorMessage(`Please enter the ${selectedMethod.senderNameLabel || 'Sender Name / Account Holder'}.`);
      return;
    }

    if (selectedMethod.senderPhoneRequired && !senderPhone.trim()) {
      setErrorMessage(`Please enter the ${selectedMethod.senderPhoneLabel || 'Sender Mobile / Account Number'}.`);
      return;
    }

    if (selectedMethod.transactionIdRequired && !trxId.trim()) {
      setErrorMessage(`Please enter the ${selectedMethod.transactionIdLabel || 'Transaction ID (TID)'}.`);
      return;
    }

    if (selectedMethod.screenshotRequired && !proofScreenshotUrl) {
      setErrorMessage(`Please upload a ${selectedMethod.screenshotLabel || 'Payment Receipt Screenshot'}.`);
      return;
    }

    if (selectedMethod.proofNoteRequired && !proofNote.trim()) {
      setErrorMessage(`Please provide ${selectedMethod.proofNoteLabel || 'a deposit note'}.`);
      return;
    }

    if (selectedMethod.customFields && selectedMethod.customFields.length > 0) {
      for (const cf of selectedMethod.customFields) {
        const val = (customFieldValues[cf.id] || '').trim();
        if (cf.required && !val) {
          setErrorMessage(`Please enter the required field "${cf.label}".`);
          return;
        }
      }
    }

    if (!trxId.trim() && !proofScreenshotUrl) {
      setErrorMessage('Please provide either the Transaction ID or upload a Payment Receipt Screenshot.');
      return;
    }

    setIsSubmitting(true);
    const cleanTrxId = trxId.trim() || undefined;
    const depositAccountDesc = `${selectedMethod.name}: ${selectedMethod.accountNumber}${
      selectedMethod.bankName ? ` (${selectedMethod.bankName})` : ''
    }`;

    const customDetails =
      selectedMethod.customFields && selectedMethod.customFields.length > 0
        ? selectedMethod.customFields
            .map((f) => {
              const rawVal = (customFieldValues[f.id] || '').trim();
              const cleanLabel = f.label.replace(/[:\r\n]+/g, ' ').trim();
              const cleanVal = rawVal.replace(/[\r\n]+/g, ' ').trim();
              return `${cleanLabel}: ${cleanVal || 'N/A'}`;
            })
            .join('\n')
        : '';

    const cleanUserNote = proofNote.replace(/--- Custom Proof Details ---/gi, '').trim();
    const effectiveProofNote = [
      cleanUserNote ? `User Note: ${cleanUserNote}` : '',
      customDetails ? `--- Custom Proof Details ---\n${customDetails}` : ''
    ]
      .filter(Boolean)
      .join('\n\n');

    const cleanSenderName = senderName.trim() || undefined;
    const cleanSenderPhone = senderPhone.trim() || undefined;

    try {
      const txRes = await api.transactions.submit({
        amount: amountPaid,
        currency: 'PKR',
        type: 'Subscription',
        plan,
        paymentMethod: selectedMethod.name,
        transactionId: cleanTrxId,
        senderName: cleanSenderName,
        senderPhoneOrAccount: cleanSenderPhone,
        depositBankOrWalletName: depositAccountDesc,
        proofScreenshotUrl: proofScreenshotUrl.trim() || undefined,
        proofNote: effectiveProofNote.trim() || undefined,
        userId: currentUser?.id || undefined,
        userEmail: email.trim(),
        userName: name.trim(),
        jobTitleRef: initialSelectedJobTitle || undefined,
        idempotencyKey: `sub-${email.trim().toLowerCase()}-${cleanTrxId || Date.now()}`
      });

      if (txRes && txRes.success && txRes.transaction) {
        const internalTxId = txRes.transaction.id;
        setSubmittedTx(txRes.transaction);

        if (!internalTxId) {
          setSyncError('Payment recorded, but server did not return a valid internal transaction ID.');
          setIsSubmitting(false);
          return;
        }

        try {
          const subRes = await api.subscribers.createPending({
            paymentTransactionId: internalTxId,
            name: name.trim(),
            email: email.trim(),
            phone: phone.trim(),
            whatsappEnabled: Boolean(whatsappEnabledGlobal),
            senderPhoneOrAccount: cleanSenderPhone
          });

          if (subRes && subRes.success && subRes.subscriber) {
            setSyncError('');
            setIsSubmitting(false);
            onSubscribeSuccess(subRes.subscriber);
          } else {
            setSyncError(
              subRes?.message || 'Payment recorded successfully, but subscriber creation synchronization is pending.'
            );
            setIsSubmitting(false);
          }
        } catch (subErr: any) {
          setSyncError(
            subErr?.message || 'Payment recorded successfully, but subscriber creation synchronization failed.'
          );
          setIsSubmitting(false);
        }
      } else {
        setErrorMessage(txRes?.message || 'Could not record payment. Please check your details and try again.');
        setIsSubmitting(false);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Error submitting payment transaction.');
      setIsSubmitting(false);
    }
  };

  const CATEGORY_META: Record<
    CommercialCategoryId,
    { title: string; subtitle: string; icon: React.ReactNode; accent: string }
  > = {
    ads_campaigns: {
      title: 'Premium Ads, Banners & Campaigns',
      subtitle: 'Premium Ad Placements · Campaigns · Banners · Advertisements',
      icon: <Megaphone className="w-4 h-4 text-amber-400" />,
      accent: 'border-amber-500/30 hover:border-amber-400'
    },
    job_posting: {
      title: 'Job Posting Plans',
      subtitle: 'Standard, Urgent, Featured, Pinned Top #1, Future & VIP Bundles',
      icon: <Briefcase className="w-4 h-4 text-sky-400" />,
      accent: 'border-sky-500/30 hover:border-sky-400'
    },
    alerts_early_access: {
      title: 'Subscriptions & Job Alerts',
      subtitle: 'Instant Job Notification Channels Enabled by Admin',
      icon: <Bell className="w-4 h-4 text-emerald-400" />,
      accent: 'border-emerald-500/30 hover:border-emerald-400'
    },
    membership_plans: {
      title: 'Membership Plans',
      subtitle: 'Early Access & Candidate Premium Membership Tiers',
      icon: <Crown className="w-4 h-4 text-amber-400" />,
      accent: 'border-amber-500/30 hover:border-amber-400'
    },
    cv_career: {
      title: 'CV Builder & Career Tools',
      subtitle: 'ATS Exports, Premium Designs & Quotas',
      icon: <FileText className="w-4 h-4 text-indigo-400" />,
      accent: 'border-indigo-500/30 hover:border-indigo-400'
    },
    mega_packages: {
      title: 'All-in-One Mega Packages',
      subtitle: 'Combined Multi-Feature Subscription Bundles',
      icon: <Layers className="w-4 h-4 text-emerald-400" />,
      accent: 'border-emerald-500/40 hover:border-emerald-400'
    },
    all_enabled: {
      title: 'All Admin-Enabled Plans',
      subtitle: 'Every active membership package and add-on enabled by Admin',
      icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
      accent: 'border-emerald-500/40 hover:border-emerald-400'
    }
  };

  const handleModalSaveAutoRenew = async (enable: boolean) => {
    if (autoRenewSaving || !currentUser?.id) return;
    setAutoRenewFeedback(null);
    if (enable) {
      if (!selectedAutoRenewPkg?.id) {
        setAutoRenewFeedback({ type: 'error', message: 'Select a valid package for auto-renewal.' });
        return;
      }
      if (!activeSnapshot.isPaidMember) {
        setAutoRenewFeedback({ type: 'error', message: 'Purchase an active plan first to turn on auto-renewal.' });
        return;
      }
    }
    setAutoRenewSaving(true);
    try {
      const res = await api.users.updateRenewalPreference(
        enable
          ? {
              enabled: true,
              packageId: String(selectedAutoRenewPkg.id),
              consent: true,
              maxCycles: autoRenewCycles
            }
          : { enabled: false }
      );
      if (!res?.success) {
        setAutoRenewFeedback({ type: 'error', message: res?.message || 'Unable to save auto-renewal setting.' });
        return;
      }
      setAutoRenewFeedback({
        type: 'success',
        message: res.message || (enable ? 'Auto-renewal settings updated.' : 'Auto-renewal turned off.')
      });
      await onWalletPurchaseSuccess?.();
    } catch (err: any) {
      setAutoRenewFeedback({ type: 'error', message: err?.message || 'Could not update auto-renewal preference.' });
    } finally {
      setAutoRenewSaving(false);
    }
  };

  const renderMegaPackagesHighlight = () => (
    <button
      type="button"
      onClick={() => handleOpenCategory('mega_packages')}
      className="w-full px-3 py-2 sm:px-3.5 sm:py-2.5 rounded-xl bg-gradient-to-r from-emerald-950/60 via-slate-900 to-slate-950 border border-emerald-500/35 hover:border-emerald-400/70 text-left flex items-center justify-between gap-2.5 transition-all cursor-pointer group"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0 text-emerald-400 group-hover:scale-105 transition-transform">
          <Layers className="w-3.5 h-3.5" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-xs sm:text-sm font-bold text-white truncate">All-in-One Mega Packages</h3>
            {megaPackagesSummary.maxDiscountPercent > 0 && (
              <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold uppercase tracking-wider shrink-0">
                Up to {megaPackagesSummary.maxDiscountPercent}% Off
              </span>
            )}
            {activeSnapshot.activeCountByCategory.mega_packages > 0 && (
              <span className="text-[10px] font-bold text-emerald-400 hidden sm:inline">· Active</span>
            )}
          </div>
          <p className="text-[10px] text-slate-400 truncate">
            {megaPackagesSummary.maxSavingsPkr > 0
              ? `Save up to PKR ${megaPackagesSummary.maxSavingsPkr.toLocaleString()} · Combined Alerts, Member, Jobs, CV & Ads`
              : 'Combined multi-feature subscription packages & bundle savings'}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-400 shrink-0 whitespace-nowrap pl-2">
        <span className="font-mono tabular-nums">{megaPackagesSummary.count} Bundles</span>
        <ChevronRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
      </div>
    </button>
  );


  const renderPlanCard = (pkg: any) => {
    const price = Number(pkg.pricePkr || 0);
    const days = Number(pkg.durationDays || 30);
    const isSelected = selectedPackageId === pkg.id;
    const mappedRequestedFeatureId = resolveRequestedFeatureId(initialFeatureId);
    const isMatchedByRequest = Boolean(
      mappedRequestedFeatureId &&
      Array.isArray(pkg.featureIds) &&
      pkg.featureIds.includes(mappedRequestedFeatureId)
    );
    const activeMatch = findActiveMatchForPackage(pkg, activeSnapshot);
    const hasSaving =
      (Number(pkg.bundleDiscountPercent || 0) > 0 || Number(pkg.adminDiscountPercent || 0) > 0) && Number(pkg.undiscountedPricePkr || 0) > price;
    const featureLines: string[] = getResolvedPackageFeatureLines(pkg, pricingData);
    const coversWithWallet = Boolean(currentUser?.id && safeWalletBalance >= price);

    return (
      <div
        key={pkg.id}
        onClick={() => setSelectedPackageId(pkg.id)}
        className={`rounded-xl border p-3 sm:p-3.5 flex flex-col justify-between gap-2.5 transition-all cursor-pointer ${
          isSelected || isMatchedByRequest
            ? 'bg-emerald-500/[0.08] border-emerald-500 shadow-[0_0_20px_rgba(16,185,129,0.12)]'
            : activeMatch.isActive
              ? 'bg-slate-950/90 border-emerald-500/40 hover:border-emerald-400/70'
              : 'bg-slate-950/85 border-slate-800/90 hover:border-slate-700'
        }`}
      >
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              {isMatchedByRequest && (
                <span className="inline-block mb-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                  ★ Recommended
                </span>
              )}
              <h3 className="text-xs sm:text-sm font-bold text-white leading-snug truncate">{pkg.name}</h3>
              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                {pkg.badge ? (
                  <span className="text-[9px] sm:text-[10px] font-semibold text-amber-300">{pkg.badge}</span>
                ) : pkg.isIndividualFeature ? (
                  <span className="text-[9px] sm:text-[10px] font-medium text-sky-300">Single Feature</span>
                ) : (
                  <span className="text-[9px] sm:text-[10px] font-medium text-emerald-300">Subscription</span>
                )}
                {pkg.popular === true &&
                  (!pkg.badge || !String(pkg.badge).toLowerCase().includes('popular')) && (
                    <span className="text-[9px] sm:text-[10px] font-bold text-amber-300">· Popular</span>
                  )}
              </div>
            </div>
            <div className="text-right shrink-0 font-mono tabular-nums">
              <div className="text-sm sm:text-base font-extrabold text-emerald-400">PKR {price.toLocaleString()}</div>
              <div className="text-[9px] sm:text-[10px] text-slate-400">/ {days} days</div>
            </div>
          </div>

          {String(pkg.description || '').trim() && (
            <p className="text-[10px] sm:text-[11px] text-slate-400 leading-snug line-clamp-2">{String(pkg.description).trim()}</p>
          )}

          {activeMatch.isActive && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[10px] text-emerald-200 tabular-nums">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="font-bold text-emerald-300">Active</span>
              {activeMatch.startedAtText && (
                <span className="text-slate-300">· Start {activeMatch.startedAtText}</span>
              )}
              {activeMatch.expiresAtText && (
                <span className="text-slate-300">· End {activeMatch.expiresAtText}</span>
              )}
            </div>
          )}

          {hasSaving && (
            <div className="text-[10px] sm:text-[11px] text-emerald-300 tabular-nums font-semibold">
              Save PKR {(Number(pkg.undiscountedPricePkr) - price).toLocaleString()} (
              {Number(pkg.adminDiscountPercent || pkg.bundleDiscountPercent || 0)}% discount)
            </div>
          )}

          {featureLines.length > 0 && (
            <ul className="space-y-0.5 sm:space-y-1 pt-1.5 border-t border-slate-800/80 text-[10px] sm:text-[11px] text-slate-300">
              {featureLines.map((line, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0 mt-0.5" />
                  <span className="leading-tight truncate">{line}</span>
                </li>
              ))}
            </ul>
          )}

          {pkg.cvBenefitsEnabled === true && (
            <div className="pt-1.5 border-t border-slate-800/80 text-[9px] sm:text-[10px] text-indigo-200 leading-snug">
              <strong className="text-indigo-300">Included CV Benefits:</strong>{' '}
              {String(pkg.cvBenefitsDescription || '').trim() ||
                `CVs: ${pkg.cvBenefits?.cvCreateLimit ?? 0} · Edits: ${pkg.cvBenefits?.editLimit ?? 0} · PDF: ${
                  pkg.cvBenefits?.pdfExportLimit ?? 0
                } · ATS: ${pkg.cvBenefits?.atsExportLimit ?? 0}`}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleChoosePlan(pkg.id);
          }}
          className={`w-full py-1.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer min-h-[34px] ${
            isSelected
              ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
              : activeMatch.isActive
                ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-200'
                : 'bg-slate-800 hover:bg-slate-700 text-white'
          }`}
        >
          <span>
            {activeMatch.isActive
              ? 'Renew / Extend'
              : coversWithWallet
                ? 'Buy & Activate'
                : currentUser?.id
                  ? 'Buy Package'
                  : 'Select & Buy'}
          </span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-1.5 sm:p-4 bg-slate-950/85 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Membership and Plans"
    >
      <div className="relative w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-auto max-h-[94vh] flex flex-col">
        {/* Compact, Professional Modal Header */}
        <div className="px-3.5 py-2.5 sm:px-5 sm:py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <Zap className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-xs sm:text-base font-bold text-white truncate">
                  {modalCustoms.title || (whatsappEnabledGlobal ? 'Commercial Services & Plans' : 'Membership & Commercial Plans')}
                </h2>
                <span className="hidden sm:inline-flex items-center px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-mono tabular-nums">
                  {eligiblePackages.length} Plans
                </span>
              </div>
              <p className="text-[10px] sm:text-[11px] text-slate-400 truncate">
                {stage === 'categories'
                  ? 'Select a commercial service category or mega package to view available plans'
                  : CATEGORY_META[selectedCategory]?.title ? `${CATEGORY_META[selectedCategory].title} — Choose your plan` : CATEGORY_META[selectedCategory]?.subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCloseAll}
            aria-label="Close membership modal"
            className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-2.5 sm:p-4 overflow-y-auto flex-1 space-y-2.5 sm:space-y-3">
          {/* Logged-in Account, Active Count & View Mode Switcher - Single Sleek Strip */}
          {currentUser?.id && stage !== 'activated' && !submittedTx && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-950/80 border border-slate-800 text-xs shrink-0">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0 text-[11px]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Crown className={`w-3.5 h-3.5 shrink-0 ${activeSnapshot.isPaidMember ? 'text-amber-400' : 'text-slate-400'}`} />
                  <span className="font-bold text-white truncate max-w-[120px] sm:max-w-none">{activeSnapshot.planName}</span>
                </div>
                <span className="text-slate-700" aria-hidden="true">·</span>
                <div className="flex items-center gap-1 font-mono tabular-nums shrink-0 text-slate-300">
                  <Wallet className="w-3 h-3 text-emerald-400" />
                  <span className="text-emerald-400 font-bold">PKR {safeWalletBalance.toLocaleString()}</span>
                </div>
              </div>

              <div className="flex items-center p-0.5 rounded-lg bg-slate-900 border border-slate-800 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveViewMode('explore')}
                  className={`px-2.5 py-1 rounded-md text-[10px] sm:text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    activeViewMode === 'explore'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Explore Plans
                </button>
                <button
                  type="button"
                  onClick={() => setActiveViewMode('active')}
                  className={`px-2.5 py-1 rounded-md text-[10px] sm:text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    activeViewMode === 'active'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  My Active ({activeSnapshot.activeItems.length})
                </button>
              </div>
            </div>
          )}

          {/* ACTIVATED VIA WALLET SUCCESS VIEW */}
          {stage === 'activated' && walletActivationSummary ? (
            <div className="space-y-4 py-2">
              <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30">
                <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white">
                    {pendingPostCheckoutAction?.type === 'campaign'
                      ? 'Campaign Package Selected'
                      : pendingPostCheckoutAction?.type === 'job_posting'
                        ? 'Job Posting Package Selected'
                        : 'Plan Activated Immediately'}
                  </h3>
                  <p className="text-xs text-slate-300 mt-0.5">
                    {pendingPostCheckoutAction?.type === 'campaign'
                      ? 'Your wallet has not been charged yet. The selected campaign price will be charged and held in escrow when you submit the completed campaign.'
                      : pendingPostCheckoutAction?.type === 'job_posting'
                        ? 'Your wallet has not been charged yet. Proceed to complete your job listing details and submit for approval.'
                        : `${walletActivationSummary.planName} is now active on your account.`}
                  </p>
                </div>
              </div>

              <div className="bg-slate-950 border border-slate-800 rounded-2xl divide-y divide-slate-800/80 text-xs">
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <span className="text-slate-400">Activated Plan</span>
                  <span className="font-semibold text-white">{walletActivationSummary.planName}</span>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <span className="text-slate-400">
                    {pendingPostCheckoutAction?.type === 'campaign'
                      ? 'Campaign payment'
                      : pendingPostCheckoutAction?.type === 'job_posting'
                        ? 'Job posting payment'
                        : 'Wallet Deducted'}
                  </span>
                  <span className="font-mono font-bold text-emerald-400 tabular-nums">
                    {pendingPostCheckoutAction?.type === 'campaign' || pendingPostCheckoutAction?.type === 'job_posting'
                      ? 'Charged on submission'
                      : `PKR ${walletActivationSummary.amountPaid.toLocaleString()}`}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <span className="text-slate-400">Remaining Wallet Balance</span>
                  <span className="font-mono font-bold text-white tabular-nums">
                    PKR {walletActivationSummary.remainingBalance.toLocaleString()}
                  </span>
                </div>
              </div>

              {pendingPostCheckoutAction?.type === 'campaign' ? (
                <button
                  type="button"
                  onClick={() => {
                    const act = pendingPostCheckoutAction;
                    handleCloseAll();
                    onNavigateToCampaigns?.(act.placement, act.durationPresetId);
                  }}
                  className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
                >
                  <span>Proceed to Create Ad →</span>
                </button>
              ) : pendingPostCheckoutAction?.type === 'job_posting' ? (
                <button
                  type="button"
                  onClick={() => {
                    const act = pendingPostCheckoutAction;
                    handleCloseAll();
                    onNavigateToPostJob?.(act.priorityTier);
                  }}
                  className="w-full py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
                >
                  <span>Proceed to Post Job →</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCloseAll}
                  className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors cursor-pointer"
                >
                  Done
                </button>
              )}
            </div>
          ) : submittedTx ? (
            /* GUEST SUBMISSION CONFIRMATION VIEW */
            <div className="space-y-4 py-1">
              <div className="flex items-center gap-2.5 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30">
                <Clock className="w-5 h-5 text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white">Payment Proof Submitted</h3>
                  <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                    Your request for <strong className="text-emerald-400">{planName}</strong> is pending administrator
                    verification.
                  </p>
                </div>
              </div>

              {syncError && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-xs text-amber-300 space-y-2">
                  <div className="flex items-center gap-1.5 font-bold text-amber-400">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>Subscriber Record Sync Pending</span>
                  </div>
                  <p className="text-[11px]">{syncError}</p>
                  <button
                    type="button"
                    onClick={handleRetrySync}
                    disabled={isRetryingSync}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    {isRetryingSync ? 'Retrying...' : 'Retry Sync'}
                  </button>
                </div>
              )}

              <div className="bg-slate-950 border border-slate-800 rounded-2xl divide-y divide-slate-800/80 text-xs">
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <span className="text-slate-400">TID / Reference</span>
                  <code className="font-mono font-bold text-amber-300">
                    {submittedTx.transactionId || trxId || 'Pending'}
                  </code>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <span className="text-slate-400">Plan &amp; Fee</span>
                  <span className="font-semibold text-white tabular-nums">
                    {planName} (PKR {amountPaid.toLocaleString()})
                  </span>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <span className="text-slate-400">Method</span>
                  <span className="font-semibold text-white">{submittedTx.paymentMethod || selectedMethod?.name}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCloseAll}
                className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          ) : activeViewMode === 'active' && currentUser?.id ? (
            /* USER ACTIVE SUBSCRIPTIONS, PACKAGES & AUTO-RENEW HUB INSIDE MODAL */
            <div className="space-y-4">
              {/* Primary Plan Overview Card */}
              <div className="p-4 rounded-2xl bg-slate-950/90 border border-slate-800/90 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <Crown className={`w-4 h-4 shrink-0 ${activeSnapshot.isPaidMember ? 'text-emerald-400' : 'text-slate-400'}`} />
                      <h3 className="text-sm font-bold text-white truncate">{activeSnapshot.planName}</h3>
                      <span className={`text-[11px] font-bold ${activeSnapshot.isPaidMember ? 'text-emerald-400' : 'text-slate-400'}`}>
                        · {activeSnapshot.statusLabel}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-300 font-mono tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        <span>Start: <strong className="text-white">{activeSnapshot.startedAtText || '—'}</strong></span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        <span>End: <strong className="text-white">{activeSnapshot.expiresAtText || 'Ongoing'}</strong></span>
                      </span>
                      {activeSnapshot.daysRemaining !== null && (
                        <span className="text-emerald-300 font-semibold">
                          {activeSnapshot.daysRemaining}d remaining
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveViewMode('explore');
                      handleOpenCategory(activeSnapshot.isPaidMember ? 'mega_packages' : 'all_enabled');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <span>{activeSnapshot.isPaidMember ? 'Renew / Upgrade' : 'Browse Plans'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Active Feature Entitlements & CV Packages */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 tabular-nums">
                    Active Subscriptions &amp; Add-ons ({activeSnapshot.activeItems.length})
                  </h4>
                  <button
                    type="button"
                    onClick={() => setActiveViewMode('explore')}
                    className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                  >
                    + Add More Plans
                  </button>
                </div>

                {activeSnapshot.activeItems.length === 0 ? (
                  <div className="p-5 rounded-2xl bg-slate-950/70 border border-slate-800/80 text-center space-y-2.5">
                    <p className="text-xs text-slate-400">
                      You have no active subscriptions or feature packages right now.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveViewMode('explore');
                        setStage('categories');
                      }}
                      className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer"
                    >
                      Explore Admin-Enabled Plans
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {activeSnapshot.activeItems.map((item) => (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-2xl bg-slate-950/90 border border-emerald-500/25 flex flex-col justify-between gap-2.5"
                      >
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-bold text-white leading-snug">{item.label}</span>
                            {item.daysRemaining !== null && (
                              <span className="text-[10px] font-mono font-bold text-emerald-300 shrink-0 tabular-nums">
                                {item.daysRemaining}d left
                              </span>
                            )}
                          </div>
                          {item.quotaText && (
                            <div className="text-[11px] text-sky-300 font-medium">{item.quotaText}</div>
                          )}
                          <div className="text-[10px] text-slate-400 font-mono tabular-nums pt-0.5">
                            Start: <span className="text-slate-200">{item.startedAtText || 'Active'}</span>
                            {' · '}
                            End: <span className="text-slate-200">{item.expiresAtText || 'Ongoing'}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setActiveViewMode('explore');
                            handleOpenCategory(item.categoryId, {
                              alertSub:
                                item.categoryId === 'alerts_early_access'
                                  ? ((item.subOption as AlertSubOption) || 'all')
                                  : 'all',
                              membershipSub:
                                item.categoryId === 'membership_plans'
                                  ? ((item.subOption as MembershipSubOption) || 'all')
                                  : 'all',
                              jobTier:
                                item.categoryId === 'job_posting'
                                  ? ((item.subOption as JobTierFilterOption) || 'all')
                                  : 'all'
                            });
                          }}
                          className="w-full py-1.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-emerald-300 cursor-pointer transition-colors"
                        >
                          Renew / Extend →
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Wallet Auto-Renewal Control Inside Modal (Only when user holds a purchased/active plan) */}
              {renewalPackageChoices.length > 0 ? (
                <div className="p-4 rounded-2xl bg-slate-950/90 border border-slate-800/90 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <RefreshCw className="w-4 h-4 text-emerald-400 shrink-0" />
                      <h4 className="text-xs font-bold text-white">Wallet Auto-Renewal</h4>
                    </div>
                    <span className={`text-[11px] font-bold ${activeSnapshot.autoRenew ? 'text-emerald-400' : 'text-slate-400'}`}>
                      {activeSnapshot.autoRenew
                        ? activeSnapshot.autoRenewCyclesRemaining
                          ? `ON (${activeSnapshot.autoRenewCyclesRemaining} cycles left)`
                          : 'ON (While balance lasts)'
                        : 'OFF'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                        Active Renewal Package
                      </label>
                      <select
                        value={selectedAutoRenewPkg?.id || ''}
                        onChange={(e) => {
                          setAutoRenewPackageId(e.target.value);
                          setAutoRenewFeedback(null);
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
                      >
                        {renewalPackageChoices.map((pkg) => (
                          <option key={pkg.id} value={pkg.id}>
                            {pkg.name} — PKR {Number(pkg.pricePkr || 0).toLocaleString()} / {pkg.durationDays || 30}d
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-[11px] tabular-nums flex flex-col justify-center">
                      <span className="text-slate-400">Wallet Coverage</span>
                      <strong className={`font-mono ${modalAutoRenewCoverage.coversAtLeastOneCycle ? 'text-emerald-400' : 'text-amber-300'}`}>
                        {modalAutoRenewCoverage.coversAtLeastOneCycle
                          ? `${modalAutoRenewCoverage.affordableCycles} cycles (~${modalAutoRenewCoverage.affordableDays} days)`
                          : `Short PKR ${modalAutoRenewCoverage.shortfallPkr.toLocaleString()}`}
                      </strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { value: 1, label: '1x Cycle' },
                      { value: 2, label: '2x Cycles' },
                      { value: 3, label: '3x Cycles' },
                      { value: 6, label: '6x Cycles' },
                      { value: null as number | null, label: 'While Balance Lasts' }
                    ].map((opt) => (
                      <button
                        key={String(opt.value)}
                        type="button"
                        onClick={() => {
                          setAutoRenewCycles(opt.value);
                          setAutoRenewFeedback(null);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                          autoRenewCycles === opt.value
                            ? 'bg-emerald-500 text-slate-950 font-bold'
                            : 'bg-slate-900 border border-slate-700 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {autoRenewCycles !== null && modalCycleEstimate.estimatedCostPkr !== null && (
                    <p className="text-[10px] text-slate-400 font-mono tabular-nums">
                      Est. {autoRenewCycles} cycle{autoRenewCycles > 1 ? 's' : ''}: PKR {modalCycleEstimate.estimatedCostPkr.toLocaleString()} ({modalCycleEstimate.estimatedDurationDays} days)
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {activeSnapshot.autoRenew && (
                      <button
                        type="button"
                        disabled={autoRenewSaving}
                        onClick={() => handleModalSaveAutoRenew(false)}
                        className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 cursor-pointer disabled:opacity-50"
                      >
                        Turn Off Auto-Renew
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={autoRenewSaving || !selectedAutoRenewPkg}
                      onClick={() => handleModalSaveAutoRenew(true)}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {autoRenewSaving
                        ? 'Saving...'
                        : activeSnapshot.autoRenew
                          ? 'Update Auto-Renew'
                          : 'Enable Auto-Renew'}
                    </button>
                  </div>

                  {autoRenewFeedback && (
                    <div
                      role="status"
                      className={`p-2 rounded-xl text-[11px] font-semibold ${
                        autoRenewFeedback.type === 'success'
                          ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
                          : 'bg-rose-500/10 border border-rose-500/30 text-rose-300'
                      }`}
                    >
                      {autoRenewFeedback.message}
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-slate-950/75 border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <RefreshCw className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-200">Wallet Auto-Renewal</h4>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        {activeSnapshot.isPaidMember
                          ? 'Your active plan does not match a renewable paid subscription package in the catalog.'
                          : 'Purchase a paid plan first to unlock automatic wallet renewal for your active subscription.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveViewMode('explore');
                      setStage('categories');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-emerald-300 shrink-0 cursor-pointer"
                  >
                    Browse Plans →
                  </button>
                </div>
              )}
            </div>
          ) : stage === 'categories' ? (
            /* STAGE 1: COMMERCIAL SERVICES & PACKAGES CATEGORY HUB */
            isLoadingPackages ? (
              <div className="py-10 text-center space-y-2 bg-slate-950 border border-slate-800 rounded-2xl">
                <RefreshCw className="w-5 h-5 animate-spin text-emerald-400 mx-auto" />
                <p className="text-xs text-slate-400">Loading commercial plans...</p>
              </div>
            ) : (
              <div className="space-y-3.5">
                {/* Inline Active Summary Strip on Categories Home when User Holds Active Plans */}
                {currentUser?.id && activeSnapshot.isPaidMember && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/[0.06] border border-emerald-500/25 text-xs">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-bold text-emerald-300 text-xs truncate">Active: {activeSnapshot.planName}</span>
                      {activeSnapshot.expiresAtText && (
                        <span className="text-[10px] text-slate-300 font-mono tabular-nums">
                          · Exp: {activeSnapshot.expiresAtText}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveViewMode('active')}
                      className="text-[10px] sm:text-[11px] font-bold text-emerald-400 hover:text-emerald-300 shrink-0 cursor-pointer whitespace-nowrap self-end sm:self-center"
                    >
                      Manage Active ({activeSnapshot.activeItems.length}) →
                    </button>
                  </div>
                )}

                {/* Sleek Horizontal Filter Bar with Live Counts */}
                <div
                  role="tablist"
                  aria-label="Service category filter"
                  className="flex items-center gap-1 p-1 rounded-xl bg-slate-950/90 border border-slate-800 overflow-x-auto no-scrollbar scroll-smooth"
                >
                  {(
                    [
                      {
                        id: 'all',
                        label: `All Plans (${eligiblePackages.length})`,
                        mobileLabel: `All (${eligiblePackages.length})`
                      },
                      {
                        id: 'subscriptions_alerts',
                        label: `Job Alerts (${categoryCounts.alerts_early_access})`,
                        mobileLabel: `Alerts (${categoryCounts.alerts_early_access})`
                      },
                      {
                        id: 'membership',
                        label: `Membership (${categoryCounts.membership_plans})`,
                        mobileLabel: `Member (${categoryCounts.membership_plans})`
                      },
                      {
                        id: 'ads_jobs',
                        label: `Ads & Jobs (${
                          categoryCounts.ads_campaigns +
                          enabledAdPlacements.length +
                          categoryCounts.job_posting +
                          enabledJobTiers.length
                        })`,
                        mobileLabel: `Ads & Jobs`
                      },
                      {
                        id: 'cv_tools',
                        label: `CV Tools (${categoryCounts.cv_career + paidCvTools.length})`,
                        mobileLabel: `CV Tools`
                      }
                    ] as Array<{ id: ModalHubFilterTab; label: string; mobileLabel: string }>
                  ).map((tab) => {
                    const isActive = hubFilterTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setHubFilterTab(tab.id)}
                        className={`flex-1 sm:flex-initial py-1 px-2.5 rounded-lg text-[10px] sm:text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap text-center shrink-0 tabular-nums ${
                          isActive
                            ? 'bg-emerald-500 text-slate-950 font-black shadow-sm'
                            : 'text-slate-300 hover:text-white hover:bg-slate-900'
                        }`}
                      >
                        <span className="sm:hidden">{tab.mobileLabel}</span>
                        <span className="hidden sm:inline">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>



                {/* Highlighted All-in-One Mega Packages Placed Prominently Above Category Cards */}
                {megaPackagesSummary.count > 0 && renderMegaPackagesHighlight()}

                <div
                  className={`grid gap-2 sm:gap-2.5 ${
                    hubFilterTab === 'all' || hubFilterTab === 'ads_jobs'
                      ? 'grid-cols-1 sm:grid-cols-2'
                      : 'grid-cols-1'
                  }`}
                >
                  {/* 1. Subscriptions & Alerts (Only Admin-Enabled Channels) */}
                  {(hubFilterTab === 'all' || hubFilterTab === 'subscriptions_alerts') && (
                    <div
                      className={`p-2.5 sm:p-3 rounded-xl bg-slate-950/85 border ${CATEGORY_META.alerts_early_access.accent} flex flex-col justify-between gap-2 transition-all hover:bg-slate-950`}
                    >
                      <div
                        onClick={() => handleOpenCategory('alerts_early_access')}
                        className="space-y-1 cursor-pointer group"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center shrink-0">
                              {CATEGORY_META.alerts_early_access.icon}
                            </div>
                            <h3 className="text-xs sm:text-sm font-bold text-white truncate group-hover:text-emerald-300 transition-colors">
                              {CATEGORY_META.alerts_early_access.title}
                            </h3>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[10px] font-mono font-bold text-emerald-400 tabular-nums">
                              {categoryCounts.alerts_early_access} Plans
                            </span>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-300 group-hover:translate-x-0.5 transition-all" />
                          </div>
                        </div>
                        <p className="text-[10px] sm:text-[11px] text-slate-400 line-clamp-1 leading-snug">
                          {enabledAlertChannels.length > 0
                            ? `${enabledAlertChannels.map((c) => c.label).join(', ')} instant job alert subscriptions.`
                            : 'Instant job alert channels configured by Admin.'}
                        </p>
                      </div>

                      {enabledAlertChannels.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t border-slate-800/80">
                          {enabledAlertChannels.map((ch) => {
                            const hasActiveChannel = activeSnapshot.activeItems.some(
                              (item) => item.featureId === ch.featureId
                            );
                            return (
                              <button
                                key={ch.id}
                                type="button"
                                onClick={() =>
                                  handleOpenCategory('alerts_early_access', { alertSub: ch.id })
                                }
                                className={`px-2 py-0.5 rounded-md text-[9px] sm:text-[10px] font-semibold transition-colors cursor-pointer truncate tabular-nums border ${
                                  hasActiveChannel
                                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/20'
                                    : 'bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300'
                                }`}
                              >
                                {ch.label} ({ch.count})
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 2. Membership Plans (Early Access & Premium Membership) */}
                  {(hubFilterTab === 'all' || hubFilterTab === 'membership') && (
                    <div
                      className={`p-2.5 sm:p-3 rounded-xl bg-slate-950/85 border ${CATEGORY_META.membership_plans.accent} flex flex-col justify-between gap-2 transition-all hover:bg-slate-950`}
                    >
                      <div
                        onClick={() => handleOpenCategory('membership_plans')}
                        className="space-y-1 cursor-pointer group"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center justify-center shrink-0">
                              {CATEGORY_META.membership_plans.icon}
                            </div>
                            <h3 className="text-xs sm:text-sm font-bold text-white truncate group-hover:text-amber-300 transition-colors">
                              {CATEGORY_META.membership_plans.title}
                            </h3>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[10px] font-mono font-bold text-amber-300 tabular-nums">
                              {categoryCounts.membership_plans} Plans
                            </span>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-amber-300 group-hover:translate-x-0.5 transition-all" />
                          </div>
                        </div>
                        <p className="text-[10px] sm:text-[11px] text-slate-400 line-clamp-1 leading-snug">
                          Unlock Early Access job feeds &amp; Candidate Premium Membership perks.
                        </p>
                      </div>

                      {enabledMembershipOptions.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t border-slate-800/80">
                          {enabledMembershipOptions.map((opt) => {
                            const hasActiveMembership = activeSnapshot.activeItems.some(
                              (item) => item.featureId === opt.id
                            );
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  handleOpenCategory('membership_plans', { membershipSub: opt.id })
                                }
                                className={`px-2 py-0.5 rounded-md text-[9px] sm:text-[10px] font-semibold transition-colors cursor-pointer truncate tabular-nums border ${
                                  hasActiveMembership
                                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/20'
                                    : 'bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300'
                                }`}
                              >
                                {opt.label} ({opt.count})
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 3. Ads, Banners & Campaigns */}
                  {(hubFilterTab === 'all' || hubFilterTab === 'ads_jobs') && (
                    <div
                      className={`p-2.5 sm:p-3 rounded-xl bg-slate-950/85 border ${CATEGORY_META.ads_campaigns.accent} flex flex-col justify-between gap-2 transition-all hover:bg-slate-950`}
                    >
                      <div
                        onClick={() => handleOpenCategory('ads_campaigns', { adSub: 'all' })}
                        className="space-y-1 cursor-pointer group"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center justify-center shrink-0">
                              {CATEGORY_META.ads_campaigns.icon}
                            </div>
                            <h3 className="text-xs sm:text-sm font-bold text-white truncate group-hover:text-amber-300 transition-colors">
                              {CATEGORY_META.ads_campaigns.title}
                            </h3>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[10px] font-mono font-bold text-amber-300 tabular-nums">
                              {enabledAdPlacements.length + categoryCounts.ads_campaigns} Options
                            </span>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-amber-300 group-hover:translate-x-0.5 transition-all" />
                          </div>
                        </div>
                        <p className="text-[10px] sm:text-[11px] text-slate-400 line-clamp-1 leading-snug">
                          Promote jobs or brands across portal placements &amp; broadcasts.
                        </p>
                      </div>

                      {enabledAdPlacements.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t border-slate-800/80">
                          {enabledAdPlacements.map((pl) => (
                            <button
                              key={pl.id}
                              type="button"
                              onClick={() => handleOpenCategory('ads_campaigns', { placementId: pl.id })}
                              className={`px-2 py-0.5 rounded-md text-[9px] sm:text-[10px] font-semibold transition-colors cursor-pointer truncate tabular-nums border ${
                                selectedPlacementId === pl.id
                                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                                  : 'bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300'
                              }`}
                              title={pl.name}
                            >
                              {getPlacementShortLabel(pl.id, pl.name)} ({adPlacementCounts[pl.id] ?? pl.durationOptions.length})
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 4. Job Posting Plans */}
                  {(hubFilterTab === 'all' || hubFilterTab === 'ads_jobs') && (
                    <div
                      className={`p-2.5 sm:p-3 rounded-xl bg-slate-950/85 border ${CATEGORY_META.job_posting.accent} flex flex-col justify-between gap-2 transition-all hover:bg-slate-950`}
                    >
                      <div
                        onClick={() => handleOpenCategory('job_posting', { jobTier: 'all' })}
                        className="space-y-1 cursor-pointer group"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-sky-500/10 border border-sky-500/25 flex items-center justify-center shrink-0">
                              {CATEGORY_META.job_posting.icon}
                            </div>
                            <h3 className="text-xs sm:text-sm font-bold text-white truncate group-hover:text-sky-300 transition-colors">
                              {CATEGORY_META.job_posting.title}
                            </h3>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[10px] font-mono font-bold text-sky-300 tabular-nums">
                              {enabledJobTiers.length + categoryCounts.job_posting} Options
                            </span>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-sky-300 group-hover:translate-x-0.5 transition-all" />
                          </div>
                        </div>
                        <p className="text-[10px] sm:text-[11px] text-slate-400 line-clamp-1 leading-snug">
                          Reach active candidates with admin-enabled priority &amp; bundle tiers.
                        </p>
                      </div>

                      {enabledJobTiers.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t border-slate-800/80">
                          {enabledJobTiers.map((tier) => (
                            <button
                              key={tier.id}
                              type="button"
                              onClick={() =>
                                handleOpenCategory('job_posting', { jobTier: tier.priorityTier })
                              }
                              className="px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[9px] sm:text-[10px] font-semibold text-slate-300 transition-colors cursor-pointer truncate tabular-nums"
                              title={`${tier.name} — ${tier.feePkr > 0 ? `PKR ${tier.feePkr.toLocaleString()}` : 'Free'}`}
                            >
                              {JOB_TIER_MAP[tier.id]?.shortLabel || tier.name} ({jobTierOptionCounts[tier.priorityTier] ?? 1})
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 5. CV Builder & Career Tools */}
                  {(hubFilterTab === 'all' || hubFilterTab === 'cv_tools') && (
                    <div
                      className={`p-2.5 sm:p-3 rounded-xl bg-slate-950/85 border ${CATEGORY_META.cv_career.accent} flex flex-col justify-between gap-2 transition-all hover:bg-slate-950 cursor-pointer ${
                        hubFilterTab === 'all' ? 'sm:col-span-2' : ''
                      }`}
                      onClick={() => handleOpenCategory('cv_career')}
                    >
                      <div className="space-y-1 group">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-indigo-500/10 border border-indigo-500/25 flex items-center justify-center shrink-0">
                              {CATEGORY_META.cv_career.icon}
                            </div>
                            <h3 className="text-xs sm:text-sm font-bold text-white truncate group-hover:text-indigo-300 transition-colors">
                              {CATEGORY_META.cv_career.title}
                            </h3>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[10px] font-mono font-bold text-indigo-300 tabular-nums">
                              {categoryCounts.cv_career + paidCvTools.length > 0
                                ? `${categoryCounts.cv_career + paidCvTools.length} Options`
                                : 'Free Builder'}
                            </span>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-300 group-hover:translate-x-0.5 transition-all" />
                          </div>
                        </div>
                        <p className="text-[10px] sm:text-[11px] text-slate-400 line-clamp-1 leading-snug">
                          ATS resume export quotas, premium CV templates &amp; watermark-free access.
                        </p>
                      </div>

                      <div className="flex items-center justify-between pt-1.5 border-t border-slate-800/80 text-[10px] font-mono tabular-nums text-slate-400">
                        <span>{[
                          categoryCounts.cv_career > 0 ? `${categoryCounts.cv_career} Plans` : null,
                          paidCvTools.length > 0 ? `${paidCvTools.length} Tools` : null
                        ].filter(Boolean).join(' · ') || 'Free CV Tools'}</span>
                        <span className="text-indigo-400 font-bold">Explore CV Plans →</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )
          ) : stage === 'plans' ? (
            /* STAGE 2: PLANS & OPTIONS FOR SELECTED CATEGORY */
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage('');
                    setStage('categories');
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>All Categories</span>
                </button>
                <div className="flex items-center gap-1.5 text-xs font-bold text-white truncate">
                  {CATEGORY_META[selectedCategory].icon}
                  <span className="truncate">{CATEGORY_META[selectedCategory].title}</span>
                </div>
              </div>


              {/* Placement Category Filter Bar inside Ads, Banners & Campaigns */}
              {selectedCategory === 'ads_campaigns' && !initialPlacement && enabledAdPlacements.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 p-1.5 rounded-2xl bg-slate-950 border border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPlacementId(undefined);
                      setAdSubOption('all');
                    }}
                    className={`py-1.5 px-2.5 rounded-xl text-[10px] sm:text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                      !selectedPlacementId
                        ? 'bg-amber-500 text-slate-950 font-bold'
                        : 'text-slate-300 hover:text-white hover:bg-slate-900'
                    }`}
                  >
                    All ({categoryCounts.ads_campaigns + enabledAdPlacements.reduce((sum, p) => sum + p.durationOptions.length, 0)})
                  </button>
                  {enabledAdPlacements.map((pl) => {
                    const isActivePlacement = selectedPlacementId === pl.id;
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => {
                          setSelectedPlacementId(pl.id);
                          setAdSubOption('all');
                        }}
                        className={`py-1.5 px-2.5 rounded-xl text-[10px] sm:text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                          isActivePlacement
                            ? 'bg-amber-500 text-slate-950 font-bold'
                            : 'text-slate-300 hover:text-white hover:bg-slate-900'
                        }`}
                      >
                        {getPlacementShortLabel(pl.id, pl.name)} ({adPlacementCounts[pl.id] ?? pl.durationOptions.length})
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Category & Alert Channel Filter Bar inside All Admin-Enabled Plans */}
              {selectedCategory === 'all_enabled' && (
                <div className="flex flex-wrap items-center gap-1 p-1.5 rounded-2xl bg-slate-950 border border-slate-800">
                  {(
                    [
                      { id: 'all', label: `All (${eligiblePackages.length})`, show: true },
                      {
                        id: 'alerts_early_access',
                        label: `Alerts (${categoryCounts.alerts_early_access})`,
                        show: categoryCounts.alerts_early_access > 0 || enabledAlertChannels.length > 0
                      },
                      ...enabledAlertChannels.map((ch) => ({
                        id: ch.id as AllEnabledSubFilter,
                        label: `${ch.label} (${ch.count})`,
                        show: true
                      })),
                      {
                        id: 'membership_plans',
                        label: `Membership (${categoryCounts.membership_plans})`,
                        show: categoryCounts.membership_plans > 0
                      },
                      {
                        id: 'ads_campaigns',
                        label: `Ads (${categoryCounts.ads_campaigns})`,
                        show: categoryCounts.ads_campaigns > 0
                      },
                      {
                        id: 'job_posting',
                        label: `Jobs (${categoryCounts.job_posting})`,
                        show: categoryCounts.job_posting > 0
                      },
                      {
                        id: 'cv_career',
                        label: `CV (${categoryCounts.cv_career})`,
                        show: categoryCounts.cv_career > 0
                      },
                      {
                        id: 'mega_packages',
                        label: `Mega (${categoryCounts.mega_packages})`,
                        show: categoryCounts.mega_packages > 0
                      }
                    ] as Array<{ id: AllEnabledSubFilter; label: string; show: boolean }>
                  )
                    .filter((opt) => opt.show)
                    .map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAllSubFilter(opt.id)}
                        className={`py-1.5 px-2.5 rounded-xl text-[10px] sm:text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                          allSubFilter === opt.id
                            ? 'bg-emerald-500 text-slate-950 font-bold'
                            : 'text-slate-300 hover:text-white hover:bg-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                </div>
              )}

              {/* Active Alert Subscriptions Only (2-per-row compact cards with detail dropdowns; never render non-active summary rows) */}
              {selectedCategory === 'alerts_early_access' && enabledAlertChannels.length > 0 && (() => {
                const activeAlertItems = enabledAlertChannels
                  .map((ch) => {
                    const activeItem = activeSnapshot.activeItems.find((item) => item.featureId === ch.featureId);
                    return activeItem ? { ch, activeItem } : null;
                  })
                  .filter(Boolean) as Array<{
                    ch: (typeof enabledAlertChannels)[number];
                    activeItem: (typeof activeSnapshot.activeItems)[number];
                  }>;

                return (
                  <div className="space-y-2.5">
                    {activeAlertItems.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {activeAlertItems.map(({ ch, activeItem }) => {
                          const cardKey = `alert:${ch.featureId}`;
                          const isExpanded = expandedActiveCardIds.includes(cardKey);
                          const rawEnt = currentUser?.subscriptionEntitlements?.[ch.featureId];
                          const startMs = Date.parse(String(rawEnt?.grantedAt || currentUser?.activationDate || ''));
                          const endMs = Date.parse(String(rawEnt?.expiresAt || currentUser?.subscriptionExpiresAt || currentUser?.expiryDate || ''));
                          const totalSpan = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs ? endMs - startMs : null;
                          const remainingMs = Number.isFinite(endMs) ? Math.max(0, endMs - Date.now()) : null;
                          const progressPct =
                            totalSpan && remainingMs !== null
                              ? Math.min(100, Math.max(5, Math.round((remainingMs / totalSpan) * 100)))
                              : activeItem.daysRemaining !== null
                              ? Math.min(100, Math.max(8, Math.round((activeItem.daysRemaining / 30) * 100)))
                              : 100;
                          const tierTitle =
                            activeSnapshot.planName && activeSnapshot.planName !== 'Free Member'
                              ? `${ch.catalogLabel || `${ch.label} Alerts`} (${activeSnapshot.planName})`
                              : ch.catalogLabel || `${ch.label} Alerts`;

                          return (
                            <div
                              key={cardKey}
                              className="rounded-xl border border-emerald-500/35 bg-emerald-500/[0.06] overflow-hidden"
                            >
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => toggleExpandedActiveCard(cardKey)}
                                className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-emerald-500/[0.08] transition-colors"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-white truncate">{tierTitle}</div>
                                  <div className="text-[10px] font-mono text-emerald-300 tabular-nums mt-0.5">
                                    Active · {activeItem.daysRemaining !== null ? `${activeItem.daysRemaining}d left` : 'Ongoing'}
                                  </div>
                                </div>
                                <ChevronDown
                                  className={`w-4 h-4 text-emerald-300 shrink-0 transition-transform duration-200 ${
                                    isExpanded ? 'rotate-180' : ''
                                  }`}
                                />
                              </button>

                              {isExpanded && (
                                <div className="px-3 pb-3 pt-2 border-t border-emerald-500/20 space-y-2 text-[11px] bg-slate-950/60">
                                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono tabular-nums">
                                    <div>
                                      <span className="text-[10px] text-slate-400 block">Start Date</span>
                                      <span className="text-slate-100 font-semibold">{activeItem.startedAtText || 'Active'}</span>
                                    </div>
                                    <div>
                                      <span className="text-[10px] text-slate-400 block">End Date</span>
                                      <span className="text-slate-100 font-semibold">{activeItem.expiresAtText || 'Ongoing'}</span>
                                    </div>
                                    <div>
                                      <span className="text-[10px] text-slate-400 block">Remaining</span>
                                      <span className="text-emerald-300 font-bold">
                                        {activeItem.daysRemaining !== null ? `${activeItem.daysRemaining} days left` : 'Ongoing'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[10px] text-slate-400 block">Status / Quota</span>
                                      <span className="text-sky-300 font-semibold">{activeItem.quotaText || 'Active & Running'}</span>
                                    </div>
                                  </div>

                                  <div className="space-y-1">
                                    <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono tabular-nums">
                                      <span>Cycle Remaining</span>
                                      <span className="text-emerald-300 font-bold">{progressPct}%</span>
                                    </div>
                                    <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                                      <div
                                        className="h-full rounded-full bg-emerald-400 transition-all"
                                        style={{ width: `${progressPct}%` }}
                                      />
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div
                      className={`grid gap-1 p-1 rounded-2xl bg-slate-950 border border-slate-800 ${
                        enabledAlertChannels.length === 1
                          ? 'grid-cols-2'
                          : enabledAlertChannels.length === 2
                          ? 'grid-cols-3'
                          : 'grid-cols-4'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setAlertSubOption('all')}
                        className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer truncate tabular-nums ${
                          alertSubOption === 'all'
                            ? 'bg-emerald-500 text-slate-950 font-bold'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        All ({categoryCounts.alerts_early_access})
                      </button>
                      {enabledAlertChannels.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => setAlertSubOption(ch.id)}
                          className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer truncate tabular-nums ${
                            alertSubOption === ch.id
                              ? 'bg-emerald-500 text-slate-950 font-bold'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          {ch.label} ({ch.count})
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {pricingData?.availabilityNotices && (() => {
                const registered = pricingData.availabilityNotices.services || {};
                const dynamicFeatureIds = Array.from(new Set(
                  (packagesBeforeDurationFilter || []).flatMap((pkg: any) => Array.isArray(pkg.featureIds) ? pkg.featureIds.map(String) : [])
                )).filter((id: string) => Boolean(registered[id]));
                const channelFeatureIds = alertSubOption === 'all'
                  ? []
                  : dynamicFeatureIds.filter((id: string) => id === `${alertSubOption}_alerts` || id.startsWith(`${alertSubOption}_`));
                const allEnabledNoticeIds = allSubFilter === 'alerts_early_access'
                  ? (alertSubOption === 'all' ? [] : [`${alertSubOption}_alerts`])
                  : allSubFilter === 'ads_campaigns'
                    ? dynamicFeatureIds.filter((id: string) => id.startsWith('ad_placement_')).concat(['advertisements'])
                    : allSubFilter === 'job_posting'
                      ? ['job_posting']
                      : allSubFilter === 'membership_plans'
                        ? ['premium_membership']
                        : allSubFilter === 'cv_career'
                          ? ['cv_builder']
                          : (['whatsapp', 'email', 'sms'].includes(String(allSubFilter)) ? [`${allSubFilter}_alerts`] : []);
                const noticeIds = selectedCategory === 'ads_campaigns'
                  ? (selectedPlacementId
                      ? [`ad_placement_${selectedPlacementId}`]
                      : ['advertisements'])
                  : selectedCategory === 'alerts_early_access'
                    ? channelFeatureIds
                    : selectedCategory === 'job_posting'
                      ? ['job_posting', ...dynamicFeatureIds]
                      : selectedCategory === 'membership_plans'
                        ? ['premium_membership', ...dynamicFeatureIds]
                        : selectedCategory === 'cv_career'
                          ? ['cv_builder', ...dynamicFeatureIds]
                          : selectedCategory === 'all_enabled'
                            ? allEnabledNoticeIds
                            : selectedCategory === 'mega_packages'
                              ? []
                              : dynamicFeatureIds;
                const uniqueIds = Array.from(new Set(noticeIds)).filter((id: string) => Boolean(registered[id]));
                return uniqueIds.length > 0 ? (
                  <div className="space-y-2">
                    {uniqueIds.map((id: string) => (
                      <ServiceAvailabilityNotice key={id} config={pricingData.availabilityNotices} serviceId={id} location="allPackages" compact />
                    ))}
                  </div>
                ) : null;
              })()}

              {/* Active Membership Plans Only (2-per-row compact cards with detail dropdowns; never render Not Active cards) */}
              {selectedCategory === 'membership_plans' && (() => {
                const activeMembershipItems = activeSnapshot.activeItems.filter(
                  (i) => i.featureId === 'early_access' || i.featureId === 'candidate_premium_membership'
                );
                if (activeMembershipItems.length === 0) return null;

                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {activeMembershipItems.map((item) => {
                      const cardKey = `membership:${item.featureId}`;
                      const isExpanded = expandedActiveCardIds.includes(cardKey);
                      const rawEnt = currentUser?.subscriptionEntitlements?.[item.featureId];
                      const startMs = Date.parse(String(rawEnt?.grantedAt || currentUser?.activationDate || ''));
                      const endMs = Date.parse(String(rawEnt?.expiresAt || currentUser?.subscriptionExpiresAt || currentUser?.expiryDate || ''));
                      const totalSpan = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs ? endMs - startMs : null;
                      const remainingMs = Number.isFinite(endMs) ? Math.max(0, endMs - Date.now()) : null;
                      const progressPct =
                        totalSpan && remainingMs !== null
                          ? Math.min(100, Math.max(5, Math.round((remainingMs / totalSpan) * 100)))
                          : item.daysRemaining !== null
                          ? Math.min(100, Math.max(8, Math.round((item.daysRemaining / 30) * 100)))
                          : 100;

                      return (
                        <div
                          key={cardKey}
                          className="rounded-xl border border-emerald-500/35 bg-emerald-500/[0.06] overflow-hidden"
                        >
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => toggleExpandedActiveCard(cardKey)}
                            className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-emerald-500/[0.08] transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">{item.label}</div>
                              <div className="text-[10px] font-mono text-emerald-300 tabular-nums mt-0.5">
                                Active · {item.daysRemaining !== null ? `${item.daysRemaining}d left` : 'Ongoing'}
                              </div>
                            </div>
                            <ChevronDown
                              className={`w-4 h-4 text-emerald-300 shrink-0 transition-transform duration-200 ${
                                isExpanded ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {isExpanded && (
                            <div className="px-3 pb-3 pt-2 border-t border-emerald-500/20 space-y-2 text-[11px] bg-slate-950/60">
                              <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono tabular-nums">
                                <div>
                                  <span className="text-[10px] text-slate-400 block">Start Date</span>
                                  <span className="text-slate-100 font-semibold">{item.startedAtText || 'Active'}</span>
                                </div>
                                <div>
                                  <span className="text-[10px] text-slate-400 block">End Date</span>
                                  <span className="text-slate-100 font-semibold">{item.expiresAtText || 'Ongoing'}</span>
                                </div>
                                <div>
                                  <span className="text-[10px] text-slate-400 block">Remaining</span>
                                  <span className="text-emerald-300 font-bold">
                                    {item.daysRemaining !== null ? `${item.daysRemaining} days left` : 'Ongoing'}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[10px] text-slate-400 block">Plan Status</span>
                                  <span className="text-emerald-300 font-semibold">
                                    {activeSnapshot.planName && activeSnapshot.planName !== 'Free Member'
                                      ? activeSnapshot.planName
                                      : 'Active'}
                                  </span>
                                </div>
                              </div>

                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono tabular-nums">
                                  <span>Cycle Remaining</span>
                                  <span className="text-emerald-300 font-bold">{progressPct}%</span>
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-emerald-400 transition-all"
                                    style={{ width: `${progressPct}%` }}
                                  />
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Sub-Option Filter inside Membership Plans */}
              {selectedCategory === 'membership_plans' && enabledMembershipOptions.length > 0 && (
                <div
                  className={`grid gap-1 p-1 rounded-2xl bg-slate-950 border border-slate-800 ${
                    enabledMembershipOptions.length === 1 ? 'grid-cols-2' : 'grid-cols-3'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setMembershipSubOption('all')}
                    className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer truncate tabular-nums ${
                      membershipSubOption === 'all'
                        ? 'bg-emerald-500 text-slate-950 font-bold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    All ({categoryCounts.membership_plans})
                  </button>
                  {enabledMembershipOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMembershipSubOption(opt.id)}
                      className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer truncate tabular-nums ${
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

              {/* Sub-Option Filter inside Job Posting Plans */}
              {selectedCategory === 'job_posting' && enabledJobTiers.length > 1 && (
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-slate-950 border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setJobTierFilter('all')}
                    className={`py-1.5 px-2.5 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                      jobTierFilter === 'all'
                        ? 'bg-sky-500 text-slate-950 font-bold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    All ({enabledJobTiers.length + categoryCounts.job_posting})
                  </button>
                  {enabledJobTiers.map((tier) => (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => {
                        setJobTierFilter(tier.priorityTier);
                        setSelectedJobTierId(tier.priorityTier);
                      }}
                      className={`py-1.5 px-2.5 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                        jobTierFilter === tier.priorityTier
                          ? 'bg-sky-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {JOB_TIER_MAP[tier.id]?.shortLabel || tier.name} ({jobTierOptionCounts[tier.priorityTier] ?? 1})
                    </button>
                  ))}
                </div>
              )}

              {/* Dynamic Duration / Billing Cycle Filter (Recognized from Enabled Packages) */}
              {durationFilterOptions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-[10px] font-semibold text-slate-400 mr-1">Duration:</span>
                  {durationFilterOptions.map((opt) => (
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

              {/* Early Access Schedule Info Banner inside Membership */}
              {selectedCategory === 'membership_plans' && pricingData?.earlyAccess?.enabled && (
                <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-slate-300 flex items-center justify-between gap-2">
                  <span>
                    <strong className="text-emerald-400">Early Access Window:</strong>{' '}
                    {pricingData.earlyAccess.description || 'Access selected jobs before public release.'}
                  </span>
                  <span className="font-mono font-bold text-amber-300 shrink-0 tabular-nums">
                    {Number(pricingData.earlyAccess.durationHours || 24)}h Early
                  </span>
                </div>
              )}

              {/* Selectable Subscription Packages & Add-ons for Chosen Category */}
              {filteredCategoryPackages.length > 0 ? (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 tabular-nums">
                    Available Plans &amp; Packages ({filteredCategoryPackages.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {filteredCategoryPackages.map(renderPlanCard)}
                  </div>
                </div>
              ) : selectedCategory === 'all_enabled' ||
                selectedCategory === 'alerts_early_access' ||
                selectedCategory === 'membership_plans' ||
                selectedCategory === 'mega_packages' ? (
                <div className="p-6 rounded-xl bg-slate-950 border border-slate-800 text-center text-xs text-slate-400">
                  {durationFilter !== 'all' || alertSubOption !== 'all' || membershipSubOption !== 'all' || allSubFilter !== 'all'
                    ? 'No plans match the selected filter. Try switching to All.'
                    : 'No plans are currently enabled by Admin in this section.'}
                </div>
              ) : null}

              {/* Category-Specific Live Pay-Per-Use Placements (Ads, Banners, Advertisements) */}
              {selectedCategory === 'ads_campaigns' && (
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-white">
                        {selectedPlacementInfo
                          ? selectedPlacementInfo.name
                          : initialPlacement
                          ? getPlacementDisplayName(initialPlacement as AdPlacement)
                          : 'Ad Placements & Duration Packages'}
                      </div>
                      <p className="text-[10px] text-slate-400">
                        {selectedPlacementInfo
                          ? 'Showing admin-enabled packages and duration options for this placement.'
                          : 'Select any placement and choose an Admin-configured duration package to buy & launch.'}
                      </p>
                    </div>
                    {onNavigateToCampaigns && selectedPlacementInfo?.durationOptions.length ? (
                      <button
                        type="button"
                        onClick={() => {
                          const selectedIsAvailable = selectedPlacementInfo.durationOptions.some((item: any) => item.id === selectedCampaignDurationPresetId);
                          const packageId = selectedIsAvailable ? selectedCampaignDurationPresetId : selectedPlacementInfo.durationOptions[0].id;
                          handleBuyCampaign(selectedPlacementInfo.id, packageId);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        {currentUser?.id ? 'Buy & Launch Ad →' : 'Sign In & Buy →'}
                      </button>
                    ) : initialPlacement ? (
                      <span className="rounded-lg border border-amber-500/30 px-3 py-1.5 text-[10px] font-bold text-amber-200 shrink-0">
                        No Package
                      </span>
                    ) : null}
                  </div>

                  {initialPlacement && selectedPlacementInfo ? (
                    <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[10px] font-black uppercase tracking-wide text-amber-300">Selected Ad Placement</div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-white">{selectedPlacementInfo.name}</span>
                            {selectedPlacementInfo.badge && (
                              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[9px] font-bold text-amber-200">{selectedPlacementInfo.badge}</span>
                            )}
                          </div>
                          {selectedPlacementInfo.description && (
                            <p className="mt-1 text-[10px] leading-snug text-slate-300">{selectedPlacementInfo.description}</p>
                          )}
                        </div>
                      </div>
                      {selectedPlacementInfo.durationOptions.length > 0 ? (
                        <div className="mt-3 space-y-1.5">
                          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Admin-enabled packages</div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {selectedPlacementInfo.durationOptions.map((duration: any) => {
                              const isChosen = selectedCampaignDurationPresetId === duration.id;
                              return (
                                <button
                                  type="button"
                                  key={duration.id}
                                  onClick={() => setSelectedCampaignDurationPresetId(duration.id)}
                                  className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition cursor-pointer ${
                                    isChosen
                                      ? 'border-emerald-400/70 bg-emerald-500/10'
                                      : 'border-slate-800/80 bg-slate-950/70 hover:border-slate-700'
                                  }`}
                                >
                                  <span className="min-w-0">
                                    <span className="block text-[11px] font-bold text-white">{duration.label}</span>
                                    {duration.subLabel && <span className="block text-[9px] text-slate-400">{duration.subLabel}</span>}
                                    {duration.badge && (
                                      <span className="mt-0.5 inline-block rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[8px] font-bold text-emerald-300">
                                        {duration.badge}
                                      </span>
                                    )}
                                  </span>
                                  <span className="shrink-0 text-right font-mono tabular-nums">
                                    <span className="block text-[11px] font-black text-emerald-300">
                                      {duration.isFreeOverride || duration.pricePkr === 0
                                        ? 'Free'
                                        : `PKR ${Number(duration.pricePkr || 0).toLocaleString()}`}
                                    </span>
                                    <span className="block text-[9px] font-semibold text-slate-400">
                                      {isChosen ? 'Selected' : 'Select'}
                                    </span>
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : (
                        <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[10px] text-amber-200">
                          No packages are currently enabled by the administrator for this ad placement.
                        </p>
                      )}
                    </div>
                  ) : initialPlacement ? (
                    <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2.5 text-[11px] text-amber-200">
                      This ad placement is currently disabled or has no active packages configured by the administrator.
                    </p>
                  ) : filteredPlacementsForAdSubOption.length === 0 ? (
                    <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2.5 text-[11px] text-amber-200">
                      No ad placements are currently enabled under this filter.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {filteredPlacementsForAdSubOption.map((pl) => {
                        const isExpanded = effectivePlacementId === pl.id;
                        const minPrice = pl.durationOptions.length
                          ? Math.min(...pl.durationOptions.map((d: any) => Number(d.pricePkr || 0)))
                          : null;
                        const activeDurationId =
                          isExpanded && pl.durationOptions.some((d: any) => d.id === selectedCampaignDurationPresetId)
                            ? selectedCampaignDurationPresetId
                            : pl.durationOptions[0]?.id;

                        return (
                          <div
                            key={pl.id}
                            className={`relative rounded-xl border transition-colors ${
                              isExpanded
                                ? 'border-amber-400/60 bg-amber-400/[0.06]'
                                : 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                            }`}
                          >
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => setSelectedPlacementId(isExpanded ? undefined : pl.id)}
                              className="w-full p-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span className="text-xs font-bold text-white truncate">{pl.name}</span>
                                  {pl.badge && (
                                    <span className="text-[10px] font-semibold text-amber-300">
                                      · {pl.badge}
                                    </span>
                                  )}
                                  <span
                                    className={`text-[10px] font-bold font-mono tabular-nums ${
                                      pl.durationOptions.length > 0 ? 'text-emerald-300' : 'text-slate-400'
                                    }`}
                                    title={`${pl.durationOptions.length} active plan${pl.durationOptions.length === 1 ? '' : 's'} available`}
                                  >
                                    · {pl.durationOptions.length} {pl.durationOptions.length === 1 ? 'Option' : 'Options'}
                                  </span>
                                </div>
                                {pl.description && (
                                  <div className="text-[10px] text-slate-400 truncate mt-0.5">{pl.description}</div>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-mono font-bold text-emerald-400 text-[10px] tabular-nums text-right">
                                  {pl.durationOptions.length > 0
                                    ? minPrice === 0
                                      ? 'From Free'
                                      : `From PKR ${Number(minPrice || 0).toLocaleString()}`
                                    : 'No package'}
                                </span>
                                <span
                                  className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors ${
                                    isExpanded
                                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                                      : 'bg-slate-800/90 border-slate-700 text-slate-300'
                                  }`}
                                >
                                  <ChevronDown
                                    className={`w-4 h-4 transition-transform duration-200 ${
                                      isExpanded ? 'rotate-180' : ''
                                    }`}
                                  />
                                </span>
                              </div>
                            </button>

                            {isExpanded && (
                              <div className="px-2.5 pb-2.5 pt-2 border-t border-slate-800/80 space-y-2">
                                {pl.durationOptions.length > 0 ? (
                                  <>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                      {pl.durationOptions.map((duration: any) => {
                                        const isChosen = activeDurationId === duration.id;
                                        return (
                                          <button
                                            type="button"
                                            key={duration.id}
                                            onClick={() => setSelectedCampaignDurationPresetId(duration.id)}
                                            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition cursor-pointer ${
                                              isChosen
                                                ? 'border-emerald-400/70 bg-emerald-500/10'
                                                : 'border-slate-800 bg-slate-950/80 hover:border-slate-700'
                                            }`}
                                          >
                                            <span className="min-w-0">
                                              <span className="block text-[11px] font-bold text-white">{duration.label}</span>
                                              {duration.subLabel && (
                                                <span className="block text-[9px] text-slate-400">{duration.subLabel}</span>
                                              )}
                                              {duration.badge && (
                                                <span className="mt-0.5 inline-block rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[8px] font-bold text-emerald-300">
                                                  {duration.badge}
                                                </span>
                                              )}
                                            </span>
                                            <span className="shrink-0 text-right font-mono tabular-nums">
                                              <span className="block text-[11px] font-black text-emerald-300">
                                                {duration.isFreeOverride || duration.pricePkr === 0
                                                  ? 'Free'
                                                  : `PKR ${Number(duration.pricePkr || 0).toLocaleString()}`}
                                              </span>
                                              <span className="block text-[9px] font-semibold text-slate-400">
                                                {isChosen ? 'Selected' : 'Select'}
                                              </span>
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                    {onNavigateToCampaigns && (
                                      <button
                                        type="button"
                                        onClick={() => handleBuyCampaign(pl.id, activeDurationId)}
                                        className="w-full py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                                      >
                                        <span>{currentUser?.id ? 'Buy Package & Create Ad →' : 'Sign In & Buy Package →'}</span>
                                      </button>
                                    )}
                                  </>
                                ) : (
                                  <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[10px] text-amber-200">
                                    No packages are currently enabled by the administrator for this ad placement.
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Category-Specific Single Job Posting Rates */}
              {selectedCategory === 'job_posting' && filteredJobTiers.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-white">Job Posting Packages &amp; Rates</div>
                      <p className="text-[10px] text-slate-400">
                        Select any tier below to buy &amp; post your job immediately.
                      </p>
                    </div>
                    {onNavigateToPostJob && (
                      <button
                        type="button"
                        onClick={() => handleBuyJobTier(selectedJobTierId)}
                        className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        {currentUser?.id ? 'Buy Tier & Post Job →' : 'Sign In & Post Job →'}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {filteredJobTiers.map((tier) => {
                      const isChosen = selectedJobTierId === tier.priorityTier;
                      return (
                        <div
                          key={tier.id}
                          onClick={() => setSelectedJobTierId(tier.priorityTier)}
                          className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer ${
                            isChosen
                              ? 'border-sky-400 bg-sky-500/10 ring-1 ring-sky-400/40'
                              : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">{tier.name}</div>
                              {tier.badgeText && (
                                <span className="inline-block mt-0.5 text-[9px] font-bold text-sky-300">{tier.badgeText}</span>
                              )}
                              <div className="text-[10px] text-slate-400 leading-snug mt-1">{tier.desc}</div>
                            </div>
                            <div className="text-right shrink-0 font-mono tabular-nums">
                              {Number(tier.originalFeePkr || 0) > Number(tier.feePkr || 0) && <div className="text-[9px] text-slate-500 line-through">PKR {Number(tier.originalFeePkr).toLocaleString()}</div>}
                              <div className="font-black text-emerald-400 text-xs">
                                {tier.feePkr > 0 ? `PKR ${tier.feePkr.toLocaleString()}` : 'Free'}
                              </div>
                              {Number(tier.originalFeePkr || 0) > Number(tier.feePkr || 0) && <div className="text-[9px] text-emerald-300">Save PKR {(Number(tier.originalFeePkr) - Number(tier.feePkr)).toLocaleString()}</div>}
                              <div className="text-[10px] text-slate-400">{tier.days} days</div>
                            </div>
                          </div>

                          {onNavigateToPostJob && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedJobTierId(tier.priorityTier);
                                handleBuyJobTier(tier.priorityTier);
                              }}
                              className={`w-full py-1.5 px-3 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                                isChosen
                                  ? 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                                  : 'bg-slate-800 hover:bg-slate-700 text-white'
                              }`}
                            >
                              <span>{currentUser?.id ? 'Buy Tier & Post Job' : 'Sign In & Post Job'}</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Paid CV Builder Packages & Designer Templates */}
              {selectedCategory === 'cv_career' && paidCvTools.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-white tabular-nums">
                      CV Export Packages &amp; Premium Designs ({paidCvTools.length})
                    </div>
                    {onNavigateToCv && (
                      <button
                        type="button"
                        onClick={onNavigateToCv}
                        className="text-[11px] font-bold text-indigo-300 hover:text-indigo-200 cursor-pointer"
                      >
                        Preview in CV Builder →
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {paidCvTools.map((tool) => (
                      <div
                        key={tool.id}
                        className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col justify-between gap-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">{tool.name}</div>
                            <div className="text-[10px] text-slate-400 mt-0.5">{tool.detailText}</div>
                          </div>
                          <div className="text-right shrink-0 font-mono tabular-nums">
                            <div className="text-xs font-black text-emerald-400">
                              PKR {tool.pricePkr.toLocaleString()}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {tool.durationDays ? `${tool.durationDays}d` : 'Lifetime'}
                            </div>
                          </div>
                        </div>
                        {onNavigateToCv && (
                          <button
                            type="button"
                            onClick={onNavigateToCv}
                            className="w-full py-1.5 px-3 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-200 text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            Unlock in CV Builder →
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* CV Builder Quick Action when viewing CV Career Tools */}
              {selectedCategory === 'cv_career' && onNavigateToCv && (
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2">
                  <div className="text-xs text-slate-300">
                    <strong className="text-white block">Automated ATS CV Builder</strong>
                    <span className="text-[10px] text-slate-400">
                      Build, preview &amp; export professional resumes anytime.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onNavigateToCv}
                    className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                  >
                    Open CV Builder →
                  </button>
                </div>
              )}

              {/* Empty Plans Fallback */}
              {filteredCategoryPackages.length === 0 &&
                !(selectedCategory === 'ads_campaigns' && (initialPlacement || filteredPlacementsForAdSubOption.length > 0)) &&
                !(selectedCategory === 'job_posting' && filteredJobTiers.length > 0) &&
                !(selectedCategory === 'cv_career' && (onNavigateToCv || paidCvTools.length > 0)) && (
                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300">
                  No standalone subscription plans are currently listed under this filter.
                  {megaPackagesSummary.count > 0 ? ' Explore All-in-One Mega Packages below for bundled savings.' : ''}
                </div>
              )}

              {/* Highlighted Mega Packages Section Under Every Category Plan View */}
              {selectedCategory !== 'mega_packages' && megaPackagesSummary.count > 0 && renderMegaPackagesHighlight()}
            </div>
          ) : isLoadingPackages ? (
            <div className="py-10 text-center space-y-2 bg-slate-950 border border-slate-800 rounded-xl">
              <RefreshCw className="w-5 h-5 animate-spin text-emerald-400 mx-auto" />
              <p className="text-xs text-slate-400">Loading selected plan checkout...</p>
            </div>
          ) : (
            /* STAGE 3: CLEAN CHECKOUT FOR SELECTED PLAN */
            <div className="space-y-4">
              {(activePackage || campaignDuration || jobTierOption) && (
                <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                      Selected Plan
                    </div>
                    <div className="text-sm font-bold text-white truncate">{planName}</div>
                    <div className="text-[11px] font-mono text-emerald-400 tabular-nums">
                      PKR {amountPaid.toLocaleString()} · {attachedDepositPlan?.durationDays || 30} days
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage('');
                      setConfirmWalletPay(false);
                      setStage('plans');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Change Plan</span>
                  </button>
                </div>
              )}

              {errorMessage && (
                <div className="p-2.5 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {currentUser?.id && (activePackage || campaignDuration || jobTierOption) ? (
                <div className="space-y-3">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl divide-y divide-slate-800/80 text-xs">
                    <div className="flex items-center justify-between px-3 py-2.5">
                      <span className="text-slate-400">Plan Fee</span>
                      <span className="font-mono font-bold text-white tabular-nums">
                        PKR {amountPaid.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2.5">
                      <span className="text-slate-400">Your Wallet Balance</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          isWalletSufficient ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        PKR {safeWalletBalance.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2.5">
                      <span className="text-slate-400">
                        {isWalletSufficient ? 'Remaining After Activation' : 'Shortfall Needed'}
                      </span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          isWalletSufficient ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        PKR {(isWalletSufficient ? safeWalletBalance - amountPaid : walletShortfall).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {isWalletSufficient ? (
                    <div className="space-y-2.5">
                      {!confirmWalletPay ? (
                        <button
                          type="button"
                          onClick={() => {
                            setErrorMessage('');
                            setConfirmWalletPay(true);
                          }}
                          className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Wallet className="w-4 h-4" />
                          <span>Activate Now Using Wallet Balance (PKR {amountPaid.toLocaleString()})</span>
                        </button>
                      ) : (
                        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2.5">
                          <p className="text-xs text-slate-200 leading-snug">
                            Confirm deducting{' '}
                            <strong className="text-emerald-300 font-mono">
                              PKR {amountPaid.toLocaleString()}
                            </strong>{' '}
                            from your wallet to activate <strong>{planName}</strong> immediately?
                          </p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmWalletPay(false)}
                              disabled={isWalletPurchasing}
                              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={handleWalletPurchase}
                              disabled={isWalletPurchasing}
                              className="flex-1 py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              {isWalletPurchasing ? (
                                <>
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                  <span>Activating...</span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>
                                    {pendingPostCheckoutAction?.type === 'campaign'
                                      ? 'Continue to Create Ad'
                                      : pendingPostCheckoutAction?.type === 'job_posting'
                                        ? 'Continue to Post Job'
                                        : 'Confirm & Activate'}
                                  </span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => setStage('deposit')}
                        className="w-full py-2 px-3 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[11px] font-semibold text-slate-300 transition-colors cursor-pointer"
                      >
                        Or Deposit Funds Instead
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 leading-snug">
                        {pendingPostCheckoutAction?.type === 'campaign' || pendingPostCheckoutAction?.type === 'job_posting' ? (
                          <>
                            Deposit funds using your preferred payment method. This package stays attached to your deposit —
                            once verified by admin, <strong className="font-mono">PKR {amountPaid.toLocaleString()}</strong> is held in escrow so{' '}
                            <strong>{planName}</strong> stays reserved until you complete and submit it from your Dashboard.
                          </>
                        ) : (
                          <>
                            Deposit funds using your preferred payment method. This plan stays attached to your deposit —
                            once verified by admin, your wallet will be credited and <strong>{planName}</strong> activates
                            automatically if total balance covers{' '}
                            <strong className="font-mono">PKR {amountPaid.toLocaleString()}</strong>.
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setStage('deposit')}
                        className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <span>Proceed to Deposit Funds</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleGuestSubmit} className="space-y-3.5">
                  {onRequestLoginForPackage && (activePackage || campaignDuration || jobTierOption) && (
                    <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/30 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-amber-200">
                        Have an account? Sign in to pay with Wallet and manage your plan directly.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (campaignPlacement && campaignDuration) {
                            onRequestLoginForPackage('', 'ads_campaigns', campaignPlacement.id, campaignDuration.id);
                          } else if (jobTierOption) {
                            onRequestLoginForPackage('', 'job_posting', undefined, undefined, jobTierOption.priorityTier);
                          } else if (activePackage) {
                            onRequestLoginForPackage(activePackage.id, selectedCategory, initialPlacement);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-black shrink-0 cursor-pointer"
                      >
                        Sign In &amp; Resume →
                      </button>
                    </div>
                  )}
                  {isLoadingSettings ? (
                    <div className="py-6 text-center text-slate-400 space-y-2">
                      <RefreshCw className="w-5 h-5 animate-spin mx-auto text-emerald-400" />
                      <p className="text-xs">Loading payment methods...</p>
                    </div>
                  ) : !isSettingsConfigured || enabledMethods.length === 0 ? (
                    <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-300 space-y-1">
                      <div className="flex items-center gap-1.5 font-bold text-amber-400">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>Payment Submission Temporarily Unavailable</span>
                      </div>
                      <p className="text-[11px]">
                        Administrator receiving payment accounts are currently unconfigured.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-300 mb-1.5">
                          Payment Method
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                          {enabledMethods.map(([key, method]) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() => setSelectedMethodKey(key)}
                              className={`py-2 px-2 text-xs font-bold rounded-lg border text-center transition-colors cursor-pointer ${
                                selectedMethodKey === key || (!selectedMethodKey && enabledMethods[0][0] === key)
                                  ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                              }`}
                            >
                              {method.name}
                            </button>
                          ))}
                        </div>
                      </div>

                      {selectedMethod && (
                        <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-xs space-y-1.5">
                          <div className="flex items-center justify-between font-bold text-amber-300 pb-1.5 border-b border-slate-800">
                            <span className="flex items-center gap-1.5">
                              {selectedMethod.id === 'bank' ? (
                                <Building className="w-3.5 h-3.5 text-indigo-400" />
                              ) : (
                                <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                              )}
                              <span>{selectedMethod.heading || selectedMethod.name}</span>
                            </span>
                            <span className="text-emerald-400 font-mono tabular-nums">
                              PKR {amountPaid.toLocaleString()}
                            </span>
                          </div>
                          {selectedMethod.bankName && (
                            <div className="text-[11px] text-slate-400">
                              Bank: <strong className="text-white">{selectedMethod.bankName}</strong>
                            </div>
                          )}
                          <div className="text-[11px] text-slate-400">
                            Account Title: <strong className="text-white">{selectedMethod.accountTitle}</strong>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                            <span>
                              Account No.:{' '}
                              <strong className="text-emerald-400 font-mono select-all">
                                {selectedMethod.accountNumber}
                              </strong>
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyGuestText(selectedMethod.accountNumber, 'account')}
                              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                            >
                              {copiedGuestField === 'account' ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{copiedGuestField === 'account' ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                          {selectedMethod.iban && (
                            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                              <span className="truncate">
                                IBAN: <span className="text-indigo-300 font-mono select-all">{selectedMethod.iban}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyGuestText(selectedMethod.iban!, 'iban')}
                                className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-200 inline-flex items-center gap-1 cursor-pointer shrink-0"
                              >
                                {copiedGuestField === 'iban' ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>{copiedGuestField === 'iban' ? 'Copied' : 'Copy'}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {Array.isArray(activePackage?.featureIds) &&
                        activePackage.featureIds.includes('whatsapp_alerts') &&
                        modalChannelAvailability.whatsapp === false && (
                          <div className="mb-2.5 p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/40 text-amber-200 text-[11px] flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
                            <span>Notice: WhatsApp alerts channel is currently disabled by administrator maintenance or policy settings.</span>
                          </div>
                        )}
                      {Array.isArray(activePackage?.featureIds) &&
                        activePackage.featureIds.includes('sms_alerts') &&
                        modalChannelAvailability.sms === false && (
                          <div className="mb-2.5 p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/40 text-amber-200 text-[11px] flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
                            <span>Notice: SMS broadcast channel is currently disabled by administrator.</span>
                          </div>
                        )}
                      {Array.isArray(activePackage?.featureIds) &&
                        activePackage.featureIds.includes('email_alerts') &&
                        modalChannelAvailability.email === false && (
                          <div className="mb-2.5 p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/40 text-amber-200 text-[11px] flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
                            <span>Notice: Email alert channel is currently disabled by administrator.</span>
                          </div>
                        )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-300 mb-1">Full Name *</label>
                          <input
                            type="text"
                            required
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="e.g. Muhammad Ali"
                            className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-300 mb-1">Email Address *</label>
                          <input
                            type="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="ali@example.com"
                            className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                        {whatsappEnabledGlobal && (
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                              WhatsApp Phone Number *
                            </label>
                            <input
                              type="tel"
                              required={whatsappEnabledGlobal}
                              value={phone}
                              onChange={(e) => setPhone(e.target.value)}
                              placeholder="+92 300 1234567"
                              className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs focus:outline-none focus:border-emerald-500"
                            />
                          </div>
                        )}
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                            {selectedMethod?.senderNameLabel || 'Sender Name'}
                            {selectedMethod?.senderNameRequired && ' *'}
                          </label>
                          <input
                            type="text"
                            required={selectedMethod?.senderNameRequired}
                            value={senderName}
                            onChange={(e) => setSenderName(e.target.value)}
                            placeholder="Account title"
                            className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                            {selectedMethod?.senderPhoneLabel || 'Sender Number'}
                            {selectedMethod?.senderPhoneRequired && ' *'}
                          </label>
                          <input
                            type="text"
                            required={selectedMethod?.senderPhoneRequired}
                            value={senderPhone}
                            onChange={(e) => setSenderPhone(e.target.value)}
                            placeholder={selectedMethod?.senderPhonePlaceholder || '0300-1234567'}
                            className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                            {selectedMethod?.transactionIdLabel || 'Transaction ID (TID)'}
                            {selectedMethod?.transactionIdRequired && ' *'}
                          </label>
                          <input
                            type="text"
                            required={selectedMethod?.transactionIdRequired}
                            value={trxId}
                            onChange={(e) => setTrxId(e.target.value)}
                            placeholder={selectedMethod?.transactionIdPlaceholder || 'e.g. 11-digit TID'}
                            className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs font-mono focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                            {selectedMethod?.screenshotLabel || 'Receipt Screenshot'}
                            {selectedMethod?.screenshotRequired && ' *'}
                          </label>
                          <label className="flex items-center justify-center gap-1.5 px-3 py-1.5 bg-slate-950 border border-dashed border-slate-700 hover:border-emerald-500 rounded-lg cursor-pointer text-xs text-slate-300">
                            <Upload className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="truncate">{proofScreenshotUrl ? 'Replace Image' : 'Attach Receipt'}</span>
                            <input type="file" accept="image/*" onChange={handleImageFileChange} className="hidden" />
                          </label>
                        </div>
                      </div>

                      {selectedMethod?.customFields && selectedMethod.customFields.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-800">
                          {selectedMethod.customFields.map((cf) => (
                            <div key={cf.id}>
                              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                {cf.label}
                                {cf.required && ' *'}
                              </label>
                              <input
                                type={cf.type === 'number' ? 'number' : 'text'}
                                required={cf.required}
                                value={customFieldValues[cf.id] || ''}
                                onChange={(e) =>
                                  setCustomFieldValues((prev) => ({ ...prev, [cf.id]: e.target.value }))
                                }
                                placeholder={cf.placeholder || cf.label}
                                className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs focus:outline-none focus:border-emerald-500"
                              />
                            </div>
                          ))}
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                          {selectedMethod?.proofNoteLabel || 'Deposit Note (Optional)'}
                          {selectedMethod?.proofNoteRequired && ' *'}
                        </label>
                        <input
                          type="text"
                          required={selectedMethod?.proofNoteRequired}
                          value={proofNote}
                          onChange={(e) => setProofNote(e.target.value)}
                          placeholder={selectedMethod?.proofNotePlaceholder || 'Short note if needed'}
                          className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs focus:outline-none focus:border-emerald-500"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>
                          {isSubmitting
                            ? 'Submitting Proof...'
                            : modalCustoms.submitCta || `Submit Payment Proof (PKR ${amountPaid.toLocaleString()})`}
                        </span>
                      </button>

                      <p className="text-[10px] text-center text-slate-500 flex items-center justify-center gap-1">
                        <ShieldCheck className="w-3 h-3 text-emerald-400" />
                        <span>All manual submissions require admin verification before activation.</span>
                      </p>
                    </>
                  )}
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
