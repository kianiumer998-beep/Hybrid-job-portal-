import crypto from 'crypto';
import path from 'path';
import { Router } from 'express';
import { Database, generateJobSlug } from '../db/database';
import { detectJobDuplicate, mergeJobRecords } from '../services/duplicateEngine';
import { requireAdminPermission, requireAuth } from '../auth/authManager';
import { JobRepository, AuditRepository, NotificationRepository, UserRepository, PaymentRepository } from '../db/repositories';
import { calculateJobMissingFields, isScrapedJob, deriveJobSourceType, isNonJobRecord, isNeedsReviewRecord } from '../services/jobValidation';
import { withMongoRetry, isTransientMongoError } from '../db/repositories/ScraperRepository';
import { isMongoConfigured } from '../db/mongodb';
import { saveAttachment, getAttachmentStream, deleteAttachmentFile, validateAttachmentMagicBytes, getAttachmentMimeType } from '../services/attachmentStorage';
import { JobAttachment } from '../../src/types/job';
import { getProvinceForCity } from '../../src/utils/locationCatalog';
import { SystemSettingsRepository } from '../db/repositories/SystemSettingsRepository';
import { getTransactionalMessageConfig, sendConfiguredTransactionalEvent } from '../services/transactionalMessageService';

export const jobRouter = Router();

import { JobVisibilityRepository } from '../db/repositories/JobVisibilityRepository';
import { PricingRepository } from '../db/repositories/PricingRepository';
import { buildEarlyAccessDisplayJob, getEarlyAccessLandingConfig, getEarlyAccessReleaseAt, isEarlyAccessJobLocked } from '../services/earlyAccessPolicy';
import { hasActiveSubscriptionFeature } from '../services/subscriptionEntitlements';
import { dispatchAllSmsPackageJobAlert, dispatchPremiumInstantJobAlerts } from '../services/premiumJobAlertService';
import { triggerUnifiedEvent } from '../services/unifiedNotificationScheduler';
import { maybeNotifyEarlyAccessUnlock } from '../services/subscriptionReminderScheduler';
import { evaluateApplyAccess } from '../services/applyAccessPolicy';
import { matchesPaidJobCategory, matchesPendingPaymentState } from '../../src/utils/adminPaidJobs';
import { enqueueGoogleIndexingNotification } from '../services/googleIndexingService';

const ALLOWED_PAID_CATEGORY_FILTERS = new Set([
  'all',
  'all_paid',
  'vip_bundle',
  'featured_top',
  'featured',
  'urgent',
  'future_job',
  'standard_paid',
  'escrow_paid',
  'subscription_slot',
  'free_only'
]);

const ALLOWED_PAYMENT_STATE_FILTERS = new Set([
  'all',
  'escrow_held',
  'paid',
  'subscription_slot',
  'unpaid',
  'refunded',
  'free_exempt'
]);

const activeEscrowJobCreationLocks = new Set<string>();

async function triggerUnifiedJobEvents(job: any): Promise<void> {
  const events = ['job.approved'];
  const tier = String(job?.priorityTier || '').toLowerCase();
  if (job?.featured === true || job?.isFeatured === true || tier.includes('featured')) events.push('job.priority.featured');
  if (job?.urgent === true || job?.isUrgent === true || tier.includes('urgent')) events.push('job.priority.urgent');
  if (job?.vipBundle === true || tier.includes('vip')) events.push('job.priority.vip');
  if (job?.pinned === true || job?.isPinnedTop === true || tier.includes('pinned')) events.push('job.priority.pinned');
  const eventContext = { jobId: String(job?.id || ''), jobSlug: String(job?.slug || ''), jobTitle: String(job?.title || ''), jobCompany: String(job?.company || ''), jobLocation: String(job?.city || job?.province || ''), featureId: String(job?.priorityTier || '') };
  await Promise.all(events.map(async eventKey => {
    try { await triggerUnifiedEvent(eventKey, { ...eventContext, eventId: String(job?.id || '') + ':' + eventKey }); }
    catch (error: any) { console.warn('[Unified Notification Scheduler] Job event trigger failed:', eventKey, error?.message || error); }
  }));
}

function isMatchingJobPaymentTx(tx: any, jobId: string, submittedByUserId?: string): boolean {
  if (!tx) return false;
  const isLegacyJobTx = ['Job Posting', 'Job Posting Fee'].includes(String(tx.type));
  const isEscrowJobTx = tx.type === 'Wallet Deposit' && Boolean(tx.jobPurchaseSnapshot);
  if (!isLegacyJobTx && !isEscrowJobTx) return false;
  if (String(tx.jobIdRef || '') !== String(jobId)) return false;
  if (submittedByUserId && String(tx.userId || '') !== String(submittedByUserId)) return false;
  return true;
}

function isJobPaymentType(tx: any): boolean {
  return Boolean(
    tx && (
      ['Job Posting', 'Job Posting Fee'].includes(String(tx.type)) ||
      (tx.type === 'Wallet Deposit' && Boolean(tx.jobPurchaseSnapshot))
    )
  );
}

// 1. Get Live Approved Jobs with Query Filters & Pagination
jobRouter.get('/', async (req, res) => {
  try {
    const {
      search,
      jobType,
      region,
      province,
      city,
      experienceLevel,
      salaryMin,
      sortBy,
      isGovt,
      isUrgent,
      isFeatured,
      includeExpired,
      includeSuspended,
      status: rawStatus,
      paidCategory: rawPaidCategory,
      page = '1',
      limit = '10000'
    } = req.query as Record<string, string>;

    const user = (req as any).user;
    const { pricing, degraded: pricingDegraded } = await PricingRepository.getResilientReadOnlyConfig();
    const isPrivilegedUser = Boolean(user && ['Super Admin', 'Admin', 'Job Moderator', 'Scraper Manager'].includes(user.role));
    let isPremium = isPrivilegedUser;
    let hasEarlyAccess = isPrivilegedUser;
    if (!isPrivilegedUser && user) {
      try {
        isPremium = await JobVisibilityRepository.isUserPremiumAuthoritative(user?.userId || user?.id);
      } catch (err) {
        console.warn('[Jobs] Authoritative premium check failed; degrading safely to non-premium:', (err as any)?.message || err);
        isPremium = false;
      }
      try {
        hasEarlyAccess = await hasActiveSubscriptionFeature(user?.userId || user?.id, 'early_access');
      } catch (err) {
        console.warn('[Jobs] Feature entitlement check failed; degrading safely to locked:', (err as any)?.message || err);
        hasEarlyAccess = false;
      }
    }

    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.max(1, parseInt(limit, 10) || 100);
    const safePaidCategory =
      isPrivilegedUser && typeof rawPaidCategory === 'string' && ALLOWED_PAID_CATEGORY_FILTERS.has(rawPaidCategory.trim())
        ? rawPaidCategory.trim()
        : undefined;
    const safeAdminStatus =
      isPrivilegedUser && typeof rawStatus === 'string' && ['Approved', 'Expired', 'Suspended'].includes(rawStatus.trim())
        ? rawStatus.trim()
        : undefined;

    const jobDisplaySettings = await SystemSettingsRepository.getJobDisplaySettings().catch(() => ({
      moveExpiredJobsToEnd: true
    }));

    const result = await JobRepository.getAll({
      earlyAccessPolicy: { config: pricing?.earlyAccess, isPremium: hasEarlyAccess },
      search,
      jobType,
      region,
      province,
      city,
      experienceLevel,
      salaryMin: salaryMin ? parseInt(salaryMin, 10) : undefined,
      sortBy,
      isGovt: isGovt === 'true',
      isUrgent: isUrgent === 'true',
      isFeatured: isFeatured === 'true',
      includeExpired: includeExpired === 'true',
      includeSuspended: isPrivilegedUser && includeSuspended === 'true',
      status: safeAdminStatus,
      paidCategory: safePaidCategory,
      moveExpiredJobsToEnd: jobDisplaySettings.moveExpiredJobsToEnd,
      page: parsedPage,
      limit: parsedLimit
    });

    let sanitizedJobs = result.jobs;
    const applySettings = Database.getApplySettings();
    if (Array.isArray(sanitizedJobs)) {
      sanitizedJobs = await Promise.all(
        sanitizedJobs.map(async (job: any) => {
          const policyApplied = await JobVisibilityRepository.applyPolicyToJob(job);
          let filtered = JobVisibilityRepository.filterJobForUser(policyApplied, user, isPremium);
          
          const accessRes = await evaluateApplyAccess(user, policyApplied, applySettings, isPremium);
          if (!accessRes.allowed) {
            // Attach metadata and redact apply destinations only
            filtered.externalApplyUrl = "[LOCKED]";
            filtered.applicationUrl = "[LOCKED]";
            if (policyApplied?.isGovtJob || policyApplied?.isNewspaperAd || (policyApplied?.applicationType === 'external' || policyApplied?.applicationType === 'both') ||
                policyApplied?.isScraped || policyApplied?.isPdfScraped || policyApplied?.sourceType === 'scraped' ||
                policyApplied?.sourceType === 'pdf_scraped' || policyApplied?.visibilitySource === 'scraped' || policyApplied?.scraperSourceId) {
              filtered.sourceUrl = "[LOCKED]";
            }
            filtered._applyGate = accessRes.gate;
          }
          if (hasEarlyAccess && pricing?.earlyAccess?.enabled === true && isEarlyAccessJobLocked(job, pricing?.earlyAccess)) {
            filtered.isEarlyAccess = true;
            filtered.earlyAccessEndsAt = getEarlyAccessReleaseAt(job, pricing?.earlyAccess);
          }
          return filtered;
        })
      );
    }

    res.json({
      success: true,
      ...result,
      totalPages: result.totalPages ?? Math.max(1, Math.ceil((result.total || 0) / parsedLimit)),
      jobDisplaySettings,
      ...(pricingDegraded ? { pricingDegraded: true } : {}),
      jobs: sanitizedJobs
    });
  } catch (err: any) {
    console.error('Error in GET /api/jobs:', err);
    res.status(500).json({ success: false, message: err.message || 'Error fetching jobs' });
  }
});

// 1a. Premium Early Access landing data. Job titles/details are returned only to active Premium members.
jobRouter.get('/early-access', async (req: any, res: any) => {
  try {
    // Early Access eligibility changes when admins save source/paid-job controls.
    // Prevent browsers and intermediary caches from serving an outdated job list.
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    const { pricing, degraded: pricingDegraded, source: pricingSource } = await PricingRepository.getResilientReadOnlyConfig();
    const config = pricing?.earlyAccess || {};
    const landingConfig = getEarlyAccessLandingConfig(config);
    if (config.enabled !== true || config.showOnLanding === false) {
      return res.json({ success: true, enabled: false, config: landingConfig, count: 0, jobs: [] });
    }

    const user = req.user;
    const isAdmin = Boolean(user && ['Super Admin', 'Admin', 'Job Moderator', 'Scraper Manager'].includes(user.role));
    let isPremium = isAdmin;
    let hasEarlyAccess = isAdmin;

    if (!isAdmin && user) {
      try {
        isPremium = await JobVisibilityRepository.isUserPremiumAuthoritative(user?.userId || user?.id);
      } catch (err) {
        console.error('[EarlyAccess] Authoritative premium check failed; degrading to non-premium:', err);
        isPremium = false;
      }
      try {
        hasEarlyAccess = await hasActiveSubscriptionFeature(user?.userId || user?.id, 'early_access');
      } catch (err) {
        console.error('[EarlyAccess] Feature entitlement check failed; degrading to locked view:', err);
        hasEarlyAccess = false;
      }
    }

    let candidateJobs: any[] = [];
    if (isMongoConfigured() || process.env.IS_TEST === 'true') {
      try {
        // Query candidate jobs with reasonable batch limit (up to 500) to avoid slow queries on full collection
        const candidateLimit = Math.max(100, Math.min(1000, Number(landingConfig.maxJobs || 10) * 10));
        const result = await JobRepository.getAll({ page: 1, limit: candidateLimit });
        candidateJobs = Array.isArray(result?.jobs) ? result.jobs : [];
      } catch (err) {
        console.warn('[EarlyAccess] Candidate job query encountered error; using safe fallback:', (err as any)?.message || err);
        if (process.env.IS_TEST === 'true' || !isMongoConfigured()) {
          candidateJobs = (Database.getJobs() || []).filter(
            (job: any) => !job?.isSuspended && (job?.status === 'Approved' || !job?.status) && job?.isExpired !== true
          );
        } else {
          candidateJobs = [];
        }
      }
    } else {
      candidateJobs = (Database.getJobs() || []).filter(
        (job: any) => !job?.isSuspended && (job?.status === 'Approved' || !job?.status) && job?.isExpired !== true
      );
    }

    const explicitEnabledOverrideIds = Array.isArray(config.jobOverrides)
      ? config.jobOverrides
          .filter((item: any) => item && item.enabled === true && item.jobId)
          .map((item: any) => String(item.jobId))
      : [];
    if (explicitEnabledOverrideIds.length > 0) {
      const presentIds = new Set(candidateJobs.map((j: any) => String(j?.id || '')));
      const missingIds = explicitEnabledOverrideIds.filter((id: string) => !presentIds.has(id));
      // Resolve every explicitly enabled Admin override, but keep database fan-out bounded.
      // This avoids silently dropping configured jobs after the first 20 while preserving
      // the existing small-batch query behavior.
      const extraJobs: any[] = [];
      for (let offset = 0; offset < missingIds.length; offset += 20) {
        const batchIds = missingIds.slice(offset, offset + 20);
        const batchJobs = await Promise.all(
          batchIds.map(async (id: string) => {
            try {
              const found = await JobRepository.getById(id);
              if (found && !found.isSuspended && (found.status === 'Approved' || !found.status) && found.isExpired !== true) {
                return found;
              }
            } catch {}
            return null;
          })
        );
        extraJobs.push(...batchJobs.filter(Boolean));
      }
      candidateJobs = [...candidateJobs, ...extraJobs];
    }

    const getJobStartTimestamp = (job: any): number => {
      const candidates = [
        job?.approvedAt, job?.verifiedDate, job?.publishedAt,
        job?.createdAt, job?.postedAt, job?.datePosted
      ];
      return candidates
        .map((value) => value === undefined || value === null || value === '' ? Number.NaN : new Date(value).getTime())
        .find((timestamp) => Number.isFinite(timestamp)) ?? 0;
    };
    const earlyJobs = candidateJobs
      .filter((job: any) => isEarlyAccessJobLocked(job, config))
      .sort((a: any, b: any) => {
        const aRel = getEarlyAccessReleaseAt(a, config);
        const bRel = getEarlyAccessReleaseAt(b, config);
        const aStart = aRel ? new Date(aRel).getTime() : getJobStartTimestamp(a);
        const bStart = bRel ? new Date(bRel).getTime() : getJobStartTimestamp(b);
        return bStart - aStart;
      });
    const maxJobs = landingConfig.maxJobs;
    const previewJobs = earlyJobs.slice(0, maxJobs).map((job: any, index: number) => {
      // Keep anonymous slots as the default. Only expose explicitly selected preview fields;
      // never send the job ID or unselected job properties to non-entitled visitors.
      const previewConfig = {
        ...config,
        displayFields: Array.isArray(config.unpaidPreviewFields) ? config.unpaidPreviewFields : [],
        showSource: config.unpaidShowSource === true
      };
      const safePreview = buildEarlyAccessDisplayJob(job, previewConfig);
      delete safePreview.id;
      return {
        ...safePreview,
        slot: index + 1,
        earlyAccessEndsAt: getEarlyAccessReleaseAt(job, config)
      };
    });
    const releaseTimes = previewJobs
      .map((item: any) => item.earlyAccessEndsAt ? new Date(item.earlyAccessEndsAt).getTime() : Number.NaN)
      .filter((value: number) => Number.isFinite(value) && value > Date.now())
      .sort((a: number, b: number) => a - b);
    const jobs = hasEarlyAccess
      ? await Promise.all(earlyJobs.slice(0, maxJobs).map(async (job: any) => {
          let policyApplied = job;
          try {
            policyApplied = await JobVisibilityRepository.applyPolicyToJob(job);
          } catch (err) {
            console.error('[EarlyAccess] applyPolicyToJob failed; using job defaults:', err);
          }
          const filtered = JobVisibilityRepository.filterJobForUser(policyApplied, user, isPremium);
          return buildEarlyAccessDisplayJob(filtered, config);
        }))
      : [];

    return res.json({
      success: true,
      enabled: true,
      isPremium,
      hasEarlyAccess,
      config: landingConfig,
      count: earlyJobs.length,
      nextReleaseAt: releaseTimes.length ? new Date(releaseTimes[0]).toISOString() : null,
      // Non-members receive only anonymous release slots; no unreleased job identity or details leak.
      previewJobs: hasEarlyAccess ? [] : previewJobs,
      jobs
    });
  } catch (err: any) {
    console.error('[EarlyAccess] Failed to load landing data:', err);
    return res.status(503).json({
      success: false,
      message: 'Early access information is temporarily unavailable.'
    });
  }
});

// 1b. Get Priority Placement Jobs (VIP, Pinned, Featured, Urgent)
jobRouter.get('/priority', async (req, res) => {
  try {
    const {
      search,
      jobType,
      region,
      province,
      city,
      experienceLevel,
      salaryMin,
      sortBy,
      isGovt
    } = req.query as Record<string, string>;

    const user = (req as any).user;
    const { pricing } = await PricingRepository.getResilientReadOnlyConfig();
    const isPrivilegedUser = Boolean(user && ['Super Admin', 'Admin', 'Job Moderator', 'Scraper Manager'].includes(user.role));
    let isPremium = isPrivilegedUser;
    let hasEarlyAccess = isPrivilegedUser;
    if (!isPrivilegedUser && user) {
      try {
        isPremium = await JobVisibilityRepository.isUserPremiumAuthoritative(user?.userId || user?.id);
      } catch {
        isPremium = false;
      }
      try {
        hasEarlyAccess = await hasActiveSubscriptionFeature(user?.userId || user?.id, 'early_access');
      } catch {
        hasEarlyAccess = false;
      }
    }

    const result = await JobRepository.getPriorityPlacementJobs({
      earlyAccessPolicy: { config: pricing?.earlyAccess, isPremium: hasEarlyAccess },
      search,
      jobType,
      region,
      province,
      city,
      experienceLevel,
      salaryMin: salaryMin ? parseInt(salaryMin, 10) : undefined,
      sortBy,
      isGovt: isGovt === 'true'
    });

    let sanitizedJobs = result.jobs;
    const applySettings = Database.getApplySettings();
    if (Array.isArray(sanitizedJobs)) {
      sanitizedJobs = await Promise.all(
        sanitizedJobs.map(async (job: any) => {
          const policyApplied = await JobVisibilityRepository.applyPolicyToJob(job);
          let filtered = JobVisibilityRepository.filterJobForUser(policyApplied, user, isPremium);

          const accessRes = await evaluateApplyAccess(user, policyApplied, applySettings, isPremium);
          if (!accessRes.allowed) {
            filtered.externalApplyUrl = "[LOCKED]";
            filtered.applicationUrl = "[LOCKED]";
            filtered._applyGate = accessRes.gate;
          }
          if (hasEarlyAccess && pricing?.earlyAccess?.enabled === true && isEarlyAccessJobLocked(job, pricing?.earlyAccess)) {
            filtered.isEarlyAccess = true;
            filtered.earlyAccessEndsAt = getEarlyAccessReleaseAt(job, pricing?.earlyAccess);
          }
          return filtered;
        })
      );
    }

    res.set('Cache-Control', 'no-store');
    res.json({
      success: true,
      tierCounts: result.tierCounts,
      slotLimits: result.slotLimits,
      jobs: sanitizedJobs
    });
  } catch (err: any) {
    console.error('Error in GET /api/jobs/priority:', err);
    res.status(500).json({ success: false, message: err.message || 'Error fetching priority jobs' });
  }
});

// User-owned submission history and resubmission controls.
const DEFAULT_JOB_RESUBMISSION_LIMIT = 3;
const JOB_RESUBMISSION_SETTINGS_KEY = 'job_submission_resubmission_settings';

jobRouter.get('/my-submissions', requireAuth, async (req: any, res: any) => {
  try {
    const userId = String(req.user?.userId || req.user?.id || '').trim();
    if (!userId) return res.status(401).json({ success: false, message: 'Authentication required.' });
    const jobs = await JobRepository.getUserSubmissions(userId);
    const settings = await SystemSettingsRepository.getSetting(JOB_RESUBMISSION_SETTINGS_KEY, { maxAttempts: DEFAULT_JOB_RESUBMISSION_LIMIT });
    const maxAttempts = Math.max(0, Math.min(10, Math.floor(Number(settings?.maxAttempts ?? DEFAULT_JOB_RESUBMISSION_LIMIT))));
    res.json({ success: true, jobs, maxResubmissionAttempts: maxAttempts });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Could not load your job submissions.' });
  }
});

jobRouter.patch('/moderation/resubmission-settings', requireAdminPermission('jobs.manage'), async (req: any, res: any) => {
  try {
    const raw = Number(req.body?.maxAttempts);
    if (!Number.isInteger(raw) || raw < 0 || raw > 10) {
      return res.status(400).json({ success: false, message: 'Maximum resubmission attempts must be a whole number from 0 to 10.' });
    }
    const saved = await SystemSettingsRepository.saveSetting(JOB_RESUBMISSION_SETTINGS_KEY, { maxAttempts: raw });
    res.json({ success: true, settings: saved });
  } catch (err: any) {
    res.status(503).json({ success: false, message: err.message || 'Could not save resubmission settings.' });
  }
});

jobRouter.get('/moderation/resubmission-settings', requireAdminPermission('jobs.manage'), async (_req: any, res: any) => {
  try {
    const settings = await SystemSettingsRepository.getSetting(JOB_RESUBMISSION_SETTINGS_KEY, { maxAttempts: DEFAULT_JOB_RESUBMISSION_LIMIT });
    res.json({ success: true, settings });
  } catch (err: any) {
    res.status(503).json({ success: false, message: err.message || 'Could not load resubmission settings.' });
  }
});

jobRouter.get('/display-settings', async (_req: any, res: any) => {
  try {
    const settings = await SystemSettingsRepository.getJobDisplaySettings();
    res.json({ success: true, settings });
  } catch (err: any) {
    res.status(503).json({ success: false, message: err.message || 'Could not load job display settings.' });
  }
});

jobRouter.patch('/moderation/display-settings', requireAdminPermission('jobs.manage'), async (req: any, res: any) => {
  try {
    if (typeof req.body?.moveExpiredJobsToEnd !== 'boolean') {
      return res.status(400).json({ success: false, message: 'moveExpiredJobsToEnd must be a boolean.' });
    }
    const saved = await SystemSettingsRepository.saveJobDisplaySettings({
      moveExpiredJobsToEnd: req.body.moveExpiredJobsToEnd
    });
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: req.user?.name || req.user?.email || 'Administrator',
      role: req.user?.role || 'Admin',
      action: 'Job Display Settings Updated',
      target: saved.moveExpiredJobsToEnd ? 'Move expired jobs to end: ENABLED' : 'Move expired jobs to end: DISABLED',
      status: 'Success'
    }, 'PATCH /api/jobs/moderation/display-settings');
    res.json({
      success: true,
      settings: saved,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    res.status(503).json({ success: false, message: err.message || 'Could not save job display settings.' });
  }
});

jobRouter.post('/:id/resubmit', requireAuth, async (req: any, res: any) => {
  try {
    const userId = String(req.user?.userId || req.user?.id || '').trim();
    if (!userId) return res.status(401).json({ success: false, message: 'Authentication required.' });

    const editableFields = [
      'title', 'company', 'jobType', 'region', 'country', 'province', 'city', 'district',
      'salary', 'salaryNumericMin', 'currency', 'experienceLevel', 'department', 'tags', 'description',
      'requirements', 'responsibilities', 'benefits', 'applicationType', 'applicationUrl', 'externalApplyUrl',
      'originalApplyUrl', 'contactEmailOrPhone', 'contactEmail', 'deadlineDate', 'applicationStartDate',
      'expiryDate', 'jobCategory', 'isGovtJob', 'govtDepartment', 'govtScale', 'govtCategory',
      'isNewspaperAd', 'newspaperName', 'newspaperDate', 'clippingImageUrl', 'advertisedPositions',
      'totalVacancies', 'employmentType', 'ageLimit', 'minimumAge', 'maximumAge', 'qualificationSummary',
      'domicile', 'challanFee', 'ageRelaxationNote', 'futureIntakeDate'
    ];
    const updates: Record<string, any> = {};
    for (const field of editableFields) {
      if (Object.prototype.hasOwnProperty.call(req.body || {}, field)) updates[field] = req.body[field];
    }

    const stringLimits: Record<string, number> = {
      title: 180, company: 180, country: 80, province: 100, city: 100, district: 100,
      salary: 120, department: 120, description: 30000, contactEmailOrPhone: 254, contactEmail: 254,
      applicationUrl: 2000, externalApplyUrl: 2000, originalApplyUrl: 2000, deadlineDate: 40,
      applicationStartDate: 40, expiryDate: 40, jobCategory: 100, govtDepartment: 160, govtScale: 40,
      govtCategory: 80, newspaperName: 120, newspaperDate: 40, clippingImageUrl: 2000,
      employmentType: 100, ageLimit: 100, qualificationSummary: 2000, domicile: 500, challanFee: 120,
      ageRelaxationNote: 1000, futureIntakeDate: 80
    };
    for (const [field, limit] of Object.entries(stringLimits)) {
      if (updates[field] !== undefined) {
        if (typeof updates[field] !== 'string') return res.status(400).json({ success: false, message: `${field} must be text.` });
        updates[field] = updates[field].trim().slice(0, limit);
      }
    }

    const arrayFields = ['tags', 'requirements', 'responsibilities', 'benefits', 'advertisedPositions'];
    for (const field of arrayFields) {
      if (updates[field] !== undefined) {
        if (!Array.isArray(updates[field])) return res.status(400).json({ success: false, message: `${field} must be a list.` });
        updates[field] = updates[field].filter((item: any) => typeof item === 'string').map((item: string) => item.trim().slice(0, 1000)).filter(Boolean).slice(0, 100);
      }
    }

    const numericFields = ['salaryNumericMin', 'totalVacancies', 'minimumAge', 'maximumAge'];
    for (const field of numericFields) {
      if (updates[field] !== undefined && updates[field] !== '') {
        const value = Number(updates[field]);
        if (!Number.isFinite(value) || value < 0 || value > 1000000000) {
          return res.status(400).json({ success: false, message: `${field} must be a valid non-negative number.` });
        }
        updates[field] = value;
      } else if (updates[field] === '') {
        updates[field] = undefined;
      }
    }

    for (const field of ['isGovtJob', 'isNewspaperAd']) {
      if (updates[field] !== undefined && typeof updates[field] !== 'boolean') {
        return res.status(400).json({ success: false, message: `${field} must be true or false.` });
      }
    }

    const enumFields: Record<string, string[]> = {
      jobType: ['Remote', 'Hybrid', 'On-site'],
      region: ['Global', 'US', 'UK', 'Pakistan', 'UAE', 'Saudi Arabia', 'Canada', 'Europe', 'Australia'],
      experienceLevel: ['Entry', 'Mid', 'Senior', 'Lead', 'Executive'],
      currency: ['USD', 'PKR', 'GBP', 'EUR', 'CAD', 'AUD', 'AED', 'SAR'],
      applicationType: ['internal', 'external', 'both']
    };
    for (const [field, allowed] of Object.entries(enumFields)) {
      if (updates[field] !== undefined && !allowed.includes(String(updates[field]))) {
        return res.status(400).json({ success: false, message: `Invalid ${field} selection.` });
      }
    }

    for (const field of ['applicationUrl', 'externalApplyUrl', 'originalApplyUrl', 'clippingImageUrl']) {
      const value = updates[field];
      if (typeof value === 'string' && value) {
        try {
          if (value.startsWith('/') && !value.startsWith('//')) continue;
          const parsed = new URL(value);
          if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('invalid protocol');
          updates[field] = parsed.toString();
        } catch {
          return res.status(400).json({ success: false, message: `${field} must be a valid http or https URL.` });
        }
      }
    }

    if (!String(updates.title || '').trim() || !String(updates.company || '').trim() || !String(updates.description || '').trim()) {
      return res.status(400).json({ success: false, message: 'Job title, company and description are required.' });
    }
    if (updates.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(updates.contactEmail)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid contact email address.' });
    }

    // Recalculate the slug only from user-editable public fields; ownership and source metadata remain server-controlled.
    updates.slug = generateJobSlug(updates.title, updates.city, String(req.params.id));
    const settings = await SystemSettingsRepository.getSetting(JOB_RESUBMISSION_SETTINGS_KEY, { maxAttempts: DEFAULT_JOB_RESUBMISSION_LIMIT });
    const maxAttempts = Math.max(0, Math.min(10, Math.floor(Number(settings?.maxAttempts ?? DEFAULT_JOB_RESUBMISSION_LIMIT))));
    const result = await JobRepository.resubmitRejectedPending(String(req.params.id), userId, updates, maxAttempts);
    if (!result.job) {
      const status = result.reason === 'limit_reached' ? 409 : result.reason === 'not_rejected' ? 409 : 404;
      const message = result.reason === 'limit_reached'
        ? 'You have reached the maximum number of resubmission attempts for this job.'
        : result.reason === 'not_rejected'
          ? 'Only rejected job submissions can be resubmitted.'
          : 'Job submission not found.';
      return res.status(status).json({ success: false, message, reason: result.reason });
    }

    let notificationSent = false;
    try {
      await NotificationRepository.createAsync({
        userId,
        title: 'Job Resubmitted for Review',
        message: `Your corrected job submission "${result.job.title}" has been received and is waiting for admin review.`,
        type: 'info',
        channel: 'in-app',
        eventId: `notif-job-resubmitted-${result.job.id}-${result.job.resubmissionCount || 0}`,
        idempotencyKey: `notif-job-resubmitted-${result.job.id}-${result.job.resubmissionCount || 0}`,
        metadata: {
          jobId: result.job.id,
          jobTitle: result.job.title,
          resubmissionCount: result.job.resubmissionCount,
          actionType: 'view_my_jobs',
          actionLabel: 'View My Jobs',
          actionTab: 'my-jobs',
          targetId: result.job.id
        }
      }, 'System - Job Moderation');
      notificationSent = true;
    } catch (notificationError) {
      console.error('Failed to notify job submitter about resubmission:', notificationError);
    }

    try {
      const adminResubmitEventId = `admin-job-resubmitted-${result.job.id}-${result.job.resubmissionCount || 0}`;
      await NotificationRepository.createAsync({
        userId: 'admin',
        forAdmin: true,
        recipientRole: 'admin',
        title: `Job Resubmitted: ${result.job.title}`,
        message: `"${result.job.title}" at "${result.job.company}" was corrected and resubmitted by the employer. Admin review required.`,
        type: 'info',
        channel: 'in-app',
        eventId: adminResubmitEventId,
        idempotencyKey: adminResubmitEventId,
        metadata: {
          actionType: 'review_job',
          actionLabel: 'Review Job',
          actionTab: 'pending',
          targetId: result.job.id,
          jobId: result.job.id,
          jobTitle: result.job.title,
          company: result.job.company
        }
      }, 'System - Job Moderation');
    } catch (adminResubmitErr) {
      console.error('[Admin Notification Resubmission Error]:', adminResubmitErr);
    }

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: req.user?.name || 'Job Submitter',
      role: req.user?.role || 'Employer',
      action: 'Rejected Job Corrected & Resubmitted',
      target: `${result.job.title} at ${result.job.company}`,
      status: 'Success',
      metadata: {
        jobId: result.job.id,
        submittedByUserId: userId,
        resubmissionCount: result.job.resubmissionCount,
        notificationSent
      }
    }, 'POST /api/jobs/:id/resubmit');
    res.json({
      success: true,
      job: result.job,
      message: 'Your corrected job has been resubmitted for admin review.',
      notificationSent,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error resubmitting rejected job:', err);
    res.status(500).json({ success: false, message: err.message || 'Could not resubmit job.' });
  }
});

// 2. Get Pending Jobs Queue (Admin Only)
jobRouter.get('/queue/pending', requireAdminPermission('jobs.manage'), async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  try {
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const rawLimit = parseInt(String(req.query.limit || '200'), 10) || 200;
    const limit = Math.min(200, Math.max(1, rawLimit));
    const rawPaidCategory = typeof req.query.paidCategory === 'string' ? req.query.paidCategory.trim() : '';
    const rawPaymentState = typeof req.query.paymentState === 'string' ? req.query.paymentState.trim() : '';
    const rawSearch = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const rawSourceType = typeof req.query.sourceType === 'string' ? req.query.sourceType.trim() : '';

    const paidCategory = ALLOWED_PAID_CATEGORY_FILTERS.has(rawPaidCategory) ? rawPaidCategory : undefined;
    const paymentState = ALLOWED_PAYMENT_STATE_FILTERS.has(rawPaymentState) ? rawPaymentState : undefined;

    if (!isMongoConfigured()) {
      let fallbackPending = Database.getPendingJobs();
      if (paidCategory && paidCategory !== 'all') {
        fallbackPending = fallbackPending.filter((j: any) => matchesPaidJobCategory(j, paidCategory));
      }
      if (paymentState && paymentState !== 'all') {
        fallbackPending = fallbackPending.filter((j: any) => matchesPendingPaymentState(j, paymentState));
      }
      return res.status(200).json({
        success: true,
        pendingJobs: fallbackPending,
        jobs: fallbackPending,
        dataSource: 'local_fallback',
        fallback: true,
        count: fallbackPending.length,
        total: fallbackPending.length,
        page: 1,
        limit: fallbackPending.length || 200,
        totalPages: 1
      });
    }

    const pendingResult = await withMongoRetry(() =>
      JobRepository.getPending({
        page,
        limit,
        search: rawSearch || undefined,
        sourceType: rawSourceType || undefined,
        paidCategory,
        paymentState
      })
    );
    const pendingJobsList = Array.isArray(pendingResult) ? pendingResult : ((pendingResult as any).pendingJobs || []);
    const total = (pendingResult as any).total ?? pendingJobsList.length;
    const currentPage = (pendingResult as any).page ?? page;
    const currentLimit = (pendingResult as any).limit ?? limit;
    const totalPages = (pendingResult as any).totalPages ?? (Math.ceil(total / currentLimit) || 1);

    return res.status(200).json({
      success: true,
      pendingJobs: pendingJobsList,
      jobs: pendingJobsList,
      dataSource: 'mongodb',
      count: pendingJobsList.length,
      total,
      page: currentPage,
      limit: currentLimit,
      totalPages
    });
  } catch (err: any) {
    console.error('Error in GET /api/jobs/queue/pending:', err);
    const isTransient = isTransientMongoError(err) ||
      String(err?.message || '').toLowerCase().includes('mongo') ||
      String(err?.name || '').toLowerCase().includes('mongo') ||
      String(err?.message || '').toLowerCase().includes('timeout');
    const statusCode = isTransient ? 503 : 500;
    return res.status(statusCode).json({
      success: false,
      errorType: isTransient ? 'TransientDatabaseError' : 'DatabaseError',
      isDatabaseUnavailable: true,
      message: `Authoritative pending database (MongoDB) is temporarily unavailable: ${err?.message || 'Database error'}. Pending queue mutations are paused to protect consistency.`,
      pendingJobs: [],
      jobs: []
    });
  }
});

// 3. Approve Pending Job
jobRouter.post('/queue/pending/:id/approve', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { force } = req.body || {};
    const pendingList = await JobRepository.getPending();
    let targetJob = pendingList.find(j => j.id === req.params.id);

    if (!targetJob && !force) {
      targetJob = await JobRepository.getPendingById(req.params.id);
    }

    if (!targetJob && !force) {
      return res.status(404).json({ success: false, message: 'Pending job not found.' });
    }

    let linkedJobPayment: any = null;
    {
      const linkedJobPaymentId = String(targetJob?.paymentTransactionId || targetJob?.walletTxId || '').trim();
      const allPaymentTransactions = await PaymentRepository.getAllAsync(undefined, { includeProofScreenshot: false });
      linkedJobPayment = linkedJobPaymentId
        ? allPaymentTransactions.find((item: any) => String(item.id) === linkedJobPaymentId)
        : allPaymentTransactions.find((item: any) =>
            isJobPaymentType(item) &&
            String(item.jobIdRef || '') === String(req.params.id)
          );
      const linkedPaymentMatchesJob = Boolean(
        linkedJobPayment &&
        isMatchingJobPaymentTx(linkedJobPayment, String(req.params.id), targetJob?.submittedByUserId)
      );
      if (linkedJobPayment && !linkedPaymentMatchesJob) {
        return res.status(409).json({ success: false, message: 'The linked payment does not belong to this job submission. Finance reconciliation is required.' });
      }
      if (targetJob?.paymentStatus === 'Pending' ||
        targetJob?.paymentStatus === 'Refunded' ||
        (targetJob?.paymentStatus === 'Paid' && !linkedJobPayment) ||
        (targetJob?.paymentStatus === 'Escrow' && (!linkedJobPayment || linkedJobPayment.escrowStatus !== 'HELD')) ||
        (linkedJobPayment && linkedJobPayment.status !== 'Success')) {
        return res.status(409).json({
          success: false,
          message: 'This job purchase has not been successfully paid, or its payment was refunded. Verify the payment before approving the job content.'
        });
      }
    }

    if (targetJob && !force) {
      const hasExplicitDuplicateMarker = Boolean(
        targetJob.isDuplicate === true ||
        targetJob.duplicateCheckFailed === true ||
        targetJob.duplicateOfJobId
      );
      if (hasExplicitDuplicateMarker) {
        return res.status(409).json({
          success: false,
          isDuplicate: true,
          duplicateCheckFailed: targetJob.duplicateCheckFailed === true,
          duplicateOfJobId: targetJob.duplicateOfJobId,
          message: targetJob.duplicateCheckFailed
            ? 'Approval blocked: duplicate verification previously failed. Review this record and confirm it is unique before taking an explicit override action.'
            : 'Approval blocked: this record is already marked as a duplicate. Use Keep Original + Delete Duplicate or Overwrite Original in the Scraper Duplicate Review queue.'
        });
      }

      if (isScrapedJob(targetJob)) {
        const missingFields = calculateJobMissingFields(targetJob);
        if (missingFields.length > 0) {
          return res.status(422).json({
            success: false,
            hasMissingFields: true,
            missingFields,
            message: `Approval blocked: Scraped job is missing required factual fields (${missingFields.join(', ')}). Please use Quick Edit to provide required information before publishing.`
          });
        }
      }

      const liveJobs = (await JobRepository.getAll({ limit: 10000 })).jobs;
      const otherPending = pendingList.filter(j => j.id !== req.params.id);
      const dupCheck = detectJobDuplicate(targetJob, liveJobs, otherPending);
      if (dupCheck.isDuplicate && dupCheck.confidence >= 80) {
        return res.status(409).json({
          success: false,
          isDuplicate: true,
          duplicateResult: dupCheck,
          message: `Approval blocked: Detected as duplicate of "${dupCheck.matchedExistingJob?.title || 'existing listing'}" (${dupCheck.confidence}% match). Pass force: true to override.`
        });
      }
    }

    let settledEscrowJob = false;
    if (linkedJobPayment && linkedJobPayment.status === 'Success') {
      const isEscrowJobPurchase = linkedJobPayment.type === 'Wallet Deposit' && Boolean(linkedJobPayment.jobPurchaseSnapshot);
      if (isEscrowJobPurchase || Number(linkedJobPayment.amount || 0) > 0) {
        await PaymentRepository.resolveJobPostingPayment(
          String(linkedJobPayment.id),
          'approve',
          (req as any).user?.name || 'Administrator',
          (req as any).user?.role || 'Job Moderator'
        );
        settledEscrowJob = isEscrowJobPurchase;
      }
    }

    let approved = await JobRepository.approvePending(req.params.id);
    if (!approved) {
      return res.status(404).json({ success: false, message: 'Pending job not found.' });
    }
    if (settledEscrowJob) {
      approved = await JobRepository.update(approved.id, {
        paymentStatus: 'Paid',
        escrowStatus: 'CAPTURED'
      }) || approved;
    }
    if (approved.submittedByUserId && deriveJobSourceType(approved) === 'user_posted') {
      try {
        const eventId = `notif-job-approved-${approved.id}-${approved.updatedAt || approved.postedAt || 'approved'}`;
        await NotificationRepository.createAsync({ userId: String(approved.submittedByUserId), title: 'Job Listing Approved', message: `Your job listing \"${approved.title}\" has been approved and is now live on the portal.`, type: 'success', channel: 'in-app', eventId, idempotencyKey: eventId, metadata: { jobId: approved.id, jobTitle: approved.title, status: approved.status, actionType: 'view_my_jobs', actionLabel: 'View Live Job', actionTab: 'my-jobs', targetId: approved.id } }, 'System - Job Moderation');
      } catch (notificationError) { console.error(`[Job Approval Notification] Failed to notify submitter for ${approved.id}:`, notificationError); }
    }
    if (approved.submittedByUserId && deriveJobSourceType(approved) === 'user_posted') {
      try {
        const transactionalConfig = await getTransactionalMessageConfig();
        if (transactionalConfig.masterEnabled === true && transactionalConfig.events?.job_status_update?.enabled === true) {
          const owner = await UserRepository.getByIdAsync(String(approved.submittedByUserId));
          if (owner) await sendConfiguredTransactionalEvent(owner, 'job_status_update', {
            message: `Your job listing "${approved.title}" has been approved and is now live on the portal.`,
            eventKey: `job-approved:${String(approved.id)}:${String(approved.updatedAt || approved.postedAt || 'approved')}`
          });
        }
      } catch (transactionalError: any) {
        console.warn('[Job Approval Transactional Notice] Could not send:', transactionalError?.message || transactionalError);
      }
    }
    try { await dispatchPremiumInstantJobAlerts(approved); } catch (alertError: any) { console.error('[Premium Job Alerts] Single approval dispatch failed:', alertError?.message || alertError); }
    try { await dispatchAllSmsPackageJobAlert(approved); } catch (alertError: any) { console.error('[All SMS Job Alerts] Single approval dispatch failed:', alertError?.message || alertError); }
    await triggerUnifiedJobEvents(approved);
    await enqueueGoogleIndexingNotification(approved, 'URL_UPDATED');
    try { await maybeNotifyEarlyAccessUnlock(approved); } catch (eaErr: any) { console.error('[Early Access Alert] Single approval dispatch failed:', eaErr?.message || eaErr); }
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Job Moderator',
      action: 'Job Approved & Published Live',
      target: `${approved.title} at ${approved.company}`,
      status: 'Success'
    }, 'POST /api/jobs/queue/pending/:id/approve');
    res.json({
      success: true,
      job: approved,
      message: 'Job approved and live on portal!',
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/queue/pending/:id/approve:', err);
    res.status(500).json({ success: false, message: err.message || 'Error approving job' });
  }
});

// 4. Reject Pending Job
jobRouter.post('/queue/pending/:id/reject', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { id } = req.params;
    const reason = typeof req.body?.reason === 'string'
      ? req.body.reason.trim().slice(0, 4000)
      : 'Details did not meet submission criteria.';

    const target = await JobRepository.getPendingById(id);
    const sourceType = deriveJobSourceType(target);
    const isScraped = isScrapedJob(target);
    if (target && sourceType === 'user_posted' && req.body && 'reason' in req.body && !req.body.reason?.trim()) {
      return res.status(400).json({ success: false, message: 'Please provide a clear correction reason so the job owner knows what to fix.' });
    }

    let jobPaymentRefund: any = null;
    let isEscrowJobRefund = false;
    if (target && sourceType === 'user_posted') {
      const linkedPaymentId = String(target.paymentTransactionId || target.walletTxId || '').trim();
      const allPaymentTransactions = await PaymentRepository.getAllAsync(undefined, { includeProofScreenshot: false });
      const linkedPayment = linkedPaymentId
        ? allPaymentTransactions.find((item: any) => String(item.id) === linkedPaymentId)
        : allPaymentTransactions.find((item: any) =>
            isJobPaymentType(item) &&
            String(item.jobIdRef || '') === String(target.id)
          );
      if (linkedPayment && !isMatchingJobPaymentTx(linkedPayment, String(target.id), target.submittedByUserId)) {
        return res.status(409).json({ success: false, message: 'The linked payment does not belong to this job submission. Finance reconciliation is required.' });
      }
      if ((target.paymentStatus === 'Paid' || target.paymentStatus === 'Escrow') && !linkedPayment) {
        return res.status(409).json({
          success: false,
          message: 'This job has a paid/escrow status but no verifiable payment transaction. Finance reconciliation is required before rejection/refund.'
        });
      }
      isEscrowJobRefund = Boolean(linkedPayment && linkedPayment.type === 'Wallet Deposit' && linkedPayment.jobPurchaseSnapshot);
      if (linkedPayment?.status === 'Success') {
        jobPaymentRefund = await PaymentRepository.resolveJobPostingPayment(
          String(linkedPayment.id),
          'refund',
          (req as any).user?.name || 'Administrator',
          (req as any).user?.role || 'Job Moderator',
          reason || 'Job content rejected by administrator.'
        );
      } else if (linkedPayment?.status === 'Refunded') {
        jobPaymentRefund = {
          transaction: linkedPayment,
          alreadySettled: true,
          refundReferenceId: linkedPayment.refundReferenceId
        };
      }
    }

    const rejected = await JobRepository.rejectPending(id, reason, {
      name: (req as any).user?.name || 'Administrator',
      role: (req as any).user?.role || 'Job Moderator'
    });
    if (!rejected) {
      return res.status(404).json({ success: false, message: 'Pending job not found.' });
    }
    if (jobPaymentRefund?.refundReferenceId) {
      await JobRepository.update(id, {
        paymentStatus: 'Refunded',
        ...(isEscrowJobRefund ? { escrowStatus: 'RELEASED' } : {}),
        paymentRefundReferenceId: jobPaymentRefund.refundReferenceId,
        paymentRefundedAt: new Date().toISOString()
      });
    }

    let notificationSent = false;
    let transactionalRecipientUserId = '';
    // Check source type and scraper flags authoritatively
    // Only notify genuine user-posted listings with a verified submittedByUserId
    if (target && sourceType === 'user_posted' && target.submittedByUserId) {
      try {
        const recipientUserId = String(target.submittedByUserId);
        transactionalRecipientUserId = recipientUserId;
        const recipient = await UserRepository.getByIdAsync(recipientUserId);
        if (recipient) {
          const rejectionReason = reason || 'Details did not meet submission criteria.';
          const body = `Your job submission "${target.title}" was not approved. Reason: ${rejectionReason}${jobPaymentRefund?.refundReferenceId ? ` Verified payment of PKR ${Number(jobPaymentRefund.transaction?.refundedAmount || 0).toLocaleString()} has been released to your wallet.` : ''}`;
          const stableEventId = `notif-job-reject-${id}`;

          await NotificationRepository.createAsync({
            userId: recipientUserId,
            title: 'Job Submission Rejected',
            message: body,
            type: 'warning',
            channel: 'in-app',
            eventId: stableEventId,
            idempotencyKey: stableEventId,
            metadata: {
              jobId: id,
              jobTitle: target.title,
              reason: rejectionReason,
              actionType: 'resubmit_job',
              actionLabel: 'Edit & Resubmit',
              actionTab: 'my-jobs',
              targetId: id
            }
          }, 'System - Job Moderation');
          notificationSent = true;
        }
      } catch (notifErr) {
        console.error(`Failed to dispatch rejection notification for job ${id}:`, notifErr);
      }
    }

    if (transactionalRecipientUserId) {
      try {
        const transactionalConfig = await getTransactionalMessageConfig();
        if (transactionalConfig.masterEnabled === true && transactionalConfig.events?.job_status_update?.enabled === true) {
          const owner = await UserRepository.getByIdAsync(transactionalRecipientUserId);
          if (owner) await sendConfiguredTransactionalEvent(owner, 'job_status_update', {
            message: `Your job submission "${target?.title || 'Job listing'}" was not approved. Reason: ${reason || 'Details did not meet submission criteria.'}`,
            eventKey: `job-rejected:${String(id)}:${String(target?.updatedAt || target?.postedAt || 'rejected')}`
          });
        }
      } catch (transactionalError: any) {
        console.warn('[Job Rejection Transactional Notice] Could not send:', transactionalError?.message || transactionalError);
      }
    }

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Job Moderator',
      action: 'Job Rejected',
      target: `Job ID ${id} (${isScraped ? 'Scraped' : sourceType}) Reason: ${reason || 'None specified'}`,
      status: 'Success',
      metadata: {
        jobId: id,
        sourceType: isScraped ? 'scraped' : sourceType,
        notificationSent,
        paymentRefundReferenceId: jobPaymentRefund?.refundReferenceId,
        paymentRefunded: Boolean(jobPaymentRefund?.refundReferenceId),
        notificationSkipped: !notificationSent
      }
    }, 'POST /api/jobs/queue/pending/:id/reject');

    res.json({
      success: true,
      message: 'Job rejected.',
      notificationSent,
      paymentRefundReferenceId: jobPaymentRefund?.refundReferenceId,
      paymentRefunded: Boolean(jobPaymentRefund?.refundReferenceId),
      sourceType: isScraped ? 'scraped' : sourceType,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/queue/pending/:id/reject:', err);
    res.status(500).json({ success: false, message: err.message || 'Error rejecting job' });
  }
});

// 5. Bulk Delete Jobs
jobRouter.post('/bulk-delete', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'Array of job IDs is required.' });
    }
    // Reject oversized batches rather than silently truncating IDs and
    // reporting a misleading successful deletion for the first 500 only.
    if (ids.length > 500) {
      return res.status(400).json({
        success: false,
        message: 'Bulk deletion is limited to 500 jobs per request. Please split the selection into smaller batches.'
      });
    }
    const safeIds = Array.from(new Set(ids.map((id: unknown) => String(id).trim()).filter(Boolean)));

    const result = await JobRepository.bulkDeleteWithClassification(safeIds);

    let notificationsSent = 0;
    let notificationsSkipped = result.scrapedCount + result.adminCreatedCount + result.unknownCount;
    const remainingIdSet = new Set(result.remainingIds);
    const deletedUserPostedJobs = result.userPostedJobs.filter((job) => !remainingIdSet.has(String(job.id)));

    // Send notifications ONLY for user-posted jobs confirmed absent after deletion.
    if (deletedUserPostedJobs.length > 0) {
      const userJobMap = new Map<string, any[]>();
      for (const job of deletedUserPostedJobs) {
        if (job.submittedByUserId) {
          const uId = String(job.submittedByUserId);
          if (!userJobMap.has(uId)) userJobMap.set(uId, []);
          userJobMap.get(uId)!.push(job);
        } else {
          notificationsSkipped++;
        }
      }

      for (const [userId, userJobs] of userJobMap.entries()) {
        try {
          const user = await UserRepository.getByIdAsync(userId);
          if (!user) {
            notificationsSkipped += userJobs.length;
            continue;
          }

          const sortedJobIds = Array.from(new Set(userJobs.map(j => j.id))).sort();
          const hashInput = JSON.stringify(['bulk-delete', userId, sortedJobIds]);
          const hash = crypto.createHash('sha256').update(hashInput).digest('hex');
          const stableEventId = `notif-job-bulk-delete-${hash}`;

          const titles = userJobs.map(j => `"${j.title}"`).slice(0, 3).join(', ');
          const extra = userJobs.length > 3 ? ` and ${userJobs.length - 3} more` : '';
          const body = userJobs.length === 1
            ? `Your job posting "${userJobs[0].title}" has been removed by administration.`
            : `${userJobs.length} of your job postings (${titles}${extra}) have been removed by administration.`;

          await NotificationRepository.createAsync({
            userId,
            title: 'Job Posting Removed',
            message: body,
            type: 'alert',
            channel: 'in-app',
            eventId: stableEventId,
            idempotencyKey: stableEventId,
            metadata: { userJobCount: userJobs.length, jobIds: sortedJobIds }
          }, 'System - Job Moderation');

          notificationsSent++;
        } catch (notifErr) {
          console.error(`Failed to dispatch deletion notification to user ${userId}:`, notifErr);
        }
      }
    }

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Bulk Jobs Deleted',
      target: `${result.deletedCount} of ${safeIds.length} jobs deleted (${result.scrapedCount} scraped, ${result.userPostedCount} user-posted, ${result.adminCreatedCount} admin-created)`,
      status: result.remainingIds.length === 0 ? 'Success' : 'Warning',
      metadata: {
        totalRequested: safeIds.length,
        deletedCount: result.deletedCount,
        remainingCount: result.remainingIds.length,
        scrapedDeletedCount: result.scrapedCount,
        userPostedDeletedCount: result.userPostedCount,
        adminCreatedDeletedCount: result.adminCreatedCount,
        unknownDeletedCount: result.unknownCount,
        notificationsSent,
        notificationsSkipped
      }
    }, 'POST /api/jobs/bulk-delete');

    res.json({
      success: result.remainingIds.length === 0,
      deletedCount: result.deletedCount,
      remainingIds: result.remainingIds,
      ...(result.remainingIds.length > 0
        ? { message: `Some selected jobs could not be deleted. ${result.remainingIds.length} job(s) remain; retry those IDs.` }
        : {}),
      scrapedDeletedCount: result.scrapedCount,
      userPostedDeletedCount: result.userPostedCount,
      notificationsSent,
      notificationsSkipped,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/bulk-delete:', err);
    res.status(500).json({ success: false, message: err.message || 'Error in bulk delete' });
  }
});

// 6. Bulk Approve Pending Jobs
jobRouter.post('/bulk-approve', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { ids, force = false } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'Array of job IDs is required.' });
    }

    let idsToApprove = ids;
    let duplicateWarnings: any[] = [];
    let missingFieldWarnings: any[] = [];
    let unresolvedErrors: { id: string; error: string }[] = [];

    // Payment checks are unconditional: force may bypass duplicate detection, never payment verification.
    const paymentPendingJobs = await JobRepository.getPendingByIds(ids.map(String));
    const paymentPendingMap = new Map<string, any>();
    for (const job of paymentPendingJobs) {
      if (job?.id) paymentPendingMap.set(String(job.id), job);
    }
    const allJobPaymentTransactions = await PaymentRepository.getAllAsync(undefined, { includeProofScreenshot: false });
    const paymentBlockedIds = new Set<string>();
    const linkedPaymentByJobId = new Map<string, any>();
    for (const id of ids) {
      const job = paymentPendingMap.get(String(id));
      const linkedPaymentId = String(job?.paymentTransactionId || job?.walletTxId || '').trim();
      const tx = linkedPaymentId
        ? allJobPaymentTransactions.find((item: any) => String(item.id) === linkedPaymentId)
        : allJobPaymentTransactions.find((item: any) =>
            isJobPaymentType(item) &&
            String(item.jobIdRef || '') === String(id)
          );
      if (tx && !isMatchingJobPaymentTx(tx, String(id), job?.submittedByUserId)) {
        paymentBlockedIds.add(String(id));
        unresolvedErrors.push({ id: String(id), error: 'Linked job payment does not match this job/user. Finance reconciliation is required.' });
        continue;
      }
      if (job?.paymentStatus === 'Pending' || job?.paymentStatus === 'Refunded' ||
        (job?.paymentStatus === 'Paid' && !tx) ||
        (job?.paymentStatus === 'Escrow' && (!tx || tx.escrowStatus !== 'HELD')) ||
        (tx && tx.status !== 'Success')) {
        paymentBlockedIds.add(String(id));
        unresolvedErrors.push({ id: String(id), error: 'Job payment is pending, rejected or refunded. Verify the linked Purchase ID before approving job content.' });
        continue;
      }
      if (tx) linkedPaymentByJobId.set(String(id), tx);
    }
    idsToApprove = ids.filter((id: string) => !paymentBlockedIds.has(String(id)));

    if (!force) {
      const liveJobs = (await JobRepository.getAll({ limit: 10000 })).jobs;
      const allPending = await JobRepository.getPending();
      const pendingMap = new Map<string, any>();
      for (const j of allPending) {
        if (j && j.id) pendingMap.set(j.id, j);
      }

      const missingIds = ids.filter(id => !pendingMap.has(id));
      if (missingIds.length > 0) {
        const additionalPending = await JobRepository.getPendingByIds(missingIds);
        for (const j of additionalPending) {
          if (j && j.id) pendingMap.set(j.id, j);
        }
      }

      const allPendingItems = Array.from(pendingMap.values());
      const validIds: string[] = [];

      for (const id of idsToApprove) {
        const pendingJob = pendingMap.get(id);
        if (!pendingJob) {
          unresolvedErrors.push({ id, error: `Pending job with ID "${id}" could not be found or processed.` });
          continue;
        }

        if (isScrapedJob(pendingJob)) {
          const missingFields = calculateJobMissingFields(pendingJob);
          if (missingFields.length > 0) {
            missingFieldWarnings.push({ id, title: pendingJob.title, missingFields });
            continue;
          }
        }
        if (pendingJob.isDuplicate === true || pendingJob.duplicateCheckFailed === true || pendingJob.duplicateOfJobId) {
          duplicateWarnings.push({
            id,
            title: pendingJob.title,
            match: pendingJob.duplicateMatchedJob || {
              isDuplicate: true,
              confidence: pendingJob.duplicateScore || 0,
              reason: pendingJob.duplicateCheckFailed
                ? 'Duplicate verification failed; admin review is required.'
                : (pendingJob.duplicateMatchReason || 'This job is already marked as a duplicate.')
            }
          });
          continue;
        }

        const otherPending = allPendingItems.filter(j => j.id !== id);
        const dup = detectJobDuplicate(pendingJob, liveJobs, otherPending);
        if (dup.isDuplicate && dup.confidence >= 80) {
          duplicateWarnings.push({ id, title: pendingJob.title, match: dup });
          continue;
        }
        validIds.push(id);
      }
      idsToApprove = validIds;
    }

    const bulkApproveReadyIds: string[] = [];
    const settledEscrowJobIds = new Set<string>();
    for (const id of idsToApprove) {
      const linkedTx = linkedPaymentByJobId.get(String(id));
      if (linkedTx && linkedTx.status === 'Success') {
        const isEscrowJobPurchase = linkedTx.type === 'Wallet Deposit' && Boolean(linkedTx.jobPurchaseSnapshot);
        if (isEscrowJobPurchase || Number(linkedTx.amount || 0) > 0) {
          try {
            await PaymentRepository.resolveJobPostingPayment(
              String(linkedTx.id),
              'approve',
              (req as any).user?.name || 'Administrator',
              (req as any).user?.role || 'Admin'
            );
            if (isEscrowJobPurchase) settledEscrowJobIds.add(String(id));
          } catch (settleErr: any) {
            unresolvedErrors.push({ id: String(id), error: settleErr?.message || 'Escrow settlement failed during approval.' });
            continue;
          }
        }
      }
      bulkApproveReadyIds.push(id);
    }

    const result = await JobRepository.bulkApprovePending(bulkApproveReadyIds);
    for (let idx = 0; idx < (result.approvedJobs || []).length; idx++) {
      const approvedJob = result.approvedJobs[idx];
      if (settledEscrowJobIds.has(String(approvedJob?.id))) {
        const updatedApproved = await JobRepository.update(String(approvedJob.id), {
          paymentStatus: 'Paid',
          escrowStatus: 'CAPTURED'
        });
        if (updatedApproved) result.approvedJobs[idx] = updatedApproved;
      }
      try { await dispatchPremiumInstantJobAlerts(result.approvedJobs[idx]); } catch (alertError: any) { console.error('[Premium Job Alerts] Bulk approval dispatch failed:', alertError?.message || alertError); }
      try { await dispatchAllSmsPackageJobAlert(result.approvedJobs[idx]); } catch (alertError: any) { console.error('[All SMS Job Alerts] Bulk approval dispatch failed:', alertError?.message || alertError); }
      await triggerUnifiedJobEvents(result.approvedJobs[idx]);
      await enqueueGoogleIndexingNotification(result.approvedJobs[idx], 'URL_UPDATED');
      try { await maybeNotifyEarlyAccessUnlock(result.approvedJobs[idx]); } catch (eaErr: any) { console.error('[Early Access Alert] Bulk approval dispatch failed:', eaErr?.message || eaErr); }
    }
    const combinedErrors = [...unresolvedErrors, ...result.errors];
    const totalFailureCount = combinedErrors.length;
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Bulk Jobs Approved',
      target: `${result.successCount} jobs approved (${totalFailureCount} failed, ${duplicateWarnings.length} duplicates skipped, ${missingFieldWarnings.length} missing fields skipped)`,
      status: totalFailureCount === 0 ? 'Success' : 'Warning'
    }, 'POST /api/jobs/bulk-approve');
    const hasFailures = totalFailureCount > 0;
    const isFullySuccessful = !hasFailures && result.successCount > 0;
    res.json({
      success: isFullySuccessful,
      successCount: result.successCount,
      failureCount: totalFailureCount,
      skippedDuplicatesCount: duplicateWarnings.length,
      skippedMissingFieldsCount: missingFieldWarnings.length,
      duplicateWarnings,
      missingFieldWarnings,
      errors: combinedErrors,
      approvedCount: result.successCount,
      approvedJobs: result.approvedJobs,
      message: `${result.successCount} jobs approved.${hasFailures ? ` (${totalFailureCount} failed)` : ''}${duplicateWarnings.length > 0 ? ` (${duplicateWarnings.length} duplicates skipped)` : ''}${missingFieldWarnings.length > 0 ? ` (${missingFieldWarnings.length} skipped with missing fields)` : ''}`,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/bulk-approve:', err);
    res.status(500).json({ success: false, message: err.message || 'Error in bulk approve' });
  }
});

// 7. Bulk Reject Pending Jobs
jobRouter.post('/bulk-reject', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { ids } = req.body || {};
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 4000) : '';
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'Array of job IDs is required.' });
    }
    const safeIds = ids.slice(0, 500).map(String);
    if (!reason) {
      const pendingBefore = await JobRepository.getJobsByIds(safeIds);
      const includesUserSubmission = pendingBefore.some((job: any) =>
        job.status === 'Pending' && deriveJobSourceType(job) === 'user_posted' && Boolean(job.submittedByUserId)
      );
      if (includesUserSubmission) {
        return res.status(400).json({ success: false, message: 'Please provide a clear correction reason before bulk-rejecting user-submitted jobs.' });
      }
    }
    const pendingBeforeRefund = await JobRepository.getJobsByIds(safeIds);
    const allPaymentTransactionsForRefund = await PaymentRepository.getAllAsync(undefined, { includeProofScreenshot: false });
    const bulkJobRefunds: Array<{ jobId: string; title: string; amount: number; refundReferenceId: string; isEscrow: boolean }> = [];
    for (const job of pendingBeforeRefund) {
      if (!job || job.status !== 'Pending' || deriveJobSourceType(job) !== 'user_posted') continue;
      const paymentId = String(job.paymentTransactionId || job.walletTxId || '').trim();
      const paymentTx = paymentId
        ? allPaymentTransactionsForRefund.find((item: any) => String(item.id) === paymentId)
        : allPaymentTransactionsForRefund.find((item: any) =>
            isJobPaymentType(item) &&
            String(item.jobIdRef || '') === String(job.id)
          );
      if (paymentTx && !isMatchingJobPaymentTx(paymentTx, String(job.id), job.submittedByUserId)) {
        return res.status(409).json({ success: false, message: `Job "${job.title}" has a payment reference that does not belong to this job/user. Finance reconciliation is required.` });
      }
      if ((job.paymentStatus === 'Paid' || job.paymentStatus === 'Escrow') && !paymentTx) {
        return res.status(409).json({
          success: false,
          message: `Job "${job.title}" has a paid/escrow status but no verifiable payment transaction. Finance reconciliation is required before bulk rejection.`
        });
      }
      const isEscrowJob = Boolean(paymentTx && paymentTx.type === 'Wallet Deposit' && paymentTx.jobPurchaseSnapshot);
      if (paymentTx?.status === 'Success') {
        const refund = await PaymentRepository.resolveJobPostingPayment(
          String(paymentTx.id),
          'refund',
          (req as any).user?.name || 'Administrator',
          (req as any).user?.role || 'Job Moderator',
          reason || 'Job content rejected in bulk by administrator.'
        );
        if (refund.refundReferenceId) {
          bulkJobRefunds.push({
            jobId: String(job.id),
            title: String(job.title || ''),
            amount: Number(refund.transaction?.refundedAmount || paymentTx.escrowAmount || paymentTx.amount || 0),
            refundReferenceId: refund.refundReferenceId,
            isEscrow: isEscrowJob
          });
        }
      } else if (paymentTx?.status === 'Refunded' && paymentTx.refundReferenceId) {
        bulkJobRefunds.push({
          jobId: String(job.id),
          title: String(job.title || ''),
          amount: Number(paymentTx.refundedAmount || paymentTx.escrowAmount || paymentTx.amount || 0),
          refundReferenceId: String(paymentTx.refundReferenceId),
          isEscrow: isEscrowJob
        });
      }
    }

    const result = await JobRepository.bulkRejectPendingWithClassification(safeIds, reason, {
      name: (req as any).user?.name || 'Administrator',
      role: (req as any).user?.role || 'Job Moderator'
    });
    for (const refund of bulkJobRefunds) {
      await JobRepository.update(refund.jobId, {
        paymentStatus: 'Refunded',
        ...(refund.isEscrow ? { escrowStatus: 'RELEASED' } : {}),
        paymentRefundReferenceId: refund.refundReferenceId,
        paymentRefundedAt: new Date().toISOString()
      });
    }

    let notificationsSent = 0;
    let notificationsSkipped = result.scrapedCount;

    // Send notifications ONLY to authentic user_posted jobs with verified submittedByUserId
    if (result.userPostedJobs.length > 0) {
      const userJobMap = new Map<string, any[]>();
      for (const job of result.userPostedJobs) {
        if (job.submittedByUserId && !isScrapedJob(job)) {
          const uId = String(job.submittedByUserId);
          if (!userJobMap.has(uId)) userJobMap.set(uId, []);
          userJobMap.get(uId)!.push(job);
        } else {
          notificationsSkipped++;
        }
      }

      for (const [userId, userJobs] of userJobMap.entries()) {
        try {
          const user = await UserRepository.getByIdAsync(userId);
          if (!user) {
            notificationsSkipped += userJobs.length;
            continue;
          }

          const rejectionReason = reason || 'Details did not meet submission criteria.';
          const sortedJobIds = Array.from(new Set(userJobs.map(j => j.id))).sort();
          const hashInput = JSON.stringify(['bulk-reject', userId, sortedJobIds, rejectionReason]);
          const hash = crypto.createHash('sha256').update(hashInput).digest('hex');
          const stableEventId = `notif-job-bulk-reject-${hash}`;

          const titles = userJobs.map(j => `"${j.title}"`).slice(0, 3).join(', ');
          const extra = userJobs.length > 3 ? ` and ${userJobs.length - 3} more` : '';
          const refundedForUser = bulkJobRefunds.filter((refund) => userJobs.some((job) => String(job.id) === refund.jobId));
          const refundTotal = refundedForUser.reduce((sum, refund) => sum + refund.amount, 0);
          const refundNotice = refundTotal > 0 ? ` Verified payments totaling PKR ${refundTotal.toLocaleString()} have been released to your wallet.` : '';
          const body = userJobs.length === 1
            ? `Your job submission "${userJobs[0].title}" was not approved. Reason: ${rejectionReason}${refundNotice}`
            : `${userJobs.length} of your job submissions (${titles}${extra}) were not approved. Reason: ${rejectionReason}${refundNotice}`;

          await NotificationRepository.createAsync({
            userId,
            title: 'Job Submission Rejected',
            message: body,
            type: 'warning',
            channel: 'in-app',
            eventId: stableEventId,
            idempotencyKey: stableEventId,
            metadata: {
              userJobCount: userJobs.length,
              jobIds: sortedJobIds,
              reason: rejectionReason,
              actionType: 'resubmit_job',
              actionLabel: 'View My Jobs',
              actionTab: 'my-jobs',
              targetId: sortedJobIds[0]
            }
          }, 'System - Job Moderation');

          notificationsSent++;
        } catch (notifErr) {
          console.error(`Failed to dispatch rejection notification to user ${userId}:`, notifErr);
        }
      }
    }

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Bulk Jobs Rejected',
      target: `${result.successCount} jobs rejected (${result.scrapedCount} scraped, ${result.userPostedCount} user-posted, ${result.failureCount} failed)`,
      status: result.failureCount === 0 ? 'Success' : 'Warning',
      metadata: {
        totalRequested: safeIds.length,
        rejectedCount: result.successCount,
        scrapedRejectedCount: result.scrapedCount,
        userPostedRejectedCount: result.userPostedCount,
        notificationsSent,
        notificationsSkipped,
        paymentRefunds: bulkJobRefunds,
        failureCount: result.failureCount
      }
    }, 'POST /api/jobs/bulk-reject');

    res.json({
      success: true,
      successCount: result.successCount,
      rejectedCount: result.successCount,
      scrapedRejectedCount: result.scrapedCount,
      userPostedRejectedCount: result.userPostedCount,
      notificationsSent,
      notificationsSkipped,
      paymentRefunds: bulkJobRefunds,
      failureCount: result.failureCount,
      errors: result.errors,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/bulk-reject:', err);
    res.status(500).json({ success: false, message: err.message || 'Error in bulk reject' });
  }
});

// 8. Bulk Delete Duplicates (Delete Selected Duplicates)
jobRouter.post('/bulk-delete-duplicates', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'Array of duplicate job IDs is required.' });
    }
    const result = await JobRepository.bulkDeleteDuplicates(ids);
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Bulk Duplicate Jobs Deleted',
      target: `${result.successCount} duplicate jobs deleted (${result.failureCount} failed)`,
      status: result.failureCount === 0 ? 'Success' : 'Warning'
    }, 'POST /api/jobs/bulk-delete-duplicates');
    res.json({
      success: true,
      successCount: result.successCount,
      failureCount: result.failureCount,
      errors: result.errors,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/bulk-delete-duplicates:', err);
    const isDbUnavailable = isTransientMongoError(err) || String(err?.message || '').toLowerCase().includes('mongo');
    res.status(isDbUnavailable ? 503 : 500).json({
      success: false,
      errorType: isDbUnavailable ? 'DatabaseUnavailable' : 'Error',
      message: err.message || 'Error deleting duplicate jobs'
    });
  }
});
jobRouter.post('/duplicates/bulk-delete', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'Array of duplicate job IDs is required.' });
    }
    const result = await JobRepository.bulkDeleteDuplicates(ids);
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Bulk Duplicate Jobs Deleted',
      target: `${result.successCount} duplicate jobs deleted (${result.failureCount} failed)`,
      status: result.failureCount === 0 ? 'Success' : 'Warning'
    }, 'POST /api/jobs/duplicates/bulk-delete');
    res.json({
      success: true,
      successCount: result.successCount,
      failureCount: result.failureCount,
      errors: result.errors,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/duplicates/bulk-delete:', err);
    const isDbUnavailable = isTransientMongoError(err) || String(err?.message || '').toLowerCase().includes('mongo');
    res.status(isDbUnavailable ? 503 : 500).json({
      success: false,
      errorType: isDbUnavailable ? 'DatabaseUnavailable' : 'Error',
      message: err.message || 'Error deleting duplicate jobs'
    });
  }
});

// 9. Keep Original + Delete Duplicates
jobRouter.post('/keep-original-delete-duplicates', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'Array of duplicate job IDs is required.' });
    }
    const result = await JobRepository.keepOriginalAndDeleteDuplicates(ids);
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Keep Original + Delete Duplicates Processed',
      target: `${result.successCount} duplicates removed while original preserved (${result.failureCount} failed)`,
      status: result.failureCount === 0 ? 'Success' : 'Warning'
    }, 'POST /api/jobs/keep-original-delete-duplicates');
    res.json({
      success: true,
      successCount: result.successCount,
      failureCount: result.failureCount,
      errors: result.errors,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/keep-original-delete-duplicates:', err);
    const isDbUnavailable = isTransientMongoError(err) || String(err?.message || '').toLowerCase().includes('mongo');
    res.status(isDbUnavailable ? 503 : 500).json({
      success: false,
      errorType: isDbUnavailable ? 'DatabaseUnavailable' : 'Error',
      message: err.message || 'Error processing keep original'
    });
  }
});
jobRouter.post('/duplicates/keep-original', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'Array of duplicate job IDs is required.' });
    }
    const result = await JobRepository.keepOriginalAndDeleteDuplicates(ids);
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Keep Original + Delete Duplicates Processed',
      target: `${result.successCount} duplicates removed while original preserved (${result.failureCount} failed)`,
      status: result.failureCount === 0 ? 'Success' : 'Warning'
    }, 'POST /api/jobs/duplicates/keep-original');
    res.json({
      success: true,
      successCount: result.successCount,
      failureCount: result.failureCount,
      errors: result.errors,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/duplicates/keep-original:', err);
    const isDbUnavailable = isTransientMongoError(err) || String(err?.message || '').toLowerCase().includes('mongo');
    res.status(isDbUnavailable ? 503 : 500).json({
      success: false,
      errorType: isDbUnavailable ? 'DatabaseUnavailable' : 'Error',
      message: err.message || 'Error processing keep original'
    });
  }
});

// 10. Overwrite Original with Duplicate Data
jobRouter.post('/overwrite-original', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'Array of duplicate job IDs is required.' });
    }
    const result = await JobRepository.overwriteOriginalWithDuplicates(ids);
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Overwrite Original with Duplicate Data',
      target: `${result.successCount} originals overwritten with duplicate data (${result.failureCount} failed)`,
      status: result.failureCount === 0 ? 'Success' : 'Warning'
    }, 'POST /api/jobs/overwrite-original');
    res.json({
      success: true,
      successCount: result.successCount,
      failureCount: result.failureCount,
      errors: result.errors,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/overwrite-original:', err);
    const isDbUnavailable = isTransientMongoError(err) || String(err?.message || '').toLowerCase().includes('mongo');
    res.status(isDbUnavailable ? 503 : 500).json({
      success: false,
      errorType: isDbUnavailable ? 'DatabaseUnavailable' : 'Error',
      message: err.message || 'Error overwriting original with duplicate'
    });
  }
});
jobRouter.post('/duplicates/overwrite-original', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'Array of duplicate job IDs is required.' });
    }
    const result = await JobRepository.overwriteOriginalWithDuplicates(ids);
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Overwrite Original with Duplicate Data',
      target: `${result.successCount} originals overwritten with duplicate data (${result.failureCount} failed)`,
      status: result.failureCount === 0 ? 'Success' : 'Warning'
    }, 'POST /api/jobs/duplicates/overwrite-original');
    res.json({
      success: true,
      successCount: result.successCount,
      failureCount: result.failureCount,
      errors: result.errors,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/duplicates/overwrite-original:', err);
    const isDbUnavailable = isTransientMongoError(err) || String(err?.message || '').toLowerCase().includes('mongo');
    res.status(isDbUnavailable ? 503 : 500).json({
      success: false,
      errorType: isDbUnavailable ? 'DatabaseUnavailable' : 'Error',
      message: err.message || 'Error overwriting original with duplicate'
    });
  }
});

// 8. Bulk Update Jobs
jobRouter.post('/bulk-update', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { jobs: updatedList } = req.body;
    if (!Array.isArray(updatedList) || updatedList.length === 0) {
      return res.status(400).json({ success: false, message: 'Array of jobs is required.' });
    }
    const updatedCount = await JobRepository.bulkUpdate(updatedList);
    res.json({ success: true, updatedCount });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/bulk-update:', err);
    res.status(500).json({ success: false, message: err.message || 'Error in bulk update' });
  }
});

// 9. Bulk Add Jobs
jobRouter.post('/bulk-add', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { jobs: batchJobs, status = 'Approved' } = req.body;
    if (!Array.isArray(batchJobs) || batchJobs.length === 0) {
      return res.status(400).json({ success: false, message: 'Array of jobs is required.' });
    }
    const isLive = status === 'Approved';
    const result = isLive 
      ? await JobRepository.createBatch(batchJobs, true)
      : await JobRepository.addPendingBatch(batchJobs);
    res.json({ success: true, result });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/bulk-add:', err);
    res.status(500).json({ success: false, message: err.message || 'Error in bulk add' });
  }
});

// 10. Batch Ingest & Persist Jobs (Direct MongoDB Storage - Admin Only)
jobRouter.post('/batch', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { jobs: batchJobs, autoPublish = false, autoApprove = false } = req.body;
    if (!Array.isArray(batchJobs) || batchJobs.length === 0) {
      return res.status(400).json({ success: false, message: 'Valid array of jobs is required.' });
    }

    const shouldApprove = autoPublish || autoApprove;
    const toLive: any[] = [];
    const toPending: any[] = [];

    for (const raw of batchJobs) {
      if (!raw || !raw.title) continue;
      if (shouldApprove || raw.status === 'Approved') {
        toLive.push({ ...raw, status: 'Approved' });
      } else {
        toPending.push({ ...raw, status: 'Pending' });
      }
    }

    let liveRes = { inserted: 0, updated: 0, total: 0 };
    let pendingRes = { inserted: 0, updated: 0, total: 0 };

    if (toLive.length > 0) {
      liveRes = await JobRepository.createBatch(toLive, true);
    }
    if (toPending.length > 0) {
      pendingRes = await JobRepository.addPendingBatch(toPending);
    }

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Job Batch Importer',
      action: 'Batch Ingestion & Persistence',
      target: `${batchJobs.length} Jobs (${toLive.length} Live, ${toPending.length} Pending)`,
      status: 'Success'
    }, 'POST /api/jobs/batch');

    res.json({
      success: true,
      totalReceived: batchJobs.length,
      liveCount: liveRes.total,
      pendingCount: pendingRes.total,
      insertedLive: liveRes.inserted,
      updatedLive: liveRes.updated,
      insertedPending: pendingRes.inserted,
      updatedPending: pendingRes.updated,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/batch:', err);
    res.status(500).json({ success: false, message: err.message || 'Error processing batch jobs' });
  }
});

export interface AdminImportValidationError {
  index: number;
  title?: string;
  message: string;
  type?: 'duplicate' | 'error';
  confidence?: number;
  duplicateCategory?: string;
  matchedJobId?: string;
  matchedJobTitle?: string;
}

const ADMIN_IMPORT_MAX_RECORDS = 500;
const ADMIN_IMPORT_DUPLICATE_THRESHOLD = 80;
const ADMIN_IMPORT_STRING_ARRAY_FIELDS = [
  'tags',
  'requirements',
  'benefits',
  'responsibilities',
  'responsibilitiesList',
  'advertisedPositions',
  'relatedSourceUrls',
  'duplicateTags'
] as const;

const ADMIN_IMPORT_DUPLICATE_CONTROL_FIELDS = [
  'isDuplicate',
  'duplicateScore',
  'duplicateCategory',
  'duplicateTags',
  'duplicateMatchReason',
  'duplicateOfJobId',
  'duplicateOfJobTitle',
  'duplicateMatchedCompany',
  'isDuplicateOverride',
  'duplicateOverrideNote',
  'duplicateDetectedAt'
] as const;

const ADMIN_IMPORT_REQUIRED_ATTACHMENT_STRINGS: Array<keyof Pick<JobAttachment, 'id' | 'name' | 'fileUrl' | 'fileType' | 'uploadedAt'>> = [
  'id',
  'name',
  'fileUrl',
  'fileType',
  'uploadedAt'
];

export function validateAdminImportAttachment(
  att: unknown,
  recordIndex: number,
  attIndex: number,
  recordLabel?: string
): AdminImportValidationError | null {
  if (
    att === null ||
    typeof att !== 'object' ||
    Array.isArray(att) ||
    Object.prototype.toString.call(att) !== '[object Object]'
  ) {
    return {
      index: recordIndex,
      title: recordLabel,
      type: 'error',
      message: `Record #${recordIndex + 1} (index ${recordIndex}): Attachment at attachments[${attIndex}] must be a plain object.`
    };
  }

  const obj = att as Record<string, unknown>;
  for (const field of ADMIN_IMPORT_REQUIRED_ATTACHMENT_STRINGS) {
    const val = obj[field];
    if (typeof val !== 'string' || !val.trim()) {
      return {
        index: recordIndex,
        title: recordLabel,
        type: 'error',
        message: `Record #${recordIndex + 1} (index ${recordIndex}): Attachment at attachments[${attIndex}] requires non-empty string "${field}".`
      };
    }
  }

  for (const optStrField of ['fileName', 'description'] as const) {
    const val = obj[optStrField];
    if (val !== undefined && val !== null && typeof val !== 'string') {
      return {
        index: recordIndex,
        title: recordLabel,
        type: 'error',
        message: `Record #${recordIndex + 1} (index ${recordIndex}): Attachment at attachments[${attIndex}] optional "${optStrField}" must be a string when supplied.`
      };
    }
  }

  if (obj.isPublic !== undefined && obj.isPublic !== null && typeof obj.isPublic !== 'boolean') {
    return {
      index: recordIndex,
      title: recordLabel,
      type: 'error',
      message: `Record #${recordIndex + 1} (index ${recordIndex}): Attachment at attachments[${attIndex}] optional "isPublic" must be a boolean when supplied.`
    };
  }

  if (
    obj.sizeBytes !== undefined &&
    obj.sizeBytes !== null &&
    (typeof obj.sizeBytes !== 'number' || !Number.isFinite(obj.sizeBytes) || obj.sizeBytes < 0)
  ) {
    return {
      index: recordIndex,
      title: recordLabel,
      type: 'error',
      message: `Record #${recordIndex + 1} (index ${recordIndex}): Attachment at attachments[${attIndex}] optional "sizeBytes" must be a finite non-negative number when supplied.`
    };
  }

  return null;
}

export function isFullSnapshotImportPayload(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const obj = payload as Record<string, unknown>;
  return Boolean(
    obj.snapshotVersion ||
    (Array.isArray(obj.jobs) &&
      (Array.isArray(obj.users) ||
        Array.isArray(obj.subscribers) ||
        Array.isArray(obj.feeLogs) ||
        Array.isArray(obj.pendingJobs)))
  );
}

export function validateAdminImportJobsPayload(rawBody: unknown): {
  valid: boolean;
  jobs: any[];
  errors: AdminImportValidationError[];
  message: string;
} {
  if (isFullSnapshotImportPayload(rawBody)) {
    return {
      valid: false,
      jobs: [],
      errors: [{ index: 0, type: 'error', message: 'Full system snapshot payloads cannot be imported via bulk job import.' }],
      message: 'Full system snapshot payloads are rejected. Provide a { jobs: [...] } array of job objects.'
    };
  }

  const batchJobs = Array.isArray(rawBody)
    ? rawBody
    : (rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>).jobs : undefined);

  if (!Array.isArray(batchJobs) || batchJobs.length === 0) {
    return {
      valid: false,
      jobs: [],
      errors: [{ index: 0, type: 'error', message: 'A non-empty array of job objects is required.' }],
      message: 'A non-empty array of job objects is required.'
    };
  }

  if (batchJobs.length > ADMIN_IMPORT_MAX_RECORDS) {
    return {
      valid: false,
      jobs: [],
      errors: [
        {
          index: ADMIN_IMPORT_MAX_RECORDS,
          type: 'error',
          message: `Batch size ${batchJobs.length} exceeds the maximum limit of ${ADMIN_IMPORT_MAX_RECORDS} records.`
        }
      ],
      message: `Batch limit exceeded: maximum ${ADMIN_IMPORT_MAX_RECORDS} jobs allowed per import (received ${batchJobs.length}).`
    };
  }

  const errors: AdminImportValidationError[] = [];

  for (let i = 0; i < batchJobs.length; i++) {
    const item = batchJobs[i];
    if (
      item === null ||
      typeof item !== 'object' ||
      Array.isArray(item) ||
      Object.prototype.toString.call(item) !== '[object Object]'
    ) {
      const receivedType = item === null ? 'null' : Array.isArray(item) ? 'array' : typeof item;
      errors.push({
        index: i,
        type: 'error',
        message: `Record #${i + 1} (index ${i}): Expected a plain job object, received ${receivedType}.`
      });
      continue;
    }

    const record = item as Record<string, any>;
    const recordLabel = typeof record.title === 'string' && record.title.trim() ? record.title.trim() : undefined;

    if (isNonJobRecord(record)) {
      errors.push({
        index: i,
        title: recordLabel,
        type: 'error',
        message: `Record #${i + 1} (index ${i}): Non-job records (isNonJob/NON_JOB) cannot be imported.`
      });
      continue;
    }

    if (isNeedsReviewRecord(record)) {
      errors.push({
        index: i,
        title: recordLabel,
        type: 'error',
        message: `Record #${i + 1} (index ${i}): Records marked NEEDS_REVIEW cannot be directly imported as Approved.`
      });
      continue;
    }

    if (typeof record.title !== 'string' || !record.title.trim()) {
      errors.push({
        index: i,
        title: recordLabel,
        type: 'error',
        message: `Record #${i + 1} (index ${i}): Valid non-empty string "title" is required.`
      });
      continue;
    }

    if (typeof record.company !== 'string' || !record.company.trim()) {
      errors.push({
        index: i,
        title: recordLabel,
        type: 'error',
        message: `Record #${i + 1} (index ${i}): Valid non-empty string "company" is required.`
      });
      continue;
    }

    const locationFields = ['city', 'province', 'region', 'country', 'location'] as const;
    let hasInvalidLocationType = false;
    for (const locField of locationFields) {
      if (record[locField] !== undefined && record[locField] !== null && typeof record[locField] !== 'string') {
        errors.push({
          index: i,
          title: recordLabel,
          type: 'error',
          message: `Record #${i + 1} (index ${i}): Location field "${locField}" must be a string when supplied.`
        });
        hasInvalidLocationType = true;
        break;
      }
    }
    if (hasInvalidLocationType) continue;

    const missingFields = calculateJobMissingFields(record);
    if (missingFields.length > 0) {
      errors.push({
        index: i,
        title: recordLabel,
        type: 'error',
        message: `Record #${i + 1} (index ${i}): Missing required publication field(s): ${missingFields.join(', ')}.`
      });
      continue;
    }

    if (record.description !== undefined && record.description !== null && typeof record.description !== 'string') {
      errors.push({
        index: i,
        title: recordLabel,
        type: 'error',
        message: `Record #${i + 1} (index ${i}): Optional "description" must be a string when supplied.`
      });
      continue;
    }

    let hasInvalidArrayField = false;
    for (const arrField of ADMIN_IMPORT_STRING_ARRAY_FIELDS) {
      const val = record[arrField];
      if (val !== undefined && val !== null) {
        if (!Array.isArray(val) || !val.every((entry: unknown) => typeof entry === 'string')) {
          errors.push({
            index: i,
            title: recordLabel,
            type: 'error',
            message: `Record #${i + 1} (index ${i}): Optional "${arrField}" must be an array of strings when supplied.`
          });
          hasInvalidArrayField = true;
          break;
        }
      }
    }
    if (hasInvalidArrayField) continue;

    if (record.attachments !== undefined && record.attachments !== null) {
      if (!Array.isArray(record.attachments)) {
        errors.push({
          index: i,
          title: recordLabel,
          type: 'error',
          message: `Record #${i + 1} (index ${i}): Optional "attachments" must be an array when supplied.`
        });
        continue;
      }
      let attachmentError: AdminImportValidationError | null = null;
      for (let aIdx = 0; aIdx < record.attachments.length; aIdx++) {
        attachmentError = validateAdminImportAttachment(record.attachments[aIdx], i, aIdx, recordLabel);
        if (attachmentError) break;
      }
      if (attachmentError) {
        errors.push(attachmentError);
        continue;
      }
    }
  }

  if (errors.length > 0) {
    return {
      valid: false,
      jobs: [],
      errors,
      message: `Validation failed for ${errors.length} record(s). First error: ${errors[0].message}`
    };
  }

  return {
    valid: true,
    jobs: batchJobs,
    errors: [],
    message: 'Validation passed'
  };
}

export function buildSanitizedAdminImportJob(item: Record<string, any>): Record<string, any> {
  const sanitized: Record<string, any> = { ...item };

  // Never trust client-supplied identifiers, slugs, timestamps, counts, status, ownership, or moderation states
  delete sanitized._id;
  delete sanitized.id;
  delete sanitized.slug;
  delete sanitized.submittedByUserId;
  delete sanitized.postedByUserId;
  delete sanitized.userId;
  delete sanitized.createdAt;
  delete sanitized.updatedAt;
  delete sanitized.applicationsCount;
  delete sanitized.status;
  delete sanitized.isExpired;
  delete sanitized.isSuspended;
  delete sanitized.suspensionReason;
  delete sanitized.rejectionReason;
  delete sanitized.visibilitySource;
  delete sanitized.isNonJob;
  delete sanitized.classificationState;
  delete sanitized.reviewStatus;
  delete sanitized._titleTokens;
  delete sanitized._companyTokens;

  // Never trust imported duplicate-control metadata
  for (const dupField of ADMIN_IMPORT_DUPLICATE_CONTROL_FIELDS) {
    delete sanitized[dupField];
  }

  const cleanTitle = String(item.title).trim();
  const cleanCompany = String(item.company).trim();
  const cleanCity = typeof item.city === 'string' && item.city.trim() ? item.city.trim() : undefined;

  const rawCountry = typeof item.country === 'string' ? item.country.trim() : '';
  const resolvedCountry =
    rawCountry || (item.country === undefined || item.country === null || item.country === '' ? 'Pakistan' : item.country);

  let resolvedProvince =
    typeof item.province === 'string' && item.province.trim() ? item.province.trim() : undefined;
  if (!resolvedProvince && cleanCity) {
    const mappedProv = getProvinceForCity(cleanCity);
    if (mappedProv) {
      resolvedProvince = mappedProv;
    }
  }

  const newId = `job-import-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const newSlug = generateJobSlug(cleanTitle, cleanCity, newId);
  const now = new Date().toISOString();

  const sanitizedAttachments = Array.isArray(item.attachments)
    ? item.attachments.map((att: JobAttachment) => ({ ...att }))
    : undefined;

  return {
    ...sanitized,
    ...(sanitizedAttachments !== undefined ? { attachments: sanitizedAttachments } : {}),
    id: newId,
    slug: newSlug,
    title: cleanTitle,
    company: cleanCompany,
    ...(cleanCity ? { city: cleanCity } : {}),
    country: resolvedCountry,
    ...(resolvedProvince ? { province: resolvedProvince } : {}),
    status: 'Approved',
    sourceType: isScrapedJob(sanitized) ? 'scraped' : 'admin_created',
    isAdminCreated: true,
    createdAt: now,
    updatedAt: now,
    applicationsCount: 0
  };
}

export class DuplicateCheckLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DuplicateCheckLoadError';
  }
}

export function getDuplicatePoolMaxPages(): number {
  const raw = Number(process.env.ADMIN_IMPORT_MAX_POOL_PAGES);
  return Number.isInteger(raw) && raw > 0 ? raw : 1000;
}

export async function loadAuthoritativeDuplicatePool(
  maxPages: number = getDuplicatePoolMaxPages()
): Promise<any[]> {
  if (!Number.isInteger(maxPages) || maxPages < 1) {
    throw new DuplicateCheckLoadError('Invalid duplicate-check pagination limit configuration.');
  }

  const liveJobs: any[] = [];
  for (let page = 1; ; page++) {
    const res = await JobRepository.getAll({ page, limit: 1000, includeExpired: true });
    if (!res || !Array.isArray(res.jobs)) {
      throw new DuplicateCheckLoadError('Authoritative live jobs could not be loaded for duplicate detection.');
    }
    if (res.jobs.length === 0) {
      break;
    }
    liveJobs.push(...res.jobs);

    const hasExplicitTotal = typeof res.total === 'number' && Number.isFinite(res.total);
    const pageLimit = typeof res.limit === 'number' && res.limit > 0 ? res.limit : 1000;
    const reachedEnd =
      (hasExplicitTotal && liveJobs.length >= res.total) ||
      res.jobs.length < pageLimit;

    if (reachedEnd) {
      break;
    }

    if (page >= maxPages) {
      if (hasExplicitTotal) {
        throw new DuplicateCheckLoadError(
          `Authoritative live-job duplicate pool exceeded maximum pagination limit of ${maxPages} page(s) (${liveJobs.length} of ${res.total} loaded). Import aborted to prevent incomplete duplicate checks.`
        );
      }
      const nextRes = await JobRepository.getAll({ page: page + 1, limit: 1000, includeExpired: true });
      if (!nextRes || !Array.isArray(nextRes.jobs)) {
        throw new DuplicateCheckLoadError('Authoritative live jobs could not be verified beyond final page.');
      }
      if (nextRes.jobs.length === 0) {
        break;
      }
      throw new DuplicateCheckLoadError(
        `Authoritative live-job duplicate pool exceeded maximum pagination limit of ${maxPages} page(s) with additional records remaining. Import aborted to prevent incomplete duplicate checks.`
      );
    }
  }

  const pendingJobs: any[] = [];
  if (!isMongoConfigured() && process.env.IS_TEST !== 'true') {
    const pendingRes = await JobRepository.getPending();
    if (!Array.isArray(pendingRes)) {
      throw new DuplicateCheckLoadError('Authoritative pending jobs could not be loaded for duplicate detection.');
    }
    const hasExplicitTotal =
      typeof (pendingRes as any).total === 'number' && Number.isFinite((pendingRes as any).total);
    if (hasExplicitTotal && pendingRes.length < (pendingRes as any).total) {
      throw new DuplicateCheckLoadError(
        `Authoritative pending-job duplicate pool returned incomplete local fallback data (${pendingRes.length} of ${(pendingRes as any).total} loaded). Import aborted to prevent incomplete duplicate checks.`
      );
    }
    pendingJobs.push(...pendingRes);
  } else {
    for (let pendingPage = 1; ; pendingPage++) {
      const pendingRes = await JobRepository.getPending({ page: pendingPage, limit: 500 });
      if (!Array.isArray(pendingRes)) {
        throw new DuplicateCheckLoadError('Authoritative pending jobs could not be loaded for duplicate detection.');
      }
      if (pendingRes.length === 0) {
        break;
      }
      pendingJobs.push(...pendingRes);

      const hasExplicitTotal =
        typeof (pendingRes as any).total === 'number' && Number.isFinite((pendingRes as any).total);
      const totalPending = hasExplicitTotal ? (pendingRes as any).total : pendingJobs.length;
      const pendingLimit =
        typeof (pendingRes as any).limit === 'number' && (pendingRes as any).limit > 0
          ? (pendingRes as any).limit
          : 500;
      const reachedEnd =
        (hasExplicitTotal && pendingJobs.length >= totalPending) ||
        pendingRes.length < pendingLimit;

      if (reachedEnd) {
        break;
      }

      if (pendingPage >= maxPages) {
        if (hasExplicitTotal) {
          throw new DuplicateCheckLoadError(
            `Authoritative pending-job duplicate pool exceeded maximum pagination limit of ${maxPages} page(s) (${pendingJobs.length} of ${totalPending} loaded). Import aborted to prevent incomplete duplicate checks.`
          );
        }
        const nextPending = await JobRepository.getPending({ page: pendingPage + 1, limit: 500 });
        if (!Array.isArray(nextPending)) {
          throw new DuplicateCheckLoadError('Authoritative pending jobs could not be verified beyond final page.');
        }
        if (nextPending.length === 0) {
          break;
        }
        throw new DuplicateCheckLoadError(
          `Authoritative pending-job duplicate pool exceeded maximum pagination limit of ${maxPages} page(s) with additional records remaining. Import aborted to prevent incomplete duplicate checks.`
        );
      }
    }
  }

  return [...liveJobs, ...pendingJobs];
}

// 10b. Dedicated Safe Admin Bulk Job Import (Validated, Duplicate-Protected, Non-Overwriting, Sequential Persistence)
jobRouter.post('/admin-import', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const validation = validateAdminImportJobsPayload(req.body);
    if (!validation.valid) {
      const requestedCount = isFullSnapshotImportPayload(req.body)
        ? 0
        : Array.isArray(req.body)
          ? req.body.length
          : Array.isArray(req.body?.jobs)
            ? req.body.jobs.length
            : 0;
      const batchFailureMessage =
        requestedCount > 0
          ? `Batch validation failed on ${validation.errors.length} of ${requestedCount} record(s); entire batch rejected so 0 of ${requestedCount} record(s) were written. ${validation.message}`
          : validation.message;
      return res.status(400).json({
        success: false,
        message: batchFailureMessage,
        processed: requestedCount,
        requestedCount,
        importedCount: 0,
        failedCount: requestedCount,
        skippedDuplicateCount: 0,
        errors: validation.errors,
        partialSuccess: false
      });
    }

    const validatedJobs = validation.jobs;
    const requestedCount = validatedJobs.length;

    // Fail closed before writing any record if authoritative live/expired/pending jobs cannot be loaded completely
    let existingPool: any[] = [];
    try {
      existingPool = await loadAuthoritativeDuplicatePool();
    } catch (poolErr: any) {
      const isDuplicateLoadErr = poolErr instanceof DuplicateCheckLoadError || poolErr?.name === 'DuplicateCheckLoadError';
      const isDbUnavailable =
        !isDuplicateLoadErr &&
        (isTransientMongoError(poolErr) || String(poolErr?.message || '').toLowerCase().includes('mongo'));
      return res.status(isDbUnavailable ? 503 : 500).json({
        success: false,
        errorType: isDbUnavailable ? 'DatabaseUnavailable' : 'DuplicateCheckLoadError',
        message: `Bulk import aborted (fail-closed): Unable to load complete existing live, expired, and pending jobs for duplicate detection. ${poolErr?.message || ''}`.trim(),
        processed: requestedCount,
        requestedCount,
        importedCount: 0,
        failedCount: requestedCount,
        skippedDuplicateCount: 0,
        errors: [
          {
            index: 0,
            type: 'error',
            message: poolErr?.message || 'Unable to load complete existing jobs for duplicate detection.'
          }
        ],
        partialSuccess: false
      });
    }

    let importedCount = 0;
    let failedCount = 0;
    let skippedDuplicateCount = 0;
    const errors: AdminImportValidationError[] = [];
    const persistedBatchJobs: any[] = [];

    for (let i = 0; i < validatedJobs.length; i++) {
      const rawItem = validatedJobs[i];
      const titleLabel = String(rawItem.title).trim();
      try {
        const jobPayload = buildSanitizedAdminImportJob(rawItem);
        const dupCheck = detectJobDuplicate({ ...jobPayload }, existingPool, persistedBatchJobs);

        if (dupCheck.isDuplicate && dupCheck.confidence >= ADMIN_IMPORT_DUPLICATE_THRESHOLD) {
          skippedDuplicateCount++;
          const matchedTitle = dupCheck.matchedExistingJob?.title || 'existing listing';
          const matchedCompany = dupCheck.matchedExistingJob?.company ? ` at "${dupCheck.matchedExistingJob.company}"` : '';
          errors.push({
            index: i,
            title: titleLabel,
            type: 'duplicate',
            confidence: dupCheck.confidence,
            duplicateCategory: dupCheck.duplicateCategory,
            matchedJobId: dupCheck.matchedExistingJob?.id,
            matchedJobTitle: dupCheck.matchedExistingJob?.title,
            message: `Skipped duplicate (${dupCheck.confidence}% confidence, ${dupCheck.duplicateCategory}): matches "${matchedTitle}"${matchedCompany}.`
          });
          continue;
        }

        const saved = await JobRepository.create(jobPayload);
        if (!saved || !saved.id) {
          throw new Error('Repository failed to confirm job persistence.');
        }
        importedCount++;
        persistedBatchJobs.push({ ...saved });
      } catch (saveErr: any) {
        failedCount++;
        errors.push({
          index: i,
          title: titleLabel,
          type: 'error',
          message: saveErr?.message || 'Failed to persist job record'
        });
      }
    }

    const processed = importedCount + skippedDuplicateCount + failedCount;
    const partialSuccess = importedCount > 0 && (failedCount > 0 || skippedDuplicateCount > 0);

    let auditOutcome: { persisted: boolean; auditWarning?: string } = { persisted: true };
    if (importedCount > 0) {
      auditOutcome = await AuditRepository.addAfterPrimaryOperation({
        user: (req as any).user?.name || 'Administrator',
        role: (req as any).user?.role || 'Admin',
        action: 'Admin Bulk Job Import',
        target: `Imported ${importedCount}/${requestedCount} jobs (${skippedDuplicateCount} duplicate(s) skipped, ${failedCount} failed)`,
        status: partialSuccess ? 'Warning' : 'Success'
      }, 'POST /api/jobs/admin-import');
    }

    const auditFields = auditOutcome.persisted
      ? {}
      : { auditPersisted: false, auditWarning: auditOutcome.auditWarning };

    if (importedCount === 0 && failedCount > 0) {
      return res.status(500).json({
        success: false,
        message: `Import failed: 0 of ${requestedCount} job(s) persisted (${failedCount} failed${skippedDuplicateCount > 0 ? `, ${skippedDuplicateCount} skipped as duplicate` : ''}).`,
        processed,
        requestedCount,
        importedCount: 0,
        failedCount,
        skippedDuplicateCount,
        errors,
        partialSuccess: false,
        ...auditFields
      });
    }

    if (importedCount === 0 && skippedDuplicateCount > 0) {
      return res.status(200).json({
        success: false,
        message: `No jobs imported: 0 of ${requestedCount} job(s) saved (${skippedDuplicateCount} skipped as duplicate).`,
        processed,
        requestedCount,
        importedCount: 0,
        failedCount: 0,
        skippedDuplicateCount,
        errors,
        partialSuccess: false,
        ...auditFields
      });
    }

    const statusNotes: string[] = [];
    if (skippedDuplicateCount > 0) statusNotes.push(`${skippedDuplicateCount} duplicate(s) skipped`);
    if (failedCount > 0) statusNotes.push(`${failedCount} failed`);

    return res.status(200).json({
      success: true,
      message: partialSuccess
        ? `Partial import completed: ${importedCount} of ${requestedCount} job(s) saved (${statusNotes.join(', ')}).`
        : `Successfully imported ${importedCount} job(s) into the live catalog.`,
      processed,
      requestedCount,
      importedCount,
      failedCount,
      skippedDuplicateCount,
      errors,
      partialSuccess,
      ...auditFields
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/admin-import:', err);
    return res.status(500).json({
      success: false,
      message: err?.message || 'Unexpected error during admin bulk job import',
      processed: 0,
      requestedCount: Array.isArray(req.body?.jobs) ? req.body.jobs.length : 0,
      importedCount: 0,
      failedCount: Array.isArray(req.body?.jobs) ? req.body.jobs.length : 0,
      skippedDuplicateCount: 0,
      errors: [{ index: 0, type: 'error', message: err?.message || 'Server error during bulk import' }],
      partialSuccess: false
    });
  }
});

// 11. Multi-Signal Duplicate Detection on Demand
jobRouter.post('/detect-duplicates', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const candidateJob = req.body;
    const existing = (await JobRepository.getAll({ limit: 1000 })).jobs;
    const pending = await JobRepository.getPending();
    const result = detectJobDuplicate(candidateJob, [...existing, ...pending]);
    res.json({ success: true, result });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error detecting duplicates' });
  }
});

// 12. Override Duplicate Decision (Admin Only)
jobRouter.post('/override-duplicate', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { jobId, reason = 'Manually verified as distinct vacancy by administrator' } = req.body;
    if (!jobId) {
      return res.status(400).json({ success: false, message: 'jobId is required.' });
    }

    let job = await JobRepository.getById(jobId);
    let isLive = true;
    if (!job) {
      job = (await JobRepository.getPending()).find(j => j.id === jobId);
      isLive = false;
    }

    if (!job) {
      return res.status(404).json({ success: false, message: 'Job not found.' });
    }

    const updates = {
      isDuplicate: false,
      duplicateScore: 0,
      duplicateCategory: 'NONE',
      duplicateMatchReason: `Overridden by admin: ${reason}`,
      duplicateOverriddenAt: new Date().toISOString(),
      duplicateOverriddenReason: reason
    };

    if (isLive) {
      await JobRepository.update(jobId, updates);
    } else {
      await JobRepository.update(jobId, updates);
    }

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Quality Assurance',
      action: 'Duplicate Decision Overridden',
      target: `Job ${job.title} (${jobId})`,
      status: 'Success',
      metadata: { reason }
    }, 'POST /api/jobs/override-duplicate');

    res.json({
      success: true,
      message: 'Duplicate status cleared successfully. Job is now classified as unique.',
      job: { ...job, ...updates },
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error overriding duplicate' });
  }
});

// 13. Intelligent Merge of Duplicates
jobRouter.post('/merge', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { primaryJobId, secondaryJobId } = req.body;
    const primary = (await JobRepository.getById(primaryJobId)) || (await JobRepository.getPending()).find(j => j.id === primaryJobId);
    const secondary = (await JobRepository.getById(secondaryJobId)) || (await JobRepository.getPending()).find(j => j.id === secondaryJobId);

    if (!primary || !secondary) {
      return res.status(400).json({ success: false, message: 'Both primary and secondary jobs must exist to merge.' });
    }

    const merged = mergeJobRecords(primary, secondary);
    await JobRepository.update(primaryJobId, merged);

    await JobRepository.delete(secondaryJobId);
    await JobRepository.rejectPending(secondaryJobId, `Merged into job ${primaryJobId}`);

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Jobs Merged Intelligently',
      target: `Merged ${secondary.title} (${secondaryJobId}) into ${primary.title} (${primaryJobId})`,
      status: 'Success',
      metadata: { primaryJobId, secondaryJobId }
    }, 'POST /api/jobs/merge');

    res.json({
      success: true,
      job: merged,
      message: 'Jobs merged successfully.',
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error merging jobs' });
  }
});

// 14. Specific slug route
jobRouter.get('/slug/:slug', async (req, res) => {
  try {
    const { slug } = req.params;
    let job = await JobRepository.getBySlug(slug);
    if (!job) {
      return res.status(404).json({ success: false, message: 'Job not found.' });
    }

    const user = (req as any).user;
    const isPrivilegedUser = Boolean(user && ['Super Admin', 'Admin', 'Job Moderator', 'Scraper Manager'].includes(user.role));
    const isPremium = isPrivilegedUser || await JobVisibilityRepository.isUserPremiumAuthoritative(user?.userId || user?.id);
    const hasEarlyAccess = isPrivilegedUser || await hasActiveSubscriptionFeature(user?.userId || user?.id, 'early_access');
    const pricing = await PricingRepository.get();
    if (!hasEarlyAccess && isEarlyAccessJobLocked(job, pricing?.earlyAccess)) {
      return res.status(404).json({ success: false, message: 'This job is reserved for Premium Early Access and is not yet publicly available.' });
    }
    const policyAppliedJob = await JobVisibilityRepository.applyPolicyToJob(job);
    let filteredJob = JobVisibilityRepository.filterJobForUser(policyAppliedJob, user, isPremium);

    const applySettings = Database.getApplySettings();
    const accessRes = await evaluateApplyAccess(user, policyAppliedJob, applySettings, isPremium);
    if (!accessRes.allowed) {
      // Attach metadata and redact apply destinations only
      filteredJob.externalApplyUrl = "[LOCKED]";
      filteredJob.applicationUrl = "[LOCKED]";
      filteredJob._applyGate = accessRes.gate;
    }

    res.json({ success: true, job: filteredJob });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error fetching job details' });
  }
});

// 14-A. Secure Supporting Document Attachment Upload (Admin Only)
jobRouter.post('/attachments/upload', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { fileName, fileType, fileBase64, description } = req.body;

    if (!fileName || !fileBase64) {
      return res.status(400).json({ success: false, message: 'File name and file content (base64) are required.' });
    }

    const ext = path.extname(fileName).toLowerCase();
    const allowedExts = ['.pdf', '.jpg', '.jpeg', '.png', '.webp'];
    if (!allowedExts.includes(ext)) {
      return res.status(400).json({
        success: false,
        message: `Invalid file extension "${ext}". Supported formats are PDF (.pdf), JPEG (.jpg, .jpeg), PNG (.png), and WebP (.webp).`
      });
    }

    const base64Data = fileBase64.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');

    const MAX_ATTACHMENT_SIZE = 15 * 1024 * 1024; // 15MB limit
    if (buffer.length > MAX_ATTACHMENT_SIZE) {
      return res.status(400).json({
        success: false,
        message: `Document exceeds 15 MB limit. Uploaded size: ${(buffer.length / (1024 * 1024)).toFixed(2)} MB.`
      });
    }

    const isValidHeader = validateAttachmentMagicBytes(buffer, ext);
    if (!isValidHeader) {
      return res.status(400).json({
        success: false,
        message: `File header does not match a valid ${ext.toUpperCase()} document. Corrupt or executable files are prohibited.`
      });
    }

    const storageRes = await saveAttachment(fileName, buffer, fileType);

    const isPublic = req.body.isPublic === true; // Default false (private)
    const attachment: JobAttachment = {
      id: `att-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
      name: fileName,
      fileUrl: storageRes.fileUrl,
      fileType: storageRes.contentType,
      sizeBytes: storageRes.sizeBytes,
      uploadedAt: new Date().toISOString(),
      description: description ? String(description).trim() : undefined,
      isPublic
    };

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Job Document Attachment Uploaded',
      target: fileName,
      status: 'Success',
      metadata: { storedFileName: storageRes.storedFileName, sizeBytes: buffer.length, isPublic }
    }, 'POST /api/jobs/attachments/upload');

    res.status(201).json({
      success: true,
      attachment,
      message: 'Document attachment uploaded successfully.',
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error uploading job attachment:', err);
    res.status(500).json({ success: false, message: err.message || 'Error processing document attachment.' });
  }
});

// 14-B. Stream / Serve Uploaded Job Document Attachment (Protected for Private Attachments)
jobRouter.get('/attachments/:filename', async (req, res) => {
  try {
    const rawFileName = req.params.filename;
    const safeFileName = path.basename(rawFileName);

    const attachmentData = getAttachmentStream(safeFileName);
    if (!attachmentData) {
      return res.status(404).json({ success: false, message: 'Attachment file not found.' });
    }

    // Authoritative check for Attachment and Field Visibility access
    const user = (req as any).user;
    const isPremium = await JobVisibilityRepository.isUserPremiumAuthoritative(user?.userId || user?.id);
    const targetJobId = typeof req.query.jobId === 'string' && req.query.jobId.trim() ? req.query.jobId.trim() : undefined;
    
    const isAllowed = await JobRepository.verifyAttachmentAccess(safeFileName, user, isPremium, targetJobId);
    if (!isAllowed) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. This document requires a Premium subscription or elevated privileges to view.'
      });
    }

    const isPublic = await JobRepository.isAttachmentPublic(safeFileName);

    const isDownload = req.query.download === '1' || req.query.download === 'true';
    const disposition = isDownload ? 'attachment' : 'inline';

    res.setHeader('Content-Type', attachmentData.contentType);
    res.setHeader('Content-Length', attachmentData.size);
    res.setHeader('Content-Disposition', `${disposition}; filename="${encodeURIComponent(safeFileName)}"`);
    res.setHeader('Cache-Control', isPublic ? 'public, max-age=86400' : 'private, no-cache');

    attachmentData.stream.pipe(res);
  } catch (err: any) {
    console.error('Error streaming attachment:', err);
    res.status(500).json({ success: false, message: 'Error serving attachment file.' });
  }
});

// 14-C. Add Attachment to Existing Job (Admin Only)
jobRouter.post('/:id/attachments', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { id } = req.params;
    const { attachment } = req.body;

    if (!attachment || !attachment.fileUrl || !attachment.name) {
      return res.status(400).json({ success: false, message: 'Valid attachment object with name and fileUrl is required.' });
    }

    let existingJob = await JobRepository.getById(id);
    if (!existingJob) {
      existingJob = (await JobRepository.getPending()).find(j => j.id === id);
    }

    if (!existingJob) {
      return res.status(404).json({ success: false, message: 'Job not found.' });
    }

    const currentAttachments: JobAttachment[] = Array.isArray(existingJob.attachments) ? existingJob.attachments : [];
    const isPublic = attachment.isPublic === true; // Default false (private)
    const newAttachment: JobAttachment = {
      id: attachment.id || `att-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
      name: attachment.name,
      fileUrl: attachment.fileUrl,
      fileType: attachment.fileType || getAttachmentMimeType(attachment.name),
      sizeBytes: attachment.sizeBytes,
      uploadedAt: attachment.uploadedAt || new Date().toISOString(),
      description: attachment.description,
      isPublic
    };

    const updatedAttachments = [...currentAttachments, newAttachment];
    const updatedJob = await JobRepository.update(id, { attachments: updatedAttachments });

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Document Attached to Job',
      target: `Job ${existingJob.title} (${id}) - Attachment: ${newAttachment.name} (${isPublic ? 'Public' : 'Private'})`,
      status: 'Success'
    }, 'POST /api/jobs/:id/attachments');

    res.json({
      success: true,
      message: 'Attachment saved to job successfully.',
      attachment: newAttachment,
      attachments: updatedAttachments,
      job: updatedJob,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error attaching document to job:', err);
    res.status(500).json({ success: false, message: err.message || 'Error saving attachment to job.' });
  }
});

// 14-D. Update Attachment Visibility (Admin Only)
jobRouter.patch('/:id/attachments/:attachmentId/visibility', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { id, attachmentId } = req.params;
    const { isPublic } = req.body;

    if (typeof isPublic !== 'boolean') {
      return res.status(400).json({ success: false, message: 'isPublic boolean value is required.' });
    }

    let existingJob = await JobRepository.getById(id);
    if (!existingJob) {
      existingJob = (await JobRepository.getPending()).find(j => j.id === id);
    }

    if (!existingJob) {
      return res.status(404).json({ success: false, message: 'Job not found.' });
    }

    const currentAttachments: JobAttachment[] = Array.isArray(existingJob.attachments) ? existingJob.attachments : [];
    const targetAtt = currentAttachments.find(a => a.id === attachmentId);

    if (!targetAtt) {
      return res.status(404).json({ success: false, message: 'Attachment not found on this job.' });
    }

    targetAtt.isPublic = isPublic;

    const updatedJob = await JobRepository.update(id, { attachments: currentAttachments });

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Attachment Visibility Changed',
      target: `Job ${existingJob.title} (${id}) - Attachment ${targetAtt.name}: ${isPublic ? 'PUBLIC (Show to Users)' : 'PRIVATE (Admin Only)'}`,
      status: 'Success'
    }, 'PATCH /api/jobs/:id/attachments/:attachmentId/visibility');

    res.json({
      success: true,
      message: `Attachment visibility set to ${isPublic ? 'Public' : 'Private'}.`,
      attachment: targetAtt,
      attachments: currentAttachments,
      job: updatedJob,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error toggling attachment visibility:', err);
    res.status(500).json({ success: false, message: err.message || 'Error updating attachment visibility.' });
  }
});

// 14-D. Remove Attachment from Existing Job (Admin Only)
jobRouter.delete('/:id/attachments/:attachmentId', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { id, attachmentId } = req.params;

    let existingJob = await JobRepository.getById(id);
    if (!existingJob) {
      existingJob = (await JobRepository.getPending()).find(j => j.id === id);
    }

    if (!existingJob) {
      return res.status(404).json({ success: false, message: 'Job not found.' });
    }

    const currentAttachments: JobAttachment[] = Array.isArray(existingJob.attachments) ? existingJob.attachments : [];
    const targetAtt = currentAttachments.find(a => a.id === attachmentId);

    if (!targetAtt) {
      return res.status(404).json({ success: false, message: 'Attachment not found on this job.' });
    }

    const updatedAttachments = currentAttachments.filter(a => a.id !== attachmentId);
    const updatedJob = await JobRepository.update(id, { attachments: updatedAttachments });

    // Clean up local file if stored locally
    if (targetAtt.fileUrl && targetAtt.fileUrl.startsWith('/api/jobs/attachments/')) {
      deleteAttachmentFile(targetAtt.fileUrl);
    }

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Document Attachment Removed from Job',
      target: `Job ${existingJob.title} (${id}) - Removed: ${targetAtt.name}`,
      status: 'Success'
    }, 'DELETE /api/jobs/:id/attachments/:attachmentId');

    res.json({
      success: true,
      message: 'Attachment removed successfully.',
      attachments: updatedAttachments,
      job: updatedJob,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error removing attachment from job:', err);
    res.status(500).json({ success: false, message: err.message || 'Error removing attachment from job.' });
  }
});

// 15. Get Job Details by ID or Slug (Must be placed AFTER specific sub-paths)
jobRouter.get('/:idOrSlug', async (req, res) => {
  try {
    const { idOrSlug } = req.params;
    let job = await JobRepository.getById(idOrSlug);
    if (!job) {
      job = await JobRepository.getBySlug(idOrSlug);
    }

    if (!job) {
      return res.status(404).json({ success: false, message: 'Job not found.' });
    }

    const user = (req as any).user;
    const isPrivilegedUser = Boolean(user && ['Super Admin', 'Admin', 'Job Moderator', 'Scraper Manager'].includes(user.role));
    const isPremium = isPrivilegedUser || await JobVisibilityRepository.isUserPremiumAuthoritative(user?.userId || user?.id);
    const hasEarlyAccess = isPrivilegedUser || await hasActiveSubscriptionFeature(user?.userId || user?.id, 'early_access');
    const pricing = await PricingRepository.get();
    if (!hasEarlyAccess && isEarlyAccessJobLocked(job, pricing?.earlyAccess)) {
      return res.status(404).json({ success: false, message: 'This job is reserved for Premium Early Access and is not yet publicly available.' });
    }
    const policyAppliedJob = await JobVisibilityRepository.applyPolicyToJob(job);
    let filteredJob = JobVisibilityRepository.filterJobForUser(policyAppliedJob, user, isPremium);

    const applySettings = Database.getApplySettings();
    const accessRes = await evaluateApplyAccess(user, policyAppliedJob, applySettings, isPremium);
    if (!accessRes.allowed) {
      // Attach metadata and redact apply destinations only
      filteredJob.externalApplyUrl = "[LOCKED]";
      filteredJob.applicationUrl = "[LOCKED]";
      filteredJob._applyGate = accessRes.gate;
    }
    if (hasEarlyAccess && pricing?.earlyAccess?.enabled === true && isEarlyAccessJobLocked(job, pricing?.earlyAccess)) {
      filteredJob.isEarlyAccess = true;
      filteredJob.earlyAccessEndsAt = getEarlyAccessReleaseAt(job, pricing?.earlyAccess);
    }

    res.json({ success: true, job: filteredJob });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error fetching job details' });
  }
});

// 16. Post a Job (Direct Admin or Public/Employer Submission)
jobRouter.post('/', async (req, res) => {
  try {
    const jobData = req.body;

    if (!jobData.title || !jobData.company) {
      return res.status(400).json({ success: false, message: 'Job title and company name are required.' });
    }

    if (jobData.clippingImageUrl !== undefined) {
      if (jobData.clippingImageUrl === null || String(jobData.clippingImageUrl).trim() === '') {
        jobData.clippingImageUrl = undefined;
      } else if (typeof jobData.clippingImageUrl !== 'string') {
        return res.status(400).json({ success: false, message: 'clippingImageUrl must be a valid URL string.' });
      } else {
        const rawClip = jobData.clippingImageUrl.trim().slice(0, 2000);
        if (rawClip.startsWith('/') && !rawClip.startsWith('//')) {
          jobData.clippingImageUrl = rawClip;
        } else {
          try {
            const parsedClip = new URL(rawClip);
            if (!['http:', 'https:'].includes(parsedClip.protocol)) throw new Error('invalid protocol');
            jobData.clippingImageUrl = parsedClip.toString();
          } catch {
            return res.status(400).json({ success: false, message: 'clippingImageUrl must be a valid http or https URL.' });
          }
        }
      }
    }

    const user = (req as any).user;
    const authUserId = user?.userId || user?.id;
    if (authUserId) {
      const restriction = await NotificationRepository.checkUserRestricted(authUserId, 'post_job');
      if (restriction.restricted) {
        return res.status(403).json({
          success: false,
          message: restriction.reason || 'You are restricted from posting jobs due to an incomplete mandatory requirement.',
          notification: restriction.notification
        });
      }
    }

    const canCreateApproved = Boolean(
      user && ['Super Admin', 'Admin', 'Job Moderator'].includes(user.role)
    );

    const isScrapedOrigin = canCreateApproved && isScrapedJob(jobData);
    let derivedSourceType: string;
    if (isScrapedOrigin) {
      derivedSourceType = 'scraped';
    } else if (canCreateApproved) {
      derivedSourceType = 'admin_created';
    } else {
      derivedSourceType = 'user_posted';
    }

    // Requirement C: Country defaults to Pakistan when missing or blank
    const rawCountry = typeof jobData.country === 'string' ? jobData.country.trim() : '';
    const resolvedCountry = rawCountry || (jobData.country === undefined || jobData.country === null || jobData.country === '' ? 'Pakistan' : jobData.country);

    // Requirement D: Automatic City -> Province mapping if city is known and province is not explicitly set
    let resolvedProvince = typeof jobData.province === 'string' && jobData.province.trim() ? jobData.province.trim() : undefined;
    if (!resolvedProvince && jobData.city && typeof jobData.city === 'string' && jobData.city.trim()) {
      const mappedProv = getProvinceForCity(jobData.city.trim());
      if (mappedProv) {
        resolvedProvince = mappedProv;
      }
    }

    const newJob: any = {
      ...jobData,
      country: resolvedCountry,
      province: resolvedProvince,
      sourceType: derivedSourceType,
      // Strictly enforce submittedByUserId from verified authentication token, never trust client-supplied identity!
      submittedByUserId: authUserId || undefined,
      slug: generateJobSlug(jobData.title, jobData.city, jobData.id),
      createdAt: new Date().toISOString(),
      applicationsCount: 0
    };

    let savedJob: any;
    let auditOutcome: { persisted: boolean; auditWarning?: string };
    if (canCreateApproved) {
      // Admin-created jobs are Pending by default. Live publication requires an explicit
      // Approved status, and a detected duplicate must remain in the review queue.
      const requestedAdminStatus = ['Approved', 'Pending', 'Suspended'].includes(String(jobData.status || ''))
        ? String(jobData.status)
        : 'Pending';
      let duplicateCheckFailed = false;
      let duplicateResult: any = null;
      try {
        const duplicateCandidates = await JobRepository.findDuplicateCandidates(newJob);
        duplicateResult = detectJobDuplicate(newJob, duplicateCandidates);
      } catch (duplicateError: any) {
        duplicateCheckFailed = true;
        newJob.duplicateCheckError = duplicateError?.message || 'Duplicate verification failed';
      }

      const mustReviewDuplicate = duplicateCheckFailed || Boolean(duplicateResult?.isDuplicate);
      newJob.status = mustReviewDuplicate ? 'Pending' : requestedAdminStatus;
      newJob.isSuspended = newJob.status === 'Suspended';
      if (mustReviewDuplicate) {
        newJob.isDuplicate = true;
        newJob.duplicateCheckFailed = duplicateCheckFailed;
        newJob.duplicateScore = duplicateResult?.confidence || 0;
        newJob.duplicateCategory = duplicateCheckFailed ? 'DUPLICATE CHECK REQUIRED' : duplicateResult?.duplicateCategory;
        newJob.duplicateTags = duplicateResult?.duplicateTags || [];
        newJob.duplicateMatchReason = duplicateCheckFailed
          ? 'Duplicate verification could not be completed; admin review is required.'
          : duplicateResult?.reason;
        newJob.duplicateOfJobId = duplicateResult?.matchedExistingJob?.id;
        newJob.duplicateMatchedJob = duplicateResult?.matchedExistingJob;
      }

      savedJob = newJob.status === 'Pending'
        ? await JobRepository.addPending(newJob)
        : await JobRepository.create(newJob);
      auditOutcome = await AuditRepository.addAfterPrimaryOperation({
        user: user?.name || 'Administrator',
        role: user?.role || 'Admin',
        action: mustReviewDuplicate
          ? 'Job Created as Pending Duplicate Review (Admin)'
          : requestedAdminStatus === 'Approved'
          ? 'Job Created & Published (Admin Direct)'
          : requestedAdminStatus === 'Suspended'
          ? 'Job Created as Suspended (Admin)'
          : 'Job Created (Pending Admin Review)',
        target: `${savedJob.title} at ${savedJob.company}`,
        status: 'Success'
      }, 'POST /api/jobs (admin)');
    } else {
      // Non-admin / guest / user / employer submissions MUST always become Pending -> MongoDB.pending_jobs
      // Strictly ignore any client-supplied status: 'Approved' and strip client-controlled ID / owner-alias / payment / scraper fields
      delete newJob.id;
      delete newJob.postedByUserId;
      delete newJob.userId;
      delete newJob.isScraped;
      delete newJob.isPdfScraped;
      delete newJob.scraperSourceId;
      delete newJob.scraperSourceName;
      delete newJob.scrapedSourceDomain;
      delete newJob.sourcePortal;
      delete newJob.scrapeRunId;
      delete newJob.scrapedAt;
      delete newJob.extractionMethod;
      delete newJob.sourceJobId;
      delete newJob.pdfSourceUrl;
      delete newJob.pdfFileName;
      delete newJob.paymentStatus;
      delete newJob.escrowStatus;
      delete newJob.escrowAmountPkr;
      delete newJob.paymentTransactionId;
      delete newJob.walletTxId;
      delete newJob.transactionRef;
      delete newJob.paidJobPricingSnapshot;
      delete newJob.vipBundle;
      newJob.sourceType = 'user_posted';
      newJob.slug = generateJobSlug(jobData.title, jobData.city);
      newJob.status = 'Pending';
      newJob.featured = false;
      newJob.urgent = false;
      newJob.isPinnedTop = false;
      newJob.isFutureJob = false;
      newJob.priorityTier = 'standard';
      newJob.isVerified = false;

      const requestedEscrowTxRef = String(jobData?.walletTxId || jobData?.paymentTransactionId || '').trim();
      let escrowPurchaseTx: any = null;
      let txLockKey = '';

      if (requestedEscrowTxRef) {
        if (!authUserId) {
          return res.status(401).json({ success: false, message: 'Authentication is required to submit a job using a verified purchase.' });
        }
        escrowPurchaseTx =
          (await PaymentRepository.getByIdAsync(requestedEscrowTxRef)) ||
          (await PaymentRepository.findByTransactionIdAsync(requestedEscrowTxRef));
        if (!escrowPurchaseTx) {
          return res.status(404).json({ success: false, message: 'The selected job tier Purchase ID could not be found.' });
        }
        if (String(escrowPurchaseTx.userId || '') !== String(authUserId)) {
          return res.status(403).json({ success: false, message: 'This job tier Purchase ID belongs to a different account.' });
        }

        if (escrowPurchaseTx.jobIdRef) {
          const existingLinkedJob =
            (await JobRepository.getPendingById(String(escrowPurchaseTx.jobIdRef))) ||
            (await JobRepository.getById(String(escrowPurchaseTx.jobIdRef)));
          if (existingLinkedJob) {
            return res.status(201).json({
              success: true,
              idempotent: true,
              job: existingLinkedJob,
              message: 'Job listing already submitted for this purchase.'
            });
          }
        }

        if (
          escrowPurchaseTx.type !== 'Wallet Deposit' ||
          escrowPurchaseTx.status !== 'Success' ||
          escrowPurchaseTx.jobPurchaseStatus !== 'READY_FOR_JOB' ||
          escrowPurchaseTx.escrowStatus !== 'HELD' ||
          !escrowPurchaseTx.jobPurchaseSnapshot
        ) {
          return res.status(409).json({
            success: false,
            message: 'This Purchase ID is not ready for job submission or has already been used.'
          });
        }

        const snap = escrowPurchaseTx.jobPurchaseSnapshot;
        const snapshotAmount = Number(snap.totalCostPkr);
        if (!Number.isFinite(snapshotAmount) || snapshotAmount <= 0 ||
          Number(escrowPurchaseTx.escrowAmount ?? escrowPurchaseTx.amount) !== snapshotAmount) {
          return res.status(409).json({
            success: false,
            message: 'The held escrow amount does not match the immutable job tier purchase snapshot.'
          });
        }
        if (jobData.priorityTier && String(jobData.priorityTier) !== String(snap.priorityTier || 'standard')) {
          return res.status(409).json({
            success: false,
            message: 'The selected job placement tier does not match the paid Purchase ID. The purchased tier is locked.'
          });
        }

        txLockKey = String(escrowPurchaseTx.id);
        if (activeEscrowJobCreationLocks.has(txLockKey)) {
          return res.status(409).json({ success: false, message: 'A job submission for this Purchase ID is already in progress. Please wait.' });
        }
        activeEscrowJobCreationLocks.add(txLockKey);

        newJob.priorityTier = String(snap.priorityTier || 'standard');
        newJob.featured = Boolean(snap.featured);
        newJob.urgent = Boolean(snap.urgent);
        newJob.isPinnedTop = Boolean(snap.isPinnedTop);
        newJob.isFutureJob = Boolean(snap.isFutureJob);
        newJob.vipBundle = Boolean(snap.vipBundle);
        if (!newJob.isFutureJob) {
          delete newJob.futureIntakeDate;
        }
        newJob.paymentStatus = 'Escrow';
        newJob.escrowStatus = 'HELD';
        newJob.escrowAmountPkr = snapshotAmount;
        newJob.paymentTransactionId = String(escrowPurchaseTx.id);
        newJob.walletTxId = String(escrowPurchaseTx.id);
        newJob.transactionRef = String(escrowPurchaseTx.transactionId || escrowPurchaseTx.id);
        newJob.paidJobPricingSnapshot = snap;
      }

      try {
        savedJob = await JobRepository.addPending(newJob);
        if (escrowPurchaseTx) {
          const linked = await PaymentRepository.linkJob(
            String(escrowPurchaseTx.id),
            String(savedJob.id),
            String(savedJob.title || '')
          );
          if (!linked) {
            await JobRepository.delete(String(savedJob.id)).catch(() => null);
            return res.status(500).json({
              success: false,
              message: 'Could not link your verified escrow purchase to the job submission. Your escrow funds remain safely reserved; please retry.'
            });
          }
        }
      } finally {
        if (txLockKey) {
          activeEscrowJobCreationLocks.delete(txLockKey);
        }
      }

      auditOutcome = await AuditRepository.addAfterPrimaryOperation({
        user: user?.name || 'Guest Employer',
        role: user?.role || 'Employer',
        action: escrowPurchaseTx ? 'Paid Escrow Job Submitted for Review' : 'Job Submitted for Review',
        target: `${savedJob.title} at ${savedJob.company}`,
        status: 'Success'
      }, 'POST /api/jobs (pending)');

      if (!canCreateApproved) {
        try {
          const adminJobEventId = `admin-job-pending-${savedJob.id}`;
          await NotificationRepository.createAsync({
            userId: 'admin',
            forAdmin: true,
            recipientRole: 'admin',
            title: `New Job Submitted: ${savedJob.title}`,
            message: `"${savedJob.title}" at "${savedJob.company}" was submitted by ${user?.name || 'an employer'} (${savedJob.priorityTier || 'Standard'}). Admin review required.`,
            type: 'info',
            channel: 'in-app',
            eventId: adminJobEventId,
            idempotencyKey: adminJobEventId,
            metadata: {
              actionType: 'review_job',
              actionLabel: 'Review Job',
              actionTab: 'pending',
              targetId: savedJob.id,
              jobId: savedJob.id,
              jobTitle: savedJob.title,
              company: savedJob.company,
              submittedBy: user?.name,
              submittedByUserId: user?.userId || user?.id
            }
          }, 'System - Job Moderation');
        } catch (adminNotifErr) {
          console.error('[Admin Notification Job Error]:', adminNotifErr);
        }
        if (authUserId) {
          try {
            const userJobEventId = `notif-job-submitted-${savedJob.id}`;
            await NotificationRepository.createAsync({
              userId: String(authUserId),
              title: 'Job Submitted for Review',
              message: `Your job listing "${savedJob.title}" at "${savedJob.company}" has been submitted and is awaiting administrator review.`,
              type: 'info',
              channel: 'in-app',
              eventId: userJobEventId,
              idempotencyKey: userJobEventId,
              metadata: {
                actionType: 'view_my_jobs',
                actionLabel: 'View My Jobs',
                actionTab: 'my-jobs',
                targetId: savedJob.id,
                jobId: savedJob.id,
                jobTitle: savedJob.title
              }
            }, 'System - Job Moderation');
          } catch (userJobNotifErr) {
            console.error('[User Notification Job Submit Error]:', userJobNotifErr);
          }
        }
      }
    }

    if (savedJob?.status === 'Approved') {
      try { await dispatchPremiumInstantJobAlerts(savedJob); }
      catch (alertError: any) { console.error('[Premium Job Alerts] Admin direct-publish dispatch failed:', alertError?.message || alertError); }
      try { await dispatchAllSmsPackageJobAlert(savedJob); }
      catch (alertError: any) { console.error('[All SMS Job Alerts] Admin direct-publish dispatch failed:', alertError?.message || alertError); }
      await triggerUnifiedJobEvents(savedJob);
      await enqueueGoogleIndexingNotification(savedJob, 'URL_UPDATED');
      try { await maybeNotifyEarlyAccessUnlock(savedJob); } catch (eaErr: any) { console.error('[Early Access Alert] Admin direct-publish event failed:', eaErr?.message || eaErr); }
    }

    res.status(201).json({
      success: true,
      job: savedJob,
      message: savedJob?.status === 'Approved'
        ? 'Job published live!'
        : savedJob?.status === 'Suspended'
        ? 'Job saved as suspended.'
        : savedJob?.isDuplicate
        ? 'Possible duplicate saved in Pending review for admin action.'
        : 'Job saved in Pending review.',
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs:', err);
    res.status(500).json({ success: false, message: err.message || 'Error creating job' });
  }
});

// Redeem an included subscription posting slot against the user's own pending job.
jobRouter.post('/:id/redeem-subscription-slot', requireAuth, async (req: any, res) => {
  try {
    const userId = String(req.user?.userId || req.user?.id || '').trim();
    const tier = String(req.body?.tier || '').trim().toLowerCase();
    const tierMap: Record<string, { featureId: string; priorityTier: string; flags: Record<string, boolean> }> = {
      urgent: { featureId: 'urgent_job_posting', priorityTier: 'urgent', flags: { urgent: true } },
      featured: { featureId: 'featured_job_posting', priorityTier: 'featured', flags: { featured: true } },
      pinned: { featureId: 'pinned_job_posting', priorityTier: 'featured_top', flags: { featured: true, isPinnedTop: true } },
      vip: { featureId: 'vip_job_posting', priorityTier: 'vip_bundle', flags: { urgent: true, featured: true, isPinnedTop: true, vipBundle: true } },
      future: { featureId: 'future_job_posting', priorityTier: 'future_job', flags: { futureJob: true } },
      premium: { featureId: 'premium_job_posting', priorityTier: 'vip_bundle', flags: { urgent: true, featured: true, isPinnedTop: true, vipBundle: true } }
    };
    const selected = tierMap[tier];
    if (!userId || !selected) return res.status(400).json({ success: false, message: 'Select a valid urgent, featured, pinned, vip, future or premium posting slot.' });

    const job = await JobRepository.getPendingById(String(req.params.id));
    if (!job || job.status !== 'Pending') return res.status(404).json({ success: false, message: 'Only your own pending job can use a subscription posting slot.' });
    const ownerId = job.submittedByUserId || job.postedByUserId || job.userId;
    if (!ownerId || String(ownerId) !== userId) return res.status(403).json({ success: false, message: 'You can only redeem a posting slot for your own job.' });
    if (job.subscriptionSlotFeatureId) return res.status(409).json({ success: false, message: 'A subscription posting slot has already been applied to this job.' });

    const user = await UserRepository.consumeSubscriptionFeatureSlotAsync(userId, selected.featureId, String(job.id));
    if (!user) return res.status(409).json({ success: false, message: 'No active subscription posting slot is available for this feature.' });
    const entitlement = user.subscriptionEntitlements?.[selected.featureId] || {};
    const slotDays = Number.isInteger(Number(entitlement.slotDurationDays)) && Number(entitlement.slotDurationDays) > 0 ? Math.min(3650, Number(entitlement.slotDurationDays)) : 30;
    const entitlementExpiry = Date.parse(String(entitlement.expiresAt || ''));
    const priorityExpiresAt = new Date(Math.min(Date.now() + slotDays * 24 * 60 * 60 * 1000, Number.isFinite(entitlementExpiry) ? entitlementExpiry : Date.now())).toISOString();
    const updates = {
      priorityTier: selected.priorityTier,
      ...selected.flags,
      subscriptionSlotFeatureId: selected.featureId,
      subscriptionSlotUsedAt: new Date().toISOString(),
      subscriptionSlotExpiresAt: priorityExpiresAt,
      subscriptionSlotTransactionSource: String(entitlement.sourcePackageId || 'subscription')
    };
    let updated: any = null;
    try {
      updated = await JobRepository.update(String(job.id), updates);
    } catch (updateError) {
      let verifiedJob: any = null;
      try {
        verifiedJob = await JobRepository.getPendingById(String(job.id));
      } catch {
        // The write outcome is uncertain; keep the slot reserved rather than risk issuing a duplicate credit.
        throw new Error('Posting-slot update outcome is uncertain. Your slot remains reserved while the job record is checked.');
      }
      if (verifiedJob?.subscriptionSlotFeatureId === selected.featureId) {
        updated = verifiedJob;
      } else {
        await UserRepository.restoreSubscriptionFeatureSlotAsync(userId, selected.featureId, String(job.id));
        throw updateError;
      }
    }
    if (!updated) {
      await UserRepository.restoreSubscriptionFeatureSlotAsync(userId, selected.featureId, String(job.id));
      return res.status(500).json({ success: false, message: 'The posting slot could not be applied. Its credit was restored where possible.' });
    }
    try {
      await NotificationRepository.createAsync({
        userId,
        title: 'Subscription Posting Slot Applied',
        message: `Your ${tier} posting slot has been applied to "${String(job.title || 'your job')}". It remains active until ${priorityExpiresAt} or subscription expiry, whichever comes first.`,
        type: 'success',
        channel: 'in-app',
        eventId: `subscription-slot-applied:${userId}:${String(job.id)}:${selected.featureId}`,
        metadata: {
          jobId: String(job.id),
          featureId: selected.featureId,
          priorityExpiresAt,
          actionType: 'view_my_jobs',
          actionLabel: 'View My Jobs',
          actionTab: 'my-jobs',
          targetId: String(job.id)
        }
      });
    } catch (notificationError: any) {
      console.error('[Subscription Posting Slot] Applied but notification could not be saved:', notificationError?.message || notificationError);
    }
    try {
      const adminSlotEventId = `admin-job-slot-${String(job.id)}-${selected.featureId}`;
      await NotificationRepository.createAsync({
        userId: 'admin',
        forAdmin: true,
        recipientRole: 'admin',
        title: `Subscription Job Slot Redeemed: ${String(job.title || 'Pending Job')}`,
        message: `${req.user?.name || 'An employer'} applied a ${tier} subscription posting slot to pending job "${String(job.title || job.id)}". Review required.`,
        type: 'info',
        channel: 'in-app',
        eventId: adminSlotEventId,
        idempotencyKey: adminSlotEventId,
        metadata: {
          actionType: 'review_job',
          actionLabel: 'Review Job',
          actionTab: 'pending',
          targetId: String(job.id),
          jobId: String(job.id),
          featureId: selected.featureId
        }
      }, 'System - Job Moderation');
    } catch (adminSlotNotifErr: any) {
      console.error('[Admin Notification Slot Error]:', adminSlotNotifErr?.message || adminSlotNotifErr);
    }
    return res.json({
      success: true,
      job: updated,
      remainingSlots: Number(user.subscriptionEntitlements?.[selected.featureId]?.remainingSlots || 0),
      priorityExpiresAt,
      message: 'Subscription posting slot applied. Your job remains pending admin review.'
    });
  } catch (error: any) {
    console.error('[Subscription Posting Slot] Redemption failed:', error?.message || error);
    return res.status(500).json({ success: false, message: error?.message || 'Could not redeem subscription posting slot.' });
  }
});

// 17. Update Job
jobRouter.put('/:id', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const updatePayload = { ...(req.body || {}) };
    if (Object.prototype.hasOwnProperty.call(updatePayload, 'clippingImageUrl')) {
      if (updatePayload.clippingImageUrl === null || String(updatePayload.clippingImageUrl).trim() === '') {
        updatePayload.clippingImageUrl = undefined;
      } else if (typeof updatePayload.clippingImageUrl !== 'string') {
        return res.status(400).json({ success: false, message: 'clippingImageUrl must be a valid URL string.' });
      } else {
        const rawClip = updatePayload.clippingImageUrl.trim().slice(0, 2000);
        if (rawClip.startsWith('/') && !rawClip.startsWith('//')) {
          updatePayload.clippingImageUrl = rawClip;
        } else {
          try {
            const parsedClip = new URL(rawClip);
            if (!['http:', 'https:'].includes(parsedClip.protocol)) throw new Error('invalid protocol');
            updatePayload.clippingImageUrl = parsedClip.toString();
          } catch {
            return res.status(400).json({ success: false, message: 'clippingImageUrl must be a valid http or https URL.' });
          }
        }
      }
    }
    const previousJob = await JobRepository.getById(req.params.id);
    const updated = await JobRepository.update(req.params.id, updatePayload);
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Job not found.' });
    }
    if (updated.status === 'Approved') await enqueueGoogleIndexingNotification(updated, 'URL_UPDATED');
    else if (previousJob?.status === 'Approved') await enqueueGoogleIndexingNotification(previousJob, 'URL_DELETED');
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Job Updated',
      target: `${updated.title} (${updated.id})`,
      status: 'Success'
    }, 'PUT /api/jobs/:id');
    res.json({
      success: true,
      job: updated,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in PUT /api/jobs/:id:', err);
    res.status(500).json({ success: false, message: err.message || 'Error updating job' });
  }
});

// 18. Delete Job
jobRouter.delete('/:id', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { id } = req.params;
    const existing = (await JobRepository.getJobsByIds([id]))[0];

    const deleted = await JobRepository.delete(id);
    if (existing?.status === 'Approved') await enqueueGoogleIndexingNotification(existing, 'URL_DELETED');
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Job not found.' });
    }

    let notificationSent = false;
    if (existing) {
      const isScraped = isScrapedJob(existing);
      const st = deriveJobSourceType(existing);
      if (!isScraped && st === 'user_posted' && existing.submittedByUserId) {
        try {
          const recipientUserId = String(existing.submittedByUserId);
          const recipient = await UserRepository.getByIdAsync(recipientUserId);
          if (recipient) {
            const body = `Your job posting "${existing.title}" has been removed by administration.`;
            const stableEventId = `notif-job-delete-${id}`;

            await NotificationRepository.createAsync({
              userId: recipientUserId,
              title: 'Job Posting Removed',
              message: body,
              type: 'alert',
              channel: 'in-app',
              eventId: stableEventId,
              idempotencyKey: stableEventId,
              metadata: { jobId: id, jobTitle: existing.title }
            }, 'System - Job Moderation');
            notificationSent = true;
          }
        } catch (notifErr) {
          console.error(`Failed to dispatch deletion notification for job ${id}:`, notifErr);
        }
      }
    }

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Job Deleted',
      target: `Job ID ${id} (${existing ? (isScrapedJob(existing) ? 'scraped' : deriveJobSourceType(existing)) : 'unknown'})`,
      status: 'Success',
      metadata: { jobId: id, notificationSent }
    }, 'DELETE /api/jobs/:id');
    res.json({
      success: true,
      message: 'Job deleted successfully.',
      notificationSent,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in DELETE /api/jobs/:id:', err);
    res.status(500).json({ success: false, message: err.message || 'Error deleting job' });
  }
});

// 19. Restore Expired Job to Live (Admin Only) - Preserves original deadlineDate
jobRouter.post('/restore-expired/:id', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const restored = await JobRepository.restoreJobToLive(req.params.id);
    if (restored) await enqueueGoogleIndexingNotification(restored, 'URL_UPDATED');
    if (!restored) {
      return res.status(404).json({ success: false, message: 'Job not found.' });
    }
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Expired Job Restored to Live',
      target: `${restored.title} (${restored.id})`,
      status: 'Success'
    }, 'POST /api/jobs/restore-expired/:id');
    res.json({
      success: true,
      job: restored,
      message: 'Job restored to live status successfully. Original deadline preserved.',
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/restore-expired/:id:', err);
    res.status(500).json({ success: false, message: err.message || 'Error restoring expired job' });
  }
});

// 20. Bulk Restore Expired Jobs to Live (Admin Only) - Preserves original deadlineDate
jobRouter.post('/bulk-restore-expired', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'Array of job IDs required' });
    }
    const count = await JobRepository.bulkRestoreJobs(ids);
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Bulk Expired Jobs Restored to Live',
      target: `${count} Jobs`,
      status: 'Success'
    }, 'POST /api/jobs/bulk-restore-expired');
    res.json({
      success: true,
      count,
      message: `${count} expired jobs restored to live successfully.`,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/bulk-restore-expired:', err);
    res.status(500).json({ success: false, message: err.message || 'Error bulk restoring expired jobs' });
  }
});

// 21. Permanently Delete Job (Admin Only)
jobRouter.delete('/permanent/:id', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { id } = req.params;
    const existing = (await JobRepository.getJobsByIds([id]))[0];

    const deleted = await JobRepository.deleteJobPermanently(id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Job not found in live or pending queues.' });
    }

    let notificationSent = false;
    if (existing) {
      const isScraped = isScrapedJob(existing);
      const st = deriveJobSourceType(existing);
      if (!isScraped && st === 'user_posted' && existing.submittedByUserId) {
        try {
          const recipientUserId = String(existing.submittedByUserId);
          const recipient = await UserRepository.getByIdAsync(recipientUserId);
          if (recipient) {
            const body = `Your job posting "${existing.title}" has been permanently removed by administration.`;
            const stableEventId = `notif-job-perm-delete-${id}`;

            await NotificationRepository.createAsync({
              userId: recipientUserId,
              title: 'Job Posting Removed',
              message: body,
              type: 'alert',
              channel: 'in-app',
              eventId: stableEventId,
              idempotencyKey: stableEventId,
              metadata: { jobId: id, jobTitle: existing.title }
            }, 'System - Job Moderation');
            notificationSent = true;
          }
        } catch (notifErr) {
          console.error(`Failed to dispatch deletion notification for job ${id}:`, notifErr);
        }
      }
    }

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Job Permanently Deleted',
      target: `Job ID ${id} (${existing ? (isScrapedJob(existing) ? 'scraped' : deriveJobSourceType(existing)) : 'unknown'})`,
      status: 'Success',
      metadata: { jobId: id, notificationSent }
    }, 'DELETE /api/jobs/permanent/:id');
    res.json({
      success: true,
      message: 'Job permanently deleted from system.',
      notificationSent,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in DELETE /api/jobs/permanent/:id:', err);
    res.status(500).json({ success: false, message: err.message || 'Error deleting job permanently' });
  }
});

// 22. Bulk Update Job Locations (Admin Only)
jobRouter.post('/bulk-update-location', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { jobIds, locationData } = req.body;
    if (!Array.isArray(jobIds) || jobIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Array of job IDs required' });
    }
    const result = await JobRepository.bulkUpdateLocation(jobIds, locationData || {});
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Bulk Job Location Updated',
      target: `${result.successCount} Jobs`,
      status: 'Success'
    }, 'POST /api/jobs/bulk-update-location');
    res.json({
      success: true,
      ...result,
      message: `Updated location for ${result.successCount} jobs.`,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/bulk-update-location:', err);
    res.status(500).json({ success: false, message: err.message || 'Error bulk updating job location' });
  }
});

// 23. Bulk Mark Pending Records as Non-Job (Admin Only)
jobRouter.post('/bulk-mark-non-job', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { ids, reason } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'Array of job IDs required' });
    }
    const result = await JobRepository.bulkMarkNonJob(ids, reason || 'Marked as Non-Job by administrator');
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Bulk Jobs Marked as Non-Job',
      target: `${result.successCount} Jobs marked as Non-Job`,
      status: 'Success'
    }, 'POST /api/jobs/bulk-mark-non-job');
    res.json({
      success: true,
      ...result,
      message: `${result.successCount} records retained as Non-Job.`,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/bulk-mark-non-job:', err);
    res.status(500).json({ success: false, message: err.message || 'Error marking records as non-job' });
  }
});

// 24. Convert Non-Job/Needs-Review record to Standard Job (Admin Only)
jobRouter.post('/convert-to-job', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const { id } = req.body;
    if (!id) {
      return res.status(400).json({ success: false, message: 'Job ID is required' });
    }
    const success = await JobRepository.convertToJob(id);
    if (!success) {
      return res.status(404).json({ success: false, message: 'Job not found in pending queue.' });
    }
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Record Converted to Job',
      target: `Job ID ${id}`,
      status: 'Success'
    }, 'POST /api/jobs/convert-to-job');
    res.json({
      success: true,
      message: 'Record converted to standard Job successfully.',
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    console.error('Error in POST /api/jobs/convert-to-job:', err);
    res.status(500).json({ success: false, message: err.message || 'Error converting record to job' });
  }
});

// 17. Admin Universal Job List (Live + Pending) for Central Visibility Management
jobRouter.get('/admin/all', requireAdminPermission('jobs.manage'), async (req, res) => {
  try {
    const livePage = Math.max(1, parseInt(String(req.query.livePage || req.query.page || '1'), 10));
    const pendingPage = Math.max(1, parseInt(String(req.query.pendingPage || req.query.page || '1'), 10));
    const rawLimit = parseInt(String(req.query.limit || '100'), 10) || 100;
    const limit = Math.min(500, Math.max(1, rawLimit));

    const status = String(req.query.status || 'All');
    const source = String(req.query.source || 'All');
    const owner = String(req.query.owner || '');
    const scraper = String(req.query.scraper || '');
    const search = String(req.query.search || '');
    const visibility = String(req.query.visibility || 'All');
    const rawPaidCategory = typeof req.query.paidCategory === 'string' ? req.query.paidCategory.trim() : 'all';
    const paidCategory = ALLOWED_PAID_CATEGORY_FILTERS.has(rawPaidCategory) ? rawPaidCategory : 'all';

    let liveJobs: any[] = [];
    let liveTotal = 0;
    let liveHasMore = false;

    let pendingJobs: any[] = [];
    let pendingTotal = 0;
    let pendingHasMore = false;

    if (status === 'All' || status === 'Approved' || status === 'Expired' || status === 'Suspended') {
      const liveRes = await JobRepository.getAll({
        page: livePage,
        limit,
        status: status !== 'All' ? status : undefined,
        includeExpired: status === 'All' || status === 'Expired',
        includeSuspended: status === 'All' || status === 'Suspended',
        paidCategory: paidCategory !== 'all' ? paidCategory : undefined,
        sourceType: source !== 'All' ? source : undefined,
        submittedByUserId: owner || undefined,
        scraperSourceId: scraper || undefined,
        search: search || undefined,
        visibility: visibility !== 'All' ? visibility : undefined
      });
      liveJobs = liveRes.jobs || [];
      liveTotal = liveRes.total || 0;
      liveHasMore = (livePage * limit) < liveTotal;
    }

    if (status === 'All' || status === 'Pending') {
      const pendingRes = await JobRepository.getPending({
        page: pendingPage,
        limit,
        paidCategory: paidCategory !== 'all' ? paidCategory : undefined,
        sourceType: source !== 'All' ? source : undefined,
        submittedByUserId: owner || undefined,
        scraperSourceId: scraper || undefined,
        search: search || undefined,
        visibility: visibility !== 'All' ? visibility : undefined
      });
      pendingJobs = Array.isArray(pendingRes) ? pendingRes : ((pendingRes as any).pendingJobs || []);
      pendingTotal = (pendingRes as any).total ?? pendingJobs.length;
      pendingHasMore = (pendingPage * limit) < pendingTotal;
    }

    const combined = [
      ...liveJobs.map((j: any) => ({ ...j, _isAdminView: true })),
      ...pendingJobs.map((j: any) => ({ ...j, _isAdminView: true, status: j.status || 'Pending' }))
    ];

    const hasMore = liveHasMore || pendingHasMore;

    res.json({
      success: true,
      jobs: combined,
      count: combined.length,
      liveTotal,
      pendingTotal,
      total: liveTotal + pendingTotal,
      livePage,
      pendingPage,
      liveHasMore,
      pendingHasMore,
      hasMore,
      limit
    });
  } catch (err: any) {
    console.error('Error in GET /api/jobs/admin/all:', err);
    res.status(500).json({ success: false, message: 'Failed to fetch universal job list for administration.' });
  }
});
