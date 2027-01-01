import { readSeoFeedScope, matchesSeoFeedScope } from './shared/seoFeedScope';
import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react';
import { Header } from './components/Header';
import { PublicSeoLandingPages } from './components/PublicSeoLandingPages';
import { HeroSection } from './components/HeroSection';
import { LandingDesign45Hero } from './components/LandingDesign45Hero';
import { SeoLandingIntro } from './components/SeoLandingIntro';
import { Filters } from './components/Filters';
import { JobListings } from './components/JobListings';
import { JobDetailModal } from './components/JobDetailModal';
import { CandidateApplicationModal } from './components/CandidateApplicationModal';
import { SubscriptionModal } from './components/SubscriptionModal';
import { CvBuilder } from './components/CvBuilder';
import { CvPaywallModal } from './components/CvPaywallModal';
import { CvDesignCheckoutModal } from './components/CvDesignCheckoutModal';
import { AdminLoginModal } from './components/AdminLoginModal';
import { AdminDashboard } from './components/AdminDashboard';
import { CompleteFeeConfigSavePayload } from './components/admin/AdminFeeManager';
import { AuthModal } from './components/AuthModal';
import { UserDashboard } from './components/UserDashboard';
import { AlertsAndSubscriptionsView } from './components/dashboard/AlertsAndSubscriptionsView';
import { UserGlobalQuickActions } from './components/UserGlobalQuickActions';
import { Footer } from './components/Footer';
import { LandingBottomShowcase } from './components/LandingBottomShowcase';
import { CountrySelectionModal } from './components/CountrySelectionModal';
import { LegalDisclaimerModal } from './components/LegalDisclaimerModal';
import { PremiumUpgradeModal } from './components/PremiumUpgradeModal';
import { PremiumEarlyAccessSection } from './components/PremiumEarlyAccessSection';
import {
  WhatsAppStickyButton,
  WhatsAppSupportConfig,
  DEFAULT_WHATSAPP_CONFIG,
  sanitizeWhatsAppConfig,
  isValidWhatsAppPhone
} from './components/WhatsAppStickyButton';
import { INITIAL_PAYMENT_TRANSACTIONS } from './data/mockTransactions';
import { api, clearStoredAuthSession, resolveCampaignMediaUrl } from './services/api';
import { cvAiApi } from './services/cvAiApi';
import { PaymentVerificationResult } from './components/admin/AdminPaymentVerificationHub';
import { BulkJobImportResult } from './components/admin/AdminDataBackupHub';

import { TopBannerAd } from './components/ads/TopBannerAd';
import { MiniBarTicker } from './components/ads/MiniBarTicker';
import { PopupAdModal } from './components/ads/PopupAdModal';
import { ToastNotificationAd } from './components/ads/ToastNotificationAd';
import { AdNotificationDrawer } from './components/ads/AdNotificationDrawer';
import {
  RotatingPromoBannersSection,
  RotatingAnnouncementCardsSection,
  RotatingSidebarAds
} from './components/ads/RotatingPlacementWidgets';
import { 
  Advertisement, 
  AdPricingConfig, 
  DEFAULT_AD_PRICING_CONFIG,
  CampaignCustomizationConfig,
  DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG,
  MiniBarDisplayLocation,
  isAdCurrentlyRunning
} from './types/ad';

import { 
  Job, 
  JobFilters, 
  Subscriber, 
  UserAccount, 
  ChatMessage, 
  CustomFormField, 
  JobPostingFeeLog, 
  PaymentTransaction, 
  JobApplication,
  JobPostingPricingConfig,
  DEFAULT_JOB_POSTING_PRICING_CONFIG,
  FeePaymentData
} from './types/job';
import { Bell, Sparkles, CheckCircle2, Shield, Search, AlertTriangle, Info, CheckCircle, ArrowRight, X, Layers, Globe, MapPin, Zap, Crown } from 'lucide-react';
import { SiteSeoConfig } from './types/adminSuite';
import { INITIAL_SITE_SEO_CONFIG } from './data/mockAdminSuiteData';
import { 
  LandingPageConfig, 
  DEFAULT_LANDING_PAGE_CONFIG, 
  DEFAULT_CATEGORY_POSTING_FEES,
  normalizeLandingDesignSystem,
  normalizeLandingBottomShowcase,
  normalizeFooterAlertsCard,
  LandingDesignSystem,
  CountryOption, 
  SUPPORTED_COUNTRIES,
  getCountrySearchValues
} from './types/landing';
import { buildActivatedCommercialCatalog, ActivatedCommercialItem } from './utils/commercialCatalog';
import { safeLocalStorageSet, safeLocalStorageGet } from './utils/safeStorage';
import { deduplicateJobsList, computeJobsDisplayTotal, retryWithBackoff, readPricingLkgSnapshot, writePricingLkgSnapshot } from './utils/portalResilience';
import { evaluateBulkJobDeleteOutcome } from './utils/bulkJobDelete';
import { isClientJobDeadlineExpired } from './utils/adminPaidJobs';

const ADMIN_ROLES = [
  'Super Admin',
  'Admin',
  'Job Moderator',
  'Scraper Manager',
  'Payment Manager',
  'Finance Manager',
  'SEO Manager',
  'Advertisement Manager'
] as const;

export interface JobUpdateResult {
  success: boolean;
  job?: Job;
  message?: string;
  refreshWarning?: string;
  auditPersisted?: boolean;
  auditWarning?: string;
}

export async function executeAuthoritativeJobUpdate(params: {
  updatedJob: Job;
  updateJobApi: (jobId: string, job: Job) => Promise<any>;
  reloadJobs: () => Promise<{ success?: boolean; message?: string } | void | any>;
}): Promise<JobUpdateResult> {
  const { updatedJob, updateJobApi, reloadJobs } = params;

  let res: any;
  try {
    res = await updateJobApi(updatedJob.id, updatedJob);
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Error updating job on backend.'
    };
  }

  if (!res || !res.success) {
    return {
      success: false,
      message: res?.message || 'Job update was not confirmed by the server.'
    };
  }

  // Server mutation is confirmed. Isolate reload so a refresh error cannot convert a confirmed save into failure.
  let refreshWarning: string | undefined;
  try {
    const reloadRes = await reloadJobs();
    if (reloadRes && typeof reloadRes === 'object' && reloadRes.success === false) {
      refreshWarning =
        reloadRes.message ||
        'Job update was saved on the server, but refreshing the job list failed.';
    }
  } catch (reloadErr: any) {
    refreshWarning =
      reloadErr?.message ||
      'Job update was saved on the server, but refreshing the job list failed.';
  }

  const auditPersisted = res.auditPersisted === false ? false : undefined;
  const auditWarning =
    typeof res.auditWarning === 'string' && res.auditWarning.trim()
      ? res.auditWarning.trim()
      : auditPersisted === false
      ? 'Job update was saved on the server, but the audit log could not be persisted.'
      : undefined;

  return {
    success: true,
    job: res.job || updatedJob,
    ...(refreshWarning ? { refreshWarning } : {}),
    ...(auditPersisted === false ? { auditPersisted: false } : {}),
    ...(auditWarning ? { auditWarning } : {}),
    ...(auditWarning ? { message: auditWarning } : {})
  };
}

function purgeExpiredClientSessionKeys() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('hybrid_auth_token');
    localStorage.removeItem('hybrid_admin_dev_passkey');
    localStorage.removeItem('hybrid_current_user');
    localStorage.removeItem('hybrid_admin_view_preference');
    localStorage.removeItem('hybrid_user_is_subscribed');
  } catch {}
}

function decodeStoredAuthTokenPayload(): Record<string, any> | null {
  if (typeof window === 'undefined') return null;
  try {
    const token = localStorage.getItem('hybrid_auth_token');
    if (!token) return null;
    const parts = token.split('.');
    if (parts.length !== 3) {
      purgeExpiredClientSessionKeys();
      return null;
    }
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    if (!payload || typeof payload !== 'object') {
      purgeExpiredClientSessionKeys();
      return null;
    }
    if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
      purgeExpiredClientSessionKeys();
      return null;
    }
    const uid = payload.userId || payload.id;
    if (!uid) {
      purgeExpiredClientSessionKeys();
      return null;
    }
    return payload;
  } catch {
    purgeExpiredClientSessionKeys();
    return null;
  }
}

function isAuthoritativeUserSubscribed(user: any): boolean {
  if (!user || typeof user !== 'object') return false;
  const status = String(user.membershipStatus || '').trim();
  if (status === 'Inactive' || status === 'Expired' || status === 'Suspended' || status === 'Cancelled') {
    return false;
  }
  const tier = String(user.membershipTier || '').trim();
  if (status === 'Active' && tier && tier.toLowerCase() !== 'free') {
    return true;
  }
  if (user.plan === 'Premium') {
    return true;
  }
  if (user.paymentStatus === 'Paid' && status === 'Active') {
    return true;
  }
  return false;
}

export function parseSafeExpiryTimestamp(expiryDate?: string): number | null {
  if (!expiryDate || typeof expiryDate !== 'string' || !expiryDate.trim()) return null;
  const ms = new Date(expiryDate.trim()).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function formatPastExpiryTimestamp(nowMs: number = Date.now()): string {
  return new Date(nowMs - 60000).toISOString().replace('T', ' ').substring(0, 16);
}

export interface BulkMembershipUpdateTarget {
  user: UserAccount;
  updates: Record<string, any>;
}

export interface BulkMembershipEnforcementPlan {
  unpaidTargets: BulkMembershipUpdateTarget[];
  expiredTargets: BulkMembershipUpdateTarget[];
  revokedTargets: BulkMembershipUpdateTarget[];
  allUpdateTargets: BulkMembershipUpdateTarget[];
  alreadyInactiveUserIds: Set<string>;
  eligibleJobSuspensions: Job[];
}

export function buildBulkMembershipEnforcementPlan(
  users: UserAccount[],
  jobs: Job[],
  pendingJobs: Job[],
  nowMs: number = Date.now()
): BulkMembershipEnforcementPlan {
  const unpaidTargets: BulkMembershipUpdateTarget[] = [];
  const expiredTargets: BulkMembershipUpdateTarget[] = [];
  const revokedTargets: BulkMembershipUpdateTarget[] = [];
  const alreadyInactiveUserIds = new Set<string>();

  for (const u of users) {
    if (!u || !u.id) continue;
    if ((ADMIN_ROLES as readonly string[]).includes(u.role)) continue;

    const expiryMs = parseSafeExpiryTimestamp(u.expiryDate);
    const isDateExpired = expiryMs !== null && expiryMs < nowMs;
    const isAlreadyRevoked = u.membershipStatus === 'Revoked';
    const isGenuinelyUnpaid =
      !isAlreadyRevoked &&
      (u.paymentStatus === 'Unpaid' ||
        u.paymentStatus === 'Overdue' ||
        u.membershipStatus === 'Unpaid');
    const isExpiredOnly =
      !isAlreadyRevoked &&
      !isGenuinelyUnpaid &&
      (u.membershipStatus === 'Expired' || isDateExpired);

    if (isAlreadyRevoked) {
      alreadyInactiveUserIds.add(u.id);
      const needsRevokedCleanup = u.plan !== 'Free' || u.autoRenew === true;
      if (needsRevokedCleanup) {
        revokedTargets.push({
          user: u,
          updates: {
            plan: 'Free',
            membershipStatus: 'Revoked',
            autoRenew: false
          }
        });
      }
    } else if (isGenuinelyUnpaid) {
      alreadyInactiveUserIds.add(u.id);
      const needsUpdate = u.plan !== 'Free' || u.membershipStatus !== 'Revoked' || u.autoRenew !== false;
      if (needsUpdate) {
        const needsImmediatePastExpiry = expiryMs === null || expiryMs > nowMs;
        unpaidTargets.push({
          user: u,
          updates: {
            plan: 'Free',
            membershipStatus: 'Revoked',
            autoRenew: false,
            ...(needsImmediatePastExpiry ? { expiryDate: formatPastExpiryTimestamp(nowMs) } : {})
          }
        });
      }
    } else if (isExpiredOnly) {
      alreadyInactiveUserIds.add(u.id);
      const needsUpdate = u.plan !== 'Free' || u.membershipStatus !== 'Expired' || u.autoRenew !== false;
      if (needsUpdate) {
        expiredTargets.push({
          user: u,
          updates: {
            plan: 'Free',
            membershipStatus: 'Expired',
            autoRenew: false
          }
        });
      }
    }
  }

  const allUpdateTargets = [...unpaidTargets, ...expiredTargets, ...revokedTargets];
  const eligibleJobSuspensions = [...jobs, ...pendingJobs].filter(
    j => j.submittedByUserId && alreadyInactiveUserIds.has(j.submittedByUserId) && j.status !== 'Suspended'
  );

  return {
    unpaidTargets,
    expiredTargets,
    revokedTargets,
    allUpdateTargets,
    alreadyInactiveUserIds,
    eligibleJobSuspensions
  };
}

export interface BulkMembershipEnforcementResult {
  success: boolean;
  updatedCount: number;
  suspendedJobsCount: number;
  failedUsers: Array<{ userId: string; message: string }>;
  jobSuspendFailed: boolean;
  message: string;
}

export async function executeBulkMembershipEnforcement(params: {
  users: UserAccount[];
  jobs: Job[];
  pendingJobs: Job[];
  updateUserProfile: (userId: string, updates: Record<string, any>) => Promise<{ success?: boolean; user?: any; message?: string }>;
  bulkUpdateJobs: (updatedJobs: Job[]) => Promise<{ success?: boolean; message?: string } | void>;
  reloadJobs: () => Promise<any>;
  applyAuthoritativeUserUpdate: (rawUser: any) => UserAccount;
  addAuditLog: (entry: { action: string; target: string; status: 'Success' | 'Warning' | 'Error'; metadata?: Record<string, any> }) => Promise<any>;
  nowMs?: number;
}): Promise<BulkMembershipEnforcementResult> {
  const plan = buildBulkMembershipEnforcementPlan(
    params.users,
    params.jobs,
    params.pendingJobs,
    params.nowMs ?? Date.now()
  );

  if (plan.allUpdateTargets.length === 0 && plan.eligibleJobSuspensions.length === 0) {
    return {
      success: true,
      updatedCount: 0,
      suspendedJobsCount: 0,
      failedUsers: [],
      jobSuspendFailed: false,
      message: 'All users currently have active, valid memberships.'
    };
  }

  const succeededUserIds = new Set<string>();
  const failedUsers: Array<{ userId: string; message: string }> = [];

  for (const target of plan.allUpdateTargets) {
    try {
      const res = await params.updateUserProfile(target.user.id, target.updates);
      if (res && res.success && res.user) {
        params.applyAuthoritativeUserUpdate(res.user);
        succeededUserIds.add(target.user.id);
      } else {
        failedUsers.push({ userId: target.user.id, message: res?.message || 'Update failed' });
      }
    } catch (err: any) {
      failedUsers.push({ userId: target.user.id, message: err?.message || 'Update error' });
    }
  }

  const failedUserIdSet = new Set(failedUsers.map(f => f.userId));
  const jobsToSuspend = plan.eligibleJobSuspensions.filter(
    j => j.submittedByUserId && !failedUserIdSet.has(j.submittedByUserId)
  );

  let suspendedJobsCount = 0;
  let jobSuspendFailed = false;
  if (jobsToSuspend.length > 0) {
    const updated = jobsToSuspend.map(j => ({
      ...j,
      status: 'Suspended' as const,
      isSuspended: true,
      rejectionReason: 'Bulk Action: Suspended due to unpaid or expired employer membership'
    }));
    try {
      const jobRes = await params.bulkUpdateJobs(updated);
      await params.reloadJobs();
      if (jobRes && jobRes.success === false) {
        jobSuspendFailed = true;
      } else {
        suspendedJobsCount = updated.length;
      }
    } catch (err) {
      console.error('Error suspending unpaid/expired member jobs on backend:', err);
      jobSuspendFailed = true;
      await params.reloadJobs();
    }
  }

  try {
    await params.addAuditLog({
      action: 'Bulk Membership Enforcement',
      target: `${succeededUserIds.size} user(s) updated, ${suspendedJobsCount} job(s) suspended`,
      status: failedUsers.length > 0 || jobSuspendFailed ? 'Warning' : 'Success',
      metadata: {
        updatedUserIds: Array.from(succeededUserIds),
        failedCount: failedUsers.length,
        suspendedJobsCount
      }
    });
  } catch {}

  if (failedUsers.length > 0 || jobSuspendFailed) {
    return {
      success: false,
      updatedCount: succeededUserIds.size,
      suspendedJobsCount,
      failedUsers,
      jobSuspendFailed,
      message:
        `Bulk enforcement completed with partial failures: ${succeededUserIds.size} user(s) updated, ` +
        `${suspendedJobsCount} job(s) suspended, ${failedUsers.length} user update(s) failed` +
        `${jobSuspendFailed ? ', and job suspension failed' : ''}.`
    };
  }

  return {
    success: true,
    updatedCount: succeededUserIds.size,
    suspendedJobsCount,
    failedUsers: [],
    jobSuspendFailed: false,
    message: `Updated ${succeededUserIds.size} user account(s) (Unpaid: ${plan.unpaidTargets.length}, Expired: ${plan.expiredTargets.length}, Revoked Cleanup: ${plan.revokedTargets.length}) and suspended ${suspendedJobsCount} active job(s).`
  };
}

export default function App() {
  // Navigation & View State
  const [activeTab, setActiveTab] = useState<'jobs' | 'cv' | 'alerts' | 'dashboard'>(() => {
    if (typeof window === 'undefined') return 'jobs';
    const path = window.location.pathname;
    if (path.startsWith('/user/dashboard')) return 'dashboard';
    if (path === '/cv') return 'cv';
    if (path === '/alerts') return 'alerts';
    return 'jobs';
  });
  const [dashboardMenuOpen, setDashboardMenuOpen] = useState(false);

  // Never restore a visitor to the previous page's scroll position. This prevents
  // the footer/bottom of a long landing page flashing before the new page starts.
  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    } catch {}
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' as ScrollBehavior });
    const firstFrame = window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' as ScrollBehavior });
    });
    return () => window.cancelAnimationFrame(firstFrame);
  }, []);

  useEffect(() => {
    const restoreTopLevelRoute = () => {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' as ScrollBehavior });
      pendingScrollTargetRef.current = null;
      const path = window.location.pathname;
      if (path.startsWith('/user/dashboard')) setActiveTab('dashboard');
      else if (path === '/cv') setActiveTab('cv');
      else if (path === '/alerts') setActiveTab('alerts');
      else if (path === '/' || path === '/jobs') setActiveTab('jobs');
    };
    window.addEventListener('popstate', restoreTopLevelRoute);
    return () => window.removeEventListener('popstate', restoreTopLevelRoute);
  }, []);
  const pendingScrollTargetRef = useRef<string | null>(null);
  const scrollToElementId = useCallback((elementId: string) => {
    let attempts = 0;
    const tryScroll = () => {
      const el = document.getElementById(elementId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        pendingScrollTargetRef.current = null;
        return;
      }
      attempts += 1;
      if (attempts < 12) {
        window.requestAnimationFrame(tryScroll);
      } else {
        pendingScrollTargetRef.current = null;
      }
    };
    window.requestAnimationFrame(tryScroll);
  }, []);

  const navigateGlobalTab = (
    tab: 'jobs' | 'cv' | 'alerts' | 'dashboard',
    options?: { scrollToId?: string; dashboardPath?: string }
  ) => {
    const nextPath =
      tab === 'dashboard'
        ? options?.dashboardPath ||
          (window.location.pathname.startsWith('/user/dashboard')
            ? window.location.pathname
            : '/user/dashboard/dash-overview')
        : tab === 'jobs'
        ? '/jobs'
        : `/${tab}`;
    if (window.location.pathname !== nextPath) window.history.pushState({}, '', nextPath);
    pendingScrollTargetRef.current = options?.scrollToId || null;
    if (!options?.scrollToId) {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' as ScrollBehavior });
    }
    if (activeTab === tab && options?.scrollToId) {
      scrollToElementId(options.scrollToId);
    }
    setActiveTab(tab);
    setDashboardMenuOpen(false);
  };
  const previousTopLevelTabRef = useRef(activeTab);
  useLayoutEffect(() => {
    const previousTab = previousTopLevelTabRef.current;
    previousTopLevelTabRef.current = activeTab;
    if (previousTab === activeTab) return;
    if (!pendingScrollTargetRef.current) {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' as ScrollBehavior });
    }
    const nextPath = activeTab === 'dashboard'
      ? (window.location.pathname.startsWith('/user/dashboard') ? window.location.pathname : '/user/dashboard/dash-overview')
      : activeTab === 'jobs' ? '/jobs' : `/${activeTab}`;
    if (window.location.pathname !== nextPath) window.history.pushState({}, '', nextPath);
  }, [activeTab]);
  const [showAdminView, setShowAdminView] = useState<boolean>(() => {
    const payload = decodeStoredAuthTokenPayload();
    const isAuthorizedAdminToken = Boolean(
      payload &&
      typeof payload.role === 'string' &&
      (ADMIN_ROLES as readonly string[]).includes(payload.role)
    );
    if (!isAuthorizedAdminToken) {
      return false;
    }
    try {
      if (localStorage.getItem('hybrid_admin_view_preference') === 'false') {
        return false;
      }
    } catch {}
    return true;
  });
  useEffect(() => {
    if (!showAdminView && pendingScrollTargetRef.current) {
      scrollToElementId(pendingScrollTargetRef.current);
    }
  }, [activeTab, showAdminView, scrollToElementId]);
  const [dismissAnnouncement, setDismissAnnouncement] = useState<boolean>(false);

  // User Country Selection State (Pop-up on entry if not set)
  const [userSelectedCountry, setUserSelectedCountry] = useState<CountryOption | null>(() => {
    try {
      const saved = localStorage.getItem('hybrid_user_country_preference');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return null;
  });

  const [showCountryModal, setShowCountryModal] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('hybrid_user_country_preference');
      return !saved; // If no preference saved, open on first visit
    } catch {
      return true;
    }
  });

  // Dynamic Landing Page Builder Configuration State (Authoritative Backend /api/pricing)
  const [landingConfig, setLandingConfig] = useState<LandingPageConfig>(DEFAULT_LANDING_PAGE_CONFIG);
  const [landingDesignSystem, setLandingDesignSystem] = useState<LandingDesignSystem>(() => normalizeLandingDesignSystem(null, DEFAULT_LANDING_PAGE_CONFIG));

  // Global SEO & Announcement State (Synchronized with Backend & Admin Suite)
  const [siteSeoConfig, setSiteSeoConfig] = useState<SiteSeoConfig>(() => {
    try {
      const saved = localStorage.getItem('career_pak_seo_config');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return INITIAL_SITE_SEO_CONFIG;
  });
  const [isSeoConfigLoading, setIsSeoConfigLoading] = useState<boolean>(true);
  const [seoConfigLoadError, setSeoConfigLoadError] = useState<string | null>(null);
  const [isSeoConfigReady, setIsSeoConfigReady] = useState<boolean>(false);

  const loadBackendSeoConfig = useCallback(async () => {
    setIsSeoConfigLoading(true);
    setSeoConfigLoadError(null);
    try {
      const res = await api.seo.getConfig();
      if (res && res.success && res.config) {
        setSiteSeoConfig(res.config);
        setIsSeoConfigReady(true);
        try {
          localStorage.setItem('career_pak_seo_config', JSON.stringify(res.config));
        } catch {}
      } else {
        const errorMsg = res?.message || 'Failed to load SEO configuration from server.';
        setSeoConfigLoadError(errorMsg);
        setIsSeoConfigReady(false);
      }
    } catch (err: any) {
      console.error('[App] Failed to load SEO configuration from backend /api/seo/config:', err);
      const errorMsg = err?.message || 'Network error communicating with SEO configuration server.';
      setSeoConfigLoadError(errorMsg);
      setIsSeoConfigReady(false);
    } finally {
      setIsSeoConfigLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBackendSeoConfig();
  }, [loadBackendSeoConfig]);

  useEffect(() => {
    try {
      if (siteSeoConfig?.siteTitle) {
        document.title = siteSeoConfig.siteTitle;
      }
    } catch (e) {}
  }, [siteSeoConfig]);

  const normalizeBackendAd = useCallback((rawAd: any): Advertisement => {
    const rawStatus = String(rawAd?.status || '').trim();
    const rawApprovalStatus = String(rawAd?.approvalStatus || '').trim();

    let normalizedStatus: Advertisement['status'] = 'active';
    let normalizedApprovalStatus: Advertisement['approvalStatus'] = 'Approved';

    if (rawStatus === 'pending' || rawStatus === 'pending_approval') {
      normalizedStatus = 'pending_approval';
      normalizedApprovalStatus = 'Pending';
    } else if (rawStatus === 'rejected') {
      normalizedStatus = 'rejected';
      normalizedApprovalStatus = 'Rejected';
    } else if (rawStatus === 'active') {
      normalizedStatus = 'active';
      normalizedApprovalStatus = 'Approved';
    } else if (rawStatus === 'paused') {
      normalizedStatus = 'paused';
      normalizedApprovalStatus =
        rawApprovalStatus === 'Pending' || rawApprovalStatus === 'Rejected'
          ? (rawApprovalStatus as Advertisement['approvalStatus'])
          : 'Approved';
    } else if (rawStatus === 'expired' || rawStatus === 'completed') {
      normalizedStatus = 'completed';
      normalizedApprovalStatus =
        rawApprovalStatus === 'Pending' || rawApprovalStatus === 'Rejected'
          ? (rawApprovalStatus as Advertisement['approvalStatus'])
          : 'Approved';
    } else if (rawStatus === 'draft') {
      normalizedStatus = 'draft';
      normalizedApprovalStatus = 'Pending';
    } else if (rawApprovalStatus === 'Pending') {
      normalizedStatus = 'pending_approval';
      normalizedApprovalStatus = 'Pending';
    } else if (rawApprovalStatus === 'Rejected') {
      normalizedStatus = 'rejected';
      normalizedApprovalStatus = 'Rejected';
    }

    // Explicit approval decisions from the backend must take precedence over
    // a generic/legacy "active" campaign status. Never promote Pending/Rejected
    // campaigns to Approved during client normalization.
    const approvalDecision = rawApprovalStatus.toLowerCase();
    if (approvalDecision === 'pending') {
      normalizedStatus = 'pending_approval';
      normalizedApprovalStatus = 'Pending';
    } else if (approvalDecision === 'rejected') {
      normalizedStatus = 'rejected';
      normalizedApprovalStatus = 'Rejected';
    } else if (approvalDecision === 'approved') {
      normalizedApprovalStatus = 'Approved';
    }

    const targetPages: Advertisement['targetPages'] =
      Array.isArray(rawAd?.targetPages) && rawAd.targetPages.length > 0
        ? rawAd.targetPages
        : ['all'];

    return {
      ...rawAd,
      id: String(rawAd?.id || ''),
      title: rawAd?.title || rawAd?.headline || 'Untitled Campaign',
      type: rawAd?.type || 'banner',
      targetPages,
      placement: rawAd?.placement || 'top-header',
      status: normalizedStatus,
      approvalStatus: normalizedApprovalStatus,
      submittedByUserId: rawAd?.submittedByUserId || rawAd?.ownerUserId || rawAd?.advertiserUserId || rawAd?.createdByUserId || rawAd?.userId,
      submittedByUserName: rawAd?.submittedByUserName || rawAd?.clientName,
      submittedByUserEmail: rawAd?.submittedByUserEmail || rawAd?.clientEmail,
      scheduledStartAt: rawAd?.scheduledStartAt || rawAd?.startDate,
      scheduledEndAt: rawAd?.scheduledEndAt || rawAd?.endDate,
      campaignCostPkr:
        typeof rawAd?.campaignCostPkr === 'number'
          ? rawAd.campaignCostPkr
          : typeof rawAd?.budget === 'number'
          ? rawAd.budget
          : undefined,
      paymentStatus: rawAd?.paymentStatus,
      walletTxId: rawAd?.walletTxId || rawAd?.paymentTransactionId,
      headline: rawAd?.headline || rawAd?.title || 'Untitled Campaign',
      bodyText: rawAd?.bodyText ?? '',
      imageUrl: resolveCampaignMediaUrl(rawAd?.imageUrl || rawAd?.image || rawAd?.creativeImage),
      ctaText: rawAd?.ctaText || undefined,
      ctaUrl: rawAd?.ctaUrl || rawAd?.destinationUrl || undefined,
      badgeText: rawAd?.badgeText || undefined,
      theme: rawAd?.theme || 'emerald',
      dismissable: typeof rawAd?.dismissable === 'boolean' ? rawAd.dismissable : true,
      impressions: typeof rawAd?.impressions === 'number' ? rawAd.impressions : 0,
      clicks: typeof rawAd?.clicks === 'number' ? rawAd.clicks : 0,
      createdAt:
        rawAd?.createdAt || 'Not recorded'
    };
  }, []);

  // Advertisements State (Single Backend Source of Truth via /api/ads)
  const [advertisements, setAdvertisements] = useState<Advertisement[]>([]);
  const [adsLoadError, setAdsLoadError] = useState<string | null>(null);
  const [isAdsLoading, setIsAdsLoading] = useState<boolean>(true);
  const adsLoadRequestRef = useRef(0);

  const loadBackendAds = useCallback(async () => {
    const requestId = ++adsLoadRequestRef.current;
    const requestToken = localStorage.getItem('hybrid_auth_token') || '';
    setIsAdsLoading(true);
    setAdsLoadError(null);

    const normalizeAndApplyAds = (rawList: any[]) => {
      const seen = new Set<string>();
      const normalizedAds: Advertisement[] = [];
      for (const rawAd of rawList) {
        if (rawAd && rawAd.id && !seen.has(String(rawAd.id))) {
          seen.add(String(rawAd.id));
          normalizedAds.push(normalizeBackendAd(rawAd));
        }
      }
      setAdvertisements(normalizedAds);
      try { localStorage.removeItem('hybrid_portal_ads'); } catch {}
      setAdsLoadError(null);
      if (requestId === adsLoadRequestRef.current) setIsAdsLoading(false);
    };

    // Retry only transient list failures. Auth/permission failures must surface
    // immediately unless a stale stored token triggered a 401 on boot/expiry, in which
    // case we clear the expired session and reload public approved campaigns cleanly.
    let lastMessage = 'Campaign list could not be loaded.';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await api.ads.getAll();
        if (requestId !== adsLoadRequestRef.current) return;

        const currentToken = localStorage.getItem('hybrid_auth_token') || '';
        const isAuth401 =
          Number((res as any)?.statusCode || 0) === 401 ||
          /401|unauthorized|session is invalid or expired|session is no longer valid/i.test(String(res?.message || ''));

        if (currentToken && currentToken !== requestToken) {
          setIsAdsLoading(false);
          return;
        }

        if (res && res.success && Array.isArray(res.advertisements)) {
          normalizeAndApplyAds(res.advertisements);
          return;
        }

        if (requestToken && isAuth401) {
          clearStoredAuthSession(requestToken);
          const anonRes = await api.ads.getAll();
          if (requestId !== adsLoadRequestRef.current) return;
          if (anonRes && anonRes.success && Array.isArray(anonRes.advertisements)) {
            normalizeAndApplyAds(anonRes.advertisements);
            return;
          }
          lastMessage = String(anonRes?.message || res?.message || 'Campaign list could not be loaded.');
          break;
        }

        lastMessage = String(res?.message || 'Invalid /api/ads response');
        const lastStatus = Number((res as any)?.statusCode || 0);
        if (
          lastStatus === 401 ||
          lastStatus === 403 ||
          /401|403|unauthorized|forbidden|permission|session is invalid or expired|session is no longer valid/i.test(lastMessage)
        ) {
          if (lastStatus === 401 && !/401|unauthorized|session/i.test(lastMessage)) {
            lastMessage = `401 ${lastMessage}`;
          } else if (lastStatus === 403 && !/403|forbidden|permission/i.test(lastMessage)) {
            lastMessage = `403 ${lastMessage}`;
          }
          break;
        }
        if (attempt < 1) await new Promise(resolve => setTimeout(resolve, 900));
      } catch (err: any) {
        if (requestId !== adsLoadRequestRef.current) return;
        lastMessage = err?.message || 'Network error while loading campaigns.';
        if (attempt < 1) await new Promise(resolve => setTimeout(resolve, 700 * (attempt + 1)));
      }
    }

    if (requestId === adsLoadRequestRef.current) {
      const visibleError = /401|unauthorized|session is invalid or expired|session is no longer valid/i.test(lastMessage)
        ? 'Your session has expired. Please sign in again to view your campaigns.'
        : /403|forbidden|permission/i.test(lastMessage)
        ? 'Your account does not have permission to view all campaigns.'
        : 'Campaign list is temporarily unavailable. The visible Active campaigns are not the complete campaign directory. Retry loading.';
      setAdsLoadError(visibleError);
      console.error('[App] Campaign list load failed after retries:', lastMessage);
    }
    if (requestId === adsLoadRequestRef.current) setIsAdsLoading(false);
  }, [normalizeBackendAd]);
  // Pricing Matrix Configuration State (Authoritative Backend /api/pricing)
  const [pricingConfig, setPricingConfig] = useState<AdPricingConfig>(DEFAULT_AD_PRICING_CONFIG);

  // Campaign Customization & Portal Page Scheduling State (Authoritative Backend /api/pricing)
  const [campaignConfig, setCampaignConfig] = useState<CampaignCustomizationConfig>({
    ...DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG,
    // Do not expose seeded/demo packages before authoritative admin settings load.
    placementOptions: [],
    durationPresets: []
  });

  // Per-Job Posting Fee & Priority Placement Pricing Configuration State (Authoritative Backend /api/pricing)
  const [jobPostingFeePkr, setJobPostingFeePkr] = useState<number>(DEFAULT_JOB_POSTING_PRICING_CONFIG.standardFeePkr);
  const [jobPostingPricing, setJobPostingPricing] = useState<JobPostingPricingConfig>(DEFAULT_JOB_POSTING_PRICING_CONFIG);
  const [cvBuilderSettings, setCvBuilderSettings] = useState<any>({});
  const [earlyAccessConfig, setEarlyAccessConfig] = useState<any>(() => {
    try {
      const cached = readPricingLkgSnapshot();
      if (cached?.earlyAccess && typeof cached.earlyAccess === 'object') {
        return cached.earlyAccess;
      }
    } catch {}
    return null;
  });

  const [isPricingLoading, setIsPricingLoading] = useState<boolean>(true);
  const [pricingLoadError, setPricingLoadError] = useState<string | null>(null);
  const [isPricingReady, setIsPricingReady] = useState<boolean>(false);

  const applyAuthoritativePricing = useCallback((pricingData: any) => {
    if (!pricingData || typeof pricingData !== 'object') return;
    if (pricingData.cvBuilder && typeof pricingData.cvBuilder === 'object') setCvBuilderSettings(pricingData.cvBuilder);

    if (pricingData.adPricingConfig) {
      setPricingConfig({
        ...DEFAULT_AD_PRICING_CONFIG,
        ...pricingData.adPricingConfig,
        placementMultipliers: {
          ...DEFAULT_AD_PRICING_CONFIG.placementMultipliers,
          ...(pricingData.adPricingConfig.placementMultipliers || {})
        },
        pageMultipliers: {
          ...DEFAULT_AD_PRICING_CONFIG.pageMultipliers,
          ...(pricingData.adPricingConfig.pageMultipliers || {})
        }
      });
    }

    if (pricingData.campaignCustomizationConfig) {
      setCampaignConfig({
        ...DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG,
        ...pricingData.campaignCustomizationConfig,
        portalPages: Array.isArray(pricingData.campaignCustomizationConfig.portalPages)
          ? pricingData.campaignCustomizationConfig.portalPages
          : DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG.portalPages,
        // Missing admin arrays mean no customer-facing packages, not seeded defaults.
        durationPresets: Array.isArray(pricingData.campaignCustomizationConfig.durationPresets)
          ? pricingData.campaignCustomizationConfig.durationPresets
          : [],
        placementOptions: Array.isArray(pricingData.campaignCustomizationConfig.placementOptions)
          ? pricingData.campaignCustomizationConfig.placementOptions
          : [],
        adOpportunityDisplay: {
          ...DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG.adOpportunityDisplay,
          ...(pricingData.campaignCustomizationConfig.adOpportunityDisplay || {}),
          jobTiers: {
            ...DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG.adOpportunityDisplay!.jobTiers,
            ...(pricingData.campaignCustomizationConfig.adOpportunityDisplay?.jobTiers || {})
          },
          adPlacements: {
            ...DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG.adOpportunityDisplay!.adPlacements,
            ...(pricingData.campaignCustomizationConfig.adOpportunityDisplay?.adPlacements || {})
          }
        },
        feedInlineSettings: {
          ...DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG.feedInlineSettings,
          ...(pricingData.campaignCustomizationConfig.feedInlineSettings || {})
        }
      });
    } else {
      // If the backend has no admin campaign package configuration, show no sellable placements.
      setCampaignConfig({
        ...DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG,
        placementOptions: [],
        durationPresets: []
      });
    }

    const jpRaw = pricingData.jobPosting && typeof pricingData.jobPosting === 'object' ? pricingData.jobPosting : {};
    const lpRaw = pricingData.landingPageConfig && typeof pricingData.landingPageConfig === 'object' ? pricingData.landingPageConfig : {};

    const syncedCategoryFees = Array.isArray(jpRaw.categoryPostingFees)
      ? jpRaw.categoryPostingFees
      : Array.isArray(lpRaw.categoryPostingFees)
      ? lpRaw.categoryPostingFees
      : DEFAULT_CATEGORY_POSTING_FEES;

    const rawExemptEmails = Array.isArray(jpRaw.exemptUserEmails)
      ? jpRaw.exemptUserEmails
      : Array.isArray(lpRaw.exemptUserEmails)
      ? lpRaw.exemptUserEmails
      : [];
    const syncedExemptEmails = Array.from(
      new Set(
        rawExemptEmails
          .map((e: any) => (typeof e === 'string' ? e.trim().toLowerCase() : ''))
          .filter(Boolean)
      )
    );

    const syncedFreeAll =
      typeof jpRaw.isFreeAllPostings === 'boolean'
        ? jpRaw.isFreeAllPostings
        : Boolean(lpRaw.isFreeAllPostings);

    const syncedGlobalDiscount =
      typeof jpRaw.globalDiscount === 'number' && !Number.isNaN(jpRaw.globalDiscount)
        ? jpRaw.globalDiscount
        : typeof lpRaw.globalDiscount === 'number' && !Number.isNaN(lpRaw.globalDiscount)
        ? lpRaw.globalDiscount
        : 0;

    const mergedJobPosting: JobPostingPricingConfig = {
      ...DEFAULT_JOB_POSTING_PRICING_CONFIG,
      ...jpRaw,
      categoryPostingFees: syncedCategoryFees,
      exemptUserEmails: syncedExemptEmails,
      isFreeAllPostings: syncedFreeAll,
      globalDiscount: syncedGlobalDiscount
    };

    setJobPostingPricing(mergedJobPosting);
    setJobPostingFeePkr(
      typeof mergedJobPosting.standardFeePkr === 'number' && !Number.isNaN(mergedJobPosting.standardFeePkr)
        ? mergedJobPosting.standardFeePkr
        : DEFAULT_JOB_POSTING_PRICING_CONFIG.standardFeePkr
    );

    const normalizedLegacyLanding: LandingPageConfig = {
      ...DEFAULT_LANDING_PAGE_CONFIG,
      ...lpRaw,
      // Never resurrect seeded/sample announcement cards when the backend has no saved cards.
      customCards: Array.isArray(lpRaw.customCards) ? lpRaw.customCards : [],
      showLandingPromoCardDesktop: lpRaw.showLandingPromoCardDesktop === true,
      showLandingPromoCardMobile: lpRaw.showLandingPromoCardMobile === true,
      categoryPostingFees: syncedCategoryFees,
      exemptUserEmails: syncedExemptEmails,
      isFreeAllPostings: syncedFreeAll,
      globalDiscount: syncedGlobalDiscount
    };
    const normalizedDesignSystem = normalizeLandingDesignSystem(
      pricingData.landingPageDesignSystem,
      normalizedLegacyLanding
    );
    setLandingDesignSystem(normalizedDesignSystem);
    const activeDesign = normalizedDesignSystem.designs.find(
      (design) => design.id === normalizedDesignSystem.activeDesignId
    );
    setLandingConfig(activeDesign?.config || normalizedLegacyLanding);

    if (Array.isArray(pricingData.subscriptionPackages)) {
      setSubscriptionPackages(pricingData.subscriptionPackages.filter((p: any) => p.enabled));
    }
    if (Array.isArray(pricingData.subscriptionFeatureCatalog)) {
      setSubscriptionFeatureCatalog(pricingData.subscriptionFeatureCatalog);
    }
    if (pricingData.earlyAccess && typeof pricingData.earlyAccess === 'object') {
      setEarlyAccessConfig(pricingData.earlyAccess);
    }
    try {
      writePricingLkgSnapshot(pricingData);
    } catch {}
    try {
      window.dispatchEvent(new CustomEvent('hybrid:early-access-refresh'));
    } catch {}
  }, []);

  const loadBackendPricingConfig = useCallback(async () => {
    setIsPricingLoading(true);
    setPricingLoadError(null);
    try {
      const res = await api.pricing.get();
      if (res && res.success && res.pricing) {
        applyAuthoritativePricing(res.pricing);
        setIsPricingReady(true);
        try {
          localStorage.removeItem('hybrid_ad_pricing_config');
          localStorage.removeItem('hybrid_campaign_customization_config');
          localStorage.removeItem('hybrid_landing_page_config');
          localStorage.removeItem('hybrid_monthly_fee');
          localStorage.removeItem('hybrid_job_posting_fee');
          localStorage.removeItem('hybrid_job_posting_pricing');
        } catch {}
      } else {
        const lkgPricing = readPricingLkgSnapshot();
        if (lkgPricing) {
          applyAuthoritativePricing(lkgPricing);
          setIsPricingReady(true);
        }
        setPricingLoadError(res?.message || 'Failed to load authoritative pricing configuration from server.');
      }
    } catch (err: any) {
      console.error('[App] Failed to load pricing configuration from backend /api/pricing:', err);
      const lkgPricing = readPricingLkgSnapshot();
      if (lkgPricing) {
        applyAuthoritativePricing(lkgPricing);
        setIsPricingReady(true);
      }
      setPricingLoadError(err?.message || 'Failed to load authoritative pricing configuration from server.');
    } finally {
      setIsPricingLoading(false);
    }
  }, [applyAuthoritativePricing]);

  useEffect(() => {
    loadBackendPricingConfig();
  }, [loadBackendPricingConfig]);

  const handleUpdatePricingConfig = useCallback(async (nextPricingConfig: AdPricingConfig) => {
    const previous = pricingConfig;
    setPricingConfig(nextPricingConfig);
    try {
      const res = await api.pricing.update({ adPricingConfig: nextPricingConfig });
      if (!res || !res.success) {
        throw new Error(res?.message || 'Failed to update ad pricing configuration');
      }
      if (res.pricing) {
        applyAuthoritativePricing(res.pricing);
      }
      return res;
    } catch (err) {
      console.error('[App] Failed to persist adPricingConfig:', err);
      setPricingConfig(previous);
      throw err;
    }
  }, [pricingConfig, applyAuthoritativePricing]);

  const handleUpdateCampaignConfig = useCallback(
    async (nextCampaignConfig: CampaignCustomizationConfig) => {
      const previous = campaignConfig;
      setCampaignConfig(nextCampaignConfig);
      try {
        const res = await api.pricing.update({ campaignCustomizationConfig: nextCampaignConfig });
        if (!res || !res.success) {
          throw new Error(res?.message || 'Failed to update campaign configuration');
        }
        if (res.pricing) {
          applyAuthoritativePricing(res.pricing);
        }
        return res;
      } catch (err) {
        console.error('[App] Failed to persist campaignCustomizationConfig:', err);
        setCampaignConfig(previous);
        throw err;
      }
    },
    [campaignConfig, applyAuthoritativePricing]
  );

  const handleUpdatePricingAndCampaignConfig = useCallback(
    async (nextPricingConfig: AdPricingConfig, nextCampaignConfig: CampaignCustomizationConfig) => {
      const previousPricing = pricingConfig;
      const previousCampaign = campaignConfig;
      setPricingConfig(nextPricingConfig);
      setCampaignConfig(nextCampaignConfig);
      try {
        // Atomic single PUT prevents concurrent/sequential adPricingConfig responses
        // from overwriting newly toggled campaign settings such as below-navbar Mini Bar.
        const res = await api.pricing.update({
          adPricingConfig: nextPricingConfig,
          campaignCustomizationConfig: nextCampaignConfig
        });
        if (!res || !res.success) {
          throw new Error(res?.message || 'Failed to update ad pricing and campaign configuration');
        }
        if (res.pricing) {
          applyAuthoritativePricing(res.pricing);
        }
        return res;
      } catch (err) {
        console.error('[App] Failed to persist atomic pricing and campaign configuration:', err);
        setPricingConfig(previousPricing);
        setCampaignConfig(previousCampaign);
        throw err;
      }
    },
    [pricingConfig, campaignConfig, applyAuthoritativePricing]
  );
  
  const handleUpdateLandingConfig = useCallback(async (nextLandingConfig: LandingPageConfig) => {
    const previous = landingConfig;
    const previousDesignSystem = landingDesignSystem;
    const nextDesignSystem: LandingDesignSystem = {
      ...landingDesignSystem,
      designs: landingDesignSystem.designs.map((design) =>
        design.id === landingDesignSystem.activeDesignId
          ? { ...design, config: nextLandingConfig }
          : design
      )
    };
    setLandingConfig(nextLandingConfig);
    setLandingDesignSystem(nextDesignSystem);
    try {
      // Persist the legacy-compatible active config and its design snapshot together.
      const res = await api.pricing.update({
        landingPageConfig: nextLandingConfig,
        landingPageDesignSystem: nextDesignSystem
      });
      if (!res || !res.success) {
        throw new Error(res?.message || 'Failed to update landing page configuration');
      }
      if (res.pricing) {
        applyAuthoritativePricing(res.pricing);
      }
      return res;
    } catch (err) {
      console.error('[App] Failed to persist landing page design:', err);
      setLandingConfig(previous);
      setLandingDesignSystem(previousDesignSystem);
      throw err;
    }
  }, [landingConfig, landingDesignSystem, applyAuthoritativePricing]);

  const handleSaveLandingAndCampaignConfig = useCallback(async (
    nextLandingConfig: LandingPageConfig,
    nextCampaignConfig: CampaignCustomizationConfig
  ) => {
    const previousLanding = landingConfig;
    const previousCampaign = campaignConfig;
    const previousDesignSystem = landingDesignSystem;
    const nextDesignSystem: LandingDesignSystem = {
      ...landingDesignSystem,
      designs: landingDesignSystem.designs.map((design) =>
        design.id === landingDesignSystem.activeDesignId
          ? { ...design, config: nextLandingConfig }
          : design
      )
    };
    setLandingConfig(nextLandingConfig);
    setCampaignConfig(nextCampaignConfig);
    setLandingDesignSystem(nextDesignSystem);
    try {
      // One request prevents landing and campaign settings from racing each other.
      const res = await api.pricing.update({
        landingPageConfig: nextLandingConfig,
        landingPageDesignSystem: nextDesignSystem,
        campaignCustomizationConfig: nextCampaignConfig
      });
      if (!res || !res.success) throw new Error(res?.message || 'Failed to save landing and campaign settings');
      if (res.pricing) applyAuthoritativePricing(res.pricing);
      return res;
    } catch (err) {
      setLandingConfig(previousLanding);
      setCampaignConfig(previousCampaign);
      setLandingDesignSystem(previousDesignSystem);
      throw err;
    }
  }, [landingConfig, campaignConfig, landingDesignSystem, applyAuthoritativePricing]);

  const handleSelectLandingDesign = useCallback(async (designId: LandingDesignSystem['activeDesignId']) => {
    const selected = landingDesignSystem.designs.find((design) => design.id === designId);
    if (!selected) throw new Error('Selected landing design is unavailable');
    const previousConfig = landingConfig;
    const previousSystem = landingDesignSystem;
    const nextSystem = { ...landingDesignSystem, activeDesignId: designId };
    setLandingConfig(selected.config);
    setLandingDesignSystem(nextSystem);
    try {
      const res = await api.pricing.update({
        landingPageConfig: selected.config,
        landingPageDesignSystem: nextSystem
      });
      if (!res || !res.success) throw new Error(res?.message || 'Failed to publish selected landing design');
      if (res.pricing) applyAuthoritativePricing(res.pricing);
      return res;
    } catch (err) {
      setLandingConfig(previousConfig);
      setLandingDesignSystem(previousSystem);
      throw err;
    }
  }, [landingConfig, landingDesignSystem, applyAuthoritativePricing]);

  const handleSaveJobPostingPricing = useCallback(async (nextConfig: JobPostingPricingConfig) => {
    if (!isPricingReady) {
      return {
        success: false,
        message: 'Pricing configuration has not finished loading from the server. Retry before saving.'
      };
    }
    try {
      const res = await api.pricing.update({ jobPosting: nextConfig });
      if (!res || !res.success) {
        return {
          success: false,
          message: res?.message || 'Failed to save job posting pricing configuration.'
        };
      }
      if (res.pricing) {
        applyAuthoritativePricing(res.pricing);
      }
      return { success: true, pricing: res.pricing };
    } catch (err: any) {
      console.error('[App] Failed to persist jobPosting pricing:', err);
      return {
        success: false,
        message: err?.message || 'Network or server error while saving job posting pricing.'
      };
    }
  }, [isPricingReady, applyAuthoritativePricing]);

  const handleSaveFeeManagementConfig = useCallback(async (payload: CompleteFeeConfigSavePayload) => {
    if (!isPricingReady) {
      return {
        success: false,
        message: 'Pricing configuration has not finished loading from the server. Retry before saving.'
      };
    }
    const baseLanding = payload.landingPageConfig || landingConfig || DEFAULT_LANDING_PAGE_CONFIG;
    const nextJobPosting: JobPostingPricingConfig = {
      ...jobPostingPricing,
      standardFeePkr: payload.standardFeePkr,
      globalDiscount: payload.globalDiscount,
      isFreeAllPostings: payload.isFreeAllPostings,
      categoryPostingFees: payload.categoryPostingFees,
      exemptUserEmails: payload.exemptUserEmails
    };
    const nextLandingConfig: LandingPageConfig = {
      ...baseLanding,
      isFreeAllPostings: payload.isFreeAllPostings,
      globalDiscount: payload.globalDiscount,
      categoryPostingFees: payload.categoryPostingFees,
      exemptUserEmails: payload.exemptUserEmails
    };
    try {
      const res = await api.pricing.update({
        jobPosting: nextJobPosting,
        landingPageConfig: nextLandingConfig
      });
      if (!res || !res.success) {
        return {
          success: false,
          message: res?.message || 'Failed to persist fee management configuration.'
        };
      }
      if (res.pricing) {
        applyAuthoritativePricing(res.pricing);
      }
      return { success: true, pricing: res.pricing };
    } catch (err: any) {
      console.error('[App] Failed to persist fee management configuration:', err);
      return {
        success: false,
        message: err?.message || 'Network or server error while saving fee management configuration.'
      };
    }
  }, [isPricingReady, landingConfig, jobPostingPricing, applyAuthoritativePricing]);

  const handleUpdateSeoConfig = useCallback(async (newCfg: SiteSeoConfig) => {
    if (!isSeoConfigReady) {
      throw new Error('Cannot save SEO settings: Authoritative backend configuration has not finished loading.');
    }
    try {
      const res = await api.seo.updateConfig(newCfg);
      if (res && res.success && res.config) {
        setSiteSeoConfig(res.config);
        try {
          localStorage.setItem('career_pak_seo_config', JSON.stringify(res.config));
        } catch {}
        return res;
      }
      throw new Error(res?.message || 'Failed to update SEO configuration');
    } catch (err) {
      console.error('[App] Failed to update SEO config:', err);
      throw err;
    }
  }, [isSeoConfigReady]);

  const [isAdDrawerOpen, setIsAdDrawerOpen] = useState<boolean>(false);
  const [appNotifications, setAppNotifications] = useState<any[]>([]);
  const [appUnreadNotifCount, setAppUnreadNotifCount] = useState<number>(0);
  const [isLoadingAppNotifs, setIsLoadingAppNotifs] = useState<boolean>(false);
  const [initialAdminTab, setInitialAdminTab] = useState<string | null>(null);
  const [adminNavigationNonce, setAdminNavigationNonce] = useState<number>(0);

  const handleAdDestination = (url?: string) => {
    if (!url) return;
    if (url.startsWith('#')) {
      const tab = url.replace('#', '') as any;
      if (['jobs', 'cv', 'alerts', 'dashboard'].includes(tab)) setActiveTab(tab);
      else document.getElementById(tab)?.scrollIntoView({ behavior: 'smooth' });
    } else if (url.startsWith('https://')) {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else if (url.startsWith('/') && !url.startsWith('//')) {
      window.location.assign(url);
    } else if (url.startsWith('mailto:')) {
      window.location.href = url;
    }
  };

  const handleAdClick = async (ad: Advertisement) => {
    if (!ad?.id) return;
    if (ad.id.startsWith('demo-your-ad-here') || ad.id === 'promo-ad-opportunity') {
      const placement = String(ad.placement || (ad.id === 'promo-ad-opportunity' ? 'promo-discount-banner' : '')).toLowerCase();
      const placementLabel = placement === 'top-header'
        ? 'Top Banner Advertisement'
        : placement === 'top-header-mini-bar'
          ? 'Your Ad Here Mini Commercial Bar'
          : placement === 'sidebar'
            ? 'Sidebar Advertisement'
            : placement === 'promo-discount-banner'
              ? 'Promotional Banner Advertisement'
              : placement === 'toast-float'
                ? 'Floating Notification Advertisement'
                : placement === 'popup-modal'
                  ? 'Popup Advertisement'
                  : placement === 'dynamic-announcement-card'
                    ? 'Announcement Card Advertisement'
                    : placement === 'sms-broadcast'
                      ? 'SMS Broadcast Campaign'
                      : 'Inline Job Feed Advertisement';

      if (!currentUser) {
        setPendingPostLoginAction({
          type: 'your_ad_here',
          placement,
          jobTitle: placementLabel,
          openCheckout: false
        });
        setAuthModalOpen(true);
        return;
      }

      setSelectedJobTitleForSub(placementLabel);
      setSubscriptionInitialCategory('ads_campaigns');
      setSubscriptionInitialFeatureId('campaign_credits');
      setSubscriptionInitialPlacement(placement);
      setSubscriptionInitialPackageId(undefined);
      setSubscriptionInitialDurationPresetId(undefined);
      setSubscriptionInitialOpenCheckout(false);
      setSubscriptionModalOpen(true);
      return;
    }
    try {
      const res = await api.ads.recordClick(ad.id);
      if (res && res.success) {
        setAdvertisements((prev) =>
          prev.map((a) => (a.id === ad.id ? { ...a, clicks: (a.clicks || 0) + 1 } : a))
        );
      } else {
        console.error('[App] Failed to record ad click:', res?.message || 'Backend request failed');
      }
    } catch (err) {
      console.error('[App] Failed to record ad click:', err);
    }
  };

  const handlePaidAdCta = (ad: Advertisement) => {
    // Open/navigate synchronously within the click gesture so external links are not blocked.
    void handleAdClick(ad);
    handleAdDestination(ad.ctaUrl);
  };

  const handleAddAd = async (newAd: Advertisement) => {
    try {
      const res = await api.ads.create(newAd);
      if (res && res.success && res.advertisement) {
        let authoritativeAd = res.advertisement;
        const requestedStatus = newAd.status;
        const tokenRole = decodeStoredAuthTokenPayload()?.role;
        const activeRole = currentUser?.role || tokenRole || '';
        const canManageAds = ['Super Admin', 'Admin', 'Advertisement Manager'].includes(activeRole);

        if (
          canManageAds &&
          requestedStatus &&
          requestedStatus !== 'pending_approval' &&
          (requestedStatus as string) !== 'pending' &&
          authoritativeAd.status === 'pending'
        ) {
          const updateRes = await api.ads.update(authoritativeAd.id, {
            ...authoritativeAd,
            status: requestedStatus,
            approvalStatus: requestedStatus === 'active' ? 'Approved' : newAd.approvalStatus
          });
          if (updateRes && updateRes.success && updateRes.advertisement) {
            authoritativeAd = updateRes.advertisement;
          }
        }

        const normalized = normalizeBackendAd(authoritativeAd);
        setAdvertisements((prev) => [
          normalized,
          ...prev.filter((a) => a.id !== normalized.id)
        ]);
      } else {
        alert(res?.message || 'Failed to create advertisement.');
      }
    } catch (err: any) {
      console.error('Error creating advertisement on backend:', err);
      alert(err?.message || 'Error creating advertisement.');
    }
  };

  const handleUpdateAd = async (updatedAd: Advertisement) => {
    if (!updatedAd?.id) return;
    try {
      const syncedApprovalStatus =
        updatedAd.status === 'active'
          ? 'Approved'
          : updatedAd.status === 'pending_approval'
          ? 'Pending'
          : updatedAd.status === 'rejected'
          ? 'Rejected'
          : updatedAd.approvalStatus;

      const res = await api.ads.update(updatedAd.id, {
        ...updatedAd,
        approvalStatus: syncedApprovalStatus
      });
      if (res && res.success && res.advertisement) {
        const normalized = normalizeBackendAd(res.advertisement);
        setAdvertisements((prev) =>
          prev.map((a) => (a.id === normalized.id ? normalized : a))
        );
      } else {
        alert(res?.message || 'Failed to update advertisement.');
      }
    } catch (err: any) {
      console.error('Error updating advertisement on backend:', err);
      alert(err?.message || 'Error updating advertisement.');
    }
  };

  const handleDeleteAd = async (adId: string) => {
    if (!adId) return;
    try {
      const res = await api.ads.delete(adId);
      if (res && res.success) {
        setAdvertisements((prev) => prev.filter((a) => a.id !== adId));
      } else {
        alert(res?.message || 'Failed to delete advertisement.');
      }
    } catch (err: any) {
      console.error('Error deleting advertisement on backend:', err);
      alert(err?.message || 'Error deleting advertisement.');
    }
  };

  const handleResetAdMetrics = async (adId?: string) => {
    if (adId) {
      const targetAd = advertisements.find((a) => a.id === adId);
      if (!targetAd) return;
      try {
        const res = await api.ads.update(adId, {
          impressions: 0,
          clicks: 0
        });
        if (res && res.success && res.advertisement) {
          const normalized = normalizeBackendAd(res.advertisement);
          setAdvertisements((prev) =>
            prev.map((a) => (a.id === adId ? normalized : a))
          );
        } else {
          alert(res?.message || 'Failed to reset advertisement metrics.');
        }
      } catch (err: any) {
        console.error('Error resetting advertisement metrics on backend:', err);
        alert(err?.message || 'Error resetting advertisement metrics.');
      }
    } else {
      if (advertisements.length === 0) return;
      try {
        const results = await Promise.all(
          advertisements.map(async (ad) => {
            try {
              const res = await api.ads.update(ad.id, {
                impressions: 0,
                clicks: 0
              });
              if (res && res.success && res.advertisement) {
                return { id: ad.id, success: true, ad: normalizeBackendAd(res.advertisement) };
              }
              return { id: ad.id, success: false, message: res?.message };
            } catch (err: any) {
              return { id: ad.id, success: false, message: err?.message };
            }
          })
        );

        const updatedMap = new Map<string, Advertisement>();
        let failedCount = 0;
        let firstError = '';
        for (const r of results) {
          if (r.success && r.ad) {
            updatedMap.set(r.id, r.ad);
          } else {
            failedCount++;
            if (!firstError && r.message) firstError = r.message;
          }
        }

        if (updatedMap.size > 0) {
          setAdvertisements((prev) => prev.map((a) => updatedMap.get(a.id) || a));
        }
        if (failedCount > 0) {
          alert(firstError || `Failed to reset metrics for ${failedCount} advertisement(s).`);
        }
      } catch (err: any) {
        console.error('Error resetting all advertisement metrics on backend:', err);
        alert(err?.message || 'Error resetting advertisement metrics.');
      }
    }
  };

  // Registered Current User State (Authoritative profile loaded from GET /api/users/:id)
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      localStorage.removeItem('hybrid_current_user');
    } catch {}
    const payload = decodeStoredAuthTokenPayload();
    if (!payload) return null;
    const uid = payload.userId || payload.id;
    return {
      id: String(uid),
      name: payload.name || 'Member',
      email: payload.email || '',
      role: payload.role || 'Job Seeker',
      plan: 'Free',
      walletBalance: 0,
      createdAt: new Date().toISOString()
    } as UserAccount;
  });

  // User Accounts Directory State (No localStorage password or profile authority)
  const [users, setUsers] = useState<UserAccount[]>([]);

  const [jobPostingFeeLogs, setJobPostingFeeLogs] = useState<JobPostingFeeLog[]>(() => {
    try {
      const saved = localStorage.getItem('hybrid_job_fee_logs');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (l) => l && l.id !== 'log-demo-1' && !String(l.id).startsWith('log-demo-')
          );
        }
      }
    } catch {}
    return [];
  });

  // Persistent WhatsApp Support Configuration State (Backend GET /communication is authoritative)
  const [whatsAppSupportConfig, setWhatsAppSupportConfig] = useState<WhatsAppSupportConfig>(() => {
    try {
      const saved = localStorage.getItem('hybrid_whatsapp_support_config');
      if (saved) {
        const parsed = JSON.parse(saved);
        return sanitizeWhatsAppConfig(parsed);
      }
    } catch (e) {}
    return DEFAULT_WHATSAPP_CONFIG;
  });

  const [channelAvailability, setChannelAvailability] = useState<{ email: boolean; whatsapp: boolean; sms: boolean }>({ email: false, whatsapp: false, sms: true });
  const [isChannelStatusLoaded, setIsChannelStatusLoaded] = useState<boolean>(false);

  const handleUpdateChannelAvailability = useCallback((updates: { email?: boolean; whatsapp?: boolean; sms?: boolean }) => {
    setChannelAvailability(prev => ({
      ...prev,
      ...(typeof updates.email === 'boolean' ? { email: updates.email } : {}),
      ...(typeof updates.whatsapp === 'boolean' ? { whatsapp: updates.whatsapp } : {}),
      ...(typeof updates.sms === 'boolean' ? { sms: updates.sms } : {})
    }));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('hybrid_whatsapp_support_config', JSON.stringify(sanitizeWhatsAppConfig(whatsAppSupportConfig)));
    } catch (e) {}
  }, [whatsAppSupportConfig]);

  // Sync WhatsApp config & safe channel availability from backend on mount
  useEffect(() => {
    api.settings.getCommunication().then(res => {
      if (res?.success) {
        setWhatsAppSupportConfig(sanitizeWhatsAppConfig(res.whatsAppSupportConfig));
        if (res.channelAvailability) {
          setChannelAvailability({
            email: res.channelAvailability.email === true,
            whatsapp: res.channelAvailability.whatsapp === true,
            sms: res.channelAvailability.sms !== false
          });
          setIsChannelStatusLoaded(true);
        } else {
          setIsChannelStatusLoaded(false);
        }
      } else {
        setIsChannelStatusLoaded(false);
      }
    }).catch(err => {
      console.error('[App] Failed to load communication settings from backend:', err);
      setIsChannelStatusLoaded(false);
    });
  }, []);

  // Payment Verification Transactions State (Loaded from /api/transactions for authenticated users)
  const [paymentTransactions, setPaymentTransactions] = useState<PaymentTransaction[]>([]);

  const normalizeBackendTransaction = useCallback((rawTx: any): PaymentTransaction => {
    const fallbackDate = rawTx?.createdAt
      ? String(rawTx.createdAt).replace('T', ' ').substring(0, 16)
      : 'Not recorded';
    const mappedType: PaymentTransaction['type'] =
      rawTx?.type === 'Job Posting'
        ? 'Job Posting Fee'
        : rawTx?.type === 'Advertisement'
        ? 'Ad Campaign Fee'
        : (rawTx?.type || 'Wallet Deposit');
    return {
      ...rawTx,
      id: rawTx?.id || rawTx?._id,
      dateTime: rawTx?.dateTime || fallbackDate,
      type: mappedType,
      hasProofScreenshot: Boolean(rawTx?.hasProofScreenshot || rawTx?.proofScreenshotUrl)
    };
  }, []);

  // Helper to deduplicate jobs by unique ID
  const deduplicateJobsById = (jobList: Job[]): Job[] => {
    const seen = new Set<string>();
    const unique: Job[] = [];
    jobList.forEach((j) => {
      if (j && j.id) {
        if (!seen.has(j.id)) {
          seen.add(j.id);
          unique.push(j);
        }
      }
    });
    return unique;
  };

  // Approved Live Jobs (Single Backend Source of Truth via /api/jobs with session instant cache)
  const [jobs, setJobs] = useState<Job[]>(() => {
    try {
      const cached = sessionStorage.getItem('hybrid_fast_jobs_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [];
  });
  const [liveJobsTotal, setLiveJobsTotal] = useState<number | null>(() => {
    try {
      const cachedTotal = Number(sessionStorage.getItem('hybrid_fast_jobs_total'));
      if (Number.isFinite(cachedTotal) && cachedTotal > 0) return cachedTotal;
    } catch {}
    return null;
  });
  const [isBackgroundSyncingJobs, setIsBackgroundSyncingJobs] = useState<boolean>(false);
  const jobBatchFetchSeqRef = useRef<number>(0);
  const [priorityJobs, setPriorityJobs] = useState<Job[]>([]); // STEP 66-B.1

  // Subscription Packages & Feature Catalog State (Authoritative Backend /api/pricing)
  const [subscriptionPackages, setSubscriptionPackages] = useState<any[]>([]);
  const [subscriptionFeatureCatalog, setSubscriptionFeatureCatalog] = useState<any[]>([]);

  // Pending Jobs Queue for Admin Verification (Single Backend Source of Truth via /api/jobs/queue/pending)
  const [pendingJobs, setPendingJobs] = useState<Job[]>([]);
  const [pendingTotal, setPendingTotal] = useState<number>(0);
  const [pendingPage, setPendingPage] = useState<number>(1);
  const [pendingLimit, setPendingLimit] = useState<number>(100);
  const [pendingTotalPages, setPendingTotalPages] = useState<number>(1);
  const [isLoadingJobs, setIsLoadingJobs] = useState<boolean>(true);
  const [dbError, setDbError] = useState<string | null>(null);
  const [jobDisplaySettings, setJobDisplaySettings] = useState<{ moveExpiredJobsToEnd: boolean }>({
    moveExpiredJobsToEnd: true
  });

  // Fetch jobs from backend Single Source of Truth
  // Filters & Pagination State
  const [seoFeedScope] = useState(readSeoFeedScope);
  const [filters, setFilters] = useState<JobFilters>(() => {
    // Explicit location links take precedence over the saved country preference.
    // Only accept the location dimensions here; all other filters retain defaults.
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const province = params.get('province')?.trim() || '';
      const city = params.get('city')?.trim() || '';
      if (province || city) {
        return {
          searchQuery: '', jobType: 'All', region: 'Pakistan',
          province, city, district: '', experienceLevel: 'All', salaryMin: 0, sortBy: 'latest'
        };
      }
    }
    // SEO category, city, province and employer pages define their own feed scope.
    // Do not let a previously saved country preference hide valid matching vacancies.
    if (seoFeedScope) {
      return {
        searchQuery: '', jobType: 'All', region: 'All',
        province: '', city: '', district: '', experienceLevel: 'All',
        salaryMin: 0, sortBy: 'latest'
      };
    }
    try {
      const savedCountry = localStorage.getItem('hybrid_user_country_preference');
      if (savedCountry) {
        const c: CountryOption = JSON.parse(savedCountry);
        return {
          searchQuery: '',
          jobType: 'All',
          region: c.code === 'GL' ? 'All' : c.name,
          province: '',
          city: '',
          district: '',
          experienceLevel: 'All',
          salaryMin: 0,
          sortBy: 'latest'
        };
      }
    } catch (e) {}
    return {
      searchQuery: '',
      jobType: 'All',
      region: 'All',
      province: '',
      city: '',
      district: '',
      experienceLevel: 'All',
      salaryMin: 0,
      sortBy: 'latest'
    };
  });
  const filtersRef = useRef(filters);
  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [postsPerPage, setPostsPerPage] = useState<number>(10);
  const hasAppliedAdminFeedPageSize = useRef(false);

  // Apply the server-backed admin default once on initial pricing load.
  // Existing visitor page-size changes remain in effect for the current session.
  useEffect(() => {
    if (!isPricingReady) return;
    const configuredSize = Number(campaignConfig.feedInlineSettings?.standardJobsPerPage ?? 10);
    if (!Number.isInteger(configuredSize) || configuredSize < 1 || configuredSize > 100) return;

    // Apply the admin default once for normal visitor sessions. If Admin hides
    // the selector, enforce the configured page size even if a visitor had
    // previously selected a different value in this session.
    if (!hasAppliedAdminFeedPageSize.current || landingConfig.showPostsPerPageSelector === false) {
      setPostsPerPage(configuredSize);
    }
    hasAppliedAdminFeedPageSize.current = true;
  }, [isPricingReady, campaignConfig.feedInlineSettings?.standardJobsPerPage, landingConfig.showPostsPerPageSelector]);

  const loadBackendJobs = useCallback(async (targetPage?: number, targetLimit?: number): Promise<{ success: boolean; message?: string }> => {
    const pageToFetch = targetPage ?? pendingPage;
    const limitToFetch = targetLimit ?? pendingLimit;
    const requestToken = typeof window !== 'undefined' ? (localStorage.getItem('hybrid_auth_token') || '') : '';
    setIsLoadingJobs(true);
    setDbError(null);
    try {
      // Fetch a small first page immediately, then progressively load remaining pages in background.
      // This avoids one large 10,000-record response while keeping the existing
      // client-side filtering, priority ordering and pagination behavior intact.
      const firstLivePromise = api.jobs.getAll({ page: '1', limit: '50', includeExpired: 'true' });
      const pendingPromise = api.jobs.getPendingQueue({ page: pageToFetch, limit: limitToFetch }).catch((err) => {
        console.warn('[App] Non-blocking pending queue fetch:', err?.message);
        return null;
      });

      // Isolated Priority Jobs Loading (won't block standard jobs)
      const currentFilters = filtersRef.current;
      api.jobs.getPriority({
          search: currentFilters.searchQuery,
          jobType: currentFilters.jobType !== 'All' ? currentFilters.jobType : '',
          region: currentFilters.region !== 'All' ? currentFilters.region : '',
          province: currentFilters.province,
          city: currentFilters.city,
          experienceLevel: currentFilters.experienceLevel !== 'All' ? currentFilters.experienceLevel : '',
          salaryMin: String(currentFilters.salaryMin || '')
      }).then(priorityRes => {
          if (priorityRes && priorityRes.success && Array.isArray(priorityRes.jobs)) {
            setPriorityJobs(priorityRes.jobs);
          }
      }).catch(err => {
          console.warn('[App] Failed to load priority jobs (non-blocking):', err);
      });

      let liveRes = await firstLivePromise;
      const isLiveAuth401 =
        requestToken &&
        liveRes &&
        !liveRes.success &&
        (Number((liveRes as any).statusCode || 0) === 401 ||
          /401|session is invalid or expired|session is no longer valid/i.test(String(liveRes.message || '')));
      if (isLiveAuth401) {
        const currentToken = typeof window !== 'undefined' ? (localStorage.getItem('hybrid_auth_token') || '') : '';
        if (!currentToken || currentToken === requestToken) {
          clearStoredAuthSession(requestToken);
          liveRes = await api.jobs.getAll({ page: '1', limit: '50', includeExpired: 'true' });
          api.jobs.getPriority({
            search: currentFilters.searchQuery,
            jobType: currentFilters.jobType !== 'All' ? currentFilters.jobType : '',
            region: currentFilters.region !== 'All' ? currentFilters.region : '',
            province: currentFilters.province,
            city: currentFilters.city,
            experienceLevel: currentFilters.experienceLevel !== 'All' ? currentFilters.experienceLevel : '',
            salaryMin: String(currentFilters.salaryMin || '')
          }).then(priorityRes => {
            if (priorityRes && priorityRes.success && Array.isArray(priorityRes.jobs)) {
              setPriorityJobs(priorityRes.jobs);
            }
          }).catch(() => {});
        }
      }
      let errorDetected = false;
      let errorDesc = '';

      if (liveRes && liveRes.success && Array.isArray(liveRes.jobs)) {
        if (liveRes.jobDisplaySettings && typeof liveRes.jobDisplaySettings.moveExpiredJobsToEnd === 'boolean') {
          setJobDisplaySettings({ moveExpiredJobsToEnd: liveRes.jobDisplaySettings.moveExpiredJobsToEnd });
        }
        let accumulatedJobs: Job[] = liveRes.jobs;
        setJobs(accumulatedJobs);
        const reportedTotal = Number(liveRes.total);
        if (Number.isFinite(reportedTotal) && reportedTotal >= 0) {
          setLiveJobsTotal(reportedTotal);
        } else {
          setLiveJobsTotal(accumulatedJobs.length);
        }
        try {
          sessionStorage.setItem('hybrid_fast_jobs_cache', JSON.stringify(accumulatedJobs.slice(0, 50)));
          if (Number.isFinite(reportedTotal) && reportedTotal >= 0) {
            sessionStorage.setItem('hybrid_fast_jobs_total', String(reportedTotal));
          }
        } catch {}

        // The first public jobs batch is now usable. Release the page-level loading
        // state immediately so the landing page, premium early-access section and
        // ad placements are interactive right away.
        setIsLoadingJobs(false);

        const totalPages = Math.max(1, Number(liveRes.totalPages) || Math.ceil((Number.isFinite(reportedTotal) ? reportedTotal : accumulatedJobs.length) / 50));
        if (totalPages > 1) {
          jobBatchFetchSeqRef.current += 1;
          const currentBatchSeq = jobBatchFetchSeqRef.current;
          setIsBackgroundSyncingJobs(true);

          void (async () => {
            try {
              for (let batchPage = 2; batchPage <= totalPages; batchPage += 1) {
                if (jobBatchFetchSeqRef.current !== currentBatchSeq) break;
                try {
                  const batchRes = await retryWithBackoff(
                    () => api.jobs.getAll({ page: String(batchPage), limit: '50', includeExpired: 'true' }),
                    { maxAttempts: 3, baseDelayMs: 500 }
                  );
                  if (jobBatchFetchSeqRef.current !== currentBatchSeq) break;
                  if (batchRes && batchRes.success && Array.isArray(batchRes.jobs) && batchRes.jobs.length > 0) {
                    accumulatedJobs = deduplicateJobsList([...accumulatedJobs, ...batchRes.jobs]);
                    setJobs([...accumulatedJobs]);
                    if (Number.isFinite(reportedTotal)) {
                      setLiveJobsTotal(Math.max(reportedTotal, accumulatedJobs.length));
                    } else {
                      setLiveJobsTotal(accumulatedJobs.length);
                    }
                  }
                } catch (batchErr) {
                  console.warn('[App] Background job batch retry for page', batchPage, batchErr);
                }
              }
            } finally {
              if (jobBatchFetchSeqRef.current === currentBatchSeq) {
                setIsBackgroundSyncingJobs(false);
              }
            }
          })();
        } else {
          setIsBackgroundSyncingJobs(false);
        }
      } else if (liveRes?.isDatabaseUnavailable || liveRes?.errorType === 'TransientDatabaseError' || liveRes?.errorType === 'DatabaseUnavailable') {
        errorDetected = true;
        errorDesc = liveRes.message || 'Authoritative database is temporarily unavailable.';
        console.warn('[App] Live jobs database temporarily unavailable:', liveRes?.message);
      } else if (Array.isArray(liveRes)) {
        setJobs(liveRes);
        setLiveJobsTotal(liveRes.length);
      }

      const pendingRes = await pendingPromise;
      const pendingList = pendingRes?.pendingJobs || pendingRes?.jobs;
      if (pendingRes && pendingRes.success && Array.isArray(pendingList)) {
        // If current page becomes empty (e.g. after deleting/approving items) and we were on page > 1, safely move to previous available page
        if (pendingList.length === 0 && pageToFetch > 1 && (pendingRes.total || 0) > 0) {
          return loadBackendJobs(pageToFetch - 1, limitToFetch);
        }
        setPendingJobs(pendingList);
        if (typeof pendingRes.total === 'number') setPendingTotal(pendingRes.total);
        if (typeof pendingRes.page === 'number') setPendingPage(pendingRes.page);
        if (typeof pendingRes.limit === 'number') setPendingLimit(pendingRes.limit);
        if (typeof pendingRes.totalPages === 'number') setPendingTotalPages(pendingRes.totalPages);
      } else if (pendingRes?.isDatabaseUnavailable || pendingRes?.errorType === 'TransientDatabaseError' || pendingRes?.errorType === 'DatabaseUnavailable') {
        errorDetected = true;
        errorDesc = errorDesc || pendingRes.message || 'Authoritative pending database (MongoDB) is temporarily unavailable.';
        console.warn('[App] Authoritative pending queue is temporarily unavailable:', pendingRes?.message);
      } else if (Array.isArray(pendingRes)) {
        setPendingJobs(pendingRes);
      }

      if (errorDetected) {
        setDbError(errorDesc);
        return { success: false, message: errorDesc };
      } else {
        setDbError(null);
        const partialRefreshError =
          (liveRes && typeof liveRes === 'object' && liveRes.success === false && liveRes.message) ||
          (pendingRes && typeof pendingRes === 'object' && pendingRes.success === false && pendingRes.message);
        if (partialRefreshError) {
          return { success: false, message: String(partialRefreshError) };
        }
        return { success: true };
      }
    } catch (err: any) {
      console.error('[App] Failed to load jobs from backend /api/jobs:', err);
      const errMsg = err?.message || 'Network error communicating with database';
      setDbError(errMsg);
      return { success: false, message: errMsg };
    } finally {
      setIsLoadingJobs(false);
    }
  }, [pendingPage, pendingLimit]);

  // Keep priority jobs in sync when filters change without reloading standard jobs
  useEffect(() => {
    if (activeTab === 'jobs') {
      api.jobs.getPriority({
        search: filters.searchQuery,
        jobType: filters.jobType !== 'All' ? filters.jobType : '',
        region: filters.region !== 'All' ? filters.region : '',
        province: filters.province,
        city: filters.city,
        experienceLevel: filters.experienceLevel !== 'All' ? filters.experienceLevel : '',
        salaryMin: String(filters.salaryMin || '')
      }).then(priorityRes => {
        if (priorityRes && priorityRes.success && Array.isArray(priorityRes.jobs)) {
          setPriorityJobs(priorityRes.jobs);
        }
      }).catch(() => {});
    }
  }, [filters.searchQuery, filters.jobType, filters.region, filters.province, filters.city, filters.experienceLevel, filters.salaryMin, activeTab]);

  const handlePendingPageChange = useCallback(async (newPage: number, newLimit?: number) => {
    const limitToUse = newLimit ?? pendingLimit;
    if (newLimit && newLimit !== pendingLimit) {
      setPendingLimit(newLimit);
    }
    setPendingPage(newPage);
    await loadBackendJobs(newPage, limitToUse);
  }, [loadBackendJobs, pendingLimit]);

  useEffect(() => {
    // Purge deprecated browser-specific localStorage jobs keys so they never pollute
    try {
      localStorage.removeItem('hybrid_jobs_list');
      localStorage.removeItem('hybrid_pending_jobs');
      localStorage.removeItem('hybrid_all_applications');
      localStorage.removeItem('hybrid_payment_transactions');
      localStorage.removeItem('hybrid_saved_job_ids');
      localStorage.removeItem('hybrid_users_directory');
    } catch {}

    loadBackendJobs();
  }, [loadBackendJobs]);

  // Chat Messages State (Authoritative Backend Persistence)
  const chatReqSeqRef = useRef<number>(0);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  // Admin Custom Registration Form Fields (Authoritative Backend Storage)
  const customFieldsReqSeqRef = useRef<number>(0);
  const customFieldsMutexRef = useRef<Promise<void>>(Promise.resolve());
  
  // Serialized serialization mechanism for custom form state operations
  const withCustomFieldsMutex = async <T,>(operation: () => Promise<T>): Promise<T> => {
    const previousMutex = customFieldsMutexRef.current;
    let resolveMutex: () => void = () => {};
    customFieldsMutexRef.current = new Promise<void>((resolve) => {
      resolveMutex = resolve;
    });

    try {
      await previousMutex;
      return await operation();
    } finally {
      resolveMutex();
    }
  };

  const customFormFieldsRef = useRef<CustomFormField[]>([
    {
      id: 'cf-cnic',
      label: 'CNIC / Passport Number',
      type: 'text',
      required: true,
      active: true
    },
    {
      id: 'cf-exp',
      label: 'Years of Professional Experience',
      type: 'select',
      options: ['Fresh Graduate', '1-3 Years', '3-5 Years', '5+ Years'],
      required: false,
      active: true
    }
  ]);
  const [customFormFields, setCustomFormFields] = useState<CustomFormField[]>(customFormFieldsRef.current);

  const [savedJobIds, setSavedJobIds] = useState<string[]>([]);
  const [savedJobsList, setSavedJobsList] = useState<any[]>([]);
  const [jobAlerts, setJobAlerts] = useState<any[]>([]);
  const [userDocuments, setUserDocuments] = useState<any[]>([]);

  const subscriberReqSeqRef = useRef<number>(0);
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);

  const [isSubscribed, setIsSubscribed] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('hybrid_user_is_subscribed');
      } catch {}
    }
    return false;
  });

  // All Job Applications State (Loaded from /api/applications for authenticated users)
  const [allApplications, setAllApplications] = useState<JobApplication[]>([]);

  // Modal States
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const jobModalReturnPathRef = useRef('/jobs');
  const jobModalHistoryCacheRef = useRef(new Map<string, Job>());

  const handleSelectJob = (job: Job) => {
    if (typeof window !== 'undefined') {
      const currentPath = window.location.pathname;
      const isJobDetailPath = currentPath.startsWith('/jobs/') &&
        !currentPath.startsWith('/jobs/category/') && !currentPath.startsWith('/jobs/city/') && !currentPath.startsWith('/jobs/province/');
      if (!isJobDetailPath) jobModalReturnPathRef.current = (window.location.pathname || '/jobs') + window.location.search + window.location.hash;
      const identifier = String(job.slug || job.id || '').trim();
      if (identifier) {
        jobModalHistoryCacheRef.current.set(identifier, job);
        const nextPath = '/jobs/' + encodeURIComponent(identifier);
        if (window.location.pathname !== nextPath) window.history.pushState({ jobMarkazJobModal: true }, '', nextPath);
      }
    }
    setSelectedJob(job);
  };

  useEffect(() => {
    const restoreJobModalFromHistory = () => {
      const path = decodeURIComponent(window.location.pathname);
      const isJobDetailPath = path.startsWith('/jobs/') &&
        !path.startsWith('/jobs/category/') && !path.startsWith('/jobs/city/') && !path.startsWith('/jobs/province/');
      if (isJobDetailPath) {
        const identifier = path.slice('/jobs/'.length);
        const match = jobs.find(job => String(job.slug || '') === identifier || String(job.id) === identifier) || jobModalHistoryCacheRef.current.get(identifier);
        if (match) {
          setSelectedJob(match);
        }
      } else {
        setSelectedJob(null);
      }
    };
    window.addEventListener('popstate', restoreJobModalFromHistory);
    return () => window.removeEventListener('popstate', restoreJobModalFromHistory);
  }, [jobs]);

  // Direct public job URLs must open the same detail modal as the landing feed.
  // Resolve only from the already authorized, loaded job inventory.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const parts = window.location.pathname.split('/').filter(Boolean);
    if (parts.length !== 2 || parts[0] !== 'jobs') return;
    let identifier: string;
    try { identifier = decodeURIComponent(parts[1]); } catch { return; }
    const job = jobs.find(item => String(item.slug || '') === identifier || String(item.id) === identifier);
    if (job) {
      setActiveTab('jobs');
      setSelectedJob(job);
    }
  }, [jobs]);

  // Public job links from broadcast messages use ?jobId=<id>; resolve after jobs load.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const requestedJobId = new URLSearchParams(window.location.search).get('jobId');
    if (!requestedJobId) return;
    const matchingJob = jobs.find((job) => String(job.id) === requestedJobId);
    if (matchingJob) {
      setActiveTab('jobs');
      setSelectedJob(matchingJob);
    }
  }, [jobs]);

  const [applyingJob, setApplyingJob] = useState<Job | null>(null);
  const [subscriptionModalOpen, setSubscriptionModalOpen] = useState<boolean>(false);
  const [subscriptionInitialCategory, setSubscriptionInitialCategory] = useState<any | undefined>(undefined);
  const [subscriptionInitialFeatureId, setSubscriptionInitialFeatureId] = useState<string | undefined>(undefined);
  const [subscriptionInitialPlacement, setSubscriptionInitialPlacement] = useState<string | undefined>(undefined);
  const [subscriptionInitialPackageId, setSubscriptionInitialPackageId] = useState<string | undefined>(undefined);
  const [subscriptionInitialOpenCheckout, setSubscriptionInitialOpenCheckout] = useState<boolean>(false);
  const [subscriptionInitialDurationPresetId, setSubscriptionInitialDurationPresetId] = useState<string | undefined>(undefined);
  const [premiumUpgradeModalOpen, setPremiumUpgradeModalOpen] = useState<boolean>(false);
  const [selectedGate, setSelectedGate] = useState<any>(null);
  const [selectedJobTitleForSub, setSelectedJobTitleForSub] = useState<string>('');
  const [cvPaywallOpen, setCvPaywallOpen] = useState<boolean>(false);
  const [cvDesignCheckout, setCvDesignCheckout] = useState<{ templateId: string; templateName: string; pricePkr: number } | null>(null);
  const [adminLoginOpen, setAdminLoginOpen] = useState<boolean>(false);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [isAdminLoggedIn, setIsAdminLoggedIn] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('hybrid_admin_dev_passkey');
        localStorage.removeItem('hybrid_current_user');
        const payload = decodeStoredAuthTokenPayload();
        if (
          payload &&
          typeof payload.role === 'string' &&
          (ADMIN_ROLES as readonly string[]).includes(payload.role)
        ) {
          return true;
        }
      } catch {}
    }
    return false;
  });
  const [legalModalOpen, setLegalModalOpen] = useState<boolean>(false);
  const [legalModalTab, setLegalModalTab] = useState<'disclaimer' | 'privacy' | 'terms' | 'contact'>('disclaimer');
  const [userDashboardInitialTab, setUserDashboardInitialTab] = useState<'overview' | 'profile' | 'applications' | 'post-job' | 'my-jobs' | 'chat' | 'campaigns'>('overview');
  const [userDashboardInitialCampaignSubTab, setUserDashboardInitialCampaignSubTab] = useState<'my-campaigns' | 'create' | 'wallet'>('my-campaigns');
  const [userDashboardInitialCampaignPlacement, setUserDashboardInitialCampaignPlacement] = useState<import('./types/ad').AdPlacement | undefined>(undefined);
  const [userDashboardInitialCampaignDurationPresetId, setUserDashboardInitialCampaignDurationPresetId] = useState<string | undefined>(undefined);
  const [userDashboardInitialJobTier, setUserDashboardInitialJobTier] = useState<
    'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle' | undefined
  >(undefined);
  const [dashboardNavigationNonce, setDashboardNavigationNonce] = useState<number>(0);
  const [pendingPostLoginAction, setPendingPostLoginAction] = useState<
    | {
        type: 'your_ad_here';
        placement?: string;
        durationPresetId?: string;
        packageId?: string;
        openCheckout?: boolean;
        jobTitle?: string;
      }
    | {
        type: 'campaign';
        placement?: import('./types/ad').AdPlacement;
        durationPresetId?: string;
        jobTitle?: string;
        openCheckout?: boolean;
        packageId?: string;
      }
    | {
        type: 'post-job';
        priorityTier?: 'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle';
      }
    | {
        type: 'subscription_checkout';
        packageId?: string;
        category?: string;
        placement?: string;
        durationPresetId?: string;
        priorityTier?: 'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle';
        jobTitle?: string;
        openCheckout?: boolean;
      }
    | null
  >(null);

  const handlePostJobClick = (
    priorityTier?: 'standard' | 'urgent' | 'featured' | 'featured_top' | 'future_job' | 'vip_bundle'
  ) => {
    const resolvedTier = typeof priorityTier === 'string' ? priorityTier : undefined;
    if (currentUser) {
      setUserDashboardInitialTab('post-job');
      setUserDashboardInitialJobTier(resolvedTier);
      setDashboardNavigationNonce((n) => n + 1);
      if (window.location.pathname.startsWith('/user/dashboard')) {
        window.history.replaceState({}, '', '/user/dashboard/emp-post');
      }
      setActiveTab('dashboard');
    } else {
      setPendingPostLoginAction({ type: 'post-job', priorityTier: resolvedTier });
      setAuthModalOpen(true);
    }
  };


  const handleSelectCountry = (country: CountryOption) => {
    setUserSelectedCountry(country);
    try {
      localStorage.setItem('hybrid_user_country_preference', JSON.stringify(country));
    } catch (e) {}
    setShowCountryModal(false);

    const targetRegion = country.code === 'GL' ? 'All' : country.name;
    setFilters(prev => ({
      ...prev,
      region: targetRegion,
      province: '',
      city: '',
      district: '',
      sortBy: 'latest'
    }));
    setCurrentPage(1);
  };

  const handleFiltersChange = (newFilters: JobFilters) => {
    setFilters(newFilters);
    setCurrentPage(1);

    // Synchronize userSelectedCountry and localStorage if region was changed via Filters dropdown
    if (newFilters.region !== filters.region) {
      if (newFilters.region === 'All') {
        const globalOption = SUPPORTED_COUNTRIES.find((c) => c.code === 'GL') || null;
        if (globalOption) {
          setUserSelectedCountry(globalOption);
          try {
            localStorage.setItem('hybrid_user_country_preference', JSON.stringify(globalOption));
          } catch {}
        }
      } else {
        const matched = SUPPORTED_COUNTRIES.find(
          (c) => c.region === newFilters.region || c.name === newFilters.region
        );
        if (matched) {
          setUserSelectedCountry(matched);
          try {
            localStorage.setItem('hybrid_user_country_preference', JSON.stringify(matched));
          } catch {}
        }
      }
    }
  };

  const handleResetFilters = () => {
    setFilters({
      searchQuery: '',
      jobType: 'All',
      region: userSelectedCountry ? (userSelectedCountry.code === 'GL' ? 'All' : userSelectedCountry.name) : 'All',
      province: '',
      city: '',
      district: '',
      experienceLevel: 'All',
      salaryMin: 0,
      sortBy: 'latest'
    });
    setCurrentPage(1);
  };

  const handlePostsPerPageChange = (newSize: number) => {
    setPostsPerPage(newSize);
    setCurrentPage(1);
  };

  const sanitizeBackendUser = useCallback((rawUser: any): UserAccount => {
    const { password, passwordHash, salt, ...safeUser } = rawUser || {};
    const subscribed = isAuthoritativeUserSubscribed(safeUser);
    return {
      ...safeUser,
      plan: subscribed ? 'Premium' : (safeUser.plan === 'Premium' ? 'Free' : (safeUser.plan || 'Free'))
    } as UserAccount;
  }, []);

  const getAuthenticatedUserIdFromToken = useCallback((): string | null => {
    const payload = decodeStoredAuthTokenPayload();
    const uid = payload?.userId || payload?.id;
    return uid ? String(uid) : null;
  }, []);

  const loadBackendUserProfile = useCallback(async (explicitUserId?: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('hybrid_auth_token') : null;
    if (!token) return null;

    const targetUserId = getAuthenticatedUserIdFromToken() || explicitUserId;
    if (!targetUserId) {
      setIsAdminLoggedIn(false);
      setShowAdminView(false);
      return null;
    }

    try {
      const res = await api.users.getProfile(targetUserId);
      if (res && res.success && res.user) {
        const authoritativeUser = sanitizeBackendUser(res.user);
        const isBackendAdmin =
          typeof authoritativeUser.role === 'string' &&
          (ADMIN_ROLES as readonly string[]).includes(authoritativeUser.role);
        setIsAdminLoggedIn(isBackendAdmin);
        if (!isBackendAdmin) {
          try {
            localStorage.removeItem('hybrid_admin_view_preference');
          } catch {}
          setShowAdminView(false);
        }
        setCurrentUser((prev) => ({
          ...(prev && String(prev.id) === String(authoritativeUser.id) ? prev : {}),
          ...authoritativeUser,
          appliedJobs:
            prev && String(prev.id) === String(authoritativeUser.id) ? prev.appliedJobs : undefined,
          transactions:
            prev && String(prev.id) === String(authoritativeUser.id) ? prev.transactions : undefined
        }));
        setUsers((prev) => {
          const idx = prev.findIndex((u) => String(u.id) === String(authoritativeUser.id));
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = { ...copy[idx], ...authoritativeUser };
            return copy;
          }
          return [authoritativeUser, ...prev];
        });
        return authoritativeUser;
      } else {
        const meRes = await api.auth.me().catch(() => null);
        if (!meRes || !meRes.success || !meRes.user) {
          try {
            localStorage.removeItem('hybrid_auth_token');
            localStorage.removeItem('hybrid_current_user');
            localStorage.removeItem('hybrid_admin_view_preference');
            localStorage.removeItem('hybrid_user_is_subscribed');
          } catch {}
          setCurrentUser(null);
          setIsSubscribed(false);
          setIsAdminLoggedIn(false);
          setShowAdminView(false);
        }
      }
    } catch (err) {
      console.error('[App] Failed to load user profile from backend /api/users/:id:', err);
    }
    return null;
  }, [getAuthenticatedUserIdFromToken, sanitizeBackendUser]);

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('hybrid_auth_token') : null;
    const tokenUserId = getAuthenticatedUserIdFromToken();
    if (token && tokenUserId) {
      loadBackendUserProfile(tokenUserId);
    }
  }, [getAuthenticatedUserIdFromToken, loadBackendUserProfile]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleSessionExpired = () => {
      setCurrentUser(null);
      setIsSubscribed(false);
      setIsAdminLoggedIn(false);
      setShowAdminView(false);
    };
    window.addEventListener('hybrid:session-expired', handleSessionExpired);
    return () => window.removeEventListener('hybrid:session-expired', handleSessionExpired);
  }, []);

  const loadAppNotifications = useCallback(async () => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('hybrid_auth_token') : null;
    if (!token || (!currentUser?.id && !isAdminLoggedIn)) {
      setAppNotifications([]);
      setAppUnreadNotifCount(0);
      return;
    }
    setIsLoadingAppNotifs(true);
    try {
      const [listRes, countRes] = await Promise.all([
        api.notifications.getAll(),
        api.notifications.getUnreadCount()
      ]);
      if (listRes && listRes.success && Array.isArray(listRes.notifications)) {
        setAppNotifications(listRes.notifications);
      }
      if (countRes && countRes.success && typeof countRes.unreadCount === 'number') {
        setAppUnreadNotifCount(countRes.unreadCount);
      }
    } catch (err) {
      console.error('[App] Failed to load notifications:', err);
    } finally {
      setIsLoadingAppNotifs(false);
    }
  }, [currentUser?.id, isAdminLoggedIn]);

  useEffect(() => {
    if (!currentUser?.id && !isAdminLoggedIn) {
      setAppNotifications([]);
      setAppUnreadNotifCount(0);
      return;
    }
    loadAppNotifications();
    const timer = window.setInterval(() => {
      loadAppNotifications();
    }, 25000);
    return () => window.clearInterval(timer);
  }, [currentUser?.id, isAdminLoggedIn, loadAppNotifications]);

  const handleMarkAppNotificationRead = useCallback(async (id: string) => {
    try {
      const res = await api.notifications.markAsRead(id);
      if (res && res.success) {
        setAppNotifications((prev) =>
          prev.map((n) => (n.id === id ? { ...n, read: true, isRead: true } : n))
        );
        setAppUnreadNotifCount((c) => Math.max(0, c - 1));
      }
    } catch (err) {
      console.error('[App] Failed to mark notification read:', err);
    }
  }, []);

  const handleMarkAllAppNotificationsRead = useCallback(async () => {
    try {
      const res = await api.notifications.markAllAsRead();
      if (res && res.success) {
        setAppNotifications((prev) => prev.map((n) => ({ ...n, read: true, isRead: true })));
        setAppUnreadNotifCount(0);
      }
    } catch (err) {
      console.error('[App] Failed to mark all notifications read:', err);
    }
  }, []);

  const handleAppNotificationAction = useCallback(
    async (notif: any) => {
      if (!notif) return;
      if (!(notif.read === true || notif.isRead === true)) {
        await handleMarkAppNotificationRead(notif.id);
      }
      setIsAdDrawerOpen(false);
      const meta = notif.metadata || {};

      if (notif.forAdmin && isAdminLoggedIn) {
        try {
          localStorage.setItem('hybrid_admin_view_preference', 'true');
        } catch {}
        setInitialAdminTab(String(meta.actionTab || 'analytics'));
        setAdminNavigationNonce((n) => n + 1);
        setShowAdminView(true);
        return;
      }

      const rawTab = String(meta.actionTab || 'overview');
      const allowedUserTabs = ['overview', 'profile', 'applications', 'post-job', 'my-jobs', 'chat', 'campaigns'] as const;
      const targetTab = (allowedUserTabs as readonly string[]).includes(rawTab)
        ? (rawTab as typeof allowedUserTabs[number])
        : 'overview';

      setShowAdminView(false);
      setUserDashboardInitialTab(targetTab);
      if (targetTab === 'campaigns') {
        const subTab = meta.campaignSubTab;
        setUserDashboardInitialCampaignSubTab(
          subTab === 'create' || subTab === 'wallet' ? subTab : 'my-campaigns'
        );
      }
      setDashboardNavigationNonce((n) => n + 1);
      setActiveTab('dashboard');
    },
    [handleMarkAppNotificationRead, isAdminLoggedIn]
  );

  const loadBackendAdminUsers = useCallback(async () => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('hybrid_auth_token') : null;
    if (!token || !isAdminLoggedIn) {
      return;
    }

    try {
      const res = await api.users.getAll();
      if (res && res.success && Array.isArray(res.users)) {
        const seen = new Set<string>();
        const sanitizedUsers: UserAccount[] = [];
        for (const rawUser of res.users) {
          if (rawUser && rawUser.id && !seen.has(String(rawUser.id))) {
            seen.add(String(rawUser.id));
            sanitizedUsers.push(sanitizeBackendUser(rawUser));
          }
        }
        setUsers(sanitizedUsers);
      }
    } catch (err) {
      console.warn('[App] Could not load admin user directory:', err);
    }
  }, [isAdminLoggedIn, sanitizeBackendUser]);

  useEffect(() => {
    if (isAdminLoggedIn) {
      loadBackendAdminUsers();
    }
  }, [isAdminLoggedIn, showAdminView, loadBackendAdminUsers]);

  useEffect(() => {
    // Drop private/pending campaigns from the previous account immediately, but keep
    // public approved ads visible while the authoritative MongoDB list refreshes.
    // If the request temporarily times out, the public landing ad inventory should
    // not disappear solely because the visitor logged in or opened Admin view.
    setAdvertisements((prev) =>
      prev.filter((ad) => ad && ad.status === 'active' && ad.approvalStatus === 'Approved')
    );
    void loadBackendAds();
    return () => {
      adsLoadRequestRef.current += 1;
    };
  }, [loadBackendAds, currentUser?.id, currentUser?.role, isAdminLoggedIn, showAdminView]);

  // Chat Messages Loading & Migration
  const loadChatMessages = useCallback(async () => {
    const currentSeq = ++chatReqSeqRef.current;
    try {
      let res;
      if (showAdminView && isAdminLoggedIn) {
        res = await api.chat.adminGetAllMessages();
      } else if (currentUser) {
        res = await api.chat.getMyMessages();
      } else {
        setChatMessages([]);
        return;
      }

      if (currentSeq !== chatReqSeqRef.current) return;

      if (res && res.success && Array.isArray(res.messages)) {
        setChatMessages(res.messages);
      }
    } catch (err) {
      console.error('[App] Failed to load chat messages:', err);
    }
  }, [currentUser, showAdminView, isAdminLoggedIn]);

  useEffect(() => {
    loadChatMessages();
  }, [loadChatMessages]);

  const migrateLegacyChatMessages = useCallback(async () => {
    if (!isAdminLoggedIn || !showAdminView) return;
    const saved = localStorage.getItem('hybrid_chat_messages');
    if (!saved) return;

    try {
      const legacy = JSON.parse(saved);
      if (Array.isArray(legacy) && legacy.length > 0) {
        const res = await api.chat.importLegacy(legacy);
        const isCompleteAndVerified = res && res.success === true && res.failed === 0;
        if (isCompleteAndVerified) {
          console.log(`[Chat Migration] Successfully verified and imported all legacy messages.`);
          localStorage.removeItem('hybrid_chat_messages');
          loadChatMessages();
        } else {
          console.warn(`[Chat Migration] Migration incomplete or partial (failed: ${res?.failed || 0}). Preserving LocalStorage for retry.`);
        }
      }
    } catch (err) {
      console.error('[Chat Migration] Error migrating messages:', err);
    }
  }, [isAdminLoggedIn, showAdminView, loadChatMessages]);

  useEffect(() => {
    if (isAdminLoggedIn && showAdminView) {
      migrateLegacyChatMessages();
    }
  }, [isAdminLoggedIn, showAdminView, migrateLegacyChatMessages]);



  const loadBackendCustomFormFields = useCallback(async () => {
    return await withCustomFieldsMutex(async () => {
      const currentSeq = ++customFieldsReqSeqRef.current;
      try {
        const res = await api.settings.getCustomFormFields();
        if (currentSeq !== customFieldsReqSeqRef.current) return false;
        if (res && res.success && Array.isArray(res.customFormFields)) {
          customFormFieldsRef.current = res.customFormFields;
          setCustomFormFields(res.customFormFields);
          return true;
        }
      } catch (err) {
        console.error('[App] Error loading custom form fields from backend:', err);
      }
      return false;
    });
  }, []);

  useEffect(() => {
    loadBackendCustomFormFields();
  }, [loadBackendCustomFormFields]);

  const migrateLegacyCustomFormFields = useCallback(async () => {
    return await withCustomFieldsMutex(async () => {
      const payload = decodeStoredAuthTokenPayload();
      const isAuthorizedAdmin = Boolean(
        payload &&
        typeof payload.role === 'string' &&
        (ADMIN_ROLES as readonly string[]).includes(payload.role)
      );
      if (!isAuthorizedAdmin) return;

      const saved = localStorage.getItem('hybrid_custom_form_fields');
      if (!saved) return;

      try {
        const legacyFields = JSON.parse(saved);
        if (!Array.isArray(legacyFields) || legacyFields.length === 0) return;

        const currentSeq = ++customFieldsReqSeqRef.current;
        const res = await api.settings.importLegacyCustomFormFields(legacyFields);
        if (currentSeq !== customFieldsReqSeqRef.current) return;

        if (res && res.success && Array.isArray(res.customFormFields)) {
          customFormFieldsRef.current = res.customFormFields;
          setCustomFormFields(res.customFormFields);
        }
      } catch (err) {
        console.error('[App] Legacy custom form fields migration error:', err);
      }
    });
  }, []);

  useEffect(() => {
    if (showAdminView) {
      migrateLegacyCustomFormFields();
    }
  }, [showAdminView, migrateLegacyCustomFormFields]);

  // Rule 16: Remove normal production subscriber persistence through hybrid_subscribers_list LocalStorage.

  const loadBackendSubscribers = useCallback(async () => {
    const payload = decodeStoredAuthTokenPayload();
    const isAuthorizedAdmin = Boolean(
      payload &&
      typeof payload.role === 'string' &&
      (ADMIN_ROLES as readonly string[]).includes(payload.role)
    );
    if (!isAuthorizedAdmin) {
      subscriberReqSeqRef.current++;
      return false;
    }

    const currentSeq = ++subscriberReqSeqRef.current;

    try {
      const res = await api.subscribers.getAll();
      if (currentSeq !== subscriberReqSeqRef.current) return false;
      if (res && res.success && Array.isArray(res.subscribers)) {
        setSubscribers(res.subscribers);
        return true;
      }
    } catch (err) {
      console.error('[App] Error loading backend subscribers:', err);
    }
    return false;
  }, []);

  const migrateLegacySubscribers = useCallback(async () => {
    const payload = decodeStoredAuthTokenPayload();
    const isAuthorizedAdmin = Boolean(
      payload &&
      typeof payload.role === 'string' &&
      (ADMIN_ROLES as readonly string[]).includes(payload.role)
    );
    if (!isAuthorizedAdmin) {
      subscriberReqSeqRef.current++;
      return;
    }

    const currentSeq = subscriberReqSeqRef.current;

    const saved = localStorage.getItem('hybrid_subscribers_list');
    if (!saved) return;
    try {
      const records = JSON.parse(saved);
      if (!Array.isArray(records) || records.length === 0) return;

      const legitimate = records.filter((r: any) => {
        if (!r || typeof r !== 'object') return false;
        const id = String(r.id || '').toLowerCase();
        if (id === 'sub-1' || id === 'demo' || id.startsWith('demo-') || id.startsWith('sub-demo')) return false;
        return true;
      });

      if (legitimate.length === 0) return;

      const res = await api.subscribers.importLegacy(legitimate);

      if (currentSeq !== subscriberReqSeqRef.current) return;

      const verified = res?.verifiedCount;
      const imported = res?.importedCount;
      const represented = res?.alreadyRepresentedCount;

      const isNonNegativeSafeInt = (v: any): v is number =>
        typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

      const isValidCounts =
        isNonNegativeSafeInt(verified) &&
        isNonNegativeSafeInt(imported) &&
        isNonNegativeSafeInt(represented) &&
        verified === imported + represented &&
        verified === legitimate.length;

      if (res && res.success === true && isValidCounts && Array.isArray(res.records)) {
        setSubscribers(res.records);
      }
    } catch (err) {
      console.error('[App] Legacy subscriber migration error:', err);
    }
  }, []);

  useEffect(() => {
    if (showAdminView) {
      loadBackendSubscribers().then((loadedSuccess) => {
        if (loadedSuccess) {
          migrateLegacySubscribers();
        }
      });
    } else {
      subscriberReqSeqRef.current++;
    }
  }, [showAdminView, loadBackendSubscribers, migrateLegacySubscribers]);

  useEffect(() => {
    try {
      localStorage.removeItem('hybrid_user_is_subscribed');
    } catch {}
    setIsSubscribed(isAuthoritativeUserSubscribed(currentUser));
  }, [currentUser]);

  const isCvBuilderEntitled = (() => {
    if (!isSubscribed) return false;
    const featureIds = (currentUser as any)?.subscriptionFeatureIds;
    if (!Array.isArray(featureIds) || featureIds.length === 0) return true;
    const entitlement = (currentUser as any)?.subscriptionEntitlements?.cv_builder;
    const expiry = Date.parse(String(entitlement?.expiresAt || ''));
    return featureIds.includes('cv_builder') && entitlement?.enabled === true && Number.isFinite(expiry) && expiry > Date.now();
  })();

  const loadBackendUserResources = useCallback(async (activeUserId?: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('hybrid_auth_token') : null;
    const targetUserId = activeUserId ?? currentUser?.id;
    if (!token || (!targetUserId && !isAdminLoggedIn)) {
      setSavedJobIds([]);
      setSavedJobsList([]);
      setJobAlerts([]);
      setUserDocuments([]);
      return;
    }

    try {
      const [savedRes, alertsRes, docsRes] = await Promise.all([
        api.users.getSavedJobs().catch(() => null),
        api.users.getJobAlerts().catch(() => null),
        api.users.getDocuments().catch(() => null)
      ]);

      if (savedRes && savedRes.success && Array.isArray(savedRes.savedJobs)) {
        const seenIds = new Set<string>();
        const uniqueSaved: any[] = [];
        for (const sj of savedRes.savedJobs) {
          if (sj && typeof sj.id === 'string' && !seenIds.has(sj.id)) {
            seenIds.add(sj.id);
            uniqueSaved.push(sj);
          }
        }
        setSavedJobsList(uniqueSaved);
        setSavedJobIds(uniqueSaved.map((sj) => sj.id));
      }

      if (alertsRes && alertsRes.success && Array.isArray(alertsRes.alerts)) {
        const seenAlerts = new Set<string>();
        const uniqueAlerts: any[] = [];
        for (const al of alertsRes.alerts) {
          if (al && al.id && !seenAlerts.has(al.id)) {
            seenAlerts.add(al.id);
            uniqueAlerts.push(al);
          }
        }
        setJobAlerts(uniqueAlerts);
      }

      if (docsRes && docsRes.success && Array.isArray(docsRes.documents)) {
        const seenDocs = new Set<string>();
        const uniqueDocs: any[] = [];
        for (const doc of docsRes.documents) {
          if (doc && doc.id && !seenDocs.has(doc.id)) {
            seenDocs.add(doc.id);
            uniqueDocs.push(doc);
          }
        }
        setUserDocuments(uniqueDocs);
      }
    } catch (err) {
      console.error('[App] Failed to load saved jobs, job alerts, or documents from backend:', err);
    }
  }, [currentUser?.id, isAdminLoggedIn]);

  useEffect(() => {
    if (currentUser?.id || isAdminLoggedIn) {
      loadBackendUserResources(currentUser?.id);
    } else {
      setSavedJobIds([]);
      setSavedJobsList([]);
      setJobAlerts([]);
      setUserDocuments([]);
    }
  }, [currentUser?.id, isAdminLoggedIn, loadBackendUserResources]);

  const loadBackendApplications = useCallback(async (activeUserId?: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('hybrid_auth_token') : null;
    if (!token) {
      setAllApplications([]);
      return;
    }

    try {
      const res = await api.applications.getAll();
      if (res && res.success && Array.isArray(res.applications)) {
        const seen = new Set<string>();
        const uniqueApps: JobApplication[] = [];
        for (const app of res.applications) {
          if (app && app.id && !seen.has(app.id)) {
            seen.add(app.id);
            uniqueApps.push(app);
          }
        }
        setAllApplications(uniqueApps);

        const targetUserId = activeUserId ?? currentUser?.id;
        if (targetUserId) {
          const userOwnedApps = uniqueApps.filter((a) => String(a.applicantId) === String(targetUserId));
          setCurrentUser((prev) => {
            if (!prev || String(prev.id) !== String(targetUserId)) return prev;
            if (JSON.stringify(prev.appliedJobs || []) === JSON.stringify(userOwnedApps)) {
              return prev;
            }
            return { ...prev, appliedJobs: userOwnedApps };
          });
        }
      }
    } catch (err) {
      console.error('[App] Failed to load applications from backend /api/applications:', err);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    if (currentUser?.id || isAdminLoggedIn) {
      loadBackendApplications(currentUser?.id);
    } else {
      setAllApplications([]);
    }
  }, [currentUser?.id, isAdminLoggedIn, loadBackendApplications]);

  const loadBackendTransactions = useCallback(async (activeUserId?: string): Promise<boolean> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('hybrid_auth_token') : null;
    if (!token) {
      setPaymentTransactions([]);
      return false;
    }

    try {
      const targetUserId = activeUserId ?? currentUser?.id;
      const [res, meRes] = await Promise.all([
        api.transactions.getAll(),
        targetUserId ? api.auth.me().catch(() => null) : Promise.resolve(null)
      ]);
      if (res && res.success && Array.isArray(res.transactions)) {
        const seen = new Set<string>();
        const uniqueTxs: PaymentTransaction[] = [];
        for (const rawTx of res.transactions) {
          if (rawTx && (rawTx.id || rawTx._id) && !seen.has(rawTx.id || rawTx._id)) {
            seen.add(rawTx.id || rawTx._id);
            uniqueTxs.push(normalizeBackendTransaction(rawTx));
          }
        }
        setPaymentTransactions(uniqueTxs);

        if (targetUserId) {
          const userOwnedTxs = uniqueTxs.filter(
            (t) => !t.userId || String(t.userId) === String(targetUserId)
          );
          const latestBackendUser =
            meRes && meRes.success && meRes.user && String(meRes.user.id) === String(targetUserId)
              ? meRes.user
              : null;

          setCurrentUser((prev) => {
            if (!prev || String(prev.id) !== String(targetUserId)) return prev;
            const nextWalletBalance =
              latestBackendUser && typeof latestBackendUser.walletBalance === 'number'
                ? latestBackendUser.walletBalance
                : prev.walletBalance;
            const nextWalletEscrowBalance =
              latestBackendUser && typeof latestBackendUser.walletEscrowBalance === 'number'
                ? latestBackendUser.walletEscrowBalance
                : prev.walletEscrowBalance;
            const nextMembershipStatus = latestBackendUser?.membershipStatus || prev.membershipStatus;
            const nextPlan =
              latestBackendUser?.membershipTier && latestBackendUser.membershipStatus === 'Active'
                ? 'Premium'
                : (latestBackendUser?.plan || prev.plan);
            return {
              ...prev,
              walletBalance: nextWalletBalance,
              walletEscrowBalance: nextWalletEscrowBalance,
              membershipStatus: nextMembershipStatus,
              plan: nextPlan,
              transactions: userOwnedTxs
            };
          });
        }
        return true;
      }
      return false;
    } catch (err) {
      console.error('[App] Failed to load transactions from backend /api/transactions:', err);
      return false;
    }
  }, [currentUser?.id, normalizeBackendTransaction]);

  useEffect(() => {
    if (currentUser?.id || isAdminLoggedIn) {
      loadBackendTransactions(currentUser?.id);
    } else {
      setPaymentTransactions([]);
    }
  }, [currentUser?.id, isAdminLoggedIn, loadBackendTransactions]);

  const loadBackendFeeLogs = useCallback(async () => {
    try {
      const res = await api.feeLogs.getAll();
      if (res?.success && Array.isArray(res.feeLogs)) {
        setJobPostingFeeLogs(res.feeLogs);
        return res.feeLogs;
      }
    } catch (err) {
      console.warn('[App] Failed to load durable fee logs from backend:', err);
    }
    return null;
  }, []);

  const hasAttemptedLegacyImport = useRef(false);
  useEffect(() => {
    const runLegacyImportAndLoad = async () => {
      const adminRoles = ['Super Admin', 'Admin', 'Finance Manager', 'Payment Manager'];
      const isAuthorizedAdmin = (currentUser && adminRoles.includes(currentUser.role)) || isAdminLoggedIn;
      if (!isAuthorizedAdmin) return;

      if (!hasAttemptedLegacyImport.current) {
        try {
          const localRaw = localStorage.getItem('hybrid_job_fee_logs');
          if (localRaw) {
            const parsed = JSON.parse(localRaw);
            if (Array.isArray(parsed) && parsed.length > 0) {
              const nonDemo = parsed.filter(
                (p) => p && p.id !== 'log-demo-1' && !String(p.id).startsWith('log-demo-') && String(p.id) !== 'demo'
              );
              if (nonDemo.length > 0) {
                const importRes = await api.feeLogs.importLegacy(nonDemo);

                // Complete and reliable verification:
                // 1. Backend reported success
                // 2. Verified count is valid and matches imported count
                // 3. Every legitimate non-demo record is accounted for (verified in storage OR already in transactions)
                const verifiedCount = typeof importRes?.verifiedCount === 'number' ? importRes.verifiedCount : -1;
                const importedCount = typeof importRes?.importedCount === 'number' ? importRes.importedCount : -2;
                const alreadyRepresented = (importRes as any)?.alreadyRepresentedCount ?? 0;
                const totalAccounted = verifiedCount + alreadyRepresented;

                const isCompleteAndVerified =
                  importRes?.success === true &&
                  verifiedCount >= 0 &&
                  verifiedCount === importedCount &&
                  totalAccounted >= nonDemo.length;

                if (isCompleteAndVerified) {
                  localStorage.removeItem('hybrid_job_fee_logs');
                  hasAttemptedLegacyImport.current = true;
                } else {
                  console.warn(
                    '[App] Legacy fee log migration verification incomplete. Retaining original LocalStorage data.',
                    { totalNonDemo: nonDemo.length, verifiedCount, importedCount, alreadyRepresented }
                  );
                }
              } else {
                // LocalStorage contained only demo records; safe to clean up
                localStorage.removeItem('hybrid_job_fee_logs');
                hasAttemptedLegacyImport.current = true;
              }
            }
          } else {
            hasAttemptedLegacyImport.current = true;
          }
        } catch (importErr) {
          console.warn('[App] Legacy fee logs import failed. Retaining original LocalStorage data:', importErr);
        }
      }

      await loadBackendFeeLogs();
    };

    runLegacyImportAndLoad();
  }, [currentUser, isAdminLoggedIn, loadBackendFeeLogs]);

  const handleDeleteFeeLog = async (logId: string) => {
    try {
      const res = await api.feeLogs.delete(logId);
      if (res?.success) {
        setJobPostingFeeLogs((prev) =>
          prev.filter((l) => l.id !== logId && l.id !== logId.replace(/^log-/, '') && ('log-' + l.id) !== logId)
        );
      } else {
        alert(res?.message || 'Failed to archive fee log entry.');
      }
    } catch (err: any) {
      console.error('[App] Error archiving fee log:', err);
      alert(err?.message || 'Failed to archive fee log entry.');
    }
  };

  const handleBulkDeleteFeeLogs = async (logIds: string[]) => {
    try {
      const res = await api.feeLogs.bulkDelete(logIds);
      if (res?.success) {
        const idSet = new Set(logIds);
        setJobPostingFeeLogs((prev) =>
          prev.filter((l) => !idSet.has(l.id) && !idSet.has(l.id.replace(/^log-/, '')))
        );
      } else {
        alert(res?.message || 'Failed to bulk archive fee logs.');
      }
    } catch (err: any) {
      console.error('[App] Error bulk archiving fee logs:', err);
      alert(err?.message || 'Failed to bulk archive fee logs.');
    }
  };

  const handleApprovePaymentTransaction = async (
    txId: string,
    note?: string
  ): Promise<PaymentVerificationResult> => {
    try {
      const res = await api.transactions.verify(txId, 'approve', note);

      const returnedRawId = res?.transaction ? (res.transaction.id || (res.transaction as any)._id) : undefined;
      const idMatches = Boolean(returnedRawId && String(returnedRawId) === String(txId));
      const isConfirmedSuccess = Boolean(
        res &&
        res.success === true &&
        res.transaction &&
        typeof res.transaction === 'object' &&
        idMatches &&
        res.transaction.status === 'Success'
      );

      if (isConfirmedSuccess) {
        const normalized = normalizeBackendTransaction(res.transaction);
        setPaymentTransactions((prev) => [
          normalized,
          ...prev.filter((t) => String(t.id) !== String(normalized.id))
        ]);

        // If this is a subscription transaction (or a Wallet Deposit that auto-activated an attached plan), activate/refresh user plan
        if (
          normalized.type === 'Subscription' ||
          res.transaction.type === 'Subscription' ||
          normalized.type === 'Wallet Deposit' ||
          res.transaction.type === 'Wallet Deposit'
        ) {
          const planName = res.transaction.plan || res.transaction.requestedPlanName || 'Pro Alerts';
          const subEmail = (res.transaction.userEmail || '').toLowerCase();
          const activatedAttachedPlan = Boolean((res.transaction as any).attachedPlanActivated);

          if (normalized.type === 'Subscription' || res.transaction.type === 'Subscription' || activatedAttachedPlan) {
            await loadBackendSubscribers();
          }

          if (
            currentUser &&
            (currentUser.id === res.transaction.userId ||
              (currentUser.email && currentUser.email.toLowerCase() === subEmail))
          ) {
            if (normalized.type === 'Subscription' || res.transaction.type === 'Subscription' || activatedAttachedPlan) {
              setIsSubscribed(true);
              setCurrentUser((prev) =>
                prev
                  ? {
                      ...prev,
                      membershipStatus: 'Active',
                      membershipTier: planName,
                      plan: 'Premium'
                    }
                  : null
              );
            }
            await loadBackendUserProfile(currentUser.id);
          }
        }
        // If this is a Job Posting transaction, update corresponding fee log to Paid
        if (normalized.type === 'Job Posting Fee' || (res.transaction.type as string) === 'Job Posting') {
          const logId = 'log-' + (res.transaction.id || (res.transaction as any)._id);
          setJobPostingFeeLogs((prev) =>
            prev.map((log) => {
              if (log.id === logId || (res.transaction.jobTitleRef && log.jobTitle === res.transaction.jobTitleRef)) {
                return { ...log, status: 'Paid' };
              }
              return log;
            })
          );
        }

        await loadBackendTransactions(currentUser?.id);
        await loadBackendFeeLogs();
        await loadBackendJobs();
        await loadBackendAdminUsers();
        return { success: true, transaction: normalized };
      } else {
        // Attempt safe backend reconciliation refresh
        const refreshed = await loadBackendTransactions(currentUser?.id);

        const isIdentityMismatch = Boolean(
          res?.transaction &&
          returnedRawId &&
          String(returnedRawId) !== String(txId)
        );

        let errorMsg = res?.message || 'Failed to approve payment transaction.';
        if (isIdentityMismatch) {
          errorMsg = `Transaction identity mismatch: requested "${txId}" but server returned "${returnedRawId}". ${
            refreshed
              ? 'Latest transactions refreshed from server; please verify status before retrying.'
              : 'Authoritative status could not be verified from the server; please verify before retrying.'
          }`;
        } else if (res?.transaction?.status === 'VerificationUncertain') {
          errorMsg = `Transaction verification is uncertain (status: VerificationUncertain). ${
            refreshed
              ? 'Authoritative status refreshed from server; please review transaction before retrying.'
              : 'Authoritative status could not be verified from the server; please verify before retrying.'
          }`;
        } else if (!refreshed) {
          errorMsg = `${errorMsg} Authoritative status could not be verified from the server; please verify before retrying.`;
        }

        alert(errorMsg);
        return {
          success: false,
          message: errorMsg,
          transaction: (res?.transaction && !isIdentityMismatch) ? normalizeBackendTransaction(res.transaction) : undefined
        };
      }
    } catch (err: any) {
      console.error('Error approving payment transaction:', err);
      const refreshed = await loadBackendTransactions(currentUser?.id);
      let errorMsg = err?.message || 'Error approving payment transaction.';
      if (!refreshed) {
        errorMsg = `${errorMsg} Authoritative status could not be verified from the server; please verify before retrying.`;
      } else {
        errorMsg = `${errorMsg} Transactions refreshed from server; please verify outcome before retrying.`;
      }
      alert(errorMsg);
      return { success: false, message: errorMsg };
    }
  };

  const handleRejectPaymentTransaction = async (
    txId: string,
    reason: string
  ): Promise<PaymentVerificationResult> => {
    try {
      const res = await api.transactions.verify(txId, 'reject', undefined, reason);

      const returnedRawId = res?.transaction ? (res.transaction.id || (res.transaction as any)._id) : undefined;
      const idMatches = Boolean(returnedRawId && String(returnedRawId) === String(txId));
      const isConfirmedReject = Boolean(
        res &&
        res.success === true &&
        res.transaction &&
        typeof res.transaction === 'object' &&
        idMatches &&
        res.transaction.status === 'Failed'
      );

      if (isConfirmedReject) {
        const normalized = normalizeBackendTransaction(res.transaction);
        setPaymentTransactions((prev) => [
          normalized,
          ...prev.filter((t) => String(t.id) !== String(normalized.id))
        ]);

        // If subscription transaction was rejected, update subscriber status via backend refresh
        if (normalized.type === 'Subscription' || res.transaction.type === 'Subscription') {
          await loadBackendSubscribers();
        }

        // If Job Posting transaction was rejected, update fee log status to Failed
        if (normalized.type === 'Job Posting Fee' || (res.transaction.type as string) === 'Job Posting') {
          const logId = 'log-' + (res.transaction.id || (res.transaction as any)._id);
          setJobPostingFeeLogs((prev) =>
            prev.map((log) => {
              if (log.id === logId || (res.transaction.jobTitleRef && log.jobTitle === res.transaction.jobTitleRef)) {
                return { ...log, status: 'Failed' };
              }
              return log;
            })
          );
        }

        await loadBackendTransactions(currentUser?.id);
        await loadBackendFeeLogs();
        return { success: true, transaction: normalized };
      } else {
        // Attempt safe backend reconciliation refresh
        const refreshed = await loadBackendTransactions(currentUser?.id);

        const isIdentityMismatch = Boolean(
          res?.transaction &&
          returnedRawId &&
          String(returnedRawId) !== String(txId)
        );

        let errorMsg = res?.message || 'Failed to reject payment transaction.';
        if (isIdentityMismatch) {
          errorMsg = `Transaction identity mismatch: requested "${txId}" but server returned "${returnedRawId}". ${
            refreshed
              ? 'Latest transactions refreshed from server; please verify status before retrying.'
              : 'Authoritative status could not be verified from the server; please verify before retrying.'
          }`;
        } else if (res?.transaction?.status === 'VerificationUncertain') {
          errorMsg = `Transaction rejection is uncertain (status: VerificationUncertain). ${
            refreshed
              ? 'Authoritative status refreshed from server; please review transaction before retrying.'
              : 'Authoritative status could not be verified from the server; please verify before retrying.'
          }`;
        } else if (!refreshed) {
          errorMsg = `${errorMsg} Authoritative status could not be verified from the server; please verify before retrying.`;
        }

        alert(errorMsg);
        return {
          success: false,
          message: errorMsg,
          transaction: (res?.transaction && !isIdentityMismatch) ? normalizeBackendTransaction(res.transaction) : undefined
        };
      }
    } catch (err: any) {
      console.error('Error rejecting payment transaction:', err);
      const refreshed = await loadBackendTransactions(currentUser?.id);
      let errorMsg = err?.message || 'Error rejecting payment transaction.';
      if (!refreshed) {
        errorMsg = `${errorMsg} Authoritative status could not be verified from the server; please verify before retrying.`;
      } else {
        errorMsg = `${errorMsg} Transactions refreshed from server; please verify outcome before retrying.`;
      }
      alert(errorMsg);
      return { success: false, message: errorMsg };
    }
  };

  // Filtering & Sorting
  const filteredJobs = useMemo(() => {
    return jobs.filter((job) => {
      if (!matchesSeoFeedScope(job, seoFeedScope)) return false;
      if (filters.searchQuery) {
        const q = filters.searchQuery.toLowerCase();
        const matchesTitle = (job.title || '').toLowerCase().includes(q);
        const matchesCompany = (job.company || '').toLowerCase().includes(q);
        const matchesTags = (job.tags || []).some((t) => (t || '').toLowerCase().includes(q));
        const matchesLocation = (job.city && job.city.toLowerCase().includes(q)) ||
                                (job.district && job.district.toLowerCase().includes(q)) ||
                                (job.province && job.province.toLowerCase().includes(q));

        if (!matchesTitle && !matchesCompany && !matchesTags && !matchesLocation) {
          return false;
        }
      }

      if (filters.jobType !== 'All' && job.jobType !== filters.jobType) return false;
      if (filters.region === 'Global') {
        if (String(job.region || '').trim().toLowerCase() !== 'global') return false;
      } else if (filters.region !== 'All') {
        const selectedCountry = SUPPORTED_COUNTRIES.find(country =>
          country.code !== 'GL' && (country.name === filters.region || country.region === filters.region)
        );
        const expectedCountryValues = new Set(
          [
            filters.region,
            ...(selectedCountry ? getCountrySearchValues(selectedCountry) : [])
          ].filter(Boolean).map(value => String(value).trim().toLowerCase())
        );
        // Keep browser filtering consistent with server/SEO country precedence:
        // explicit country first, then addressCountry, then legacy region.
        // A stale lower-priority field must not leak a job into another country.
        const country = String(job.country || '').trim();
        const addressCountry = String(job.addressCountry || '').trim();
        const effectiveCountry = country || addressCountry || String(job.region || '').trim();
        if (!effectiveCountry || !expectedCountryValues.has(effectiveCountry.toLowerCase())) return false;
      }

      if (filters.region === 'Pakistan') {
        if (filters.province && job.province !== filters.province) return false;
        if (filters.city && job.city !== filters.city) return false;
        if (filters.district && job.district !== filters.district) return false;
      }

      if (filters.experienceLevel !== 'All' && job.experienceLevel !== filters.experienceLevel) {
        return false;
      }

      return true;
    }).sort((a, b) => {
      // 0. Admin-controlled expiry ordering: push expired jobs to the very end
      //    so live/available jobs ALWAYS appear first regardless of user sort/filter.
      if (jobDisplaySettings.moveExpiredJobsToEnd !== false) {
        const expA = isClientJobDeadlineExpired(a) ? 1 : 0;
        const expB = isClientJobDeadlineExpired(b) ? 1 : 0;
        if (expA !== expB) {
          return expA - expB;
        }
      }

      // 1. Primary Ranking: VIP Bundle > Pinned Top > Featured > Urgent > Future > Standard
      const getPriorityRank = (job: Job): number => {
        let rank = 0;
        if (job.priorityTier === 'vip_bundle') rank += 2000;
        if (job.isPinnedTop) rank += 1000;
        if (job.priorityTier === 'featured_top') rank += 600;
        if (job.featured || job.priorityTier === 'featured') rank += 400;
        if (job.priorityTier === 'urgent') rank += 300;
        if (job.urgent) rank += 200;
        if (job.isFutureJob) rank += 100;
        return rank;
      };

      const rankA = getPriorityRank(a);
      const rankB = getPriorityRank(b);

      if (rankA !== rankB) {
        return rankB - rankA; // Higher priority pinned items appear at the very top
      }

      // 2. Secondary Sorting within the same priority tier
      if (filters.sortBy === 'salary-high') return (b.salaryNumericMin || 0) - (a.salaryNumericMin || 0);
      if (filters.sortBy === 'salary-low') return (a.salaryNumericMin || 0) - (b.salaryNumericMin || 0);
      if (filters.sortBy === 'popular') return b.applicationsCount - a.applicationsCount;
      return 0;
    });
  }, [jobs, filters, jobDisplaySettings.moveExpiredJobsToEnd, seoFeedScope]);

  // Profile & Password Handlers (Server-Authoritative via PUT /api/users/:id & POST /api/auth/change-password)
  const handleUpdateProfile = async (
    updates: Partial<UserAccount> | UserAccount
  ): Promise<boolean> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('hybrid_auth_token') : null;
    const authenticatedUserId = getAuthenticatedUserIdFromToken();
    if (!token || !authenticatedUserId) {
      alert('Authentication required. Please log in.');
      return false;
    }

    const ALLOWED_PROFILE_FIELDS = [
      'name',
      'fullName',
      'phone',
      'phoneNumber',
      'bio',
      'location',
      'city',
      'country',
      'address',
      'avatarUrl',
      'company',
      'companyName',
      'headline',
      'title',
      'skills',
      'preferences',
      'website',
      'experience',
      'education',
      'cvUrl',
      'resumeUrl',
      'cvData',
      'cvDocuments',
      'socialLinks',
      'notificationsEnabled',
      'whatsappAlertsEnabled'
    ] as const;

    const safePayload: Record<string, any> = {};
    for (const key of ALLOWED_PROFILE_FIELDS) {
      if (
        updates &&
        Object.prototype.hasOwnProperty.call(updates, key) &&
        (updates as any)[key] !== undefined
      ) {
        safePayload[key] = (updates as any)[key];
      }
    }

    try {
      const res = await api.users.updateProfile(authenticatedUserId, safePayload);
      if (res && res.success && res.user) {
        const authoritativeUser = sanitizeBackendUser(res.user);
        setCurrentUser((prev) => ({
          ...(prev && String(prev.id) === String(authoritativeUser.id) ? prev : {}),
          ...authoritativeUser,
          appliedJobs:
            prev && String(prev.id) === String(authoritativeUser.id) ? prev.appliedJobs : undefined,
          transactions:
            prev && String(prev.id) === String(authoritativeUser.id) ? prev.transactions : undefined
        }));
        setUsers((prev) =>
          prev.map((u) =>
            String(u.id) === String(authoritativeUser.id) ? { ...u, ...authoritativeUser } : u
          )
        );
        return true;
      }
      alert(res?.message || 'Failed to update profile.');
      return false;
    } catch (err: any) {
      console.error('Error updating user profile on backend:', err);
      alert(err?.message || 'Error updating user profile.');
      return false;
    }
  };

  const handleChangePassword = async (
    currentPass: string,
    newPass: string
  ): Promise<{ success: boolean; message?: string }> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('hybrid_auth_token') : null;
    const authenticatedUserId = getAuthenticatedUserIdFromToken();
    if (!token || !authenticatedUserId) {
      return { success: false, message: 'Authentication required. Please log in.' };
    }

    try {
      const res = await api.auth.changePassword({
        currentPassword: currentPass,
        newPassword: newPass
      });
      if (res && res.success) {
        if (res.user) {
          const authoritativeUser = sanitizeBackendUser(res.user);
          setCurrentUser((prev) =>
            prev
              ? {
                  ...prev,
                  ...authoritativeUser,
                  appliedJobs: prev.appliedJobs,
                  transactions: prev.transactions
                }
              : authoritativeUser
          );
          setUsers((prev) =>
            prev.map((u) =>
              String(u.id) === String(authoritativeUser.id) ? { ...u, ...authoritativeUser } : u
            )
          );
        }
        return {
          success: true,
          message: res.message || 'Password changed successfully!'
        };
      }
      return {
        success: false,
        message: res?.message || 'Incorrect current password. Please try again.'
      };
    } catch (err: any) {
      console.error('Error changing password on backend:', err);
      return {
        success: false,
        message: err?.message || 'Error updating password.'
      };
    }
  };

  const handleAdminUpdateUserPassword = (userId: string, newPass: string) => {
    setUsers(prev => prev.map(u => u.id === userId ? { ...u, password: newPass } : u));
    if (currentUser && currentUser.id === userId) {
      setCurrentUser(prev => prev ? { ...prev, password: newPass } : null);
    }
    alert(`Password for user updated successfully to "${newPass}".`);
  };

  // Handlers
  const handleToggleSaveJob = async (jobId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('hybrid_auth_token') : null;
    if (!token || !currentUser?.id) {
      setSavedJobIds((prev) =>
        prev.includes(jobId) ? prev.filter((id) => id !== jobId) : [...prev, jobId]
      );
      return;
    }

    const matchedJob =
      jobs.find((j) => j.id === jobId) ||
      savedJobsList.find((j: any) => j.id === jobId) ||
      { id: jobId };

    try {
      const res = await api.users.toggleSavedJob(matchedJob);
      if (res && res.success) {
        await loadBackendUserResources(currentUser.id);
      }
    } catch (err) {
      console.error('Error toggling saved job on backend:', err);
    }
  };

  const handleCreateJobAlert = async (data: {
    keyword?: string;
    city?: string;
    jobType?: string;
    frequency?: string;
    email?: string;
  }): Promise<boolean> => {
    if (!currentUser?.id) return false;
    try {
      const res = await api.users.createJobAlert(data);
      if (res && res.success && res.alert) {
        setJobAlerts((prev) => [res.alert, ...prev.filter((a: any) => a.id !== res.alert.id)]);
        await loadBackendUserResources(currentUser.id);
        return true;
      }
      alert(res?.message || 'Failed to create job alert.');
      return false;
    } catch (err: any) {
      console.error('Error creating job alert:', err);
      alert(err?.message || 'Error creating job alert.');
      return false;
    }
  };

  const handleDeleteJobAlert = async (alertId: string): Promise<boolean> => {
    if (!currentUser?.id) return false;
    try {
      const res = await api.users.deleteJobAlert(alertId);
      if (res && res.success) {
        setJobAlerts((prev) => prev.filter((a: any) => a.id !== alertId));
        await loadBackendUserResources(currentUser.id);
        return true;
      }
      alert(res?.message || 'Failed to delete job alert.');
      return false;
    } catch (err: any) {
      console.error('Error deleting job alert:', err);
      alert(err?.message || 'Error deleting job alert.');
      return false;
    }
  };

  const handleAddUserDocument = async (file: File, title?: string, type?: string): Promise<boolean> => {
    if (!currentUser?.id) return false;
    try {
      const uploadRes = await api.applications.uploadCv(file);
      const rawRelativeUrl = (uploadRes as any)?.rawRelativeUrl;
      if (!uploadRes || !uploadRes.success || (!rawRelativeUrl && !uploadRes.fileUrl)) {
        alert(uploadRes?.message || 'Failed to upload document file.');
        return false;
      }
      const cleanInternalUrl = String(rawRelativeUrl || String(uploadRes.fileUrl).split('?')[0]).trim();
      const docRes = await api.users.addDocument({
        title: (title || file.name || 'Document').trim(),
        type: type || 'CV',
        fileUrl: cleanInternalUrl,
        fileSize: uploadRes.fileSize ?? file.size,
        fileName: uploadRes.fileName || file.name
      });
      if (docRes && docRes.success && docRes.document) {
        setUserDocuments((prev) => [docRes.document, ...prev.filter((d: any) => d.id !== docRes.document.id)]);
        await loadBackendUserResources(currentUser.id);
        return true;
      }
      alert(docRes?.message || 'Failed to save document metadata.');
      return false;
    } catch (err: any) {
      console.error('Error uploading user document:', err);
      alert(err?.message || 'Error uploading user document.');
      return false;
    }
  };

  const handleDeleteUserDocument = async (docId: string): Promise<boolean> => {
    if (!currentUser?.id) return false;
    try {
      const res = await api.users.deleteDocument(docId);
      if (res && res.success) {
        setUserDocuments((prev) => prev.filter((d: any) => d.id !== docId));
        await loadBackendUserResources(currentUser.id);
        return true;
      }
      alert(res?.message || 'Failed to delete document.');
      return false;
    } catch (err: any) {
      console.error('Error deleting user document:', err);
      alert(err?.message || 'Error deleting user document.');
      return false;
    }
  };

  const handleApplyClick = (job: Job) => {
    const applyGate = (job as any)._applyGate;
    if (applyGate?.requiresUpgrade) {
      setSelectedJobTitleForSub(job.title);
      setSelectedGate(applyGate);
      setSubscriptionInitialCategory('job_posting');
      setSubscriptionInitialFeatureId('candidate_premium_membership');
      setPremiumUpgradeModalOpen(true);
      return;
    }
    setApplyingJob(job);
  };

  const handleApplicationSubmitted = (newApp: JobApplication) => {
    setAllApplications((prev) => [newApp, ...prev.filter((a) => a.id !== newApp.id)]);

    if (currentUser) {
      const dedupedUserApps = [
        newApp,
        ...(currentUser.appliedJobs || []).filter((a) => a.id !== newApp.id)
      ];
      const updatedUser: UserAccount = {
        ...currentUser,
        appliedJobs: dedupedUserApps
      };
      setCurrentUser(updatedUser);
      loadBackendApplications(currentUser.id);
    }
  };

  const handleAddSubscriber = useCallback(async (newSubData: Partial<Subscriber>) => {
    try {
      const res = await api.subscribers.create(newSubData);
      if (res && res.success && res.subscriber) {
        setSubscribers((prev) => [res.subscriber!, ...prev.filter((s) => s.id !== res.subscriber!.id)]);
        await loadBackendSubscribers();
      } else {
        alert(res?.message || 'Failed to create subscriber.');
      }
    } catch (err: any) {
      alert(err?.message || 'Error creating subscriber.');
    }
  }, [loadBackendSubscribers]);

  const handleUpdateSubscriber = useCallback(async (updatedSub: Subscriber) => {
    try {
      const res = await api.subscribers.update(updatedSub.id, updatedSub);
      if (res && res.success && res.subscriber) {
        setSubscribers((prev) => prev.map((s) => (s.id === res.subscriber!.id ? res.subscriber! : s)));
        await loadBackendSubscribers();
      } else {
        alert(res?.message || 'Failed to update subscriber.');
      }
    } catch (err: any) {
      alert(err?.message || 'Error updating subscriber.');
    }
  }, [loadBackendSubscribers]);

  const handleDeleteSubscriber = useCallback(async (subId: string) => {
    try {
      const res = await api.subscribers.delete(subId);
      if (res && res.success) {
        setSubscribers((prev) => prev.filter((s) => s.id !== subId));
        await loadBackendSubscribers();
      } else {
        alert(res?.message || 'Failed to delete subscriber.');
      }
    } catch (err: any) {
      alert(err?.message || 'Error deleting subscriber.');
    }
  }, [loadBackendSubscribers]);

  const handleBulkDeleteSubscribers = useCallback(async (subIds: string[]) => {
    try {
      const res = await api.subscribers.bulkDelete(subIds);
      if (res && res.success) {
        setSubscribers((prev) => prev.filter((s) => !subIds.includes(s.id)));
        await loadBackendSubscribers();
      } else {
        alert(res?.message || 'Failed to bulk delete subscribers.');
      }
    } catch (err: any) {
      alert(err?.message || 'Error bulk deleting subscribers.');
    }
  }, [loadBackendSubscribers]);

  const handleSubscribeSuccess = (newSub: Subscriber) => {
    setSubscribers((prev) => [newSub, ...prev.filter((s) => s.id !== newSub.id)]);
    if (showAdminView) {
      loadBackendSubscribers();
    }

    if (newSub.status === 'Active') {
      setIsSubscribed(true);
      if (currentUser) {
        setCurrentUser({
          ...currentUser,
          plan: 'Premium',
          membershipStatus: 'Active',
          membershipTier: newSub.plan || 'Pro Alerts',
        } as UserAccount);
      }
    }

    if (currentUser?.id) {
      loadBackendUserProfile(currentUser.id);
    }
    if (currentUser?.id || isAdminLoggedIn) {
      loadBackendTransactions(currentUser?.id);
    }
  };

  // User Auth Login Success
  const handleLoginSuccess = (account: UserAccount) => {
    const sanitized = sanitizeBackendUser(account);
    setCurrentUser(sanitized);

    const pending = pendingPostLoginAction;
    setPendingPostLoginAction(null);

    if (pending?.type === 'your_ad_here') {
      setSelectedJobTitleForSub(pending.jobTitle || 'Paid Advertisement');
      setSubscriptionInitialCategory('ads_campaigns');
      setSubscriptionInitialFeatureId('campaign_credits');
      setSubscriptionInitialPlacement(pending.placement);
      setSubscriptionInitialPackageId(pending.packageId);
      setSubscriptionInitialDurationPresetId(pending.durationPresetId);
      setSubscriptionInitialOpenCheckout(Boolean(pending.openCheckout));
      setSubscriptionModalOpen(true);
    } else if (pending?.type === 'campaign') {
      setSelectedJobTitleForSub(pending.jobTitle || 'Paid Advertisement');
      setSubscriptionInitialCategory('ads_campaigns');
      setSubscriptionInitialFeatureId('campaign_credits');
      setSubscriptionInitialPlacement(pending.placement);
      setSubscriptionInitialPackageId(pending.packageId);
      setSubscriptionInitialDurationPresetId(pending.durationPresetId);
      setSubscriptionInitialOpenCheckout(pending.openCheckout !== false);
      setSubscriptionModalOpen(true);
    } else if (pending?.type === 'subscription_checkout') {
      const category = pending.category || 'ads_campaigns';
      setSelectedJobTitleForSub(
        pending.jobTitle || (category === 'ads_campaigns' ? 'Paid Advertisement' : 'Membership Plan')
      );
      setSubscriptionInitialCategory(category);
      setSubscriptionInitialFeatureId(
        pending.priorityTier
          ? `job_tier:${pending.priorityTier}`
          : category === 'ads_campaigns'
            ? 'campaign_credits'
            : undefined
      );
      setSubscriptionInitialPlacement(pending.placement);
      setSubscriptionInitialPackageId(pending.packageId);
      setSubscriptionInitialDurationPresetId(pending.durationPresetId);
      setSubscriptionInitialOpenCheckout(pending.openCheckout !== false);
      setSubscriptionModalOpen(true);
    } else if (pending?.type === 'post-job') {
      setUserDashboardInitialTab('post-job');
      setUserDashboardInitialJobTier(pending.priorityTier);
      setDashboardNavigationNonce((n) => n + 1);
      if (window.location.pathname.startsWith('/user/dashboard')) {
        window.history.replaceState({}, '', '/user/dashboard/emp-post');
      }
      setActiveTab('dashboard');
    } else {
      setActiveTab('dashboard');
    }

    setUsers(prev => {
      const idx = prev.findIndex(u => u.id === sanitized.id || u.email === sanitized.email);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = sanitized;
        return copy;
      }
      return [sanitized, ...prev];
    });
    if (sanitized.id) {
      loadBackendUserProfile(sanitized.id);
      void loadBackendAds();
    }
  };

  const applyAuthoritativeUserUpdate = useCallback((rawUser: any): UserAccount => {
    const authoritativeUser = sanitizeBackendUser(rawUser);
    setUsers(prev => prev.map(u => String(u.id) === String(authoritativeUser.id) ? { ...u, ...authoritativeUser } : u));
    setCurrentUser(prev => {
      if (!prev || String(prev.id) !== String(authoritativeUser.id)) {
        return prev;
      }
      return {
        ...prev,
        ...authoritativeUser,
        appliedJobs: prev.appliedJobs,
        transactions: prev.transactions
      };
    });
    return authoritativeUser;
  }, [sanitizeBackendUser]);

  // Handlers for Admin Subscription Controls (Backend-Persisted)
  const handleUpdateUserExpiry = async (
    userId: string,
    newExpiryDate: string
  ): Promise<{ success: boolean; user?: UserAccount; message?: string }> => {
    const trimmedExpiry = typeof newExpiryDate === 'string' ? newExpiryDate.trim() : '';
    const parsedMs = parseSafeExpiryTimestamp(trimmedExpiry);
    if (!trimmedExpiry || parsedMs === null) {
      const msg = 'Invalid expiry date format.';
      alert(msg);
      return { success: false, message: msg };
    }

    const targetUser = users.find(u => String(u.id) === String(userId));
    const isPastExpiry = parsedMs < Date.now();
    const payload: Record<string, any> = {
      expiryDate: trimmedExpiry,
      ...(isPastExpiry
        ? { plan: 'Free', membershipStatus: 'Expired', autoRenew: false }
        : targetUser?.membershipStatus === 'Expired'
        ? { membershipStatus: 'Active' }
        : {})
    };

    try {
      const res = await api.users.updateProfile(userId, payload);
      if (res && res.success && res.user) {
        const authoritativeUser = applyAuthoritativeUserUpdate(res.user);
        return { success: true, user: authoritativeUser };
      }
      const msg = res?.message || 'Failed to update user expiry date on backend.';
      alert(msg);
      return { success: false, message: msg };
    } catch (err: any) {
      console.error('Error updating user expiry on backend:', err);
      const msg = err?.message || 'Error updating user expiry date.';
      alert(msg);
      return { success: false, message: msg };
    }
  };

  const handleToggleUserPlan = async (
    userId: string
  ): Promise<{ success: boolean; user?: UserAccount; message?: string }> => {
    const targetUser = users.find(u => String(u.id) === String(userId));
    if (!targetUser) {
      const msg = 'Target user not found.';
      alert(msg);
      return { success: false, message: msg };
    }

    const nextPlan: 'Free' | 'Premium' = targetUser.plan === 'Premium' ? 'Free' : 'Premium';
    const payload: Record<string, any> = {
      plan: nextPlan,
      ...(nextPlan === 'Premium' && targetUser.membershipStatus !== 'Active'
        ? { membershipStatus: 'Active' }
        : {})
    };

    try {
      const res = await api.users.updateProfile(userId, payload);
      if (res && res.success && res.user) {
        const authoritativeUser = applyAuthoritativeUserUpdate(res.user);
        return { success: true, user: authoritativeUser };
      }
      const msg = res?.message || 'Failed to switch user plan on backend.';
      alert(msg);
      return { success: false, message: msg };
    } catch (err: any) {
      console.error('Error toggling user plan on backend:', err);
      const msg = err?.message || 'Error toggling user plan.';
      alert(msg);
      return { success: false, message: msg };
    }
  };

  // Admin Revokes / Ends User Membership (Preserves Paid paymentStatus history)
  const handleEndUserMembership = async (
    userId: string,
    options?: { silent?: boolean }
  ): Promise<{ success: boolean; user?: UserAccount; message?: string }> => {
    const targetUser = users.find(u => String(u.id) === String(userId));
    const currentExpiryMs = parseSafeExpiryTimestamp(targetUser?.expiryDate);
    const needsImmediatePastExpiry = currentExpiryMs === null || currentExpiryMs > Date.now();

    const payload: Record<string, any> = {
      plan: 'Free',
      membershipStatus: 'Revoked',
      autoRenew: false,
      ...(needsImmediatePastExpiry ? { expiryDate: formatPastExpiryTimestamp() } : {})
    };

    try {
      const res = await api.users.updateProfile(userId, payload);
      if (res && res.success && res.user) {
        const authoritativeUser = applyAuthoritativeUserUpdate(res.user);
        if (!options?.silent) {
          alert('User membership has been revoked and saved.');
        }
        return { success: true, user: authoritativeUser };
      }
      const msg = res?.message || 'Failed to revoke user membership on backend.';
      if (!options?.silent) {
        alert(msg);
      }
      return { success: false, message: msg };
    } catch (err: any) {
      console.error('Error revoking user membership on backend:', err);
      const msg = err?.message || 'Error revoking user membership.';
      if (!options?.silent) {
        alert(msg);
      }
      return { success: false, message: msg };
    }
  };

  // Admin Deactivates all jobs posted by a specific user
  const handleDeactivateUserJobs = async (
    userId: string,
    options?: { silent?: boolean }
  ): Promise<{ success: boolean; suspendedCount: number; message?: string }> => {
    const user = users.find(u => u.id === userId);
    const userCompanyName = user?.name?.toLowerCase();
    const userEmail = user?.email?.toLowerCase();

    const jobsToSuspend = [...jobs, ...pendingJobs].filter(j => {
      return j.submittedByUserId === userId || 
             (userCompanyName && j.company?.toLowerCase() === userCompanyName) ||
             (userEmail && j.company?.toLowerCase() === userEmail);
    });

    if (jobsToSuspend.length > 0) {
      const updated = jobsToSuspend.map(j => ({
        ...j,
        status: 'Suspended' as const,
        isSuspended: true,
        rejectionReason: 'Suspended: Unpaid / Revoked Employer Account'
      }));
      try {
        const res = await api.jobs.bulkUpdate(updated);
        await loadBackendJobs();
        if (res && res.success === false) {
          const msg = res.message || 'Failed to suspend user jobs on backend.';
          if (!options?.silent) alert(msg);
          return { success: false, suspendedCount: 0, message: msg };
        }
      } catch (err: any) {
        console.error('Error deactivating user jobs on backend:', err);
        await loadBackendJobs();
        const msg = err?.message || 'Error deactivating user jobs on backend.';
        if (!options?.silent) alert(msg);
        return { success: false, suspendedCount: 0, message: msg };
      }
    }

    if (!options?.silent) {
      alert(`All posted jobs for user "${user?.name || userId}" have been suspended/deactivated.`);
    }
    return { success: true, suspendedCount: jobsToSuspend.length };
  };

  // Admin Ends Both Membership and Deactivates Jobs
  const handleEndUserMembershipAndJobs = async (
    userId: string
  ): Promise<{ success: boolean; message?: string }> => {
    const membershipRes = await handleEndUserMembership(userId, { silent: true });
    if (!membershipRes.success) {
      const msg = membershipRes.message || 'Failed to revoke user membership.';
      alert(msg);
      return { success: false, message: msg };
    }

    const jobsRes = await handleDeactivateUserJobs(userId, { silent: true });
    if (!jobsRes.success) {
      const msg = `Membership revoked, but deactivating posted jobs failed: ${jobsRes.message || 'Unknown error'}`;
      alert(msg);
      return { success: false, message: msg };
    }

    const msg = 'Terminated membership and deactivated all associated job postings.';
    alert(msg);
    return { success: true, message: msg };
  };

  // Admin Suspends an individual Job
  const handleSuspendJob = async (jobId: string, reason?: string) => {
    const suspendReason = reason || 'Suspended by Admin (Unpaid Employer / Terms Violation)';
    try {
      await api.jobs.update(jobId, { status: 'Suspended', isSuspended: true, rejectionReason: suspendReason });
      await loadBackendJobs();
      alert(`Job has been suspended.`);
    } catch (err) {
      console.error('Error suspending job on backend:', err);
      await loadBackendJobs();
    }
  };

  // Bulk End All Unpaid / Expired / Inconsistent Revoked Memberships & Deactivate Jobs (Backend-Persisted)
  const handleBulkEndUnpaidMemberships = async () => {
    const result = await executeBulkMembershipEnforcement({
      users,
      jobs,
      pendingJobs,
      updateUserProfile: (userId, updates) => api.users.updateProfile(userId, updates),
      bulkUpdateJobs: (updatedJobs) => api.jobs.bulkUpdate(updatedJobs),
      reloadJobs: loadBackendJobs,
      applyAuthoritativeUserUpdate,
      addAuditLog: (entry) => api.audit.addLog(entry)
    });
    alert(result.message);
  };

  // Permanent Backend User Deletion (No Frontend-Only Removal)
  const handleBulkDeleteUsers = async (
    userIds: string[]
  ): Promise<{ deletedIds: string[]; failed: Array<{ userId: string; message: string }> }> => {
    const uniqueIds = Array.from(new Set((userIds || []).map(id => String(id || '').trim()).filter(Boolean)));
    const deletedIds: string[] = [];
    const failed: Array<{ userId: string; message: string }> = [];

    for (const userId of uniqueIds) {
      try {
        const res = await api.users.delete(userId);
        if (res && res.success) {
          deletedIds.push(userId);
        } else {
          failed.push({ userId, message: res?.message || 'Failed to delete user.' });
        }
      } catch (err: any) {
        failed.push({ userId, message: err?.message || 'Error deleting user.' });
      }
    }

    if (deletedIds.length > 0) {
      setUsers(prev => prev.filter(u => !deletedIds.includes(String(u.id))));
      await loadBackendAdminUsers();
    }

    return { deletedIds, failed };
  };

  // User submits job for admin verification with optional Fee Payment
  const handleSubmitJobForApproval = async (
    newJob: Job,
    feePayment?: FeePaymentData
  ): Promise<{ success: boolean; transaction?: any; job?: Job; message?: string }> => {
    let createdJob: Job | null = null;
    // UserDashboard creates a temporary client-side ID (job-user-<timestamp>).
    // That ID is not a MongoDB record and must never be used as a payment jobIdRef.
    // Only reuse IDs that are not marked as temporary; otherwise persist the job first.
    const incomingJobId = String(newJob.id || '').trim();
    const isTemporaryClientJobId = incomingJobId.startsWith('job-user-');
    if (incomingJobId && !isTemporaryClientJobId) {
      // Reuse a real persisted job ID for a safe payment retry.
      createdJob = newJob;
    } else {
      try {
        const createRes = await api.jobs.create({ ...newJob, status: 'Pending' });
        const persistedJob = createRes?.job;
        const persistedJobId = String(persistedJob?.id || '').trim();
        if (createRes?.success !== false && persistedJob && persistedJobId && !persistedJobId.startsWith('job-user-')) {
          createdJob = persistedJob;
        } else {
          return { success: false, message: createRes?.message || 'Job could not be saved. Please try again.' };
        }
        await loadBackendJobs();
      } catch (err: any) {
        console.error('Error creating pending job on backend:', err);
        await loadBackendJobs();
        return { success: false, message: err?.message || 'Error creating job posting.' };
      }
    }

    const escrowWalletTxId = String((newJob as any).walletTxId || (newJob as any).paymentTransactionId || '').trim();
    if (escrowWalletTxId && createdJob?.id) {
      if (currentUser?.id) {
        await loadBackendTransactions(currentUser.id);
      }
      await loadBackendFeeLogs();
      await loadBackendJobs();
      return { success: true, job: createdJob };
    }

    if (feePayment && currentUser && createdJob?.id) {
      try {
        const txRes = await api.transactions.submit({
          amount: feePayment.amount,
          currency: 'PKR',
          type: 'Job Posting',
          paymentMethod: feePayment.paymentMethod || 'JazzCash',
          jobIdRef: createdJob.id,
          jobTitleRef: createdJob.title || newJob.title,
          jobPricingOptions: {
            priorityTier: newJob.priorityTier,
            featured: Boolean(newJob.featured || newJob.priorityTier === 'featured' || newJob.priorityTier === 'featured_top'),
            urgent: Boolean(newJob.urgent || newJob.priorityTier === 'urgent'),
            pinnedTop: Boolean(newJob.isPinnedTop || newJob.priorityTier === 'featured_top'),
            futureJob: Boolean(newJob.isFutureJob),
            vipBundle: Boolean(newJob.priorityTier === 'vip_bundle'),
            government: Boolean(newJob.isGovtJob),
            newspaper: Boolean(newJob.isNewspaperAd)
          },
          transactionId: feePayment.transactionId,
          senderName: feePayment.senderName || currentUser.name,
          senderPhoneOrAccount: feePayment.senderPhoneOrAccount,
          depositBankOrWalletName: feePayment.depositBankOrWalletName,
          proofScreenshotUrl: feePayment.proofScreenshotUrl,
          proofNote: feePayment.proofNote,
          customFieldValues: feePayment.customFieldValues,
          userName: currentUser.name,
          userEmail: currentUser.email,
          idempotencyKey: `job-fee-${createdJob.id}`
        });

        const isWalletJobCheckout = String(feePayment.paymentMethod || '').trim() === 'Wallet Balance';
        const walletCheckoutConfirmed = !isWalletJobCheckout || (
          String(txRes?.transaction?.status || '') === 'Success' &&
          String(txRes?.transaction?.escrowStatus || '') === 'HELD'
        );
        if (txRes && txRes.success && txRes.transaction && walletCheckoutConfirmed) {
          const normalizedTx = normalizeBackendTransaction(txRes.transaction);
          const nowStr = normalizedTx.dateTime;

          const newLog: JobPostingFeeLog = {
            id: 'log-' + normalizedTx.id,
            jobTitle: createdJob.title || newJob.title,
            userId: currentUser.id,
            userName: currentUser.name,
            userEmail: currentUser.email,
            amount: Number(normalizedTx.amount) || feePayment.amount,
            currency: 'PKR',
            paymentMethod: normalizedTx.paymentMethod || feePayment.paymentMethod,
            dateTime: nowStr,
            status: normalizedTx.status === 'Success' ? 'Paid' : 'Pending'
          };

          setJobPostingFeeLogs((prev) => [newLog, ...prev.filter((l) => l.id !== newLog.id)]);
          setPaymentTransactions((prev) => [
            normalizedTx,
            ...prev.filter((t) => t.id !== normalizedTx.id)
          ]);
          await loadBackendTransactions(currentUser.id);
          await loadBackendFeeLogs();
          await loadBackendJobs();
          return { success: true, transaction: normalizedTx, job: createdJob };
        } else {
          const msg = txRes?.message || (isWalletJobCheckout
            ? 'Wallet checkout was not confirmed as reserved. Please check your wallet transaction before retrying.'
            : 'Job submitted, but payment proof submission could not be completed.');
          return { success: false, message: msg, job: createdJob };
        }
      } catch (err: any) {
        console.error('Error submitting job posting payment transaction:', err);
        return { success: false, message: err?.message || 'Error submitting job posting payment transaction.', job: createdJob };
      }
    }
    return { success: true, job: createdJob || undefined };
  };

  // User Manual Subscription Renewal (+30 Days)
  const handleRenewSubscription = () => {
    // Renewal must use the existing SubscriptionModal so users submit the configured payment method,
    // transaction reference/receipt, sender details, and any administrator-required custom proof fields.
    setSelectedJobTitleForSub('');
    setSubscriptionInitialCategory(undefined);
    setSubscriptionInitialFeatureId(undefined);
    setSubscriptionInitialPlacement(undefined);
    setSubscriptionModalOpen(true);
  };

  // Admin Approves Job
  const handleApproveJob = async (jobId: string) => {
    try {
      const res = await api.jobs.approvePending(jobId);
      if (res && res.success) {
        alert(`Job "${res.job?.title || 'Job'}" is now LIVE on the public portal!`);
      } else {
        alert(`Approval notice: ${res?.message || 'Failed to approve job. Database may be temporarily unavailable.'}`);
      }
      await loadBackendJobs();
      if (currentUser?.id) {
        await loadBackendTransactions(currentUser.id);
      }
      return res;
    } catch (err: any) {
      console.error('Error approving job on backend:', err);
      alert(`Approval error: ${err?.message || 'Database error occurred during approval.'}`);
      await loadBackendJobs();
      return { success: false, message: err?.message || 'Database error occurred during approval.' };
    }
  };

  // Admin Rejects Job with Custom Reason
  const handleRejectJob = async (jobId: string, reason: string) => {
    try {
      const rejectedJob = pendingJobs.find(j => j.id === jobId);
      const result = await api.jobs.rejectPending(jobId, reason);
      if (!result?.success) {
        await loadBackendJobs();
        return { success: false, message: result?.message || 'The job could not be rejected.' };
      }
      await loadBackendJobs();
      if (currentUser?.id) {
        await loadBackendTransactions(currentUser.id);
      }

      // Keep the existing chat-thread notice in addition to the authoritative in-app notification.
      if (rejectedJob && rejectedJob.submittedByUserId) {
        const chatMsg = {
          id: 'msg-' + Date.now(),
          userId: rejectedJob.submittedByUserId,
          userName: 'Portal Admin',
          senderRole: 'admin' as const,
          text: `Update regarding your job "${rejectedJob.title}": Rejected. Reason: ${reason}`,
          timestamp: new Date().toISOString()
        };
        api.chat.adminSendReply(chatMsg).then(res => {
          if (res?.success) {
            setChatMessages(prev => [...prev, res.message]);
            console.log('[App] Persistent chat notification successfully sent for job rejection.');
          } else {
            console.error('[App] Persistent chat notification failed for job rejection:', res?.message);
          }
        }).catch(err => console.warn('[App] Error sending persistent chat notification for job rejection:', err));
      }

      return { success: true, message: result.message || 'Job rejected successfully.' };
    } catch (err: any) {
      console.error('Error rejecting job on backend:', err);
      await loadBackendJobs();
      return { success: false, message: err?.message || 'Error rejecting job.' };
    }
  };

  const handleAddJob = async (newJob: Job) => {
    try {
      const requestedStatus = ['Approved', 'Pending', 'Suspended'].includes(String(newJob.status || ''))
        ? newJob.status
        : 'Approved';
      const res = await api.jobs.create({ ...newJob, status: requestedStatus });
      if (!res || !res.success) {
        throw new Error(res?.message || 'Server failed to publish job.');
      }
      await loadBackendJobs();
      return res;
    } catch (err) {
      console.error('Error adding job to backend:', err);
      await loadBackendJobs();
      throw err;
    }
  };

  const handleAddPendingJob = async (newJob: Job) => {
    try {
      const res = await api.jobs.create({ ...newJob, status: 'Pending' });
      if (!res || !res.success) {
        throw new Error(res?.message || 'Server failed to submit pending job.');
      }
      await loadBackendJobs();
      return res;
    } catch (err) {
      console.error('Error adding pending job to backend:', err);
      await loadBackendJobs();
      throw err;
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    try {
      await api.jobs.delete(jobId);
      await loadBackendJobs();
    } catch (err) {
      console.error('Error deleting job from backend:', err);
      await loadBackendJobs();
    }
  };

  const handleUpdateJob = async (updatedJob: Job): Promise<JobUpdateResult> => {
    try {
      const res = await executeAuthoritativeJobUpdate({
        updatedJob,
        updateJobApi: api.jobs.update,
        reloadJobs: () => loadBackendJobs()
      });
      if (res && res.success) {
        return res;
      }
      return {
        success: false,
        message: res?.message || 'Job update was not confirmed by the server.'
      };
    } catch (err: any) {
      console.error('Error updating job on backend:', err);
      return {
        success: false,
        message: err?.message || 'Error updating job on backend.'
      };
    }
  };

  const handleBulkDeleteJobs = async (jobIds: string[]) => {
    const uniqueJobIds = Array.from(new Set(
      jobIds.map((id) => String(id).trim()).filter(Boolean)
    ));
    if (uniqueJobIds.length === 0) {
      return { success: false, message: 'No valid jobs were selected for deletion.' };
    }

    try {
      const result = await api.jobs.bulkDelete(uniqueJobIds);
      await loadBackendJobs();
      return evaluateBulkJobDeleteOutcome(result, uniqueJobIds);
    } catch (err: any) {
      console.error('Error bulk deleting jobs on backend:', err);
      await loadBackendJobs();
      return { success: false, message: err?.message || 'Error deleting selected jobs.' };
    }
  };

  const handleBulkUpdateJobs = async (updatedList: Job[]) => {
    try {
      const result = await api.jobs.bulkUpdate(updatedList);
      await loadBackendJobs();
      const updatedCount = Number(result?.updatedCount || 0);
      const success = Boolean(result?.success) && updatedCount === updatedList.length;
      return {
        success,
        updatedCount,
        failureCount: Math.max(0, updatedList.length - updatedCount),
        message: success
          ? undefined
          : result?.message || `Only ${updatedCount} of ${updatedList.length} selected jobs were updated.`
      };
    } catch (err: any) {
      console.error('Error bulk updating jobs on backend:', err);
      await loadBackendJobs();
      return { success: false, updatedCount: 0, failureCount: updatedList.length, message: err?.message || 'Error updating selected jobs.' };
    }
  };

  const handleBulkApprovePendingJobs = async (jobIds: string[]) => {
    try {
      const res = await api.jobs.bulkApprove(jobIds);
      if (res && (res.success || res.successCount > 0)) {
        if (res.failureCount > 0 && Array.isArray(res.errors) && res.errors.length > 0) {
          const errDetails = res.errors.map((e: any) => `${e.id}: ${e.error}`).join('\n');
          alert(`Approved ${res.successCount} job(s), but ${res.failureCount} failed:\n${errDetails}`);
        } else {
          alert(`Successfully approved ${res.successCount || jobIds.length} job(s) to live listings!`);
        }
      } else {
        alert(`Bulk approval notice: ${res?.message || 'Failed to approve selected jobs.'}`);
      }
      await loadBackendJobs();
    } catch (err: any) {
      console.error('Error bulk approving pending jobs on backend:', err);
      alert(`Bulk approval error: ${err?.message || 'Database error occurred during bulk approval.'}`);
      await loadBackendJobs();
    }
  };

  const handleBulkRejectPendingJobs = async (jobIds: string[], reason?: string) => {
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) {
      return { success: false, message: 'A clear correction reason is required for bulk rejection.' };
    }
    try {
      const result = await api.jobs.bulkReject(jobIds, cleanReason);
      if (!result?.success) {
        await loadBackendJobs();
        return { success: false, message: result?.message || 'Bulk rejection could not be completed.' };
      }
      await loadBackendJobs();
      return result;
    } catch (err: any) {
      console.error('Error bulk rejecting pending jobs on backend:', err);
      await loadBackendJobs();
      return { success: false, message: err?.message || 'Bulk rejection could not be completed.' };
    }
  };

  const handleBulkAddJobs = async (newJobs: Job[]) => {
    try {
      await api.jobs.bulkAdd(newJobs, 'Approved');
      await loadBackendJobs();
    } catch (err) {
      console.error('Error bulk adding jobs to backend:', err);
      await loadBackendJobs();
    }
  };

  const handleBulkAddPendingJobs = async (newJobs: Job[]) => {
    try {
      await api.jobs.bulkAdd(newJobs, 'Pending');
      await loadBackendJobs();
    } catch (err) {
      console.error('Error bulk adding pending jobs to backend:', err);
      await loadBackendJobs();
    }
  };

  const handleImportBulkJobs = async (importedJobs: Job[]): Promise<BulkJobImportResult> => {
    const res = await api.jobs.importBulk(importedJobs);
    const hasStructuredResult =
      res &&
      typeof res.importedCount === 'number' &&
      typeof res.failedCount === 'number';

    if (!hasStructuredResult) {
      throw new Error(res?.message || 'Bulk job import failed.');
    }

    if (res.importedCount > 0) {
      await loadBackendJobs();
    }

    return res as BulkJobImportResult;
  };

  // Two-way User Chat Message sending (Durable Persistence)
  const handleUserSendMessage = async (text: string): Promise<boolean> => {
    if (!currentUser || !text.trim()) return false;
    
    const msgId = 'msg-' + Date.now();
    const timestamp = new Date().toISOString();
    
    try {
      const res = await api.chat.sendMessage({
        id: msgId,
        text: text.trim(),
        timestamp
      });

      if (res && res.success) {
        // If we are in user view, we only see our own messages, so we can append
        if (!showAdminView) {
          setChatMessages(prev => [...prev, res.message]);
        }
        return true;
      } else {
        alert(res?.message || 'Failed to send message.');
        return false;
      }
    } catch (err: any) {
      console.error('[App] User chat send error:', err);
      alert('Error sending message. Please try again.');
      return false;
    }
  };

  // Admin Chat Reply (Durable Persistence)
  const handleAdminSendMessage = async (userId: string, userName: string, text: string): Promise<boolean> => {
    if (!isAdminLoggedIn || !text.trim()) return false;

    const msgId = 'msg-adm-' + Date.now();
    const timestamp = new Date().toISOString();

    try {
      const res = await api.chat.adminSendReply({
        userId,
        userName,
        text: text.trim(),
        timestamp,
        id: msgId
      });

      if (res && res.success) {
        setChatMessages(prev => [...prev, res.message]);
        return true;
      } else {
        alert(res?.message || 'Failed to send admin reply.');
        return false;
      }
    } catch (err: any) {
      console.error('[App] Admin chat reply error:', err);
      alert('Error sending reply. Please try again.');
      return false;
    }
  };

  // Custom Form Fields Handlers (Serialized Mutex & Sequence-Protected Backend Persistence)
  const updateCustomFormFieldsPersisted = async (
    updater: (prev: CustomFormField[]) => CustomFormField[]
  ): Promise<boolean> => {
    return await withCustomFieldsMutex(async () => {
      try {
        // Always read latest state from customFormFieldsRef after acquiring mutex
        const currentFields = customFormFieldsRef.current;
        const nextFields = updater(currentFields);
        const currentSeq = ++customFieldsReqSeqRef.current;

        const res = await api.settings.updateCustomFormFields(nextFields);

        if (currentSeq !== customFieldsReqSeqRef.current) {
          return false;
        }

        if (res && res.success && Array.isArray(res.customFormFields)) {
          customFormFieldsRef.current = res.customFormFields;
          setCustomFormFields(res.customFormFields);
          return true;
        } else {
          const errorMsg = res?.message || 'Failed to update custom form fields on database server.';
          alert(errorMsg);
          return false;
        }
      } catch (err: any) {
        console.error('[App] Error persisting custom form fields:', err);
        alert(err?.message || 'Error communicating with server while saving custom form fields.');
        return false;
      }
    });
  };

  const handleAddCustomField = async (field: CustomFormField): Promise<boolean> => {
    return await updateCustomFormFieldsPersisted((prev) => [...prev, field]);
  };

  const handleToggleCustomField = async (fieldId: string): Promise<boolean> => {
    return await updateCustomFormFieldsPersisted((prev) =>
      prev.map((f) => (f.id === fieldId ? { ...f, active: !f.active } : f))
    );
  };

  const handleDeleteCustomField = async (fieldId: string): Promise<boolean> => {
    return await updateCustomFormFieldsPersisted((prev) => prev.filter((f) => f.id !== fieldId));
  };

  // Self-Serve Ad Campaign Submissions (Authoritative Backend Wallet Payment -> Linked Campaign Creation)
  const handleSubmitCampaign = async (
    newAd: Advertisement,
    _clientCost: number
  ): Promise<{
    success: boolean;
    advertisement?: Advertisement;
    transaction?: PaymentTransaction;
    chargedAmount?: number;
    message?: string;
    compensated?: boolean;
  }> => {
    if (!currentUser) {
      return { success: false, message: 'Authentication required.' };
    }

    const adAny = newAd as any;
    const resolvedTargetPages =
      Array.isArray(newAd.targetPages) && newAd.targetPages.length > 0
        ? newAd.targetPages
        : ['all'];
    const smsRecipientsCount =
      newAd.type === 'sms' || newAd.placement === 'sms-broadcast'
        ? Number(newAd.smsRecipientsCount || 0)
        : 0;

    const adPricingOptions = adAny.adPricingOptions || {
      placement: newAd.placement,
      type: newAd.type,
      durationUnit: newAd.durationUnit || 'days',
      durationValue: newAd.durationValue || 1,
      durationPresetId: adAny.durationPresetId || adAny.selectedDurationId,
      selectedDurationId: adAny.selectedDurationId || adAny.durationPresetId,
      targetPages: resolvedTargetPages,
      smsRecipientsCount
    };

    const stableIdempotencyKey =
      typeof adAny.idempotencyKey === 'string' && adAny.idempotencyKey.trim()
        ? adAny.idempotencyKey.trim()
        : `ad-pay-${currentUser.id}-${newAd.id || Date.now()}`;

    try {
      if (adAny.useSubscriptionCredit === true) {
        const {
          paymentStatus: _ignoredCreditPaymentStatus,
          campaignCostPkr: _ignoredCreditClientCost,
          useSubscriptionCredit: _ignoredCreditFlag,
          ...safeCreditAdDraft
        } = adAny;
        const creditPayload = {
          ...safeCreditAdDraft,
          submittedByUserId: currentUser.id,
          submittedByUserName: currentUser.name,
          submittedByUserEmail: currentUser.email,
          adPricingOptions,
          idempotencyKey: stableIdempotencyKey
        };
        const creditRes = await api.ads.create(creditPayload);
        if (creditRes && creditRes.success && creditRes.advertisement) {
          const createdAd = { ...normalizeBackendAd(creditRes.advertisement), isOwnedByCurrentUser: true } as Advertisement;
          setAdvertisements((prev) => [createdAd, ...prev.filter((a) => a.id !== createdAd.id)]);
          await loadBackendUserProfile(currentUser.id);
          const confirmMsg = {
            id: 'msg-' + Date.now(),
            userId: currentUser.id,
            userName: 'Portal Admin',
            senderRole: 'admin' as const,
            text: `Your campaign "${createdAd.title}" has been submitted for admin approval using one matching subscription campaign credit. No wallet deduction was made.`,
            timestamp: new Date().toISOString()
          };
          api.chat.adminSendReply(confirmMsg).then(res => {
            if (res?.success) setChatMessages(prev => [...prev, res.message]);
            else console.error('[App] Persistent chat notification failed for subscription-credit campaign:', res?.message);
          }).catch(err => console.warn('[App] Subscription-credit campaign notification failed:', err));
          return { success: true, advertisement: createdAd, chargedAmount: 0 };
        }
        const creditError = creditRes?.message || 'No matching subscription campaign credit is available.';
        alert(creditError);
        return { success: false, message: creditError, compensated: Boolean((creditRes as any)?.compensated) };
      }

      // A previously approved Your Ad Here purchase already has its exact amount in escrow.
      // Reuse that Purchase ID; never charge the wallet a second time.
      let verifiedTx: any;
      let normalizedTx: PaymentTransaction | null = null;
      let authoritativeCost = 0;
      if (adAny.paymentTransactionId || adAny.walletTxId) {
        const purchaseId = String(adAny.paymentTransactionId || adAny.walletTxId);
        verifiedTx = {
          id: purchaseId,
          transactionId: String(adAny.transactionRef || purchaseId),
          amount: Number(adAny.campaignCostPkr || 0),
          escrowAmount: Number(adAny.campaignCostPkr || 0),
          escrowStatus: 'HELD',
          status: 'Success',
          type: 'Wallet Deposit',
          paymentMethod: 'Manual Payment'
        };
        authoritativeCost = Number(verifiedTx.escrowAmount || 0);
      } else {
        // 1. Standard wallet-funded campaign purchase (existing behavior).
        const txRes = await api.transactions.submit({
          currency: 'PKR',
          type: 'Advertisement',
          paymentMethod: 'Wallet Balance',
          adIdRef: newAd.id,
          adTitleRef: newAd.title,
          jobTitleRef: newAd.title,
          adPricingOptions,
          senderName: currentUser.name,
          userName: currentUser.name,
          userEmail: currentUser.email,
          idempotencyKey: stableIdempotencyKey
        });

        if (!txRes || !txRes.success || !txRes.transaction || txRes.transaction.status !== 'Success') {
          const errMsg =
            txRes?.message || 'Campaign wallet payment could not be completed. Please verify your wallet balance.';
          await Promise.all([
            loadBackendTransactions(currentUser.id),
            loadBackendUserProfile(currentUser.id)
          ]);
          alert(errMsg);
          return { success: false, message: errMsg };
        }
        verifiedTx = txRes.transaction;
        normalizedTx = normalizeBackendTransaction(verifiedTx);
        authoritativeCost = Number(verifiedTx.amount ?? 0);
        setPaymentTransactions((prev) => [
          normalizedTx!,
          ...prev.filter((t) => t.id !== normalizedTx!.id)
        ]);
      }

      // 2. Only after verified wallet payment transaction success, create Advertisement linked to the transaction
      const {
        paymentStatus: _ignoredClientPaymentStatus,
        campaignCostPkr: _ignoredClientCost,
        ...safeAdDraft
      } = adAny;

      const payload = {
        ...safeAdDraft,
        submittedByUserId: currentUser.id,
        submittedByUserName: currentUser.name,
        submittedByUserEmail: currentUser.email,
        walletTxId: verifiedTx.id,
        paymentTransactionId: verifiedTx.id,
        transactionId: verifiedTx.transactionId || verifiedTx.id,
        adPricingOptions,
        idempotencyKey: stableIdempotencyKey
      };

      const res = await api.ads.create(payload);
      if (res && res.success && res.advertisement) {
        const createdAd = { ...normalizeBackendAd(res.advertisement), isOwnedByCurrentUser: true } as Advertisement;
        setAdvertisements((prev) => [
          createdAd,
          ...prev.filter((a) => a.id !== createdAd.id)
        ]);

        await Promise.all([
          loadBackendTransactions(currentUser.id),
          loadBackendUserProfile(currentUser.id)
        ]);

        const finalCost =
          typeof createdAd.campaignCostPkr === 'number'
            ? createdAd.campaignCostPkr
            : authoritativeCost;

        // System Chat Notification for Ad Submission (Persistent)
        const confirmMsg = {
          id: 'msg-' + Date.now(),
          userId: currentUser.id,
          userName: 'Portal Admin',
          senderRole: 'admin' as const,
          text: `Your campaign "${createdAd.title}" has been submitted for admin approval. PKR ${finalCost.toLocaleString()} has been moved from your available wallet into escrow and will remain held until the admin approves or rejects the campaign (Ref: ${verifiedTx.transactionId || verifiedTx.id}).`,
          timestamp: new Date().toISOString()
        };
        api.chat.adminSendReply(confirmMsg).then(res => {
          if (res?.success) {
            setChatMessages(prev => [...prev, res.message]);
          } else {
            console.error('[App] Persistent chat notification failed for ad submission:', res?.message);
          }
        }).catch(err => console.warn('[App] Error sending persistent chat notification for ad submission:', err));

        return {
          success: true,
          advertisement: createdAd,
          ...(normalizedTx ? { transaction: normalizedTx } : {}),
          chargedAmount: finalCost
        };
      } else {
        await Promise.all([
          loadBackendTransactions(currentUser.id),
          loadBackendUserProfile(currentUser.id)
        ]);
        const errMsg = res?.message || 'Failed to submit advertisement campaign.';
        alert(errMsg);
        // Preserve the backend's verified compensation result so the campaign
        // form can rotate its draft/idempotency key after a confirmed wallet refund.
        return {
          success: false,
          message: errMsg,
          ...(res?.transaction ? { transaction: res.transaction } : {}),
          ...(typeof res?.compensated === 'boolean' ? { compensated: res.compensated } : {}),
          ...(typeof res?.alreadyCompensated === 'boolean' ? { alreadyCompensated: res.alreadyCompensated } : {}),
          ...(typeof res?.compensationPending === 'boolean' ? { compensationPending: res.compensationPending } : {}),
          ...(typeof res?.persistencePending === 'boolean' ? { persistencePending: res.persistencePending } : {}),
          ...(res?.transactionId ? { transactionId: res.transactionId } : {})
        };
      }
    } catch (err: any) {
      console.error('Error submitting advertisement campaign:', err);
      await Promise.all([
        loadBackendTransactions(currentUser.id),
        loadBackendUserProfile(currentUser.id)
      ]).catch(() => {});
      const errMsg = err?.message || 'Error submitting advertisement campaign.';
      alert(errMsg);
      return { success: false, message: errMsg };
    }
  };

  // Deposit funds into user wallet with payment proof submission
  const handleDepositFunds = async (depositData: {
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
  }): Promise<{ success: boolean; transaction?: any; message?: string }> => {
    if (!currentUser) {
      return { success: false, message: 'Authentication required. Please log in.' };
    }

    const {
      amount,
      paymentMethod,
      transactionId,
      proofScreenshotUrl,
      senderName,
      senderPhoneOrAccount,
      depositBankOrWalletName,
      proofNote,
      requestedPlanId,
      jobPricingOptions,
      jobDraftSnapshot
    } = depositData;

    try {
      const txRes = await api.transactions.submit({
        amount,
        currency: 'PKR',
        type: 'Wallet Deposit',
        paymentMethod,
        transactionId: transactionId || undefined,
        senderName: senderName || currentUser.name,
        senderPhoneOrAccount: senderPhoneOrAccount || undefined,
        depositBankOrWalletName: depositBankOrWalletName || undefined,
        proofScreenshotUrl: proofScreenshotUrl || undefined,
        proofNote: proofNote || undefined,
        ...(requestedPlanId ? { requestedPlanId } : {}),
        ...(jobPricingOptions && jobDraftSnapshot ? { jobPricingOptions, jobDraftSnapshot } : {}),
        userId: currentUser.id,
        userName: currentUser.name,
        userEmail: currentUser.email,
        idempotencyKey: `dep-${currentUser.id}-${transactionId || Date.now()}`
      });

      if (txRes && txRes.success && txRes.transaction) {
        const normalizedTx = normalizeBackendTransaction(txRes.transaction);
        setPaymentTransactions((prev) => [
          normalizedTx,
          ...prev.filter((t) => String(t.id) !== String(normalizedTx.id))
        ]);
        setCurrentUser((prev) => {
          if (!prev || String(prev.id) !== String(currentUser.id)) return prev;
          const prevTxs = Array.isArray(prev.transactions) ? prev.transactions : [];
          return {
            ...prev,
            transactions: [
              normalizedTx,
              ...prevTxs.filter((t) => String(t.id) !== String(normalizedTx.id))
            ]
          };
        });
        void Promise.allSettled([
          loadBackendTransactions(currentUser.id),
          loadAppNotifications()
        ]);

        return {
          success: true,
          transaction: normalizedTx,
          message:
            txRes.message ||
            `Deposit request of PKR ${amount.toLocaleString()} via ${paymentMethod} submitted! Administrator verification is pending.`
        };
      } else {
        return {
          success: false,
          message: txRes?.message || 'Failed to submit wallet deposit request.'
        };
      }
    } catch (err: any) {
      console.error('Error submitting wallet deposit:', err);
      return {
        success: false,
        message: err?.message || 'Error submitting wallet deposit.'
      };
    }
  };

  // Admin Approves Ad Campaign: backend captures held wallet escrow before activation.
  const handleApproveAd = async (adId: string) => {
    const adToApprove = advertisements.find((a) => a.id === adId);
    if (!adToApprove) return;

    try {
      const res = await api.ads.review(adId, 'approve');
      if (res && res.success && res.advertisement) {
        const normalized = normalizeBackendAd(res.advertisement);
        setAdvertisements((prev) => prev.map((a) => (a.id === adId ? normalized : a)));
        if (res.transaction) {
          const normalizedTransaction = normalizeBackendTransaction(res.transaction);
          setPaymentTransactions((prev) => [normalizedTransaction, ...prev.filter((tx) => String(tx.id) !== String(normalizedTransaction.id))]);
        }
        await loadBackendAdminUsers();

        if (adToApprove.submittedByUserId) {
          const msg = {
            id: 'msg-' + Date.now(),
            userId: adToApprove.submittedByUserId,
            userName: 'Portal Admin',
            senderRole: 'admin' as const,
            text: `🎉 Good news! Your campaign "${adToApprove.title}" has been approved. Its held wallet amount has been captured as the campaign payment, and the campaign is now live.`,
            timestamp: new Date().toISOString()
          };
          api.chat.adminSendReply(msg).then(res => {
            if (res?.success) setChatMessages(prev => [...prev, res.message]);
            else console.error('[App] Persistent chat notification failed for ad approval:', res?.message);
          }).catch(err => console.warn('[App] Error sending persistent chat notification for ad approval:', err));
        }
        alert(res.message || `Campaign "${adToApprove.title}" approved and escrow captured.`);
      } else {
        alert(res?.message || 'Failed to approve advertisement campaign.');
      }
    } catch (err: any) {
      console.error('Error approving advertisement on backend:', err);
      alert(err?.message || 'Error approving advertisement campaign.');
    }
  };

  // Admin rejects a campaign through the backend's idempotent escrow refund action.
  const handleRejectAd = async (adId: string, reason: string = 'Violates advertising policy') => {
    const adToReject = advertisements.find((a) => a.id === adId);
    if (!adToReject) return;

    try {
      const res = await api.ads.review(adId, 'refund', reason);
      if (res && res.success && res.advertisement) {
        const normalized = normalizeBackendAd(res.advertisement);
        setAdvertisements((prev) => prev.map((a) => (a.id === adId ? normalized : a)));
        if (res.transaction) {
          const normalizedTransaction = normalizeBackendTransaction(res.transaction);
          setPaymentTransactions((prev) => [normalizedTransaction, ...prev.filter((tx) => String(tx.id) !== String(normalizedTransaction.id))]);
        }
        await loadBackendAdminUsers();

        if (adToReject.submittedByUserId) {
          const refundText = res.refundReferenceId
            ? ` PKR ${Number(adToReject.campaignCostPkr || 0).toLocaleString()} has been returned to your available wallet balance (Ref: ${res.refundReferenceId}).`
            : '';
          const msg = {
            id: 'msg-' + Date.now(),
            userId: adToReject.submittedByUserId,
            userName: 'Portal Admin',
            senderRole: 'admin' as const,
            text: `⚠️ Campaign Update: Your campaign "${adToReject.title}" was not approved. Reason: ${reason}.${refundText}`,
            timestamp: new Date().toISOString()
          };
          api.chat.adminSendReply(msg).then(res => {
            if (res?.success) setChatMessages(prev => [...prev, res.message]);
            else console.error('[App] Persistent chat notification failed for ad rejection:', res?.message);
          }).catch(err => console.warn('[App] Error sending persistent chat notification for ad rejection:', err));
        }
        alert(res.message || `Campaign "${adToReject.title}" rejected.`);
      } else {
        alert(res?.message || 'Failed to reject and refund advertisement campaign.');
      }
    } catch (err: any) {
      console.error('Error rejecting advertisement on backend:', err);
      alert(err?.message || 'Error rejecting advertisement campaign.');
    }
  };

  const userJobs = useMemo(() => {
    if (!currentUser || !currentUser.id) return [];
    const currentUserId = String(currentUser.id);
    const isOwnedByCurrentUser = (job: Job) =>
      String(job.submittedByUserId || (job as any).postedByUserId || '') === currentUserId;
    const ownedLiveJobs = jobs.filter(isOwnedByCurrentUser);
    const ownedPendingJobs = pendingJobs.filter(isOwnedByCurrentUser);
    return deduplicateJobsById([...ownedLiveJobs, ...ownedPendingJobs]);
  }, [jobs, pendingJobs, currentUser]);

  const handleLoadEmployerJobApplications = useCallback(
    async (jobId: string): Promise<{ success: boolean; applications: JobApplication[]; message?: string }> => {
      if (!currentUser || !currentUser.id) {
        return { success: false, applications: [], message: 'Authentication required.' };
      }
      const currentUserId = String(currentUser.id);
      const ownedJob = userJobs.find(
        (j) =>
          String(j.id) === String(jobId) &&
          String(j.submittedByUserId || (j as any).postedByUserId || '') === currentUserId
      );
      if (!ownedJob) {
        return {
          success: false,
          applications: [],
          message: 'Access denied: You can only view applications for jobs you own.'
        };
      }

      try {
        const res = await api.applications.getAll(String(jobId));
        if (res && res.success && Array.isArray(res.applications)) {
          return { success: true, applications: res.applications };
        }
        return {
          success: false,
          applications: [],
          message: res?.message || 'Failed to load applications for this job.'
        };
      } catch (err: any) {
        return {
          success: false,
          applications: [],
          message: err?.message || 'Error loading applications for this job.'
        };
      }
    },
    [currentUser, userJobs]
  );

  const handleUpdateEmployerApplicationStatus = useCallback(
    async (
      applicationId: string,
      newStatus: string,
      jobId?: string
    ): Promise<{ success: boolean; application?: JobApplication; message?: string }> => {
      if (!currentUser || !currentUser.id) {
        return { success: false, message: 'Authentication required.' };
      }
      if (jobId) {
        const currentUserId = String(currentUser.id);
        const ownedJob = userJobs.find(
          (j) =>
            String(j.id) === String(jobId) &&
            String(j.submittedByUserId || (j as any).postedByUserId || '') === currentUserId
        );
        if (!ownedJob) {
          return {
            success: false,
            message: 'Access denied: You can only update applications for jobs you own.'
          };
        }
      }

      try {
        const res = await api.applications.updateStatus(String(applicationId), newStatus);
        if (res && res.success) {
          const confirmedStatus = (res.application?.status || newStatus) as JobApplication['status'];
          setAllApplications((prev) =>
            prev.map((app) =>
              String(app.id) === String(applicationId)
                ? { ...app, ...(res.application || {}), status: confirmedStatus }
                : app
            )
          );
          setCurrentUser((prev) => {
            if (!prev || !Array.isArray(prev.appliedJobs)) return prev;
            const hasApp = prev.appliedJobs.some((a) => String(a.id) === String(applicationId));
            if (!hasApp) return prev;
            return {
              ...prev,
              appliedJobs: prev.appliedJobs.map((app) =>
                String(app.id) === String(applicationId)
                  ? { ...app, ...(res.application || {}), status: confirmedStatus }
                  : app
              )
            };
          });
          return {
            success: true,
            application: res.application,
            message: res.message || `Application status updated to ${confirmedStatus}.`
          };
        }
        return {
          success: false,
          message: res?.message || 'Failed to update application status.'
        };
      } catch (err: any) {
        return {
          success: false,
          message: err?.message || 'Error updating application status.'
        };
      }
    },
    [currentUser, userJobs]
  );

  const bottomShowcaseConfig = useMemo(
    () => normalizeLandingBottomShowcase(landingConfig?.bottomShowcase),
    [landingConfig?.bottomShowcase]
  );

  const activatedCommercialItems = useMemo(
    () =>
      buildActivatedCommercialCatalog({
        subscriptionPackages,
        subscriptionFeatureCatalog,
        campaignConfig,
        pricingConfig,
        jobPostingPricing
      }),
    [subscriptionPackages, subscriptionFeatureCatalog, campaignConfig, pricingConfig, jobPostingPricing]
  );

  const bottomShowcaseItems = useMemo(() => {
    if (!bottomShowcaseConfig.enabled || bottomShowcaseConfig.enabledItemIds.length === 0) {
      return [];
    }
    const allowedSet = new Set(bottomShowcaseConfig.enabledItemIds);
    return activatedCommercialItems.filter((item) => allowedSet.has(item.key));
  }, [bottomShowcaseConfig, activatedCommercialItems]);

  const footerSubscribeCtaLabel = useMemo(() => {
    const alertOrPlanPrices = activatedCommercialItems
      .filter((item) => (item.kind === 'package' || item.kind === 'feature') && Number.isFinite(item.pricePkr) && item.pricePkr > 0)
      .map((item) => Number(item.pricePkr));
    if (alertOrPlanPrices.length > 0) {
      const minPrice = Math.min(...alertOrPlanPrices);
      return `Subscribe & Plans (From PKR ${minPrice.toLocaleString()})`;
    }
    return 'Explore Plans & Subscribe';
  }, [activatedCommercialItems]);

  const handleBuyBottomShowcaseItem = useCallback(
    (item: ActivatedCommercialItem) => {
      if (item.kind === 'job_tier' && item.priorityTier) {
        handlePostJobClick(item.priorityTier);
        return;
      }
      if (item.kind === 'placement' && item.placementId) {
        setSelectedJobTitleForSub(`${item.title} Ad Campaign`);
        setSubscriptionInitialCategory('ads_campaigns');
        setSubscriptionInitialFeatureId('campaign_credits');
        setSubscriptionInitialPlacement(item.placementId);
        setSubscriptionInitialPackageId(undefined);
        setSubscriptionInitialOpenCheckout(false);
        setSubscriptionModalOpen(true);
        return;
      }
      setSelectedJobTitleForSub(item.title);
      setSubscriptionInitialCategory(item.categoryId);
      setSubscriptionInitialFeatureId(item.featureId);
      setSubscriptionInitialPlacement(undefined);
      setSubscriptionInitialPackageId(item.packageId);
      setSubscriptionInitialOpenCheckout(true);
      setSubscriptionModalOpen(true);
    },
    [handlePostJobClick]
  );

  const miniBarOption = campaignConfig.placementOptions.find((o) => o.id === 'top-header-mini-bar');
  const miniBarLocations: MiniBarDisplayLocation[] = miniBarOption?.miniBarLocations?.length
    ? miniBarOption.miniBarLocations
    : ['top-header'];
  const miniBarEnabled = miniBarOption?.isEnabled === true;
  const miniBarYourAdHereRule = campaignConfig.adOpportunityDisplay?.adPlacements?.['top-header-mini-bar'];
  const miniBarShowYourAdHere = miniBarEnabled && miniBarYourAdHereRule?.enabled !== false && (
    miniBarYourAdHereRule?.displayMode !== 'manual' ||
    miniBarYourAdHereRule?.showOnCategory === true ||
    miniBarYourAdHereRule?.showOnPlacement === true ||
    miniBarYourAdHereRule?.showOnEachCard === true
  );
  const handleMiniBarYourAdHereClick = () => {
    void handleAdClick({
      id: 'demo-your-ad-here-mini-bar',
      title: 'Your Ad Here Mini Commercial Bar',
      type: 'banner',
      targetPages: ['all'],
      placement: 'top-header-mini-bar',
      status: 'active',
      approvalStatus: 'Approved',
      submittedByUserId: 'system-demo',
      submittedByUserName: 'Platform Promotion',
      headline: 'Your Ad Here',
      bodyText: 'Reserve the compact Mini Bar ticker slot across selected portal pages.',
      badgeText: 'Mini Bar',
      ctaText: 'Book Mini Bar',
      ctaUrl: '',
      theme: 'emerald',
      dismissable: false,
      impressions: 0,
      clicks: 0,
      createdAt: new Date().toISOString(),
      durationUnit: 'days',
      durationValue: 1
    });
  };
  const miniBarSyncLocations: string[] = miniBarOption?.miniBarYourAdHereSyncLocations?.length
    ? miniBarOption.miniBarYourAdHereSyncLocations
    : ['top-header', 'promo-discount-banner', 'dynamic-announcement-card', 'feed-inline'];
  const miniBarSyncEnabled = miniBarEnabled && miniBarOption?.miniBarSyncWithYourAdHere === true;
  const miniBarSyncSide: 'left' | 'right' = miniBarOption?.miniBarYourAdHerePosition === 'left' ? 'left' : 'right';

  const isPlacementCategoryCtaEligible = (placementKey: string) => {
    const rule = campaignConfig.adOpportunityDisplay?.adPlacements?.[placementKey];
    if (!rule) return true;
    if (rule.enabled === false) return false;
    return (
      rule.displayMode === 'whole_category' ||
      rule.displayMode === 'placement_level' ||
      (rule.displayMode === 'manual' && (rule.showOnCategory === true || rule.showOnPlacement === true))
    );
  };

  const renderInlineMiniBar = (keySuffix: string) => isPricingReady && !isAdsLoading && miniBarEnabled ? (
    <MiniBarTicker
      key={`mini-bar-inline-${keySuffix}`}
      ads={advertisements}
      currentPage={activeTab}
      onAdClick={handlePaidAdCta}
      enabled={miniBarEnabled}
      showYourAdHere={false}
      inlineSideBySide={true}
      onYourAdHereClick={handleMiniBarYourAdHereClick}
      yourAdHerePosition={miniBarSyncSide}
      yourAdHereLabel={miniBarOption?.miniBarYourAdHereText}
      theme={miniBarOption?.miniBarTheme || 'emerald'}
      showFallbackTicker={miniBarOption?.miniBarShowFallbackTicker !== false}
      rotationSettings={miniBarOption?.rotationSettings}
      scrollDirection={miniBarOption?.miniBarScrollDirection}
      scrollDurationSeconds={miniBarOption?.miniBarScrollDurationSeconds}
      desktopFontSize={miniBarOption?.miniBarDesktopFontSize}
      mobileFontSize={miniBarOption?.miniBarMobileFontSize}
      showSponsoredLabel={miniBarOption?.miniBarShowSponsoredLabel !== false}
      heightPx={miniBarOption?.miniBarHeightPx ?? 28}
      textLimits={campaignConfig.textLimits}
    />
  ) : null;

  // Do not render seeded landing/ad defaults before the authoritative admin pricing config is resolved.
  const topSectionEnabled = isPricingReady && landingConfig.sections.find((section) => section.id === 'top-sponsor-ads')?.isEnabled !== false;
  const topHeaderCfg = campaignConfig.placementOptions.find((o) => o.id === 'top-header');
  const topHeaderOpportunityEnabled =
    topSectionEnabled &&
    !isAdsLoading &&
    topHeaderCfg?.isEnabled === true &&
    campaignConfig.adOpportunityDisplay?.adPlacements?.['top-header']?.enabled !== false;
  const topHeaderCategoryEligible =
    topHeaderOpportunityEnabled &&
    isPlacementCategoryCtaEligible('top-header');
  const isTopHeaderInlineSynced =
    miniBarSyncEnabled &&
    miniBarSyncLocations.includes('top-header') &&
    topHeaderCategoryEligible;

  const miniBarShowsTopHeaderYourAdHere =
    miniBarEnabled && miniBarLocations.includes('top-header') && miniBarShowYourAdHere && !isTopHeaderInlineSynced;

  const renderMiniBarAt = (location: MiniBarDisplayLocation) => {
    // Wait for admin placement settings and the first ad inventory response; this prevents default/fallback content flashing on initial load.
    if (!isPricingReady || isAdsLoading || !miniBarEnabled || !miniBarLocations.includes(location)) return null;
    if (isTopHeaderInlineSynced && (location === 'top-header' || location === 'below-top-header')) return null;
    return (
      <MiniBarTicker
        key={`mini-bar-${location}`}
        ads={advertisements}
        currentPage={activeTab}
        onAdClick={handlePaidAdCta}
        enabled={miniBarEnabled}
        showYourAdHere={miniBarShowYourAdHere}
        onYourAdHereClick={handleMiniBarYourAdHereClick}
        yourAdHerePosition={miniBarOption?.miniBarYourAdHerePosition || 'right'}
        yourAdHereLabel={miniBarOption?.miniBarYourAdHereText}
        theme={miniBarOption?.miniBarTheme || 'emerald'}
        showFallbackTicker={miniBarOption?.miniBarShowFallbackTicker !== false}
        rotationSettings={miniBarOption?.rotationSettings}
        scrollDirection={miniBarOption?.miniBarScrollDirection}
        scrollDurationSeconds={miniBarOption?.miniBarScrollDurationSeconds}
        desktopFontSize={miniBarOption?.miniBarDesktopFontSize}
        mobileFontSize={miniBarOption?.miniBarMobileFontSize}
        showSponsoredLabel={miniBarOption?.miniBarShowSponsoredLabel !== false}
        heightPx={miniBarOption?.miniBarHeightPx ?? 28}
        textLimits={campaignConfig.textLimits}
      />
    );
  };

  const belowNavbarRule = campaignConfig.adOpportunityDisplay?.adPlacements?.['below-navbar'];
  const belowNavbarCtaEnabled = Boolean(
    belowNavbarRule?.enabled === true &&
    (
      belowNavbarRule.displayMode === 'whole_category' ||
      belowNavbarRule.displayMode === 'placement_level' ||
      belowNavbarRule.displayMode === 'each_card' ||
      (belowNavbarRule.displayMode === 'manual' && (belowNavbarRule.showOnCategory || belowNavbarRule.showOnPlacement || belowNavbarRule.showOnEachCard))
    )
  );
  const belowNavbarHasMiniBar = miniBarEnabled && miniBarLocations.includes('below-navbar');
  const isBelowNavbarInlineSynced =
    miniBarSyncEnabled &&
    miniBarSyncLocations.includes('below-navbar') &&
    belowNavbarCtaEnabled;

  const handleBelowNavbarYourAdHereClick = () => {
    const targetPlacement = miniBarEnabled ? 'top-header-mini-bar' : 'top-header';
    void handleAdClick({
      id: 'demo-your-ad-here-below-navbar',
      title: 'Your Ad Here — Sticky Header Bar',
      type: 'banner',
      targetPages: ['all'],
      placement: targetPlacement,
      status: 'active',
      approvalStatus: 'Approved',
      submittedByUserId: 'system-demo',
      submittedByUserName: 'Platform Promotion',
      headline: 'Your Ad Here',
      bodyText: 'Feature your campaign right beneath the sticky navigation bar.',
      badgeText: 'Header Slot',
      ctaText: 'Book Slot',
      ctaUrl: '',
      theme: 'amber',
      dismissable: false,
      impressions: 0,
      clicks: 0,
      createdAt: new Date().toISOString(),
      durationUnit: 'days',
      durationValue: 1
    });
  };

  const belowNavbarCtaButton = belowNavbarCtaEnabled ? (
    <button
      type="button"
      onClick={handleBelowNavbarYourAdHereClick}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/65 bg-amber-400/15 px-2.5 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.16)] transition-all hover:border-amber-300 hover:bg-amber-400/25 whitespace-nowrap cursor-pointer ${
        isBelowNavbarInlineSynced ? '' : (miniBarSyncSide === 'left' ? 'mr-auto' : 'ml-auto')
      }`}
      aria-label="Advertise directly below the sticky navigation bar"
    >
      <Crown className="h-2.5 w-2.5 text-amber-300 shrink-0" />
      <span>{miniBarOption?.miniBarYourAdHereText?.trim() || 'Your Ad Here'}</span>
      <ArrowRight className="h-2.5 w-2.5 shrink-0" />
    </button>
  ) : null;

  const renderedBelowNavbarInlineMiniBar = isBelowNavbarInlineSynced ? renderInlineMiniBar('below-navbar') : null;
  const renderedBelowNavbarMiniBar = !isBelowNavbarInlineSynced && belowNavbarHasMiniBar ? renderMiniBarAt('below-navbar') : null;
  const shouldRenderBelowNavbarCtaRow =
    !isBelowNavbarInlineSynced &&
    belowNavbarCtaEnabled &&
    (!renderedBelowNavbarMiniBar || !miniBarShowYourAdHere);

  const belowNavbarSlot = (isBelowNavbarInlineSynced || renderedBelowNavbarMiniBar || shouldRenderBelowNavbarCtaRow) ? (
    <div className="w-full m-0 p-0 border-t border-slate-800/80 bg-slate-950/95">
      {isBelowNavbarInlineSynced ? (
        <div className="max-w-7xl mx-auto w-full px-2 sm:px-6 flex items-center justify-between gap-2 py-0 text-white">
          {miniBarSyncSide === 'left' ? (
            <>
              {belowNavbarCtaButton}
              {renderedBelowNavbarInlineMiniBar}
            </>
          ) : (
            <>
              {renderedBelowNavbarInlineMiniBar}
              {belowNavbarCtaButton}
            </>
          )}
        </div>
      ) : (
        <>
          {renderedBelowNavbarMiniBar}
          {shouldRenderBelowNavbarCtaRow && (
            <div className="max-w-7xl mx-auto w-full px-3 sm:px-6 flex items-center justify-between py-0.5 text-white">
              {belowNavbarCtaButton}
            </div>
          )}
        </>
      )}
    </div>
  ) : null;

  const earlyAccessPosition = (earlyAccessConfig?.displayPosition || earlyAccessConfig?.displayLocation || 'above_filters') as 'above_filters' | 'below_filters' | 'below_hero' | 'above_promo' | 'above_announcements';
  const earlyAccessHostSectionId =
    earlyAccessPosition === 'below_hero' ? 'hero'
      : earlyAccessPosition === 'above_promo' ? 'promo-banners'
        : earlyAccessPosition === 'above_announcements' ? 'custom-announcements'
          : 'jobs-feed';
  const hasEarlyAccessHostSectionEnabled = (landingConfig.sections || []).some((sec) => sec.isEnabled && sec.id === earlyAccessHostSectionId);
  const earlyAccessRefreshKey = `${currentUser?.id || 'guest'}-${isSubscribed ? 'sub' : 'free'}-${(currentUser?.subscriptionFeatureIds || []).join(',')}-${earlyAccessConfig?.updatedAt || ''}`;

  const resolveEarlyAccessFullJob = async (jobId: string, previewJob?: any): Promise<Job | null> => {
    const existing =
      jobs.find((j) => String(j.id) === String(jobId)) ||
      priorityJobs.find((j) => String(j.id) === String(jobId));
    if (existing) {
      return {
        ...existing,
        isEarlyAccess: true,
        earlyAccessEndsAt: existing.earlyAccessEndsAt ?? previewJob?.earlyAccessEndsAt ?? null
      };
    }
    try {
      const res = await api.jobs.getById(jobId);
      if (res?.success && res?.job) {
        return {
          ...res.job,
          isEarlyAccess: true,
          earlyAccessEndsAt: res.job.earlyAccessEndsAt ?? previewJob?.earlyAccessEndsAt ?? null
        };
      }
    } catch {}
    if (!previewJob) return null;
    return {
      id: String(previewJob.id || jobId),
      title: String(previewJob.title || 'Early Access Opportunity'),
      company: String(previewJob.company || previewJob.sourceLabel || ''),
      jobType: (previewJob.jobType || 'On-site') as Job['jobType'],
      region: 'Pakistan',
      province: previewJob.province,
      city: previewJob.city,
      salary: String(previewJob.salary || ''),
      currency: 'PKR',
      experienceLevel: (previewJob.experienceLevel || '') as Job['experienceLevel'],
      department: String(previewJob.department || ''),
      tags: [],
      description: 'Early Access opportunity unlocked ahead of public release.',
      requirements: [],
      benefits: [],
      postedAt: new Date().toISOString().split('T')[0],
      applicationsCount: 0,
      deadlineDate: previewJob.deadlineDate,
      totalVacancies: previewJob.totalVacancies !== undefined && !String(previewJob.totalVacancies).startsWith('🔒') ? Number(previewJob.totalVacancies) : undefined,
      jobCategory: previewJob.jobCategory,
      isEarlyAccess: true,
      earlyAccessEndsAt: previewJob.earlyAccessEndsAt ?? null
    };
  };

  const renderEarlyAccessAt = (
    targetPosition: 'above_filters' | 'below_filters' | 'below_hero' | 'above_promo' | 'above_announcements',
    isRootContainer = false
  ) => (
    <PremiumEarlyAccessSection
      seoFeedScope={seoFeedScope}
      targetPosition={targetPosition}
      configuredPosition={earlyAccessPosition}
      adminConfig={earlyAccessConfig}
      refreshKey={earlyAccessRefreshKey}
      savedJobIds={savedJobIds}
      onToggleSaveJob={handleToggleSaveJob}
      className={isRootContainer ? 'mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8' : 'w-full'}
      onSelectEarlyAccessJob={async (jobId, previewJob) => {
        const resolved = await resolveEarlyAccessFullJob(jobId, previewJob);
        if (resolved) handleSelectJob(resolved);
      }}
      onApplyEarlyAccessJob={async (jobId, previewJob) => {
        const resolved = await resolveEarlyAccessFullJob(jobId, previewJob);
        if (resolved) handleApplyClick(resolved);
      }}
      onUpgrade={() => {
        setSelectedJobTitleForSub('');
        setSelectedGate({
          title: 'Premium Early Access',
          message: 'Unlock selected jobs before they become available to other members.'
        });
        setPremiumUpgradeModalOpen(true);
      }}
      onUpgradePremiumMembership={(jobTitle) => {
        setSelectedJobTitleForSub(jobTitle || '');
        setSelectedGate(null);
        setSubscriptionInitialCategory('job_posting');
        setSubscriptionInitialFeatureId('candidate_premium_membership');
        setPremiumUpgradeModalOpen(true);
      }}
      onExplore={() => {
        const el = document.getElementById('jobs-section');
        el?.scrollIntoView({ behavior: 'smooth' });
      }}
    />
  );

  const publicCareerGuideSlug = typeof window !== 'undefined'
    ? window.location.pathname.match(/^\/career-guidance\/([^/]+)$/)?.[1]
    : undefined;
  const publicSeoLandingPage = typeof window !== 'undefined' && window.location.pathname === '/job-discovery'
    ? 'directory'
    : typeof window !== 'undefined' && window.location.pathname === '/career-guidance'
      ? 'career'
      : publicCareerGuideSlug
        ? 'guide'
        : null;

  return (
    <div className={`min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans antialiased selection:bg-emerald-500 selection:text-slate-950 ${activeTab === 'jobs' && (landingDesignSystem.activeDesignId === 'design-4' || landingDesignSystem.activeDesignId === 'design-5') ? 'pb-20 md:pb-0' : ''}`}>
      
      {renderMiniBarAt('top-header')}

      {/* Dynamic Global Admin Announcement Banner */}
      {siteSeoConfig.announcementBanner?.enabled && Boolean(siteSeoConfig.announcementBanner?.text?.trim()) && !dismissAnnouncement && (
        <div
          id="global-admin-announcement"
          className={`relative px-4 py-2 text-xs font-semibold flex items-center justify-between transition-all border-b shadow-sm ${
            siteSeoConfig.announcementBanner.bannerType === 'urgent'
              ? 'bg-rose-950/90 text-rose-200 border-rose-800/80'
              : siteSeoConfig.announcementBanner.bannerType === 'warning'
              ? 'bg-amber-950/90 text-amber-200 border-amber-800/80'
              : siteSeoConfig.announcementBanner.bannerType === 'success'
              ? 'bg-emerald-950/90 text-emerald-200 border-emerald-800/80'
              : 'bg-indigo-950/90 text-indigo-200 border-indigo-800/80'
          }`}
        >
          <div className="max-w-7xl mx-auto flex items-center justify-center space-x-2 text-center flex-1">
            {siteSeoConfig.announcementBanner.bannerType === 'urgent' && <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />}
            {siteSeoConfig.announcementBanner.bannerType === 'warning' && <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
            {siteSeoConfig.announcementBanner.bannerType === 'success' && <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
            {siteSeoConfig.announcementBanner.bannerType === 'info' && <Info className="w-3.5 h-3.5 text-indigo-400 shrink-0" />}
            <span>{siteSeoConfig.announcementBanner.text}</span>
            {siteSeoConfig.announcementBanner.linkText && (
              <a
                href={siteSeoConfig.announcementBanner.linkUrl || '#'}
                onClick={(e) => {
                  if (siteSeoConfig.announcementBanner.linkUrl?.startsWith('#')) {
                    e.preventDefault();
                    setActiveTab('jobs');
                    document.getElementById('jobs-section')?.scrollIntoView({ behavior: 'smooth' });
                  }
                }}
                className="inline-flex items-center space-x-1 underline font-bold ml-2 hover:opacity-80"
              >
                <span>{siteSeoConfig.announcementBanner.linkText}</span>
                <ArrowRight className="w-3 h-3" />
              </a>
            )}
          </div>
          <button
            onClick={() => setDismissAnnouncement(true)}
            className="p-1 hover:bg-white/10 rounded transition-colors text-slate-400 hover:text-white"
            title="Dismiss Announcement"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {renderMiniBarAt('below-announcement')}

      {/* Top Header Sticky Announcement / Banner Ad. The landing customizer's
          section visibility switch controls this global paid placement. */}
      {topSectionEnabled && !isAdsLoading && (
        <TopBannerAd
          ads={advertisements}
          currentPage={activeTab}
          onAdClick={handleAdClick}
          onNavigateTab={setActiveTab}
          showDemoCardIfEmpty={topHeaderOpportunityEnabled}
          suppressEmptyPlaceholder={miniBarShowsTopHeaderYourAdHere}
          isEnabled={topHeaderCfg?.isEnabled === true}
          bannerDimensions={campaignConfig.bannerDimensions}
          bannerAppearance={campaignConfig.bannerAppearance}
          bannerBehavior={campaignConfig.bannerBehavior}
          imageLayout={campaignConfig.placementImageLayouts?.['top-header']}
          cardSettings={campaignConfig.placementCardSettings?.['top-header']}
          rotationSettings={topHeaderCfg?.rotationSettings}
          maxConcurrentSlots={topHeaderCfg?.maxConcurrentSlots}
          adOpportunityDisplay={campaignConfig.adOpportunityDisplay}
          textLimits={campaignConfig.textLimits}
          inlineMiniBar={isTopHeaderInlineSynced ? renderInlineMiniBar('top-header') : undefined}
          inlineMiniBarPosition={miniBarSyncSide}
        />
      )}

      {renderMiniBarAt('below-top-header')}

      {/* Navigation Header */}
      <Header
        activeTab={activeTab}
        setActiveTab={(tab) => {
          setActiveTab(tab);
          if (showAdminView) {
            try {
              localStorage.setItem('hybrid_admin_view_preference', 'false');
            } catch {}
          }
          setShowAdminView(false);
        }}
        isSubscribed={isSubscribed}
        onOpenSubscriptionModal={() => {
          setSelectedJobTitleForSub('');
          setSubscriptionInitialCategory(undefined);
          setSubscriptionInitialFeatureId(undefined);
          setSubscriptionInitialPlacement(undefined);
          setSubscriptionModalOpen(true);
        }}
        savedJobsCount={savedJobIds.length}
        totalJobsCount={liveJobsTotal ?? jobs.length}
        isBackgroundSyncingJobs={isBackgroundSyncingJobs}
        currentUser={currentUser}
        onOpenAuthModal={() => setAuthModalOpen(true)}
        isAdminLoggedIn={isAdminLoggedIn}
        onToggleAdminView={() => {
          const nextView = !showAdminView;
          try {
            localStorage.setItem('hybrid_admin_view_preference', nextView ? 'true' : 'false');
          } catch {}
          setShowAdminView(nextView);
        }}
        showAdminView={showAdminView}
        activeAdsCount={advertisements.filter((a) => a.status === 'active').length}
        unreadNotificationsCount={appUnreadNotifCount}
        onOpenAdDrawer={() => {
          setIsAdDrawerOpen(true);
          loadAppNotifications();
        }}
        selectedCountryName={userSelectedCountry?.name || 'All Countries'}
        selectedCountryFlag={userSelectedCountry?.flag || '🌐'}
        onOpenCountryModal={() => setShowCountryModal(true)}
        dashboardMenuOpen={dashboardMenuOpen}
        onToggleDashboardMenu={() => setDashboardMenuOpen(value => !value)}
        belowHeaderSlot={belowNavbarSlot}
      />

      {/* Main View Area */}
      <main className="flex-1">
        
        {/* SECRET ADMIN DASHBOARD VIEW */}
        {publicSeoLandingPage ? <PublicSeoLandingPages page={publicSeoLandingPage} slug={publicCareerGuideSlug ? decodeURIComponent(publicCareerGuideSlug) : undefined} /> : showAdminView && isAdminLoggedIn ? (
          <AdminDashboard
            jobs={jobs.filter(j => j.status !== 'Pending')}
            pendingJobs={pendingJobs}
            pendingTotal={pendingTotal}
            pendingPage={pendingPage}
            pendingLimit={pendingLimit}
            pendingTotalPages={pendingTotalPages}
            onPendingPageChange={handlePendingPageChange}
            subscribers={subscribers}
            users={users}
            chatMessages={chatMessages}
            customFormFields={customFormFields}
            jobPostingFeePkr={jobPostingFeePkr}
            jobPostingFeeLogs={jobPostingFeeLogs}
            allApplications={allApplications}
            onChangeJobPostingFee={setJobPostingFeePkr}
            onUpdateUserExpiry={handleUpdateUserExpiry}
            onToggleUserPlan={handleToggleUserPlan}
            onUpdateUserPassword={handleAdminUpdateUserPassword}
            onApproveJob={handleApproveJob}
            onRejectJob={handleRejectJob}
            onAddJob={handleAddJob}
            onAddPendingJob={handleAddPendingJob}
            onReloadJobs={loadBackendJobs}
            jobDisplaySettings={jobDisplaySettings}
            onJobDisplaySettingsChange={(next) => setJobDisplaySettings(next)}
            onBulkAddJobs={handleBulkAddJobs}
            onBulkAddPendingJobs={handleBulkAddPendingJobs}
            onImportBulkJobs={handleImportBulkJobs}
            onDeleteJob={handleDeleteJob}
            onSendMessageToUser={handleAdminSendMessage}
            onAddCustomField={handleAddCustomField}
            onToggleCustomField={handleToggleCustomField}
            onDeleteCustomField={handleDeleteCustomField}
            onEndUserMembership={handleEndUserMembership}
            onDeactivateUserJobs={handleDeactivateUserJobs}
            onEndUserMembershipAndJobs={handleEndUserMembershipAndJobs}
            onSuspendJob={handleSuspendJob}
            onBulkEndUnpaidMemberships={handleBulkEndUnpaidMemberships}
            onUpdateJob={handleUpdateJob}
            onBulkDeleteJobs={handleBulkDeleteJobs}
            onBulkUpdateJobs={handleBulkUpdateJobs}
            onBulkApprovePendingJobs={handleBulkApprovePendingJobs}
            onBulkRejectPendingJobs={handleBulkRejectPendingJobs}
            onAddSubscriber={handleAddSubscriber}
            onUpdateSubscriber={handleUpdateSubscriber}
            onDeleteSubscriber={handleDeleteSubscriber}
            onBulkDeleteSubscribers={handleBulkDeleteSubscribers}
            onUpdateUser={(updatedUser) => applyAuthoritativeUserUpdate(updatedUser)}
            onBulkDeleteUsers={handleBulkDeleteUsers}
            onDeleteFeeLog={handleDeleteFeeLog}
            onBulkDeleteFeeLogs={handleBulkDeleteFeeLogs}
            onExitAdmin={() => {
              try {
                localStorage.setItem('hybrid_admin_view_preference', 'false');
              } catch {}
              setShowAdminView(false);
              void loadBackendAds();
            }}
            ads={advertisements}
            adsLoadError={adsLoadError}
            isAdsLoading={isAdsLoading}
            onReloadAds={loadBackendAds}
            onAddAd={handleAddAd}
            onUpdateAd={handleUpdateAd}
            onDeleteAd={handleDeleteAd}
            onResetAdMetrics={handleResetAdMetrics}
            pricingConfig={pricingConfig}
            onUpdatePricingConfig={handleUpdatePricingConfig}
            campaignConfig={campaignConfig}
            onUpdateCampaignConfig={handleUpdateCampaignConfig}
            onUpdatePricingAndCampaignConfig={handleUpdatePricingAndCampaignConfig}
            onApproveAd={handleApproveAd}
            onRejectAd={handleRejectAd}
            jobPostingPricing={jobPostingPricing}
            onChangeJobPostingPricing={setJobPostingPricing}
            onSaveJobPostingPricing={handleSaveJobPostingPricing}
            landingConfig={landingConfig}
            landingDesignSystem={landingDesignSystem}
            onSelectLandingDesign={handleSelectLandingDesign}
            onUpdateLandingConfig={handleUpdateLandingConfig}
            onSaveLandingAndCampaignConfig={handleSaveLandingAndCampaignConfig}
            onSaveCompleteFeeConfig={handleSaveFeeManagementConfig}
            onSyncAuthoritativePricing={applyAuthoritativePricing}
            isPricingLoading={isPricingLoading}
            pricingLoadError={pricingLoadError}
            isPricingReady={isPricingReady}
            onReloadPricingConfig={loadBackendPricingConfig}
            whatsAppSupportConfig={whatsAppSupportConfig}
            onUpdateWhatsAppConfig={async (newCfg) => {
              try {
                const res = await api.settings.updateCommunication({ whatsAppSupportConfig: newCfg });
                if (res && res.success) {
                  const saved = sanitizeWhatsAppConfig(res.whatsAppSupportConfig || newCfg);
                  setWhatsAppSupportConfig(saved);
                  return res;
                }
                return false;
              } catch (err) {
                console.error('[App] Failed to save WhatsApp config to backend:', err);
                return false;
              }
            }}
            siteSeoConfig={siteSeoConfig}
            onUpdateSeoConfig={handleUpdateSeoConfig}
            isSeoConfigLoading={isSeoConfigLoading}
            seoConfigLoadError={seoConfigLoadError}
            isSeoConfigReady={isSeoConfigReady}
            onReloadSeoConfig={loadBackendSeoConfig}
            paymentTransactions={paymentTransactions}
            onApprovePaymentTransaction={handleApprovePaymentTransaction}
            initialAdminTab={initialAdminTab}
            adminNavigationNonce={adminNavigationNonce}
            onNotificationsUpdated={loadAppNotifications}
            onRejectPaymentTransaction={handleRejectPaymentTransaction}
            onUpdateChannelAvailability={handleUpdateChannelAvailability}
          />
        ) : (
          <>
            {/* JOBS PORTAL TAB (Dynamic Landing Page Sections Sequenced by Admin) */}
            {activeTab === 'jobs' && (
              <div className="space-y-3 sm:space-y-4">
                {!hasEarlyAccessHostSectionEnabled && renderEarlyAccessAt(earlyAccessPosition, true)}
                {(isPricingReady ? (landingConfig.sections || []) : [])
                  .filter((sec) => sec.isEnabled)
                  .sort((a, b) => a.order - b.order)
                  .map((section) => {
                    if (section.id === 'hero') {
                      const heroBlock = seoFeedScope ? (
                        <SeoLandingIntro scope={seoFeedScope} jobs={filteredJobs} />
                      ) : ( (landingDesignSystem.activeDesignId === 'design-4' || landingDesignSystem.activeDesignId === 'design-5') ? (
                        <LandingDesign45Hero
                          designId={landingDesignSystem.activeDesignId}
                          config={landingConfig.hero}
                          totalJobsCount={liveJobsTotal ?? jobs.length}
                          isLoading={isLoadingJobs}
                          seoTitle={seoFeedScope?.title}
                          seoDescription={seoFeedScope?.description}
                          onExplore={() => {
                            const el = document.getElementById('jobs-section');
                            el?.scrollIntoView({ behavior: 'smooth' });
                          }}
                          onCv={() => setActiveTab('cv')}
                          onPostJob={handlePostJobClick}
                          onPremiumClick={() => { setSelectedJobTitleForSub(''); setSelectedGate({ title: 'Premium Early Access', message: 'Unlock selected jobs before they become available to other members.' }); setPremiumUpgradeModalOpen(true); }}
                          filters={filters}
                          onFiltersChange={handleFiltersChange}
                        />
                      ) : (
                        <HeroSection
                          heroConfig={landingConfig.hero}
                          designId={landingDesignSystem.activeDesignId}
                          totalJobsCount={liveJobsTotal ?? jobs.length}
                          isLoading={isLoadingJobs}
                          seoTitle={seoFeedScope?.title}
                          seoDescription={seoFeedScope?.description}
                          onExploreClick={() => {
                            const el = document.getElementById('jobs-section');
                            el?.scrollIntoView({ behavior: 'smooth' });
                          }}
                          onCvClick={() => setActiveTab('cv')}
                          onPostJobClick={handlePostJobClick}
                          onPremiumClick={() => { setSelectedJobTitleForSub(''); setSelectedGate({ title: 'Premium Early Access', message: 'Unlock selected jobs before they become available to other members.' }); setPremiumUpgradeModalOpen(true); }}
                        />
                      ));
                      return (
                        <React.Fragment key={`section-hero-${landingDesignSystem.activeDesignId}`}>
                          {heroBlock}
                          {renderEarlyAccessAt('below_hero', true)}
                        </React.Fragment>
                      );
                    }

                    if (section.id === 'promo-banners') {
                      const todayLocal = new Date();
                      const todayKey = `${todayLocal.getFullYear()}-${String(todayLocal.getMonth() + 1).padStart(2, '0')}-${String(todayLocal.getDate()).padStart(2, '0')}`;
                      const activeBanners = (campaignConfig.promoBanners || []).filter((banner) =>
                        banner?.isEnabled === true &&
                        Number.isFinite(Number(banner.discountPercent)) &&
                        Number(banner.discountPercent) > 0 &&
                        Number(banner.discountPercent) <= 100 &&
                        (!banner.validUntil || (/^\d{4}-\d{2}-\d{2}$/.test(banner.validUntil) && banner.validUntil >= todayKey))
                      );
                      const promoOpt = campaignConfig.placementOptions.find((option) => option.id === 'promo-discount-banner');
                      const promoPlacementEnabled = Boolean(promoOpt?.isEnabled);
                      const paidPromoAds = promoPlacementEnabled
                        ? advertisements.filter((ad) =>
                          ad.placement === 'promo-discount-banner' &&
                          isAdCurrentlyRunning(ad) &&
                          (ad.targetPages.includes('all') || ad.targetPages.includes('jobs'))
                        )
                        : [];
                      const isPromoInlineSynced =
                        miniBarSyncEnabled &&
                        miniBarSyncLocations.includes('promo-discount-banner') &&
                        promoPlacementEnabled &&
                        isPlacementCategoryCtaEligible('promo-discount-banner');
                      return (
                        <React.Fragment key="section-promo-wrap">
                          {renderEarlyAccessAt('above_promo', true)}
                          {renderMiniBarAt('above-promo-banner')}
                          <RotatingPromoBannersSection
                            key="section-promo"
                            ads={paidPromoAds}
                            activeBanners={promoPlacementEnabled ? activeBanners : []}
                            rotationSettings={promoOpt?.rotationSettings}
                            maxConcurrentSlots={promoOpt?.maxConcurrentSlots ?? 1}
                            showAdOpportunity={promoPlacementEnabled && !isAdsLoading}
                            adOpportunityDisplay={campaignConfig.adOpportunityDisplay}
                            imageLayout={campaignConfig.placementImageLayouts?.['promo-discount-banner']}
                            cardSettings={campaignConfig.placementCardSettings?.['promo-discount-banner']}
                            textLimits={campaignConfig.textLimits}
                            inlineMiniBar={isPromoInlineSynced ? renderInlineMiniBar('promo-banner') : undefined}
                            inlineMiniBarPosition={miniBarSyncSide}
                            onPaidAdCta={(ad) => { void handlePaidAdCta(ad); }}
                            onPromoBannerCta={() => {
                              setSelectedJobTitleForSub('Promotional Banner Advertisement');
                              setSubscriptionInitialCategory('ads_campaigns');
                              setSubscriptionInitialFeatureId('campaign_credits');
                              setSubscriptionInitialPlacement('promo-discount-banner');
                              setSubscriptionInitialPackageId(undefined);
                              setSubscriptionInitialOpenCheckout(false);
                              setSubscriptionModalOpen(true);
                            }}
                          />
                          {renderMiniBarAt('below-promo-banner')}
                        </React.Fragment>
                      );
                    }

                    if (section.id === 'top-sponsor-ads') {
                      return null; // TopBannerAd renders sticky at top
                    }

                    if (section.id === 'quick-stats') {
                      return (
                        <div key="section-stats" className="max-w-7xl mx-auto px-2 sm:px-6 lg:px-8">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-3 p-2 sm:p-4 bg-slate-900/60 border border-slate-800 rounded-xl sm:rounded-2xl">
                            <div className="p-1 sm:p-3 text-center min-w-0">
                              <div className="text-sm sm:text-2xl font-black text-amber-400">
                                {isLoadingJobs && jobs.length === 0 ? (
                                  <div className="flex items-center justify-center gap-1.5 py-0.5" title="Counting live jobs...">
                                    <div className="w-4 h-4 sm:w-5 sm:h-5 rounded-full border-2 border-amber-400/30 border-t-amber-400 animate-spin" />
                                    <span className="text-[10px] sm:text-xs font-bold text-amber-300 animate-pulse">Syncing...</span>
                                  </div>
                                ) : (
                                  <div className="flex items-center justify-center gap-1.5">
                                    <span>{(liveJobsTotal ?? jobs.length) === 0 ? '0 Jobs' : `${liveJobsTotal ?? jobs.length}+`}</span>
                                    {isLoadingJobs && (
                                      <div className="w-2.5 h-2.5 rounded-full border-2 border-amber-400/40 border-t-amber-400 animate-spin" title="Live updating in background..." />
                                    )}
                                  </div>
                                )}
                              </div>
                              <div className="text-[9px] sm:text-[11px] text-slate-400 font-semibold leading-tight">{landingConfig.hero.statBadge1Text || 'Active Verified Vacancies'}</div>
                            </div>
                            <div className="p-1 sm:p-3 text-center min-w-0">
                              <div className="text-sm sm:text-2xl font-black text-emerald-400">100% Free</div>
                              <div className="text-[9px] sm:text-[11px] text-slate-400 font-semibold leading-tight">{landingConfig.hero.statBadge2Text || 'Automated ATS Resume'}</div>
                            </div>
                            <div className="p-1 sm:p-3 text-center min-w-0">
                              <div className="text-sm sm:text-2xl font-black text-indigo-400">36+ Districts</div>
                              <div className="text-[9px] sm:text-[11px] text-slate-400 font-semibold leading-tight">{landingConfig.hero.statBadge3Text || 'Punjab, Sindh, KPK & Global'}</div>
                            </div>
                            <div className="p-1 sm:p-3 text-center min-w-0">
                              <div className="text-sm sm:text-2xl font-black text-teal-400">Instant</div>
                              <div className="text-[9px] sm:text-[11px] text-slate-400 font-semibold leading-tight">{landingConfig.hero.statBadge4Text || 'WhatsApp & Email Alerts'}</div>
                            </div>
                          </div>
                        </div>
                      );
                    }

                    if (section.id === 'custom-announcements') {
                      const activeCards = (landingConfig.customCards || []).filter(c => c.isEnabled).sort((a, b) => a.order - b.order);
                      const annOpt = campaignConfig.placementOptions.find((option) => option.id === 'dynamic-announcement-card');
                      const announcementPlacementEnabled = Boolean(annOpt?.isEnabled);
                      const paidAnnouncementAds = announcementPlacementEnabled
                        ? advertisements.filter((ad) =>
                          ad.placement === 'dynamic-announcement-card' &&
                          isAdCurrentlyRunning(ad) &&
                          (ad.targetPages.includes('all') || ad.targetPages.includes('jobs'))
                        )
                        : [];
                      const activePromo = (campaignConfig.promoBanners || []).find((promo) =>
                        promo.isEnabled && (!promo.validUntil || new Date(promo.validUntil + 'T23:59:59').getTime() >= Date.now())
                      );
                      const showPromoDesktop = landingConfig.showLandingPromoCardDesktop === true;
                      const showPromoMobile = landingConfig.showLandingPromoCardMobile === true && Boolean(activePromo);
                      const isAnnInlineSynced =
                        miniBarSyncEnabled &&
                        miniBarSyncLocations.includes('dynamic-announcement-card') &&
                        announcementPlacementEnabled &&
                        isPlacementCategoryCtaEligible('dynamic-announcement-card');
                      return (
                        <React.Fragment key="section-cards-wrap">
                          {renderEarlyAccessAt('above_announcements', true)}
                          {renderMiniBarAt('above-announcement-campaign')}
                          <RotatingAnnouncementCardsSection
                            key="section-cards"
                            activeCards={activeCards}
                            paidAnnouncementAds={paidAnnouncementAds}
                            activePromo={activePromo}
                            showPromoDesktop={showPromoDesktop}
                            showPromoMobile={showPromoMobile}
                            rotationSettings={annOpt?.rotationSettings}
                            maxConcurrentSlots={annOpt?.maxConcurrentSlots ?? 2}
                            showAdOpportunity={announcementPlacementEnabled && !isAdsLoading}
                            adOpportunityDisplay={campaignConfig.adOpportunityDisplay}
                            imageLayout={campaignConfig.placementImageLayouts?.['dynamic-announcement-card']}
                            cardSettings={campaignConfig.placementCardSettings?.['dynamic-announcement-card']}
                            textLimits={campaignConfig.textLimits}
                            inlineMiniBar={isAnnInlineSynced ? renderInlineMiniBar('announcement-card') : undefined}
                            inlineMiniBarPosition={miniBarSyncSide}
                            onPaidAdCta={(ad) => { void handlePaidAdCta(ad); }}
                            onAdDestination={handleAdDestination}
                          />
                          {renderMiniBarAt('below-announcement-campaign')}
                        </React.Fragment>
                      );
                    }

                    if (section.id === 'jobs-feed') {
                      const feedOpt = campaignConfig.placementOptions.find((o) => o.id === 'feed-inline');
                      const sidebarOpt = campaignConfig.placementOptions.find((o) => o.id === 'sidebar');
                      const sidebarEnabled = sidebarOpt?.isEnabled === true;
                      const hasSidebarAds = sidebarEnabled && advertisements.some(
                        (ad) =>
                          isAdCurrentlyRunning(ad) &&
                          ad.placement === 'sidebar' &&
                          (ad.targetPages.includes('all') || ad.targetPages.includes(activeTab))
                      );
                      const showAsideColumn = landingDesignSystem.activeDesignId === 'design-4' || hasSidebarAds;
                      const feedSlotLimit = Number.isInteger(Number(campaignConfig.feedInlineSettings?.maxAdsPerPage ?? 3))
                        ? Math.max(0, Math.min(10, Number(campaignConfig.feedInlineSettings?.maxAdsPerPage ?? 3)))
                        : 3;
                      const activeFeedAdsForSync = advertisements.filter((ad) =>
                        ad.placement === 'feed-inline' &&
                        isAdCurrentlyRunning(ad) &&
                        (ad.targetPages.includes('all') || ad.targetPages.includes('jobs'))
                      ).length;
                      const isFeedInlineSynced =
                        miniBarSyncEnabled &&
                        miniBarSyncLocations.includes('feed-inline') &&
                        feedOpt?.isEnabled === true &&
                        isPlacementCategoryCtaEligible('feed-inline') &&
                        activeFeedAdsForSync === 0 &&
                        feedSlotLimit > 0;
                      return (
                        <div key="section-jobs-feed" id="jobs-section" className="scroll-mt-24 max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 space-y-2.5 sm:space-y-4">
                          {renderMiniBarAt('before-job-feed')}
                          {/* Keep page-specific SEO copy inside the existing shared job-feed section when the admin has disabled the hero. This avoids adding or reordering a landing-page section. */}
                          {seoFeedScope && !(landingConfig.sections || []).some((section) => section.isEnabled && section.id === 'hero') && (
                            <header className="mx-auto w-full" data-seo-page-intro={seoFeedScope.kind}>
                              <h1 className="text-xl font-black text-slate-100 sm:text-2xl">{seoFeedScope.title}</h1>
                              {seoFeedScope.description && <p className="mt-1 max-w-4xl text-sm leading-6 text-slate-300">{seoFeedScope.description}</p>}
                            </header>
                          )}
                          {renderEarlyAccessAt('above_filters')}
                          {/* Filters Bar */}
                          {!seoFeedScope && <Filters
                            filters={filters}
                            onChange={handleFiltersChange}
                            onReset={handleResetFilters}
                            totalResults={computeJobsDisplayTotal({ liveJobsTotal, filteredJobsCount: filteredJobs.length, hasActiveFilters: (filters.searchQuery !== '' || filters.jobType !== 'All' || filters.region !== 'All' || Boolean(filters.province) || Boolean(filters.city) || Boolean(filters.district) || filters.experienceLevel !== 'All' || filters.salaryMin > 0) })}
                            postsPerPage={postsPerPage}
                            defaultPostsPerPage={campaignConfig.feedInlineSettings.standardJobsPerPage ?? 10}
                            onPostsPerPageChange={handlePostsPerPageChange}
                            userSelectedCountry={userSelectedCountry}
                            onOpenCountryModal={() => setShowCountryModal(true)}
                            mobileColumns={landingConfig.mobileFilterColumns || 2}
                            showPostsPerPageSelector={landingConfig.showPostsPerPageSelector !== false}
                            isBackgroundSyncingJobs={isBackgroundSyncingJobs}
                            liveJobsTotal={liveJobsTotal}
                          />}
                          {renderEarlyAccessAt('below_filters')}

                          {renderMiniBarAt('inline-job-feed')}
                          {/* Two-column feed when Design 4 or active Sidebar widget ads are present; preserves full width otherwise. */}
                          <div className={showAsideColumn ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-6 items-start' : ''}>
                            <div className="min-w-0">
                          {/* Job Cards Grid with Pagination and Inline Ads */}
                          <JobListings
                            priorityJobs={seoFeedScope ? priorityJobs.filter(job => matchesSeoFeedScope(job, seoFeedScope)) : priorityJobs}
                            jobs={filteredJobs}
                            savedJobIds={savedJobIds}
                            onToggleSaveJob={handleToggleSaveJob}
                            onSelectJob={handleSelectJob}
                            onApplyClick={handleApplyClick}
                            isSubscribed={isSubscribed}
                            currentPage={currentPage}
                            postsPerPage={postsPerPage}
                            onPageChange={setCurrentPage}
                            onPostsPerPageChange={handlePostsPerPageChange}
                            ads={feedOpt?.isEnabled === true && !isAdsLoading ? advertisements : []}
                            feedInlineSettings={campaignConfig.feedInlineSettings}
                            bannerDimensions={campaignConfig.bannerDimensions}
                            feedCardAppearance={campaignConfig.feedCardAppearance}
                            feedImageLayout={campaignConfig.placementImageLayouts?.['feed-inline']}
                            feedCardSettings={campaignConfig.placementCardSettings?.['feed-inline']}
                            jobCardDesign={landingConfig.jobCardDesign}
                            feedRotationSettings={feedOpt?.rotationSettings}
                            homepagePrioritySlotConfig={jobPostingPricing.homepagePrioritySlotConfig}
                            adOpportunityDisplay={campaignConfig.adOpportunityDisplay}
                            adTextLimits={campaignConfig.textLimits}
                            inlineMiniBar={isFeedInlineSynced ? renderInlineMiniBar('feed-inline') : undefined}
                            inlineMiniBarPosition={miniBarSyncSide}
                            onAdClick={handleAdClick}
                            onPaidAdCta={handleAdClick}
                            onNavigateTab={setActiveTab}
                            isLoading={isLoadingJobs}
                            showAdOpportunity={feedOpt?.isEnabled === true && !isAdsLoading}
                            onJobsCta={(tierId) => {
                              const tierNames: Record<string, string> = {
                                vip: 'VIP Ultimate Job Placement',
                                pinned: 'Pinned Top Job Placement',
                                featured: 'Featured Job Placement',
                                urgent: 'Urgent Hiring Placement',
                                future: 'Future Job / Advance Intake Placement'
                              };
                              setSelectedJobTitleForSub(`Your Job Here — ${tierNames[tierId] || 'Paid Job Placement'}`);
                              setSubscriptionInitialCategory('job_posting');
                              setSubscriptionInitialFeatureId(`job_tier:${tierId}`);
                              setSubscriptionInitialPlacement(undefined);
                              setSubscriptionInitialPackageId(undefined);
                              setSubscriptionInitialOpenCheckout(false);
                              setSubscriptionModalOpen(true);
                            }}
                          />
                            </div>
                            {showAsideColumn && (
                              <aside className="space-y-4">
                                {sidebarEnabled && (
                                  <RotatingSidebarAds
                                    ads={advertisements}
                                    currentPage={activeTab}
                                    isEnabled={sidebarEnabled}
                                    rotationSettings={sidebarOpt?.rotationSettings}
                                    maxConcurrentSlots={sidebarOpt?.maxConcurrentSlots ?? 1}
                                    showAdOpportunity={sidebarOpt?.isEnabled === true}
                                    onAdClick={handleAdClick}
                                    onPaidAdCta={handleAdClick}
                                    adOpportunityDisplay={campaignConfig.adOpportunityDisplay}
                                    imageLayout={campaignConfig.placementImageLayouts?.['sidebar']}
                                    cardSettings={campaignConfig.placementCardSettings?.['sidebar']}
                                    textLimits={campaignConfig.textLimits}
                                    onNavigateTab={setActiveTab}
                                  />
                                )}
                                {landingDesignSystem.activeDesignId === 'design-4' && (
                                  <>
                                    <div className="rounded-2xl border border-emerald-500/25 bg-slate-900 p-5 shadow-xl">
                                      <span className="text-[10px] font-black uppercase tracking-[.18em] text-emerald-400">Career toolkit</span>
                                      <h3 className="mt-2 text-xl font-black text-white">Make your next move count.</h3>
                                      <p className="mt-2 text-sm leading-relaxed text-slate-400">Create an ATS-friendly CV and get ready to apply with confidence.</p>
                                      <button onClick={() => setActiveTab('cv')} className="mt-4 w-full rounded-xl bg-emerald-400 px-4 py-3 text-sm font-black text-slate-950 hover:bg-emerald-300">Open CV Builder →</button>
                                    </div>
                                    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
                                      <h3 className="text-sm font-black text-white">Explore job sectors</h3>
                                      <div className="mt-3 flex flex-wrap gap-2">
                                        {['Government', 'Information Technology', 'Healthcare', 'Engineering', 'Education', 'Finance', 'Remote & Hybrid'].map((category) => (
                                          <span key={category} className="rounded-full border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-300">{category}</span>
                                        ))}
                                      </div>
                                    </div>
                                  </>
                                )}
                              </aside>
                            )}
                          </div>
                        </div>
                      );
                    }

                    return null;
                  })}
              </div>
            )}

            {/* REGISTERED USER DASHBOARD TAB */}
            {(activeTab === 'dashboard' || (activeTab === 'cv' && currentUser)) && currentUser && (
              <UserDashboard
                key={currentUser.id}
                currentUser={currentUser}
                 paymentTransactions={paymentTransactions}
                userJobs={userJobs}
                chatMessages={chatMessages}
                jobPostingFeePkr={jobPostingFeePkr}
                userApplications={allApplications}
                allJobs={jobs}
                savedJobIds={savedJobIds}
                onSelectJob={handleSelectJob}
                onApplyJob={handleApplyClick}
                onToggleSaveJob={handleToggleSaveJob}
                initialTab={userDashboardInitialTab}
                initialCampaignSubTab={userDashboardInitialCampaignSubTab}
                initialCampaignPlacement={userDashboardInitialCampaignPlacement}
                initialCampaignDurationPresetId={userDashboardInitialCampaignDurationPresetId}
                initialJobPriorityTier={userDashboardInitialJobTier}
                navigationNonce={dashboardNavigationNonce}
                userAds={advertisements.filter(a => (a as any).isOwnedByCurrentUser === true || String(a.submittedByUserId || '') === String(currentUser.id))}
                isAdsLoading={isAdsLoading}
                adsLoadError={adsLoadError}
                onReloadAds={loadBackendAds}
                allAds={advertisements}
                pricingConfig={pricingConfig}
                campaignConfig={campaignConfig}
                jobPostingPricing={jobPostingPricing}
                onSubmitCampaign={handleSubmitCampaign}
                onDepositFunds={handleDepositFunds}
                onDeleteAd={handleDeleteAd}
                onDuplicateAd={handleAddAd}
                onRenewSubscription={handleRenewSubscription}
                onSubmitJobForApproval={handleSubmitJobForApproval}
                onSendMessageToAdmin={handleUserSendMessage}
                onUpdateProfile={handleUpdateProfile}
                onChangePassword={handleChangePassword}
                savedJobsList={savedJobsList}
                jobAlerts={jobAlerts}
                userDocuments={userDocuments}
                onCreateJobAlert={handleCreateJobAlert}
                onDeleteJobAlert={handleDeleteJobAlert}
                onAddDocument={handleAddUserDocument}
                onDeleteDocument={handleDeleteUserDocument}
                onLoadJobApplications={handleLoadEmployerJobApplications}
                onUpdateApplicationStatus={handleUpdateEmployerApplicationStatus}
                channelAvailability={channelAvailability}
                onLogout={async () => {
                  await api.auth.logout();
                  try {
                    localStorage.removeItem('hybrid_admin_view_preference');
                    localStorage.removeItem('hybrid_user_is_subscribed');
                  } catch {}
                  setCurrentUser(null);
                  setIsSubscribed(false);
                  setUsers([]);
                  setAllApplications([]);
                  setPaymentTransactions([]);
                  setSavedJobIds([]);
                  setSavedJobsList([]);
                  setJobAlerts([]);
                  setUserDocuments([]);
                  setIsAdminLoggedIn(false);
                  setShowAdminView(false);
                  setAppNotifications([]);
                  setAppUnreadNotifCount(0);
                  setActiveTab('jobs');
                  void loadBackendAds();
                }}
                onNotificationsUpdated={loadAppNotifications}
                onOpenSubscriptionModal={(options?: { category?: 'ads_campaigns' | 'job_posting' | 'alerts_early_access' | 'membership_plans' | 'cv_career' | 'mega_packages' | 'all_enabled'; featureId?: string; packageId?: string }) => {
                  const safeOpts = options && typeof options === 'object' && !('nativeEvent' in options) ? options : undefined;
                  setSelectedJobTitleForSub('');
                  setSubscriptionInitialCategory(safeOpts?.category);
                  setSubscriptionInitialFeatureId(safeOpts?.featureId);
                  setSubscriptionInitialPlacement(undefined);
                  setSubscriptionInitialPackageId(safeOpts?.packageId);
                  setSubscriptionInitialOpenCheckout(false);
                  setSubscriptionModalOpen(true);
                }}
                onNavigateGlobalTab={navigateGlobalTab}
                dashboardMenuOpen={dashboardMenuOpen}
                onDashboardMenuClose={() => setDashboardMenuOpen(false)}
                navigationOnly={activeTab === 'cv'}
              />
            )}

            {/* AUTOMATED CV BUILDER TAB */}
            {activeTab === 'cv' && (
              <CvBuilder
                isSubscribed={isCvBuilderEntitled}
                initialCvData={currentUser?.cvData}
                initialCvDocuments={currentUser?.cvDocuments}
                cvDesignEntitlements={currentUser?.cvDesignEntitlements || []}
                cvPackageEntitlements={currentUser?.cvPackageEntitlements || []}
                onPurchaseTemplate={(templateId, templateName, pricePkr) => {
                  if (!currentUser?.id) { setAuthModalOpen(true); return; }
                  setCvDesignCheckout({ templateId, templateName, pricePkr });
                }}
                onSaveCv={async (cvData) => handleUpdateProfile({ cvData })}
                onSaveCvDocuments={async (documents, activeData) => handleUpdateProfile({ cvData: activeData, cvDocuments: documents })}
                onConsumeCvAction={async (action, templateId) => {
                  const result = await api.users.consumeCvAction(action, templateId);
                  if (result?.success && currentUser?.id) await loadBackendUserProfile(currentUser.id);
                  return result;
                }}
                onExportCv={async (format, cvData) => {
                  const result = await api.users.exportCv(format, cvData as any);
                  if (result?.success && currentUser?.id) await loadBackendUserProfile(currentUser.id);
                  return result;
                }}
                onGenerateCvAiText={async (payload) => cvAiApi.generate(payload)}
                cvBuilderSettings={cvBuilderSettings}
                onOpenPaywall={() => setCvPaywallOpen(true)}
              />
            )}

            {/* ORGANIZED SUBSCRIPTION & SMS ALERTS PAGE */}
            {activeTab === 'alerts' && (
              <div className="max-w-5xl mx-auto px-2 sm:px-4 py-4 sm:py-6">
                <AlertsAndSubscriptionsView
                  currentUser={currentUser}
                  renewalPackages={subscriptionPackages}
                  channelAvailability={channelAvailability}
                  onUpdateProfile={currentUser ? handleUpdateProfile : undefined}
                  onOpenDepositModal={
                    currentUser
                      ? () => {
                          navigateGlobalTab('dashboard');
                        }
                      : undefined
                  }
                  onOpenSubscriptionModal={(options) => {
                    setSelectedJobTitleForSub('');
                    setSubscriptionInitialCategory(options?.category);
                    setSubscriptionInitialFeatureId(options?.featureId);
                    setSubscriptionInitialPlacement(undefined);
                    setSubscriptionInitialPackageId(options?.packageId);
                    setSubscriptionInitialOpenCheckout(false);
                    setSubscriptionModalOpen(true);
                  }}
                  onBack={() => navigateGlobalTab(currentUser ? 'dashboard' : 'jobs')}
                  onOpenUserDashboardMenu={
                    currentUser
                      ? () => {
                          navigateGlobalTab('dashboard');
                          setDashboardMenuOpen(true);
                        }
                      : undefined
                  }
                />
              </div>
            )}
          </>
        )}

      </main>

      {/* Footer with Secret 5-Click Admin Panel Trigger and Legal Links */}
      <UserGlobalQuickActions currentUser={currentUser} activeTab={activeTab} onNavigateTab={navigateGlobalTab} />
      <Footer
        onTriggerAdminClickTrick={() => setAdminLoginOpen(true)}
        onOpenSubscriptionModal={() => {
          setSelectedJobTitleForSub('');
          setSubscriptionInitialCategory(undefined);
          setSubscriptionInitialFeatureId(undefined);
          setSubscriptionInitialPlacement(undefined);
          setSubscriptionInitialPackageId(undefined);
          setSubscriptionInitialOpenCheckout(false);
          setSubscriptionModalOpen(true);
        }}
        onOpenLegalModal={(tab) => {
          setLegalModalTab(tab);
          setLegalModalOpen(true);
        }}
        whatsappEnabled={channelAvailability.whatsapp}
        subscribeCtaLabel={footerSubscribeCtaLabel}
        alertsCardConfig={normalizeFooterAlertsCard(landingConfig?.footerAlertsCard)}
        bottomShowcaseSlot={
          !showAdminView &&
          activeTab === 'jobs' &&
          isPricingReady &&
          bottomShowcaseConfig.enabled &&
          bottomShowcaseItems.length > 0 ? (
            <LandingBottomShowcase
              heading={bottomShowcaseConfig.heading}
              subtitle={bottomShowcaseConfig.subtitle}
              items={bottomShowcaseItems}
              onBuyItem={handleBuyBottomShowcaseItem}
              onViewAllPlans={() => {
                setSelectedJobTitleForSub('');
                setSubscriptionInitialCategory(undefined);
                setSubscriptionInitialFeatureId(undefined);
                setSubscriptionInitialPlacement(undefined);
                setSubscriptionInitialPackageId(undefined);
                setSubscriptionInitialOpenCheckout(false);
                setSubscriptionModalOpen(true);
              }}
            />
          ) : undefined
        }
      />

      {/* MODALS */}
      <LegalDisclaimerModal
        isOpen={legalModalOpen}
        onClose={() => setLegalModalOpen(false)}
        initialTab={legalModalTab}
      />

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingPostLoginAction(null);
        }}
        onLoginSuccess={handleLoginSuccess}
        customFormFields={customFormFields}
        existingUsers={users}
      />

      <JobDetailModal
        job={selectedJob}
        onClose={() => { setSelectedJob(null); if (typeof window !== 'undefined') { const path = window.location.pathname; const isJobDetailPath = path.startsWith('/jobs/') && !path.startsWith('/jobs/category/') && !path.startsWith('/jobs/city/') && !path.startsWith('/jobs/province/'); if (isJobDetailPath) window.history.replaceState({}, '', jobModalReturnPathRef.current || '/jobs'); else if (new URLSearchParams(window.location.search).has('jobId')) { const nextUrl = new URL(window.location.href); nextUrl.searchParams.delete('jobId'); window.history.replaceState({}, '', nextUrl.toString()); } } }}
        onApply={handleApplyClick}
        isSaved={selectedJob ? savedJobIds.includes(selectedJob.id) : false}
        onToggleSave={handleToggleSaveJob}
        onUpgrade={() => {
          setSubscriptionInitialCategory('job_posting');
          setSubscriptionInitialFeatureId('candidate_premium_membership');
          setSubscriptionInitialPlacement(undefined);
          setSubscriptionInitialPackageId(undefined);
          setSubscriptionInitialOpenCheckout(false);
          setSelectedJobTitleForSub(selectedJob?.title || '');
          setSubscriptionModalOpen(true);
        }}
      />

      <CandidateApplicationModal
        isOpen={!!applyingJob}
        onClose={() => setApplyingJob(null)}
        job={applyingJob}
        currentUser={currentUser}
        onApplicationSubmitted={handleApplicationSubmitted}
        onUpgrade={handleApplyClick}
      />

      <PremiumUpgradeModal
        isOpen={premiumUpgradeModalOpen}
        onClose={() => setPremiumUpgradeModalOpen(false)}
        jobTitle={selectedJobTitleForSub}
        customTitle={selectedGate?.title}
        customMessage={selectedGate?.message}
        featureId={selectedGate?.title?.toLowerCase().includes('early access') ? 'early_access' : 'candidate_premium_membership'}
        onUpgradeClick={() => {
          const isEarlyAccess = selectedGate?.title?.toLowerCase().includes('early access');
          setSubscriptionInitialCategory(isEarlyAccess ? 'alerts_early_access' : 'job_posting');
          setSubscriptionInitialFeatureId(isEarlyAccess ? 'early_access' : 'candidate_premium_membership');
          setSubscriptionInitialPlacement(undefined);
          setSubscriptionInitialPackageId(undefined);
          setSubscriptionInitialOpenCheckout(false);
          setPremiumUpgradeModalOpen(false);
          setSubscriptionModalOpen(true);
        }}
      />

      <SubscriptionModal
        isOpen={subscriptionModalOpen}
        onClose={() => {
          setSubscriptionModalOpen(false);
          setSubscriptionInitialCategory(undefined);
          setSubscriptionInitialFeatureId(undefined);
          setSubscriptionInitialPlacement(undefined);
          setSubscriptionInitialPackageId(undefined);
          setSubscriptionInitialDurationPresetId(undefined);
          setSubscriptionInitialOpenCheckout(false);
        }}
        onSubscribeSuccess={handleSubscribeSuccess}
        initialSelectedJobTitle={selectedJobTitleForSub}
        initialCategory={subscriptionInitialCategory}
        initialFeatureId={subscriptionInitialFeatureId}
        initialPlacement={subscriptionInitialPlacement}
        initialPackageId={subscriptionInitialPackageId}
        initialDurationPresetId={subscriptionInitialDurationPresetId}
        initialOpenCheckout={subscriptionInitialOpenCheckout}
        currentUser={currentUser}
        whatsappEnabledGlobal={channelAvailability.whatsapp}
        channelAvailability={isChannelStatusLoaded ? channelAvailability : undefined}
        onDepositWallet={handleDepositFunds}
        onNavigateToCampaigns={(placement, durationPresetId) => {
          const targetPlacement = (placement || subscriptionInitialPlacement) as import('./types/ad').AdPlacement | undefined;
          setSubscriptionModalOpen(false);
          setSubscriptionInitialPlacement(undefined);
          setSubscriptionInitialPackageId(undefined);
          setSubscriptionInitialDurationPresetId(undefined);
          setSubscriptionInitialOpenCheckout(false);
          if (currentUser) {
            setUserDashboardInitialTab('campaigns');
            setUserDashboardInitialCampaignSubTab('create');
            setUserDashboardInitialCampaignPlacement(targetPlacement);
            setUserDashboardInitialCampaignDurationPresetId(durationPresetId);
            setDashboardNavigationNonce((n) => n + 1);
            if (window.location.pathname.startsWith('/user/dashboard')) {
              window.history.replaceState({}, '', '/user/dashboard/ads-create');
            }
            setActiveTab('dashboard');
          } else {
            setPendingPostLoginAction({
              type: 'subscription_checkout',
              category: 'ads_campaigns',
              placement: targetPlacement,
              durationPresetId,
              openCheckout: true,
              jobTitle: selectedJobTitleForSub || 'Paid Advertisement'
            });
            setAuthModalOpen(true);
          }
        }}
        onRequestLoginForPackage={(packageId, category, placement, durationPresetId, priorityTier) => {
          setSubscriptionModalOpen(false);
          setSubscriptionInitialPlacement(undefined);
          setSubscriptionInitialPackageId(undefined);
          setSubscriptionInitialDurationPresetId(undefined);
          setSubscriptionInitialOpenCheckout(false);
          setPendingPostLoginAction({
            type: 'subscription_checkout',
            packageId,
            category,
            placement,
            durationPresetId,
            priorityTier,
            openCheckout: true,
            jobTitle: selectedJobTitleForSub
          });
          setAuthModalOpen(true);
        }}
        onNavigateToPostJob={(priorityTier) => {
          setSubscriptionModalOpen(false);
          setSubscriptionInitialPlacement(undefined);
          setSubscriptionInitialPackageId(undefined);
          setSubscriptionInitialDurationPresetId(undefined);
          setSubscriptionInitialOpenCheckout(false);
          if (currentUser) {
            handlePostJobClick(priorityTier);
          } else {
            setPendingPostLoginAction({
              type: 'subscription_checkout',
              category: 'job_posting',
              priorityTier,
              openCheckout: true,
              jobTitle: 'Job Posting'
            });
            setAuthModalOpen(true);
          }
        }}
        onNavigateToCv={() => {
          setSubscriptionModalOpen(false);
          setSubscriptionInitialPlacement(undefined);
          setSubscriptionInitialPackageId(undefined);
          setSubscriptionInitialDurationPresetId(undefined);
          setSubscriptionInitialOpenCheckout(false);
          setActiveTab('cv');
        }}
        onWalletPurchaseSuccess={async () => {
          if (currentUser?.id) {
            await Promise.all([
              loadBackendUserProfile(currentUser.id),
              loadBackendTransactions(currentUser.id),
              loadBackendSubscribers()
            ]);
          }
        }}
      />

      <CvDesignCheckoutModal
        isOpen={Boolean(cvDesignCheckout)}
        templateId={cvDesignCheckout?.templateId || ''}
        templateName={cvDesignCheckout?.templateName || ''}
        pricePkr={cvDesignCheckout?.pricePkr || 0}
        walletBalance={Number(currentUser?.walletBalance || 0)}
        currentUser={currentUser ? { id: currentUser.id, name: currentUser.name, email: currentUser.email, phone: currentUser.phone } : null}
        onClose={() => setCvDesignCheckout(null)}
        onComplete={async (result) => {
          if (currentUser?.id) {
            await Promise.all([
              loadBackendUserProfile(currentUser.id),
              loadBackendTransactions(currentUser.id)
            ]);
          }
          alert(result.message);
        }}
      />

      <CvPaywallModal
        isOpen={cvPaywallOpen}
        onClose={() => setCvPaywallOpen(false)}
        onUnlock={() => {
          setCvPaywallOpen(false);
          if (isAuthoritativeUserSubscribed(currentUser)) {
            setIsSubscribed(true);
          } else {
            setIsSubscribed(false);
            setSubscriptionInitialCategory('cv_career');
            setSubscriptionInitialFeatureId('cv_builder');
            setSubscriptionInitialPlacement(undefined);
            setSubscriptionInitialPackageId(undefined);
            setSubscriptionInitialOpenCheckout(false);
            setSelectedJobTitleForSub('ATS Un-Watermarked CV Export');
            setSubscriptionModalOpen(true);
          }
          if (currentUser?.id) {
            loadBackendUserProfile(currentUser.id);
          }
        }}
      />

      <AdminLoginModal
        isOpen={adminLoginOpen}
        onClose={() => setAdminLoginOpen(false)}
        onLoginSuccess={() => {
          try {
            localStorage.setItem('hybrid_admin_view_preference', 'true');
          } catch {}
          setIsAdminLoggedIn(true);
          setShowAdminView(true);
          loadBackendUserProfile();
          void loadBackendAds();
        }}
      />

      {/* Country Selection Modal (Urdu/English First-Time & Switcher) */}
      <CountrySelectionModal
        isOpen={showCountryModal}
        onClose={() => setShowCountryModal(false)}
        onSelectCountry={handleSelectCountry}
        currentSelectedCode={userSelectedCountry?.code}
        isInitialRequired={!userSelectedCountry}
      />

      {/* Pop-up Lightbox Advertisement Modal (Displays after country selection) */}
      {!showCountryModal && (
        <PopupAdModal
          ads={advertisements}
          currentPage={activeTab}
          isEnabled={isPricingReady && !isAdsLoading && campaignConfig.placementOptions.find((o) => o.id === 'popup-modal')?.isEnabled === true}
          showAdOpportunity={isPricingReady && !isAdsLoading && campaignConfig.placementOptions.find((o) => o.id === 'popup-modal')?.isEnabled === true}
          popupSettings={campaignConfig.popupSettings}
          popupAppearance={campaignConfig.popupAppearance}
          imageLayout={campaignConfig.placementImageLayouts?.['popup-modal']}
          cardSettings={campaignConfig.placementCardSettings?.['popup-modal']}
          rotationSettings={campaignConfig.placementOptions.find((o) => o.id === 'popup-modal')?.rotationSettings}
          onAdClick={handleAdClick}
          onNavigateTab={setActiveTab}
          adOpportunityDisplay={campaignConfig.adOpportunityDisplay}
          textLimits={campaignConfig.textLimits}
        />
      )}

      {/* Floating Bottom-Right Toast Notification Ad */}
      <ToastNotificationAd
        ads={advertisements}
        currentPage={activeTab}
        isEnabled={isPricingReady && !isAdsLoading && campaignConfig.placementOptions.find((o) => o.id === 'toast-float')?.isEnabled === true}
        showAdOpportunity={isPricingReady && !isAdsLoading && campaignConfig.placementOptions.find((o) => o.id === 'toast-float')?.isEnabled === true}
        imageLayout={campaignConfig.placementImageLayouts?.['toast-float']}
        cardSettings={campaignConfig.placementCardSettings?.['toast-float']}
        rotationSettings={campaignConfig.placementOptions.find((o) => o.id === 'toast-float')?.rotationSettings}
        onAdClick={handleAdClick}
        onNavigateTab={setActiveTab}
        adOpportunityDisplay={campaignConfig.adOpportunityDisplay}
        textLimits={campaignConfig.textLimits}
      />

      {/* Slide-out Notifications / Announcements Drawer */}
      <AdNotificationDrawer
        isOpen={isAdDrawerOpen}
        onClose={() => setIsAdDrawerOpen(false)}
        ads={advertisements}
        currentPage={activeTab}
        onAdClick={handleAdClick}
        onNavigateTab={setActiveTab}
        notifications={appNotifications}
        unreadCount={appUnreadNotifCount}
        isLoadingNotifications={isLoadingAppNotifs}
        isAuthenticated={Boolean(currentUser || isAdminLoggedIn)}
        onMarkAsRead={handleMarkAppNotificationRead}
        onMarkAllAsRead={handleMarkAllAppNotificationsRead}
        onNotificationAction={handleAppNotificationAction}
        onOpenAuthModal={() => setAuthModalOpen(true)}
      />

      {/* Persistent Floating WhatsApp Support & Alerts Button */}
      {isChannelStatusLoaded &&
        channelAvailability.whatsapp === true &&
        whatsAppSupportConfig.enabled === true &&
        isValidWhatsAppPhone(whatsAppSupportConfig.phoneNumber) && (
        <WhatsAppStickyButton
          config={whatsAppSupportConfig}
          onOpenLegalModal={() => setLegalModalOpen(true)}
        />
      )}

      {/* Five-tab mobile navigation for the photographic landing designs.
          Each destination reuses the existing app tabs and authentication flow. */}
      {activeTab === 'jobs' &&
        (landingDesignSystem.activeDesignId === 'design-4' || landingDesignSystem.activeDesignId === 'design-5') && (
        <nav aria-label="Mobile quick navigation" className="fixed inset-x-0 bottom-0 z-[60] grid grid-cols-5 border-t border-slate-700/80 bg-slate-950/95 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,0.35)] backdrop-blur-lg md:hidden">
          <button onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="flex min-h-12 flex-col items-center justify-center gap-1 text-[10px] font-bold text-slate-200"><span aria-hidden>⌂</span><span>Home</span></button>
          <button onClick={() => document.getElementById('jobs-section')?.scrollIntoView({ behavior: 'smooth' })} className="flex min-h-12 flex-col items-center justify-center gap-1 text-[10px] font-bold text-slate-200"><span aria-hidden>⌕</span><span>Jobs</span></button>
          <button onClick={() => setActiveTab('cv')} className="flex min-h-12 flex-col items-center justify-center gap-1 text-[10px] font-bold text-slate-200"><span aria-hidden>▤</span><span>CV Builder</span></button>
          <button onClick={() => setActiveTab('alerts')} className="flex min-h-12 flex-col items-center justify-center gap-1 text-[10px] font-bold text-slate-200"><span aria-hidden>♧</span><span>Alerts</span></button>
          <button onClick={() => currentUser ? setActiveTab('dashboard') : setAuthModalOpen(true)} className="flex min-h-12 flex-col items-center justify-center gap-1 text-[10px] font-bold text-slate-200"><span aria-hidden>☰</span><span>More</span></button>
        </nav>
      )}

    </div>
  );
}
