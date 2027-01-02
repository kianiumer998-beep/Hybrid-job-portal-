import { createSign, createHash } from 'crypto';
import { ObjectId } from 'mongodb';
import cron from 'node-cron';
import { getMongoDb, isMongoConfigured } from '../db/mongodb';

const COLLECTION = 'google_indexing_outbox';
const DAILY_QUOTA_COLLECTION = 'google_indexing_daily_quota';
const DEFAULT_DAILY_SUBMISSION_LIMIT = 180;
const GOOGLE_DAILY_HARD_LIMIT = 200;

export function getGoogleIndexingDailySubmissionLimit(raw: unknown = process.env.GOOGLE_INDEXING_DAILY_LIMIT): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_DAILY_SUBMISSION_LIMIT;
  return Math.max(1, Math.min(GOOGLE_DAILY_HARD_LIMIT, Math.floor(parsed)));
}

function getGoogleQuotaDateParts(now = new Date()): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(now);
  const value = (type: string) => Number(parts.find(part => part.type === type)?.value || 0);
  return { year: value('year'), month: value('month'), day: value('day'), hour: value('hour'), minute: value('minute'), second: value('second') };
}

function getGoogleQuotaDay(now = new Date()): string {
  const parts = getGoogleQuotaDateParts(now);
  return [parts.year, String(parts.month).padStart(2, '0'), String(parts.day).padStart(2, '0')].join('-');
}

function getNextGoogleQuotaReset(now = new Date()): Date {
  const local = getGoogleQuotaDateParts(now);
  const localAsUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  const offsetMs = localAsUtc - now.getTime();
  const nextLocalMidnightAsUtc = Date.UTC(local.year, local.month - 1, local.day + 1, 0, 0, 0);
  return new Date(nextLocalMidnightAsUtc - offsetMs);
}

// The counter lives in MongoDB, not process memory, so all Render instances
// share one atomic daily budget. Reservations are intentionally not refunded:
// after a network timeout Google may still have accepted the request.
async function reserveGoogleIndexingDailyQuota(db: any): Promise<boolean> {
  const day = getGoogleQuotaDay();
  const quota = db.collection(DAILY_QUOTA_COLLECTION);
  const limit = getGoogleIndexingDailySubmissionLimit();
  await quota.updateOne(
    { _id: day },
    { $setOnInsert: { count: 0, createdAt: new Date().toISOString() } },
    { upsert: true }
  );
  const reservation = await quota.updateOne(
    { _id: day, count: { $lt: limit } },
    { $inc: { count: 1 }, $set: { updatedAt: new Date().toISOString(), limit } }
  );
  return Number(reservation.modifiedCount || 0) === 1;
}

const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/indexing';
let workerTask: ReturnType<typeof cron.schedule> | null = null;
let cachedAccessToken = '';
let cachedTokenExpiresAt = 0;
let processing = false;
let cachedEarlyAccessPolicy: { expiresAt: number; config: any } | null = null;

type IndexingAction = 'URL_UPDATED' | 'URL_DELETED';

// ISO 3166-1 alpha-2 country/territory codes. The display-name map below is
// generated from the runtime's ICU data so valid country names are not limited
// to a short hand-maintained English-name list.
const ISO_COUNTRY_CODES = new Set((
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO ' +
  'FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM ' +
  'JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP ' +
  'MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY ' +
  'QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN ' +
  'TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
).split(/\s+/));
const normalizeCountryName = (value: string): string => value
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim()
  .replace(/\s+/g, ' ');
const COUNTRY_NAME_TO_CODE: Record<string, string> = {};
const countryDisplayNames = new Intl.DisplayNames(['en'], { type: 'region' });
for (const code of ISO_COUNTRY_CODES) {
  const displayName = countryDisplayNames.of(code);
  if (displayName && displayName !== code) {
    COUNTRY_NAME_TO_CODE[normalizeCountryName(displayName)] = code;
  }
}
// Common short forms and alternate official names used in job forms and feeds.
for (const [name, code] of Object.entries({
  'uk': 'GB', 'great britain': 'GB', 'britain': 'GB',
  'usa': 'US', 'us': 'US', 'united states of america': 'US',
  'uae': 'AE', 'turkey': 'TR', 'turkiye': 'TR',
  'south korea': 'KR', 'north korea': 'KP',
  'russia': 'RU', 'iran': 'IR', 'syria': 'SY',
  'ivory coast': 'CI', 'cote d ivoire': 'CI',
  'cape verde': 'CV', 'swaziland': 'SZ',
  'macedonia': 'MK', 'republic of macedonia': 'MK',
  'moldova': 'MD', 'brunei': 'BN', 'vatican': 'VA',
  'holy see': 'VA', 'palestine': 'PS'
})) {
  COUNTRY_NAME_TO_CODE[normalizeCountryName(name)] = code;
}
const COUNTRY_CODE_ALIASES: Record<string, string> = {
  uk: 'GB',
  gld: 'GL',
  usa: 'US',
  'u s a': 'US',
  uae: 'AE',
  'u a e': 'AE',
  ksa: 'SA',
  'south korea': 'KR',
  'north korea': 'KP',
  'ivory coast': 'CI'
};

export function normalizeGoogleCountryCode(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  if (!raw || normalizeCountryName(raw) === 'global') return null;
  if (/^[a-z]{2}$/i.test(raw)) {
    const code = raw.toUpperCase();
    if (ISO_COUNTRY_CODES.has(code)) return code;
  }
  const normalized = normalizeCountryName(raw);
  return COUNTRY_CODE_ALIASES[normalized] || COUNTRY_NAME_TO_CODE[normalized] || null;
}
export function isRemoteGoogleJob(job: any): boolean {
  const types = [job?.jobType, job?.workplaceType].map(value => String(value || '').trim().toLowerCase());
  if (types.some(type => /hybrid|on.site|office.based/.test(type))) return false;
  return types.some(type => ['remote', 'fully remote', 'work from home'].includes(type)) ||
    String(job?.jobLocationType || '').trim().toUpperCase() === 'TELECOMMUTE';
}
export function getGoogleJobCountryCodes(job: any): string[] {
  const countryValue = String(job?.country ?? '').trim();
  const addressCountryValue = String(job?.addressCountry ?? '').trim();
  const primaryCountryCode = normalizeGoogleCountryCode(countryValue);
  const addressCountryCode = normalizeGoogleCountryCode(addressCountryValue);
  // The admin-editable country field is authoritative. A stale addressCountry
  // must not turn one vacancy into two country pages or mislabel its location.
  // Explicit Global / Worldwide also must not inherit a legacy Pakistan default.
  const values: unknown[] = primaryCountryCode
    ? [primaryCountryCode]
    : /^(global|worldwide)$/i.test(countryValue)
      ? []
      : addressCountryValue
        ? (addressCountryCode ? [addressCountryCode] : [])
        : countryValue
          ? []
          : [job?.region];
  const requirements = job?.applicantLocationRequirements || job?.eligibleCountries || job?.applicantCountries || job?.allowedCountries;
  const requirementList = Array.isArray(requirements) ? requirements : requirements ? [requirements] : [];
  for (const requirement of requirementList) {
    if (typeof requirement === 'string') values.push(requirement);
    else if (requirement && typeof requirement === 'object') {
      values.push((requirement as any).name, (requirement as any).country, (requirement as any).addressCountry);
    }
  }
  // Explicit country fields outrank broad region labels. This prevents a job
  // changed to Philippines, for example, from inheriting a stale Pakistan region.
  return [...new Set(values.map(normalizeGoogleCountryCode).filter((code): code is string => Boolean(code)))];
}

export function getGoogleJobCountryCode(job: any): string | null {
  return getGoogleJobCountryCodes(job)[0] || null;
}


function getServiceAccount(): { client_email: string; private_key: string; token_uri?: string } | null {
  if (process.env.GOOGLE_INDEXING_API_ENABLED !== 'true') return null;
  const raw = process.env.GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed?.client_email || !parsed?.private_key) return null;
    return { ...parsed, private_key: String(parsed.private_key).replace(/\\n/g, '\n') };
  } catch {
    console.error('[Google Indexing] Service-account JSON is invalid; indexing remains disabled.');
    return null;
  }
}

export function buildGoogleIndexingJobUrl(job: any, baseUrl = 'https://jobmarkaz.pk'): string {
  const identifier = String(job?.slug || job?.id || '').trim();
  if (!identifier) return '';
  return baseUrl.replace(/\/+$/, '') + '/jobs/' + encodeURIComponent(identifier);
}

export function normalizeGoogleJobDeadline(value: unknown): string | null {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const normalized = raw.replace(/(\d+)(st|nd|rd|th)/gi, '$1');
  const dmy = normalized.match(/^(\d{1,2})[-\/\.](\d{1,2})[-\/\.](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return date.toISOString().slice(0, 10);
  }
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

function parseIndexingDeadline(value: unknown): number | null {
  const normalized = normalizeGoogleJobDeadline(value);
  if (!normalized) return null;
  const [year, month, day] = normalized.split('-').map(Number);
  return Date.UTC(year, month - 1, day, 23, 59, 59);
}

export function getGoogleIndexingEligibilityReasons(job: any): string[] {
  const reasons: string[] = [];
  if (!job || typeof job !== 'object') return ['invalid_job_record'];
  if (job.isDuplicate === true) reasons.push('duplicate');
  if (job.isSuspended === true) reasons.push('suspended');
  if (job.isExpired === true) reasons.push('expired_flag');
  if (job.isEarlyAccess === true) reasons.push('early_access');
  if (job.status && String(job.status).trim().toLowerCase() !== 'approved') reasons.push('status_not_approved');

  const restoredLive = Boolean(job.restoredAt && job.isExpired === false && (!job.status || String(job.status).toLowerCase() === 'approved'));
  const deadline = job.deadlineDate || job.deadline || job.closingDeadline;
  const deadlineTime = parseIndexingDeadline(deadline);
  if (!restoredLive && deadlineTime !== null && Date.now() > deadlineTime + 24 * 60 * 60 * 1000) reasons.push('deadline_expired');

  // Match the rendered JobPosting requirements; do not relax these checks just to increase submissions.
  const title = String(job.title || '').trim();
  const description = String(job.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  // Only the source posting date is valid for Google JobPosting. Portal ingestion
  // timestamps are not evidence of the original employer publication date.
  const postedValue = job.datePosted;
  const postedAt = postedValue ? new Date(postedValue).getTime() : NaN;
  const remote = isRemoteGoogleJob(job);
  const location = Boolean(job.city || job.province || job.location || job.addressLocality || job.addressRegion);
  const country = getGoogleJobCountryCode(job);
  if (!title) reasons.push('missing_title');
  // Google permits anonymous employers when hiringOrganization.name is 'confidential'.
  // Do not reject a public vacancy solely because the employer name is undisclosed.
  if (!description) reasons.push('missing_description');
  if (!Number.isFinite(postedAt)) reasons.push('missing_or_invalid_date_posted');
  if (remote) {
    const descriptionSaysRemote = /\b(remote|work from home|telecommut\w*)\b/i.test(description);
    const descriptionSaysHybrid = /\b(hybrid|partially remote|occasional(?:ly)? (?:in.the.office|on.site)|office attendance required)\b/i.test(description);
    const requirements = job.applicantLocationRequirements || job.eligibleCountries || job.applicantCountries || job.allowedCountries;
    const explicitCountries = getGoogleJobCountryCodes({ applicantLocationRequirements: requirements });
    if (!descriptionSaysRemote || descriptionSaysHybrid) reasons.push('remote_not_confirmed');
    if (!explicitCountries.length) reasons.push('missing_remote_applicant_countries');
  }
  if (!remote && !location) reasons.push('missing_location');
  if (!country) reasons.push('missing_applicant_or_job_country');
  // Accept country names or ISO country codes; schema generation normalizes known names.
  if (!job.id && !job.slug) reasons.push('missing_job_identifier');
  return [...new Set(reasons)];
}

export function isEligibleGoogleIndexingJob(job: any): boolean {
  return getGoogleIndexingEligibilityReasons(job).length === 0;
}

export function getGoogleIndexingRetryDelayMs(attempt: number): number {
  const safeAttempt = Math.max(1, Math.min(12, Math.floor(Number(attempt) || 1)));
  return Math.min(24 * 60 * 60 * 1000, 60_000 * Math.pow(2, safeAttempt - 1));
}

async function getAccessToken(): Promise<string> {
  if (cachedAccessToken && cachedTokenExpiresAt > Date.now() + 60_000) return cachedAccessToken;
  const account = getServiceAccount();
  if (!account) throw new Error('Google Indexing API is not configured.');
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({
    iss: account.client_email,
    scope: GOOGLE_SCOPE,
    aud: account.token_uri || 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  });
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  const assertion = unsigned + '.' + signer.sign(account.private_key, 'base64url');
  const response = await fetch(account.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion
    }),
    signal: AbortSignal.timeout(30_000)
  });
  const payload: any = await response.json().catch(() => ({}));
  if (!response.ok || !payload.access_token) throw new Error(payload.error_description || payload.error || 'Google access-token request failed.');
  cachedAccessToken = String(payload.access_token);
  cachedTokenExpiresAt = Date.now() + Math.max(60, Number(payload.expires_in || 3600)) * 1000;
  return cachedAccessToken;
}

async function isLockedByEarlyAccessPolicy(job: any): Promise<boolean> {
  try {
    if (!cachedEarlyAccessPolicy || cachedEarlyAccessPolicy.expiresAt <= Date.now()) {
      const [{ PricingRepository }] = await Promise.all([import('../db/repositories/PricingRepository')]);
      const { pricing } = await PricingRepository.getResilientReadOnlyConfig();
      cachedEarlyAccessPolicy = { expiresAt: Date.now() + 30_000, config: pricing?.earlyAccess };
    }
    const { isEarlyAccessJobLocked } = await import('./earlyAccessPolicy');
    return isEarlyAccessJobLocked(job, cachedEarlyAccessPolicy.config);
  } catch (error: any) {
    console.warn('[Google Indexing] Early Access policy could not be checked; skipping URL update:', error?.message || error);
    return true;
  }
}

export async function enqueueGoogleIndexingNotification(job: any, action: IndexingAction = 'URL_UPDATED'): Promise<boolean> {
  if (!getServiceAccount() || !isMongoConfigured()) return false;
  if (action === 'URL_UPDATED' && (!isEligibleGoogleIndexingJob(job) || await isLockedByEarlyAccessPolicy(job))) return false;
  const url = buildGoogleIndexingJobUrl(job);
  if (!url) return false;
  try {
    const db = await getMongoDb();
    const collection = db.collection(COLLECTION);
    const jobUpdatedAt = String(job.updatedAt || job.createdAt || '');
    const alreadySubmitted = await collection.findOne({ url, action, status: 'submitted', jobUpdatedAt });
    if (alreadySubmitted) return false;
    const existing = await collection.findOne({ url, action, status: { $in: ['queued', 'processing'] } });
    if (existing) {
      await collection.updateOne({ _id: existing._id }, { $set: { updatedAt: new Date().toISOString(), jobId: String(job.id || '') } });
      return true;
    }
    const queueId = createHash('sha256').update(url + '|' + action + '|' + jobUpdatedAt).digest('hex');
    await collection.insertOne({
      _id: new ObjectId(queueId.slice(0, 24)),
      url,
      action,
      jobId: String(job.id || ''),
      jobUpdatedAt,
      status: 'queued',
      attempts: 0,
      nextAttemptAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
    return true;
  } catch (error: any) {
    console.warn('[Google Indexing] Could not queue URL notification:', error?.message || error);
    return false;
  }
}

async function submitUrlNotification(url: string, action: IndexingAction): Promise<void> {
  const token = await getAccessToken();
  const response = await fetch('https://indexing.googleapis.com/v3/urlNotifications:publish', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, type: action }),
    signal: AbortSignal.timeout(30_000)
  });
  const payload: any = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error?.message || 'Google Indexing API request failed with HTTP ' + response.status);
}

export async function processGoogleIndexingQueue(): Promise<void> {
  if (processing) {
    console.info('[Google Indexing] Queue cycle skipped; another cycle is already running.');
    return;
  }
  if (!getServiceAccount()) {
    console.warn('[Google Indexing] Queue cycle skipped; API is disabled or service-account configuration is invalid.');
    return;
  }
  if (!isMongoConfigured()) {
    console.warn('[Google Indexing] Queue cycle skipped; MongoDB is not configured.');
    return;
  }

  processing = true;
  const cycleStartedAt = Date.now();
  try {
    const db = await getMongoDb();
    const collection = db.collection(COLLECTION);
    const now = new Date().toISOString();
    const staleBefore = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const recovered = await collection.updateMany(
      { status: 'processing', updatedAt: { $lte: staleBefore } },
      { $set: { status: 'queued', nextAttemptAt: now, updatedAt: now, lastError: 'Recovered after a stale worker lock.' } }
    );
    const queuedCount = await collection.countDocuments({ status: 'queued' });
    console.info('[Google Indexing] Queue cycle started:', JSON.stringify({
      queued: queuedCount,
      staleLocksRecovered: Number(recovered.modifiedCount || 0),
      policy: 'one URL per 10-minute scheduler tick'
    }));

    const pending = await collection.find({
      status: 'queued',
      nextAttemptAt: { $lte: now }
    }).sort({ createdAt: 1 }).limit(1).toArray();

    if (!pending.length) {
      console.info('[Google Indexing] Queue cycle idle; no due URL notifications are waiting.');
      return;
    }

    for (const item of pending) {
      const safeUrl = String(item.url || '');
      const claimed = await collection.updateOne(
        { _id: item._id, status: 'queued' },
        { $set: { status: 'processing', updatedAt: new Date().toISOString() } }
      );
      if (!claimed.modifiedCount) {
        console.warn('[Google Indexing] Queue item was not claimed; it may have been changed by another worker.', JSON.stringify({
          queueId: String(item._id),
          url: safeUrl
        }));
        continue;
      }

      let quotaReserved = false;
      try {
        quotaReserved = await reserveGoogleIndexingDailyQuota(db);
      } catch (quotaError: any) {
        await collection.updateOne({ _id: item._id, status: 'processing' }, {
          $set: {
            status: 'queued',
            nextAttemptAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
            updatedAt: new Date().toISOString(),
            lastError: ('Daily quota reservation failed safely: ' + String(quotaError?.message || quotaError)).slice(0, 1000)
          }
        });
        console.warn('[Google Indexing] Shared quota could not be reserved; URL safely deferred:', quotaError?.message || quotaError);
        continue;
      }
      if (!quotaReserved) {
        const nextQuotaReset = getNextGoogleQuotaReset();
        await collection.updateOne({ _id: item._id, status: 'processing' }, {
          $set: {
            status: 'queued',
            nextAttemptAt: nextQuotaReset.toISOString(),
            updatedAt: new Date().toISOString(),
            lastError: 'Daily Google Indexing API safety limit reached; deferred until the next Google quota reset.'
          }
        });
        console.warn('[Google Indexing] Daily shared quota reached; URL deferred until the next Google quota reset.', JSON.stringify({
          queueId: String(item._id),
          dailyLimit: getGoogleIndexingDailySubmissionLimit()
        }));
        continue;
      }

      console.info('[Google Indexing] Submitting URL notification:', JSON.stringify({
        queueId: String(item._id),
        url: safeUrl,
        action: item.action,
        attempt: Number(item.attempts || 0) + 1
      }));

      try {
        await submitUrlNotification(safeUrl, item.action as IndexingAction);
        await collection.updateOne({ _id: item._id }, {
          $set: { status: 'submitted', submittedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), lastError: '' }
        });
        console.info('[Google Indexing] URL notification accepted by Google API:', JSON.stringify({
          queueId: String(item._id),
          url: safeUrl,
          action: item.action
        }));
      } catch (error: any) {
        const attempts = Number(item.attempts || 0) + 1;
        const failed = attempts >= 8;
        const errorMessage = String(error?.message || error).slice(0, 1000);
        await collection.updateOne({ _id: item._id }, {
          $set: {
            status: failed ? 'failed' : 'queued',
            attempts,
            nextAttemptAt: new Date(Date.now() + getGoogleIndexingRetryDelayMs(attempts)).toISOString(),
            lastError: errorMessage,
            updatedAt: new Date().toISOString()
          }
        });
        console.error('[Google Indexing] URL notification failed:', JSON.stringify({
          queueId: String(item._id),
          url: safeUrl,
          action: item.action,
          attempts,
          nextStatus: failed ? 'failed' : 'queued',
          error: errorMessage
        }));
      }
    }
  } catch (error: any) {
    console.warn('[Google Indexing] Queue worker warning:', error?.message || error);
  } finally {
    console.info('[Google Indexing] Queue cycle finished:', JSON.stringify({
      durationMs: Date.now() - cycleStartedAt
    }));
    processing = false;
  }
}

export function startGoogleIndexingWorker(): void {
  if (workerTask) return;
  workerTask = cron.schedule('*/10 * * * *', () => { void processGoogleIndexingQueue(); });
  console.log(getServiceAccount() ? '[Google Indexing] Queue worker started with conservative submission limits.' : '[Google Indexing] Queue worker ready; submissions are disabled until service-account settings are provided.');
}

function getGoogleIndexingRuntimeConfigStatus() {
  const raw = process.env.GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON;
  let serviceAccountValid = false;
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      serviceAccountValid = Boolean(parsed?.client_email && parsed?.private_key);
    } catch {}
  }
  return {
    apiSwitchEnabled: process.env.GOOGLE_INDEXING_API_ENABLED === 'true',
    serviceAccountPresent: Boolean(raw),
    serviceAccountValid
  };
}

export async function getGoogleIndexingQueueStatus(): Promise<any> {
  const configured = Boolean(getServiceAccount());
  const runtimeConfig = getGoogleIndexingRuntimeConfigStatus();
  if (!isMongoConfigured()) return { enabled: configured, configured, ...runtimeConfig, queued: 0, processing: 0, submitted: 0, failed: 0, databaseAvailable: false };
  const collection = (await getMongoDb()).collection(COLLECTION);
  const quotaCollection = (await getMongoDb()).collection<any>(DAILY_QUOTA_COLLECTION);
  const quotaDay = getGoogleQuotaDay();
  const [queued, processingCount, submitted, failed, quotaRecord] = await Promise.all([
    collection.countDocuments({ status: 'queued' }),
    collection.countDocuments({ status: 'processing' }),
    collection.countDocuments({ status: 'submitted' }),
    collection.countDocuments({ status: 'failed' }),
    quotaCollection.findOne({ _id: quotaDay })
  ]);
  const dailyQuotaLimit = getGoogleIndexingDailySubmissionLimit();
  const dailyQuotaUsed = Math.max(0, Number(quotaRecord?.count || 0));
  return {
    enabled: configured,
    configured,
    ...runtimeConfig,
    queued,
    processing: processingCount,
    submitted,
    failed,
    dailyQuotaUsed,
    dailyQuotaLimit,
    dailyQuotaRemaining: Math.max(0, dailyQuotaLimit - dailyQuotaUsed),
    databaseAvailable: true
  };
}

export async function retryFailedGoogleIndexingNotifications(): Promise<number> {
  if (!getServiceAccount() || !isMongoConfigured()) return 0;
  const collection = (await getMongoDb()).collection(COLLECTION);
  const result = await collection.updateMany(
    { status: 'failed' },
    { $set: { status: 'queued', attempts: 0, nextAttemptAt: new Date().toISOString(), updatedAt: new Date().toISOString(), lastError: '' } }
  );
  return Number(result.modifiedCount || 0);
}
