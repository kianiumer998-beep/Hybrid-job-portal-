import React, { useState, useEffect, useMemo, useRef } from 'react';
import { UserAccount, Job, JobType, Region, ChatMessage, PaymentTransaction, JobApplication, Currency, GOVT_DEPT_OPTIONS, GOVT_SCALE_OPTIONS, GOVT_CADRE_OPTIONS, NEWSPAPER_OPTIONS, JobPostingPricingConfig, DEFAULT_JOB_POSTING_PRICING_CONFIG, FeePaymentData } from '../types/job';
import { Advertisement, AdPlacement, AdTargetPage, AdPricingConfig, DEFAULT_AD_PRICING_CONFIG, CampaignCustomizationConfig, getPlacementDisplayName, getPageDisplayName } from '../types/ad';
import { EmployerKycRequest } from '../types/adminSuite';
import { UserCampaignHub } from './ads/UserCampaignHub';
import { WalletDepositModal, AttachedDepositPlan } from './ads/WalletDepositModal';
import { PAKISTAN_LOCATIONS } from '../data/pakistanLocations';
import { api } from '../services/api';
import { User, Building2, Briefcase, Plus, MessageSquare, Send, CheckCircle2, AlertCircle, Clock, ShieldCheck, Sparkles, RefreshCw, X, CreditCard, DollarSign, Calendar, History, Receipt, Lock, Key, FileText, Edit3, Megaphone, Pin, Flame, Zap, Crown, Star, ArrowRight, Bookmark, ThumbsUp, Globe, Wallet, Check, Upload, Info, Bell, LayoutDashboard, Menu, Search, ChevronDown, Mail, Smartphone } from 'lucide-react';
import { PublicPaymentSettings, PublicPaymentMethodConfig } from '../types/adminPayment';
import { JobSeoPreviewModal } from './common/JobSeoPreviewModal';

import { UserDashboardNavigation } from './UserDashboardNavigation';
import { safeLocalStorageGet, safeLocalStorageSet } from '../utils/safeStorage';
import { getUserDashboardPath, getUserDashboardRouteId, getUserDashboardRouteIdForState, USER_DASHBOARD_ROUTES } from '../utils/userDashboardRouting';
import { readAndCompressReceiptImage } from '../utils/imageCompression';

const EMPLOYER_ALLOWED_APP_STATUSES = [
  'Pending',
  'Reviewed',
  'Shortlisted',
  'Rejected',
  'Accepted'
] as const;

interface UserDashboardProps {
  currentUser: UserAccount;
  paymentTransactions?: PaymentTransaction[];
  userJobs: Job[];
  chatMessages: ChatMessage[];
  jobPostingFeePkr: number;
  userApplications?: JobApplication[];
  allJobs?: Job[];
  savedJobIds?: string[];
  onSelectJob?: (job: Job) => void;
  onApplyJob?: (job: Job) => void;
  onToggleSaveJob?: (jobId: string) => void;
  initialTab?: 'overview' | 'profile' | 'applications' | 'post-job' | 'my-jobs' | 'chat' | 'campaigns' | 'wallet';
  initialCampaignSubTab?: 'my-campaigns' | 'create' | 'wallet';
  initialCampaignPlacement?: import('../types/ad').AdPlacement;
  initialCampaignDurationPresetId?: string;
  userAds?: Advertisement[];
  isAdsLoading?: boolean;
  adsLoadError?: string | null;
  onReloadAds?: () => Promise<void> | void;
  allAds?: Advertisement[];
  pricingConfig?: AdPricingConfig;
  campaignConfig?: CampaignCustomizationConfig;
  jobPostingPricing?: JobPostingPricingConfig;
  onSubmitCampaign?: (ad: Advertisement, cost: number) => Promise<any> | any;
  onDepositFunds?: (depositData: {
    amount: number;
    paymentMethod: string;
    transactionId?: string;
    proofScreenshotUrl?: string;
    senderName?: string;
    senderPhoneOrAccount?: string;
    depositBankOrWalletName?: string;
    proofNote?: string;
    requestedPlanId?: string;
    jobPricingOptions?: Record<string, any>;
    jobDraftSnapshot?: Record<string, any>;
  }) => Promise<{ success: boolean; transaction?: any; message?: string } | boolean | void> | void;
  onDeleteAd?: (adId: string) => void;
  onDuplicateAd?: (ad: Advertisement) => void;
  onRenewSubscription: () => void;
  onSubmitJobForApproval: (
    job: Job,
    feePayment?: FeePaymentData
  ) => Promise<{ success: boolean; transaction?: any; job?: Job; message?: string } | void> | void;
  onSendMessageToAdmin: (text: string) => Promise<boolean> | boolean;
  onUpdateProfile?: (updated: Partial<UserAccount> | UserAccount) => Promise<boolean> | boolean | void;
  onChangePassword?: (currentPass: string, newPass: string) => Promise<{ success: boolean; message?: string } | boolean> | { success: boolean; message?: string } | boolean;
  savedJobsList?: any[];
  jobAlerts?: any[];
  userDocuments?: any[];
  onCreateJobAlert?: (data: { keyword?: string; city?: string; jobType?: string; frequency?: string; email?: string }) => Promise<boolean> | boolean;
  onDeleteJobAlert?: (id: string) => Promise<boolean> | boolean;
  onAddDocument?: (file: File, title?: string, type?: string) => Promise<boolean> | boolean;
  onDeleteDocument?: (id: string) => Promise<boolean> | boolean;
  onLoadJobApplications?: (jobId: string) => Promise<{ success: boolean; applications: JobApplication[]; message?: string }>;
  onUpdateApplicationStatus?: (
    applicationId: string,
    newStatus: string,
    jobId?: string
  ) => Promise<{ success: boolean; application?: JobApplication; message?: string }>;
  onLogout: () => void;
  onOpenSubscriptionModal: () => void;
  onNavigateGlobalTab?: (tab: 'jobs' | 'cv' | 'alerts' | 'dashboard', options?: { scrollToId?: string }) => void;
  dashboardMenuOpen?: boolean;
  onDashboardMenuClose?: () => void;
  onDashboardMenuOpen?: () => void;
  navigationNonce?: number;
  initialJobPriorityTier?: 'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle';
  onNotificationsUpdated?: () => void;
  channelAvailability?: { email: boolean; whatsapp: boolean; sms?: boolean };
}

type PaymentStatusPresentation = { label: string; className: string };

const getPaymentStatusPresentation = (status: PaymentTransaction['status'] | string | undefined): PaymentStatusPresentation => {
  switch (String(status || '').trim().toLowerCase()) {
    case 'success':
      return { label: 'Approved', className: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' };
    case 'pending':
      return { label: 'Pending Review', className: 'bg-amber-500/15 text-amber-300 border-amber-500/30' };
    case 'verifying':
      return { label: 'Under Verification', className: 'bg-sky-500/15 text-sky-300 border-sky-500/30' };
    case 'verificationuncertain':
      return { label: 'Verification Uncertain', className: 'bg-orange-500/15 text-orange-300 border-orange-500/30' };
    case 'refunded':
      return { label: 'Refunded', className: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' };
    case 'failed':
    case 'rejected':
      return { label: 'Failed / Rejected', className: 'bg-rose-500/15 text-rose-300 border-rose-500/30' };
    default:
      return { label: status ? String(status) : 'Status unavailable', className: 'bg-slate-700/50 text-slate-300 border-slate-600' };
  }
};

export function resolveDefaultPaymentMethod(
  methods: PublicPaymentMethodConfig[],
  defaultSetting?: string
): PublicPaymentMethodConfig | null {
  if (!methods || methods.length === 0) return null;
  if (defaultSetting && typeof defaultSetting === 'string') {
    const cleanDefault = defaultSetting.trim().toLowerCase();
    if (cleanDefault) {
      // 1. Method ID first
      const byId = methods.find((m) => m.id.toLowerCase() === cleanDefault);
      if (byId) return byId;

      // 2. Method Name for compatibility
      const byName = methods.find((m) => m.name.trim().toLowerCase() === cleanDefault);
      if (byName) return byName;
    }
  }
  // Safely fallback to first valid enabled method
  return methods[0] || null;
}

export const UserDashboard: React.FC<UserDashboardProps> = ({
  currentUser,
  paymentTransactions = [],
  userJobs,
  chatMessages,
  jobPostingFeePkr,
  userApplications = [],
  allJobs = [],
  savedJobIds = [],
  onSelectJob,
  onApplyJob,
  onToggleSaveJob,
  initialTab = 'overview',
  initialCampaignSubTab,
  initialCampaignPlacement,
  initialCampaignDurationPresetId,
  userAds = [],
  isAdsLoading = false,
  adsLoadError = null,
  onReloadAds,
  allAds = [],
  pricingConfig = DEFAULT_AD_PRICING_CONFIG,
  campaignConfig,
  jobPostingPricing = DEFAULT_JOB_POSTING_PRICING_CONFIG,
  onSubmitCampaign,
  onDepositFunds,
  onDeleteAd,
  onDuplicateAd,
  onRenewSubscription,
  onSubmitJobForApproval,
  onSendMessageToAdmin,
  onUpdateProfile,
  onChangePassword,
  savedJobsList = [],
  jobAlerts = [],
  userDocuments = [],
  onCreateJobAlert,
  onDeleteJobAlert,
  onAddDocument,
  onDeleteDocument,
  onLoadJobApplications,
  onUpdateApplicationStatus,
  onLogout,
  onOpenSubscriptionModal,
  onNavigateGlobalTab,
  dashboardMenuOpen,
  onDashboardMenuClose,
  onDashboardMenuOpen,
  navigationNonce,
  initialJobPriorityTier,
  onNotificationsUpdated,
  channelAvailability
}) => {
  const initialRouteId = typeof window !== 'undefined' ? getUserDashboardRouteId(window.location.pathname) : null;
  const initialRoute = initialRouteId ? USER_DASHBOARD_ROUTES[initialRouteId] : null;
  const [activeTab, setActiveTab] = useState<'overview' | 'profile' | 'applications' | 'post-job' | 'my-jobs' | 'chat' | 'campaigns' | 'wallet'>(
    navigationNonce ? initialTab : (initialRoute?.tab || initialTab)
  );
  const [overviewSubView, setOverviewSubView] = useState<'metrics' | 'recommendations' | 'history' | 'packages'>(() =>
    !navigationNonce && initialRoute?.subView ? initialRoute.subView : 'metrics'
  );
  const [appSubTab, setAppSubTab] = useState<'submitted' | 'saved' | 'alerts' | 'documents'>(() =>
    !navigationNonce && initialRoute?.tab === 'applications' && initialRoute?.subTab
      ? (initialRoute.subTab as any)
      : 'submitted'
  );
  const [campaignSubTab, setCampaignSubTab] = useState<'my-campaigns' | 'create' | 'wallet'>(
    initialCampaignSubTab ||
      (!navigationNonce && initialRoute?.tab === 'campaigns' && initialRoute?.subTab
        ? (initialRoute.subTab as any)
        : 'my-campaigns')
  );
  useEffect(() => {
    if (initialCampaignSubTab) setCampaignSubTab(initialCampaignSubTab);
  }, [initialCampaignSubTab, navigationNonce]);
  const [accountSubTab, setAccountSubTab] = useState<'profile' | 'security'>(() => {
    if (!navigationNonce && initialRoute?.accountSubTab) return initialRoute.accountSubTab;
    return safeLocalStorageGet<string | null>(`dashboard_active_nav_id_${currentUser.id}`, null) === 'acc-security' ? 'security' : 'profile';
  });
  const [selectedPaymentTransaction, setSelectedPaymentTransaction] = useState<PaymentTransaction | null>(null);
  const [loadedProofUrls, setLoadedProofUrls] = useState<Record<string, string>>({});
  const [loadingProofId, setLoadingProofId] = useState<string | null>(null);
  const [paymentTransactionOverrides, setPaymentTransactionOverrides] = useState<Record<string, PaymentTransaction>>({});
  const [paymentResubmitDraft, setPaymentResubmitDraft] = useState({
    transactionId: '', proofScreenshotUrl: '', senderName: '', senderPhoneOrAccount: '', depositBankOrWalletName: '', proofNote: ''
  });
  const [paymentResubmitBusy, setPaymentResubmitBusy] = useState(false);
  const [paymentResubmitMessage, setPaymentResubmitMessage] = useState('');
  const [paymentResubmitCustomFields, setPaymentResubmitCustomFields] = useState<Record<string, string>>({});
  const [selectedApplication, setSelectedApplication] = useState<JobApplication | null>(null);
  const [openDepositModalTrigger, setOpenDepositModalTrigger] = useState<boolean>(false);
  const [pendingCampaignPurchaseTxId, setPendingCampaignPurchaseTxId] = useState<string | null>(null);
  const [pendingTopUpPurchaseTxId, setPendingTopUpPurchaseTxId] = useState<string | null>(null);
  const [campaignActionNonce, setCampaignActionNonce] = useState<number>(0);
  const [lockedJobPurchase, setLockedJobPurchase] = useState<PaymentTransaction | null>(null);
  const [isSubmittingEscrowJob, setIsSubmittingEscrowJob] = useState<boolean>(false);
  const [isEscrowNoticeExpanded, setIsEscrowNoticeExpanded] = useState<boolean>(false);
  const [showEscrowDetailsModal, setShowEscrowDetailsModal] = useState<boolean>(false);
  const [escrowModalFilter, setEscrowModalFilter] = useState<'all' | 'campaigns' | 'jobs'>('all');
  const [jobTopUpTargetTx, setJobTopUpTargetTx] = useState<PaymentTransaction | null>(null);
  const [openStandaloneDepositModal, setOpenStandaloneDepositModal] = useState<boolean>(false);
  const [standaloneDepositAmount, setStandaloneDepositAmount] = useState<number>(2500);
  const [standaloneDepositPlan, setStandaloneDepositPlan] = useState<AttachedDepositPlan | null>(null);
  const [renewalPackages, setRenewalPackages] = useState<any[]>([]);
  const [renewalPackageId, setRenewalPackageId] = useState<string>(String((currentUser as any).autoRenewPackageId || ''));
  const [renewalPreferenceBusy, setRenewalPreferenceBusy] = useState(false);
  const [renewalPreferenceMessage, setRenewalPreferenceMessage] = useState('');
  const [alertChannelNotice, setAlertChannelNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [postingSlotBusyJobId, setPostingSlotBusyJobId] = useState<string | null>(null);
  const [ownSubmissionHistory, setOwnSubmissionHistory] = useState<Job[]>([]);
  const [resubmissionLimit, setResubmissionLimit] = useState(3);
  const [resubmittingJobId, setResubmittingJobId] = useState<string | null>(null);
  const [resubmissionDraft, setResubmissionDraft] = useState<Job | null>(null);

  useEffect(() => {
    let active = true;
    const loadOwnSubmissions = () => {
      api.jobs.getMySubmissions().then((result: any) => {
        if (!active || !result?.success) return;
        setOwnSubmissionHistory(Array.isArray(result.jobs) ? result.jobs : []);
        setResubmissionLimit(Number.isInteger(result.maxResubmissionAttempts) ? result.maxResubmissionAttempts : 3);
      }).catch(() => {});
    };
    loadOwnSubmissions();
    const refreshTimer = window.setInterval(loadOwnSubmissions, 60000);
    window.addEventListener('focus', loadOwnSubmissions);
    return () => {
      active = false;
      window.clearInterval(refreshTimer);
      window.removeEventListener('focus', loadOwnSubmissions);
    };
  }, [currentUser.id]);

  const displayUserJobs = useMemo(() => {
    const merged = new Map<string, Job>();
    [...userJobs, ...ownSubmissionHistory].forEach((job) => merged.set(String(job.id), job));
    return Array.from(merged.values()).sort((a: any, b: any) =>
      Date.parse(String(b.updatedAt || b.createdAt || 0)) - Date.parse(String(a.updatedAt || a.createdAt || 0))
    );
  }, [userJobs, ownSubmissionHistory]);

  const updateResubmissionField = (field: keyof Job, value: any) => {
    setResubmissionDraft((current) => current ? { ...current, [field]: value } : current);
  };

  const parseResubmissionLines = (value: string) =>
    value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean).slice(0, 100);

  const [navigationMode, setNavigationMode] = useState<'classic' | 'professional' | 'new' | 'classic-new'>(() =>
    safeLocalStorageGet<'classic' | 'professional' | 'new' | 'classic-new'>(
      `dashboard_nav_mode_v2_${currentUser.id}`,
      safeLocalStorageGet<'classic' | 'professional' | 'new' | 'classic-new'>(`dashboard_nav_mode_${currentUser.id}`, 'professional')
    )
  );
  const [dashboardNavConfig, setDashboardNavConfig] = useState<any>({
    enabledModes: ['classic', 'professional', 'new', 'classic-new'],
    defaultMode: 'professional',
    allowModeSwitching: true,
    overviewStyle: 'saas_clean',
    mobileOverviewStyle: 'mobile_app_profile',
    quickActions: [
      { id: 'dash-overview', label: 'Home', icon: 'LayoutDashboard', destination: '/user/dashboard/dash-overview', enabled: true, mobile: true, desktop: false },
      { id: 'jobs-explore', label: 'Jobs', icon: 'Search', destination: '/jobs', enabled: true, mobile: true, desktop: false },
      { id: 'career-cv', label: 'CV', icon: 'FileText', destination: '/cv', enabled: true, mobile: true, desktop: false },
      { id: 'mem-whatsapp', label: 'Alerts', icon: 'Bell', destination: '/alerts', enabled: true, mobile: true, desktop: false },
      { id: 'acc-profile', label: 'Account', icon: 'User', destination: '/user/dashboard/acc-profile', enabled: true, mobile: true, desktop: false }
    ]
  });
  useEffect(() => {
    let mounted = true;
    api.settings.getUserDashboardNavigation().then((result: any) => {
      if (!mounted || !result?.success || !result.config) return;
      const next = {
        ...result.config,
        overviewStyle: result.config.overviewStyle || 'saas_clean',
        mobileOverviewStyle: result.config.mobileOverviewStyle || 'mobile_app_profile',
      };
      setDashboardNavConfig(next);
      setNavigationMode((current) => {
        const modes = Array.isArray(next.enabledModes) ? next.enabledModes : [];
        if (!modes.length) return current;
        if (next.allowModeSwitching !== true || modes.length === 1) return modes.includes(next.defaultMode) ? next.defaultMode : modes[0];
        return modes.includes(current) ? current : (modes.includes(next.defaultMode) ? next.defaultMode : modes[0]);
      });
    }).catch(() => {});
    return () => { mounted = false; };
  }, [currentUser.id]);
  const enabledMenuModes = (['classic', 'professional', 'new', 'classic-new'] as const)
    .filter((mode) => Array.isArray(dashboardNavConfig.enabledModes) && dashboardNavConfig.enabledModes.includes(mode));
  const showMenuModeSwitcher = dashboardNavConfig.allowModeSwitching === true && enabledMenuModes.length > 1;

  const safeProfileAvatarUrl = useMemo(() => {
    try {
      const parsed = new URL(String(currentUser.avatarUrl || ''));
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
    } catch {
      return null;
    }
  }, [currentUser.avatarUrl]);
  const [isProMenuOpen, setIsProMenuOpen] = useState<boolean>(false);
  useEffect(() => { if (dashboardMenuOpen === true) setIsProMenuOpen(true); }, [dashboardMenuOpen]);
  const [activeNavId, setActiveNavId] = useState<string | null>(() => 
    safeLocalStorageGet<string | null>(`dashboard_active_nav_id_${currentUser.id}`, null)
  );

  useEffect(() => {
    safeLocalStorageSet(`dashboard_nav_mode_v2_${currentUser.id}`, navigationMode);
  }, [navigationMode, currentUser.id]);

  useEffect(() => {
    let active = true;
    api.pricing.get().then((res: any) => {
      if (!active || !res?.success || !Array.isArray(res?.pricing?.subscriptionPackages)) return;
      const available = res.pricing.subscriptionPackages.filter((pkg: any) => pkg?.enabled === true && pkg?.id);
      setRenewalPackages(available);
      setRenewalPackageId((previous) =>
        available.some((pkg: any) => pkg.id === previous)
          ? previous
          : (available.some((pkg: any) => pkg.id === (currentUser as any).autoRenewPackageId)
            ? String((currentUser as any).autoRenewPackageId)
            : String(available[0]?.id || ''))
      );
    }).catch(() => {});
    return () => { active = false; };
  }, [currentUser.id]);


  useEffect(() => {
    safeLocalStorageSet(`dashboard_active_nav_id_${currentUser.id}`, activeNavId);
    if (activeNavId === 'acc-security') setAccountSubTab('security');
    else if (activeNavId === 'acc-profile') setAccountSubTab('profile');
  }, [activeNavId, currentUser.id]);

  // In-App Notifications State
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState<number>(0);
  const [isLoadingNotifications, setIsLoadingNotifications] = useState<boolean>(false);
  const [showNotificationDrawer, setShowNotificationDrawer] = useState<boolean>(false);

  // Employer KYC State
  const [myKycRequest, setMyKycRequest] = useState<EmployerKycRequest | null>(null);
  const [isLoadingKyc, setIsLoadingKyc] = useState<boolean>(false);
  const [kycSubmitStatus, setKycSubmitStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isSubmittingKyc, setIsSubmittingKyc] = useState<boolean>(false);

  const [kycCompany, setKycCompany] = useState<string>(currentUser?.companyName || '');
  const [kycContact, setKycContact] = useState<string>(currentUser?.name || '');
  const [kycPhone, setKycPhone] = useState<string>(currentUser?.phone || '');
  const [kycNtn, setKycNtn] = useState<string>('');
  const [kycWebsite, setKycWebsite] = useState<string>('');
  const [kycSecp, setKycSecp] = useState<string>('');
  const [kycDocUrl, setKycDocUrl] = useState<string>('');

  useEffect(() => {
    if (currentUser?.role === 'Employer/Job Poster') {
      let isMounted = true;
      const fetchMyKyc = async () => {
        setIsLoadingKyc(true);
        try {
          const res = await api.kyc.getMyRequest();
          if (isMounted && res && res.success) {
            setMyKycRequest(res.request || null);
          }
        } catch (e) {}
        finally {
          if (isMounted) setIsLoadingKyc(false);
        }
      };
      fetchMyKyc();
      return () => { isMounted = false; };
    }
  }, [currentUser?.role, currentUser?.id]);

  const handleKycSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingKyc) return;
    setIsSubmittingKyc(true);
    setKycSubmitStatus(null);
    try {
      const res = await api.kyc.submitRequest({
        companyName: kycCompany,
        contactPerson: kycContact,
        phone: kycPhone,
        ntnOrTaxNumber: kycNtn,
        companyWebsite: kycWebsite,
        secpRegistrationNumber: kycSecp.trim() || undefined,
        officialDocUrl: kycDocUrl.trim() || undefined
      });
      if (res && res.success && res.request) {
        setMyKycRequest(res.request);
        setKycSubmitStatus({ type: 'success', message: 'KYC Verification request submitted successfully! It is now under review by moderation.' });
      } else {
        setKycSubmitStatus({ type: 'error', message: res?.message || 'Failed to submit KYC request.' });
      }
    } catch (err: any) {
      setKycSubmitStatus({ type: 'error', message: err?.message || 'Error submitting KYC request.' });
    } finally {
      setIsSubmittingKyc(false);
    }
  };

  const currentUserId = currentUser?.id;
  const activeUserIdRef = useRef<string | undefined>(currentUserId);

  useEffect(() => {
    activeUserIdRef.current = currentUserId;
  }, [currentUserId]);

  const inFlightNotifIds = useRef<Set<string>>(new Set());
  const isMarkAllInFlight = useRef<boolean>(false);

  const loadNotifications = React.useCallback(async () => {
    const requestUserId = currentUserId;
    if (!requestUserId) return;
    setIsLoadingNotifications(true);
    try {
      const [listRes, countRes] = await Promise.all([
        api.notifications.getAll(),
        api.notifications.getUnreadCount()
      ]);

      // Guard against account switches while request was in-flight
      if (activeUserIdRef.current !== requestUserId) {
        return;
      }

      if (listRes && listRes.success && Array.isArray(listRes.notifications)) {
        setNotifications(listRes.notifications);
      }
      if (countRes && countRes.success && typeof countRes.unreadCount === 'number') {
        setUnreadNotifCount(countRes.unreadCount);
      }
    } catch (err) {
      if (activeUserIdRef.current === requestUserId) {
        console.error('[UserDashboard] Failed to load notifications:', err);
      }
    } finally {
      if (activeUserIdRef.current === requestUserId) {
        setIsLoadingNotifications(false);
      }
    }
  }, [currentUserId]);

  useEffect(() => {
    // Reset notification state whenever authenticated user changes to prevent cross-user leakage
    setNotifications([]);
    setUnreadNotifCount(0);
    setShowNotificationDrawer(false);
    setIsLoadingNotifications(false);

    if (currentUserId) {
      loadNotifications();
    }
    const interval = setInterval(() => {
      if (currentUserId) {
        loadNotifications();
      }
    }, 30000);
    return () => clearInterval(interval);
  }, [currentUserId, loadNotifications]);

  const handleMarkNotificationRead = async (id: string) => {
    if (inFlightNotifIds.current.has(id)) return;

    const currentNotif = notifications.find((n) => n.id === id);
    if (!currentNotif || currentNotif.read) return;

    const requestUserId = currentUserId;
    if (!requestUserId) return;

    inFlightNotifIds.current.add(id);
    try {
      const res = await api.notifications.markAsRead(id);
      
      if (activeUserIdRef.current !== requestUserId) return;

      if (res && res.success) {
        // Capture whether the notification was unread in the state from the current render closure.
        // This allows moving setUnreadNotifCount outside the pure setNotifications updater.
        const wasUnread = notifications.some((n) => n.id === id && !n.read);

        setNotifications((prev) => {
          const target = prev.find((n) => n.id === id);
          if (!target || target.read) return prev;
          return prev.map((n) => (n.id === id ? { ...n, read: true } : n));
        });

        if (wasUnread) {
          setUnreadNotifCount((count) => Math.max(0, count - 1));
        }
        onNotificationsUpdated?.();
      }
    } catch (err) {
      if (activeUserIdRef.current === requestUserId) {
        console.error('[UserDashboard] Failed to mark notification read:', err);
      }
    } finally {
      inFlightNotifIds.current.delete(id);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    if (isMarkAllInFlight.current) return;

    const requestUserId = currentUserId;
    if (!requestUserId) return;

    isMarkAllInFlight.current = true;
    try {
      const res = await api.notifications.markAllAsRead();
      
      if (activeUserIdRef.current !== requestUserId) return;

      if (res && res.success) {
        setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
        setUnreadNotifCount(0);
        onNotificationsUpdated?.();
      }
    } catch (err) {
      if (activeUserIdRef.current === requestUserId) {
        console.error('[UserDashboard] Failed to mark all notifications read:', err);
      }
    } finally {
      isMarkAllInFlight.current = false;
    }
  };

  const handleDashboardNotificationAction = async (n: any) => {
    if (!n) return;
    if (!n.read) {
      await handleMarkNotificationRead(n.id);
    }
    setShowNotificationDrawer(false);
    const meta = n.metadata || {};
    const actionType = String(meta.actionType || '').toLowerCase();
    const targetTab = String(meta.actionTab || '').toLowerCase();

    if (actionType === 'complete_campaign' && meta.transactionId) {
      setPendingTopUpPurchaseTxId(null);
      setPendingCampaignPurchaseTxId(String(meta.transactionId));
      setCampaignActionNonce((v) => v + 1);
      setCampaignSubTab('create');
      setActiveTab('campaigns');
      setActiveNavId('ads-create');
      return;
    }
    if (actionType === 'topup_campaign' && meta.transactionId) {
      const matchedTx = paymentTransactions.find((t) => String(t.id) === String(meta.transactionId));
      const req = (matchedTx as any)?.requestedCampaignPurchase;
      setPendingCampaignPurchaseTxId(null);
      setPendingTopUpPurchaseTxId(null);
      setStandaloneDepositAmount(Math.max(100, Number((matchedTx as any)?.campaignPurchaseShortfallPkr || 0) || 2500));
      setStandaloneDepositPlan(
        req
          ? {
              id: String((matchedTx as any)?.requestedPlanId || `ad_${req.placement || 'feed-inline'}_${req.durationPresetId || '7d'}`),
              name: `${getPlacementDisplayName((req.placement || 'feed-inline') as AdPlacement)} (${String(req.durationDisplay || req.durationPresetId || 'Package')})`,
              pricePkr: Number(req.totalCostPkr || 0),
              durationDays: 30
            }
          : null
      );
      setActiveTab('wallet');
      setActiveNavId('mem-wallet');
      setOpenStandaloneDepositModal(true);
      return;
    }
    if (actionType === 'complete_job' && meta.transactionId) {
      const matchedTx = paymentTransactions.find((t) => String(t.id) === String(meta.transactionId));
      if (matchedTx) {
        setLockedJobPurchase(matchedTx);
        const purchaseSnapshot = (matchedTx as any)?.jobPurchaseSnapshot;
        const tier = purchaseSnapshot?.priorityTier;
        if (tier) setPriorityTier(tier);
        restorePaidJobDraft(purchaseSnapshot?.jobDraftSnapshot);
      }
      setActiveTab('post-job');
      setActiveNavId('emp-post');
      return;
    }
    if (actionType === 'topup_job' && meta.transactionId) {
      const matchedTx = paymentTransactions.find((t) => String(t.id) === String(meta.transactionId));
      setActiveTab('wallet');
      setActiveNavId('mem-wallet');
      if (matchedTx) setJobTopUpTargetTx(matchedTx);
      return;
    }
    if (actionType === 'resubmit_payment' && meta.transactionId) {
      const matchedTx = paymentTransactions.find((t) => String(t.id) === String(meta.transactionId));
      setActiveTab('overview');
      setOverviewSubView('history');
      setActiveNavId('mem-history');
      if (matchedTx) setSelectedPaymentTransaction(matchedTx);
      return;
    }
    if (actionType === 'resubmit_job') {
      const matchedJob = meta.jobId
        ? displayUserJobs.find((j) => String(j.id) === String(meta.jobId))
        : undefined;
      setActiveTab('my-jobs');
      setActiveNavId('emp-listings');
      if (matchedJob && matchedJob.status === 'Rejected') {
        setResubmissionDraft(matchedJob);
      }
      return;
    }

    if (targetTab === 'wallet') {
      setActiveTab('wallet');
      setActiveNavId('mem-wallet');
    } else if (targetTab === 'campaigns') {
      setActiveTab('campaigns');
      setCampaignSubTab(
        meta.campaignSubTab === 'create' || meta.campaignSubTab === 'wallet'
          ? meta.campaignSubTab
          : 'my-campaigns'
      );
      setActiveNavId(meta.campaignSubTab === 'create' ? 'ads-create' : 'ads-list');
    } else if (targetTab === 'post-job') {
      setActiveTab('post-job');
      setActiveNavId('emp-post');
    } else if (targetTab === 'my-jobs') {
      setActiveTab('my-jobs');
      setActiveNavId('emp-listings');
    } else if (targetTab === 'applications') {
      setActiveTab('applications');
      setActiveNavId(null);
    } else if (targetTab === 'chat') {
      setActiveTab('chat');
      setActiveNavId('acc-chat');
    } else if (targetTab === 'profile') {
      setActiveTab('profile');
      setActiveNavId('acc-profile');
    } else {
      setActiveTab('overview');
      setActiveNavId(null);
    }
  };

  // Job Alert & Document Form State
  const [alertKeyword, setAlertKeyword] = useState('');
  const [alertCity, setAlertCity] = useState('');
  const [alertJobType, setAlertJobType] = useState('Remote');
  const [alertFrequency, setAlertFrequency] = useState('daily');
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState('CV');
  const [docUploading, setDocUploading] = useState(false);

  useEffect(() => {
    if (!navigationNonce) return;
    if (initialTab) setActiveTab(initialTab);
    if (initialCampaignSubTab) setCampaignSubTab(initialCampaignSubTab);
    if (initialTab === 'post-job' && initialJobPriorityTier) {
      setPriorityTier(initialJobPriorityTier);
    }
    if (initialTab === 'wallet') {
      setActiveNavId('mem-wallet');
    } else if (initialTab === 'campaigns') {
      setActiveNavId(
        initialCampaignSubTab === 'create'
          ? 'ads-create'
          : initialCampaignSubTab === 'wallet'
          ? 'mem-wallet'
          : 'ads-list'
      );
    } else if (initialTab === 'post-job') {
      setActiveNavId('emp-post');
    } else {
      setActiveNavId(null);
    }
  }, [navigationNonce, initialTab, initialCampaignSubTab, initialJobPriorityTier]);

  useEffect(() => {
    if (initialTab && !getUserDashboardRouteId(window.location.pathname)) {
      setActiveTab(initialTab);
      setActiveNavId(null);
    }
  }, [initialTab]);

  useEffect(() => {
    const restoreRoute = () => {
      const routeId = getUserDashboardRouteId(window.location.pathname);
      if (!routeId) return;
      const route = USER_DASHBOARD_ROUTES[routeId];
      setActiveNavId(routeId);
      if (route.globalTab) {
        onNavigateGlobalTab?.(
          route.globalTab,
          route.globalTab === 'jobs' ? { scrollToId: 'jobs-section' } : undefined
        );
        return;
      }
      setActiveTab(route.tab);
      if (route.subView) setOverviewSubView(route.subView);
      if (route.tab === 'applications' && route.subTab) setAppSubTab(route.subTab as any);
      if (route.tab === 'campaigns' && route.subTab) setCampaignSubTab(route.subTab as any);
      if (route.accountSubTab) setAccountSubTab(route.accountSubTab);
      if (route.action === 'deposit') {
        setActiveTab('wallet');
        setStandaloneDepositPlan(null);
        setStandaloneDepositAmount(2500);
        setOpenStandaloneDepositModal(true);
      }
      if (route.action === 'subscription') onOpenSubscriptionModal();
      if (route.action === 'notifications') setShowNotificationDrawer(true);
      if (routeId === 'emp-verification') {
        window.requestAnimationFrame(() => {
          document.getElementById('employer-kyc-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
    };
    restoreRoute();
    window.addEventListener('popstate', restoreRoute);
    return () => window.removeEventListener('popstate', restoreRoute);
  }, []);

  useEffect(() => {
    if (!window.location.pathname.startsWith('/user/dashboard')) return;
    const routeId = getUserDashboardRouteIdForState({ activeNavId, activeTab, overviewSubView, appSubTab, campaignSubTab, accountSubTab });
    const nextPath = getUserDashboardPath(routeId);
    if (window.location.pathname !== nextPath) window.history.pushState({}, '', nextPath);
  }, [activeNavId, activeTab, overviewSubView, appSubTab, campaignSubTab, accountSubTab]);

  // User Profile Form State
  const [profileName, setProfileName] = useState(currentUser.name);
  const [profilePhone, setProfilePhone] = useState(currentUser.phone || '');
  const [profileCompany, setProfileCompany] = useState(currentUser.companyName || '');
  const [profileAddress, setProfileAddress] = useState(currentUser.address || '');
  const [profileBio, setProfileBio] = useState(currentUser.bio || '');
  const [profileExtendedFields, setProfileExtendedFields] = useState<Record<string, string | boolean>>({
    avatarUrl: (currentUser as any).avatarUrl || '', location: (currentUser as any).location || '', city: (currentUser as any).city || '', country: (currentUser as any).country || 'Pakistan',
    headline: (currentUser as any).headline || '', title: (currentUser as any).title || '', website: (currentUser as any).website || '',
    skills: Array.isArray(currentUser.skills) ? currentUser.skills.join(', ') : '', cvUrl: (currentUser as any).cvUrl || '', resumeUrl: (currentUser as any).resumeUrl || '',
    preferences: JSON.stringify((currentUser as any).preferences ?? {}, null, 2), experience: JSON.stringify((currentUser as any).experience ?? [], null, 2),
    education: JSON.stringify((currentUser as any).education ?? [], null, 2), socialLinks: JSON.stringify((currentUser as any).socialLinks ?? {}, null, 2),
    notificationsEnabled: (currentUser as any).notificationsEnabled ?? 'Not recorded', whatsappAlertsEnabled: (currentUser as any).whatsappAlertsEnabled ?? 'Not recorded'
  });

  useEffect(() => {
    setProfileName(currentUser.name || '');
    setProfilePhone(currentUser.phone || '');
    setProfileCompany(currentUser.companyName || '');
    setProfileAddress(currentUser.address || '');
    setProfileBio(currentUser.bio || '');
    setProfileExtendedFields({
      avatarUrl: (currentUser as any).avatarUrl || '', location: (currentUser as any).location || '', city: (currentUser as any).city || '', country: (currentUser as any).country || 'Pakistan',
      headline: (currentUser as any).headline || '', title: (currentUser as any).title || '', website: (currentUser as any).website || '',
      skills: Array.isArray(currentUser.skills) ? currentUser.skills.join(', ') : '', cvUrl: (currentUser as any).cvUrl || '', resumeUrl: (currentUser as any).resumeUrl || '',
      preferences: JSON.stringify((currentUser as any).preferences ?? {}, null, 2), experience: JSON.stringify((currentUser as any).experience ?? [], null, 2),
      education: JSON.stringify((currentUser as any).education ?? [], null, 2), socialLinks: JSON.stringify((currentUser as any).socialLinks ?? {}, null, 2),
      notificationsEnabled: (currentUser as any).notificationsEnabled ?? true, whatsappAlertsEnabled: (currentUser as any).whatsappAlertsEnabled ?? false
    });
  }, [
    currentUser.id,
    currentUser.name,
    currentUser.phone,
    currentUser.companyName,
    currentUser.address,
    currentUser.bio,
    currentUser.avatarUrl,
    currentUser.location,
    currentUser.city,
    currentUser.country,
    currentUser.headline,
    currentUser.title,
    currentUser.website,
    currentUser.skills,
    currentUser.preferences,
    currentUser.experience,
    currentUser.education,
    currentUser.cvUrl,
    currentUser.resumeUrl,
    currentUser.socialLinks,
    currentUser.notificationsEnabled,
    currentUser.whatsappAlertsEnabled
  ]);

  // Password Change Form State
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');

  // New Job Post Form State
  const [title, setTitle] = useState('');
  const [company, setCompany] = useState(currentUser.companyName || currentUser.name || '');
  const [jobCategory, setJobCategory] = useState<'Private Corporate' | 'Government Sector' | 'Newspaper Classified' | 'International Remote'>('Private Corporate');
  const [jobType, setJobType] = useState<JobType>('Remote');
  const [region, setRegion] = useState<Region>('Pakistan');
  const [province, setProvince] = useState('Punjab');
  const [city, setCity] = useState('Lahore');
  const [district, setDistrict] = useState('Gulberg');
  const [salary, setSalary] = useState('PKR 250,000 - PKR 350,000 / month');
  const [currency, setCurrency] = useState<Currency>('PKR');
  const [experienceLevel, setExperienceLevel] = useState<'Entry' | 'Mid' | 'Senior' | 'Lead' | 'Executive'>('Mid');
  const [department, setDepartment] = useState('Software Development');
  const [tagsInput, setTagsInput] = useState('React, TypeScript, Remote');
  const [description, setDescription] = useState('');
  const [requirementsInput, setRequirementsInput] = useState('');

  // Priority & Placement Boost Options
  const [priorityTier, setPriorityTier] = useState<'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle'>(
    initialJobPriorityTier || 'standard'
  );
  const [futureIntakeDate, setFutureIntakeDate] = useState('2026-11-01');

  // Extended Government Sector Form Fields (With Manual Entry Support)
  const [govtDeptPreset, setGovtDeptPreset] = useState(GOVT_DEPT_OPTIONS[0]);
  const [customGovtDept, setCustomGovtDept] = useState('');

  const [govtScalePreset, setGovtScalePreset] = useState(GOVT_SCALE_OPTIONS[5]); // BPS-17
  const [customGovtScale, setCustomGovtScale] = useState('');

  const [govtCadrePreset, setGovtCadrePreset] = useState(GOVT_CADRE_OPTIONS[0]);
  const [customGovtCadre, setCustomGovtCadre] = useState('');

  // Extended Newspaper Classified Ad Form Fields (With Manual Entry Support)
  const [newspaperPreset, setNewspaperPreset] = useState(NEWSPAPER_OPTIONS[0]);
  const [customNewspaper, setCustomNewspaper] = useState('');
  const [clippingImageUrl, setClippingImageUrl] = useState('');
  const [newspaperDate, setNewspaperDate] = useState('2026-08-11');

  // Extended Contact & Benefits Fields
  const [selectedBenefits, setSelectedBenefits] = useState<string[]>(['Health Insurance', 'Remote Work Options', 'EOBI Registration']);
  const [externalApplyUrl, setExternalApplyUrl] = useState('');
  const [contactEmailOrPhone, setContactEmailOrPhone] = useState('');
  const [applicationDeadline, setApplicationDeadline] = useState('');

  // Per-Job Fee Payment Modal State
  const [showFeeInvoiceModal, setShowFeeInvoiceModal] = useState(false);
  const [showJobWalletDepositModal, setShowJobWalletDepositModal] = useState(false);
  const [pendingJobData, setPendingJobData] = useState<Job | null>(null);
  const [calculatedPostingFee, setCalculatedPostingFee] = useState<number | null>(null);
  const [isCalculatingFee, setIsCalculatingFee] = useState<boolean>(false);
  const [calculationError, setCalculationError] = useState<string | null>(null);
  const [tierCalculatedFees, setTierCalculatedFees] = useState<
    Partial<Record<'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle', number>>
  >({});
  const [isCalculatingTierFees, setIsCalculatingTierFees] = useState<boolean>(false);
  const [paymentMethod, setPaymentMethod] = useState<string>('');
  const [jobFeeTid, setJobFeeTid] = useState<string>('');
  const [jobFeeSenderName, setJobFeeSenderName] = useState<string>('');
  const [jobFeeSenderPhone, setJobFeeSenderPhone] = useState<string>('');
  const [jobFeeBankInfo, setJobFeeBankInfo] = useState<string>('');
  const [jobFeeScreenshotUrl, setJobFeeScreenshotUrl] = useState<string>('');
  const [jobFeeNote, setJobFeeNote] = useState<string>('');
  const [isSubmittingFeePayment, setIsSubmittingFeePayment] = useState<boolean>(false);
  const [feePaymentError, setFeePaymentError] = useState<string | null>(null);
  const [customFieldAnswers, setCustomFieldAnswers] = useState<Record<string, string>>({});

  // Public Payment Settings State
  const [publicPaymentSettings, setPublicPaymentSettings] = useState<PublicPaymentSettings | null>(null);
  const [isLoadingPaymentSettings, setIsLoadingPaymentSettings] = useState<boolean>(false);

  const loadPublicPaymentSettings = React.useCallback(async () => {
    setIsLoadingPaymentSettings(true);
    try {
      const res = await api.paymentSettings.get();
      if (res && res.success && res.configured && res.settings) {
        setPublicPaymentSettings(res.settings);
      } else {
        setPublicPaymentSettings(null);
      }
    } catch (err) {
      console.error('[UserDashboard] Failed to load payment settings:', err);
      setPublicPaymentSettings(null);
    } finally {
      setIsLoadingPaymentSettings(false);
    }
  }, []);

  useEffect(() => {
    loadPublicPaymentSettings();
  }, [loadPublicPaymentSettings]);

  useEffect(() => {
    if (showFeeInvoiceModal) {
      loadPublicPaymentSettings();
    }
  }, [showFeeInvoiceModal, loadPublicPaymentSettings]);

  // Enabled Payment Methods from Administrator Configuration (canonical methods map first, fallback to customMethods)
  const enabledPaymentMethods = useMemo((): PublicPaymentMethodConfig[] => {
    if (!publicPaymentSettings || !publicPaymentSettings.isConfigured || !publicPaymentSettings.methods) {
      return [];
    }

    const result: PublicPaymentMethodConfig[] = [];
    const seenIds = new Set<string>();

    const isValidConfig = (m: any): boolean => {
      return Boolean(
        m &&
        m.enabled &&
        typeof m.accountTitle === 'string' &&
        m.accountTitle.trim().length > 0 &&
        typeof m.accountNumber === 'string' &&
        m.accountNumber.trim().length > 0
      );
    };

    // 1. Canonical source: methods map
    const methodsMap = publicPaymentSettings.methods || {};
    const methodsList = Object.values(methodsMap) as PublicPaymentMethodConfig[];
    for (const m of methodsList) {
      if (!m || !m.id) continue;
      const normId = String(m.id).trim().toLowerCase();
      if (!normId) continue;
      if (!seenIds.has(normId)) {
        seenIds.add(normId);
        if (isValidConfig(m)) {
          result.push(m);
        }
      }
    }

    // 2. Backward-compatibility fallback: customMethods (only when ID is missing from canonical methods)
    if (Array.isArray(publicPaymentSettings.customMethods)) {
      for (const cm of publicPaymentSettings.customMethods) {
        if (!cm || !cm.id) continue;
        const normId = String(cm.id).trim().toLowerCase();
        if (!normId) continue;
        if (!seenIds.has(normId)) {
          seenIds.add(normId);
          if (isValidConfig(cm)) {
            result.push(cm);
          }
        }
      }
    }

    return result;
  }, [publicPaymentSettings]);

  const activePaymentMethodConfig = useMemo((): PublicPaymentMethodConfig | null => {
    if (!enabledPaymentMethods || enabledPaymentMethods.length === 0) return null;
    const cleanCurrent = String(paymentMethod || '').trim().toLowerCase();
    if (cleanCurrent) {
      // 1. Method ID first
      const byId = enabledPaymentMethods.find(
        (m) => m.id.toLowerCase() === cleanCurrent
      );
      if (byId) return byId;

      // 2. Method Name for compatibility
      const byName = enabledPaymentMethods.find(
        (m) => m.name.trim().toLowerCase() === cleanCurrent
      );
      if (byName) return byName;
    }
    const defaultFallback = resolveDefaultPaymentMethod(
      enabledPaymentMethods,
      publicPaymentSettings?.defaultMethod
    );
    return defaultFallback || enabledPaymentMethods[0] || null;
  }, [enabledPaymentMethods, paymentMethod, publicPaymentSettings?.defaultMethod]);

  // Track invoice modal sessions and manual user selection
  const prevShowFeeInvoiceModalRef = useRef<boolean>(false);
  const hasUserManuallySelectedMethodRef = useRef<boolean>(false);

  useEffect(() => {
    const isOpening = showFeeInvoiceModal && !prevShowFeeInvoiceModalRef.current;
    prevShowFeeInvoiceModalRef.current = showFeeInvoiceModal;

    if (isOpening) {
      hasUserManuallySelectedMethodRef.current = false;
    }

    if (!showFeeInvoiceModal) return;
    if (enabledPaymentMethods.length === 0) return;

    if (isOpening || !hasUserManuallySelectedMethodRef.current) {
      const defaultMethodConfig = resolveDefaultPaymentMethod(
        enabledPaymentMethods,
        publicPaymentSettings?.defaultMethod
      );
      if (defaultMethodConfig) {
        setPaymentMethod((prev) => {
          const normPrev = String(prev || '').trim().toLowerCase();
          if (
            normPrev === defaultMethodConfig.id.toLowerCase() ||
            normPrev === defaultMethodConfig.name.trim().toLowerCase()
          ) {
            return prev;
          }
          return defaultMethodConfig.id;
        });
      }
    } else {
      // User manually selected a method in this session; preserve it unless disabled
      const isCurrentStillValid = enabledPaymentMethods.some(
        (m) =>
          m.id.toLowerCase() === String(paymentMethod || '').trim().toLowerCase() ||
          m.name.trim().toLowerCase() === String(paymentMethod || '').trim().toLowerCase()
      );
      if (!isCurrentStillValid) {
        const fallback = resolveDefaultPaymentMethod(
          enabledPaymentMethods,
          publicPaymentSettings?.defaultMethod
        );
        if (fallback) {
          setPaymentMethod(fallback.id);
          hasUserManuallySelectedMethodRef.current = false;
        }
      }
    }
  }, [showFeeInvoiceModal, enabledPaymentMethods, publicPaymentSettings?.defaultMethod]);

  // Clear stale custom answers when active payment method changes
  const prevMethodIdRef = useRef<string | undefined>(activePaymentMethodConfig?.id);
  useEffect(() => {
    if (activePaymentMethodConfig?.id !== prevMethodIdRef.current) {
      setCustomFieldAnswers({});
      prevMethodIdRef.current = activePaymentMethodConfig?.id;
    }
  }, [activePaymentMethodConfig?.id]);

  // Chat message input state
  const [newMessageText, setNewMessageText] = useState('');

  // SEO Preview Modal State for User Postings
  const [userJobSeoPreview, setUserJobSeoPreview] = useState<Job | null>(null);

  // Employer Job Applications State (per owned job ID)
  const [expandedJobApps, setExpandedJobApps] = useState<Record<string, boolean>>({});
  const [jobApplicationsByJobId, setJobApplicationsByJobId] = useState<Record<string, JobApplication[]>>({});
  const [jobApplicationsLoading, setJobApplicationsLoading] = useState<Record<string, boolean>>({});
  const [jobApplicationsError, setJobApplicationsError] = useState<Record<string, string>>({});
  const [updatingApplicationId, setUpdatingApplicationId] = useState<string | null>(null);
  const [jobApplicationStatusNotice, setJobApplicationStatusNotice] = useState<
    Record<string, { type: 'success' | 'error'; message: string }>
  >({});

  const isJobOwnedByCurrentEmployer = (job: Job): boolean => {
    if (!currentUser || !currentUser.id) return false;
    const ownerId = String(job.submittedByUserId || (job as any).postedByUserId || '');
    return (
      ownerId === String(currentUser.id) &&
      userJobs.some((uj) => String(uj.id) === String(job.id))
    );
  };

  const handleToggleEmployerJobApplications = async (job: Job) => {
    const jobId = String(job.id);
    if (!isJobOwnedByCurrentEmployer(job)) {
      setJobApplicationsError((prev) => ({
        ...prev,
        [jobId]: 'You can only view applications for jobs owned by your account.'
      }));
      return;
    }

    const willExpand = !expandedJobApps[jobId];
    setExpandedJobApps((prev) => ({ ...prev, [jobId]: willExpand }));
    if (!willExpand) {
      return;
    }

    setJobApplicationsLoading((prev) => ({ ...prev, [jobId]: true }));
    setJobApplicationsError((prev) => {
      const next = { ...prev };
      delete next[jobId];
      return next;
    });

    try {
      const res = onLoadJobApplications
        ? await onLoadJobApplications(jobId)
        : await api.applications.getAll(jobId);

      if (res && res.success && Array.isArray(res.applications)) {
        setJobApplicationsByJobId((prev) => ({
          ...prev,
          [jobId]: res.applications
        }));
      } else {
        setJobApplicationsError((prev) => ({
          ...prev,
          [jobId]: res?.message || 'Failed to load applications for this job.'
        }));
      }
    } catch (err: any) {
      setJobApplicationsError((prev) => ({
        ...prev,
        [jobId]: err?.message || 'Error loading applications for this job.'
      }));
    } finally {
      setJobApplicationsLoading((prev) => ({ ...prev, [jobId]: false }));
    }
  };

  const handleEmployerStatusChange = async (
    job: Job,
    applicationId: string,
    newStatus: string
  ) => {
    const jobId = String(job.id);
    if (!isJobOwnedByCurrentEmployer(job)) {
      setJobApplicationStatusNotice((prev) => ({
        ...prev,
        [jobId]: {
          type: 'error',
          message: 'You can only update applications for jobs owned by your account.'
        }
      }));
      return;
    }

    if (
      !(EMPLOYER_ALLOWED_APP_STATUSES as readonly string[]).includes(newStatus)
    ) {
      return;
    }

    setUpdatingApplicationId(String(applicationId));
    setJobApplicationStatusNotice((prev) => {
      const next = { ...prev };
      delete next[jobId];
      return next;
    });

    try {
      const res = onUpdateApplicationStatus
        ? await onUpdateApplicationStatus(String(applicationId), newStatus, jobId)
        : await api.applications.updateStatus(String(applicationId), newStatus);

      if (res && res.success) {
        const confirmedStatus = (res.application?.status || newStatus) as JobApplication['status'];
        setJobApplicationsByJobId((prev) => {
          const currentList = prev[jobId] || [];
          return {
            ...prev,
            [jobId]: currentList.map((app) =>
              String(app.id) === String(applicationId)
                ? { ...app, ...(res.application || {}), status: confirmedStatus }
                : app
            )
          };
        });
        setJobApplicationStatusNotice((prev) => ({
          ...prev,
          [jobId]: {
            type: 'success',
            message: res.message || `Application status updated to "${confirmedStatus}".`
          }
        }));
      } else {
        setJobApplicationStatusNotice((prev) => ({
          ...prev,
          [jobId]: {
            type: 'error',
            message: res?.message || 'Failed to update application status.'
          }
        }));
      }
    } catch (err: any) {
      setJobApplicationStatusNotice((prev) => ({
        ...prev,
        [jobId]: {
          type: 'error',
          message: err?.message || 'Error updating application status.'
        }
      }));
    } finally {
      setUpdatingApplicationId(null);
    }
  };

  // Authoritative Server-Side Pricing Calculation for All Tiers & Selected Tier
  useEffect(() => {
    let active = true;
    const allTiers: Array<'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle'> = [
      'standard',
      'urgent',
      'featured',
      'featured_top',
      'future_job',
      'vip_bundle'
    ];
    setIsCalculatingTierFees(true);

    Promise.all(
      allTiers.map(async (tier) => {
        try {
          const res = await api.pricing.calculateJob({
            priorityTier: tier,
            jobCategory,
            userEmail: currentUser?.email,
            userId: currentUser?.id
          });
          if (res && res.success && res.calculation && typeof res.calculation.finalPrice === 'number') {
            return [tier, res.calculation.finalPrice] as const;
          }
        } catch {}
        return [tier, undefined] as const;
      })
    ).then((entries) => {
      if (!active) return;
      const nextMap: Partial<Record<'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle', number>> = {};
      for (const [tier, price] of entries) {
        if (typeof price === 'number') {
          nextMap[tier] = price;
        }
      }
      setTierCalculatedFees(nextMap);
      setIsCalculatingTierFees(false);
    });

    return () => {
      active = false;
    };
  }, [jobCategory, currentUser?.email, currentUser?.id, jobPostingPricing]);

  useEffect(() => {
    let active = true;
    setIsCalculatingFee(true);
    setCalculationError(null);
    setCalculatedPostingFee(null);

    api.pricing.calculateJob({
      priorityTier,
      jobCategory,
      userEmail: currentUser?.email,
      userId: currentUser?.id
    }).then(res => {
      if (!active) return;
      setIsCalculatingFee(false);
      if (res && res.success && res.calculation && typeof res.calculation.finalPrice === 'number') {
        const finalPrice = res.calculation.finalPrice;
        setCalculatedPostingFee(finalPrice);
        setTierCalculatedFees((prev) => ({ ...prev, [priorityTier]: finalPrice }));
      } else {
        setCalculationError('Calculation unavailable');
      }
    }).catch(err => {
      if (!active) return;
      setIsCalculatingFee(false);
      setCalculationError(err?.message || 'Error');
    });

    return () => {
      active = false;
    };
  }, [priorityTier, jobCategory, currentUser?.email, currentUser?.id, jobPostingPricing]);

  const formatServerTierFee = (tier: 'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle'): string => {
    const val = tier === priorityTier && calculatedPostingFee !== null ? calculatedPostingFee : tierCalculatedFees[tier];
    if (typeof val === 'number') {
      return val === 0 ? 'Free' : `PKR ${val.toLocaleString()}`;
    }
    if (isCalculatingTierFees || (tier === priorityTier && isCalculatingFee)) {
      return 'Calculating...';
    }
    return 'Unavailable';
  };

  const currentTotalFee = calculatedPostingFee;

  const myApplications = currentUser.appliedJobs && currentUser.appliedJobs.length > 0
    ? currentUser.appliedJobs
    : userApplications.filter(a => a.applicantId === currentUser.id);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileName.trim()) {
      alert('Full name cannot be empty.');
      return;
    }

    let structuredProfile: Record<string, any>;
    try {
      structuredProfile = {
        preferences: JSON.parse(String(profileExtendedFields.preferences || '{}')),
        experience: JSON.parse(String(profileExtendedFields.experience || '[]')),
        education: JSON.parse(String(profileExtendedFields.education || '[]')),
        socialLinks: JSON.parse(String(profileExtendedFields.socialLinks || '{}'))
      };
      // The backend historically accepts experience/education as either structured arrays or legacy text strings.
      // Preserve existing string values rather than forcing old accounts into an incompatible array shape.
      const isValidListOrLegacyText = (value: unknown) => Array.isArray(value) || typeof value === 'string';
      if (!isValidListOrLegacyText(structuredProfile.experience) || !isValidListOrLegacyText(structuredProfile.education) || !structuredProfile.preferences || typeof structuredProfile.preferences !== 'object' || Array.isArray(structuredProfile.preferences) || !structuredProfile.socialLinks || typeof structuredProfile.socialLinks !== 'object' || Array.isArray(structuredProfile.socialLinks)) {
        throw new Error('Preferences and social links must be JSON objects; experience and education must be JSON arrays or legacy text strings.');
      }
    } catch (error: any) {
      alert(error?.message?.includes('JSON') ? 'Please correct the JSON in Preferences, Experience, Education, and Social Links.' : (error?.message || 'Invalid structured profile data.'));
      return;
    }

    const allowedUpdates: Partial<UserAccount> = {
      name: profileName.trim(),
      phone: profilePhone.trim(),
      companyName: profileCompany.trim(),
      address: profileAddress.trim(),
      bio: profileBio.trim(),
      avatarUrl: String(profileExtendedFields.avatarUrl || '').trim(),
      location: String(profileExtendedFields.location || '').trim(),
      city: String(profileExtendedFields.city || '').trim(),
      country: String(profileExtendedFields.country || '').trim(),
      headline: String(profileExtendedFields.headline || '').trim(),
      title: String(profileExtendedFields.title || '').trim(),
      website: String(profileExtendedFields.website || '').trim(),
      skills: String(profileExtendedFields.skills || '').split(',').map((skill) => skill.trim()).filter(Boolean),
      cvUrl: String(profileExtendedFields.cvUrl || '').trim(),
      resumeUrl: String(profileExtendedFields.resumeUrl || '').trim(),
      ...structuredProfile
    };

    if (onUpdateProfile) {
      const ok = await onUpdateProfile(allowedUpdates);
      if (ok !== false) {
        alert('Profile details saved successfully! Email remains fixed as your primary account key.');
      }
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPasswordInput || !newPasswordInput) {
      alert('Please fill out both current and new password fields.');
      return;
    }

    if (newPasswordInput !== confirmPasswordInput) {
      alert('New password and confirm password do not match.');
      return;
    }

    if (newPasswordInput.length < 8) {
      alert('New password must be at least 8 characters long.');
      return;
    }

    if (onChangePassword) {
      const result = await onChangePassword(currentPasswordInput, newPasswordInput);
      const success =
        typeof result === 'object' && result !== null ? result.success : Boolean(result);
      const message =
        typeof result === 'object' && result !== null ? result.message : undefined;
      if (success) {
        alert('Password changed successfully!');
        setCurrentPasswordInput('');
        setNewPasswordInput('');
        setConfirmPasswordInput('');
      } else {
        alert(message || 'Incorrect current password. Please try again.');
      }
    }
  };

  const formCities = React.useMemo(() => {
    const p = (PAKISTAN_LOCATIONS || []).find((loc) => loc && loc.province === province);
    return p && Array.isArray(p.cities) ? p.cities : [];
  }, [province]);

  const formDistricts = React.useMemo(() => {
    const c = (formCities || []).find((ci) => ci && ci.name === city);
    return c && Array.isArray(c.districts) ? c.districts : [];
  }, [city, formCities]);

  const restorePaidJobDraft = (rawDraft: any) => {
    if (!rawDraft || typeof rawDraft !== 'object') return;
    const draft = rawDraft;
    setTitle(String(draft.title || ''));
    setCompany(String(draft.company || ''));
    setJobType(draft.jobType || 'Full-time');
    setRegion(draft.region || 'Pakistan');
    setProvince(String(draft.province || ''));
    setCity(String(draft.city || ''));
    setDistrict(String(draft.district || ''));
    setSalary(String(draft.salary || ''));
    setCurrency(draft.currency || 'PKR');
    setExperienceLevel(draft.experienceLevel || 'Mid');
    setDepartment(String(draft.department || ''));
    setTagsInput(Array.isArray(draft.tags) ? draft.tags.join(', ') : String(draft.tags || ''));
    setDescription(String(draft.description || ''));
    setRequirementsInput(Array.isArray(draft.requirements) ? draft.requirements.join('\n') : String(draft.requirements || ''));
    setSelectedBenefits(Array.isArray(draft.benefits) ? draft.benefits : []);
    setExternalApplyUrl(String(draft.applicationUrl || ''));
    setContactEmailOrPhone(String(draft.contactEmailOrPhone || ''));
    setApplicationDeadline(String(draft.deadlineDate || ''));
    setJobCategory(draft.isGovtJob ? 'Government Sector' : draft.isNewspaperAd ? 'Newspaper Classified' : 'Private Corporate');
    setPriorityTier(draft.priorityTier || 'standard');
    setFutureIntakeDate(String(draft.futureIntakeDate || '2026-11-01'));
    if (draft.isGovtJob) {
      const dept = String(draft.govtDepartment || '');
      setGovtDeptPreset(GOVT_DEPT_OPTIONS.includes(dept as any) ? dept : 'Other (Manual Entry)');
      setCustomGovtDept(GOVT_DEPT_OPTIONS.includes(dept as any) ? '' : dept);
      const scale = String(draft.govtScale || '');
      setGovtScalePreset(GOVT_SCALE_OPTIONS.includes(scale as any) ? scale : 'Other (Manual Entry)');
      setCustomGovtScale(GOVT_SCALE_OPTIONS.includes(scale as any) ? '' : scale);
      const cadre = String(draft.govtCategory || '');
      setGovtCadrePreset(GOVT_CADRE_OPTIONS.includes(cadre as any) ? cadre : 'Other (Manual Entry)');
      setCustomGovtCadre(GOVT_CADRE_OPTIONS.includes(cadre as any) ? '' : cadre);
    }
    if (draft.isNewspaperAd) {
      const paper = String(draft.newspaperName || '');
      setNewspaperPreset(NEWSPAPER_OPTIONS.includes(paper as any) ? paper : 'Other (Manual Entry)');
      setCustomNewspaper(NEWSPAPER_OPTIONS.includes(paper as any) ? '' : paper);
      setClippingImageUrl(String(draft.clippingImageUrl || ''));
      setNewspaperDate(String(draft.newspaperDate || ''));
    }
  };

  const handleJobSubmitInitiate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !description) {
      alert('Please fill out Job Title and Description.');
      return;
    }

    const isGovt = jobCategory === 'Government Sector';
    const isNews = jobCategory === 'Newspaper Classified';

    const resolvedGovtDept = govtDeptPreset === 'Other (Manual Entry)' ? (customGovtDept || 'Government Department') : govtDeptPreset;
    const resolvedGovtScale = govtScalePreset === 'Other (Manual Entry)' ? (customGovtScale || 'BPS Scale') : govtScalePreset;
    const resolvedGovtCadre = govtCadrePreset === 'Other (Manual Entry)' ? (customGovtCadre || 'Public Sector') : govtCadrePreset;
    const resolvedNewspaper = newspaperPreset === 'Other (Manual Entry)' ? (customNewspaper || 'Newspaper Classified') : newspaperPreset;

    const lockedSnapshot = (lockedJobPurchase as any)?.jobPurchaseSnapshot;
    const effectivePriorityTier = (lockedSnapshot?.priorityTier || priorityTier) as
      | 'standard'
      | 'urgent'
      | 'featured'
      | 'featured_top'
      | 'future_job'
      | 'vip_bundle';

    const isPinnedTop = effectivePriorityTier === 'featured_top' || effectivePriorityTier === 'vip_bundle';
    const isUrgent = effectivePriorityTier === 'urgent' || effectivePriorityTier === 'vip_bundle';
    const isFeatured = effectivePriorityTier === 'featured' || effectivePriorityTier === 'featured_top' || effectivePriorityTier === 'vip_bundle';
    const isFuture = effectivePriorityTier === 'future_job' || effectivePriorityTier === 'vip_bundle';

    if (!lockedJobPurchase) {
      if (isCalculatingFee) {
        alert('Fee calculation is in progress. Please wait a moment...');
        return;
      }

      if (calculationError || calculatedPostingFee === null) {
        alert(calculationError || 'Pricing calculation is unavailable. Please check your connection or try selecting options again.');
        return;
      }
    }

    const totalCalculatedFee = lockedJobPurchase ? 0 : Number(calculatedPostingFee || 0);

    const newJob: Job = {
      id: 'job-user-' + Date.now(),
      title,
      company: company || currentUser.name,
      jobType,
      region,
      province: region === 'Pakistan' ? province : undefined,
      city: region === 'Pakistan' ? city : undefined,
      district: region === 'Pakistan' ? district : undefined,
      salary,
      currency: currency || (region === 'Pakistan' ? 'PKR' : 'USD'),
      experienceLevel: experienceLevel || 'Mid',
      department,
      tags: tagsInput.split(',').map((t) => t.trim()).filter(Boolean),
      description,
      requirements: requirementsInput.split('\n').filter(Boolean),
      benefits: selectedBenefits.length > 0 ? selectedBenefits : ['Health Insurance', 'Remote Flexibility'],
      postedAt: 'Just now',
      applicationsCount: 0,
      status: 'Pending',
      submittedByUserId: currentUser.id,

      // Priority & Placement Options
      priorityTier: effectivePriorityTier,
      isPinnedTop,
      urgent: isUrgent,
      featured: isFeatured,
      isFutureJob: isFuture,
      vipBundle: effectivePriorityTier === 'vip_bundle',
      futureIntakeDate: isFuture ? futureIntakeDate : undefined,

      // Government Sector Attributes
      isGovtJob: isGovt,
      govtDepartment: isGovt ? resolvedGovtDept : undefined,
      govtScale: isGovt ? resolvedGovtScale : undefined,
      govtCategory: isGovt ? (resolvedGovtCadre as any) : undefined,

      // Newspaper Classified Ad Attributes
      isNewspaperAd: isNews,
      newspaperName: isNews ? resolvedNewspaper : undefined,
      clippingImageUrl: isNews ? (clippingImageUrl || 'https://images.unsplash.com/photo-1585829365295-ab7cd400c167?w=800&auto=format&fit=crop&q=60') : undefined,
      newspaperDate: isNews ? newspaperDate : undefined,

      // External Details
      applicationUrl: externalApplyUrl || undefined,
      contactEmailOrPhone: contactEmailOrPhone || undefined,
      deadlineDate: applicationDeadline || undefined,

      ...(lockedJobPurchase
        ? {
            walletTxId: String(lockedJobPurchase.id),
            paymentTransactionId: String(lockedJobPurchase.id),
            idempotencyKey: `job-escrow-${lockedJobPurchase.id}`
          }
        : {})
    };

    if (lockedJobPurchase) {
      if (isSubmittingEscrowJob) return;
      setIsSubmittingEscrowJob(true);
      try {
        const res = await onSubmitJobForApproval(newJob);
        if (res && typeof res === 'object' && res.success === false) {
          alert(res.message || 'Could not submit job with reserved escrow.');
          return;
        }
        alert(
          `Job "${newJob.title}" submitted using your reserved escrow! Status: Pending Verification. The administrator will review and publish your listing.`
        );
        setLockedJobPurchase(null);
        resetJobForm();
      } catch (err: any) {
        alert(err?.message || 'Could not submit job with reserved escrow.');
      } finally {
        setIsSubmittingEscrowJob(false);
      }
      return;
    }

    if (totalCalculatedFee > 0) {
      // Match the ad-campaign checkout: use the wallet directly when the
      // available balance covers the full server-priced fee. Only show the
      // manual deposit/proof form when the wallet is short.
      const availableWalletBalance = Math.max(0, Number(currentUser.walletBalance) || 0);
      if (availableWalletBalance >= totalCalculatedFee) {
        if (isSubmittingFeePayment) return;
        setIsSubmittingFeePayment(true);
        setFeePaymentError(null);
        try {
          const walletPaymentData: FeePaymentData = {
            amount: totalCalculatedFee,
            paymentMethod: 'Wallet Balance',
            senderName: currentUser.name
          };
          const walletResult = await onSubmitJobForApproval(newJob, walletPaymentData);
          if (walletResult && typeof walletResult === 'object' && walletResult.success === false) {
            alert(walletResult.message || 'Wallet payment could not be completed. No job submission was confirmed.');
            return;
          }
          alert(
            `Job "${newJob.title}" submitted using your wallet. PKR ${totalCalculatedFee.toLocaleString()} has been reserved for admin review. Your job remains Pending until approval.`
          );
          resetJobForm();
          resetJobFeeProofForm();
        } catch (walletError: any) {
          alert(walletError?.message || 'Wallet payment could not be completed. Please retry after checking your wallet transactions.');
        } finally {
          setIsSubmittingFeePayment(false);
        }
        return;
      }

      // Insufficient wallet balance: top up the wallet using only the
      // administrator's enabled fixed deposit amounts. The job fee itself is
      // not used as a custom deposit amount; the user resubmits after approval.
      setPendingJobData(newJob);
      setShowJobWalletDepositModal(true);
    } else {
      // Free posting
      await onSubmitJobForApproval(newJob);
      alert('Job submitted successfully! Status: Pending Approval. The admin will verify and publish your job listing.');
      resetJobForm();
    }
  };

  const resetJobFeeProofForm = () => {
    setJobFeeTid('');
    setJobFeeSenderName('');
    setJobFeeSenderPhone('');
    setJobFeeBankInfo('');
    setJobFeeScreenshotUrl('');
    setJobFeeNote('');
    setCustomFieldAnswers({});
    setIsSubmittingFeePayment(false);
    setFeePaymentError(null);
  };

  const handleJobFeeScreenshotChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const allowedExts = ['jpg', 'jpeg', 'png', 'webp'];

    if (!allowedTypes.includes(file.type.toLowerCase()) || !allowedExts.includes(ext)) {
      setFeePaymentError('Only image files (JPEG, PNG, WebP) are permitted for receipt screenshots.');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setFeePaymentError(`Receipt screenshot size exceeds 5MB limit (${(file.size / (1024 * 1024)).toFixed(2)} MB).`);
      return;
    }

    readAndCompressReceiptImage(file, 5 * 1024 * 1024)
      .then((dataUrl) => {
        setJobFeeScreenshotUrl(dataUrl);
        setFeePaymentError(null);
      })
      .catch(() => {
        setFeePaymentError('Failed to read image file. Please select a valid receipt screenshot.');
      });
  };

  const handleConfirmFeePayment = async () => {
    if (!pendingJobData || isSubmittingFeePayment) return;

    if (isCalculatingFee) {
      alert('Fee calculation is in progress. Please wait a moment...');
      return;
    }

    if (calculationError || calculatedPostingFee === null) {
      alert(calculationError || 'Pricing calculation is unavailable. Please check your connection or try selecting options again.');
      return;
    }

    const feeToPay = calculatedPostingFee;

    // Prefer the authenticated user's existing wallet balance for paid job checkout.
    // The server re-prices the job and performs the authoritative balance/escrow checks.
    const availableWalletBalance = Math.max(0, Number(currentUser.walletBalance) || 0);
    if (feeToPay > 0 && availableWalletBalance >= feeToPay) {
      setIsSubmittingFeePayment(true);
      setFeePaymentError(null);
      try {
        const walletPaymentData: FeePaymentData = {
          amount: feeToPay,
          paymentMethod: 'Wallet Balance',
          senderName: currentUser.name
        };
        const walletResult = await onSubmitJobForApproval(pendingJobData, walletPaymentData);
        if (walletResult && typeof walletResult === 'object' && walletResult.success === false) {
          setFeePaymentError(walletResult.message || 'Wallet payment could not be completed. No job submission was confirmed.');
          if (walletResult.job) setPendingJobData(walletResult.job);
          return;
        }
        alert(
          `Job "${pendingJobData.title}" submitted using your wallet. PKR ${feeToPay.toLocaleString()} has been reserved for admin review. Your job remains Pending until approval.`
        );
        setShowFeeInvoiceModal(false);
        setPendingJobData(null);
        resetJobForm();
        resetJobFeeProofForm();
      } catch (walletError: any) {
        setFeePaymentError(walletError?.message || 'Wallet payment could not be completed. Please retry after checking your wallet transactions.');
      } finally {
        setIsSubmittingFeePayment(false);
      }
      return;
    }

    if (feeToPay > 0) {
      if (!publicPaymentSettings || !publicPaymentSettings.isConfigured || enabledPaymentMethods.length === 0) {
        setFeePaymentError('Payment receiving details are currently unconfigured by administration. Manual payment submission is disabled.');
        return;
      }

      if (!activePaymentMethodConfig) {
        setFeePaymentError(`Payment method "${paymentMethod}" is not configured or enabled.`);
        return;
      }

      const reqTid = activePaymentMethodConfig.transactionIdRequired;
      const reqScreenshot = activePaymentMethodConfig.screenshotRequired;
      const reqSenderName = activePaymentMethodConfig.senderNameRequired;
      const reqSenderPhone = activePaymentMethodConfig.senderPhoneRequired;
      const reqNote = activePaymentMethodConfig.proofNoteRequired;

      if (reqTid && !jobFeeTid.trim()) {
        setFeePaymentError(`Please enter the ${activePaymentMethodConfig.transactionIdLabel || 'Transaction ID (TID)'}.`);
        return;
      }

      if (reqScreenshot && !jobFeeScreenshotUrl) {
        setFeePaymentError(`Please upload a ${activePaymentMethodConfig.screenshotLabel || 'Payment Receipt Screenshot'}.`);
        return;
      }

      if (!jobFeeTid.trim() && !jobFeeScreenshotUrl) {
        setFeePaymentError('Please enter a Transaction ID (TID) or upload a payment receipt screenshot as proof.');
        return;
      }

      if (reqSenderName && !jobFeeSenderName.trim()) {
        setFeePaymentError(`Please enter the ${activePaymentMethodConfig.senderNameLabel || 'Sender Full Name'}.`);
        return;
      }

      if (reqSenderPhone && !jobFeeSenderPhone.trim()) {
        setFeePaymentError(`Please enter the ${activePaymentMethodConfig.senderPhoneLabel || 'Sender Mobile / Account Number'}.`);
        return;
      }

      if (reqNote && !jobFeeNote.trim()) {
        setFeePaymentError(`Please enter the ${activePaymentMethodConfig.proofNoteLabel || 'Deposit Note'}.`);
        return;
      }

      // Validate Custom Proof Fields configured by administration
      if (Array.isArray(activePaymentMethodConfig.customFields) && activePaymentMethodConfig.customFields.length > 0) {
        const sortedFields = [...activePaymentMethodConfig.customFields].sort(
          (a, b) => (a.order ?? 0) - (b.order ?? 0)
        );

        for (const cf of sortedFields) {
          const rawVal = customFieldAnswers[cf.id];
          const trimmedVal = typeof rawVal === 'string' ? rawVal.trim() : String(rawVal || '').trim();

          if (cf.required && !trimmedVal) {
            setFeePaymentError(`Please enter the required field "${cf.label}".`);
            return;
          }

          if (trimmedVal) {
            if (trimmedVal.length > 500) {
              setFeePaymentError(`Field "${cf.label}" exceeds maximum allowed length of 500 characters.`);
              return;
            }

            if (cf.type === 'number') {
              const numericClean = trimmedVal.replace(/[\s,]+/g, '');
              if (!/^-?\d+(\.\d+)?$/.test(numericClean)) {
                setFeePaymentError(`Field "${cf.label}" must be a valid number.`);
                return;
              }
            }
          }
        }
      }
    }

    setIsSubmittingFeePayment(true);
    setFeePaymentError(null);

    // Build structured customFieldValues and serialize into proofNote with Admin-compatible format
    const collectedCustomValues: Record<string, string> = {};
    const customLines: string[] = [];

    if (activePaymentMethodConfig && Array.isArray(activePaymentMethodConfig.customFields)) {
      const sortedFields = [...activePaymentMethodConfig.customFields].sort(
        (a, b) => (a.order ?? 0) - (b.order ?? 0)
      );

      for (const cf of sortedFields) {
        const rawVal = customFieldAnswers[cf.id];
        const trimmedVal = typeof rawVal === 'string' ? rawVal.trim() : String(rawVal || '').trim();
        if (trimmedVal) {
          collectedCustomValues[cf.id] = trimmedVal;
          const safeLabel = cf.label.replace(/[\r\n:]+/g, ' ').trim();
          const safeVal = trimmedVal.replace(/[\r\n]+/g, ' ').trim();
          if (safeLabel && safeVal) {
            customLines.push(`${safeLabel}: ${safeVal}`);
          }
        }
      }
    }

    // Sanitize user note so it cannot contain the reserved separator token
    const sanitizedUserNote = jobFeeNote
      .trim()
      .replace(/--+[\s\t]*Custom Proof Details[\s\t]*--+/gi, '[Custom Proof Details]');

    let finalProofNote = sanitizedUserNote;
    if (customLines.length > 0) {
      const header = finalProofNote ? `User Note: ${finalProofNote}` : 'User Note:';
      finalProofNote = `${header}\n\n--- Custom Proof Details ---\n${customLines.join('\n')}`;
    }

    const feePaymentData: FeePaymentData = {
      amount: feeToPay,
      paymentMethod: activePaymentMethodConfig?.id || activePaymentMethodConfig?.name || paymentMethod,
      transactionId: jobFeeTid.trim() || undefined,
      senderName: jobFeeSenderName.trim() || currentUser.name,
      senderPhoneOrAccount: jobFeeSenderPhone.trim() || undefined,
      depositBankOrWalletName: jobFeeBankInfo.trim() || undefined,
      proofScreenshotUrl: jobFeeScreenshotUrl || undefined,
      proofNote: finalProofNote || undefined,
      customFieldValues: Object.keys(collectedCustomValues).length > 0 ? collectedCustomValues : undefined
    };

    try {
      const res = await onSubmitJobForApproval(pendingJobData, feePaymentData);

      if (res && typeof res === 'object' && res.success === false) {
        setFeePaymentError(res.message || 'Payment proof submission could not be completed. Please check details and try again.');
        if (res.job) {
          // Store backend-created pending job so retries reuse the existing job ID
          setPendingJobData(res.job);
        }
        setIsSubmittingFeePayment(false);
        return;
      }

      alert(
        feeToPay === 0
          ? `Job "${pendingJobData.title}" submitted successfully! Status: Pending Verification.`
          : `Payment proof of PKR ${feeToPay.toLocaleString()} via ${activePaymentMethodConfig?.name || feePaymentData.paymentMethod} submitted! Transaction status: Pending Verification. Job "${pendingJobData.title}" submitted to Admin queue for verification.`
      );

      setShowFeeInvoiceModal(false);
      setPendingJobData(null);
      resetJobForm();
      resetJobFeeProofForm();
    } catch (err: any) {
      setFeePaymentError(err?.message || 'Error submitting payment proof.');
    } finally {
      setIsSubmittingFeePayment(false);
    }
  };

  const resetJobForm = () => {
    setTitle('');
    setDescription('');
    setRequirementsInput('');
    setActiveTab('my-jobs');
  };

  const handleProNavigate = (params: {
    id: string;
    tab?: any;
    subView?: any;
    subTab?: any;
    accountSubTab?: 'profile' | 'security';
    isGlobal?: boolean;
    globalTab?: any;
  }) => {
    setActiveNavId(params.id);
    const selectedRoute = USER_DASHBOARD_ROUTES[params.id];
    if (selectedRoute && !selectedRoute.globalTab && !selectedRoute.action) {
      const nextPath = getUserDashboardPath(params.id);
      if (window.location.pathname !== nextPath) window.history.pushState({}, '', nextPath);
    }

    if (params.isGlobal && params.globalTab && onNavigateGlobalTab) {
      onNavigateGlobalTab(
        params.globalTab,
        params.globalTab === 'jobs' ? { scrollToId: 'jobs-section' } : undefined
      );
      return;
    }

    if (params.tab) setActiveTab(params.tab);
    if (params.subView) setOverviewSubView(params.subView);
    if (params.accountSubTab) setAccountSubTab(params.accountSubTab);
    if (params.subTab) {
      if (params.tab === 'applications') setAppSubTab(params.subTab);
      if (params.tab === 'campaigns') setCampaignSubTab(params.subTab);
    }
    if (params.id === 'emp-verification') {
      window.requestAnimationFrame(() => {
        document.getElementById('employer-kyc-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  };

  const changeOverviewSubView = (subView: 'metrics' | 'recommendations' | 'history') => {
    setOverviewSubView(subView);
    if (navigationMode !== 'classic') {
      setActiveNavId(
        subView === 'metrics' ? 'dash-overview' :
        subView === 'recommendations' ? 'jobs-recommended' : 'mem-history'
      );
    }
  };

  const handleLogout = () => {
    // Explicitly do not reset user-scoped preferences here to ensure they persist 
    // for the same account upon next login, as required by the safety check.
    onLogout();
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newMessageText.trim();
    if (!text) return;
    const ok = await onSendMessageToAdmin(text);
    if (ok !== false) {
      setNewMessageText('');
    }
  };

  // Filter messages for current user
  const myMessages = chatMessages.filter((m) => m.userId === currentUser.id);

  // Recommended Jobs Calculation Engine
  const recommendedJobs = useMemo(() => {
    if (!allJobs || allJobs.length === 0) return [];
    
    // Gather user affinity keywords
    const keywords: string[] = [];
    if (currentUser.skills) {
      keywords.push(...currentUser.skills.map((s) => s.toLowerCase()));
    }
    if (currentUser.name) {
      keywords.push(...currentUser.name.toLowerCase().split(' '));
    }
    if (currentUser.bio) {
      keywords.push(...currentUser.bio.toLowerCase().split(/[\s,]+/));
    }
    // From applied jobs
    userApplications.forEach((app) => {
      if (app.jobTitle) keywords.push(...app.jobTitle.toLowerCase().split(/[\s,]+/));
    });
    // From saved jobs
    if (savedJobIds && savedJobIds.length > 0) {
      const saved = allJobs.filter((j) => savedJobIds.includes(j.id));
      saved.forEach((j) => {
        keywords.push(...(j.title || '').toLowerCase().split(/[\s,]+/));
        (j.tags || []).forEach((t) => keywords.push((t || '').toLowerCase()));
      });
    }

    const stopWords = new Set(['and', 'for', 'the', 'with', 'from', 'into', 'that', 'this', 'jobs', 'remote', 'hybrid', 'lead', 'senior', 'junior']);
    const uniqueKeywords = Array.from(new Set(keywords.filter((k) => k.length > 2 && !stopWords.has(k))));

    return allJobs
      .filter((j) => j.status === 'Approved' || !j.status)
      .map((job) => {
        let matchScore = 60; // base fit
        const matchedReasons: string[] = [];

        const jobText = `${job.title || ''} ${job.description || ''} ${(job.tags || []).join(' ')} ${job.department || ''} ${job.city || ''} ${job.region || ''}`.toLowerCase();
        
        let keywordHits = 0;
        uniqueKeywords.forEach((kw) => {
          if (jobText.includes(kw)) {
            keywordHits++;
          }
        });

        if (keywordHits > 0) {
          matchScore += Math.min(35, keywordHits * 12);
          matchedReasons.push(`Matches ${keywordHits} saved skills & target keywords`);
        }

        if (job.jobType === 'Remote' || job.jobType === 'Hybrid') {
          matchScore += 4;
          matchedReasons.push('High-flexibility Remote/Hybrid role');
        }

        if (job.featured || job.urgent) {
          matchScore += 3;
        }

        const fitPercent = Math.min(99, Math.max(65, matchScore));

        return {
          job,
          fitPercent,
          reasons: matchedReasons.length > 0 ? matchedReasons : ['Matches trending hybrid opportunities in your region']
        };
      })
      .sort((a, b) => b.fitPercent - a.fitPercent)
      .slice(0, 6);
  }, [allJobs, currentUser, userApplications, savedJobIds]);

  // Derived Billing Dates & Times
  const planDisplayName = currentUser.plan || 'Not recorded';
  const activationTimeStr = currentUser.activationDate || 'Not recorded';
  const expiryTimeStr = currentUser.expiryDate || 'Not set';
  const renewalCount =
    typeof currentUser.renewalCount === 'number' && Number.isFinite(currentUser.renewalCount)
      ? currentUser.renewalCount
      : null;
  const transactionSource = paymentTransactions.length > 0
    ? paymentTransactions
    : (Array.isArray(currentUser.transactions) ? currentUser.transactions : []);
  const userTransactions: PaymentTransaction[] = transactionSource
    .filter((tx: any) => !tx?.userId || String(tx.userId) === String(currentUser.id))
    .map((tx: any) => paymentTransactionOverrides[String(tx.id)] || tx);

  const readyCampaignPurchases = useMemo(
    () =>
      userTransactions.filter((tx: any) =>
        tx &&
        tx.type === 'Wallet Deposit' &&
        tx.status === 'Success' &&
        tx.campaignPurchaseStatus === 'READY_FOR_CAMPAIGN' &&
        tx.escrowStatus === 'HELD' &&
        tx.campaignPurchaseSnapshot &&
        !tx.adIdRef
      ),
    [userTransactions]
  );

  const campaignPurchasesNeedingTopUp = useMemo(
    () =>
      userTransactions.filter((tx: any) =>
        tx &&
        tx.type === 'Wallet Deposit' &&
        tx.status === 'Success' &&
        tx.campaignPurchaseStatus === 'NEEDS_TOP_UP' &&
        tx.requestedCampaignPurchase &&
        !tx.adIdRef
      ),
    [userTransactions]
  );

  const pendingEscrowAds = useMemo(
    () =>
      userAds.filter((ad: any) =>
        ad &&
        (ad.escrowStatus === 'HELD' || ad.paymentStatus === 'Escrow') &&
        (ad.status === 'pending_approval' || ad.approvalStatus === 'Pending')
      ),
    [userAds]
  );

  const readyJobPurchases = useMemo(
    () =>
      userTransactions.filter((tx: any) =>
        tx &&
        tx.type === 'Wallet Deposit' &&
        tx.status === 'Success' &&
        tx.jobPurchaseStatus === 'READY_FOR_JOB' &&
        tx.escrowStatus === 'HELD' &&
        tx.jobPurchaseSnapshot &&
        !tx.jobIdRef
      ),
    [userTransactions]
  );

  const jobPurchasesNeedingTopUp = useMemo(
    () =>
      userTransactions.filter((tx: any) =>
        tx &&
        tx.type === 'Wallet Deposit' &&
        tx.status === 'Success' &&
        tx.jobPurchaseStatus === 'NEEDS_TOP_UP' &&
        tx.requestedJobPurchase &&
        !tx.jobIdRef
      ),
    [userTransactions]
  );

  const pendingEscrowJobs = useMemo(
    () =>
      displayUserJobs.filter((job: any) =>
        job &&
        (job.escrowStatus === 'HELD' || job.paymentStatus === 'Escrow') &&
        (job.status === 'Pending' || job.moderationStatus === 'Pending' || (job as any).approvalStatus === 'Pending')
      ),
    [displayUserJobs]
  );

  const readyCampaignEscrowTotal = readyCampaignPurchases.reduce(
    (sum: number, tx: any) => sum + Math.max(0, Number(tx.escrowAmount || tx.campaignPurchaseSnapshot?.totalCostPkr || 0)),
    0
  );
  const readyJobEscrowTotal = readyJobPurchases.reduce(
    (sum: number, tx: any) => sum + Math.max(0, Number(tx.escrowAmount || tx.jobPurchaseSnapshot?.totalCostPkr || 0)),
    0
  );
  const pendingAdsEscrowTotal = pendingEscrowAds.reduce(
    (sum: number, ad: any) => sum + Math.max(0, Number(ad.escrowAmount || ad.campaignCostPkr || ad.cost || 0)),
    0
  );
  const pendingJobsEscrowTotal = pendingEscrowJobs.reduce(
    (sum: number, job: any) => sum + Math.max(0, Number(job.escrowAmount || job.postingFee || job.fee || 0)),
    0
  );
  // The account's wallet escrow balance is the authoritative held-funds ledger.
  // Transaction/ad/job snapshots can describe the same reservation, so summing them
  // alongside the wallet balance can double-count a single held amount.
  const displayedEscrowHeld = Math.max(0, Number(currentUser.walletEscrowBalance || 0));

  // Subscription Plan Expiry & Days Remaining
  const isPlanExpired = useMemo(() => {
    if (currentUser.membershipStatus === 'Expired') return true;
    if (!currentUser.expiryDate) return false;
    const expiryTime = new Date(currentUser.expiryDate).getTime();
    return !isNaN(expiryTime) && expiryTime < Date.now();
  }, [currentUser.membershipStatus, currentUser.expiryDate]);

  const daysRemaining = useMemo(() => {
    if (!currentUser.expiryDate) return null;
    const expiryTime = new Date(currentUser.expiryDate).getTime();
    if (isNaN(expiryTime)) return null;
    return Math.ceil((expiryTime - Date.now()) / (1000 * 60 * 60 * 24));
  }, [currentUser.expiryDate]);

  const membershipStatusLabel = useMemo(() => {
    const status = String(currentUser.membershipStatus || '').trim().toLowerCase();
    if (status === 'revoked') return 'Revoked';
    if (status === 'unpaid') return 'Payment required';
    if (status === 'expired' || isPlanExpired || (daysRemaining !== null && daysRemaining <= 0)) return 'Expired';
    if (status === 'active') return daysRemaining === null ? 'Expiry not recorded' : 'Active & Verified';
    if (status === 'suspended' || status === 'cancelled' || status === 'inactive') {
      return status.charAt(0).toUpperCase() + status.slice(1);
    }
    return 'Status unavailable';
  }, [currentUser.membershipStatus, isPlanExpired, daysRemaining]);

  const membershipStatusClass =
    membershipStatusLabel === 'Active & Verified'
      ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
      : ['Expired', 'Revoked', 'Suspended', 'Cancelled'].includes(membershipStatusLabel)
        ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
        : membershipStatusLabel === 'Payment required'
          ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
          : 'bg-slate-800 text-slate-300 border-slate-700';

  return (
    <div className={`min-h-screen bg-slate-950 transition-all duration-300 ${navigationMode !== 'classic' ? 'lg:pl-64 pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0' : 'pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0'}`}>
      <UserDashboardNavigation
        quickActionsOnly={navigationMode === 'classic'}
        variant={navigationMode === 'new' ? 'new' : navigationMode === 'classic-new' ? 'classic-new' : 'professional'}
        quickActions={dashboardNavConfig.quickActions || []}
        userIdentity={currentUser.username || currentUser.email || currentUser.id || ''}
        activeTab={activeTab}
        overviewSubView={overviewSubView}
        appSubTab={appSubTab}
        campaignSubTab={campaignSubTab}
        accountSubTab={accountSubTab}
        activeNavId={activeNavId}
        userRole={currentUser.role}
        counts={{
          applications: userApplications.length,
          recommendedJobs: recommendedJobs.length,
          savedJobs: savedJobsList.length || savedJobIds.length,
          jobAlerts: jobAlerts.length,
          documents: userDocuments.length,
          jobListings: displayUserJobs.length,
          campaigns: userAds.length,
          paymentTransactions: userTransactions.length,
          unreadNotifications: unreadNotifCount
        }}
        onOpenNotifications={() => setShowNotificationDrawer(true)}
        onOpenDeposit={() => {
          setActiveTab('wallet');
          setActiveNavId('mem-wallet');
          setStandaloneDepositPlan(null);
          setStandaloneDepositAmount(2500);
          setOpenStandaloneDepositModal(true);
        }}
        onOpenSubscription={onOpenSubscriptionModal}
        onNavigate={handleProNavigate}
        onLogout={handleLogout}
        isOpen={isProMenuOpen}
        onClose={() => { setIsProMenuOpen(false); onDashboardMenuClose?.(); }}
      />

      <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8 py-2.5 sm:py-5 space-y-2.5 sm:space-y-4">
        
        {/* Compact Profile Header */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl px-3 py-2 sm:px-5 sm:py-3 text-white shadow-lg flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0 flex-1">
            {navigationMode === 'professional' && (
              <button 
                type="button"
                onClick={() => { if (onDashboardMenuOpen) onDashboardMenuOpen(); else setIsProMenuOpen(true); }}
                aria-label="Open Navigation Menu"
                className="lg:hidden p-2 bg-slate-800 border border-slate-700 rounded-lg text-emerald-400 hover:text-white shrink-0"
              >
                <Menu className="w-4 h-4" />
              </button>
            )}
            <div className="w-8 h-8 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-tr from-emerald-500 via-teal-400 to-indigo-600 p-0.5 flex items-center justify-center shrink-0">
              <div className="relative w-full h-full bg-slate-950 rounded-[9px] flex items-center justify-center overflow-hidden font-black text-sm sm:text-lg text-emerald-400">
                <span>{(currentUser.name || '?').charAt(0).toUpperCase()}</span>
                {safeProfileAvatarUrl && (
                  <img
                    src={safeProfileAvatarUrl}
                    alt="Profile"
                    referrerPolicy="no-referrer"
                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                )}
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-xs sm:text-base font-black text-white truncate">
                <span className="truncate">{currentUser.name}</span>
                <span className="hidden md:inline text-[11px] font-medium text-slate-400 truncate">
                  · {planDisplayName}
                </span>
              </div>
              <p className="text-[10px] sm:text-xs text-slate-400 truncate font-mono">
                {currentUser.username || currentUser.email.split('@')[0]} · {currentUser.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* ADMIN-CONTROLLED MENU MODE SWITCHER */}
            {showMenuModeSwitcher && (
              <div className="bg-slate-950 border border-slate-800 p-0.5 rounded-lg flex flex-wrap items-center shrink-0" role="group" aria-label="Choose dashboard menu">
                {enabledMenuModes.map((mode) => (
                  <button key={mode} type="button" aria-pressed={navigationMode === mode}
                    onClick={() => { setNavigationMode(mode); if (mode === 'classic') setActiveNavId(null); }}
                    className={`px-2 py-1 rounded-md text-[9px] font-black transition-all whitespace-nowrap cursor-pointer ${navigationMode === mode ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'}`}>
                    {mode === 'classic' ? 'Classic' : mode === 'professional' ? 'Professional' : mode === 'new' ? 'New Menu' : 'Classic New'}
                  </button>
                ))}
              </div>
            )}

            {navigationMode === 'classic' && (
              <button
                type="button"
                onClick={handleLogout}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs border border-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Log Out
              </button>
            )}
          </div>
        </div>

        {/* STICKY TOP WALLET, QUICK ACTIONS & CLASSIC NAVIGATION BAR */}
        <div className="sticky top-0 z-30 bg-slate-950/95 backdrop-blur-md border-b border-slate-800/90 -mx-2.5 sm:mx-0 px-2.5 sm:px-0 py-1.5 sm:py-2 space-y-1.5">
          {/* Compact Wallet + Primary Quick Actions Strip */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex items-center gap-1.5 text-emerald-400 tabular-nums shrink-0">
                <Wallet className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[11px] sm:text-xs font-black font-mono">
                  PKR {(currentUser.walletBalance ?? 0).toLocaleString()}
                </span>
                <span className="text-[10px] font-semibold text-amber-300 font-mono hidden xs:inline sm:inline">
                  · Held {displayedEscrowHeld.toLocaleString()}
                </span>
              </div>

              <span className="hidden md:inline-block text-[11px] font-semibold text-slate-400 truncate">
                · {membershipStatusLabel === 'Active & Verified' && daysRemaining !== null ? `${daysRemaining}d Left` : membershipStatusLabel}
              </span>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto scrollbar-none shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActiveNavId('emp-post');
                  setActiveTab('post-job');
                }}
                className="px-2 sm:px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-[10px] sm:text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3 h-3" />
                <span>Post Job</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveNavId('wallet-deposit');
                  setActiveTab('wallet');
                  setStandaloneDepositPlan(null);
                  setStandaloneDepositAmount(2500);
                  setOpenStandaloneDepositModal(true);
                }}
                className="px-2 sm:px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[10px] sm:text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3 h-3 stroke-[2.5]" />
                <span>Deposit</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveNavId('ads-create');
                  setActiveTab('campaigns');
                  setCampaignSubTab('create');
                }}
                className="px-2 sm:px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[10px] sm:text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3 h-3" />
                <span>Ad Campaign</span>
              </button>
              <button
                type="button"
                onClick={onOpenSubscriptionModal}
                className="hidden sm:flex px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 font-bold text-xs items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Crown className="w-3 h-3" />
                <span>Packages</span>
              </button>
            </div>
          </div>

          {/* Permanently Visible Classic Grid (3 Columns on Mobile, Single Compact Row on Desktop) */}
          {navigationMode === 'classic' && (
            <nav aria-label="User Classic Navigation" className="grid grid-cols-3 sm:grid-cols-5 md:flex md:flex-wrap gap-1 sm:gap-1.5">
              {[
                { id: 'overview', label: 'Dashboard', icon: LayoutDashboard, isAction: false },
                { id: 'applications', label: 'Job Center', icon: FileText, isAction: false },
                { id: 'post-job', label: 'Post Job', icon: Plus, isAction: false },
                { id: 'my-jobs', label: 'My Listings', icon: Briefcase, isAction: false },
                { id: 'wallet', label: 'Wallet', icon: Wallet, isAction: false },
                { id: 'campaigns', label: 'Ads', icon: Megaphone, isAction: false },
                { id: 'profile', label: 'Profile', icon: User, isAction: false },
                { id: 'chat', label: 'Inbox', icon: MessageSquare, isAction: false },
                { id: 'explore-jobs', label: 'Explore', icon: Search, isAction: true }
              ].map((t) => {
                const Icon = t.icon;
                const isSelected = !t.isAction && activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-label={t.isAction ? 'Explore Live Jobs' : `Switch to ${t.label} tab`}
                    onClick={() => {
                      if (t.isAction) {
                        if (onNavigateGlobalTab) {
                          onNavigateGlobalTab('jobs', { scrollToId: 'jobs-section' });
                        } else {
                          onOpenSubscriptionModal();
                        }
                        return;
                      }
                      setActiveTab(t.id as any);
                    }}
                    className={`flex flex-col md:flex-row items-center justify-center gap-0.5 md:gap-1.5 px-1.5 sm:px-3 py-1.5 rounded-lg text-[10px] sm:text-xs font-bold transition-colors text-center cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-emerald-500 text-slate-950 font-black shadow-sm'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate max-w-full">{t.label}</span>
                  </button>
                );
              })}
            </nav>
          )}
        </div>

      {/* TAB 1: OVERVIEW, RECOMMENDED JOBS & PAYMENT HISTORY */}
      {activeTab === 'overview' && (
        <div className="space-y-3 sm:space-y-5">

          {/* COMPACT SUBSCRIPTION & PLAN HERO CARD (Only shown on Dashboard Overview / Plan & Summary) */}
          {overviewSubView === 'metrics' && (() => {
            const desktopStyle = dashboardNavConfig?.overviewStyle || 'saas_clean';
            const mobileStyle = dashboardNavConfig?.mobileOverviewStyle || 'mobile_app_profile';

            // Reusable Promotional Ad / Campaign Banner Slot
            const renderPromoAdSlot = () => (
              <div className="relative overflow-hidden rounded-xl sm:rounded-2xl bg-gradient-to-r from-emerald-900/60 via-slate-900 to-indigo-950/60 border border-emerald-500/30 p-3.5 sm:p-4 text-white shadow-lg">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center space-x-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                      <Megaphone className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          Promotional Banner &amp; Ads
                        </span>
                        <span className="text-[11px] text-slate-400">Live Campaign Hub</span>
                      </div>
                      <div className="text-xs sm:text-sm font-black text-white truncate mt-0.5">
                        Promote Your Job Openings, Top Banner Ads &amp; Commercial Announcements Across Pakistan
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => { setActiveTab('campaigns'); setActiveNavId('ads-create'); }}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 shadow-md cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Launch Campaign</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setActiveTab('campaigns'); setActiveNavId('ads-list'); }}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer whitespace-nowrap"
                    >
                      My Ads ({userAds.length})
                    </button>
                  </div>
                </div>
              </div>
            );

            // Reusable Escrow / Holding Notice & Prominent Protection Banner
            const renderEscrowNotice = () => {
              const totalReadyCount = readyCampaignPurchases.length + readyJobPurchases.length;
              const totalTopUpCount = campaignPurchasesNeedingTopUp.length + jobPurchasesNeedingTopUp.length;
              const totalUnderReviewCount = pendingEscrowAds.length + pendingEscrowJobs.length;
              const hasEscrowNotice = totalReadyCount > 0 || totalTopUpCount > 0 || totalUnderReviewCount > 0 || displayedEscrowHeld > 0;
              if (!hasEscrowNotice) return null;

              return (
                <div className="rounded-2xl border-2 border-emerald-500/40 bg-gradient-to-br from-slate-900 via-slate-900/95 to-emerald-950/25 p-3.5 sm:p-4 text-white shadow-xl shadow-emerald-500/5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-800/80 pb-2.5">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
                        <ShieldCheck className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-xs sm:text-sm font-black text-white">
                            Escrow Protection Active
                          </h4>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-[10px] font-bold text-emerald-300">
                            100% Protected
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-tight mt-0.5">
                          Funds reserved from wallet for your ads and jobs · Only charged when published live
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 self-start sm:self-auto">
                      <button
                        type="button"
                        onClick={() => {
                          setEscrowModalFilter('all');
                          setShowEscrowDetailsModal(true);
                        }}
                        className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black rounded-xl cursor-pointer shadow-sm transition-all flex items-center gap-1.5"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Escrow Details</span>
                      </button>
                    </div>
                  </div>

                  {/* 3 Compact Metric Chips */}
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="p-2 sm:p-2.5 rounded-xl bg-slate-950/70 border border-emerald-500/30">
                      <div className="text-[9px] sm:text-[10px] uppercase font-bold text-slate-400 truncate">Held in Escrow</div>
                      <div className="text-xs sm:text-base font-black text-emerald-400 font-mono tabular-nums truncate mt-0.5">
                        PKR {displayedEscrowHeld.toLocaleString()}
                      </div>
                    </div>
                    <div className="p-2 sm:p-2.5 rounded-xl bg-slate-950/70 border border-slate-800">
                      <div className="text-[9px] sm:text-[10px] uppercase font-bold text-slate-400 truncate">Ad Campaigns</div>
                      <div className="text-xs sm:text-base font-black text-white font-mono tabular-nums truncate mt-0.5">
                        {readyCampaignPurchases.length + pendingEscrowAds.length} <span className="text-[10px] text-slate-400 font-normal">({readyCampaignPurchases.length} to set up)</span>
                      </div>
                    </div>
                    <div className="p-2 sm:p-2.5 rounded-xl bg-slate-950/70 border border-slate-800">
                      <div className="text-[9px] sm:text-[10px] uppercase font-bold text-slate-400 truncate">Job Posts</div>
                      <div className="text-xs sm:text-base font-black text-white font-mono tabular-nums truncate mt-0.5">
                        {readyJobPurchases.length + pendingEscrowJobs.length} <span className="text-[10px] text-slate-400 font-normal">({readyJobPurchases.length} to post)</span>
                      </div>
                    </div>
                  </div>

                  {/* Contextual Action Notification Rows */}
                  {readyCampaignPurchases.length > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs">
                      <div className="min-w-0">
                        <span className="font-bold text-emerald-300">
                          {readyCampaignPurchases.length} paid ad campaign ready to complete creative details!
                        </span>
                        <div className="text-[11px] text-slate-300">
                          Placement &amp; duration are locked in escrow. Complete the title and graphic to submit for approval.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const firstTx = readyCampaignPurchases[0];
                          if (firstTx) {
                            setPendingTopUpPurchaseTxId(null);
                            setPendingCampaignPurchaseTxId(String(firstTx.id));
                            setCampaignActionNonce((n) => n + 1);
                            setCampaignSubTab('create');
                            setActiveTab('campaigns');
                            setActiveNavId('ads-create');
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer whitespace-nowrap self-start sm:self-auto shrink-0"
                      >
                        Complete Campaign Now →
                      </button>
                    </div>
                  )}

                  {readyJobPurchases.length > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs">
                      <div className="min-w-0">
                        <span className="font-bold text-sky-300">
                          {readyJobPurchases.length} paid job package ready to post!
                        </span>
                        <div className="text-[11px] text-slate-300">
                          Posting fee is locked in escrow. Enter the job vacancy details to publish.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const firstTx = readyJobPurchases[0];
                          if (firstTx) {
                            setLockedJobPurchase(firstTx);
                            if (firstTx.jobPurchaseSnapshot?.priorityTier) {
                              setPriorityTier(firstTx.jobPurchaseSnapshot.priorityTier);
                            }
                            restorePaidJobDraft(firstTx.jobPurchaseSnapshot?.jobDraftSnapshot);
                            setActiveTab('post-job');
                            setActiveNavId('emp-post');
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 font-black text-xs cursor-pointer whitespace-nowrap self-start sm:self-auto shrink-0"
                      >
                        Complete Job Post →
                      </button>
                    </div>
                  )}

                  {campaignPurchasesNeedingTopUp.length > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs">
                      <div className="min-w-0">
                        <span className="font-bold text-amber-300">
                          {campaignPurchasesNeedingTopUp.length} ad package needs remaining deposit.
                        </span>
                        <div className="text-[11px] text-slate-300">
                          Top up remaining wallet balance to reserve your campaign slot in escrow.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => { setActiveTab('wallet'); setActiveNavId('mem-wallet'); }}
                        className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs cursor-pointer whitespace-nowrap self-start sm:self-auto shrink-0"
                      >
                        Top Up Wallet →
                      </button>
                    </div>
                  )}

                  {jobPurchasesNeedingTopUp.length > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs">
                      <div className="min-w-0">
                        <span className="font-bold text-amber-300">
                          {jobPurchasesNeedingTopUp.length} job package needs remaining deposit.
                        </span>
                        <div className="text-[11px] text-slate-300">
                          Top up the remaining wallet balance to complete this job posting purchase.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => { setActiveTab('wallet'); setActiveNavId('mem-wallet'); }}
                        className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs cursor-pointer whitespace-nowrap self-start sm:self-auto shrink-0"
                      >
                        Top Up Wallet →
                      </button>
                    </div>
                  )}
                </div>
              );
            };

            return (
              <div className="space-y-4 sm:space-y-6 text-white">
                {/* MOBILE APP VIEWS (Active on small screens when mobileStyle is not responsive) */}
                {mobileStyle !== 'responsive' && (
                  <div className="block md:hidden space-y-3 text-white">
                    {/* Mobile Style: Classic Default (क्लासिक डिफ़ॉल्ट) - Original Layout */}
                    {mobileStyle === 'classic_default' && (
                      <div className="space-y-3.5">
                        {/* 1. Classic Membership Hero Card */}
                        <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl shadow-xl space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-xs text-emerald-400">{planDisplayName}</span>
                              <span className="text-slate-500">·</span>
                              <span className={`text-xs font-bold ${membershipStatusLabel === 'Active & Verified' ? 'text-emerald-300' : 'text-amber-300'}`}>
                                {membershipStatusLabel}
                              </span>
                            </div>
                            <Crown className="w-5 h-5 text-amber-400 shrink-0" />
                          </div>
                          <div>
                            <h3 className="text-base font-black text-white">{planDisplayName} Membership</h3>
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              Manage active subscription packages, alert channels, CV builder access, and wallet billing in one place.
                            </p>
                          </div>
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <button
                              type="button"
                              onClick={onRenewSubscription}
                              className="w-full py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-xl cursor-pointer"
                            >
                              Renew Subscription
                            </button>
                            <button
                              type="button"
                              onClick={onOpenSubscriptionModal}
                              className="w-full py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold text-xs rounded-xl cursor-pointer"
                            >
                              View Packages
                            </button>
                          </div>

                          {renderEscrowNotice()}

                          {/* 4 Specs Grid */}
                          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800/80">
                            <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800">
                              <div className="text-[9px] uppercase font-bold text-slate-400">Plan Type</div>
                              <div className="text-xs font-black text-emerald-400 mt-0.5 truncate">{planDisplayName}</div>
                            </div>
                            <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800">
                              <div className="text-[9px] uppercase font-bold text-slate-400">Activation</div>
                              <div className="text-xs font-bold text-white font-mono mt-0.5 truncate">{activationTimeStr}</div>
                            </div>
                            <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800">
                              <div className="text-[9px] uppercase font-bold text-slate-400">Expiry Date</div>
                              <div className="text-xs font-bold text-amber-300 font-mono mt-0.5 truncate">{expiryTimeStr}</div>
                            </div>
                            <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800">
                              <div className="text-[9px] uppercase font-bold text-slate-400">Renewals</div>
                              <div className="text-xs font-bold text-indigo-400 font-mono mt-0.5 truncate">
                                {renewalCount === null ? 'Not recorded' : `${renewalCount} Cycles`}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* 2. Key Metrics 2x2 Grid */}
                        <div className="grid grid-cols-2 gap-2">
                          <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl flex flex-col justify-between space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold text-slate-400 uppercase">Post Job</span>
                              <Briefcase className="w-4 h-4 text-emerald-400" />
                            </div>
                            <div className="text-lg font-black text-white font-mono">{userJobs.length}</div>
                            <button
                              type="button"
                              onClick={() => { setActiveTab('post-job'); setActiveNavId('emp-post'); }}
                              className="text-[11px] text-emerald-400 hover:text-emerald-300 font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>View Jobs</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>

                          <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl flex flex-col justify-between space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold text-slate-400 uppercase">Deposit</span>
                              <Megaphone className="w-4 h-4 text-teal-400" />
                            </div>
                            <div className="text-base font-black text-emerald-400 font-mono truncate">
                              PKR {(currentUser.walletBalance ?? 0).toLocaleString()}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setStandaloneDepositPlan(null);
                                setStandaloneDepositAmount(2500);
                                setOpenStandaloneDepositModal(true);
                              }}
                              className="text-[11px] text-emerald-400 hover:text-emerald-300 font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>Add Funds</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>

                          <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl flex flex-col justify-between space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold text-slate-400 uppercase">Wallet</span>
                              <Wallet className="w-4 h-4 text-emerald-400" />
                            </div>
                            <div className="text-base font-black text-emerald-400 font-mono truncate">
                              PKR {(currentUser.walletBalance ?? 0).toLocaleString()}
                            </div>
                            <button
                              type="button"
                              onClick={() => { setActiveTab('wallet'); setActiveNavId('mem-wallet'); }}
                              className="text-[11px] text-emerald-400 hover:text-emerald-300 font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>Manage</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>

                          <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl flex flex-col justify-between space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold text-slate-400 uppercase">Alerts</span>
                              <Bell className="w-4 h-4 text-amber-400" />
                            </div>
                            <div className="text-lg font-black text-white font-mono">{jobAlerts.length}</div>
                            <button
                              type="button"
                              onClick={() => { setActiveTab('overview'); setActiveNavId('mem-whatsapp'); }}
                              className="text-[11px] text-emerald-400 hover:text-emerald-300 font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>Manage</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {/* 3. Promotional Ad / Campaign Banner Slot */}
                        {renderPromoAdSlot()}

                        {/* 4. Available Subscription Packages */}
                        <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
                          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                            <span className="font-bold text-xs text-white flex items-center gap-1.5">
                              <Sparkles className="w-4 h-4 text-emerald-400" /> Available Packages ({renewalPackages.length})
                            </span>
                            <button
                              type="button"
                              onClick={onOpenSubscriptionModal}
                              className="text-xs text-emerald-400 font-bold cursor-pointer"
                            >
                              View All →
                            </button>
                          </div>
                          <div className="grid grid-cols-1 gap-2">
                            {renewalPackages.slice(0, 2).map((pkg: any) => (
                              <div key={`mob-cls-pkg-${pkg.id}`} className="p-3 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
                                <div className="flex items-center justify-between">
                                  <div className="text-xs font-bold text-white truncate">{pkg.name}</div>
                                  <div className="text-xs font-black font-mono text-emerald-400">PKR {Number(pkg.pricePkr || 0).toLocaleString()}</div>
                                </div>
                                <div className="text-[10px] text-slate-400">{pkg.durationDays || 30} days · 1 features</div>
                                <button
                                  type="button"
                                  onClick={onOpenSubscriptionModal}
                                  className="w-full py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black rounded-lg cursor-pointer"
                                >
                                  Subscribe Now
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* 5. Premium Alert Channels */}
                        <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl space-y-2.5">
                          <div className="border-b border-slate-800 pb-2">
                            <span className="font-bold text-xs text-white flex items-center gap-1.5">
                              <Bell className="w-4 h-4 text-amber-400" /> Premium Alert Channels
                            </span>
                            <p className="text-[10px] text-slate-400 mt-0.5">Choose how you receive job alerts.</p>
                          </div>
                          <div className="space-y-2">
                            {[
                              { field: 'emailAlertsEnabled', label: 'Email alerts', icon: Mail, color: 'text-sky-400' },
                              { field: 'whatsappAlertsEnabled', label: 'WhatsApp alerts', icon: MessageSquare, color: 'text-emerald-400' },
                              { field: 'smsAlertsEnabled', label: 'SMS alerts', icon: Smartphone, color: 'text-indigo-400' }
                            ].map((ch) => {
                              const IconComponent = ch.icon;
                              return (
                                <label key={`mob-cls-ch-${ch.field}`} className="flex items-center justify-between p-2.5 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-200 cursor-pointer">
                                  <div className="flex items-center space-x-2">
                                    <IconComponent className={`w-4 h-4 ${ch.color}`} />
                                    <span className="font-semibold text-xs">{ch.label}</span>
                                  </div>
                                  <input
                                    type="checkbox"
                                    checked={(currentUser as any)[ch.field] === true}
                                    onChange={async (e) => {
                                      const enabled = e.target.checked;
                                      try {
                                        await api.users.updateProfile(currentUser.id, { [ch.field]: enabled });
                                        if (onUpdateProfile) await onUpdateProfile({ ...currentUser, [ch.field]: enabled });
                                      } catch {}
                                    }}
                                    className="accent-emerald-500 w-4 h-4 rounded"
                                  />
                                </label>
                              );
                            })}
                          </div>
                        </div>

                        {/* 6. Recommended Openings */}
                        {recommendedJobs.length > 0 && (
                          <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl space-y-2.5">
                            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                              <span className="font-bold text-xs text-white flex items-center gap-1.5">
                                <Briefcase className="w-4 h-4 text-emerald-400" /> Recommended For You
                              </span>
                              <button
                                type="button"
                                onClick={() => setOverviewSubView('recommendations')}
                                className="text-xs text-emerald-400 font-bold"
                              >
                                View All ({recommendedJobs.length}) →
                              </button>
                            </div>
                            <div className="space-y-2">
                              {recommendedJobs.slice(0, 3).map(({ job, fitPercent }) => (
                                <div key={`mob-cls-rec-${job.id}`} className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    <div className="font-bold text-xs text-white truncate">{job.title}</div>
                                    <div className="text-[10px] text-slate-400 truncate">{job.company} · {job.city || job.region}</div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300">
                                      {fitPercent}%
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => onSelectJob && onSelectJob(job)}
                                      className="px-2.5 py-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] rounded-lg"
                                    >
                                      View
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* 7. Recent Transactions */}
                        <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl space-y-2.5">
                          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                            <span className="font-bold text-xs text-white flex items-center gap-1.5">
                              <History className="w-4 h-4 text-emerald-400" /> Recent Transactions
                            </span>
                            <button
                              type="button"
                              onClick={() => setOverviewSubView('history')}
                              className="text-xs text-emerald-400 font-bold"
                            >
                              View All ({userTransactions.length}) →
                            </button>
                          </div>
                          <div className="space-y-2">
                            {userTransactions.slice(0, 3).map((tx) => (
                              <div key={`mob-cls-tx-${tx.id}`} className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-between text-xs">
                                <div className="min-w-0">
                                  <div className="font-mono text-[9px] text-slate-400">{tx.dateTime}</div>
                                  <div className="font-bold text-white truncate max-w-[140px]">{tx.jobTitleRef || tx.type}</div>
                                </div>
                                <div className="text-right shrink-0">
                                  <div className="font-mono font-bold text-emerald-400 text-xs">PKR {tx.amount.toLocaleString()}</div>
                                  <span className="px-1.5 py-0.2 rounded text-[8px] font-bold uppercase bg-emerald-500/20 text-emerald-300">
                                    {tx.status}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Mobile Style 1: Profile & Wallet Action (Screenshot 2 bottom-left) */}
                    {mobileStyle === 'mobile_app_profile' && (
                      <div className="space-y-3">
                        {/* User Identity Card */}
                        <div className="flex items-center space-x-3 p-3.5 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg">
                          <div className="w-12 h-12 rounded-2xl bg-emerald-600/30 border border-emerald-500/40 flex items-center justify-center text-xl font-black text-emerald-300 shrink-0">
                            {currentUser.name ? currentUser.name.charAt(0).toUpperCase() : 'U'}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="font-black text-sm text-white truncate">{currentUser.name || 'User'}</div>
                            <div className="text-[11px] text-slate-400 truncate">{currentUser.email}</div>
                          </div>
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                            {planDisplayName}
                          </span>
                        </div>

                        {/* Big Green Wallet Balance Action Card */}
                        <button
                          type="button"
                          onClick={() => { setActiveTab('wallet'); setActiveNavId('mem-wallet'); }}
                          className="w-full p-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-700 text-slate-950 text-left flex items-center justify-between shadow-xl cursor-pointer hover:opacity-95 transition-all"
                        >
                          <div className="flex items-center space-x-3">
                            <div className="p-2.5 bg-slate-950/20 rounded-xl text-white">
                              <Wallet className="w-5 h-5" />
                            </div>
                            <div>
                              <div className="text-[11px] font-bold text-emerald-100 uppercase tracking-wide">Wallet Balance</div>
                              <div className="text-xl font-black text-white font-mono mt-0.5">
                                PKR {(currentUser.walletBalance ?? 0).toLocaleString()}
                              </div>
                            </div>
                          </div>
                          <ArrowRight className="w-5 h-5 text-emerald-100" />
                        </button>

                        {/* Premium Membership Card with Ribbon */}
                        <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl space-y-3 shadow-lg">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center space-x-2">
                              <Crown className="w-5 h-5 text-amber-400" />
                              <div>
                                <div className="text-xs font-black text-white">Premium Membership</div>
                                <div className="text-[10px] text-slate-400">Active Plan: {planDisplayName}</div>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-amber-500/20 text-amber-300 border border-amber-500/30">
                              Premium
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={onOpenSubscriptionModal}
                            className="w-full py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-bold rounded-xl flex items-center justify-center space-x-1 cursor-pointer"
                          >
                            <span>Manage Subscription</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Quick Stats 4-Column Strip */}
                        <div className="grid grid-cols-4 gap-2">
                          <div className="p-2.5 bg-slate-900 border border-slate-800 rounded-xl text-center">
                            <div className="text-sm font-black text-white font-mono">{userJobs.length}</div>
                            <div className="text-[10px] text-slate-400 mt-0.5">Jobs</div>
                          </div>
                          <div className="p-2.5 bg-slate-900 border border-slate-800 rounded-xl text-center">
                            <div className="text-sm font-black text-emerald-400 font-mono">{userAds.length}</div>
                            <div className="text-[10px] text-slate-400 mt-0.5">Ads</div>
                          </div>
                          <div className="p-2.5 bg-slate-900 border border-slate-800 rounded-xl text-center">
                            <div className="text-sm font-black text-amber-300 font-mono">{jobAlerts.length}</div>
                            <div className="text-[10px] text-slate-400 mt-0.5">Alerts</div>
                          </div>
                          <div className="p-2.5 bg-slate-900 border border-slate-800 rounded-xl text-center">
                            <div className="text-xs font-black text-emerald-400 mt-0.5">Active</div>
                            <div className="text-[10px] text-slate-400 mt-0.5">Plan</div>
                          </div>
                        </div>

                        {renderPromoAdSlot()}
                        {renderEscrowNotice()}

                        {/* Recommended Jobs */}
                        {recommendedJobs.length > 0 && (
                          <div className="p-3.5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
                            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                              <span className="font-bold text-xs text-white">Recommended Jobs</span>
                              <button type="button" onClick={() => setOverviewSubView('recommendations')} className="text-[11px] text-emerald-400 font-bold">
                                View All ({recommendedJobs.length}) →
                              </button>
                            </div>
                            <div className="space-y-2">
                              {recommendedJobs.slice(0, 3).map(({ job, fitPercent }) => (
                                <div key={`mob-rec-${job.id}`} className="p-3 bg-slate-950 rounded-xl border border-slate-800 space-y-2">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="font-bold text-xs text-white truncate">{job.title}</div>
                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300 shrink-0">
                                      {fitPercent}% Match
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-400">{job.company} · {job.city || job.region}</div>
                                  <button
                                    type="button"
                                    onClick={() => onSelectJob && onSelectJob(job)}
                                    className="w-full py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-lg cursor-pointer"
                                  >
                                    View Details
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Mobile Style 2: Welcome & Instant Packages (Screenshot 2 bottom-middle) */}
                    {mobileStyle === 'mobile_app_packages' && (
                      <div className="space-y-3">
                        <div className="p-4 bg-gradient-to-r from-emerald-950 to-slate-900 border border-emerald-500/30 rounded-2xl">
                          <h2 className="text-base font-black text-white">Welcome Back, {currentUser.name || 'User'}!</h2>
                          <p className="text-[11px] text-slate-300 mt-0.5">Quick access to wallet and renewal packages.</p>
                        </div>

                        {/* Green Wallet Card */}
                        <button
                          type="button"
                          onClick={() => { setActiveTab('wallet'); setActiveNavId('mem-wallet'); }}
                          className="w-full p-4 rounded-2xl bg-emerald-600 text-slate-950 text-left flex items-center justify-between shadow-lg cursor-pointer"
                        >
                          <div>
                            <div className="text-[11px] font-bold text-emerald-100 uppercase">Wallet Balance</div>
                            <div className="text-xl font-black text-white font-mono">
                              PKR {(currentUser.walletBalance ?? 0).toLocaleString()}
                            </div>
                          </div>
                          <ArrowRight className="w-5 h-5 text-white" />
                        </button>

                        {/* Premium Membership Card with Renew Button */}
                        <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
                          <div className="flex items-center space-x-2">
                            <Crown className="w-5 h-5 text-amber-400" />
                            <div>
                              <div className="text-xs font-black text-white">Premium Membership</div>
                              <div className="text-[10px] text-slate-400">Get more benefits and priority access.</div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={onRenewSubscription}
                            className="w-full py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black rounded-xl cursor-pointer"
                          >
                            Renew Subscription
                          </button>
                        </div>

                        {/* Available Packages Grid */}
                        <div className="grid grid-cols-2 gap-2">
                          {renewalPackages.slice(0, 2).map((pkg: any) => (
                            <div key={`mob-pkg-${pkg.id}`} className="p-3 bg-slate-900 border border-slate-800 rounded-xl space-y-2">
                              <div className="text-xs font-bold text-white truncate">{pkg.name}</div>
                              <div className="text-[10px] text-slate-400">{pkg.durationDays || 30} days · 1 features</div>
                              <div className="text-xs font-black font-mono text-emerald-400">PKR {Number(pkg.pricePkr || 0).toLocaleString()}</div>
                              <button
                                type="button"
                                onClick={onOpenSubscriptionModal}
                                className="w-full py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black rounded-lg cursor-pointer"
                              >
                                Subscribe
                              </button>
                            </div>
                          ))}
                        </div>

                        {renderPromoAdSlot()}
                      </div>
                    )}

                    {/* Mobile Style 3: Compact Native App & Latest Jobs (Screenshot 2 bottom-right) */}
                    {mobileStyle === 'mobile_compact_feed' && (
                      <div className="space-y-3">
                        {/* Premium Member Active Banner */}
                        <button
                          type="button"
                          onClick={onOpenSubscriptionModal}
                          className="w-full p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-left flex items-center justify-between cursor-pointer"
                        >
                          <div className="flex items-center space-x-2.5">
                            <Crown className="w-5 h-5 text-amber-400" />
                            <div>
                              <div className="text-xs font-black text-amber-300">Premium Member</div>
                              <div className="text-[10px] text-slate-400">Active Plan: {planDisplayName}</div>
                            </div>
                          </div>
                          <ArrowRight className="w-4 h-4 text-amber-400" />
                        </button>

                        {/* 4 Square Quick Stats Buttons */}
                        <div className="grid grid-cols-4 gap-2">
                          <button type="button" onClick={() => { setActiveTab('post-job'); setActiveNavId('emp-post'); }} className="p-3 bg-slate-900 border border-slate-800 rounded-xl text-center cursor-pointer">
                            <Briefcase className="w-4 h-4 text-emerald-400 mx-auto" />
                            <div className="text-sm font-black text-white font-mono mt-1">{userJobs.length}</div>
                            <div className="text-[9px] text-slate-400 mt-0.5">Jobs</div>
                          </button>
                          <button type="button" onClick={() => { setActiveTab('campaigns'); setActiveNavId('ads-list'); }} className="p-3 bg-slate-900 border border-slate-800 rounded-xl text-center cursor-pointer">
                            <Megaphone className="w-4 h-4 text-teal-400 mx-auto" />
                            <div className="text-sm font-black text-white font-mono mt-1">{userAds.length}</div>
                            <div className="text-[9px] text-slate-400 mt-0.5">Ads</div>
                          </button>
                          <button type="button" onClick={() => { setActiveTab('overview'); setActiveNavId('mem-whatsapp'); }} className="p-3 bg-slate-900 border border-slate-800 rounded-xl text-center cursor-pointer">
                            <Bell className="w-4 h-4 text-amber-400 mx-auto" />
                            <div className="text-sm font-black text-white font-mono mt-1">{jobAlerts.length}</div>
                            <div className="text-[9px] text-slate-400 mt-0.5">Alerts</div>
                          </button>
                          <button type="button" onClick={onOpenSubscriptionModal} className="p-3 bg-slate-900 border border-slate-800 rounded-xl text-center cursor-pointer">
                            <Star className="w-4 h-4 text-amber-400 mx-auto" />
                            <div className="text-xs font-black text-emerald-400 mt-1">Premium</div>
                            <div className="text-[9px] text-slate-400 mt-0.5">Active</div>
                          </button>
                        </div>

                        {renderPromoAdSlot()}

                        {/* Latest Jobs Feed */}
                        <div className="p-3.5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
                          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                            <span className="font-bold text-xs text-white">Latest Jobs</span>
                            <button type="button" onClick={() => onNavigateGlobalTab && onNavigateGlobalTab('jobs')} className="text-[11px] text-emerald-400 font-bold">
                              View All →
                            </button>
                          </div>
                          <div className="space-y-2">
                            {displayUserJobs.slice(0, 3).map((job) => (
                              <div key={`mob-late-${job.id}`} className="p-3 bg-slate-950 rounded-xl border border-slate-800 space-y-1.5">
                                <div className="font-bold text-xs text-white truncate">{job.title}</div>
                                <div className="text-[11px] text-slate-400">{job.company} · {job.city || job.region}</div>
                                <button
                                  type="button"
                                  onClick={() => onSelectJob && onSelectJob(job)}
                                  className="w-full py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold rounded-lg cursor-pointer"
                                >
                                  View Details
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* DESKTOP VIEWS (Screens >= 768px, or on all screens if mobileStyle is responsive) */}
                <div className={mobileStyle !== 'responsive' ? 'hidden md:block space-y-4 sm:space-y-6' : 'space-y-4 sm:space-y-6'}>
                {/* 1. STYLE: SaaS Emerald Forest (Screenshot 2 top-middle) */}
                {desktopStyle === 'saas_forest' && (
                  <div className="space-y-4">
                    {/* Header */}
                    <div className="p-4 sm:p-5 bg-gradient-to-r from-emerald-950 via-slate-950 to-slate-900 border border-emerald-500/20 rounded-2xl">
                      <h2 className="text-xl font-black text-white">Dashboard Overview</h2>
                      <p className="text-xs text-slate-300 mt-0.5">Manage your subscription, jobs and alerts from here.</p>
                    </div>

                    {/* Horizontal Metric Strip */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="p-3.5 bg-slate-900 border border-slate-800 rounded-xl space-y-1">
                        <div className="text-[10px] font-bold text-slate-400 uppercase">Wallet Balance</div>
                        <div className="text-base font-black text-emerald-400 font-mono">PKR {(currentUser.walletBalance ?? 0).toLocaleString()}</div>
                      </div>
                      <div className="p-3.5 bg-slate-900 border border-slate-800 rounded-xl space-y-1">
                        <div className="text-[10px] font-bold text-slate-400 uppercase">Premium Plan</div>
                        <div className="text-base font-black text-amber-300 font-mono">{membershipStatusLabel}</div>
                      </div>
                      <div className="p-3.5 bg-slate-900 border border-slate-800 rounded-xl space-y-1">
                        <div className="text-[10px] font-bold text-slate-400 uppercase">Post Job</div>
                        <div className="text-base font-black text-white font-mono">{userJobs.length}</div>
                      </div>
                      <div className="p-3.5 bg-slate-900 border border-slate-800 rounded-xl space-y-1">
                        <div className="text-[10px] font-bold text-slate-400 uppercase">Active Ads</div>
                        <div className="text-base font-black text-white font-mono">{userAds.length}</div>
                      </div>
                    </div>

                    {renderPromoAdSlot()}
                    {renderEscrowNotice()}

                    {/* 2-Column Split: Content Left (2/3) + Sidebar Right (1/3) */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                      <div className="lg:col-span-2 space-y-4">
                        {/* Premium Membership Card */}
                        <div className="p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
                          <div className="flex items-center space-x-3">
                            <Crown className="w-8 h-8 text-amber-400 shrink-0" />
                            <div>
                              <h3 className="text-base font-black text-white">Premium Membership</h3>
                              <p className="text-xs text-slate-400">Get more visibility, priority access and premium features.</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 pt-1">
                            <button type="button" onClick={onRenewSubscription} className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-xl cursor-pointer">
                              Renew Subscription
                            </button>
                            <button type="button" onClick={onOpenSubscriptionModal} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs rounded-xl cursor-pointer">
                              View Packages
                            </button>
                          </div>
                        </div>

                        {/* Available Packages */}
                        <div className="p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
                          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                            <span className="font-bold text-xs text-white">Available Packages ({renewalPackages.length})</span>
                            <button type="button" onClick={onOpenSubscriptionModal} className="text-xs text-emerald-400 hover:text-emerald-300 font-bold cursor-pointer">View All →</button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {renewalPackages.slice(0, 2).map((pkg: any) => (
                              <div key={`forest-pkg-${pkg.id}`} className="p-3.5 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
                                <div className="text-xs font-bold text-white">{pkg.name}</div>
                                <div className="text-[10px] text-slate-400">{pkg.durationDays || 30} days · 1 features</div>
                                <div className="text-xs font-black font-mono text-emerald-400">PKR {Number(pkg.pricePkr || 0).toLocaleString()}</div>
                                <button type="button" onClick={onOpenSubscriptionModal} className="w-full py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black rounded-lg cursor-pointer">
                                  Subscribe
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Recommended Jobs */}
                        {recommendedJobs.length > 0 && (
                          <div className="p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
                            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                              <span className="font-bold text-xs text-white">Recommended Jobs</span>
                              <button type="button" onClick={() => setOverviewSubView('recommendations')} className="text-xs text-emerald-400 hover:text-emerald-300 font-bold cursor-pointer">View All →</button>
                            </div>
                            <div className="space-y-2">
                              {recommendedJobs.slice(0, 3).map(({ job, fitPercent }) => (
                                <div key={`forest-rec-${job.id}`} className="p-3 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-between gap-3">
                                  <div>
                                    <div className="font-bold text-xs text-white">{job.title}</div>
                                    <div className="text-[11px] text-slate-400">{job.company} · {job.city || job.region}</div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                      {fitPercent}%
                                    </span>
                                    <button type="button" onClick={() => onSelectJob && onSelectJob(job)} className="px-3 py-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold rounded-lg cursor-pointer">
                                      View
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Right Column: Your Account Widget & Recent Transactions */}
                      <div className="space-y-4">
                        <div className="p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
                          <h4 className="text-xs font-bold text-slate-300">Your Account</h4>
                          <div className="flex items-center space-x-3">
                            <div className="w-12 h-12 rounded-full bg-emerald-600/30 border border-emerald-400/40 flex items-center justify-center text-lg font-black text-emerald-300 shrink-0">
                              {currentUser.name ? currentUser.name.charAt(0).toUpperCase() : 'U'}
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-xs text-white truncate">{currentUser.name || 'User'}</div>
                              <div className="text-[10px] text-slate-400 truncate">{currentUser.email}</div>
                              <span className="inline-block px-2 py-0.5 mt-1 rounded text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300">
                                {planDisplayName}
                              </span>
                            </div>
                          </div>
                          <div className="pt-2 border-t border-slate-800 text-xs space-y-1">
                            <div className="flex justify-between text-slate-400"><span>Plan:</span><span className="text-white font-bold">{planDisplayName}</span></div>
                            <div className="flex justify-between text-slate-400"><span>Balance:</span><span className="text-emerald-400 font-mono font-bold">PKR {(currentUser.walletBalance ?? 0).toLocaleString()}</span></div>
                          </div>
                          <button type="button" onClick={onOpenSubscriptionModal} className="w-full py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-bold rounded-xl cursor-pointer">
                            Manage Subscription
                          </button>
                        </div>

                        {/* Recent Transactions */}
                        <div className="p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-2">
                          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                            <span className="font-bold text-xs text-white">Recent Transactions</span>
                            <button type="button" onClick={() => setOverviewSubView('history')} className="text-xs text-emerald-400 font-bold">View All →</button>
                          </div>
                          <div className="space-y-1.5">
                            {userTransactions.slice(0, 3).map((tx) => (
                              <div key={`forest-tx-${tx.id}`} className="p-2.5 bg-slate-950 rounded-lg border border-slate-800/80 flex items-center justify-between text-xs">
                                <div>
                                  <div className="font-mono text-[10px] text-slate-400">{tx.dateTime}</div>
                                  <div className="font-bold text-white truncate max-w-[140px]">{tx.jobTitleRef || tx.type}</div>
                                </div>
                                <span className="font-mono font-bold text-emerald-400">PKR {tx.amount.toLocaleString()}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 2. STYLE: Modern Card Grid (Screenshot 2 top-right) */}
                {desktopStyle === 'saas_card_grid' && (
                  <div className="space-y-4 sm:space-y-6">
                    <div className="space-y-1">
                      <h2 className="text-xl sm:text-2xl font-black text-white">Welcome, {currentUser.name || 'User'}!</h2>
                      <p className="text-xs text-slate-400">Your dashboard at a glance.</p>
                    </div>

                    {/* Side-by-Side Hero Cards: Left Premium Membership + Right Wallet Balance */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Left: Premium Membership Card */}
                      <div className="p-5 bg-gradient-to-br from-emerald-950 via-slate-900 to-emerald-900/40 border border-emerald-500/40 rounded-2xl space-y-4 shadow-xl">
                        <div className="flex items-center space-x-3">
                          <Crown className="w-7 h-7 text-amber-400" />
                          <h3 className="text-base font-black text-white">Premium Membership</h3>
                        </div>
                        <div className="text-xs text-slate-300">
                          Active Plan: <span className="font-bold text-white">{planDisplayName}</span>
                        </div>
                        <div className="text-xs text-slate-400">
                          Expiry: <span className="font-mono text-white">{expiryTimeStr}</span>
                        </div>
                        <button
                          type="button"
                          onClick={onOpenSubscriptionModal}
                          className="px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-bold rounded-xl inline-flex items-center space-x-1 cursor-pointer"
                        >
                          <span>Manage Subscription</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Right: Wallet Balance Card */}
                      <div className="p-5 bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950/60 border border-teal-500/40 rounded-2xl space-y-4 shadow-xl flex flex-col justify-between">
                        <div>
                          <div className="flex items-center space-x-3">
                            <Wallet className="w-7 h-7 text-teal-400" />
                            <h3 className="text-base font-black text-white">Wallet Balance</h3>
                          </div>
                          <div className="text-2xl font-black text-emerald-400 font-mono mt-3">
                            PKR {(currentUser.walletBalance ?? 0).toLocaleString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setStandaloneDepositPlan(null);
                            setStandaloneDepositAmount(2500);
                            setOpenStandaloneDepositModal(true);
                          }}
                          className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black rounded-xl inline-flex items-center space-x-1 cursor-pointer self-start"
                        >
                          <span>Add Funds</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Quick Stats 4-Card Row */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-300">Quick Stats</h4>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl space-y-1">
                          <Briefcase className="w-5 h-5 text-emerald-400" />
                          <div className="text-lg font-black text-white font-mono mt-1">{userJobs.length}</div>
                          <div className="text-xs text-slate-400">Jobs Posted</div>
                        </div>
                        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl space-y-1">
                          <Megaphone className="w-5 h-5 text-teal-400" />
                          <div className="text-lg font-black text-white font-mono mt-1">{userAds.length}</div>
                          <div className="text-xs text-slate-400">Ads Running</div>
                        </div>
                        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl space-y-1">
                          <Bell className="w-5 h-5 text-amber-400" />
                          <div className="text-lg font-black text-white font-mono mt-1">{jobAlerts.length}</div>
                          <div className="text-xs text-slate-400">Alerts</div>
                        </div>
                        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl space-y-1">
                          <Star className="w-5 h-5 text-amber-400" />
                          <div className="text-xs font-black text-emerald-400 mt-2">Active</div>
                          <div className="text-xs text-slate-400">Premium</div>
                        </div>
                      </div>
                    </div>

                    {renderPromoAdSlot()}
                    {renderEscrowNotice()}

                    {/* Recommended Jobs & Recent Activity */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {/* Left: Recommended Jobs */}
                      <div className="p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                          <span className="font-bold text-xs text-white">Recommended Jobs</span>
                          <button type="button" onClick={() => setOverviewSubView('recommendations')} className="text-xs text-emerald-400 font-bold">View All →</button>
                        </div>
                        <div className="space-y-2">
                          {recommendedJobs.slice(0, 3).map(({ job, fitPercent }) => (
                            <div key={`grid-rec-${job.id}`} className="p-3 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-between gap-3">
                              <div>
                                <div className="font-bold text-xs text-white">{job.title}</div>
                                <div className="text-[11px] text-slate-400">{job.company} · {job.city || job.region}</div>
                              </div>
                              <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300">
                                {fitPercent}%
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Right: Recent Activity */}
                      <div className="p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                          <span className="font-bold text-xs text-white">Recent Activity</span>
                          <button type="button" onClick={() => setOverviewSubView('history')} className="text-xs text-emerald-400 font-bold">View All →</button>
                        </div>
                        <div className="space-y-2">
                          {userTransactions.slice(0, 3).map((tx) => (
                            <div key={`grid-act-${tx.id}`} className="p-3 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-between text-xs">
                              <div>
                                <div className="font-mono text-[10px] text-slate-400">{tx.dateTime}</div>
                                <div className="font-bold text-white truncate max-w-[160px]">{tx.jobTitleRef || tx.type}</div>
                              </div>
                              <span className="font-mono font-bold text-emerald-400">PKR {tx.amount.toLocaleString()}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 3. STYLE: Clean SaaS Pro (Default Recommended - Matches Screenshot 1 & Screenshot 2 top-left) */}
                {desktopStyle === 'saas_clean' && (
                  <div className="space-y-4 sm:space-y-6">
                    {/* Welcome Banner with Avatar & Golden Ribbon */}
                    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-950 via-emerald-900 to-slate-900 border border-emerald-500/30 p-4 sm:p-6 shadow-2xl">
                      <div className="absolute right-0 top-0 translate-x-4 -translate-y-4 opacity-10 pointer-events-none">
                        <Crown className="w-64 h-64 text-amber-400" />
                      </div>
                      <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-center space-x-4">
                          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-emerald-600/30 border-2 border-emerald-400/50 flex items-center justify-center text-2xl font-black text-emerald-300 shadow-inner shrink-0">
                            {currentUser.name ? currentUser.name.charAt(0).toUpperCase() : 'U'}
                          </div>
                          <div className="space-y-1">
                            <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                              Welcome Back, {currentUser.name || 'User'}!
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-300">
                              Here's your account overview and latest updates.
                            </p>
                          </div>
                        </div>

                        {/* Golden Ribbon Badge */}
                        <div className="flex items-center space-x-2 shrink-0">
                          <div className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 font-black text-xs shadow-lg flex items-center space-x-1.5 uppercase tracking-wide">
                            <Crown className="w-4 h-4 text-slate-950 shrink-0" />
                            <span>Premium Member</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 4 Top Metric Cards */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg space-y-1.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-400 uppercase">Post Job</span>
                          <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400">
                            <Briefcase className="w-4 h-4" />
                          </div>
                        </div>
                        <div className="text-2xl font-black text-white font-mono">{userJobs.length}</div>
                        <button
                          type="button"
                          onClick={() => { setActiveTab('post-job'); setActiveNavId('emp-post'); }}
                          className="text-xs text-emerald-400 hover:text-emerald-300 font-bold inline-flex items-center gap-1 cursor-pointer pt-0.5"
                        >
                          <span>View Jobs</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg space-y-1.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-emerald-400 uppercase">Escrow Held</span>
                          <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400">
                            <ShieldCheck className="w-4 h-4" />
                          </div>
                        </div>
                        <div className="text-xl sm:text-2xl font-black text-emerald-400 font-mono tabular-nums">
                          PKR {displayedEscrowHeld.toLocaleString()}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEscrowModalFilter('all');
                            setShowEscrowDetailsModal(true);
                          }}
                          className="text-xs text-emerald-400 hover:text-emerald-300 font-bold inline-flex items-center gap-1 cursor-pointer pt-0.5"
                        >
                          <span>View Escrow Details</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg space-y-1.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-400 uppercase">Wallet Balance</span>
                          <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400">
                            <Wallet className="w-4 h-4" />
                          </div>
                        </div>
                        <div className="text-xl sm:text-2xl font-black text-emerald-400 font-mono">
                          PKR {(currentUser.walletBalance ?? 0).toLocaleString()}
                        </div>
                        <button
                          type="button"
                          onClick={() => { setActiveTab('wallet'); setActiveNavId('mem-wallet'); }}
                          className="text-xs text-emerald-400 hover:text-emerald-300 font-bold inline-flex items-center gap-1 cursor-pointer pt-0.5"
                        >
                          <span>View Wallet</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg space-y-1.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-400 uppercase">Active Alerts</span>
                          <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400">
                            <Bell className="w-4 h-4" />
                          </div>
                        </div>
                        <div className="text-2xl font-black text-white font-mono">{jobAlerts.length}</div>
                        <button
                          type="button"
                          onClick={() => { setActiveTab('overview'); setActiveNavId('mem-whatsapp'); }}
                          className="text-xs text-emerald-400 hover:text-emerald-300 font-bold inline-flex items-center gap-1 cursor-pointer pt-0.5"
                        >
                          <span>Manage Alerts</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {renderPromoAdSlot()}
                    {renderEscrowNotice()}

                    {/* Premium Membership Card with 3D Crown */}
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 shadow-xl space-y-4">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
                        <div className="flex items-center space-x-3.5">
                          <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0 shadow-lg">
                            <Crown className="w-6 h-6" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-base sm:text-lg font-black text-white">Premium Membership</h3>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                {membershipStatusLabel}
                              </span>
                            </div>
                            <p className="text-xs text-slate-400 mt-0.5">
                              Manage your subscription, jobs and alerts from here.
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={onRenewSubscription}
                            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs shadow-md inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Renew Subscription</span>
                          </button>
                          <button
                            type="button"
                            onClick={onOpenSubscriptionModal}
                            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold text-xs cursor-pointer whitespace-nowrap"
                          >
                            View Packages &amp; Upgrade
                          </button>
                        </div>
                      </div>

                      {/* Right Specs Strip */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                          <div className="text-[10px] text-slate-400 uppercase font-bold">Plan Type</div>
                          <div className="text-sm font-black text-emerald-400 mt-0.5">{planDisplayName}</div>
                        </div>
                        <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                          <div className="text-[10px] text-slate-400 uppercase font-bold">Activation</div>
                          <div className="text-sm font-bold text-white font-mono mt-0.5">{activationTimeStr}</div>
                        </div>
                        <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                          <div className="text-[10px] text-slate-400 uppercase font-bold">Expiry Date</div>
                          <div className="text-sm font-bold text-amber-300 font-mono mt-0.5">{expiryTimeStr}</div>
                        </div>
                        <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                          <div className="text-[10px] text-slate-400 uppercase font-bold">Renewals</div>
                          <div className="text-sm font-bold text-indigo-400 font-mono mt-0.5">
                            {renewalCount === null ? 'Not recorded' : `${renewalCount} Cycles`}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Two-Column Middle Section: Available Subscription Packages + Premium Alert Channels */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                      {/* Left: Available Packages (2 columns span) */}
                      <div className="lg:col-span-2 p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3 shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                          <span className="font-bold text-sm text-white flex items-center gap-2">
                            <Sparkles className="w-4 h-4 text-emerald-400" /> Available Subscription Packages ({renewalPackages.length})
                          </span>
                          <button
                            type="button"
                            onClick={onOpenSubscriptionModal}
                            className="text-xs text-emerald-400 hover:text-emerald-300 font-bold cursor-pointer"
                          >
                            View All Plans →
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {renewalPackages.slice(0, 2).map((pkg: any) => (
                            <div key={`saas-pkg-${pkg.id}`} className="p-4 bg-slate-950 border border-slate-800 hover:border-emerald-500/40 rounded-xl space-y-2.5 flex flex-col justify-between">
                              <div className="space-y-1">
                                <div className="text-xs font-black text-white">{pkg.name}</div>
                                <div className="text-[11px] text-slate-400">
                                  {pkg.durationDays || 30} days · {Array.isArray(pkg.featureIds) ? pkg.featureIds.length : 1} features
                                </div>
                                <div className="text-sm font-black font-mono text-emerald-400">
                                  PKR {Number(pkg.pricePkr || 0).toLocaleString()}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={onOpenSubscriptionModal}
                                className="w-full py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black rounded-lg cursor-pointer"
                              >
                                Subscribe Now
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Right: Premium Alert Channels */}
                      <div className="p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3 shadow-xl">
                        <div className="border-b border-slate-800 pb-2.5">
                          <span className="font-bold text-sm text-white flex items-center gap-2">
                            <Bell className="w-4 h-4 text-amber-400" /> Premium Alert Channels
                          </span>
                          <p className="text-[10px] text-slate-400 mt-0.5">Choose how you receive job alerts.</p>
                        </div>
                        <div className="space-y-2">
                          {[
                            { field: 'emailAlertsEnabled', label: 'Email alerts', icon: Mail, color: 'text-sky-400' },
                            { field: 'whatsappAlertsEnabled', label: 'WhatsApp alerts', icon: MessageSquare, color: 'text-emerald-400' },
                            { field: 'smsAlertsEnabled', label: 'SMS alerts', icon: Smartphone, color: 'text-indigo-400' }
                          ].map((ch) => {
                            const IconComponent = ch.icon;
                            return (
                              <label key={ch.field} className="flex items-center justify-between p-2.5 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-200 cursor-pointer hover:border-slate-700 transition-colors">
                                <div className="flex items-center space-x-2">
                                  <IconComponent className={`w-4 h-4 ${ch.color}`} />
                                  <span className="font-semibold">{ch.label}</span>
                                </div>
                                <input
                                  type="checkbox"
                                  checked={(currentUser as any)[ch.field] === true}
                                  onChange={async (e) => {
                                    const enabled = e.target.checked;
                                    try {
                                      await api.users.updateProfile(currentUser.id, { [ch.field]: enabled });
                                      if (onUpdateProfile) await onUpdateProfile({ ...currentUser, [ch.field]: enabled });
                                    } catch {}
                                  }}
                                  className="accent-emerald-500 w-4 h-4 rounded"
                                />
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Bottom Two-Column Row: Recommended Openings + Recent Billing Transactions */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {/* Left: Recommended Openings For You */}
                      <div className="p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3 shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                          <span className="font-bold text-sm text-white flex items-center gap-2">
                            <Briefcase className="w-4 h-4 text-emerald-400" /> Recommended Openings For You
                          </span>
                          <button
                            type="button"
                            onClick={() => setOverviewSubView('recommendations')}
                            className="text-xs text-emerald-400 hover:text-emerald-300 font-bold cursor-pointer"
                          >
                            View All ({recommendedJobs.length}) →
                          </button>
                        </div>
                        <div className="space-y-2.5">
                          {recommendedJobs.slice(0, 3).map(({ job, fitPercent }) => (
                            <div key={`saas-rec-${job.id}`} className="p-3 bg-slate-950 rounded-xl border border-slate-800 hover:border-emerald-500/40 flex items-center justify-between gap-3 transition-colors">
                              <div className="min-w-0 flex-1">
                                <div className="font-bold text-xs sm:text-sm text-white truncate">{job.title}</div>
                                <div className="text-[11px] text-slate-400 truncate">{job.company} · {job.city || job.region}</div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                  {fitPercent}% Match
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onSelectJob && onSelectJob(job)}
                                  className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-lg cursor-pointer whitespace-nowrap"
                                >
                                  View Details →
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Right: Recent Billing Transactions */}
                      <div className="p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3 shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                          <span className="font-bold text-sm text-white flex items-center gap-2">
                            <History className="w-4 h-4 text-emerald-400" /> Recent Billing Transactions
                          </span>
                          <button
                            type="button"
                            onClick={() => setOverviewSubView('history')}
                            className="text-xs text-emerald-400 hover:text-emerald-300 font-bold cursor-pointer"
                          >
                            View All ({userTransactions.length}) →
                          </button>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs text-slate-300">
                            <thead className="bg-slate-950 text-slate-400 uppercase text-[9px] font-bold border-b border-slate-800">
                              <tr>
                                <th className="py-2 px-2.5">Date</th>
                                <th className="py-2 px-2.5">Item</th>
                                <th className="py-2 px-2.5">Amount</th>
                                <th className="py-2 px-2.5">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/80">
                              {userTransactions.slice(0, 3).map((tx) => (
                                <tr key={`saas-tx-${tx.id}`} className="hover:bg-slate-800/40">
                                  <td className="py-2.5 px-2.5 font-mono text-slate-300 text-[10px]">{tx.dateTime}</td>
                                  <td className="py-2.5 px-2.5 text-white font-medium truncate max-w-[140px]">{tx.jobTitleRef || tx.type}</td>
                                  <td className="py-2.5 px-2.5 font-bold text-emerald-400 font-mono text-[11px]">PKR {tx.amount.toLocaleString()}</td>
                                  <td className="py-2.5 px-2.5">
                                    <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                      {tx.status}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 4. STYLE: Classic Default (क्लासिक डिफ़ॉल्ट) - Original Layout */}
                {(desktopStyle === 'classic_default' || desktopStyle === 'default') && (
                  <div className="space-y-4 sm:space-y-6">
                    {/* Membership & Subscription Hero Card */}
                    <div className="bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-4 sm:p-6 shadow-xl text-white space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-xs text-slate-400">
                            <span className="font-bold text-emerald-400">{planDisplayName}</span>
                            <span aria-hidden="true">·</span>
                            <span className={`font-bold ${membershipStatusLabel === 'Active & Verified' ? 'text-emerald-300' : 'text-amber-300'}`}>
                              {membershipStatusLabel}
                            </span>
                          </div>
                          <h3 className="text-base sm:text-xl font-black text-white tracking-tight flex items-center space-x-2">
                            <span>{planDisplayName} Membership</span>
                            <Crown className="w-5 h-5 text-amber-400 shrink-0" />
                          </h3>
                          <p className="text-[11px] sm:text-xs text-slate-400">
                            Manage active subscription packages, alert channels, CV builder access, and wallet billing in one place.
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={onRenewSubscription}
                            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer shadow-md inline-flex items-center gap-1.5"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Renew Subscription</span>
                          </button>
                          <button
                            type="button"
                            onClick={onOpenSubscriptionModal}
                            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold text-xs cursor-pointer"
                          >
                            View Packages &amp; Upgrade
                          </button>
                        </div>
                      </div>

                      {renderEscrowNotice()}

                      {/* 4 Specs */}
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl">
                          <div className="text-[10px] uppercase font-bold text-slate-400">Plan Type</div>
                          <div className="text-sm font-black text-emerald-400 mt-1">{planDisplayName}</div>
                        </div>
                        <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl">
                          <div className="text-[10px] uppercase font-bold text-slate-400">Activation</div>
                          <div className="text-sm font-bold text-white font-mono mt-1">{activationTimeStr}</div>
                        </div>
                        <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl">
                          <div className="text-[10px] uppercase font-bold text-slate-400">Expiry Date</div>
                          <div className="text-sm font-bold text-amber-300 font-mono mt-1">{expiryTimeStr}</div>
                        </div>
                        <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl">
                          <div className="text-[10px] uppercase font-bold text-slate-400">Renewals</div>
                          <div className="text-sm font-bold text-indigo-400 font-mono mt-1">
                            {renewalCount === null ? 'Not recorded' : `${renewalCount} Cycles`}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 4 Key Metric Cards */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg space-y-1.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-400 uppercase">Post Job</span>
                          <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400">
                            <Briefcase className="w-4 h-4" />
                          </div>
                        </div>
                        <div className="text-2xl font-black text-white font-mono">{userJobs.length}</div>
                        <button
                          type="button"
                          onClick={() => { setActiveTab('post-job'); setActiveNavId('emp-post'); }}
                          className="text-xs text-emerald-400 hover:text-emerald-300 font-bold inline-flex items-center gap-1 cursor-pointer pt-0.5"
                        >
                          <span>View Jobs</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg space-y-1.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-400 uppercase">Deposit</span>
                          <div className="p-2 rounded-xl bg-teal-500/10 text-teal-400">
                            <Megaphone className="w-4 h-4" />
                          </div>
                        </div>
                        <div className="text-xl sm:text-2xl font-black text-emerald-400 font-mono">
                          PKR {(currentUser.walletBalance ?? 0).toLocaleString()}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setStandaloneDepositPlan(null);
                            setStandaloneDepositAmount(2500);
                            setOpenStandaloneDepositModal(true);
                          }}
                          className="text-xs text-emerald-400 hover:text-emerald-300 font-bold inline-flex items-center gap-1 cursor-pointer pt-0.5"
                        >
                          <span>Add Funds</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg space-y-1.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-400 uppercase">Wallet Balance</span>
                          <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400">
                            <Wallet className="w-4 h-4" />
                          </div>
                        </div>
                        <div className="text-xl sm:text-2xl font-black text-emerald-400 font-mono">
                          PKR {(currentUser.walletBalance ?? 0).toLocaleString()}
                        </div>
                        <button
                          type="button"
                          onClick={() => { setActiveTab('wallet'); setActiveNavId('mem-wallet'); }}
                          className="text-xs text-emerald-400 hover:text-emerald-300 font-bold inline-flex items-center gap-1 cursor-pointer pt-0.5"
                        >
                          <span>View Wallet</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg space-y-1.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-400 uppercase">Active Alerts</span>
                          <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400">
                            <Bell className="w-4 h-4" />
                          </div>
                        </div>
                        <div className="text-2xl font-black text-white font-mono">{jobAlerts.length}</div>
                        <button
                          type="button"
                          onClick={() => { setActiveTab('overview'); setActiveNavId('mem-whatsapp'); }}
                          className="text-xs text-emerald-400 hover:text-emerald-300 font-bold inline-flex items-center gap-1 cursor-pointer pt-0.5"
                        >
                          <span>Manage Alerts</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Promotional Ad Slot */}
                    {renderPromoAdSlot()}

                    {/* Two-Column Middle Section: Available Subscription Packages + Premium Alert Channels */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                      {/* Left: Available Packages (2 columns span) */}
                      <div className="lg:col-span-2 p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3 shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                          <span className="font-bold text-sm text-white flex items-center gap-2">
                            <Sparkles className="w-4 h-4 text-emerald-400" /> Available Subscription Packages ({renewalPackages.length})
                          </span>
                          <button
                            type="button"
                            onClick={onOpenSubscriptionModal}
                            className="text-xs text-emerald-400 hover:text-emerald-300 font-bold cursor-pointer"
                          >
                            View All Plans →
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {renewalPackages.slice(0, 2).map((pkg: any) => (
                            <div key={`cls-pkg-${pkg.id}`} className="p-4 bg-slate-950 border border-slate-800 hover:border-emerald-500/40 rounded-xl space-y-2.5 flex flex-col justify-between">
                              <div className="space-y-1">
                                <div className="text-xs font-black text-white">{pkg.name}</div>
                                <div className="text-[11px] text-slate-400">
                                  {pkg.durationDays || 30} days · {Array.isArray(pkg.featureIds) ? pkg.featureIds.length : 1} features
                                </div>
                                <div className="text-sm font-black font-mono text-emerald-400">
                                  PKR {Number(pkg.pricePkr || 0).toLocaleString()}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={onOpenSubscriptionModal}
                                className="w-full py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black rounded-lg cursor-pointer"
                              >
                                Subscribe Now
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Right: Premium Alert Channels */}
                      <div className="p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3 shadow-xl">
                        <div className="border-b border-slate-800 pb-2.5">
                          <span className="font-bold text-sm text-white flex items-center gap-2">
                            <Bell className="w-4 h-4 text-amber-400" /> Premium Alert Channels
                          </span>
                          <p className="text-[10px] text-slate-400 mt-0.5">Choose how you receive job alerts.</p>
                        </div>
                        <div className="space-y-2">
                          {[
                            { field: 'emailAlertsEnabled', label: 'Email alerts', icon: Mail, color: 'text-sky-400' },
                            { field: 'whatsappAlertsEnabled', label: 'WhatsApp alerts', icon: MessageSquare, color: 'text-emerald-400' },
                            { field: 'smsAlertsEnabled', label: 'SMS alerts', icon: Smartphone, color: 'text-indigo-400' }
                          ].map((ch) => {
                            const IconComponent = ch.icon;
                            return (
                              <label key={`cls-ch-${ch.field}`} className="flex items-center justify-between p-2.5 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-200 cursor-pointer hover:border-slate-700 transition-colors">
                                <div className="flex items-center space-x-2">
                                  <IconComponent className={`w-4 h-4 ${ch.color}`} />
                                  <span className="font-semibold">{ch.label}</span>
                                </div>
                                <input
                                  type="checkbox"
                                  checked={(currentUser as any)[ch.field] === true}
                                  onChange={async (e) => {
                                    const enabled = e.target.checked;
                                    try {
                                      await api.users.updateProfile(currentUser.id, { [ch.field]: enabled });
                                      if (onUpdateProfile) await onUpdateProfile({ ...currentUser, [ch.field]: enabled });
                                    } catch {}
                                  }}
                                  className="accent-emerald-500 w-4 h-4 rounded"
                                />
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Bottom Two-Column Row: Recommended Openings + Recent Billing Transactions */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {/* Left: Recommended Openings For You */}
                      <div className="p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3 shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                          <span className="font-bold text-sm text-white flex items-center gap-2">
                            <Briefcase className="w-4 h-4 text-emerald-400" /> Recommended Openings For You
                          </span>
                          <button
                            type="button"
                            onClick={() => setOverviewSubView('recommendations')}
                            className="text-xs text-emerald-400 hover:text-emerald-300 font-bold cursor-pointer"
                          >
                            View All ({recommendedJobs.length}) →
                          </button>
                        </div>
                        <div className="space-y-2.5">
                          {recommendedJobs.slice(0, 3).map(({ job, fitPercent }) => (
                            <div key={`cls-rec-${job.id}`} className="p-3 bg-slate-950 rounded-xl border border-slate-800 hover:border-emerald-500/40 flex items-center justify-between gap-3 transition-colors">
                              <div className="min-w-0 flex-1">
                                <div className="font-bold text-xs sm:text-sm text-white truncate">{job.title}</div>
                                <div className="text-[11px] text-slate-400 truncate">{job.company} · {job.city || job.region}</div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                  {fitPercent}% Match
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onSelectJob && onSelectJob(job)}
                                  className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-lg cursor-pointer whitespace-nowrap"
                                >
                                  View Details →
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Right: Recent Billing Transactions */}
                      <div className="p-4 sm:p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3 shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                          <span className="font-bold text-sm text-white flex items-center gap-2">
                            <History className="w-4 h-4 text-emerald-400" /> Recent Billing Transactions
                          </span>
                          <button
                            type="button"
                            onClick={() => setOverviewSubView('history')}
                            className="text-xs text-emerald-400 hover:text-emerald-300 font-bold cursor-pointer"
                          >
                            View All ({userTransactions.length}) →
                          </button>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs text-slate-300">
                            <thead className="bg-slate-950 text-slate-400 uppercase text-[9px] font-bold border-b border-slate-800">
                              <tr>
                                <th className="py-2 px-2.5">Date</th>
                                <th className="py-2 px-2.5">Item</th>
                                <th className="py-2 px-2.5">Amount</th>
                                <th className="py-2 px-2.5">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/80">
                              {userTransactions.slice(0, 3).map((tx) => (
                                <tr key={`cls-tx-${tx.id}`} className="hover:bg-slate-800/40">
                                  <td className="py-2.5 px-2.5 font-mono text-slate-300 text-[10px]">{tx.dateTime}</td>
                                  <td className="py-2.5 px-2.5 text-white font-medium truncate max-w-[140px]">{tx.jobTitleRef || tx.type}</td>
                                  <td className="py-2.5 px-2.5 font-bold text-emerald-400 font-mono text-[11px]">PKR {tx.amount.toLocaleString()}</td>
                                  <td className="py-2.5 px-2.5">
                                    <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                      {tx.status}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                </div>
              </div>
            );
          })()}

          {/* SUB-VIEW 2: DEDICATED RECOMMENDED JOBS PAGE */}
          {overviewSubView === 'recommendations' && (
            <div className="p-3.5 sm:p-6 bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl text-white space-y-4 shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-base sm:text-lg font-black flex items-center space-x-2 text-white">
                    <Sparkles className="w-5 h-5 text-amber-400" />
                    <span>Recommended Jobs For You</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Jobs picked based on your profile skills, past applications, and saved jobs.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-amber-400 font-bold bg-amber-400/10 px-2.5 py-1 rounded-full border border-amber-400/20">
                    {recommendedJobs.length} Matches
                  </span>
                  {onNavigateGlobalTab && (
                    <button
                      type="button"
                      onClick={() => onNavigateGlobalTab('jobs', { scrollToId: 'jobs-section' })}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>Explore All Jobs</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => changeOverviewSubView('metrics')}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
                  >
                    Back to Overview
                  </button>
                </div>
              </div>

              {recommendedJobs.length === 0 ? (
                <div className="p-8 text-center bg-slate-950 rounded-xl border border-slate-800 text-slate-400 text-xs">
                  No personalized jobs calculated yet. Add skills to your profile or save jobs from the main feed to train recommendations!
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {recommendedJobs.map(({ job, fitPercent, reasons }) => (
                    <div
                      key={`rec-full-${job.id}`}
                      className="p-4 bg-slate-950/80 border border-slate-800 hover:border-emerald-500/50 rounded-xl flex flex-col justify-between space-y-3 transition-all hover:shadow-lg group"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                            {fitPercent}% Match
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            {job.jobType} • {job.region}
                          </span>
                        </div>

                        <div>
                          <h4 className="font-bold text-sm text-white group-hover:text-emerald-400 transition-colors line-clamp-1">
                            {job.title}
                          </h4>
                          <p className="text-xs text-slate-400 font-medium">
                            {job.company} • <span className="text-slate-300">{job.city || job.region}</span>
                          </p>
                        </div>

                        <p className="text-xs font-semibold text-emerald-400 font-mono">
                          {job.salary}
                        </p>

                        <div className="text-[10px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2 flex items-center space-x-1.5">
                          <ThumbsUp className="w-3 h-3 shrink-0 text-amber-400" />
                          <span className="truncate">{reasons[0]}</span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-900 flex items-center justify-between gap-2">
                        {onToggleSaveJob && (
                          <button
                            type="button"
                            onClick={() => onToggleSaveJob(job.id)}
                            className={`p-2 rounded-lg border text-xs font-medium transition-all ${
                              savedJobIds.includes(job.id)
                                ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                            }`}
                            title="Save Job"
                          >
                            <Bookmark className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onSelectJob && onSelectJob(job)}
                          className="flex-1 py-2 px-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg text-xs font-extrabold flex items-center justify-center space-x-1 transition-all shadow-md"
                        >
                          <span>View Details</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SUB-VIEW 3: DEDICATED PAYMENT HISTORY PAGE */}
          {overviewSubView === 'history' && (
            <div className="space-y-4">
              {/* Compact Wallet Summary Strip */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-white">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <div>
                    <div className="text-[10px] uppercase font-bold text-slate-400">Available Wallet</div>
                    <div className="text-sm sm:text-base font-black font-mono text-emerald-400 tabular-nums">
                      PKR {(currentUser.walletBalance ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="border-l border-slate-800 pl-4">
                    <div className="text-[10px] uppercase font-bold text-slate-400">Held Funds</div>
                    <div className="text-sm sm:text-base font-black font-mono text-amber-300 tabular-nums">
                      PKR {displayedEscrowHeld.toLocaleString()}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('wallet');
                      setActiveNavId('mem-wallet');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Wallet &amp; Balance</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('wallet');
                      setActiveNavId('wallet-deposit');
                      setStandaloneDepositPlan(null);
                      setStandaloneDepositAmount(2500);
                      setOpenStandaloneDepositModal(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Funds</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenSubscriptionModal}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-bold text-xs cursor-pointer"
                  >
                    Plans
                  </button>
                </div>
              </div>

              <div className="p-3.5 sm:p-6 bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl text-white space-y-4 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                  <div>
                    <h3 className="text-base sm:text-lg font-black flex items-center space-x-2">
                      <History className="w-5 h-5 text-emerald-400" />
                      <span>Payment History</span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">All your payments, deposits, plan renewals, and receipts.</p>
                  </div>
                  <span className="text-xs text-emerald-400 font-bold bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/20">
                    {userTransactions.length} Payments
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-300">
                    <thead className="bg-slate-950 text-slate-400 uppercase text-[10px] font-bold border-b border-slate-800">
                      <tr>
                        <th className="py-3 px-4">Date & Time</th>
                        <th className="py-3 px-4">Type</th>
                        <th className="py-3 px-4">Item</th>
                        <th className="py-3 px-4">Amount</th>
                        <th className="py-3 px-4">Payment Method</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {userTransactions.length === 0 ? (
                        <tr><td colSpan={7} className="py-8 px-4 text-center text-slate-400">No payments yet.</td></tr>
                      ) : userTransactions.map((tx) => (
                        <tr key={tx.id} className="hover:bg-slate-800/50 transition-colors">
                          <td className="py-3.5 px-4 font-mono font-semibold text-white">{tx.dateTime}</td>
                          <td className="py-3.5 px-4 font-bold text-emerald-400">{tx.type}</td>
                          <td className="py-3.5 px-4 text-slate-300">{tx.jobTitleRef || tx.adTitleRef || (tx as any).requestedJobPurchase?.tierName || ((tx as any).requestedCampaignPurchase?.placement ? getPlacementDisplayName((tx as any).requestedCampaignPurchase.placement as AdPlacement) : null) || (tx.type === 'Subscription' ? 'Subscription' : tx.type === 'Wallet Deposit' ? 'Wallet Deposit' : '—')}</td>
                          <td className="py-3.5 px-4 font-black text-white font-mono">{tx.currency} {tx.amount.toLocaleString()}</td>
                          <td className="py-3.5 px-4 font-medium text-slate-300">{tx.paymentMethod}</td>
                          <td className="py-3.5 px-4">
                            {(() => {
                              const status = getPaymentStatusPresentation(tx.status);
                              return <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${status.className}`}>{status.label}</span>;
                            })()}
                          </td>
                          <td className="py-3.5 px-4">
                            <button type="button" onClick={() => {
                              setSelectedPaymentTransaction(tx);
                              setPaymentResubmitDraft({ transactionId: tx.transactionId || '', proofScreenshotUrl: '', senderName: tx.senderName || '', senderPhoneOrAccount: tx.senderPhoneOrAccount || '', depositBankOrWalletName: tx.depositBankOrWalletName || '', proofNote: '' });
                              setPaymentResubmitCustomFields({});
                              setPaymentResubmitMessage('');
                            }} className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-bold text-[10px] cursor-pointer">View details</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SUB-VIEW 4: DEDICATED MY PACKAGES VIEW */}
          {overviewSubView === 'packages' && (
            <div className="p-3.5 sm:p-6 bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl text-white space-y-4 shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-base sm:text-lg font-black flex items-center space-x-2 text-white">
                    <Crown className="w-5 h-5 text-amber-400" />
                    <span>My Packages &amp; Subscriptions</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    View your active subscription packages, renewal status, loyalty cycles, instant vs approval payment history, and future purchases.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenSubscriptionModal}
                    className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Crown className="w-3.5 h-3.5" />
                    <span>Buy New Package / Upgrade</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOverviewSubView('metrics')}
                    className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
                  >
                    Back to Overview
                  </button>
                </div>
              </div>

              {/* Active Plan Card */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
                  <div className="text-[10px] uppercase font-bold text-slate-400">Current Active Package</div>
                  <div className="text-base font-black text-emerald-400">{planDisplayName}</div>
                  <div className="text-xs text-slate-300">Status: <span className={membershipStatusLabel === 'Active & Verified' ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>{membershipStatusLabel}</span></div>
                  <div className="text-[11px] text-slate-400">Expiry: <span className="font-mono text-white">{expiryTimeStr}</span></div>
                </div>
                <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
                  <div className="text-[10px] uppercase font-bold text-slate-400">Renewal Cycles &amp; Auto-Renew</div>
                  <div className="text-base font-black text-indigo-400">{renewalCount === null ? '0 Cycles' : `${renewalCount} Cycles`}</div>
                  <div className="text-xs text-slate-300">Auto-Renew: <span className={currentUser.autoRenew ? 'text-emerald-300 font-bold' : 'text-slate-400'}>{currentUser.autoRenew ? 'ON (Wallet deducted automatically)' : 'OFF (Manual)'}</span></div>
                  <button type="button" onClick={onRenewSubscription} className="mt-1 px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold rounded-lg cursor-pointer">
                    {isPlanExpired ? 'Request Renewal Now' : 'Renew / Extend Now'}
                  </button>
                </div>
                <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
                  <div className="text-[10px] uppercase font-bold text-slate-400">Instant vs. Approval Status</div>
                  <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-400"/> Instant Verification Enabled</div>
                  <p className="text-[10px] text-slate-400">Packages paid via wallet balance activate instantly. Bank/JazzCash manual transfers require quick admin review.</p>
                </div>
              </div>

              {/* Available Packages to Purchase */}
              <div className="space-y-3 pt-2">
                <h4 className="text-xs font-bold text-emerald-300">Available Packages &amp; Upgrade Catalog ({renewalPackages.length})</h4>
                {renewalPackages.length === 0 ? (
                  <div className="p-4 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-400">No subscription packages loaded. Click "Buy New Package / Upgrade" to view the full catalog.</div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {renewalPackages.map((pkg: any) => (
                      <div key={pkg.id} className="p-4 bg-slate-950 border border-slate-800 hover:border-emerald-500/40 rounded-xl space-y-3 flex flex-col justify-between">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-white">{pkg.name}</span>
                            <span className="text-xs font-black font-mono text-emerald-400">PKR {Number(pkg.pricePkr || 0).toLocaleString()}</span>
                          </div>
                          <div className="text-[10px] text-slate-400">Duration: {pkg.durationDays || 30} days</div>
                          <div className="text-[11px] text-slate-300 line-clamp-2">{pkg.cvBenefitsDescription || 'Full professional package access.'}</div>
                        </div>
                        <button type="button" onClick={onOpenSubscriptionModal} className="w-full py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black rounded-lg cursor-pointer">
                          Purchase / Upgrade Package
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

        </div>
      )}

      {/* TAB 2: MY PROFILE & SECURITY */}
      {activeTab === 'profile' && (
        <div className="space-y-4 text-white">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
          
          {/* PROFILE EDIT FORM */}
          {(navigationMode === 'classic' || accountSubTab === 'profile') && (
          <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-6 space-y-4 sm:space-y-6 shadow-xl">
            <div className="border-b border-slate-800 pb-3 flex items-center justify-between">
              <div>
                <h3 className="text-base sm:text-lg font-black text-white flex items-center space-x-2">
                  <User className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400" />
                  <span>My Profile Details</span>
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">
                  Update your contact details and company representation.
                </p>
              </div>
              <span className="text-[10px] uppercase font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full">
                Active Member
              </span>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Full Name</label>
                  <input
                    type="text"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {/* FIXED EMAIL ADDRESS INPUT */}
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1 flex items-center justify-between">
                    <span>Email Address (Fixed Identity)</span>
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      value={currentUser.email}
                      disabled
                      readOnly
                      className="w-full px-3.5 py-2.5 bg-slate-950/60 border border-amber-500/30 rounded-xl text-amber-300 font-mono text-xs font-bold cursor-not-allowed opacity-90"
                    />
                    <span className="absolute right-3 top-2.5 text-[10px] font-sans font-bold bg-amber-500/20 text-amber-400 px-2 py-0.5 rounded">
                      FIXED
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Primary account identifier cannot be altered for security auditing.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={profilePhone}
                    onChange={(e) => setProfilePhone(e.target.value)}
                    placeholder="+92 300 0000000"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Company / Organization</label>
                  <input
                    type="text"
                    value={profileCompany}
                    onChange={(e) => setProfileCompany(e.target.value)}
                    placeholder="e.g. Acme Tech Solutions"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-medium"
                  />
                </div>

              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Address / Location</label>
                <input
                  type="text"
                  value={profileAddress}
                  onChange={(e) => setProfileAddress(e.target.value)}
                  placeholder="e.g. Gulberg III, Lahore, Punjab, Pakistan"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Professional Summary / Bio</label>
                <textarea
                  value={profileBio}
                  onChange={(e) => setProfileBio(e.target.value)}
                  rows={3}
                  placeholder="Tell employers or job candidates about yourself or your organization..."
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs leading-relaxed"
                />
              </div>

              <details className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <summary className="cursor-pointer text-xs font-black text-emerald-300">Additional Profile & Career Details</summary>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
                  {(['headline', 'title', 'location', 'city', 'country', 'website', 'avatarUrl', 'cvUrl', 'resumeUrl'] as const).map((field) => (
                    <label key={field} className="block text-xs font-bold text-slate-300">
                      {({ headline: 'Professional Headline', title: 'Professional Title', location: 'Location', city: 'City', country: 'Country', website: 'Website', avatarUrl: 'Profile Image URL', cvUrl: 'CV URL', resumeUrl: 'Resume URL' } as Record<string, string>)[field]}
                      <input value={String(profileExtendedFields[field] || '')} onChange={(e) => setProfileExtendedFields((prev) => ({ ...prev, [field]: e.target.value }))} className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white text-xs font-normal" />
                    </label>
                  ))}
                  <label className="block text-xs font-bold text-slate-300 sm:col-span-2">Skills (comma-separated)
                    <input value={String(profileExtendedFields.skills || '')} onChange={(e) => setProfileExtendedFields((prev) => ({ ...prev, skills: e.target.value }))} placeholder="e.g. React, Communication, Project Management" className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white text-xs font-normal" />
                  </label>
                  {(['preferences', 'experience', 'education', 'socialLinks'] as const).map((field) => (
                    <label key={field} className="block text-xs font-bold text-slate-300 sm:col-span-2">
                      {field === 'socialLinks' ? 'Social Links (JSON object)' : field[0].toUpperCase() + field.slice(1) + (field === 'experience' || field === 'education' ? ' (JSON array)' : ' (JSON object)')}
                      <textarea rows={3} value={String(profileExtendedFields[field] || '')} onChange={(e) => setProfileExtendedFields((prev) => ({ ...prev, [field]: e.target.value }))} className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white text-xs font-mono" />
                    </label>
                  ))}
                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs text-slate-300">
                    <div className="flex items-center justify-between gap-3"><span>Email / in-app notification preference</span><strong>{typeof profileExtendedFields.notificationsEnabled === 'boolean' ? (profileExtendedFields.notificationsEnabled ? 'Enabled' : 'Disabled') : 'Not recorded'}</strong></div>
                    <div className="flex items-center justify-between gap-3 mt-2"><span>WhatsApp alert preference</span><strong>{typeof profileExtendedFields.whatsappAlertsEnabled === 'boolean' ? (profileExtendedFields.whatsappAlertsEnabled ? 'Enabled' : 'Disabled') : 'Not recorded'}</strong></div>
                  </div>
                </div>
                <p className="text-[10px] text-amber-300/80 mt-3">These legacy preference values are displayed read-only. The current notification delivery routes do not enforce them, so changing them here would incorrectly suggest that email or WhatsApp delivery is controlled by these switches. Other profile fields are saved through the authenticated API; account permissions, wallet, membership, and verification fields remain protected.</p>
              </details>

              <div className="pt-2">
                <button
                  type="submit"
                  className="px-6 py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-black text-xs shadow-lg shadow-emerald-500/20 hover:scale-105 transition-all cursor-pointer"
                >
                  Save Profile Changes
                </button>
              </div>
            </form>
          </div>
          )}

          {/* CHANGE PASSWORD & SECURITY FORM */}
          {(navigationMode === 'classic' || accountSubTab === 'security') && (
          <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-6 space-y-4 sm:space-y-6 shadow-xl">
            <div className="border-b border-slate-800 pb-3">
              <h3 className="text-base sm:text-lg font-black text-white flex items-center space-x-2">
                <Key className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400" />
                <span>Security & Change Password</span>
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">
                Update your login password securely.
              </p>
            </div>

            <form onSubmit={handleChangePasswordSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Current Password</label>
                <input
                  type="password"
                  value={currentPasswordInput}
                  onChange={(e) => setCurrentPasswordInput(e.target.value)}
                  required
                  placeholder="Enter your current password"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">New Password</label>
                <input
                  type="password"
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  required
                  placeholder="Minimum 6 characters"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Confirm New Password</label>
                <input
                  type="password"
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  required
                  placeholder="Re-enter new password"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-mono"
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 cursor-pointer"
                >
                  Update Password Now
                </button>
              </div>
            </form>
          </div>
          )}

          {/* EMPLOYER BUSINESS VERIFICATION (KYC) CARD */}
          {(navigationMode === 'classic' || accountSubTab === 'profile') && currentUser.role === 'Employer/Job Poster' && (
            <div id="employer-kyc-section" className="lg:col-span-12 scroll-mt-24 bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-6 space-y-4 shadow-xl">
              <div className="border-b border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base sm:text-lg font-black text-white flex items-center space-x-2">
                    <ShieldCheck className="w-5 h-5 text-emerald-400" />
                    <span>Employer Business Verification (KYC)</span>
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">
                    Verify your business identity to display the Verified Employer badge and build trust with job seekers.
                  </p>
                </div>
                {myKycRequest && (
                  <span className={`text-[10px] uppercase font-bold px-2.5 py-1 rounded-full border ${
                    myKycRequest.status === 'Verified'
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                      : myKycRequest.status === 'Rejected'
                      ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                      : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                  }`}>
                    {myKycRequest.status === 'Verified' ? '✓ Verified Employer' : myKycRequest.status === 'Rejected' ? '✕ Verification Rejected' : '⏳ Pending Approval'}
                  </span>
                )}
              </div>

              {isLoadingKyc ? (
                <div className="flex items-center space-x-2 py-4 text-xs text-slate-400">
                  <Clock className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>Loading KYC verification details...</span>
                </div>
              ) : myKycRequest?.status === 'Verified' ? (
                <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-4 space-y-2">
                  <div className="flex items-center space-x-2 text-emerald-400 font-bold text-sm">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                    <span>Your Organization is Fully Verified!</span>
                  </div>
                  <p className="text-xs text-slate-300">
                    Your official verification badge is active on all your job postings.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs text-slate-300 border-t border-emerald-500/20">
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-bold">Company</span>
                      <span className="font-semibold">{myKycRequest.companyName}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-bold">NTN / Tax #</span>
                      <span className="font-mono font-semibold">{myKycRequest.ntnOrTaxNumber}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-bold">Verified Date</span>
                      <span className="font-semibold">{myKycRequest.verifiedAt ? new Date(myKycRequest.verifiedAt).toLocaleDateString() : 'Active'}</span>
                    </div>
                  </div>
                </div>
              ) : myKycRequest?.status === 'Pending' ? (
                <div className="bg-amber-950/30 border border-amber-500/30 rounded-xl p-4 space-y-2">
                  <div className="flex items-center space-x-2 text-amber-400 font-bold text-sm">
                    <Clock className="w-5 h-5 text-amber-400" />
                    <span>Verification Request Under Administrative Review</span>
                  </div>
                  <p className="text-xs text-slate-300">
                    Your business documents and NTN registration details are currently being processed by our compliance team. You will be notified once reviewed.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs text-slate-300 border-t border-amber-500/20">
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-bold">Submitted Company</span>
                      <span className="font-semibold">{myKycRequest.companyName}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-bold">NTN / Tax #</span>
                      <span className="font-mono font-semibold">{myKycRequest.ntnOrTaxNumber}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-bold">Status</span>
                      <span className="font-semibold text-amber-400">Pending Review</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {myKycRequest?.status === 'Rejected' && (
                    <div className="bg-rose-950/30 border border-rose-500/30 rounded-xl p-4 space-y-1 text-xs">
                      <div className="flex items-center space-x-2 text-rose-400 font-bold">
                        <AlertCircle className="w-4 h-4 text-rose-400" />
                        <span>Previous Verification Request Rejected</span>
                      </div>
                      <p className="text-slate-300">
                        Reason: <span className="text-rose-300 font-medium">{myKycRequest.rejectionReason || 'Required business tax or company document verification failed.'}</span>
                      </p>
                      <p className="text-slate-400 text-[11px] pt-1">
                        Please review your details below and resubmit with valid verification information.
                      </p>
                    </div>
                  )}

                  {kycSubmitStatus && (
                    <div className={`p-3.5 rounded-xl border text-xs font-medium flex items-center space-x-2 ${
                      kycSubmitStatus.type === 'success'
                        ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                        : 'bg-rose-950/50 border-rose-500/40 text-rose-300'
                    }`}>
                      {kycSubmitStatus.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> : <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />}
                      <span>{kycSubmitStatus.message}</span>
                    </div>
                  )}

                  <form onSubmit={handleKycSubmit} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-slate-300 mb-1">Company / Business Name *</label>
                        <input
                          type="text"
                          value={kycCompany}
                          onChange={(e) => setKycCompany(e.target.value)}
                          required
                          placeholder="Registered Organization Name"
                          className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-medium focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-300 mb-1">Contact Person *</label>
                        <input
                          type="text"
                          value={kycContact}
                          onChange={(e) => setKycContact(e.target.value)}
                          required
                          placeholder="Authorized Representative Name"
                          className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-medium focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-300 mb-1">Contact Phone *</label>
                        <input
                          type="text"
                          value={kycPhone}
                          onChange={(e) => setKycPhone(e.target.value)}
                          required
                          placeholder="+92 300 1234567"
                          className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-mono focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-slate-300 mb-1">NTN / Tax ID Number *</label>
                        <input
                          type="text"
                          value={kycNtn}
                          onChange={(e) => setKycNtn(e.target.value)}
                          required
                          placeholder="e.g. 1234567-8"
                          className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-mono focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-300 mb-1">Company Website *</label>
                        <input
                          type="url"
                          value={kycWebsite}
                          onChange={(e) => setKycWebsite(e.target.value)}
                          required
                          placeholder="https://company.com"
                          className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-medium focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-300 mb-1">SECP Reg # (Optional)</label>
                        <input
                          type="text"
                          value={kycSecp}
                          onChange={(e) => setKycSecp(e.target.value)}
                          placeholder="e.g. 0012345"
                          className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-mono focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-300 mb-1">Official Document URL (Optional)</label>
                      <input
                        type="url"
                        value={kycDocUrl}
                        onChange={(e) => setKycDocUrl(e.target.value)}
                        placeholder="https://drive.google.com/... or https://company.com/ntn.pdf"
                        className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-mono focus:ring-2 focus:ring-emerald-500"
                      />
                      <p className="text-[10px] text-slate-500 mt-1">
                        Link to SECP Registration, FBR NTN Certificate, or Business Incorporation Certificate.
                      </p>
                    </div>

                    <div className="pt-2">
                      <button
                        type="submit"
                        disabled={isSubmittingKyc}
                        className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-black text-xs shadow-lg shadow-emerald-500/20 hover:scale-105 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center space-x-2"
                      >
                        {isSubmittingKyc && <Clock className="w-3.5 h-3.5 animate-spin text-slate-950" />}
                        <span>{isSubmittingKyc ? 'Submitting Verification...' : 'Submit Verification Request'}</span>
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}

          </div>
        </div>
      )}

      {/* TAB 3: JOB CENTER — SUBMITTED APPLICATIONS, SAVED JOBS, ALERTS & DOCUMENTS */}
      {activeTab === 'applications' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-6 text-white space-y-4 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <h3 className="text-base sm:text-lg font-black flex items-center space-x-2">
                <FileText className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400" />
                <span>Job Center & Career Management</span>
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">
                Track submitted job applications, your saved job watchlist, customized job alerts, and uploaded CV documents.
              </p>
            </div>
          </div>

          {/* Classic mode keeps the legacy in-page tabs; Professional mode uses the sidebar sub-navigation. */}
          {navigationMode === 'classic' && (
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 border-b border-slate-800 pb-3">
            <button
              onClick={() => setAppSubTab('submitted')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                appSubTab === 'submitted'
                  ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20 font-black'
                  : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Submitted Applications ({myApplications.length})</span>
            </button>

            <button
              onClick={() => setAppSubTab('saved')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                appSubTab === 'saved'
                  ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20 font-black'
                  : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>Saved Jobs ({savedJobsList.length || savedJobIds.length})</span>
            </button>

            <button
              onClick={() => setAppSubTab('alerts')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                appSubTab === 'alerts'
                  ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20 font-black'
                  : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Job Alerts ({jobAlerts.length})</span>
            </button>

            <button
              onClick={() => setAppSubTab('documents')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                appSubTab === 'documents'
                  ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20 font-black'
                  : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              <FileText className="w-3.5 h-3.5 text-teal-400" />
              <span>My Documents & CV ({userDocuments.length})</span>
            </button>
          </div>
          )}

          {/* SUB-TAB 1: SUBMITTED JOB APPLICATIONS */}
          {appSubTab === 'submitted' && (
            <div className="space-y-3">
              {myApplications.length === 0 ? (
                <div className="p-10 text-center bg-slate-950 border border-slate-800 rounded-xl text-slate-500 italic space-y-2">
                  <p className="font-bold text-slate-400 text-sm">No job applications submitted yet.</p>
                  <p className="text-xs">Browse the live job board and click "Apply Now" to submit your CV and application!</p>
                </div>
              ) : (
                <div className="bg-slate-950 border border-slate-800 rounded-xl overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-300">
                    <thead className="bg-slate-900 uppercase text-[10px] text-slate-400 font-bold border-b border-slate-800">
                      <tr>
                        <th className="p-3.5">Job Title & Company</th>
                        <th className="p-3.5">Applied Timestamp</th>
                        <th className="p-3.5">Application Status</th>
                        <th className="p-3.5">Application / Plan</th>
                        <th className="p-3.5">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {myApplications.map((app) => {
                        const appStatus = String(app.status || 'Applied');
                        const normalizedStatus = appStatus.toLowerCase();
                        const statusClass = normalizedStatus.includes('reject') ? 'bg-rose-500/20 text-rose-300 border-rose-500/30' : ['shortlisted', 'accepted', 'hired'].some((status) => normalizedStatus.includes(status)) ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30';
                        return (
                          <tr key={app.id} className="hover:bg-slate-900/50">
                            <td className="p-3.5"><div className="font-bold text-white text-sm">{app.jobTitle || 'Job title unavailable'}</div><div className="text-slate-400 text-xs">{app.companyName || 'Company unavailable'}</div></td>
                            <td className="p-3.5 font-mono text-slate-300">{app.appliedAt || 'Not recorded'}</td>
                            <td className="p-3.5 font-bold"><span className={`px-2.5 py-1 rounded-full border text-[11px] ${statusClass}`}>{appStatus}</span></td>
                            <td className="p-3.5"><span className="px-2.5 py-1 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-bold text-[10px]">{app.paymentStatus || 'Not applicable'}</span></td>
                            <td className="p-3.5"><button type="button" onClick={() => setSelectedApplication(app)} className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-bold text-[10px] whitespace-nowrap">View details</button></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {selectedApplication && (
            <div className="fixed inset-0 z-[75] flex items-center justify-center p-3 sm:p-6 bg-slate-950/85 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Submitted application details">
              <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl p-4 sm:p-6 space-y-4 shadow-2xl">
                <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3"><div><h3 className="text-base sm:text-lg font-black text-white">Your Submitted Application</h3><p className="text-xs text-slate-400 mt-1">{selectedApplication.jobTitle} · {selectedApplication.companyName}</p></div><button type="button" onClick={() => setSelectedApplication(null)} className="p-2 rounded-lg bg-slate-800 text-slate-300 hover:text-white" aria-label="Close application details"><X className="w-4 h-4" /></button></div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">{[['Application ID', selectedApplication.id], ['Job ID', selectedApplication.jobId], ['Submitted', selectedApplication.appliedAt], ['Current status', selectedApplication.status], ['Applicant name', selectedApplication.applicantName], ['Email', selectedApplication.applicantEmail], ['Phone', selectedApplication.applicantPhone], ['Application / plan payment', selectedApplication.paymentStatus || 'Not applicable']].filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '').map(([label, value]) => <div key={label} className="p-3 bg-slate-950 border border-slate-800 rounded-xl min-w-0"><div className="text-[10px] uppercase tracking-wide text-slate-500 font-bold mb-1">{label}</div><div className="text-slate-200 break-words">{String(value)}</div></div>)}</div>
                {selectedApplication.coverLetter && <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl space-y-1"><div className="text-[10px] uppercase tracking-wide text-slate-500 font-bold">Submitted cover letter</div><p className="text-xs text-slate-200 whitespace-pre-wrap break-words">{selectedApplication.coverLetter}</p></div>}
                {Object.entries((selectedApplication as any).answers || {}).length > 0 && <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl space-y-2"><div className="text-[10px] uppercase tracking-wide text-slate-500 font-bold">Submitted answers</div>{Object.entries((selectedApplication as any).answers || {}).map(([question, answer]) => <div key={question} className="text-xs text-slate-200 break-words"><span className="text-slate-400 font-semibold">{question}: </span>{typeof answer === 'string' ? answer : JSON.stringify(answer)}</div>)}</div>}
                {(selectedApplication as any).cvFileUrl && <a href={(selectedApplication as any).cvFileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-bold"><FileText className="w-3.5 h-3.5" />Open submitted CV / Resume</a>}
                <div className="flex justify-end"><button type="button" onClick={() => setSelectedApplication(null)} className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold">Close details</button></div>
              </div>
            </div>
          )}

          {/* SUB-TAB 2: SAVED JOBS WATCHLIST */}
          {appSubTab === 'saved' && (
            <div className="space-y-3">
              {savedJobIds.length === 0 && savedJobsList.length === 0 ? (
                <div className="p-10 text-center bg-slate-950 border border-slate-800 rounded-xl text-slate-500 italic space-y-2">
                  <p className="font-bold text-slate-400 text-sm">No saved jobs in your watchlist yet.</p>
                  <p className="text-xs">Click the bookmark icon on any job card from the main feed to pin it here!</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {(savedJobsList.length > 0
                    ? savedJobsList
                    : allJobs.filter((j) => savedJobIds.includes(j.id))
                  ).map((sj: any) => (
                    <div key={sj.id} className="p-3.5 bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-xl flex flex-col justify-between space-y-3 text-xs">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                            Saved Job
                          </span>
                          <span className="text-[10px] text-slate-400">{sj.jobType || 'Remote'}</span>
                        </div>
                        <div className="font-bold text-white text-sm truncate">{sj.title || sj.id}</div>
                        <div className="text-[11px] text-slate-400 truncate">{sj.company || 'Direct Employer'} {sj.city ? `• ${sj.city}` : ''}</div>
                        {sj.salary && <div className="text-emerald-400 font-mono font-bold text-[11px]">{sj.salary}</div>}
                      </div>

                      <div className="pt-2 border-t border-slate-900 flex items-center gap-2">
                        {onToggleSaveJob && (
                          <button
                            type="button"
                            onClick={() => onToggleSaveJob(sj.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-[10px] font-bold shrink-0 cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (onSelectJob) {
                              const found = allJobs.find((j) => String(j.id) === String(sj.id)) || sj;
                              onSelectJob(found);
                            }
                          }}
                          className="flex-1 py-1.5 px-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg text-xs font-black flex items-center justify-center space-x-1 transition-all"
                        >
                          <span>View Details</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB 3: MY JOB ALERTS */}
          {appSubTab === 'alerts' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 bg-slate-950 border border-slate-800 rounded-xl p-3.5 sm:p-5 space-y-3">
                <div className="border-b border-slate-800 pb-2">
                  <h4 className="font-bold text-sm text-white flex items-center space-x-1.5">
                    <Plus className="w-4 h-4 text-emerald-400" />
                    <span>Create New Job Alert</span>
                  </h4>
                  <p className="text-[11px] text-slate-400 mt-0.5">Receive instant matching openings in your email inbox.</p>
                </div>

                {onCreateJobAlert && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!alertKeyword.trim() && !alertCity.trim()) return;
                      const ok = await onCreateJobAlert({
                        keyword: alertKeyword.trim() || undefined,
                        city: alertCity.trim() || undefined,
                        jobType: alertJobType,
                        frequency: alertFrequency,
                        email: currentUser.email
                      });
                      if (ok) {
                        setAlertKeyword('');
                        setAlertCity('');
                      }
                    }}
                    className="space-y-2.5 text-xs"
                  >
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">Target Keyword / Role</label>
                      <input
                        type="text"
                        value={alertKeyword}
                        onChange={(e) => setAlertKeyword(e.target.value)}
                        placeholder="e.g. React Developer, Account Officer"
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">City / Region Filter</label>
                      <input
                        type="text"
                        value={alertCity}
                        onChange={(e) => setAlertCity(e.target.value)}
                        placeholder="e.g. Lahore, Islamabad, Karachi"
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">Work Type</label>
                        <select
                          value={alertJobType}
                          onChange={(e) => setAlertJobType(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs"
                        >
                          <option value="Remote">Remote</option>
                          <option value="Hybrid">Hybrid</option>
                          <option value="On-site">On-site</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">Frequency</label>
                        <select
                          value={alertFrequency}
                          onChange={(e) => setAlertFrequency(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs"
                        >
                          <option value="instant">Instant Alerts</option>
                          <option value="daily">Daily Digest</option>
                          <option value="weekly">Weekly Round-up</option>
                        </select>
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="w-full py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer shadow-md transition-all active:scale-95"
                    >
                      + Save & Activate Alert
                    </button>
                  </form>
                )}
              </div>

              <div className="lg:col-span-7 bg-slate-950 border border-slate-800 rounded-xl p-3.5 sm:p-5 space-y-3">
                <div className="border-b border-slate-800 pb-2 flex items-center justify-between">
                  <h4 className="font-bold text-sm text-white">Active Subscribed Alerts ({jobAlerts.length})</h4>
                  <span className="text-[10px] text-slate-400">Direct Notification Engine</span>
                </div>

                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {jobAlerts.length === 0 ? (
                    <p className="text-xs text-slate-400 italic py-6 text-center">No active job alerts configured yet.</p>
                  ) : (
                    jobAlerts.map((al: any) => (
                      <div key={al.id} className="p-3 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate text-xs sm:text-sm">
                            {al.keyword || 'All Target Roles'} {al.city ? `• ${al.city}` : ''}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Work: {al.jobType || 'Any'} • Schedule: {al.frequency || 'daily'}
                          </div>
                        </div>
                        {onDeleteJobAlert && (
                          <button
                            type="button"
                            onClick={() => onDeleteJobAlert(al.id)}
                            className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-[10px] font-bold shrink-0 cursor-pointer"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* SUB-TAB 4: MY DOCUMENTS & CV */}
          {appSubTab === 'documents' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 bg-slate-950 border border-slate-800 rounded-xl p-3.5 sm:p-5 space-y-3">
                <div className="border-b border-slate-800 pb-2">
                  <h4 className="font-bold text-sm text-white flex items-center space-x-1.5">
                    <FileText className="w-4 h-4 text-teal-400" />
                    <span>Upload New Career Document</span>
                  </h4>
                  <p className="text-[11px] text-slate-400 mt-0.5">Store resumes, certificates, and cover letters for 1-click applications.</p>
                </div>

                {onAddDocument && (
                  <div className="space-y-3 text-xs">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">Document Title (Optional)</label>
                      <input
                        type="text"
                        value={docTitle}
                        onChange={(e) => setDocTitle(e.target.value)}
                        placeholder="e.g. Senior Frontend Resume 2026"
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">Document Category</label>
                      <select
                        value={docType}
                        onChange={(e) => setDocType(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs"
                      >
                        <option value="CV">CV / Resume</option>
                        <option value="Cover Letter">Cover Letter</option>
                        <option value="Certificate">Certificate / Degree</option>
                      </select>
                    </div>

                    <label className="block w-full py-3 px-3 text-center rounded-xl bg-teal-500/20 hover:bg-teal-500/30 text-teal-300 border border-teal-500/40 font-bold text-xs cursor-pointer transition-all active:scale-95 shadow-md">
                      {docUploading ? 'Uploading Document...' : '+ Choose PDF / DOC / DOCX File'}
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx"
                        className="hidden"
                        disabled={docUploading}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          setDocUploading(true);
                          try {
                            await onAddDocument(file, docTitle.trim() || file.name, docType);
                            setDocTitle('');
                          } finally {
                            setDocUploading(false);
                            e.target.value = '';
                          }
                        }}
                      />
                    </label>
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 bg-slate-950 border border-slate-800 rounded-xl p-3.5 sm:p-5 space-y-3">
                <div className="border-b border-slate-800 pb-2 flex items-center justify-between">
                  <h4 className="font-bold text-sm text-white">Stored Career Documents ({userDocuments.length})</h4>
                  <span className="text-[10px] text-slate-400">Vault & Cloud Documents</span>
                </div>

                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {userDocuments.length === 0 ? (
                    <p className="text-xs text-slate-400 italic py-6 text-center">No uploaded documents in your vault yet.</p>
                  ) : (
                    userDocuments.map((doc: any) => (
                      <div key={doc.id} className="p-3 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate text-xs sm:text-sm">{doc.title || doc.fileName || doc.id}</div>
                          <div className="text-[11px] text-slate-400 truncate mt-0.5">
                            Type: <span className="text-teal-400 font-semibold">{doc.type || 'CV'}</span> {doc.fileName ? `• ${doc.fileName}` : ''}
                          </div>
                        </div>
                        {onDeleteDocument && (
                          <button
                            type="button"
                            onClick={() => onDeleteDocument(doc.id)}
                            className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-[10px] font-bold shrink-0 cursor-pointer"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

        </div>
      )}

      {/* TAB 4: POST NEW JOB FORM */}
      {activeTab === 'post-job' && (
        <form onSubmit={handleJobSubmitInitiate} className="bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-8 space-y-4 sm:space-y-6 text-white max-w-4xl shadow-2xl">
          <div className="border-b border-slate-800 pb-3 sm:pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
            <div>
              <h3 className="text-base sm:text-xl font-black text-white flex items-center space-x-2">
                <Briefcase className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400" />
                <span>Create Detailed Job Post</span>
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 sm:mt-1">
                Post corporate openings, public sector government positions, or newspaper classified clipping ads.
              </p>
            </div>
            <span className="text-[11px] sm:text-xs bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-bold px-2.5 sm:px-3.5 py-1 sm:py-1.5 rounded-full self-start sm:self-auto font-mono tabular-nums">
              {lockedJobPurchase
                ? `Escrow Reserved: PKR ${Math.max(0, Number(lockedJobPurchase.escrowAmount || (lockedJobPurchase as any).jobPurchaseSnapshot?.totalCostPkr || 0)).toLocaleString()}`
                : isCalculatingFee
                ? 'Calculating Fee...'
                : calculationError || calculatedPostingFee === null
                ? 'Fee Unavailable'
                : calculatedPostingFee === 0
                ? 'Posting Fee: FREE'
                : `Posting Fee: PKR ${calculatedPostingFee.toLocaleString()}`}
            </span>
          </div>

          {lockedJobPurchase && (
            <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-400/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs font-black text-sky-300 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Completing Paid Job Package: {(lockedJobPurchase as any).jobPurchaseSnapshot?.tierName || 'Reserved Job Tier'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-snug">
                  PKR {Math.max(0, Number(lockedJobPurchase.escrowAmount || (lockedJobPurchase as any).jobPurchaseSnapshot?.totalCostPkr || 0)).toLocaleString()} is already reserved in escrow. Tier selection is locked and no second payment will be requested.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLockedJobPurchase(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Release &amp; Post Normally
              </button>
            </div>
          )}

          {/* SECTION 1: SECTOR & CATEGORY SELECTION - 2x2 on Mobile */}
          <div className="space-y-1.5 sm:space-y-2">
            <label className="block text-[11px] sm:text-xs font-bold text-slate-300 uppercase tracking-wider">
              1. Select Job Sector / Category
            </label>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
              {[
                { id: 'Private Corporate', label: 'Corporate / Private', desc: 'Standard company roles', icon: '🏢' },
                { id: 'Government Sector', label: 'Government / FPSC', desc: 'Public sector & BPS scales', icon: '🏛️' },
                { id: 'Newspaper Classified', label: 'Newspaper Clipping', desc: 'Classified ad with image', icon: '📰' },
                { id: 'International Remote', label: 'Global Remote', desc: 'Overseas & relocation', icon: '🌐' }
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setJobCategory(cat.id as any);
                    if (cat.id === 'Government Sector') {
                      setRegion('Pakistan');
                      setCurrency('PKR');
                    } else if (cat.id === 'International Remote') {
                      setRegion('Global');
                      setCurrency('USD');
                    }
                  }}
                  className={`p-2.5 sm:p-3.5 rounded-lg sm:rounded-xl border text-left transition-all cursor-pointer ${
                    jobCategory === cat.id
                      ? 'bg-emerald-500/10 border-emerald-500 text-white shadow-md sm:shadow-lg shadow-emerald-500/10'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="text-base sm:text-xl mb-0.5 sm:mb-1">{cat.icon}</div>
                  <div className="font-bold text-[11px] sm:text-xs text-white truncate">{cat.label}</div>
                  <div className="text-[9px] sm:text-[10px] text-slate-400 mt-0.5 truncate">{cat.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* SECTION 2: CONDITIONAL GOVERNMENT SECTOR FIELDS */}
          {jobCategory === 'Government Sector' && (
            <div className="p-4 sm:p-5 bg-amber-950/20 border border-amber-500/30 rounded-2xl space-y-4">
              <div className="flex items-center space-x-2 text-amber-400 font-bold text-xs uppercase tracking-wider">
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                <span>Government Sector & Public Scale Configuration</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Ministry / Department</label>
                  <select
                    value={govtDeptPreset}
                    onChange={(e) => setGovtDeptPreset(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white"
                  >
                    {GOVT_DEPT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                  {govtDeptPreset === 'Other (Manual Entry)' && (
                    <input
                      type="text"
                      required
                      value={customGovtDept}
                      onChange={(e) => setCustomGovtDept(e.target.value)}
                      placeholder="Type custom Ministry / Dept name..."
                      className="w-full mt-2 px-3 py-2 bg-slate-950 border border-amber-500/50 rounded-lg text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Pay Scale (BPS Scale)</label>
                  <select
                    value={govtScalePreset}
                    onChange={(e) => setGovtScalePreset(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white"
                  >
                    {GOVT_SCALE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                  {govtScalePreset === 'Other (Manual Entry)' && (
                    <input
                      type="text"
                      required
                      value={customGovtScale}
                      onChange={(e) => setCustomGovtScale(e.target.value)}
                      placeholder="Type custom Pay Scale (e.g. BPS-17 or Contract)..."
                      className="w-full mt-2 px-3 py-2 bg-slate-950 border border-amber-500/50 rounded-lg text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Public Sector Cadre</label>
                  <select
                    value={govtCadrePreset}
                    onChange={(e) => setGovtCadrePreset(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white"
                  >
                    {GOVT_CADRE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                  {govtCadrePreset === 'Other (Manual Entry)' && (
                    <input
                      type="text"
                      required
                      value={customGovtCadre}
                      onChange={(e) => setCustomGovtCadre(e.target.value)}
                      placeholder="Type custom Public Sector Cadre..."
                      className="w-full mt-2 px-3 py-2 bg-slate-950 border border-amber-500/50 rounded-lg text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                    />
                  )}
                </div>
              </div>
            </div>
          )}

          {/* SECTION 3: CONDITIONAL NEWSPAPER AD CLIPPING FIELDS */}
          {jobCategory === 'Newspaper Classified' && (
            <div className="p-4 sm:p-5 bg-teal-950/20 border border-teal-500/30 rounded-2xl space-y-4">
              <div className="flex items-center space-x-2 text-teal-300 font-bold text-xs uppercase tracking-wider">
                <FileText className="w-4 h-4 text-teal-400" />
                <span>Newspaper Classified Advertisement Details</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Newspaper Name</label>
                  <select
                    value={newspaperPreset}
                    onChange={(e) => setNewspaperPreset(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white"
                  >
                    {NEWSPAPER_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                  {newspaperPreset === 'Other (Manual Entry)' && (
                    <input
                      type="text"
                      required
                      value={customNewspaper}
                      onChange={(e) => setCustomNewspaper(e.target.value)}
                      placeholder="Type custom Newspaper name..."
                      className="w-full mt-2 px-3 py-2 bg-slate-950 border border-teal-500/50 rounded-lg text-white text-xs placeholder-slate-500 focus:outline-none focus:border-teal-400"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Publication Date</label>
                  <input
                    type="date"
                    value={newspaperDate}
                    onChange={(e) => setNewspaperDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Clipping Image URL (Optional)</label>
                  <input
                    type="url"
                    value={clippingImageUrl}
                    onChange={(e) => setClippingImageUrl(e.target.value)}
                    placeholder="https://... image link"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* SECTION 4: BASIC JOB INFORMATION */}
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Job Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Senior Accounts Officer or Full Stack Engineer"
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 bg-slate-950 border border-slate-800 rounded-lg sm:rounded-xl text-white text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Organization / Company Name *</label>
                <input
                  type="text"
                  required
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="Company or Recruiting Agency"
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 bg-slate-950 border border-slate-800 rounded-lg sm:rounded-xl text-white text-xs sm:text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-4">
              <div>
                <label className="block text-[11px] sm:text-xs font-bold text-slate-300 mb-1 truncate">Job Arrangement</label>
                <select
                  value={jobType}
                  onChange={(e) => setJobType(e.target.value as any)}
                  className="w-full px-2 sm:px-3.5 py-1.5 sm:py-2.5 bg-slate-950 border border-slate-800 rounded-lg sm:rounded-xl text-white text-xs sm:text-sm"
                >
                  <option value="Remote">100% Remote</option>
                  <option value="Hybrid">Hybrid</option>
                  <option value="On-site">On-site</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] sm:text-xs font-bold text-slate-300 mb-1 truncate">Target Region</label>
                <select
                  value={region}
                  onChange={(e) => setRegion(e.target.value as any)}
                  className="w-full px-2 sm:px-3.5 py-1.5 sm:py-2.5 bg-slate-950 border border-slate-800 rounded-lg sm:rounded-xl text-white text-xs sm:text-sm"
                >
                  <option value="Pakistan">🇵🇰 Pakistan</option>
                  <option value="Global">🌐 Global Remote</option>
                  <option value="US">🇺🇸 United States</option>
                  <option value="UK">🇬🇧 United Kingdom</option>
                  <option value="UAE">🇦🇪 UAE</option>
                  <option value="Saudi Arabia">🇸🇦 Saudi Arabia</option>
                  <option value="Canada">🇨🇦 Canada</option>
                  <option value="Europe">🇪🇺 Europe</option>
                  <option value="Australia">🇦🇺 Australia</option>
                </select>
              </div>

              <div className="col-span-2 sm:col-span-1">
                <label className="block text-[11px] sm:text-xs font-bold text-slate-300 mb-1 truncate">Discipline / Sector</label>
                <select
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full px-2 sm:px-3.5 py-1.5 sm:py-2.5 bg-slate-950 border border-slate-800 rounded-lg sm:rounded-xl text-white text-xs sm:text-sm"
                >
                  <option value="Software Development">Software & Technology</option>
                  <option value="Public Administration">Public Administration / Govt</option>
                  <option value="Finance & Accounts">Finance & Accounts</option>
                  <option value="Healthcare">Healthcare & Medicine</option>
                  <option value="Education">Education & Academia</option>
                  <option value="Operations & Logistics">Operations & Logistics</option>
                  <option value="Marketing & Sales">Marketing & Digital Media</option>
                  <option value="Engineering & Construction">Engineering & Construction</option>
                </select>
              </div>
            </div>

            {/* PAKISTAN SUB-DISTRICT UNLOCKED LOCATION SELECTOR - 2 cols on mobile */}
            {region === 'Pakistan' && (
              <div className="p-3 sm:p-4 bg-slate-950 rounded-xl border border-emerald-500/30 space-y-2.5 sm:space-y-3">
                <span className="text-[11px] sm:text-xs font-bold text-emerald-400 uppercase tracking-wider block">
                  🇵🇰 Detailed Location Mapping (Pakistan Sub-Districts)
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
                  <div>
                    <label className="block text-[10px] sm:text-xs text-slate-400 mb-1 truncate">Province</label>
                    <select
                      value={province}
                      onChange={(e) => {
                        setProvince(e.target.value);
                        const p = (PAKISTAN_LOCATIONS || []).find((loc) => loc && loc.province === e.target.value);
                        if (p && Array.isArray(p.cities) && p.cities.length) {
                          setCity(p.cities[0].name);
                          setDistrict(p.cities[0].districts[0] || '');
                        }
                      }}
                      className="w-full px-2 sm:px-3 py-1.5 sm:py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs"
                    >
                      {(PAKISTAN_LOCATIONS || []).map((p) => (
                        <option key={p.province} value={p.province}>{p.province}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] sm:text-xs text-slate-400 mb-1 truncate">City</label>
                    <select
                      value={city}
                      onChange={(e) => {
                        setCity(e.target.value);
                        const c = (formCities || []).find((ci) => ci && ci.name === e.target.value);
                        if (c && Array.isArray(c.districts) && c.districts.length) {
                          setDistrict(c.districts[0]);
                        }
                      }}
                      className="w-full px-2 sm:px-3 py-1.5 sm:py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs"
                    >
                      {(formCities || []).map((c) => (
                        <option key={c.name} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-[10px] sm:text-xs text-slate-400 mb-1 truncate">Sub-District / Area</label>
                    <select
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      className="w-full px-2 sm:px-3 py-1.5 sm:py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs"
                    >
                      {formDistricts.map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* SALARY & CURRENCY SELECTION - 2 cols on mobile */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-4">
              <div>
                <label className="block text-[11px] sm:text-xs font-bold text-slate-300 mb-1 truncate">Currency</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as Currency)}
                  className="w-full px-2 sm:px-3.5 py-1.5 sm:py-2.5 bg-slate-950 border border-slate-800 rounded-lg sm:rounded-xl text-white text-xs sm:text-sm font-bold"
                >
                  <option value="PKR">PKR (₨ Rupee)</option>
                  <option value="USD">USD ($ USA)</option>
                  <option value="GBP">GBP (£ UK)</option>
                  <option value="EUR">EUR (€ Europe)</option>
                  <option value="AED">AED (Dirham)</option>
                  <option value="SAR">SAR (Riyal)</option>
                  <option value="CAD">CAD ($ Canada)</option>
                  <option value="AUD">AUD ($ Australia)</option>
                </select>
              </div>

              <div className="col-span-1 sm:col-span-2">
                <label className="block text-[11px] sm:text-xs font-bold text-slate-300 mb-1 truncate">Salary Range / Package</label>
                <input
                  type="text"
                  value={salary}
                  onChange={(e) => setSalary(e.target.value)}
                  placeholder="e.g. PKR 150k - 250k / month"
                  className="w-full px-2.5 sm:px-3.5 py-1.5 sm:py-2.5 bg-slate-950 border border-slate-800 rounded-lg sm:rounded-xl text-white text-xs sm:text-sm"
                />
              </div>
            </div>

            {/* DESCRIPTION & REQUIREMENTS */}
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">Job Description & Overview *</label>
              <textarea
                rows={4}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Provide a comprehensive job summary, role expectations, and responsibilities..."
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">Requirements (One requirement per line)</label>
              <textarea
                rows={3}
                value={requirementsInput}
                onChange={(e) => setRequirementsInput(e.target.value)}
                placeholder="e.g. 3+ years experience with React & TypeScript&#10;Bachelor's degree in CS or equivalent&#10;Excellent communication skills"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-sm"
              />
            </div>

            {/* BENEFITS & PERKS MULTI-CHECKBOX */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-300 mb-1">Job Benefits & Perks Offered</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                {[
                  'Health Insurance',
                  'Pension & Gratuity',
                  '100% Remote Work',
                  'Free Medical Cover',
                  'Relocation Allowance',
                  'Annual Bonus',
                  'EOBI Registration',
                  'Education Stipend'
                ].map((benefit) => {
                  const isChecked = selectedBenefits.includes(benefit);
                  return (
                    <button
                      key={benefit}
                      type="button"
                      onClick={() => {
                        if (isChecked) {
                          setSelectedBenefits(selectedBenefits.filter(b => b !== benefit));
                        } else {
                          setSelectedBenefits([...selectedBenefits, benefit]);
                        }
                      }}
                      className={`p-2.5 rounded-lg border text-left flex items-center space-x-2 transition-all cursor-pointer ${
                        isChecked
                          ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                          : 'bg-slate-950 border-slate-800 text-slate-400'
                      }`}
                    >
                      <input type="checkbox" checked={isChecked} readOnly className="rounded text-emerald-500" />
                      <span className="font-semibold text-[11px] truncate">{benefit}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* APPLICATION CONTACT & DEADLINE */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-4 text-xs">
              <div className="col-span-2 sm:col-span-1">
                <label className="block font-bold text-slate-300 mb-1">Direct Apply Link (Optional)</label>
                <input
                  type="url"
                  value={externalApplyUrl}
                  onChange={(e) => setExternalApplyUrl(e.target.value)}
                  placeholder="https://company.com/careers"
                  className="w-full px-2.5 sm:px-3.5 py-1.5 sm:py-2.5 bg-slate-950 border border-slate-800 rounded-lg sm:rounded-xl text-white text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-300 mb-1 truncate">HR Contact (Email/Phone)</label>
                <input
                  type="text"
                  value={contactEmailOrPhone}
                  onChange={(e) => setContactEmailOrPhone(e.target.value)}
                  placeholder="hr@company.com"
                  className="w-full px-2.5 sm:px-3.5 py-1.5 sm:py-2.5 bg-slate-950 border border-slate-800 rounded-lg sm:rounded-xl text-white text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-300 mb-1 truncate">Deadline</label>
                <input
                  type="date"
                  value={applicationDeadline}
                  onChange={(e) => setApplicationDeadline(e.target.value)}
                  className="w-full px-2.5 sm:px-3.5 py-1.5 sm:py-2.5 bg-slate-950 border border-slate-800 rounded-lg sm:rounded-xl text-white text-xs sm:text-sm"
                />
              </div>
            </div>

            {/* SECTION 5: PRIORITY & TOP-OF-BOARD PLACEMENT BOOSTS */}
            <div className="p-4 sm:p-5 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border border-slate-800 rounded-2xl space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-800 pb-3">
                <div className="flex items-center space-x-2">
                  <Crown className="w-5 h-5 text-amber-400" />
                  <div>
                    <h4 className="font-bold text-sm text-white">Choose Placement & Visibility Boost</h4>
                    <p className="text-[11px] text-slate-400">Select where and how long your job is highlighted on the public job board</p>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-400">
                    {lockedJobPurchase ? 'Reserved in Escrow (Locked):' : 'Total Posting Fee:'}
                  </span>
                  <div className="text-base font-black text-emerald-400 font-mono tabular-nums">
                    {lockedJobPurchase
                      ? `PKR ${Math.max(0, Number(lockedJobPurchase.escrowAmount || (lockedJobPurchase as any).jobPurchaseSnapshot?.totalCostPkr || 0)).toLocaleString()}`
                      : isCalculatingFee
                      ? 'Calculating...'
                      : calculationError
                      ? 'Error'
                      : currentTotalFee === 0
                      ? 'FREE'
                      : currentTotalFee !== null && currentTotalFee !== undefined
                      ? `PKR ${currentTotalFee.toLocaleString()}`
                      : 'Calculating...'}
                  </div>
                </div>
              </div>

              {lockedJobPurchase && (
                <div className="text-[11px] text-sky-300 font-semibold">
                  Priority tier is locked to your paid escrow purchase ({(lockedJobPurchase as any).jobPurchaseSnapshot?.tierName || priorityTier}).
                </div>
              )}

              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3 text-xs">
                {/* 1. Standard Option */}
                {jobPostingPricing.enableStandard !== false && (
                  <button
                    type="button"
                    disabled={Boolean(lockedJobPurchase)}
                    onClick={() => !lockedJobPurchase && setPriorityTier('standard')}
                    className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between ${
                      lockedJobPurchase && priorityTier !== 'standard' ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      priorityTier === 'standard'
                        ? 'bg-slate-800 border-slate-400 text-white shadow-lg'
                        : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-white flex items-center space-x-1.5">
                          <Briefcase className="w-3.5 h-3.5 text-slate-400" />
                          <span>Standard Listing</span>
                        </span>
                        <span className="font-mono font-bold text-slate-300">
                          {formatServerTierFee('standard')}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        {jobPostingPricing.standardDescription || 'Regular chronological placement on the public board.'}
                      </p>
                    </div>
                    <div className="mt-3 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[10px] text-slate-400">
                      <span>Listing Duration:</span>
                      <span className="font-bold text-slate-300 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
                        {jobPostingPricing.standardDurationDays || 30} Days
                      </span>
                    </div>
                  </button>
                )}

                {/* 2. Urgent Hiring Boost */}
                {jobPostingPricing.enableUrgent !== false && (
                  <button
                    type="button"
                    disabled={Boolean(lockedJobPurchase)}
                    onClick={() => !lockedJobPurchase && setPriorityTier('urgent')}
                    className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between ${
                      lockedJobPurchase && priorityTier !== 'urgent' ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      priorityTier === 'urgent'
                        ? 'bg-rose-500/20 border-rose-500 text-white shadow-lg shadow-rose-500/10'
                        : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:border-rose-500/40'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-rose-300 flex items-center space-x-1.5">
                          <Flame className="w-3.5 h-3.5 text-rose-400 fill-rose-400" />
                          <span>{jobPostingPricing.urgentBadgeText || '🔥 Urgent Hiring'}</span>
                        </span>
                        <span className="font-mono font-bold text-rose-300">
                          {formatServerTierFee('urgent')}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        {jobPostingPricing.urgentDescription || 'Shows glowing Urgent Flame badge & ranks above regular jobs for instant applicant attention.'}
                      </p>
                    </div>
                    <div className="mt-3 pt-2 border-t border-rose-900/30 flex items-center justify-between text-[10px] text-rose-300">
                      <span>Boost Duration:</span>
                      <span className="font-bold bg-rose-950/60 px-2 py-0.5 rounded border border-rose-800/50">
                        {jobPostingPricing.urgentDurationDays || 15} Days
                      </span>
                    </div>
                  </button>
                )}

                {/* 3. Featured Placement */}
                {jobPostingPricing.enableFeatured !== false && (
                  <button
                    type="button"
                    disabled={Boolean(lockedJobPurchase)}
                    onClick={() => !lockedJobPurchase && setPriorityTier('featured')}
                    className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between ${
                      lockedJobPurchase && priorityTier !== 'featured' ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      priorityTier === 'featured'
                        ? 'bg-purple-500/20 border-purple-500 text-white shadow-lg shadow-purple-500/10'
                        : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:border-purple-500/40'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-purple-300 flex items-center space-x-1.5">
                          <Star className="w-3.5 h-3.5 text-purple-400 fill-purple-400" />
                          <span>{jobPostingPricing.featuredBadgeText || '⭐ Featured Placement'}</span>
                        </span>
                        <span className="font-mono font-bold text-purple-300">
                          {formatServerTierFee('featured')}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        {jobPostingPricing.featuredDescription || 'Highlighted Featured placement on homepage & board right after Pinned Top.'}
                      </p>
                    </div>
                    <div className="mt-3 pt-2 border-t border-purple-900/30 flex items-center justify-between text-[10px] text-purple-300">
                      <span>Featured Duration:</span>
                      <span className="font-bold bg-purple-950/60 px-2 py-0.5 rounded border border-purple-800/50">
                        {jobPostingPricing.featuredDurationDays || 30} Days
                      </span>
                    </div>
                  </button>
                )}

                {/* 4. Pinned Top of Board */}
                {jobPostingPricing.enableFeaturedTop !== false && (
                  <button
                    type="button"
                    disabled={Boolean(lockedJobPurchase)}
                    onClick={() => !lockedJobPurchase && setPriorityTier('featured_top')}
                    className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between ${
                      lockedJobPurchase && priorityTier !== 'featured_top' ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      priorityTier === 'featured_top'
                        ? 'bg-blue-500/20 border-blue-400 text-white shadow-lg shadow-blue-500/10'
                        : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:border-blue-500/40'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-blue-300 flex items-center space-x-1.5">
                          <Pin className="w-3.5 h-3.5 text-blue-400 fill-blue-400" />
                          <span>{jobPostingPricing.pinnedBadgeText || '📌 Pinned Top #1'}</span>
                        </span>
                        <span className="font-mono font-bold text-blue-300">
                          {formatServerTierFee('featured_top')}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        {jobPostingPricing.featuredTopDescription || 'Locks position at the top of search results and homepage cards right after VIP.'}
                      </p>
                    </div>
                    <div className="mt-3 pt-2 border-t border-blue-900/30 flex items-center justify-between text-[10px] text-blue-300">
                      <span>Top Lock Duration:</span>
                      <span className="font-bold bg-blue-950/60 px-2 py-0.5 rounded border border-blue-800/50">
                        {jobPostingPricing.featuredTopDurationDays || 30} Days
                      </span>
                    </div>
                  </button>
                )}

                {/* 5. Future Job Opportunity */}
                {jobPostingPricing.enableFutureJob !== false && (
                  <button
                    type="button"
                    disabled={Boolean(lockedJobPurchase)}
                    onClick={() => !lockedJobPurchase && setPriorityTier('future_job')}
                    className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between ${
                      lockedJobPurchase && priorityTier !== 'future_job' ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      priorityTier === 'future_job'
                        ? 'bg-cyan-500/20 border-cyan-500 text-white shadow-lg shadow-cyan-500/10'
                        : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:border-cyan-500/40'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-cyan-300 flex items-center space-x-1.5">
                          <Calendar className="w-3.5 h-3.5 text-cyan-400" />
                          <span>{jobPostingPricing.futureBadgeText || '🚀 Advance Intake'}</span>
                        </span>
                        <span className="font-mono font-bold text-cyan-300">
                          {formatServerTierFee('future_job')}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        {jobPostingPricing.futureJobDescription || 'Post upcoming openings in advance with batch date countdown. Priority placement above standard listings.'}
                      </p>
                    </div>
                    <div className="mt-3 pt-2 border-t border-cyan-900/30 flex items-center justify-between text-[10px] text-cyan-300">
                      <span>Advance Window:</span>
                      <span className="font-bold bg-cyan-950/60 px-2 py-0.5 rounded border border-cyan-800/50">
                        {jobPostingPricing.futureJobDurationDays || 60} Days
                      </span>
                    </div>
                  </button>
                )}

                {/* 6. VIP All-in-One Bundle */}
                {jobPostingPricing.enableVipBundle !== false && (
                  <button
                    type="button"
                    disabled={Boolean(lockedJobPurchase)}
                    onClick={() => !lockedJobPurchase && setPriorityTier('vip_bundle')}
                    className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between ${
                      lockedJobPurchase && priorityTier !== 'vip_bundle' ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      priorityTier === 'vip_bundle'
                        ? 'bg-amber-500/20 border-amber-500 text-white shadow-lg shadow-amber-500/10'
                        : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:border-amber-500/40'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-amber-300 flex items-center space-x-1.5">
                          <Crown className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                          <span>{jobPostingPricing.vipBadgeText || '👑 VIP All-in-One Power Bundle'}</span>
                        </span>
                        <span className="font-mono font-bold text-amber-300">
                          {formatServerTierFee('vip_bundle')}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        {jobPostingPricing.vipBundleDescription || 'All privileges included: Pinned Top #1 + Urgent Flame Badge + Featured Gold Styling + Advance Intake options.'}
                      </p>
                    </div>
                    <div className="mt-3 pt-2 border-t border-amber-900/30 flex items-center justify-between text-[10px] text-amber-300">
                      <span>Complete VIP Validity:</span>
                      <span className="font-bold bg-amber-950/60 px-2 py-0.5 rounded border border-amber-800/50">
                        {jobPostingPricing.vipBundleDurationDays || 45} Days Full Coverage
                      </span>
                    </div>
                  </button>
                )}
              </div>

              {/* Conditional Future Job Date Input */}
              {(priorityTier === 'future_job' || priorityTier === 'vip_bundle') && (
                <div className="p-3.5 bg-cyan-950/20 border border-cyan-500/30 rounded-xl space-y-2">
                  <div className="flex items-center space-x-2 text-cyan-300 font-bold text-xs">
                    <Calendar className="w-4 h-4 text-cyan-400" />
                    <span>Expected Future Intake / Joining Date</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">Estimated Intake Date or Month</label>
                      <input
                        type="date"
                        value={futureIntakeDate}
                        onChange={(e) => setFutureIntakeDate(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-950 border border-cyan-500/40 rounded-lg text-white text-xs"
                      />
                    </div>
                    <div className="text-[11px] text-slate-400 flex items-center">
                      Candidates can view and register their early interest for your upcoming hiring batch.
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* TAGS INPUT */}
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">Tags / Keywords (Comma separated)</label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="React, TypeScript, Remote, BPS-17, Tax Free"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={
              lockedJobPurchase
                ? isSubmittingEscrowJob
                : isCalculatingFee || calculatedPostingFee === null || !!calculationError
            }
            className={`w-full py-4 rounded-xl font-black text-sm shadow-xl transition-all flex items-center justify-center space-x-2 ${
              (lockedJobPurchase ? isSubmittingEscrowJob : isCalculatingFee || calculatedPostingFee === null || !!calculationError)
                ? 'bg-slate-800 text-slate-500 cursor-not-allowed opacity-60'
                : 'bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 shadow-emerald-500/20 cursor-pointer'
            }`}
          >
            <Send className="w-4 h-4" />
            <span>
              {lockedJobPurchase
                ? isSubmittingEscrowJob
                  ? 'Submitting Job Using Reserved Escrow...'
                  : 'Submit Job Listing Using Reserved Escrow'
                : isCalculatingFee
                ? 'Calculating Fee...'
                : calculationError
                ? 'Pricing Error - Select Options Again'
                : currentTotalFee === 0
                ? 'Submit Free Job Listing for Approval'
                : currentTotalFee !== null && currentTotalFee !== undefined
                ? `Proceed to Pay Fee (PKR ${currentTotalFee.toLocaleString()}) & Submit Listing`
                : 'Calculating Fee...'}
            </span>
          </button>
        </form>
      )}

      {/* TAB 3: MY SUBMITTED JOBS */}
      {activeTab === 'my-jobs' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-6 space-y-3 sm:space-y-4 text-white shadow-xl">
          <h3 className="text-base font-bold">My Submitted Job Listings</h3>
          {displayUserJobs.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-xs bg-slate-950 rounded-xl border border-slate-800">
              You have not submitted any jobs yet. Switch to "Post a New Job" to list a job opening!
            </div>
          ) : (
            <div className="space-y-3">
              {displayUserJobs.map((j) => {
                const jobId = String(j.id);
                const postingFeeTx = userTransactions.find((tx) =>
                  (/job posting/i.test(String(tx.type || '')) || Boolean((tx as any).requestedJobPurchase)) &&
                  (String((tx as any).jobIdRef || '') === jobId || (!(tx as any).jobIdRef && String(tx.jobTitleRef || '') === String(j.title || '')))
                );
                const isExpanded = Boolean(expandedJobApps[jobId]);
                const isLoadingApps = Boolean(jobApplicationsLoading[jobId]);
                const appsError = jobApplicationsError[jobId];
                const jobApps = jobApplicationsByJobId[jobId] || [];
                const statusNotice = jobApplicationStatusNotice[jobId];
                const postingEntitlements = (currentUser as any).subscriptionEntitlements || {};
                const hasPostingSlot = (featureId: string) => {
                  const entitlement = postingEntitlements[featureId];
                  const expiry = Date.parse(String(entitlement?.expiresAt || ''));
                  return entitlement?.enabled === true && Number.isFinite(expiry) && expiry > Date.now() && Number(entitlement?.remainingSlots || 0) > 0;
                };

                return (
                  <div key={j.id} className="p-4 bg-slate-950 rounded-xl border border-slate-800 space-y-3">
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center space-x-2">
                          <h4 className="font-bold text-sm text-white">{j.title}</h4>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            j.status === 'Approved'
                              ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                              : j.status === 'Rejected'
                              ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                              : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                          }`}>
                            Status: {j.status || 'Pending Approval'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 mt-1">{j.company} • {j.city ? `${j.city}, ${j.province}` : j.region} • {j.salary}</p>
                        {postingFeeTx && <p className="text-[10px] text-slate-400 mt-1">Posting fee: <span className="text-emerald-300 font-bold">PKR {Number(postingFeeTx.amount || 0).toLocaleString()}</span> · {getPaymentStatusPresentation(postingFeeTx.status).label} · Ref: {postingFeeTx.transactionId || postingFeeTx.id}</p>}
                        <details className="mt-2 rounded-lg border border-slate-800 bg-slate-900/60 p-3"><summary className="cursor-pointer text-xs font-bold text-emerald-300">View complete job posting details</summary><div className="mt-3 space-y-2 text-xs text-slate-300">{j.description && <p className="whitespace-pre-wrap break-words">{j.description}</p>}<div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">{[['Job type', j.jobType], ['Experience', j.experienceLevel], ['Employment type', (j as any).employmentType], ['Department', j.department], ['Application opens', (j as any).applicationStartDate], ['Application deadline', j.deadlineDate], ['Listing expiry', (j as any).expiryDate], ['Priority tier', j.priorityTier], ['Future intake', j.futureIntakeDate], ['Government department', j.govtDepartment], ['Pay scale', j.govtScale], ['Newspaper', j.newspaperName], ['Newspaper date', j.newspaperDate], ['Application link', j.applicationUrl]].filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '').map(([label, value]) => <div key={label} className="p-2 rounded bg-slate-950 border border-slate-800"><span className="text-slate-500">{label}: </span><span className="break-words">{String(value)}</span></div>)}</div>{Array.isArray(j.requirements) && j.requirements.length > 0 && <div><div className="font-bold text-slate-200 mb-1">Requirements</div><ul className="list-disc pl-5 space-y-1">{j.requirements.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}{Array.isArray((j as any).responsibilities) && (j as any).responsibilities.length > 0 && <div><div className="font-bold text-slate-200 mb-1">Responsibilities</div><ul className="list-disc pl-5 space-y-1">{(j as any).responsibilities.map((item: string, index: number) => <li key={index}>{item}</li>)}</ul></div>}{Array.isArray(j.benefits) && j.benefits.length > 0 && <div><div className="font-bold text-slate-200 mb-1">Benefits</div><ul className="list-disc pl-5 space-y-1">{j.benefits.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}</div></details>
                        
                        {j.status === 'Rejected' && (
                          <div className="mt-2 p-2.5 bg-rose-500/10 border border-rose-500/30 rounded-lg text-xs text-rose-300 space-y-2">
                            <div><span className="font-bold">Admin Rejection Reason:</span> {j.rejectionReason || 'Please review and correct the submitted details.'}</div>
                            {Array.isArray((j as any).moderationHistory) && (j as any).moderationHistory.length > 0 && (
                              <div className="pt-2 border-t border-rose-500/20 space-y-1.5">
                                <div className="font-bold text-rose-200">Moderation History</div>
                                {(j as any).moderationHistory.map((entry: any, index: number) => (
                                  <div key={index} className="text-[10px] text-rose-100/80">
                                    <span className="font-semibold">{String(entry.action || 'Update').replace(/_/g, ' ')}</span>
                                    {entry.at ? ` • ${new Date(entry.at).toLocaleString()}` : ''}
                                    {entry.actorName ? ` • by ${entry.actorName}` : ''}
                                    {entry.attempt ? ` • attempt ${entry.attempt}` : ''}
                                    {entry.reason ? <div className="whitespace-pre-wrap">{entry.reason}</div> : null}
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className="text-[10px] text-rose-200/80">Resubmissions used: {Number((j as any).resubmissionCount || 0)} / {resubmissionLimit}</div>
                            {Number((j as any).resubmissionCount || 0) < resubmissionLimit && (
                              <button
                                type="button"
                                disabled={resubmittingJobId === jobId}
                                onClick={() => {
                                  setResubmissionDraft({ ...j });
                                }}
                                className="px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-400/40 text-rose-200 font-bold disabled:opacity-50"
                              >
                                {resubmittingJobId === jobId ? 'Submitting…' : 'Correct & Resubmit'}
                              </button>
                            )}
                            {Number((j as any).resubmissionCount || 0) >= resubmissionLimit && (
                              <div className="font-semibold">
                                {resubmissionLimit === 0 ? 'Resubmission is currently disabled by the portal administrator.' : 'Maximum resubmission attempts reached. Please contact support.'}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center space-x-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleEmployerJobApplications(j)}
                          className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-emerald-400 border border-emerald-500/30 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>
                            {isExpanded
                              ? 'Hide Applications'
                              : `View Applications${
                                  jobApplicationsByJobId[jobId]
                                    ? ` (${jobApplicationsByJobId[jobId].length})`
                                    : typeof j.applicationsCount === 'number'
                                    ? ` (${j.applicationsCount})`
                                    : ''
                                }`}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setUserJobSeoPreview(j)}
                          className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-teal-400 border border-teal-500/30 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer"
                          title="Inspect Google Search SEO Metadata & Schema"
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span>Google SEO Tag</span>
                        </button>
                      </div>
                    </div>

                    {j.status === 'Pending' && !j.subscriptionSlotFeatureId && (
                      <div className="pt-3 border-t border-slate-800 space-y-2">
                        <p className="text-[10px] text-slate-400">Use an included subscription posting slot on this pending job. The job will still require normal admin approval.</p>
                        <div className="flex flex-wrap gap-2">
                          {[
                            { tier: 'vip' as const, featureId: 'vip_job_posting', label: 'Use VIP Ultimate Slot' },
                            { tier: 'pinned' as const, featureId: 'pinned_job_posting', label: 'Use Pinned Top #1 Slot' },
                            { tier: 'featured' as const, featureId: 'featured_job_posting', label: 'Use Featured Slot' },
                            { tier: 'urgent' as const, featureId: 'urgent_job_posting', label: 'Use Urgent Slot' },
                            { tier: 'future' as const, featureId: 'future_job_posting', label: 'Use Future Job Slot' },
                            { tier: 'premium' as const, featureId: 'premium_job_posting', label: 'Use Premium Slot' }
                          ].filter((option) => hasPostingSlot(option.featureId)).map((option) => (
                            <button key={option.tier} type="button" disabled={postingSlotBusyJobId === jobId} onClick={async () => {
                              const accepted = window.confirm(`Apply one ${option.tier} posting slot to "${j.title}"? One included slot will be used. The job remains pending until admin approval.`);
                              if (!accepted) return;
                              setPostingSlotBusyJobId(jobId);
                              try {
                                const result: any = await api.jobs.redeemSubscriptionSlot(jobId, option.tier);
                                if (!result?.success) throw new Error(result?.message || 'Could not apply posting slot.');
                                window.alert(`Posting slot applied. Remaining slots: ${Number(result.remainingSlots || 0)}. Priority is valid until ${new Date(result.priorityExpiresAt).toLocaleString()} or subscription expiry.`);
                                window.location.reload();
                              } catch (error: any) {
                                window.alert(error?.message || 'Could not apply posting slot.');
                              } finally {
                                setPostingSlotBusyJobId(null);
                              }
                            }} className="px-3 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-[10px] font-bold disabled:opacity-50">
                              {postingSlotBusyJobId === jobId ? 'Applying…' : option.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {j.subscriptionSlotFeatureId && (
                      <p className="text-[10px] text-slate-400 border-t border-slate-800 pt-2">
                        Subscription posting slot: <span className="text-emerald-300 font-bold">{String(j.subscriptionSlotFeatureId).replace(/_job_posting/g, '').replace(/_/g, ' ')}</span>
                        {j.subscriptionSlotExpiresAt ? ` • Priority expires ${new Date(j.subscriptionSlotExpiresAt).toLocaleString()}` : ''}
                      </p>
                    )}
                    {isExpanded && (
                      <div className="pt-3 border-t border-slate-800 space-y-3">
                        {statusNotice && (
                          <div
                            className={`p-2.5 rounded-lg border text-xs font-semibold flex items-center space-x-2 ${
                              statusNotice.type === 'success'
                                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                                : 'bg-rose-950/60 border-rose-500/40 text-rose-300'
                            }`}
                          >
                            {statusNotice.type === 'success' ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            ) : (
                              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                            )}
                            <span>{statusNotice.message}</span>
                          </div>
                        )}

                        {isLoadingApps ? (
                          <div className="p-4 text-center text-xs text-slate-400 flex items-center justify-center space-x-2">
                            <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" />
                            <span>Loading applications...</span>
                          </div>
                        ) : appsError ? (
                          <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-lg text-xs text-rose-300 flex items-center space-x-2">
                            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                            <span>{appsError}</span>
                          </div>
                        ) : jobApps.length === 0 ? (
                          <div className="p-4 text-center text-xs text-slate-400 bg-slate-900/50 rounded-lg border border-slate-800">
                            No applications received for this job yet.
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {jobApps.map((app) => {
                              const currentStatus = String(app.status || 'Pending');
                              const isCustomInitialStatus = !(
                                EMPLOYER_ALLOWED_APP_STATUSES as readonly string[]
                              ).includes(currentStatus);
                              const cvUrl = (app as any).cvFileUrl as string | undefined;

                              return (
                                <div
                                  key={app.id}
                                  className="p-3 bg-slate-900 rounded-xl border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                                >
                                  <div className="space-y-1 min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-bold text-white">{app.applicantName}</span>
                                      <span className="text-slate-400 font-mono">{app.applicantEmail}</span>
                                      {app.applicantPhone && (
                                        <span className="text-slate-400 font-mono">• {app.applicantPhone}</span>
                                      )}
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                        {currentStatus}
                                      </span>
                                    </div>

                                    {app.appliedAt && (
                                      <div className="text-[11px] text-slate-400 font-mono">
                                        Applied: {app.appliedAt}
                                      </div>
                                    )}

                                    {app.coverLetter && (
                                      <p className="text-[11px] text-slate-300 whitespace-pre-wrap mt-1">
                                        {app.coverLetter}
                                      </p>
                                    )}

                                    {Object.entries((app as any).answers || {}).length > 0 && (
                                      <div className="mt-2 p-2.5 bg-slate-950/70 border border-slate-800 rounded-lg space-y-1"><div className="text-[10px] uppercase tracking-wide text-slate-500 font-bold">Candidate answers</div>{Object.entries((app as any).answers || {}).map(([question, answer]) => <div key={question} className="text-[11px] text-slate-300 break-words"><span className="text-slate-400 font-semibold">{question}: </span>{typeof answer === 'string' ? answer : JSON.stringify(answer)}</div>)}</div>
                                    )}

                                    {cvUrl && (
                                      <div className="pt-1">
                                        <a
                                          href={cvUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center space-x-1 text-[11px] font-bold text-teal-400 hover:underline"
                                        >
                                          <FileText className="w-3 h-3" />
                                          <span>View Candidate CV</span>
                                        </a>
                                      </div>
                                    )}
                                  </div>

                                  <div className="flex items-center space-x-2 shrink-0">
                                    <label className="text-[11px] font-bold text-slate-400">
                                      Status:
                                    </label>
                                    <select
                                      value={currentStatus}
                                      disabled={updatingApplicationId === String(app.id)}
                                      onChange={(e) =>
                                        handleEmployerStatusChange(j, String(app.id), e.target.value)
                                      }
                                      className="px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-white text-xs font-bold focus:outline-none focus:border-emerald-500 disabled:opacity-50"
                                    >
                                      {isCustomInitialStatus && (
                                        <option value={currentStatus} disabled>
                                          {currentStatus}
                                        </option>
                                      )}
                                      {EMPLOYER_ALLOWED_APP_STATUSES.map((statusOption) => (
                                        <option key={statusOption} value={statusOption}>
                                          {statusOption}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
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

      {/* TAB 4: TWO-WAY USER-ADMIN CHAT INBOX SYSTEM */}
      {activeTab === 'chat' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-6 text-white space-y-3 sm:space-y-4 max-w-3xl shadow-2xl">
          <div className="border-b border-slate-800 pb-3 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold flex items-center space-x-2">
                <MessageSquare className="w-5 h-5 text-emerald-400" />
                <span>Admin Support & Verification Chat</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Direct two-way line with portal administration regarding job approvals & support.
              </p>
            </div>
          </div>

          <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 h-80 overflow-y-auto space-y-3">
            {myMessages.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 italic">
                No chat messages yet. Type a message below to reach Admin!
              </div>
            ) : (
              myMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.senderRole === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-md p-3 rounded-2xl text-xs space-y-1 ${
                      msg.senderRole === 'user'
                        ? 'bg-emerald-500 text-slate-950 font-medium rounded-tr-none'
                        : 'bg-slate-800 text-slate-100 border border-slate-700 rounded-tl-none'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] opacity-75 gap-3 font-bold">
                      <span>{msg.senderRole === 'user' ? 'You' : 'Portal Admin'}</span>
                      <span>{msg.timestamp}</span>
                    </div>
                    <p className="leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                  </div>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSendChat} className="flex gap-2">
            <input
              type="text"
              value={newMessageText}
              onChange={(e) => setNewMessageText(e.target.value)}
              placeholder="Type your message to Admin..."
              className="flex-1 px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <button
              type="submit"
              className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl flex items-center space-x-1.5 shadow-lg shadow-emerald-500/20 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>Send</span>
            </button>
          </form>

        </div>
      )}

      {/* TAB 7: SELF-SERVE AD CAMPAIGNS & WALLET */}
      {activeTab === 'campaigns' && (
        <UserCampaignHub
          currentUser={currentUser}
          userAds={userAds}
          isLoading={isAdsLoading}
          loadError={adsLoadError}
          onReload={onReloadAds}
          allAds={allAds}
          paymentTransactions={userTransactions}
          pricingConfig={pricingConfig}
          campaignConfig={campaignConfig}
          initialSubTab={campaignSubTab}
          initialPlacement={initialCampaignPlacement}
          initialDurationPresetId={initialCampaignDurationPresetId}
          navigationNonce={navigationNonce}
          initialCampaignPurchaseTxId={pendingCampaignPurchaseTxId}
          initialTopUpPurchaseTxId={pendingTopUpPurchaseTxId}
          campaignActionNonce={campaignActionNonce}
          onCampaignActionHandled={() => {
            setPendingCampaignPurchaseTxId(null);
            setPendingTopUpPurchaseTxId(null);
          }}
          openDepositModal={openDepositModalTrigger}
          onDepositModalClose={() => setOpenDepositModalTrigger(false)}
          onSubmitCampaign={(newAd, cost) => {
            if (onSubmitCampaign) {
              return onSubmitCampaign(newAd, cost);
            }
            return { success: false };
          }}
          onDepositWallet={async (depositData) => {
            if (onDepositFunds) {
              return await onDepositFunds(depositData);
            }
            return { success: false, message: 'Deposit service unavailable.' };
          }}
          onDeleteCampaign={(adId) => {
            if (onDeleteAd) {
              onDeleteAd(adId);
            }
          }}
          onDuplicateCampaign={(ad) => {
            if (onDuplicateAd) {
              onDuplicateAd(ad);
            }
          }}
          onNavigateGlobalTab={onNavigateGlobalTab}
          onOpenEscrowDetails={() => {
            setEscrowModalFilter('campaigns');
            setShowEscrowDetailsModal(true);
          }}
          onCampaignSubTabChange={(subTab) => {
            setCampaignSubTab(subTab);
            if (navigationMode === 'professional') {
              setActiveNavId(subTab === 'my-campaigns' ? 'ads-list' : subTab === 'create' ? 'ads-create' : 'mem-wallet');
            }
          }}
          showInternalNavigation={navigationMode === 'classic'}
        />
      )}

      {/* TAB 8: DEDICATED WALLET & BALANCE */}
      {activeTab === 'wallet' && (
        <div className="space-y-4 text-white">
          <div className="bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-4 sm:p-6 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-lg sm:text-xl font-black text-white flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-emerald-400 shrink-0" />
                  <span>Wallet &amp; Balance</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Check your available money, held funds, and add funds anytime.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStandaloneDepositPlan(null);
                    setStandaloneDepositAmount(2500);
                    setOpenStandaloneDepositModal(true);
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Funds / Deposit</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('overview');
                    setOverviewSubView('history');
                    setActiveNavId('mem-history');
                  }}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Payment History ({userTransactions.length})</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenSubscriptionModal}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>Plans</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-4 rounded-xl bg-slate-950 border border-emerald-500/30 space-y-1">
                <div className="text-[11px] uppercase font-bold text-slate-400">Available Balance</div>
                <div className="text-2xl sm:text-3xl font-black font-mono text-emerald-400 tabular-nums">
                  PKR {(currentUser.walletBalance ?? 0).toLocaleString()}
                </div>
                <p className="text-xs text-slate-400">Ready to use for plans, job posts, and ads.</p>
              </div>

              <div className="p-4 rounded-xl bg-slate-950 border border-amber-500/30 space-y-1">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] uppercase font-bold text-slate-400">Held Funds (Escrow)</div>
                  <button
                    type="button"
                    onClick={() => {
                      setEscrowModalFilter('all');
                      setShowEscrowDetailsModal(true);
                    }}
                    className="text-[11px] font-bold text-amber-300 hover:text-amber-200 cursor-pointer flex items-center gap-1"
                  >
                    <span>View Breakdown</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
                <div className="text-2xl sm:text-3xl font-black font-mono text-amber-300 tabular-nums">
                  PKR {displayedEscrowHeld.toLocaleString()}
                </div>
                <p className="text-xs text-slate-400">Money set aside for pending or ready packages.</p>
              </div>
            </div>

            {(campaignPurchasesNeedingTopUp.length > 0 || jobPurchasesNeedingTopUp.length > 0 || readyCampaignPurchases.length > 0 || readyJobPurchases.length > 0) && (
              <div className="space-y-2 pt-1">
                <div className="text-xs font-bold text-slate-300">Pending &amp; Ready Wallet Packages</div>
                {campaignPurchasesNeedingTopUp.map((tx: any) => {
                  const snapshot = tx.requestedCampaignPurchase || {};
                  const placementLabel = snapshot.placement
                    ? getPlacementDisplayName(snapshot.placement as AdPlacement)
                    : 'Ad Package';
                  const durationLabel = String(snapshot.durationDisplay || snapshot.durationPresetId || 'Package');
                  const shortfall = Math.max(0, Number(tx.campaignPurchaseShortfallPkr || 0));
                  return (
                    <div key={`wallet-ad-topup-${String(tx.id)}`} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">Top-up Needed: {placementLabel} · {durationLabel}</div>
                        <div className="text-[11px] text-amber-300">Remaining: PKR {shortfall.toLocaleString()} · Ref {String(tx.transactionId || tx.id)}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setStandaloneDepositAmount(Math.max(100, shortfall || 2500));
                          setStandaloneDepositPlan({
                            id: String(tx.requestedPlanId || `ad_${snapshot.placement || 'feed-inline'}_${snapshot.durationPresetId || '7d'}`),
                            name: `${placementLabel} (${durationLabel})`,
                            pricePkr: Number(snapshot.totalCostPkr || 0),
                            durationDays: 30
                          });
                          setOpenStandaloneDepositModal(true);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs cursor-pointer shrink-0"
                      >
                        Top up &amp; Reserve
                      </button>
                    </div>
                  );
                })}
                {jobPurchasesNeedingTopUp.map((tx: any) => {
                  const snapshot = tx.requestedJobPurchase || {};
                  const tierLabel = String(snapshot.tierName || 'Job Package');
                  const shortfall = Math.max(0, Number(tx.jobPurchaseShortfallPkr || 0));
                  return (
                    <div key={`wallet-job-topup-${String(tx.id)}`} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">Top-up Needed: {tierLabel}</div>
                        <div className="text-[11px] text-amber-300">Remaining: PKR {shortfall.toLocaleString()} · Ref {String(tx.transactionId || tx.id)}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setJobTopUpTargetTx(tx)}
                        className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs cursor-pointer shrink-0"
                      >
                        Top up &amp; Reserve
                      </button>
                    </div>
                  );
                })}
                {readyCampaignPurchases.map((tx: any) => {
                  const snapshot = tx.campaignPurchaseSnapshot || {};
                  const placementLabel = snapshot.placement ? getPlacementDisplayName(snapshot.placement as AdPlacement) : 'Ad Package';
                  return (
                    <div key={`wallet-ad-ready-${String(tx.id)}`} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">Ready to Use: {placementLabel}</div>
                        <div className="text-[11px] text-emerald-300">Held: PKR {Math.max(0, Number(tx.escrowAmount || snapshot.totalCostPkr || 0)).toLocaleString()}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingTopUpPurchaseTxId(null);
                          setPendingCampaignPurchaseTxId(String(tx.id));
                          setCampaignActionNonce((n) => n + 1);
                          setCampaignSubTab('create');
                          setActiveTab('campaigns');
                          setActiveNavId('ads-create');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer shrink-0"
                      >
                        Complete Ad
                      </button>
                    </div>
                  );
                })}
                {readyJobPurchases.map((tx: any) => {
                  const snapshot = tx.jobPurchaseSnapshot || {};
                  return (
                    <div key={`wallet-job-ready-${String(tx.id)}`} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-sky-500/10 border border-sky-500/30">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">Ready to Use: {String(snapshot.tierName || 'Job Package')}</div>
                        <div className="text-[11px] text-sky-300">Held: PKR {Math.max(0, Number(tx.escrowAmount || snapshot.totalCostPkr || 0)).toLocaleString()}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setLockedJobPurchase(tx);
                          if (snapshot.priorityTier) setPriorityTier(snapshot.priorityTier);
                          restorePaidJobDraft(snapshot.jobDraftSnapshot);
                          setActiveTab('post-job');
                          setActiveNavId('emp-post');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 font-black text-xs cursor-pointer shrink-0"
                      >
                        Complete Job
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="pt-2 border-t border-slate-800 space-y-2">
              <div className="text-xs font-bold text-slate-300">Accepted Payment Methods</div>
              {enabledPaymentMethods.length === 0 ? (
                <p className="text-xs text-slate-400">Payment methods will show here once added by Admin.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {enabledPaymentMethods.map((m) => (
                    <div key={m.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-0.5">
                      <div className="font-bold text-white">{m.name}</div>
                      <div className="text-[11px] text-slate-400 truncate">{m.accountTitle}</div>
                      <div className="text-[11px] font-mono text-emerald-400 truncate">{m.accountNumber}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-4 sm:p-6 shadow-xl space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h4 className="text-sm sm:text-base font-black text-white">Recent Wallet Activity</h4>
                <p className="text-xs text-slate-400">Your latest wallet deposits and payments.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('overview');
                  setOverviewSubView('history');
                  setActiveNavId('mem-history');
                }}
                className="text-xs font-bold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
              >
                <span>See All</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-950 text-slate-400 uppercase text-[10px] font-bold border-b border-slate-800">
                  <tr>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Amount</th>
                    <th className="py-2.5 px-3">Method</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {userTransactions.slice(0, 6).length === 0 ? (
                    <tr><td colSpan={6} className="py-6 px-3 text-center text-slate-400">No wallet activity yet.</td></tr>
                  ) : userTransactions.slice(0, 6).map((tx) => {
                    const status = getPaymentStatusPresentation(tx.status);
                    return (
                      <tr key={`wallet-tx-${tx.id}`} className="hover:bg-slate-800/40">
                        <td className="py-2.5 px-3 font-mono text-white text-[11px]">{tx.dateTime}</td>
                        <td className="py-2.5 px-3 font-bold text-emerald-400">{tx.type}</td>
                        <td className="py-2.5 px-3 font-black text-white font-mono">{tx.currency} {tx.amount.toLocaleString()}</td>
                        <td className="py-2.5 px-3 text-slate-300">{tx.paymentMethod}</td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${status.className}`}>{status.label}</span>
                        </td>
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPaymentTransaction(tx);
                              setPaymentResubmitDraft({ transactionId: tx.transactionId || '', proofScreenshotUrl: '', senderName: tx.senderName || '', senderPhoneOrAccount: tx.senderPhoneOrAccount || '', depositBankOrWalletName: tx.depositBankOrWalletName || '', proofNote: '' });
                              setPaymentResubmitCustomFields({});
                              setPaymentResubmitMessage('');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-bold text-[10px] cursor-pointer"
                          >
                            View details
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* JOB POSTING FEE PAYMENT INVOICE MODAL */}
      {showFeeInvoiceModal && pendingJobData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-2.5 sm:p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl max-w-md w-full p-3.5 sm:p-6 space-y-3 sm:space-y-5 text-white shadow-2xl relative animate-in fade-in zoom-in duration-200">
            
            <button
              onClick={() => setShowFeeInvoiceModal(false)}
              className="absolute top-3 sm:top-4 right-3 sm:right-4 text-slate-400 hover:text-white p-1 rounded-lg"
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            <div className="flex items-center space-x-2.5 sm:space-x-3 border-b border-slate-800 pb-3 sm:pb-4">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-amber-500/20 border border-amber-500/30 text-amber-400 flex items-center justify-center font-bold shrink-0">
                <Receipt className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-extrabold text-sm sm:text-base text-white truncate">Job Posting Fee Required</h3>
                <p className="text-[11px] sm:text-xs text-slate-400 truncate">Admin configured per-job posting fee</p>
              </div>
            </div>

            <div className="p-3 sm:p-4 bg-slate-950 rounded-xl sm:rounded-2xl border border-slate-800 space-y-2 sm:space-y-2.5 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>Job Opening:</span>
                <span className="font-bold text-white text-right line-clamp-1">{pendingJobData.title}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Employer / Company:</span>
                <span className="font-bold text-white truncate max-w-[50%]">{pendingJobData.company}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Selected Placement:</span>
                <span className="font-bold text-amber-300 uppercase tracking-wider text-[9px] sm:text-[10px] bg-amber-500/10 px-1.5 sm:px-2 py-0.5 rounded border border-amber-500/20">
                  {pendingJobData.priorityTier ? pendingJobData.priorityTier.replace('_', ' ') : 'Standard Listing'}
                </span>
              </div>
              {pendingJobData.isFutureJob && (
                <div className="flex justify-between text-slate-400">
                  <span>Intake Target:</span>
                  <span className="font-bold text-cyan-300">{pendingJobData.futureIntakeDate || 'Advance Batch'}</span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-800 flex justify-between items-center">
                <span className="font-bold text-slate-300">Total Posting Fee:</span>
                <span className="font-black text-emerald-400 font-mono text-sm sm:text-base">
                  {isCalculatingFee
                    ? 'Calculating...'
                    : calculationError
                    ? 'Error'
                    : calculatedPostingFee === 0
                    ? 'FREE'
                    : calculatedPostingFee !== null && calculatedPostingFee !== undefined
                    ? `PKR ${calculatedPostingFee.toLocaleString()}`
                    : 'Calculating...'}
                </span>
              </div>
            </div>

            {calculatedPostingFee !== null && calculatedPostingFee > 0 && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-[11px] sm:text-xs text-emerald-100 space-y-1">
                <div className="font-bold">Wallet checkout is checked first</div>
                <div>Available wallet: PKR {Math.max(0, Number(currentUser.walletBalance) || 0).toLocaleString()}</div>
                {Number(currentUser.walletBalance || 0) >= calculatedPostingFee ? (
                  <p>Your wallet covers this fee. Press the submit button to reserve the amount from your wallet; no deposit receipt is needed.</p>
                ) : (
                  <p>Wallet shortfall: PKR {(calculatedPostingFee - Math.max(0, Number(currentUser.walletBalance) || 0)).toLocaleString()}. You can submit external payment proof below.</p>
                )}
              </div>
            )}

            <div>
              <label className="block text-[11px] sm:text-xs font-bold text-slate-300 mb-1.5 sm:mb-2">
                Select Payment Method
              </label>
              {isLoadingPaymentSettings ? (
                <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-400 text-center animate-pulse">
                  Loading administrator payment options...
                </div>
              ) : enabledPaymentMethods.length === 0 ? (
                <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-400 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4" /> Payment Options Unavailable
                  </div>
                  <p className="text-[11px] text-slate-300">
                    Payment receiving options are currently unconfigured by administration. Manual payment submission is unavailable.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-1.5 sm:gap-2 text-xs">
                  {enabledPaymentMethods.map((m) => {
                    const isSelected =
                      activePaymentMethodConfig?.id === m.id ||
                      String(paymentMethod).trim().toLowerCase() === m.id.toLowerCase() ||
                      String(paymentMethod).trim().toLowerCase() === m.name.trim().toLowerCase();

                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          hasUserManuallySelectedMethodRef.current = true;
                          setPaymentMethod(m.id);
                          setCustomFieldAnswers({});
                        }}
                        className={`py-2 sm:py-2.5 px-2.5 sm:px-3 rounded-lg sm:rounded-xl font-bold border transition-all text-[11px] sm:text-xs ${
                          isSelected
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                            : 'bg-slate-950 text-slate-400 border-slate-800 hover:bg-slate-800'
                        }`}
                      >
                        {m.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {calculatedPostingFee !== null && calculatedPostingFee > 0 && activePaymentMethodConfig && (
              <div className="space-y-3 pt-1 border-t border-slate-800/80">
                <div className="bg-slate-950/80 rounded-xl p-3 border border-slate-800 space-y-1.5 text-xs">
                  <div className="text-amber-400 font-bold text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5" /> Deposit Instructions ({activePaymentMethodConfig.name})
                  </div>
                  <div className="text-slate-300 text-[11px] space-y-1 leading-relaxed">
                    <div>
                      <span className="font-bold text-slate-200">Account Title:</span> {activePaymentMethodConfig.accountTitle}
                    </div>
                    <div>
                      <span className="font-bold text-slate-200">Account / Mobile No:</span>{' '}
                      <span className="font-mono text-emerald-400 font-bold">{activePaymentMethodConfig.accountNumber}</span>
                    </div>
                    {activePaymentMethodConfig.bankName && (
                      <div>
                        <span className="font-bold text-slate-200">Bank Name:</span> {activePaymentMethodConfig.bankName}
                      </div>
                    )}
                    {activePaymentMethodConfig.iban && (
                      <div>
                        <span className="font-bold text-slate-200">IBAN:</span>{' '}
                        <span className="font-mono text-cyan-300">{activePaymentMethodConfig.iban}</span>
                      </div>
                    )}
                    {activePaymentMethodConfig.instructions && (
                      <div className="pt-1 text-slate-400 italic text-[10.5px]">
                        {activePaymentMethodConfig.instructions}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      {activePaymentMethodConfig.transactionIdLabel || 'Transaction ID / TID'}{' '}
                      {activePaymentMethodConfig.transactionIdRequired && <span className="text-emerald-400">*</span>}
                    </label>
                    <input
                      type="text"
                      value={jobFeeTid}
                      onChange={(e) => setJobFeeTid(e.target.value)}
                      placeholder={activePaymentMethodConfig.transactionIdPlaceholder || 'e.g. 1029384756'}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500 text-xs"
                    />
                    {activePaymentMethodConfig.transactionIdHelpText && (
                      <p className="text-[10px] text-slate-500 mt-0.5">{activePaymentMethodConfig.transactionIdHelpText}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      {activePaymentMethodConfig.senderNameLabel || 'Sender Full Name'}{' '}
                      {activePaymentMethodConfig.senderNameRequired && <span className="text-emerald-400">*</span>}
                    </label>
                    <input
                      type="text"
                      value={jobFeeSenderName}
                      onChange={(e) => setJobFeeSenderName(e.target.value)}
                      placeholder={currentUser.name}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      {activePaymentMethodConfig.senderPhoneLabel || 'Sender Phone / Account'}{' '}
                      {activePaymentMethodConfig.senderPhoneRequired && <span className="text-emerald-400">*</span>}
                    </label>
                    <input
                      type="text"
                      value={jobFeeSenderPhone}
                      onChange={(e) => setJobFeeSenderPhone(e.target.value)}
                      placeholder={activePaymentMethodConfig.senderPhonePlaceholder || 'e.g. 03001234567'}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">Bank / Wallet Name</label>
                    <input
                      type="text"
                      value={jobFeeBankInfo}
                      onChange={(e) => setJobFeeBankInfo(e.target.value)}
                      placeholder="e.g. JazzCash App, Meezan Bank"
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500 text-xs"
                    />
                  </div>
                </div>

                {/* Dynamic Administrator-Configured Custom Proof Fields */}
                {Array.isArray(activePaymentMethodConfig.customFields) && activePaymentMethodConfig.customFields.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {[...activePaymentMethodConfig.customFields]
                      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
                      .map((cf) => (
                        <div key={cf.id}>
                          <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                            {cf.label}{' '}
                            {cf.required ? (
                              <span className="text-emerald-400">*</span>
                            ) : (
                              <span className="text-slate-500 text-[10px]">(Optional)</span>
                            )}
                          </label>
                          <input
                            type={cf.type === 'number' ? 'number' : 'text'}
                            value={customFieldAnswers[cf.id] ?? ''}
                            onChange={(e) =>
                              setCustomFieldAnswers((prev) => ({
                                ...prev,
                                [cf.id]: e.target.value
                              }))
                            }
                            maxLength={500}
                            placeholder={cf.placeholder || `Enter ${cf.label.toLowerCase()}`}
                            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500 text-xs"
                          />
                          {cf.helpText && (
                            <p className="text-[10px] text-slate-500 mt-0.5">{cf.helpText}</p>
                          )}
                        </div>
                      ))}
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    {activePaymentMethodConfig.screenshotLabel || 'Receipt Screenshot'}{' '}
                    {activePaymentMethodConfig.screenshotRequired ? (
                      <span className="text-emerald-400">*</span>
                    ) : (
                      <span className="text-slate-500 text-[10px]">(Optional if TID provided)</span>
                    )}
                  </label>
                  {jobFeeScreenshotUrl ? (
                    <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-lg p-1.5">
                      <img src={jobFeeScreenshotUrl} alt="Receipt preview" className="w-10 h-10 object-cover rounded" />
                      <span className="text-[11px] text-emerald-400 font-semibold truncate flex-1">Screenshot attached</span>
                      <button
                        type="button"
                        onClick={() => setJobFeeScreenshotUrl('')}
                        className="text-slate-400 hover:text-red-400 p-1 text-xs"
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <label className="flex items-center justify-center gap-2 bg-slate-950 border border-dashed border-slate-700 hover:border-emerald-500 rounded-lg p-2 cursor-pointer transition-colors text-xs text-slate-400 hover:text-slate-200">
                      <Upload className="w-4 h-4 text-emerald-400" />
                      <span>Upload receipt image (JPEG, PNG, WebP - Max 5MB)</span>
                      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleJobFeeScreenshotChange} className="hidden" />
                    </label>
                  )}
                  {activePaymentMethodConfig.screenshotHelpText && (
                    <p className="text-[10px] text-slate-500 mt-0.5">{activePaymentMethodConfig.screenshotHelpText}</p>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    {activePaymentMethodConfig.proofNoteLabel || 'Payment Note'}{' '}
                    {activePaymentMethodConfig.proofNoteRequired && <span className="text-emerald-400">*</span>}
                  </label>
                  <input
                    type="text"
                    value={jobFeeNote}
                    onChange={(e) => setJobFeeNote(e.target.value)}
                    placeholder={activePaymentMethodConfig.proofNotePlaceholder || 'Optional details for verification...'}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500 text-xs"
                  />
                </div>
              </div>
            )}

            {feePaymentError && (
              <div className="p-2.5 bg-red-500/10 border border-red-500/30 rounded-xl text-red-400 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{feePaymentError}</span>
              </div>
            )}

            <div className="pt-1.5 sm:pt-2">
              <button
                type="button"
                disabled={
                  isCalculatingFee ||
                  calculatedPostingFee === null ||
                  !!calculationError ||
                  isSubmittingFeePayment ||
                  (calculatedPostingFee > 0 && enabledPaymentMethods.length === 0 && Number(currentUser.walletBalance || 0) < calculatedPostingFee)
                }
                onClick={handleConfirmFeePayment}
                className={`w-full py-2.5 sm:py-3.5 rounded-lg sm:rounded-xl font-black text-xs shadow-xl transition-all ${
                  isCalculatingFee ||
                  calculatedPostingFee === null ||
                  !!calculationError ||
                  isSubmittingFeePayment ||
                  (calculatedPostingFee > 0 && enabledPaymentMethods.length === 0 && Number(currentUser.walletBalance || 0) < calculatedPostingFee)
                    ? 'bg-slate-800 text-slate-500 cursor-not-allowed opacity-60'
                    : 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 shadow-emerald-500/20 cursor-pointer active:scale-95'
                }`}
              >
                {isSubmittingFeePayment
                  ? 'Processing Job Payment...'
                  : isCalculatingFee
                  ? 'Calculating Fee...'
                  : calculationError
                  ? 'Calculation Error'
                  : calculatedPostingFee === 0
                  ? 'Confirm Free Job Submission'
                  : enabledPaymentMethods.length === 0 && Number(currentUser.walletBalance || 0) < Number(calculatedPostingFee || 0)
                  ? 'Payment Options Unavailable'
                  : calculatedPostingFee !== null && calculatedPostingFee !== undefined
                  ? Number(currentUser.walletBalance || 0) >= calculatedPostingFee
                    ? `Pay from Wallet & Submit Job (PKR ${calculatedPostingFee.toLocaleString()})`
                    : `Submit Proof & Post Job (PKR ${calculatedPostingFee.toLocaleString()})`
                  : 'Calculating Fee...'}
              </button>
            </div>

          </div>
        </div>
      )}

      {/* IN-APP NOTIFICATIONS MODAL / DRAWER */}
      {showNotificationDrawer && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[85vh]">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
              <div className="flex items-center space-x-2">
                <Bell className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-black text-white">Notifications</h3>
                {unreadNotifCount > 0 && (
                  <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold px-2 py-0.5 rounded-full">
                    {unreadNotifCount} unread
                  </span>
                )}
              </div>
              <div className="flex items-center space-x-2">
                {unreadNotifCount > 0 && (
                  <button
                    onClick={handleMarkAllNotificationsRead}
                    className="text-xs font-bold text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer"
                  >
                    Mark all read
                  </button>
                )}
                <button
                  onClick={() => setShowNotificationDrawer(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 flex-1">
              {isLoadingNotifications && notifications.length === 0 ? (
                <div className="py-8 text-center text-slate-400 text-xs flex items-center justify-center space-x-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>Loading notifications...</span>
                </div>
              ) : notifications.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <Bell className="w-8 h-8 text-slate-600 mx-auto" />
                  <p className="text-sm font-semibold text-slate-400">No notifications yet</p>
                  <p className="text-xs text-slate-500">You will receive updates here regarding your job applications, postings, and account status.</p>
                </div>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-3.5 rounded-xl border transition-all space-y-1.5 ${
                      n.read
                        ? 'bg-slate-950/40 border-slate-800/80 text-slate-400'
                        : n.type === 'success'
                        ? 'bg-emerald-950/20 border-emerald-500/40 text-slate-200'
                        : n.type === 'warning'
                        ? 'bg-amber-950/20 border-amber-500/40 text-slate-200'
                        : 'bg-slate-950 border-slate-700 text-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center space-x-2">
                        {!n.read && (
                          <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                        )}
                        <h4 className="text-xs sm:text-sm font-bold text-white">{n.title}</h4>
                      </div>
                      <span className="text-[10px] text-slate-400 font-mono shrink-0">
                        {n.createdAt ? new Date(n.createdAt).toLocaleString() : ''}
                      </span>
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed">{n.message}</p>

                    <div className="pt-2 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-2">
                      {(n.metadata?.actionTab || n.metadata?.actionType) ? (
                        <button
                          type="button"
                          onClick={() => handleDashboardNotificationAction(n)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <span>{n.metadata?.actionLabel || 'Open Section'}</span>
                          <ArrowRight className="w-3 h-3 shrink-0" />
                        </button>
                      ) : (
                        <span />
                      )}

                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => handleMarkNotificationRead(n.id)}
                          className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Mark as read
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {resubmissionDraft && (
        <div className="fixed inset-0 z-[90] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-rose-500/30 bg-slate-900 shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-800 bg-slate-950 px-4 py-3">
              <div>
                <h3 className="text-sm font-black text-white">Correct & Resubmit Job</h3>
                <p className="text-[10px] text-slate-400">Review the admin's reason, correct all relevant details and send the job back for review. Your moderation history is retained.</p>
              </div>
              <button type="button" onClick={() => setResubmissionDraft(null)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-5 p-4">
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-3 text-xs text-rose-200">
                <strong>Admin's correction request:</strong>
                <p className="mt-1 whitespace-pre-wrap">{resubmissionDraft.rejectionReason || 'Please review the job details and correct any missing or inaccurate information.'}</p>
              </div>

              <section className="space-y-3">
                <h4 className="border-b border-slate-800 pb-2 text-xs font-black uppercase tracking-wide text-emerald-300">Basic job information</h4>
                <div className="grid grid-cols-2 gap-2 sm:gap-3">
                  <label className="col-span-2 sm:col-span-1 text-xs font-semibold text-slate-300">Job Title *
                    <input value={resubmissionDraft.title || ''} onChange={(e) => updateResubmissionField('title', e.target.value)} maxLength={180} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 sm:px-3 py-1.5 sm:py-2.5 text-xs sm:text-sm text-white" />
                  </label>
                  <label className="col-span-2 sm:col-span-1 text-xs font-semibold text-slate-300">Company / Employer *
                    <input value={resubmissionDraft.company || ''} onChange={(e) => updateResubmissionField('company', e.target.value)} maxLength={180} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 sm:px-3 py-1.5 sm:py-2.5 text-xs sm:text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Job Type
                    <select value={resubmissionDraft.jobType || 'On-site'} onChange={(e) => updateResubmissionField('jobType', e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 sm:px-3 py-1.5 sm:py-2.5 text-xs sm:text-sm text-white">
                      <option>On-site</option><option>Hybrid</option><option>Remote</option>
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Region
                    <select value={resubmissionDraft.region || 'Pakistan'} onChange={(e) => updateResubmissionField('region', e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 sm:px-3 py-1.5 sm:py-2.5 text-xs sm:text-sm text-white">
                      {['Pakistan','Global','US','UK','UAE','Saudi Arabia','Canada','Europe','Australia'].map((value) => <option key={value}>{value}</option>)}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Country
                    <input value={resubmissionDraft.country || 'Pakistan'} onChange={(e) => updateResubmissionField('country', e.target.value)} maxLength={80} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 sm:px-3 py-1.5 sm:py-2.5 text-xs sm:text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Province / State
                    <input value={resubmissionDraft.province || ''} onChange={(e) => updateResubmissionField('province', e.target.value)} maxLength={100} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 sm:px-3 py-1.5 sm:py-2.5 text-xs sm:text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">City
                    <input value={resubmissionDraft.city || ''} onChange={(e) => updateResubmissionField('city', e.target.value)} maxLength={100} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 sm:px-3 py-1.5 sm:py-2.5 text-xs sm:text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">District
                    <input value={resubmissionDraft.district || ''} onChange={(e) => updateResubmissionField('district', e.target.value)} maxLength={100} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 sm:px-3 py-1.5 sm:py-2.5 text-xs sm:text-sm text-white" />
                  </label>
                </div>
              </section>

              <section className="space-y-3">
                <h4 className="border-b border-slate-800 pb-2 text-xs font-black uppercase tracking-wide text-emerald-300">Salary and requirements</h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="text-xs font-semibold text-slate-300">Salary / Pay Range
                    <input value={resubmissionDraft.salary || ''} onChange={(e) => updateResubmissionField('salary', e.target.value)} maxLength={120} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Currency
                    <select value={resubmissionDraft.currency || 'PKR'} onChange={(e) => updateResubmissionField('currency', e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">
                      {['PKR','USD','GBP','EUR','CAD','AUD','AED','SAR'].map((value) => <option key={value}>{value}</option>)}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Experience Level
                    <select value={resubmissionDraft.experienceLevel || 'Entry'} onChange={(e) => updateResubmissionField('experienceLevel', e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">
                      {['Entry','Mid','Senior','Lead','Executive'].map((value) => <option key={value}>{value}</option>)}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Department
                    <input value={resubmissionDraft.department || ''} onChange={(e) => updateResubmissionField('department', e.target.value)} maxLength={120} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Job Category
                    <input value={resubmissionDraft.jobCategory || ''} onChange={(e) => updateResubmissionField('jobCategory', e.target.value)} maxLength={100} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Total Vacancies
                    <input type="number" min="0" value={resubmissionDraft.totalVacancies ?? ''} onChange={(e) => updateResubmissionField('totalVacancies', e.target.value === '' ? undefined : Number(e.target.value))} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Minimum Age
                    <input type="number" min="0" value={resubmissionDraft.minimumAge ?? ''} onChange={(e) => updateResubmissionField('minimumAge', e.target.value === '' ? undefined : Number(e.target.value))} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Maximum Age
                    <input type="number" min="0" value={resubmissionDraft.maximumAge ?? ''} onChange={(e) => updateResubmissionField('maximumAge', e.target.value === '' ? undefined : Number(e.target.value))} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                </div>
                <label className="block text-xs font-semibold text-slate-300">Job Description *
                  <textarea value={resubmissionDraft.description || ''} onChange={(e) => updateResubmissionField('description', e.target.value)} rows={7} maxLength={30000} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                </label>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="text-xs font-semibold text-slate-300">Requirements (one per line)
                    <textarea value={(resubmissionDraft.requirements || []).join('\n')} onChange={(e) => updateResubmissionField('requirements', parseResubmissionLines(e.target.value))} rows={5} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Responsibilities (one per line)
                    <textarea value={(resubmissionDraft.responsibilities || []).join('\n')} onChange={(e) => updateResubmissionField('responsibilities', parseResubmissionLines(e.target.value))} rows={5} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Benefits (one per line)
                    <textarea value={(resubmissionDraft.benefits || []).join('\n')} onChange={(e) => updateResubmissionField('benefits', parseResubmissionLines(e.target.value))} rows={4} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Skills / Tags (one per line)
                    <textarea value={(resubmissionDraft.tags || []).join('\n')} onChange={(e) => updateResubmissionField('tags', parseResubmissionLines(e.target.value))} rows={4} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                </div>
              </section>

              <section className="space-y-3">
                <h4 className="border-b border-slate-800 pb-2 text-xs font-black uppercase tracking-wide text-emerald-300">Application and important dates</h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="text-xs font-semibold text-slate-300">Application Type
                    <select value={resubmissionDraft.applicationType || 'external'} onChange={(e) => updateResubmissionField('applicationType', e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">
                      <option value="internal">Portal application</option><option value="external">External application</option><option value="both">Both</option>
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Application URL
                    <input type="url" value={resubmissionDraft.applicationUrl || ''} onChange={(e) => updateResubmissionField('applicationUrl', e.target.value)} maxLength={2000} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">External Apply URL
                    <input type="url" value={resubmissionDraft.externalApplyUrl || ''} onChange={(e) => updateResubmissionField('externalApplyUrl', e.target.value)} maxLength={2000} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Original Apply URL
                    <input type="url" value={resubmissionDraft.originalApplyUrl || ''} onChange={(e) => updateResubmissionField('originalApplyUrl', e.target.value)} maxLength={2000} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Contact Email
                    <input type="email" value={resubmissionDraft.contactEmail || ''} onChange={(e) => updateResubmissionField('contactEmail', e.target.value)} maxLength={254} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">Contact Email / Phone
                    <input value={resubmissionDraft.contactEmailOrPhone || ''} onChange={(e) => updateResubmissionField('contactEmailOrPhone', e.target.value)} maxLength={254} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                  {[
                    ['applicationStartDate','Application Start Date'],
                    ['deadlineDate','Application Deadline'],
                    ['expiryDate','Listing Expiry Date'],
                    ['futureIntakeDate','Future Intake Date']
                  ].map(([field,label]) => (
                    <label key={field} className="text-xs font-semibold text-slate-300">{label}
                      <input type="date" value={String((resubmissionDraft as any)[field] || '').slice(0,10)} onChange={(e) => updateResubmissionField(field as keyof Job, e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                    </label>
                  ))}
                </div>
              </section>

              <section className="space-y-3">
                <h4 className="border-b border-slate-800 pb-2 text-xs font-black uppercase tracking-wide text-emerald-300">Government / newspaper details (if applicable)</h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-300"><input type="checkbox" checked={Boolean(resubmissionDraft.isGovtJob)} onChange={(e) => updateResubmissionField('isGovtJob', e.target.checked)} /> Government job</label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-300"><input type="checkbox" checked={Boolean(resubmissionDraft.isNewspaperAd)} onChange={(e) => updateResubmissionField('isNewspaperAd', e.target.checked)} /> Newspaper advertisement</label>
                  {[
                    ['govtDepartment','Government Department'],
                    ['govtScale','BPS / Scale'],
                    ['govtCategory','Government Category'],
                    ['newspaperName','Newspaper Name'],
                    ['newspaperDate','Newspaper Date'],
                    ['clippingImageUrl','Newspaper Clipping URL'],
                    ['employmentType','Employment Type'],
                    ['ageLimit','Age Limit'],
                    ['qualificationSummary','Qualification Summary'],
                    ['domicile','Domicile / Quota'],
                    ['challanFee','Challan Fee'],
                    ['ageRelaxationNote','Age Relaxation']
                  ].map(([field,label]) => (
                    <label key={field} className="text-xs font-semibold text-slate-300">{label}
                      <input value={String((resubmissionDraft as any)[field] || '')} onChange={(e) => updateResubmissionField(field as keyof Job, e.target.value)} maxLength={2000} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                    </label>
                  ))}
                  <label className="text-xs font-semibold text-slate-300">Advertised Positions (one per line)
                    <textarea value={(resubmissionDraft.advertisedPositions || []).join('\n')} onChange={(e) => updateResubmissionField('advertisedPositions', parseResubmissionLines(e.target.value))} rows={3} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
                  </label>
                </div>
              </section>
            </div>
            <div className="sticky bottom-0 flex flex-col-reverse gap-2 border-t border-slate-800 bg-slate-950 p-4 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setResubmissionDraft(null)} className="rounded-xl border border-slate-700 px-4 py-2.5 text-xs font-bold text-slate-300 hover:bg-slate-800">Cancel</button>
              <button
                type="button"
                disabled={Boolean(resubmittingJobId) || !String(resubmissionDraft.title || '').trim() || !String(resubmissionDraft.company || '').trim() || !String(resubmissionDraft.description || '').trim()}
                onClick={async () => {
                  const jobId = String(resubmissionDraft.id);
                  setResubmittingJobId(jobId);
                  try {
                    const result: any = await api.jobs.resubmitRejected(jobId, resubmissionDraft);
                    if (!result?.success) throw new Error(result?.message || 'Resubmission failed.');
                    setOwnSubmissionHistory((current) => current.map((item) => item.id === jobId ? result.job : item));
                    setResubmissionDraft(null);
                    window.alert('Corrected job submitted again. It is now Pending admin review.');
                  } catch (error: any) {
                    window.alert(error?.message || 'Could not resubmit this job.');
                  } finally {
                    setResubmittingJobId(null);
                  }
                }}
                className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {resubmittingJobId ? 'Submitting…' : 'Submit corrected job for review'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* USER JOB GOOGLE SEARCH SEO & SCHEMA PREVIEW MODAL */}
      {userJobSeoPreview && (
        <JobSeoPreviewModal
          job={userJobSeoPreview}
          isOpen={!!userJobSeoPreview}
          onClose={() => setUserJobSeoPreview(null)}
        />
      )}

      {/* STANDALONE WALLET DEPOSIT MODAL */}
      {openStandaloneDepositModal && (
        <WalletDepositModal
          isOpen={true}
          initialAmount={standaloneDepositAmount}
          attachedPlan={standaloneDepositPlan}
          currentWalletBalance={Number(currentUser.walletBalance || 0)}
          onClose={() => {
            setOpenStandaloneDepositModal(false);
            setStandaloneDepositPlan(null);
          }}
          onDepositWallet={async (depositData) => {
            if (onDepositFunds) {
              return await onDepositFunds(depositData);
            }
            return { success: false, message: 'Deposit service unavailable.' };
          }}
        />
      )}

      {/* DIRECT TOP-UP MODAL FOR PAID JOB PACKAGES NEEDING WALLET TOP-UP */}
      {jobTopUpTargetTx && (
        <WalletDepositModal
          isOpen={true}
          initialAmount={Math.max(100, Number((jobTopUpTargetTx as any).jobPurchaseShortfallPkr || 0))}
          attachedPlan={{
            id: String((jobTopUpTargetTx as any).requestedPlanId || `job_tier_${(jobTopUpTargetTx as any).requestedJobPurchase?.priorityTier || 'standard'}`),
            name: String((jobTopUpTargetTx as any).requestedJobPurchase?.tierName || 'Paid Job Listing'),
            pricePkr: Number((jobTopUpTargetTx as any).requestedJobPurchase?.totalCostPkr || 0),
            durationDays: Number((jobTopUpTargetTx as any).requestedJobPurchase?.durationDays || 30)
          } as AttachedDepositPlan}
          forceFixedAmounts
          jobPurchase={{
            requestedPlanId: String((jobTopUpTargetTx as any).requestedPlanId || `job_tier_${(jobTopUpTargetTx as any).requestedJobPurchase?.priorityTier || 'standard'}`),
            jobPricingOptions: {
              priorityTier: String((jobTopUpTargetTx as any).requestedJobPurchase?.priorityTier || 'standard'),
              featured: Boolean((jobTopUpTargetTx as any).requestedJobPurchase?.featured),
              urgent: Boolean((jobTopUpTargetTx as any).requestedJobPurchase?.urgent),
              pinnedTop: Boolean((jobTopUpTargetTx as any).requestedJobPurchase?.isPinnedTop),
              futureJob: Boolean((jobTopUpTargetTx as any).requestedJobPurchase?.isFutureJob),
              vipBundle: Boolean((jobTopUpTargetTx as any).requestedJobPurchase?.vipBundle)
            },
            jobDraftSnapshot: ((jobTopUpTargetTx as any).jobPurchaseSnapshot?.jobDraftSnapshot || (jobTopUpTargetTx as any).requestedJobPurchase?.jobDraftSnapshot || {})
          }}
          currentWalletBalance={Number(currentUser.walletBalance || 0)}
          onClose={() => setJobTopUpTargetTx(null)}
          onDepositWallet={async (depositData) => {
            if (onDepositFunds) {
              return await onDepositFunds(depositData);
            }
            return { success: false, message: 'Deposit service unavailable.' };
          }}
        />
      )}

      {/* PAID JOB WALLET TOP-UP: ADMIN-CONFIGURED FIXED AMOUNTS ONLY */}
      <WalletDepositModal
        isOpen={showJobWalletDepositModal}
        initialAmount={Math.max(
          1,
          Number(calculatedPostingFee || 0) - Math.max(0, Number(currentUser.walletBalance) || 0)
        )}
        minDefaultDepositPkr={500}
        attachedPlan={pendingJobData ? {
          id: `job_tier_${String(pendingJobData.priorityTier || priorityTier || 'standard')}`,
          name: `${String(pendingJobData.priorityTier || priorityTier || 'standard')} Job Package`,
          pricePkr: Number(calculatedPostingFee ?? 0),
          durationDays: 30
        } : null}
        jobPurchase={pendingJobData ? {
          requestedPlanId: `job_tier_${String(pendingJobData.priorityTier || priorityTier || 'standard')}`,
          jobPricingOptions: {
            priorityTier: String(pendingJobData.priorityTier || priorityTier || 'standard'),
            featured: Boolean(pendingJobData.featured),
            urgent: Boolean(pendingJobData.urgent),
            pinnedTop: Boolean(pendingJobData.isPinnedTop),
            futureJob: Boolean(pendingJobData.isFutureJob),
            vipBundle: Boolean(pendingJobData.vipBundle),
            government: Boolean(pendingJobData.isGovtJob),
            newspaper: Boolean(pendingJobData.isNewspaperAd)
          },
          jobDraftSnapshot: pendingJobData as unknown as Record<string, any>
        } : undefined}
        currentWalletBalance={Number(currentUser.walletBalance || 0)}
        forceFixedAmounts
        onClose={() => {
          setShowJobWalletDepositModal(false);
          setPendingJobData(null);
        }}
        onDepositWallet={async (depositData) => {
          if (onDepositFunds) {
            return await onDepositFunds(depositData);
          }
          return { success: false, message: 'Wallet deposit service is unavailable.' };
        }}
      />

      {/* PAYMENT TRANSACTION DETAILS & RESUBMIT MODAL */}
      {selectedPaymentTransaction && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-2.5 sm:p-6 bg-slate-950/80 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Payment transaction details">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl p-3.5 sm:p-6 space-y-3 sm:space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-2.5 sm:pb-3">
              <div>
                <h3 className="text-sm sm:text-lg font-black text-white">Payment Transaction Details</h3>
                <p className="text-[10px] sm:text-[11px] text-slate-400 mt-0.5 sm:mt-1">Reference: {selectedPaymentTransaction.transactionId || selectedPaymentTransaction.id}</p>
              </div>
              <button type="button" onClick={() => setSelectedPaymentTransaction(null)} className="p-1.5 sm:p-2 rounded-lg bg-slate-800 text-slate-300 hover:text-white cursor-pointer" aria-label="Close details"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {[
                ['Date & Time', selectedPaymentTransaction.dateTime],
                ['Transaction Type', selectedPaymentTransaction.type],
                ['Amount', `${selectedPaymentTransaction.currency || 'PKR'} ${Number(selectedPaymentTransaction.amount || 0).toLocaleString()}`],
                ['Payment Method', selectedPaymentTransaction.paymentMethod],
                ['Status', getPaymentStatusPresentation(selectedPaymentTransaction.status).label],
                ['Item / Campaign', selectedPaymentTransaction.jobTitleRef || selectedPaymentTransaction.adTitleRef || '—'],
                ['Sender Name', selectedPaymentTransaction.senderName],
                ['Sender Account / Phone', selectedPaymentTransaction.senderPhoneOrAccount],
                ['Bank / Wallet', selectedPaymentTransaction.depositBankOrWalletName],
                ['Verified At', selectedPaymentTransaction.verifiedAt],
                ['Verified By', selectedPaymentTransaction.verifiedBy],
                ['Admin Note', selectedPaymentTransaction.adminNote],
                ['Rejection Reason', selectedPaymentTransaction.rejectionReason],
                ['Proof Note', selectedPaymentTransaction.proofNote]
              ].filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '').map(([label, value]) => (
                <div key={label} className="p-2 sm:p-3 bg-slate-950 border border-slate-800 rounded-xl min-w-0">
                  <div className="text-[9px] sm:text-[10px] uppercase tracking-wide text-slate-500 font-bold mb-0.5 sm:mb-1 truncate">{label}</div>
                  <div className="text-slate-200 break-words text-[11px] sm:text-xs">{String(value)}</div>
                </div>
              ))}
            </div>
            {(() => {
              const txId = String(selectedPaymentTransaction.id);
              const resolvedProofUrl = selectedPaymentTransaction.proofScreenshotUrl || loadedProofUrls[txId];
              if (resolvedProofUrl) {
                return (
                  <div className="space-y-2">
                    <div className="rounded-xl border border-slate-800 bg-slate-950 p-2 flex items-center justify-center">
                      <img src={resolvedProofUrl} alt="Submitted payment receipt" className="max-h-60 object-contain rounded-lg" />
                    </div>
                    <a href={resolvedProofUrl} download={`receipt-${selectedPaymentTransaction.transactionId || txId}.jpg`} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-bold">
                      <FileText className="w-4 h-4" /> Download submitted payment proof
                    </a>
                  </div>
                );
              }
              if (loadingProofId === txId) {
                return (
                  <div className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800 text-slate-300 text-xs font-semibold">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-400" /> Loading submitted payment proof...
                  </div>
                );
              }
              if ((selectedPaymentTransaction as any).hasProofScreenshot) {
                return (
                  <button
                    type="button"
                    onClick={() => {
                      setLoadingProofId(txId);
                      api.transactions.getProof(txId)
                        .then((res) => {
                          if (res?.success && res.proofScreenshotUrl) {
                            setLoadedProofUrls((prev) => ({ ...prev, [txId]: res.proofScreenshotUrl as string }));
                          }
                        })
                        .catch(() => {})
                        .finally(() => setLoadingProofId((curr) => (curr === txId ? null : curr)));
                    }}
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-bold cursor-pointer"
                  >
                    <FileText className="w-4 h-4" /> View submitted payment proof
                  </button>
                );
              }
              return null;
            })()}
            {selectedPaymentTransaction.status === 'Failed' &&
              (selectedPaymentTransaction as any).paymentResubmissionAllowed === true &&
              (['Advertisement', 'Job Posting', 'Job Posting Fee'].includes(String(selectedPaymentTransaction.type)) || (selectedPaymentTransaction.type === 'Wallet Deposit' && (Boolean((selectedPaymentTransaction as any).requestedCampaignPurchase) || Boolean((selectedPaymentTransaction as any).requestedJobPurchase)))) &&
              selectedPaymentTransaction.paymentMethod !== 'Wallet Balance' && (
              <form onSubmit={async (event) => {
                event.preventDefault();
                if (paymentResubmitBusy) return;
                setPaymentResubmitBusy(true);
                setPaymentResubmitMessage('');
                try {
                  const result: any = await api.transactions.resubmit(String(selectedPaymentTransaction.id), { ...paymentResubmitDraft, customFieldValues: paymentResubmitCustomFields });
                  if (!result?.success || !result.transaction) throw new Error(result?.message || 'Payment proof could not be resubmitted.');
                  const updatedTx = result.transaction as PaymentTransaction;
                  setPaymentTransactionOverrides((previous) => ({ ...previous, [String(updatedTx.id)]: updatedTx }));
                  setSelectedPaymentTransaction(updatedTx);
                  setPaymentResubmitMessage(result.message || 'Proof submitted for verification.');
                } catch (error: any) {
                  setPaymentResubmitMessage(error?.message || 'Payment proof could not be resubmitted.');
                } finally {
                  setPaymentResubmitBusy(false);
                }
              }} className="p-3 bg-amber-500/5 border border-amber-500/30 rounded-xl space-y-3">
                <div>
                  <h4 className="text-sm font-black text-amber-300">Resubmit payment proof</h4>
                  <p className="text-[11px] text-slate-400 mt-1">Your original Purchase ID and selected amount/package will remain unchanged. Only new proof details are submitted.</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input value={paymentResubmitDraft.transactionId} onChange={(event) => setPaymentResubmitDraft((old) => ({ ...old, transactionId: event.target.value }))} placeholder="New transaction ID / reference" className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs" />
                  <input value={paymentResubmitDraft.senderName} onChange={(event) => setPaymentResubmitDraft((old) => ({ ...old, senderName: event.target.value }))} placeholder="Sender / account holder name" className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs" />
                  <input value={paymentResubmitDraft.senderPhoneOrAccount} onChange={(event) => setPaymentResubmitDraft((old) => ({ ...old, senderPhoneOrAccount: event.target.value }))} placeholder="Sender phone / account" className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs" />
                  <input value={paymentResubmitDraft.depositBankOrWalletName} onChange={(event) => setPaymentResubmitDraft((old) => ({ ...old, depositBankOrWalletName: event.target.value }))} placeholder="Bank / wallet name" className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">New payment receipt (JPEG, PNG or WebP)</label>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    if (file.size > 5 * 1024 * 1024) {
                      setPaymentResubmitMessage('Receipt image must be 5 MB or smaller.');
                      event.target.value = '';
                      return;
                    }
                    readAndCompressReceiptImage(file, 5 * 1024 * 1024)
                      .then((dataUrl) => setPaymentResubmitDraft((old) => ({ ...old, proofScreenshotUrl: dataUrl })))
                      .catch(() => setPaymentResubmitMessage('Could not read the receipt image. Please select it again.'));
                  }} className="block w-full text-[11px] text-slate-300 file:mr-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-slate-700 file:text-white" />
                </div>
                {(enabledPaymentMethods.find((method) => method.name === selectedPaymentTransaction.paymentMethod || method.id === selectedPaymentTransaction.paymentMethod)?.customFields || []).map((field: any) => (
                  <div key={String(field.id)} className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-400">{field.label}{field.required ? ' *' : ''}</label>
                    <input type={field.type === 'number' ? 'number' : 'text'} required={field.required === true} value={paymentResubmitCustomFields[String(field.id)] || ''} onChange={(event) => setPaymentResubmitCustomFields((old) => ({ ...old, [String(field.id)]: event.target.value }))} placeholder={field.placeholder || field.label} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs" />
                  </div>
                ))}
                <textarea value={paymentResubmitDraft.proofNote} onChange={(event) => setPaymentResubmitDraft((old) => ({ ...old, proofNote: event.target.value }))} rows={2} placeholder="Payment note / additional proof details" className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs" />
                <div className="flex justify-end">
                  <button type="submit" disabled={paymentResubmitBusy} className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-black">
                    {paymentResubmitBusy ? 'Submitting...' : 'Resubmit same Purchase ID'}
                  </button>
                </div>
              </form>
            )}
            {paymentResubmitMessage && <p className="text-[11px] text-amber-200">{paymentResubmitMessage}</p>}
            <div className="flex justify-end pt-2 border-t border-slate-800">
              <button type="button" onClick={() => setSelectedPaymentTransaction(null)} className="px-4 py-2 rounded-lg bg-slate-800 text-slate-200 text-xs font-bold">Close</button>
            </div>
          </div>
        </div>
      )}

      {/* DEDICATED ESCROW & BUDGET PROTECTION DETAILS MODAL */}
      {showEscrowDetailsModal && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/85 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Escrow budget and holdings breakdown"
        >
          <div className="w-full max-w-2xl max-h-[88vh] bg-slate-900 border border-slate-700 rounded-2xl flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="p-3.5 sm:p-4 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-950/70">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-black text-white truncate">
                    Escrow &amp; Budget Protection Details
                  </h3>
                  <p className="text-[11px] text-slate-400 truncate">
                    Full breakdown of funds reserved for ad campaigns &amp; job listings
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEscrowDetailsModal(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer shrink-0"
                aria-label="Close escrow details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="p-3.5 sm:p-5 overflow-y-auto space-y-3.5 flex-1 text-xs">
              {/* Reassurance Banner */}
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-slate-200 space-y-1">
                <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>100% Protected Escrow Guarantee</span>
                </div>
                <p className="text-[11px] text-slate-300 leading-snug">
                  When you purchase an Ad Campaign or Premium Job, the cost is reserved from your available wallet into Escrow. Your funds are never lost: they are only charged when approved and published live. If rejected or cancelled, the entire reserved amount returns immediately to your available wallet.
                </p>
              </div>

              {/* 3-Part Financial Balance Summary */}
              <div className="grid grid-cols-3 gap-2">
                <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 space-y-0.5">
                  <div className="text-[10px] uppercase font-bold text-slate-400 truncate">Available Balance</div>
                  <div className="text-xs sm:text-sm font-black text-emerald-400 font-mono tabular-nums truncate">
                    PKR {(currentUser.walletBalance ?? 0).toLocaleString()}
                  </div>
                  <div className="text-[9px] text-slate-500 truncate">Ready to spend</div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-950 border border-amber-500/30 space-y-0.5">
                  <div className="text-[10px] uppercase font-bold text-amber-300 truncate">Reserved in Escrow</div>
                  <div className="text-xs sm:text-sm font-black text-amber-300 font-mono tabular-nums truncate">
                    PKR {displayedEscrowHeld.toLocaleString()}
                  </div>
                  <div className="text-[9px] text-slate-500 truncate">Guaranteed locked</div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 space-y-0.5">
                  <div className="text-[10px] uppercase font-bold text-slate-400 truncate">Total Account Value</div>
                  <div className="text-xs sm:text-sm font-black text-white font-mono tabular-nums truncate">
                    PKR {((currentUser.walletBalance ?? 0) + displayedEscrowHeld).toLocaleString()}
                  </div>
                  <div className="text-[9px] text-slate-500 truncate">Wallet + Escrow</div>
                </div>
              </div>

              {/* Filter Chips */}
              <div className="flex items-center gap-1.5 border-b border-slate-800 pb-2">
                {[
                  { id: 'all', label: `All Items (${readyCampaignPurchases.length + pendingEscrowAds.length + readyJobPurchases.length + pendingEscrowJobs.length + campaignPurchasesNeedingTopUp.length + jobPurchasesNeedingTopUp.length})` },
                  { id: 'campaigns', label: `Campaigns (${readyCampaignPurchases.length + pendingEscrowAds.length + campaignPurchasesNeedingTopUp.length})` },
                  { id: 'jobs', label: `Jobs (${readyJobPurchases.length + pendingEscrowJobs.length + jobPurchasesNeedingTopUp.length})` }
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setEscrowModalFilter(f.id as any)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                      escrowModalFilter === f.id
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Itemized List */}
              <div className="space-y-2.5">
                {/* 1. Ready Campaign Purchases */}
                {(escrowModalFilter === 'all' || escrowModalFilter === 'campaigns') &&
                  readyCampaignPurchases.map((tx: any) => {
                    const snapshot = tx.campaignPurchaseSnapshot || {};
                    const placementLabel = snapshot.placement ? getPlacementDisplayName(snapshot.placement as AdPlacement) : 'Ad Campaign Package';
                    const durationLabel = String(snapshot.durationDisplay || snapshot.durationPresetId || 'Standard Timeframe');
                    const cost = Math.max(0, Number(tx.escrowAmount || snapshot.totalCostPkr || 0));

                    return (
                      <div key={`modal-ad-ready-${String(tx.id)}`} className="p-3 rounded-xl bg-slate-950 border border-emerald-500/30 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-white text-xs sm:text-sm">{placementLabel}</span>
                              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[10px] uppercase">
                                Ready to Complete Setup
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              Duration: {durationLabel} · Purchased on {tx.dateTime || 'Verified'} · Ref #{String(tx.transactionId || tx.id)}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-[10px] uppercase font-bold text-slate-500">Reserved Amount</div>
                            <div className="text-xs sm:text-sm font-black text-emerald-400 font-mono tabular-nums">
                              PKR {cost.toLocaleString()}
                            </div>
                          </div>
                        </div>
                        <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[10px] text-slate-400">
                            Placement &amp; duration are locked. Complete creative details to launch.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setShowEscrowDetailsModal(false);
                              setPendingTopUpPurchaseTxId(null);
                              setPendingCampaignPurchaseTxId(String(tx.id));
                              setCampaignActionNonce((n) => n + 1);
                              setCampaignSubTab('create');
                              setActiveTab('campaigns');
                              setActiveNavId('ads-create');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer"
                          >
                            Complete Campaign Setup Now →
                          </button>
                        </div>
                      </div>
                    );
                  })}

                {/* 2. Pending Escrow Ads under review */}
                {(escrowModalFilter === 'all' || escrowModalFilter === 'campaigns') &&
                  pendingEscrowAds.map((ad: any) => {
                    const cost = Math.max(0, Number(ad.escrowAmount || ad.campaignCostPkr || ad.cost || 0));
                    return (
                      <div key={`modal-ad-pending-${String(ad.id)}`} className="p-3 rounded-xl bg-slate-950 border border-amber-500/30 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-white text-xs sm:text-sm truncate">{ad.headline || 'Ad Campaign'}</span>
                              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px] uppercase">
                                Under Admin Review · Escrow Held
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              Placement: {getPlacementDisplayName(ad.placement as AdPlacement)} · Ad ID: {String(ad.id)}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-[10px] uppercase font-bold text-slate-500">Held in Escrow</div>
                            <div className="text-xs sm:text-sm font-black text-amber-300 font-mono tabular-nums">
                              PKR {cost.toLocaleString()}
                            </div>
                          </div>
                        </div>
                        <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2">
                          <p className="text-[10px] text-slate-400">
                            Under administrator review. Funds finalize only upon approval; refunded if rejected.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setShowEscrowDetailsModal(false);
                              setCampaignSubTab('my-campaigns');
                              setActiveTab('campaigns');
                              setActiveNavId('ads-list');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
                          >
                            View in Campaigns Hub
                          </button>
                        </div>
                      </div>
                    );
                  })}

                {/* 3. Ready Job Purchases */}
                {(escrowModalFilter === 'all' || escrowModalFilter === 'jobs') &&
                  readyJobPurchases.map((tx: any) => {
                    const snapshot = tx.jobPurchaseSnapshot || {};
                    const cost = Math.max(0, Number(tx.escrowAmount || snapshot.totalCostPkr || 0));

                    return (
                      <div key={`modal-job-ready-${String(tx.id)}`} className="p-3 rounded-xl bg-slate-950 border border-sky-500/30 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-white text-xs sm:text-sm">
                                {String(snapshot.tierName || 'Premium Job Posting Package')}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 font-bold text-[10px] uppercase">
                                Ready to Post
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              Paid on {tx.dateTime || 'Verified'} · Ref #{String(tx.transactionId || tx.id)}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-[10px] uppercase font-bold text-slate-500">Reserved Amount</div>
                            <div className="text-xs sm:text-sm font-black text-sky-400 font-mono tabular-nums">
                              PKR {cost.toLocaleString()}
                            </div>
                          </div>
                        </div>
                        <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[10px] text-slate-400">
                            Job posting fee is reserved. Complete job vacancy details to publish.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setShowEscrowDetailsModal(false);
                              setLockedJobPurchase(tx);
                              if (snapshot.priorityTier) setPriorityTier(snapshot.priorityTier);
                              restorePaidJobDraft(snapshot.jobDraftSnapshot);
                              setActiveTab('post-job');
                              setActiveNavId('emp-post');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 font-black text-xs cursor-pointer"
                          >
                            Complete Job Post Now →
                          </button>
                        </div>
                      </div>
                    );
                  })}

                {/* 4. Pending Escrow Jobs under review */}
                {(escrowModalFilter === 'all' || escrowModalFilter === 'jobs') &&
                  pendingEscrowJobs.map((job: any) => {
                    const cost = Math.max(0, Number(job.escrowAmount || job.postingFee || job.fee || 0));
                    return (
                      <div key={`modal-job-pending-${String(job.id)}`} className="p-3 rounded-xl bg-slate-950 border border-amber-500/30 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-white text-xs sm:text-sm truncate">{job.title} at {job.company}</span>
                              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px] uppercase">
                                Under Admin Review · Escrow Held
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              Priority: {String(job.priorityTier || 'Standard')} · Job ID: {String(job.id)}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-[10px] uppercase font-bold text-slate-500">Held in Escrow</div>
                            <div className="text-xs sm:text-sm font-black text-amber-300 font-mono tabular-nums">
                              PKR {cost.toLocaleString()}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                {/* 5. Packages Needing Top-up */}
                {(escrowModalFilter === 'all' || escrowModalFilter === 'campaigns') &&
                  campaignPurchasesNeedingTopUp.map((tx: any) => {
                    const snapshot = tx.requestedCampaignPurchase || {};
                    const placementLabel = snapshot.placement ? getPlacementDisplayName(snapshot.placement as AdPlacement) : 'Campaign Package';
                    const shortfall = Math.max(0, Number(tx.campaignPurchaseShortfallPkr || 0));
                    return (
                      <div key={`modal-topup-ad-${String(tx.id)}`} className="p-3 rounded-xl bg-slate-950 border border-amber-500/40 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold text-white text-xs">{placementLabel} (Top-up Required)</div>
                            <div className="text-[11px] text-amber-300">Remaining to deposit: PKR {shortfall.toLocaleString()}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setShowEscrowDetailsModal(false);
                              setStandaloneDepositAmount(Math.max(100, shortfall || 2500));
                              setStandaloneDepositPlan({
                                id: String(tx.requestedPlanId || `ad_${snapshot.placement || 'feed-inline'}_${snapshot.durationPresetId || '7d'}`),
                                name: `${placementLabel} (${snapshot.durationDisplay || 'Selected'})`,
                                pricePkr: Number(snapshot.totalCostPkr || 0),
                                durationDays: 30
                              });
                              setOpenStandaloneDepositModal(true);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs cursor-pointer"
                          >
                            Top up &amp; Reserve →
                          </button>
                        </div>
                      </div>
                    );
                  })}

                {/* Empty State */}
                {readyCampaignPurchases.length === 0 &&
                  pendingEscrowAds.length === 0 &&
                  readyJobPurchases.length === 0 &&
                  pendingEscrowJobs.length === 0 &&
                  campaignPurchasesNeedingTopUp.length === 0 &&
                  jobPurchasesNeedingTopUp.length === 0 && (
                    <div className="p-8 text-center bg-slate-950/60 border border-slate-800 rounded-2xl space-y-2">
                      <ShieldCheck className="w-8 h-8 text-slate-600 mx-auto" />
                      <div className="font-bold text-white text-sm">No Active Escrow Holdings</div>
                      <p className="text-xs text-slate-400 max-w-sm mx-auto">
                        You currently have no funds held in Escrow. Your full balance of PKR {(currentUser.walletBalance ?? 0).toLocaleString()} is available in your active wallet.
                      </p>
                    </div>
                  )}
              </div>
            </div>

            {/* Footer */}
            <div className="p-3 sm:p-4 border-t border-slate-800 bg-slate-950/70 flex items-center justify-between gap-2">
              <div className="text-[11px] text-slate-400">
                Escrow balance: <strong className="text-amber-300 font-mono">PKR {displayedEscrowHeld.toLocaleString()}</strong>
              </div>
              <button
                type="button"
                onClick={() => setShowEscrowDetailsModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      </div>
    </div>
  );
};