import React, { useState, useEffect, useRef } from 'react';
import { 
  Advertisement, 
  AdType, 
  AdPlacement, 
  AdTargetPage, 
  AdTheme, 
  AdDurationUnit,
  AdPricingConfig,
  WalletTransaction,
  CampaignCustomizationConfig,
  DEFAULT_AD_PRICING_CONFIG,
  DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG,
  calculateCampaignCost,
  resolveCampaignDuration,
  getAllowedDurationPresetsForPlacement,
  getAllowedPageIdsForPlacement,
  getPlacementDisplayName,
  getPageDisplayName,
  formatTimeRemaining,
  isAdCurrentlyRunning,
  isPageScheduledActive,
  validateCampaignTargetPages,
  getOccupiedSlotRangesForPlacement,
  checkSlotDateAvailability,
  getNextAvailableDateForPlacement,
  AD_BANNER_PRESETS
} from '../../types/ad';
import { UserAccount } from '../../types/job';
import { CampaignLiveContextPreview } from './CampaignLiveContextPreview';
import { WalletDepositModal, AttachedDepositPlan } from './WalletDepositModal';
import { 
  Megaphone, 
  Plus, 
  Wallet, 
  ArrowUpRight, 
  Clock, 
  CheckCircle2, 
  AlertCircle, 
  XCircle, 
  Eye, 
  MousePointerClick, 
  Percent, 
  Sparkles, 
  CreditCard, 
  ArrowRight, 
  Layers, 
  Calendar, 
  DollarSign, 
  Copy, 
  Trash2, 
  Image as ImageIcon, 
  Upload, 
  Smartphone, 
  Check, 
  Receipt,
  HelpCircle,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Send,
  Lock,
  Monitor,
  Tag,
  Globe,
  Loader2,
  ShieldCheck,
  X
} from 'lucide-react';

interface UserCampaignHubProps {
  currentUser: UserAccount;
  userAds: Advertisement[];
  isLoading?: boolean;
  loadError?: string | null;
  onReload?: () => Promise<void> | void;
  allAds?: Advertisement[];
  paymentTransactions?: any[];
  pricingConfig?: AdPricingConfig;
  campaignConfig?: CampaignCustomizationConfig;
  initialSubTab?: 'my-campaigns' | 'create' | 'wallet';
  initialPlacement?: AdPlacement;
  initialDurationPresetId?: string;
  navigationNonce?: number;
  initialCampaignPurchaseTxId?: string | null;
  initialTopUpPurchaseTxId?: string | null;
  campaignActionNonce?: number;
  onCampaignActionHandled?: () => void;
  openDepositModal?: boolean;
  onDepositModalClose?: () => void;
  onDepositWallet: (depositData: {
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
  onSubmitCampaign: (
    ad: Advertisement,
    cost: number
  ) => Promise<{ success: boolean; chargedAmount?: number; message?: string } | boolean | void> | { success: boolean; chargedAmount?: number; message?: string } | boolean | void;
  onDeleteCampaign: (adId: string) => void;
  onDuplicateCampaign: (ad: Advertisement) => void;
  onOpenGlobalDepositModal?: () => void;
  onNavigateGlobalTab?: (tab: 'jobs' | 'cv' | 'alerts' | 'dashboard', options?: { scrollToId?: string }) => void;
  onCampaignSubTabChange?: (tab: 'my-campaigns' | 'create' | 'wallet') => void;
  onOpenEscrowDetails?: () => void;
  showInternalNavigation?: boolean;
}

export const UserCampaignHub: React.FC<UserCampaignHubProps> = ({
  currentUser,
  userAds,
  isLoading = false,
  loadError = null,
  onReload,
  allAds = [],
  paymentTransactions = [],
  pricingConfig = DEFAULT_AD_PRICING_CONFIG,
  campaignConfig = DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG,
  initialSubTab = 'my-campaigns',
  initialPlacement,
  initialDurationPresetId,
  navigationNonce,
  initialCampaignPurchaseTxId,
  initialTopUpPurchaseTxId,
  campaignActionNonce,
  onCampaignActionHandled,
  openDepositModal = false,
  onDepositModalClose,
  onDepositWallet,
  onSubmitCampaign,
  onDeleteCampaign,
  onDuplicateCampaign,
  onOpenGlobalDepositModal,
  onNavigateGlobalTab,
  onCampaignSubTabChange,
  onOpenEscrowDetails,
  showInternalNavigation = true
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'my-campaigns' | 'create' | 'wallet'>(initialSubTab);
  const [bannerNotice, setBannerNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab, navigationNonce]);

  useEffect(() => {
    if (openDepositModal) {
      setIsDepositModalOpen(true);
      if (onDepositModalClose) {
        onDepositModalClose();
      }
    }
  }, [openDepositModal, onDepositModalClose]);

  const changeActiveSubTab = (tab: 'my-campaigns' | 'create' | 'wallet') => {
    setActiveSubTab(tab);
    onCampaignSubTabChange?.(tab);
  };
  
  // Status Filter for My Campaigns
  const [statusFilter, setStatusFilter] = useState<'all' | 'escrow' | 'active' | 'pending' | 'rejected' | 'completed'>('all');
  const [isEscrowDropdownOpen, setIsEscrowDropdownOpen] = useState<boolean>(false);
  
  // Expanded rejection details accordion
  const [expandedRejectionId, setExpandedRejectionId] = useState<string | null>(null);

  // Preview Modal for user ads
  const [previewAd, setPreviewAd] = useState<Advertisement | null>(null);
  const [detailsAd, setDetailsAd] = useState<Advertisement | null>(null);

  // Deposit Modal State
  const [isDepositModalOpen, setIsDepositModalOpen] = useState<boolean>(false);
  const [depositAmountInput, setDepositAmountInput] = useState<number>(2500);
  const [depositAttachedPlan, setDepositAttachedPlan] = useState<AttachedDepositPlan | null>(null);

  // --- Campaign Creation Wizard State ---
  const [formTitle, setFormTitle] = useState<string>('');
  const [formType, setFormType] = useState<AdType>('banner');
  const [formPlacement, setFormPlacement] = useState<AdPlacement>('top-header');
  useEffect(() => {
    if (!initialPlacement || initialCampaignPurchaseTxId) return;
    const enabledPlacement = campaignConfig.placementOptions.find((option) => option.id === initialPlacement && option.isEnabled);
    if (!enabledPlacement) return;
    setFormPlacement(initialPlacement);
    if (initialPlacement === 'popup-modal') setFormType('popup');
    else if (initialPlacement === 'toast-float') setFormType('notification');
    else if (initialPlacement === 'sms-broadcast') setFormType('sms');
    else if (initialPlacement === 'sidebar') setFormType('text');
    else setFormType('banner');

    const allowedPageIds = getAllowedPageIdsForPlacement(initialPlacement, enabledPlacement);
    if (Array.isArray(allowedPageIds) && allowedPageIds.length > 0) {
      setFormTargetPages([allowedPageIds[0] as AdTargetPage]);
    }
  }, [initialPlacement, initialCampaignPurchaseTxId, navigationNonce, campaignConfig.placementOptions]);
  const [formTargetPages, setFormTargetPages] = useState<AdTargetPage[]>(['all']);
  const [isTargetPagesDropdownOpen, setIsTargetPagesDropdownOpen] = useState<boolean>(false);
  const targetPagesDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (targetPagesDropdownRef.current && !targetPagesDropdownRef.current.contains(event.target as Node)) {
        setIsTargetPagesDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);
  
  // Duration State
  const [selectedDurationId, setSelectedDurationId] = useState<string>('fullday-24h');
  useEffect(() => {
    if (!initialDurationPresetId || initialCampaignPurchaseTxId) return;
    const targetPlacementId = initialPlacement || formPlacement;
    const placementOpt = campaignConfig.placementOptions.find((opt) => opt.id === targetPlacementId);
    const allowedPresets = getAllowedDurationPresetsForPlacement(campaignConfig.durationPresets, placementOpt);
    const preset = allowedPresets.find((item) => item.id === initialDurationPresetId);
    if (preset) setSelectedDurationId(preset.id);
  }, [initialDurationPresetId, initialCampaignPurchaseTxId, initialPlacement, navigationNonce, campaignConfig.durationPresets, campaignConfig.placementOptions]);
  const [customDurationUnit, setCustomDurationUnit] = useState<AdDurationUnit>('days');
  const [customDurationValue, setCustomDurationValue] = useState<number>(1);
  
  // Creative Content
  const [formHeadline, setFormHeadline] = useState<string>('');
  const [formBodyText, setFormBodyText] = useState<string>('');
  const [formImageUrl, setFormImageUrl] = useState<string>('https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=1200&auto=format&fit=crop&q=80');
  const [formCtaText, setFormCtaText] = useState<string>('Learn More');
  const [formCtaUrl, setFormCtaUrl] = useState<string>('#jobs');
  const [formBadgeText, setFormBadgeText] = useState<string>('Featured Partner');
  const [formTheme, setFormTheme] = useState<AdTheme>('indigo');
  const [formDismissable, setFormDismissable] = useState<boolean>(true);
  const [formDiscountPercent, setFormDiscountPercent] = useState<number>(10);
  const [formPromoCode, setFormPromoCode] = useState<string>('');
  
  // SMS specific
  const [formSmsSenderId, setFormSmsSenderId] = useState<string>('HybridJobs');
  const [formSmsAudience, setFormSmsAudience] = useState<'All Registered Users' | 'Pro Subscribers Only' | 'Job Seekers' | 'Employers'>('All Registered Users');
  const [formSmsRecipientsCount, setFormSmsRecipientsCount] = useState<number>(2500);

  // Live Context Preview mode switcher: 'context' (Full Portal Simulation) | 'card' (Isolated Card)
  const [previewDisplayMode, setPreviewDisplayMode] = useState<'context' | 'card'>('context');
  const [selectedContextPage, setSelectedContextPage] = useState<string>('alerts');
  const [isSubmittingCampaign, setIsSubmittingCampaign] = useState<boolean>(false);
  const [useSubscriptionCredit, setUseSubscriptionCredit] = useState<boolean>(false);
  const [campaignDraftSeed, setCampaignDraftSeed] = useState<string>(
    () => `${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 8)}`
  );
  const [selectedCampaignPurchase, setSelectedCampaignPurchase] = useState<any | null>(null);
  const readyCampaignPurchases = paymentTransactions.filter((tx: any) =>
    tx && tx.type === 'Wallet Deposit' && tx.status === 'Success' &&
    tx.campaignPurchaseStatus === 'READY_FOR_CAMPAIGN' && tx.escrowStatus === 'HELD' &&
    tx.campaignPurchaseSnapshot && !tx.adIdRef
  );
  const campaignPurchasesNeedingTopUp = paymentTransactions.filter((tx: any) =>
    tx && tx.type === 'Wallet Deposit' && tx.status === 'Success' &&
    tx.campaignPurchaseStatus === 'NEEDS_TOP_UP' && tx.requestedCampaignPurchase && !tx.adIdRef
  );
  const continueCampaignPurchase = (tx: any) => {
    const snapshot = tx.campaignPurchaseSnapshot || tx.adPricingSnapshot || {};
    setSelectedCampaignPurchase(tx);
    setFormPlacement(snapshot.placement as AdPlacement);
    setSelectedDurationId(String(snapshot.durationPresetId || ''));
    setFormSmsRecipientsCount(Number(snapshot.smsRecipientsCount || 0));
    setFormType(snapshot.placement === 'sms-broadcast' ? 'sms' : snapshot.placement === 'popup-modal' ? 'popup' : snapshot.placement === 'toast-float' ? 'notification' : snapshot.placement === 'sidebar' ? 'text' : 'banner');
    if (Array.isArray(snapshot.targetPages) && snapshot.targetPages.length) setFormTargetPages(snapshot.targetPages as AdTargetPage[]);
    changeActiveSubTab('create');
    setBannerNotice({ type: 'success', text: `Your verified PKR ${Number(tx.escrowAmount || snapshot.totalCostPkr || 0).toLocaleString()} campaign payment is reserved. Complete the campaign content below; the purchased placement and duration are locked.` });
  };

  useEffect(() => {
    if (!campaignActionNonce) return;
    if (initialCampaignPurchaseTxId) {
      const targetTx = readyCampaignPurchases.find((tx: any) => String(tx.id) === String(initialCampaignPurchaseTxId));
      if (targetTx) {
        continueCampaignPurchase(targetTx);
      }
      onCampaignActionHandled?.();
      return;
    }
    if (initialTopUpPurchaseTxId) {
      const targetTx = campaignPurchasesNeedingTopUp.find((tx: any) => String(tx.id) === String(initialTopUpPurchaseTxId));
      if (targetTx) {
        const snapshot = targetTx.requestedCampaignPurchase || {};
        const shortfall = Math.max(0, Number(targetTx.campaignPurchaseShortfallPkr || 0));
        setDepositAttachedPlan({
          id: String(snapshot.requestedPlanId || targetTx.requestedPlanId || ''),
          name: `${getPlacementDisplayName(snapshot.placement as AdPlacement) || String(snapshot.placement || 'Campaign')} (${String(snapshot.durationDisplay || snapshot.durationPresetId || 'Selected duration')})`,
          pricePkr: Number(snapshot.totalCostPkr || 0),
          durationDays: Math.max(1, Math.ceil(Number(snapshot.durationDays || 1)))
        });
        setDepositAmountInput(Math.max(1, shortfall));
        setIsDepositModalOpen(true);
      }
      onCampaignActionHandled?.();
    }
  }, [campaignActionNonce, initialCampaignPurchaseTxId, initialTopUpPurchaseTxId]);

  // Calculate duration unit & value from preset or custom
  const getResolvedDuration = (): { unit: AdDurationUnit; value: number } => {
    const resolved = resolveCampaignDuration(
      selectedDurationId,
      customDurationUnit,
      customDurationValue,
      campaignConfig
    );
    return { unit: resolved.unit, value: resolved.value };
  };

  const { unit: resolvedDurationUnit, value: resolvedDurationValue } = getResolvedDuration();

  // Compute live price
  const costCalculation = calculateCampaignCost(
    pricingConfig,
    resolvedDurationUnit,
    resolvedDurationValue,
    formPlacement,
    formTargetPages,
    formType === 'sms' ? formSmsRecipientsCount : 0,
    {
      campaignConfig,
      durationPresetId: selectedDurationId
    }
  );

  const walletBalance =
    typeof currentUser.walletBalance === 'number' && Number.isFinite(currentUser.walletBalance)
      ? currentUser.walletBalance
      : 0;
  const walletEscrowBalance =
    typeof currentUser.walletEscrowBalance === 'number' && Number.isFinite(currentUser.walletEscrowBalance)
      ? currentUser.walletEscrowBalance
      : 0;
  const isWalletSufficient = walletBalance >= costCalculation.totalCostPkr;
  const walletDeficit = costCalculation.totalCostPkr - walletBalance;
  const isReservedCampaignPurchase = Boolean(
    selectedCampaignPurchase && selectedCampaignPurchase.status === 'Success' &&
    selectedCampaignPurchase.campaignPurchaseStatus === 'READY_FOR_CAMPAIGN' &&
    selectedCampaignPurchase.escrowStatus === 'HELD'
  );
  const reservedCampaignAmount = Number(selectedCampaignPurchase?.escrowAmount || selectedCampaignPurchase?.campaignPurchaseSnapshot?.totalCostPkr || 0);
  const campaignCreditEntitlement = currentUser.subscriptionEntitlements?.campaign_credits;
  const membershipExpiryTime = Date.parse(String(currentUser.subscriptionExpiresAt || currentUser.expiryDate || ''));
  const campaignCreditExpiryTime = Date.parse(String(campaignCreditEntitlement?.expiresAt || ''));
  const hasActiveCampaignCreditEntitlement =
    currentUser.membershipStatus === 'Active' &&
    Number.isFinite(membershipExpiryTime) && membershipExpiryTime > Date.now() &&
    campaignCreditEntitlement?.enabled === true &&
    Number.isFinite(campaignCreditExpiryTime) && campaignCreditExpiryTime > Date.now();
  const matchingCampaignCredit = hasActiveCampaignCreditEntitlement && Number.isInteger(Number(costCalculation.durationHours))
    ? (campaignCreditEntitlement.campaignCredits || []).find((credit: any) =>
        credit?.placement === formPlacement &&
        Number(credit.durationHours) === Number(costCalculation.durationHours) &&
        Number(credit.remaining) > 0 &&
        (formPlacement !== 'sms-broadcast' || Number(credit.smsRecipientsCount) === Number(formType === 'sms' ? formSmsRecipientsCount : 0))
      )
    : null;
  const hasMatchingCampaignCredit = Boolean(matchingCampaignCredit);
  const canSubmitCampaign = isReservedCampaignPurchase || isWalletSufficient || (useSubscriptionCredit && hasMatchingCampaignCredit);
  useEffect(() => {
    if (!hasMatchingCampaignCredit) setUseSubscriptionCredit(false);
  }, [hasMatchingCampaignCredit]);
  useEffect(() => {
    setUseSubscriptionCredit(false);
  }, [formPlacement, costCalculation.durationHours, formSmsRecipientsCount]);

  // Handle Preset Select
  const handleApplyPreset = (preset: typeof AD_BANNER_PRESETS[0]) => {
    setFormHeadline(preset.headline);
    setFormBodyText(preset.bodyText);
    setFormImageUrl(preset.imageUrl);
    setFormCtaText(preset.ctaText);
    setFormCtaUrl(preset.ctaUrl);
    setFormBadgeText(preset.badgeText);
    setFormTheme(preset.theme);
  };

  // Image Upload helper
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      alert('Campaign image must be a PNG, JPEG, or WebP file.');
      e.target.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      alert('Campaign image must be smaller than 5 MB.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result) {
        setFormImageUrl(event.target.result as string);
      }
    };
    reader.readAsDataURL(file);
  };

  const rawTextLimits = campaignConfig?.textLimits || {
    headingMaxLength: 60,
    descriptionMaxLength: 200,
    badgeMaxLength: 30,
    ctaLabelMaxLength: 30,
    enabled: true
  };
  const enforceLimits = rawTextLimits.enabled !== false;
  const boundedTextLimit = (value: unknown, fallback: number, min: number, max: number): number => {
    const parsed = Number(value);
    return Number.isInteger(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
  };
  // Match the server's exact normalized ranges so the user form never accepts
  // a value that the authoritative campaign API will reject.
  const textLimits = {
    ...rawTextLimits,
    headingMaxLength: boundedTextLimit(rawTextLimits.headingMaxLength, 60, 10, 200),
    descriptionMaxLength: boundedTextLimit(rawTextLimits.descriptionMaxLength, 200, 20, 1000),
    badgeMaxLength: boundedTextLimit(rawTextLimits.badgeMaxLength, 30, 5, enforceLimits ? 60 : 100),
    ctaLabelMaxLength: boundedTextLimit(rawTextLimits.ctaLabelMaxLength, 30, 5, enforceLimits ? 60 : 100)
  };
  const headlineMax = enforceLimits ? textLimits.headingMaxLength : 200;
  const descMax = enforceLimits ? textLimits.descriptionMaxLength : 1000;
  const badgeMax = enforceLimits ? textLimits.badgeMaxLength : 100;
  const ctaMax = enforceLimits ? textLimits.ctaLabelMaxLength : 100;

  // Submit Campaign with Admin Schedule, Policy Validation & Authoritative Backend Wallet Payment
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingCampaign) return;

    if (!formHeadline.trim()) {
      alert('Please enter a headline or message for your campaign.');
      return;
    }
    if (textLimits.enabled !== false) {
      if (formHeadline.length > headlineMax) {
        alert(`Campaign headline exceeds maximum allowed length of ${headlineMax} characters (current: ${formHeadline.length}). Please shorten your headline.`);
        return;
      }
      if (formBodyText.length > descMax) {
        alert(`Body description exceeds maximum allowed length of ${descMax} characters (current: ${formBodyText.length}). Please shorten your description.`);
        return;
      }
      if (formBadgeText.length > badgeMax) {
        alert(`Badge label exceeds maximum allowed length of ${badgeMax} characters (current: ${formBadgeText.length}). Please shorten your badge text.`);
        return;
      }
      if (formCtaText.length > ctaMax) {
        alert(`CTA button text exceeds maximum allowed length of ${ctaMax} characters (current: ${formCtaText.length}). Please shorten your CTA text.`);
        return;
      }
    }
    if (!selectedCampaignPurchase && !selectedPlacementOpt?.isEnabled) {
      alert('This campaign placement is currently disabled by the administrator. Please select an available placement.');
      return;
    }
    const minimumDurationHours = Math.max(1, Math.floor(Number(selectedPlacementOpt?.minDurationHours) || 1));
    if (!selectedCampaignPurchase && costCalculation.durationHours < minimumDurationHours) {
      alert(`The minimum campaign duration for this placement is ${minimumDurationHours} hour(s). Please choose a longer duration.`);
      return;
    }
    if (selectedDurationId === 'custom' && !customDurationAllowedForPlacement) {
      alert('Custom Duration is not enabled by the administrator for this placement. Please select an available duration package.');
      return;
    }
    if (isAtCapacity) {
      alert('All slots for this placement are currently reserved. Please try again after a slot becomes available.');
      return;
    }
    if (formPlacement === 'promo-discount-banner' && (!Number.isInteger(formDiscountPercent) || formDiscountPercent < 1 || formDiscountPercent > 100)) {
      alert('Please enter a discount between 1% and 100% for this promotional banner.');
      return;
    }

    if (formPlacement === 'top-header-mini-bar' && formCtaUrl.trim() && !/^(https?:\/\/|#)/i.test(formCtaUrl.trim())) {
      alert('Mini Bar destination must be a valid http(s) URL or an internal # route.');
      return;
    }

    // 1. Mandatory image rule check (Mini Bar is intentionally text-only).
    if (formPlacement !== 'top-header-mini-bar' && campaignConfig.formRules.requireImage && !formImageUrl.trim()) {
      alert('Admin policy requires an image / banner graphic for all self-serve campaigns.');
      return;
    }

    // 2. Target page schedule and availability validation
    const pageValidation = validateCampaignTargetPages(formTargetPages, campaignConfig.portalPages);
    if (!pageValidation.valid) {
      const reasonsList = pageValidation.blockedPages.map(p => `• ${p.name}: ${p.reason}`).join('\n');
      alert(`Cannot submit campaign due to portal page restrictions:\n\n${reasonsList}\n\nPlease uncheck the restricted pages or select active pages.`);
      return;
    }

    if (!selectedCampaignPurchase && !isWalletSufficient && !(useSubscriptionCredit && hasMatchingCampaignCredit)) {
      setDepositAmountInput(Math.max(500, walletDeficit));
      setIsDepositModalOpen(true);
      return;
    }

    const resolvedTargetPages: AdTargetPage[] = formTargetPages.length > 0 ? formTargetPages : ['all'];
    const smsCount = formType === 'sms' ? formSmsRecipientsCount : 0;
    const idempotencyKey = `ad-campaign-${currentUser.id}-${campaignDraftSeed}${useSubscriptionCredit ? '-credit' : '-wallet'}`;
    const draftAdId = `ad-user-${campaignDraftSeed}`;

    const newAd: Advertisement & {
      durationPresetId?: string;
      selectedDurationId?: string;
      idempotencyKey?: string;
      adPricingOptions?: Record<string, any>;
      useSubscriptionCredit?: boolean;
    } = {
      id: draftAdId,
      ...(selectedCampaignPurchase ? { walletTxId: String(selectedCampaignPurchase.id), paymentTransactionId: String(selectedCampaignPurchase.id), transactionRef: String(selectedCampaignPurchase.transactionId || selectedCampaignPurchase.id) } : {}),
      title: formTitle.trim() || `${getPlacementDisplayName(formPlacement)} Campaign`,
      type: formPlacement === 'top-header-mini-bar' ? 'banner' : formType,
      targetPages: resolvedTargetPages,
      placement: formPlacement,
      status: campaignConfig.formRules.requireAdminApproval ? 'pending_approval' : 'active',
      approvalStatus: campaignConfig.formRules.requireAdminApproval ? 'Pending' : 'Approved',
      submittedByUserId: currentUser.id,
      submittedByUserName: currentUser.name,
      submittedByUserEmail: currentUser.email,
      submittedByUserPhone: currentUser.phone || undefined,
      durationUnit: resolvedDurationUnit,
      durationValue: resolvedDurationValue,
      durationDisplay: costCalculation.durationDisplay,
      durationPresetId: selectedDurationId,
      selectedDurationId: selectedDurationId,
      campaignCostPkr: selectedCampaignPurchase ? Number(selectedCampaignPurchase.escrowAmount || selectedCampaignPurchase.campaignPurchaseSnapshot?.totalCostPkr || 0) : costCalculation.totalCostPkr,
      paymentStatus: selectedCampaignPurchase ? 'Escrow' : 'Pending Wallet Deduction',
      idempotencyKey: selectedCampaignPurchase ? `ad-campaign-purchase-${selectedCampaignPurchase.id}` : idempotencyKey,
      useSubscriptionCredit: Boolean(!selectedCampaignPurchase && useSubscriptionCredit && hasMatchingCampaignCredit),
      adPricingOptions: selectedCampaignPurchase?.campaignPurchaseSnapshot || {
        placement: formPlacement,
        type: formType,
        durationUnit: resolvedDurationUnit,
        durationValue: resolvedDurationValue,
        durationPresetId: selectedDurationId,
        selectedDurationId: selectedDurationId,
        targetPages: resolvedTargetPages,
        smsRecipientsCount: smsCount
      },
      headline: formHeadline.trim(),
      bodyText: formBodyText.trim(),
      imageUrl: formPlacement === 'top-header-mini-bar' ? undefined : (formImageUrl.trim() || undefined),
      ctaText: formPlacement === 'top-header-mini-bar'
        ? (formCtaUrl.trim() ? (formCtaText.trim() || 'Click Now') : undefined)
        : (formCtaText.trim() || undefined),
      ctaUrl: formCtaUrl.trim() || undefined,
      badgeText: formBadgeText.trim() || undefined,
      discountPercent: formPlacement === 'promo-discount-banner' ? formDiscountPercent : undefined,
      promoCode: formPlacement === 'promo-discount-banner' ? formPromoCode.trim().slice(0, 40) || undefined : undefined,
      theme: formTheme,
      dismissable: formDismissable,
      smsSenderId: formType === 'sms' ? formSmsSenderId : undefined,
      smsAudience: formType === 'sms' ? formSmsAudience : undefined,
      smsRecipientsCount: formType === 'sms' ? formSmsRecipientsCount : undefined,
      impressions: 0,
      clicks: 0,
      createdAt: new Date().toISOString().replace('T', ' ').substring(0, 16)
    };

    setIsSubmittingCampaign(true);
    try {
      const result = await onSubmitCampaign(newAd, costCalculation.totalCostPkr);
      const isSuccess =
        typeof result === 'object' && result !== null
          ? Boolean(result.success)
          : result !== false;

      if (!isSuccess) {
        const resObj = typeof result === 'object' && result !== null ? (result as any) : null;
        const compensationTransaction = resObj?.transaction;
        // Reset the draft only when the persisted transaction proves the refund completed.
        // Never trust a success phrase or an in-progress compensation flag on its own.
        const wasCompensated = Boolean(
          compensationTransaction?.status === 'Refunded' &&
          compensationTransaction?.compensationStatus === 'Compensated' &&
          (compensationTransaction?.compensated === true || compensationTransaction?.refunded === true)
        );
        if (wasCompensated) {
          setCampaignDraftSeed(`${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 8)}`);
        }
        return;
      }

      const chargedAmount =
        typeof result === 'object' && result !== null && typeof result.chargedAmount === 'number'
          ? result.chargedAmount
          : costCalculation.totalCostPkr;

      // Reset form & navigate only after verified backend wallet payment or subscription credit redemption + campaign creation
      setFormTitle('');
      setFormHeadline('');
      setFormBodyText('');
      setFormDiscountPercent(10);
      setFormPromoCode('');
      setUseSubscriptionCredit(false);
      setSelectedCampaignPurchase(null);
      setCampaignDraftSeed(`${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 8)}`);
      changeActiveSubTab('my-campaigns');
      setBannerNotice({
        type: 'success',
        text: `Campaign "${newAd.title}" submitted! ${chargedAmount > 0
          ? `PKR ${chargedAmount.toLocaleString()} held in escrow.`
          : useSubscriptionCredit && hasMatchingCampaignCredit
          ? 'Subscription credit redeemed.'
          : 'No wallet charge required.'} Awaiting admin approval.`
      });
    } finally {
      setIsSubmittingCampaign(false);
    }
  };

  // Filter user ads
  const filteredUserAds = userAds.filter((ad) => {
    if (statusFilter === 'escrow') return ad.escrowStatus === 'HELD' || ad.paymentStatus === 'Escrow';
    if (statusFilter === 'active') return ad.status === 'active' && ad.approvalStatus === 'Approved';
    if (statusFilter === 'pending') return ad.status === 'pending_approval' || ad.approvalStatus === 'Pending';
    if (statusFilter === 'rejected') return ad.status === 'rejected' || ad.approvalStatus === 'Rejected';
    if (statusFilter === 'completed') return ad.status === 'completed' || (ad.scheduledEndAt && new Date(ad.scheduledEndAt.replace(' ', 'T')).getTime() < Date.now());
    return true;
  });

  const totalUserSpend = userAds
    .filter((a) => a.paymentStatus === 'Paid')
    .reduce((acc, curr) => acc + (curr.campaignCostPkr || 0), 0);

  const totalUserImpressions = userAds.reduce((acc, curr) => acc + (curr.impressions || 0), 0);
  const totalUserClicks = userAds.reduce((acc, curr) => acc + (curr.clicks || 0), 0);

  // Slot availability info for selected placement
  const adsPool = allAds.length > 0 ? allAds : userAds;
  const occupiedRanges = getOccupiedSlotRangesForPlacement(adsPool, formPlacement);
  const nextOpenDate = getNextAvailableDateForPlacement(adsPool, formPlacement);
  const isRunningNow = adsPool.some(a => a.placement === formPlacement && isAdCurrentlyRunning(a));
  const selectedPlacementOpt = campaignConfig.placementOptions.find(p => p.id === formPlacement);
  const selectedPlacementAllowedPageIds = getAllowedPageIdsForPlacement(formPlacement, selectedPlacementOpt) || [];

  useEffect(() => {
    if (selectedCampaignPurchase) return;
    if (selectedPlacementAllowedPageIds.length === 0) return;
    setFormTargetPages((prev) => {
      const valid = prev.filter((id) => selectedPlacementAllowedPageIds.includes(id));
      if (valid.length > 0 && valid.length === prev.length) return prev;
      if (valid.length > 0) return valid;
      return [selectedPlacementAllowedPageIds[0] as AdTargetPage];
    });
  }, [formPlacement, selectedPlacementAllowedPageIds.join(','), selectedCampaignPurchase]);
  const availableDurationPresets = getAllowedDurationPresetsForPlacement(
    campaignConfig.durationPresets,
    selectedPlacementOpt
  );
  const customDurationAllowedForPlacement =
    campaignConfig.formRules.allowCustomDateRange === true &&
    selectedPlacementOpt?.isEnabled === true &&
    selectedPlacementOpt?.isFreeOverride !== true &&
    Array.isArray(campaignConfig.formRules.allowCustomDateRangePlacementIds) &&
    campaignConfig.formRules.allowCustomDateRangePlacementIds.includes(formPlacement);
  const hasAvailableDuration = availableDurationPresets.length > 0 || customDurationAllowedForPlacement;

  useEffect(() => {
    if (selectedDurationId === 'custom' && customDurationAllowedForPlacement) return;
    if (availableDurationPresets.some((preset) => preset.id === selectedDurationId)) return;
    setSelectedDurationId(availableDurationPresets[0]?.id || (customDurationAllowedForPlacement ? 'custom' : ''));
  }, [formPlacement, selectedDurationId, customDurationAllowedForPlacement, campaignConfig.durationPresets, selectedPlacementOpt?.minDurationHours, selectedPlacementOpt?.allowedDurationIds]);
  const isPlacementFree = !!selectedPlacementOpt?.isFreeOverride;
  const placementSlotLimit = Number(selectedPlacementOpt?.maxConcurrentSlots || 0);
  const hasPlacementSlotLimit = Number.isInteger(placementSlotLimit) && placementSlotLimit > 0;
  const placementOccupiedCount = adsPool.filter((ad) =>
    ad.placement === formPlacement &&
    ['active', 'pending', 'pending_approval'].includes(String(ad.status)) &&
    ad.approvalStatus !== 'Rejected' &&
    ad.paymentStatus !== 'Refunded' &&
    (!ad.scheduledEndAt || !Number.isFinite(new Date(ad.scheduledEndAt.replace(' ', 'T')).getTime()) || new Date(ad.scheduledEndAt.replace(' ', 'T')).getTime() >= Date.now())
  ).length;
  const placementSlotsRemaining = hasPlacementSlotLimit ? Math.max(0, placementSlotLimit - placementOccupiedCount) : undefined;
  const isAtCapacity = hasPlacementSlotLimit && placementOccupiedCount >= placementSlotLimit;
  const userCtr = totalUserImpressions > 0 ? ((totalUserClicks / totalUserImpressions) * 100).toFixed(2) : '0.00';

  return (
    <div className="space-y-4 sm:space-y-6 text-white">
      
      {/* Wallet Balance & Financial Header Card */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 border border-slate-800 rounded-xl sm:rounded-3xl p-3 sm:p-6 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>
        <div className="absolute bottom-0 left-1/3 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 sm:gap-6">
          <div className="space-y-1 sm:space-y-2">
            <div className="flex items-center space-x-2">
              <div className="px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] sm:text-xs font-bold flex items-center space-x-1 sm:space-x-1.5">
                <Megaphone className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                <span>Advertiser & Campaign Portal</span>
              </div>
              <span className="text-[10px] sm:text-xs text-slate-400 font-medium">Self-Service Ad Manager</span>
            </div>
            
            <h2 className="text-base sm:text-3xl font-black text-white tracking-tight">
              Promote Your Jobs, Academy & Services
            </h2>
            <p className="text-[11px] sm:text-sm text-slate-400 max-w-2xl leading-relaxed">
              Launch targeted banners, job feed cards, modal lightboxes, and SMS text message broadcasts using only the packages and settings enabled by the administrator.
            </p>
          </div>

          {/* User Wallet Balance Box */}
          <div className="bg-slate-900/90 border border-slate-700/80 rounded-xl sm:rounded-2xl p-3 sm:p-5 shadow-xl flex flex-col sm:flex-row items-start sm:items-center gap-3 sm:gap-5 w-full lg:w-auto backdrop-blur-md">
            <div className="space-y-0.5 sm:space-y-1">
              <div className="text-[10px] sm:text-[11px] uppercase font-bold tracking-wider text-slate-400 flex items-center space-x-1 sm:space-x-1.5">
                <Wallet className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" />
                <span>My Wallet Balance</span>
              </div>
              <div className="text-2xl sm:text-3xl font-black text-emerald-400 flex items-baseline space-x-1">
                <span>PKR</span>
                <span>{walletBalance.toLocaleString()}</span>
              </div>
              <div className="text-[10px] sm:text-[11px] text-slate-400">
                Available wallet balance
              </div>
              <div className="text-[11px] font-bold text-amber-300">
                Held in campaign escrow: PKR {walletEscrowBalance.toLocaleString()}
              </div>
            </div>

            <div className="flex sm:flex-col gap-1.5 sm:gap-2 w-full sm:w-auto">
              <button
                onClick={() => {
                  setDepositAmountInput(2500);
                  setIsDepositModalOpen(true);
                }}
                className="flex-1 sm:flex-none px-3 sm:px-4 py-1.5 sm:py-2.5 rounded-lg sm:rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-black text-xs shadow-md sm:shadow-lg shadow-emerald-500/20 flex items-center justify-center space-x-1 sm:space-x-1.5 transition-all cursor-pointer active:scale-95"
              >
                <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>Deposit Funds</span>
              </button>

              <button
                onClick={() => changeActiveSubTab('create')}
                className="flex-1 sm:flex-none px-3 sm:px-4 py-1.5 sm:py-2.5 rounded-lg sm:rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-md sm:shadow-lg shadow-indigo-600/20 flex items-center justify-center space-x-1 sm:space-x-1.5 transition-all cursor-pointer active:scale-95"
              >
                <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-200" />
                <span>New Campaign</span>
              </button>
            </div>
          </div>
        </div>

        {/* Aggregate KPI Strip */}
        <div className="grid grid-cols-4 gap-1.5 sm:gap-3 pt-3 sm:pt-6 mt-3 sm:mt-6 border-t border-slate-800/80 text-xs">
          <div className="bg-slate-950/60 rounded-lg sm:rounded-xl p-1.5 sm:p-3 border border-slate-800 text-center sm:text-left">
            <div className="text-slate-400 text-[9px] sm:text-[11px] font-semibold truncate">Total Campaigns</div>
            <div className="text-xs sm:text-lg font-black text-white mt-0.5">{userAds.length}</div>
          </div>
          <div className="bg-slate-950/60 rounded-lg sm:rounded-xl p-1.5 sm:p-3 border border-slate-800 text-center sm:text-left">
            <div className="text-slate-400 text-[9px] sm:text-[11px] font-semibold truncate">Active Running</div>
            <div className="text-xs sm:text-lg font-black text-emerald-400 mt-0.5">
              {userAds.filter((a) => a.status === 'active').length}
            </div>
          </div>
          <div className="bg-slate-950/60 rounded-lg sm:rounded-xl p-1.5 sm:p-3 border border-slate-800 text-center sm:text-left">
            <div className="text-slate-400 text-[9px] sm:text-[11px] font-semibold truncate">Impressions</div>
            <div className="text-xs sm:text-lg font-black text-indigo-300 mt-0.5 truncate">{totalUserImpressions.toLocaleString()}</div>
          </div>
          <div className="bg-slate-950/60 rounded-lg sm:rounded-xl p-1.5 sm:p-3 border border-slate-800 text-center sm:text-left">
            <div className="text-slate-400 text-[9px] sm:text-[11px] font-semibold truncate">Clicks (CTR)</div>
            <div className="text-xs sm:text-lg font-black text-amber-300 mt-0.5 truncate">{totalUserClicks.toLocaleString()} ({userCtr}%)</div>
          </div>
        </div>
      </div>

      {campaignPurchasesNeedingTopUp.length > 0 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 sm:p-4 space-y-2">
          <div className="text-sm font-black text-amber-200">Campaign purchase needs a wallet top-up</div>
          <p className="text-xs text-slate-300">Your approved deposit is already in your available wallet. Add the remaining amount to reserve the full package in escrow.</p>
          {campaignPurchasesNeedingTopUp.map((tx: any) => {
            const snapshot = tx.requestedCampaignPurchase || {};
            const shortfall = Math.max(0, Number(tx.campaignPurchaseShortfallPkr || 0));
            return (
              <div key={String(tx.id)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950/70 border border-amber-500/20 p-2.5">
                <div className="min-w-0 text-xs text-white">
                  <div className="font-bold">{String(snapshot.placement || 'Campaign')} · {String(snapshot.durationDisplay || snapshot.durationPresetId || 'Purchased package')}</div>
                  <div className="text-amber-300">Add PKR {shortfall.toLocaleString()} · Ref {String(tx.transactionId || tx.id)}</div>
                </div>
                <button type="button" onClick={() => {
                  setDepositAttachedPlan({
                    id: String(snapshot.requestedPlanId || tx.requestedPlanId || ''),
                    name: `${String(snapshot.placement || 'Campaign')} (${String(snapshot.durationDisplay || snapshot.durationPresetId || 'Selected duration')})`,
                    pricePkr: Number(snapshot.totalCostPkr || 0),
                    durationDays: Math.max(1, Math.ceil(Number(snapshot.durationDays || 1)))
                  });
                  setDepositAmountInput(Math.max(1, shortfall));
                  setIsDepositModalOpen(true);
                }} className="px-3 py-2 rounded-lg bg-amber-400 text-slate-950 text-xs font-black">Top up & Reserve</button>
              </div>
            );
          })}
        </div>
      )}

      {activeSubTab !== 'my-campaigns' && readyCampaignPurchases.length > 0 && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3 sm:p-4 space-y-2">
          <div className="text-sm font-black text-emerald-200">Paid campaign ready to complete</div>
          <p className="text-xs text-slate-300">Your payment has been verified and the campaign amount is held in escrow. Complete the creative details to submit it for administrator approval.</p>
          {readyCampaignPurchases.map((tx: any) => (
            <div key={String(tx.id)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950/70 border border-emerald-500/20 p-2.5">
              <div className="min-w-0 text-xs text-white">
                <div className="font-bold">{String(tx.campaignPurchaseSnapshot?.placement || 'Campaign')} · {String(tx.campaignPurchaseSnapshot?.durationDisplay || tx.campaignPurchaseSnapshot?.durationPresetId || 'Purchased package')}</div>
                <div className="text-emerald-300">PKR {Number(tx.escrowAmount || tx.campaignPurchaseSnapshot?.totalCostPkr || 0).toLocaleString()} reserved · Ref {String(tx.transactionId || tx.id)}</div>
              </div>
              <button type="button" onClick={() => continueCampaignPurchase(tx)} className="px-3 py-2 rounded-lg bg-emerald-400 text-slate-950 text-xs font-black">Complete Campaign</button>
            </div>
          ))}
        </div>
      )}

      {/* Classic mode keeps the legacy in-page tabs; Professional mode uses the sidebar sub-navigation. */}
      {showInternalNavigation && (
        <div className="flex items-center space-x-1.5 sm:space-x-2 border-b border-slate-800 pb-2 sm:pb-3 overflow-x-auto text-[11px] sm:text-xs font-bold scrollbar-none">
        <button
          onClick={() => setActiveSubTab('my-campaigns')}
          className={`flex items-center space-x-1 sm:space-x-2 px-3 sm:px-4 py-1.5 sm:py-2.5 rounded-lg sm:rounded-xl transition-all cursor-pointer whitespace-nowrap ${
            activeSubTab === 'my-campaigns'
              ? 'bg-emerald-500 text-slate-950 font-extrabold shadow-md shadow-emerald-500/20'
              : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
          }`}
        >
          <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          <span>My Campaigns ({userAds.length})</span>
        </button>

        <button
          onClick={() => setActiveSubTab('create')}
          className={`flex items-center space-x-1 sm:space-x-2 px-3 sm:px-4 py-1.5 sm:py-2.5 rounded-lg sm:rounded-xl transition-all cursor-pointer whitespace-nowrap ${
            activeSubTab === 'create'
              ? 'bg-emerald-500 text-slate-950 font-extrabold shadow-md shadow-emerald-500/20'
              : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
          }`}
        >
          <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          <span>+ Create Campaign</span>
        </button>

        <button
          onClick={() => changeActiveSubTab('wallet')}
          className={`flex items-center space-x-1 sm:space-x-2 px-3 sm:px-4 py-1.5 sm:py-2.5 rounded-lg sm:rounded-xl transition-all cursor-pointer whitespace-nowrap ${
            activeSubTab === 'wallet'
              ? 'bg-emerald-500 text-slate-950 font-extrabold shadow-md shadow-emerald-500/20'
              : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
          }`}
        >
          <Receipt className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          <span>Wallet & Rates</span>
        </button>
      </div>
      )}

      {/* Inline Feedback Notice */}
      {bannerNotice && (
        <div className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
          bannerNotice.type === 'success'
            ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
            : 'bg-amber-950/40 border-amber-500/40 text-amber-200'
        }`}>
          <span>{bannerNotice.text}</span>
          <button
            type="button"
            onClick={() => setBannerNotice(null)}
            className="text-slate-300 hover:text-white font-bold px-1.5 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Active Promotional Discount Offers from Admin */}
      {(campaignConfig.promoBanners || []).filter((p) => p.isEnabled).length > 0 && (activeSubTab === 'create' || activeSubTab === 'wallet') && (
        <div className="rounded-2xl border border-amber-500/30 bg-slate-900/90 p-3 sm:p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-black text-amber-300">
              <Tag className="w-3.5 h-3.5 shrink-0" />
              <span>Active Promotional Offers</span>
            </div>
            <span className="text-[10px] text-slate-400">Apply promo code or check discounted placements</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(campaignConfig.promoBanners || []).filter((p) => p.isEnabled).map((promo) => (
              <div
                key={promo.id}
                className={`rounded-xl p-3 bg-gradient-to-r ${promo.bgGradient || 'from-amber-600 via-rose-600 to-indigo-700'} text-white flex items-center justify-between gap-3`}
              >
                <div className="min-w-0">
                  <div className="text-[10px] font-black uppercase tracking-wider text-white/90">
                    {promo.discountPercent}% OFF · {promo.badgeText || 'Promo Offer'}
                  </div>
                  <div className="text-xs font-black truncate">{promo.title}</div>
                  {promo.validUntil && (
                    <div className="text-[10px] text-white/80 font-mono tabular-nums">Valid until {promo.validUntil}</div>
                  )}
                </div>
                {promo.promoCode && (
                  <button
                    type="button"
                    onClick={() => {
                      setFormPromoCode(promo.promoCode || '');
                      setFormDiscountPercent(promo.discountPercent || 10);
                      setBannerNotice({ type: 'success', text: `Promo code ${promo.promoCode} copied into campaign draft.` });
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-950/90 hover:bg-slate-950 text-amber-300 font-mono font-black text-[11px] shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    Code: {promo.promoCode}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 1: MY CAMPAIGNS & STATUS TRACKER */}
      {/* ========================================================================= */}
      {activeSubTab === 'my-campaigns' && (
        <div className="space-y-4">
          
          {/* Status Filter Chips */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/80 border border-slate-800 p-3.5 rounded-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className="text-slate-400 mr-1">Filter by Status:</span>
              {[
                { id: 'all', label: `All (${userAds.length})` },
                { id: 'escrow', label: `In Escrow (${readyCampaignPurchases.length + userAds.filter((a) => a.escrowStatus === 'HELD' || a.paymentStatus === 'Escrow').length})` },
                { id: 'active', label: `Live / Running (${userAds.filter((a) => a.status === 'active').length})` },
                { id: 'pending', label: `Pending Approval (${userAds.filter((a) => a.status === 'pending_approval' || a.approvalStatus === 'Pending').length})` },
                { id: 'rejected', label: `Rejected (${userAds.filter((a) => a.status === 'rejected' || a.approvalStatus === 'Rejected').length})` },
                { id: 'completed', label: `Completed (${userAds.filter((a) => a.status === 'completed').length})` }
              ].map((filter) => (
                <button
                  key={filter.id}
                  onClick={() => {
                    setStatusFilter(filter.id as any);
                    if (filter.id === 'escrow') {
                      setIsEscrowDropdownOpen(true);
                    }
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    statusFilter === filter.id
                      ? 'bg-emerald-500 text-slate-950 shadow-sm'
                      : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                  }`}
                >
                  {filter.label}
                </button>
              ))}
            </div>

            <button
              onClick={() => setActiveSubTab('create')}
              className="px-3.5 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 border border-emerald-500/40 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Campaign</span>
            </button>
          </div>

          {/* DEDICATED PROMINENT ESCROW DROPDOWN CARD FOR MY CAMPAIGNS */}
          {(() => {
            const escrowHeldAds = userAds.filter((a) => a.escrowStatus === 'HELD' || a.paymentStatus === 'Escrow');
            const totalEscrowCampaignItems = readyCampaignPurchases.length + escrowHeldAds.length;
            const readyEscrowTotalPkr = readyCampaignPurchases.reduce(
              (sum, tx: any) => sum + Math.max(0, Number(tx.escrowAmount || tx.campaignPurchaseSnapshot?.totalCostPkr || 0)),
              0
            );
            const pendingAdsEscrowTotalPkr = escrowHeldAds.reduce(
              (sum, ad: any) => sum + Math.max(0, Number(ad.escrowAmount || ad.campaignCostPkr || ad.cost || 0)),
              0
            );
            const campaignEscrowDisplayPkr = readyEscrowTotalPkr + pendingAdsEscrowTotalPkr > 0
              ? readyEscrowTotalPkr + pendingAdsEscrowTotalPkr
              : walletEscrowBalance;

            if (totalEscrowCampaignItems === 0 && walletEscrowBalance <= 0) return null;

            return (
              <div className="rounded-2xl border-2 border-emerald-500/50 bg-gradient-to-br from-slate-900 via-slate-900/95 to-emerald-950/30 shadow-xl text-white overflow-hidden">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setIsEscrowDropdownOpen((prev) => !prev)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setIsEscrowDropdownOpen((prev) => !prev);
                    }
                  }}
                  aria-expanded={isEscrowDropdownOpen}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3.5 sm:p-4 cursor-pointer hover:bg-emerald-500/[0.04] transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-black text-white">Campaigns Held in Escrow</h4>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold tabular-nums">
                          {totalEscrowCampaignItems} Reserved
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/35 text-[10px] font-bold font-mono tabular-nums">
                          PKR {campaignEscrowDisplayPkr.toLocaleString()} Held
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Budget deducted from wallet &amp; locked safely in Escrow · Will never be lost
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                    {onOpenEscrowDetails && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenEscrowDetails();
                        }}
                        className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Escrow Breakdown</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsEscrowDropdownOpen((prev) => !prev);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>{isEscrowDropdownOpen ? 'Hide Campaigns' : `View Campaigns (${totalEscrowCampaignItems})`}</span>
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isEscrowDropdownOpen ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                </div>

                {isEscrowDropdownOpen && (
                  <div className="border-t border-slate-800/90 p-3.5 sm:p-5 space-y-3.5 bg-slate-950/35">
                    {/* Ready Campaign Purchases in Escrow Cards */}
                    {readyCampaignPurchases.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-bold text-emerald-300 flex items-center justify-between">
                          <span>Paid Packages Waiting for Creative Details:</span>
                          <span className="text-[10px] text-slate-400 font-normal">Placement &amp; timeframe locked</span>
                        </div>
                        <div className="grid grid-cols-1 gap-2">
                          {readyCampaignPurchases.map((tx: any) => {
                            const snapshot = tx.campaignPurchaseSnapshot || {};
                            const placementLabel = snapshot.placement ? getPlacementDisplayName(snapshot.placement as AdPlacement) : 'Campaign Package';
                            const durationLabel = String(snapshot.durationDisplay || snapshot.durationPresetId || 'Standard Duration');
                            const reservedAmount = Math.max(0, Number(tx.escrowAmount || snapshot.totalCostPkr || 0));

                            return (
                              <div
                                key={`hub-escrow-ready-${String(tx.id)}`}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-slate-950/80 border border-emerald-500/30 text-xs"
                              >
                                <div className="space-y-1 min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-black text-white text-sm">{placementLabel}</span>
                                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[10px] uppercase">
                                      Ready to Complete Setup
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                                    <span>Duration: <strong className="text-white">{durationLabel}</strong></span>
                                    <span>·</span>
                                    <span>Held in Escrow: <strong className="text-emerald-400 font-mono font-bold tabular-nums">PKR {reservedAmount.toLocaleString()}</strong></span>
                                    <span>·</span>
                                    <span>Ref: <span className="font-mono">{String(tx.transactionId || tx.id)}</span></span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  {onOpenEscrowDetails && (
                                    <button
                                      type="button"
                                      onClick={onOpenEscrowDetails}
                                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                                    >
                                      Details
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => continueCampaignPurchase(tx)}
                                    className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black cursor-pointer shadow-md"
                                  >
                                    Complete Campaign Setup →
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Pending Approval Escrow Ads */}
                    {escrowHeldAds.length > 0 && (
                      <div className={`space-y-2 ${readyCampaignPurchases.length > 0 ? 'pt-2 border-t border-slate-800/80' : ''}`}>
                        <div className="text-xs font-bold text-amber-300 flex items-center justify-between">
                          <span>Submitted Campaigns Under Admin Review (Escrow Held):</span>
                        </div>
                        <div className="grid grid-cols-1 gap-2">
                          {escrowHeldAds.map((ad: any) => {
                            const cost = Math.max(0, Number(ad.escrowAmount || ad.campaignCostPkr || ad.cost || 0));
                            return (
                              <div
                                key={`hub-escrow-pending-${String(ad.id)}`}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-slate-950/80 border border-amber-500/30 text-xs"
                              >
                                <div className="space-y-0.5 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-bold text-white truncate">{ad.headline || ad.title || 'Campaign Advertisement'}</span>
                                    <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px] uppercase shrink-0">
                                      Pending Approval · Escrow Held
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2">
                                    <span>Placement: <strong className="text-slate-300">{getPlacementDisplayName(ad.placement as AdPlacement)}</strong></span>
                                    <span>·</span>
                                    <span>Reserved: <strong className="text-amber-300 font-mono tabular-nums">PKR {cost.toLocaleString()}</strong></span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
                                  <button
                                    type="button"
                                    onClick={() => setDetailsAd(ad)}
                                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                                  >
                                    View Campaign
                                  </button>
                                  {onOpenEscrowDetails && (
                                    <button
                                      type="button"
                                      onClick={onOpenEscrowDetails}
                                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 text-xs font-semibold cursor-pointer"
                                    >
                                      Escrow Details
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Fallback if account walletEscrowBalance > 0 comes from job escrow or other pending packages */}
                    {totalEscrowCampaignItems === 0 && walletEscrowBalance > 0 && (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-slate-300">
                        <span>
                          PKR <strong className="text-emerald-400 font-mono tabular-nums">{walletEscrowBalance.toLocaleString()}</strong> is currently held in Escrow across your account (such as a paid job posting or reserved package).
                        </span>
                        {onOpenEscrowDetails && (
                          <button
                            type="button"
                            onClick={onOpenEscrowDetails}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-black cursor-pointer shrink-0 self-start sm:self-auto"
                          >
                            View Full Breakdown
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Campaigns List */}
          {isLoading ? (
            <div role="status" aria-live="polite" className="min-h-[220px] flex flex-col items-center justify-center gap-3 rounded-3xl border border-slate-800 bg-slate-900/70 p-8 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
              <p className="text-sm font-bold text-white">Loading your campaigns...</p>
              <p className="text-xs text-slate-400">Please wait while we retrieve your latest campaign records.</p>
            </div>
          ) : loadError ? (
            <div role="alert" className="min-h-[180px] flex flex-col items-center justify-center gap-3 rounded-3xl border border-rose-500/30 bg-rose-950/10 p-8 text-center">
              <AlertCircle className="h-7 w-7 text-rose-400" />
              <p className="text-sm font-bold text-white">Your campaigns could not be loaded</p>
              <p className="max-w-xl text-xs text-rose-200">{loadError}</p>
              {onReload && <button type="button" onClick={() => void onReload()} className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400">Retry loading</button>}
            </div>
          ) : filteredUserAds.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-12 text-center space-y-4">
              <div className="w-16 h-16 rounded-3xl bg-slate-800 flex items-center justify-center mx-auto text-slate-500">
                <Megaphone className="w-8 h-8" />
              </div>
              <div>
                <h4 className="text-lg font-bold text-white">No campaigns found in this view</h4>
                <p className="text-xs text-slate-400 max-w-md mx-auto mt-1">
                  You haven't submitted any campaigns under this filter. Launch your first targeted advertisement to reach tens of thousands of applicants!
                </p>
              </div>
              <button
                onClick={() => setActiveSubTab('create')}
                className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs shadow-lg shadow-emerald-500/20 inline-flex items-center space-x-2 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create Your First Campaign</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {filteredUserAds.map((ad) => {
                const isRunning = isAdCurrentlyRunning(ad);
                const isPending = ad.status === 'pending_approval' || ad.approvalStatus === 'Pending';
                const isRejected = ad.status === 'rejected' || ad.approvalStatus === 'Rejected';
                const isCompleted = ad.status === 'completed' || Boolean(ad.scheduledEndAt && new Date(ad.scheduledEndAt.replace(' ', 'T')).getTime() < Date.now());

                return (
                  <div
                    key={ad.id}
                    className={`bg-slate-900 border rounded-2xl p-5 shadow-xl transition-all space-y-4 ${
                      isRunning
                        ? 'border-emerald-500/50 shadow-emerald-500/5'
                        : isPending
                        ? 'border-amber-500/40'
                        : isRejected
                        ? 'border-rose-500/40 bg-rose-950/10'
                        : 'border-slate-800'
                    }`}
                  >
                    <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                      
                      {/* Left: Thumbnail & Main Info */}
                      <div className="flex items-start space-x-4">
                        {ad.imageUrl ? (
                          <img
                            src={ad.imageUrl}
                            alt={ad.headline}
                            className="w-20 h-20 rounded-xl object-cover border border-slate-700 shadow-md shrink-0"
                          />
                        ) : (
                          <div className="w-20 h-20 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-500 shrink-0">
                            <ImageIcon className="w-8 h-8" />
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            {/* Status Badge */}
                            {isRunning ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 text-[11px] font-bold uppercase">
                                Live &amp; Running
                              </span>
                            ) : isPending ? (
                              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/40 text-[11px] font-black uppercase flex items-center space-x-1">
                                <Clock className="w-3 h-3" />
                                <span>{ad.paymentStatus === 'Escrow' ? 'Pending Review • Funds in Escrow' : 'Pending Admin Review'}</span>
                              </span>
                            ) : isRejected ? (
                              <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/40 text-[11px] font-black uppercase flex items-center space-x-1">
                                <XCircle className="w-3 h-3" />
                                <span>Rejected by Admin</span>
                              </span>
                            ) : (
                              <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 text-[11px] font-bold uppercase">
                                Ended / Inactive
                              </span>
                            )}

                            {/* Placement Chip */}
                            <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-700 text-[10px] font-semibold">
                              {getPlacementDisplayName(ad.placement)}
                            </span>

                            {/* Duration Chip */}
                            <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 text-[10px] font-bold">
                              ⏱️ {ad.durationDisplay || '24 Hours'}
                            </span>
                          </div>

                          <h3 className="text-base font-bold text-white line-clamp-1">{ad.headline}</h3>
                          <p className="text-xs text-slate-400 line-clamp-2 max-w-2xl">{ad.bodyText}</p>

                          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 pt-1">
                            <span>Target Pages: <strong className="text-slate-200">{ad.targetPages.map(getPageDisplayName).join(', ')}</strong></span>
                            <span>•</span>
                            <span>Fee: <strong className="text-emerald-400 font-mono">PKR {(ad.campaignCostPkr || 0).toLocaleString()}</strong></span>
                            <span>•</span>
                            <span>Submitted: <strong>{ad.createdAt}</strong></span>
                          </div>
                        </div>
                      </div>

                      {/* Right: Actions & Performance */}
                      <div className="flex flex-col sm:flex-row items-end md:items-center gap-3 w-full md:w-auto justify-between md:justify-end">
                        
                        {/* Live Counter (if running) */}
                        {isRunning && ad.scheduledEndAt && (
                          <div className="text-right p-2.5 bg-slate-950/70 border border-slate-800 rounded-xl">
                            <div className="text-[10px] text-slate-400 uppercase font-bold">Time Remaining</div>
                            <div className="text-xs font-black text-emerald-400 font-mono">
                              {formatTimeRemaining(ad.scheduledEndAt)}
                            </div>
                            <div className="text-[10px] text-slate-500">Ends: {ad.scheduledEndAt}</div>
                          </div>
                        )}

                        <div className="flex items-center space-x-2 flex-wrap justify-end">
                          <button
                            onClick={() => setDetailsAd(ad)}
                            className="px-3 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer"
                            title="View complete campaign information"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            <span>Details</span>
                          </button>
                          <button
                            onClick={() => setPreviewAd(ad)}
                            className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer"
                            title="Preview how this campaign appears"
                          >
                            <Eye className="w-3.5 h-3.5 text-indigo-400" />
                            <span>Preview</span>
                          </button>

                          <button
                            onClick={() => {
                              setFormTitle(`${ad.title} (Copy)`);
                              setFormType(ad.type);
                              setFormPlacement(ad.placement);
                              setFormTargetPages(ad.targetPages?.length ? ad.targetPages : ['all']);
                              if (ad.durationUnit) setCustomDurationUnit(ad.durationUnit);
                              if (ad.durationValue) setCustomDurationValue(ad.durationValue);
                              setFormHeadline(ad.headline || '');
                              setFormBodyText(ad.bodyText || '');
                              setFormImageUrl(ad.imageUrl || '');
                              setFormCtaText(ad.ctaText || 'Learn More');
                              setFormCtaUrl(ad.ctaUrl || '#jobs');
                              setFormBadgeText(ad.badgeText || 'Featured Partner');
                              setFormTheme(ad.theme || 'indigo');
                              setFormDismissable(ad.dismissable ?? true);
                              if (ad.smsSenderId) setFormSmsSenderId(ad.smsSenderId);
                              if (ad.smsAudience) setFormSmsAudience(ad.smsAudience);
                              if (typeof ad.smsRecipientsCount === 'number') setFormSmsRecipientsCount(ad.smsRecipientsCount);
                              setCampaignDraftSeed(`${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 8)}`);
                              setActiveSubTab('create');
                            }}
                            className="px-2 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded-xl transition-all cursor-pointer flex items-center gap-1.5"
                            aria-label={isCompleted ? 'Renew / relaunch as a new campaign' : 'Duplicate as new campaign draft'}
                            title={isCompleted ? 'Relaunch as a new campaign; new approval and payment apply' : 'Duplicate as new campaign draft'}
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span className="text-[10px] font-bold whitespace-nowrap">{isCompleted ? 'Relaunch' : 'Duplicate'}</span>
                          </button>

                          <button
                            onClick={() => {
                              if (confirm(`Are you sure you want to delete campaign "${ad.title}"?`)) {
                                onDeleteCampaign(ad.id);
                              }
                            }}
                            className="p-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 rounded-xl transition-all cursor-pointer"
                            title="Delete campaign"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* REJECTION REASON ALERT (If Rejected) */}
                    {isRejected && (
                      <div className="p-4 bg-rose-950/30 border border-rose-800/60 rounded-xl space-y-2 text-rose-200 text-xs">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center space-x-2 font-bold text-rose-300">
                            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                            <span>Campaign Rejected by Administrator</span>
                          </div>
                          <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] font-bold">
                            Campaign Rejected
                          </span>
                        </div>
                        
                        <div className="bg-slate-950/80 p-3 rounded-lg border border-rose-900/40 text-slate-300">
                          <span className="text-rose-400 font-semibold">Admin Reason: </span>
                          <span>{ad.rejectionReason || 'The campaign creative or CTA content does not comply with portal advertising standards. Please review our advertising terms and submit an updated campaign.'}</span>
                        </div>
                        
                        <div className="text-[11px] text-rose-300/80">
                          Note: This campaign was not approved by the administrator and is not active on the portal. Please review the reason above and our advertising guidelines before submitting a new campaign.
                        </div>
                      </div>
                    )}

                    {/* Analytics Strip for Active/Completed Ads */}
                    {!isPending && !isRejected && (
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 pt-3 border-t border-slate-800/60 text-xs">
                        <div className="flex items-center space-x-2 text-slate-400">
                          <Eye className="w-3.5 h-3.5 text-indigo-400" />
                          <span>Impressions: <strong className="text-white">{(ad.impressions || 0).toLocaleString()}</strong></span>
                        </div>
                        <div className="flex items-center space-x-2 text-slate-400">
                          <MousePointerClick className="w-3.5 h-3.5 text-teal-400" />
                          <span>Clicks: <strong className="text-white">{(ad.clicks || 0).toLocaleString()}</strong></span>
                        </div>
                        <div className="flex items-center space-x-2 text-slate-400">
                          <Percent className="w-3.5 h-3.5 text-amber-400" />
                          <span>CTR: <strong className="text-white">{(ad.impressions || 0) > 0 ? (((ad.clicks || 0) / ad.impressions) * 100).toFixed(2) : '0.00'}%</strong></span>
                        </div>
                        <div className="flex items-center space-x-2 text-slate-400 col-span-3 sm:col-span-1 justify-end">
                          <span className="text-[11px] text-slate-500">Starts: {ad.scheduledStartAt || (isPending ? 'After admin approval' : 'Immediate')}</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 2: CREATE & SUBMIT CAMPAIGN WIZARD */}
      {/* ========================================================================= */}
      {activeSubTab === 'create' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          {/* Left Form (8 Cols) */}
          <div className="lg:col-span-7 space-y-4 sm:space-y-6">
            <form onSubmit={handleCreateSubmit} className="bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl p-3.5 sm:p-6 shadow-2xl space-y-3.5 sm:space-y-6">
              
              <div className="border-b border-slate-800 pb-3 sm:pb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-base sm:text-lg font-black text-white flex items-center space-x-2">
                    <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400" />
                    <span>Create &amp; Launch Advertisement</span>
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-400">
                    Configure your placement, timeframe, and creative assets. Pricing updates dynamically.
                  </p>
                </div>

                <div className="text-right">
                  <div className="text-[9px] sm:text-[10px] text-slate-400 uppercase font-bold">Your Wallet Balance</div>
                  <div className="text-xs sm:text-sm font-black text-emerald-400 font-mono">
                    PKR {walletBalance.toLocaleString()}
                  </div>
                </div>
              </div>

              {/* 1. Optional Quick Presets Bar (Admin Controlled) */}
              {campaignConfig.formRules.showFastTrackPresets === true && (
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-300 flex items-center justify-between">
                    <span>🚀 Fast-Track with Verified Templates</span>
                    <span className="text-[10px] text-slate-400">One-click auto-fill</span>
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 sm:gap-2">
                    {AD_BANNER_PRESETS.slice(0, 6).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleApplyPreset(preset)}
                        className="p-2 sm:p-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-left transition-all cursor-pointer group"
                      >
                        <div className="text-[10px] sm:text-[11px] font-bold text-white group-hover:text-emerald-400 line-clamp-1">{preset.name}</div>
                        <div className="text-[9px] sm:text-[10px] text-slate-400">{preset.category}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 2. Format & Placement Selector */}
              <div className={`grid ${campaignConfig.formRules.showCampaignFormat !== false ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'} gap-2 sm:gap-4`}>
                {campaignConfig.formRules.showCampaignFormat !== false && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-300">Ad Format</label>
                    <select
                      disabled={Boolean(selectedCampaignPurchase)}
                      value={formType}
                      onChange={(e) => {
                        const t = e.target.value as AdType;
                        setFormType(t);
                        if (t === 'popup') setFormPlacement('popup-modal');
                        else if (t === 'notification') setFormPlacement('toast-float');
                        else if (t === 'sms') setFormPlacement('sms-broadcast');
                        else if (t === 'text') setFormPlacement('sidebar');
                        else setFormPlacement('top-header');
                      }}
                      className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="banner">🖼️ Banner Ad</option>
                      <option value="popup">📢 Pop-up Window Ad</option>
                      <option value="notification">🔔 Corner Alert Notification</option>
                      <option value="text">📝 Sidebar Text Card</option>
                      <option value="sms">📱 Direct Mobile SMS</option>
                    </select>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300">Ad Placement (Where Your Ad Shows)</label>
                  <select
                    disabled={Boolean(selectedCampaignPurchase)}
                    value={formPlacement}
                    onChange={(e) => {
                      const nextPlacement = e.target.value as AdPlacement;
                      const nextPlacementOption = campaignConfig.placementOptions.find((option) => option.id === nextPlacement);
                      setFormPlacement(nextPlacement);

                      // Auto-derive format medium when hidden or changing slots
                      if (nextPlacement === 'popup-modal') {
                        setFormType('popup');
                      } else if (nextPlacement === 'toast-float') {
                        setFormType('notification');
                      } else if (nextPlacement === 'sms-broadcast') {
                        setFormType('sms');
                      } else if (nextPlacement === 'sidebar') {
                        setFormType('text');
                      } else {
                        setFormType('banner');
                      }

                      if (nextPlacement === 'promo-discount-banner' || nextPlacement === 'dynamic-announcement-card') {
                        setFormType('banner');
                      }
                      if (nextPlacement === 'top-header-mini-bar') {
                        setFormImageUrl('');
                        setFormType('banner');
                      }
                      const allowedPageIds = getAllowedPageIdsForPlacement(nextPlacement, nextPlacementOption);
                      if (Array.isArray(allowedPageIds) && allowedPageIds.length > 0) {
                        setFormTargetPages([allowedPageIds[0] as AdTargetPage]);
                      }
                    }}
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {campaignConfig.placementOptions.filter(p => p.isEnabled).map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.name}
                      </option>
                    ))}
                    {campaignConfig.placementOptions.filter(p => p.isEnabled).length === 0 && (
                      <option value={formPlacement} disabled>No placements available</option>
                    )}
                  </select>
                  {selectedPlacementOpt?.description && (
                    <p className="text-[11px] text-slate-400 leading-snug">{selectedPlacementOpt.description}</p>
                  )}
                </div>
              </div>

              {/* Slot Availability & Real-Time Booking Timeline Card */}
              {campaignConfig.formRules.showLiveSlotAvailability !== false && (
              <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div className="flex items-center space-x-2">
                    <Calendar className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-black text-white">Live Slot Schedule & Availability:</span>
                  </div>

                  <div className="flex items-center space-x-2">
                    {hasPlacementSlotLimit && (
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${isAtCapacity ? 'bg-rose-500/15 text-rose-300 border-rose-500/30' : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'}`}>
                        {placementSlotsRemaining} / {placementSlotLimit} slots available
                      </span>
                    )}
                    {isPlacementFree && (
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 uppercase">
                        🎉 100% Free Placement!
                      </span>
                    )}
                    {isAtCapacity ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30">All slots reserved</span>
                    ) : isRunningNow ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        Active Campaign Running
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        Open for Booking
                      </span>
                    )}
                  </div>
                </div>

                {/* Booked Date Ranges Visualizer */}
                {occupiedRanges.length > 0 ? (
                  <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                    <div className="text-[11px] font-semibold text-slate-400">
                      Reserved / Occupied Booking Windows:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {occupiedRanges.map((r, i) => (
                        <div
                          key={i}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] font-mono text-slate-300 flex items-center space-x-1.5"
                        >
                          <Clock className="w-3 h-3 text-amber-400" />
                          <span>{r.startDate} ➔ {r.endDate}</span>
                          <span className="text-[9px] text-slate-500">({r.title})</span>
                        </div>
                      ))}
                    </div>
                    <div className="text-[11px] font-bold text-emerald-400 pt-1">
                      ✨ Next completely available open date begins on: <strong className="text-white font-mono">{nextOpenDate}</strong>
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400 pt-1 border-t border-slate-800/80">
                    ✨ No reservations queued for this placement. Your campaign will launch <strong className="text-emerald-400">immediately</strong> upon submission!
                  </div>
                )}
                <p className="text-[10px] text-slate-500">Displayed slot counts are an estimate from visible campaigns. The server rechecks capacity before wallet payment is accepted.</p>
              </div>
              )}

              {/* 3. Pages Where Your Ad Appears */}
              <div className="space-y-2 relative" ref={targetPagesDropdownRef}>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-300 flex items-center space-x-1.5">
                    <Globe className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Pages Where Your Ad Appears</span>
                  </label>
                  <span className="text-[10px] text-slate-400 font-mono">
                    {formTargetPages.includes('all') ? 'All Pages (Entire Site)' : `${formTargetPages.length} Selected`}
                  </span>
                </div>

                {/* Dropdown Trigger Button */}
                <button
                  type="button"
                  disabled={Boolean(selectedCampaignPurchase)}
                  onClick={() => setIsTargetPagesDropdownOpen(prev => !prev)}
                  className={`w-full px-3.5 py-2.5 bg-slate-950 border rounded-xl text-left transition-all flex items-center justify-between gap-2 cursor-pointer ${
                    isTargetPagesDropdownOpen
                      ? 'border-emerald-500 ring-2 ring-emerald-500/20 shadow-lg'
                      : 'border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
                    <div className="flex-1 min-w-0 flex items-center gap-1.5 flex-wrap">
                      {formTargetPages.includes('all') ? (
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                          <span>All Pages (Entire Site)</span>
                        </span>
                      ) : (
                        formTargetPages.map((pageId) => {
                          const pageConfig = campaignConfig.portalPages.find(p => p.id === pageId);
                          return (
                            <span
                              key={pageId}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold"
                            >
                              <span>{pageConfig?.name || pageId}</span>
                            </span>
                          );
                        })
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 text-slate-400">
                    <span className="text-[10px] font-mono bg-slate-900 px-2 py-0.5 rounded border border-slate-800 text-slate-300">
                      {formTargetPages.includes('all') ? 'All Pages' : `${formTargetPages.length} selected`}
                    </span>
                    <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isTargetPagesDropdownOpen ? 'rotate-180 text-emerald-400' : ''}`} />
                  </div>
                </button>

                {/* Dropdown Panel Menu */}
                {isTargetPagesDropdownOpen && (
                  <div className="absolute left-0 right-0 z-40 mt-1 bg-slate-900 border border-slate-700/90 rounded-2xl shadow-2xl overflow-hidden backdrop-blur-xl animate-in fade-in slide-in-from-top-2 duration-150">
                    {/* Header with Quick Actions */}
                    <div className="p-3 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-300">
                        Choose pages for this ad:
                      </span>
                      <div className="flex items-center gap-1.5">
                        {(!selectedPlacementAllowedPageIds.length || selectedPlacementAllowedPageIds.includes('all')) && (
                          <button
                            type="button"
                            onClick={() => setFormTargetPages(['all'])}
                            className="px-2 py-1 text-[10px] font-bold rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 cursor-pointer"
                          >
                            All Pages (Entire Site)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const allowed = campaignConfig.portalPages.filter(p => (!selectedPlacementAllowedPageIds?.length || selectedPlacementAllowedPageIds.includes(p.id)) && p.id !== 'all');
                            if (allowed.length > 0) {
                              setFormTargetPages([allowed[0].id as AdTargetPage]);
                            } else if (selectedPlacementAllowedPageIds.length > 0) {
                              setFormTargetPages([selectedPlacementAllowedPageIds[0] as AdTargetPage]);
                            }
                          }}
                          className="px-2 py-1 text-[10px] font-bold rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>
                    </div>

                    {/* Scrollable list of selectable pages */}
                    <div className="max-h-64 overflow-y-auto p-2 space-y-1.5">
                      {campaignConfig.portalPages.filter((page) =>
                        !selectedPlacementAllowedPageIds?.length || selectedPlacementAllowedPageIds.includes(page.id)
                      ).map((page) => {
                        const isSelected = formTargetPages.includes(page.id as AdTargetPage);
                        const scheduleStatus = isPageScheduledActive(page);
                        const isAvailable = scheduleStatus.isActive;

                        return (
                          <button
                            key={page.id}
                            type="button"
                            disabled={Boolean(selectedCampaignPurchase)}
                            onClick={() => {
                              if (!isAvailable) {
                                setBannerNotice({
                                  type: 'error',
                                  text: `"${page.name}" is currently unavailable: ${scheduleStatus.reason}`
                                });
                                return;
                              }

                              if (page.id === 'all') {
                                setFormTargetPages(['all']);
                              } else {
                                const withoutAll = formTargetPages.filter((x) => x !== 'all');
                                if (isSelected) {
                                  const remaining = withoutAll.filter((x) => x !== page.id);
                                  setFormTargetPages(remaining.length > 0 ? remaining : ['jobs']);
                                } else {
                                  setFormTargetPages([...withoutAll, page.id as AdTargetPage]);
                                }
                              }
                            }}
                            className={`w-full p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2.5 ${
                              isSelected
                                ? 'bg-emerald-500/15 border-emerald-500/60 shadow-sm shadow-emerald-500/10'
                                : isAvailable
                                ? 'bg-slate-950/60 hover:bg-slate-800/80 border-slate-800 text-slate-300'
                                : 'bg-slate-950/40 border-slate-800/50 text-slate-600 cursor-not-allowed opacity-60'
                            }`}
                          >
                            <div className="flex items-center space-x-2.5 min-w-0">
                              <div className={`w-4 h-4 rounded-md flex items-center justify-center border transition-all shrink-0 ${
                                isSelected 
                                  ? 'bg-emerald-500 border-emerald-500 text-slate-950 font-black' 
                                  : 'border-slate-700 bg-slate-900'
                              }`}>
                                {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                              </div>
                              <div className="min-w-0">
                                <div className={`text-xs font-bold truncate ${isSelected ? 'text-emerald-300' : isAvailable ? 'text-white' : 'text-slate-500'}`}>
                                  {page.name}
                                </div>
                                <div className="text-[10px] text-slate-400 line-clamp-1">
                                  {page.description}
                                </div>
                              </div>
                            </div>

                            {/* Status pill & schedule details */}
                            <div className="flex items-center gap-1.5 shrink-0">
                              {page.scheduleMode === 'date_range' && page.activeDateStart && page.activeDateEnd && (
                                <span className="text-[9px] font-mono text-amber-400/90 hidden sm:inline">
                                  {page.activeDateStart} to {page.activeDateEnd}
                                </span>
                              )}
                              {page.scheduleMode === 'time_window' && page.activeTimeStart && page.activeTimeEnd && (
                                <span className="text-[9px] font-mono text-amber-400/90 hidden sm:inline">
                                  {page.activeTimeStart} - {page.activeTimeEnd}
                                </span>
                              )}
                              {isAvailable ? (
                                <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                                  Active
                                </span>
                              ) : (
                                <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-400 border border-rose-500/30 flex items-center space-x-0.5">
                                  <Lock className="w-2.5 h-2.5 inline mr-0.5" />
                                  Blocked
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Footer */}
                    <div className="p-2.5 bg-slate-950/90 border-t border-slate-800 flex items-center justify-between">
                      <span className="text-[10px] text-slate-400">
                        Selected: <strong className="text-white font-mono">{formTargetPages.includes('all') ? 'All Pages (Site-Wide)' : formTargetPages.join(', ')}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsTargetPagesDropdownOpen(false)}
                        className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Timeframe & Duration Selection */}
              {campaignConfig.formRules.showDurationSelector !== false && (
              <div className="space-y-3 bg-slate-950/70 border border-slate-800 p-4 rounded-2xl">
                <label className="text-xs font-bold text-slate-300 flex items-center justify-between">
                  <span className="flex items-center space-x-1.5">
                    <Clock className="w-4 h-4 text-emerald-400" />
                    <span>Select Timeframe & Duration</span>
                  </span>
                  <span className="text-xs font-mono font-bold text-emerald-400">
                    Duration: {costCalculation.durationDisplay}
                  </span>
                </label>

                {/* Only administrator-enabled presets for this placement are selectable. */}
                {availableDurationPresets.length > 0 || customDurationAllowedForPlacement ? (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                      {availableDurationPresets.map((dur) => {
                        const isChosen = selectedDurationId === dur.id;
                        return (
                          <button
                            key={dur.id}
                            type="button"
                            disabled={Boolean(selectedCampaignPurchase)}
                           onClick={() => setSelectedDurationId(dur.id)}
                            className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer relative ${
                              isChosen
                                ? 'bg-gradient-to-r from-emerald-500 to-teal-600 border-emerald-400 text-slate-950 font-black shadow-md shadow-emerald-500/20'
                                : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            {dur.badge && (
                              <span className={`absolute -top-2 right-2 text-[9px] font-black px-1.5 py-0.2 rounded-full uppercase tracking-tighter ${
                                isChosen ? 'bg-slate-950 text-emerald-300' : 'bg-emerald-500 text-slate-950'
                              }`}>
                                {dur.badge}
                              </span>
                            )}
                            <div className="text-xs font-bold">{dur.label}</div>
                            <div className={`text-[10px] ${isChosen ? 'text-slate-900 font-semibold' : 'text-slate-400'}`}>
                              {dur.subLabel || `${dur.value} ${dur.unit}`}
                            </div>
                          </button>
                        );
                      })}
                      {customDurationAllowedForPlacement && (
                        <button
                          type="button"
                          disabled={Boolean(selectedCampaignPurchase)}
                           onClick={() => setSelectedDurationId('custom')}
                          className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                            selectedDurationId === 'custom'
                              ? 'bg-gradient-to-r from-emerald-500 to-teal-600 border-emerald-400 text-slate-950 font-black shadow-md'
                              : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <div className="text-xs font-bold">Custom Duration</div>
                          <div className={`text-[10px] ${selectedDurationId === 'custom' ? 'text-slate-900 font-semibold' : 'text-slate-400'}`}>
                            Admin-allowed custom period
                          </div>
                        </button>
                      )}
                    </div>
                    {customDurationAllowedForPlacement && selectedDurationId === 'custom' && (
                      <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-800">
                        <div>
                          <label className="text-[11px] text-slate-400 font-bold">Duration Value</label>
                          <input
                            type="number"
                            min="1"
                            max={campaignConfig.formRules.maxCampaignDays || 365}
                            value={customDurationValue}
                            disabled={Boolean(selectedCampaignPurchase)}
                            onChange={(e) => setCustomDurationValue(Math.max(1, parseInt(e.target.value) || 1))}
                            className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400 font-bold">Time Unit</label>
                          <select
                            value={customDurationUnit}
                            disabled={Boolean(selectedCampaignPurchase)}
                             onChange={(e) => setCustomDurationUnit(e.target.value as AdDurationUnit)}
                            className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white"
                          >
                            <option value="hours">Hours</option>
                            <option value="days">Days</option>
                            <option value="weeks">Weeks</option>
                            <option value="months">Months</option>
                          </select>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-3 text-xs text-amber-200">
                    No package is currently enabled for this placement. Please contact the administrator or check back later.
                  </p>
                )}
              </div>
              )}

              {/* 5. Creative Details */}
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-300">Campaign Headline / Title *</label>
                    <span className={`text-[10px] font-mono font-bold ${formHeadline.length > headlineMax ? 'text-rose-400' : 'text-slate-400'}`}>
                      {formHeadline.length} / {headlineMax} chars
                    </span>
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={headlineMax}
                    value={formHeadline}
                    onChange={(e) => setFormHeadline(e.target.value)}
                    placeholder="e.g. Hiring 15+ Remote React Developers | Direct USD Payroll"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-300">Body Copy / Description</label>
                    <span className={`text-[10px] font-mono font-bold ${formBodyText.length > descMax ? 'text-rose-400' : 'text-slate-400'}`}>
                      {formBodyText.length} / {descMax} chars
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    maxLength={descMax}
                    value={formBodyText}
                    onChange={(e) => setFormBodyText(e.target.value)}
                    placeholder="Provide details about the job, course, relocation offer, or special announcement..."
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  ></textarea>
                </div>

                {formPlacement === 'promo-discount-banner' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-rose-500/25 bg-rose-500/5 p-2.5 sm:p-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-300">Customer Discount (%) *</label>
                      <input type="number" required min="1" max="100" step="1" value={formDiscountPercent}
                        onChange={(e) => setFormDiscountPercent(Math.min(100, Math.max(1, Number(e.target.value) || 1)))}
                        className="w-full px-2.5 sm:px-3.5 py-2 sm:py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-300">Promo Code (Optional)</label>
                      <input type="text" maxLength={40} value={formPromoCode} onChange={(e) => setFormPromoCode(e.target.value.slice(0, 40))}
                        placeholder="e.g. SAVE20" className="w-full px-2.5 sm:px-3.5 py-2 sm:py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                      />
                    </div>
                  </div>
                )}

                {/* Mini Bar is text-only; image input is unavailable for this placement. */}
                {formPlacement === 'top-header-mini-bar' ? (
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-[11px] text-emerald-200">
                    Mini Bar supports text and an optional CTA destination only. Images are disabled; the destination URL is never printed in the ticker.
                  </div>
                ) : <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300">Banner Graphic or Logo Image URL</label>
                  <div className="flex items-center space-x-2">
                    <input
                      type="text"
                      value={formImageUrl}
                      onChange={(e) => setFormImageUrl(e.target.value)}
                      placeholder="https://..."
                      className="flex-1 px-2.5 sm:px-3.5 py-2 sm:py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <label className="px-3 py-2 sm:py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded-xl text-xs font-bold flex items-center space-x-1.5 cursor-pointer transition-all">
                      <Upload className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Upload</span>
                      <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
                    </label>
                  </div>
                </div>}

                {/* CTA text & link */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-300 truncate">{formPlacement === 'top-header-mini-bar' ? 'Heading' : 'CTA Button'}</label>
                      <span className={`text-[10px] font-mono font-bold ${formCtaText.length > ctaMax ? 'text-rose-400' : 'text-slate-400'}`}>
                        {formCtaText.length}/{ctaMax}
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={ctaMax}
                      value={formCtaText}
                      onChange={(e) => setFormCtaText(e.target.value)}
                      placeholder={formPlacement === 'top-header-mini-bar' ? 'Click Now' : 'e.g. Apply Now'}
                      className="w-full px-2.5 sm:px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-300 truncate">{formPlacement === 'top-header-mini-bar' ? 'URL' : 'Target URL / Tab'}</label>
                    <input
                      type="text"
                      value={formCtaUrl}
                      onChange={(e) => setFormCtaUrl(e.target.value)}
                      placeholder="#jobs or https://..."
                      className="w-full px-2.5 sm:px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                    />
                  </div>
                </div>

                {/* Badge text & Color theme */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {campaignConfig.formRules.showBadgeField !== false && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-300">Badge Label Tag</label>
                      <span className={`text-[10px] font-mono font-bold ${formBadgeText.length > badgeMax ? 'text-rose-400' : 'text-slate-400'}`}>
                        {formBadgeText.length} / {badgeMax} chars
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={badgeMax}
                      value={formBadgeText}
                      onChange={(e) => setFormBadgeText(e.target.value)}
                      placeholder="e.g. Featured Employer, Special Offer"
                      className="w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                    />
                  </div>
                  )}

                  <div className={`space-y-1.5 ${campaignConfig.formRules.showBadgeField === false ? 'col-span-2' : ''}`}>
                    <label className="text-xs font-bold text-slate-300">Color Theme & Palette</label>
                    <select
                      value={formTheme}
                      onChange={(e) => setFormTheme(e.target.value as AdTheme)}
                      className="w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                    >
                      <option value="emerald">Emerald Green (Verified Pro)</option>
                      <option value="indigo">Indigo Tech (High Tech)</option>
                      <option value="amber">Amber Gold (Urgent / Govt)</option>
                      <option value="rose">Rose Red (Special Promo)</option>
                      <option value="slate">Slate Charcoal (Corporate)</option>
                      <option value="gradient-purple">Purple Gradient (AI & Tech)</option>
                      <option value="gradient-ocean">Ocean Blue (Gulf & Relocation)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Submit Button & Wallet Deduction Notice */}
              <div className="pt-4 border-t border-slate-800 space-y-3">
                {hasMatchingCampaignCredit && <label className="flex items-start gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-100 cursor-pointer">
                  <input type="checkbox" checked={useSubscriptionCredit} onChange={e => setUseSubscriptionCredit(e.target.checked)} className="mt-0.5" />
                  <span><strong>Use subscription campaign credit</strong><span className="block mt-1 text-[10px] text-indigo-200/80">One matching credit is available for {getPlacementDisplayName(formPlacement)} · {costCalculation.durationDisplay}{formPlacement === 'sms-broadcast' ? ` · ${formSmsRecipientsCount.toLocaleString()} recipients` : ''}. No wallet deduction will be made.</span></span>
                </label>}
                {useSubscriptionCredit && hasMatchingCampaignCredit ? (
                  <div className="p-3 bg-indigo-500/10 border border-indigo-500/30 rounded-xl text-xs text-indigo-200">
                    <CheckCircle2 className="inline w-4 h-4 mr-2" />One subscription campaign credit will cover this exact placement and duration. Your wallet will not be charged.
                  </div>
                ) : isReservedCampaignPurchase ? (
                  <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs text-emerald-200">
                    <CheckCircle2 className="inline w-4 h-4 mr-2" />Payment already verified. PKR {reservedCampaignAmount.toLocaleString()} is held in escrow for this exact package; no second wallet deduction or deposit is required.
                  </div>
                ) : isWalletSufficient ? (
                  <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center justify-between text-xs text-emerald-300">
                    <span className="flex items-center space-x-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      <span>Wallet balance sufficient: <strong>PKR {costCalculation.totalCostPkr.toLocaleString()}</strong> will be deducted.</span>
                    </span>
                    <span className="font-mono font-bold text-emerald-400">Balance after: PKR {(walletBalance - costCalculation.totalCostPkr).toLocaleString()}</span>
                  </div>
                ) : (
                  <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-center justify-between text-xs text-amber-300">
                    <span className="flex items-center space-x-2">
                      <AlertCircle className="w-4 h-4 text-amber-400" />
                      <span>Deficit: <strong>PKR {walletDeficit.toLocaleString()}</strong> needed to submit this campaign.</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDepositAmountInput(Math.max(500, walletDeficit));
                        setIsDepositModalOpen(true);
                      }}
                      className="px-3 py-1 bg-amber-500 text-slate-950 rounded-lg font-black text-xs hover:bg-amber-400 cursor-pointer"
                    >
                      + Deposit PKR {walletDeficit.toLocaleString()}
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmittingCampaign || isAtCapacity || (!isReservedCampaignPurchase && (!selectedPlacementOpt?.isEnabled || !hasAvailableDuration)) || !canSubmitCampaign}
                  className={`w-full py-3.5 rounded-2xl font-black text-sm shadow-xl flex items-center justify-center space-x-2 transition-all cursor-pointer active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed ${
                    canSubmitCampaign
                      ? 'bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-400 hover:to-teal-400 text-slate-950 shadow-emerald-500/20'
                      : 'bg-gradient-to-r from-amber-500 to-orange-600 text-slate-950 hover:from-amber-400 hover:to-orange-500'
                  }`}
                >
                  {isSubmittingCampaign
                    ? <span aria-hidden="true" className="h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
                    : <Send className="w-4 h-4" />}
                  <span aria-live="polite">
                    {isSubmittingCampaign
                      ? (useSubscriptionCredit ? 'Redeeming Campaign Credit...' : 'Processing Wallet Payment & Submitting Campaign...')
                      : useSubscriptionCredit && hasMatchingCampaignCredit
                      ? 'Submit Campaign Using 1 Subscription Credit'
                      : isReservedCampaignPurchase
                      ? `Submit Paid Campaign for Admin Approval (PKR ${reservedCampaignAmount.toLocaleString()} already reserved)`
                      : isWalletSufficient
                      ? `Submit Campaign for Admin Approval (PKR ${costCalculation.totalCostPkr.toLocaleString()})`
                      : `Deposit Funds to Submit Campaign (Deficit: PKR ${walletDeficit.toLocaleString()})`
                    }
                  </span>
                </button>
              </div>

            </form>
          </div>

          {/* Right Live Summary & Dynamic Pricing Matrix (5 Cols) */}
          <div className="lg:col-span-5 space-y-6">
            
            {/* Dynamic Price Breakdown Card */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-4">
              <h3 className="text-sm font-black uppercase tracking-wider text-slate-400 flex items-center justify-between">
                <span className="flex items-center space-x-1.5">
                  <Receipt className="w-4 h-4 text-emerald-400" />
                  <span>Itemized Fee Calculation</span>
                </span>
                <span className="text-[10px] text-emerald-400 font-bold bg-emerald-500/20 px-2 py-0.5 rounded-full border border-emerald-500/30">
                  Live Rate Card
                </span>
              </h3>

              <div className="space-y-2.5 text-xs text-slate-300">
                <div className="flex items-center justify-between py-1.5 border-b border-slate-800/80">
                  <span className="text-slate-400">Duration ({costCalculation.durationDisplay}) Base Fee:</span>
                  <span className="font-mono font-bold text-white">PKR {costCalculation.baseCost.toLocaleString()}</span>
                </div>

                <div className="flex items-center justify-between py-1.5 border-b border-slate-800/80">
                  <span className="text-slate-400">Placement Multiplier ({getPlacementDisplayName(formPlacement)}):</span>
                  <span className="font-mono font-bold text-indigo-300">{costCalculation.placementMultiplier}x</span>
                </div>

                <div className="flex items-center justify-between py-1.5 border-b border-slate-800/80">
                  <span className="text-slate-400">Page Distribution Multiplier ({formTargetPages.length} Pages):</span>
                  <span className="font-mono font-bold text-amber-300">{costCalculation.pageMultiplier}x</span>
                </div>

                {formType === 'sms' && (
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-800/80">
                    <span className="text-slate-400">SMS Contacts Dispatch Fee ({formSmsRecipientsCount} SMS):</span>
                    <span className="font-mono font-bold text-purple-300">PKR {costCalculation.smsFee.toLocaleString()}</span>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 text-sm font-black text-white">
                  <span className="text-emerald-400">Total Campaign Fee:</span>
                  <span className="font-mono text-xl text-emerald-400">PKR {costCalculation.totalCostPkr.toLocaleString()}</span>
                </div>
              </div>
            </div>

            {/* Live Context & Placement Simulator */}
            <CampaignLiveContextPreview
              campaign={{
                id: 'preview-draft',
                title: formTitle || 'My Ad Campaign',
                type: formType,
                targetPages: formTargetPages,
                placement: formPlacement,
                status: 'active',
                headline: formHeadline || 'Boost Your Career with Top Verified Recruiters',
                bodyText: formBodyText || 'Get matched with remote tech and engineering positions across Pakistan & abroad.',
                imageUrl: formPlacement === 'top-header-mini-bar' ? undefined : formImageUrl,
                ctaText: formCtaText || 'Explore Now',
                ctaUrl: formCtaUrl || '#',
                badgeText: formBadgeText || 'Featured Opportunity',
                theme: formTheme,
                dismissable: formDismissable
              }}
              portalPages={campaignConfig.portalPages}
              textLimits={campaignConfig.textLimits}
            />

          </div>

        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 3: WALLET OVERVIEW & RATE CARD */}
      {/* ========================================================================= */}
      {activeSubTab === 'wallet' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          {/* Rate Card Matrix (7 cols) */}
          <div className="lg:col-span-7 space-y-4">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                <div>
                  <h3 className="text-base font-black text-white flex items-center space-x-2">
                    <Receipt className="w-5 h-5 text-emerald-400" />
                    <span>Campaign Package Information</span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    Package details and prices are shown only when configured and enabled by the administrator.
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                <p className="text-xs leading-relaxed text-slate-300">
                  Package availability, duration and pricing are controlled by the administrator. Only enabled packages for the selected placement are available in the campaign form.
                </p>
              </div>


            </div>
          </div>

          {/* Wallet Balance & Deposit Actions (5 cols) */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-black text-white flex items-center space-x-2">
                  <Wallet className="w-5 h-5 text-emerald-400" />
                  <span>Wallet Management</span>
                </h3>
                <span className="text-xs text-slate-400">Unified Account</span>
              </div>

              <div className="p-5 rounded-2xl bg-gradient-to-br from-slate-950 to-slate-900 border border-slate-700/80 space-y-3">
                <div className="text-xs text-slate-400 font-bold uppercase">Current Usable Balance</div>
                <div className="text-3xl font-black text-emerald-400 flex items-baseline space-x-1.5 font-mono">
                  <span>PKR</span>
                  <span>{walletBalance.toLocaleString()}</span>
                </div>
                <p className="text-xs text-slate-400">
                  Funds in your wallet are automatically deducted when campaigns or jobs are submitted for administrator review.
                </p>
                <button
                  onClick={() => {
                    setDepositAmountInput(5000);
                    setIsDepositModalOpen(true);
                  }}
                  className="w-full py-3 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-black text-xs rounded-xl shadow-lg shadow-emerald-500/20 flex items-center justify-center space-x-2 transition-all cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Submit Wallet Deposit Proof</span>
                </button>
              </div>

              {/* Supported Gateways list */}
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <div className="text-xs font-bold text-slate-300">Supported Manual Channels (Admin Verified):</div>
                <div className="grid grid-cols-3 gap-2 text-xs text-slate-300">
                  <div className="p-2 bg-slate-950 rounded-lg border border-slate-800 flex items-center space-x-2">
                    <span className="w-2 h-2 rounded-full bg-red-500"></span>
                    <span>JazzCash</span>
                  </div>
                  <div className="p-2 bg-slate-950 rounded-lg border border-slate-800 flex items-center space-x-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                    <span>Easypaisa</span>
                  </div>
                  <div className="p-2 bg-slate-950 rounded-lg border border-slate-800 flex items-center space-x-2">
                    <span className="w-2 h-2 rounded-full bg-indigo-500"></span>
                    <span>Raast / IBAN</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: DEPOSIT FUNDS INTO WALLET (4-STEP PROGRESSIVE WIZARD) */}
      {/* ========================================================================= */}
      <WalletDepositModal
        isOpen={isDepositModalOpen}
        initialAmount={depositAmountInput}
        minDefaultDepositPkr={pricingConfig.minDepositAmountPkr || 500}
        attachedPlan={depositAttachedPlan}
        currentWalletBalance={walletBalance}
        onClose={() => { setIsDepositModalOpen(false); setDepositAttachedPlan(null); }}
        onDepositWallet={onDepositWallet}
      />

      {/* ========================================================================= */}
      {/* MODAL: COMPLETE CAMPAIGN DETAILS */}
      {/* ========================================================================= */}
      {detailsAd && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-6 bg-slate-950/85 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Campaign details">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl sm:rounded-3xl p-4 sm:p-6 max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <span className="text-[10px] uppercase tracking-wider font-black text-emerald-400">Campaign record</span>
                <h3 className="text-lg sm:text-xl font-black text-white mt-1">{detailsAd.title}</h3>
                <p className="text-xs text-slate-400 mt-1">Campaign ID: <span className="font-mono">{detailsAd.id}</span></p>
              </div>
              <button type="button" onClick={() => setDetailsAd(null)} className="p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white" aria-label="Close campaign details"><XCircle className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              {[
                ['Campaign status', detailsAd.status],
                ['Approval status', detailsAd.approvalStatus || 'Not provided'],
                ['Payment status', detailsAd.paymentStatus || 'Not provided'],
                ['Campaign type', detailsAd.type],
                ['Placement', getPlacementDisplayName(detailsAd.placement)],
                ['Duration', detailsAd.durationDisplay || (detailsAd.durationValue ? `${detailsAd.durationValue} ${detailsAd.durationUnit || ''}` : 'Not provided')],
                ['Start date/time', detailsAd.scheduledStartAt || (detailsAd.status === 'pending_approval' || detailsAd.approvalStatus === 'Pending' ? 'After admin approval' : 'Not recorded')],
                ['End date/time', detailsAd.scheduledEndAt || (detailsAd.status === 'pending_approval' || detailsAd.approvalStatus === 'Pending' ? 'Set when campaign is approved' : 'Not recorded')],
                ['Renewal / relaunch', 'Completed campaigns can be relaunched as a new campaign; automatic extension is not enabled.'],
                ['Campaign cost', typeof detailsAd.campaignCostPkr === 'number' ? `PKR ${detailsAd.campaignCostPkr.toLocaleString()}` : 'Not provided'],
                ['Wallet transaction', detailsAd.walletTxId],
                ['Created', detailsAd.createdAt],
                ['Last updated', detailsAd.updatedAt],
                ['Approved at', detailsAd.approvedAt],
                ['Approved by', detailsAd.approvedBy],
                ['Rejected at', detailsAd.rejectedAt],
                ['SMS status', detailsAd.smsStatus],
                ['SMS sender ID', detailsAd.smsSenderId],
                ['SMS audience', detailsAd.smsAudience],
                ['SMS recipients', typeof detailsAd.smsRecipientsCount === 'number' ? detailsAd.smsRecipientsCount.toLocaleString() : undefined],
                ['SMS sent at', detailsAd.smsSentAt],
                ['Impressions', typeof detailsAd.impressions === 'number' ? detailsAd.impressions.toLocaleString() : '0'],
                ['Clicks', typeof detailsAd.clicks === 'number' ? detailsAd.clicks.toLocaleString() : '0'],
                ['Submitted by', detailsAd.submittedByUserName],
                ['Submitter email', detailsAd.submittedByUserEmail],
                ['Submitter phone', detailsAd.submittedByUserPhone]
              ].filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '').map(([label, value]) => (
                <div key={label} className="p-3 bg-slate-950 border border-slate-800 rounded-xl min-w-0">
                  <div className="text-[9px] uppercase tracking-wide text-slate-500 font-bold mb-1">{label}</div>
                  <div className="text-slate-200 font-semibold break-words">{String(value)}</div>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl">
                <div className="text-[10px] uppercase tracking-wide text-slate-500 font-bold mb-2">Target pages</div>
                <div className="flex flex-wrap gap-1.5">
                  {(detailsAd.targetPages || []).length ? detailsAd.targetPages.map((page) => (
                    <span key={page} className="px-2 py-1 rounded-md bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-[10px] font-bold">{getPageDisplayName(page)}</span>
                  )) : <span className="text-xs text-slate-400">Not specified</span>}
                </div>
              </div>
              <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl">
                <div className="text-[10px] uppercase tracking-wide text-slate-500 font-bold mb-2">Campaign controls</div>
                <div className="text-xs text-slate-300 space-y-1">
                  <div>Theme: {detailsAd.theme || 'Default'}</div>
                  <div>Background color: {detailsAd.customBgColor || 'Theme default'}</div>
                  <div>Text color: {detailsAd.customTextColor || 'Theme default'}</div>
                  <div>Dismissable: {detailsAd.dismissable ? 'Yes' : 'No'}</div>
                  <div>Priority: {detailsAd.priority || 'Normal'}</div>
                  <div>Auto-close: {typeof detailsAd.autoCloseDelay === 'number' ? `${detailsAd.autoCloseDelay} seconds` : 'Not set'}</div>
                </div>
              </div>
            </div>
            <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
              <div className="text-[10px] uppercase tracking-wide text-slate-500 font-bold">Creative content</div>
              <div className="text-sm text-white font-bold">{detailsAd.headline || 'No headline provided'}</div>
              <p className="text-xs text-slate-300 whitespace-pre-wrap break-words">{detailsAd.bodyText || 'No body text provided'}</p>
              <div className="text-xs text-slate-400">Badge: {detailsAd.badgeText || 'Not set'} · CTA: {detailsAd.ctaText || 'Not set'}</div>
              <div className="text-xs text-slate-400 break-all">Destination: {detailsAd.ctaUrl || 'Not set'}</div>
              {detailsAd.imageUrl && <a href={detailsAd.imageUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-emerald-300 underline">Open campaign image</a>}
            </div>
            {detailsAd.rejectionReason && (
              <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-800/50 text-xs text-rose-200">
                <div className="font-bold text-rose-300 mb-1">Administrator rejection reason</div>
                {detailsAd.rejectionReason}
              </div>
            )}
            <div className="flex justify-end">
              <button type="button" onClick={() => setDetailsAd(null)} className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold">Close details</button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: LIVE PREVIEW LIGHTBOX */}
      {/* ========================================================================= */}
      {previewAd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl space-y-6 relative">
            <button
              onClick={() => setPreviewAd(null)}
              className="absolute top-5 right-5 p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white cursor-pointer"
            >
              <XCircle className="w-5 h-5" />
            </button>

            <div className="space-y-1">
              <span className="text-[10px] uppercase font-bold text-emerald-400 bg-emerald-500/20 px-2 py-0.5 rounded-full border border-emerald-500/30">
                Interactive Preview
              </span>
              <h3 className="text-lg font-black text-white">{previewAd.title}</h3>
              <p className="text-xs text-slate-400">
                Placement: <strong>{getPlacementDisplayName(previewAd.placement)}</strong> • Duration: <strong>{previewAd.durationDisplay || (previewAd.durationValue ? `${previewAd.durationValue} ${previewAd.durationUnit || ''}`.trim() : 'Not set')}</strong>
              </p>
            </div>

            {/* Render Ad Body */}
            <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 space-y-3">
              {previewAd.imageUrl && (
                <img
                  src={previewAd.imageUrl}
                  alt={previewAd.headline}
                  className="w-full h-44 rounded-xl object-cover border border-slate-800"
                />
              )}
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-black uppercase">
                  {previewAd.badgeText || 'Sponsored'}
                </span>
                <span className="text-[10px] text-slate-400">Live Preview</span>
              </div>
              <h4 className="text-sm font-black text-white">{previewAd.headline}</h4>
              <p className="text-xs text-slate-300 leading-relaxed">{previewAd.bodyText}</p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = String(previewAd.ctaUrl || '').trim();
                    if (target.startsWith('#')) {
                      const internalTarget = target.slice(1).split(/[/?]/)[0].toLowerCase();
                      const internalTabs: Record<string, 'jobs' | 'cv' | 'alerts' | 'dashboard'> = {
                        jobs: 'jobs',
                        cv: 'cv',
                        alerts: 'alerts',
                        dashboard: 'dashboard'
                      };
                      const destinationTab = internalTabs[internalTarget];
                      if (destinationTab && onNavigateGlobalTab) {
                        setPreviewAd(null);
                        onNavigateGlobalTab(destinationTab);
                      }
                      return;
                    }
                    try {
                      const parsed = new URL(target, window.location.origin);
                      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                        window.open(parsed.href, '_blank', 'noopener,noreferrer');
                      }
                    } catch {
                      // Ignore invalid campaign destinations; never execute script URLs.
                    }
                  }}
                  className="w-full py-2.5 bg-gradient-to-r from-emerald-500 to-teal-600 text-slate-950 font-black text-xs rounded-xl shadow-lg shadow-emerald-500/20 cursor-pointer"
                >
                  {previewAd.ctaText || 'Learn More'}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-400 pt-2 border-t border-slate-800">
              <span>Status: <strong className="text-white capitalize">{previewAd.status}</strong></span>
              <button
                onClick={() => setPreviewAd(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-bold cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};