import { matchesSeoFeedScope, type SeoFeedScope } from '../shared/seoFeedScope';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock3, Crown, LockKeyhole, ArrowRight, Building2, ChevronDown, Sparkles, MapPin, Bookmark, Send } from 'lucide-react';
import { api } from '../services/api';
import { retryWithBackoff, readEarlyAccessPublicLkg, writeEarlyAccessPublicLkg } from '../utils/portalResilience';

export interface EarlyAccessJob {
  id: string;
  title?: string;
  company?: string;
  department?: string;
  city?: string;
  province?: string;
  jobType?: string;
  deadlineDate?: string;
  salary?: string;
  totalVacancies?: number | string;
  experienceLevel?: string;
  jobCategory?: string;
  sourceType?: string;
  sourceLabel?: string;
  earlyAccessEndsAt?: string | null;
}

interface EarlyAccessPreview {
  slot: number;
  title?: string;
  company?: string;
  department?: string;
  city?: string;
  province?: string;
  jobType?: string;
  deadlineDate?: string;
  salary?: string;
  totalVacancies?: number | string;
  experienceLevel?: string;
  jobCategory?: string;
  sourceType?: string;
  sourceLabel?: string;
  earlyAccessEndsAt?: string | null;
}

// Multiple landing placements can be mounted during the same render. Share one
// in-flight request so the active fallback and configured slot do not duplicate
// the same database-heavy Early Access endpoint call.
let earlyAccessFetchInFlight: Promise<any> | null = null;
let earlyAccessCachedResult: any = null;
let earlyAccessCachedAt = 0;
const EARLY_ACCESS_CACHE_TTL_MS = 45000;

function fetchEarlyAccessOnce(): Promise<any> {
  if (earlyAccessCachedResult && Date.now() - earlyAccessCachedAt < EARLY_ACCESS_CACHE_TTL_MS) {
    return Promise.resolve(earlyAccessCachedResult);
  }
  if (!earlyAccessFetchInFlight) {
    earlyAccessFetchInFlight = retryWithBackoff(
      async () => {
        const hadToken = typeof window !== 'undefined' && Boolean(localStorage.getItem('hybrid_auth_token'));
        const res = await api.jobs.getEarlyAccess();
        if (
          hadToken &&
          res &&
          !res.success &&
          (Number((res as any).statusCode) === 401 ||
            /session is invalid or expired|session is no longer valid/i.test(String(res.message || '')))
        ) {
          return api.jobs.getEarlyAccess();
        }
        return res;
      },
      { maxAttempts: 2, baseDelayMs: 600 }
    ).then((result) => {
      if (result && result.success) {
        earlyAccessCachedResult = result;
        earlyAccessCachedAt = Date.now();
      }
      return result;
    }).finally(() => {
      earlyAccessFetchInFlight = null;
    });
  }
  return earlyAccessFetchInFlight;
}

interface Props {
  seoFeedScope?: SeoFeedScope | null;
  onUpgrade: () => void;
  onUpgradePremiumMembership?: (jobTitle?: string) => void;
  onExplore: () => void;
  onSelectEarlyAccessJob?: (jobId: string, previewJob?: EarlyAccessJob) => void;
  onApplyEarlyAccessJob?: (jobId: string, previewJob?: EarlyAccessJob) => void;
  savedJobIds?: string[];
  onToggleSaveJob?: (jobId: string) => void;
  refreshKey?: string | number;
  targetPosition?: 'above_filters' | 'below_filters' | 'below_hero' | 'above_promo' | 'above_announcements';
  configuredPosition?: string;
  className?: string;
  adminConfig?: any;
}

function formatRemaining(endsAt?: string | null, now = Date.now()): string {
  if (!endsAt) return 'Release time unavailable';
  const remaining = new Date(endsAt).getTime() - now;
  if (!Number.isFinite(remaining)) return 'Release time unavailable';
  if (remaining <= 0) return 'Available to everyone';
  const totalSeconds = Math.floor(remaining / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return days > 0
    ? `${days}d ${hours}h ${minutes}m`
    : `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

export const PremiumEarlyAccessSection: React.FC<Props> = ({
  onUpgrade,
  onUpgradePremiumMembership,
  onExplore,
  onSelectEarlyAccessJob,
  onApplyEarlyAccessJob,
  savedJobIds = [],
  onToggleSaveJob,
  refreshKey,
  targetPosition,
  configuredPosition,
  className,
  adminConfig,
  seoFeedScope
}) => {
  const [payload, setPayload] = useState<any>(null);
  const [now, setNow] = useState(Date.now());
  const [isExpanded, setIsExpanded] = useState(false);
  const lastRefreshKeyRef = useRef<string | number | undefined>(refreshKey);

  // Only the section selected by Admin should fetch Early Access data.
  // App.tsx mounts this component at several possible positions; without this
  // guard every hidden instance independently hits the same expensive endpoint.
  const requestedPosition =
    configuredPosition ||
    adminConfig?.displayPosition ||
    adminConfig?.displayLocation ||
    'above_filters';
  const shouldLoadEarlyAccess = !targetPosition || targetPosition === requestedPosition;

  useEffect(() => {
    if (!shouldLoadEarlyAccess) return;
    if (lastRefreshKeyRef.current !== refreshKey) {
      lastRefreshKeyRef.current = refreshKey;
      earlyAccessCachedAt = 0;
    }
    let active = true;
    const load = async () => {
      try {
        const result = await fetchEarlyAccessOnce();
        if (active && result && result.success) {
          setPayload(result);
          writeEarlyAccessPublicLkg(result);
          return;
        }
      } catch {}

      if (active) {
        const lkg = readEarlyAccessPublicLkg();
        if (lkg) setPayload(lkg);
      }
    };
    const forceRefresh = () => {
      earlyAccessCachedAt = 0;
      void load();
    };
    void load();
    const refreshTimer = window.setInterval(load, 60000);
    window.addEventListener('focus', load);
    window.addEventListener('hybrid:early-access-refresh', forceRefresh);
    return () => {
      active = false;
      window.clearInterval(refreshTimer);
      window.removeEventListener('focus', load);
      window.removeEventListener('hybrid:early-access-refresh', forceRefresh);
    };
  }, [refreshKey, shouldLoadEarlyAccess, requestedPosition]);

  const jobs: EarlyAccessJob[] = useMemo(
    () => Array.isArray(payload?.jobs) ? payload.jobs.filter((job: EarlyAccessJob) => matchesSeoFeedScope(job, seoFeedScope || null)) : [],
    [payload, seoFeedScope]
  );
  const previews: EarlyAccessPreview[] = useMemo(
    () => Array.isArray(payload?.previewJobs) ? payload.previewJobs.filter((job: EarlyAccessPreview) => matchesSeoFeedScope(job, seoFeedScope || null)) : [],
    [payload, seoFeedScope]
  );
  const hasEarlyAccess = payload?.hasEarlyAccess === true || (payload?.hasEarlyAccess === undefined && payload?.isPremium === true);
  const hasTimers = payload?.config?.showCountdown !== false && (jobs.length > 0 || previews.length > 0 || Boolean(payload?.nextReleaseAt));
  const activeCount = seoFeedScope ? jobs.length + previews.length : Number(payload?.count || 0);

  useEffect(() => {
    if (activeCount > 0) setIsExpanded(true);
  }, [activeCount]);

  useEffect(() => {
    if (!hasTimers) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasTimers]);

  // Admin settings are the authoritative source of truth.
  // If backend early-access payload is still loading or failed temporarily,
  // respect adminConfig so the card never vanishes when enabled by Admin.
  const config = payload?.config || adminConfig || {};
  const isEnabled = payload
    ? (payload.success === true && (payload.enabled === true || adminConfig?.enabled === true))
    : (adminConfig?.enabled === true);
  const showOnLanding = payload
    ? (payload.config?.showOnLanding !== false && adminConfig?.showOnLanding !== false)
    : (adminConfig?.showOnLanding !== false);

  if (!isEnabled || !showOnLanding) return null;

  const activePosition = config.displayPosition || config.displayLocation || configuredPosition || 'above_filters';
  if (targetPosition && targetPosition !== activePosition) return null;

  const count = activeCount;
  const earlyHours = Math.max(1, Number(config.durationHours) || 24);
  // Admin-editable copy, with the current member-facing wording retained as fallback.
  const headingText = String(config.heading || '').trim() || `Get a ${earlyHours}-hour head start on new jobs`;
  const descriptionText = String(config.description || '').trim() || 'See selected opportunities before public release, apply sooner, and get more time to make your next career move.';

  return (
    <section aria-label="Premium early access jobs" className={className || "mx-auto w-full max-w-7xl px-2 sm:px-6 lg:px-8"}>
      <div className="relative overflow-hidden rounded-2xl border border-emerald-300/50 bg-gradient-to-br from-emerald-950 via-slate-950 to-indigo-950 shadow-2xl shadow-emerald-950/50 ring-1 ring-cyan-300/15 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-gradient-to-r before:from-amber-300 before:via-emerald-400 before:to-cyan-400">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-gradient-to-r from-emerald-500/10 via-cyan-500/10 to-violet-500/15 px-3 py-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-300/25 via-emerald-400/20 to-cyan-400/20 text-amber-200 ring-1 ring-amber-300/25 shadow-lg shadow-emerald-950/30">
              <Crown className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-xs sm:text-sm font-black text-white">{headingText}</span>
                {config.showJobCount !== false && (
                  <span className="rounded-full bg-gradient-to-r from-emerald-400/20 to-cyan-400/15 px-2.5 py-0.5 text-[10px] font-black text-emerald-100 border border-emerald-300/30 tabular-nums">
                    {count > 0 ? `${count} early-access ${count === 1 ? 'job' : 'jobs'}` : 'Early access active'}
                  </span>
                )}
              </div>
              <p className="mt-1 max-w-3xl text-[10px] sm:text-[11px] leading-relaxed text-slate-200">{descriptionText}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <span className="rounded-full border border-emerald-300/25 bg-emerald-400/15 px-2 py-1 text-[9px] font-bold text-emerald-100">⚡ Apply before public release</span>
                <span className="rounded-full border border-cyan-300/25 bg-cyan-400/15 px-2 py-1 text-[9px] font-bold text-cyan-100">🎯 Be among the first applicants</span>
                <span className="rounded-full border border-amber-300/25 bg-amber-400/15 px-2 py-1 text-[9px] font-bold text-amber-100">✨ More time to prepare</span>
              </div>
            </div>
          </div>
          {!hasEarlyAccess ? (
            <button type="button" onClick={onUpgrade} className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-gradient-to-r from-amber-300 via-emerald-300 to-cyan-300 px-3.5 py-2 text-[11px] font-black text-slate-950 shadow-lg shadow-emerald-950/30 transition-all hover:brightness-110 hover:-translate-y-0.5 cursor-pointer">
              <LockKeyhole className="h-3 w-3" /> Buy Now <ArrowRight className="h-3 w-3" />
            </button>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[10px] font-bold text-emerald-200">
              <Sparkles className="h-3 w-3" /> Early access active
            </span>
          )}
        </div>

        <details
          open={isExpanded}
          onToggle={(e) => setIsExpanded((e.currentTarget as HTMLDetailsElement).open)}
          className="group border-t border-white/10"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-[11px] font-bold text-slate-300 hover:bg-white/[0.03] sm:px-4">
            <span>
              {hasEarlyAccess
                ? (count > 0 ? `View available early-access jobs (${count}) & full details` : 'View available early-access jobs and release timers')
                : 'Get ahead with Early Access benefits'}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-emerald-300 transition-transform group-open:rotate-180" />
          </summary>

          {hasEarlyAccess ? (
            jobs.length > 0 ? (
              <div className="border-t border-white/5 bg-slate-950/60">
                <div className="grid max-h-[420px] grid-cols-1 gap-2 overflow-y-auto p-2.5 sm:grid-cols-2 sm:p-3">
                  {jobs.map((job) => {
                    const isRedactedVal = (val: unknown): boolean => {
                      if (typeof val !== 'string') return false;
                      return val.startsWith('🔒') || val.includes('Unlock with Premium') || val.includes('Premium Content');
                    };
                    const handleLockedFieldClick = () => {
                      if (onUpgradePremiumMembership) {
                        onUpgradePremiumMembership(job.title);
                      } else {
                        onUpgrade();
                      }
                    };
                    const isSaved = savedJobIds.includes(job.id);
                    const safeCompany = job.company && !isRedactedVal(job.company) ? job.company : '';
                    const safeDepartment = job.department && !isRedactedVal(job.department) ? job.department : '';
                    const lockedOrgValue = isRedactedVal(job.company) ? String(job.company) : (isRedactedVal(job.department) ? String(job.department) : '');
                    const orgLabel = [safeCompany, safeDepartment].filter(Boolean).join(' · ');

                    const safeCity = job.city && !isRedactedVal(job.city) ? job.city : '';
                    const safeProvince = job.province && !isRedactedVal(job.province) ? job.province : '';
                    const lockedLocationValue = isRedactedVal(job.city) ? String(job.city) : (isRedactedVal(job.province) ? String(job.province) : '');
                    const locationLabel = [safeCity, safeProvince].filter(Boolean).join(', ');

                    const isSalaryLocked = isRedactedVal(job.salary);
                    const safeSalary = job.salary && !isSalaryLocked ? job.salary : '';

                    const detailSegments = [
                      job.jobType ? { text: job.jobType, locked: isRedactedVal(job.jobType) } : null,
                      job.experienceLevel
                        ? { text: isRedactedVal(job.experienceLevel) ? String(job.experienceLevel) : `${job.experienceLevel} Level`, locked: isRedactedVal(job.experienceLevel) }
                        : null,
                      job.jobCategory ? { text: job.jobCategory, locked: isRedactedVal(job.jobCategory) } : null,
                      job.totalVacancies !== undefined && job.totalVacancies !== ''
                        ? { text: isRedactedVal(job.totalVacancies) ? String(job.totalVacancies) : `${job.totalVacancies} Vacancies`, locked: isRedactedVal(job.totalVacancies) }
                        : null,
                      job.deadlineDate
                        ? { text: isRedactedVal(job.deadlineDate) ? String(job.deadlineDate) : `Deadline: ${job.deadlineDate}`, locked: isRedactedVal(job.deadlineDate) }
                        : null
                    ].filter((seg): seg is { text: string; locked: boolean } => Boolean(seg));

                    return (
                      <div
                        key={job.id}
                        className="flex flex-col justify-between gap-2.5 rounded-xl border border-emerald-400/25 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/45 p-3 text-left shadow-md shadow-black/10 transition-all hover:-translate-y-0.5 hover:border-cyan-300/50 hover:shadow-lg"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => (onSelectEarlyAccessJob ? onSelectEarlyAccessJob(job.id, job) : onExplore())}
                              className="min-w-0 flex-1 text-left cursor-pointer group/title"
                            >
                              <span className="block truncate text-xs sm:text-[13px] font-bold text-white group-hover/title:text-emerald-300 transition-colors">
                                {job.title || 'Early Access Opportunity'}
                              </span>
                            </button>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {config.showCountdown !== false && (
                                <span className="flex items-center gap-1 text-[10px] font-black text-cyan-200 tabular-nums font-mono">
                                  <Clock3 className="h-3 w-3 shrink-0" />
                                  <span>{formatRemaining(job.earlyAccessEndsAt, now)}</span>
                                </span>
                              )}
                              {onToggleSaveJob && (
                                <button
                                  type="button"
                                  onClick={() => onToggleSaveJob(job.id)}
                                  title={isSaved ? 'Remove from Saved Jobs' : 'Save Job'}
                                  className={`p-1 rounded-md transition-colors cursor-pointer ${
                                    isSaved ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-400 hover:text-white'
                                  }`}
                                >
                                  <Bookmark className="w-3 h-3 fill-current" />
                                </button>
                              )}
                            </div>
                          </div>

                          {(orgLabel || lockedOrgValue || job.sourceLabel) && (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-300">
                              {orgLabel && <span className="font-semibold truncate">{orgLabel}</span>}
                              {!orgLabel && lockedOrgValue && (
                                <button
                                  type="button"
                                  onClick={handleLockedFieldClick}
                                  className="text-[10px] text-slate-400 hover:text-emerald-300 underline decoration-dotted cursor-pointer text-left"
                                >
                                  {lockedOrgValue}
                                </button>
                              )}
                              {job.sourceLabel && (
                                <span className="inline-flex items-center gap-1 text-[10px] text-emerald-300">
                                  <Building2 className="h-2.5 w-2.5 shrink-0" />
                                  <span>{job.sourceLabel}</span>
                                </span>
                              )}
                            </div>
                          )}

                          {(locationLabel || lockedLocationValue || safeSalary || isSalaryLocked || detailSegments.length > 0) && (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-slate-400">
                              {safeSalary && (
                                <span className="font-bold text-emerald-300">{safeSalary}</span>
                              )}
                              {isSalaryLocked && (
                                <button
                                  type="button"
                                  onClick={handleLockedFieldClick}
                                  className="font-bold text-emerald-300/90 hover:text-emerald-200 underline decoration-dotted cursor-pointer text-left"
                                >
                                  {job.salary}
                                </button>
                              )}
                              {(safeSalary || isSalaryLocked) && (locationLabel || lockedLocationValue || detailSegments.length > 0) && <span aria-hidden="true">·</span>}
                              {locationLabel && (
                                <span className="inline-flex items-center gap-0.5">
                                  <MapPin className="h-2.5 w-2.5 shrink-0 text-slate-500" />
                                  <span>{locationLabel}</span>
                                </span>
                              )}
                              {!locationLabel && lockedLocationValue && (
                                <button
                                  type="button"
                                  onClick={handleLockedFieldClick}
                                  className="hover:text-emerald-300 underline decoration-dotted cursor-pointer text-left"
                                >
                                  {lockedLocationValue}
                                </button>
                              )}
                              {(locationLabel || lockedLocationValue) && detailSegments.length > 0 && <span aria-hidden="true">·</span>}
                              {detailSegments.map((seg, idx) => (
                                <React.Fragment key={`${job.id}-seg-${idx}`}>
                                  {idx > 0 && <span aria-hidden="true">·</span>}
                                  {seg.locked ? (
                                    <button
                                      type="button"
                                      onClick={handleLockedFieldClick}
                                      className="hover:text-emerald-300 underline decoration-dotted cursor-pointer text-left"
                                    >
                                      {seg.text}
                                    </button>
                                  ) : (
                                    <span>{seg.text}</span>
                                  )}
                                </React.Fragment>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2">
                          <span className="text-[10px] font-semibold text-emerald-300/90 inline-flex items-center gap-1">
                            <Crown className="h-3 w-3 shrink-0" />
                            <span>Early Access Unlocked</span>
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => (onSelectEarlyAccessJob ? onSelectEarlyAccessJob(job.id, job) : onExplore())}
                              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-[10px] font-bold transition-colors cursor-pointer"
                            >
                              Details
                            </button>
                            <button
                              type="button"
                              onClick={() => (onApplyEarlyAccessJob ? onApplyEarlyAccessJob(job.id, job) : onExplore())}
                              className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-emerald-300 to-cyan-300 hover:brightness-110 text-slate-950 text-[10px] font-black inline-flex items-center gap-1 shadow-sm transition-all cursor-pointer"
                            >
                              <Send className="h-2.5 w-2.5" />
                              <span>Apply</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between border-t border-white/5 px-3 py-2 text-[10px] text-slate-400 sm:px-4">
                  <span>Your early access gives you extra time to explore these opportunities and apply before they open to everyone.</span>
                  <button
                    type="button"
                    onClick={onExplore}
                    className="shrink-0 font-bold text-emerald-300 hover:text-emerald-200 cursor-pointer whitespace-nowrap ml-2"
                  >
                    Browse in Feed ↓
                  </button>
                </div>
              </div>
            ) : (
              <p className="border-t border-white/5 px-3 py-3 text-[11px] text-slate-400">There are no active early-access jobs right now. This list refreshes automatically.</p>
            )
          ) : (
            <div className="border-t border-white/5 p-3">
              <div className="mb-3 rounded-xl border border-emerald-300/20 bg-gradient-to-r from-emerald-500/10 via-cyan-500/10 to-indigo-500/10 p-3">
                <p className="mb-2 text-xs font-black text-white">Your Early Access advantage</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="flex items-start gap-2 rounded-lg bg-white/[0.04] p-2"><span className="text-base">⚡</span><span className="text-[10px] leading-relaxed text-slate-200"><strong className="block text-emerald-200">See jobs sooner</strong>Explore selected jobs before public release.</span></div>
                  <div className="flex items-start gap-2 rounded-lg bg-white/[0.04] p-2"><span className="text-base">🎯</span><span className="text-[10px] leading-relaxed text-slate-200"><strong className="block text-cyan-200">Apply ahead</strong>Be among the first candidates to apply.</span></div>
                  <div className="flex items-start gap-2 rounded-lg bg-white/[0.04] p-2"><span className="text-base">✨</span><span className="text-[10px] leading-relaxed text-slate-200"><strong className="block text-amber-200">More preparation time</strong>Review opportunities and prepare your application early.</span></div>
                </div>
              </div>
              {previews.length > 0 ? (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {previews.map((item) => (
                    <div key={item.slot} className="flex flex-col gap-1.5 rounded-lg border border-white/10 bg-slate-900 px-3 py-2">
                      <div className="flex items-start justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2 text-[11px] font-semibold text-slate-200">
                          <LockKeyhole className="h-3 w-3 shrink-0 text-emerald-300" />
                          <span className="break-words">{item.title || `Upcoming early-access job #${item.slot}`}</span>
                        </span>
                        {config.showCountdown !== false && (
                          <span className="flex shrink-0 items-center gap-1 text-[10px] font-bold text-emerald-200 tabular-nums font-mono">
                            <Clock3 className="h-3 w-3" />{formatRemaining(item.earlyAccessEndsAt, now)}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-slate-400">
                        {[item.company, item.department, item.city, item.province, item.jobType, item.salary, item.totalVacancies ? `${item.totalVacancies} Vacancies` : '', item.experienceLevel, item.jobCategory, item.deadlineDate ? `Deadline: ${item.deadlineDate}` : '', item.sourceLabel].filter(Boolean).map((value, index) => (
                          <span key={`${item.slot}-${index}`} className="rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5">{value}</span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[10px] text-slate-500">{count > 0 ? 'Unlock Premium to view the available jobs and their individual release times.' : 'New early-access jobs will appear here when available.'}</p>
              )}
              <button type="button" onClick={onUpgrade} className="mt-3 inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-amber-300 via-emerald-300 to-cyan-300 px-3.5 py-2.5 text-[11px] font-black text-slate-950 shadow-lg shadow-emerald-950/30 transition-all hover:brightness-110 cursor-pointer">
                Buy Now to unlock jobs <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          )}
        </details>
      </div>
    </section>
  );
};

