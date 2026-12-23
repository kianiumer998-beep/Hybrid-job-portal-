import { Router } from 'express';
import { Database } from '../db/database';
import {
  executeScraperWithWizard,
  ScraperRunOptions,
  getActiveRunStatus,
  pauseActiveRun,
  resumeActiveRun,
  stopActiveRun,
  resetActiveRun,
  isScraperRunConflictError,
  SCRAPER_RUN_ALREADY_ACTIVE_CODE
} from '../services/scraperEngine';
import { requireAdminPermission } from '../auth/authManager';
import { ScraperRepository, AuditRepository } from '../db/repositories';
import { parsePdfFromUrl } from '../services/pdfParserEngine';
import { scrapeTargetPortal } from '../../src/services/scraperService';
import { enrichScrapedJobsBatch } from '../services/detailPageEnricher';
import { validateSafeScrapeUrl } from '../utils/ssrfProtection';
import { getSchedulerStatus, runSchedulerTick, setGlobalSchedulerState, initScraperScheduler, stopScraperScheduler } from '../services/scraperScheduler';
import { Job } from '../../src/types/job';
import { JobRepository } from '../db/repositories/JobRepository';
import { detectJobDuplicate } from '../services/duplicateEngine';

export const scraperRouter = Router();

// 1. Get Scraper Sources (Admin Only)
scraperRouter.get('/configs', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const sources = await ScraperRepository.getConfigs();
    res.json({ success: true, configs: sources });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error fetching scraper configs' });
  }
});

// 2. Update Scraper Sources (Admin Only)
scraperRouter.put('/configs', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const saveResult = await ScraperRepository.saveConfigs(req.body);
    AuditRepository.add({
      user: 'Administrator',
      role: 'Scraper Manager',
      action: 'Scraper Target Portals Updated',
      target: `${req.body.length || 0} Target Configurations`,
      status: 'Success'
    });
    res.json({
      success: true,
      configs: req.body,
      isPersistedToMongo: saveResult.isPersistedToMongo,
      persistedCount: saveResult.persistedCount,
      totalCount: saveResult.totalCount,
      message: saveResult.isPersistedToMongo
        ? 'Scraper target portals saved successfully to MongoDB.'
        : 'Scraper target portals updated in server memory only; MongoDB is not configured.'
    });
  } catch (err: any) {
    AuditRepository.add({
      user: 'Administrator',
      role: 'Scraper Manager',
      action: 'Scraper Target Portals Updated',
      target: `${Array.isArray(req.body) ? req.body.length : 0} Target Configurations`,
      status: 'Error',
      metadata: { error: err?.message || 'Error updating scraper configs' }
    });
    res.status(500).json({ success: false, message: err.message || 'Error updating scraper configs' });
  }
});

// 3. Scheduler Status & Diagnostics (Admin Only)
scraperRouter.get('/scheduler-status', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const status = await getSchedulerStatus();
    res.json({ success: true, status });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Error getting scheduler status' });
  }
});

export async function handleSchedulerTickRequest(
  req: any,
  res: any,
  runTickFn: () => Promise<any> = runSchedulerTick
) {
  try {
    const tickResult = await runTickFn();

    if (tickResult?.skippedDueToConflict === true) {
      const conflictMessage =
        tickResult.error ||
        (typeof tickResult.summary === 'string' && tickResult.summary.trim() ? tickResult.summary : '') ||
        'Another scraper execution is already in progress.';
      return res.status(409).json({
        ...tickResult,
        success: false,
        code: SCRAPER_RUN_ALREADY_ACTIVE_CODE,
        message: conflictMessage,
        activeRun: getActiveRunStatus(),
        triggeredSources: Array.isArray(tickResult.triggeredSources) ? tickResult.triggeredSources : []
      });
    }

    if (tickResult?.aborted === true) {
      return res.status(500).json({
        ...tickResult,
        success: false,
        message:
          tickResult.error ||
          (typeof tickResult.summary === 'string' && tickResult.summary.trim() ? tickResult.summary : '') ||
          'Scheduler tick aborted.',
        triggeredSources: Array.isArray(tickResult.triggeredSources) ? tickResult.triggeredSources : []
      });
    }

    return res.json({ success: true, ...tickResult });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || 'Error executing scheduler tick' });
  }
}

// 4. Trigger Scheduler Tick Manually (Admin Only)
scraperRouter.post('/scheduler-tick', requireAdminPermission('scraper.manage'), async (req, res) => {
  return handleSchedulerTickRequest(req, res);
});

// 5. Update Global Scheduler State (Admin Only)
scraperRouter.post('/scheduler-state', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const { enabled } = req.body;
    const isEnabled = Boolean(enabled);
    // Awaits runtime state change and persistence to MongoDB without redundant duplicate writes
    const result = await setGlobalSchedulerState(isEnabled);

    AuditRepository.add({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: isEnabled ? 'Scraper Scheduler Resumed' : 'Scraper Scheduler Paused',
      target: 'Automatic Background Scheduler',
      status: 'Success'
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Error updating scheduler state' });
  }
});

// 5b. Get & Update Scheduler Settings (Admin Only)
scraperRouter.get('/scheduler-settings', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const settings = await ScraperRepository.getSchedulerSettings();
    res.json({ success: true, settings });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Error fetching scheduler settings' });
  }
});

scraperRouter.put('/scheduler-settings', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const { scope, scanMode, duplicateMode, selectedSourceIds, selectedGroupId, singleSourceId } = req.body;

    const VALID_SCOPES = ['all', 'selected', 'group', 'working', 'failed', 'single'];
    if (scope !== undefined && !VALID_SCOPES.includes(scope)) {
      return res.status(400).json({
        success: false,
        message: `Invalid scheduler scope "${scope}". Supported scopes are: ${VALID_SCOPES.join(', ')}.`
      });
    }

    if (scanMode !== undefined && !['since_last', 'complete', 'page_range'].includes(scanMode)) {
      return res.status(400).json({
        success: false,
        message: `Invalid scanMode "${scanMode}". Supported scan modes are: since_last, complete, page_range.`
      });
    }

    if (duplicateMode !== undefined && !['with', 'without'].includes(duplicateMode)) {
      return res.status(400).json({
        success: false,
        message: `Invalid duplicateMode "${duplicateMode}". Supported values are: with, without.`
      });
    }

    // Explicit validation for scoped targets to prevent unsafe fallbacks
    if (scope === 'selected' && (!Array.isArray(selectedSourceIds) || selectedSourceIds.length === 0)) {
      return res.status(400).json({
        success: false,
        message: 'Scope "selected" requires a non-empty array of selectedSourceIds.'
      });
    }

    if (scope === 'group' && (!selectedGroupId || typeof selectedGroupId !== 'string' || !selectedGroupId.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Scope "group" requires a valid selectedGroupId.'
      });
    }

    if (scope === 'single' && (!singleSourceId || typeof singleSourceId !== 'string' || !singleSourceId.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Scope "single" requires a valid singleSourceId.'
      });
    }

    const VALID_INTERVALS = ['15m', '30m', '1h', '6h', '12h', '24h', '7d'];
    if (req.body.interval !== undefined && !VALID_INTERVALS.includes(req.body.interval)) {
      return res.status(400).json({ success: false, message: 'Invalid scheduler frequency. Choose one of the supported intervals.' });
    }

    const VALID_DEPTHS = ['Light (10 Jobs)', 'Standard (25 Jobs)', 'Deep Crawl (50+ Jobs)'];
    if (req.body.depth !== undefined && !VALID_DEPTHS.includes(req.body.depth)) {
      return res.status(400).json({ success: false, message: 'Invalid scan depth. Choose Light, Standard, or Deep Crawl.' });
    }

    if (req.body.scanMode === 'page_range') {
      const startPage = req.body.startPage ?? 1;
      const endPage = req.body.endPage ?? startPage;
      if (!Number.isSafeInteger(startPage) || !Number.isSafeInteger(endPage) || startPage < 1 || endPage < startPage) {
        return res.status(400).json({ success: false, message: 'Page Range requires whole page numbers and End Page must be greater than or equal to Start Page.' });
      }
    }

    // Validate chosen scope targets against authoritative saved sources/groups.
    if (scope === 'selected' || scope === 'single') {
      const sources = await ScraperRepository.getConfigs();
      const sourceIds = new Set(sources.map((source: any) => String(source.id)));
      if (scope === 'selected' && selectedSourceIds.some((id: string) => !sourceIds.has(id))) {
        return res.status(400).json({ success: false, message: 'One or more selected scheduler sources no longer exist. Refresh sources and select again.' });
      }
      if (scope === 'single' && !sourceIds.has(singleSourceId)) {
        return res.status(400).json({ success: false, message: 'The selected single scheduler source does not exist. Please choose an existing source.' });
      }
    }

    if (scope === 'group') {
      const groups = await ScraperRepository.getGroups();
      const selectedGroup = groups.find((group: any) => group.id === selectedGroupId);
      if (!selectedGroup) {
        return res.status(400).json({ success: false, message: 'The selected scheduler group does not exist. Please choose an existing group.' });
      }
      if (!Array.isArray(selectedGroup.sourceIds) || selectedGroup.sourceIds.length === 0) {
        return res.status(400).json({ success: false, message: 'The selected scheduler group has no sources. Add sources to the group before scheduling it.' });
      }
    }

    const updated = await ScraperRepository.saveSchedulerSettings(req.body);
    let schedulerRunning: boolean | undefined;
    if (req.body.enabled !== undefined) {
      if (Boolean(req.body.enabled)) {
        schedulerRunning = await initScraperScheduler();
      } else {
        stopScraperScheduler();
        schedulerRunning = false;
      }
    }

    AuditRepository.add({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Scraper Scheduler Settings Saved',
      target: `Scope: ${updated.scope || 'all'}, Interval: ${updated.interval || '24h'}, Mode: ${updated.scanMode || 'since_last'}`,
      status: 'Success'
    });

    const isPersistedToMongo = Boolean((updated as any).isPersistedToMongo);
    const saveMessage = !isPersistedToMongo
      ? 'Scheduler settings updated in server memory only; MongoDB is not configured. These changes will not survive a server restart.'
      : schedulerRunning === false && updated.enabled
        ? 'Scheduler settings were saved to MongoDB, but the background scheduler could not start. Check server logs and scheduler diagnostics.'
        : isPersistedToMongo
          ? 'Scheduler settings saved and verified in MongoDB.'
          : 'Scheduler settings saved.';

    res.json({
      success: true,
      settings: updated,
      isPersistedToMongo,
      schedulerRunning,
      message: saveMessage
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Error saving scheduler settings' });
  }
});

/**
 * Pure mapping helper for converting ScrapedJobResult into a standard Job instance for scraper routes.
 */
export function mapScrapedResultToRouteJob(
  r: any,
  idx: number = 0,
  organization?: string,
  domain?: string,
  cleanUrl: string = '',
  now: string = new Date().toISOString().replace('T', ' ').substring(0, 19)
): any {
  return {
    id: `scraped-${Date.now().toString(36)}-${idx}`,
    title: r.title,
    company: r.company || organization || domain || 'Target Portal',
    jobType: r.jobType || 'On-site',
    region: r.region || 'Pakistan',
    salary: r.salary || 'Salary not disclosed',
    currency: r.currency || 'PKR',
    experienceLevel: (r.experienceLevel === 'Junior' ? 'Entry' : (r.experienceLevel || 'Mid')) as any,
    department: r.department || organization || 'General',
    tags: r.tags || (domain ? [domain] : []),
    description: r.description || `Original vacancy scraped from ${domain || cleanUrl}. Refer to original URL for full details.`,
    requirements: r.requirements || [],
    benefits: r.benefits || [],
    postedAt: r.postedAt || 'Recent',
    applicationsCount: 0,
    status: 'Pending',
    sourceUrl: r.sourceUrl || cleanUrl,
    originalApplyUrl: r.originalApplyUrl || undefined,
    applicationUrl: r.applicationUrl || undefined,
    sourceJobId: r.sourceJobId || undefined,
    isGovtJob: r.isGovtJob ?? true,
    govtDepartment: r.govtDepartment,
    govtScale: r.govtScale,
    deadlineDate: r.deadlineDate,
    applicationStartDate: r.applicationStartDate,
    expiryDate: r.expiryDate,
    pdfTotalVacanciesInCase: r.pdfTotalVacanciesInCase,
    domicileQuota: r.domicileQuota,
    ageRelaxationNote: r.ageRelaxationNote,
    isPdfScraped: r.isPdfScraped,
    pdfFileName: r.pdfFileName,
    pdfSourceUrl: r.pdfSourceUrl,
    pdfCaseNumber: r.pdfCaseNumber,
    pdfParserEngine: r.pdfParserEngine,
    clippingImageUrl: r.clippingImageUrl,
    mediaUrl: r.mediaUrl,
    scrapedSourceDomain: domain,
    scraperSourceName: `${organization || domain || 'Target'} Scraper`,
    sourcePortal: organization || domain,
    extractionMethod: r.extractionMethod || 'html_cheerio',
    scrapedAt: `${new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Karachi' }).replace(' ', 'T')}+05:00`,
    scrapedTime: new Date().toLocaleTimeString('en-PK', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: true }),
    paymentStatus: 'Exempt',
    advertisedPositions: r.advertisedPositions,
    totalVacancies: r.totalVacancies,
    employmentType: r.employmentType,
    ageLimit: r.ageLimit,
    minimumAge: r.minimumAge,
    maximumAge: r.maximumAge,
    qualificationSummary: r.qualificationSummary,
    domicile: r.domicile,
    contactEmail: r.contactEmail,
    responsibilitiesList: r.responsibilitiesList,
    extractedText: r.extractedText,
    relatedSourceUrls: r.relatedSourceUrls
  };
}

// 6. Parse a specific URL or PDF document with 100% factual integrity (NO demo/synthetic jobs)
scraperRouter.post('/parse-url', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const { url, organization, title } = req.body;
    if (!url || typeof url !== 'string' || !url.trim().startsWith('http')) {
      return res.status(400).json({ success: false, message: 'Valid HTTP/HTTPS URL is required' });
    }

    const cleanUrl = url.trim();

    // SSRF Security Check
    const ssrfCheck = validateSafeScrapeUrl(cleanUrl);
    if (!ssrfCheck.safe) {
      return res.status(400).json({ success: false, message: `Access denied: ${ssrfCheck.error}`, diagnosticCode: 'SSRF_BLOCKED' });
    }

    const parsedUrlObj = new URL(cleanUrl);
    const pathname = parsedUrlObj.pathname.toLowerCase();
    const cleanUrlPath = cleanUrl.toLowerCase().split('?')[0];

    // Check for explicitly unsupported image types (e.g. .gif, .tiff, .svg, .ico)
    const isUnsupportedImage =
      /\.(gif|tiff|tif|svg|ico)$/i.test(pathname) ||
      /\.(gif|tiff|tif|svg|ico)$/i.test(cleanUrlPath);

    if (isUnsupportedImage) {
      return res.status(400).json({
        success: false,
        jobs: [],
        totalExtracted: 0,
        message: 'Unsupported image type. Only JPG, JPEG, PNG, WEBP, and BMP are supported for recruitment document extraction.',
        diagnosticCode: 'UNSUPPORTED_IMAGE_TYPE'
      });
    }

    const isPdf = pathname.endsWith('.pdf') || cleanUrlPath.endsWith('.pdf');
    const isSupportedImage =
      /\.(jpg|jpeg|png|webp|bmp)$/i.test(pathname) ||
      /\.(jpg|jpeg|png|webp|bmp)$/i.test(cleanUrlPath);

    if (isPdf || isSupportedImage) {
      const mediaResult = await parsePdfFromUrl(cleanUrl, organization);
      const extractedCount = Array.isArray(mediaResult.extractedJobs) ? mediaResult.extractedJobs.length : 0;
      return res.json({
        success: Boolean(mediaResult.success && extractedCount > 0),
        jobs: mediaResult.extractedJobs,
        totalExtracted: extractedCount,
        totalPages: mediaResult.totalPages,
        rawTextSample: mediaResult.rawTextSample,
        fileName: mediaResult.fileName,
        mediaUrl: mediaResult.mediaUrl,
        clippingImageUrl: mediaResult.clippingImageUrl,
        formatType: mediaResult.formatType,
        diagnosticCode: mediaResult.diagnosticCode,
        message: mediaResult.message
      });
    }

    // Web portal / HTML / ATS scraping via unified scraper pipeline
    const domain = new URL(cleanUrl).hostname;
    const tempConfig = {
      id: `manual-url-${Date.now()}`,
      name: organization || title || domain,
      url: cleanUrl,
      category: 'Government Sector' as const,
      region: 'Pakistan' as const,
      interval: '24h' as const,
      autoApprove: false,
      status: 'Active Scheduled' as const,
      scrapedCount: 0,
      keywords: 'jobs, careers, recruitment, vacancies'
    };

    const manualRunStartedAt = new Date();
    const manualRunId = `MANUAL-${Date.now().toString(36).toUpperCase()}`;
    const scraped = await scrapeTargetPortal(tempConfig, { runId: manualRunId });
    const enrichedScraped = await enrichScrapedJobsBatch(scraped, tempConfig);
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    const mappedJobs: Job[] = (enrichedScraped || []).map((r, idx) => mapScrapedResultToRouteJob(r, idx, organization, domain, cleanUrl, now));
    // Manual URL ingestion uses the same server-side duplicate engine as scheduled/bulk scraping.
    // Every result remains Pending; a duplicate is never auto-published or allowed to overwrite an existing listing.
    const jobs: Job[] = [];
    for (const candidate of mappedJobs) {
      try {
        const duplicateCandidates = await JobRepository.findDuplicateCandidates(candidate);
        const duplicateResult = detectJobDuplicate(candidate, duplicateCandidates);
        jobs.push({
          ...candidate,
          status: 'Pending',
          isDuplicate: duplicateResult.isDuplicate,
          duplicateScore: duplicateResult.confidence,
          duplicateCategory: duplicateResult.duplicateCategory,
          duplicateTags: duplicateResult.duplicateTags,
          duplicateMatchReason: duplicateResult.reason,
          duplicateOfJobId: duplicateResult.matchedExistingJob?.id,
          duplicateMatchedJob: duplicateResult.matchedExistingJob
        } as Job);
      } catch (duplicateError: any) {
        // Fail closed: keep the record in Pending and flag that duplicate verification needs admin review.
        jobs.push({
          ...candidate,
          status: 'Pending',
          isDuplicate: true,
          duplicateCheckFailed: true,
          duplicateCheckError: duplicateError?.message || 'Duplicate verification failed',
          duplicateCategory: 'DUPLICATE CHECK REQUIRED',
          duplicateMatchReason: 'Duplicate verification could not be completed; manual review required.'
        } as Job);
      }
    }

    const manualRunEndedAt = new Date();
    const historyResult = await ScraperRepository.addRun({
      id: manualRunId,
      runId: manualRunId,
      mode: 'manual_url',
      startedAt: manualRunStartedAt.toISOString(),
      endTime: manualRunEndedAt.toISOString(),
      status: jobs.length > 0 ? 'Completed' : 'No Jobs',
      sourceName: organization || title || domain,
      sourceUrl: cleanUrl,
      totalFound: jobs.length,
      totalNew: jobs.filter(job => !job.isDuplicate).length,
      totalDuplicates: jobs.filter(job => job.isDuplicate).length,
      totalPending: jobs.length,
      totalPublished: 0,
      totalFailedSources: 0,
      pagesAttempted: 1,
      pagesSuccessful: 1,
      executionDurationMs: manualRunEndedAt.getTime() - manualRunStartedAt.getTime(),
      sourcesStats: [{
        sourceId: tempConfig.id,
        sourceName: tempConfig.name,
        sourceUrl: cleanUrl,
        startedAt: manualRunStartedAt.toISOString(),
        completedAt: manualRunEndedAt.toISOString(),
        found: jobs.length,
        newCount: jobs.filter(job => !job.isDuplicate).length,
        dupCount: jobs.filter(job => job.isDuplicate).length,
        pagesAttempted: 1,
        pagesSuccessful: 1,
        failed: false
      }]
    });

    return res.json({
      success: jobs.length > 0,
      jobs,
      totalExtracted: jobs.length,
      historyPersistedToMongo: historyResult?.isPersistedToMongo === true,
      historyPersistenceMode: historyResult?.isPersistedToMongo === true ? 'mongodb' : (historyResult?.persistenceError ? 'failed' : 'memory'),
      historyPersistenceError: historyResult?.persistenceError,
      totalPages: 1,
      diagnosticCode: jobs.length > 0 ? 'HTML_TEXT_SUCCESS' : 'HTML_TEXT_NO_VACANCIES',
      rawTextSample: `Extracted from live web portal: ${cleanUrl}`,
      message: jobs.length > 0
        ? `Successfully harvested ${jobs.length} authentic vacancies directly from ${domain}.`
        : `Scraped target portal ${domain}, but 0 vacancies were detected. No synthetic data was generated.`
    });
  } catch (err: any) {
    console.error('Error in /api/scraper/parse-url:', err);
    res.status(500).json({ success: false, message: err?.message || 'Failed to parse target URL', jobs: [] });
  }
});

// 6. Trigger Real Scraper Run with Multi-Source & All Modes
scraperRouter.post('/run', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const rawDupMode = req.body.duplicateMode;
    const duplicateMode: 'with' | 'without' = rawDupMode === 'without' ? 'without' : 'with';

    const options: ScraperRunOptions = {
      mode: req.body.mode || 'complete',
      sourceId: req.body.sourceId,
      sourceIds: Array.isArray(req.body.sourceIds) ? req.body.sourceIds : (req.body.sourceId ? [req.body.sourceId] : undefined),
      startPage: req.body.startPage ? parseInt(req.body.startPage, 10) : undefined,
      endPage: req.body.endPage ? parseInt(req.body.endPage, 10) : undefined,
      sinceTimestamp: req.body.sinceTimestamp,
      fromTimestamp: req.body.fromTimestamp,
      toTimestamp: req.body.toTimestamp,
      keywords: typeof req.body.keywords === 'string' ? req.body.keywords : undefined,
      autoPublishTrusted: req.body.autoPublishTrusted,
      duplicateMode
    };

    const result = await executeScraperWithWizard(options);
    res.json({ success: true, ...result });
  } catch (err: any) {
    console.error('Error in /api/scraper/run:', err);
    if (isScraperRunConflictError(err)) {
      return res.status(409).json({
        success: false,
        code: err?.code || 'SCRAPER_RUN_ALREADY_ACTIVE',
        message: err?.message || 'Another scraper execution is already in progress.',
        activeRun: err?.activeRun || getActiveRunStatus()
      });
    }
    res.status(500).json({ success: false, message: err.message || 'Error executing scraper run' });
  }
});

// 6a. Active Scraper Run Monitoring & Controls (Admin Only)
scraperRouter.get('/active-run', requireAdminPermission('scraper.manage'), (req, res) => {
  try {
    const status = getActiveRunStatus();
    res.json({ success: true, activeRun: status });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Error fetching active run status' });
  }
});

scraperRouter.post('/active-run/pause', requireAdminPermission('scraper.manage'), (req, res) => {
  try {
    const paused = pauseActiveRun();
    res.json({ success: true, paused, activeRun: getActiveRunStatus() });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Error pausing active run' });
  }
});

scraperRouter.post('/active-run/resume', requireAdminPermission('scraper.manage'), (req, res) => {
  try {
    const resumed = resumeActiveRun();
    res.json({ success: true, resumed, activeRun: getActiveRunStatus() });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Error resuming active run' });
  }
});

scraperRouter.post('/active-run/stop', requireAdminPermission('scraper.manage'), (req, res) => {
  try {
    const stopped = stopActiveRun();
    res.json({ success: true, stopped, activeRun: getActiveRunStatus() });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Error stopping active run' });
  }
});

scraperRouter.post('/active-run/reset', requireAdminPermission('scraper.manage'), (req, res) => {
  try {
    const status = resetActiveRun();
    res.json({ success: true, activeRun: status });
  } catch (err: any) {
    if (isScraperRunConflictError(err)) {
      return res.status(409).json({
        success: false,
        code: err?.code || 'SCRAPER_RUN_ALREADY_ACTIVE',
        message: err?.message || 'Cannot reset active scraper run while execution is in progress.',
        activeRun: err?.activeRun || getActiveRunStatus()
      });
    }
    res.status(500).json({ success: false, message: err?.message || 'Error resetting active run' });
  }
});

// 7. Get Scraper Audit Runs History (Admin Only)
scraperRouter.get('/runs', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const runs = await ScraperRepository.getRuns();
    res.json({ success: true, runs });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error fetching scraper runs' });
  }
});

// 7A. Get a bounded page of scraper history (Admin Only)
scraperRouter.get('/runs/page', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const rawOffset = Number(req.query.offset ?? 0);
    const rawLimit = Number(req.query.limit ?? 50);
    const rawCursor = req.query.cursor;
    if (!Number.isInteger(rawOffset) || rawOffset < 0 || !Number.isInteger(rawLimit) || rawLimit < 1) {
      return res.status(400).json({ success: false, message: 'offset must be a non-negative integer and limit must be a positive integer.' });
    }
    if (rawCursor !== undefined && (
      typeof rawCursor !== 'string' ||
      rawCursor.length > 64 ||
      !(/^[a-fA-F0-9]{24}$/.test(rawCursor) || /^memory:[A-Za-z0-9._~%-]+$/.test(rawCursor))
    )) {
      return res.status(400).json({ success: false, message: 'cursor must be a valid scraper history cursor.' });
    }
    const page = await ScraperRepository.getRunsPage(rawOffset, Math.min(rawLimit, 100), rawCursor as string | undefined);
    return res.json({ success: true, ...page, offset: rawOffset, limit: Math.min(rawLimit, 100) });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message || 'Error fetching paginated scraper runs' });
  }
});

// 8. Retry Scraper Sources (Retry Selected, Retry Failed, Retry All Failed)
scraperRouter.post('/retry', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const { sourceIds, retryAllFailed } = req.body;
    let targetIds: string[] = [];
    const allSources = await ScraperRepository.getConfigs();

    if (retryAllFailed) {
      targetIds = allSources.filter(s => {
        const h = s.healthStatus || '';
        return ['404', '403', 'Timeout', 'Invalid PDF', 'HTML', 'Fetch Error', 'error', 'warning'].includes(h) ||
               (s.lastErrorMessage && s.lastErrorMessage.length > 0 && s.lastErrorMessage !== '0 vacancies extracted from target source');
      }).map(s => s.id);
    } else if (Array.isArray(sourceIds) && sourceIds.length > 0) {
      targetIds = sourceIds;
    } else {
      return res.status(400).json({ success: false, message: 'sourceIds or retryAllFailed is required.' });
    }

    if (targetIds.length === 0) {
      return res.json({ success: true, message: 'No failed sources found to retry.', totalFound: 0, newJobsCount: 0, duplicatesFound: 0, sourcesStats: [] });
    }

    // Retry must inherit the saved scheduler policy unless the admin explicitly
    // chooses a one-time override. This prevents "without duplicates" silently
    // reverting to "with duplicates" on manual retry.
    const savedSettings = await ScraperRepository.getSchedulerSettings();
    const requestedDuplicateMode = req.body.duplicateMode;
    if (requestedDuplicateMode !== undefined && !['with', 'without'].includes(requestedDuplicateMode)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid duplicateMode. Supported values are: with, without.'
      });
    }
    const duplicateMode: 'with' | 'without' =
      requestedDuplicateMode === 'with' || requestedDuplicateMode === 'without'
        ? requestedDuplicateMode
        : (savedSettings.duplicateMode || 'with');

    const result = await executeScraperWithWizard({
      mode: 'complete',
      sourceIds: targetIds,
      duplicateMode
    });

    AuditRepository.add({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Scraper Sources Retried',
      target: `${targetIds.length} sources retried`,
      status: 'Success'
    });

    res.json({ success: true, ...result });
  } catch (err: any) {
    console.error('Error in /api/scraper/retry:', err);
    if (isScraperRunConflictError(err)) {
      return res.status(409).json({
        success: false,
        code: err?.code || 'SCRAPER_RUN_ALREADY_ACTIVE',
        message: err?.message || 'Another scraper execution is already in progress.',
        activeRun: err?.activeRun || getActiveRunStatus()
      });
    }
    res.status(500).json({ success: false, message: err.message || 'Error retrying scraper sources' });
  }
});

// 9. Source Groups CRUD & Execution (Admin Only)
scraperRouter.get('/groups', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const groups = await ScraperRepository.getGroups();
    res.json({ success: true, groups });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error fetching source groups' });
  }
});

scraperRouter.post('/groups', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const { name, description, sourceIds } = req.body;
    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Group name is required' });
    }
    const group = await ScraperRepository.createGroup({ name, description, sourceIds });
    AuditRepository.add({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Scraper Source Group Created',
      target: group.name,
      status: 'Success'
    });
    res.json({ success: true, group });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error creating source group' });
  }
});

scraperRouter.put('/groups/:id', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const group = await ScraperRepository.updateGroup(req.params.id, req.body);
    if (!group) return res.status(404).json({ success: false, message: 'Group not found' });
    AuditRepository.add({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Scraper Source Group Updated',
      target: group.name,
      status: 'Success'
    });
    res.json({ success: true, group });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error updating source group' });
  }
});

scraperRouter.delete('/groups/:id', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const deleted = await ScraperRepository.deleteGroup(req.params.id);
    AuditRepository.add({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Scraper Source Group Deleted',
      target: req.params.id,
      status: 'Success'
    });
    res.json({ success: true, deleted });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error deleting source group' });
  }
});

scraperRouter.post('/groups/:id/add-sources', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const { sourceIds } = req.body;
    const group = await ScraperRepository.addSourcesToGroup(req.params.id, sourceIds);
    if (!group) return res.status(404).json({ success: false, message: 'Group not found' });
    res.json({ success: true, group });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error adding sources to group' });
  }
});

scraperRouter.post('/groups/:id/remove-sources', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const { sourceIds } = req.body;
    const group = await ScraperRepository.removeSourcesFromGroup(req.params.id, sourceIds);
    if (!group) return res.status(404).json({ success: false, message: 'Group not found' });
    res.json({ success: true, group });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error removing sources from group' });
  }
});

scraperRouter.post('/groups/:id/run', requireAdminPermission('scraper.manage'), async (req, res) => {
  try {
    const groups = await ScraperRepository.getGroups();
    const group = groups.find(g => g.id === req.params.id);
    if (!group) return res.status(404).json({ success: false, message: 'Group not found' });

    if (!group.sourceIds || group.sourceIds.length === 0) {
      return res.status(400).json({ success: false, message: `Group "${group.name}" contains no sources.` });
    }

    const duplicateMode: 'with' | 'without' = req.body.duplicateMode === 'without' ? 'without' : 'with';
    const result = await executeScraperWithWizard({
      mode: 'complete',
      sourceIds: group.sourceIds,
      duplicateMode
    });

    AuditRepository.add({
      user: (req as any).user?.name || 'Administrator',
      role: 'Admin',
      action: 'Scraper Source Group Executed',
      target: `${group.name} (${group.sourceIds.length} sources)`,
      status: 'Success'
    });

    res.json({ success: true, group: group.name, ...result });
  } catch (err: any) {
    console.error('Error running group:', err);
    if (isScraperRunConflictError(err)) {
      return res.status(409).json({
        success: false,
        code: err?.code || 'SCRAPER_RUN_ALREADY_ACTIVE',
        message: err?.message || 'Another scraper execution is already in progress.',
        activeRun: err?.activeRun || getActiveRunStatus()
      });
    }
    res.status(500).json({ success: false, message: err.message || 'Error executing group scraper' });
  }
});
