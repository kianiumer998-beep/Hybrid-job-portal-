import React, { useEffect, useState } from 'react';
import { 
  MapPin, 
  Building2, 
  Bookmark, 
  Clock, 
  DollarSign, 
  Send, 
  Sparkles, 
  CheckCircle2, 
  Globe, 
  Shield, 
  ChevronLeft, 
  ChevronRight, 
  ChevronsLeft, 
  ChevronsRight,
  Layers,
  Pin,
  Flame,
  Calendar,
  Zap,
  FileText,
  RefreshCw,
  Megaphone,
  Briefcase,
  ArrowRight,
  Crown
} from 'lucide-react';
import { Job, HomepagePrioritySlotConfig } from '../types/job';
import { Advertisement, FeedInlineAdSettings, BannerDimensionSettings, FeedCardAppearanceSettings, PlacementRotationConfig, PlacementImageLayoutConfig, isAdCurrentlyRunning, AdOpportunityDisplayConfig, CampaignCustomizationConfig, PlacementCardSettings } from '../types/ad';
import { getRotatedItems } from '../utils/adRotation';
import { sanitizeJobTitle, sanitizeJobCompanyName, sanitizeJobTags } from '../utils/jobSanitizer';
import { InlineFeedAd } from './ads/InlineFeedAd';

import { JobCardDesignConfig, JOB_CARD_ACCENT_STYLES, getJobCardAccentColor } from '../types/landing';


const parseJobCardDate = (value?: string, endOfDay = false): Date | null => {
  if (!value || typeof value !== 'string') return null;
  const clean = value.trim();
  if (!clean) return null;
  const dmy = clean.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]) - 1;
    const year = Number(dmy[3]);
    const parsed = new Date(year, month, day, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0);
    if (parsed.getFullYear() === year && parsed.getMonth() === month && parsed.getDate() === day) return parsed;
    return null;
  }
  const dateOnly = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]) - 1;
    const day = Number(dateOnly[3]);
    const parsed = new Date(year, month, day, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0);
    if (parsed.getFullYear() !== year || parsed.getMonth() !== month || parsed.getDate() !== day) return null;
    return parsed;
  }
  const parsed = new Date(clean);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatJobCardDate = (value?: string): string => {
  const date = parseJobCardDate(value);
  return date ? new Intl.DateTimeFormat('en-PK', { day: 'numeric', month: 'long', year: 'numeric' }).format(date) : '';
};

const getRelativeJobTime = (value: string | undefined, now: number): string => {
  const date = parseJobCardDate(value);
  if (!date) return '';
  const elapsed = now - date.getTime();
  if (elapsed < 0) return '';
  const diff = elapsed;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`;
  const years = Math.floor(months / 12);
  return `${years} year${years === 1 ? '' : 's'} ago`;
};

const getDeadlineRemaining = (value: string | undefined, now: number): string => {
  const date = parseJobCardDate(value, true);
  if (!date) return '';
  const remaining = date.getTime() - now;
  if (remaining <= 0) return 'Deadline passed';
  const totalHours = Math.floor(remaining / 3600000);
  const days = Math.floor(totalHours / 24);
  if (days > 0) return `${days} day${days === 1 ? '' : 's'} left`;
  const hours = totalHours;
  if (hours > 0) return `${hours} hour${hours === 1 ? '' : 's'} left`;
  const minutes = Math.max(1, Math.floor(remaining / 60000));
  return `${minutes} minute${minutes === 1 ? '' : 's'} left`;
};

const formatEarlyAccessCardCountdown = (endsAt: string | null | undefined, now: number): string => {
  if (!endsAt) return '';
  const remaining = new Date(endsAt).getTime() - now;
  if (!Number.isFinite(remaining) || remaining <= 0) return '';
  const totalMinutes = Math.floor(remaining / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${Math.max(1, minutes)}m`;
};

interface JobListingsProps {
  jobs: Job[];
  priorityJobs?: Job[];
  savedJobIds: string[];
  onToggleSaveJob: (jobId: string) => void;
  onSelectJob: (job: Job) => void;
  onApplyClick: (job: Job) => void;
  isSubscribed: boolean;
  currentPage?: number;
  postsPerPage?: number;
  onPageChange?: (page: number) => void;
  onPostsPerPageChange?: (postsPerPage: number) => void;
  ads?: Advertisement[];
  feedInlineSettings?: FeedInlineAdSettings;
  bannerDimensions?: BannerDimensionSettings;
  feedCardAppearance?: FeedCardAppearanceSettings;
  feedImageLayout?: PlacementImageLayoutConfig;
  feedCardSettings?: PlacementCardSettings;
  onAdClick?: (ad: Advertisement) => void;
  onNavigateTab?: (tab: 'jobs' | 'cv' | 'alerts' | 'dashboard') => void;
  jobCardDesign?: JobCardDesignConfig;
  feedRotationSettings?: PlacementRotationConfig;
  homepagePrioritySlotConfig?: HomepagePrioritySlotConfig;
  isLoading?: boolean;
  showAdOpportunity?: boolean;
  adOpportunityDisplay?: AdOpportunityDisplayConfig;
  onJobsCta?: (tierId: 'vip' | 'pinned' | 'featured' | 'urgent' | 'future') => void;
  onPaidAdCta?: (ad: Advertisement) => void;
  inlineMiniBar?: React.ReactNode;
  inlineMiniBarPosition?: 'left' | 'right';
  adTextLimits?: CampaignCustomizationConfig['textLimits'];
}

export const JobListings: React.FC<JobListingsProps> = ({
  jobs,
  priorityJobs: propPriorityJobs,
  savedJobIds,
  onToggleSaveJob,
  onSelectJob,
  onApplyClick,
  isSubscribed,
  currentPage: controlledPage,
  postsPerPage: controlledPostsPerPage,
  onPageChange,
  onPostsPerPageChange,
  ads = [],
  feedInlineSettings,
  bannerDimensions,
  feedCardAppearance,
  feedImageLayout,
  feedCardSettings,
  onAdClick,
  onNavigateTab,
  jobCardDesign,
  feedRotationSettings,
  homepagePrioritySlotConfig,
  isLoading = false,
  showAdOpportunity = true,
  adOpportunityDisplay,
  onJobsCta,
  onPaidAdCta,
  inlineMiniBar,
  inlineMiniBarPosition = 'right',
  adTextLimits
}) => {
  // Local state fallback if not controlled from parent
  const [internalPage, setInternalPage] = useState<number>(1);
  const [internalPostsPerPage, setInternalPostsPerPage] = useState<number>(10);
  const [jumpPageInput, setJumpPageInput] = useState<string>('');
  const [clockNow, setClockNow] = useState<number>(() => Date.now());
  const [feedRotationTick, setFeedRotationTick] = useState<number>(0);
  const [onlyEarlyAccessFilter, setOnlyEarlyAccessFilter] = useState<boolean>(false);

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  const feedTimedEnabled = feedRotationSettings?.enabled !== false && feedRotationSettings?.autoRotateTimed === true;
  const feedIntervalMs = Math.max(2, Math.min(120, Number(feedRotationSettings?.intervalSeconds) || 8)) * 1000;

  useEffect(() => {
    if (!feedTimedEnabled) return;
    const timer = window.setInterval(() => {
      setFeedRotationTick((prev) => prev + 1);
    }, feedIntervalMs);
    return () => window.clearInterval(timer);
  }, [feedTimedEnabled, feedIntervalMs]);

  const currentPage = controlledPage !== undefined ? controlledPage : internalPage;
  const postsPerPage = controlledPostsPerPage !== undefined ? controlledPostsPerPage : internalPostsPerPage;

  // STEP66-B.2: Default Design configuration if missing
  const design: JobCardDesignConfig = jobCardDesign || {
    layout: 'default',
    theme: { accentColor: 'emerald', borderRadius: 'xl', cardBgPreset: 'slate', density: 'normal' },
    visibility: {
      title: true, company: true, location: true, postedDate: true, description: true,
      tags: true, salary: true, jobType: true, govtBadge: true, featuredBadge: true,
      urgentBadge: true, newspaperBadge: true, pdfBadge: true, futureBadge: true,
      vipBadge: true, pinnedBadge: true, poster: true, relativePostedTime: true,
      exactPostedDate: true, deadlineDate: true, deadlineRemaining: true,
      duplicateOverrideBadge: true, saveButton: true,
      detailsButton: true, applyButton: true
    },
    labels: { saveButton: 'Save', detailsButton: 'Details', applyButton: 'Apply', cardHeading: '' },
    limits: { descriptionMaxWords: 25, maxTags: 4 }
  };

  const accentColor = getJobCardAccentColor(design.theme.accentColor);
  const accentStyles = JOB_CARD_ACCENT_STYLES[accentColor];

  // STEP66-B.1: Separate Priority Jobs and Standard Jobs (with within-tier rotation preserving strict tier hierarchy)
  const priorityList = React.useMemo(() => {
    const rawList = (Array.isArray(propPriorityJobs) && propPriorityJobs.length > 0)
      ? propPriorityJobs
      : jobs.filter(j =>
          j.priorityTier === 'vip_bundle' ||
          (j as any).activePriorityTier ||
          (j.isPinnedTop && j.featured && j.urgent)
        ).slice(0, 8);

    const resolveTier = (job: Job): 'vip' | 'pinned' | 'featured' | 'urgent' | 'future' => {
      const activeTier = (job as any).activePriorityTier;
      if (activeTier === 'vip' || activeTier === 'pinned' || activeTier === 'featured' || activeTier === 'urgent' || activeTier === 'future') {
        return activeTier;
      }
      if (job.priorityTier === 'vip_bundle') return 'vip';
      if (job.priorityTier === 'featured_top' || job.isPinnedTop) return 'pinned';
      if (job.priorityTier === 'featured' || job.featured) return 'featured';
      if (job.priorityTier === 'urgent' || job.urgent) return 'urgent';
      return 'future';
    };

    const grouped: Record<'vip' | 'pinned' | 'featured' | 'urgent' | 'future', Job[]> = {
      vip: [],
      pinned: [],
      featured: [],
      urgent: [],
      future: []
    };

    for (const j of rawList) {
      grouped[resolveTier(j)].push(j);
    }

    const orderKeys = ['vip', 'pinned', 'featured', 'urgent', 'future'] as const;
    return orderKeys.flatMap((tierKey) => {
      const mode = homepagePrioritySlotConfig?.[tierKey]?.rotateOrder || 'sequential';
      return getRotatedItems(grouped[tierKey], `priority_tier_${tierKey}`, mode);
    });
  }, [propPriorityJobs, jobs, homepagePrioritySlotConfig]);

  const availablePaidJobTier = React.useMemo(() => {
    const config = homepagePrioritySlotConfig;
    if (!config?.enabled) return null;
    const tierOrder = ['vip', 'pinned', 'featured', 'urgent', 'future'] as const;
    const enabledTiers = tierOrder.filter((tier) => config[tier]?.enabled !== false && Number(config[tier]?.maxSlots || 0) > 0);
    if (enabledTiers.length === 0) return null;
    const resolveTier = (job: Job): typeof tierOrder[number] => {
      const activeTier = (job as any).activePriorityTier;
      if (activeTier && tierOrder.includes(activeTier)) return activeTier;
      if (job.priorityTier === 'vip_bundle') return 'vip';
      if (job.priorityTier === 'featured_top' || job.isPinnedTop) return 'pinned';
      if (job.priorityTier === 'featured' || job.featured) return 'featured';
      if (job.priorityTier === 'urgent' || job.urgent) return 'urgent';
      return 'future';
    };
    const occupiedByTier = priorityList.reduce<Record<string, number>>((counts, job) => {
      const tier = resolveTier(job);
      counts[tier] = (counts[tier] || 0) + 1;
      return counts;
    }, {});
    return enabledTiers.find((tier) => (occupiedByTier[tier] || 0) < Math.max(0, Number(config[tier]?.maxSlots || 0))) || null;
  }, [homepagePrioritySlotConfig, priorityList]);

  const priorityIdsSet = React.useMemo(() => new Set(priorityList.map(j => j.id)), [priorityList]);

  // Standard jobs excluding priority slot jobs
  const standardJobs = React.useMemo(() => {
    return jobs.filter(j => !priorityIdsSet.has(j.id));
  }, [jobs, priorityIdsSet]);

  const configuredFeedAdLimit = Number(feedInlineSettings?.maxAdsPerPage ?? 3);
  const feedAdSlotLimit = Number.isInteger(configuredFeedAdLimit) ? Math.max(0, Math.min(10, configuredFeedAdLimit)) : 3;
  const activeFeedAdCount = ads.filter((ad) =>
    ad.placement === 'feed-inline' &&
    isAdCurrentlyRunning(ad) &&
    (ad.targetPages.includes('all') || ad.targetPages.includes('jobs'))
  ).length;
  const hasAvailableFeedAdSlot = activeFeedAdCount < feedAdSlotLimit;
  const feedInlineRule = adOpportunityDisplay?.adPlacements?.['feed-inline'];
  const showFeedInlineOpportunity = showAdOpportunity && feedInlineRule?.enabled !== false && (
    !feedInlineRule ||
    feedInlineRule.displayMode === 'whole_category' ||
    feedInlineRule.displayMode === 'placement_level' ||
    (feedInlineRule.displayMode === 'manual' && (feedInlineRule.showOnCategory || feedInlineRule.showOnPlacement))
  );
  const feedInlineCtaPosition: 'top' | 'bottom' = feedInlineRule?.ctaPosition === 'bottom' ? 'bottom' : 'top';
  const showFeedEachCardCta = showAdOpportunity && feedInlineRule?.enabled !== false && Boolean(
    feedInlineRule && (feedInlineRule.displayMode === 'each_card' || (feedInlineRule.displayMode === 'manual' && feedInlineRule.showOnEachCard))
  );
  const feedWithinCardCtaPosition = feedInlineRule?.withinCardCtaPosition || 'inline_heading';
  const jobTierRule = availablePaidJobTier ? adOpportunityDisplay?.jobTiers?.[availablePaidJobTier] : undefined;
  const showJobOpportunityCta = Boolean(availablePaidJobTier && onJobsCta) && jobTierRule?.enabled !== false && (
    !jobTierRule ||
    jobTierRule.displayMode === 'whole_category' ||
    jobTierRule.displayMode === 'placement_level' ||
    (jobTierRule.displayMode === 'manual' && (jobTierRule.showOnCategory || jobTierRule.showOnPlacement))
  );
  const jobTierCtaPosition: 'top' | 'bottom' = jobTierRule?.ctaPosition === 'bottom' ? 'bottom' : 'top';
  const showJobEachCardCtaForTier = (tier: string): tier is 'vip' | 'pinned' | 'featured' | 'urgent' | 'future' => {
    if (!onJobsCta) return false;
    if (tier !== 'vip' && tier !== 'pinned' && tier !== 'featured' && tier !== 'urgent' && tier !== 'future') return false;
    const rule = adOpportunityDisplay?.jobTiers?.[tier];
    if (!rule || rule.enabled === false) return false;
    return rule.displayMode === 'each_card' || (rule.displayMode === 'manual' && Boolean(rule.showOnEachCard));
  };

  const earlyAccessStandardCount = React.useMemo(
    () => standardJobs.filter((j) => j.isEarlyAccess === true).length,
    [standardJobs]
  );

  const displayedStandardJobs = React.useMemo(
    () => (onlyEarlyAccessFilter && earlyAccessStandardCount > 0
      ? standardJobs.filter((j) => j.isEarlyAccess === true)
      : standardJobs),
    [onlyEarlyAccessFilter, earlyAccessStandardCount, standardJobs]
  );

  const totalStandardJobs = displayedStandardJobs.length;
  const totalPages = Math.max(1, Math.ceil(totalStandardJobs / postsPerPage));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  const startIndex = (safePage - 1) * postsPerPage;
  const endIndex = Math.min(startIndex + postsPerPage, totalStandardJobs);
  const currentStandardJobs = displayedStandardJobs.slice(startIndex, endIndex);

  const handlePageSelect = (pageNumber: number) => {
    const targetPage = Math.min(Math.max(1, pageNumber), totalPages);
    if (onPageChange) {
      onPageChange(targetPage);
    } else {
      setInternalPage(targetPage);
    }
    const el = document.getElementById('jobs-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const getPaginationItems = () => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const items: (number | string)[] = [];
    if (safePage <= 4) {
      for (let i = 1; i <= 5; i++) items.push(i);
      items.push('...');
      items.push(totalPages);
    } else if (safePage >= totalPages - 3) {
      items.push(1);
      items.push('...');
      for (let i = totalPages - 4; i <= totalPages; i++) items.push(i);
    } else {
      items.push(1);
      items.push('...');
      items.push(safePage - 1);
      items.push(safePage);
      items.push(safePage + 1);
      items.push('...');
      items.push(totalPages);
    }
    return items;
  };

  // Card renderer helper function
  const renderJobCard = (job: Job, index: number, isPriorityCard: boolean = false) => {
    const isSaved = savedJobIds.includes(job.id);
    const cleanTitle = sanitizeJobTitle(job.title);
    const cleanCompany = sanitizeJobCompanyName(job.company);
    const cleanTags = sanitizeJobTags(job.tags);

    const postedDateCandidates = [job.postedAt, job.datePosted, job.createdAt];
    const postedTimeSource = postedDateCandidates.find((value) => !!value && !!parseJobCardDate(value)) || '';
    // Prefer a timestamp with a time component for accurate 'X minutes ago' labels.
    // Scraper records may expose the source date as datePosted, while some records
    // store postedAt as date-only; createdAt is the precise fallback when available.
    const relativeTimeSource =
      postedDateCandidates.find((value) => !!value && /T|\d{1,2}:\d{2}/.test(value) && !!parseJobCardDate(value)) ||
      [job.createdAt, job.postedAt, job.datePosted].find((value) => !!value && !!parseJobCardDate(value)) ||
      postedTimeSource;
    const relativePostedTime = getRelativeJobTime(relativeTimeSource, clockNow);
    const exactPostedDate = formatJobCardDate(postedTimeSource);
    const deadlineDisplayDate = formatJobCardDate(job.deadlineDate);
    const deadlineRemaining = getDeadlineRemaining(job.deadlineDate, clockNow);
    const posterLabel = job.sourceType === 'admin_created' || job.isAdminCreated
      ? 'Admin'
      : job.sourceType === 'scraped' || job.isScraped
        ? (job.scraperSourceName || 'Scraper source')
        : 'Employer';

    const rawActiveTier = String((job as any).activePriorityTier || '').toLowerCase();
    const activeTier = rawActiveTier === 'vip' || rawActiveTier === 'pinned' || rawActiveTier === 'featured' || rawActiveTier === 'urgent' || rawActiveTier === 'future'
      ? rawActiveTier
      : rawActiveTier === 'vip_bundle' || job.priorityTier === 'vip_bundle'
        ? 'vip'
        : rawActiveTier === 'featured_top' || job.priorityTier === 'featured_top' || job.isPinnedTop
          ? 'pinned'
          : rawActiveTier === 'featured' || job.priorityTier === 'featured' || job.featured
            ? 'featured'
            : rawActiveTier === 'urgent' || job.priorityTier === 'urgent' || job.urgent
              ? 'urgent'
              : rawActiveTier === 'future' || job.isFutureJob || isPriorityCard
                ? 'future'
                : 'standard';

    let cardBgStyle = 'bg-slate-900/90 border border-slate-800/90 hover:border-emerald-500/50 hover:shadow-emerald-500/10';
    let tierBadgeText = '';
    let tierBadgeStyle = '';

    const isEarlyAccessJob = job.isEarlyAccess === true;
    const isPaidPriorityCard = activeTier !== 'standard' || (isPriorityCard && Boolean(job.isFutureJob));
    const paidPalettePreset = (design.theme.paidTierThemes as any)?.[activeTier] || 'vibrant';
    const paidPalettePresets: Record<string, { card: string; badge: string; action: string; apply: string }> = {
      vibrant: { card: 'bg-gradient-to-br from-[#fff4f2] via-[#f7f2ff] to-[#eaf3ff] border border-slate-300 shadow-lg shadow-slate-900/10', badge: 'from-slate-100 to-white border-slate-300 text-slate-800', action: 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50', apply: 'from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700' },
      emerald: { card: 'bg-gradient-to-br from-[#effcf5] via-[#e3f7eb] to-[#d5f0df] border border-emerald-300 shadow-lg shadow-emerald-900/10', badge: 'from-emerald-100 to-white border-emerald-300 text-emerald-900', action: 'border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-50', apply: 'from-emerald-700 to-green-600 hover:from-emerald-800 hover:to-green-700' },
      gold: { card: 'bg-gradient-to-br from-[#fffbed] via-[#fff4cf] to-[#f8e7a9] border border-amber-300 shadow-lg shadow-amber-900/10', badge: 'from-amber-100 to-white border-amber-300 text-amber-950', action: 'border-amber-300 bg-white text-amber-950 hover:bg-amber-50', apply: 'from-amber-600 to-yellow-500 hover:from-amber-700 hover:to-yellow-600' },
      forest: { card: 'bg-gradient-to-br from-[#eff8ef] via-[#e0efdf] to-[#d1e6d0] border border-green-300 shadow-lg shadow-green-900/10', badge: 'from-green-100 to-white border-green-300 text-green-950', action: 'border-green-300 bg-white text-green-950 hover:bg-green-50', apply: 'from-green-800 to-emerald-700 hover:from-green-900 hover:to-emerald-800' },
      ocean: { card: 'bg-gradient-to-br from-[#f0fbff] via-[#e8f7fb] to-[#dceff2] border border-cyan-300 shadow-lg shadow-cyan-900/10', badge: 'from-cyan-100 to-white border-cyan-300 text-cyan-950', action: 'border-cyan-300 bg-white text-cyan-950 hover:bg-cyan-50', apply: 'from-cyan-700 to-teal-600 hover:from-cyan-800 hover:to-teal-700' },
      royal: { card: 'bg-gradient-to-br from-[#fffaf0] via-[#fff6e5] to-[#f5e9d2] border border-violet-300 shadow-lg shadow-violet-900/10', badge: 'from-violet-100 to-amber-100 border-violet-300 text-violet-950', action: 'border-violet-300 bg-white text-violet-950 hover:bg-violet-50', apply: 'from-violet-700 to-amber-600 hover:from-violet-800 hover:to-amber-700' },
      sunset: { card: 'bg-gradient-to-br from-[#fff5ed] via-[#ffeadb] to-[#f8d9c3] border border-orange-300 shadow-lg shadow-orange-900/10', badge: 'from-orange-100 to-white border-orange-300 text-orange-950', action: 'border-orange-300 bg-white text-orange-950 hover:bg-orange-50', apply: 'from-orange-600 to-rose-600 hover:from-orange-700 hover:to-rose-700' },
      rose: { card: 'bg-gradient-to-br from-[#fff5f7] via-[#ffebef] to-[#f7dce4] border border-rose-300 shadow-lg shadow-rose-900/10', badge: 'from-rose-100 to-white border-rose-300 text-rose-950', action: 'border-rose-300 bg-white text-rose-950 hover:bg-rose-50', apply: 'from-rose-700 to-pink-600 hover:from-rose-800 hover:to-pink-700' },
      lavender: { card: 'bg-gradient-to-br from-[#faf6ff] via-[#f1eaff] to-[#e6dcf8] border border-purple-300 shadow-lg shadow-purple-900/10', badge: 'from-purple-100 to-white border-purple-300 text-purple-950', action: 'border-purple-300 bg-white text-purple-950 hover:bg-purple-50', apply: 'from-purple-700 to-indigo-600 hover:from-purple-800 hover:to-indigo-700' },
      graphite: { card: 'bg-gradient-to-br from-white via-slate-50 to-slate-100 border border-slate-300 shadow-lg shadow-slate-900/10', badge: 'from-slate-100 to-white border-slate-300 text-slate-900', action: 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50', apply: 'from-slate-700 to-slate-600 hover:from-slate-800 hover:to-slate-700' },
      sage_glow: { card: 'bg-gradient-to-br from-white via-[#f4faf5] to-[#e7f3e9] border border-[#a8cdb0] shadow-lg shadow-emerald-900/10', badge: 'from-emerald-50 to-white border-emerald-200 text-emerald-900', action: 'border-emerald-200 bg-white text-emerald-900 hover:bg-emerald-50', apply: 'from-emerald-700 to-green-600 hover:from-emerald-800 hover:to-green-700' },
      mint_professional: { card: 'bg-gradient-to-br from-white via-[#f1fbf8] to-[#e0f4ed] border border-[#9dcfc0] shadow-lg shadow-teal-900/10', badge: 'from-teal-50 to-white border-teal-200 text-teal-900', action: 'border-teal-200 bg-white text-teal-900 hover:bg-teal-50', apply: 'from-teal-700 to-emerald-600 hover:from-teal-800 hover:to-emerald-700' },
      pearl_emerald: { card: 'bg-gradient-to-br from-white via-[#f8fcf8] to-[#e9f5ec] border border-[#8fc7a0] shadow-lg shadow-green-900/10', badge: 'from-green-50 to-white border-green-200 text-green-900', action: 'border-green-200 bg-white text-green-900 hover:bg-green-50', apply: 'from-green-700 to-emerald-600 hover:from-green-800 hover:to-emerald-700' },
      arctic_slate: { card: 'bg-gradient-to-br from-white via-[#f7fafc] to-[#eaf1f6] border border-[#b8c9d6] shadow-lg shadow-slate-900/10', badge: 'from-slate-100 to-white border-slate-300 text-slate-800', action: 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50', apply: 'from-slate-700 to-emerald-600 hover:from-slate-800 hover:to-emerald-700' },
      site_background: { card: 'bg-transparent border border-emerald-300/70 shadow-lg shadow-slate-900/10', badge: 'from-white/80 to-white/60 border-emerald-300 text-emerald-900', action: 'border-emerald-300 bg-white/80 text-emerald-900 hover:bg-emerald-50', apply: 'from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700' }
    };
    const paidPalette = paidPalettePresets[paidPalettePreset] || paidPalettePresets.vibrant;
    const paidPaletteAccentColors: Record<string, string> = {
      vibrant: '#0f9f78', emerald: '#059669', gold: '#b88918', forest: '#27834a',
      emerald_teal: '#10B981', royal_blue: '#3B82F6', amber_gold: '#F59E0B',
      violet_purple: '#8B5CF6', electric_cyan: '#06B6D4', rose_crimson: '#F43F5E',
      ocean: '#0e879e', royal: '#7651b5', sunset: '#c66b35', rose: '#c45a76',
      lavender: '#8060b0', graphite: '#64748b', sage_glow: '#368653',
      mint_professional: '#258b78', pearl_emerald: '#16834f', arctic_slate: '#527286', site_background: '#0f9f78'
    };
    const paidAccentColor = paidPalettePreset === 'custom'
      ? ((design.theme.paidTierAccentColors as any)?.[activeTier] || '#059669')
      : (paidPaletteAccentColors[paidPalettePreset] || paidPaletteAccentColors.vibrant);
    const paidAccentSoft = (hex: string, alpha: number) => {
      const clean = /^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : '059669';
      const value = parseInt(clean, 16);
      return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
    };
    const mixCustomColor = (hex: string, amount: number) => {
      const normalized = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#e8f5ed';
      const rgb = [1, 3, 5].map((offset) => parseInt(normalized.slice(offset, offset + 2), 16));
      return '#' + rgb.map((channel) => Math.round(channel + (255 - channel) * (amount / 100)).toString(16).padStart(2, '0')).join('');
    };
    const isDarkPaidPalette = ['emerald_teal','royal_blue','amber_gold','violet_purple','electric_cyan','rose_crimson'].includes(paidPalettePreset);
    const paidTopBarStyle = isPaidPriorityCard
      ? { background: `linear-gradient(90deg, ${paidAccentColor}, ${mixCustomColor(paidAccentColor, 28)})` }
      : undefined;
    const paidSectionStyle = isPaidPriorityCard
      ? { backgroundColor: paidAccentSoft(paidAccentColor, 0.12), borderColor: paidAccentSoft(paidAccentColor, 0.42), color: isDarkPaidPalette ? '#CBD5E1' : undefined }
      : undefined;
    const paidMetaTextStyle = isPaidPriorityCard ? { color: isDarkPaidPalette ? '#94A3B8' : '#334155' } : undefined;
    const paidCompactDescriptionStyle = isPaidPriorityCard ? { color: isDarkPaidPalette ? '#E2E8F0' : '#334155' } : undefined;
    const paidDeadlineStyle = isPaidPriorityCard
      ? { color: deadlineRemaining === 'Deadline passed' ? (isDarkPaidPalette ? '#F87171' : '#be123c') : (isDarkPaidPalette ? '#CBD5E1' : '#9a3412'), fontWeight: 700 as const }
      : undefined;
    const paidStatusBadgeStyle = (tone: 'vip' | 'pinned' | 'featured' | 'urgent' | 'future' | 'override' | 'govt' | 'pdf' | 'news') => {
      const tones: Record<string, { backgroundColor: string; color: string; borderColor: string }> = {
        vip: { backgroundColor: '#fef3c7', color: '#78350f', borderColor: '#d97706' },
        pinned: { backgroundColor: '#dbeafe', color: '#1e40af', borderColor: '#60a5fa' },
        featured: { backgroundColor: '#f3e8ff', color: '#6b21a8', borderColor: '#c084fc' },
        urgent: { backgroundColor: '#ffe4e6', color: '#9f1239', borderColor: '#fb7185' },
        future: { backgroundColor: '#cffafe', color: '#155e75', borderColor: '#67e8f9' },
        override: { backgroundColor: '#fee2e2', color: '#991b1b', borderColor: '#f87171' },
        govt: { backgroundColor: '#fef3c7', color: '#854d0e', borderColor: '#fbbf24' },
        pdf: { backgroundColor: '#e0e7ff', color: '#3730a3', borderColor: '#818cf8' },
        news: { backgroundColor: '#ffedd5', color: '#9a3412', borderColor: '#fdba74' }
      };
      if (isDarkPaidPalette) return { backgroundColor: paidAccentSoft(paidAccentColor, 0.15), color: ({emerald_teal:'#34D399',royal_blue:'#60A5FA',amber_gold:'#FBBF24',violet_purple:'#A78BFA',electric_cyan:'#22D3EE',rose_crimson:'#FB7185'} as Record<string,string>)[paidPalettePreset], borderColor: paidAccentSoft(paidAccentColor, 0.4) };
      return isPaidPriorityCard ? tones[tone] : undefined;
    };
    const customPaidBg = (design.theme.paidTierCustomColors as any)?.[activeTier] || '#e8f5ed';
    const customPaidAccent = (design.theme.paidTierAccentColors as any)?.[activeTier] || '#059669';
    const customGradientStrength = Math.max(0, Math.min(100, Number((design.theme.paidTierGradientStrength as any)?.[activeTier] ?? 35)));
    const getContrastText = (hex: string) => {
      const normalized = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#059669';
      const rgb = [1, 3, 5].map((offset) => parseInt(normalized.slice(offset, offset + 2), 16) / 255).map((value) => value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4));
      return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] > 0.42 ? '#172033' : '#ffffff';
    };
    const customAccentText = getContrastText(customPaidAccent);
    const paidPresetSurfaces: Record<string, { start: string; middle: string; end: string; border: string; text: string; muted: string }> = {
      vibrant: { start: '#ffffff', middle: '#fbf8ff', end: '#f2f7ff', border: '#cbd5e1', text: '#172033', muted: '#526174' },
      emerald: { start: '#fbfffc', middle: '#f1fbf4', end: '#e5f6eb', border: '#a8d8b7', text: '#173b2b', muted: '#496957' },
      gold: { start: '#fffefa', middle: '#fffbee', end: '#fff5d8', border: '#e6d39a', text: '#493914', muted: '#75613a' },
      forest: { start: '#fcfffb', middle: '#f3faf0', end: '#e7f4e2', border: '#b5d3aa', text: '#203d25', muted: '#526b55' },
      ocean: { start: '#fcfeff', middle: '#f0f9fb', end: '#e3f3f6', border: '#acd4dc', text: '#173b46', muted: '#4e6c75' },
      royal: { start: '#fffefe', middle: '#faf6ff', end: '#f0e9fa', border: '#d0bce4', text: '#39264d', muted: '#685678' },
      sunset: { start: '#fffefd', middle: '#fff7f0', end: '#ffede0', border: '#edc1a4', text: '#4b2c1c', muted: '#79543e' },
      rose: { start: '#fffefe', middle: '#fff7f9', end: '#fcecf1', border: '#e7bdcb', text: '#4a2633', muted: '#795363' },
      lavender: { start: '#fffefe', middle: '#faf7ff', end: '#f1eafd', border: '#d0c0e8', text: '#38284d', muted: '#665777' },
      graphite: { start: '#ffffff', middle: '#f8fafc', end: '#edf2f7', border: '#c8d1dc', text: '#202b38', muted: '#596675' },
      sage_glow: { start: '#ffffff', middle: '#f4faf5', end: '#e7f3e9', border: '#a8cdb0', text: '#183a28', muted: '#4d6655' },
      mint_professional: { start: '#ffffff', middle: '#f1fbf8', end: '#e0f4ed', border: '#9dcfc0', text: '#173d35', muted: '#4b6962' },
      pearl_emerald: { start: '#ffffff', middle: '#f8fcf8', end: '#e9f5ec', border: '#8fc7a0', text: '#173b2b', muted: '#496957' },
      arctic_slate: { start: '#ffffff', middle: '#f7fafc', end: '#eaf1f6', border: '#b8c9d6', text: '#202f3c', muted: '#586a78' },
      site_background: { start: 'transparent', middle: 'transparent', end: 'transparent', border: '#86c9a5', text: '#172033', muted: '#526174' },
      emerald_teal: { start: '#0D2622', middle: '#0D2622', end: '#101920', border: 'rgba(16, 185, 129, 0.35)', text: '#F8FAFC', muted: '#94A3B8' },
      royal_blue: { start: '#0F1E36', middle: '#0F1E36', end: '#101920', border: 'rgba(59, 130, 246, 0.35)', text: '#F8FAFC', muted: '#94A3B8' },
      amber_gold: { start: '#291D12', middle: '#291D12', end: '#101920', border: 'rgba(245, 158, 11, 0.35)', text: '#F8FAFC', muted: '#94A3B8' },
      violet_purple: { start: '#1E1633', middle: '#1E1633', end: '#11151C', border: 'rgba(139, 92, 246, 0.35)', text: '#F8FAFC', muted: '#94A3B8' },
      electric_cyan: { start: '#0D252C', middle: '#0D252C', end: '#11151C', border: 'rgba(6, 182, 212, 0.35)', text: '#F8FAFC', muted: '#94A3B8' },
      rose_crimson: { start: '#2B131D', middle: '#2B131D', end: '#11151C', border: 'rgba(244, 63, 94, 0.35)', text: '#F8FAFC', muted: '#94A3B8' }
    };
    const paidSurface = paidPresetSurfaces[paidPalettePreset] || paidPresetSurfaces.vibrant;
    const paidDescriptionStyle = isPaidPriorityCard
      ? { color: isDarkPaidPalette ? '#E2E8F0' : paidPalettePreset === 'custom' ? paidAccentSoft(customPaidAccent, 0.82) : paidSurface.muted }
      : undefined;
    const paidTierBadgeTextColors: Record<string, string> = { emerald_teal: '#34D399', royal_blue: '#60A5FA', amber_gold: '#FBBF24', violet_purple: '#A78BFA', electric_cyan: '#22D3EE', rose_crimson: '#FB7185' };
    const paidTierBadgeInlineStyle = isPaidPriorityCard && isDarkPaidPalette
      ? { background: `linear-gradient(90deg, ${paidAccentSoft(paidAccentColor, 0.28)}, ${paidAccentSoft(paidAccentColor, 0.12)})`, borderColor: paidAccentSoft(paidAccentColor, 0.65), color: paidTierBadgeTextColors[paidPalettePreset] }
      : undefined;
    const paidCardInlineStyle = isPaidPriorityCard
      ? paidPalettePreset === 'site_background'
        ? { backgroundColor: 'transparent', backgroundImage: 'none', borderColor: paidSurface.border, color: paidSurface.text }
        : paidPalettePreset === 'custom'
        ? {
            backgroundImage: `linear-gradient(135deg, ${mixCustomColor(customPaidBg, 88 - customGradientStrength * 0.12)}, ${mixCustomColor(customPaidBg, 96 - customGradientStrength * 0.12)})`,
            backgroundColor: mixCustomColor(customPaidBg, 92 - customGradientStrength * 0.12),
            borderColor: customPaidAccent,
            color: getContrastText(mixCustomColor(customPaidBg, 90))
          }
        : {
            backgroundImage: `linear-gradient(135deg, ${paidSurface.start}, ${paidSurface.middle} 55%, ${paidSurface.end})`,
            backgroundColor: paidSurface.middle,
            borderColor: paidSurface.border,
            color: paidSurface.text
          }
      : undefined;
    const paidPrimaryTextStyle = isPaidPriorityCard
      ? { color: paidPalettePreset === 'custom' ? getContrastText(mixCustomColor(customPaidBg, 90)) : paidSurface.text }
      : undefined;
    const paidMutedTextStyle = isPaidPriorityCard
      ? { color: paidPalettePreset === 'custom' ? paidAccentSoft(customPaidAccent, 0.82) : paidSurface.muted }
      : undefined;
    const paidActionInlineStyle = isPaidPriorityCard && (paidPalettePreset === 'custom' || ['emerald_teal','royal_blue','amber_gold','violet_purple','electric_cyan','rose_crimson'].includes(paidPalettePreset))
      ? { borderColor: paidPalettePreset === 'custom' ? customPaidAccent : paidAccentColor, color: paidPalettePreset === 'custom' ? customAccentText : '#E2E8F0', backgroundColor: paidPalettePreset === 'custom' ? undefined : 'rgba(30, 41, 59, 0.9)' }
      : undefined;
    const paidApplyInlineStyle = isPaidPriorityCard && (paidPalettePreset === 'custom' || ['emerald_teal','royal_blue','amber_gold','violet_purple','electric_cyan','rose_crimson'].includes(paidPalettePreset))
      ? { background: paidPalettePreset === 'custom' ? customPaidAccent : `linear-gradient(90deg, ${paidAccentColor}, ${({emerald_teal:'#059669',royal_blue:'#2563EB',amber_gold:'#D97706',violet_purple:'#7C3AED',electric_cyan:'#0891B2',rose_crimson:'#E11D48'} as Record<string,string>)[paidPalettePreset]})`, color: '#FFFFFF', borderColor: paidPalettePreset === 'custom' ? customPaidAccent : paidAccentColor }
      : undefined;
    const priorityActionTone = paidPalette.action;
    const priorityApplyTone = paidPalette.apply;
    const earlyAccessCountdown = isEarlyAccessJob ? formatEarlyAccessCardCountdown(job.earlyAccessEndsAt, clockNow) : '';

    if (activeTier === 'vip' || job.priorityTier === 'vip_bundle') {
      cardBgStyle = 'bg-[#39290f] border-2 border-amber-300 shadow-xl shadow-amber-500/25 ring-1 ring-amber-300/20 hover:border-amber-200 hover:shadow-amber-400/30';
      if (design.visibility.vipBadge !== false) {
        tierBadgeText = '👑 VIP ULTIMATE PLACEMENT';
        tierBadgeStyle = 'from-amber-500/30 via-amber-500/20 to-slate-900 border-amber-400/80 text-amber-300';
      }
    } else if (activeTier === 'pinned' || job.isPinnedTop || job.priorityTier === 'featured_top') {
      cardBgStyle = 'bg-[#172d49] border-2 border-blue-300 shadow-xl shadow-blue-500/25 ring-1 ring-blue-300/20 hover:border-blue-200 hover:shadow-blue-400/30';
      if (design.visibility.pinnedBadge !== false) {
        tierBadgeText = '📌 PINNED TOP PLACEMENT';
        tierBadgeStyle = 'from-blue-500/30 via-blue-500/20 to-slate-900 border-blue-400/80 text-blue-300';
      }
    } else if (activeTier === 'featured' || job.featured || job.priorityTier === 'featured') {
      cardBgStyle = 'bg-[#301747] border-2 border-fuchsia-300 shadow-xl shadow-purple-500/30 ring-1 ring-fuchsia-300/25 hover:border-fuchsia-200 hover:shadow-fuchsia-400/35';
      if (design.visibility.featuredBadge !== false) {
        tierBadgeText = '⭐ FEATURED PLACEMENT';
        tierBadgeStyle = 'from-purple-500/30 via-purple-500/20 to-slate-900 border-purple-400/80 text-purple-300';
      }
    } else if (activeTier === 'urgent' || job.urgent) {
      cardBgStyle = 'bg-[#3b1925] border-2 border-rose-300 shadow-xl shadow-rose-500/30 ring-1 ring-rose-300/25 hover:border-rose-200 hover:shadow-rose-400/35';
      if (design.visibility.urgentBadge !== false) {
        tierBadgeText = '🔥 URGENT HIRING PLACEMENT';
        tierBadgeStyle = 'from-rose-500/30 via-rose-500/20 to-slate-900 border-rose-400/80 text-rose-300';
      }
    } else if (activeTier === 'future' || (isPriorityCard && job.isFutureJob)) {
      cardBgStyle = 'bg-[#20264b] border-2 border-indigo-300 shadow-xl shadow-indigo-500/25 ring-1 ring-indigo-300/20 hover:border-indigo-200 hover:shadow-indigo-400/30';
      if (design.visibility.futureBadge !== false) {
        tierBadgeText = '🚀 ADVANCE INTAKE PLACEMENT';
        tierBadgeStyle = 'from-indigo-500/30 via-indigo-500/20 to-slate-900 border-indigo-400/80 text-indigo-300';
      }
    } else if (isEarlyAccessJob) {
      cardBgStyle = 'bg-gradient-to-b from-emerald-500/12 via-emerald-950/15 to-slate-900 border-2 border-emerald-500/50 shadow-lg shadow-emerald-500/10 hover:border-emerald-400';
    }

    if (isPaidPriorityCard) {
      cardBgStyle = paidPalette.card;
      if (tierBadgeText) tierBadgeStyle = paidPalette.badge;
    }

    // Apply design theme overrides
    const borderRadiusClass = design.theme.borderRadius === 'none' ? 'rounded-none' : design.theme.borderRadius === 'md' ? 'rounded-md' : design.theme.borderRadius === 'xl' ? 'rounded-xl' : 'rounded-3xl';
  const densityPadding = isPaidPriorityCard ? 'p-3 sm:p-4' : design.theme.density === 'compact' ? 'p-2 sm:p-3.5' : design.theme.density === 'spacious' ? 'p-4 sm:p-7' : 'p-2 sm:p-5';
  const paidCardRadius = isPaidPriorityCard ? 'rounded-xl sm:rounded-2xl' : borderRadiusClass;
    
    if (design.theme.cardBgPreset === 'glass' && !isPaidPriorityCard) {
      cardBgStyle = `bg-slate-950/40 backdrop-blur-md border border-white/10 ${accentStyles.hoverBorder}`;
    } else if (design.theme.cardBgPreset === 'gradient' && !tierBadgeText && !isEarlyAccessJob && !isPaidPriorityCard) {
      cardBgStyle = `bg-gradient-to-br from-slate-900 via-slate-900 ${accentStyles.gradientEnd} border border-slate-800 ${accentStyles.hoverBorder}`;
    }

    const description = job.description || '';
    const words = description.split(' ');
    const shortDesc = words.slice(0, design.limits.descriptionMaxWords || 25).join(' ') + (words.length > (design.limits.descriptionMaxWords || 25) ? '...' : '');

    // DESIGN 2: COMPACT MODERN
    if (design.layout === 'compact' || design.layout === 'editorial') {
        return (
            <div
              key={job.id ? `${job.id}-${index}` : `job-${index}`}
              className={`group relative overflow-hidden ${paidCardRadius} ${densityPadding} shadow-xl transition-all duration-300 hover:-translate-y-0.5 ${design.layout === 'editorial' ? 'flex flex-col lg:flex-row lg:items-center lg:gap-6' : 'flex flex-col justify-between'} ${cardBgStyle}`}
              style={paidCardInlineStyle}
            >
               {isPaidPriorityCard && <div className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full blur-3xl opacity-20" style={{ backgroundColor: paidAccentColor }} />}
        {isPaidPriorityCard && <div className="absolute inset-x-0 top-0 h-1.5" style={paidTopBarStyle} />}
               <div className={design.layout === 'editorial' ? 'min-w-0 flex-1 space-y-1.5' : 'space-y-1.5'}>
                    {isEarlyAccessJob && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-black text-emerald-200">
                        <span className="inline-flex items-center gap-1">
                          <Crown className="h-3 w-3 text-emerald-300 shrink-0" />
                          <span>Early Access Exclusive</span>
                        </span>
                        {earlyAccessCountdown && (
                          <span className="font-mono tabular-nums text-[9px] text-emerald-300">Public in {earlyAccessCountdown}</span>
                        )}
                      </div>
                    )}
                    <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                            {design.visibility.title && (
                                <h3 
                                    onClick={() => onSelectJob(job)}
                                    className={`text-sm sm:text-base font-bold ${isPaidPriorityCard ? 'group-hover:opacity-80' : 'text-white group-hover:text-emerald-400'} transition-colors cursor-pointer leading-tight line-clamp-1`}
                                    style={paidPrimaryTextStyle}
                                >
                                    {cleanTitle}
                                </h3>
                            )}
                            {design.visibility.company && (
                                <div className="flex items-center space-x-1 mt-0.5">
                                    <span className={`text-[10px] sm:text-xs ${isPaidPriorityCard ? '' : 'text-slate-400'} font-medium truncate`}
                                    style={paidMutedTextStyle}>{cleanCompany}</span>
                                </div>
                            )}
                        </div>
                        {design.visibility.saveButton && (
                            <button
                                onClick={() => onToggleSaveJob(job.id)}
                                className={`p-1.5 rounded-lg transition-all shrink-0 cursor-pointer ${isSaved ? 'bg-emerald-500 text-slate-950' : isPaidPriorityCard ? 'bg-white/80 text-slate-700 border border-slate-200 hover:bg-white' : 'bg-slate-800/80 text-slate-400'}`}
                            >
                                <Bookmark className="w-3 h-3 fill-current" />
                            </button>
                        )}
                    </div>

                    <div className="flex flex-wrap gap-1 items-center empty:hidden">
                        {design.visibility.salary && (
                             <span style={isPaidPriorityCard ? paidSectionStyle : undefined} className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${isPaidPriorityCard ? 'text-slate-900' : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'}`}>{job.salary}</span>
                        )}
                        {design.visibility.jobType && (
                             <span style={isPaidPriorityCard ? paidSectionStyle : undefined} className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${isPaidPriorityCard ? 'text-slate-700' : 'text-slate-300 bg-slate-800 border-slate-700'}`}>{job.jobType}</span>
                        )}
                        {design.visibility.location && job.city && (
                             <span className={`text-[10px] font-medium ${isPaidPriorityCard ? '' : 'text-slate-400'} flex items-center gap-1`}
                             style={paidMutedTextStyle}>
                                 <MapPin className="w-2.5 h-2.5" />
                                 {job.city}
                             </span>
                        )}
                        {design.visibility.postedDate && (
                             <span className={`text-[10px] font-medium flex items-center gap-1 ${isPaidPriorityCard ? '' : 'text-slate-500'}`} style={paidMetaTextStyle}>
                                 <Clock className="w-2.5 h-2.5" />
                                 {design.visibility.relativePostedTime !== false && relativePostedTime ? relativePostedTime : design.visibility.exactPostedDate !== false ? exactPostedDate : ''}
                             </span>
                        )}
                    </div>
                    {(design.visibility.poster !== false || design.visibility.relativePostedTime !== false || design.visibility.exactPostedDate !== false || design.visibility.deadlineDate !== false || design.visibility.deadlineRemaining !== false) && (
                      <div className={`flex flex-wrap gap-x-2 gap-y-1 text-[9px] sm:text-[10px] ${isPaidPriorityCard ? 'text-slate-700' : 'text-slate-500'} empty:hidden`} style={paidMetaTextStyle}>
                        {design.visibility.poster !== false && <span>Posted by: {posterLabel}</span>}
                        {design.visibility.postedDate === false && design.visibility.relativePostedTime !== false && relativePostedTime && <span>{relativePostedTime}</span>}
                        {design.visibility.postedDate === false && design.visibility.exactPostedDate !== false && exactPostedDate && <span>{exactPostedDate}</span>}
                        {design.visibility.deadlineDate !== false && deadlineDisplayDate && <span>Deadline: {deadlineDisplayDate}</span>}
                        {design.visibility.deadlineRemaining !== false && deadlineRemaining && <span className={deadlineRemaining === 'Deadline passed' ? (isPaidPriorityCard ? 'font-bold' : 'text-rose-400') : (isPaidPriorityCard ? 'font-bold' : 'text-amber-400')} style={paidDeadlineStyle}>{deadlineRemaining}</span>}
                      </div>
                    )}

                    {/* Status Badges in Compact */}
                    <div className="flex flex-wrap gap-1 empty:hidden">
                        {(design.visibility.vipBadge !== false) && (activeTier === 'vip' || job.priorityTier === 'vip_bundle') && (
                          <span style={paidStatusBadgeStyle('vip')} className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${isPaidPriorityCard ? '' : 'bg-amber-500/20 text-amber-300 border-amber-500/40'}`}>VIP</span>
                        )}
                        {(design.visibility.pinnedBadge !== false) && (activeTier === 'pinned' || job.isPinnedTop || job.priorityTier === 'featured_top') && (
                          <span style={paidStatusBadgeStyle('pinned')} className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${isPaidPriorityCard ? '' : 'bg-blue-500/20 text-blue-300 border-blue-500/40'}`}>Pinned</span>
                        )}
                        {(design.visibility.featuredBadge !== false) && (activeTier === 'featured' || (job.featured && !job.isPinnedTop && job.priorityTier !== 'featured_top' && job.priorityTier !== 'vip_bundle') || job.priorityTier === 'featured') && (
                          <span style={paidStatusBadgeStyle('featured')} className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${isPaidPriorityCard ? '' : 'bg-purple-500/20 text-purple-300 border-purple-500/40'}`}>Featured</span>
                        )}
                        {design.visibility.duplicateOverrideBadge !== false && job.isDuplicateOverride && (
                          <span style={paidStatusBadgeStyle('override')} className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${isPaidPriorityCard ? '' : 'bg-red-500/20 text-red-300 border-red-500/40'}`}>Override</span>
                        )}
                        {design.visibility.govtBadge && job.isGovtJob && (
                          <span style={paidStatusBadgeStyle('govt')} className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${isPaidPriorityCard ? '' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'}`}>Govt</span>
                        )}
                        {design.visibility.pdfBadge && job.isPdfScraped && (
                          <span style={paidStatusBadgeStyle('pdf')} className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${isPaidPriorityCard ? '' : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/35'}`}>PDF</span>
                        )}
                        {design.visibility.newspaperBadge && job.isNewspaperAd && (
                          <span style={paidStatusBadgeStyle('news')} className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${isPaidPriorityCard ? '' : 'bg-orange-500/20 text-orange-300 border-orange-500/40'}`}>News</span>
                        )}
                        {design.visibility.futureBadge && job.isFutureJob && (
                          <span style={paidStatusBadgeStyle('future')} className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${isPaidPriorityCard ? '' : 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'}`}>Future</span>
                        )}
                    </div>

                    {design.visibility.description && description && (
                         <p
                             className={`text-[10px] sm:text-xs ${isPaidPriorityCard ? '' : 'text-slate-400'} line-clamp-2 leading-snug`}
                             style={paidCompactDescriptionStyle}
                         >
                             {shortDesc}
                         </p>
                    )}

                    {design.visibility.tags && cleanTags.length > 0 && (
                       <div className="flex flex-wrap gap-1">
                           {cleanTags.slice(0, design.limits.maxTags || 3).map((tag, idx) => (
                               <span key={idx} style={isPaidPriorityCard ? paidSectionStyle : undefined} className={`text-[9px] font-medium px-1.5 py-0.2 rounded border ${isPaidPriorityCard ? 'text-slate-700' : 'bg-slate-800 text-slate-400 border-slate-700'}`}>
                                   {tag}
                               </span>
                           ))}
                       </div>
                    )}
               </div>

               <div className={design.layout === 'editorial' ? `mt-1.5 flex items-center justify-between gap-2 border-t ${isPaidPriorityCard ? 'border-slate-300' : 'border-slate-800/50'} pt-1.5 lg:mt-0 lg:min-w-[190px] lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0` : `mt-1.5 flex items-center justify-between gap-2 border-t ${isPaidPriorityCard ? 'border-slate-300' : 'border-slate-800/50'} pt-1.5`}>
                   <div className="flex items-center gap-2">
                        {design.visibility.urgentBadge && job.urgent && <Flame className="w-3.5 h-3.5 text-rose-500 fill-rose-500" />}
                        {design.visibility.featuredBadge && job.featured && <Sparkles className="w-3.5 h-3.5 text-purple-400" />}
                   </div>
                   <div className="flex items-center gap-1.5 flex-wrap justify-end">
                       {isPriorityCard && showJobEachCardCtaForTier(activeTier) && onJobsCta && (
                            <button
                              type="button"
                              onClick={() => onJobsCta(activeTier)}
                              className="inline-flex items-center gap-1 rounded-full border border-sky-400/65 bg-sky-400/15 px-2 py-1 text-[9px] font-black text-sky-200 hover:border-sky-300 hover:bg-sky-400/25 cursor-pointer"
                            >
                              <Briefcase className="h-2.5 w-2.5 text-sky-300" />
                              <span>Your Job Here</span>
                            </button>
                       )}
                       {design.visibility.detailsButton && (
                            <button 
                                onClick={() => onSelectJob(job)}
                                className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold border transition-colors ${isPaidPriorityCard ? priorityActionTone : 'bg-slate-800 text-white border-slate-700 hover:bg-slate-700'}`}
                                style={isPaidPriorityCard ? paidActionInlineStyle : undefined}
                            >
                                {design.labels.detailsButton || 'Details'}
                            </button>
                       )}
                       {design.visibility.applyButton && (
                            <button 
                                onClick={() => onApplyClick(job)}
                                className={`px-3 py-1.5 rounded-lg ${isPaidPriorityCard ? `bg-gradient-to-r ${priorityApplyTone} text-white shadow-md` : `${accentStyles.solidBg} text-slate-950 ${accentStyles.solidHover}`} text-[10px] font-black transition-colors`}
                                style={isPaidPriorityCard ? paidApplyInlineStyle : undefined}
                            >
                                {design.labels.applyButton || 'Apply'}
                            </button>
                       )}
                   </div>
               </div>
            </div>
        );
    }

    // DESIGN 1: DEFAULT (RESTORED & ENHANCED)
    return (
      <div
        key={job.id ? `${job.id}-${index}` : `job-${index}`}
        className={`group relative overflow-hidden ${paidCardRadius} ${densityPadding} shadow-sm sm:shadow-xl transition-all duration-300 hover:-translate-y-0.5 flex flex-col justify-between ${cardBgStyle}`}
        style={paidCardInlineStyle}
      >
        {isPaidPriorityCard && <div className="absolute inset-x-0 top-0 h-1.5" style={paidTopBarStyle} />}
        <div>
          {tierBadgeText && (
            <div className={`mb-2 sm:mb-3 flex items-center justify-between bg-gradient-to-r ${tierBadgeStyle} ${isPaidPriorityCard ? 'px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl border-2 shadow-lg' : 'px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-md sm:rounded-lg border'}`}
              style={paidTierBadgeInlineStyle}>
              <span className="text-[9px] sm:text-[11px] font-black flex items-center space-x-1 sm:space-x-1.5 uppercase tracking-wider">
                <Sparkles className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                <span>{tierBadgeText}</span>
              </span>
              <span className="text-[8px] sm:text-[10px] font-bold font-mono">Slot Protected</span>
            </div>
          )}
          {isEarlyAccessJob && (
            <div className="mb-1.5 sm:mb-2.5 flex items-center justify-between bg-gradient-to-r from-emerald-500/25 via-emerald-500/15 to-slate-900 border border-emerald-400/60 text-emerald-200 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-md sm:rounded-lg">
              <span className="text-[9px] sm:text-[11px] font-black flex items-center space-x-1 sm:space-x-1.5 tracking-wide">
                <Crown className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-emerald-300 shrink-0" />
                <span>Early Access Exclusive</span>
              </span>
              <span className="text-[8px] sm:text-[10px] font-bold font-mono tabular-nums text-emerald-300">
                {earlyAccessCountdown ? `Public in ${earlyAccessCountdown}` : 'Member Early Unlock'}
              </span>
            </div>
          )}
          <div className="flex items-start justify-between gap-1.5 sm:gap-2 mb-1.5 sm:mb-3">
            <div className="flex flex-wrap gap-1 sm:gap-1.5">
              {design.visibility.futureBadge && job.isFutureJob && (
                <span className="text-[9px] sm:text-xs font-bold px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 flex items-center space-x-1">
                  <Calendar className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-cyan-400" />
                  <span>Future {job.futureIntakeDate ? `(${job.futureIntakeDate})` : ''}</span>
                </span>
              )}
              {design.visibility.pdfBadge && job.isPdfScraped && (
                <span className="text-[9px] sm:text-xs font-bold px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/35 flex items-center space-x-1">
                  <FileText className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-indigo-400" />
                  <span>PDF</span>
                </span>
              )}
              {design.visibility.newspaperBadge && job.isNewspaperAd && (
                <span className="text-[9px] sm:text-xs font-bold px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded bg-orange-500/20 text-orange-300 border border-orange-500/40 flex items-center space-x-1">
                  <FileText className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-orange-400" />
                  <span>Newspaper ({job.newspaperName})</span>
                </span>
              )}
              {design.visibility.duplicateOverrideBadge !== false && job.isDuplicateOverride && (
                <span className="text-[9px] sm:text-xs font-bold px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded bg-red-500/20 text-red-300 border border-red-500/40 flex items-center space-x-1">
                  <Shield className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-red-400" />
                  <span>Override: {job.duplicateOverrideNote || 'Active'}</span>
                </span>
              )}
              {design.visibility.govtBadge && job.isGovtJob && (
                <span className="text-[9px] sm:text-xs font-bold px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 flex items-center space-x-1">
                  <Shield className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-amber-400" />
                  <span>Govt {job.govtScale || ''}</span>
                </span>
              )}
              {design.visibility.jobType && (
                <span
                    className={`text-[9px] sm:text-xs font-semibold px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded border ${
                    job.jobType === 'Remote'
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        : job.jobType === 'Hybrid'
                        ? 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30'
                        : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                    }`}
                >
                    {job.jobType}
                </span>
              )}
              {design.visibility.featuredBadge && job.featured && (
                <span className="text-[9px] sm:text-xs font-bold px-1.5 sm:px-2 py-0.5 sm:py-1 rounded bg-purple-500/20 text-purple-300 border border-purple-500/40 flex items-center space-x-1">
                  <Sparkles className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-purple-400" />
                  <span>Featured</span>
                </span>
              )}
              {design.visibility.urgentBadge && job.urgent && (
                <span className="text-[9px] sm:text-xs font-bold px-1.5 sm:px-2 py-0.5 sm:py-1 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 flex items-center space-x-1">
                  <Flame className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-rose-400 fill-rose-400" />
                  <span>Urgent</span>
                </span>
              )}
            </div>
            {design.visibility.saveButton && (
                <button
                onClick={() => onToggleSaveJob(job.id)}
                className={`p-1 sm:p-2 rounded-lg sm:rounded-xl transition-all shrink-0 cursor-pointer ${
                    isSaved
                    ? `${accentStyles.solidBg} text-slate-950 font-bold`
                    : isPaidPriorityCard ? 'bg-white/80 text-slate-700 border border-slate-200 hover:bg-white' : 'bg-slate-800/80 text-slate-400 hover:text-white hover:bg-slate-700'
                }`}
                title={isSaved ? 'Remove from Saved Jobs' : 'Save Job'}
                >
                <Bookmark className="w-3 h-3 sm:w-4 sm:h-4 fill-current" />
                </button>
            )}
          </div>
          {design.visibility.title && (
            <h3
                onClick={() => onSelectJob(job)}
                className={`text-xs sm:text-lg font-bold ${isPaidPriorityCard ? 'drop-shadow-sm tracking-wide' : 'text-white'} group-hover:text-emerald-300 transition-colors cursor-pointer leading-tight sm:leading-snug line-clamp-1 sm:line-clamp-2 mb-1`}
                style={paidPrimaryTextStyle}
            >
                {cleanTitle}
            </h3>
          )}
          <div className={`flex flex-wrap items-center gap-1.5 text-xs font-medium mb-3 ${isPaidPriorityCard ? '' : 'text-slate-400'}`}
            style={paidMutedTextStyle}>
            {design.visibility.company && (
                <div className="flex items-center space-x-1">
                    <Building2 className="w-3.5 h-3.5 text-slate-500" />
                    <span className={`font-semibold ${isPaidPriorityCard ? '' : 'text-slate-300'}`} style={paidPrimaryTextStyle}>{cleanCompany}</span>
                </div>
            )}
            {design.visibility.location && job.city && (
                <>
                <span>•</span>
                <div className="flex items-center space-x-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-500" />
                    <span>{job.city}{job.province ? `, ${job.province}` : ''}</span>
                </div>
                </>
            )}
            {design.visibility.postedDate && (
                <>
                <span>•</span>
                <div className="flex items-center space-x-1">
                <Clock className="w-3.5 h-3.5 text-slate-500" />
                <span>{design.visibility.relativePostedTime !== false && relativePostedTime ? relativePostedTime : design.visibility.exactPostedDate !== false ? exactPostedDate : ''}</span>
                </div>
                </>
            )}
          </div>
          {(design.visibility.poster !== false || design.visibility.relativePostedTime !== false || design.visibility.exactPostedDate !== false || design.visibility.deadlineDate !== false || design.visibility.deadlineRemaining !== false) && (
            <div className={`flex flex-wrap gap-x-2 gap-y-1 text-[10px] mb-1.5 empty:hidden ${isPaidPriorityCard ? 'text-slate-700' : 'text-slate-500'}`} style={paidMetaTextStyle}>
              {design.visibility.poster !== false && <span>Posted by: {posterLabel}</span>}
              {design.visibility.postedDate === false && design.visibility.relativePostedTime !== false && relativePostedTime && <span>{relativePostedTime}</span>}
              {design.visibility.postedDate === false && design.visibility.exactPostedDate !== false && exactPostedDate && <span>{exactPostedDate}</span>}
              {design.visibility.deadlineDate !== false && deadlineDisplayDate && <span>Deadline: {deadlineDisplayDate}</span>}
              {design.visibility.deadlineRemaining !== false && deadlineRemaining && <span className={deadlineRemaining === 'Deadline passed' ? 'text-rose-400' : 'text-amber-400'}>{deadlineRemaining}</span>}
            </div>
          )}
          {design.visibility.description && description && (
            <p className={`text-xs leading-snug line-clamp-2 mb-1 ${isPaidPriorityCard ? '' : 'text-slate-400'}`}
                style={paidDescriptionStyle}>
                {shortDesc}
            </p>
          )}
          {design.visibility.tags && cleanTags.length > 0 && (
             <div className="flex flex-wrap gap-1 mb-1">
                 {cleanTags.slice(0, design.limits.maxTags || 4).map((tag, idx) => (
                     <span key={idx} style={isPaidPriorityCard ? paidSectionStyle : undefined} className={`text-[10px] font-medium px-2 py-0.5 rounded border ${isPaidPriorityCard ? 'text-slate-700' : 'bg-slate-800 text-slate-400 border-slate-700/50'}`}>
                         {tag}
                     </span>
                 ))}
             </div>
          )}
        </div>
        <div style={paidSectionStyle} className={`pt-2 sm:pt-3 border-t flex items-center justify-between gap-1 sm:gap-2 ${isPaidPriorityCard ? '-mx-2.5 sm:-mx-5 px-2.5 sm:px-5 pb-1.5 sm:pb-2 mt-1 rounded-b-xl' : 'border-slate-800/80'}`}>
          <div className="min-w-0 pr-1">
            {design.visibility.salary && (
                <>
                    <span className={`text-[8px] sm:text-[10px] uppercase font-semibold block truncate ${isPaidPriorityCard ? '' : 'text-slate-500'}`}
                    style={paidMutedTextStyle}>Salary</span>
                    <span className={`text-[11px] sm:text-sm font-black truncate block ${isPaidPriorityCard ? '' : accentStyles.text}`}
                    style={paidPrimaryTextStyle}>{job.salary}</span>
                </>
            )}
          </div>
          <div className="flex items-center space-x-1 sm:space-x-2 shrink-0">
            {isPriorityCard && showJobEachCardCtaForTier(activeTier) && onJobsCta && (
              <button
                type="button"
                onClick={() => onJobsCta(activeTier)}
                className="inline-flex items-center gap-1 rounded-full border border-sky-400/65 bg-sky-400/15 px-2 py-1 text-[9px] font-black text-sky-200 hover:border-sky-300 hover:bg-sky-400/25 cursor-pointer"
              >
                <Briefcase className="h-2.5 w-2.5 text-sky-300" />
                <span>Your Job Here</span>
              </button>
            )}
            {design.visibility.detailsButton && (
                <button
                    onClick={() => onSelectJob(job)}
                    className={`px-2 sm:px-3.5 py-1.5 sm:py-2 rounded-lg sm:rounded-xl font-bold text-[10px] sm:text-xs border transition-all cursor-pointer shadow-sm active:scale-95 ${isPaidPriorityCard ? priorityActionTone : 'bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border-slate-700/60'}`}
                  style={isPaidPriorityCard ? paidActionInlineStyle : undefined}
                >
                    {design.labels.detailsButton || 'Details'}
                </button>
            )}
            {design.visibility.applyButton && (
                <button
                    onClick={() => onApplyClick(job)}
                    className={`px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-lg sm:rounded-xl bg-gradient-to-r ${isPaidPriorityCard ? priorityApplyTone : `${accentStyles.gradientFrom} to-teal-600 ${accentStyles.gradientHoverFrom} hover:to-teal-500`} text-slate-950 font-black text-[10px] sm:text-xs shadow-lg ${isPaidPriorityCard ? 'ring-1 ring-white/30' : accentStyles.shadow} flex items-center space-x-1 sm:space-x-1.5 active:scale-95 transition-all cursor-pointer`}
                  style={isPaidPriorityCard ? paidApplyInlineStyle : undefined}
                >
                    <Send className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 text-slate-950" />
                    <span>{design.labels.applyButton || 'Apply'}</span>
                </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  if (jobs.length === 0 && priorityList.length === 0) {
    if (isLoading) {
      return (
        <div className="space-y-4 my-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900/80 border border-emerald-500/30 rounded-2xl p-4 sm:px-6 sm:py-4 shadow-xl">
            <div className="flex items-center space-x-3.5">
              <div className="relative flex items-center justify-center">
                <div className="w-6 h-6 rounded-full border-2 border-emerald-500/20 border-t-emerald-400 animate-spin" />
                <Sparkles className="w-3 h-3 text-emerald-400 absolute animate-pulse" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white tracking-tight flex items-center gap-2">
                  <span>Fetching Verified Vacancies...</span>
                </h4>
                <p className="text-xs text-slate-400">
                  Retrieving latest opportunities from the verified portal directory.
                </p>
              </div>
            </div>
            <div className="flex items-center space-x-2 self-start sm:self-auto">
              <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 animate-pulse">
                Live Syncing
              </span>
            </div>
          </div>

          {/* Skeleton Cards Grid */}
          <div className="grid w-full grid-cols-1 gap-2 sm:gap-3">
            {[1, 2, 3, 4, 5, 6].map((idx) => (
              <div
                key={`job-skeleton-${idx}`}
                className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-4 sm:p-5 space-y-3.5 animate-pulse shadow-md"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center space-x-3 min-w-0 flex-1">
                    <div className="w-11 h-11 rounded-xl bg-slate-800/90 shrink-0" />
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="h-4 w-3/4 bg-slate-800 rounded" />
                      <div className="h-3 w-1/2 bg-slate-800/60 rounded" />
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-slate-800/50 shrink-0" />
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <div className="h-5 w-16 bg-slate-800/80 rounded-md" />
                  <div className="h-5 w-20 bg-slate-800/60 rounded-md" />
                  <div className="h-5 w-24 bg-slate-800/50 rounded-md" />
                </div>
                <div className="space-y-1.5 pt-1">
                  <div className="h-3 w-full bg-slate-800/50 rounded" />
                  <div className="h-3 w-4/5 bg-slate-800/40 rounded" />
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-800/60">
                  <div className="h-4 w-24 bg-slate-800/60 rounded" />
                  <div className="h-8 w-20 bg-slate-800/80 rounded-xl" />
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    return (
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center my-8">
        <div className="w-16 h-16 bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-4 text-slate-500">
          <Building2 className="w-8 h-8" />
        </div>
        <h3 className="text-xl font-bold text-white mb-2">No Matching Jobs Found</h3>
        <p className="text-slate-400 text-sm max-w-md mx-auto">
          We couldn't find any job postings matching your specific search filters. Try resetting your filters or selecting a broader location.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 sm:space-y-8 mb-8 sm:mb-12">
      {/* 1. PRIORITY PLACEMENT JOBS SECTION (Independent of standard pagination) */}
      {priorityList.length > 0 && (
        <div className="w-full space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/20 pb-3">
            <div className="flex items-center space-x-2.5">
              <Zap className="w-5 h-5 text-amber-400 animate-pulse" />
              <h3 className="font-black text-white text-base sm:text-lg tracking-tight">
                {design.labels.cardHeading || 'Priority Featured Opportunities'}
              </h3>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold">
                {priorityList.length} Top Slots
              </span>
            </div>
            {jobTierCtaPosition === 'top' && showJobOpportunityCta && availablePaidJobTier && onJobsCta && (
              <button
                type="button"
                onClick={() => onJobsCta(availablePaidJobTier)}
                className="inline-flex items-center gap-1 rounded-full border border-sky-400/65 bg-sky-400/15 px-2 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-sky-200 shadow-[0_0_10px_rgba(56,189,248,0.16)] transition-all hover:border-sky-300 hover:bg-sky-400/25 cursor-pointer"
                aria-label="Explore paid job posting placements"
              >
                <Briefcase className="h-2.5 w-2.5 text-sky-300" />
                <span>Your Job Here</span>
                <ArrowRight className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
          <div className={`grid grid-cols-1 ${design.layout === 'editorial' ? '' : 'md:grid-cols-2 lg:grid-cols-3'} gap-2 sm:gap-3`}>
            {priorityList.map((job, idx) => renderJobCard(job, idx, true))}
          </div>
          {jobTierCtaPosition === 'bottom' && showJobOpportunityCta && availablePaidJobTier && onJobsCta && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => onJobsCta(availablePaidJobTier)}
                className="inline-flex items-center gap-1 rounded-full border border-sky-400/65 bg-sky-400/15 px-2 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-sky-200 shadow-[0_0_10px_rgba(56,189,248,0.16)] transition-all hover:border-sky-300 hover:bg-sky-400/25 cursor-pointer"
                aria-label="Explore paid job posting placements"
              >
                <Briefcase className="h-2.5 w-2.5 text-sky-300" />
                <span>Your Job Here</span>
                <ArrowRight className="h-2.5 w-2.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* 2. STANDARD JOBS SECTION HEADER SUMMARY */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/60 border border-slate-800/80 rounded-xl sm:rounded-2xl px-3.5 py-2 sm:px-5 sm:py-3.5 shadow-md">
        <div className="flex items-center space-x-2 text-xs text-slate-300">
          <Layers className="w-4 h-4 text-emerald-400" />
          <span className="tabular-nums">
            Showing <strong className="text-white font-bold">{totalStandardJobs > 0 ? startIndex + 1 : 0}–{endIndex}</strong> of{' '}
            <strong className="text-emerald-400 font-bold">{totalStandardJobs}</strong> {onlyEarlyAccessFilter && earlyAccessStandardCount > 0 ? 'early-access listings' : 'standard listings'}
          </span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {earlyAccessStandardCount > 0 && (
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-950/90 border border-slate-800 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => {
                  setOnlyEarlyAccessFilter(false);
                  if (onPageChange) onPageChange(1);
                  else setInternalPage(1);
                }}
                className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  !onlyEarlyAccessFilter ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                All ({standardJobs.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setOnlyEarlyAccessFilter(true);
                  if (onPageChange) onPageChange(1);
                  else setInternalPage(1);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  onlyEarlyAccessFilter ? 'bg-emerald-500 text-slate-950 font-black' : 'text-emerald-300 hover:bg-emerald-500/15'
                }`}
              >
                <Crown className="w-3 h-3 shrink-0" />
                <span>Early Access ({earlyAccessStandardCount})</span>
              </button>
            </div>
          )}
          {isLoading && (
            <div className="flex items-center space-x-1.5 text-[11px] text-amber-300 font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20">
              <div className="w-3 h-3 rounded-full border border-amber-400/40 border-t-amber-400 animate-spin" />
              <span className="hidden sm:inline">Updating in background...</span>
              <span className="sm:hidden">Updating...</span>
            </div>
          )}
        </div>
      </div>

      {(() => {
        const showFeedBtnTop = feedInlineCtaPosition === 'top' && showFeedInlineOpportunity && hasAvailableFeedAdSlot && activeFeedAdCount === 0;
        const showJobBtnTop = priorityList.length === 0 && jobTierCtaPosition === 'top' && showJobOpportunityCta && availablePaidJobTier && onJobsCta;
        if (!showFeedBtnTop && !showJobBtnTop) return null;
        const feedBtn = showFeedBtnTop ? (
          <button
            type="button"
            onClick={() => onAdClick?.({
              id: 'demo-your-ad-here',
              title: 'Your Ad Here — Inline Job Feed',
              type: 'banner',
              placement: 'feed-inline',
              targetPages: ['jobs'],
              status: 'active',
              approvalStatus: 'Approved',
              submittedByUserId: 'system-demo',
              submittedByUserName: 'Platform Promotion',
              headline: 'Your Ad Here',
              bodyText: 'Promote your company or campaign in the job feed.',
              badgeText: 'Advertise Here',
              ctaText: 'Choose Ad Package',
              ctaUrl: '',
              theme: 'amber',
              dismissable: false,
              impressions: 0,
              clicks: 0,
              createdAt: new Date().toISOString(),
              durationUnit: 'days',
              durationValue: 1
            } as Advertisement)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/65 bg-amber-400/15 px-2.5 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.16)] transition-all hover:border-amber-300 hover:bg-amber-400/25 whitespace-nowrap cursor-pointer"
            aria-label="Advertise in the job feed"
          >
            <Megaphone className="h-2.5 w-2.5 text-amber-300 shrink-0" />
            <span>Your Ad Here</span>
            <ArrowRight className="h-2.5 w-2.5 shrink-0" />
          </button>
        ) : null;
        const jobBtn = showJobBtnTop && availablePaidJobTier && onJobsCta ? (
          <button
            type="button"
            onClick={() => onJobsCta(availablePaidJobTier)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-400/65 bg-sky-400/15 px-2.5 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-sky-200 shadow-[0_0_10px_rgba(56,189,248,0.16)] transition-all hover:border-sky-300 hover:bg-sky-400/25 whitespace-nowrap cursor-pointer"
            aria-label="Explore paid job posting placements"
          >
            <Briefcase className="h-2.5 w-2.5 text-sky-300 shrink-0" />
            <span>Your Job Here</span>
            <ArrowRight className="h-2.5 w-2.5 shrink-0" />
          </button>
        ) : null;
        return (
          <div className="space-y-2 -mt-1 mb-3">
            {feedBtn && (
              <div className={`flex items-center gap-2 ${inlineMiniBar ? 'justify-between' : 'justify-end'}`}>
                {inlineMiniBar ? (
                  inlineMiniBarPosition === 'left' ? (
                    <>
                      {feedBtn}
                      {inlineMiniBar}
                    </>
                  ) : (
                    <>
                      {inlineMiniBar}
                      {feedBtn}
                    </>
                  )
                ) : (
                  <>
                    {feedBtn}
                    {jobBtn}
                  </>
                )}
              </div>
            )}
            {(!feedBtn || inlineMiniBar) && jobBtn && (
              <div className="flex justify-end">{jobBtn}</div>
            )}
          </div>
        );
      })()}

      {/* 3. STANDARD JOBS GRID */}
      <div className={`grid grid-cols-1 ${design.layout === 'editorial' ? '' : 'md:grid-cols-2 lg:grid-cols-3'} gap-2 sm:gap-4`}>
        {(() => {
          const eligibleAds = (ads || []).filter(
            (a) => a.placement === 'feed-inline' && isAdCurrentlyRunning(a) &&
              (a.targetPages.includes('all') || a.targetPages.includes('jobs'))
          );
          const feedRotationEnabled = feedRotationSettings?.enabled !== false && feedInlineSettings?.rotateMultipleAds !== false;
          const seqMode = feedRotationEnabled ? (feedRotationSettings?.sequenceMode || 'sequential_per_visit') : 'fixed';
          const activeAdsList = getRotatedItems(eligibleAds, 'ad_feed-inline', seqMode);

          const configuredMaxAds = Number(feedInlineSettings?.maxAdsPerPage ?? 3);
          const configuredMaxAdsPerPage = Number.isInteger(configuredMaxAds) ? Math.max(0, Math.min(10, configuredMaxAds)) : 3;
          // Never render the same campaign repeatedly to fill multiple feed positions.
          const maxAds = Math.min(configuredMaxAdsPerPage, activeAdsList.length);
          const isCustomMode = feedInlineSettings?.insertionMode === 'custom_indices';
          const targetIndices = (safePage === 1 && feedInlineSettings?.page1SpecificIndices && feedInlineSettings.page1SpecificIndices.length > 0)
            ? feedInlineSettings.page1SpecificIndices
            : (feedInlineSettings?.customIndices || [2, 5, 8]);
          const configuredCadence = Number(feedInlineSettings?.repeatEveryNJobs ?? 3);
          const repeatCadence = Number.isInteger(configuredCadence) && configuredCadence > 0 ? Math.min(100, configuredCadence) : 3;

          let adInsertedCount = 0;

          return currentStandardJobs.map((job, index) => {
            const elements = [renderJobCard(job, index, false)];

            let shouldInsert = false;
            if (feedInlineSettings) {
              if (isCustomMode) {
                shouldInsert = targetIndices.includes(index + 1);
              } else {
                shouldInsert = (index + 1) % repeatCadence === 0;
              }
            } else {
              shouldInsert = (index + 1) % 3 === 0;
            }

            if (shouldInsert && adInsertedCount < maxAds && activeAdsList.length > 0) {
              const selectedAd = feedRotationEnabled
                ? activeAdsList[(adInsertedCount + feedRotationTick) % activeAdsList.length]
                : activeAdsList[0];

              elements.push(
                <InlineFeedAd 
                  key={`ad-${index}`} 
                  ad={selectedAd} 
                  onAdClick={onAdClick}
                  onNavigateTab={onNavigateTab}
                  bannerDimensions={bannerDimensions}
                  feedCardAppearance={feedCardAppearance}
                  feedInlineSettings={feedInlineSettings}
                  imageLayout={feedImageLayout}
                  cardSettings={feedCardSettings}
                  onPaidAdCta={showFeedEachCardCta ? (onPaidAdCta || onAdClick) : undefined}
                  showEachCardCta={showFeedEachCardCta}
                  withinCardCtaPosition={feedWithinCardCtaPosition}
                  textLimits={adTextLimits}
                />
              );
              adInsertedCount++;
            }

            return elements;
          });
        })()}
      </div>

      {(() => {
        const showFeedBtnBottom = feedInlineCtaPosition === 'bottom' && showFeedInlineOpportunity && hasAvailableFeedAdSlot && activeFeedAdCount === 0;
        const showJobBtnBottom = priorityList.length === 0 && jobTierCtaPosition === 'bottom' && showJobOpportunityCta && availablePaidJobTier && onJobsCta;
        if (!showFeedBtnBottom && !showJobBtnBottom) return null;
        const feedBtn = showFeedBtnBottom ? (
          <button
            type="button"
            onClick={() => onAdClick?.({
              id: 'demo-your-ad-here',
              title: 'Your Ad Here — Inline Job Feed',
              type: 'banner',
              placement: 'feed-inline',
              targetPages: ['jobs'],
              status: 'active',
              approvalStatus: 'Approved',
              submittedByUserId: 'system-demo',
              submittedByUserName: 'Platform Promotion',
              headline: 'Your Ad Here',
              bodyText: 'Promote your company or campaign in the job feed.',
              badgeText: 'Advertise Here',
              ctaText: 'Choose Ad Package',
              ctaUrl: '',
              theme: 'amber',
              dismissable: false,
              impressions: 0,
              clicks: 0,
              createdAt: new Date().toISOString(),
              durationUnit: 'days',
              durationValue: 1
            } as Advertisement)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/65 bg-amber-400/15 px-2.5 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.16)] transition-all hover:border-amber-300 hover:bg-amber-400/25 whitespace-nowrap cursor-pointer"
            aria-label="Advertise in the job feed"
          >
            <Megaphone className="h-2.5 w-2.5 text-amber-300 shrink-0" />
            <span>Your Ad Here</span>
            <ArrowRight className="h-2.5 w-2.5 shrink-0" />
          </button>
        ) : null;
        const jobBtn = showJobBtnBottom && availablePaidJobTier && onJobsCta ? (
          <button
            type="button"
            onClick={() => onJobsCta(availablePaidJobTier)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-400/65 bg-sky-400/15 px-2.5 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-sky-200 shadow-[0_0_10px_rgba(56,189,248,0.16)] transition-all hover:border-sky-300 hover:bg-sky-400/25 whitespace-nowrap cursor-pointer"
            aria-label="Explore paid job posting placements"
          >
            <Briefcase className="h-2.5 w-2.5 text-sky-300 shrink-0" />
            <span>Your Job Here</span>
            <ArrowRight className="h-2.5 w-2.5 shrink-0" />
          </button>
        ) : null;
        return (
          <div className="space-y-2 mt-2">
            {feedBtn && (
              <div className={`flex items-center gap-2 ${inlineMiniBar ? 'justify-between' : 'justify-end'}`}>
                {inlineMiniBar ? (
                  inlineMiniBarPosition === 'left' ? (
                    <>
                      {feedBtn}
                      {inlineMiniBar}
                    </>
                  ) : (
                    <>
                      {inlineMiniBar}
                      {feedBtn}
                    </>
                  )
                ) : (
                  <>
                    {feedBtn}
                    {jobBtn}
                  </>
                )}
              </div>
            )}
            {(!feedBtn || inlineMiniBar) && jobBtn && (
              <div className="flex justify-end">{jobBtn}</div>
            )}
          </div>
        );
      })()}

      {/* BOTTOM PAGINATION CONTROLS BAR */}
      {totalPages > 1 && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-5 shadow-2xl flex flex-col md:flex-row items-center justify-between gap-2 sm:gap-3 mt-6 sm:mt-8">
          <div className="text-xs text-slate-400">
            Showing <span className="font-bold text-white">{startIndex + 1}–{endIndex}</span> of{' '}
            <span className="font-bold text-emerald-400">{totalStandardJobs}</span> total jobs
          </div>
          <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-1.5">
            <button
              onClick={() => handlePageSelect(1)}
              disabled={safePage === 1}
              className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl border border-slate-800 bg-slate-950 text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 transition-all cursor-pointer min-w-[32px] sm:min-w-[36px] min-h-[32px] sm:min-h-[36px] flex items-center justify-center"
            >
              <ChevronsLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
            <button
              onClick={() => handlePageSelect(safePage - 1)}
              disabled={safePage === 1}
              className="px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl border border-slate-800 bg-slate-950 text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-40 transition-all font-semibold text-xs flex items-center space-x-1 cursor-pointer min-h-[32px] sm:min-h-[36px]"
            >
              <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span className="hidden sm:inline">Prev</span>
            </button>
            <div className="flex flex-wrap items-center justify-center gap-1">
              {getPaginationItems().map((item, idx) => {
                if (item === '...') return <span key={`ellipsis-${idx}`} className="px-1.5 sm:px-2 py-1 text-slate-500 font-bold text-xs">...</span>;
                const pageNum = item as number;
                return (
                  <button
                    key={`page-${pageNum}`}
                    onClick={() => handlePageSelect(pageNum)}
                    className={`min-w-[32px] sm:min-w-[36px] h-8 sm:h-9 px-1.5 sm:px-2 rounded-lg sm:rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      pageNum === safePage
                        ? `${accentStyles.solidBg} text-slate-950 shadow-lg scale-105 font-black ring-2 ${accentStyles.ring}`
                        : 'bg-slate-950 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    {pageNum}
                  </button>
                );
              })}
            </div>
            <button
              onClick={() => handlePageSelect(safePage + 1)}
              disabled={safePage === totalPages}
              className="px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl border border-slate-800 bg-slate-950 text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-40 transition-all font-semibold text-xs flex items-center space-x-1 cursor-pointer min-h-[32px] sm:min-h-[36px]"
            >
              <span className="hidden sm:inline">Next</span>
              <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
            <button
              onClick={() => handlePageSelect(totalPages)}
              disabled={safePage === totalPages}
              className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl border border-slate-800 bg-slate-950 text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 transition-all cursor-pointer min-w-[32px] sm:min-w-[36px] min-h-[32px] sm:min-h-[36px] flex items-center justify-center"
            >
              <ChevronsRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
