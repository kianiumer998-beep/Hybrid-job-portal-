import React, { useState, useEffect, useRef } from 'react';
import { api } from '../../services/api';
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
  AD_BANNER_PRESETS,
  PlacementImageLayoutKey,
  resolvePlacementCardSettings,
  resolvePlacementImageLayout
} from '../../types/ad';
import { UserAccount } from '../../types/job';
import { CampaignLiveContextPreview } from './CampaignLiveContextPreview';
import { getCampaignImageSpec } from './campaignImageSpecs';
import { CampaignImageCropper } from './CampaignImageCropper';
import { WalletDepositModal, AttachedDepositPlan } from './WalletDepositModal';
import { ServiceAvailabilityNotice, ServiceAvailabilityNoticeGroup } from '../common/ServiceAvailabilityNotice';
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
  const [paidServiceDiscounts, setPaidServiceDiscounts] = useState<any>(null);

  useEffect(() => {
    let active = true;
    api.pricing.get().then((res) => {
      if (active && res?.success) setPaidServiceDiscounts(res.pricing?.paidServiceDiscounts || null);
    }).catch(() => {
      if (active) setPaidServiceDiscounts(null);
    });
    return () => { active = false; };
  }, []);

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
  const [isPlacementDropdownOpen, setIsPlacementDropdownOpen] = useState<boolean>(false);
  const placementDropdownRef = useRef<HTMLDivElement>(null);
  const [isTargetPagesDropdownOpen, setIsTargetPagesDropdownOpen] = useState<boolean>(false);
  const targetPagesDropdownRef = useRef<HTMLDivElement>(null);
  const [isTimeframeDropdownOpen, setIsTimeframeDropdownOpen] = useState<boolean>(false);
  const timeframeDropdownRef = useRef<HTMLDivElement>(null);
  const [formErrorNotice, setFormErrorNotice] = useState<string | null>(null);
  const [pendingDeleteAd, setPendingDeleteAd] = useState<Advertisement | null>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (placementDropdownRef.current && !placementDropdownRef.current.contains(event.target as Node)) {
        setIsPlacementDropdownOpen(false);
      }
      if (targetPagesDropdownRef.current && !targetPagesDropdownRef.current.contains(event.target as Node)) {
        setIsTargetPagesDropdownOpen(false);
      }
      if (timeframeDropdownRef.current && !timeframeDropdownRef.current.contains(event.target as Node)) {
        setIsTimeframeDropdownOpen(false);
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
  const [formImageUrl, setFormImageUrl] = useState<string>('');
  const [cropSource, setCropSource] = useState<string | null>(null);
  const [formImageDimensions, setFormImageDimensions] = useState<{ width: number; height: number } | null>(null);
  const [formCtaText, setFormCtaText] = useState<string>('Learn More');
  const [formCtaUrl, setFormCtaUrl] = useState<string>('#jobs');
  const [formBadgeText, setFormBadgeText] = useState<string>('Featured Partner');
  const [formTheme, setFormTheme] = useState<AdTheme>('indigo');
  const [formDismissable, setFormDismissable] = useState<boolean>(true);
  // These values are populated only from admin-published promotional offers.
  const [formDiscountPercent, setFormDiscountPercent] = useState<number>(10);
  const [formPromoCode, setFormPromoCode] = useState<string>('');
  
  // SMS specific
  const [formSmsSenderId, setFormSmsSenderId] = useState<string>('HybridJobs');
  const [formSmsAudience, setFormSmsAudience] = useState<'All Registered Users' | 'Pro Subscribers Only' | 'Job Seekers' | 'Employers'>('All Registered Users');
  const [formSmsRecipientsCount, setFormSmsRecipientsCount] = useState<number>(2500);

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
  const rawCostCalculation = calculateCampaignCost(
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
  const adDiscountConfig = paidServiceDiscounts?.services?.advertisement;
  const adDiscountPercent = paidServiceDiscounts?.enabled === true && adDiscountConfig?.enabled === true && !rawCostCalculation.isFreeOverride
    ? Math.min(100, Math.max(0, Number(adDiscountConfig.percent) || 0))
    : 0;
  const adDiscountAmount = Math.min(Math.max(0, rawCostCalculation.totalCostPkr - 1), Math.round(rawCostCalculation.totalCostPkr * adDiscountPercent / 100));
  const costCalculation = {
    ...rawCostCalculation,
    originalPrice: rawCostCalculation.totalCostPkr,
    discountPercent: adDiscountAmount > 0 ? adDiscountPercent : 0,
    discountAmount: adDiscountAmount,
    totalCostPkr: Math.max(0, rawCostCalculation.totalCostPkr - adDiscountAmount)
  };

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

  const fillQuickSampleCreative = () => {
    setFormErrorNotice(null);
    const placementSample: Record<AdPlacement, { headline: string; body: string; cta: string; badge: string }> = {
      'top-header': {
        headline: 'Hiring Senior Full-Stack & Cloud Engineers | Remote & Islamabad',
        body: 'Competitive USD & PKR packages with fast 48-hour technical screening.',
        cta: 'Apply Now',
        badge: 'Featured Employer'
      },
      'top-header-mini-bar': {
        headline: 'Now Hiring Remote React & Node.js Developers',
        body: 'Fast-track interviews open this week.',
        cta: 'View Jobs',
        badge: 'Hiring'
      },
      'feed-inline': {
        headline: '2026 Tech Fellowship & Direct Career Placement Open',
        body: 'Verified hiring partners across Lahore, Karachi, Islamabad, and remote Gulf teams.',
        cta: 'Explore Roles',
        badge: 'Verified Partner'
      },
      'popup-modal': {
        headline: 'Priority Applications Open — Cloud & AI Engineering Cohort',
        body: 'Apply directly for verified remote and on-site engineering positions.',
        cta: 'View Opportunities',
        badge: 'Priority Notice'
      },
      'toast-float': {
        headline: 'New Remote Roles Posted Today',
        body: 'Explore verified engineering & product positions open now.',
        cta: 'Check Jobs',
        badge: 'Instant Alert'
      },
      'sidebar': {
        headline: 'Stand Out to Top Recruiters',
        body: 'Get priority visibility with our verified ATS resume review.',
        cta: 'Learn More',
        badge: 'Sponsored'
      },
      'sms-broadcast': {
        headline: 'Weekly Career Digest',
        body: 'HybridJobs Alert: Verified remote & Islamabad roles posted today. Apply at hybridjobs.pk/jobs',
        cta: 'Apply Now',
        badge: 'SMS Alert'
      },
      'promo-discount-banner': {
        headline: 'Limited-Time Career & Training Offer',
        body: 'Save on verified certification tracks and priority hiring referrals.',
        cta: 'Claim Offer',
        badge: 'Special Offer'
      },
      'dynamic-announcement-card': {
        headline: 'National Hiring & Recruitment Drive 2026',
        body: 'Submit your updated profile for upcoming interviews across major cities.',
        cta: 'Apply Now',
        badge: 'Announcement'
      }
    };
    const sample = placementSample[formPlacement] || placementSample['top-header'];
    setFormHeadline(sample.headline.slice(0, headlineMax));
    setFormBodyText(sample.body.slice(0, descMax));
    setFormCtaText(sample.cta.slice(0, ctaMax));
    setFormBadgeText(sample.badge.slice(0, badgeMax));
    setFormCtaUrl('#jobs');
  };

  const selectedPlacementOpt = campaignConfig.placementOptions.find(p => p.id === formPlacement);
  const visualPlacement = formPlacement !== 'top-header-mini-bar' && formPlacement !== 'sms-broadcast';
  const placementCardSettings = visualPlacement ? resolvePlacementCardSettings(campaignConfig.placementCardSettings, formPlacement as PlacementImageLayoutKey) : null;
  const placementImageLayoutCfg = visualPlacement ? resolvePlacementImageLayout(campaignConfig.placementImageLayouts, formPlacement as PlacementImageLayoutKey) : null;
  const imageAllowedByLayout = placementImageLayoutCfg ? (placementImageLayoutCfg.enabled !== false && placementImageLayoutCfg.layoutMode !== 'hidden') : false;
  const placementContentMode = formPlacement === 'top-header-mini-bar'
    ? 'text-only'
    : placementCardSettings?.contentMode === 'image-only'
    ? 'image-only'
    : (!imageAllowedByLayout || placementCardSettings?.contentMode === 'text-only')
    ? 'text-only'
    : 'image-text';
  const requiresCampaignImage = visualPlacement && placementContentMode !== 'text-only';
  const allowsCampaignText = placementContentMode !== 'image-only';

  const campaignImageSpec = requiresCampaignImage ? getCampaignImageSpec(formPlacement) : null;
  const imageRatioMismatch = Boolean(campaignImageSpec && formImageDimensions && Math.abs((formImageDimensions.width / formImageDimensions.height) - (campaignImageSpec.width / campaignImageSpec.height)) / (campaignImageSpec.width / campaignImageSpec.height) > 0.15);

  // Read image dimensions for guidance only; never reject a valid image for its dimensions.
  useEffect(() => {
    if (!formImageUrl.trim()) { setFormImageDimensions(null); return; }
    let active = true;
    const image = new Image();
    image.onload = () => { if (active && image.naturalWidth > 0 && image.naturalHeight > 0) setFormImageDimensions({ width: image.naturalWidth, height: image.naturalHeight }); };
    image.onerror = () => { if (active) setFormImageDimensions(null); };
    image.src = formImageUrl;
    return () => { active = false; };
  }, [formImageUrl]);

  // Image Upload helper
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      const msg = 'Campaign image must be a PNG, JPEG, or WebP file.';
      setFormErrorNotice(msg);
      setBannerNotice({ type: 'error', text: msg });
      e.target.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      const msg = 'Campaign image must be smaller than 5 MB.';
      setFormErrorNotice(msg);
      setBannerNotice({ type: 'error', text: msg });
      e.target.value = '';
      return;
    }
    setFormErrorNotice(null);

    // Compress campaign artwork in the browser before Base64 encoding. The backend
    // still validates the actual bytes and enforces its 5 MB hard limit.
    const readAsDataUrl = (blob: Blob) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target?.result) setCropSource(event.target.result as string);
      };
      reader.onerror = () => {
        const msg = 'Campaign image could not be read. Please choose the image again.';
        setFormErrorNotice(msg);
        setBannerNotice({ type: 'error', text: msg });
      };
      reader.readAsDataURL(blob);
    };

    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      try {
        const maxWidth = 1920;
        const maxHeight = 1080;
        const scale = Math.min(1, maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) {
          readAsDataUrl(file);
          return;
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((compressed) => {
          if (compressed && compressed.size > 0 && compressed.size < file.size) readAsDataUrl(compressed);
          else readAsDataUrl(file);
        }, 'image/webp', 0.84);
      } catch {
        readAsDataUrl(file);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      readAsDataUrl(file);
    };
    image.src = objectUrl;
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
    setFormErrorNotice(null);

    const failValidation = (msg: string) => {
      setFormErrorNotice(msg);
      setBannerNotice({ type: 'error', text: msg });
    };

    if (allowsCampaignText && !formHeadline.trim()) {
      failValidation('Please enter a campaign headline before submitting.');
      return;
    }
    if (allowsCampaignText && textLimits.enabled !== false) {
      if (formHeadline.length > headlineMax) {
        failValidation(`Headline exceeds ${headlineMax} characters (currently ${formHeadline.length}).`);
        return;
      }
      if (formBodyText.length > descMax) {
        failValidation(`Description exceeds ${descMax} characters (currently ${formBodyText.length}).`);
        return;
      }
      if (formBadgeText.length > badgeMax) {
        failValidation(`Badge label exceeds ${badgeMax} characters (currently ${formBadgeText.length}).`);
        return;
      }
      if (formCtaText.length > ctaMax) {
        failValidation(`CTA button text exceeds ${ctaMax} characters (currently ${formCtaText.length}).`);
        return;
      }
    }
    if (!selectedCampaignPurchase && !selectedPlacementOpt?.isEnabled) {
      failValidation('This campaign placement is currently disabled. Please select an available placement.');
      return;
    }
    const minimumDurationHours = Math.max(1, Math.floor(Number(selectedPlacementOpt?.minDurationHours) || 1));
    if (!selectedCampaignPurchase && costCalculation.durationHours < minimumDurationHours) {
      failValidation(`Minimum campaign duration for this placement is ${minimumDurationHours} hour(s).`);
      return;
    }
    if (selectedDurationId === 'custom' && !customDurationAllowedForPlacement) {
      failValidation('Custom duration is not enabled for this placement. Please select a duration package.');
      return;
    }
    if (isAtCapacity) {
      failValidation('All slots for this placement are currently reserved. Please try again later.');
      return;
    }
    if (formPlacement === 'top-header-mini-bar' && formCtaUrl.trim() && !/^(https?:\/\/|#)/i.test(formCtaUrl.trim())) {
      failValidation('Mini Bar destination must be a valid http(s) URL or an internal # route.');
      return;
    }

    // 1. Mandatory image rule check (Mini Bar is intentionally text-only).
    if (requiresCampaignImage && !formImageUrl.trim()) {
      failValidation(placementContentMode === 'image-only'
        ? 'This placement is configured as Image Only. Please upload an image.'
        : 'This placement is configured as Image + Text. Please upload an image.');
      return;
    }

    // 2. Target page schedule and availability validation
    const pageValidation = validateCampaignTargetPages(formTargetPages, campaignConfig.portalPages);
    if (!pageValidation.valid) {
      const reasonsList = pageValidation.blockedPages.map(p => `${p.name}: ${p.reason}`).join(' · ');
      failValidation(`Selected page unavailable (${reasonsList}). Please select active pages.`);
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
      headline: allowsCampaignText ? formHeadline.trim() : getPlacementDisplayName(formPlacement),
      bodyText: allowsCampaignText ? formBodyText.trim() : '',
      imageUrl: formPlacement === 'top-header-mini-bar' || placementContentMode === 'text-only' ? undefined : (formImageUrl.trim() || undefined),
      ctaText: !allowsCampaignText && formPlacement !== 'top-header-mini-bar' ? undefined : formPlacement === 'top-header-mini-bar'
        ? (formCtaUrl.trim() ? (formCtaText.trim() || 'Click Now') : undefined)
        : (formCtaText.trim() || undefined),
      ctaUrl: !allowsCampaignText && formPlacement !== 'top-header-mini-bar' ? undefined : (formCtaUrl.trim() || undefined),
      badgeText: allowsCampaignText ? (formBadgeText.trim() || undefined) : undefined,
      discountPercent: formPlacement === 'promo-discount-banner' && Number.isFinite(Number(formDiscountPercent)) ? Math.min(100, Math.max(1, Math.round(Number(formDiscountPercent)))) : undefined,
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
      setFormImageUrl('');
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
    <div className="space-y-5 text-white">
      <ServiceAvailabilityNotice serviceId="advertisements" location="featurePage" compact />
      <ServiceAvailabilityNoticeGroup
        serviceIds={['ad_placement_top-header', 'ad_placement_top-header-mini-bar', 'ad_placement_feed-inline', 'ad_placement_popup-modal', 'ad_placement_toast-float', 'ad_placement_sidebar', 'ad_placement_sms-broadcast', 'ad_placement_promo-discount-banner', 'ad_placement_dynamic-announcement-card']}
        location="featurePage"
        compact
      />
      {/* Clean Executive Header & Wallet Strip */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg sm:text-2xl font-bold text-white tracking-tight">
              Campaign Manager
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 max-w-2xl">
              Launch banners, feed cards, popups, and SMS broadcasts with transparent live pricing and placement previews.
            </p>
          </div>

          {/* Wallet Summary & Primary Actions */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5 bg-slate-950/70 border border-slate-800 rounded-xl p-3 sm:px-4 sm:py-3 w-full lg:w-auto">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-emerald-400" />
                <span>My Wallet Balance</span>
              </div>
              <div className="text-xl sm:text-2xl font-bold text-emerald-400 font-mono tabular-nums mt-0.5">
                PKR {walletBalance.toLocaleString()}
              </div>
              {walletEscrowBalance > 0 && (
                <div className="text-[11px] font-medium text-amber-300 font-mono tabular-nums">
                  Escrow held: PKR {walletEscrowBalance.toLocaleString()}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setDepositAmountInput(2500);
                  setIsDepositModalOpen(true);
                }}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
                <span>Deposit Funds</span>
              </button>

              <button
                type="button"
                onClick={() => changeActiveSubTab('create')}
                className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Campaign</span>
              </button>
            </div>
          </div>
        </div>

        {/* Clean 4-Column Stat Strip (No nested boxes) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3.5 border-t border-slate-800/80 text-xs">
          <div>
            <div className="text-slate-400 text-[11px] font-medium">Total Campaigns</div>
            <div className="text-base sm:text-lg font-bold text-white mt-0.5 font-mono tabular-nums">{userAds.length}</div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px] font-medium">Active Running</div>
            <div className="text-base sm:text-lg font-bold text-emerald-400 mt-0.5 font-mono tabular-nums">
              {userAds.filter((a) => a.status === 'active').length}
            </div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px] font-medium">Total Impressions</div>
            <div className="text-base sm:text-lg font-bold text-white mt-0.5 font-mono tabular-nums">{totalUserImpressions.toLocaleString()}</div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px] font-medium">Clicks &amp; CTR</div>
            <div className="text-base sm:text-lg font-bold text-amber-300 mt-0.5 font-mono tabular-nums">
              {totalUserClicks.toLocaleString()} ({userCtr}%)
            </div>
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
                            type="button"
                            onClick={() => setPendingDeleteAd(ad)}
                            className="p-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 rounded-xl transition-all cursor-pointer"
                            title="Delete campaign"
                            aria-label={`Delete campaign ${ad.title}`}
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
      {activeSubTab === 'create' && (() => {
        const selectedPresetObj = availableDurationPresets.find((p) => p.id === selectedDurationId);
        const selectedTimeframeLabel =
          selectedDurationId === 'custom'
            ? `Custom (${customDurationValue} ${customDurationUnit})`
            : selectedPresetObj?.label || costCalculation.durationDisplay;

        const selectedPagesSummary =
          formPlacement === 'sms-broadcast'
            ? 'Direct Mobile SMS Recipients'
            : formTargetPages.includes('all')
            ? 'All Pages (Entire Site)'
            : formTargetPages.map((id) => campaignConfig.portalPages.find((p) => p.id === id)?.name || getPageDisplayName(id)).join(', ');

        const computeCostForPages = (candidatePages: AdTargetPage[]) =>
          calculateCampaignCost(
            pricingConfig,
            resolvedDurationUnit,
            resolvedDurationValue,
            formPlacement,
            candidatePages,
            formType === 'sms' ? formSmsRecipientsCount : 0,
            {
              campaignConfig,
              durationPresetId: selectedDurationId
            }
          );

        const computeCostForPreset = (presetId: string) =>
          calculateCampaignCost(
            pricingConfig,
            resolvedDurationUnit,
            resolvedDurationValue,
            formPlacement,
            formTargetPages,
            formType === 'sms' ? formSmsRecipientsCount : 0,
            {
              campaignConfig,
              durationPresetId: presetId
            }
          );

        const getPlacementInputSummary = (placementId: AdPlacement) => {
          if (placementId === 'top-header-mini-bar') {
            return {
              mode: 'text-only' as const,
              shortLabel: 'Text Only',
              tags: ['Text Only']
            };
          }
          if (placementId === 'sms-broadcast') {
            return {
              mode: 'text-only' as const,
              shortLabel: 'SMS Text',
              tags: ['SMS']
            };
          }
          const cardCfg = resolvePlacementCardSettings(campaignConfig.placementCardSettings, placementId as PlacementImageLayoutKey);
          const layoutCfg = resolvePlacementImageLayout(campaignConfig.placementImageLayouts, placementId as PlacementImageLayoutKey);
          const imageEnabled = layoutCfg.enabled !== false && layoutCfg.layoutMode !== 'hidden';
          if (cardCfg.contentMode === 'image-only') {
            return {
              mode: 'image-only' as const,
              shortLabel: 'Image Only',
              tags: ['Image Only']
            };
          }
          if (cardCfg.contentMode === 'text-only' || !imageEnabled) {
            return {
              mode: 'text-only' as const,
              shortLabel: 'Text Only',
              tags: ['Text Only']
            };
          }
          return {
            mode: 'image-text' as const,
            shortLabel: 'Image + Text',
            tags: ['Image', 'Text']
          };
        };

        const enabledPlacements = campaignConfig.placementOptions.filter((p) => p.isEnabled);
        const activePlacementInfo = getPlacementInputSummary(formPlacement);

        const handleSelectPlacement = (nextPlacement: AdPlacement) => {
          const nextPlacementOption = campaignConfig.placementOptions.find((option) => option.id === nextPlacement);
          setFormPlacement(nextPlacement);
          setIsPlacementDropdownOpen(false);

          if (nextPlacement === 'popup-modal') setFormType('popup');
          else if (nextPlacement === 'toast-float') setFormType('notification');
          else if (nextPlacement === 'sms-broadcast') setFormType('sms');
          else if (nextPlacement === 'sidebar') setFormType('text');
          else setFormType('banner');

          if (nextPlacement === 'top-header-mini-bar') {
            setFormImageUrl('');
          }
          const allowedPageIds = getAllowedPageIdsForPlacement(nextPlacement, nextPlacementOption);
          if (Array.isArray(allowedPageIds) && allowedPageIds.length > 0) {
            setFormTargetPages([allowedPageIds[0] as AdTargetPage]);
          }
        };

        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
            {/* Left Form (7 Cols) */}
            <div className="lg:col-span-7 space-y-4">
              <form
                onSubmit={handleCreateSubmit}
                className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-5 space-y-4"
              >
                {/* Form Header */}
                <div className="border-b border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-2.5">
                  <div>
                    <h3 className="text-base sm:text-lg font-bold text-white">Create Ad Campaign</h3>
                    <p className="text-[11px] sm:text-xs text-slate-400">
                      Choose placement, timeframe, and target pages. Pricing updates live in PKR.
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={fillQuickSampleCreative}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Auto-fill Sample
                    </button>
                    <div className="text-right hidden sm:block">
                      <div className="text-[11px] text-slate-400">Wallet</div>
                      <div className="text-xs font-bold text-emerald-400 font-mono tabular-nums">
                        PKR {walletBalance.toLocaleString()}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 1. Optional Quick Presets Bar (Admin Controlled) */}
                {campaignConfig.formRules.showFastTrackPresets === true && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-200">Verified Templates</span>
                      <span className="text-[11px] text-slate-400">One-click auto-fill</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {AD_BANNER_PRESETS.slice(0, 6).map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleApplyPreset(preset)}
                          className="p-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-left transition-colors cursor-pointer group"
                        >
                          <div className="text-xs font-semibold text-white group-hover:text-emerald-400 line-clamp-1">{preset.name}</div>
                          <div className="text-[11px] text-slate-400">{preset.category}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* 2. Ad Placement & Optional Format Selector */}
                <div className="space-y-2.5">
                  {campaignConfig.formRules.showCampaignFormat !== false && (
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-300">Ad Format</label>
                      <select
                        disabled={Boolean(selectedCampaignPurchase)}
                        value={formType}
                        onChange={(e) => {
                          const t = e.target.value as AdType;
                          setFormType(t);
                          const matchingEnabled = campaignConfig.placementOptions.find((p) => p.isEnabled && p.type === t);
                          if (matchingEnabled) {
                            handleSelectPlacement(matchingEnabled.id);
                          } else if (t === 'popup') handleSelectPlacement('popup-modal');
                          else if (t === 'notification') handleSelectPlacement('toast-float');
                          else if (t === 'sms') handleSelectPlacement('sms-broadcast');
                          else if (t === 'text') handleSelectPlacement('sidebar');
                          else handleSelectPlacement('top-header');
                        }}
                        className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        <option value="banner">Banner Ad</option>
                        <option value="popup">Pop-up Window Ad</option>
                        <option value="notification">Corner Notification</option>
                        <option value="text">Sidebar Card</option>
                        <option value="sms">Direct Mobile SMS</option>
                      </select>
                    </div>
                  )}

                  {/* Modern Compact Custom Ad Placement Dropdown */}
                  <div className="space-y-1.5" ref={placementDropdownRef}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <label className="font-semibold text-slate-200 flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>Ad Placement</span>
                      </label>
                      <span className="text-[11px] text-slate-400 truncate">
                        Requires: <span className="text-slate-200 font-medium">{activePlacementInfo.shortLabel}</span>
                        {campaignConfig.formRules.showLiveSlotAvailability !== false && (
                          <>
                            {' · '}
                            <span className={isAtCapacity ? 'text-rose-400' : isRunningNow ? 'text-amber-300' : 'text-emerald-400'}>
                              {isAtCapacity ? 'Reserved' : isRunningNow ? 'Active Queue' : 'Available'}
                            </span>
                            {hasPlacementSlotLimit && ` (${placementSlotsRemaining}/${placementSlotLimit})`}
                          </>
                        )}
                      </span>
                    </div>

                    <div className={`rounded-xl border transition-colors overflow-hidden ${isPlacementDropdownOpen ? 'border-emerald-500/70 bg-slate-950' : 'border-slate-800 bg-slate-950/70'}`}>
                      <button
                        type="button"
                        disabled={Boolean(selectedCampaignPurchase) || enabledPlacements.length === 0}
                        onClick={() => {
                          setIsPlacementDropdownOpen((prev) => !prev);
                          setIsTimeframeDropdownOpen(false);
                          setIsTargetPagesDropdownOpen(false);
                        }}
                        aria-expanded={isPlacementDropdownOpen}
                        className="w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-900/70 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-white truncate">
                            {selectedPlacementOpt?.name || getPlacementDisplayName(formPlacement)}
                          </span>
                          <span className="inline-flex items-center gap-1 shrink-0">
                            {activePlacementInfo.tags.map((tag) => (
                              <span
                                key={tag}
                                className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700/80 text-[10px] font-medium text-emerald-300 whitespace-nowrap"
                              >
                                {tag}
                              </span>
                            ))}
                            {isPlacementFree && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-semibold text-emerald-300 whitespace-nowrap">
                                Free
                              </span>
                            )}
                          </span>
                        </div>

                        <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${isPlacementDropdownOpen ? 'rotate-180 text-emerald-400' : ''}`} />
                      </button>

                      {isPlacementDropdownOpen && (
                        <div className="border-t border-slate-800 p-2 space-y-1 bg-slate-950 max-h-60 overflow-y-auto">
                          {enabledPlacements.length === 0 ? (
                            <div className="px-2.5 py-2 text-xs text-slate-400">No placements are currently enabled.</div>
                          ) : (
                            enabledPlacements.map((opt) => {
                              const isSelected = opt.id === formPlacement;
                              const info = getPlacementInputSummary(opt.id);
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => handleSelectPlacement(opt.id)}
                                  className={`w-full px-2.5 py-2 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                                    isSelected
                                      ? 'bg-emerald-500/10 border-emerald-500/60'
                                      : 'bg-slate-900/60 hover:bg-slate-900 border-slate-800/80'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className={`text-xs font-semibold truncate ${isSelected ? 'text-emerald-300' : 'text-white'}`}>
                                      {opt.name}
                                    </div>
                                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                                      {opt.description}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {info.tags.map((tag) => (
                                      <span
                                        key={tag}
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium border whitespace-nowrap ${
                                          isSelected
                                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                                            : 'bg-slate-950 border-slate-700 text-slate-300'
                                        }`}
                                      >
                                        {tag}
                                      </span>
                                    ))}
                                    {opt.isFreeOverride && (
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-semibold text-emerald-300 whitespace-nowrap">
                                        Free
                                      </span>
                                    )}
                                    {isSelected && <Check className="w-3.5 h-3.5 text-emerald-400 ml-0.5 shrink-0" />}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>

                    {occupiedRanges.length > 0 && campaignConfig.formRules.showLiveSlotAvailability !== false && (
                      <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 px-0.5">
                        <span>Next open: <strong className="font-mono text-emerald-400">{nextOpenDate}</strong></span>
                      </div>
                    )}
                  </div>

                  {/* SMS Specific Controls */}
                  {formPlacement === 'sms-broadcast' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-300">Sender ID</label>
                        <input
                          type="text"
                          maxLength={14}
                          value={formSmsSenderId}
                          onChange={(e) => setFormSmsSenderId(e.target.value)}
                          className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-300">Audience Segment</label>
                        <select
                          value={formSmsAudience}
                          onChange={(e) => setFormSmsAudience(e.target.value as any)}
                          className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white"
                        >
                          <option value="All Registered Users">All Registered Users</option>
                          <option value="Pro Subscribers Only">Pro Subscribers Only</option>
                          <option value="Job Seekers">Job Seekers</option>
                          <option value="Employers">Employers</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-300">Recipients Count</label>
                        <input
                          type="number"
                          min={100}
                          step={100}
                          max={50000}
                          disabled={Boolean(selectedCampaignPurchase)}
                          value={formSmsRecipientsCount}
                          onChange={(e) => setFormSmsRecipientsCount(Math.max(100, Number(e.target.value) || 100))}
                          className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white font-mono tabular-nums"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* 3. Timeframe & Duration (Positioned directly after Ad Placement) */}
                {campaignConfig.formRules.showDurationSelector !== false && (
                  <div className="space-y-2" ref={timeframeDropdownRef}>
                    <div className="flex items-center justify-between text-xs">
                      <label className="font-semibold text-slate-200 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Timeframe &amp; Duration</span>
                      </label>
                      <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                        {costCalculation.durationDisplay}
                      </span>
                    </div>

                    {availableDurationPresets.length > 0 || customDurationAllowedForPlacement ? (
                      <div className="space-y-2.5">
                        <div className={`rounded-xl border transition-colors overflow-hidden ${isTimeframeDropdownOpen ? 'border-emerald-500/70 bg-slate-950' : 'border-slate-800 bg-slate-950/70'}`}>
                          <button
                            type="button"
                            disabled={Boolean(selectedCampaignPurchase)}
                            onClick={() => {
                              setIsTimeframeDropdownOpen((prev) => !prev);
                              setIsPlacementDropdownOpen(false);
                              setIsTargetPagesDropdownOpen(false);
                            }}
                            aria-expanded={isTimeframeDropdownOpen}
                            className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-900/70 transition-colors"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-white truncate">
                                {selectedTimeframeLabel}
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                                {selectedPresetObj?.subLabel || (selectedDurationId === 'custom' ? 'Custom schedule' : 'Active duration package')}
                              </div>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className="text-xs font-bold text-emerald-400 font-mono tabular-nums whitespace-nowrap">
                                PKR {costCalculation.totalCostPkr.toLocaleString()}
                              </span>
                              <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${isTimeframeDropdownOpen ? 'rotate-180 text-emerald-400' : ''}`} />
                            </div>
                          </button>

                          {isTimeframeDropdownOpen && (
                            <div className="border-t border-slate-800 p-2.5 bg-slate-950 grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto">
                              {availableDurationPresets.map((dur) => {
                                const isChosen = selectedDurationId === dur.id;
                                const presetCost = computeCostForPreset(dur.id);
                                return (
                                  <button
                                    key={dur.id}
                                    type="button"
                                    disabled={Boolean(selectedCampaignPurchase)}
                                    onClick={() => {
                                      setSelectedDurationId(dur.id);
                                      setIsTimeframeDropdownOpen(false);
                                    }}
                                    className={`px-3 py-2 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                                      isChosen
                                        ? 'bg-emerald-500/15 border-emerald-500/70 text-white'
                                        : 'bg-slate-900/70 hover:bg-slate-900 border-slate-800 text-slate-200'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className={`text-xs font-semibold truncate ${isChosen ? 'text-emerald-300' : 'text-white'}`}>
                                        {dur.label}
                                      </div>
                                      <div className="text-[11px] text-slate-400 truncate">
                                        {[dur.subLabel, dur.badge].filter(Boolean).join(' · ') || `${dur.value} ${dur.unit}`}
                                      </div>
                                    </div>
                                    <span className="text-xs font-bold text-emerald-400 font-mono tabular-nums shrink-0">
                                      PKR {presetCost.totalCostPkr.toLocaleString()}
                                    </span>
                                  </button>
                                );
                              })}

                              {customDurationAllowedForPlacement && (
                                <button
                                  type="button"
                                  disabled={Boolean(selectedCampaignPurchase)}
                                  onClick={() => {
                                    setSelectedDurationId('custom');
                                    setIsTimeframeDropdownOpen(false);
                                  }}
                                  className={`px-3 py-2 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer sm:col-span-2 ${
                                    selectedDurationId === 'custom'
                                      ? 'bg-emerald-500/15 border-emerald-500/70 text-white'
                                      : 'bg-slate-900/70 hover:bg-slate-900 border-slate-800 text-slate-200'
                                  }`}
                                >
                                  <div>
                                    <div className="text-xs font-semibold">Custom Duration</div>
                                    <div className="text-[11px] text-slate-400">Specify hours, days, weeks, or months</div>
                                  </div>
                                  <span className="text-xs font-semibold text-emerald-400">Custom</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {customDurationAllowedForPlacement && selectedDurationId === 'custom' && (
                          <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                            <div>
                              <label className="text-[11px] text-slate-400 font-semibold block mb-1">Duration Value</label>
                              <input
                                type="number"
                                min="1"
                                max={campaignConfig.formRules.maxCampaignDays || 365}
                                value={customDurationValue}
                                disabled={Boolean(selectedCampaignPurchase)}
                                onChange={(e) => setCustomDurationValue(Math.max(1, parseInt(e.target.value) || 1))}
                                className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white font-mono tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="text-[11px] text-slate-400 font-semibold block mb-1">Time Unit</label>
                              <select
                                value={customDurationUnit}
                                disabled={Boolean(selectedCampaignPurchase)}
                                onChange={(e) => setCustomDurationUnit(e.target.value as AdDurationUnit)}
                                className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white"
                              >
                                <option value="hours">Hours</option>
                                <option value="days">Days</option>
                                <option value="weeks">Weeks</option>
                                <option value="months">Months</option>
                              </select>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2.5 text-xs text-amber-200">
                        No timeframe packages are enabled for this placement right now.
                      </p>
                    )}
                  </div>
                )}

                {/* 4. Pages Where Your Ad Appears (Clear PKR Amounts, No Multipliers) */}
                {formPlacement !== 'sms-broadcast' && (
                  <div className="space-y-2" ref={targetPagesDropdownRef}>
                    <div className="flex items-center justify-between text-xs">
                      <label className="font-semibold text-slate-200 flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Pages Where Your Ad Appears</span>
                      </label>
                      <span className="text-[11px] text-emerald-400 font-mono font-semibold tabular-nums">
                        PKR {costCalculation.totalCostPkr.toLocaleString()}
                      </span>
                    </div>

                    <div className={`rounded-xl border transition-colors overflow-hidden ${isTargetPagesDropdownOpen ? 'border-emerald-500/70 bg-slate-950' : 'border-slate-800 bg-slate-950/70'}`}>
                      <button
                        type="button"
                        disabled={Boolean(selectedCampaignPurchase)}
                        onClick={() => {
                          setIsTargetPagesDropdownOpen((prev) => !prev);
                          setIsPlacementDropdownOpen(false);
                          setIsTimeframeDropdownOpen(false);
                        }}
                        aria-expanded={isTargetPagesDropdownOpen}
                        className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-900/70 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">{selectedPagesSummary}</div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {formTargetPages.includes('all') ? 'Site-wide coverage' : `${formTargetPages.length} page${formTargetPages.length > 1 ? 's' : ''} selected`}
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="text-xs font-bold text-emerald-400 font-mono tabular-nums whitespace-nowrap">
                            PKR {costCalculation.totalCostPkr.toLocaleString()}
                          </span>
                          <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${isTargetPagesDropdownOpen ? 'rotate-180 text-emerald-400' : ''}`} />
                        </div>
                      </button>

                      {isTargetPagesDropdownOpen && (
                        <div className="border-t border-slate-800 p-2.5 space-y-2 bg-slate-950">
                          <div className="flex items-center justify-between gap-2 px-1 pb-1 border-b border-slate-800/80 text-[11px]">
                            <span className="text-slate-400">Select pages to see exact PKR total:</span>
                            <div className="flex items-center gap-1.5">
                              {(!selectedPlacementAllowedPageIds.length || selectedPlacementAllowedPageIds.includes('all')) && (
                                <button
                                  type="button"
                                  onClick={() => setFormTargetPages(['all'])}
                                  className="px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  All Pages
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setIsTargetPagesDropdownOpen(false)}
                                className="px-2.5 py-1 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold cursor-pointer whitespace-nowrap"
                              >
                                Done
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                            {campaignConfig.portalPages
                              .filter((page) => !selectedPlacementAllowedPageIds?.length || selectedPlacementAllowedPageIds.includes(page.id))
                              .map((page) => {
                                const isSelected = formTargetPages.includes(page.id as AdTargetPage);
                                const scheduleStatus = isPageScheduledActive(page);
                                const isAvailable = scheduleStatus.isActive;

                                let candidatePages: AdTargetPage[];
                                if (page.id === 'all') {
                                  candidatePages = ['all'];
                                } else {
                                  const withoutAll = formTargetPages.filter((x) => x !== 'all');
                                  candidatePages = isSelected
                                    ? [page.id as AdTargetPage]
                                    : [...withoutAll, page.id as AdTargetPage];
                                }
                                const optionRawCost = computeCostForPages(candidatePages);
                                const optionDiscount = adDiscountPercent > 0 && !optionRawCost.isFreeOverride
                                  ? Math.min(Math.max(0, optionRawCost.totalCostPkr - 1), Math.round(optionRawCost.totalCostPkr * adDiscountPercent / 100))
                                  : 0;
                                const optionTotalPkr = Math.max(0, optionRawCost.totalCostPkr - optionDiscount);

                                const standaloneRawCost = computeCostForPages([page.id as AdTargetPage]);
                                const standaloneDiscount = adDiscountPercent > 0 && !standaloneRawCost.isFreeOverride
                                  ? Math.min(Math.max(0, standaloneRawCost.totalCostPkr - 1), Math.round(standaloneRawCost.totalCostPkr * adDiscountPercent / 100))
                                  : 0;
                                const standaloneTotalPkr = Math.max(0, standaloneRawCost.totalCostPkr - standaloneDiscount);

                                const isAddingToSelection = !isSelected && page.id !== 'all' && !formTargetPages.includes('all') && formTargetPages.length > 0;
                                const addedAmountPkr = optionTotalPkr - costCalculation.totalCostPkr;

                                return (
                                  <button
                                    key={page.id}
                                    type="button"
                                    disabled={Boolean(selectedCampaignPurchase)}
                                    onClick={() => {
                                      if (!isAvailable) {
                                        setFormErrorNotice(`"${page.name}" is unavailable: ${scheduleStatus.reason}`);
                                        return;
                                      }
                                      setFormErrorNotice(null);
                                      if (page.id === 'all') {
                                        setFormTargetPages(['all']);
                                      } else {
                                        const withoutAll = formTargetPages.filter((x) => x !== 'all');
                                        if (isSelected) {
                                          const remaining = withoutAll.filter((x) => x !== page.id);
                                          setFormTargetPages(remaining.length > 0 ? remaining : [page.id as AdTargetPage]);
                                        } else {
                                          setFormTargetPages([...withoutAll, page.id as AdTargetPage]);
                                        }
                                      }
                                    }}
                                    className={`w-full px-3 py-2 rounded-lg border text-left transition-colors flex items-center justify-between gap-2.5 cursor-pointer ${
                                      isSelected
                                        ? 'bg-emerald-500/10 border-emerald-500/60'
                                        : isAvailable
                                        ? 'bg-slate-900/70 hover:bg-slate-900 border-slate-800'
                                        : 'bg-slate-950 border-slate-900 opacity-50 cursor-not-allowed'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <div className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                        isSelected ? 'bg-emerald-500 border-emerald-500 text-slate-950' : 'border-slate-600 bg-slate-950'
                                      }`}>
                                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                                      </div>
                                      <div className="min-w-0">
                                        <div className={`text-xs font-semibold truncate ${isSelected ? 'text-emerald-300' : 'text-white'}`}>
                                          {page.name}
                                        </div>
                                        <div className="text-[11px] text-slate-400 truncate">
                                          {isAvailable ? page.description : scheduleStatus.reason}
                                        </div>
                                      </div>
                                    </div>

                                    <div className="text-right shrink-0 font-mono tabular-nums">
                                      {isAddingToSelection ? (
                                        <>
                                          <div className="text-xs font-bold text-emerald-400">
                                            {addedAmountPkr > 0
                                              ? `+PKR ${addedAmountPkr.toLocaleString()}`
                                              : addedAmountPkr < 0
                                              ? `-PKR ${Math.abs(addedAmountPkr).toLocaleString()}`
                                              : `PKR ${standaloneTotalPkr.toLocaleString()}`}
                                          </div>
                                          <div className="text-[10px] text-slate-400">
                                            Total: PKR {optionTotalPkr.toLocaleString()}
                                          </div>
                                        </>
                                      ) : (
                                        <div className="text-xs font-bold text-emerald-400">
                                          PKR {standaloneTotalPkr.toLocaleString()}
                                        </div>
                                      )}
                                    </div>
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 5. Creative Details */}
                <div className="space-y-3.5 pt-2 border-t border-slate-800/80">
                  {allowsCampaignText && <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-300">Campaign Headline *</label>
                      <span className={`text-[11px] font-mono tabular-nums ${formHeadline.length > headlineMax ? 'text-rose-400' : 'text-slate-400'}`}>
                        {formHeadline.length}/{headlineMax}
                      </span>
                    </div>
                    <input
                      type="text"
                      required
                      maxLength={headlineMax}
                      value={formHeadline}
                      onChange={(e) => {
                        setFormHeadline(e.target.value);
                        if (formErrorNotice) setFormErrorNotice(null);
                      }}
                      placeholder="e.g. Hiring Remote React & Node.js Engineers"
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>}

                  {allowsCampaignText && <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-300">Description</label>
                      <span className={`text-[11px] font-mono tabular-nums ${formBodyText.length > descMax ? 'text-rose-400' : 'text-slate-400'}`}>
                        {formBodyText.length}/{descMax}
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={descMax}
                      value={formBodyText}
                      onChange={(e) => setFormBodyText(e.target.value)}
                      placeholder="Key details about your role, course, or announcement..."
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>}

                  {formPlacement === 'top-header-mini-bar' ? (
                    <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-[11px] text-slate-400">
                      Mini Bar is text-only with an optional destination link.
                    </div>
                  ) : formPlacement !== 'sms-broadcast' && placementContentMode !== 'text-only' && (
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300">
                        Banner Image URL {requiresCampaignImage ? '*' : '(Disabled for Text Only)'}
                      </label>
                      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
                        <input
                          type="text"
                          value={formImageUrl}
                          onChange={(e) => setFormImageUrl(e.target.value)}
                          placeholder="https://... or upload PNG/JPG/WebP"
                          className="w-full min-w-0 flex-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                        <div className="flex w-full min-w-0 gap-2 sm:w-auto sm:shrink-0">
                          <label className="flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 cursor-pointer whitespace-nowrap sm:flex-none">
                            <Upload className="w-3.5 h-3.5" />
                            <span>Upload</span>
                            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleImageUpload} className="hidden" />
                          </label>
                          {formImageUrl.trim() && (
                            <button
                              type="button"
                              onClick={() => { setCropSource(formImageUrl.trim()); setFormErrorNotice(null); }}
                              className="flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300 whitespace-nowrap hover:bg-emerald-500/20 sm:flex-none"
                              title="Reopen image editor for the currently selected placement"
                            >
                              <ImageIcon className="w-3.5 h-3.5" />
                              <span>Edit Image</span>
                            </button>
                          )}
                        </div>
                      </div>
                      {campaignImageSpec && (
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-slate-400 px-0.5">
                          <span>
                            Recommended: <strong className="text-slate-200 font-mono tabular-nums">{campaignImageSpec.width} × {campaignImageSpec.height} px</strong> ({campaignImageSpec.aspectRatio}) · Auto-fits card
                          </span>
                          {formImageDimensions && (
                            <span className={`font-mono tabular-nums font-semibold ${imageRatioMismatch ? 'text-amber-300' : 'text-emerald-400'}`}>
                              Uploaded: {formImageDimensions.width} × {formImageDimensions.height} px
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* CTA & Destination */}
                  {(allowsCampaignText || formPlacement === 'top-header-mini-bar') && formPlacement !== 'sms-broadcast' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-300">
                            {formPlacement === 'top-header-mini-bar' ? 'Button Label' : 'CTA Button'}
                          </label>
                          <span className={`text-[11px] font-mono tabular-nums ${formCtaText.length > ctaMax ? 'text-rose-400' : 'text-slate-400'}`}>
                            {formCtaText.length}/{ctaMax}
                          </span>
                        </div>
                        <input
                          type="text"
                          maxLength={ctaMax}
                          value={formCtaText}
                          onChange={(e) => setFormCtaText(e.target.value)}
                          placeholder="e.g. Apply Now"
                          className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-300">Target URL / Tab</label>
                          <div className="flex items-center gap-1.5 text-[10px]">
                            {(['#jobs', '#alerts', '#cv'] as const).map((route) => (
                              <button
                                key={route}
                                type="button"
                                onClick={() => setFormCtaUrl(route)}
                                className={`cursor-pointer ${formCtaUrl === route ? 'text-emerald-400 font-bold' : 'text-slate-400 hover:text-slate-200'}`}
                              >
                                {route}
                              </button>
                            ))}
                          </div>
                        </div>
                        <input
                          type="text"
                          value={formCtaUrl}
                          onChange={(e) => setFormCtaUrl(e.target.value)}
                          placeholder="#jobs or https://..."
                          className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                        />
                      </div>
                    </div>
                  )}

                  {/* Badge & Color Theme */}
                  {allowsCampaignText && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {campaignConfig.formRules.showBadgeField !== false && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-300">Label Tag</label>
                          <span className={`text-[11px] font-mono tabular-nums ${formBadgeText.length > badgeMax ? 'text-rose-400' : 'text-slate-400'}`}>
                            {formBadgeText.length}/{badgeMax}
                          </span>
                        </div>
                        <input
                          type="text"
                          maxLength={badgeMax}
                          value={formBadgeText}
                          onChange={(e) => setFormBadgeText(e.target.value)}
                          placeholder="e.g. Featured Employer"
                          className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                        />
                      </div>
                    )}

                    <div className={`space-y-1 ${campaignConfig.formRules.showBadgeField === false ? 'sm:col-span-2' : ''}`}>
                      <label className="text-xs font-semibold text-slate-300">Color Theme</label>
                      <select
                        value={formTheme}
                        onChange={(e) => setFormTheme(e.target.value as AdTheme)}
                        className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                      >
                        <option value="emerald">Emerald Green</option>
                        <option value="indigo">Indigo Blue</option>
                        <option value="amber">Amber Gold</option>
                        <option value="rose">Rose Red</option>
                        <option value="slate">Slate Neutral</option>
                        <option value="gradient-purple">Purple Gradient</option>
                        <option value="gradient-ocean">Ocean Gradient</option>
                      </select>
                    </div>
                  </div>}
                </div>

                {/* Inline Validation Error */}
                {formErrorNotice && (
                  <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{formErrorNotice}</span>
                  </div>
                )}

                {/* Submit & Wallet Status */}
                <div className="pt-3 border-t border-slate-800 space-y-2.5">
                  {hasMatchingCampaignCredit && (
                    <label className="flex items-start gap-2.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-100 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useSubscriptionCredit}
                        onChange={(e) => setUseSubscriptionCredit(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        <strong>Use subscription campaign credit</strong>
                        <span className="block mt-0.5 text-[11px] text-indigo-200/80">
                          Covers {getPlacementDisplayName(formPlacement)} · {costCalculation.durationDisplay}
                          {formPlacement === 'sms-broadcast' ? ` · ${formSmsRecipientsCount.toLocaleString()} recipients` : ''}.
                        </span>
                      </span>
                    </label>
                  )}

                  {useSubscriptionCredit && hasMatchingCampaignCredit ? (
                    <div className="px-3 py-2 bg-indigo-500/10 border border-indigo-500/30 rounded-xl text-xs text-indigo-200 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-indigo-400 shrink-0" />
                      <span>1 subscription credit will be used — no wallet deduction.</span>
                    </div>
                  ) : isReservedCampaignPurchase ? (
                    <div className="px-3 py-2 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs text-emerald-200 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>PKR {reservedCampaignAmount.toLocaleString()} is already reserved in escrow for this package.</span>
                    </div>
                  ) : isWalletSufficient ? (
                    <div className="px-3 py-2 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-200">
                      <span className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Deducting <strong className="font-mono tabular-nums">PKR {costCalculation.totalCostPkr.toLocaleString()}</strong> from wallet</span>
                      </span>
                      <span className="font-mono text-emerald-400 tabular-nums">
                        Remaining: PKR {(walletBalance - costCalculation.totalCostPkr).toLocaleString()}
                      </span>
                    </div>
                  ) : (
                    <div className="px-3 py-2 bg-amber-500/10 border border-amber-500/30 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
                      <span className="flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>Shortfall: <strong className="font-mono tabular-nums">PKR {walletDeficit.toLocaleString()}</strong> needed</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setDepositAmountInput(Math.max(500, walletDeficit));
                          setIsDepositModalOpen(true);
                        }}
                        className="px-3 py-1 bg-amber-500 text-slate-950 rounded-lg font-bold text-xs hover:bg-amber-400 cursor-pointer whitespace-nowrap"
                      >
                        + Deposit PKR {walletDeficit.toLocaleString()}
                      </button>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isSubmittingCampaign || isAtCapacity || (!isReservedCampaignPurchase && (!selectedPlacementOpt?.isEnabled || !hasAvailableDuration)) || !canSubmitCampaign}
                    className={`w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                      canSubmitCampaign
                        ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                        : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    }`}
                  >
                    {isSubmittingCampaign ? (
                      <span aria-hidden="true" className="h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
                    ) : (
                      <Send className="w-4 h-4 shrink-0" />
                    )}
                    <span aria-live="polite" className="truncate">
                      {isSubmittingCampaign
                        ? useSubscriptionCredit
                          ? 'Redeeming Credit...'
                          : 'Submitting Campaign...'
                        : useSubscriptionCredit && hasMatchingCampaignCredit
                        ? 'Submit Campaign Using 1 Credit'
                        : isReservedCampaignPurchase
                        ? `Submit Campaign (PKR ${reservedCampaignAmount.toLocaleString()} Reserved)`
                        : isWalletSufficient
                        ? `Submit Campaign (PKR ${costCalculation.totalCostPkr.toLocaleString()})`
                        : `Deposit PKR ${walletDeficit.toLocaleString()} to Submit`}
                    </span>
                  </button>
                </div>
              </form>
            </div>

            {/* Right Live Summary & Display Preview (5 Cols) */}
            <div className="lg:col-span-5 space-y-4 lg:sticky lg:top-4">
              {/* Compact Estimated Fee Summary (Clear PKR pricing, no multipliers) */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <Receipt className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Estimated Total Fee</span>
                  </div>
                  <div className="text-right">
                     {costCalculation.discountAmount > 0 && <div className="text-[10px] text-slate-500 line-through font-mono tabular-nums">PKR {costCalculation.originalPrice.toLocaleString()}</div>}
                     <div className="text-base sm:text-lg font-bold text-emerald-400 font-mono tabular-nums whitespace-nowrap">PKR {costCalculation.totalCostPkr.toLocaleString()}</div>
                   </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-400 pt-2 border-t border-slate-800/80">
                  <span className="text-slate-300 font-medium">{selectedPlacementOpt?.name || getPlacementDisplayName(formPlacement)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{costCalculation.durationDisplay}</span>
                  {formPlacement !== 'sms-broadcast' ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {formTargetPages.includes('all') ? 'All Pages' : `${formTargetPages.length} Page${formTargetPages.length > 1 ? 's' : ''}`}
                      </span>
                    </>
                  ) : (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formSmsRecipientsCount.toLocaleString()} SMS</span>
                    </>
                  )}
                  {costCalculation.discountAmount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-emerald-400 font-mono tabular-nums">Save PKR {costCalculation.discountAmount.toLocaleString()}</span>
                    </>
                  )}
                </div>
              </div>

              {/* Live Display Context Preview */}
              <CampaignLiveContextPreview
                campaign={{
                  id: 'preview-draft',
                  title: formTitle || formHeadline || 'My Ad Campaign',
                  type: formType,
                  targetPages: formTargetPages,
                  placement: formPlacement,
                  status: 'active',
                  headline: formHeadline || 'Boost Your Career with Top Verified Recruiters',
                  bodyText: formBodyText || 'Get matched with verified remote and on-site positions across Pakistan & abroad.',
                  imageUrl: formPlacement === 'top-header-mini-bar' || placementContentMode === 'text-only' ? undefined : formImageUrl,
                  ctaText: formCtaText || 'Learn More',
                  ctaUrl: formCtaUrl || '#jobs',
                  badgeText: formBadgeText || 'Featured Partner',
                  theme: formTheme,
                  dismissable: formDismissable,
                  smsSenderId: formSmsSenderId,
                  smsAudience: formSmsAudience
                }}
                portalPages={campaignConfig.portalPages}
                textLimits={campaignConfig.textLimits}
                placementImageLayouts={campaignConfig.placementImageLayouts}
                placementCardSettings={campaignConfig.placementCardSettings}
                bannerDimensions={campaignConfig.bannerDimensions}
                bannerAppearance={campaignConfig.bannerAppearance}
                bannerBehavior={campaignConfig.bannerBehavior}
                adOpportunityDisplay={campaignConfig.adOpportunityDisplay}
                feedCardAppearance={campaignConfig.feedCardAppearance}
                feedInlineSettings={campaignConfig.feedInlineSettings}
                popupSettings={campaignConfig.popupSettings}
                popupAppearance={campaignConfig.popupAppearance}
              />
            </div>
          </div>
        );
      })()}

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
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-2 sm:p-4 bg-slate-950/85 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Campaign details">
          <div className="bg-slate-900 border border-slate-700 rounded-xl sm:rounded-2xl p-3 sm:p-4 max-w-3xl w-full max-h-[92vh] overflow-y-auto shadow-2xl space-y-3">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <span className="text-[10px] uppercase tracking-wider font-black text-emerald-400">Campaign record</span>
                <h3 className="text-lg sm:text-xl font-black text-white mt-1">{detailsAd.title}</h3>
                <p className="text-xs text-slate-400 mt-1">Campaign ID: <span className="font-mono">{detailsAd.id}</span></p>
              </div>
              <button type="button" onClick={() => setDetailsAd(null)} className="p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white" aria-label="Close campaign details"><XCircle className="w-5 h-5" /></button>
            </div>
            <section className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 sm:p-3 space-y-2">
              <div className="text-[10px] uppercase tracking-wider font-black text-slate-400">Campaign timeline</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                <div><span className="block text-slate-500">Submitted</span><strong className="text-slate-200">{detailsAd.createdAt || 'Not recorded'}</strong></div>
                {detailsAd.approvalStatus === 'Approved' ? (
                  <>
                    <div><span className="block text-emerald-400">Accepted</span><strong className="text-slate-200">{detailsAd.approvedAt || 'Not recorded'}</strong></div>
                    <div><span className="block text-slate-500">Start</span><strong className="text-slate-200">{detailsAd.scheduledStartAt || 'Not set'}</strong></div>
                    <div><span className="block text-slate-500">End</span><strong className="text-slate-200">{detailsAd.scheduledEndAt || 'Not set'}</strong></div>
                  </>
                ) : detailsAd.approvalStatus === 'Rejected' ? (
                  <div><span className="block text-rose-400">Rejected</span><strong className="text-slate-200">{detailsAd.rejectedAt || 'Not recorded'}</strong></div>
                ) : (
                  <div className="col-span-1"><span className="block text-amber-400">Review</span><strong className="text-slate-200">Awaiting admin decision</strong></div>
                )}
              </div>
              {detailsAd.approvalStatus === 'Rejected' && detailsAd.rejectionReason && (
                <p className="text-[11px] text-rose-300 border-t border-slate-800 pt-2">Reason: {detailsAd.rejectionReason}</p>
              )}
            </section>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 sm:gap-2 text-[11px]">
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
                ['Approved by', detailsAd.approvedBy],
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
                <div key={label} className="p-2 sm:p-2.5 bg-slate-950 border border-slate-800 rounded-lg sm:rounded-xl min-w-0">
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

      {cropSource && (
        <CampaignImageCropper
          source={cropSource}
          placementLabel={campaignImageSpec?.label || getPlacementDisplayName(formPlacement)}
          outputWidth={campaignImageSpec?.width || 1200}
          outputHeight={campaignImageSpec?.height || 600}
          onCancel={() => { setFormImageUrl(cropSource); setCropSource(null); }}
          onApply={(croppedImage) => { setFormImageUrl(croppedImage); setCropSource(null); }}
        />
      )}

      {/* ========================================================================= */}
      {/* MODAL: IN-APP CAMPAIGN DELETE CONFIRMATION */}
      {/* ========================================================================= */}
      {pendingDeleteAd && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm campaign deletion"
        >
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white">Delete Campaign?</h3>
                <p className="text-xs text-slate-400 mt-1">
                  This removes <strong className="text-slate-200">{pendingDeleteAd.title}</strong> from your campaigns list.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteAd(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Cancel deletion"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setPendingDeleteAd(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const adId = pendingDeleteAd.id;
                  setPendingDeleteAd(null);
                  onDeleteCampaign(adId);
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                Delete Campaign
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};