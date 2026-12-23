import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Globe,
  Play,
  CheckCircle2,
  Clock,
  Shield,
  Settings,
  Search,
  Filter,
  RefreshCw,
  AlertTriangle,
  FileText,
  ChevronRight,
  ExternalLink,
  Plus,
  Trash2,
  Check,
  X,
  Sliders,
  Copy,
  Download,
  Eye,
  Pause,
  Layers,
  ArrowRight,
  BarChart2,
  FileSpreadsheet,
  Folder,
  FolderPlus,
  Edit3,
  RotateCcw,
  CheckSquare,
  Square
} from 'lucide-react';
import { Job, Region, ScrapedJobAuditEntry, JobStatus } from '../../types/job';
import { api } from '../../services/api';
import { AdminJobDetailModal } from '../AdminJobDetailModal';
import { AdminQuickEditJobModal } from './AdminQuickEditJobModal';
import { AdminJobFilterPresets } from './AdminJobFilterPresets';
import { suggestJobMetadata } from '../../utils/jobSuggestionEngine';
import { isScrapedJob, calculateJobMissingFields } from '../../utils/jobValidation';
import {
  deriveSourceClassification,
  SourceClassification,
  ExtractionCapability
} from '../../services/scraperClassification';

/* ============================================================================
 * INFORMATIONAL AUTO-DETECTION SUGGESTION BADGE
 * Displays read-only suggestion insights for scraped pending/review jobs.
 * DOES NOT modify, save, or persist any job fields.
 * ============================================================================ */
const JobSuggestionBadge: React.FC<{ job: Job; onConfirmLocation?: (updatedJob: Job) => void; onEditJob?: (job: Job) => void }> = ({ job, onConfirmLocation, onEditJob }) => {
  const [isSaving, setIsSaving] = useState(false);
  const [justConfirmed, setJustConfirmed] = useState(false);

  try {
    if (!isScrapedJob(job)) return null;
    const suggestion = suggestJobMetadata(job);
    if (!suggestion || !suggestion.isScrapedJob) return null;

    const isConfirmed = Boolean(
      justConfirmed ||
      job.isLocationConfirmed ||
      job.isManuallyCorrected ||
      job.metadata?.isLocationConfirmed ||
      job.metadata?.isManuallyCorrected
    );

    const confidenceColor =
      suggestion.confidence === 'HIGH'
        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
        : suggestion.confidence === 'MEDIUM'
        ? 'bg-sky-500/20 text-sky-300 border-sky-500/30'
        : suggestion.confidence === 'LOW'
        ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
        : 'bg-slate-800 text-slate-400 border-slate-700';

    const handleConfirm = async () => {
      setIsSaving(true);
      const now = new Date().toISOString();
      const updated: Job = {
        ...job,
        region: suggestion.suggestedRegion || job.region,
        province: suggestion.suggestedProvince !== undefined ? suggestion.suggestedProvince : job.province,
        city: suggestion.suggestedCity !== undefined ? suggestion.suggestedCity : job.city,
        district: suggestion.suggestedDistrict !== undefined ? suggestion.suggestedDistrict : job.district,
        isLocationConfirmed: true,
        locationConfirmedAt: now,
        isManuallyCorrected: true,
        manuallyCorrectedAt: now,
        metadata: {
          ...(job.metadata || {}),
          isLocationConfirmed: true,
          locationConfirmedAt: now,
          isManuallyCorrected: true,
          manuallyCorrectedAt: now,
          confirmedBy: 'Admin User'
        }
      };

      try {
        if (onConfirmLocation) {
          onConfirmLocation(updated);
        } else {
          await api.jobs.update(job.id, updated);
        }
        setJustConfirmed(true);
      } catch (e) {
        console.error('Failed to confirm location badge:', e);
      } finally {
        setIsSaving(false);
      }
    };

    const handleKeepExisting = async () => {
      setIsSaving(true);
      const now = new Date().toISOString();
      const updated: Job = {
        ...job,
        isLocationConfirmed: true,
        locationConfirmedAt: now,
        isManuallyCorrected: true,
        manuallyCorrectedAt: now,
        metadata: {
          ...(job.metadata || {}),
          isLocationConfirmed: true,
          locationConfirmedAt: now,
          isManuallyCorrected: true,
          manuallyCorrectedAt: now,
          confirmedBy: 'Admin User',
          locationConflictResolved: true
        }
      };

      try {
        if (onConfirmLocation) {
          onConfirmLocation(updated);
        } else {
          await api.jobs.update(job.id, updated);
        }
        setJustConfirmed(true);
      } catch (e) {
        console.error('Failed to keep existing location:', e);
      } finally {
        setIsSaving(false);
      }
    };

    const handleUseNewScraped = async () => {
      setIsSaving(true);
      const now = new Date().toISOString();
      const updated: Job = {
        ...job,
        region: suggestion.suggestedRegion || job.region,
        province: suggestion.suggestedProvince !== undefined ? suggestion.suggestedProvince : job.province,
        city: suggestion.suggestedCity !== undefined ? suggestion.suggestedCity : job.city,
        district: suggestion.suggestedDistrict !== undefined ? suggestion.suggestedDistrict : job.district,
        isLocationConfirmed: true,
        locationConfirmedAt: now,
        isManuallyCorrected: true,
        manuallyCorrectedAt: now,
        metadata: {
          ...(job.metadata || {}),
          isLocationConfirmed: true,
          locationConfirmedAt: now,
          isManuallyCorrected: true,
          manuallyCorrectedAt: now,
          confirmedBy: 'Admin User',
          locationConflictResolved: true
        }
      };

      try {
        if (onConfirmLocation) {
          onConfirmLocation(updated);
        } else {
          await api.jobs.update(job.id, updated);
        }
        setJustConfirmed(true);
      } catch (e) {
        console.error('Failed to apply new scraped location:', e);
      } finally {
        setIsSaving(false);
      }
    };

    return (
      <div className="mt-2.5 p-3 bg-slate-950/90 border border-slate-800 rounded-xl space-y-2 text-xs text-slate-300 shadow-inner">
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800/80 pb-2">
          <div className="flex items-center space-x-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-indigo-400 flex items-center space-x-1">
              <span>🤖 Scraper Auto-Detection</span>
            </span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${confidenceColor}`}>
              {suggestion.confidence} Confidence
            </span>
          </div>

          <div className="flex items-center space-x-1.5">
            {isConfirmed ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                ✅ Location Protected
              </span>
            ) : !suggestion.hasConflict ? (
              <button
                type="button"
                disabled={isSaving}
                onClick={handleConfirm}
                className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500 hover:text-slate-950 border border-emerald-500/30 transition-all cursor-pointer disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : '🎯 Confirm Location'}
              </button>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500/20 text-rose-300 border border-rose-500/30 flex items-center space-x-1">
                <AlertTriangle className="w-3 h-3 text-rose-400" />
                <span>Location Conflict</span>
              </span>
            )}
          </div>
        </div>

        {/* Suggested Location & Category Hierarchy */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
          <div>
            <span className="text-slate-500 font-semibold">Suggested Location: </span>
            <span className="font-bold text-white">
              {suggestion.suggestedRegion}
              {suggestion.suggestedProvince ? ` → ${suggestion.suggestedProvince}` : ''}
              {suggestion.suggestedCity ? ` → ${suggestion.suggestedCity}` : ''}
            </span>
          </div>

          <div>
            <span className="text-slate-500 font-semibold">Suggested Category: </span>
            <span className="font-bold text-white">
              {suggestion.suggestedCategory}
              {suggestion.suggestedGovtCategory ? ` (${suggestion.suggestedGovtCategory})` : ''}
            </span>
          </div>
        </div>

        {/* Conflict Warning Details & Actions if Conflict Present */}
        {suggestion.hasConflict && (
          <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-800/60 text-[11px] text-rose-300 space-y-2">
            <div className="font-bold flex items-center space-x-1.5 text-rose-300">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span>Location Conflict Review Required:</span>
            </div>
            {suggestion.conflictDetails && (
              <p className="text-[11px] text-rose-200/90 leading-tight">
                {suggestion.conflictDetails}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[10px] font-mono">
              <div className="p-1.5 bg-slate-900/90 rounded border border-slate-800">
                <span className="text-slate-400 block font-bold">Existing:</span>
                <span className="text-emerald-300 font-bold">{suggestion.existingLocationStr || `${job.region}${job.province ? ` / ${job.province}` : ''}${job.city ? ` / ${job.city}` : ''}`}</span>
              </div>
              <div className="p-1.5 bg-slate-900/90 rounded border border-slate-800">
                <span className="text-slate-400 block font-bold">New Scraped:</span>
                <span className="text-amber-300 font-bold">{suggestion.suggestedLocationStr || `${suggestion.suggestedRegion}${suggestion.suggestedProvince ? ` / ${suggestion.suggestedProvince}` : ''}${suggestion.suggestedCity ? ` / ${suggestion.suggestedCity}` : ''}`}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-rose-900/50">
              <button
                type="button"
                disabled={isSaving}
                onClick={handleKeepExisting}
                className="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500 hover:text-slate-950 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold transition-all cursor-pointer disabled:opacity-50"
              >
                🛡️ KEEP EXISTING
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleUseNewScraped}
                className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-amber-500/30 text-[10px] font-bold transition-all cursor-pointer disabled:opacity-50"
              >
                🎯 USE NEW SCRAPED LOCATION
              </button>
              {onEditJob && (
                <button
                  type="button"
                  onClick={() => onEditJob(job)}
                  className="px-2.5 py-1 rounded bg-indigo-500/20 hover:bg-indigo-500 text-indigo-300 hover:text-white border border-indigo-500/30 text-[10px] font-bold transition-all cursor-pointer"
                >
                  ✏️ REVIEW / EDIT
                </button>
              )}
            </div>
          </div>
        )}

        {/* Missing Fields Indicators */}
        {suggestion.missingFields && suggestion.missingFields.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[10px] font-bold text-amber-400">Missing Data:</span>
            {suggestion.missingFields.map((field, idx) => (
              <span key={idx} className="px-2 py-0.5 rounded-md bg-amber-950/40 border border-amber-800/40 text-[10px] font-medium text-amber-300">
                {field}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  } catch (err) {
    // Non-destructive fallback: return null if suggestion calculation fails
    return null;
  }
};

export interface SourceGroup {
  id: string;
  name: string;
  description?: string;
  sourceIds: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface ScraperSourceItem {
  id: string;
  name: string;
  url: string;
  category: string;
  region: Region;
  status: 'Active Scheduled' | 'Paused' | 'Error' | string;
  interval?: '15m' | '30m' | '1h' | '6h' | '24h' | '7d' | string;
  depth?: 'Light (10 Jobs)' | 'Standard (25 Jobs)' | 'Deep Crawl (50+ Jobs)' | string;
  keywords: string;
  autoApprove: boolean;
  lastRun?: string;
  scrapedCount?: number;
  healthStatus?: 'Healthy' | 'Jobs Found' | 'No Jobs' | '404' | '403' | 'Timeout' | 'Invalid PDF' | 'HTML' | 'Fetch Error' | 'Database Error' | 'Disabled' | 'healthy' | 'warning' | 'error' | string;
  lastHttpStatus?: number;
  lastSuccessfulScrapeAt?: string;
  lastErrorMessage?: string;
  groupId?: string;
  [key: string]: any;
}

export interface ScraperSourceStat {
  sourceId: string;
  sourceName: string;
  sourceUrl: string;
  startedAt?: string;
  completedAt?: string;
  found?: number;
  newCount?: number;
  dupCount?: number;
  pagesAttempted?: number;
  pagesSuccessful?: number;
  failed?: boolean;
  /** Additive outcome category; legacy failed/error fields remain unchanged. */
  failureCategory?: 'No Jobs Found' | 'Website Unavailable' | 'Extraction Failed' | 'Document Failed' | 'Incomplete Extraction' | 'Duplicate Skipped' | 'Database Save Failed' | 'Database Error' | 'Success' | string;
  error?: string;
  lastSuccessfulScrapeAt?: string;
}

export interface ScraperRunRecord {
  id?: string;
  recordType?: string;
  runId: string;
  batchId?: string;
  timestamp?: string;
  startedAt?: string;
  completedAt?: string;
  mode?: string;
  targetsScraped?: number;
  totalFound: number;
  totalNew?: number;
  approvedCount?: number;
  jobsAccepted?: number;
  newPublished?: number;
  pendingCount?: number;
  newPending?: number;
  totalDuplicates?: number;
  duplicatesFlagged?: number;
  failedSources?: number;
  totalFailedSources?: number;
  stopped?: boolean;
  status?: 'Completed' | 'Partial' | 'Failed' | 'Stopped';
  message?: string;
  sourceId?: string;
  sourceIds?: string[];
  executionTimeMs?: number;
  sourcesStats?: ScraperSourceStat[];
  discoveredJobs?: Array<{
    title: string;
    company: string;
    source: string;
    status: 'Approved' | 'Pending' | 'Duplicate' | 'Error';
    reason?: string;
  }>;
}

export function deriveRunStatus(run: any): 'Completed' | 'Partial' | 'Failed' | 'Stopped' {
  if (run?.stopped === true || run?.status === 'Stopped') {
    return 'Stopped';
  }
  if (run?.status === 'Completed' || run?.status === 'Partial' || run?.status === 'Failed') {
    return run.status;
  }
  const failed = run?.failedSources ?? run?.totalFailedSources ?? 0;
  const total = run?.targetsScraped ?? run?.sourcesStats?.length ?? 1;
  if (failed === 0) return 'Completed';
  if (failed < total) return 'Partial';
  return 'Failed';
}

export function buildScraperRunFeedback(
  res: any,
  context: {
    actionLabel: string;
    successText: string;
    emptyWarningText: string;
  }
): {
  type: 'success' | 'error' | 'info';
  text: string;
  logText: string;
  historyFailed: boolean;
} {
  if (!res?.success) {
    const errText = res?.message || context.emptyWarningText;
    return {
      type: 'error',
      text: errText,
      logText: `${context.actionLabel} warning: ${errText}`,
      historyFailed: false
    };
  }

  const historyFailed =
    res.historyPersistenceMode === 'failed' ||
    (res.historyPersistedToMongo === false && Boolean(res.historyPersistenceError));
  const wasStopped = res.stopped === true || res.status === 'Stopped';

  if (historyFailed) {
    const reason = res.historyPersistenceError || 'database write failed';
    const warningText = `${context.successText} Warning: Run history was NOT saved to MongoDB (${reason}).`;
    return {
      type: 'error',
      text: warningText,
      logText: `${context.actionLabel} warning: Jobs were processed, but run history failed to persist to MongoDB (${reason}).`,
      historyFailed: true
    };
  }

  if (wasStopped) {
    const stoppedText = res.message || `${context.actionLabel} stopped early before all sources finished.`;
    return {
      type: 'info',
      text: stoppedText,
      logText: stoppedText,
      historyFailed: false
    };
  }

  return {
    type: 'success',
    text: context.successText,
    logText: `${context.actionLabel} completed: ${context.successText}`,
    historyFailed: false
  };
}

export function applyResetActiveRunResult(
  res: any,
  setters: {
    setActiveRunStatus: (s: any) => void;
    setIsScrapingActive: (active: boolean) => void;
    logMessage: (msg: string) => void;
    setStatusMessage: (msg: { text: string; type: 'success' | 'error' | 'info' }) => void;
  }
): boolean {
  if (res?.activeRun) {
    setters.setActiveRunStatus(res.activeRun);
  }
  if (res?.success) {
    setters.setIsScrapingActive(false);
    setters.logMessage('Active crawler status reset.');
    setters.setStatusMessage({ text: 'Active crawler status reset.', type: 'info' });
    return true;
  }
  const msg = res?.message || 'Cannot reset active crawler while execution is still running. Stop the run first.';
  setters.logMessage(`Reset blocked: ${msg}`);
  setters.setStatusMessage({ text: msg, type: 'error' });
  return false;
}

export function computeToggledSourceStatus(sources: ScraperSourceItem[], sourceId: string): ScraperSourceItem[] {
  return sources.map(s => {
    if (s.id === sourceId) {
      return {
        ...s,
        status: s.status === 'Active Scheduled' ? 'Paused' : 'Active Scheduled'
      } as ScraperSourceItem;
    }
    return s;
  });
}

export function computeToggledAutoApprove(sources: ScraperSourceItem[], sourceId: string): ScraperSourceItem[] {
  return sources.map(s => {
    if (s.id === sourceId) {
      return { ...s, autoApprove: !s.autoApprove } as ScraperSourceItem;
    }
    return s;
  });
}

export function computeDeletedSourceList(sources: ScraperSourceItem[], sourceId: string): ScraperSourceItem[] {
  return sources.filter(s => s.id !== sourceId);
}

export function computeAddedSourceList(sources: ScraperSourceItem[], newSource: ScraperSourceItem): ScraperSourceItem[] {
  return [newSource, ...sources];
}

export function computeBulkStatusSources(
  sources: ScraperSourceItem[],
  selectedIds: string[],
  enable: boolean
): ScraperSourceItem[] {
  return sources.map(s => {
    if (selectedIds.includes(s.id)) {
      return { ...s, status: enable ? 'Active Scheduled' : 'Paused' } as ScraperSourceItem;
    }
    return s;
  });
}

export function computeBulkAutoApproveSources(
  sources: ScraperSourceItem[],
  selectedIds: string[],
  enable: boolean
): ScraperSourceItem[] {
  return sources.map(s => {
    if (selectedIds.includes(s.id)) {
      return { ...s, autoApprove: enable } as ScraperSourceItem;
    }
    return s;
  });
}

export async function saveAndApplySourceConfigUpdate(params: {
  updatedSources: ScraperSourceItem[];
  saveConfigsFn: (configs: any[]) => Promise<any>;
  setLiveSourcesFn: (sources: ScraperSourceItem[]) => void;
  propsSetSourcesFn?: (sources: ScraperSourceItem[]) => void;
  afterApplyFn?: () => void;
  setStatusMessageFn: (msg: { text: string; type: 'success' | 'error' | 'info' }) => void;
  successText: string;
  fallbackErrorText: string;
}): Promise<boolean> {
  try {
    const res = await params.saveConfigsFn(params.updatedSources);
    if (!res?.success) {
      params.setStatusMessageFn({
        text: res?.message || params.fallbackErrorText,
        type: 'error'
      });
      return false;
    }
    params.setLiveSourcesFn(params.updatedSources);
    if (params.propsSetSourcesFn) {
      params.propsSetSourcesFn(params.updatedSources);
    }
    if (params.afterApplyFn) {
      params.afterApplyFn();
    }
    params.setStatusMessageFn({
      text: params.successText,
      type: 'success'
    });
    return true;
  } catch (err: any) {
    params.setStatusMessageFn({
      text: err?.message || params.fallbackErrorText,
      type: 'error'
    });
    return false;
  }
}

interface AutomatedScraperHubProps {
  scraperSources?: any[];
  setScraperSources?: React.Dispatch<React.SetStateAction<any[]>>;
  jobs: Job[];
  pendingJobs: Job[];
  pendingTotal?: number;
  pendingPage?: number;
  pendingLimit?: number;
  pendingTotalPages?: number;
  onPendingPageChange?: (newPage: number, newLimit?: number) => void;
  onAddJob: (job: Job) => void;
  onBulkAddJobs?: (jobs: Job[]) => void;
  onBulkAddPendingJobs?: (jobs: Job[]) => void;
  onReloadJobs?: () => Promise<void>;
  onApproveJob: (id: string, overrideJob?: Job) => Promise<any> | void;
  onRejectJob: (id: string, reason?: string) => void;
  onOverrideDuplicatesToLive?: (jobsToOverride: Job[]) => void;
  scrapedAuditLogs?: ScrapedJobAuditEntry[];
  setScrapedAuditLogs?: React.Dispatch<React.SetStateAction<ScrapedJobAuditEntry[]>>;
  onOpenPdfParser?: (source?: any) => void;
  onOpenBatchIngestModal?: () => void;
  canDeleteScrapedJobs?: boolean;
}

export type ScraperStep = 'overview' | 'sources' | 'run' | 'history' | 'review' | 'settings';

export const AutomatedScraperHub: React.FC<AutomatedScraperHubProps> = ({
  scraperSources: propsSources,
  setScraperSources: propsSetSources,
  jobs,
  pendingJobs,
  pendingTotal,
  pendingPage = 1,
  pendingLimit = 100,
  pendingTotalPages = 1,
  onPendingPageChange,
  onAddJob,
  onBulkAddJobs,
  onBulkAddPendingJobs,
  onReloadJobs,
  onApproveJob,
  onRejectJob,
  onOverrideDuplicatesToLive,
  onOpenPdfParser,
  onOpenBatchIngestModal,
  canDeleteScrapedJobs = false
}) => {
  // Navigation: Step 1 through Step 6
  const [activeStep, setActiveStep] = useState<ScraperStep>('overview');

  // Live Backend State (Strict MongoDB-backed data)
  const [liveSources, setLiveSources] = useState<ScraperSourceItem[]>([]);
  const [liveRuns, setLiveRuns] = useState<ScraperRunRecord[]>([]);
  const [runHistoryHasMore, setRunHistoryHasMore] = useState(false);
  const [runHistoryCursor, setRunHistoryCursor] = useState<string | null>(null);
  const [runHistoryTotal, setRunHistoryTotal] = useState(0);
  const [isLoadingMoreRuns, setIsLoadingMoreRuns] = useState(false);
  const [schedulerStatus, setSchedulerStatus] = useState<any>(null);
  const [isLoadingLive, setIsLoadingLive] = useState(true);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Filters State
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Active' | 'Paused' | 'Error'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [regionFilter, setRegionFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7days' | '30days'>('all');
  const [historyBatchFilter, setHistoryBatchFilter] = useState<string>('all');
  const [historySourceFilter, setHistorySourceFilter] = useState<string>('all');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'Completed' | 'Partial' | 'Failed' | 'Stopped'>('all');
  const [resultsTypeFilter, setResultsTypeFilter] = useState<'all' | 'Approved' | 'Pending' | 'Duplicate' | 'Error'>('all');
  const [reviewTypeFilter, setReviewTypeFilter] = useState<'all' | 'pending' | 'duplicate' | 'conflict'>('all');
  const [reviewSortOrder, setReviewSortOrder] = useState<'latest' | 'oldest' | 'updated_latest' | 'updated_oldest' | 'expiry_earliest' | 'expiry_latest'>('latest');
  const [reviewCompletenessFilter, setReviewCompletenessFilter] = useState<'all' | 'complete' | 'incomplete' | 'missing_location' | 'missing_apply' | 'missing_source'>('all');
  const [reviewLocationFilter, setReviewLocationFilter] = useState<'all' | 'confirmed' | 'unconfirmed'>('all');
  const [reviewExpiryFilter, setReviewExpiryFilter] = useState<'all' | 'expired' | '7days' | '30days' | 'future' | 'none'>('all');
  const [reviewDeadlineFilter, setReviewDeadlineFilter] = useState<'all' | 'expired' | '7days' | '30days' | 'future' | 'none'>('all');
  const [reviewScrapeDateFilter, setReviewScrapeDateFilter] = useState<'all' | 'today' | '24h' | '7days' | '30days' | 'older'>('all');
  const [reviewProvinceFilter, setReviewProvinceFilter] = useState('all');
  const [reviewCityFilter, setReviewCityFilter] = useState('');
  const [reviewPortalFilter, setReviewPortalFilter] = useState('');
  const [reviewBatchFilter, setReviewBatchFilter] = useState('');
  const [reviewCategoryFilter, setReviewCategoryFilter] = useState('all');

  // Multi-Selection State for Sources
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [selectedReviewIds, setSelectedReviewIds] = useState<string[]>([]);
  const [selectedReviewJobCache, setSelectedReviewJobCache] = useState<Job[]>([]);
  const [isSelectingAllReview, setIsSelectingAllReview] = useState(false);

  // Execution State
  const [isScrapingActive, setIsScrapingActive] = useState(false);
  const isScraperRequestInFlightRef = useRef(false);
  const [activeRunStatus, setActiveRunStatus] = useState<any>(null);
  const [scrapeScanType, setScrapeScanType] = useState<'full' | 'quick' | 'page_range'>('full');
  const [scrapeStartPage, setScrapeStartPage] = useState<number>(1);
  const [scrapeEndPage, setScrapeEndPage] = useState<number>(5);
  const [autoPublishTrusted, setAutoPublishTrusted] = useState(false);
  const [duplicateMode, setDuplicateMode] = useState<'with' | 'without'>('with');
  const [selectedSingleSourceId, setSelectedSingleSourceId] = useState('');
  const [runProgressMessage, setRunProgressMessage] = useState('');
  const [scraperLogs, setScraperLogs] = useState<string[]>([]);
  const [isLogPaused, setIsLogPaused] = useState(false);

  // Direct Live URL Ingestion State
  const [directUrl, setDirectUrl] = useState('');
  const [directOrg, setDirectOrg] = useState('');
  const [directTitle, setDirectTitle] = useState('');
  const [isParsingDirectUrl, setIsParsingDirectUrl] = useState(false);

  // Batch URL Ingestion State
  const [batchUrlsInput, setBatchUrlsInput] = useState('');
  const [isBatchParsing, setIsBatchParsing] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ current: 0, total: 0 });

  // PDF Gazette Ingestion State
  const [directPdfUrl, setDirectPdfUrl] = useState('');
  const [isParsingPdf, setIsParsingPdf] = useState(false);

  // Add Source Modal State
  const [isAddSourceOpen, setIsAddSourceOpen] = useState(false);
  const [newSourceName, setNewSourceName] = useState('');
  const [newSourceUrl, setNewSourceUrl] = useState('');
  const [newSourceCategory, setNewSourceCategory] = useState<ScraperSourceItem['category']>('Government Sector');
  const [newSourceRegion, setNewSourceRegion] = useState<Region>('Pakistan');
  const [newSourceInterval, setNewSourceInterval] = useState<'15m' | '30m' | '1h' | '6h' | '24h' | '7d'>('24h');
  const [newSourceKeywords, setNewSourceKeywords] = useState('');
  const [newSourceAutoApprove, setNewSourceAutoApprove] = useState(false);

  // Inspect Run / Job Modal State
  const [inspectingRun, setInspectingRun] = useState<ScraperRunRecord | null>(null);
  const [inspectingJob, setInspectingJob] = useState<Job | null>(null);
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [editingSelectedJobs, setEditingSelectedJobs] = useState<Job[]>([]);

  // Global Settings State
  const [globalInterval, setGlobalInterval] = useState('24h');
  const [globalDepth, setGlobalDepth] = useState('Standard (25 Jobs)');
  const [globalKeywords, setGlobalKeywords] = useState('jobs, careers, recruitment, vacancies, officers, lecturer');
  const [globalAutoApprove, setGlobalAutoApprove] = useState(false);
  const [globalSchedulerEnabled, setGlobalSchedulerEnabled] = useState(true);
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Scheduled Scraper Scope State (Authoritative Connection to Background Scheduler)
  const [scheduledScope, setScheduledScope] = useState<'all' | 'selected' | 'group' | 'working' | 'failed' | 'single'>('all');
  const [scheduledGroupId, setScheduledGroupId] = useState<string>('');
  const [scheduledSingleSourceId, setScheduledSingleSourceId] = useState<string>('');
  const [scheduledSelectedSourceIds, setScheduledSelectedSourceIds] = useState<string[]>([]);
  const [scheduledScanMode, setScheduledScanMode] = useState<'since_last' | 'complete' | 'page_range'>('since_last');
  const [scheduledStartPage, setScheduledStartPage] = useState<number>(1);
  const [scheduledEndPage, setScheduledEndPage] = useState<number>(1);
  const [scheduledDuplicateMode, setScheduledDuplicateMode] = useState<'with' | 'without'>('with');

  // Source Groups State
  const [sourceGroups, setSourceGroups] = useState<SourceGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>('all');
  const [healthFilter, setHealthFilter] = useState<string>('all');
  const [classificationFilter, setClassificationFilter] = useState<'all' | 'working' | 'unverified' | 'partial' | 'unavailable'>('all');
  const [capabilityFilter, setCapabilityFilter] = useState<'all' | 'configured-pdf' | 'proven-pdf' | 'configured-portal' | 'proven-portal'>('all');
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
  const [groupModalMode, setGroupModalMode] = useState<'create' | 'edit'>('create');
  const [editingGroup, setEditingGroup] = useState<SourceGroup | null>(null);
  const [groupNameInput, setGroupNameInput] = useState('');
  const [groupDescInput, setGroupDescInput] = useState('');

  // Pending Queue Real-Time MongoDB State (Step 5)
  const [localPendingJobs, setLocalPendingJobs] = useState<Job[]>(pendingJobs || []);
  const [isProcessingReview, setIsProcessingReview] = useState(false);
  const [isRefreshingReview, setIsRefreshingReview] = useState(false);
  const [confirmDeleteReviewJob, setConfirmDeleteReviewJob] = useState<Job | null>(null);
  const [deletingReviewJobId, setDeletingReviewJobId] = useState<string | null>(null);
  const [isConfirmBulkDeleteReviewOpen, setIsConfirmBulkDeleteReviewOpen] = useState(false);
  const [isConfirmBulkRejectReviewOpen, setIsConfirmBulkRejectReviewOpen] = useState(false);
  const [bulkRejectReviewReason, setBulkRejectReviewReason] = useState('Rejected by admin from Duplicates & Review');

  // -------------------------------------------------------------
  // Data Fetching: Live MongoDB Scraper APIs
  // -------------------------------------------------------------
  const fetchPendingQueue = useCallback(async () => {
    try {
      const res = await api.jobs.getPendingQueue({ page: pendingPage, limit: pendingLimit });
      if (res?.isDatabaseUnavailable || res?.errorType === 'TransientDatabaseError' || res?.errorType === 'DatabaseUnavailable') {
        setStatusMessage({
          text: res.message || 'Authoritative database (MongoDB) is temporarily unavailable. Operations paused to maintain data integrity.',
          type: 'error'
        });
        return;
      }
      const list = res?.pendingJobs || res?.jobs;
      if (res?.success && Array.isArray(list)) {
        setLocalPendingJobs(list);
      }
    } catch (err: any) {
      console.error('Error fetching pending queue:', err);
      setStatusMessage({
        text: `Authoritative pending database unavailable: ${err.message || 'Network error'}`,
        type: 'error'
      });
    }
    if (onReloadJobs) {
      await onReloadJobs();
    }
  }, [onReloadJobs, pendingPage, pendingLimit]);

  const fetchLiveScraperData = useCallback(async () => {
    setIsLoadingLive(true);
    try {
      // 1. Fetch Sources
      const configsRes = await api.scraper.getConfigs();
      if (configsRes?.success && Array.isArray(configsRes.configs)) {
        setLiveSources(configsRes.configs);
        if (propsSetSources) {
          propsSetSources(configsRes.configs);
        }
      } else if (propsSources && propsSources.length > 0) {
        setLiveSources(propsSources);
      }

      // 2. Fetch the first bounded page of run history.
      const runsRes = await api.scraper.getRunsPage(0, 50);
      if (runsRes?.success && Array.isArray(runsRes.runs)) {
        setLiveRuns(runsRes.runs);
        setRunHistoryHasMore(Boolean(runsRes.hasMore));
        setRunHistoryCursor(typeof runsRes.nextCursor === 'string' ? runsRes.nextCursor : null);
        setRunHistoryTotal(Number.isFinite(Number(runsRes.total)) ? Number(runsRes.total) : runsRes.runs.length);
      } else {
        setLiveRuns([]);
        setRunHistoryHasMore(false);
        setRunHistoryCursor(null);
        setRunHistoryTotal(0);
      }

      // 3. Load authoritative scheduler settings independently from runtime diagnostics.
      const schedulerSettingsRes = await api.scraper.getSchedulerSettings();
      if (!schedulerSettingsRes?.success || !schedulerSettingsRes.settings) {
        setStatusMessage({
          text: schedulerSettingsRes?.message || 'Could not load authoritative scheduler settings. Existing form values were left unchanged.',
          type: 'error'
        });
      } else {
        const schedSettings = schedulerSettingsRes.settings;
        if (schedSettings.enabled !== undefined) setGlobalSchedulerEnabled(Boolean(schedSettings.enabled));
        if (typeof schedSettings.interval === 'string') setGlobalInterval(schedSettings.interval);
        if (typeof schedSettings.depth === 'string') setGlobalDepth(schedSettings.depth);
        if (typeof schedSettings.keywords === 'string') setGlobalKeywords(schedSettings.keywords);
        if (schedSettings.autoApprove !== undefined) setGlobalAutoApprove(Boolean(schedSettings.autoApprove));
        if (schedSettings.scope) setScheduledScope(schedSettings.scope);
        setScheduledGroupId(typeof schedSettings.selectedGroupId === 'string' ? schedSettings.selectedGroupId : '');
        setScheduledSingleSourceId(typeof schedSettings.singleSourceId === 'string' ? schedSettings.singleSourceId : '');
        setScheduledSelectedSourceIds(Array.isArray(schedSettings.selectedSourceIds) ? schedSettings.selectedSourceIds : []);
        setScheduledScanMode(schedSettings.scanMode || 'since_last');
        setScheduledStartPage(Number.isSafeInteger(schedSettings.startPage) && schedSettings.startPage > 0 ? schedSettings.startPage : 1);
        setScheduledEndPage(Number.isSafeInteger(schedSettings.endPage) && schedSettings.endPage > 0 ? schedSettings.endPage : 1);
        setScheduledDuplicateMode(schedSettings.duplicateMode === 'without' ? 'without' : 'with');
      }

      // Runtime status is diagnostic only; it must not be the source of form values.
      const statusRes = await api.scraper.getSchedulerStatus();
      if (statusRes?.success && statusRes.status) {
        setSchedulerStatus(statusRes.status);
      }

      // 4. Fetch Source Groups
      const groupsRes = await api.scraper.getGroups();
      if (groupsRes?.success && Array.isArray(groupsRes.groups)) {
        setSourceGroups(groupsRes.groups);
      }

      // 5. Fetch Pending Jobs Queue
      const pendingRes = await api.jobs.getPendingQueue({ page: pendingPage, limit: pendingLimit });
      if (pendingRes?.isDatabaseUnavailable || pendingRes?.errorType === 'TransientDatabaseError' || pendingRes?.errorType === 'DatabaseUnavailable') {
        setStatusMessage({
          text: pendingRes.message || 'Authoritative database (MongoDB) is temporarily unavailable.',
          type: 'error'
        });
      } else {
        const pendingList = pendingRes?.pendingJobs || pendingRes?.jobs;
        if (pendingRes?.success && Array.isArray(pendingList)) {
          setLocalPendingJobs(pendingList);
        }
      }
    } catch (err: any) {
      console.error('Error fetching live scraper data:', err);
      setStatusMessage({
        text: `Error connecting to scraper backend: ${err.message || 'Network error'}`,
        type: 'error'
      });
    } finally {
      setIsLoadingLive(false);
    }
  }, [propsSources, propsSetSources]);

  useEffect(() => {
    if (pendingJobs && pendingJobs.length > 0) {
      setLocalPendingJobs(pendingJobs);
    }
  }, [pendingJobs]);

  useEffect(() => {
    fetchLiveScraperData();
  }, [fetchLiveScraperData]);

  const sourcesList = useMemo(() => {
    return liveSources.length > 0 ? liveSources : (propsSources || []);
  }, [liveSources, propsSources]);

  // Derived Smart Source Classifications Map (Pure in-memory calculation)
  const classificationsMap = useMemo(() => {
    const map = new Map<string, SourceClassification>();
    for (const source of sourcesList) {
      map.set(source.id, deriveSourceClassification(source));
    }
    return map;
  }, [sourcesList]);

  // Set default selected sources if empty
  useEffect(() => {
    if (selectedSourceIds.length === 0 && sourcesList.length > 0) {
      setSelectedSourceIds(sourcesList.map(s => s.id));
    }
  }, [sourcesList]);

  // -------------------------------------------------------------
  // Overview & Results Calculated Metrics (Real backend data only)
  // -------------------------------------------------------------
  const metrics = useMemo(() => {
    let totalFound = 0;
    let totalApproved = 0;
    let totalDuplicates = 0;
    let totalErrors = 0;

    // A scheduled batch summary aggregates its source-level child runs.
    // Count the parent once, not both parent and children; keep standalone manual
    // runs and scheduler diagnostics in the metrics.
    const summarizedBatchIds = new Set(
      liveRuns
        .filter(run => run.recordType === 'batch_summary' && run.batchId)
        .map(run => String(run.batchId))
    );
    const metricRuns = liveRuns.filter(run =>
      run.recordType === 'batch_summary' ||
      run.recordType === 'scheduler_diagnostic' ||
      !run.batchId ||
      !summarizedBatchIds.has(String(run.batchId))
    );

    metricRuns.forEach(r => {
      totalFound += r.totalFound || 0;
      totalApproved += r.newPublished ?? r.approvedCount ?? r.jobsAccepted ?? 0;
      totalDuplicates += r.duplicatesFlagged ?? r.totalDuplicates ?? 0;
      const runFailedSources = r.failedSources ?? r.totalFailedSources ?? (r.sourcesStats ? r.sourcesStats.filter(s => s.failed).length : 0);
      if (runFailedSources > 0) {
        totalErrors += runFailedSources;
      } else if (r.status === 'Failed') {
        totalErrors += 1;
      }
    });

    const pendingJobsCount = pendingTotal !== undefined ? pendingTotal : pendingJobs.length;

    return {
      totalFound,
      approvedCount: totalApproved,
      pendingCount: pendingJobsCount,
      duplicatesCount: totalDuplicates,
      errorsCount: totalErrors,
      hasRuns: liveRuns.length > 0
    };
  }, [liveRuns, pendingJobs, pendingTotal]);

  const [isTriggeringTick, setIsTriggeringTick] = useState(false);

  const handleTriggerTick = async () => {
    setIsTriggeringTick(true);
    setStatusMessage({ text: 'Triggering dynamic scheduler tick...', type: 'info' });
    try {
      const res = await api.scraper.schedulerTick();
      if (res?.success) {
        setStatusMessage({
          text: `Scheduler tick executed successfully! ${res.summary || ''}`,
          type: 'success'
        });
        await fetchLiveScraperData();
      } else {
        setStatusMessage({
          text: res?.message || 'Scheduler tick failed to execute.',
          type: 'error'
        });
      }
    } catch (err: any) {
      setStatusMessage({
        text: `Error executing scheduler tick: ${err?.message || 'Network error'}`,
        type: 'error'
      });
    } finally {
      setIsTriggeringTick(false);
    }
  };

  const lastRunDisplay = useMemo(() => {
    if (liveRuns.length > 0 && (liveRuns[0].completedAt || liveRuns[0].startedAt || liveRuns[0].timestamp)) {
      const ts = liveRuns[0].completedAt || liveRuns[0].startedAt || liveRuns[0].timestamp;
      try {
        return new Date(ts).toLocaleString();
      } catch {
        return ts;
      }
    }
    const runsWithDate = (schedulerStatus?.sources || [])
      .map((s: any) => s.lastRunAt)
      .filter(Boolean)
      .sort((a: string, b: string) => new Date(b).getTime() - new Date(a).getTime());
    if (runsWithDate.length > 0) {
      try {
        return new Date(runsWithDate[0]).toLocaleString();
      } catch {
        return runsWithDate[0];
      }
    }
    return 'Not run yet';
  }, [liveRuns, schedulerStatus]);

  const nextRunDisplay = useMemo(() => {
    const activeFuture = (schedulerStatus?.sources || [])
      .filter((s: any) => s.status === 'Active Scheduled' && s.nextRunAt)
      .map((s: any) => s.nextRunAt)
      .sort((a: string, b: string) => new Date(a).getTime() - new Date(b).getTime());
    if (activeFuture.length > 0) {
      try {
        return new Date(activeFuture[0]).toLocaleString();
      } catch {
        return activeFuture[0];
      }
    }
    return schedulerStatus?.isRunning ? 'Dynamic (checks every 2m)' : 'Scheduler paused';
  }, [schedulerStatus]);

  // -------------------------------------------------------------
  // Filtered Sources for Step 1
  // -------------------------------------------------------------
  const filteredSources = useMemo(() => {
    return sourcesList.filter(source => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = source.name?.toLowerCase().includes(q);
        const matchesUrl = source.url?.toLowerCase().includes(q);
        const matchesKeywords = source.keywords?.toLowerCase().includes(q);
        if (!matchesName && !matchesUrl && !matchesKeywords) return false;
      }

      if (statusFilter !== 'all') {
        if (statusFilter === 'Active' && source.status !== 'Active Scheduled') return false;
        if (statusFilter === 'Paused' && source.status !== 'Paused') return false;
        if (statusFilter === 'Error' && source.healthStatus !== 'error' && !['404', '403', 'Timeout', 'Invalid PDF', 'HTML', 'Fetch Error', 'Database Error'].includes(source.healthStatus || '')) return false;
      }

      if (categoryFilter !== 'all' && source.category !== categoryFilter) return false;
      if (regionFilter !== 'all' && source.region !== regionFilter) return false;

      // Group filter
      if (selectedGroupId !== 'all') {
        const group = sourceGroups.find(g => g.id === selectedGroupId);
        if (!group || !group.sourceIds.includes(source.id)) return false;
      }

      // Granular Health filter
      if (healthFilter !== 'all') {
        const isPaused = source.status === 'Paused' || source.status === 'Disabled';
        const rowClass = classificationsMap.get(source.id);
        const rawHealth = (source.healthStatus || '').trim();
        const isUnverifiedDefault = (!rawHealth || rawHealth.toLowerCase() === 'healthy') && !rowClass?.historicallyProven;
        const actualHealth = isPaused
          ? 'Disabled'
          : isUnverifiedDefault
          ? 'Unverified'
          : (rawHealth || (source.scrapedCount && source.scrapedCount > 0 ? 'Jobs Found' : 'Unverified'));
        if (healthFilter === 'Failed') {
          if (!['404', '403', 'Timeout', 'Invalid PDF', 'HTML', 'Fetch Error', 'Database Error', 'error'].includes(actualHealth)) return false;
        } else if (actualHealth.toLowerCase() !== healthFilter.toLowerCase()) {
          return false;
        }
      }

      // Smart Classification filter
      if (classificationFilter !== 'all') {
        const classification = classificationsMap.get(source.id);
        if (classificationFilter === 'working' && classification?.overallStatus !== 'Working') return false;
        if (classificationFilter === 'unverified' && classification?.overallStatus !== 'Configured / Not Yet Verified') return false;
        if (classificationFilter === 'partial' && classification?.overallStatus !== 'Partial') return false;
        if (classificationFilter === 'unavailable' && classification?.overallStatus !== 'Unavailable') return false;
      }

      // Smart Capability filter
      if (capabilityFilter !== 'all') {
        const classification = classificationsMap.get(source.id);
        if (capabilityFilter === 'configured-pdf' && !classification?.configuredCapabilities.includes('PDF')) return false;
        if (capabilityFilter === 'proven-pdf' && !classification?.provenCapabilities.includes('PDF')) return false;
        if (capabilityFilter === 'configured-portal' && !classification?.configuredCapabilities.includes('Portal')) return false;
        if (capabilityFilter === 'proven-portal' && !classification?.provenCapabilities.includes('Portal')) return false;
      }

      return true;
    });
  }, [sourcesList, searchQuery, statusFilter, categoryFilter, regionFilter, selectedGroupId, healthFilter, sourceGroups, classificationFilter, capabilityFilter, classificationsMap]);

  // -------------------------------------------------------------
  // Filtered Runs for Step 5: History
  // -------------------------------------------------------------
  const handleLoadMoreRuns = useCallback(async () => {
    if (isLoadingMoreRuns || !runHistoryHasMore || !runHistoryCursor) return;
    setIsLoadingMoreRuns(true);
    try {
      const response = await api.scraper.getRunsPage(0, 50, runHistoryCursor);
      if (response?.success && Array.isArray(response.runs)) {
        setLiveRuns(previous => {
          const existingIds = new Set(previous.map(run => run.runId || run.id).filter(Boolean));
          const additions = response.runs.filter((run: ScraperRunRecord) => !existingIds.has(run.runId || run.id));
          return [...previous, ...additions];
        });
        setRunHistoryHasMore(Boolean(response.hasMore));
        setRunHistoryCursor(typeof response.nextCursor === 'string' ? response.nextCursor : null);
        setRunHistoryTotal(Number.isFinite(Number(response.total)) ? Number(response.total) : runHistoryTotal);
      } else {
        setStatusMessage({ text: response?.message || 'Unable to load more scraper history.', type: 'error' });
      }
    } catch (error: any) {
      setStatusMessage({ text: error?.message || 'Unable to load more scraper history.', type: 'error' });
    } finally {
      setIsLoadingMoreRuns(false);
    }
  }, [isLoadingMoreRuns, runHistoryHasMore, runHistoryCursor, runHistoryTotal]);

  const availableHistoryBatchIds = useMemo(() => {
    return Array.from(new Set(liveRuns.map(run => String(run.batchId || '').trim()).filter(Boolean)))
      .sort((a, b) => b.localeCompare(a));
  }, [liveRuns]);

  const availableHistorySources = useMemo(() => {
    const byId = new Map<string, string>();
    liveRuns.forEach(run => {
      (run.sourcesStats || []).forEach(source => {
        if (source.sourceId) byId.set(source.sourceId, source.sourceName || source.sourceId);
      });
      if (run.sourceId) byId.set(run.sourceId, run.sourceId);
    });
    return Array.from(byId.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [liveRuns]);

  const filteredRuns = useMemo(() => {
    return liveRuns.filter(run => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const runIdMatch = (run.runId || run.id || '').toLowerCase().includes(q);
        const batchIdMatch = String(run.batchId || '').toLowerCase().includes(q);
        const msgMatch = (run.message || '').toLowerCase().includes(q);
        if (!runIdMatch && !batchIdMatch && !msgMatch) return false;
      }

      if (historyBatchFilter !== 'all' && run.batchId !== historyBatchFilter) return false;
      if (historySourceFilter !== 'all') {
        const sourceMatches =
          run.sourceId === historySourceFilter ||
          (Array.isArray(run.sourceIds) && run.sourceIds.includes(historySourceFilter)) ||
          (run.sourcesStats || []).some(source => source.sourceId === historySourceFilter);
        if (!sourceMatches) return false;
      }
      if (historyStatusFilter !== 'all' && deriveRunStatus(run) !== historyStatusFilter) return false;

      if (dateFilter !== 'all') {
        const runTime = run.startedAt || run.timestamp;
        const timestamp = runTime ? new Date(runTime).getTime() : NaN;
        if (!Number.isFinite(timestamp)) return false;
        if (dateFilter === 'today') {
          const dateKey = (value: Date) => value.toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
          if (dateKey(new Date(timestamp)) !== dateKey(new Date())) return false;
        } else {
          const days = dateFilter === '7days' ? 7 : 30;
          const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
          if (timestamp < cutoff || timestamp > Date.now()) return false;
        }
      }

      return true;
    });
  }, [liveRuns, searchQuery, dateFilter, historyBatchFilter, historySourceFilter, historyStatusFilter]);

  // -------------------------------------------------------------
  // Review Queue Items (Pending jobs & duplicate warnings from MongoDB)
  // -------------------------------------------------------------
  const effectivePendingList = useMemo(() => {
    return localPendingJobs.length > 0 ? localPendingJobs : (pendingJobs || []);
  }, [localPendingJobs, pendingJobs]);

  const pendingOnlyCount = useMemo(() => {
    return effectivePendingList.filter(j => !((j as any).isDuplicate || (j as any).duplicateWarning || j.description?.toLowerCase().includes('duplicate'))).length;
  }, [effectivePendingList]);

  const duplicateCount = useMemo(() => {
    return effectivePendingList.filter(j => (j as any).isDuplicate || (j as any).duplicateWarning || j.description?.toLowerCase().includes('duplicate')).length;
  }, [effectivePendingList]);

  const locationConflictCount = useMemo(() => {
    return effectivePendingList.filter(j => {
      try {
        const sugg = suggestJobMetadata(j);
        return Boolean(sugg && sugg.hasConflict);
      } catch {
        return false;
      }
    }).length;
  }, [effectivePendingList]);

  const selectedDuplicateCount = useMemo(() => {
    const selectedJobs = new Map([...selectedReviewJobCache, ...effectivePendingList]
      .filter(job => selectedReviewIds.includes(job.id))
      .map(job => [job.id, job]));
    return Array.from(selectedJobs.values()).filter(job =>
      (job as any).isDuplicate || (job as any).duplicateWarning || job.description?.toLowerCase().includes('duplicate')
    ).length;
  }, [effectivePendingList, selectedReviewIds, selectedReviewJobCache]);

  const filterReviewCollection = (pendingCollection: Job[]) => {
    const filtered = pendingCollection.filter(job => {
      const isDuplicate = (job as any).isDuplicate || (job as any).duplicateWarning ||
        job.description?.toLowerCase().includes('duplicate') ||
        ((job as any).confidenceScore && (job as any).confidenceScore < 60);

      if (reviewTypeFilter === 'pending' && isDuplicate) return false;
      if (reviewTypeFilter === 'duplicate' && !isDuplicate) return false;
      if (reviewTypeFilter === 'conflict') {
        try {
          const sugg = suggestJobMetadata(job);
          if (!sugg || !sugg.hasConflict) return false;
        } catch {
          return false;
        }
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = job.title?.toLowerCase().includes(q);
        const matchCompany = job.company?.toLowerCase().includes(q);
        const matchPortal = ((job as any).sourcePortal || job.scraperSourceName || job.scrapedSourceDomain || '').toLowerCase().includes(q);
        if (!matchTitle && !matchCompany && !matchPortal) return false;
      }

      const portal = String((job as any).sourcePortal || job.scraperSourceName || job.scrapedSourceDomain || '').toLowerCase();
      if (sourceFilter !== 'all' && !portal.includes(sourceFilter.toLowerCase())) return false;
      if (reviewPortalFilter.trim() && !portal.includes(reviewPortalFilter.trim().toLowerCase())) return false;
      if (reviewBatchFilter.trim() && String((job as any).scraperBatchId || '').toLowerCase() !== reviewBatchFilter.trim().toLowerCase()) return false;
      if (reviewCategoryFilter !== 'all' && job.jobCategory !== reviewCategoryFilter) return false;
      const hasApplyUrl = Boolean((job as any).applicationUrl || (job as any).originalApplyUrl || (job as any).externalApplyUrl || (job as any).applyUrl);
      const hasSourceUrl = Boolean((job as any).sourceUrl || (job as any).scraperSourceUrl);
      const isComplete = Boolean(job.title?.trim() && job.company?.trim() && job.description?.trim() && (job.city || job.province || job.district || (job.country && job.country !== 'Pakistan')));
      if (reviewCompletenessFilter === 'complete' && !isComplete) return false;
      if (reviewCompletenessFilter === 'incomplete' && isComplete) return false;
      if (reviewCompletenessFilter === 'missing_location' && (job.city || job.province || job.district || (job.country && job.country !== 'Pakistan'))) return false;
      if (reviewCompletenessFilter === 'missing_apply' && hasApplyUrl) return false;
      if (reviewCompletenessFilter === 'missing_source' && hasSourceUrl) return false;
      const locationConfirmed = Boolean((job as any).isLocationConfirmed ?? job.metadata?.isLocationConfirmed ?? false);
      if (reviewLocationFilter === 'confirmed' && !locationConfirmed) return false;
      if (reviewLocationFilter === 'unconfirmed' && locationConfirmed) return false;
      if (reviewProvinceFilter !== 'all' && job.province !== reviewProvinceFilter) return false;
      if (reviewCityFilter.trim() && !(job.city || '').toLowerCase().includes(reviewCityFilter.trim().toLowerCase())) return false;
      const matchesReviewDate = (rawDate: unknown, filter: string) => {
        if (filter === 'all') return true;
        if (!rawDate) return filter === 'none';
        const parsedDate = new Date(String(rawDate));
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(rawDate))) parsedDate.setHours(23, 59, 59, 999);
        const time = parsedDate.getTime();
        if (!Number.isFinite(time)) return filter === 'none';
        const days = (time - Date.now()) / 86400000;
        if (filter === 'expired') return days < 0;
        if (filter === '7days') return days >= 0 && days <= 7;
        if (filter === '30days') return days >= 0 && days <= 30;
        if (filter === 'future') return days > 30;
        return true;
      };
      if (!matchesReviewDate((job as any).expiryDate, reviewExpiryFilter)) return false;
      if (!matchesReviewDate((job as any).deadlineDate, reviewDeadlineFilter)) return false;
      if (reviewScrapeDateFilter !== 'all') {
        const raw = (job as any).lastScrapedAt || (job as any).scrapedAt || (job as any).createdAt || job.postedAt;
        const time = raw ? new Date(raw).getTime() : NaN;
        if (!Number.isFinite(time)) return false;
        const ageHours = (Date.now() - time) / 3600000;
        const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
        const scrapeDayKey = new Date(time).toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
        if (reviewScrapeDateFilter === 'today' && scrapeDayKey !== todayKey) return false;
        if (reviewScrapeDateFilter === '24h' && (ageHours < 0 || ageHours > 24)) return false;
        if (reviewScrapeDateFilter === '7days' && (ageHours < 0 || ageHours > 168)) return false;
        if (reviewScrapeDateFilter === '30days' && (ageHours < 0 || ageHours > 720)) return false;
        if (reviewScrapeDateFilter === 'older' && ageHours <= 720) return false;
      }
      return true;
    });
    const timestampFor = (job: Job, mode: 'scraped' | 'updated') => {
      const value = mode === 'scraped'
        ? ((job as any).lastScrapedAt || (job as any).scrapedAt || (job as any).createdAt || job.postedAt)
        : ((job as any).updatedAt || (job as any).lastUpdatedAt || (job as any).createdAt || job.postedAt);
      const parsed = value ? new Date(value).getTime() : NaN;
      return Number.isFinite(parsed) ? parsed : 0;
    };
    return [...filtered].sort((a, b) => {
      if (reviewSortOrder.startsWith('expiry_')) {
        const aExpiry = Date.parse(String((a as any).expiryDate || ''));
        const bExpiry = Date.parse(String((b as any).expiryDate || ''));
        const aValid = Number.isFinite(aExpiry); const bValid = Number.isFinite(bExpiry);
        if (!aValid || !bValid) return aValid ? -1 : bValid ? 1 : 0;
        return reviewSortOrder === 'expiry_earliest' ? aExpiry - bExpiry : bExpiry - aExpiry;
      }
      const useUpdated = reviewSortOrder.startsWith('updated_');
      const delta = timestampFor(a, useUpdated ? 'updated' : 'scraped') - timestampFor(b, useUpdated ? 'updated' : 'scraped');
      return reviewSortOrder.endsWith('oldest') ? delta : -delta;
    });
  };

  const reviewItems = useMemo(() => filterReviewCollection(effectivePendingList), [effectivePendingList, reviewTypeFilter, searchQuery, sourceFilter, reviewSortOrder, reviewCompletenessFilter, reviewLocationFilter, reviewExpiryFilter, reviewDeadlineFilter, reviewScrapeDateFilter, reviewProvinceFilter, reviewCityFilter, reviewPortalFilter, reviewCategoryFilter, reviewBatchFilter]);

  const handleSelectAllFilteredReviewAcrossPages = async () => {
    if (isSelectingAllReview) return;
    setIsSelectingAllReview(true);
    try {
      const firstPage: any = await api.jobs.getPendingQueue({ page: 1, limit: 200 });
      if (!firstPage?.success || !Array.isArray(firstPage.pendingJobs)) throw new Error(firstPage?.message || 'Could not load the first pending page.');
      const totalPages = Math.max(1, Number(firstPage.totalPages) || 1);
      if (totalPages > 25) throw new Error('The pending queue is larger than the safe all-pages selection limit (5,000 records). Narrow filters or use page-by-page selection.');
      const remainingPages = await Promise.all(Array.from({ length: totalPages - 1 }, (_, index) => api.jobs.getPendingQueue({ page: index + 2, limit: 200 })));
      if (remainingPages.some((page: any) => !page?.success || !Array.isArray(page.pendingJobs))) throw new Error('One or more pending pages could not be loaded. No new selection was applied.');
      const allPending = [...firstPage.pendingJobs, ...remainingPages.flatMap((page: any) => page.pendingJobs)];
      const allFiltered = filterReviewCollection(allPending);
      if (allFiltered.length > 500) throw new Error(`${allFiltered.length} jobs match. Existing bulk endpoints safely process up to 500 IDs per operation; narrow filters to 500 or fewer.`);
      setSelectedReviewIds(allFiltered.map(job => job.id));
      setSelectedReviewJobCache(allFiltered);
      setStatusMessage({ text: `Selected ${allFiltered.length} filtered review jobs across ${totalPages} page(s).`, type: 'success' });
    } catch (err: any) {
      setStatusMessage({ text: err?.message || 'Could not select all filtered review jobs.', type: 'error' });
    } finally {
      setIsSelectingAllReview(false);
    }
  };

  // -------------------------------------------------------------
  // Results Feed Items (Discovered Jobs from recent runs & live db)
  // -------------------------------------------------------------
  const resultsItems = useMemo(() => {
    const list: Array<{
      id: string;
      title: string;
      company: string;
      portal: string;
      date: string;
      status: 'Approved' | 'Pending' | 'Duplicate' | 'Error';
      reason?: string;
      rawJob?: Job;
    }> = [];

    // Add approved live jobs
    jobs.slice(0, 50).forEach(j => {
      list.push({
        id: j.id,
        title: j.title,
        company: j.company,
        portal: (j as any).sourcePortal || j.scraperSourceName || j.scrapedSourceDomain || 'Official Portal',
        date: j.createdAt || new Date().toISOString(),
        status: 'Approved',
        rawJob: j
      });
    });

    // Add pending & duplicate jobs
    pendingJobs.slice(0, 50).forEach(pj => {
      const isDup = (pj as any).isDuplicate || (pj as any).duplicateWarning || pj.description?.toLowerCase().includes('duplicate');
      list.push({
        id: pj.id,
        title: pj.title,
        company: pj.company,
        portal: (pj as any).sourcePortal || pj.scraperSourceName || pj.scrapedSourceDomain || 'Web Scraper',
        date: pj.createdAt || new Date().toISOString(),
        status: isDup ? 'Duplicate' : 'Pending',
        reason: isDup ? 'Similar vacancy found in database' : 'Awaiting admin approval',
        rawJob: pj
      });
    });

    // Filter results by resultsTypeFilter
    if (resultsTypeFilter !== 'all') {
      return list.filter(item => item.status === resultsTypeFilter);
    }

    return list;
  }, [jobs, pendingJobs, resultsTypeFilter]);

  // -------------------------------------------------------------
  // Execution Handlers (Step 2: Run Scraper)
  // -------------------------------------------------------------
  const logMessage = (msg: string) => {
    const timestamp = new Date().toLocaleTimeString();
    if (!isLogPaused) {
      setScraperLogs(prev => [`[${timestamp}] ${msg}`, ...prev.slice(0, 200)]);
    }
  };

  // Run All Enabled Sources
  const handleRunAllSources = async () => {
    const enabledSources = sourcesList.filter(s => s.status === 'Active Scheduled');
    if (enabledSources.length === 0) {
      setStatusMessage({ text: 'No active sources found. Please enable sources in Step 1 first.', type: 'error' });
      return;
    }
    await executeScraperRun({
      targetSourceIds: enabledSources.map(s => s.id),
      label: `All Enabled Sources (${enabledSources.length})`
    });
  };

  // Run Selected Sources
  const handleRunSelectedSources = async () => {
    if (selectedSourceIds.length === 0) {
      setStatusMessage({ text: 'No sources selected. Check sources in Step 1 or select below.', type: 'error' });
      return;
    }
    await executeScraperRun({
      targetSourceIds: selectedSourceIds,
      label: `Selected Sources (${selectedSourceIds.length})`
    });
  };

  // Run Working Sources (Smart Classification)
  const handleRunWorkingSources = async () => {
    const workingSourceIds = Array.from(
      new Set(
        sourcesList
          .filter(source => classificationsMap.get(source.id)?.overallStatus === 'Working')
          .map(source => source.id)
      )
    );

    if (workingSourceIds.length === 0) {
      setStatusMessage({ text: 'No sources classified as Working.', type: 'error' });
      return;
    }

    await executeScraperRun({
      targetSourceIds: workingSourceIds,
      label: `Working Sources (${workingSourceIds.length})`
    });
  };

  // Run Single Source Now
  const handleRunSingleSource = async (sourceId: string) => {
    if (!sourceId) return;
    const s = sourcesList.find(item => item.id === sourceId);
    await executeScraperRun({
      targetSourceIds: [sourceId],
      label: s?.name || 'Single Source'
    });
  };

  // Core execution function
  const executeScraperRun = async (options: { targetSourceIds: string[]; label: string }) => {
    if (isScrapingActive) return;
    isScraperRequestInFlightRef.current = true;
    setIsScrapingActive(true);
    setActiveStep('run');
    setRunProgressMessage(`Starting crawler across ${options.label}...`);
    logMessage(`Started run for ${options.label}`);

    // Fetch initial active run state immediately
    api.scraper.getActiveRun().then(res => {
      if (res?.success && res?.activeRun) {
        setActiveRunStatus(res.activeRun);
      }
    }).catch(() => {});

    try {
      const validStartPage = Math.max(1, Number(scrapeStartPage) || 1);
      const validEndPage = Math.max(validStartPage, Number(scrapeEndPage) || validStartPage);

      const payload: any = {
        mode: scrapeScanType === 'page_range' ? 'page_range' : (scrapeScanType === 'full' ? 'complete' : 'since_last'),
        startPage: scrapeScanType === 'page_range' ? validStartPage : undefined,
        endPage: scrapeScanType === 'page_range' ? validEndPage : undefined,
        autoPublishTrusted,
        duplicateMode,
        sourceIds: options.targetSourceIds
      };

      const res = await api.scraper.run(payload);
      const found = res?.totalFound || 0;
      const approved = res?.jobsAccepted ?? res?.totalNew ?? res?.approvedCount ?? 0;
      const duplicates = res?.totalDuplicates ?? res?.duplicatesFlagged ?? 0;
      const feedback = buildScraperRunFeedback(res, {
        actionLabel: 'Run',
        successText: `Scraper finished! Discovered ${found} jobs (${approved} approved, ${duplicates} duplicates).`,
        emptyWarningText: 'Scraper execution finished with notices.'
      });
      logMessage(feedback.logText);
      setStatusMessage({ text: feedback.text, type: feedback.type });
    } catch (err: any) {
      logMessage(`Run error: ${err.message || 'Network error'}`);
      setStatusMessage({ text: `Scraper run error: ${err.message || 'Network error'}`, type: 'error' });
    } finally {
      isScraperRequestInFlightRef.current = false;
      setIsScrapingActive(false);
      setRunProgressMessage('');
      if (onReloadJobs) await onReloadJobs();
      await fetchLiveScraperData();
      await fetchPendingQueue();
    }
  };

  // Active Scraper Run Polling Effect
  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    let isCancelled = false;

    const pollStatus = async () => {
      try {
        const res = await api.scraper.getActiveRun();
        if (!isCancelled && res?.success && res?.activeRun) {
          setActiveRunStatus(res.activeRun);
          if (res.activeRun.isActive) {
            setIsScrapingActive(true);
          } else if (isScrapingActive && !res.activeRun.isActive && !isScraperRequestInFlightRef.current) {
            setIsScrapingActive(false);
          }
        }
      } catch {
        // Silently ignore polling transient errors
      }
    };

    if (isScrapingActive || activeRunStatus?.isActive) {
      pollStatus();
      timer = setInterval(pollStatus, 1000);
    }

    return () => {
      isCancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [isScrapingActive, activeRunStatus?.isActive]);

  const handlePauseScraper = async () => {
    try {
      const res = await api.scraper.pauseActiveRun();
      if (res?.activeRun) setActiveRunStatus(res.activeRun);
      logMessage('Crawler execution paused by administrator.');
    } catch (e: any) {
      logMessage(`Pause notice: ${e.message}`);
    }
  };

  const handleResumeScraper = async () => {
    try {
      const res = await api.scraper.resumeActiveRun();
      if (res?.activeRun) setActiveRunStatus(res.activeRun);
      logMessage('Crawler execution resumed.');
    } catch (e: any) {
      logMessage(`Resume notice: ${e.message}`);
    }
  };

  const handleStopScraper = async () => {
    try {
      const res = await api.scraper.stopActiveRun();
      if (res?.activeRun) setActiveRunStatus(res.activeRun);
      setIsScrapingActive(false);
      logMessage('Crawler execution stopped by administrator.');
    } catch (e: any) {
      logMessage(`Stop notice: ${e.message}`);
    }
  };

  const handleResetScraper = async () => {
    try {
      const res = await api.scraper.resetActiveRun();
      applyResetActiveRunResult(res, {
        setActiveRunStatus,
        setIsScrapingActive,
        logMessage,
        setStatusMessage
      });
    } catch (e: any) {
      logMessage(`Reset notice: ${e.message}`);
      setStatusMessage({ text: `Reset error: ${e.message}`, type: 'error' });
    }
  };

  // Single Direct URL Scraper
  const handleDirectUrlScrape = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directUrl.trim() || !directUrl.startsWith('http')) {
      setStatusMessage({ text: 'Please enter a valid web link starting with http:// or https://', type: 'error' });
      return;
    }

    setIsParsingDirectUrl(true);
    logMessage(`Starting direct extraction from link: ${directUrl}`);
    try {
      const res = await api.scraper.parseUrl({
        url: directUrl.trim(),
        organization: directOrg.trim() || undefined,
        title: directTitle.trim() || undefined
      });

      if (res?.success && Array.isArray(res.jobs) && res.jobs.length > 0) {
        if (onBulkAddPendingJobs) {
          onBulkAddPendingJobs(res.jobs.map((job: Job) => ({ ...job, status: 'Pending' })));
        } else {
          res.jobs.forEach(j => onAddJob({ ...j, status: 'Pending' }));
        }

        logMessage(`Direct URL extraction completed: Found ${res.jobs.length} jobs.`);
        setStatusMessage({
          text: `Success! Extracted ${res.jobs.length} jobs directly from ${directUrl}.`,
          type: 'success'
        });
        setDirectUrl('');
        if (onReloadJobs) await onReloadJobs();
      } else {
        const isZeroVacancies = ['PDF_TEXT_ZERO_VACANCIES', 'PDF_SCANNED_FALLBACK_NO_VACANCIES', 'IMAGE_OCR_NO_VACANCIES', 'HTML_TEXT_NO_VACANCIES'].includes(String(res?.diagnosticCode || ''));
        logMessage(`Direct URL notice: ${res?.message || 'No jobs found on link'}`);
        setStatusMessage({
          text: res?.message || 'No active jobs could be identified on that web page.',
          type: isZeroVacancies ? 'info' : 'error'
        });
      }
    } catch (err: any) {
      logMessage(`Direct URL error: ${err.message}`);
      setStatusMessage({ text: `Failed to scrape URL: ${err.message}`, type: 'error' });
    } finally {
      setIsParsingDirectUrl(false);
    }
  };

  // Batch URL Import Scraper
  const handleBatchUrlScrape = async () => {
    const urls = batchUrlsInput
      .split('\n')
      .map(u => u.trim())
      .filter(u => u.startsWith('http'));

    if (urls.length === 0) {
      setStatusMessage({ text: 'Please paste at least one valid web link (http:// or https://) in the box.', type: 'error' });
      return;
    }

    setIsBatchParsing(true);
    setBatchProgress({ current: 0, total: urls.length });
    logMessage(`Starting batch import for ${urls.length} web links...`);

    let totalHarvested = 0;
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      setBatchProgress({ current: i + 1, total: urls.length });
      logMessage(`Processing link [${i + 1}/${urls.length}]: ${url}`);

      try {
        const res = await api.scraper.parseUrl({ url });
        if (res?.success && Array.isArray(res.jobs) && res.jobs.length > 0) {
          totalHarvested += res.jobs.length;
          if (onBulkAddPendingJobs) {
            onBulkAddPendingJobs(res.jobs.map((job: Job) => ({ ...job, status: 'Pending' })));
          } else {
            res.jobs.forEach(j => onAddJob({ ...j, status: 'Pending' }));
          }
          logMessage(`✓ Found ${res.jobs.length} jobs from ${url}`);
        } else {
          logMessage(`⚠ 0 jobs found on ${url}`);
        }
      } catch (err: any) {
        logMessage(`✕ Error on ${url}: ${err.message}`);
      }
    }

    setIsBatchParsing(false);
    setBatchUrlsInput('');
    logMessage(`Batch import finished. Harvested total of ${totalHarvested} jobs.`);
    setStatusMessage({
      text: `Batch link scraping finished! Harvested ${totalHarvested} jobs from ${urls.length} links.`,
      type: 'success'
    });
    if (onReloadJobs) await onReloadJobs();
  };

  // Direct PDF Gazette Scraper
  const handlePdfScrape = async (urlToParse?: string) => {
    const target = urlToParse || directPdfUrl;
    if (!target || !target.trim()) {
      setStatusMessage({ text: 'Please enter a valid PDF advertisement link.', type: 'error' });
      return;
    }

    setIsParsingPdf(true);
    logMessage(`Parsing PDF circular: ${target}`);
    try {
      const res = await api.scraper.parseUrl({ url: target.trim() });
      if (res?.success && Array.isArray(res.jobs) && res.jobs.length > 0) {
        if (onBulkAddPendingJobs) {
          onBulkAddPendingJobs(res.jobs.map((job: Job) => ({ ...job, status: 'Pending' })));
        } else {
          res.jobs.forEach(j => onAddJob({ ...j, status: 'Pending' }));
        }
        logMessage(`✓ Extracted ${res.jobs.length} vacancies from PDF.`);
        setStatusMessage({ text: `Successfully extracted ${res.jobs.length} vacancies from PDF!`, type: 'success' });
        setDirectPdfUrl('');
        if (onReloadJobs) await onReloadJobs();
      } else {
        const isZeroVacancies = ['PDF_TEXT_ZERO_VACANCIES', 'PDF_SCANNED_FALLBACK_NO_VACANCIES', 'IMAGE_OCR_NO_VACANCIES', 'HTML_TEXT_NO_VACANCIES'].includes(String(res?.diagnosticCode || ''));
        setStatusMessage({
          text: res?.message || 'Could not extract jobs from this PDF.',
          type: isZeroVacancies ? 'info' : 'error'
        });
      }
    } catch (err: any) {
      setStatusMessage({ text: `PDF extraction error: ${err.message}`, type: 'error' });
    } finally {
      setIsParsingPdf(false);
    }
  };

  // -------------------------------------------------------------
  // Source Management Handlers (Step 1) - Fail-Closed Persistence
  // -------------------------------------------------------------
  const handleToggleSourceStatus = async (sourceId: string) => {
    const updated = computeToggledSourceStatus(sourcesList, sourceId);
    await saveAndApplySourceConfigUpdate({
      updatedSources: updated,
      saveConfigsFn: (configs) => api.scraper.saveConfigs(configs),
      setLiveSourcesFn: setLiveSources,
      propsSetSourcesFn: propsSetSources,
      setStatusMessageFn: setStatusMessage,
      successText: 'Source status updated.',
      fallbackErrorText: 'Failed to update source status in backend database.'
    });
  };

  const handleToggleAutoApprove = async (sourceId: string) => {
    const updated = computeToggledAutoApprove(sourcesList, sourceId);
    await saveAndApplySourceConfigUpdate({
      updatedSources: updated,
      saveConfigsFn: (configs) => api.scraper.saveConfigs(configs),
      setLiveSourcesFn: setLiveSources,
      propsSetSourcesFn: propsSetSources,
      setStatusMessageFn: setStatusMessage,
      successText: 'Auto-approve setting updated for source.',
      fallbackErrorText: 'Failed to update auto-approve setting in backend database.'
    });
  };

  const handleDeleteSource = async (sourceId: string) => {
    if (!confirm('Are you sure you want to delete this source?')) return;
    const updated = computeDeletedSourceList(sourcesList, sourceId);
    await saveAndApplySourceConfigUpdate({
      updatedSources: updated,
      saveConfigsFn: (configs) => api.scraper.saveConfigs(configs),
      setLiveSourcesFn: setLiveSources,
      propsSetSourcesFn: propsSetSources,
      afterApplyFn: () => {
        setSelectedSourceIds(prev => prev.filter(id => id !== sourceId));
      },
      setStatusMessageFn: setStatusMessage,
      successText: 'Source removed successfully.',
      fallbackErrorText: 'Failed to delete source from backend database.'
    });
  };

  const handleAddNewSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSourceName.trim() || !newSourceUrl.trim()) {
      setStatusMessage({ text: 'Please provide both source name and website URL.', type: 'error' });
      return;
    }

    const newSource: ScraperSourceItem = {
      id: `src-${Date.now()}`,
      name: newSourceName.trim(),
      url: newSourceUrl.trim(),
      category: newSourceCategory,
      region: newSourceRegion,
      status: 'Active Scheduled',
      interval: newSourceInterval,
      depth: 'Standard (25 Jobs)',
      keywords: newSourceKeywords.trim() || 'Software, Engineer, Officer, Manager',
      autoApprove: newSourceAutoApprove
    };

    const updated = computeAddedSourceList(sourcesList, newSource);
    await saveAndApplySourceConfigUpdate({
      updatedSources: updated,
      saveConfigsFn: (configs) => api.scraper.saveConfigs(configs),
      setLiveSourcesFn: setLiveSources,
      propsSetSourcesFn: propsSetSources,
      afterApplyFn: () => {
        setNewSourceName('');
        setNewSourceUrl('');
        setNewSourceKeywords('');
        setIsAddSourceOpen(false);
      },
      setStatusMessageFn: setStatusMessage,
      successText: `Source "${newSource.name}" added successfully!`,
      fallbackErrorText: 'Failed to save new source to backend database.'
    });
  };

  // Bulk actions for Step 1
  const handleBulkToggleStatus = async (enable: boolean) => {
    if (selectedSourceIds.length === 0) return;
    const updated = computeBulkStatusSources(sourcesList, selectedSourceIds, enable);
    await saveAndApplySourceConfigUpdate({
      updatedSources: updated,
      saveConfigsFn: (configs) => api.scraper.saveConfigs(configs),
      setLiveSourcesFn: setLiveSources,
      propsSetSourcesFn: propsSetSources,
      setStatusMessageFn: setStatusMessage,
      successText: `${enable ? 'Enabled' : 'Paused'} ${selectedSourceIds.length} sources.`,
      fallbackErrorText: 'Failed to save bulk source status changes.'
    });
  };

  const handleBulkSetAutoApprove = async (enable: boolean) => {
    if (selectedSourceIds.length === 0) return;
    const updated = computeBulkAutoApproveSources(sourcesList, selectedSourceIds, enable);
    await saveAndApplySourceConfigUpdate({
      updatedSources: updated,
      saveConfigsFn: (configs) => api.scraper.saveConfigs(configs),
      setLiveSourcesFn: setLiveSources,
      propsSetSourcesFn: propsSetSources,
      setStatusMessageFn: setStatusMessage,
      successText: `Auto-approve turned ${enable ? 'ON' : 'OFF'} for ${selectedSourceIds.length} sources.`,
      fallbackErrorText: 'Failed to save bulk auto-approve changes.'
    });
  };

  // -------------------------------------------------------------
  // Source Group Management Handlers
  // -------------------------------------------------------------
  const fetchGroups = useCallback(async () => {
    try {
      const res = await api.scraper.getGroups();
      if (res?.success && Array.isArray(res.groups)) {
        setSourceGroups(res.groups);
      }
    } catch (err: any) {
      console.error('Error fetching source groups:', err);
    }
  }, []);

  const handleOpenCreateGroupModal = () => {
    setGroupModalMode('create');
    setEditingGroup(null);
    setGroupNameInput('');
    setGroupDescInput('');
    setIsGroupModalOpen(true);
  };

  const handleOpenEditGroupModal = (group: SourceGroup) => {
    setGroupModalMode('edit');
    setEditingGroup(group);
    setGroupNameInput(group.name);
    setGroupDescInput(group.description || '');
    setIsGroupModalOpen(true);
  };

  const handleCreateOrUpdateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupNameInput.trim()) {
      setStatusMessage({ text: 'Please enter a group name.', type: 'error' });
      return;
    }
    try {
      if (groupModalMode === 'create') {
        const res = await api.scraper.createGroup({
          name: groupNameInput.trim(),
          description: groupDescInput.trim(),
          sourceIds: selectedSourceIds
        });
        if (res?.success) {
          setStatusMessage({ text: `Group "${res.group.name}" created successfully!`, type: 'success' });
          await fetchGroups();
          setIsGroupModalOpen(false);
        } else {
          setStatusMessage({ text: res?.message || 'Failed to create group.', type: 'error' });
        }
      } else if (editingGroup) {
        const res = await api.scraper.updateGroup(editingGroup.id, {
          name: groupNameInput.trim(),
          description: groupDescInput.trim()
        });
        if (res?.success) {
          setStatusMessage({ text: `Group "${res.group.name}" updated successfully!`, type: 'success' });
          await fetchGroups();
          setIsGroupModalOpen(false);
        } else {
          setStatusMessage({ text: res?.message || 'Failed to update group.', type: 'error' });
        }
      }
    } catch (err: any) {
      setStatusMessage({ text: `Group error: ${err.message}`, type: 'error' });
    }
  };

  const handleDeleteGroup = async (groupId: string) => {
    const grp = sourceGroups.find(g => g.id === groupId);
    const grpName = grp?.name || 'this group';
    if (!confirm(`Are you sure you want to delete "${grpName}"? (The sources themselves will NOT be deleted).`)) return;
    try {
      const res = await api.scraper.deleteGroup(groupId);
      if (res?.success) {
        setStatusMessage({ text: `Group "${grpName}" deleted.`, type: 'success' });
        if (selectedGroupId === groupId) setSelectedGroupId('all');
        await fetchGroups();
      } else {
        setStatusMessage({ text: res?.message || 'Failed to delete group.', type: 'error' });
      }
    } catch (err: any) {
      setStatusMessage({ text: `Delete group error: ${err.message}`, type: 'error' });
    }
  };

  const handleAddSelectedToGroup = async (groupId: string) => {
    if (selectedSourceIds.length === 0) {
      setStatusMessage({ text: 'Please select one or more sources first.', type: 'info' });
      return;
    }
    try {
      const res = await api.scraper.addSourcesToGroup(groupId, selectedSourceIds);
      if (res?.success) {
        setStatusMessage({ text: `Added ${selectedSourceIds.length} sources to group.`, type: 'success' });
        await fetchGroups();
      } else {
        setStatusMessage({ text: res?.message || 'Failed to add sources to group.', type: 'error' });
      }
    } catch (err: any) {
      setStatusMessage({ text: `Add to group error: ${err.message}`, type: 'error' });
    }
  };

  const handleRemoveSelectedFromGroup = async (groupId: string) => {
    if (selectedSourceIds.length === 0) return;
    try {
      const res = await api.scraper.removeSourcesFromGroup(groupId, selectedSourceIds);
      if (res?.success) {
        setStatusMessage({ text: `Removed selected sources from group.`, type: 'success' });
        await fetchGroups();
      } else {
        setStatusMessage({ text: res?.message || 'Failed to remove sources.', type: 'error' });
      }
    } catch (err: any) {
      setStatusMessage({ text: `Remove from group error: ${err.message}`, type: 'error' });
    }
  };

  const handleSaveGroup = async (e?: React.FormEvent) => {
    if (e && e.preventDefault) e.preventDefault();
    return handleCreateOrUpdateGroup(e as any);
  };

  const handleAddSourcesToGroup = async (groupId: string, sourceIds: string[]) => {
    if (!sourceIds || sourceIds.length === 0) return;
    try {
      const res = await api.scraper.addSourcesToGroup(groupId, sourceIds);
      if (res?.success) {
        setStatusMessage({ text: `Added ${sourceIds.length} sources to group.`, type: 'success' });
        await fetchGroups();
      } else {
        setStatusMessage({ text: res?.message || 'Failed to add sources to group.', type: 'error' });
      }
    } catch (err: any) {
      setStatusMessage({ text: `Add to group error: ${err.message}`, type: 'error' });
    }
  };

  const handleRemoveSourcesFromGroup = async (groupId: string, sourceIds: string[]) => {
    if (!sourceIds || sourceIds.length === 0) return;
    try {
      const res = await api.scraper.removeSourcesFromGroup(groupId, sourceIds);
      if (res?.success) {
        setStatusMessage({ text: `Removed sources from group.`, type: 'success' });
        await fetchGroups();
      } else {
        setStatusMessage({ text: res?.message || 'Failed to remove sources.', type: 'error' });
      }
    } catch (err: any) {
      setStatusMessage({ text: `Remove from group error: ${err.message}`, type: 'error' });
    }
  };

  const handleRunGroup = async (groupId: string) => {
    if (isScrapingActive) return;
    const targetGroup = sourceGroups.find(g => g.id === groupId);
    if (!targetGroup) return;
    isScraperRequestInFlightRef.current = true;
    setIsScrapingActive(true);
    setActiveStep('run');
    setRunProgressMessage(`Running group "${targetGroup.name}" (${targetGroup.sourceIds.length} sources)...`);
    logMessage(`Starting group run: ${targetGroup.name} (${targetGroup.sourceIds.length} sources)`);

    // Fetch initial active run state immediately
    api.scraper.getActiveRun().then(res => {
      if (res?.success && res?.activeRun) {
        setActiveRunStatus(res.activeRun);
      }
    }).catch(() => {});

    try {
      const res = await api.scraper.runGroup(groupId);
      const feedback = buildScraperRunFeedback(res, {
        actionLabel: `Group "${targetGroup.name}"`,
        successText: `Group "${targetGroup.name}" scraped! Found ${res?.totalFound || 0} jobs, ${res?.duplicatesFound ?? res?.totalDuplicates ?? 0} duplicates.`,
        emptyWarningText: 'Error running group scraper.'
      });
      logMessage(feedback.logText);
      setStatusMessage({ text: feedback.text, type: feedback.type });
    } catch (err: any) {
      setStatusMessage({ text: `Run group error: ${err.message}`, type: 'error' });
    } finally {
      isScraperRequestInFlightRef.current = false;
      setIsScrapingActive(false);
      setRunProgressMessage('');
      if (onReloadJobs) await onReloadJobs();
      await fetchLiveScraperData();
      await fetchPendingQueue();
    }
  };

  // -------------------------------------------------------------
  // Real Scraper Retry Handlers (Retry Selected / Failed / All Failed)
  // -------------------------------------------------------------
  const handleRetrySources = async (targetSourceIds?: string[], retryAllFailed?: boolean) => {
    if (isScrapingActive) return;
    isScraperRequestInFlightRef.current = true;
    setIsScrapingActive(true);
    setActiveStep('run');
    const count = targetSourceIds?.length || 0;
    const label = retryAllFailed ? 'All Failed Sources' : `${count} Selected Source(s)`;
    setRunProgressMessage(`Retrying ${label} via real scraper engine...`);
    logMessage(`[RETRY] Launching real scraper engine for ${label}`);

    // Fetch initial active run state immediately
    api.scraper.getActiveRun().then(res => {
      if (res?.success && res?.activeRun) {
        setActiveRunStatus(res.activeRun);
      }
    }).catch(() => {});

    try {
      const res = await api.scraper.retrySources(targetSourceIds, retryAllFailed);
      const feedback = buildScraperRunFeedback(res, {
        actionLabel: '[RETRY]',
        successText: `Retry completed! Harvested ${res?.totalFound || 0} jobs across ${res?.retriedCount || res?.targetsScraped || count} retried sources.`,
        emptyWarningText: 'Retry completed with notice.'
      });
      logMessage(feedback.logText);
      setStatusMessage({ text: feedback.text, type: feedback.type });
    } catch (err: any) {
      setStatusMessage({ text: `Retry error: ${err.message || 'Network error'}`, type: 'error' });
    } finally {
      isScraperRequestInFlightRef.current = false;
      setIsScrapingActive(false);
      setRunProgressMessage('');
      if (onReloadJobs) await onReloadJobs();
      await fetchLiveScraperData();
      await fetchPendingQueue();
    }
  };

  // -------------------------------------------------------------
  // Step 5: Duplicates & Review Multi-Select MongoDB Bulk Actions
  // -------------------------------------------------------------
  const handleSelectAllPending = () => {
    const pendingOnlyIds = effectivePendingList
      .filter(j => !((j as any).isDuplicate || (j as any).duplicateWarning || j.description?.toLowerCase().includes('duplicate')))
      .map(j => j.id);
    setSelectedReviewIds(pendingOnlyIds);
    setStatusMessage({ text: `Selected all ${pendingOnlyIds.length} pending items.`, type: 'info' });
  };

  const handleSelectAllDuplicates = () => {
    const duplicateOnlyIds = effectivePendingList
      .filter(j => (j as any).isDuplicate || (j as any).duplicateWarning || j.description?.toLowerCase().includes('duplicate'))
      .map(j => j.id);
    setSelectedReviewIds(duplicateOnlyIds);
    setStatusMessage({ text: `Selected all ${duplicateOnlyIds.length} duplicate warning items.`, type: 'info' });
  };

  const handleDeselectAllReview = () => {
    setSelectedReviewIds([]);
    setSelectedReviewJobCache([]);
  };

  const handleApproveSelected = async () => {
    if (selectedReviewIds.length === 0) return;
    setIsProcessingReview(true);
    try {
      const res = await api.jobs.bulkApprove(selectedReviewIds);
      if (res && (res.success || res.successCount > 0)) {
        if (res.failureCount > 0 && Array.isArray(res.errors) && res.errors.length > 0) {
          const errDetails = res.errors.map((e: any) => `${e.id}: ${e.error}`).join('; ');
          setStatusMessage({
            text: `Approved ${res.successCount} job(s), but ${res.failureCount} failed: ${errDetails}`,
            type: 'error'
          });
        } else {
          setStatusMessage({
            text: `Successfully approved ${res.successCount || selectedReviewIds.length} jobs to live listings!`,
            type: 'success'
          });
        }
        setSelectedReviewIds([]);
        setSelectedReviewJobCache([]);
        await fetchPendingQueue();
        if (onReloadJobs) await onReloadJobs();
      } else {
        setStatusMessage({ text: res?.message || 'Failed to approve selected jobs.', type: 'error' });
      }
    } catch (err: any) {
      setStatusMessage({ text: `Approve error: ${err.message}`, type: 'error' });
    } finally {
      setIsProcessingReview(false);
    }
  };

  const handleRejectSelected = async (customReason?: string) => {
    if (selectedReviewIds.length === 0) return;
    const finalReason = String(customReason || bulkRejectReviewReason || 'Bulk admin rejection from Duplicates & Review').trim();
    setIsProcessingReview(true);
    try {
      const res = await api.jobs.bulkReject(selectedReviewIds, finalReason);
      if (res?.success) {
        if (res.failureCount > 0 && Array.isArray(res.errors) && res.errors.length > 0) {
          const errDetails = res.errors.map((e: any) => `${e.id}: ${e.error}`).join('; ');
          setStatusMessage({
            text: `Rejected ${res.successCount} job(s), but ${res.failureCount} failed: ${errDetails}`,
            type: 'error'
          });
        } else {
          setStatusMessage({
            text: `Successfully rejected ${res.successCount || selectedReviewIds.length} jobs.`,
            type: 'info'
          });
        }
        setSelectedReviewIds([]);
        setSelectedReviewJobCache([]);
        setIsConfirmBulkRejectReviewOpen(false);
        await fetchPendingQueue();
        if (onReloadJobs) await onReloadJobs();
      } else {
        setStatusMessage({ text: res?.message || 'Failed to reject selected jobs.', type: 'error' });
      }
    } catch (err: any) {
      setStatusMessage({ text: `Reject error: ${err.message}`, type: 'error' });
    } finally {
      setIsProcessingReview(false);
    }
  };

  const handleDeleteSelectedDuplicates = async () => {
    if (selectedReviewIds.length === 0) return;
    setIsProcessingReview(true);
    try {
      const res = await api.jobs.bulkDeleteDuplicates(selectedReviewIds);
      if (res?.success) {
        if (res.failureCount > 0 && Array.isArray(res.errors) && res.errors.length > 0) {
          const errDetails = res.errors.map((e: any) => `${e.id}: ${e.error}`).join('; ');
          setStatusMessage({
            text: `Deleted ${res.successCount} duplicate(s), but ${res.failureCount} failed: ${errDetails}`,
            type: 'error'
          });
        } else {
          setStatusMessage({
            text: `Successfully deleted ${res.successCount || selectedReviewIds.length} duplicate jobs from MongoDB.`,
            type: 'success'
          });
        }
        setSelectedReviewIds([]);
        setSelectedReviewJobCache([]);
        await fetchPendingQueue();
        if (onReloadJobs) await onReloadJobs();
      } else {
        setStatusMessage({ text: res?.message || 'Failed to delete duplicate jobs.', type: 'error' });
      }
    } catch (err: any) {
      setStatusMessage({ text: `Delete duplicates error: ${err.message}`, type: 'error' });
    } finally {
      setIsProcessingReview(false);
    }
  };

  const handleKeepOriginalDeleteDuplicates = async (singleId?: string) => {
    const targetIds = singleId ? [singleId] : selectedReviewIds;
    if (targetIds.length === 0) return;
    setIsProcessingReview(true);
    try {
      const res = await api.jobs.keepOriginal(targetIds);
      if (res?.success) {
        if (res.failureCount > 0 && Array.isArray(res.errors) && res.errors.length > 0) {
          const errDetails = res.errors.map((e: any) => `${e.id}: ${e.error}`).join('; ');
          setStatusMessage({
            text: `Original kept. Purged ${res.successCount} duplicate(s), but ${res.failureCount} failed: ${errDetails}`,
            type: 'error'
          });
        } else {
          setStatusMessage({
            text: `Original active job(s) kept intact; removed ${res.successCount || targetIds.length} duplicate job(s) from pending queue.`,
            type: 'success'
          });
        }
        if (!singleId) { setSelectedReviewIds([]); setSelectedReviewJobCache([]); }
        await fetchPendingQueue();
        if (onReloadJobs) await onReloadJobs();
      } else {
        setStatusMessage({ text: res?.message || 'Failed to keep original jobs.', type: 'error' });
      }
    } catch (err: any) {
      setStatusMessage({ text: `Keep original error: ${err.message}`, type: 'error' });
    } finally {
      setIsProcessingReview(false);
    }
  };

  const handleOverwriteOriginalWithDuplicates = async (singleId?: string) => {
    const targetIds = singleId ? [singleId] : selectedReviewIds;
    if (targetIds.length === 0) return;
    setIsProcessingReview(true);
    try {
      const res = await api.jobs.overwriteOriginal(targetIds);
      if (res?.success) {
        if (res.failureCount > 0 && Array.isArray(res.errors) && res.errors.length > 0) {
          const errDetails = res.errors.map((e: any) => `${e.id}: ${e.error}`).join('; ');
          setStatusMessage({
            text: `Overwrote ${res.successCount} original job(s), but ${res.failureCount} failed: ${errDetails}`,
            type: 'error'
          });
        } else {
          setStatusMessage({
            text: `Successfully overwritten ${res.successCount || targetIds.length} active job(s) with new duplicate details. Duplicate removed from queue.`,
            type: 'success'
          });
        }
        if (!singleId) { setSelectedReviewIds([]); setSelectedReviewJobCache([]); }
        await fetchPendingQueue();
        if (onReloadJobs) await onReloadJobs();
      } else {
        setStatusMessage({ text: res?.message || 'Failed to overwrite original jobs.', type: 'error' });
      }
    } catch (err: any) {
      setStatusMessage({ text: `Overwrite original error: ${err.message}`, type: 'error' });
    } finally {
      setIsProcessingReview(false);
    }
  };

  const handleRefreshReviewQueue = async () => {
    setIsRefreshingReview(true);
    try {
      await fetchPendingQueue();
      setStatusMessage({ text: 'Pending review queue reloaded fresh from MongoDB.', type: 'info' });
    } catch (err: any) {
      setStatusMessage({ text: `Refresh error: ${err.message}`, type: 'error' });
    } finally {
      setIsRefreshingReview(false);
    }
  };

  const handleConfirmDeleteReviewJob = async () => {
    if (canDeleteScrapedJobs !== true || !confirmDeleteReviewJob || deletingReviewJobId || isProcessingReview) return;
    const jobToDelete = confirmDeleteReviewJob;
    setDeletingReviewJobId(jobToDelete.id);
    setIsProcessingReview(true);
    try {
      const res = await api.jobs.delete(jobToDelete.id);
      if (res?.success) {
        setSelectedReviewIds(prev => prev.filter(id => id !== jobToDelete.id));
        if (inspectingJob?.id === jobToDelete.id) setInspectingJob(null);
        setConfirmDeleteReviewJob(null);
        setStatusMessage({
          text: `Deleted job "${jobToDelete.title}" (${jobToDelete.id}).`,
          type: 'success'
        });
        await fetchPendingQueue();
        if (onReloadJobs) await onReloadJobs();
      } else {
        setStatusMessage({
          text: `Delete error: ${res?.message || 'Could not delete this job.'}`,
          type: 'error'
        });
      }
    } catch (err: any) {
      setStatusMessage({
        text: `Delete error: ${err?.message || 'Failed to delete job.'}`,
        type: 'error'
      });
    } finally {
      setDeletingReviewJobId(null);
      setIsProcessingReview(false);
    }
  };

  // -------------------------------------------------------------
  // History CSV Export (Step 5)
  // -------------------------------------------------------------
  const handleExportRunsCSV = () => {
    if (filteredRuns.length === 0) {
      setStatusMessage({ text: 'No run records to export.', type: 'info' });
      return;
    }

    const headers = ['Run ID', 'Batch ID', 'Date', 'Total Found', 'Approved', 'Pending', 'Duplicates', 'Errors', 'Status', 'Message'];
    const rows = filteredRuns.map(r => [
      r.runId || r.id,
      r.batchId || '',
      r.startedAt || r.timestamp || '',
      r.totalFound || 0,
      r.approvedCount || r.jobsAccepted || r.newPublished || 0,
      r.pendingCount || r.newPending || 0,
      r.totalDuplicates || r.duplicatesFlagged || 0,
      r.failedSources || r.totalFailedSources || 0,
      deriveRunStatus(r),
      `"${(r.message || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `scraper_runs_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // -------------------------------------------------------------
  // Settings Handlers (Step 6)
  // -------------------------------------------------------------
  const handleSaveSettings = async () => {
    if (isSavingSettings) return;
    if (sourcesList.length === 0) {
      setStatusMessage({ text: 'No scraper sources are loaded. Refresh the source list before saving.', type: 'error' });
      return;
    }
    if (scheduledScope === 'selected' && scheduledSelectedSourceIds.length === 0) {
      setStatusMessage({ text: 'Selected Sources scope requires at least one scheduled source.', type: 'error' });
      return;
    }
    if (scheduledScope === 'group' && !scheduledGroupId) {
      setStatusMessage({ text: 'Please select an existing source group for the scheduler.', type: 'error' });
      return;
    }
    if (scheduledScope === 'single' && !scheduledSingleSourceId) {
      setStatusMessage({ text: 'Please select one source for the scheduler.', type: 'error' });
      return;
    }
    if (scheduledScanMode === 'page_range' &&
      (!Number.isSafeInteger(scheduledStartPage) || !Number.isSafeInteger(scheduledEndPage) ||
        scheduledStartPage < 1 || scheduledEndPage < scheduledStartPage)) {
      setStatusMessage({ text: 'Page Range is invalid. End Page must be equal to or greater than Start Page.', type: 'error' });
      return;
    }

    setIsSavingSettings(true);
    try {
      setStatusMessage({ text: 'Saving and verifying scraper settings...', type: 'info' });

      const updatedSources = sourcesList.map(source => ({
        ...source,
        interval: globalInterval as any,
        // Recalculate the next run from the newly selected frequency instead of
        // leaving a stale timestamp from the previous interval.
        nextRunAt: source.interval !== globalInterval ? undefined : source.nextRunAt,
        depth: globalDepth,
        keywords: globalKeywords,
        autoApprove: globalAutoApprove
      }));

      const sourceSaveRes = await api.scraper.saveConfigs(updatedSources);
      if (!sourceSaveRes?.success) {
        throw new Error(sourceSaveRes?.message || 'Scraper source settings could not be saved.');
      }

      const effectiveSelectedIds = scheduledScope === 'selected' ? scheduledSelectedSourceIds : [];
      const requestedSettings = {
        enabled: globalSchedulerEnabled,
        interval: globalInterval,
        depth: globalDepth,
        keywords: globalKeywords,
        autoApprove: globalAutoApprove,
        scope: scheduledScope,
        selectedSourceIds: effectiveSelectedIds,
        selectedGroupId: scheduledScope === 'group' ? scheduledGroupId : '',
        singleSourceId: scheduledScope === 'single' ? scheduledSingleSourceId : '',
        scanMode: scheduledScanMode,
        startPage: scheduledStartPage,
        endPage: scheduledEndPage,
        duplicateMode: scheduledDuplicateMode
      };

      const schedulerSaveRes = await api.scraper.saveSchedulerSettings(requestedSettings);
      if (!schedulerSaveRes?.success) {
        throw new Error(schedulerSaveRes?.message || 'Scheduler settings could not be saved.');
      }

      // Read back both authoritative records instead of trusting optimistic UI state.
      const [configsReadRes, schedulerReadRes] = await Promise.all([
        api.scraper.getConfigs(),
        api.scraper.getSchedulerSettings()
      ]);
      if (!configsReadRes?.success || !Array.isArray(configsReadRes.configs)) {
        throw new Error(configsReadRes?.message || 'Could not verify saved scraper source settings.');
      }
      if (!schedulerReadRes?.success || !schedulerReadRes.settings) {
        throw new Error(schedulerReadRes?.message || 'Could not verify saved scheduler settings.');
      }

      const sameValue = (actual: any, expected: any) => JSON.stringify(actual) === JSON.stringify(expected);
      const persistedScheduler = schedulerReadRes.settings;
      const schedulerFields: Array<keyof typeof requestedSettings> = [
        'enabled', 'interval', 'depth', 'keywords', 'autoApprove', 'scope',
        'selectedSourceIds', 'selectedGroupId', 'singleSourceId', 'scanMode',
        'startPage', 'endPage', 'duplicateMode'
      ];
      const schedulerMismatch = schedulerFields.filter(field =>
        !sameValue(persistedScheduler[field], requestedSettings[field])
      );
      if (schedulerMismatch.length > 0) {
        throw new Error(`Scheduler settings read-back mismatch: ${schedulerMismatch.join(', ')}.`);
      }

      const savedSourcesById = new Map<string, any>(configsReadRes.configs.map((source: any) => [String(source.id), source] as [string, any]));
      const sourceMismatch = updatedSources.filter(source => {
        const saved = savedSourcesById.get(String(source.id)) as any;
        return !saved ||
          saved.interval !== source.interval ||
          saved.depth !== source.depth ||
          saved.keywords !== source.keywords ||
          saved.autoApprove !== source.autoApprove;
      });
      if (sourceMismatch.length > 0) {
        throw new Error(`Source settings read-back mismatch for ${sourceMismatch.length} portal(s).`);
      }

      setLiveSources(configsReadRes.configs);
      if (propsSetSources) propsSetSources(configsReadRes.configs);
      const statusRes = await api.scraper.getSchedulerStatus();
      if (statusRes?.success && statusRes.status) setSchedulerStatus(statusRes.status);

      const isDurable = Boolean(sourceSaveRes.isPersistedToMongo && schedulerSaveRes.isPersistedToMongo && schedulerReadRes.settings.isPersistedToMongo);
      const schedulerStarted = schedulerSaveRes.schedulerRunning !== false || !globalSchedulerEnabled;
      setStatusMessage({
        text: !isDurable
          ? 'Settings were applied in server memory and read back, but MongoDB persistence is not confirmed. They may be lost after a server restart.'
          : !schedulerStarted
            ? 'Settings were saved and verified in MongoDB, but the background scheduler did not start. Check scheduler diagnostics.'
            : 'All Step 6 settings were saved and verified in MongoDB.',
        type: isDurable && schedulerStarted ? 'success' : 'info'
      });
    } catch (err: any) {
      setStatusMessage({ text: `Settings were not fully verified: ${err?.message || 'Unknown error'}`, type: 'error' });
    } finally {
      setIsSavingSettings(false);
    }
  };

  // -------------------------------------------------------------
  // STEP DEFINITIONS (Ordered strictly Step 1 through Step 6)
  // -------------------------------------------------------------
  // Professional Mode keeps the original six navigation IDs and their existing panels intact.
  // Labels are clearer, but no legacy section or workflow is removed or replaced.
  const STEPS: { id: ScraperStep; stepNumber: string; label: string; sub: string; icon: any; count?: number | null }[] = [
    { id: 'overview', stepNumber: '1. Overview', label: 'Overview', sub: 'Live status & metrics', icon: BarChart2, count: null },
    { id: 'sources', stepNumber: '2. Sources', label: 'Source Management', sub: 'All configured portals', icon: Globe, count: sourcesList.length },
    { id: 'run', stepNumber: '3. Run & Recovery', label: 'Run Scraper', sub: 'Run all, selected or retry', icon: Play, count: null },
    { id: 'history', stepNumber: '4. Batch History', label: 'History & Reports', sub: 'Runs, batches & results', icon: Clock, count: liveRuns.length || null },
    { id: 'review', stepNumber: '5. Duplicates & Review', label: 'Duplicates & Review', sub: 'Pending & duplicate jobs', icon: CheckCircle2, count: (pendingTotal ?? pendingJobs.length) || null },
    { id: 'settings', stepNumber: '6. Configuration', label: 'Settings', sub: 'Scheduler, intervals & rules', icon: Settings, count: null }
  ];

  return (
    <div className="admin-settings-mobile-compact space-y-6 text-slate-100">
      {/* TOP HEADER & REAL-TIME SCHEDULER BANNER */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="p-3 bg-indigo-600/20 text-indigo-400 rounded-xl border border-indigo-500/30">
              <Globe className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-xl font-black text-white">Professional Scraper Mode</h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-black bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  Legacy 6 Sections Preserved
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Professional navigation for existing scraper tools, source management, recovery, history and settings. Existing workflows remain available.
              </p>
            </div>
          </div>

          {/* Quick Real-Time Scheduler Status Badge */}
          <div className="flex items-center space-x-2">
            <div className="px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs flex items-center space-x-2.5">
              <span className={`w-2.5 h-2.5 rounded-full ${schedulerStatus?.isRunning ? 'bg-emerald-400 animate-pulse' : 'bg-emerald-500'}`} />
              <div>
                <span className="text-slate-400 text-[10px] uppercase font-bold block leading-none">
                  Scheduler ({scheduledScope.toUpperCase()})
                </span>
                <span className="text-white font-bold text-xs mt-0.5 block">
                  {schedulerStatus?.isRunning ? 'Active & Running' : 'Paused (Manual)'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={fetchLiveScraperData}
              disabled={isLoadingLive}
              className="p-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl border border-slate-700 transition-all cursor-pointer disabled:opacity-50"
              title="Refresh live data"
            >
              <RefreshCw className={`w-4 h-4 ${isLoadingLive ? 'animate-spin text-indigo-400' : ''}`} />
            </button>
          </div>
        </div>

        {/* Global Feedback Banner */}
        {statusMessage && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between transition-all ${
              statusMessage.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : statusMessage.type === 'error'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                : 'bg-indigo-500/10 border-indigo-500/30 text-indigo-300'
            }`}
          >
            <div className="flex items-center space-x-2">
              {statusMessage.type === 'success' ? (
                <Check className="w-4 h-4 flex-shrink-0" />
              ) : statusMessage.type === 'error' ? (
                <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              ) : (
                <RefreshCw className="w-4 h-4 flex-shrink-0" />
              )}
              <span>{statusMessage.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-slate-400 hover:text-white p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* STEP NAVIGATION TABS (Simple English, Step 1 through Step 6) */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-1.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1 shadow-lg">
        {STEPS.map(s => {
          const Icon = s.icon;
          const isActive = activeStep === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setActiveStep(s.id);
                setStatusMessage(null);
              }}
              className={`p-3 rounded-xl text-left transition-all cursor-pointer flex flex-col justify-between ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30 font-bold'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800/70 border border-transparent'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className={`text-[10px] uppercase font-black tracking-wider ${isActive ? 'text-indigo-200' : 'text-slate-500'}`}>
                  {s.stepNumber}
                </span>
                <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-slate-400'}`} />
              </div>
              <div className="mt-2">
                <div className="flex items-center space-x-1.5">
                  <span className="text-sm font-black text-white">{s.label}</span>
                  {s.count !== null && s.count !== undefined && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                        isActive ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {s.count}
                    </span>
                  )}
                </div>
                <span className={`text-[11px] block mt-0.5 line-clamp-1 ${isActive ? 'text-indigo-100' : 'text-slate-400'}`}>
                  {s.sub}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* ============================================================= */}
      {/* 1. OVERVIEW (Scheduler Status, Stats, Recent Runs, Discovered) */}
      {/* ============================================================= */}
      {activeStep === 'overview' && (
        <div className="space-y-6">
          {/* Top Scheduler & Live Health Status Card */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl relative overflow-hidden">
            <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-600/5 rounded-full blur-3xl pointer-events-none" />
            
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 relative z-10">
              <div className="space-y-1">
                <div className="flex items-center space-x-2.5">
                  <span className={`w-3 h-3 rounded-full ${schedulerStatus?.isRunning ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                  <span className="text-xs uppercase font-black tracking-wider text-slate-400">Automated Pipeline Status</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                    schedulerStatus?.isRunning ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  }`}>
                    {schedulerStatus?.isRunning ? `Scheduler Active (Scope: ${scheduledScope.toUpperCase()})` : 'Scheduler Paused'}
                  </span>
                </div>
                <h3 className="text-lg font-black text-white">Universal Job Scraper & Ingestion Center</h3>
                <p className="text-xs text-slate-400">
                  Continuous pipeline monitoring federal commissions (FPSC, PPSC), provincial portals, and newspaper classifieds.
                </p>
              </div>

              {/* Timing details & Action */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="px-4 py-2 bg-slate-950/80 border border-slate-800 rounded-xl text-xs space-y-0.5">
                  <span className="text-slate-500 text-[10px] uppercase font-bold block">Last Run</span>
                  <span className="text-white font-bold block">{lastRunDisplay}</span>
                </div>

                <div className="px-4 py-2 bg-slate-950/80 border border-slate-800 rounded-xl text-xs space-y-0.5">
                  <span className="text-slate-500 text-[10px] uppercase font-bold block">Next Scheduled Run</span>
                  <span className="text-indigo-300 font-bold block">{nextRunDisplay}</span>
                </div>

                <button
                  type="button"
                  onClick={handleTriggerTick}
                  disabled={isTriggeringTick}
                  className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition-all shadow-lg shadow-indigo-600/30 flex items-center space-x-2 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${isTriggeringTick ? 'animate-spin' : ''}`} />
                  <span>{isTriggeringTick ? 'Triggering...' : 'Trigger Scheduler Now'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Live Active Scraper Progress & Control Panel in Overview */}
          {(isScrapingActive || activeRunStatus?.isActive) && (
            <div className="bg-slate-900 border-2 border-amber-500/50 rounded-2xl p-5 shadow-2xl space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center space-x-3">
                  <div className="p-2.5 bg-amber-500/20 text-amber-300 rounded-xl">
                    <RotateCcw className={`w-5 h-5 ${activeRunStatus?.isPaused ? '' : 'animate-spin'}`} />
                  </div>
                  <div>
                    <div className="flex items-center space-x-2">
                      <h4 className="text-sm font-bold text-white">
                        Live Scraper Execution Active
                      </h4>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        activeRunStatus?.isPaused
                          ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      }`}>
                        {activeRunStatus?.isPaused ? 'PAUSED' : 'CRAWLING'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {activeRunStatus?.currentSource
                        ? `Scraping: ${activeRunStatus.currentSource.name} (${activeRunStatus.completedSources + 1}/${activeRunStatus.totalSources})`
                        : runProgressMessage || 'Processing target portals...'}
                    </p>
                  </div>
                </div>

                {/* Controls: Pause / Resume / Stop / Reset */}
                <div className="flex items-center space-x-2">
                  {activeRunStatus?.isPaused ? (
                    <button
                      type="button"
                      onClick={handleResumeScraper}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer shadow"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Resume</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handlePauseScraper}
                      className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer shadow"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Pause</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleStopScraper}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer shadow"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Stop</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleResetScraper}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer border border-slate-700"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                </div>
              </div>

              {/* Sources Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-slate-400">
                    Sources progress: {activeRunStatus?.completedSources || 0} / {activeRunStatus?.totalSources || 0}
                  </span>
                  <span className="text-amber-300 font-bold">{activeRunStatus?.runProgress || 0}%</span>
                </div>
                <div className="w-full bg-slate-950 rounded-full h-2.5 overflow-hidden border border-slate-800">
                  <div
                    className="bg-gradient-to-r from-amber-500 to-emerald-500 h-2.5 rounded-full transition-all duration-300"
                    style={{ width: `${activeRunStatus?.runProgress || 0}%` }}
                  />
                </div>
              </div>

              {/* Live Metric Counters */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-1">
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Found</span>
                  <span className="text-base font-bold text-white">{activeRunStatus?.totalFound || 0}</span>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">New</span>
                  <span className="text-base font-bold text-emerald-300">{activeRunStatus?.totalNew || 0}</span>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Duplicates</span>
                  <span className="text-base font-bold text-amber-300">{activeRunStatus?.totalDuplicates || 0}</span>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Pending</span>
                  <span className="text-base font-bold text-cyan-300">{activeRunStatus?.totalPending || 0}</span>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Published</span>
                  <span className="text-base font-bold text-indigo-300">{activeRunStatus?.totalPublished || 0}</span>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Failed</span>
                  <span className="text-base font-bold text-rose-300">{activeRunStatus?.totalFailedSources || 0}</span>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Remaining</span>
                  <span className="text-base font-bold text-slate-300">{activeRunStatus?.remainingSources || 0}</span>
                </div>
              </div>
            </div>
          )}

          {/* 6 Core Metric Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            {/* 1. Jobs Found */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-lg flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Jobs Found</span>
                <Globe className="w-4 h-4 text-indigo-400" />
              </div>
              <div className="mt-3">
                <div className="text-2xl font-black text-white">{metrics.totalFound.toLocaleString()}</div>
                <p className="text-[10px] text-slate-500 mt-0.5">Harvested across portals</p>
              </div>
            </div>

            {/* 2. Approved */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-lg flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider">Approved</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="mt-3">
                <div className="text-2xl font-black text-white">{metrics.approvedCount.toLocaleString()}</div>
                <p className="text-[10px] text-emerald-500/80 mt-0.5">Live on public website</p>
              </div>
            </div>

            {/* 3. Pending */}
            <div
              onClick={() => setActiveStep('review')}
              className={`bg-slate-900 border rounded-2xl p-4 shadow-lg flex flex-col justify-between transition-all cursor-pointer ${
                metrics.pendingCount > 0 ? 'border-amber-500/50 hover:border-amber-400' : 'border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wider">Pending</span>
                <Clock className="w-4 h-4 text-amber-400" />
              </div>
              <div className="mt-3">
                <div className="flex items-center space-x-2">
                  <span className="text-2xl font-black text-white">{metrics.pendingCount.toLocaleString()}</span>
                  {metrics.pendingCount > 0 && (
                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                      Review →
                    </span>
                  )}
                </div>
                <p className="text-[10px] text-amber-500/80 mt-0.5">Awaiting confirmation</p>
              </div>
            </div>

            {/* 4. Duplicates */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-lg flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-purple-400 uppercase tracking-wider">Duplicates</span>
                <Shield className="w-4 h-4 text-purple-400" />
              </div>
              <div className="mt-3">
                <div className="text-2xl font-black text-white">{metrics.duplicatesCount.toLocaleString()}</div>
                <p className="text-[10px] text-purple-400/80 mt-0.5">Screened & prevented</p>
              </div>
            </div>

            {/* 5. Errors */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-lg flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-rose-400 uppercase tracking-wider">Errors</span>
                <AlertTriangle className="w-4 h-4 text-rose-400" />
              </div>
              <div className="mt-3">
                <div className="text-2xl font-black text-white">{metrics.errorsCount.toLocaleString()}</div>
                <p className="text-[10px] text-rose-400/80 mt-0.5">Portal access notices</p>
              </div>
            </div>

            {/* 6. Active Sources */}
            <div
              onClick={() => setActiveStep('sources')}
              className="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-2xl p-4 shadow-lg flex flex-col justify-between transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-blue-400 uppercase tracking-wider">Sources</span>
                <Sliders className="w-4 h-4 text-blue-400" />
              </div>
              <div className="mt-3">
                <div className="text-2xl font-black text-white">
                  {sourcesList.filter(s => s.status === 'Active Scheduled').length}
                  <span className="text-xs text-slate-500 font-normal"> / {sourcesList.length}</span>
                </div>
                <p className="text-[10px] text-blue-400/80 mt-0.5">Active targets in table</p>
              </div>
            </div>
          </div>

          {/* Quick Action Navigation Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => setActiveStep('sources')}
              className="p-4 bg-slate-900 hover:bg-slate-800/80 border border-slate-800 rounded-2xl text-left transition-all cursor-pointer group shadow-lg flex items-center justify-between"
            >
              <div className="flex items-center space-x-3">
                <div className="p-2.5 bg-indigo-500/10 text-indigo-400 rounded-xl group-hover:bg-indigo-500/20 transition-all">
                  <Globe className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-white">Manage Sources</h4>
                  <p className="text-[11px] text-slate-400">{sourcesList.length} targets in one table</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-white transition-all" />
            </button>

            <button
              type="button"
              onClick={() => setActiveStep('run')}
              className="p-4 bg-slate-900 hover:bg-slate-800/80 border border-slate-800 rounded-2xl text-left transition-all cursor-pointer group shadow-lg flex items-center justify-between"
            >
              <div className="flex items-center space-x-3">
                <div className="p-2.5 bg-emerald-500/10 text-emerald-400 rounded-xl group-hover:bg-emerald-500/20 transition-all">
                  <Play className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-white">Run Scraper</h4>
                  <p className="text-[11px] text-slate-400">Run All, Selected, or Now</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-white transition-all" />
            </button>

            <button
              type="button"
              onClick={() => setActiveStep('review')}
              className="p-4 bg-slate-900 hover:bg-slate-800/80 border border-slate-800 rounded-2xl text-left transition-all cursor-pointer group shadow-lg flex items-center justify-between"
            >
              <div className="flex items-center space-x-3">
                <div className="p-2.5 bg-amber-500/10 text-amber-400 rounded-xl group-hover:bg-amber-500/20 transition-all">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-white">Duplicates & Review</h4>
                  <p className="text-[11px] text-slate-400">{pendingJobs.length} jobs awaiting review</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-white transition-all" />
            </button>

            <button
              type="button"
              onClick={() => setActiveStep('history')}
              className="p-4 bg-slate-900 hover:bg-slate-800/80 border border-slate-800 rounded-2xl text-left transition-all cursor-pointer group shadow-lg flex items-center justify-between"
            >
              <div className="flex items-center space-x-3">
                <div className="p-2.5 bg-purple-500/10 text-purple-400 rounded-xl group-hover:bg-purple-500/20 transition-all">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-white">Scraper History</h4>
                  <p className="text-[11px] text-slate-400">{liveRuns.length} recorded runs</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-white transition-all" />
            </button>
          </div>

          {/* Last Scrape Pull Summary Card */}
          {(() => {
            const latestRun = liveRuns.length > 0 ? liveRuns[0] : null;
            const runStatus = latestRun ? deriveRunStatus(latestRun) : null;
            const durationStr = latestRun?.executionTimeMs !== undefined
              ? latestRun.executionTimeMs >= 1000
                ? `${(latestRun.executionTimeMs / 1000).toFixed(1)}s`
                : `${latestRun.executionTimeMs}ms`
              : null;
            const totalTargets = latestRun ? (latestRun.targetsScraped ?? latestRun.sourcesStats?.length ?? 0) : 0;
            const failedCount = latestRun ? (latestRun.failedSources ?? latestRun.totalFailedSources ?? (latestRun.sourcesStats ? latestRun.sourcesStats.filter(s => s.failed).length : 0)) : 0;
            const successCount = latestRun ? (latestRun.sourcesStats ? latestRun.sourcesStats.filter(s => !s.failed).length : Math.max(0, totalTargets - failedCount)) : 0;

            return (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                  <div className="flex items-center space-x-2.5">
                    <div className="p-2 bg-indigo-500/10 text-indigo-400 rounded-xl border border-indigo-500/20">
                      <RotateCcw className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center space-x-2">
                        <h4 className="text-sm font-bold text-white">Last Scrape Pull</h4>
                        {runStatus && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              runStatus === 'Completed'
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                : runStatus === 'Partial'
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                : runStatus === 'Stopped'
                                ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                                : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                            }`}
                          >
                            {runStatus}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {latestRun
                          ? `Executed on ${latestRun.startedAt ? new Date(latestRun.startedAt).toLocaleString() : latestRun.timestamp ? new Date(latestRun.timestamp).toLocaleString() : 'Recent'}`
                          : 'Overview of latest scraper batch execution'}
                      </p>
                    </div>
                  </div>

                  {latestRun && (
                    <button
                      type="button"
                      onClick={() => setInspectingRun(latestRun)}
                      className="px-3 py-1.5 bg-indigo-600/20 hover:bg-indigo-600/40 text-indigo-300 border border-indigo-500/30 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 self-start sm:self-auto"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View Details</span>
                    </button>
                  )}
                </div>

                {!latestRun ? (
                  <div className="p-4 text-center text-xs text-slate-500 bg-slate-950/40 rounded-xl border border-slate-800/60">
                    No scraper run history available yet.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Meta Strip */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                      <span>Run ID: <strong className="font-mono text-indigo-300">{latestRun.runId || latestRun.id}</strong></span>
                      {latestRun.mode && (
                        <span>• Mode: <strong className="text-slate-300 capitalize">{latestRun.mode.replace(/_/g, ' ')}</strong></span>
                      )}
                      {latestRun.completedAt && (
                        <span>• Completed: <strong className="text-slate-300">{new Date(latestRun.completedAt).toLocaleTimeString()}</strong></span>
                      )}
                      {durationStr && (
                        <span>• Duration: <strong className="text-indigo-300">{durationStr}</strong></span>
                      )}
                    </div>

                    {/* 6 Metric Blocks */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                      <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 text-center">
                        <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Found</span>
                        <span className="text-base font-black text-indigo-300 mt-0.5 block">{latestRun.totalFound || 0}</span>
                      </div>
                      <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 text-center">
                        <span className="text-[10px] text-emerald-400 font-bold uppercase tracking-wider block">Published</span>
                        <span className="text-base font-black text-emerald-400 mt-0.5 block">
                          {latestRun.newPublished ?? latestRun.approvedCount ?? latestRun.jobsAccepted ?? 0}
                        </span>
                      </div>
                      <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 text-center">
                        <span className="text-[10px] text-amber-400 font-bold uppercase tracking-wider block">Pending</span>
                        <span className="text-base font-black text-amber-300 mt-0.5 block">
                          {latestRun.newPending ?? latestRun.pendingCount ?? 0}
                        </span>
                      </div>
                      <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 text-center">
                        <span className="text-[10px] text-purple-400 font-bold uppercase tracking-wider block">Duplicates</span>
                        <span className="text-base font-black text-purple-300 mt-0.5 block">
                          {latestRun.duplicatesFlagged ?? latestRun.totalDuplicates ?? 0}
                        </span>
                      </div>
                      <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 text-center">
                        <span className="text-[10px] text-rose-400 font-bold uppercase tracking-wider block">Failed Sources</span>
                        <span className="text-base font-black text-rose-400 mt-0.5 block">
                          {failedCount}
                        </span>
                      </div>
                      <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 text-center">
                        <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Total Sources</span>
                        <span className="text-base font-black text-slate-200 mt-0.5 block">
                          {totalTargets}
                        </span>
                      </div>
                    </div>

                    {/* Source Health Breakdown */}
                    <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-slate-950/60 rounded-xl border border-slate-800/80 text-xs">
                      <span className="text-slate-400 font-semibold">Source Portals Health Summary:</span>
                      <div className="flex items-center space-x-3">
                        <span className="inline-flex items-center space-x-1.5 text-emerald-400 font-bold">
                          <Check className="w-3.5 h-3.5" />
                          <span>{successCount} Successful</span>
                        </span>
                        <span className="text-slate-600">•</span>
                        <span className="inline-flex items-center space-x-1.5 text-rose-400 font-bold">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>{failedCount} Failed</span>
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Recent Runs Table (Real backend scraper runs only) */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-white flex items-center space-x-2">
                  <Clock className="w-4 h-4 text-indigo-400" />
                  <span>Recent Backend Scraper Runs</span>
                </h4>
                <p className="text-xs text-slate-400 mt-0.5">
                  Real runs logged directly in MongoDB storage.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setActiveStep('history')}
                className="text-xs font-bold text-indigo-400 hover:text-indigo-300 flex items-center space-x-1 cursor-pointer"
              >
                <span>View Full History ({liveRuns.length})</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {liveRuns.length === 0 ? (
              <div className="p-8 text-center bg-slate-950/50 rounded-xl border border-slate-800/80">
                <Clock className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                <div className="text-xs font-bold text-slate-300">No scraper runs recorded yet</div>
                <p className="text-[11px] text-slate-500 mt-1 max-w-sm mx-auto">
                  Click below to execute your first live scraping run across enabled portals.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveStep('run')}
                  className="mt-3 px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition-all shadow-md inline-flex items-center space-x-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Run Scraper Now</span>
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/60 text-slate-400 font-bold border-b border-slate-800">
                    <tr>
                      <th className="p-3">Run ID</th>
                      <th className="p-3">Executed At</th>
                      <th className="p-3">Mode</th>
                      <th className="p-3 text-center">Jobs Discovered</th>
                      <th className="p-3 text-center">Approved</th>
                      <th className="p-3 text-center">Duplicates</th>
                      <th className="p-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-300">
                    {liveRuns.slice(0, 5).map(r => (
                      <tr key={r.runId || r.id} className="hover:bg-slate-800/30 transition-all">
                        <td className="p-3 font-mono text-[11px] text-indigo-400 font-bold">
                          {r.runId?.slice(0, 16) || 'run-latest'}
                        </td>
                        <td className="p-3 text-slate-400">
                          {r.startedAt || r.timestamp ? new Date(r.startedAt || r.timestamp!).toLocaleString() : 'Recent'}
                        </td>
                        <td className="p-3 text-slate-300 capitalize">
                          {r.mode ? r.mode.replace(/_/g, ' ') : 'Standard'}
                        </td>
                        <td className="p-3 text-center font-bold text-white">
                          {r.totalFound || 0}
                        </td>
                        <td className="p-3 text-center text-emerald-400 font-bold">
                          {r.newPublished ?? r.approvedCount ?? r.jobsAccepted ?? 0}
                        </td>
                        <td className="p-3 text-center text-purple-400 font-bold">
                          {r.duplicatesFlagged ?? r.totalDuplicates ?? 0}
                        </td>
                        <td className="p-3 text-right">
                          {(() => {
                            const runStatus = deriveRunStatus(r);
                            return (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  runStatus === 'Completed'
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                    : runStatus === 'Partial'
                                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                    : runStatus === 'Stopped'
                                    ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                                    : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                }`}
                              >
                                {runStatus}
                              </span>
                            );
                          })()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* 2. SOURCES (All scraper sources in ONE table)                 */}
      {/* ============================================================= */}
      {activeStep === 'sources' && (
        <div className="space-y-6">
          {/* Step Helper Banner */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-white flex items-center space-x-2">
                <span>Step 2: Sources — All Scraper Sources in ONE Table</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300">
                  {sourcesList.length} configured
                </span>
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Select which job portals and government websites the scraper should visit. You can turn sources on or off, add new ones, or change run intervals.
              </p>
            </div>

            <div className="flex items-center space-x-2 flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setIsAddSourceOpen(true)}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all shadow-md cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Source</span>
              </button>
              {onOpenPdfParser && (
                <button
                  type="button"
                  onClick={() => onOpenPdfParser()}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all border border-slate-700 cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-amber-400" />
                  <span>Import PDF Gazette</span>
                </button>
              )}
              {onOpenBatchIngestModal && (
                <button
                  type="button"
                  onClick={onOpenBatchIngestModal}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all border border-slate-700 cursor-pointer"
                >
                  <Layers className="w-4 h-4 text-indigo-400" />
                  <span>Batch URL Import</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveStep('run')}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all shadow-md cursor-pointer"
              >
                <span>Continue to Step 3: Run Scraper</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Search & Filters */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center space-x-2 flex-1 min-w-[240px]">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search sources by name or URL..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="flex items-center space-x-2 flex-wrap gap-2">
              {/* Source Group Filter & Manager */}
              <select
                value={selectedGroupId}
                onChange={(e) => setSelectedGroupId(e.target.value)}
                aria-label="Filter by Source Group"
                className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-300 focus:outline-none"
              >
                <option value="all">All Groups ({sourcesList.length})</option>
                {sourceGroups.map(g => (
                  <option key={g.id} value={g.id}>
                    📁 {g.name} ({g.sourceIds?.length || 0})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setIsGroupModalOpen(true)}
                className="px-3 py-2 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-semibold text-slate-300 hover:text-white flex items-center space-x-1.5 cursor-pointer transition-all"
                title="Manage source groups"
              >
                <Folder className="w-3.5 h-3.5 text-amber-400" />
                <span>Groups ({sourceGroups.length})</span>
              </button>

              {/* Health Status Filter */}
              <select
                value={healthFilter}
                onChange={(e) => setHealthFilter(e.target.value)}
                aria-label="Filter by Health Status"
                className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-300 focus:outline-none"
              >
                <option value="all">All Health</option>
                <option value="Healthy">Healthy Only</option>
                <option value="Jobs Found">Jobs Found</option>
                <option value="No Jobs">No Jobs</option>
                <option value="404">404 Not Found</option>
                <option value="403">403 Forbidden</option>
                <option value="Timeout">Timeout</option>
                <option value="Invalid PDF">Invalid PDF</option>
                <option value="HTML">HTML / JS Only</option>
                <option value="Fetch Error">Fetch Error</option>
                <option value="Disabled">Disabled</option>
                <option value="All Failed">All Failed (Errors)</option>
              </select>

              {/* Smart Classification Filter */}
              <select
                value={classificationFilter}
                onChange={(e) => setClassificationFilter(e.target.value as any)}
                aria-label="Filter by Smart Classification"
                className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-300 focus:outline-none"
              >
                <option value="all">All Classifications</option>
                <option value="working">Working</option>
                <option value="unverified">Configured / Not Yet Verified</option>
                <option value="partial">Partial / Needs Attention</option>
                <option value="unavailable">Unavailable</option>
              </select>

              {/* Capability Filter */}
              <select
                value={capabilityFilter}
                onChange={(e) => setCapabilityFilter(e.target.value as any)}
                aria-label="Filter by Extraction Capability"
                className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-300 focus:outline-none"
              >
                <option value="all">All Capabilities</option>
                <option value="configured-pdf">Configured PDF</option>
                <option value="proven-pdf">Proven PDF</option>
                <option value="configured-portal">Configured Portal</option>
                <option value="proven-portal">Proven Portal</option>
              </select>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by Category"
                className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-300 focus:outline-none"
              >
                <option value="all">All Categories</option>
                <option value="Government Sector">Government Sector</option>
                <option value="Testing Agency">Testing Agency</option>
                <option value="Corporate">Corporate Portals</option>
                <option value="International / Gulf">International / Gulf</option>
                <option value="Newspaper Feed">Newspaper Feeds</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                aria-label="Filter by Status"
                className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-300 focus:outline-none"
              >
                <option value="all">All Status</option>
                <option value="Active">Active Only</option>
                <option value="Paused">Paused Only</option>
                <option value="Error">Error Only</option>
              </select>

              <select
                value={regionFilter}
                onChange={(e) => setRegionFilter(e.target.value)}
                aria-label="Filter by Region"
                className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-300 focus:outline-none"
              >
                <option value="all">All Regions</option>
                <option value="Pakistan">Pakistan</option>
                <option value="Punjab">Punjab</option>
                <option value="Sindh">Sindh</option>
                <option value="KPK">KPK</option>
                <option value="Balochistan">Balochistan</option>
                <option value="Federal / Islamabad">Federal</option>
                <option value="Gulf / Middle East">Gulf</option>
              </select>

              {/* Retry All Failed Button */}
              {sourcesList.some(s => ['404', '403', 'Timeout', 'Invalid PDF', 'HTML', 'Fetch Error', 'Database Error'].includes(s.healthStatus || '')) && (
                <button
                  type="button"
                  disabled={isScrapingActive}
                  onClick={() => handleRetrySources(undefined, true)}
                  className="px-3 py-2 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-xl text-xs font-bold flex items-center space-x-1.5 cursor-pointer transition-all disabled:opacity-50"
                  title="Run real scraper engine on all failed sources (skips permanently disabled & blocked)"
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${isScrapingActive ? 'animate-spin' : ''}`} />
                  <span>Retry All Failed ({sourcesList.filter(s => ['404', '403', 'Timeout', 'Invalid PDF', 'HTML', 'Fetch Error', 'Database Error'].includes(s.healthStatus || '')).length})</span>
                </button>
              )}
            </div>
          </div>

          {/* Bulk Action Controls */}
          {selectedSourceIds.length > 0 && (
            <div className="bg-indigo-950/40 border border-indigo-800/50 rounded-2xl p-3 px-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="font-bold text-indigo-200">
                {selectedSourceIds.length} sources selected
              </span>
              <div className="flex items-center space-x-2 flex-wrap gap-2">
                {/* Select All Working Helper */}
                <button
                  type="button"
                  onClick={() => {
                    const workingIds = sourcesList
                      .filter(source => {
                        const classification = classificationsMap.get(source.id);
                        return classification?.overallStatus === 'Working';
                      })
                      .map(source => source.id);
                    setSelectedSourceIds(workingIds);
                  }}
                  className="px-3 py-1.5 bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border border-emerald-700/60 rounded-lg font-semibold cursor-pointer transition-all"
                  title="Select all sources classified as Working"
                >
                  Select Working
                </button>

                <button
                  type="button"
                  onClick={() => handleBulkToggleStatus(true)}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg font-semibold cursor-pointer"
                >
                  Turn On
                </button>
                <button
                  type="button"
                  onClick={() => handleBulkToggleStatus(false)}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg font-semibold cursor-pointer"
                >
                  Turn Off
                </button>
                <button
                  type="button"
                  onClick={() => handleBulkSetAutoApprove(true)}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg font-semibold cursor-pointer"
                >
                  Auto-Approve: On
                </button>
                <button
                  type="button"
                  onClick={() => handleBulkSetAutoApprove(false)}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg font-semibold cursor-pointer"
                >
                  Auto-Approve: Off
                </button>

                {/* Retry Selected Sources via Real Scraper Engine */}
                <button
                  type="button"
                  disabled={isScrapingActive}
                  onClick={() => handleRetrySources(selectedSourceIds, false)}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-bold flex items-center space-x-1 cursor-pointer disabled:opacity-50"
                  title="Run real scraper engine on selected sources"
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${isScrapingActive ? 'animate-spin' : ''}`} />
                  <span>Retry Selected ({selectedSourceIds.length})</span>
                </button>

                {/* Add to Group Dropdown */}
                {sourceGroups.length > 0 && (
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) {
                        handleAddSourcesToGroup(e.target.value, selectedSourceIds);
                        e.target.value = '';
                      }
                    }}
                    aria-label="Add selected to group"
                    className="px-2.5 py-1.5 bg-slate-900 border border-indigo-700/60 rounded-lg text-xs text-indigo-200 focus:outline-none"
                  >
                    <option value="" disabled>+ Add to Group...</option>
                    {sourceGroups.map(g => (
                      <option key={g.id} value={g.id}>Group: {g.name}</option>
                    ))}
                  </select>
                )}

                {selectedGroupId !== 'all' && (
                  <button
                    type="button"
                    onClick={() => handleRemoveSourcesFromGroup(selectedGroupId, selectedSourceIds)}
                    className="px-3 py-1.5 bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 border border-rose-800/40 rounded-lg font-semibold cursor-pointer"
                    title="Remove selected sources from current group"
                  >
                    Remove from Group
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setActiveStep('run');
                  }}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold flex items-center space-x-1 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Run Selected in Step 3</span>
                </button>
              </div>
            </div>
          )}

          {/* Sources Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            {filteredSources.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <Globe className="w-10 h-10 text-slate-600 mx-auto" />
                <h4 className="text-sm font-bold text-slate-300">No data yet</h4>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  No sources match your current filter. Clear filters or click "Add Source" above to configure a job website.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/80 text-slate-400 font-bold border-b border-slate-800">
                    <tr>
                      <th className="p-4 w-10">
                        <input
                          type="checkbox"
                          aria-label="Select all sources"
                          checked={selectedSourceIds.length === filteredSources.length && filteredSources.length > 0}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedSourceIds(filteredSources.map(s => s.id));
                            } else {
                              setSelectedSourceIds([]);
                            }
                          }}
                          className="rounded bg-slate-800 border-slate-700 text-indigo-600 focus:ring-0 cursor-pointer"
                        />
                      </th>
                      <th className="p-4">Source Name & Category</th>
                      <th className="p-4">Website Link</th>
                      <th className="p-4">Region</th>
                      <th className="p-4">Health & Diagnostics</th>
                      <th className="p-4">Run Frequency</th>
                      <th className="p-4 text-center">Auto-Approve</th>
                      <th className="p-4 text-center">Status</th>
                      <th className="p-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-300">
                    {filteredSources.map(source => {
                      const isSelected = selectedSourceIds.includes(source.id);
                      const isActive = source.status === 'Active Scheduled';
                      const rowClassification = classificationsMap.get(source.id);
                      const rawHealth = (source.healthStatus || '').trim();
                      const isUnverifiedDefault =
                        source.status !== 'Paused' &&
                        source.status !== 'Disabled' &&
                        (!rawHealth || rawHealth.toLowerCase() === 'healthy') &&
                        !rowClassification?.historicallyProven;
                      const displayHealthLabel =
                        source.status === 'Disabled'
                          ? 'Disabled'
                          : isUnverifiedDefault
                          ? 'Unverified'
                          : rawHealth.toLowerCase() === 'healthy'
                          ? 'Healthy'
                          : rawHealth || 'Unverified';

                      return (
                        <tr key={source.id} className={`hover:bg-slate-800/40 transition-all ${isSelected ? 'bg-indigo-950/20' : ''}`}>
                          <td className="p-4">
                            <input
                              type="checkbox"
                              aria-label={`Select source ${source.name}`}
                              checked={isSelected}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedSourceIds(prev => [...prev, source.id]);
                                } else {
                                  setSelectedSourceIds(prev => prev.filter(id => id !== source.id));
                                }
                              }}
                              className="rounded bg-slate-800 border-slate-700 text-indigo-600 focus:ring-0 cursor-pointer"
                            />
                          </td>
                          <td className="p-4">
                            <div className="font-bold text-white text-sm">{source.name}</div>
                            <span className="text-[10px] text-indigo-400 font-semibold uppercase tracking-wider">
                              {source.category}
                            </span>
                          </td>
                          <td className="p-4 max-w-[200px] truncate">
                            <a
                              href={source.url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-slate-400 hover:text-indigo-400 flex items-center space-x-1 truncate"
                            >
                              <span className="truncate">{source.url}</span>
                              <ExternalLink className="w-3 h-3 flex-shrink-0" />
                            </a>
                          </td>
                          <td className="p-4">
                            <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 text-[11px]">
                              {source.region}
                            </span>
                          </td>
                          <td className="p-4">
                            <div className="flex flex-col space-y-1">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold w-fit ${
                                displayHealthLabel === 'Healthy' || displayHealthLabel === 'Jobs Found'
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                  : displayHealthLabel === '404'
                                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                  : displayHealthLabel === '403'
                                  ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                                  : displayHealthLabel === 'Timeout'
                                  ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                                  : displayHealthLabel === 'Invalid PDF'
                                  ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                                  : displayHealthLabel === 'HTML'
                                  ? 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/30'
                                  : displayHealthLabel === 'No Jobs'
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                  : displayHealthLabel === 'Database Error'
                                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                                  : displayHealthLabel === 'Fetch Error' || displayHealthLabel.toLowerCase() === 'error'
                                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                  : 'bg-slate-800 text-slate-400 border border-slate-700'
                              }`}>
                                {displayHealthLabel}
                              </span>
                              {source.lastHttpStatus && (
                                <span className="text-[10px] text-slate-500 font-mono">
                                  HTTP {source.lastHttpStatus}
                                </span>
                              )}
                              {source.lastErrorMessage && (
                                <span className="text-[10px] text-rose-400/90 line-clamp-1 max-w-[140px]" title={source.lastErrorMessage}>
                                  {source.lastErrorMessage}
                                </span>
                              )}
                              {(() => {
                                const classification = classificationsMap.get(source.id);
                                if (!classification) return null;
                                return (
                                  <div className="pt-1 flex flex-col space-y-1">
                                    <span
                                      title={classification.statusReason}
                                      className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold w-fit cursor-help ${
                                        classification.overallStatus === 'Working'
                                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                          : classification.overallStatus === 'Configured / Not Yet Verified'
                                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                                          : classification.overallStatus === 'Partial'
                                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                          : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                      }`}
                                    >
                                      {classification.overallStatus === 'Working'
                                        ? 'Working'
                                        : classification.overallStatus === 'Configured / Not Yet Verified'
                                        ? 'Configured / Not Yet Verified'
                                        : classification.overallStatus === 'Partial'
                                        ? 'Partial'
                                        : 'Unavailable'}
                                    </span>

                                    {/* Capability Indicators */}
                                    {(classification.configuredCapabilities.length > 0 || classification.provenCapabilities.length > 0) && (
                                      <div className="flex items-center flex-wrap gap-1 pt-0.5">
                                        {classification.configuredCapabilities.map((cap) => {
                                          const isProven = classification.provenCapabilities.includes(cap);
                                          return (
                                            <span
                                              key={cap}
                                              title={isProven ? `Proven capability: ${cap}` : `Configured capability: ${cap} (unproven)`}
                                              className={`text-[9px] px-1.5 py-0.5 rounded font-mono ${
                                                isProven
                                                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/60 font-semibold'
                                                  : 'bg-slate-950 text-slate-400 border border-slate-800'
                                              }`}
                                            >
                                              {cap}{isProven ? ' ✓' : ''}
                                            </span>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          </td>
                          <td className="p-4 text-slate-400">
                            Every {source.interval || '24h'}
                          </td>
                          <td className="p-4 text-center">
                            <button
                              type="button"
                              onClick={() => handleToggleAutoApprove(source.id)}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer transition-all ${
                                source.autoApprove
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                  : 'bg-slate-800 text-slate-400 border border-slate-700'
                              }`}
                            >
                              {source.autoApprove ? 'Yes (Live)' : 'No (Review)'}
                            </button>
                          </td>
                          <td className="p-4 text-center">
                            <button
                              type="button"
                              onClick={() => handleToggleSourceStatus(source.id)}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer transition-all ${
                                isActive
                                  ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                                  : 'bg-slate-800 text-slate-500 border border-slate-700'
                              }`}
                            >
                              {isActive ? 'Active' : 'Paused'}
                            </button>
                          </td>
                          <td className="p-4 text-right space-x-1">
                            <button
                              type="button"
                              onClick={() => {
                                handleRunSingleSource(source.id);
                                setActiveStep('run');
                              }}
                              className="p-1.5 bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-400 rounded-lg transition-all cursor-pointer inline-flex items-center"
                              title="Run Now"
                            >
                              <Play className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isScrapingActive}
                              onClick={() => handleRetrySources([source.id], false)}
                              className="p-1.5 bg-amber-600/20 hover:bg-amber-600/40 text-amber-400 rounded-lg transition-all cursor-pointer inline-flex items-center disabled:opacity-50"
                              title="Retry with Real Scraper Engine"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSource(source.id)}
                              className="p-1.5 bg-slate-800 hover:bg-rose-900/40 text-slate-400 hover:text-rose-400 rounded-lg transition-all cursor-pointer inline-flex items-center"
                              title="Delete source"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* 3. RUN SCRAPER (Run All / Selected / Now / Links / PDF)       */}
      {/* ============================================================= */}
      {activeStep === 'run' && (
        <div className="space-y-6">
          {/* Step Helper Banner */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-white flex items-center space-x-2">
                <span>Step 3: Run Scraper — Run All / Run Selected / Run Now</span>
                {isScrapingActive && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 animate-pulse">
                    Crawler Running...
                  </span>
                )}
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Start scraping jobs now. Run all enabled websites, run your selected list, test a specific link, or extract government PDF circulars.
              </p>
            </div>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={() => setActiveStep('history')}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all shadow-md cursor-pointer"
              >
                <span>Continue to Step 4: History</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Live Active Scraper Progress & Control Panel */}
          {(isScrapingActive || activeRunStatus?.isActive) && (
            <div className="bg-slate-900 border-2 border-amber-500/50 rounded-2xl p-5 shadow-2xl space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center space-x-3">
                  <div className="p-2.5 bg-amber-500/20 text-amber-300 rounded-xl">
                    <RotateCcw className={`w-5 h-5 ${activeRunStatus?.isPaused ? '' : 'animate-spin'}`} />
                  </div>
                  <div>
                    <div className="flex items-center space-x-2">
                      <h4 className="text-sm font-bold text-white">
                        Live Scraper Execution Active
                      </h4>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        activeRunStatus?.isPaused
                          ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      }`}>
                        {activeRunStatus?.isPaused ? 'PAUSED' : 'CRAWLING'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {activeRunStatus?.currentSource
                        ? `Scraping: ${activeRunStatus.currentSource.name} (${activeRunStatus.completedSources + 1}/${activeRunStatus.totalSources})`
                        : runProgressMessage || 'Processing target portals...'}
                    </p>
                  </div>
                </div>

                {/* Controls: Pause / Resume / Stop / Reset */}
                <div className="flex items-center space-x-2">
                  {activeRunStatus?.isPaused ? (
                    <button
                      type="button"
                      onClick={handleResumeScraper}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer shadow"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Resume</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handlePauseScraper}
                      className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer shadow"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Pause</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleStopScraper}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer shadow"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Stop</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleResetScraper}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer border border-slate-700"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                </div>
              </div>

              {/* Sources Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-slate-400">
                    Sources progress: {activeRunStatus?.completedSources || 0} / {activeRunStatus?.totalSources || 0}
                  </span>
                  <span className="text-amber-300 font-bold">{activeRunStatus?.runProgress || 0}%</span>
                </div>
                <div className="w-full bg-slate-950 rounded-full h-2.5 overflow-hidden border border-slate-800">
                  <div
                    className="bg-gradient-to-r from-amber-500 to-emerald-500 h-2.5 rounded-full transition-all duration-300"
                    style={{ width: `${activeRunStatus?.runProgress || 0}%` }}
                  />
                </div>
              </div>

              {/* Live Metric Counters */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-1">
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Found</span>
                  <span className="text-base font-bold text-white">{activeRunStatus?.totalFound || 0}</span>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">New</span>
                  <span className="text-base font-bold text-emerald-300">{activeRunStatus?.totalNew || 0}</span>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Duplicates</span>
                  <span className="text-base font-bold text-amber-300">{activeRunStatus?.totalDuplicates || 0}</span>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Pending</span>
                  <span className="text-base font-bold text-cyan-300">{activeRunStatus?.totalPending || 0}</span>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Published</span>
                  <span className="text-base font-bold text-indigo-300">{activeRunStatus?.totalPublished || 0}</span>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Failed</span>
                  <span className="text-base font-bold text-rose-300">{activeRunStatus?.totalFailedSources || 0}</span>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Remaining</span>
                  <span className="text-base font-bold text-slate-300">{activeRunStatus?.remainingSources || 0}</span>
                </div>
              </div>
            </div>
          )}

          {/* Quick Action Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-5">
            {/* Card 1: Run All Enabled */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-lg flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Option A</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300">
                    {sourcesList.filter(s => s.status === 'Active Scheduled').length} Active
                  </span>
                </div>
                <h4 className="text-base font-bold text-white">Run All Enabled Sources</h4>
                <p className="text-xs text-slate-400">
                  Scrape all job websites marked as Active in your sources list.
                </p>
              </div>

              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>Scan Depth</span>
                  <select
                    value={scrapeScanType}
                    onChange={(e) => setScrapeScanType(e.target.value as any)}
                    aria-label="Scan Depth"
                    className="px-2 py-1 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
                  >
                    <option value="full">Full Scan (All Pages)</option>
                    <option value="quick">Quick Scan (Recent only)</option>
                    <option value="page_range">Page Range (Start - End)</option>
                  </select>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>Duplicate Mode</span>
                  <select
                    value={duplicateMode}
                    onChange={(e) => setDuplicateMode(e.target.value as 'with' | 'without')}
                    aria-label="Duplicate Mode"
                    className="px-2 py-1 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
                  >
                    <option value="with">With Duplicates</option>
                    <option value="without">Without Duplicates</option>
                  </select>
                </div>

                {scrapeScanType === 'page_range' && (
                  <div className="grid grid-cols-2 gap-2 p-2 bg-slate-950/80 rounded-xl border border-slate-800 text-xs">
                    <div>
                      <label className="text-[10px] text-slate-400 block mb-1">Start Page</label>
                      <input
                        type="number"
                        min={1}
                        value={scrapeStartPage}
                        onChange={(e) => {
                          const val = Math.max(1, parseInt(e.target.value, 10) || 1);
                          setScrapeStartPage(val);
                          if (scrapeEndPage < val) setScrapeEndPage(val);
                        }}
                        aria-label="Start Page"
                        className="w-full px-2 py-1 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400 block mb-1">End Page</label>
                      <input
                        type="number"
                        min={scrapeStartPage}
                        value={scrapeEndPage}
                        onChange={(e) => setScrapeEndPage(Math.max(scrapeStartPage, parseInt(e.target.value, 10) || scrapeStartPage))}
                        aria-label="End Page"
                        className="w-full px-2 py-1 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white"
                      />
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={isScrapingActive}
                  onClick={handleRunAllSources}
                  className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold text-xs flex items-center justify-center space-x-2 transition-all shadow-md cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-4 h-4" />
                  <span>Run All Enabled Sources</span>
                </button>
              </div>
            </div>

            {/* Card 2: Run Selected */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-lg flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Option B</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/20 text-indigo-300">
                    {selectedSourceIds.length} Selected
                  </span>
                </div>
                <h4 className="text-base font-bold text-white">Run Selected Sources</h4>
                <p className="text-xs text-slate-400">
                  Only scrape the websites you checked in Step 2.
                </p>
              </div>

              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>Duplicate Mode</span>
                  <select
                    value={duplicateMode}
                    onChange={(e) => setDuplicateMode(e.target.value as 'with' | 'without')}
                    aria-label="Duplicate Mode"
                    className="px-2 py-1 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
                  >
                    <option value="with">With Duplicates</option>
                    <option value="without">Without Duplicates</option>
                  </select>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>Auto-Publish Trusted</span>
                  <input
                    type="checkbox"
                    aria-label="Auto-Publish Trusted"
                    checked={autoPublishTrusted}
                    onChange={(e) => setAutoPublishTrusted(e.target.checked)}
                    className="rounded bg-slate-800 border-slate-700 text-indigo-600 cursor-pointer"
                  />
                </div>

                <button
                  type="button"
                  disabled={isScrapingActive || selectedSourceIds.length === 0}
                  onClick={handleRunSelectedSources}
                  className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-xs flex items-center justify-center space-x-2 transition-all shadow-md cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-4 h-4" />
                  <span>Run Selected ({selectedSourceIds.length})</span>
                </button>
              </div>
            </div>

            {/* Card 3: Run by Source Group */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-lg flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Option C</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300">
                    {sourceGroups.length} Groups
                  </span>
                </div>
                <h4 className="text-base font-bold text-white">Run by Source Group</h4>
                <p className="text-xs text-slate-400">
                  Crawl all portals clustered inside a specific named source group.
                </p>
              </div>

              <div className="space-y-3 pt-2">
                <select
                  value={selectedGroupId === 'all' ? '' : selectedGroupId}
                  onChange={(e) => setSelectedGroupId(e.target.value)}
                  aria-label="Select group to run"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none"
                >
                  <option value="">-- Choose a group --</option>
                  {sourceGroups.map(g => (
                    <option key={g.id} value={g.id}>
                      📁 {g.name} ({g.sourceIds?.length || 0} sources)
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={isScrapingActive || !selectedGroupId || selectedGroupId === 'all'}
                  onClick={() => handleRunGroup(selectedGroupId)}
                  className="w-full py-2.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl font-bold text-xs flex items-center justify-center space-x-2 transition-all shadow-md cursor-pointer disabled:opacity-50"
                >
                  <Folder className="w-4 h-4" />
                  <span>Run Group Now</span>
                </button>
              </div>
            </div>

            {/* Card 4: Retry Failed Sources */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-lg flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Option D</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300">
                    Real Scraper Retry
                  </span>
                </div>
                <h4 className="text-base font-bold text-white">Retry Failed Sources</h4>
                <p className="text-xs text-slate-400">
                  Execute the real scraper engine against sources with HTTP or extraction errors.
                </p>
              </div>

              <div className="space-y-3 pt-2">
                <div className="text-[11px] text-slate-400 p-2 bg-slate-950 rounded-lg border border-slate-800">
                  <span>Failed: </span>
                  <span className="font-bold text-rose-300">
                    {sourcesList.filter(s => ['404', '403', 'Timeout', 'Invalid PDF', 'HTML', 'Fetch Error', 'Database Error'].includes(s.healthStatus || '')).length} sources
                  </span>
                </div>

                <button
                  type="button"
                  disabled={isScrapingActive}
                  onClick={() => handleRetrySources(undefined, true)}
                  className="w-full py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl font-bold text-xs flex items-center justify-center space-x-2 transition-all shadow-md cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className={`w-4 h-4 ${isScrapingActive ? 'animate-spin' : ''}`} />
                  <span>Retry All Failed</span>
                </button>
              </div>
            </div>

            {/* Card 5: Run Working Sources (Smart Classification) */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-lg flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Option E</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-500/20 text-teal-300">
                    {sourcesList.filter(s => classificationsMap.get(s.id)?.overallStatus === 'Working').length} Working
                  </span>
                </div>
                <h4 className="text-base font-bold text-white">Run Working Sources</h4>
                <p className="text-xs text-slate-400">
                  Execute crawler exclusively across sources classified as healthy and operational.
                </p>
              </div>

              <div className="space-y-3 pt-2">
                <div className="text-[11px] text-slate-400 p-2 bg-slate-950 rounded-lg border border-slate-800">
                  <span>Targeting: </span>
                  <span className="font-bold text-teal-300">
                    {Array.from(new Set(sourcesList.filter(s => classificationsMap.get(s.id)?.overallStatus === 'Working').map(s => s.id))).length} healthy portals
                  </span>
                </div>

                <button
                  type="button"
                  disabled={isScrapingActive || sourcesList.filter(s => classificationsMap.get(s.id)?.overallStatus === 'Working').length === 0}
                  onClick={handleRunWorkingSources}
                  className="w-full py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl font-bold text-xs flex items-center justify-center space-x-2 transition-all shadow-md cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-4 h-4" />
                  <span>Run Working Now</span>
                </button>
              </div>
            </div>
          </div>

          {/* Web Links & PDF Gazette Extraction Section */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Direct Web Link Scraper */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-lg">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-white flex items-center space-x-2">
                  <Globe className="w-4 h-4 text-indigo-400" />
                  <span>Direct Web Link Scraper</span>
                </h4>
                <span className="text-[10px] text-slate-500">Single URL</span>
              </div>
              <p className="text-xs text-slate-400">
                Paste any job advertisement link or career page to harvest vacancies instantly.
              </p>

              <form onSubmit={handleDirectUrlScrape} className="space-y-3">
                <input
                  type="url"
                  placeholder="https://example.com/careers/vacancy-123"
                  value={directUrl}
                  onChange={(e) => setDirectUrl(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Company name (optional)"
                    value={directOrg}
                    onChange={(e) => setDirectOrg(e.target.value)}
                    className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    placeholder="Job title filter (optional)"
                    value={directTitle}
                    onChange={(e) => setDirectTitle(e.target.value)}
                    className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isParsingDirectUrl || !directUrl.trim()}
                  className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-xs flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isParsingDirectUrl ? 'animate-spin' : ''}`} />
                  <span>{isParsingDirectUrl ? 'Scraping Web Link...' : 'Scrape Web Link'}</span>
                </button>
              </form>
            </div>

            {/* Batch URL Import */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-lg flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-white flex items-center space-x-2">
                    <Layers className="w-4 h-4 text-emerald-400" />
                    <span>Batch Link Import</span>
                  </h4>
                  {onOpenBatchIngestModal && (
                    <button
                      type="button"
                      onClick={onOpenBatchIngestModal}
                      className="text-[11px] text-indigo-400 hover:underline font-bold"
                    >
                      Open Import Wizard →
                    </button>
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Paste multiple links below (one per line) to scrape several pages in sequence.
                </p>

                <textarea
                  rows={3}
                  placeholder="https://site1.com/jobs&#10;https://site2.com/careers&#10;https://site3.com/vacancies"
                  value={batchUrlsInput}
                  onChange={(e) => setBatchUrlsInput(e.target.value)}
                  className="w-full mt-3 p-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono"
                />
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  disabled={isBatchParsing || !batchUrlsInput.trim()}
                  onClick={handleBatchUrlScrape}
                  className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold text-xs flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isBatchParsing ? 'animate-spin' : ''}`} />
                  <span>
                    {isBatchParsing
                      ? `Scraping [${batchProgress.current}/${batchProgress.total}]...`
                      : 'Scrape All Pasted Links'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Government PDF Gazette Extractor */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-lg">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-white flex items-center space-x-2">
                  <FileText className="w-4 h-4 text-purple-400" />
                  <span>Government PDF Gazette Extractor</span>
                </h4>
                <p className="text-xs text-slate-400 mt-1">
                  Extract job vacancies directly from official PDF circulars and newspaper gazettes.
                </p>
              </div>

              {onOpenPdfParser && (
                <button
                  type="button"
                  onClick={() => onOpenPdfParser()}
                  className="px-3.5 py-1.5 bg-purple-600/20 hover:bg-purple-600/40 text-purple-300 border border-purple-500/30 rounded-xl text-xs font-bold transition-all cursor-pointer"
                >
                  Open Advanced PDF Tool
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {[
                { name: 'FPSC (Federal)', url: 'https://fpsc.gov.pk' },
                { name: 'PPSC (Punjab)', url: 'https://ppsc.gop.pk' },
                { name: 'KPPSC (Khyber)', url: 'https://kppsc.gov.pk' },
                { name: 'SPSC (Sindh)', url: 'https://spsc.gos.pk' },
                { name: 'NTS Testing', url: 'https://nts.org.pk' }
              ].map(gazette => (
                <button
                  key={gazette.name}
                  type="button"
                  onClick={() => {
                    if (onOpenPdfParser) {
                      onOpenPdfParser({ name: gazette.name, url: gazette.url });
                    } else {
                      setDirectPdfUrl(gazette.url);
                    }
                  }}
                  className="p-2.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl text-left text-xs transition-all cursor-pointer"
                >
                  <div className="font-bold text-white truncate">{gazette.name}</div>
                  <div className="text-[10px] text-slate-500 truncate mt-0.5">{gazette.url}</div>
                </button>
              ))}
            </div>

            <div className="flex items-center space-x-2 pt-1">
              <input
                type="url"
                placeholder="Or paste any direct PDF link: https://fpsc.gov.pk/advertisement-09-2026.pdf"
                value={directPdfUrl}
                onChange={(e) => setDirectPdfUrl(e.target.value)}
                className="flex-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={isParsingPdf || !directPdfUrl.trim()}
                onClick={() => handlePdfScrape()}
                className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50 flex items-center space-x-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isParsingPdf ? 'animate-spin' : ''}`} />
                <span>Extract PDF</span>
              </button>
            </div>
          </div>

          {/* Real-Time Live Log Viewer */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <span className={`w-2.5 h-2.5 rounded-full ${isScrapingActive ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`} />
                <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                  Live Execution Log {runProgressMessage ? `• ${runProgressMessage}` : ''}
                </h4>
              </div>

              <div className="flex items-center space-x-2 text-xs">
                <button
                  type="button"
                  onClick={() => setIsLogPaused(!isLogPaused)}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg"
                >
                  {isLogPaused ? 'Resume' : 'Pause'}
                </button>
                <button
                  type="button"
                  onClick={() => setScraperLogs([])}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(scraperLogs.join('\n'));
                    setStatusMessage({ text: 'Log copied to clipboard.', type: 'info' });
                  }}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg flex items-center space-x-1"
                >
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </button>
              </div>
            </div>

            <div className="h-44 overflow-y-auto bg-slate-950 rounded-xl p-3 font-mono text-[11px] text-slate-300 space-y-1 border border-slate-850">
              {scraperLogs.length === 0 ? (
                <div className="text-slate-600 text-center py-12">
                  No log messages yet. Click "Run All Enabled Sources" or test a link to see live crawler activity.
                </div>
              ) : (
                scraperLogs.map((log, i) => (
                  <div key={i} className="leading-relaxed">
                    {log}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* 5. DUPLICATES & REVIEW (Pending & Duplicate Jobs Queue)       */}
      {/* ============================================================= */}
      {activeStep === 'review' && (
        <div className="space-y-6">
          {/* Step Helper Banner */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-white flex items-center space-x-2">
                <span>Step 5: Duplicates & Review — Pending & Duplicate Jobs Queue</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  {effectivePendingList.length} in queue ({pendingOnlyCount} pending, {duplicateCount} duplicates)
                </span>
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Approve, reject, or resolve duplicate scraped jobs using direct MongoDB operations. Changes sync immediately with the database.
              </p>
            </div>

            <div className="flex items-center space-x-2 flex-wrap gap-2">
              <button
                type="button"
                disabled={isRefreshingReview}
                onClick={handleRefreshReviewQueue}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 border border-slate-700"
                title="Reload fresh queue from MongoDB"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingReview ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveStep('settings')}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all shadow-md cursor-pointer"
              >
                <span>Continue to Step 6: Settings</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Real Multi-Select Bulk Actions Toolbar */}
          <div className={`bg-slate-900 border rounded-2xl p-4 shadow-lg space-y-3 transition-colors ${
            selectedReviewIds.length > 0 ? 'sticky top-2 z-20 border-indigo-500/60 shadow-2xl' : 'border-slate-800'
          }`}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
              <div className="flex items-center space-x-2 flex-wrap gap-2">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Multi-Select:</span>
                <button
                  type="button"
                  onClick={() => { setSelectedReviewIds(Array.from(new Set(effectivePendingList.map(job => job.id)))); setSelectedReviewJobCache(effectivePendingList); }}
                  disabled={effectivePendingList.length === 0}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-40"
                  title="Select every row loaded on the current server page, regardless of the active review filter"
                >
                  Select Current Page ({effectivePendingList.length})
                </button>
                <button
                  type="button"
                  onClick={() => { setSelectedReviewIds(Array.from(new Set(reviewItems.map(job => job.id)))); setSelectedReviewJobCache(reviewItems); }}
                  disabled={reviewItems.length === 0}
                  className="px-3 py-1.5 bg-cyan-950/50 hover:bg-cyan-900/60 text-cyan-200 border border-cyan-800/50 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-40"
                  title="Select all results matching active filters on the currently loaded page only"
                >
                  Select Filtered (Current Page: {reviewItems.length})
                </button>
                <button
                  type="button"
                  onClick={handleSelectAllFilteredReviewAcrossPages}
                  disabled={isSelectingAllReview || effectivePendingList.length === 0}
                  className="px-3 py-1.5 bg-cyan-950/50 hover:bg-cyan-900/60 text-cyan-200 border border-cyan-800/50 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-40"
                  title="Fetch all pending pages, apply the active filters, and select matching jobs (up to 500 for safe bulk operations)"
                >
                  {isSelectingAllReview ? 'Loading all pages…' : 'Select Filtered (All Pages)'}
                </button>
                <button
                  type="button"
                  onClick={handleSelectAllPending}
                  className="px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>Select All Pending ({pendingOnlyCount})</span>
                </button>
                <button
                  type="button"
                  onClick={handleSelectAllDuplicates}
                  className="px-3 py-1.5 bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 border border-purple-500/30 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Select All Duplicates ({duplicateCount})</span>
                </button>
                {selectedReviewIds.length > 0 && (
                  <button
                    type="button"
                    onClick={handleDeselectAllReview}
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white rounded-lg text-xs transition-all cursor-pointer"
                  >
                    Clear Selection
                  </button>
                )}
              </div>

              <div className="flex items-center space-x-2">
                <span className="text-xs font-semibold text-indigo-300 bg-indigo-950/60 border border-indigo-800/50 px-3 py-1 rounded-full">
                  {selectedReviewIds.length} Selected ({selectedReviewIds.length - selectedDuplicateCount} Pending, {selectedDuplicateCount} Duplicates)
                </span>
              </div>
            </div>

            {/* Explicit-field bulk editor: unchecked fields remain untouched. */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={selectedReviewIds.length === 0 || isProcessingReview}
                onClick={() => {
                  const selected = Array.from(new Map([...selectedReviewJobCache, ...effectivePendingList].filter(job => selectedReviewIds.includes(job.id)).map(job => [job.id, job])).values());
                  if (selected.length > 0) {
                    setEditingJob(null);
                    setEditingSelectedJobs(selected);
                  }
                }}
                className="px-3.5 py-2 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 border border-amber-500/30 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-40"
                title="Bulk edit only the attributes explicitly checked in the editor"
              >
                <Edit3 className="w-3.5 h-3.5 inline mr-1.5" />
                Bulk Edit Selected ({selectedReviewIds.length})
              </button>
              <button
                type="button"
                disabled={selectedReviewIds.length === 0 || isProcessingReview}
                onClick={handleApproveSelected}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center space-x-1.5 shadow-sm"
                title="Publish selected jobs to live listings via MongoDB"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Approve Selected ({selectedReviewIds.length})</span>
              </button>

              <button
                type="button"
                disabled={selectedReviewIds.length === 0 || isProcessingReview}
                onClick={() => setIsConfirmBulkRejectReviewOpen(true)}
                className="px-3.5 py-2 bg-rose-500/15 hover:bg-rose-600 text-rose-200 hover:text-white rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center space-x-1.5 border border-rose-500/40"
                title="Reject selected jobs with reason"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reject Selected ({selectedReviewIds.length})</span>
              </button>

              {canDeleteScrapedJobs === true && (
                <button
                  type="button"
                  disabled={selectedReviewIds.length === 0 || isProcessingReview}
                  onClick={() => setIsConfirmBulkDeleteReviewOpen(true)}
                  className="px-3.5 py-2 bg-rose-700 hover:bg-rose-600 text-white border border-rose-500/50 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center space-x-1.5"
                  title="Delete all selected review jobs permanently"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Bulk Delete Selected ({selectedReviewIds.length})</span>
                </button>
              )}
              <button
                type="button"
                disabled={selectedDuplicateCount === 0 || isProcessingReview}
                onClick={handleDeleteSelectedDuplicates}
                className="px-3.5 py-2 bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 border border-rose-800/50 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center space-x-1.5"
                title="Delete selected duplicate jobs permanently from MongoDB pending collection"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Selected Duplicates ({selectedDuplicateCount})</span>
              </button>

              <button
                type="button"
                disabled={selectedDuplicateCount === 0 || isProcessingReview}
                onClick={() => handleKeepOriginalDeleteDuplicates()}
                className="px-3.5 py-2 bg-indigo-950/40 hover:bg-indigo-900/60 text-indigo-200 border border-indigo-800/50 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center space-x-1.5"
                title="Keep original active listing untouched, and remove selected duplicate from pending collection"
              >
                <Shield className="w-3.5 h-3.5 text-indigo-400" />
                <span>Keep Original + Delete Duplicates</span>
              </button>

              <button
                type="button"
                disabled={selectedDuplicateCount === 0 || isProcessingReview}
                onClick={() => handleOverwriteOriginalWithDuplicates()}
                className="px-3.5 py-2 bg-amber-950/40 hover:bg-amber-900/60 text-amber-200 border border-amber-800/50 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center space-x-1.5"
                title="Overwrite active job with scraped duplicate data, and delete duplicate from queue"
              >
                <Edit3 className="w-3.5 h-3.5 text-amber-400" />
                <span>Overwrite Original</span>
              </button>
            </div>
          </div>

          {/* Queue Filters */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center space-x-2 flex-1 min-w-[240px]">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search jobs by title or company..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="w-full">
              <AdminJobFilterPresets
                storageKey="hybrid-admin-scraper-review-filter-presets-v1"
                filters={{ search: searchQuery, sort: reviewSortOrder, batch: reviewBatchFilter, portal: reviewPortalFilter, category: reviewCategoryFilter, city: reviewCityFilter, province: reviewProvinceFilter, scrapeDate: reviewScrapeDateFilter, completeness: reviewCompletenessFilter, location: reviewLocationFilter, expiry: reviewExpiryFilter, deadline: reviewDeadlineFilter, type: reviewTypeFilter }}
                onApply={(values) => {
                  setSearchQuery(String(values.search ?? ''));
                  setReviewSortOrder(String(values.sort ?? 'latest') as typeof reviewSortOrder);
                  setReviewBatchFilter(String(values.batch ?? ''));
                  setReviewPortalFilter(String(values.portal ?? ''));
                  setReviewCategoryFilter(String(values.category ?? 'all'));
                  setReviewCityFilter(String(values.city ?? ''));
                  setReviewProvinceFilter(String(values.province ?? 'all'));
                  setReviewScrapeDateFilter(String(values.scrapeDate ?? 'all') as typeof reviewScrapeDateFilter);
                  setReviewCompletenessFilter(String(values.completeness ?? 'all') as typeof reviewCompletenessFilter);
                  setReviewLocationFilter(String(values.location ?? 'all') as typeof reviewLocationFilter);
                  setReviewExpiryFilter(String(values.expiry ?? 'all') as typeof reviewExpiryFilter);
                  setReviewDeadlineFilter(String(values.deadline ?? 'all') as typeof reviewDeadlineFilter);
                  setReviewTypeFilter(String(values.type ?? 'all') as typeof reviewTypeFilter);
                  setSelectedReviewIds([]);
                  setSelectedReviewJobCache([]);
                }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-400">
                Sort:
                <select
                  value={reviewSortOrder}
                  onChange={(e) => setReviewSortOrder(e.target.value as typeof reviewSortOrder)}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white outline-none focus:border-indigo-500"
                  aria-label="Sort review jobs by scrape or update date"
                >
                  <option value="latest">Latest scraped first</option>
                  <option value="oldest">Oldest scraped first</option>
                  <option value="updated_latest">Recently updated first</option>
                  <option value="updated_oldest">Oldest updated first</option>
                  <option value="expiry_earliest">Earliest expiry first</option>
                  <option value="expiry_latest">Latest expiry first</option>
                </select>
              </label>
              <input value={reviewBatchFilter} onChange={(e) => setReviewBatchFilter(e.target.value)} placeholder="Scrape batch ID" className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white w-32" />
              <input value={reviewPortalFilter} onChange={(e) => setReviewPortalFilter(e.target.value)} placeholder="Source portal (e.g. FPSC)" className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white w-36" />
              <select value={reviewCategoryFilter} onChange={(e) => setReviewCategoryFilter(e.target.value)} className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"><option value="all">All Job Categories</option><option value="Government Sector">Government</option><option value="Private Corporate">Private</option><option value="Newspaper Classified">Newspaper</option><option value="International Remote">International</option></select>
              <input value={reviewCityFilter} onChange={(e) => setReviewCityFilter(e.target.value)} placeholder="City" className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white w-24" />
              <select value={reviewProvinceFilter} onChange={(e) => setReviewProvinceFilter(e.target.value)} className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"><option value="all">All Provinces</option><option>Punjab</option><option>Sindh</option><option>Khyber Pakhtunkhwa</option><option>Balochistan</option><option>Islamabad Capital Territory</option><option>Azad Kashmir</option><option>Gilgit-Baltistan</option></select>
              <select value={reviewScrapeDateFilter} onChange={(e) => setReviewScrapeDateFilter(e.target.value as typeof reviewScrapeDateFilter)} className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"><option value="all">Any Scrape Time</option><option value="today">Today</option><option value="24h">Last 24 Hours</option><option value="7days">Last 7 Days</option><option value="30days">Last 30 Days</option><option value="older">Older than 30 Days</option></select>
              <select value={reviewCompletenessFilter} onChange={(e) => setReviewCompletenessFilter(e.target.value as typeof reviewCompletenessFilter)} className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"><option value="all">All Job Details</option><option value="complete">Complete Jobs</option><option value="incomplete">Incomplete Jobs</option><option value="missing_location">Missing Location</option><option value="missing_apply">Missing Apply URL</option><option value="missing_source">Missing Scraper Source URL</option></select>
              <select value={reviewLocationFilter} onChange={(e) => setReviewLocationFilter(e.target.value as typeof reviewLocationFilter)} className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"><option value="all">All Location Status</option><option value="confirmed">Location Confirmed</option><option value="unconfirmed">Location Unconfirmed</option></select>
              <select value={reviewExpiryFilter} onChange={(e) => setReviewExpiryFilter(e.target.value as typeof reviewExpiryFilter)} className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"><option value="all">Any Expiry</option><option value="expired">Expired</option><option value="7days">Expires in 7 Days</option><option value="30days">Expires in 30 Days</option><option value="future">Later Expiry</option><option value="none">No Expiry</option></select>
              <select value={reviewDeadlineFilter} onChange={(e) => setReviewDeadlineFilter(e.target.value as typeof reviewDeadlineFilter)} className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"><option value="all">Any Application Deadline</option><option value="expired">Deadline Passed</option><option value="7days">Deadline in 7 Days</option><option value="30days">Deadline in 30 Days</option><option value="future">Later Deadline</option><option value="none">No Deadline</option></select>
              <div className="flex items-center space-x-2 flex-wrap gap-1">
              {(['all', 'pending', 'duplicate', 'conflict'] as const).map(type => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setReviewTypeFilter(type)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    reviewTypeFilter === type
                      ? 'bg-indigo-600 text-white shadow'
                      : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                  }`}
                >
                  {type === 'all'
                    ? `All (${effectivePendingList.length})`
                    : type === 'pending'
                    ? `Pending (${pendingOnlyCount})`
                    : type === 'duplicate'
                    ? `Duplicates (${duplicateCount})`
                    : `⚠️ Conflicts (${locationConflictCount})`}
                </button>
              ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-800/40 bg-cyan-950/20 px-3 py-2 text-xs">
              <span className="font-bold text-cyan-200">
                Filtered review results on this page: {reviewItems.length}
              </span>
              <span className="text-slate-400">
                Duplicates in filtered results: {reviewItems.filter((job) => (job as any).isDuplicate || (job as any).duplicateWarning || job.description?.toLowerCase().includes('duplicate')).length}
              </span>
              <span className="text-slate-500">
                Total pending queue: {(pendingTotal ?? effectivePendingList.length).toLocaleString()}
              </span>
            </div>
          </div>

          {/* PENDING QUEUE PAGINATION CONTROLS */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 bg-slate-900 border border-slate-800 rounded-2xl text-xs text-slate-300 shadow-inner">
            <div className="flex items-center space-x-2 font-bold">
              <Clock className="w-4 h-4 text-amber-400" />
              <span>Pending Jobs:</span>
              <span className="text-amber-400 font-mono text-sm font-bold">{(pendingTotal ?? pendingJobs.length).toLocaleString()}</span>
            </div>

            <div className="flex items-center space-x-2">
              <span className="text-slate-400 font-medium">Rows:</span>
              <div className="flex items-center space-x-1 bg-slate-950 border border-slate-800 p-0.5 rounded-xl">
                {[50, 100, 200].map(size => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => {
                      setSelectedReviewIds([]);
                      setSelectedReviewJobCache([]);
                      if (onPendingPageChange) onPendingPageChange(1, size);
                    }}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      (pendingLimit ?? 100) === size
                        ? 'bg-amber-500 text-slate-950 shadow-sm'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    [{size}]
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center space-x-3">
              <span className="text-slate-400 font-medium">
                Page <strong className="text-white font-mono">{pendingPage ?? 1}</strong> of <strong className="text-white font-mono">{pendingTotalPages ?? 1}</strong>
              </span>
              <div className="flex items-center space-x-1.5">
                <button
                  type="button"
                  disabled={(pendingPage ?? 1) <= 1}
                  onClick={() => {
                    setSelectedReviewIds([]);
                    setSelectedReviewJobCache([]);
                    if (onPendingPageChange) onPendingPageChange((pendingPage ?? 1) - 1, pendingLimit);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 font-bold text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  [Previous]
                </button>
                <button
                  type="button"
                  disabled={(pendingPage ?? 1) >= (pendingTotalPages ?? 1)}
                  onClick={() => {
                    setSelectedReviewIds([]);
                    setSelectedReviewJobCache([]);
                    if (onPendingPageChange) onPendingPageChange((pendingPage ?? 1) + 1, pendingLimit);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 font-bold text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  [Next]
                </button>
              </div>
            </div>
          </div>

          {/* Review Items List */}
          <div className="space-y-3">
            {reviewItems.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-3 shadow-lg">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                <h4 className="text-sm font-bold text-white">No items in review</h4>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  The review queue is clear! All scraped jobs have either been approved to live listings or screened out.
                </p>
              </div>
            ) : (
              reviewItems.map(job => {
                const isDup = (job as any).isDuplicate || (job as any).duplicateWarning || job.description?.toLowerCase().includes('duplicate');
                const isSelected = selectedReviewIds.includes(job.id);

                return (
                  <div
                    key={job.id}
                    className={`bg-slate-900 border rounded-2xl p-5 transition-all shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                      isDup ? 'border-purple-800/60 bg-purple-950/10' : 'border-slate-800'
                    }`}
                  >
                    <div className="flex items-start space-x-3.5">
                      <input
                        type="checkbox"
                        aria-label={`Select job ${job.title}`}
                        checked={isSelected}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedReviewIds(prev => (prev.includes(job.id) ? prev : [...prev, job.id]));
                            setSelectedReviewJobCache(prev => (prev.some(item => item.id === job.id) ? prev : [...prev, job]));
                          } else {
                            setSelectedReviewIds(prev => prev.filter(id => id !== job.id));
                            setSelectedReviewJobCache(prev => prev.filter(item => item.id !== job.id));
                          }
                        }}
                        className="mt-1 rounded bg-slate-800 border-slate-700 text-indigo-600 cursor-pointer"
                      />

                      <div className="space-y-1">
                        <div className="flex items-center space-x-2 flex-wrap">
                          <h4 className="text-sm font-black text-white">{job.title}</h4>
                          {isDup ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center space-x-1">
                              <AlertTriangle className="w-3 h-3" />
                              <span>Duplicate Alert</span>
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/30">
                              Pending Review
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-slate-400">
                          {job.company} • {job.region} • Source: <span className="text-indigo-400 font-semibold">{(job as any).sourcePortal || job.scraperSourceName || job.scrapedSourceDomain || 'External'}</span>
                        </p>

                        {isDup && (
                          <p className="text-[11px] text-purple-300/80 pt-0.5">
                            Notice: A job with a very similar title and employer already exists in active listings.
                          </p>
                        )}

                        {/* INFORMATIONAL READ-ONLY SCAPED JOB AUTO-DETECTION BADGE */}
                        <JobSuggestionBadge job={job} />
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setInspectingJob(job)}
                        className="px-3 py-1.5 bg-indigo-950/60 hover:bg-indigo-900/80 text-indigo-300 border border-indigo-700/50 rounded-xl text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer"
                        title="View Full Job Details"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Details</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSelectedJobs([]);
                          setEditingJob(job);
                        }}
                        className="px-3 py-1.5 bg-amber-950/50 hover:bg-amber-900/70 text-amber-200 border border-amber-700/50 rounded-xl text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer"
                        title="Edit this job directly"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>

                      {isDup ? (
                        <>
                          <button
                            type="button"
                            disabled={isProcessingReview}
                            onClick={() => handleKeepOriginalDeleteDuplicates(job.id)}
                            className="px-3 py-1.5 bg-indigo-950/60 hover:bg-indigo-900/80 text-indigo-200 border border-indigo-700/50 rounded-xl text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer disabled:opacity-50"
                            title="Keep original active job and delete duplicate"
                          >
                            <Shield className="w-3 h-3 text-indigo-400" />
                            <span>Keep Original</span>
                          </button>

                          <button
                            type="button"
                            disabled={isProcessingReview}
                            onClick={() => handleOverwriteOriginalWithDuplicates(job.id)}
                            className="px-3 py-1.5 bg-amber-950/60 hover:bg-amber-900/80 text-amber-200 border border-amber-700/50 rounded-xl text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer disabled:opacity-50"
                            title="Overwrite original active job with this duplicate's data"
                          >
                            <Edit3 className="w-3 h-3 text-amber-400" />
                            <span>Overwrite Original</span>
                          </button>

                          {canDeleteScrapedJobs === true && (
                            <button
                              type="button"
                              disabled={isProcessingReview || deletingReviewJobId === job.id}
                              onClick={() => setConfirmDeleteReviewJob(job)}
                              className="px-2.5 py-1.5 bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 border border-rose-800/40 rounded-xl text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                              title="Delete this duplicate job"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>{deletingReviewJobId === job.id ? 'Deleting...' : 'Delete'}</span>
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isProcessingReview || deletingReviewJobId === job.id}
                            onClick={async () => {
                              setIsProcessingReview(true);
                              try {
                                let res: any;
                                if (onApproveJob) {
                                  res = await onApproveJob(job.id, job);
                                } else {
                                  res = await api.jobs.approvePending(job.id);
                                }
                                if (res && (res.success || res.status === 'success')) {
                                  setStatusMessage({ text: `Approved "${job.title}" to live listings!`, type: 'success' });
                                  await fetchPendingQueue();
                                  if (onReloadJobs) await onReloadJobs();
                                } else {
                                  setStatusMessage({ text: `Approval notice: ${res?.message || 'Could not approve job to live listings.'}`, type: 'error' });
                                }
                              } catch (err: any) {
                                setStatusMessage({ text: `Approve error: ${err.message}`, type: 'error' });
                              } finally {
                                setIsProcessingReview(false);
                              }
                            }}
                            className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve to Live</span>
                          </button>

                          {canDeleteScrapedJobs === true && (
                            <button
                              type="button"
                              disabled={isProcessingReview || deletingReviewJobId === job.id}
                              onClick={() => setConfirmDeleteReviewJob(job)}
                              className="px-3 py-1.5 bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 border border-rose-800/40 rounded-xl text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                              title="Delete this scraped job"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{deletingReviewJobId === job.id ? 'Deleting...' : 'Delete'}</span>
                            </button>
                          )}
                        </>
                      )}

                      <button
                        type="button"
                        disabled={isProcessingReview || deletingReviewJobId === job.id}
                        onClick={async () => {
                          setIsProcessingReview(true);
                          try {
                            const res = await api.jobs.bulkReject([job.id], 'Rejected from Duplicates & Review');
                            if (res?.success) {
                              setStatusMessage({ text: `Rejected "${job.title}".`, type: 'info' });
                              await fetchPendingQueue();
                              if (onReloadJobs) await onReloadJobs();
                            } else {
                              setStatusMessage({ text: `Reject error: ${res?.message || 'Could not reject job.'}`, type: 'error' });
                            }
                          } catch (err: any) {
                            setStatusMessage({ text: `Reject error: ${err.message}`, type: 'error' });
                          } finally {
                            setIsProcessingReview(false);
                          }
                        }}
                        className="px-3 py-1.5 bg-slate-800 hover:bg-rose-900/50 text-slate-300 hover:text-rose-300 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* 4. HISTORY (Real backend scraper runs only)                   */}
      {/* ============================================================= */}
      {activeStep === 'history' && (
        <div className="space-y-6">
          {/* Step Helper Banner */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-white flex items-center space-x-2">
                <span>Step 4: History — Real Backend Scraper Runs</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300">
                  {liveRuns.length} recorded
                </span>
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                View previous scraper runs saved in MongoDB. Inspect how many jobs were found, approved, or if any errors occurred.
              </p>
            </div>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={handleExportRunsCSV}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Export CSV</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveStep('review')}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all shadow-md cursor-pointer"
              >
                <span>Continue to Step 5: Duplicates & Review</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* History Filters */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center space-x-2 flex-1 min-w-[240px]">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search runs by ID or message..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center space-x-2">
              {(['all', 'today', '7days', '30days'] as const).map(d => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDateFilter(d)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    dateFilter === d
                      ? 'bg-indigo-600 text-white shadow'
                      : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                  }`}
                >
                  {d === 'all' ? 'All Time' : d === 'today' ? 'Today' : d === '7days' ? 'Past 7 Days' : 'Past 30 Days'}
                </button>
              ))}
              <select
                value={historySourceFilter}
                onChange={(e) => setHistorySourceFilter(e.target.value)}
                aria-label="Filter scraper history by source"
                className="px-3 py-1.5 bg-slate-950 text-slate-200 border border-slate-800 rounded-xl text-xs font-bold"
              >
                <option value="all">All Sources ({availableHistorySources.length})</option>
                {availableHistorySources.map(source => (
                  <option key={source.id} value={source.id}>{source.name}</option>
                ))}
              </select>
              <select
                value={historyStatusFilter}
                onChange={(e) => setHistoryStatusFilter(e.target.value as any)}
                aria-label="Filter scraper history by status"
                className="px-3 py-1.5 bg-slate-950 text-slate-200 border border-slate-800 rounded-xl text-xs font-bold"
              >
                <option value="all">All Statuses</option>
                <option value="Completed">Completed</option>
                <option value="Partial">Partial</option>
                <option value="Failed">Failed</option>
                <option value="Stopped">Stopped</option>
              </select>
              <select
                value={historyBatchFilter}
                onChange={(e) => setHistoryBatchFilter(e.target.value)}
                aria-label="Filter scraper history by batch"
                className="px-3 py-1.5 bg-slate-950 text-slate-200 border border-slate-800 rounded-xl text-xs font-bold"
              >
                <option value="all">All Batches ({availableHistoryBatchIds.length})</option>
                {availableHistoryBatchIds.map(batchId => (
                  <option key={batchId} value={batchId}>{batchId}</option>
                ))}
              </select>
            </div>
          </div>

          {/* History Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            {filteredRuns.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <Clock className="w-10 h-10 text-slate-600 mx-auto" />
                <h4 className="text-sm font-bold text-slate-300">No data yet</h4>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Historical runs will appear here as the scraper executes in the background or manually.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/80 text-slate-400 font-bold border-b border-slate-800">
                    <tr>
                      <th className="p-4">Run ID</th>
                      <th className="p-4">Batch ID</th>
                      <th className="p-4">Started At</th>
                      <th className="p-4 text-center">Found</th>
                      <th className="p-4 text-center">Approved</th>
                      <th className="p-4 text-center">Duplicates</th>
                      <th className="p-4 text-center">Status</th>
                      <th className="p-4 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-300">
                    {filteredRuns.map(run => (
                      <tr key={run.runId || run.id} className="hover:bg-slate-800/40 transition-all">
                        <td className="p-4 font-mono font-bold text-white">
                          <div>{run.runId || run.id}</div>
                          {run.recordType === 'batch_summary' && (
                            <span className="mt-1 inline-block rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-bold text-indigo-300">BATCH SUMMARY</span>
                          )}
                        </td>
                        <td className="p-4 font-mono text-[10px] text-indigo-300">
                          {run.batchId || 'Legacy / Not recorded'}
                        </td>
                        <td className="p-4 text-slate-400">
                          {run.startedAt ? new Date(run.startedAt).toLocaleString() : run.timestamp || 'Recent'}
                        </td>
                        <td className="p-4 text-center font-bold text-indigo-400">
                          {run.totalFound || 0}
                        </td>
                        <td className="p-4 text-center font-bold text-emerald-400">
                          {run.newPublished ?? run.approvedCount ?? run.jobsAccepted ?? 0}
                        </td>
                        <td className="p-4 text-center text-purple-400">
                          {run.duplicatesFlagged ?? run.totalDuplicates ?? 0}
                        </td>
                        <td className="p-4 text-center">
                          {(() => {
                            const runStatus = deriveRunStatus(run);
                            return (
                              <span
                                className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                                  runStatus === 'Completed'
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                    : runStatus === 'Partial'
                                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                    : runStatus === 'Stopped'
                                    ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                                    : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                }`}
                              >
                                {runStatus}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="p-4 text-right">
                          <button
                            type="button"
                            onClick={() => setInspectingRun(run)}
                            className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold cursor-pointer"
                          >
                            View Log
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
            <span>Loaded {liveRuns.length} of {runHistoryTotal} recorded runs</span>
            {runHistoryHasMore && (
              <button
                type="button"
                onClick={handleLoadMoreRuns}
                disabled={isLoadingMoreRuns}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 rounded-xl font-bold"
              >
                {isLoadingMoreRuns ? 'Loading…' : 'Load More History'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* STEP 6: SETTINGS (Scheduler & Scraper Settings)               */}
      {/* ============================================================= */}
      {activeStep === 'settings' && (
        <div className="space-y-6">
          {/* Step Helper Banner */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-white flex items-center space-x-2">
                <span>Step 6: Scheduler & Scraper Settings</span>
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Configure background scheduler frequency, target keywords, and automated approval rules.
              </p>
            </div>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={() => setActiveStep('overview')}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                Back to Step 1: Overview
              </button>
              <button
                type="button"
                onClick={handleSaveSettings}
                disabled={isSavingSettings}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer flex items-center space-x-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Check className="w-4 h-4" />
                <span>{isSavingSettings ? 'Saving & Verifying...' : 'Save Settings to Database'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Automatic Scheduler Card */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-lg">
              <h4 className="text-sm font-bold text-white flex items-center space-x-2">
                <Clock className="w-4 h-4 text-indigo-400" />
                <span>Automatic Background Scheduler</span>
              </h4>
              <p className="text-xs text-slate-400">
                The scheduler runs automatically in the background on the server to harvest new vacancies.
              </p>

              <div className="space-y-4 pt-2">
                <div className="flex items-center justify-between p-3 bg-slate-950 rounded-xl border border-slate-800">
                  <div>
                    <span className="text-xs font-bold text-white block">Scheduler Status</span>
                    <span className="text-[11px] text-slate-400">Enable automatic periodic scans</span>
                  </div>
                  <input
                    type="checkbox"
                    aria-label="Scheduler Status"
                    checked={globalSchedulerEnabled}
                    onChange={async (e) => {
                      const checked = e.target.checked;
                      const previous = globalSchedulerEnabled;
                      setGlobalSchedulerEnabled(checked);
                      try {
                        const result = await api.scraper.setSchedulerState(checked);
                        if (!result?.success) {
                          throw new Error(result?.message || 'Scheduler state change was rejected.');
                        }
                        const schedulerStarted = !checked || result.isRunning === true;
                        setStatusMessage({
                          text: result.message || (!schedulerStarted
                            ? 'Scheduler settings were saved, but the background scheduler did not start.'
                            : result.isPersistedToMongo
                              ? (checked ? 'Automatic background scheduler enabled and saved.' : 'Automatic background scheduler paused and saved.')
                              : 'Scheduler state changed in memory only; MongoDB persistence is not confirmed.'),
                          type: result.isPersistedToMongo && schedulerStarted ? 'success' : 'info'
                        });
                      } catch (err: any) {
                        setGlobalSchedulerEnabled(previous);
                        setStatusMessage({ text: `Scheduler state was not changed: ${err?.message || 'Request failed'}`, type: 'error' });
                      }
                    }}
                    className="rounded bg-slate-800 border-slate-700 text-indigo-600 cursor-pointer"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-300 block mb-1.5">
                    How Often to Run (Frequency)
                  </label>
                  <select
                    value={globalInterval}
                    onChange={(e) => setGlobalInterval(e.target.value)}
                    aria-label="How Often to Run"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none"
                  >
                    <option value="15m">Every 15 minutes</option>
                    <option value="30m">Every 30 minutes</option>
                    <option value="1h">Every 1 hour</option>
                    <option value="6h">Every 6 hours</option>
                    <option value="12h">Every 12 hours</option>
                    <option value="24h">Every 24 hours (Daily)</option>
                    <option value="7d">Every 7 days (Weekly)</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-300 block mb-1.5">
                    Scheduled Execution Scope
                  </label>
                  <select
                    value={scheduledScope}
                    onChange={(e) => setScheduledScope(e.target.value as any)}
                    aria-label="Scheduled Execution Scope"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none"
                  >
                    <option value="all">All Enabled Sources (Default)</option>
                    <option value="selected">Selected Sources ({scheduledSelectedSourceIds.length} sources)</option>
                    <option value="group">Existing Source Group ({sourceGroups.length} available)</option>
                    <option value="working">Working Sources Only ({sourcesList.filter(s => classificationsMap.get(s.id)?.overallStatus === 'Working').length} Healthy)</option>
                    <option value="failed">Failed Sources Retry ({sourcesList.filter(s => ['404', '403', 'Timeout', 'Invalid PDF', 'HTML', 'Fetch Error', 'error', 'warning'].includes(s.healthStatus || '') || (s.lastErrorMessage && s.lastErrorMessage.length > 0 && s.lastErrorMessage !== '0 vacancies extracted from target source')).length} Failed)</option>
                    <option value="single">Single Target Source</option>
                  </select>
                </div>

                {scheduledScope === 'group' && (
                  <div>
                    <label className="text-xs font-bold text-slate-300 block mb-1.5">
                      Select Target Source Group
                    </label>
                    <select
                      value={scheduledGroupId}
                      onChange={(e) => setScheduledGroupId(e.target.value)}
                      aria-label="Select Target Source Group for Schedule"
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none"
                    >
                      <option value="">-- Choose a group --</option>
                      {sourceGroups.map(g => (
                        <option key={g.id} value={g.id}>
                          📁 {g.name} ({g.sourceIds?.length || 0} sources)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {scheduledScope === 'single' && (
                  <div>
                    <label className="text-xs font-bold text-slate-300 block mb-1.5">
                      Select Single Target Source
                    </label>
                    <select
                      value={scheduledSingleSourceId}
                      onChange={(e) => setScheduledSingleSourceId(e.target.value)}
                      aria-label="Select Single Target Source for Schedule"
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none"
                    >
                      <option value="">-- Choose a source --</option>
                      {sourcesList.map(s => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.category || 'General'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {scheduledScope === 'selected' && (
                  <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-400 space-y-2">
                    <div className="flex items-center justify-between">
                      <span>Scheduled Sources:</span>
                      <span className="font-bold text-indigo-300">
                        {scheduledSelectedSourceIds.length} Selected
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setScheduledSelectedSourceIds([...selectedSourceIds]);
                        setStatusMessage({ text: `Synced ${selectedSourceIds.length} currently selected sources for scheduled runs.`, type: 'info' });
                      }}
                      className="w-full py-1.5 px-3 bg-slate-800 hover:bg-slate-700 text-indigo-300 rounded-lg text-[11px] font-bold transition-all cursor-pointer"
                    >
                      Sync with Current Selection ({selectedSourceIds.length})
                    </button>
                  </div>
                )}

                <div>
                  <label className="text-xs font-bold text-slate-300 block mb-1.5">
                    Scheduled Scan Mode
                  </label>
                  <select
                    value={scheduledScanMode}
                    onChange={(e) => setScheduledScanMode(e.target.value as any)}
                    aria-label="Scheduled Scan Mode"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none"
                  >
                    <option value="since_last">Quick Scan (Recent only / Since Last)</option>
                    <option value="complete">Full Scan (All Pages)</option>
                    <option value="page_range">Page Range (Start - End)</option>
                  </select>
                </div>

                {scheduledScanMode === 'page_range' && (
                  <div className="grid grid-cols-2 gap-3 p-3 bg-slate-950 rounded-xl border border-slate-800 text-xs">
                    <div>
                      <label className="text-[10px] text-slate-400 block mb-1 font-bold">Start Page</label>
                      <input
                        type="number"
                        min={1}
                        value={scheduledStartPage}
                        onChange={(e) => {
                          const val = Math.max(1, parseInt(e.target.value, 10) || 1);
                          setScheduledStartPage(val);
                          if (scheduledEndPage < val) setScheduledEndPage(val);
                        }}
                        aria-label="Scheduled Start Page"
                        className="w-full px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400 block mb-1 font-bold">End Page</label>
                      <input
                        type="number"
                        min={scheduledStartPage}
                        value={scheduledEndPage}
                        onChange={(e) => setScheduledEndPage(Math.max(scheduledStartPage, parseInt(e.target.value, 10) || scheduledStartPage))}
                        aria-label="Scheduled End Page"
                        className="w-full px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="text-xs font-bold text-slate-300 block mb-1.5">
                    Scheduled Duplicate Mode
                  </label>
                  <select
                    value={scheduledDuplicateMode}
                    onChange={(e) => setScheduledDuplicateMode(e.target.value as any)}
                    aria-label="Scheduled Duplicate Mode"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none"
                  >
                    <option value="with">With Duplicates (Default)</option>
                    <option value="without">Without Duplicates (Filter out existing)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Scraping Rules & Preferences */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-lg">
              <h4 className="text-sm font-bold text-white flex items-center space-x-2">
                <Sliders className="w-4 h-4 text-purple-400" />
                <span>Scraping Preferences</span>
              </h4>
              <p className="text-xs text-slate-400">
                Control crawl depth, keywords, and automatic approval thresholds.
              </p>

              <div className="space-y-4 pt-2">
                <div>
                  <label className="text-xs font-bold text-slate-300 block mb-1.5">
                    Scan Depth per Website
                  </label>
                  <select
                    value={globalDepth}
                    onChange={(e) => setGlobalDepth(e.target.value)}
                    aria-label="Scan Depth per Website"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none"
                  >
                    <option value="Light (10 Jobs)">Light (10 Jobs per portal)</option>
                    <option value="Standard (25 Jobs)">Standard (25 Jobs per portal)</option>
                    <option value="Deep Crawl (50+ Jobs)">Deep Crawl (50+ Jobs per portal)</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-300 block mb-1.5">
                    Target Job Keywords (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={globalKeywords}
                    onChange={(e) => setGlobalKeywords(e.target.value)}
                    placeholder="e.g. engineer, officer, manager, teacher, lecturer"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-between p-3 bg-slate-950 rounded-xl border border-slate-800">
                  <div>
                    <span className="text-xs font-bold text-white block">Auto-Approval</span>
                    <span className="text-[11px] text-slate-400">Automatically publish high-confidence jobs</span>
                  </div>
                  <input
                    type="checkbox"
                    aria-label="Auto-Approval"
                    checked={globalAutoApprove}
                    onChange={(e) => setGlobalAutoApprove(e.target.checked)}
                    className="rounded bg-slate-800 border-slate-700 text-indigo-600 cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* MODAL: ADD NEW SOURCE (Simple English Inputs)                  */}
      {/* ============================================================= */}
      {isAddSourceOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-bold text-white">Add New Job Source</h3>
              <button
                type="button"
                onClick={() => setIsAddSourceOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddNewSource} className="space-y-3.5 text-xs">
              <div>
                <label className="font-bold text-slate-300 block mb-1">Source Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Punjab Public Service Commission"
                  value={newSourceName}
                  onChange={(e) => setNewSourceName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="font-bold text-slate-300 block mb-1">Website URL or PDF Endpoint *</label>
                <input
                  type="url"
                  required
                  placeholder="https://ppsc.gop.pk/jobs"
                  value={newSourceUrl}
                  onChange={(e) => setNewSourceUrl(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-300 block mb-1">Category</label>
                  <select
                    value={newSourceCategory}
                    onChange={(e) => setNewSourceCategory(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none"
                  >
                    <option value="Government Sector">Government Sector</option>
                    <option value="Testing Agency">Testing Agency</option>
                    <option value="Corporate">Corporate Portals</option>
                    <option value="International / Gulf">International / Gulf</option>
                    <option value="Newspaper Feed">Newspaper Feeds</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-300 block mb-1">Region</label>
                  <select
                    value={newSourceRegion}
                    onChange={(e) => setNewSourceRegion(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none"
                  >
                    <option value="Pakistan">Pakistan (All)</option>
                    <option value="Punjab">Punjab</option>
                    <option value="Sindh">Sindh</option>
                    <option value="KPK">KPK</option>
                    <option value="Balochistan">Balochistan</option>
                    <option value="Federal / Islamabad">Federal</option>
                    <option value="Gulf / Middle East">Gulf</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-300 block mb-1">Run Frequency</label>
                  <select
                    value={newSourceInterval}
                    onChange={(e) => setNewSourceInterval(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none"
                  >
                    <option value="15m">Every 15m</option>
                    <option value="1h">Every 1 hour</option>
                    <option value="6h">Every 6 hours</option>
                    <option value="24h">Every 24 hours</option>
                    <option value="7d">Every 7 days</option>
                  </select>
                </div>

                <div className="flex items-center space-x-2 pt-5">
                  <input
                    type="checkbox"
                    id="newSourceAutoApprove"
                    checked={newSourceAutoApprove}
                    onChange={(e) => setNewSourceAutoApprove(e.target.checked)}
                    className="rounded bg-slate-800 border-slate-700 text-indigo-600 cursor-pointer"
                  />
                  <label htmlFor="newSourceAutoApprove" className="font-bold text-slate-300 cursor-pointer">
                    Auto-Approve Jobs
                  </label>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-300 block mb-1">Keywords Filter (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Officer, Engineer, Clerk, Specialist"
                  value={newSourceKeywords}
                  onChange={(e) => setNewSourceKeywords(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none"
                />
              </div>

              <div className="pt-3 flex items-center justify-end space-x-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAddSourceOpen(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold"
                >
                  Add Source
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* MODAL: SOURCE GROUPS MANAGEMENT                               */}
      {/* ============================================================= */}
      {isGroupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-2xl w-full p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center space-x-2">
                <Folder className="w-5 h-5 text-amber-400" />
                <h3 className="text-base font-bold text-white">Source Groups Manager</h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300">
                  {sourceGroups.length} Groups
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsGroupModalOpen(false);
                  setEditingGroup(null);
                  setGroupNameInput('');
                  setGroupDescInput('');
                }}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Create / Edit Group Inline Form */}
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 space-y-3">
              <h4 className="text-xs font-bold text-slate-200">
                {groupModalMode === 'edit' ? `Rename Group: ${editingGroup?.name}` : 'Create New Group'}
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  placeholder="Group Name (e.g. Government Portals, Punjab Exams)..."
                  value={groupNameInput}
                  onChange={(e) => setGroupNameInput(e.target.value)}
                  className="px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
                <input
                  type="text"
                  placeholder="Description (optional)..."
                  value={groupDescInput}
                  onChange={(e) => setGroupDescInput(e.target.value)}
                  className="px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex justify-end space-x-2 pt-1">
                {groupModalMode === 'edit' && (
                  <button
                    type="button"
                    onClick={() => {
                      setGroupModalMode('create');
                      setEditingGroup(null);
                      setGroupNameInput('');
                      setGroupDescInput('');
                    }}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    Cancel Edit
                  </button>
                )}
                <button
                  type="button"
                  disabled={!groupNameInput.trim()}
                  onClick={handleSaveGroup}
                  className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                >
                  {groupModalMode === 'edit' ? 'Save Changes' : '+ Create Group'}
                </button>
              </div>
            </div>

            {/* List of Existing Groups */}
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
                Configured Groups
              </span>
              {sourceGroups.length === 0 ? (
                <div className="p-6 text-center border border-dashed border-slate-800 rounded-xl text-xs text-slate-500">
                  No source groups configured yet. Create one above to organize your portals!
                </div>
              ) : (
                sourceGroups.map(group => {
                  const memberSources = sourcesList.filter(s => group.sourceIds?.includes(s.id));

                  return (
                    <div
                      key={group.id}
                      className="p-3.5 bg-slate-950 border border-slate-800 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center space-x-2">
                          <span className="text-sm font-bold text-white">{group.name}</span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-800 text-slate-300">
                            {group.sourceIds?.length || 0} sources
                          </span>
                        </div>
                        {group.description && (
                          <p className="text-xs text-slate-400">{group.description}</p>
                        )}
                        {memberSources.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-1">
                            {memberSources.map(s => (
                              <span
                                key={s.id}
                                className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] bg-indigo-950/50 text-indigo-300 border border-indigo-800/40"
                              >
                                <span>{s.name}</span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSourcesFromGroup(group.id, [s.id])}
                                  className="text-slate-400 hover:text-rose-300 ml-1 cursor-pointer"
                                  title={`Remove ${s.name} from ${group.name}`}
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center space-x-2 flex-shrink-0">
                        <button
                          type="button"
                          disabled={isScrapingActive || group.sourceIds.length === 0}
                          onClick={() => {
                            setIsGroupModalOpen(false);
                            handleRunGroup(group.id);
                            setActiveStep('run');
                          }}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center space-x-1 cursor-pointer disabled:opacity-50"
                          title="Run all sources in this group"
                        >
                          <Play className="w-3 h-3" />
                          <span>Run</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setGroupModalMode('edit');
                            setEditingGroup(group);
                            setGroupNameInput(group.name);
                            setGroupDescInput(group.description || '');
                          }}
                          className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs cursor-pointer"
                          title="Rename / Edit"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteGroup(group.id)}
                          className="p-1.5 bg-slate-800 hover:bg-rose-900/50 text-slate-400 hover:text-rose-300 rounded-lg text-xs cursor-pointer"
                          title="Delete group"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="pt-2 flex justify-end border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setIsGroupModalOpen(false);
                  setEditingGroup(null);
                  setGroupNameInput('');
                  setGroupDescInput('');
                }}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* MODAL: INSPECT RUN DETAILS                                    */}
      {/* ============================================================= */}
      {inspectingRun && (() => {
        const runStatus = deriveRunStatus(inspectingRun);
        const durationStr = inspectingRun.executionTimeMs !== undefined
          ? inspectingRun.executionTimeMs >= 1000
            ? `${(inspectingRun.executionTimeMs / 1000).toFixed(1)}s`
            : `${inspectingRun.executionTimeMs}ms`
          : null;
        const totalSourcesCount = inspectingRun.targetsScraped ?? inspectingRun.sourcesStats?.length ?? 0;
        const publishedCount = inspectingRun.newPublished ?? inspectingRun.approvedCount ?? inspectingRun.jobsAccepted ?? 0;
        const pendingCount = inspectingRun.newPending ?? inspectingRun.pendingCount ?? 0;
        const dupCount = inspectingRun.duplicatesFlagged ?? inspectingRun.totalDuplicates ?? 0;
        const failedSourcesCount = inspectingRun.failedSources ?? inspectingRun.totalFailedSources ?? 0;
        const statsList = inspectingRun.sourcesStats || [];

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden my-auto">
              {/* Header */}
              <div className="p-5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-950/40 shrink-0">
                <div className="space-y-1">
                  <div className="flex items-center space-x-2 flex-wrap gap-1.5">
                    <Clock className="w-5 h-5 text-indigo-400" />
                    <h3 className="text-base font-bold text-white">
                      Scraper Run Details
                    </h3>
                    <span className="font-mono text-xs px-2.5 py-0.5 rounded-md bg-indigo-950/80 text-indigo-300 border border-indigo-800/60 font-bold">
                      {inspectingRun.runId || inspectingRun.id}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        runStatus === 'Completed'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : runStatus === 'Partial'
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          : runStatus === 'Stopped'
                          ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                      }`}
                    >
                      {runStatus}
                    </span>
                    {inspectingRun.mode && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-800 text-slate-300 capitalize border border-slate-700">
                        {inspectingRun.mode.replace(/_/g, ' ')}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center space-x-3 text-xs text-slate-400 flex-wrap gap-y-1 pt-0.5">
                    <span>Started: <strong className="text-slate-300">{inspectingRun.startedAt ? new Date(inspectingRun.startedAt).toLocaleString() : inspectingRun.timestamp ? new Date(inspectingRun.timestamp).toLocaleString() : 'N/A'}</strong></span>
                    {inspectingRun.completedAt && (
                      <span>• Completed: <strong className="text-slate-300">{new Date(inspectingRun.completedAt).toLocaleString()}</strong></span>
                    )}
                    {durationStr && (
                      <span>• Duration: <strong className="text-indigo-300">{durationStr}</strong></span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setInspectingRun(null)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-all cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="p-5 overflow-y-auto space-y-5 flex-1 min-h-0 text-xs">
                {/* 6 High-Level Metric Counter Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 text-center">
                    <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Total Found</span>
                    <span className="text-lg font-black text-indigo-300 mt-0.5 block">{inspectingRun.totalFound || 0}</span>
                  </div>
                  <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 text-center">
                    <span className="text-[10px] text-emerald-400 font-bold uppercase tracking-wider block">New Published</span>
                    <span className="text-lg font-black text-emerald-400 mt-0.5 block">{publishedCount}</span>
                  </div>
                  <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 text-center">
                    <span className="text-[10px] text-amber-400 font-bold uppercase tracking-wider block">New Pending</span>
                    <span className="text-lg font-black text-amber-300 mt-0.5 block">{pendingCount}</span>
                  </div>
                  <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 text-center">
                    <span className="text-[10px] text-purple-400 font-bold uppercase tracking-wider block">Duplicates</span>
                    <span className="text-lg font-black text-purple-300 mt-0.5 block">{dupCount}</span>
                  </div>
                  <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 text-center">
                    <span className="text-[10px] text-rose-400 font-bold uppercase tracking-wider block">Failed Sources</span>
                    <span className="text-lg font-black text-rose-400 mt-0.5 block">{failedSourcesCount}</span>
                  </div>
                  <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 text-center">
                    <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Total Sources</span>
                    <span className="text-lg font-black text-slate-200 mt-0.5 block">{totalSourcesCount}</span>
                  </div>
                </div>

                {/* Per-Source Results Section */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <h4 className="text-xs font-bold text-white flex items-center space-x-2 uppercase tracking-wider">
                      <Globe className="w-4 h-4 text-indigo-400" />
                      <span>Per-Source Results Breakdown ({statsList.length})</span>
                    </h4>
                  </div>

                  {statsList.length === 0 ? (
                    <div className="p-8 text-center bg-slate-950/60 rounded-xl border border-slate-800 text-slate-400 space-y-1">
                      <Globe className="w-7 h-7 text-slate-600 mx-auto mb-1" />
                      <div className="font-semibold text-slate-300">No per-source details available for this run.</div>
                      <p className="text-[11px] text-slate-500">
                        This execution record contains summary metrics only.
                      </p>
                    </div>
                  ) : (
                    <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-950/70">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-950 text-slate-400 font-bold border-b border-slate-800">
                            <tr>
                              <th className="p-3">Source Portal</th>
                              <th className="p-3 text-center">Status</th>
                              <th className="p-3 text-center">Found</th>
                              <th className="p-3 text-center">New</th>
                              <th className="p-3 text-center">Dup</th>
                              <th className="p-3 text-center">Pages</th>
                              <th className="p-3">Execution Time</th>
                              <th className="p-3">Diagnostics / Error</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60 text-slate-300">
                            {statsList.map((st, sIdx) => {
                              const isFailed = Boolean(st.failed);
                              const outcomeLabel = st.failureCategory || (isFailed ? 'Failed' : 'Success');
                              const isWarningOutcome = Boolean(
                                st.failureCategory &&
                                !['Success', 'No Jobs Found', 'Duplicate Skipped'].includes(st.failureCategory)
                              );

                              return (
                                <tr key={st.sourceId || sIdx} className="hover:bg-slate-800/30 transition-all">
                                  {/* Source Name & URL */}
                                  <td className="p-3 min-w-[180px]">
                                    <div className="font-bold text-white">{st.sourceName || st.sourceId}</div>
                                    {st.sourceUrl && (
                                      <a
                                        href={st.sourceUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[10px] text-indigo-400 hover:text-indigo-300 truncate max-w-[200px] block inline-flex items-center space-x-1 mt-0.5"
                                      >
                                        <span className="truncate">{st.sourceUrl}</span>
                                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                      </a>
                                    )}
                                  </td>

                                  {/* Status */}
                                  <td className="p-3 text-center">
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                        isFailed
                                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                          : isWarningOutcome || outcomeLabel === 'No Jobs Found' || outcomeLabel === 'Duplicate Skipped'
                                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                            : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                      }`}
                                    >
                                      {outcomeLabel}
                                    </span>
                                  </td>

                                  {/* Found */}
                                  <td className="p-3 text-center font-bold text-white">
                                    {st.found ?? 0}
                                  </td>

                                  {/* New */}
                                  <td className="p-3 text-center font-bold text-emerald-400">
                                    {st.newCount ?? 0}
                                  </td>

                                  {/* Dup */}
                                  <td className="p-3 text-center font-bold text-purple-400">
                                    {st.dupCount ?? 0}
                                  </td>

                                  {/* Pages Attempted / Successful */}
                                  <td className="p-3 text-center font-mono text-[11px] text-slate-300">
                                    <span>{st.pagesSuccessful ?? 0}</span>
                                    <span className="text-slate-500"> / </span>
                                    <span>{st.pagesAttempted ?? 0}</span>
                                  </td>

                                  {/* Execution Timing */}
                                  <td className="p-3 text-[10px] text-slate-400 whitespace-nowrap">
                                    <div>
                                      <span>Started: </span>
                                      <span className="text-slate-300">{st.startedAt ? new Date(st.startedAt).toLocaleTimeString() : 'N/A'}</span>
                                    </div>
                                    <div>
                                      <span>Ended: </span>
                                      <span className="text-slate-300">{st.completedAt ? new Date(st.completedAt).toLocaleTimeString() : 'N/A'}</span>
                                    </div>
                                    {st.lastSuccessfulScrapeAt && (
                                      <div className="text-emerald-400/80">
                                        <span>Last Success: </span>
                                        <span>{new Date(st.lastSuccessfulScrapeAt).toLocaleDateString()}</span>
                                      </div>
                                    )}
                                  </td>

                                  {/* Error / Diagnostics */}
                                  <td className="p-3 min-w-[180px]">
                                    {isFailed ? (
                                      <div className="p-2 rounded bg-rose-950/60 border border-rose-800/60 text-rose-300 font-mono text-[10px] leading-tight break-words">
                                        {st.error || 'Source extraction failed'}
                                      </div>
                                    ) : (
                                      <div className="flex items-center space-x-1.5 text-emerald-400 text-[11px]">
                                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                        <span>Extracted cleanly</span>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>

                {/* Summary Message */}
                {inspectingRun.message && (
                  <div className="space-y-1">
                    <span className="font-bold text-slate-300 uppercase tracking-wider text-[10px]">Run Summary Message:</span>
                    <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 font-mono text-[11px] text-slate-300 leading-relaxed">
                      {inspectingRun.message}
                    </div>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="p-4 border-t border-slate-800 flex justify-end bg-slate-950/40 shrink-0">
                <button
                  type="button"
                  onClick={() => setInspectingRun(null)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold transition-all cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ============================================================= */}
      {/* MODAL: INSPECT SCRAPED JOB DETAILS & ACTIONS                 */}
      {/* ============================================================= */}
      {inspectingJob && (
        <AdminJobDetailModal
          job={inspectingJob}
          users={[]}
          onClose={() => setInspectingJob(null)}
          onEditJob={(jobToEdit) => {
            setEditingJob(jobToEdit);
            setInspectingJob(null);
          }}
          onApproveJob={async (id) => {
            try {
              let res: any;
              if (onApproveJob) {
                res = await onApproveJob(id, inspectingJob);
              } else {
                res = await api.jobs.approvePending(id);
              }
              if (res && (res.success || res.status === 'success')) {
                setStatusMessage({ text: `Approved "${inspectingJob.title}" to live listings!`, type: 'success' });
                await fetchPendingQueue();
                if (onReloadJobs) await onReloadJobs();
                setInspectingJob(null);
                return res;
              } else {
                setStatusMessage({ text: `Approval notice: ${res?.message || 'Could not approve job to live listings.'}`, type: 'error' });
                return res || { success: false };
              }
            } catch (err: any) {
              setStatusMessage({ text: `Approve error: ${err.message}`, type: 'error' });
              return { success: false, message: err.message };
            }
          }}
          onRejectJob={async (id, reason) => {
            try {
              if (onRejectJob) {
                await onRejectJob(id, reason);
              } else {
                await api.jobs.bulkReject([id], reason || 'Rejected from Scraper Review');
              }
              setStatusMessage({ text: `Rejected "${inspectingJob.title}".`, type: 'info' });
              await fetchPendingQueue();
              if (onReloadJobs) await onReloadJobs();
            } catch (err: any) {
              setStatusMessage({ text: `Reject error: ${err.message}`, type: 'error' });
            } finally {
              setInspectingJob(null);
            }
          }}
        />
      )}

      {/* ============================================================= */}
      {/* MODAL: QUICK EDIT SCRAPED / LIVE JOB                         */}
      {/* ============================================================= */}
      {(editingJob || editingSelectedJobs.length > 0) && (
        <AdminQuickEditJobModal
          isOpen={!!editingJob || editingSelectedJobs.length > 0}
          job={editingJob}
          selectedJobs={editingSelectedJobs}
          allowBulkStatusChange={false}
          onClose={() => { setEditingJob(null); setEditingSelectedJobs([]); }}
          onSaveJob={async (updatedJob) => {
            try {
              const res = await api.jobs.update(updatedJob.id, updatedJob);
              if (res && (res as any).success === false) {
                setStatusMessage({ text: `Update error: ${(res as any).message || 'Failed to update job'}`, type: 'error' });
              } else {
                setStatusMessage({ text: `Successfully saved edits for "${updatedJob.title}"`, type: 'success' });
                await fetchPendingQueue();
                if (onReloadJobs) await onReloadJobs();
              }
            } catch (err: any) {
              setStatusMessage({ text: `Update error: ${err.message}`, type: 'error' });
            } finally {
              setEditingJob(null);
            }
          }}
          onBulkSaveJobs={async (updatedJobs) => {
            try {
              const res = await api.jobs.bulkUpdate(updatedJobs);
              if (res && (res as any).success === false) {
                setStatusMessage({ text: `Bulk update error: ${(res as any).message || 'Failed to update selected jobs'}`, type: 'error' });
              } else {
                setStatusMessage({ text: `Bulk update completed for ${updatedJobs.length} selected jobs.`, type: 'success' });
                setSelectedReviewIds([]);
                setSelectedReviewJobCache([]);
                await fetchPendingQueue();
                if (onReloadJobs) await onReloadJobs();
              }
            } catch (err: any) {
              setStatusMessage({ text: `Bulk update error: ${err.message}`, type: 'error' });
            } finally {
              // The modal closes itself after this async save callback resolves.
            }
          }}
          onSaveAndApproveJob={async (updatedJob) => {
            try {
              const missing = calculateJobMissingFields(updatedJob);
              if (missing.length > 0) {
                const errMsg = `Cannot approve job yet! Missing required factual fields: ${missing.join(', ')}.`;
                setStatusMessage({ text: errMsg, type: 'error' });
                alert(errMsg);
                return { success: false, message: errMsg };
              }

              const pendingToSave = {
                ...updatedJob,
                status: 'Pending' as JobStatus,
                isManuallyCorrected: true,
                isLocationConfirmed: true
              };
              const saveRes = await api.jobs.update(updatedJob.id, pendingToSave);
              if (saveRes && (saveRes as any).success === false) {
                const errMsg = `Failed to save job edits before approval: ${(saveRes as any).message || 'Server error'}`;
                setStatusMessage({ text: errMsg, type: 'error' });
                alert(errMsg);
                return { success: false, message: errMsg };
              }

              let approveRes: any;
              if (onApproveJob) {
                approveRes = await onApproveJob(updatedJob.id, updatedJob);
              } else {
                approveRes = await api.jobs.approvePending(updatedJob.id);
              }

              if (approveRes && approveRes.success) {
                setStatusMessage({ text: `Approved "${updatedJob.title}" to live listings!`, type: 'success' });
                await fetchPendingQueue();
                if (onReloadJobs) await onReloadJobs();
                setEditingJob(null);
                return { success: true };
              } else {
                const errMsg = `Approval notice: ${approveRes?.message || 'Failed to publish job to live listings.'}`;
                setStatusMessage({ text: errMsg, type: 'error' });
                alert(errMsg);
                return { success: false, message: errMsg };
              }
            } catch (err: any) {
              const errMsg = `Error saving and approving job: ${err?.message || 'Unknown error'}`;
              setStatusMessage({ text: errMsg, type: 'error' });
              alert(errMsg);
              return { success: false, message: errMsg };
            }
          }}
        />
      )}

      {/* ============================================================= */}
      {/* MODAL: CONFIRM SINGLE SCRAPED JOB DELETE                      */}
      {/* ============================================================= */}
      {canDeleteScrapedJobs === true && confirmDeleteReviewJob && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-rose-500/40 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start space-x-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-400 border border-rose-500/30 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <h3 className="text-base font-black text-white">Delete Scraped Job?</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Are you sure you want to permanently delete this job record? Only this job will be removed; scraper sources and other jobs remain untouched.
                </p>
              </div>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-1 text-xs">
              <div className="font-bold text-white truncate">{confirmDeleteReviewJob.title}</div>
              <div className="text-slate-400 truncate">Company: {confirmDeleteReviewJob.company || 'Unknown'}</div>
              <div className="text-slate-500 font-mono text-[11px] truncate">ID: {confirmDeleteReviewJob.id}</div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingReviewJobId === confirmDeleteReviewJob.id}
                onClick={() => setConfirmDeleteReviewJob(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingReviewJobId === confirmDeleteReviewJob.id || isProcessingReview}
                onClick={handleConfirmDeleteReviewJob}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center space-x-1.5 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingReviewJobId === confirmDeleteReviewJob.id ? 'Deleting...' : 'Confirm Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ============================================================= */}
      {/* MODAL: CONFIRM BULK DELETE REVIEW JOBS                        */}
      {/* ============================================================= */}
      {canDeleteScrapedJobs === true && isConfirmBulkDeleteReviewOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-rose-500/40 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start space-x-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-400 border border-rose-500/30 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <h3 className="text-base font-black text-white">Delete {selectedReviewIds.length} Selected Jobs?</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Are you sure you want to permanently delete all {selectedReviewIds.length} selected review job(s)? This cannot be undone.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isProcessingReview}
                onClick={() => setIsConfirmBulkDeleteReviewOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessingReview}
                onClick={async () => {
                  setIsProcessingReview(true);
                  try {
                    const res = await api.jobs.bulkDelete(selectedReviewIds);
                    if (res?.success) {
                      setStatusMessage({ text: `Deleted ${res.deletedCount ?? selectedReviewIds.length} selected jobs.`, type: 'success' });
                      setSelectedReviewIds([]);
                      setSelectedReviewJobCache([]);
                      setIsConfirmBulkDeleteReviewOpen(false);
                      await fetchPendingQueue();
                      if (onReloadJobs) await onReloadJobs();
                    } else {
                      setStatusMessage({ text: res?.message || 'Bulk delete could not be confirmed.', type: 'error' });
                    }
                  } catch (err: any) {
                    setStatusMessage({ text: `Bulk delete error: ${err.message}`, type: 'error' });
                  } finally {
                    setIsProcessingReview(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center space-x-1.5 transition-all cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isProcessingReview ? 'Deleting...' : `Confirm Delete (${selectedReviewIds.length})`}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* MODAL: CONFIRM BULK REJECT REVIEW JOBS                        */}
      {/* ============================================================= */}
      {isConfirmBulkRejectReviewOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-rose-500/40 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-black text-white">Reject {selectedReviewIds.length} Selected Jobs</h3>
              <p className="text-xs text-slate-400">
                Provide a reason for rejecting these selected jobs from the review queue.
              </p>
            </div>

            <textarea
              rows={3}
              value={bulkRejectReviewReason}
              onChange={(e) => setBulkRejectReviewReason(e.target.value)}
              placeholder="Enter rejection / correction reason..."
              className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white focus:outline-none focus:border-rose-500"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isProcessingReview}
                onClick={() => setIsConfirmBulkRejectReviewOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessingReview}
                onClick={() => handleRejectSelected(bulkRejectReviewReason)}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
              >
                <X className="w-3.5 h-3.5" />
                <span>{isProcessingReview ? 'Rejecting...' : `Confirm Reject (${selectedReviewIds.length})`}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
