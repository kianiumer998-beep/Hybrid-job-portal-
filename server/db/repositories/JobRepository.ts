import crypto from 'crypto';
import path from 'path';
import {
  getJobsCollection,
  getPendingJobsCollection,
  getMongoDb,
  normalizeMongoJob,
  isMongoConfigured,
  executeWithMongoRetry,
  withMongoTimeout
} from '../mongodb';
import { Database } from '../database';
import { applySmartJobMetadata } from '../../services/smartJobMetadata';
import { enqueueGoogleIndexingNotification, isEligibleGoogleIndexingJob, normalizeGoogleCountryCode } from '../../services/googleIndexingService';
import { generateJobSlug } from '../../utils/slugify';
import { JobVisibilityRepository } from './JobVisibilityRepository';
import { PricingRepository } from './PricingRepository';
import { DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG } from '../../../src/types/job';
import { getCountrySearchValues, SUPPORTED_COUNTRIES } from '../../../src/types/landing';
import { isEarlyAccessJobLocked } from '../../services/earlyAccessPolicy';
import {
  normalizeExactJobUrl,
  isGenericApplicationPortalUrl
} from '../../services/duplicateEngine';
import {
  matchesPaidJobCategory,
  matchesPendingPaymentState
} from '../../../src/utils/adminPaidJobs';


const SMART_JOB_METADATA_FIELDS = ['tags', 'tagMode', 'seoMode', 'seoTitle', 'seoDescription', 'seoKeywords'] as const;
function withSmartJobMetadata(existing: any, updates: any): any {
  const enriched = applySmartJobMetadata({ ...(existing || {}), ...(updates || {}) });
  const metadata: Record<string, any> = {};
  for (const field of SMART_JOB_METADATA_FIELDS) metadata[field] = enriched[field];
  return { ...(updates || {}), ...metadata };
}

export interface JobFilterOptions {
  search?: string;
  jobType?: string;
  region?: string;
  province?: string;
  city?: string;
  district?: string;
  experienceLevel?: string;
  salaryMin?: number;
  sortBy?: string;
  isGovt?: boolean;
  isUrgent?: boolean;
  isFeatured?: boolean;
  page?: number;
  limit?: number;
  includeExpired?: boolean;
  includeSuspended?: boolean;
  paidCategory?: string;
  sourceType?: string;
  submittedByUserId?: string;
  scraperSourceId?: string;
  status?: string;
  visibility?: string;
  moveExpiredJobsToEnd?: boolean;
  earlyAccessPolicy?: { config: any; isPremium: boolean; now?: number };
}

export function getPriorityCountryFilterValues(region: unknown): string[] {
  const raw = String(region || '').trim();
  if (!raw || raw.toLowerCase() === 'all') return [];
  const code = normalizeGoogleCountryCode(raw);
  const displayName = code ? new Intl.DisplayNames(['en'], { type: 'region' }).of(code) : '';
  const selectedCountry = code
    ? SUPPORTED_COUNTRIES.find(country => country.code === code || (country.code === 'GLD' && code === 'GL'))
    : undefined;
  const aliases = selectedCountry ? getCountrySearchValues(selectedCountry) : [];
  // Imported feeds may store ISO codes in lowercase; MongoDB equality is
  // case-sensitive, so include both forms rather than missing valid country jobs.
  return [...new Set([raw, raw.toLowerCase(), code, code?.toLowerCase(), displayName, ...aliases, ...aliases.map(alias => alias.toLowerCase())]
    .filter((value): value is string => Boolean(value)))];
}

export function matchesPriorityJobCountry(job: any, region: unknown): boolean {
  const rawRegion = String(region ?? '').trim();
  if (!rawRegion || rawRegion.toLowerCase() === 'all') return true;
  if (rawRegion.toLowerCase() === 'global') {
    return String(job?.region ?? '').trim().toLowerCase() === 'global';
  }

  const expected = new Set(getPriorityCountryFilterValues(rawRegion).map(value => value.toLowerCase()));
  if (!expected.size) return true;

  // Match only the highest-priority populated location field. The admin-editable
  // country is authoritative; stale addressCountry/region values are fallbacks,
  // not additional countries for the same vacancy.
  const country = String(job?.country ?? '').trim();
  const addressCountry = String(job?.addressCountry ?? '').trim();
  const effectiveCountry = country || addressCountry || String(job?.region ?? '').trim();
  return Boolean(effectiveCountry) && expected.has(effectiveCountry.toLowerCase());
}

export function buildPriorityCountryMongoClause(region: unknown): any {
  const rawRegion = String(region ?? '').trim();
  if (!rawRegion || rawRegion.toLowerCase() === 'all') return null;
  if (rawRegion.toLowerCase() === 'global') {
    return { region: { $regex: /^global$/i } };
  }

  const values = getPriorityCountryFilterValues(rawRegion);
  if (!values.length) return null;
  const emptyOrMissing = [null, ''];
  return {
    $or: [
      { country: { $in: values } },
      {
        $and: [
          { country: { $in: emptyOrMissing } },
          { addressCountry: { $in: values } }
        ]
      },
      {
        $and: [
          { country: { $in: emptyOrMissing } },
          { addressCountry: { $in: emptyOrMissing } },
          { region: { $in: values } }
        ]
      }
    ]
  };
}

function validJobTimestamp(value: any): string | null {
  if (value === undefined || value === null || value === '') return null;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function firstValidJobTimestamp(...values: any[]): string | null {
  for (const value of values) {
    const parsed = validJobTimestamp(value);
    if (parsed) return parsed;
  }
  return null;
}

function applySubscriptionPostingSlotExpiry(job: any, now = Date.now()): any {
  if (!job || !job.subscriptionSlotFeatureId || !job.subscriptionSlotExpiresAt) return job;
  const expiresAt = Date.parse(String(job.subscriptionSlotExpiresAt));
  if (!Number.isFinite(expiresAt) || expiresAt > now) return job;
  const isExpiredFutureSlot =
    String(job.subscriptionSlotFeatureId) === 'future_job_posting' ||
    job.priorityTier === 'future_job';
  return {
    ...job,
    priorityTier: 'standard',
    urgent: false,
    featured: false,
    isPinnedTop: false,
    vipBundle: false,
    ...(isExpiredFutureSlot ? { isFutureJob: false } : {}),
    subscriptionSlotExpired: true
  };
}

export function parseDeadlineTimestamp(deadlineStr?: string): number | null {
  if (!deadlineStr || typeof deadlineStr !== 'string') return null;
  const clean = deadlineStr.trim();
  if (!clean) return null;

  // Normalize ordinal suffixes (e.g. "22nd September 2026" -> "22 September 2026")
  const normalized = clean.replace(/(\d+)(st|nd|rd|th)/gi, '$1');

  // Try parsing formats like DD-MM-YYYY or DD/MM/YYYY first
  const dmyMatch = normalized.match(/^(\d{1,2})[-\/\.](\d{1,2})[-\/\.](\d{4})$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10) - 1;
    const year = parseInt(dmyMatch[3], 10);

    // Validate actual calendar components strictly
    if (month < 0 || month > 11 || day < 1 || day > 31 || year < 1900 || year > 2100) {
      return null;
    }
    const testDate = new Date(year, month, day);
    if (
      testDate.getFullYear() !== year ||
      testDate.getMonth() !== month ||
      testDate.getDate() !== day
    ) {
      return null;
    }

    const parsed = new Date(year, month, day, 23, 59, 59).getTime();
    if (!isNaN(parsed)) return parsed;
  }

  // Try standard ISO / JS date parsing
  let ts = new Date(normalized).getTime();
  if (!isNaN(ts)) {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return null;
    return ts;
  }

  // Try DD Mon YYYY e.g. "15 Oct 2025" or "15-Oct-2025"
  const textDateMatch = normalized.match(/^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s](\d{4})/);
  if (textDateMatch) {
    const parsed = new Date(normalized).getTime();
    if (!isNaN(parsed)) return parsed;
  }

  return null;
}

export function checkJobExpired(job: any, offsetDays: number = 1): boolean {
  if (!job) return false;
  if (job.status === 'Expired' || job.isExpired === true) {
    return true;
  }
  // Admin restore protection: if job was explicitly restored to live, preserve restore status
  if (job.restoredAt && job.isExpired === false && (job.status === 'Approved' || !job.status)) {
    return false;
  }
  const deadlineStr = job.deadlineDate || job.deadline || job.closingDeadline;
  if (!deadlineStr) return false;

  const deadlineTime = parseDeadlineTimestamp(deadlineStr);
  if (!deadlineTime) return false;

  // Portal expiry = deadline + (offsetDays * 24h)
  // Offset is ONLY for removing from LIVE portal, never modifies source deadline
  const safeOffsetDays = Math.max(0, Math.min(2, offsetDays));
  const portalExpiryTime = deadlineTime + (safeOffsetDays * 24 * 60 * 60 * 1000);

  return Date.now() > portalExpiryTime;
}

function generateJobId(): string {
  return `job-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
}

function assertMongoAvailable() {
  if (!isMongoConfigured()) {
    throw new Error(
      'Database Configuration Error: MONGODB_URI environment variable is not defined or invalid. Production requires a valid MongoDB connection string.'
    );
  }
}

export class JobApprovalConflictError extends Error {
  code: string;
  status: number;
  statusCode: number;

  constructor(message: string) {
    super(message);
    this.name = 'JobApprovalConflictError';
    this.code = 'LIVE_JOB_ID_CONFLICT';
    this.status = 409;
    this.statusCode = 409;
  }
}

export const MAX_SCRAPER_INSERT_RETRIES = 3;

export class ScraperPersistenceCollisionError extends Error {
  code: string;
  status: number;
  statusCode: number;
  collisionRetriesExhausted: boolean;
  attempts: number;
  attemptedIds: string[];
  cause?: unknown;

  constructor(
    message: string,
    opts?: { attempts?: number; attemptedIds?: string[]; cause?: unknown }
  ) {
    super(message);
    this.name = 'ScraperPersistenceCollisionError';
    this.code = 'SCRAPER_JOB_ID_COLLISION';
    this.status = 409;
    this.statusCode = 409;
    this.collisionRetriesExhausted = true;
    this.attempts = opts?.attempts ?? 0;
    this.attemptedIds = opts?.attemptedIds ?? [];
    if (opts?.cause !== undefined) {
      this.cause = opts.cause;
    }
  }
}

export function isMongoDuplicateKeyError(err: any): boolean {
  if (!err || typeof err !== 'object') return false;
  if (err.code === 11000 || err.code === 11001 || err.code === '11000') return true;
  if (err.code === 'SCRAPER_JOB_ID_COLLISION') return true;
  if (err.name === 'ScraperIdCollisionError' || err.name === 'ScraperPersistenceCollisionError') return true;
  const msg = typeof err.message === 'string' ? err.message : '';
  return /e11000/i.test(msg) || /duplicate key/i.test(msg);
}

function generateUniqueScrapedRecordId(sourceId?: string, excludeIds?: Set<string>): string {
  const safeSource = (sourceId || 'src').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 32) || 'src';
  for (let attempt = 0; attempt < 25; attempt++) {
    const randPart =
      typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
        : `${Math.random().toString(36).substring(2, 8)}${Math.random().toString(36).substring(2, 6)}`;
    const candidate = `scraped-${safeSource}-${Date.now().toString(36)}-${randPart}`;
    if (!excludeIds || !excludeIds.has(candidate)) {
      return candidate;
    }
  }
  return `scraped-${safeSource}-${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}`;
}

function normalizeJobIdentityToken(value: any): string {
  if (value === undefined || value === null) return '';
  return String(value).trim().toLowerCase();
}

function normalizeJobIdentityUrl(value: any): string {
  const normalized = normalizeJobIdentityToken(value);
  if (!normalized) return '';
  return normalized.replace(/\/+$/, '');
}

/**
 * Verifies whether a pending job record and an existing live job record sharing
 * the same internal ID safely represent the same logical job (e.g. an idempotent retry).
 */
export function isSameLogicalJobRecord(pendingDoc: any, existingLive: any): boolean {
  if (!pendingDoc || !existingLive) return false;

  const pendingId = normalizeJobIdentityToken(pendingDoc.id);
  const liveId = normalizeJobIdentityToken(existingLive.id);
  if (!pendingId || !liveId || pendingId !== liveId) return false;

  const pendingTitle = normalizeJobIdentityToken(pendingDoc.title);
  const liveTitle = normalizeJobIdentityToken(existingLive.title);
  const pendingCompany = normalizeJobIdentityToken(pendingDoc.company);
  const liveCompany = normalizeJobIdentityToken(existingLive.company);
  if (!pendingTitle || !liveTitle || pendingTitle !== liveTitle) return false;
  if (!pendingCompany || !liveCompany || pendingCompany !== liveCompany) return false;

  const pendingSourceJobId = normalizeJobIdentityToken(pendingDoc.sourceJobId);
  const liveSourceJobId = normalizeJobIdentityToken(existingLive.sourceJobId);
  if ((pendingSourceJobId || liveSourceJobId) && pendingSourceJobId !== liveSourceJobId) {
    return false;
  }

  const pendingSourceUrl = normalizeJobIdentityUrl(pendingDoc.sourceUrl);
  const liveSourceUrl = normalizeJobIdentityUrl(existingLive.sourceUrl);
  if ((pendingSourceUrl || liveSourceUrl) && pendingSourceUrl !== liveSourceUrl) {
    return false;
  }

  const pendingSubmitter = normalizeJobIdentityToken(pendingDoc.submittedByUserId);
  const liveSubmitter = normalizeJobIdentityToken(existingLive.submittedByUserId);
  if ((pendingSubmitter || liveSubmitter) && pendingSubmitter !== liveSubmitter) {
    return false;
  }

  const pendingScraperSource = normalizeJobIdentityToken(pendingDoc.scraperSourceId);
  const liveScraperSource = normalizeJobIdentityToken(existingLive.scraperSourceId);
  if ((pendingScraperSource || liveScraperSource) && pendingScraperSource !== liveScraperSource) {
    return false;
  }

  return true;
}

export class JobRepository {
  private static priorityTierRotationCounters: Record<string, number> = {
    vip: 0,
    pinned: 0,
    featured: 0,
    urgent: 0,
    future: 0
  };
  /**
   * Reads all approved / active jobs directly from MongoDB with filtering, sorting, and pagination.
   */
  static async getAll(filter: JobFilterOptions = {}): Promise<{ jobs: any[]; total: number; page: number; limit: number; totalPages?: number }> {
    const page = Math.max(1, filter.page || 1);
    const limit = Math.min(1000, Math.max(1, filter.limit || 100));
    const skip = (page - 1) * limit;

    // Isolated in-memory test execution path
    if (process.env.IS_TEST === 'true') {
      let allJobs = Database.getJobs().map((job: any) => applySubscriptionPostingSlotExpiry(normalizeMongoJob(job)));

      if (filter.submittedByUserId && filter.submittedByUserId.trim()) {
        const uStr = filter.submittedByUserId.trim().toLowerCase();
        allJobs = allJobs.filter(j => j.submittedByUserId && j.submittedByUserId.toLowerCase().includes(uStr));
      }

      let processedJobs = allJobs
        .filter((normalized) => {
          const isSusp = Boolean(normalized.isSuspended || normalized.status === 'Suspended');
          if (!filter.includeSuspended && filter.status !== 'Suspended' && isSusp) return false;
          if (filter.status === 'Suspended' && !isSusp) return false;
          if (filter.status === 'Approved' && (isSusp || (normalized.status !== 'Approved' && normalized.status))) return false;
          if (filter.status === 'Expired' && isSusp) return false;
          if (filter.status === 'Expired' && normalized.status !== 'Expired' && !checkJobExpired(normalized)) return false;
          if (filter.jobType && filter.jobType !== 'All' && normalized.jobType !== filter.jobType) return false;
          if (filter.paidCategory && filter.paidCategory !== 'all' && !matchesPaidJobCategory(normalized, filter.paidCategory)) return false;
          return true;
        })
        .map((normalized) => {
          const isSusp = Boolean(normalized.isSuspended || normalized.status === 'Suspended');
          const isExpired = checkJobExpired(normalized);
          return {
            ...normalized,
            isExpired,
            status: isSusp ? 'Suspended' : isExpired ? 'Expired' : (normalized.status || 'Approved')
          };
        })
        .filter((evaluated) => {
          let matchesStatus = true;
          if (filter.status === 'Suspended') matchesStatus = Boolean(evaluated.isSuspended || evaluated.status === 'Suspended');
          else if (filter.status === 'Expired') matchesStatus = evaluated.isExpired === true && evaluated.status !== 'Suspended';
          else if (filter.status === 'Approved') matchesStatus = evaluated.status !== 'Suspended' && evaluated.isExpired !== true && (evaluated.status === 'Approved' || !evaluated.status);
          else if (!filter.includeExpired && evaluated.status !== 'Suspended') matchesStatus = evaluated.isExpired !== true;
          if (matchesStatus && filter.earlyAccessPolicy && filter.earlyAccessPolicy.isPremium !== true) {
            matchesStatus = !isEarlyAccessJobLocked(evaluated, filter.earlyAccessPolicy.config, filter.earlyAccessPolicy.now);
          }
          return matchesStatus;
        });

      // Deterministic sort with _id / id tie-breaker
      processedJobs.sort((a, b) => {
        if (filter.moveExpiredJobsToEnd === true) {
          const expA = a.isExpired === true ? 1 : 0;
          const expB = b.isExpired === true ? 1 : 0;
          if (expA !== expB) return expA - expB;
        }
        if (filter.sortBy === 'salary-high') {
          const sA = a.salaryNumericMin || 0;
          const sB = b.salaryNumericMin || 0;
          if (sA !== sB) return sB - sA;
        } else if (filter.sortBy === 'salary-low') {
          const sA = a.salaryNumericMin || 0;
          const sB = b.salaryNumericMin || 0;
          if (sA !== sB) return sA - sB;
        } else if (filter.sortBy === 'popular') {
          const cA = a.applicationsCount || 0;
          const cB = b.applicationsCount || 0;
          if (cA !== cB) return cB - cA;
        } else if (filter.sortBy === 'oldest') {
          const tA = new Date(a.createdAt || 0).getTime();
          const tB = new Date(b.createdAt || 0).getTime();
          if (tA !== tB) return tA - tB;
        } else {
          const pA = a.isPinnedTop ? 1 : 0;
          const pB = b.isPinnedTop ? 1 : 0;
          if (pA !== pB) return pB - pA;
          const tA = new Date(a.createdAt || 0).getTime();
          const tB = new Date(b.createdAt || 0).getTime();
          if (tA !== tB) return tB - tA;
        }
        const idA = String(a._id || a.id || '');
        const idB = String(b._id || b.id || '');
        return idA.localeCompare(idB);
      });

      const total = processedJobs.length;
      const paginatedJobs = processedJobs.slice(skip, skip + limit);
      return { jobs: paginatedJobs, total, page, limit, totalPages: Math.max(1, Math.ceil(total / Math.max(1, limit))) };
    }

    // Production MongoDB Path
    assertMongoAvailable();

    const query: any = {};

    if (!filter.includeSuspended && filter.status !== 'Suspended') {
      query.isSuspended = { $ne: true };
    }

    if (filter.status === 'Suspended') {
      const suspendedClause = {
        $or: [
          { status: 'Suspended' },
          { isSuspended: true }
        ]
      };
      if (query.$and) {
        query.$and.push(suspendedClause);
      } else {
        query.$and = [suspendedClause];
      }
    } else if (filter.status === 'Expired') {
      const expiredClause = {
        $or: [
          { status: 'Expired' },
          { isExpired: true },
          { deadlineDate: { $exists: true, $nin: [null, ''] } },
          { deadline: { $exists: true, $nin: [null, ''] } },
          { closingDeadline: { $exists: true, $nin: [null, ''] } }
        ]
      };
      if (query.$and) {
        query.$and.push(expiredClause);
      } else {
        query.$and = [expiredClause];
      }
    } else if (filter.status === 'Approved' || !filter.includeExpired) {
      const approvedCandidateClause = {
        $or: [
          { status: 'Approved' },
          { status: { $exists: false } }
        ]
      };
      const notExplicitlyExpiredClause = {
        isExpired: { $ne: true }
      };
      if (query.$and) {
        query.$and.push(approvedCandidateClause, notExplicitlyExpiredClause);
      } else {
        query.$and = [approvedCandidateClause, notExplicitlyExpiredClause];
      }
    } else {
      const allowedStatuses: any[] = [
        { status: 'Approved' },
        { status: 'Expired' },
        { status: { $exists: false } }
      ];
      if (filter.includeSuspended) {
        allowedStatuses.push({ status: 'Suspended' }, { isSuspended: true });
      }
      const allStatusClause = { $or: allowedStatuses };
      if (query.$and) {
        query.$and.push(allStatusClause);
      } else {
        query.$and = [allStatusClause];
      }
    }

    if (filter.search && filter.search.trim()) {
      const q = filter.search.trim();
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      const searchOr = [
        { title: regex },
        { company: regex },
        { department: regex },
        { description: regex },
        { tags: regex },
        { city: regex }
      ];
      if (query.$and) {
        query.$and.push({ $or: searchOr });
      } else {
        query.$and = [{ $or: searchOr }];
      }
    }

    if (filter.jobType && filter.jobType !== 'All') {
      query.jobType = filter.jobType;
    }

    if (filter.region && filter.region !== 'All') {
      query.region = filter.region;
    }

    if (filter.province && filter.province !== 'All') {
      query.province = filter.province;
    }

    if (filter.city && filter.city !== 'All') {
      query.city = filter.city;
    }

    if (filter.experienceLevel && filter.experienceLevel !== 'All') {
      query.experienceLevel = filter.experienceLevel;
    }

    if (filter.salaryMin && filter.salaryMin > 0) {
      query.salaryNumericMin = { $gte: filter.salaryMin };
    }

    if (filter.isGovt) {
      query.isGovtJob = true;
    }

    if (filter.isUrgent) {
      query.urgent = true;
    }

    if (filter.isFeatured) {
      const featuredOr = [{ featured: true }, { isPinnedTop: true }];
      if (query.$and) {
        query.$and.push({ $or: featuredOr });
      } else {
        query.$and = [{ $or: featuredOr }];
      }
    }

    if (filter.sourceType && filter.sourceType !== 'All') {
      if (filter.sourceType === 'user_posted') {
        const userCond = {
          $and: [
            { isScraped: { $ne: true } },
            { isAdminCreated: { $ne: true } },
            { sourceType: { $ne: 'admin_created' } }
          ]
        };
        if (query.$and) query.$and.push(userCond);
        else query.$and = [userCond];
      } else if (filter.sourceType === 'scraped') {
        const scrapedOr = [{ isScraped: true }, { sourceType: 'scraped' }, { scraperSourceId: { $exists: true, $ne: '' } }];
        if (query.$and) query.$and.push({ $or: scrapedOr });
        else query.$and = [{ $or: scrapedOr }];
      } else if (filter.sourceType === 'admin_created') {
        const adminOr = [{ isAdminCreated: true }, { sourceType: 'admin_created' }];
        if (query.$and) query.$and.push({ $or: adminOr });
        else query.$and = [{ $or: adminOr }];
      }
    }

    if (filter.submittedByUserId && filter.submittedByUserId.trim()) {
      const uRegex = new RegExp(filter.submittedByUserId.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      query.submittedByUserId = uRegex;
    }

    if (filter.scraperSourceId && filter.scraperSourceId.trim()) {
      const sRegex = new RegExp(filter.scraperSourceId.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      query.scraperSourceId = sRegex;
    }

    if (filter.visibility && filter.visibility !== 'All') {
      if (filter.visibility === 'Overrides') {
        const overridesClause = { fieldVisibility: { $exists: true, $nin: [null, {}] } };
        if (query.$and) query.$and.push(overridesClause);
        else query.$and = [overridesClause];
      } else if (filter.visibility === 'Default') {
        const defaultClause = {
          $or: [
            { fieldVisibility: { $exists: false } },
            { fieldVisibility: null },
            { fieldVisibility: {} }
          ]
        };
        if (query.$and) query.$and.push(defaultClause);
        else query.$and = [defaultClause];
      }
    }

    // Determine sort
    let sort: any = { isPinnedTop: -1, createdAt: -1, _id: 1 };
    if (filter.sortBy === 'salary-high') {
      sort = { salaryNumericMin: -1, createdAt: -1, _id: 1 };
    } else if (filter.sortBy === 'salary-low') {
      sort = { salaryNumericMin: 1, createdAt: -1, _id: 1 };
    } else if (filter.sortBy === 'popular') {
      sort = { applicationsCount: -1, createdAt: -1, _id: 1 };
    } else if (filter.sortBy === 'oldest') {
      sort = { createdAt: 1, _id: 1 };
    }

    const jobsColl = await getJobsCollection();

    let total = 0;
    const pageDocumentIds: any[] = [];

    // The portal applies deadline expiry and Early Access rules in application
    // code, so the exact total still requires scanning matching candidates.
    // Keep that scan lightweight: only fetch fields needed for those rules,
    // then hydrate full job documents for the requested page in one query.
    const scanProjection: Record<string, 1> = {
      _id: 1,
      id: 1,
      status: 1,
      isSuspended: 1,
      isExpired: 1,
      restoredAt: 1,
      deadlineDate: 1,
      deadline: 1,
      closingDeadline: 1,
      subscriptionSlotFeatureId: 1,
      subscriptionSlotExpiresAt: 1,
      subscriptionSlotExpired: 1,
      priorityTier: 1,
      urgent: 1,
      featured: 1,
      isPinnedTop: 1,
      vipBundle: 1,
      isFutureJob: 1,
      paymentStatus: 1,
      escrowStatus: 1,
      escrowAmountPkr: 1,
      paymentTransactionId: 1,
      walletTxId: 1,
      transactionRef: 1,
      paidJobPricingSnapshot: 1,
      sourceType: 1,
      isAdminCreated: 1,
      createdByRole: 1,
      isScraped: 1,
      isPdfScraped: 1,
      scraperSourceId: 1,
      approvedAt: 1,
      verifiedDate: 1,
      publishedAt: 1,
      createdAt: 1,
      postedAt: 1,
      datePosted: 1
    };
    for (const field of Object.keys(sort)) scanProjection[field] = 1;

    let cursor: any = jobsColl.find(query, {
      projection: scanProjection,
      maxTimeMS: 15000,
      batchSize: 500
    });
    if (cursor && typeof cursor.sort === 'function') {
      cursor = cursor.sort(sort);
    }
    if (cursor && typeof cursor.allowDiskUse === 'function') {
      cursor = cursor.allowDiskUse(true);
    }

    const shouldMoveExpiredToEnd =
      filter.moveExpiredJobsToEnd === true &&
      filter.includeExpired === true &&
      !filter.status;
    const activeDocIds: any[] = [];
    const expiredDocIds: any[] = [];

    const processDoc = (doc: any) => {
      const normalized = applySubscriptionPostingSlotExpiry(normalizeMongoJob(doc));
      const isSusp = Boolean(normalized.isSuspended || normalized.status === 'Suspended');
      const isExpired = checkJobExpired(normalized);
      const evaluated = {
        ...normalized,
        isExpired,
        status: isSusp ? 'Suspended' : isExpired ? 'Expired' : (normalized.status || 'Approved')
      };

      let matchesStatus = true;
      if (filter.status === 'Suspended') matchesStatus = isSusp;
      else if (filter.status === 'Expired') matchesStatus = evaluated.isExpired === true && !isSusp;
      else if (filter.status === 'Approved') matchesStatus = !isSusp && evaluated.isExpired !== true && (evaluated.status === 'Approved' || !evaluated.status);
      else if (!filter.includeExpired && !isSusp) matchesStatus = evaluated.isExpired !== true;

      if (matchesStatus && filter.paidCategory && filter.paidCategory !== 'all') {
        matchesStatus = matchesPaidJobCategory(evaluated, filter.paidCategory);
      }

      if (matchesStatus && filter.earlyAccessPolicy && filter.earlyAccessPolicy.isPremium !== true) {
        matchesStatus = !isEarlyAccessJobLocked(evaluated, filter.earlyAccessPolicy.config, filter.earlyAccessPolicy.now);
      }

      if (matchesStatus) {
        if (shouldMoveExpiredToEnd) {
          if (doc._id !== undefined && doc._id !== null) {
            if (evaluated.isExpired === true) expiredDocIds.push(doc._id);
            else activeDocIds.push(doc._id);
          }
          total++;
        } else {
          const currentIndex = total;
          total++;
          if (currentIndex >= skip && pageDocumentIds.length < limit && doc._id !== undefined && doc._id !== null) {
            pageDocumentIds.push(doc._id);
          }
        }
      }
    };

    if (cursor && typeof cursor.next === 'function') {
      // Do not put the entire collection scan behind one 20-second timer.
      // A cursor can legitimately need multiple getMore calls; time each read
      // independently so a healthy long scan is not mistaken for a stalled query.
      try {
        while (true) {
          const doc = await withMongoTimeout<any | null>(
            cursor.next(),
            20000,
            'jobs list cursor read',
            { cursor, collection: 'jobs', slowThresholdMs: 1500 }
          );
          if (!doc) break;
          processDoc(doc);
        }
      } finally {
        if (cursor && typeof cursor.close === 'function') {
          await Promise.resolve(cursor.close()).catch(() => {});
        }
      }
    } else if (cursor && typeof cursor[Symbol.asyncIterator] === 'function') {
      // Compatibility path for cursor-like adapters without next().
      const docsPromise = (async () => {
        for await (const doc of cursor) processDoc(doc);
      })();
      try {
        await withMongoTimeout(
          docsPromise,
          20000,
          'jobs list cursor',
          { cursor, collection: 'jobs', slowThresholdMs: 1500 }
        );
      } finally {
        if (cursor && typeof cursor.close === 'function') {
          await Promise.resolve(cursor.close()).catch(() => {});
        }
      }
    } else {
      try {
        const docs = await withMongoTimeout<any[]>(
          cursor.toArray(),
          20000,
          'jobs list',
          { cursor, collection: 'jobs', slowThresholdMs: 1500 }
        );
        for (const doc of docs || []) processDoc(doc);
      } finally {
        if (cursor && typeof cursor.close === 'function') {
          await Promise.resolve(cursor.close()).catch(() => {});
        }
      }
    }
    if (shouldMoveExpiredToEnd) {
      const orderedDocIds = [...activeDocIds, ...expiredDocIds];
      total = orderedDocIds.length;
      pageDocumentIds.push(...orderedDocIds.slice(skip, skip + limit));
    }

    let paginatedJobs: any[] = [];
    if (pageDocumentIds.length > 0) {
      const hydrationCursor: any = jobsColl.find(
        { _id: { $in: pageDocumentIds } },
        { maxTimeMS: 15000 }
      );
      let hydratedDocs: any[] = [];
      try {
        hydratedDocs = await withMongoTimeout<any[]>(
          hydrationCursor.toArray(),
          20000,
          'jobs page hydration',
          { cursor: hydrationCursor, collection: 'jobs', slowThresholdMs: 1500 }
        );
      } finally {
        if (hydrationCursor && typeof hydrationCursor.close === 'function') {
          try {
            await Promise.resolve(hydrationCursor.close()).catch(() => {});
          } catch {
            // Cleanup must not hide the original read result or error.
          }
        }
      }
      const docsById = new Map(
        (hydratedDocs || []).map((doc: any) => [String(doc._id), doc])
      );
      // $in does not preserve the original cursor order; restore the exact
      // database sort order before returning the page to the frontend.
      paginatedJobs = pageDocumentIds
        .map((id) => docsById.get(String(id)))
        .filter(Boolean)
        .map((doc: any) => {
          const normalized = applySubscriptionPostingSlotExpiry(normalizeMongoJob(doc));
          const isSusp = Boolean(normalized.isSuspended || normalized.status === 'Suspended');
          const isExpired = checkJobExpired(normalized);
          return {
            ...normalized,
            isExpired,
            status: isSusp ? 'Suspended' : isExpired ? 'Expired' : (normalized.status || 'Approved')
          };
        });
    }

    return { jobs: paginatedJobs, total, page, limit, totalPages: Math.max(1, Math.ceil(total / Math.max(1, limit))) };
  }

  /**
   * Retrieves priority placement jobs according to configured slot limits and precedence:
   * VIP (vip_bundle) -> Pinned (isPinnedTop) -> Featured (featured) -> Urgent (urgent).
   * Enforces single-assignment rule for the returned jobs list.
   * Calculates true occupancy counts across all matching priority jobs.
   */
  /**
   * Helper to determine a job's single authoritative priority tier based on strict precedence:
   * VIP (vip_bundle) -> Pinned (isPinnedTop) -> Featured (featured) -> Urgent (urgent).
   * A job can belong to at most one effective priority tier.
   */
  static getEffectivePriorityTier(job: any): 'vip' | 'pinned' | 'featured' | 'urgent' | 'future' | null {
    if (!job || typeof job !== 'object') return null;
    const effectiveJob = applySubscriptionPostingSlotExpiry(job);
    if (effectiveJob.priorityTier === 'vip_bundle' || (effectiveJob.isPinnedTop && effectiveJob.featured && effectiveJob.urgent)) {
      return 'vip';
    }
    if (effectiveJob.isPinnedTop || effectiveJob.priorityTier === 'featured_top') {
      return 'pinned';
    }
    if (effectiveJob.featured || effectiveJob.priorityTier === 'featured') {
      return 'featured';
    }
    if (effectiveJob.urgent || effectiveJob.priorityTier === 'urgent') {
      return 'urgent';
    }
    if (effectiveJob.isFutureJob || effectiveJob.priorityTier === 'future_job') {
      return 'future';
    }
    return null;
  }

  /**
   * Retrieves priority placement jobs according to configured slot limits and precedence:
   * VIP (vip_bundle) -> Pinned (isPinnedTop) -> Featured (featured) -> Urgent (urgent) -> Future (isFutureJob).
   * Enforces strict single-tier assignment: jobs never downgrade if their effective tier is full.
   * Calculates true occupancy counts across all matching priority jobs.
   */
  static async getPriorityPlacementJobs(filter: JobFilterOptions = {}): Promise<{
    jobs: any[];
    tierCounts: { vip: number; pinned: number; featured: number; urgent: number; future: number };
    slotLimits: { vip: number; pinned: number; featured: number; urgent: number; future: number };
  }> {
    const pricing = await PricingRepository.get();
    const slotConfig = pricing?.jobPosting?.homepagePrioritySlotConfig || DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG;

    const limits = {
      vip: slotConfig.enabled && slotConfig.vip?.enabled !== false ? (slotConfig.vip?.maxSlots ?? 2) : 0,
      pinned: slotConfig.enabled && slotConfig.pinned?.enabled !== false ? (slotConfig.pinned?.maxSlots ?? 2) : 0,
      featured: slotConfig.enabled && slotConfig.featured?.enabled !== false ? (slotConfig.featured?.maxSlots ?? 4) : 0,
      urgent: slotConfig.enabled && slotConfig.urgent?.enabled !== false ? (slotConfig.urgent?.maxSlots ?? 4) : 0,
      future: slotConfig.enabled && slotConfig.future?.enabled !== false ? (slotConfig.future?.maxSlots ?? 4) : 0
    };

    if (!slotConfig.enabled) {
      return {
        jobs: [],
        tierCounts: { vip: 0, pinned: 0, featured: 0, urgent: 0, future: 0 },
        slotLimits: limits
      };
    }

    let candidateJobs: any[] = [];

    // PRODUCTION: Direct MongoDB Query for Priority Candidates
    if (process.env.IS_TEST !== 'true' && isMongoConfigured()) {
      assertMongoAvailable();
      const jobsColl = await getJobsCollection();

      const andClauses: any[] = [
        { isSuspended: { $ne: true } },
        { status: 'Approved' },
        { isExpired: { $ne: true } },
        {
          $or: [
            { priorityTier: { $in: ['vip_bundle', 'featured_top', 'featured', 'urgent', 'future_job'] } },
            { isPinnedTop: true },
            { featured: true },
            { urgent: true },
            { isFutureJob: true }
          ]
        }
      ];

      // Consistent filter application matching normal job listing query
      if (filter.search && filter.search.trim()) {
        const q = filter.search.trim();
        const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(escaped, 'i');
        andClauses.push({
          $or: [
            { title: regex },
            { company: regex },
            { department: regex },
            { description: regex },
            { tags: regex },
            { city: regex }
          ]
        });
      }

      if (filter.jobType && filter.jobType !== 'All') {
        andClauses.push({ jobType: filter.jobType });
      }

      if (filter.region && filter.region !== 'All') {
        const countryValues = getPriorityCountryFilterValues(filter.region);
        andClauses.push({
          $or: [
            { region: { $in: countryValues } },
            { country: { $in: countryValues } },
            { addressCountry: { $in: countryValues } }
          ]
        });
      }

      if (filter.province && filter.province !== 'All') {
        andClauses.push({ province: filter.province });
      }

      if (filter.city && filter.city !== 'All') {
        andClauses.push({ city: filter.city });
      }

      if (filter.district && filter.district !== 'All') {
        andClauses.push({ district: filter.district });
      }

      if (filter.experienceLevel && filter.experienceLevel !== 'All') {
        andClauses.push({ experienceLevel: filter.experienceLevel });
      }

      if (filter.salaryMin && filter.salaryMin > 0) {
        andClauses.push({ salaryNumericMin: { $gte: filter.salaryMin } });
      }

      if (filter.isGovt) {
        andClauses.push({ isGovtJob: true });
      }

      if (filter.sourceType && filter.sourceType !== 'All') {
        if (filter.sourceType === 'user_posted') {
          andClauses.push({
            isScraped: { $ne: true },
            isAdminCreated: { $ne: true },
            sourceType: { $ne: 'admin_created' }
          });
        } else if (filter.sourceType === 'scraped') {
          andClauses.push({
            $or: [
              { isScraped: true },
              { sourceType: 'scraped' },
              { scraperSourceId: { $exists: true, $ne: '' } }
            ]
          });
        } else if (filter.sourceType === 'admin_created') {
          andClauses.push({
            $or: [
              { isAdminCreated: true },
              { sourceType: 'admin_created' }
            ]
          });
        }
      }

      const query = andClauses.length === 1 ? andClauses[0] : { $and: andClauses };
      let cursor = jobsColl.find(query, { maxTimeMS: 10000 }).sort({ createdAt: -1, _id: 1 });
      if (typeof (cursor as any).allowDiskUse === 'function') {
        cursor = (cursor as any).allowDiskUse(true);
      }
      const docs = await withMongoTimeout<any[]>(
        cursor.toArray(),
        12000,
        'priority placement jobs',
        { cursor, collection: 'jobs', slowThresholdMs: 500 }
      );
      candidateJobs = (docs || []).map(normalizeMongoJob);
    } else {
      // In-memory test and local dev fallback (evaluates all records without 1,000-record cap)
      const allCandidateJobs = Database.getJobs().map(normalizeMongoJob);

      candidateJobs = allCandidateJobs.filter((job) => {
        if (job.isSuspended) return false;
        if (job.status !== 'Approved') return false;
        if (checkJobExpired(job)) return false;
        if (!JobRepository.getEffectivePriorityTier(job)) return false;

        if (filter.search && filter.search.trim()) {
          const q = filter.search.trim().toLowerCase();
          const matchesTitle = (job.title || '').toLowerCase().includes(q);
          const matchesCompany = (job.company || '').toLowerCase().includes(q);
          const matchesDept = (job.department || '').toLowerCase().includes(q);
          const matchesDesc = (job.description || '').toLowerCase().includes(q);
          const matchesTags = Array.isArray(job.tags) && job.tags.some((t: string) => (t || '').toLowerCase().includes(q));
          const matchesCity = (job.city || '').toLowerCase().includes(q);
          if (!matchesTitle && !matchesCompany && !matchesDept && !matchesDesc && !matchesTags && !matchesCity) {
            return false;
          }
        }

        if (filter.jobType && filter.jobType !== 'All' && job.jobType !== filter.jobType) return false;
        if (filter.region && filter.region !== 'All' && !matchesPriorityJobCountry(job, filter.region)) return false;
        if (filter.province && filter.province !== 'All' && job.province !== filter.province) return false;
        if (filter.city && filter.city !== 'All' && job.city !== filter.city) return false;
        if (filter.district && filter.district !== 'All' && job.district !== filter.district) return false;
        if (filter.experienceLevel && filter.experienceLevel !== 'All' && job.experienceLevel !== filter.experienceLevel) return false;
        if (filter.salaryMin && filter.salaryMin > 0 && (job.salaryNumericMin || 0) < filter.salaryMin) return false;
        if (filter.isGovt && !job.isGovtJob) return false;

        if (filter.sourceType && filter.sourceType !== 'All') {
          if (filter.sourceType === 'user_posted') {
            if (job.isScraped || job.isAdminCreated || job.sourceType === 'admin_created') {
              return false;
            }
          } else if (filter.sourceType === 'scraped') {
            const isScrapedMatch = !!(job.isScraped || job.sourceType === 'scraped' || (job.scraperSourceId && job.scraperSourceId !== ''));
            if (!isScrapedMatch) return false;
          } else if (filter.sourceType === 'admin_created') {
            const isAdminMatch = !!(job.isAdminCreated || job.sourceType === 'admin_created');
            if (!isAdminMatch) return false;
          }
        }

        return true;
      });

      candidateJobs.sort((a, b) => {
        const tA = new Date(a.createdAt || 0).getTime();
        const tB = new Date(b.createdAt || 0).getTime();
        if (tA !== tB) return tB - tA;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });
    }

    candidateJobs = candidateJobs.map((job) => applySubscriptionPostingSlotExpiry(job));

    if (filter.earlyAccessPolicy && filter.earlyAccessPolicy.isPremium !== true) {
      candidateJobs = candidateJobs.filter((job) => !isEarlyAccessJobLocked(job, filter.earlyAccessPolicy?.config, filter.earlyAccessPolicy?.now));
    }

    const allVip: any[] = [];
    const allPinned: any[] = [];
    const allFeatured: any[] = [];
    const allUrgent: any[] = [];
    const allFuture: any[] = [];

    for (const job of candidateJobs) {
      if (checkJobExpired(job)) continue;
      if (job.isSuspended) continue;
      if (job.status !== 'Approved') continue;

      const effectiveTier = JobRepository.getEffectivePriorityTier(job);
      if (!effectiveTier) continue;

      // Tier must be enabled in slotConfig
      const isTierEnabled = slotConfig[effectiveTier]?.enabled !== false;
      if (!isTierEnabled) {
        // Individual tier is disabled by admin:
        // A job in a disabled tier cannot occupy slots and MUST NEVER be downgraded to another tier.
        continue;
      }

      // Collect all candidates in their strict effective tier so rotation/shuffling treats every sponsor fairly
      if (effectiveTier === 'vip') {
        allVip.push({ ...job, activePriorityTier: 'vip' });
      } else if (effectiveTier === 'pinned') {
        allPinned.push({ ...job, activePriorityTier: 'pinned' });
      } else if (effectiveTier === 'featured') {
        allFeatured.push({ ...job, activePriorityTier: 'featured' });
      } else if (effectiveTier === 'urgent') {
        allUrgent.push({ ...job, activePriorityTier: 'urgent' });
      } else if (effectiveTier === 'future') {
        allFuture.push({ ...job, activePriorityTier: 'future' });
      }
    }

    const applyTierOrder = (tierKey: 'vip' | 'pinned' | 'featured' | 'urgent' | 'future', list: any[], maxSlots: number): any[] => {
      if (list.length === 0 || maxSlots <= 0) return [];
      const orderMode = slotConfig[tierKey]?.rotateOrder || 'sequential';
      if (list.length === 1 || orderMode === 'latest') {
        return list.slice(0, maxSlots);
      }
      if (orderMode === 'shuffle') {
        const shuffled = [...list];
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = shuffled[i];
          shuffled[i] = shuffled[j];
          shuffled[j] = tmp;
        }
        return shuffled.slice(0, maxSlots);
      }
      // 'sequential': rotate smoothly using monotonic per-tier server counter
      const nextCursor = (JobRepository.priorityTierRotationCounters[tierKey] || 0);
      JobRepository.priorityTierRotationCounters[tierKey] = (nextCursor + 1) % 100000;
      const offset = nextCursor % list.length;
      const rotated = offset === 0 ? [...list] : [...list.slice(offset), ...list.slice(0, offset)];
      return rotated.slice(0, maxSlots);
    };

    const vipJobs = applyTierOrder('vip', allVip, limits.vip);
    const pinnedJobs = applyTierOrder('pinned', allPinned, limits.pinned);
    const featuredJobs = applyTierOrder('featured', allFeatured, limits.featured);
    const urgentJobs = applyTierOrder('urgent', allUrgent, limits.urgent);
    const futureJobs = applyTierOrder('future', allFuture, limits.future);

    return {
      jobs: [...vipJobs, ...pinnedJobs, ...featuredJobs, ...urgentJobs, ...futureJobs],
      tierCounts: {
        vip: allVip.length,
        pinned: allPinned.length,
        featured: allFeatured.length,
        urgent: allUrgent.length,
        future: allFuture.length
      },
      slotLimits: limits
    };
  }

  /**
   * Get single job by ID directly from MongoDB.
   */
  static async getById(id: string): Promise<any | null> {
    if (process.env.IS_TEST === 'true' || !isMongoConfigured()) {
      const live = Database.getJobById(id);
      if (live) return applySubscriptionPostingSlotExpiry(live);
      const pending = Database.getPendingJobs().find((j: any) => j.id === id);
      if (pending) return applySubscriptionPostingSlotExpiry(pending);
      return null;
    }
    assertMongoAvailable();
    const jobsColl = await getJobsCollection();
    const doc = await jobsColl.findOne({ id });
    if (!doc) return null;

    const normalized = applySubscriptionPostingSlotExpiry(normalizeMongoJob(doc));
    const isExpired = checkJobExpired(normalized);
    return {
      ...normalized,
      isExpired,
      status: isExpired ? 'Expired' : (normalized.status || 'Approved')
    };
  }

  /**
   * Get single job by SEO slug directly from MongoDB.
   */
  static async getBySlug(slug: string): Promise<any | null> {
    if (process.env.IS_TEST === 'true' || !isMongoConfigured()) {
      const live = Database.getJobs().find((j: any) => j.slug === slug);
      if (live) return applySubscriptionPostingSlotExpiry(live);
      const pending = Database.getPendingJobs().find((j: any) => j.slug === slug);
      if (pending) return applySubscriptionPostingSlotExpiry(pending);
      return null;
    }
    assertMongoAvailable();
    const jobsColl = await getJobsCollection();
    const doc = await jobsColl.findOne({ slug });
    if (!doc) return null;

    const normalized = applySubscriptionPostingSlotExpiry(normalizeMongoJob(doc));
    const isExpired = checkJobExpired(normalized);
    return {
      ...normalized,
      isExpired,
      status: isExpired ? 'Expired' : (normalized.status || 'Approved')
    };
  }

  /**
   * Helper to preserve admin confirmed or manually corrected location metadata
   * if the job in the database was already confirmed or corrected by an admin.
   */
  static applyLocationProtection(incomingDoc: any, existingDoc: any): any {
    if (!existingDoc) return incomingDoc;

    const isAlreadyProtected =
      existingDoc.isLocationConfirmed === true ||
      existingDoc.isLocationVerified === true ||
      existingDoc.isManuallyCorrected === true ||
      existingDoc.metadata?.isLocationConfirmed === true ||
      existingDoc.metadata?.isLocationVerified === true ||
      existingDoc.metadata?.isManuallyCorrected === true;

    if (!isAlreadyProtected) return incomingDoc;

    const isIncomingExplicitConfirmation =
      incomingDoc.isLocationConfirmed === true ||
      incomingDoc.isLocationVerified === true ||
      incomingDoc.isManuallyCorrected === true ||
      incomingDoc.metadata?.isLocationConfirmed === true ||
      incomingDoc.metadata?.isLocationVerified === true ||
      incomingDoc.metadata?.isManuallyCorrected === true;

    if (isIncomingExplicitConfirmation) {
      return incomingDoc;
    }

    const correctedFields: string[] = Array.isArray(existingDoc.metadata?.manuallyCorrectedFields)
      ? existingDoc.metadata.manuallyCorrectedFields
      : [];

    const protectedObj: any = {
      ...incomingDoc,
      region: existingDoc.region || incomingDoc.region,
      country: existingDoc.country || incomingDoc.country || 'Pakistan',
      province: existingDoc.province || incomingDoc.province,
      city: existingDoc.city || incomingDoc.city,
      district: existingDoc.district || incomingDoc.district,
      isLocationConfirmed: existingDoc.isLocationConfirmed ?? true,
      locationConfirmedAt: existingDoc.locationConfirmedAt,
      isManuallyCorrected: existingDoc.isManuallyCorrected ?? true,
      manuallyCorrectedAt: existingDoc.manuallyCorrectedAt,
      metadata: {
        ...(incomingDoc.metadata || {}),
        ...(existingDoc.metadata || {}),
        isLocationConfirmed: existingDoc.metadata?.isLocationConfirmed ?? existingDoc.isLocationConfirmed ?? true,
        isManuallyCorrected: existingDoc.metadata?.isManuallyCorrected ?? existingDoc.isManuallyCorrected ?? true
      }
    };

    for (const field of correctedFields) {
      if (existingDoc[field] !== undefined) {
        protectedObj[field] = existingDoc[field];
      }
    }

    return protectedObj;
  }

  /**
   * Creates a new live job directly in MongoDB.
   */
  static async create(jobData: any): Promise<any> {
    assertMongoAvailable();
    const jobsColl = await getJobsCollection();

    const id = jobData.id || generateJobId();
    const slug = jobData.slug || generateJobSlug(jobData.title, jobData.city, id);
    const now = new Date().toISOString();

    const existingDoc = await jobsColl.findOne({ id });
    const rawCountry = typeof jobData.country === 'string' ? jobData.country.trim() : '';
    const resolvedCountry = rawCountry || (jobData.country === undefined || jobData.country === null || jobData.country === '' ? 'Pakistan' : jobData.country);

    let newJob: any = {
      ...jobData,
      id,
      slug,
      country: resolvedCountry,
      status: jobData.status || 'Approved',
      createdAt: validJobTimestamp(jobData.createdAt) || now,
      updatedAt: now,
      applicationsCount: typeof jobData.applicationsCount === 'number' ? jobData.applicationsCount : 0
    };

    if (newJob.status === 'Approved') {
      const publishAt = firstValidJobTimestamp(
        jobData.approvedAt, jobData.verifiedDate, jobData.publishedAt
      ) || now;
      newJob.approvedAt = validJobTimestamp(jobData.approvedAt) || publishAt;
      newJob.verifiedDate = validJobTimestamp(jobData.verifiedDate) || publishAt;
      newJob.publishedAt = validJobTimestamp(jobData.publishedAt) || publishAt;
    }

    if (existingDoc) {
      newJob = JobRepository.applyLocationProtection(newJob, existingDoc);
      if (newJob.status === 'Approved') {
        const publishAt = firstValidJobTimestamp(
          jobData.approvedAt, jobData.verifiedDate, jobData.publishedAt,
          existingDoc.approvedAt, existingDoc.verifiedDate, existingDoc.publishedAt
        ) || now;
        newJob.approvedAt = validJobTimestamp(jobData.approvedAt) || validJobTimestamp(existingDoc.approvedAt) || publishAt;
        newJob.verifiedDate = validJobTimestamp(jobData.verifiedDate) || validJobTimestamp(existingDoc.verifiedDate) || publishAt;
        newJob.publishedAt = validJobTimestamp(jobData.publishedAt) || validJobTimestamp(existingDoc.publishedAt) || publishAt;
      }
    }

    // Generate factual tags and SEO fields centrally for scraper, admin and API-created jobs.
    newJob = applySmartJobMetadata(newJob);

    // Apply appropriate visibility policy based on derived source
    newJob = await JobVisibilityRepository.applyPolicyToJob(newJob);

    const normalized = normalizeMongoJob(newJob);
    await jobsColl.updateOne({ id }, { $set: normalized }, { upsert: true });
    if (normalized.status === 'Approved') await enqueueGoogleIndexingNotification(normalized, 'URL_UPDATED');
    return normalized;
  }

  /**
   * Updates an existing job directly in MongoDB.
   */
  static async update(id: string, updates: any): Promise<any | null> {
    if (process.env.IS_TEST === 'true' || !isMongoConfigured()) {
      const live = Database.getJobs().find((j: any) => j.id === id);
      if (live) {
        if (updates?.status === 'Pending' || (!updates?.status && live.status === 'Pending')) {
          const pendingJob = { ...live, ...withSmartJobMetadata(live, updates), status: 'Pending', updatedAt: new Date().toISOString() };
          Database.deleteJob(id);
          const allPending = Database.getPendingJobs().filter((j: any) => j.id !== id);
          allPending.unshift(pendingJob);
          Database.savePendingJobs(allPending);
          return pendingJob;
        }
        return Database.updateJob(id, withSmartJobMetadata(live, updates));
      }
      const pending = Database.getPendingJobs().find((j: any) => j.id === id);
      if (pending) {
        const safe = { ...updates };
        if (safe.status === 'Approved' && pending.status !== 'Approved') {
          safe.status = pending.status || 'Pending';
        }
        const allPending = Database.getPendingJobs();
        const idx = allPending.findIndex((j: any) => j.id === id);
        if (idx !== -1) {
          allPending[idx] = { ...allPending[idx], ...withSmartJobMetadata(allPending[idx], safe), updatedAt: new Date().toISOString() };
          Database.savePendingJobs(allPending);
          return allPending[idx];
        }
      }
      return null;
    }
    assertMongoAvailable();
    const jobsColl = await getJobsCollection();
    const pendingColl = await getPendingJobsCollection();

    // Prevent overriding MongoDB's immutable _id
    let safeUpdates = { ...updates };
    delete safeUpdates._id;
    safeUpdates.updatedAt = new Date().toISOString();

    const existingLive = await jobsColl.findOne({ id });
    if (existingLive) {
      safeUpdates = withSmartJobMetadata(existingLive, safeUpdates);
      safeUpdates = JobRepository.applyLocationProtection(safeUpdates, existingLive);

      // Demoting a Live job must move it into the Pending collection, not leave a
      // status=Pending record stranded in the Live collection. Hide it from public
      // listings first, persist the full pending copy, then remove the live copy.
      if (safeUpdates.status === 'Pending' || (!safeUpdates.status && existingLive.status === 'Pending')) {
        const pendingDoc = normalizeMongoJob({
          ...existingLive,
          ...safeUpdates,
          id,
          status: 'Pending',
          updatedAt: new Date().toISOString()
        });
        const hiddenLive = await jobsColl.updateOne(
          { id },
          { $set: { status: 'Pending', updatedAt: pendingDoc.updatedAt } }
        );
        if (!hiddenLive?.acknowledged || Number(hiddenLive.matchedCount || 0) < 1) {
          throw new Error(`Could not safely demote live job ${id}; no live record was updated.`);
        }
        try {
          const pendingWrite = await pendingColl.updateOne({ id }, { $set: pendingDoc }, { upsert: true });
          if (!pendingWrite?.acknowledged) throw new Error(`Pending copy for job ${id} was not acknowledged.`);
        } catch (pendingError) {
          // Restore the prior live status if the pending copy could not be saved.
          try {
            await jobsColl.updateOne({ id }, { $set: { status: existingLive.status || 'Approved', updatedAt: existingLive.updatedAt || new Date().toISOString() } });
          } catch (restoreError) {
            console.error(`[JobRepository] Failed to restore live status after pending move failed for ${id}:`, restoreError);
          }
          throw pendingError;
        }
        const liveDelete = await jobsColl.deleteOne({ id });
        if (!liveDelete?.acknowledged || Number(liveDelete.deletedCount || 0) < 1) {
          // The Pending copy is authoritative; leave any remaining Live copy hidden.
          await jobsColl.updateOne({ id }, { $set: { status: 'Pending', updatedAt: pendingDoc.updatedAt } });
          console.warn(`[JobRepository] Pending copy saved for ${id}, but the old Live copy could not be removed; it remains status=Pending.`);
        }
        if ((!existingLive.status || existingLive.status === 'Approved') && existingLive.isExpired !== true) await enqueueGoogleIndexingNotification(existingLive, 'URL_DELETED');
        return pendingDoc;
      }

      const updatedLive = await jobsColl.findOneAndUpdate(
        { id },
        { $set: safeUpdates },
        { returnDocument: 'after' }
      );
      if (updatedLive) {
        const normalizedUpdated = normalizeMongoJob(updatedLive);
        if (isEligibleGoogleIndexingJob(normalizedUpdated)) await enqueueGoogleIndexingNotification(normalizedUpdated, 'URL_UPDATED');
        else if (isEligibleGoogleIndexingJob(existingLive)) await enqueueGoogleIndexingNotification(existingLive, 'URL_DELETED');
        return normalizedUpdated;
      }
    }

    // Fallback: check pending jobs collection
    const existingPending = await pendingColl.findOne({ id });
    if (existingPending) {
      safeUpdates = withSmartJobMetadata(existingPending, safeUpdates);
      safeUpdates = JobRepository.applyLocationProtection(safeUpdates, existingPending);
      // Safeguard: an ordinary update to a pending record must not set status to 'Approved'
      // in the pending collection, preventing orphaned approved records in pending queue.
      // Approval must flow through approvePending() to be published to the live jobs collection.
      if (safeUpdates.status === 'Approved' && existingPending.status !== 'Approved') {
        safeUpdates.status = existingPending.status || 'Pending';
      }
      const updatedPending = await pendingColl.findOneAndUpdate(
        { id },
        { $set: safeUpdates },
        { returnDocument: 'after' }
      );
      return updatedPending ? normalizeMongoJob(updatedPending) : null;
    }

    return null;
  }

  /**
   * Deletes a job from MongoDB (both live jobs and pending queue).
   */
  static async delete(id: string): Promise<boolean> {
    if (process.env.IS_TEST === 'true' || !isMongoConfigured()) {
      Database.deleteJob(id);
      const allPending = Database.getPendingJobs();
      const filtered = allPending.filter((j: any) => j.id !== id);
      Database.savePendingJobs(filtered);
      return true;
    }
    assertMongoAvailable();
    const jobsColl = await getJobsCollection();
    const pendingColl = await getPendingJobsCollection();
    const existingLive = await jobsColl.findOne({ id });

    const [delLive, delPending] = await Promise.all([
      jobsColl.deleteOne({ id }),
      pendingColl.deleteOne({ id })
    ]);
    if (existingLive && (!existingLive.status || existingLive.status === 'Approved') && existingLive.isExpired !== true && ((delLive.deletedCount || 0) > 0)) {
      await enqueueGoogleIndexingNotification(existingLive, 'URL_DELETED');
    }
    return (delLive.deletedCount || 0) > 0 || (delPending.deletedCount || 0) > 0;
  }

  /**
   * Bulk add / ingest jobs directly into MongoDB.
   */
  static async createBatch(
    jobsList: any[],
    autoApprove: boolean = true
  ): Promise<{ inserted: number; updated: number; total: number }> {
    assertMongoAvailable();
    if (!Array.isArray(jobsList) || jobsList.length === 0) {
      const coll = autoApprove ? await getJobsCollection() : await getPendingJobsCollection();
      const count = await coll.countDocuments();
      return { inserted: 0, updated: 0, total: count };
    }

    const coll = autoApprove ? await getJobsCollection() : await getPendingJobsCollection();
    let inserted = 0;
    let updated = 0;
    const now = new Date().toISOString();

    const validJobs = jobsList.filter((j) => j && j.title);
    const existingIds = validJobs.map((j) => j.id).filter(Boolean);

    // Fetch existing documents for this batch only to protect confirmed/manual locations
    const existingDocsMap = new Map<string, any>();
    if (existingIds.length > 0) {
      const existingDocs = await coll.find({ id: { $in: existingIds } }).toArray();
      for (const doc of existingDocs) {
        if (doc && doc.id) {
          existingDocsMap.set(doc.id, doc);
        }
      }
    }

    const batchIds: string[] = [];
    const operations = validJobs.map((j) => {
      const id = j.id || generateJobId();
      batchIds.push(String(id));
      const slug = j.slug || generateJobSlug(j.title, j.city, id);
      let rawDoc: any = {
        ...j,
        id,
        slug,
        status: autoApprove ? 'Approved' : 'Pending',
        createdAt: validJobTimestamp(j.createdAt) || now,
        updatedAt: now
      };

      if (rawDoc.status === 'Approved') {
        const publishAt = firstValidJobTimestamp(
          j.approvedAt, j.verifiedDate, j.publishedAt
        ) || now;
        rawDoc.approvedAt = validJobTimestamp(j.approvedAt) || publishAt;
        rawDoc.verifiedDate = validJobTimestamp(j.verifiedDate) || publishAt;
        rawDoc.publishedAt = validJobTimestamp(j.publishedAt) || publishAt;
      }

      const existingDoc = existingDocsMap.get(id);
      if (existingDoc) {
        rawDoc = JobRepository.applyLocationProtection(rawDoc, existingDoc);
        if (rawDoc.status === 'Approved') {
          const publishAt = firstValidJobTimestamp(
            j.approvedAt, j.verifiedDate, j.publishedAt,
            existingDoc.approvedAt, existingDoc.verifiedDate, existingDoc.publishedAt
          ) || now;
          rawDoc.approvedAt = validJobTimestamp(j.approvedAt) || validJobTimestamp(existingDoc.approvedAt) || publishAt;
          rawDoc.verifiedDate = validJobTimestamp(j.verifiedDate) || validJobTimestamp(existingDoc.verifiedDate) || publishAt;
          rawDoc.publishedAt = validJobTimestamp(j.publishedAt) || validJobTimestamp(existingDoc.publishedAt) || publishAt;
        }
      }

      rawDoc = applySmartJobMetadata(rawDoc);
      const doc = normalizeMongoJob(rawDoc);

      return (async () => {
        // Apply visibility policy before writing
        const withVisibility = await JobVisibilityRepository.applyPolicyToJob(doc);
        return {
          updateOne: {
            filter: { id },
            update: { $set: withVisibility },
            upsert: true
          }
        };
      })();
    });

    if (operations.length > 0) {
      const resolvedOps = await Promise.all(operations);
      const res = await coll.bulkWrite(resolvedOps, { ordered: false });
      inserted = res.upsertedCount || 0;
      updated = res.modifiedCount || 0;
    }

    if (autoApprove && batchIds.length) {
      const publishedJobs = await coll.find({ id: { $in: batchIds } }).toArray();
      await Promise.all(publishedJobs.map((job: any) => enqueueGoogleIndexingNotification(job, 'URL_UPDATED')));
    }
    const total = await coll.countDocuments();
    return { inserted, updated, total };
  }

  /**
   * Alias for createBatch(..., true).
   */
  static async bulkAdd(jobsList: any[], status: string = 'Approved') {
    return this.createBatch(jobsList, status === 'Approved');
  }

  /**
   * Bulk update multiple jobs in MongoDB.
   */
  static async bulkUpdate(jobsList: any[]): Promise<number> {
    assertMongoAvailable();
    if (!Array.isArray(jobsList) || jobsList.length === 0) return 0;
    let count = 0;
    for (const j of jobsList) {
      if (j && j.id) {
        const updated = await this.update(j.id, j);
        if (updated) count++;
      }
    }
    return count;
  }

  /**
   * Bulk delete jobs by ID array directly from MongoDB.
   */
  static async bulkDelete(ids: string[]): Promise<number> {
    assertMongoAvailable();
    if (!Array.isArray(ids) || ids.length === 0) return 0;

    const jobsColl = await getJobsCollection();
    const pendingColl = await getPendingJobsCollection();
    const liveJobsToDelete = await jobsColl.find({ id: { $in: ids }, $or: [{ status: 'Approved' }, { status: { $exists: false } }], isExpired: { $ne: true } }).toArray();

    const [resLive, resPending] = await Promise.all([
      jobsColl.deleteMany({ id: { $in: ids } }),
      pendingColl.deleteMany({ id: { $in: ids } })
    ]);
    await Promise.all(liveJobsToDelete.map((job: any) => enqueueGoogleIndexingNotification(job, 'URL_DELETED')));
    return (resLive.deletedCount || 0) + (resPending.deletedCount || 0);
  }

  // --- PENDING QUEUE OPERATIONS (Direct MongoDB pending_jobs collection) ---

  /**
   * Retrieves pending scraper / user jobs directly from MongoDB pending_jobs.
   */
  static async getPending(filter?: { page?: number; limit?: number; lightweight?: boolean; search?: string; sourceType?: string; submittedByUserId?: string; scraperSourceId?: string; visibility?: string; paidCategory?: string; paymentState?: string }): Promise<any[]> {
    if (process.env.IS_TEST === 'true' || !isMongoConfigured()) {
      const page = Math.max(1, parseInt(String(filter?.page || 1), 10) || 1);
      const rawLimit = parseInt(String(filter?.limit || 200), 10) || 200;
      const limit = Math.min(500, Math.max(1, rawLimit));
      const skip = (page - 1) * limit;
      let fallback = [...Database.getPendingJobs()];
      if (filter?.paidCategory && filter.paidCategory !== 'all') {
        fallback = fallback.filter((j) => matchesPaidJobCategory(j, filter.paidCategory!));
      }
      if (filter?.paymentState && filter.paymentState !== 'all') {
        fallback = fallback.filter((j) => matchesPendingPaymentState(j, filter.paymentState!));
      }
      const total = fallback.length;
      if (filter?.limit) {
        fallback = fallback.slice(skip, skip + limit);
      }
      const totalPages = Math.ceil(total / limit) || 1;
      Object.defineProperty(fallback, 'total', { value: total, enumerable: true });
      Object.defineProperty(fallback, 'page', { value: page, enumerable: true });
      Object.defineProperty(fallback, 'limit', { value: limit, enumerable: true, writable: true });
      Object.defineProperty(fallback, 'totalPages', { value: totalPages, enumerable: true });
      Object.defineProperty(fallback, 'pendingJobs', { value: fallback, enumerable: true });
      return fallback;
    }

    assertMongoAvailable();
    const pendingColl = await getPendingJobsCollection();

    const page = Math.max(1, parseInt(String(filter?.page || 1), 10) || 1);
    const rawLimit = parseInt(String(filter?.limit || 200), 10) || 200;
    const limit = Math.min(500, Math.max(1, rawLimit));
    const skip = (page - 1) * limit;

    const andClauses: any[] = [{ status: 'Pending' }];

    if (filter?.search && filter.search.trim()) {
      const q = filter.search.trim();
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      andClauses.push({
        $or: [
          { title: regex },
          { company: regex },
          { description: regex },
          { tags: regex },
          { city: regex },
          { id: regex }
        ]
      });
    }

    if (filter?.sourceType && filter.sourceType !== 'All') {
      if (filter.sourceType === 'user_posted') {
        andClauses.push({
          isScraped: { $ne: true },
          isAdminCreated: { $ne: true },
          sourceType: { $ne: 'admin_created' }
        });
      } else if (filter.sourceType === 'scraped') {
        andClauses.push({
          $or: [
            { isScraped: true },
            { sourceType: 'scraped' },
            { scraperSourceId: { $exists: true, $ne: '' } }
          ]
        });
      } else if (filter.sourceType === 'admin_created') {
        andClauses.push({
          $or: [
            { isAdminCreated: true },
            { sourceType: 'admin_created' }
          ]
        });
      }
    }

    if (filter?.submittedByUserId && filter.submittedByUserId.trim()) {
      const escapedUser = filter.submittedByUserId.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      andClauses.push({ submittedByUserId: new RegExp(escapedUser, 'i') });
    }

    if (filter?.scraperSourceId && filter.scraperSourceId.trim()) {
      const escapedScraper = filter.scraperSourceId.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      andClauses.push({ scraperSourceId: new RegExp(escapedScraper, 'i') });
    }

    if (filter?.visibility && filter.visibility !== 'All') {
      if (filter.visibility === 'Overrides') {
        andClauses.push({ fieldVisibility: { $exists: true, $nin: [null, {}] } });
      } else if (filter.visibility === 'Default') {
        andClauses.push({
          $or: [
            { fieldVisibility: { $exists: false } },
            { fieldVisibility: null },
            { fieldVisibility: {} }
          ]
        });
      }
    }

    const query = andClauses.length === 1 ? andClauses[0] : { $and: andClauses };
    const hasPaidFilter = Boolean(filter?.paidCategory && filter.paidCategory !== 'all');
    const hasPaymentStateFilter = Boolean(filter?.paymentState && filter.paymentState !== 'all');

    if (hasPaidFilter || hasPaymentStateFilter) {
      let allCursor = pendingColl.find(query, { maxTimeMS: 15000 }).sort({ createdAt: -1 });
      if (typeof (allCursor as any).allowDiskUse === 'function') {
        allCursor = (allCursor as any).allowDiskUse(true);
      }
      const allDocs = await withMongoTimeout(
        allCursor.toArray(),
        20000,
        'getPendingPaidFilterDocs',
        { cursor: allCursor, collection: 'pending_jobs', slowThresholdMs: 500 }
      );
      const matched = (allDocs || [])
        .map(normalizeMongoJob)
        .filter((j: any) => (!hasPaidFilter || matchesPaidJobCategory(j, filter!.paidCategory!)) && (!hasPaymentStateFilter || matchesPendingPaymentState(j, filter!.paymentState!)));
      const total = matched.length;
      const totalPages = Math.ceil(total / limit) || 1;
      const paged = matched.slice(skip, skip + limit);

      Object.defineProperty(paged, 'total', { value: total, enumerable: true });
      Object.defineProperty(paged, 'page', { value: page, enumerable: true });
      Object.defineProperty(paged, 'limit', { value: limit, enumerable: true });
      Object.defineProperty(paged, 'totalPages', { value: totalPages, enumerable: true });
      Object.defineProperty(paged, 'pendingJobs', { value: paged, enumerable: true });
      return paged;
    }

    const total = await withMongoTimeout(
      pendingColl.countDocuments(query, { maxTimeMS: 12000 }),
      15000,
      'getPendingCount',
      { collection: 'pending_jobs', slowThresholdMs: 500 }
    );
    let pendingCursor = pendingColl
      .find(query, { maxTimeMS: 12000 })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);
    if (typeof (pendingCursor as any).allowDiskUse === 'function') {
      pendingCursor = (pendingCursor as any).allowDiskUse(true);
    }
    const docs = await withMongoTimeout(
      pendingCursor.toArray(),
      15000,
      'getPendingDocs',
      { cursor: pendingCursor, collection: 'pending_jobs', slowThresholdMs: 500 }
    );

    const normalized = docs.map(normalizeMongoJob);
    const totalPages = Math.ceil(total / limit) || 1;

    Object.defineProperty(normalized, 'total', { value: total, enumerable: true });
    Object.defineProperty(normalized, 'page', { value: page, enumerable: true });
    Object.defineProperty(normalized, 'limit', { value: limit, enumerable: true });
    Object.defineProperty(normalized, 'totalPages', { value: totalPages, enumerable: true });
    Object.defineProperty(normalized, 'pendingJobs', { value: normalized, enumerable: true });

    return normalized;
  }

  /**
   * Retrieves a single pending job directly by ID from pending_jobs.
   */
  static async getPendingById(id: string): Promise<any | null> {
    if (!id) return null;
    if (!isMongoConfigured()) {
      const job = Database.getPendingJobs().find((j: any) => j.id === id && j.status === 'Pending');
      return job || null;
    }
    assertMongoAvailable();
    const pendingColl = await getPendingJobsCollection();
    const doc = await withMongoTimeout(
      pendingColl.findOne({ id, status: 'Pending' }, { maxTimeMS: 8000 }),
      10000,
      'getPendingById',
      { collection: 'pending_jobs', slowThresholdMs: 500 }
    );
    return doc ? normalizeMongoJob(doc) : null;
  }

  /**
   * Retrieves multiple pending jobs directly by IDs from pending_jobs.
   */
  static async getPendingByIds(ids: string[]): Promise<any[]> {
    if (!Array.isArray(ids) || ids.length === 0) return [];
    if (!isMongoConfigured()) {
      const idsSet = new Set(ids);
      return Database.getPendingJobs().filter((j: any) => idsSet.has(j.id) && j.status === 'Pending');
    }
    assertMongoAvailable();
    const pendingColl = await getPendingJobsCollection();
    const pendingIdsCursor = pendingColl.find({ id: { $in: ids }, status: 'Pending' }, { maxTimeMS: 10000 });
    const docs = await withMongoTimeout(
      pendingIdsCursor.toArray(),
      12000,
      'getPendingByIds',
      { cursor: pendingIdsCursor, collection: 'pending_jobs', slowThresholdMs: 500 }
    );
    return docs.map(normalizeMongoJob);
  }

  /**
   * Performs targeted candidate lookup across Live and Pending jobs collections
   * based on exact identifiers (sourceJobId, URLs) and content signals (company, title tokens).
   * Fail-closed: if MongoDB is configured and any required Live or Pending lookup fails,
   * rejects with a descriptive error rather than returning a partial candidate pool.
   */
  static async findDuplicateCandidates(
    candidateJob: any,
    _deps?: {
      isMongoConfiguredFn?: () => boolean;
      getJobsCollectionFn?: () => Promise<any>;
      getPendingJobsCollectionFn?: () => Promise<any>;
    }
  ): Promise<any[]> {
    if (!candidateJob || typeof candidateJob !== 'object') {
      return [];
    }

    const isMongoCfgFn = _deps?.isMongoConfiguredFn || isMongoConfigured;
    const getJobsCollFn = _deps?.getJobsCollectionFn || getJobsCollection;
    const getPendingCollFn = _deps?.getPendingJobsCollectionFn || getPendingJobsCollection;

    if (!isMongoCfgFn()) {
      const allLive = Database.getJobs();
      const allPending = Database.getPendingJobs();
      return [...allLive, ...allPending];
    }

    if (!_deps?.isMongoConfiguredFn) {
      assertMongoAvailable();
    }

    const candidatePoolMap = new Map<string, any>();
    const jobsColl = await getJobsCollFn();
    const pendingColl = await getPendingCollFn();

    const BATCH_SIZE = 100;
    const MAX_CANDIDATE_SAFETY_THRESHOLD = 5000;

    const consumeCursor = async (cursorOrPromise: any, opts?: { isInternalIdQuery?: boolean }) => {
      let target = cursorOrPromise;
      if (target && typeof target.then === 'function') {
        target = await target;
      }

      if (!target) return;

      // D. Already-materialized array
      if (Array.isArray(target)) {
        for (const doc of target) {
          if (doc && doc.id && !candidatePoolMap.has(doc.id)) {
            candidatePoolMap.set(doc.id, normalizeMongoJob(doc));
            if (candidatePoolMap.size > MAX_CANDIDATE_SAFETY_THRESHOLD) {
              const safetyErr: any = new Error(
                `Duplicate candidate candidate pool safety threshold (${MAX_CANDIDATE_SAFETY_THRESHOLD}) exceeded`
              );
              safetyErr.name = 'MongoDuplicateSafetyThresholdExceeded';
              safetyErr.isDatabaseError = true;
              throw safetyErr;
            }
          }
        }
        return;
      }

      let cursor = target;
      if (cursor && typeof cursor.sort === 'function') {
        try {
          const sorted = cursor.sort({ createdAt: -1, _id: 1 });
          if (
            sorted &&
            (typeof sorted.hasNext === 'function' ||
              typeof sorted.toArray === 'function' ||
              typeof sorted.limit === 'function')
          ) {
            cursor = sorted;
          }
        } catch {
          // keep original cursor if sort throws or returns stub
        }
      }

      if (cursor && typeof cursor.batchSize === 'function') {
        try {
          cursor = cursor.batchSize(BATCH_SIZE);
        } catch {}
      }

      let cursorToClose = cursor;
      let processingErr: any = null;

      try {
        // A. Standard MongoDB cursor with incremental hasNext() and next()
        if (cursor && typeof cursor.hasNext === 'function' && typeof cursor.next === 'function') {
          while (await cursor.hasNext()) {
            const doc = await cursor.next();
            if (doc && doc.id && !candidatePoolMap.has(doc.id)) {
              candidatePoolMap.set(doc.id, normalizeMongoJob(doc));
              if (candidatePoolMap.size > MAX_CANDIDATE_SAFETY_THRESHOLD) {
                const safetyErr: any = new Error(
                  `Duplicate candidate candidate pool safety threshold (${MAX_CANDIDATE_SAFETY_THRESHOLD}) exceeded`
                );
                safetyErr.name = 'MongoDuplicateSafetyThresholdExceeded';
                safetyErr.isDatabaseError = true;
                throw safetyErr;
              }
            }
          }
        }
        // B. Cursor with limit() and toArray() but without incremental iteration
        else if (cursor && typeof cursor.limit === 'function') {
          let docs: any[];
          if (opts?.isInternalIdQuery) {
            docs = typeof cursor.toArray === 'function' ? await cursor.toArray() : [];
          } else {
            const limited = cursor.limit(MAX_CANDIDATE_SAFETY_THRESHOLD + 1);
            if (limited && typeof limited.close === 'function') {
              cursorToClose = limited;
            }
            if (limited && typeof limited.toArray === 'function') {
              docs = await limited.toArray();
            } else {
              const unsupportedErr: any = new Error(
                'Unsupported database cursor: limited cursor does not provide toArray().'
              );
              unsupportedErr.name = 'MongoDuplicateUnsupportedCursorError';
              unsupportedErr.isDatabaseError = true;
              throw unsupportedErr;
            }
          }

          if (!Array.isArray(docs)) {
            const malformedErr: any = new Error('Cursor toArray() did not return an array');
            malformedErr.name = 'MongoDuplicateInvalidCursorResultError';
            malformedErr.isDatabaseError = true;
            throw malformedErr;
          }

          if (docs.length > MAX_CANDIDATE_SAFETY_THRESHOLD) {
            const safetyErr: any = new Error(
              `Duplicate candidate candidate pool safety threshold (${MAX_CANDIDATE_SAFETY_THRESHOLD}) exceeded`
            );
            safetyErr.name = 'MongoDuplicateSafetyThresholdExceeded';
            safetyErr.isDatabaseError = true;
            throw safetyErr;
          }

          for (const doc of docs) {
            if (doc && doc.id && !candidatePoolMap.has(doc.id)) {
              candidatePoolMap.set(doc.id, normalizeMongoJob(doc));
              if (candidatePoolMap.size > MAX_CANDIDATE_SAFETY_THRESHOLD) {
                const safetyErr: any = new Error(
                  `Duplicate candidate candidate pool safety threshold (${MAX_CANDIDATE_SAFETY_THRESHOLD}) exceeded`
                );
                safetyErr.name = 'MongoDuplicateSafetyThresholdExceeded';
                safetyErr.isDatabaseError = true;
                throw safetyErr;
              }
            }
          }
        }
        // C. Cursor with toArray() only and no safe limiting capability, or unsupported shape
        else {
          const unsupportedErr: any = new Error(
            'Unsupported database cursor: cursor provides toArray() without incremental iteration (hasNext/next) or safe retrieval limits (limit). Bounded candidate safety cannot be guaranteed.'
          );
          unsupportedErr.name = 'MongoDuplicateUnsupportedCursorError';
          unsupportedErr.isDatabaseError = true;
          throw unsupportedErr;
        }
      } catch (err: any) {
        processingErr = err;
        throw err;
      } finally {
        let cleanupErr: any = null;
        if (cursorToClose && typeof cursorToClose.close === 'function') {
          try {
            await cursorToClose.close();
          } catch (cErr: any) {
            cleanupErr = cErr;
          }
        }
        if (cleanupErr && !processingErr) {
          throw cleanupErr;
        }
      }
    };

    // 1A. Independent exact internal-ID lookup across Live & Pending collections (unbounded, no $or, no limit)
    const rawCandidateId = candidateJob.id ? String(candidateJob.id).trim() : '';
    if (rawCandidateId) {
      try {
        await Promise.all([
          consumeCursor(jobsColl.find({ id: rawCandidateId }), { isInternalIdQuery: true }),
          consumeCursor(pendingColl.find({ id: rawCandidateId }), { isInternalIdQuery: true })
        ]);
      } catch (err: any) {
        const msg = `Duplicate candidate internal-ID lookup failed across live and pending collections: ${err?.message || err}`;
        console.error(`[JobRepository] ${msg}`);
        const lookupErr: any = new Error(msg);
        lookupErr.name = err?.name || 'MongoDuplicateLookupError';
        lookupErr.isDatabaseError = true;
        lookupErr.cause = err;
        throw lookupErr;
      }
    }

    // 1B. Gather exact external identifier signals (sourceJobId & URLs) across Live & Pending collections
    const exactOrClauses: any[] = [];

    const rawSourceJobId = candidateJob.sourceJobId ? String(candidateJob.sourceJobId).trim() : '';
    if (rawSourceJobId) {
      exactOrClauses.push({ sourceJobId: rawSourceJobId });
    }

    const addUrlVariants = (targetSet: Set<string>, rawVal: any, skipIfGenericPortal: boolean) => {
      if (typeof rawVal !== 'string') return;
      const u = rawVal.trim();
      if (!u || u.length <= 5) return;

      const normalized = normalizeExactJobUrl(u);
      if (!normalized) return;
      if (skipIfGenericPortal && isGenericApplicationPortalUrl(normalized)) return;

      targetSet.add(u);
      targetSet.add(normalized);
      const strippedSlash = u.replace(/\/+$/, '');
      if (strippedSlash) targetSet.add(strippedSlash);
      try {
        const parsedNorm = new URL(normalized);
        if (parsedNorm.pathname.length > 1) {
          targetSet.add(`${parsedNorm.origin}${parsedNorm.pathname}/` + (parsedNorm.search || ''));
        }
      } catch {
        // ignore URL parsing errors
      }
    };

    const distinctSourceUrls = new Set<string>();
    addUrlVariants(distinctSourceUrls, candidateJob.sourceUrl, false);

    const distinctApplyUrls = new Set<string>();
    addUrlVariants(distinctApplyUrls, candidateJob.originalApplyUrl, true);
    addUrlVariants(distinctApplyUrls, candidateJob.applicationUrl, true);

    if (distinctSourceUrls.size > 0) {
      exactOrClauses.push({ sourceUrl: { $in: Array.from(distinctSourceUrls) } });
    }
    if (distinctApplyUrls.size > 0) {
      const applyUrlList = Array.from(distinctApplyUrls);
      exactOrClauses.push(
        { originalApplyUrl: { $in: applyUrlList } },
        { applicationUrl: { $in: applyUrlList } }
      );
    }

    if (exactOrClauses.length > 0) {
      const exactQuery = { $or: exactOrClauses };
      try {
        await Promise.all([
          consumeCursor(jobsColl.find(exactQuery)),
          consumeCursor(pendingColl.find(exactQuery))
        ]);
      } catch (err: any) {
        const msg = `Duplicate candidate exact-match lookup failed across live and pending collections: ${err?.message || err}`;
        console.error(`[JobRepository] ${msg}`);
        const lookupErr: any = new Error(msg);
        lookupErr.name = err?.name || 'MongoDuplicateLookupError';
        lookupErr.isDatabaseError = true;
        lookupErr.cause = err;
        throw lookupErr;
      }
    }

    // 2. Content & Text Signal Queries (Compound & Targeted)
    const company = typeof candidateJob.company === 'string' ? candidateJob.company.trim() : '';
    const title = typeof candidateJob.title === 'string' ? candidateJob.title.trim() : '';

    let companyRegex: RegExp | null = null;
    if (company && company.length >= 2) {
      const escapedCompany = company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      companyRegex = new RegExp(`^${escapedCompany}$`, 'i');
    }

    let titleTokenRegex: RegExp | null = null;
    if (title && title.length >= 3) {
      const titleTokens = title
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w: string) => w.length >= 3 && !['jobs', 'hiring', 'vacancy', 'vacancies', 'required', 'position', 'posts', 'with', 'from', 'each', 'need', 'male', 'female'].includes(w));

      if (titleTokens.length >= 2) {
        const tokenLookaheads = titleTokens.slice(0, 3).map((t: string) => `(?=.*${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`).join('');
        titleTokenRegex = new RegExp(tokenLookaheads, 'i');
      } else if (titleTokens.length === 1 && titleTokens[0].length >= 4) {
        titleTokenRegex = new RegExp(titleTokens[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      }
    }

    const contentQueries: Array<{ query: any }> = [];

    // Priority A: Compound Company + Title Match (Prevents crowding out of old jobs for large employers)
    if (companyRegex && titleTokenRegex) {
      contentQueries.push({ query: { company: companyRegex, title: titleTokenRegex } });
    }

    // Priority B: Cross-Source Title Token Match (Always executed when title tokens exist to catch cross-portal duplicates)
    if (titleTokenRegex) {
      contentQueries.push({ query: { title: titleTokenRegex } });
    }

    // Priority C: Company-Only Fallback (when title tokens are sparse)
    if (companyRegex && !titleTokenRegex) {
      contentQueries.push({ query: { company: companyRegex } });
    }

    for (const { query } of contentQueries) {
      try {
        await Promise.all([
          consumeCursor(jobsColl.find(query)),
          consumeCursor(pendingColl.find(query))
        ]);
      } catch (err: any) {
        const msg = `Duplicate candidate content-match lookup failed across live and pending collections: ${err?.message || err}`;
        console.error(`[JobRepository] ${msg}`);
        const lookupErr: any = new Error(msg);
        lookupErr.name = err?.name || 'MongoDuplicateLookupError';
        lookupErr.isDatabaseError = true;
        lookupErr.cause = err;
        throw lookupErr;
      }
    }

    return Array.from(candidatePoolMap.values());
  }

  /**
   * Adds a job into MongoDB pending_jobs collection.
   */
  static async addPending(jobData: any): Promise<any> {
    assertMongoAvailable();
    const pendingColl = await getPendingJobsCollection();

    const id = jobData.id || generateJobId();
    const slug = jobData.slug || generateJobSlug(jobData.title, jobData.city, id);
    const now = new Date().toISOString();

    const existingPending = await pendingColl.findOne({ id });
    const rawCountry = typeof jobData.country === 'string' ? jobData.country.trim() : '';
    const resolvedCountry = rawCountry || (jobData.country === undefined || jobData.country === null || jobData.country === '' ? 'Pakistan' : jobData.country);

    let pendingDoc: any = {
      ...jobData,
      id,
      slug,
      country: resolvedCountry,
      status: 'Pending',
      createdAt: jobData.createdAt || now,
      updatedAt: now,
      applicationsCount: 0
    };

    if (existingPending) {
      pendingDoc = JobRepository.applyLocationProtection(pendingDoc, existingPending);
    }

    const newPending = normalizeMongoJob(applySmartJobMetadata(pendingDoc));

    await pendingColl.updateOne({ id }, { $set: newPending }, { upsert: true });
    return newPending;
  }

  private static async persistScrapedAtomic(
    target: 'live' | 'pending',
    jobData: any,
    _deps?: {
      isMongoConfiguredFn?: () => boolean;
      getJobsCollectionFn?: () => Promise<any>;
      getPendingJobsCollectionFn?: () => Promise<any>;
      getIdRegistryCollectionFn?: () => Promise<any>;
      applyVisibilityPolicyFn?: (job: any) => Promise<any>;
      maxRetries?: number;
    }
  ): Promise<any> {
    const isMongoCfgFn = _deps?.isMongoConfiguredFn || isMongoConfigured;
    if (!isMongoCfgFn()) {
      throw new Error(
        'Database Configuration Error: MONGODB_URI environment variable is not defined or invalid. Production requires a valid MongoDB connection string.'
      );
    }
    if (!_deps?.isMongoConfiguredFn) {
      assertMongoAvailable();
    }

    const targetColl =
      target === 'live'
        ? (_deps?.getJobsCollectionFn ? await _deps.getJobsCollectionFn() : await getJobsCollection())
        : (_deps?.getPendingJobsCollectionFn
            ? await _deps.getPendingJobsCollectionFn()
            : await getPendingJobsCollection());

    const registryColl = _deps?.getIdRegistryCollectionFn
      ? await _deps.getIdRegistryCollectionFn()
      : (await getMongoDb()).collection('scraper_job_id_registry');

    const usingDefaultCollections = !_deps?.getJobsCollectionFn && !_deps?.getPendingJobsCollectionFn;
    let otherColl: any = null;
    if (target === 'live' && (usingDefaultCollections || _deps?.getPendingJobsCollectionFn)) {
      otherColl = _deps?.getPendingJobsCollectionFn
        ? await _deps.getPendingJobsCollectionFn()
        : await getPendingJobsCollection();
    } else if (target === 'pending' && (usingDefaultCollections || _deps?.getJobsCollectionFn)) {
      otherColl = _deps?.getJobsCollectionFn
        ? await _deps.getJobsCollectionFn()
        : await getJobsCollection();
    }

    const applyVisibilityPolicyFn =
      _deps?.applyVisibilityPolicyFn || ((j: any) => JobVisibilityRepository.applyPolicyToJob(j));
    const maxRetries = Math.max(
      0,
      typeof _deps?.maxRetries === 'number' ? _deps.maxRetries : MAX_SCRAPER_INSERT_RETRIES
    );

    const now = new Date().toISOString();
    const rawCountry = typeof jobData?.country === 'string' ? jobData.country.trim() : '';
    const resolvedCountry =
      rawCountry ||
      (jobData?.country === undefined || jobData?.country === null || jobData?.country === ''
        ? 'Pakistan'
        : jobData.country);

    const attemptedIds = new Set<string>();
    let currentId = jobData?.id ? String(jobData.id).trim() : '';
    if (!currentId) {
      currentId = generateUniqueScrapedRecordId(jobData?.scraperSourceId, attemptedIds);
    }
    let lastCollisionErr: any = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      attemptedIds.add(currentId);
      const resolvedSlug =
        attempt === 0 && jobData?.slug
          ? jobData.slug
          : generateJobSlug(jobData?.title, jobData?.city, currentId);

      let candidateDoc: any = {
        ...jobData,
        id: currentId,
        slug: resolvedSlug,
        country: resolvedCountry,
        status: target === 'live' ? (jobData?.status || 'Approved') : 'Pending',
        createdAt: jobData?.createdAt || now,
        updatedAt: now,
        applicationsCount:
          target === 'live' && typeof jobData?.applicationsCount === 'number'
            ? jobData.applicationsCount
            : 0
      };
      delete candidateDoc._id;
      candidateDoc = applySmartJobMetadata(candidateDoc);

      if (target === 'live') {
        candidateDoc = await applyVisibilityPolicyFn(candidateDoc);
      }

      const normalized = normalizeMongoJob(candidateDoc);

      // 1. Atomically claim ID in registry collection using unique _id index
      try {
        await registryColl.insertOne({ _id: currentId, createdAt: new Date() });
      } catch (err: any) {
        if (isMongoDuplicateKeyError(err)) {
          lastCollisionErr = err;
          if (attempt < maxRetries) {
            currentId = generateUniqueScrapedRecordId(jobData?.scraperSourceId, attemptedIds);
            continue;
          }
          break;
        }
        const regErr: any = new Error(`Registry reservation failed for ID "${currentId}": ${err?.message || err}`);
        regErr.isDatabaseError = true;
        regErr.cause = err;
        throw regErr;
      }

      // 2. Check opposite collection
      if (otherColl && typeof otherColl.findOne === 'function') {
        let crossMatch: any = null;
        try {
          crossMatch = await otherColl.findOne({ id: currentId });
        } catch (err: any) {
          // Ambiguous read error against opposite collection: retain reservation for safety (do not delete registry claim)
          const readErr: any = new Error(`Opposite collection check failed for ID "${currentId}": ${err?.message || err}`);
          readErr.isDatabaseError = true;
          readErr.cause = err;
          throw readErr;
        }
        if (crossMatch) {
          // Confirmed pre-insert collision in opposite collection: safe to release reservation
          try { await registryColl.deleteOne({ _id: currentId }); } catch {}
          lastCollisionErr = new ScraperPersistenceCollisionError(
            `Scraped job ID "${currentId}" already exists in opposite collection.`,
            { attempts: attempt + 1, attemptedIds: Array.from(attemptedIds) }
          );
          if (attempt < maxRetries) {
            currentId = generateUniqueScrapedRecordId(jobData?.scraperSourceId, attemptedIds);
            continue;
          }
          break;
        }
      }

      // 3. Insert into target collection
      try {
        const insertRes = await targetColl.insertOne(normalized);
        if (!insertRes || insertRes.acknowledged !== true || !insertRes.insertedId) {
          // Unacknowledged write is an ambiguous outcome: retain registry reservation for safety (do not delete)
          const unackedErr: any = new Error(
            `MongoDB atomic insert for ${target} scraped job "${currentId}" could not be confirmed.`
          );
          unackedErr.isDatabaseError = true;
          throw unackedErr;
        }
        return normalized;
      } catch (err: any) {
        if (isMongoDuplicateKeyError(err)) {
          // Confirmed duplicate key rejection on target insert: target insert did not succeed, safe to release reservation
          try { await registryColl.deleteOne({ _id: currentId }); } catch {}
          lastCollisionErr = err;
          if (attempt < maxRetries) {
            currentId = generateUniqueScrapedRecordId(jobData?.scraperSourceId, attemptedIds);
            continue;
          }
          break;
        }
        // Ambiguous write error / network timeout / connection interruption:
        // RETAIN registry reservation! Do not delete registry claim. Fail closed.
        throw err;
      }
    }

    throw new ScraperPersistenceCollisionError(
      `Atomic ${target} scraped job insert failed after ${maxRetries + 1} attempts due to persistent ID collisions (last attempted ID: "${currentId}").`,
      {
        attempts: maxRetries + 1,
        attemptedIds: Array.from(attemptedIds),
        cause: lastCollisionErr
      }
    );
  }

  /**
   * Atomically inserts a newly scraped live job without upsert/overwriting any existing record.
   * Retries cleanly on duplicate-key ID collisions with a fresh unique ID & slug.
   */
  static async createScrapedLive(
    jobData: any,
    _deps?: {
      isMongoConfiguredFn?: () => boolean;
      getIdRegistryCollectionFn?: () => Promise<any>;
      getJobsCollectionFn?: () => Promise<any>;
      getPendingJobsCollectionFn?: () => Promise<any>;
      applyVisibilityPolicyFn?: (job: any) => Promise<any>;
      maxRetries?: number;
    }
  ): Promise<any> {
    return this.persistScrapedAtomic('live', jobData, _deps);
  }

  /**
   * Atomically inserts a newly scraped pending job without upsert/overwriting any existing record.
   * Retries cleanly on duplicate-key ID collisions with a fresh unique ID & slug.
   */
  static async addScrapedPending(
    jobData: any,
    _deps?: {
      isMongoConfiguredFn?: () => boolean;
      getIdRegistryCollectionFn?: () => Promise<any>;
      getJobsCollectionFn?: () => Promise<any>;
      getPendingJobsCollectionFn?: () => Promise<any>;
      applyVisibilityPolicyFn?: (job: any) => Promise<any>;
      maxRetries?: number;
    }
  ): Promise<any> {
    return this.persistScrapedAtomic('pending', jobData, _deps);
  }

  /**
   * Adds a batch of pending jobs directly into MongoDB pending_jobs.
   */
  static async addPendingBatch(jobsList: any[]): Promise<{ inserted: number; updated: number; total: number }> {
    return this.createBatch(jobsList, false);
  }

  /**
   * Atomically approves a pending job:
   * 1. Checks whether a live record already exists with the same internal ID; rejects conflicting records without overwriting.
   * 2. Preserves existing live application fields on safe idempotent retry of the same logical record.
   * 3. Requires explicit MongoDB write confirmation (acknowledged === true && (matchedCount > 0 || upsertedCount > 0))
   *    before removing the pending record.
   */
  static async approvePending(
    id: string,
    _deps?: {
      isMongoConfiguredFn?: () => boolean;
      getPendingJobsCollectionFn?: () => Promise<any>;
      getJobsCollectionFn?: () => Promise<any>;
      applyVisibilityPolicyFn?: (job: any) => Promise<any>;
    }
  ): Promise<any | null> {
    const isMongoCfgFn = _deps?.isMongoConfiguredFn || isMongoConfigured;
    if (!isMongoCfgFn()) {
      return Database.approvePendingJob(id);
    }
    if (!_deps?.isMongoConfiguredFn) {
      assertMongoAvailable();
    }
    const pendingColl = _deps?.getPendingJobsCollectionFn
      ? await _deps.getPendingJobsCollectionFn()
      : await getPendingJobsCollection();
    const jobsColl = _deps?.getJobsCollectionFn
      ? await _deps.getJobsCollectionFn()
      : await getJobsCollection();
    const applyPolicyFn =
      _deps?.applyVisibilityPolicyFn ||
      ((job: any) => JobVisibilityRepository.applyPolicyToJob(job));

    const pendingDoc = await pendingColl.findOne({ id });
    if (!pendingDoc) {
      // Check if it was already in jobs
      const existing = await jobsColl.findOne({ id });
      if (existing) {
        const existingMetadata = applySmartJobMetadata(existing);
        const updated = await jobsColl.findOneAndUpdate(
          { id },
          {
            $set: {
              tags: existingMetadata.tags,
              tagMode: existingMetadata.tagMode,
              seoMode: existingMetadata.seoMode,
              seoTitle: existingMetadata.seoTitle,
              seoDescription: existingMetadata.seoDescription,
              seoKeywords: existingMetadata.seoKeywords,
              status: 'Approved',
              approvedAt: firstValidJobTimestamp(existing.approvedAt, existing.verifiedDate, existing.publishedAt) || new Date().toISOString(),
              verifiedDate: firstValidJobTimestamp(existing.verifiedDate, existing.approvedAt, existing.publishedAt) || new Date().toISOString(),
              publishedAt: firstValidJobTimestamp(existing.publishedAt, existing.approvedAt, existing.verifiedDate) || new Date().toISOString()
            }
          },
          { returnDocument: 'after' }
        );
        if (!updated) return null;
        const normalizedUpdated = normalizeMongoJob(updated);
        await enqueueGoogleIndexingNotification(normalizedUpdated, 'URL_UPDATED');
        return normalizedUpdated;
      }
      return null;
    }

    const now = new Date().toISOString();
    const existingLive = await jobsColl.findOne({ id });
    const { _id: _pendingMongoId, ...pendingWithoutMongoId } = pendingDoc;

    let rawApproved: any;
    let writeResult: any;

    if (existingLive) {
      if (!isSameLogicalJobRecord(pendingDoc, existingLive)) {
        throw new JobApprovalConflictError(
          `Approval conflict: existing live job "${id}" ("${existingLive.title || 'Unknown'}" at "${existingLive.company || 'Unknown'}") does not match pending record ("${pendingDoc.title || 'Unknown'}" at "${pendingDoc.company || 'Unknown'}"). Pending record preserved.`
        );
      }

      const { _id: _liveMongoId, ...liveWithoutMongoId } = existingLive;
      const existingAppCount =
        typeof existingLive.applicationsCount === 'number' ? existingLive.applicationsCount : 0;
      const pendingAppCount =
        typeof pendingDoc.applicationsCount === 'number' ? pendingDoc.applicationsCount : 0;

      rawApproved = {
        ...pendingWithoutMongoId,
        ...liveWithoutMongoId,
        id,
        status: 'Approved',
        approvedAt: firstValidJobTimestamp(existingLive.approvedAt, existingLive.verifiedDate, existingLive.publishedAt) || now,
        verifiedDate: firstValidJobTimestamp(existingLive.verifiedDate, existingLive.approvedAt, existingLive.publishedAt) || now,
        publishedAt: firstValidJobTimestamp(existingLive.publishedAt, existingLive.approvedAt, existingLive.verifiedDate) || now,
        updatedAt: now,
        applicationsCount: Math.max(existingAppCount, pendingAppCount)
      };

      if (existingLive.applications !== undefined) {
        rawApproved.applications = existingLive.applications;
      }
      if (existingLive.applicants !== undefined) {
        rawApproved.applicants = existingLive.applicants;
      }
      if (existingLive.applicationHistory !== undefined) {
        rawApproved.applicationHistory = existingLive.applicationHistory;
      }

      rawApproved = JobRepository.applyLocationProtection(rawApproved, existingLive);
      rawApproved = applySmartJobMetadata(rawApproved);
      rawApproved = await applyPolicyFn(rawApproved);
      const approvedJob = normalizeMongoJob(rawApproved);

      writeResult = await jobsColl.updateOne({ id }, { $set: approvedJob });

      const isConfirmed = Boolean(
        writeResult &&
        writeResult.acknowledged === true &&
        ((typeof writeResult.matchedCount === 'number' && writeResult.matchedCount > 0) ||
          (typeof writeResult.upsertedCount === 'number' && writeResult.upsertedCount > 0))
      );

      if (!isConfirmed) {
        throw new Error(
          `Live job update could not be confirmed by MongoDB for pending job "${id}". Pending record preserved.`
        );
      }

      await pendingColl.deleteOne({ id });
      await enqueueGoogleIndexingNotification(approvedJob, 'URL_UPDATED');
      return approvedJob;
    }

    rawApproved = {
      ...pendingWithoutMongoId,
      id,
      status: 'Approved',
      approvedAt: now,
      verifiedDate: now,
      publishedAt: now,
      updatedAt: now
    };

    // Generate metadata for legacy pending jobs before they become publicly visible.
    rawApproved = applySmartJobMetadata(rawApproved);
    // Apply visibility policy (merging defaults with any existing overrides)
    rawApproved = await applyPolicyFn(rawApproved);

    const approvedJob = normalizeMongoJob(rawApproved);

    // Write to live jobs collection FIRST before deleting from pending collection
    writeResult = await jobsColl.updateOne({ id }, { $set: approvedJob }, { upsert: true });

    const isLiveWriteConfirmed = Boolean(
      writeResult &&
      writeResult.acknowledged === true &&
      ((typeof writeResult.matchedCount === 'number' && writeResult.matchedCount > 0) ||
        (typeof writeResult.upsertedCount === 'number' && writeResult.upsertedCount > 0))
    );

    if (!isLiveWriteConfirmed) {
      throw new Error(
        `Live job write could not be confirmed by MongoDB for pending job "${id}". Pending record preserved.`
      );
    }

    // Only after explicitly confirmed live write succeeds, remove from pending collection
    await pendingColl.deleteOne({ id });
    await enqueueGoogleIndexingNotification(approvedJob, 'URL_UPDATED');

    return approvedJob;
  }

  /**
   * Returns a user's own submissions, including rejected records retained in pending_jobs.
   * Ownership is always matched against the authenticated user ID.
   */
  static async getUserSubmissions(userId: string): Promise<any[]> {
    const safeUserId = String(userId || '').trim();
    if (!safeUserId) return [];
    if (!isMongoConfigured()) {
      return Database.getPendingJobs().filter((job: any) =>
        String(job.submittedByUserId || '') === safeUserId
      );
    }
    assertMongoAvailable();
    const pendingColl = await getPendingJobsCollection();
    const docs = await withMongoTimeout(
      pendingColl.find({ submittedByUserId: safeUserId }).sort({ updatedAt: -1 }).limit(200).toArray(),
      30000,
      'getUserSubmissions'
    );
    return docs.map(normalizeMongoJob);
  }

  /**
   * Reopens a rejected user-owned submission after validating its resubmission limit.
   * The previous rejection is appended to immutable moderation history before status changes.
   */
  static async resubmitRejectedPending(
    id: string,
    userId: string,
    updates: Record<string, any>,
    maxAttempts: number
  ): Promise<{ job: any | null; reason?: 'not_found' | 'not_rejected' | 'limit_reached' }> {
    const safeId = String(id || '').trim();
    const safeUserId = String(userId || '').trim();
    const safeMaxAttempts = Math.max(0, Math.min(20, Math.floor(Number(maxAttempts) || 0)));
    if (!safeId || !safeUserId) return { job: null, reason: 'not_found' };
    const safeUpdates = { ...updates };
    for (const key of ['id', '_id', 'submittedByUserId', 'sourceType', 'status', 'moderationHistory', 'resubmissionCount', 'rejectionReason']) delete safeUpdates[key];
    if (!isMongoConfigured()) {
      const pending = Database.getPendingJobs();
      const index = pending.findIndex((job: any) => job.id === safeId && String(job.submittedByUserId || '') === safeUserId);
      if (index < 0) return { job: null, reason: 'not_found' };
      const existing = pending[index];
      if (existing.status !== 'Rejected') return { job: null, reason: 'not_rejected' };
      const attempts = Number(existing.resubmissionCount || 0);
      if (attempts >= safeMaxAttempts) return { job: null, reason: 'limit_reached' };
      const now = new Date().toISOString();
      const history = Array.isArray(existing.moderationHistory) ? existing.moderationHistory : [];
      const metadataUpdates = withSmartJobMetadata(existing, safeUpdates);
      pending[index] = {
        ...existing, ...metadataUpdates, id: existing.id, submittedByUserId: safeUserId,
        status: 'Pending', rejectionReason: '', resubmissionCount: attempts + 1,
        moderationHistory: [...history, { action: 'resubmitted', reason: existing.rejectionReason || '', at: now, attempt: attempts + 1, submittedByUserId: safeUserId }],
        updatedAt: now, resubmittedAt: now
      };
      Database.savePendingJobs(pending);
      return { job: pending[index] };
    }
    assertMongoAvailable();
    const pendingColl = await getPendingJobsCollection();
    const existing = await pendingColl.findOne({ id: safeId, submittedByUserId: safeUserId, status: 'Rejected' });
    if (!existing) {
      const owned = await pendingColl.findOne({ id: safeId, submittedByUserId: safeUserId });
      return { job: null, reason: owned ? 'not_rejected' : 'not_found' };
    }
    const attempts = Number(existing.resubmissionCount || 0);
    if (attempts >= safeMaxAttempts) return { job: null, reason: 'limit_reached' };
    const metadataUpdates = withSmartJobMetadata(existing, safeUpdates);
    const now = new Date().toISOString();
    const historyEntry = {
      action: 'resubmitted',
      reason: String(existing.rejectionReason || ''),
      rejectedAt: existing.rejectedAt || null,
      at: now,
      attempt: attempts + 1,
      submittedByUserId: safeUserId
    };
    const result = await pendingColl.findOneAndUpdate(
      {
        id: safeId,
        submittedByUserId: safeUserId,
        status: 'Rejected',
        $or: [
          { resubmissionCount: { $lt: safeMaxAttempts } },
          { resubmissionCount: { $in: [null] } }
        ]
      },
      {
        $set: { ...metadataUpdates, status: 'Pending', rejectionReason: '', resubmissionCount: attempts + 1, resubmittedAt: now, updatedAt: now },
        $push: { moderationHistory: historyEntry }
      } as any,
      { returnDocument: 'after' }
    );
    if (!result) {
      const latest = await pendingColl.findOne({ id: safeId, submittedByUserId: safeUserId });
      return { job: null, reason: Number(latest?.resubmissionCount || 0) >= safeMaxAttempts ? 'limit_reached' : 'not_rejected' };
    }
    return { job: normalizeMongoJob(result) };
  }

  /**
   * Rejects a pending job in MongoDB.
   */
  static async rejectPending(
    id: string,
    reason?: string,
    actor: { name?: string; role?: string } = {}
  ): Promise<boolean> {
    const now = new Date().toISOString();
    const rejectionReason = String(reason || 'Rejected by administrator').trim().slice(0, 4000);
    const historyEntry = {
      action: 'rejected',
      reason: rejectionReason,
      at: now,
      actorName: String(actor.name || 'Administrator').slice(0, 120),
      actorRole: String(actor.role || 'Job Moderator').slice(0, 80)
    };

    if (!isMongoConfigured()) {
      const pending = Database.getPendingJobs();
      const index = pending.findIndex((job: any) => String(job.id) === String(id) && job.status === 'Pending');
      if (index < 0) return false;
      const existing = pending[index];
      const history = Array.isArray(existing.moderationHistory) ? existing.moderationHistory : [];
      pending[index] = {
        ...existing,
        status: 'Rejected',
        rejectionReason,
        rejectedAt: now,
        updatedAt: now,
        moderationHistory: [...history, historyEntry]
      };
      Database.savePendingJobs(pending);
      return true;
    }

    assertMongoAvailable();
    const pendingColl = await getPendingJobsCollection();
    const res = await pendingColl.updateOne(
      { id, status: 'Pending' },
      {
        $set: {
          status: 'Rejected',
          rejectionReason,
          rejectedAt: now,
          updatedAt: now
        },
        $push: { moderationHistory: historyEntry }
      } as any
    );
    return res.matchedCount > 0;
  }

  /**
   * Bulk approves pending jobs:
   * Moves each from pending_jobs into jobs collection with status 'Approved'.
   * Returns exact success/failure counts and per-ID errors.
   */
  static async bulkApprovePending(ids: string[]): Promise<{
    successCount: number;
    failureCount: number;
    errors: { id: string; error: string }[];
    approvedJobs: any[];
  }> {
    if (!isMongoConfigured()) {
      const approvedJobs: any[] = [];
      const errors: { id: string; error: string }[] = [];
      for (const id of ids) {
        try {
          const approved = Database.approvePendingJob(id);
          if (approved) {
            approvedJobs.push(approved);
          } else {
            errors.push({ id, error: `Pending job with ID "${id}" could not be found or processed.` });
          }
        } catch (err: any) {
          errors.push({ id, error: err.message || `Error approving job "${id}".` });
        }
      }
      return {
        successCount: approvedJobs.length,
        failureCount: errors.length,
        errors,
        approvedJobs
      };
    }
    assertMongoAvailable();
    const approvedJobs: any[] = [];
    const errors: { id: string; error: string }[] = [];

    for (const id of ids) {
      try {
        const approved = await this.approvePending(id);
        if (approved) {
          approvedJobs.push(approved);
        } else {
          errors.push({ id, error: `Pending job with ID "${id}" could not be found or processed.` });
        }
      } catch (err: any) {
        errors.push({ id, error: err.message || `Error approving job "${id}".` });
      }
    }

    return {
      successCount: approvedJobs.length,
      failureCount: errors.length,
      errors,
      approvedJobs
    };
  }

  /**
   * Bulk rejects pending jobs:
   * Sets status to 'Rejected' with timestamp and optional reason.
   * Returns exact success/failure counts and per-ID errors.
   */
  static async bulkRejectPending(
    ids: string[],
    reason?: string,
    actor: { name?: string; role?: string } = {}
  ): Promise<{
    successCount: number;
    failureCount: number;
    errors: { id: string; error: string }[];
  }> {
    let successCount = 0;
    const errors: { id: string; error: string }[] = [];
    for (const id of ids) {
      try {
        // Reuse the same status guard and history writer for single and bulk rejection.
        const rejected = await this.rejectPending(id, reason, actor);
        if (rejected) {
          successCount++;
        } else {
          errors.push({ id, error: `Pending job with ID "${id}" could not be found or marked rejected.` });
        }
      } catch (err: any) {
        errors.push({ id, error: err.message || `Error rejecting job "${id}".` });
      }
    }
    return { successCount, failureCount: errors.length, errors };
  }

  /**
   * Bulk deletes duplicate jobs directly from pending_jobs (and jobs if present).
   * Operates strictly on duplicate IDs (verifying isDuplicate === true) without touching originals.
   */
  static async bulkDeleteDuplicates(ids: string[]): Promise<{
    successCount: number;
    failureCount: number;
    errors: { id: string; error: string }[];
  }> {
    if (!isMongoConfigured()) {
      const pending = Database.getPendingJobs();
      let successCount = 0;
      const errors: { id: string; error: string }[] = [];
      const idsSet = new Set(ids);
      const remaining: any[] = [];

      for (const job of pending) {
        if (idsSet.has(job.id)) {
          const isDuplicate = Boolean(
            job.isDuplicate === true ||
            job.duplicateOfJobId ||
            job.duplicateMatchedJob ||
            job.duplicateWarning ||
            job.duplicateScore ||
            job.duplicateMatchReason ||
            job.duplicateCategory ||
            (typeof job.description === 'string' && job.description.toLowerCase().includes('duplicate'))
          );

          if (!isDuplicate) {
            errors.push({ id: job.id, error: `Job "${job.id}" is not marked as a duplicate in local queue. Deletion blocked to preserve original.` });
            remaining.push(job);
            continue;
          }

          successCount++;
        } else {
          remaining.push(job);
        }
      }

      for (const id of ids) {
        if (!pending.some((j: any) => j.id === id)) {
          errors.push({ id, error: `Duplicate job with ID "${id}" was not found in pending queue.` });
        }
      }

      Database.savePendingJobs(remaining);
      return { successCount, failureCount: errors.length, errors };
    }

    assertMongoAvailable();
    const pendingColl = await getPendingJobsCollection();
    let successCount = 0;
    const errors: { id: string; error: string }[] = [];

    for (const id of ids) {
      try {
        const doc = await pendingColl.findOne({ id });
        if (!doc) {
          errors.push({ id, error: `Duplicate job with ID "${id}" was not found in pending queue.` });
          continue;
        }

        const isDuplicate = Boolean(
          doc.isDuplicate === true ||
          doc.duplicateOfJobId ||
          doc.duplicateMatchedJob ||
          doc.duplicateWarning ||
          doc.duplicateScore ||
          doc.duplicateMatchReason ||
          doc.duplicateCategory ||
          (typeof doc.description === 'string' && doc.description.toLowerCase().includes('duplicate'))
        );

        if (!isDuplicate) {
          errors.push({ id, error: `Job "${id}" is not marked as a duplicate in MongoDB. Deletion blocked to preserve original.` });
          continue;
        }

        const res = await pendingColl.deleteOne({ id });
        if (res.deletedCount && res.deletedCount > 0) {
          successCount++;
        } else {
          errors.push({ id, error: `Failed to delete duplicate job "${id}".` });
        }
      } catch (err: any) {
        errors.push({ id, error: err.message || `Failed to delete duplicate job "${id}".` });
      }
    }

    return {
      successCount,
      failureCount: errors.length,
      errors
    };
  }

  /**
   * Keep Original + Delete Duplicates:
   * The original job remains active and untouched.
   * The selected duplicate jobs (verified isDuplicate === true) are deleted from MongoDB pending queue.
   * Never deletes original jobs.
   */
  static async keepOriginalAndDeleteDuplicates(duplicateIds: string[]): Promise<{
    successCount: number;
    failureCount: number;
    errors: { id: string; error: string }[];
  }> {
    if (!isMongoConfigured()) {
      const pending = Database.getPendingJobs();
      let successCount = 0;
      const errors: { id: string; error: string }[] = [];
      const idsSet = new Set(duplicateIds);
      const remaining: any[] = [];

      for (const job of pending) {
        if (idsSet.has(job.id)) {
          const isDuplicate = Boolean(
            job.isDuplicate === true ||
            job.duplicateOfJobId ||
            job.duplicateMatchedJob ||
            job.duplicateWarning ||
            job.duplicateScore ||
            job.duplicateMatchReason ||
            job.duplicateCategory ||
            (typeof job.description === 'string' && job.description.toLowerCase().includes('duplicate'))
          );

          if (!isDuplicate) {
            errors.push({ id: job.id, error: `Job "${job.id}" is not verified as a duplicate in local queue. Operation blocked to protect original.` });
            remaining.push(job);
            continue;
          }

          const originalId = job.duplicateOfJobId || job.duplicateMatchedJob?.id;
          if (originalId && originalId === job.id) {
            errors.push({ id: job.id, error: `Target duplicate ID is identical to original ID (${job.id}). Operation blocked to preserve original.` });
            remaining.push(job);
            continue;
          }

          successCount++;
        } else {
          remaining.push(job);
        }
      }

      for (const id of duplicateIds) {
        if (!pending.some((j: any) => j.id === id)) {
          errors.push({ id, error: `Duplicate job "${id}" was not found in pending queue.` });
        }
      }

      Database.savePendingJobs(remaining);
      return { successCount, failureCount: errors.length, errors };
    }

    assertMongoAvailable();
    const pendingColl = await getPendingJobsCollection();
    let successCount = 0;
    const errors: { id: string; error: string }[] = [];

    for (const dupId of duplicateIds) {
      try {
        const dupDoc = await pendingColl.findOne({ id: dupId });
        if (!dupDoc) {
          errors.push({ id: dupId, error: `Duplicate job "${dupId}" was not found in pending queue.` });
          continue;
        }

        const isDuplicate = Boolean(
          dupDoc.isDuplicate === true ||
          dupDoc.duplicateOfJobId ||
          dupDoc.duplicateMatchedJob ||
          dupDoc.duplicateWarning ||
          dupDoc.duplicateScore ||
          dupDoc.duplicateMatchReason ||
          dupDoc.duplicateCategory ||
          (typeof dupDoc.description === 'string' && dupDoc.description.toLowerCase().includes('duplicate'))
        );

        if (!isDuplicate) {
          errors.push({ id: dupId, error: `Job "${dupId}" is not verified as a duplicate in MongoDB. Operation blocked to protect original.` });
          continue;
        }

        const originalId = dupDoc.duplicateOfJobId || dupDoc.duplicateMatchedJob?.id;
        if (originalId && originalId === dupId) {
          errors.push({ id: dupId, error: `Target duplicate ID is identical to original ID (${dupId}). Operation blocked to preserve original.` });
          continue;
        }

        // Delete duplicate record only. Original is untouched and preserved.
        const delRes = await pendingColl.deleteOne({ id: dupId });
        if (delRes.deletedCount && delRes.deletedCount > 0) {
          successCount++;
        } else {
          errors.push({ id: dupId, error: `Failed to remove duplicate job "${dupId}".` });
        }
      } catch (err: any) {
        errors.push({ id: dupId, error: err.message || `Error preserving original and deleting duplicate "${dupId}".` });
      }
    }

    return {
      successCount,
      failureCount: errors.length,
      errors
    };
  }

  /**
   * Overwrite Original:
   * Selected duplicate's content replaces the original job's content in the live jobs collection.
   * Original's unique ID and creation metadata are preserved.
   * The duplicate is then deleted from the pending queue.
   * Never deletes the original.
   */
  static async overwriteOriginalWithDuplicates(duplicateIds: string[]): Promise<{
    successCount: number;
    failureCount: number;
    errors: { id: string; error: string }[];
  }> {
    if (!isMongoConfigured()) {
      const pending = Database.getPendingJobs();
      let successCount = 0;
      const errors: { id: string; error: string }[] = [];
      const remainingPending: any[] = [];
      const idsSet = new Set(duplicateIds);

      for (const dupJob of pending) {
        if (idsSet.has(dupJob.id)) {
          const isDuplicate = Boolean(
            dupJob.isDuplicate === true ||
            dupJob.duplicateOfJobId ||
            dupJob.duplicateMatchedJob ||
            dupJob.duplicateWarning ||
            dupJob.duplicateScore ||
            dupJob.duplicateMatchReason ||
            dupJob.duplicateCategory ||
            (typeof dupJob.description === 'string' && dupJob.description.toLowerCase().includes('duplicate'))
          );

          if (!isDuplicate) {
            errors.push({ id: dupJob.id, error: `Job "${dupJob.id}" is not a duplicate. Cannot overwrite original.` });
            remainingPending.push(dupJob);
            continue;
          }

          const originalId = dupJob.duplicateOfJobId || dupJob.duplicateMatchedJob?.id;
          if (!originalId) {
            errors.push({ id: dupJob.id, error: `No original job linked to duplicate "${dupJob.id}". Cannot overwrite.` });
            remainingPending.push(dupJob);
            continue;
          }

          const originalJob = Database.getJobById(originalId);
          if (!originalJob) {
            errors.push({ id: dupJob.id, error: `Linked original job "${originalId}" was not found in live listings.` });
            remainingPending.push(dupJob);
            continue;
          }

          const now = new Date().toISOString();
          const { id: _ignoredId, isDuplicate: _ignoredDup, duplicateOfJobId: _ignoredDupOf, ...replacementData } = dupJob;
          Database.updateJob(originalId, {
            ...originalJob,
            ...replacementData,
            id: originalId,
            updatedAt: now,
            status: 'Approved',
            isDuplicate: false
          });
          successCount++;
        } else {
          remainingPending.push(dupJob);
        }
      }

      for (const id of duplicateIds) {
        if (!pending.some((j: any) => j.id === id)) {
          errors.push({ id, error: `Duplicate job "${id}" was not found in pending queue.` });
        }
      }

      Database.savePendingJobs(remainingPending);
      return { successCount, failureCount: errors.length, errors };
    }

    assertMongoAvailable();
    const pendingColl = await getPendingJobsCollection();
    const jobsColl = await getJobsCollection();
    let successCount = 0;
    const errors: { id: string; error: string }[] = [];

    for (const dupId of duplicateIds) {
      try {
        const dupDoc = await pendingColl.findOne({ id: dupId });
        if (!dupDoc) {
          errors.push({ id: dupId, error: `Duplicate job "${dupId}" was not found in pending queue.` });
          continue;
        }

        const isDuplicate = Boolean(
          dupDoc.isDuplicate === true ||
          dupDoc.duplicateOfJobId ||
          dupDoc.duplicateMatchedJob ||
          dupDoc.duplicateWarning ||
          dupDoc.duplicateScore ||
          dupDoc.duplicateMatchReason ||
          dupDoc.duplicateCategory ||
          (typeof dupDoc.description === 'string' && dupDoc.description.toLowerCase().includes('duplicate'))
        );

        if (!isDuplicate) {
          errors.push({ id: dupId, error: `Job "${dupId}" is not a duplicate. Cannot overwrite original.` });
          continue;
        }

        const originalId = dupDoc.duplicateOfJobId || dupDoc.duplicateMatchedJob?.id;
        if (!originalId) {
          errors.push({ id: dupId, error: `No original job linked to duplicate "${dupId}". Cannot overwrite.` });
          continue;
        }

        if (originalId === dupId) {
          errors.push({ id: dupId, error: `Duplicate ID and original ID are identical (${dupId}). Operation aborted.` });
          continue;
        }

        const originalDoc = await jobsColl.findOne({ id: originalId });
        if (!originalDoc) {
          errors.push({ id: dupId, error: `Linked original job "${originalId}" was not found in live listings.` });
          continue;
        }

        const now = new Date().toISOString();
        const {
          _id,
          id: _ignoredId,
          createdAt: _ignoredCreatedAt,
          applicationsCount: _ignoredAppsCount,
          isDuplicate: _ignoredDup,
          duplicateOfJobId: _ignoredDupOf,
          duplicateMatchedJob: _ignoredMatchedJob,
          ...replacementData
        } = dupDoc;

        const updatedOriginal = {
          ...originalDoc,
          ...replacementData,
          id: originalId, // Always keep original ID
          createdAt: originalDoc.createdAt || now,
          updatedAt: now,
          status: 'Approved',
          verifiedDate: now,
          isDuplicate: false
        };
        delete updatedOriginal._id;

        // Atomically replace the original doc with updated data
        await jobsColl.replaceOne({ id: originalId }, updatedOriginal);

        // Delete duplicate from pending queue
        await pendingColl.deleteOne({ id: dupId });
        successCount++;
      } catch (err: any) {
        errors.push({ id: dupId, error: err.message || `Error overwriting original with duplicate "${dupId}".` });
      }
    }

    return {
      successCount,
      failureCount: errors.length,
      errors
    };
  }

  /**
   * Scans approved live jobs and moves any that have reached portal expiry to 'Expired' status.
   * STRICT POLICY:
   * - Preserves the REAL source application deadline in `deadlineDate`.
   * - Never modifies the source deadline.
   * - Uses admin-configurable portal expiry offset (0 / +1 / +2 days).
   * - Expired jobs remain stored in the database for admin review.
   */
  static async scanAndExpireDueJobs(offsetDays: number = 1): Promise<{ expiredCount: number; expiredJobIds: string[] }> {
    assertMongoAvailable();
    const jobsColl = await getJobsCollection();
    const safeOffsetDays = Math.max(0, Math.min(2, offsetDays));

    const activeJobs = await jobsColl.find({
      isSuspended: { $ne: true },
      $or: [
        { status: 'Approved' },
        { status: { $exists: false } }
      ],
      $and: [
        { isExpired: { $ne: true } },
        {
          $or: [
            { deadlineDate: { $exists: true, $ne: '' } },
            { deadline: { $exists: true, $ne: '' } },
            { closingDeadline: { $exists: true, $ne: '' } }
          ]
        }
      ]
    }).toArray();

    const expiredJobIds: string[] = [];
    const expiredJobsForIndexing: any[] = [];
    const now = new Date().toISOString();

    for (const job of activeJobs) {
      if (checkJobExpired(job, safeOffsetDays)) {
        expiredJobIds.push(job.id);
        expiredJobsForIndexing.push(job);
      }
    }

    if (expiredJobIds.length > 0) {
      await jobsColl.updateMany(
        { id: { $in: expiredJobIds } },
        {
          $set: {
            status: 'Expired',
            isExpired: true,
            expiredAt: now,
            updatedAt: now
          }
        }
      );
      console.log(`[JobRepository] Moved ${expiredJobIds.length} jobs to Expired status (offset: +${safeOffsetDays} days). Deadlines preserved.`);
      await Promise.all(expiredJobsForIndexing.map((job: any) => enqueueGoogleIndexingNotification(job, 'URL_DELETED')));
    }

    return {
      expiredCount: expiredJobIds.length,
      expiredJobIds
    };
  }

  /**
   * Restores an Expired job back to Live ('Approved') status.
   * Preserves the original `deadlineDate` untouched.
   */
  static async restoreJobToLive(id: string): Promise<any | null> {
    assertMongoAvailable();
    const jobsColl = await getJobsCollection();
    const now = new Date().toISOString();

    const existing = await jobsColl.findOne({ id });
    if (!existing) return null;

    const res = await jobsColl.findOneAndUpdate(
      { id },
      {
        $set: {
          status: 'Approved',
          isExpired: false,
          restoredAt: now,
          updatedAt: now
        },
        $unset: {
          expiredAt: ''
        }
      },
      { returnDocument: 'after', projection: { _id: 0 } }
    );

    if (!res) return null;
    const restoredJob = normalizeMongoJob(res);
    await enqueueGoogleIndexingNotification(restoredJob, 'URL_UPDATED');
    return restoredJob;
  }

  /**
   * Bulk restores expired jobs to Live ('Approved') status.
   * Preserves original `deadlineDate` untouched.
   */
  static async bulkRestoreJobs(ids: string[]): Promise<number> {
    assertMongoAvailable();
    if (!Array.isArray(ids) || ids.length === 0) return 0;
    const jobsColl = await getJobsCollection();
    const now = new Date().toISOString();

    const res = await jobsColl.updateMany(
      { id: { $in: ids } },
      {
        $set: {
          status: 'Approved',
          isExpired: false,
          restoredAt: now,
          updatedAt: now
        },
        $unset: {
          expiredAt: ''
        }
      }
    );
    if ((res.modifiedCount || 0) > 0) {
      const restoredJobs = await jobsColl.find({ id: { $in: ids }, status: 'Approved' }).toArray();
      await Promise.all(restoredJobs.map((job: any) => enqueueGoogleIndexingNotification(job, 'URL_UPDATED')));
    }
    return res.modifiedCount || 0;
  }

  /**
   * Permanently deletes a job from both live and pending collections.
   */
  static async deleteJobPermanently(id: string): Promise<boolean> {
    assertMongoAvailable();
    const jobsColl = await getJobsCollection();
    const pendingColl = await getPendingJobsCollection();

    const existingLive = await jobsColl.findOne({ id });
    const res1 = await jobsColl.deleteOne({ id });
    const res2 = await pendingColl.deleteOne({ id });
    if (existingLive && (!existingLive.status || existingLive.status === 'Approved') && existingLive.isExpired !== true && (res1.deletedCount || 0) > 0) {
      await enqueueGoogleIndexingNotification(existingLive, 'URL_DELETED');
    }
    return (res1.deletedCount || 0) > 0 || (res2.deletedCount || 0) > 0;
  }

  /**
   * Bulk updates location data (region, province, city, district) for jobs.
   */
  static async bulkUpdateLocation(
    jobIds: string[],
    locationData: { region?: string; province?: string; city?: string; district?: string }
  ): Promise<{ successCount: number; errors: any[] }> {
    assertMongoAvailable();
    if (!Array.isArray(jobIds) || jobIds.length === 0) {
      return { successCount: 0, errors: [] };
    }

    const jobsColl = await getJobsCollection();
    const pendingColl = await getPendingJobsCollection();

    const updateFields: any = { updatedAt: new Date().toISOString() };
    if (locationData.region) updateFields.region = locationData.region;
    if (locationData.province) updateFields.province = locationData.province;
    if (locationData.city) updateFields.city = locationData.city;
    if (locationData.district) updateFields.district = locationData.district;

    const res1 = await jobsColl.updateMany({ id: { $in: jobIds } }, { $set: updateFields });
    const res2 = await pendingColl.updateMany({ id: { $in: jobIds } }, { $set: updateFields });

    const totalModified = (res1.modifiedCount || 0) + (res2.modifiedCount || 0);

    return {
      successCount: totalModified,
      errors: []
    };
  }

  /**
   * Retrieves jobs matching an array of IDs from either jobs or pending_jobs collection.
   */
  static async getJobsByIds(ids: string[]): Promise<any[]> {
    if (!Array.isArray(ids) || ids.length === 0) return [];
    if (!isMongoConfigured()) {
      const all = [...Database.getJobs(), ...Database.getPendingJobs()];
      return all.filter(j => ids.includes(j.id));
    }
    assertMongoAvailable();
    const jobsColl = await getJobsCollection();
    const pendingColl = await getPendingJobsCollection();

    const [liveDocs, pendingDocs] = await Promise.all([
      jobsColl.find({ id: { $in: ids } }).toArray(),
      pendingColl.find({ id: { $in: ids } }).toArray()
    ]);

    const map = new Map<string, any>();
    for (const doc of pendingDocs) {
      map.set(doc.id, normalizeMongoJob(doc));
    }
    for (const doc of liveDocs) {
      map.set(doc.id, normalizeMongoJob(doc));
    }

    return Array.from(map.values());
  }

  /**
   * Bulk deletes jobs with classification of source types for audit logging.
   */
  static async bulkDeleteWithClassification(ids: string[]): Promise<{
    deletedCount: number;
    remainingIds: string[];
    scrapedCount: number;
    userPostedCount: number;
    adminCreatedCount: number;
    unknownCount: number;
    userPostedJobs: any[];
  }> {
    if (!Array.isArray(ids) || ids.length === 0) {
      return { deletedCount: 0, remainingIds: [], scrapedCount: 0, userPostedCount: 0, adminCreatedCount: 0, unknownCount: 0, userPostedJobs: [] };
    }

    const matchedJobs = await this.getJobsByIds(ids);
    const userPostedJobs: any[] = [];
    let scrapedCount = 0;
    let userPostedCount = 0;
    let adminCreatedCount = 0;
    let unknownCount = 0;

    for (const job of matchedJobs) {
      const persistedSource = String(job.sourceType || '').trim().toLowerCase();
      const isScraped = persistedSource
        ? persistedSource === 'scraped'
        : Boolean(job.sourceUrl || job.sourceWebsite || job.isScraped || job.isPdfScraped || job.ingestionMethod === 'scraper' || job.ingestionMethod === 'pdf' || job.scrapedFrom);
      const isAdminCreated = persistedSource
        ? persistedSource === 'admin_created'
        : Boolean(job.isAdminCreated || job.createdByAdmin || job.postedByRole === 'admin');

      if (isScraped) {
        scrapedCount++;
      } else if (!isAdminCreated && job.submittedByUserId) {
        userPostedCount++;
        userPostedJobs.push(job);
      } else if (isAdminCreated) {
        adminCreatedCount++;
      } else {
        unknownCount++;
      }
    }

    const deletedCount = await this.bulkDelete(ids);
    // Verify the requested IDs that still exist in either live or pending storage.
    // This lets the admin UI retain only genuinely failed items after a partial delete.
    const remainingJobs = await this.getJobsByIds(ids);
    const remainingIds = remainingJobs.map((job) => String(job.id));

    return {
      deletedCount,
      remainingIds,
      scrapedCount,
      userPostedCount,
      adminCreatedCount,
      unknownCount,
      userPostedJobs
    };
  }

  /**
   * Bulk rejects pending jobs with classification.
   */
  static async bulkRejectPendingWithClassification(ids: string[], reason?: string, actor: { name?: string; role?: string } = {}): Promise<{
    successCount: number;
    failureCount: number;
    errors: { id: string; error: string }[];
    rejectedCount: number;
    scrapedCount: number;
    userPostedCount: number;
    adminCreatedCount: number;
    unknownCount: number;
    userPostedJobs: any[];
  }> {
    if (!Array.isArray(ids) || ids.length === 0) {
      return {
        successCount: 0,
        failureCount: 0,
        errors: [],
        rejectedCount: 0,
        scrapedCount: 0,
        userPostedCount: 0,
        adminCreatedCount: 0,
        unknownCount: 0,
        userPostedJobs: []
      };
    }

    const matchedJobs = await this.getJobsByIds(ids);
    const userPostedJobs: any[] = [];
    let scrapedCount = 0;
    let userPostedCount = 0;
    let adminCreatedCount = 0;
    let unknownCount = 0;

    for (const job of matchedJobs) {
      const isScraped = Boolean(
        job.sourceUrl ||
        job.sourceWebsite ||
        job.isScraped ||
        job.ingestionMethod === 'scraper' ||
        job.ingestionMethod === 'pdf' ||
        job.scrapedFrom
      );

      if (isScraped) {
        scrapedCount++;
      } else if (job.submittedByUserId) {
        userPostedCount++;
        userPostedJobs.push(job);
      } else if (job.createdByAdmin || job.postedByRole === 'admin') {
        adminCreatedCount++;
      } else {
        unknownCount++;
      }
    }

    const res = await this.bulkRejectPending(ids, reason, actor);

    return {
      successCount: res.successCount,
      failureCount: res.failureCount,
      errors: res.errors,
      rejectedCount: res.successCount,
      scrapedCount,
      userPostedCount,
      adminCreatedCount,
      unknownCount,
      userPostedJobs
    };
  }

  /**
   * Marks a job or set of jobs as non-job in database.
   */
  static async bulkMarkNonJob(ids: string[], reason?: string): Promise<{ successCount: number; modifiedCount: number }> {
    if (!Array.isArray(ids) || ids.length === 0) return { successCount: 0, modifiedCount: 0 };
    if (!isMongoConfigured()) return { successCount: 0, modifiedCount: 0 };
    assertMongoAvailable();
    const pendingColl = await getPendingJobsCollection();
    const res = await pendingColl.updateMany(
      { id: { $in: ids } },
      { $set: { isNonJob: true, status: 'Rejected', rejectionReason: reason || 'Marked as Non-Job announcement', updatedAt: new Date().toISOString() } }
    );
    return { successCount: res.modifiedCount || 0, modifiedCount: res.modifiedCount || 0 };
  }

  /**
   * Converts a non-job or pending item back to job format.
   */
  static async convertToJob(id: string, updates: any = {}): Promise<any | null> {
    if (!isMongoConfigured()) return null;
    assertMongoAvailable();
    const pendingColl = await getPendingJobsCollection();
    const res = await pendingColl.findOneAndUpdate(
      { id },
      { $set: { ...updates, isNonJob: false, status: 'Pending', updatedAt: new Date().toISOString() } },
      { returnDocument: 'after' }
    );
    return res ? normalizeMongoJob(res) : null;
  }

  /**
   * Checks whether a stored attachment filename is flagged as public on any job.
   */
  static async isAttachmentPublic(filename: string): Promise<boolean> {
    const cleanFilename = path.basename(filename);
    if (!cleanFilename) return false;

    if (isMongoConfigured()) {
      try {
        const jobsColl = await getJobsCollection();
        const pendingColl = await getPendingJobsCollection();

        const query = {
          attachments: {
            $elemMatch: {
              fileUrl: { $regex: cleanFilename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') },
              isPublic: true
            }
          }
        };

        const [publicLive, publicPending] = await Promise.all([
          jobsColl.findOne(query, { projection: { id: 1 } }),
          pendingColl.findOne(query, { projection: { id: 1 } })
        ]);

        return Boolean(publicLive || publicPending);
      } catch (err: any) {
        console.error('[JobRepository] Error checking isAttachmentPublic in MongoDB:', err);
        // Fail closed on Mongo failure
        throw err;
      }
    }

    // Local file fallback
    try {
      const allJobs = [...Database.getJobs(), ...Database.getPendingJobs()];
      for (const j of allJobs) {
        if (Array.isArray(j.attachments)) {
          const match = j.attachments.find(
            (a: any) => a && a.fileUrl && a.fileUrl.includes(cleanFilename) && a.isPublic === true
          );
          if (match) return true;
        }
      }
    } catch (err) {}

    return false;
  }

  /**
   * Checks if an attachment filename belongs to any job where 'attachments' visibility is 'Free'.
   */
  static async isAttachmentAccessibleForFree(filename: string): Promise<boolean> {
    const cleanFilename = path.basename(filename);
    if (!cleanFilename) return false;

    if (isMongoConfigured()) {
      try {
        const jobsColl = await getJobsCollection();
        const pendingColl = await getPendingJobsCollection();

        const query = {
          attachments: {
            $elemMatch: {
              fileUrl: { $regex: cleanFilename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }
            }
          },
          "fieldVisibility.attachments": "Free"
        };

        const [freeLive, freePending] = await Promise.all([
          jobsColl.findOne(query, { projection: { id: 1 } }),
          pendingColl.findOne(query, { projection: { id: 1 } })
        ]);

        return Boolean(freeLive || freePending);
      } catch (err: any) {
        console.error('[JobRepository] Error checking isAttachmentAccessibleForFree in MongoDB:', err);
        // Fail closed on Mongo failure
        throw err;
      }
    }

    // Local fallback
    try {
      const allJobs = [...Database.getJobs(), ...Database.getPendingJobs()];
      for (const j of allJobs) {
        if (j.fieldVisibility?.attachments === 'Free' && Array.isArray(j.attachments)) {
          const match = j.attachments.find((a: any) => a && a.fileUrl && a.fileUrl.includes(cleanFilename));
          if (match) return true;
        }
      }
    } catch {}

    return false;
  }

  /**
   * Comprehensive attachment access verification.
   * Verifies association, parent job existence, field visibility rules, and individual attachment privacy.
   * Handles duplicate filenames across multiple jobs strictly.
   */
  static async verifyAttachmentAccess(filename: string, user: any, isPremium: boolean, jobId?: string): Promise<boolean> {
    const cleanFilename = path.basename(filename);
    if (!cleanFilename || cleanFilename === '.' || cleanFilename === '..') return false;

    const isAdmin = Boolean(user && ['Super Admin', 'Admin', 'Job Moderator', 'Scraper Manager'].includes(user.role));

    // Fallback to in-memory Database for tests (IS_TEST=true)
    if (process.env.IS_TEST === 'true') {
      const allJobs = Database.getJobs();
      const matchingJobs = allJobs.filter((j: any) =>
        Array.isArray(j.attachments) &&
        j.attachments.some((a: any) => a && a.fileUrl && (a.fileUrl.includes(cleanFilename) || path.basename(a.fileUrl) === cleanFilename)) &&
        (!jobId || j.id === jobId)
      );

      if (matchingJobs.length === 0) return false;
      if (isAdmin) return true;

      for (const parentJob of matchingJobs) {
        const att = parentJob.attachments.find((a: any) => a && a.fileUrl && (a.fileUrl.includes(cleanFilename) || path.basename(a.fileUrl) === cleanFilename));
        if (!att || att.isPublic !== true) return false;
        const visibility = parentJob.fieldVisibility?.attachments || 'Premium';
        if (visibility === 'Hidden' || (visibility === 'Premium' && !isPremium)) return false;
      }
      return true;
    } else if (isMongoConfigured()) {
      try {
        const jobsColl = await getJobsCollection();
        const pendingColl = await getPendingJobsCollection();

        const regex = cleanFilename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const query: any = {
          attachments: {
            $elemMatch: {
              fileUrl: { $regex: regex }
            }
          }
        };
        if (jobId) {
          query.id = jobId;
        }

        const [matchLive, matchPending] = await Promise.all([
          withMongoTimeout(jobsColl.find(query).toArray(), 10000, 'verifyAttachmentLive'),
          withMongoTimeout(pendingColl.find(query).toArray(), 10000, 'verifyAttachmentPending')
        ]);

        const matchingJobs = [...matchLive, ...matchPending];

        if (matchingJobs.length === 0) {
          // Parent job does not exist or attachment is unassociated/orphaned
          return false;
        }

        // Admin access is granted only for existing associated parent job attachments
        if (isAdmin) {
          return matchingJobs.some(j =>
            Array.isArray(j.attachments) &&
            j.attachments.some((a: any) => a && a.fileUrl && (a.fileUrl.includes(cleanFilename) || path.basename(a.fileUrl) === cleanFilename))
          );
        }

        // Non-admin enforcement:
        // Must evaluate matching parent jobs. If duplicate filenames exist across jobs with different policies,
        // every referencing job must authorize access (fail-safe).
        for (const parentJob of matchingJobs) {
          const attList = Array.isArray(parentJob.attachments) ? parentJob.attachments : [];
          const att = attList.find((a: any) => a && a.fileUrl && (a.fileUrl.includes(cleanFilename) || path.basename(a.fileUrl) === cleanFilename));
          if (!att) {
            return false;
          }

          // 1. Existing privacy rule: individual attachment must be public
          if (att.isPublic !== true) {
            return false;
          }

          // 2. Job fieldVisibility policy
          const visibility: string = parentJob.fieldVisibility?.attachments || 'Premium';
          if (visibility === 'Hidden') {
            return false;
          }
          if (visibility === 'Premium' && !isPremium) {
            return false;
          }
        }

        return true;
      } catch (err: any) {
        console.error('[JobRepository] Error verifying attachment access in MongoDB:', err);
        throw err; // Fail closed: explicit error on Mongo failure, never silent fallback
      }
    }

    // Local fallback only when MongoDB is NOT configured
    try {
      const allJobs = [...Database.getJobs(), ...Database.getPendingJobs()];
      const matchingJobs = allJobs.filter((j: any) =>
        (!jobId || j.id === jobId) &&
        Array.isArray(j.attachments) &&
        j.attachments.some((a: any) => a && a.fileUrl && (a.fileUrl.includes(cleanFilename) || path.basename(a.fileUrl) === cleanFilename))
      );

      if (matchingJobs.length === 0) {
        return false;
      }

      if (isAdmin) {
        return true;
      }

      for (const parentJob of matchingJobs) {
        const attList = Array.isArray(parentJob.attachments) ? parentJob.attachments : [];
        const att = attList.find((a: any) => a && a.fileUrl && (a.fileUrl.includes(cleanFilename) || path.basename(a.fileUrl) === cleanFilename));
        if (!att || att.isPublic !== true) {
          return false;
        }

        const visibility: string = parentJob.fieldVisibility?.attachments || 'Premium';
        if (visibility === 'Hidden') {
          return false;
        }
        if (visibility === 'Premium' && !isPremium) {
          return false;
        }
      }

      return true;
    } catch {
      return false;
    }
  }
}

