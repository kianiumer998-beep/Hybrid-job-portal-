import { createHash, randomUUID } from 'crypto';
import { getMongoDb, isMongoConfigured } from '../db/mongodb';
import {
  AdRepository,
  FeatureFlagsRepository,
  JobRepository,
  PricingRepository,
  UserRepository
} from '../db/repositories';
import { SubscriberRepository } from '../db/repositories/SubscriberRepository';
import { renderBroadcastMessage } from './broadcastMessageFormatter';
import { matchesBroadcastTargetAudience } from './broadcastTargetPolicy';
import { deliverChannelMessageWithDetails, sendConfiguredPremiumAlert } from './communicationDeliveryService';
import {
  hasActiveSmsAlertPackageConsent,
  hasEmailBroadcastConsent,
  hasSmsBroadcastConsent,
  hasWhatsAppBroadcastConsent
} from './smsConsentPolicy';
import { hasActiveSubscriptionFeature } from './subscriptionEntitlements';

export type AutoBroadcastAudienceKey =
  | 'active_alert_subscribers'
  | 'subscribed_members'
  | 'all_users'
  | 'new_incomplete_profiles'
  | 'job_seekers'
  | 'employers'
  | 'unpaid_expired'
  | 'govt_seekers'
  | 'overseas_gulf';

export type AutoBroadcastScheduleMode = 'instant' | 'daily_slots' | 'interval';
export type AutoBroadcastDeliveryFormat = 'combined' | 'separate';
export type AutoBroadcastPromoAdMode = 'all_active' | 'selected';
export type AutoBroadcastChannelName = 'SMS' | 'Email' | 'WhatsApp';

export interface AutoJobBroadcastSettings {
  autoSendOnNewLiveJob: boolean;
  channels: AutoBroadcastChannelName[];
  providers: {
    SMS: string;
    Email: string;
    WhatsApp: string;
  };
  audiences: AutoBroadcastAudienceKey[];
  scheduleMode: AutoBroadcastScheduleMode;
  timezone: string;
  dailyTimeSlots: string[];
  intervalHours: number;
  intervalStartTime: string;
  onlySameDayJobs: boolean;
  includePromoAds: boolean;
  promoAdMode: AutoBroadcastPromoAdMode;
  selectedAdIds: string[];
  deliveryFormat: AutoBroadcastDeliveryFormat;
  customMessage: string;
  maxJobsPerMessage: number;
  maxAdsPerMessage: number;
}

export interface AutoJobBroadcastRunState {
  key: 'primary';
  sentJobIds: string[];
  executedSlotKeys: string[];
  lastRunAt: string | null;
  lastRunStatus: 'idle' | 'sent' | 'skipped' | 'error';
  lastRunSummary: string;
  lastRunMeta?: {
    triggerSource: string;
    jobsIncluded: number;
    adsIncluded: number;
    eligible: number;
    queuedOrSent: number;
    failed: number;
    dateKey: string;
  };
}

export const AUTO_BROADCAST_AUDIENCE_OPTIONS: Array<{
  key: AutoBroadcastAudienceKey;
  label: string;
  description: string;
}> = [
  { key: 'active_alert_subscribers', label: 'Active Job Alert Package Holders', description: 'Users with an active Email / SMS / WhatsApp alert package' },
  { key: 'subscribed_members', label: 'All Subscribed / Paid Members', description: 'Anyone holding an active paid subscription or package' },
  { key: 'all_users', label: 'All Registered Users', description: 'All portal accounts (strictly opt-in consented per channel)' },
  { key: 'new_incomplete_profiles', label: 'New / Incomplete Profile Users', description: 'Recently registered users who have not completed phone/skills/CV yet' },
  { key: 'job_seekers', label: 'Job Seekers Only', description: 'Candidate accounts excluding employers' },
  { key: 'employers', label: 'Employers / Posters', description: 'Employer accounts and company posters' },
  { key: 'unpaid_expired', label: 'Unpaid / Expired Users', description: 'Free tier or expired package accounts' },
  { key: 'govt_seekers', label: 'Government Job Seekers', description: 'Candidates tagged with Govt / BPS interests' },
  { key: 'overseas_gulf', label: 'Overseas / Gulf Candidates', description: 'Candidates targeting Gulf / UAE / Saudi / UK roles' }
];

const ALLOWED_AUDIENCES = new Set<AutoBroadcastAudienceKey>(AUTO_BROADCAST_AUDIENCE_OPTIONS.map(o => o.key));
const ALLOWED_CHANNELS = new Set<AutoBroadcastChannelName>(['SMS', 'Email', 'WhatsApp']);
const ALLOWED_EMAIL_PROVIDERS = new Set(['system', 'resend', 'sendgrid']);
const ALLOWED_WA_PROVIDERS = new Set(['system', 'qr-gateway', 'twilio', 'meta-cloud']);
const ALLOWED_SMS_PROVIDERS = new Set(['system', 'android-sim', 'twilio']);
const STATE_COLLECTION = 'auto_job_broadcast_state';
const LOCK_COLLECTION = 'auto_job_broadcast_locks';
const LOCK_ID = 'auto-job-broadcast-primary';
const LOCK_LEASE_MS = 60 * 60 * 1000;
const LOCK_HEARTBEAT_MS = 60 * 1000;
const MAX_SLOT_KEYS = 200;

let memoryState: AutoJobBroadcastRunState = {
  key: 'primary',
  sentJobIds: [],
  executedSlotKeys: [],
  lastRunAt: null,
  lastRunStatus: 'idle',
  lastRunSummary: 'No scheduled digest has run yet.'
};
let scheduledTickBusy = false;
let localBroadcastRunBusy = false;

export const DEFAULT_AUTO_JOB_BROADCAST_SETTINGS: AutoJobBroadcastSettings = {
  autoSendOnNewLiveJob: false,
  channels: ['SMS'],
  providers: { Email: 'system', WhatsApp: 'qr-gateway', SMS: 'system' },
  audiences: ['active_alert_subscribers'],
  scheduleMode: 'instant',
  timezone: 'Asia/Karachi',
  dailyTimeSlots: ['09:00', '18:00'],
  intervalHours: 12,
  intervalStartTime: '09:00',
  onlySameDayJobs: true,
  includePromoAds: false,
  promoAdMode: 'all_active',
  selectedAdIds: [],
  deliveryFormat: 'combined',
  customMessage: '',
  maxJobsPerMessage: 10,
  maxAdsPerMessage: 3
};

function validTimezone(tz: unknown): string {
  const candidate = String(tz || 'Asia/Karachi').trim() || 'Asia/Karachi';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return 'Asia/Karachi';
  }
}

export function normalizeTimeSlot(value: unknown): string | null {
  const raw = String(value || '').trim();
  const match = raw.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!match) return null;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

function normalizeProviderValue(channel: AutoBroadcastChannelName, value: unknown, fallback: string): string {
  const raw = String(value || '').trim();
  if (channel === 'Email') return ALLOWED_EMAIL_PROVIDERS.has(raw) ? raw : (raw === 'smtp' ? 'system' : fallback);
  if (channel === 'WhatsApp') return ALLOWED_WA_PROVIDERS.has(raw) ? raw : fallback;
  return ALLOWED_SMS_PROVIDERS.has(raw) ? raw : (raw === 'disabled' ? 'system' : fallback);
}

export function normalizeAutoJobBroadcastSettings(raw: any, base?: Partial<AutoJobBroadcastSettings>): AutoJobBroadcastSettings {
  const src = raw && typeof raw === 'object' ? raw : {};
  const fallback = { ...DEFAULT_AUTO_JOB_BROADCAST_SETTINGS, ...(base || {}) };

  let channels: AutoBroadcastChannelName[] = [];
  if (Array.isArray(src.channels)) {
    channels = src.channels
      .map((item: unknown) => {
        const s = String(item || '').trim().toLowerCase();
        if (s === 'sms') return 'SMS';
        if (s === 'email') return 'Email';
        if (s === 'whatsapp') return 'WhatsApp';
        return null;
      })
      .filter((item: AutoBroadcastChannelName | null): item is AutoBroadcastChannelName => item !== null && ALLOWED_CHANNELS.has(item))
      .filter((item: AutoBroadcastChannelName, index: number, list: AutoBroadcastChannelName[]) => list.indexOf(item) === index);
  } else if (src.channels && typeof src.channels === 'object') {
    // Support legacy lowercase object shape { sms: boolean, email: boolean, whatsapp: boolean }
    if (src.channels.sms === true || src.channels.SMS === true) channels.push('SMS');
    if (src.channels.email === true || src.channels.Email === true) channels.push('Email');
    if (src.channels.whatsapp === true || src.channels.WhatsApp === true) channels.push('WhatsApp');
  } else if (Array.isArray(fallback.channels)) {
    channels = [...fallback.channels];
  }

  const rawProviders = src.providers && typeof src.providers === 'object' ? src.providers : {};
  const baseProviders = fallback.providers || DEFAULT_AUTO_JOB_BROADCAST_SETTINGS.providers;
  const providers = {
    Email: normalizeProviderValue('Email', rawProviders.Email ?? rawProviders.email, baseProviders.Email || 'system'),
    WhatsApp: normalizeProviderValue('WhatsApp', rawProviders.WhatsApp ?? rawProviders.whatsapp, baseProviders.WhatsApp || 'qr-gateway'),
    SMS: normalizeProviderValue('SMS', rawProviders.SMS ?? rawProviders.sms, baseProviders.SMS || 'system')
  };

  const rawAudiences = Array.isArray(src.audiences) ? src.audiences : fallback.audiences;
  const audiences = rawAudiences
    .map((item: unknown) => String(item || '').trim() as AutoBroadcastAudienceKey)
    .filter((item: AutoBroadcastAudienceKey) => ALLOWED_AUDIENCES.has(item))
    .filter((item: AutoBroadcastAudienceKey, index: number, list: AutoBroadcastAudienceKey[]) => list.indexOf(item) === index);

  const scheduleMode: AutoBroadcastScheduleMode =
    src.scheduleMode === 'daily_slots' || src.scheduleMode === 'interval' || src.scheduleMode === 'instant'
      ? src.scheduleMode
      : fallback.scheduleMode;

  const rawSlots = Array.isArray(src.dailyTimeSlots) ? src.dailyTimeSlots : fallback.dailyTimeSlots;
  const dailyTimeSlots = rawSlots
    .map((slot: unknown) => normalizeTimeSlot(slot))
    .filter((slot: string | null): slot is string => Boolean(slot))
    .filter((slot: string, index: number, list: string[]) => list.indexOf(slot) === index)
    .sort()
    .slice(0, 6);

  const rawInterval = Number(src.intervalHours ?? fallback.intervalHours ?? 12);
  const intervalHours = Number.isInteger(rawInterval) && rawInterval >= 1 && rawInterval <= 24 ? rawInterval : 12;
  const intervalStartTime = normalizeTimeSlot(src.intervalStartTime ?? fallback.intervalStartTime) || '09:00';

  const rawMaxJobs = Number(src.maxJobsPerMessage ?? fallback.maxJobsPerMessage ?? 10);
  const maxJobsPerMessage = Number.isInteger(rawMaxJobs) && rawMaxJobs >= 1 && rawMaxJobs <= 25 ? rawMaxJobs : 10;

  const rawMaxAds = Number(src.maxAdsPerMessage ?? fallback.maxAdsPerMessage ?? 3);
  const maxAdsPerMessage = Number.isInteger(rawMaxAds) && rawMaxAds >= 0 && rawMaxAds <= 10 ? rawMaxAds : 3;

  const selectedAdIds = Array.isArray(src.selectedAdIds)
    ? src.selectedAdIds.map((id: unknown) => String(id || '').trim()).filter(Boolean).filter((id: string, i: number, arr: string[]) => arr.indexOf(id) === i).slice(0, 20)
    : (Array.isArray(fallback.selectedAdIds) ? fallback.selectedAdIds : []);

  return {
    autoSendOnNewLiveJob: src.autoSendOnNewLiveJob === true,
    channels,
    providers,
    audiences: audiences.length > 0 ? audiences : ['active_alert_subscribers'],
    scheduleMode,
    timezone: validTimezone(src.timezone ?? fallback.timezone),
    dailyTimeSlots: dailyTimeSlots.length > 0 ? dailyTimeSlots : ['09:00', '18:00'],
    intervalHours,
    intervalStartTime,
    onlySameDayJobs: src.onlySameDayJobs !== undefined ? src.onlySameDayJobs === true : (fallback.onlySameDayJobs !== false),
    includePromoAds: src.includePromoAds === true,
    promoAdMode: src.promoAdMode === 'selected' ? 'selected' : 'all_active',
    selectedAdIds,
    deliveryFormat: src.deliveryFormat === 'separate' ? 'separate' : 'combined',
    customMessage: typeof src.customMessage === 'string' ? src.customMessage.trim().slice(0, 500) : String(fallback.customMessage || '').slice(0, 500),
    maxJobsPerMessage,
    maxAdsPerMessage
  };
}

export function getLocalDateParts(date: Date, timeZone: string): { dateKey: string; hhmm: string; hour: number; minute: number } {
  const safeTz = validTimezone(timeZone);
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const parts = fmt.formatToParts(date);
  const get = (type: string) => parts.find(p => p.type === type)?.value || '00';
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = Number(get('hour'));
  const minute = Number(get('minute'));
  return {
    dateKey: `${year}-${month}-${day}`,
    hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    hour,
    minute
  };
}

export function getScheduledSlotsForDay(settings: Pick<AutoJobBroadcastSettings, 'scheduleMode' | 'dailyTimeSlots' | 'intervalHours' | 'intervalStartTime'>): string[] {
  if (settings.scheduleMode === 'daily_slots') {
    return settings.dailyTimeSlots.length > 0 ? [...settings.dailyTimeSlots].sort() : ['09:00', '18:00'];
  }
  if (settings.scheduleMode === 'interval') {
    const start = normalizeTimeSlot(settings.intervalStartTime) || '09:00';
    const [startH, startM] = start.split(':').map(Number);
    const stepMinutes = Math.max(60, Math.min(1440, (Number(settings.intervalHours) || 12) * 60));
    const slots = new Set<string>();
    let total = startH * 60 + startM;
    while (total < 1440) {
      const h = Math.floor(total / 60);
      const m = total % 60;
      slots.add(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
      total += stepMinutes;
    }
    return Array.from(slots).sort();
  }
  return [];
}

export function findDueSlotKey(settings: AutoJobBroadcastSettings, now = new Date()): string | null {
  if (!settings.autoSendOnNewLiveJob || settings.scheduleMode === 'instant') return null;
  const slots = getScheduledSlotsForDay(settings);
  if (!slots.length) return null;
  const local = getLocalDateParts(now, settings.timezone);
  const nowMinutes = local.hour * 60 + local.minute;
  // Allow a 10-minute grace window so a brief restart/slow tick does not miss a scheduled slot.
  for (const slot of slots) {
    const [h, m] = slot.split(':').map(Number);
    const slotMinutes = h * 60 + m;
    if (nowMinutes >= slotMinutes && nowMinutes <= slotMinutes + 10) {
      return `${local.dateKey}T${slot}@${settings.timezone}`;
    }
  }
  return null;
}

export function computeNextSlotLabel(settings: AutoJobBroadcastSettings, now = new Date(), executedSlotKeys: string[] = []): string | null {
  if (!settings.autoSendOnNewLiveJob || settings.scheduleMode === 'instant') return null;
  const slots = getScheduledSlotsForDay(settings);
  if (!slots.length) return null;
  const local = getLocalDateParts(now, settings.timezone);
  const nowMinutes = local.hour * 60 + local.minute;
  for (const slot of slots) {
    const key = `${local.dateKey}T${slot}@${settings.timezone}`;
    const [h, m] = slot.split(':').map(Number);
    if ((h * 60 + m) >= nowMinutes && !executedSlotKeys.includes(key)) {
      return `Today at ${slot} (${settings.timezone})`;
    }
  }
  const tomorrow = new Date(now.getTime() + 86400000);
  const nextLocal = getLocalDateParts(tomorrow, settings.timezone);
  return `${nextLocal.dateKey} at ${slots[0]} (${settings.timezone})`;
}

async function loadState(): Promise<AutoJobBroadcastRunState> {
  if (!isMongoConfigured()) return memoryState;
  const db = await getMongoDb();
  const doc = await db.collection(STATE_COLLECTION).findOne({ key: 'primary' });
  if (!doc) return { ...memoryState };
  return {
    key: 'primary',
    sentJobIds: Array.isArray(doc.sentJobIds) ? doc.sentJobIds.map(String) : [],
    executedSlotKeys: Array.isArray(doc.executedSlotKeys) ? doc.executedSlotKeys.map(String) : [],
    lastRunAt: doc.lastRunAt ? String(doc.lastRunAt) : null,
    lastRunStatus: ['idle', 'sent', 'skipped', 'error'].includes(doc.lastRunStatus) ? doc.lastRunStatus : 'idle',
    lastRunSummary: String(doc.lastRunSummary || ''),
    lastRunMeta: doc.lastRunMeta || undefined
  };
}

async function saveState(next: AutoJobBroadcastRunState): Promise<void> {
  const trimmed: AutoJobBroadcastRunState = {
    ...next,
    key: 'primary',
    // Keep the durable sent-job ledger unbounded: truncating it can cause old jobs to be broadcast again.
    sentJobIds: Array.from(new Set(next.sentJobIds.map(String))),
    executedSlotKeys: next.executedSlotKeys.slice(-MAX_SLOT_KEYS)
  };
  memoryState = trimmed;
  if (!isMongoConfigured()) return;
  const db = await getMongoDb();
  await db.collection(STATE_COLLECTION).updateOne(
    { key: 'primary' },
    { $set: { ...trimmed, updatedAt: new Date().toISOString() } },
    { upsert: true }
  );
}

export async function recordInstantBroadcastSentJob(jobId: string, now = new Date()): Promise<void> {
  const cleanId = String(jobId || '').trim();
  if (!cleanId) return;
  try {
    if (isMongoConfigured()) {
      const db = await getMongoDb();
      // Atomic add prevents this instant path from overwriting scheduler state
      // with a stale read while a scheduled broadcast is completing.
      await db.collection(STATE_COLLECTION).updateOne(
        { key: 'primary' },
        {
          $addToSet: { sentJobIds: cleanId },
          $set: {
            lastRunAt: now.toISOString(),
            lastRunStatus: 'sent',
            lastRunSummary: `Instant broadcast dispatched for job ${cleanId}.`,
            updatedAt: now.toISOString()
          },
          $setOnInsert: { executedSlotKeys: [] }
        },
        { upsert: true }
      );
      return;
    }
    const state = await loadState();
    if (state.sentJobIds.includes(cleanId)) return;
    await saveState({
      ...state,
      sentJobIds: [...state.sentJobIds, cleanId],
      lastRunAt: now.toISOString(),
      lastRunStatus: 'sent',
      lastRunSummary: `Instant broadcast dispatched for job ${cleanId}.`
    });
  } catch (error: any) {
    console.warn('[AutoJobBroadcast] Could not record instant sent job id:', error?.message || error);
  }
}

export function getAutoBroadcastRecipientPhone(person: any, channel: 'sms' | 'whatsapp'): string {
  if (channel === 'whatsapp') return String(person?.whatsappNumber || person?.phone || person?.phoneNumber || '').trim();
  return String(person?.phone || person?.phoneNumber || '').trim();
}

export function isNewOrIncompleteProfile(user: any): boolean {
  if (!user) return false;
  const hasPhone = Boolean(String(user.phone || user.phoneNumber || '').trim());
  const hasSkills = Array.isArray(user.skills) && user.skills.length > 0;
  const hasCv = Boolean(user.cvUrl || user.resumeUrl || user.cvUploadedAt || user.profileCompleted === true);
  if (!hasPhone || !hasSkills || !hasCv) return true;
  const createdMs = Date.parse(String(user.createdAt || ''));
  return Number.isFinite(createdMs) && Date.now() - createdMs <= 14 * 86400000;
}

export async function isPersonEligibleForAutoBroadcast(
  person: any,
  audiences: AutoBroadcastAudienceKey[],
  source: 'user' | 'subscriber',
  channel: 'sms' | 'email' | 'whatsapp',
  nowMs = Date.now()
): Promise<boolean> {
  if (!person?.id) return false;
  if (source === 'user' && (person.role === 'Admin' || person.role === 'Super Admin')) return false;

  const selected = audiences.length > 0 ? audiences : ['active_alert_subscribers'];
  for (const seg of selected) {
    if (source === 'subscriber') {
      if (seg === 'active_alert_subscribers' && channel === 'sms' && hasActiveSmsAlertPackageConsent(person, nowMs)) return true;
      if (seg === 'subscribed_members' && matchesBroadcastTargetAudience(person, 'Subscribed Members', 'subscriber', nowMs)) return true;
      if (seg === 'all_users' && matchesBroadcastTargetAudience(person, 'All Users', 'subscriber', nowMs)) return true;
      if (seg === 'unpaid_expired' && matchesBroadcastTargetAudience(person, 'Unpaid / Expired Users', 'subscriber', nowMs)) return true;
      continue;
    }
    if (seg === 'active_alert_subscribers') {
      const featureId = channel === 'sms' ? 'sms_alerts' : channel === 'email' ? 'email_alerts' : 'whatsapp_alerts';
      if (await hasActiveSubscriptionFeature(String(person.id), featureId)) return true;
    } else if (seg === 'subscribed_members') {
      if (matchesBroadcastTargetAudience(person, 'Subscribed Members', 'user', nowMs)) return true;
    } else if (seg === 'all_users') {
      return true;
    } else if (seg === 'new_incomplete_profiles') {
      if (isNewOrIncompleteProfile(person)) return true;
    } else if (seg === 'job_seekers') {
      if (matchesBroadcastTargetAudience(person, 'Job Seekers Only', 'user', nowMs)) return true;
    } else if (seg === 'employers') {
      if (matchesBroadcastTargetAudience(person, 'Employers / Posters', 'user', nowMs)) return true;
    } else if (seg === 'unpaid_expired') {
      if (matchesBroadcastTargetAudience(person, 'Unpaid / Expired Users', 'user', nowMs)) return true;
    } else if (seg === 'govt_seekers') {
      if (matchesBroadcastTargetAudience(person, 'Government Job Seekers', 'user', nowMs)) return true;
    } else if (seg === 'overseas_gulf') {
      if (matchesBroadcastTargetAudience(person, 'Overseas / Gulf Candidates', 'user', nowMs)) return true;
    }
  }
  return false;
}

export function buildAutoBroadcastFingerprint(input: {
  dateKey: string;
  runKey: string;
  jobIds: string[];
  adIds: string[];
  customMessage: string;
  deliveryFormat: AutoBroadcastDeliveryFormat;
  channels: AutoBroadcastChannelName[];
  packets?: Array<{ kind: string; subject: string; rawBody: string }>;
}): string {
  return createHash('sha256').update(JSON.stringify({
    dateKey: input.dateKey,
    runKey: input.runKey,
    jobs: [...input.jobIds].sort(),
    ads: [...input.adIds].sort(),
    customMessage: input.customMessage,
    deliveryFormat: input.deliveryFormat,
    channels: [...input.channels].sort(),
    // Include rendered source content so edits to an existing job/ad are not
    // incorrectly suppressed by an id-only idempotency key.
    packets: (input.packets || []).map(packet => ({
      kind: packet.kind,
      subject: packet.subject,
      rawBody: packet.rawBody
    }))
  })).digest('hex').slice(0, 32);
}

export function shouldCommitAutoBroadcastRun(result: {
  eligible: number;
  queuedOrSent: number;
  failed: number;
}): boolean {
  return result.eligible > 0 && result.queuedOrSent > 0 && result.failed === 0;
}

export function getJobPublishedTimestamp(job: any): number {
  const candidates = [job?.approvedAt, job?.publishedAt, job?.liveAt, job?.updatedAt, job?.createdAt, job?.postedAt, job?.datePosted];
  for (const raw of candidates) {
    const ms = Date.parse(String(raw || ''));
    if (Number.isFinite(ms)) return ms;
  }
  return NaN;
}

function getFrontendBaseUrl(): string {
  let base = String(process.env.FRONTEND_URL || 'https://hybrid-job-portal.vercel.app');
  while (base.endsWith('/')) base = base.slice(0, -1);
  return base;
}

function phoneKey(value: unknown): string {
  let digits = String(value || '').replace(/[^0-9]/g, '');
  if (/^03[0-9]{9}$/.test(digits)) digits = '92' + digits.slice(1);
  else if (/^3[0-9]{9}$/.test(digits)) digits = '92' + digits;
  return digits;
}

export function buildAutoBroadcastMessages(options: {
  jobs: any[];
  ads: any[];
  customMessage: string;
  deliveryFormat: AutoBroadcastDeliveryFormat;
  websiteUrl?: string;
}): Array<{ kind: 'combined' | 'jobs' | 'promo'; subject: string; rawBody: string }> {
  const websiteUrl = options.websiteUrl || getFrontendBaseUrl();
  const jobLines: string[] = [];
  if (options.jobs.length > 0) {
    jobLines.push('JOB OPPORTUNITIES');
    options.jobs.forEach((job, index) => {
      const url = `${websiteUrl}/jobs/${encodeURIComponent(String(job.slug || job.id))}`;
      jobLines.push(`${index + 1}. ${String(job.title || 'New Job')}`);
      jobLines.push(`Company: ${String(job.company || 'Not specified')}`);
      jobLines.push(`Location: ${String(job.city || job.location || 'Pakistan')}`);
      if (job.deadline) jobLines.push(`Apply before: ${String(job.deadline)}`);
      jobLines.push(`View job details: ${url}`);
      jobLines.push('');
    });
  }

  const promoLines: string[] = [];
  if (options.ads.length > 0 || options.customMessage.trim()) {
    promoLines.push('ANNOUNCEMENTS & OFFERS');
    if (options.customMessage.trim()) {
      promoLines.push(options.customMessage.trim());
      promoLines.push('');
    }
    options.ads.forEach((ad, index) => {
      const targetUrl = String(ad.targetUrl || ad.link || websiteUrl).trim();
      promoLines.push(`${index + 1}. ${String(ad.title || ad.headline || ad.companyName || 'Featured Ad')}`);
      if (ad.description || ad.body || ad.copy) {
        promoLines.push(String(ad.description || ad.body || ad.copy).trim().slice(0, 180));
      }
      promoLines.push(`View details: ${targetUrl}`);
      promoLines.push('');
    });
  }

  if (options.deliveryFormat === 'separate') {
    const packets: Array<{ kind: 'combined' | 'jobs' | 'promo'; subject: string; rawBody: string }> = [];
    if (jobLines.length > 0) {
      packets.push({
        kind: 'jobs',
        subject: `${options.jobs.length} New Job Update${options.jobs.length === 1 ? '' : 's'} — Hybrid Job Portal`,
        rawBody: [`Hello {{candidate_name}},`, `${options.jobs.length} new job opportunit${options.jobs.length === 1 ? 'y is' : 'ies are'} now live:`, '', ...jobLines].join('\n').trim()
      });
    }
    if (promoLines.length > 0) {
      packets.push({
        kind: 'promo',
        subject: 'Featured Updates & Announcements — Hybrid Job Portal',
        rawBody: [`Hello {{candidate_name}},`, '', ...promoLines].join('\n').trim()
      });
    }
    return packets;
  }

  const combinedLines = [...jobLines, ...(promoLines.length ? promoLines : [])];
  if (!combinedLines.length) return [];
  return [{
    kind: 'combined',
    subject: options.jobs.length > 0
      ? `${options.jobs.length} New Job Update${options.jobs.length === 1 ? '' : 's'} & Announcements`
      : 'Featured Updates & Announcements',
    rawBody: [
      `Hello {{candidate_name}},`,
      options.jobs.length > 0 ? `${options.jobs.length} new job opportunit${options.jobs.length === 1 ? 'y is' : 'ies are'} now live:` : 'Here are the latest updates:',
      '',
      ...combinedLines
    ].join('\n').trim()
  }];
}

async function resolveSelectedAds(settings: AutoJobBroadcastSettings): Promise<any[]> {
  if (!settings.includePromoAds || settings.maxAdsPerMessage <= 0) return [];
  const activeAds = await AdRepository.getPublicActiveApprovedAsync().catch(() => []);
  if (settings.promoAdMode === 'selected') {
    const chosen = new Set(settings.selectedAdIds);
    return activeAds.filter((ad: any) => chosen.has(String(ad.id || ad._id || ''))).slice(0, settings.maxAdsPerMessage);
  }
  return activeAds.slice(0, settings.maxAdsPerMessage);
}

async function findPendingJobsForBroadcast(settings: AutoJobBroadcastSettings, sentJobIds: string[], now = new Date()): Promise<any[]> {
  const sentSet = new Set(sentJobIds);
  const localTodayKey = getLocalDateParts(now, settings.timezone).dateKey;
  const pending: any[] = [];
  const pageSize = 300;
  let page = 1;
  let totalPages = 1;

  // Walk beyond the first page when its jobs have already been sent. A fixed
  // first-page query permanently starved all later jobs once the first 300
  // records were tracked as sent.
  while (page <= totalPages && pending.length < settings.maxJobsPerMessage) {
    const result = await JobRepository.getAll({ page, limit: pageSize, status: 'Approved' });
    const jobs = Array.isArray(result?.jobs) ? result.jobs : [];
    totalPages = Math.max(1, Number(result?.totalPages) || Math.ceil((Number(result?.total) || jobs.length) / pageSize) || 1);
    for (const job of jobs) {
      const id = String(job?.id || '').trim();
      if (!id || sentSet.has(id) || job.status !== 'Approved') continue;
      const publishedMs = getJobPublishedTimestamp(job);
      if (settings.onlySameDayJobs) {
        if (!Number.isFinite(publishedMs)) continue;
        const jobDateKey = getLocalDateParts(new Date(publishedMs), settings.timezone).dateKey;
        if (jobDateKey !== localTodayKey) continue;
      }
      pending.push(job);
      if (pending.length >= settings.maxJobsPerMessage) break;
    }
    if (!jobs.length) break;
    page += 1;
  }

  return pending
    .sort((a: any, b: any) => getJobPublishedTimestamp(b) - getJobPublishedTimestamp(a))
    .slice(0, settings.maxJobsPerMessage);
}

export async function getAutoJobBroadcastRuntimeState(now = new Date()) {
  const pricing = await PricingRepository.get();
  const settings = normalizeAutoJobBroadcastSettings(pricing?.smsJobBroadcastSettings);
  const state = await loadState();
  const pendingJobs = await findPendingJobsForBroadcast(settings, state.sentJobIds, now);
  const activeAds = settings.includePromoAds ? await resolveSelectedAds(settings) : [];
  return {
    lastRunAt: state.lastRunAt,
    lastRunStatus: state.lastRunStatus,
    lastRunSummary: state.lastRunSummary,
    lastRunMeta: state.lastRunMeta || null,
    sentTrackedCount: state.sentJobIds.length,
    pendingTodayJobsCount: pendingJobs.length,
    pendingJobsPreview: pendingJobs.slice(0, 8).map((job: any) => ({
      id: String(job.id),
      title: String(job.title || 'New Job'),
      company: String(job.company || ''),
      city: String(job.city || job.location || '')
    })),
    activeAdsCount: activeAds.length,
    nextSlotLabel: computeNextSlotLabel(settings, now, state.executedSlotKeys)
  };
}

async function runAutoJobBroadcastDigestUnlocked(options: {
  now?: Date;
  force?: boolean;
  triggerSource?: 'scheduler' | 'manual_run';
} = {}): Promise<{
  skipped: boolean;
  reason?: string;
  jobsIncluded: number;
  adsIncluded: number;
  eligible: number;
  queuedOrSent: number;
  failed: number;
}> {
  const now = options.now || new Date();
  const triggerSource = options.triggerSource || 'scheduler';
  const [pricing, channelFlags, state] = await Promise.all([
    PricingRepository.get(),
    FeatureFlagsRepository.getFlags(),
    loadState()
  ]);
  const settings = normalizeAutoJobBroadcastSettings(pricing?.smsJobBroadcastSettings);

  if (!options.force && !settings.autoSendOnNewLiveJob) {
    return { skipped: true, reason: 'Auto-broadcast is disabled.', jobsIncluded: 0, adsIncluded: 0, eligible: 0, queuedOrSent: 0, failed: 0 };
  }
  if (!settings.channels.length) {
    return { skipped: true, reason: 'No delivery channels enabled.', jobsIncluded: 0, adsIncluded: 0, eligible: 0, queuedOrSent: 0, failed: 0 };
  }

  let slotKey: string | null = null;
  if (!options.force) {
    slotKey = findDueSlotKey(settings, now);
    if (!slotKey) {
      return { skipped: true, reason: 'Not within a scheduled time slot.', jobsIncluded: 0, adsIncluded: 0, eligible: 0, queuedOrSent: 0, failed: 0 };
    }
    if (state.executedSlotKeys.includes(slotKey)) {
      return { skipped: true, reason: 'This time slot has already run.', jobsIncluded: 0, adsIncluded: 0, eligible: 0, queuedOrSent: 0, failed: 0 };
    }
  }

  const pendingJobs = await findPendingJobsForBroadcast(settings, state.sentJobIds, now);
  const promoAds = await resolveSelectedAds(settings);
  const packets = buildAutoBroadcastMessages({
    jobs: pendingJobs,
    ads: promoAds,
    customMessage: settings.customMessage,
    deliveryFormat: settings.deliveryFormat
  });

  if (!pendingJobs.length && !promoAds.length && !settings.customMessage.trim()) {
    const summary = settings.onlySameDayJobs
      ? 'Skipped: no new unsent approved jobs found for today.'
      : 'Skipped: no new unsent approved jobs available.';
    await saveState({
      ...state,
      executedSlotKeys: slotKey ? [...state.executedSlotKeys, slotKey] : state.executedSlotKeys,
      lastRunAt: now.toISOString(),
      lastRunStatus: 'skipped',
      lastRunSummary: summary
    });
    return { skipped: true, reason: summary, jobsIncluded: 0, adsIncluded: 0, eligible: 0, queuedOrSent: 0, failed: 0 };
  }

  const channels = {
    sms: settings.channels.includes('SMS') && channelFlags.enableSmsAlerts === true,
    email: settings.channels.includes('Email') && channelFlags.enableEmailAlerts === true,
    whatsapp: settings.channels.includes('WhatsApp') && channelFlags.enableWhatsAppAlerts === true
  };
  if (!channels.sms && !channels.email && !channels.whatsapp) {
    const reason = 'None of the selected channels are globally enabled in feature flags.';
    await saveState({
      ...state,
      lastRunAt: now.toISOString(),
      lastRunStatus: 'skipped',
      lastRunSummary: reason
    });
    return { skipped: true, reason, jobsIncluded: pendingJobs.length, adsIncluded: promoAds.length, eligible: 0, queuedOrSent: 0, failed: 0 };
  }

  const [users, subscribers] = await Promise.all([
    UserRepository.getAllAsync().catch(() => []),
    channels.sms ? SubscriberRepository.getAllSubscribers().catch(() => []) : Promise.resolve([])
  ]);

  const dateKey = getLocalDateParts(now, settings.timezone).dateKey;
  // Keep the delivery identity stable across scheduler retries and manual retries
  // for the same daily payload. Including the slot/trigger here would create a new
  // idempotency key on every retry and could duplicate already accepted deliveries.
  const fingerprint = buildAutoBroadcastFingerprint({
    dateKey,
    // Slot identity is stable across retries but distinct between scheduled slots.
    runKey: slotKey || 'manual',
    jobIds: pendingJobs.map(j => String(j.id)),
    adIds: promoAds.map(a => String(a.id || '')),
    customMessage: settings.customMessage,
    deliveryFormat: settings.deliveryFormat,
    channels: settings.channels,
    packets
  });
  const websiteUrl = getFrontendBaseUrl();
  const providerOverrides = {
    sms: settings.providers.SMS && settings.providers.SMS !== 'system' ? settings.providers.SMS : undefined,
    email: settings.providers.Email && settings.providers.Email !== 'system' ? settings.providers.Email : undefined,
    whatsapp: settings.providers.WhatsApp && settings.providers.WhatsApp !== 'system' ? settings.providers.WhatsApp : undefined
  };

  let eligible = 0;
  let queuedOrSent = 0;
  let failed = 0;
  const processedSmsPhones = new Set<string>();
  const nowMs = now.getTime();

  for (const user of users || []) {
    if (!user?.id || user.role === 'Admin' || user.role === 'Super Admin') continue;
    const recipientName = String(user.name || 'Candidate');
    const userChannels: Array<'sms' | 'email' | 'whatsapp'> = [];
    if (channels.sms && hasSmsBroadcastConsent(user) && phoneKey(user.phone || user.phoneNumber) && await isPersonEligibleForAutoBroadcast(user, settings.audiences, 'user', 'sms', nowMs)) {
      userChannels.push('sms');
    }
    if (channels.email && hasEmailBroadcastConsent(user) && String(user.email || '').trim() && await isPersonEligibleForAutoBroadcast(user, settings.audiences, 'user', 'email', nowMs)) {
      userChannels.push('email');
    }
    if (channels.whatsapp && hasWhatsAppBroadcastConsent(user) && getAutoBroadcastRecipientPhone(user, 'whatsapp') && await isPersonEligibleForAutoBroadcast(user, settings.audiences, 'user', 'whatsapp', nowMs)) {
      userChannels.push('whatsapp');
    }
    if (!userChannels.length) continue;
    eligible += 1;
    for (const ch of userChannels) {
      const pKey = phoneKey(user.phone || user.phoneNumber);
      if (ch === 'sms' && pKey && processedSmsPhones.has(pKey)) continue;
      if (ch === 'sms' && pKey) processedSmsPhones.add(pKey);
      for (const packet of packets) {
        const rendered = renderBroadcastMessage(ch, packet.rawBody, recipientName, websiteUrl);
        try {
          const deliveryUser = ch === 'whatsapp'
            ? { ...user, phone: getAutoBroadcastRecipientPhone(user, 'whatsapp') }
            : user;
          const ok = await sendConfiguredPremiumAlert(
            deliveryUser,
            ch,
            packet.subject,
            rendered.text,
            `auto-job-digest:${fingerprint}:${packet.kind}:${String(user.id)}:${ch}`,
            providerOverrides[ch]
          );
          if (ok) queuedOrSent += 1;
          else failed += 1;
        } catch (error: any) {
          failed += 1;
          console.error('[AutoJobBroadcast] User delivery failed:', user.id, ch, error?.message || error);
        }
      }
    }
  }

  for (const subscriber of subscribers || []) {
    if (!subscriber?.id || !channels.sms) continue;
    const pKey = phoneKey(subscriber.phone);
    if (!pKey || processedSmsPhones.has(pKey)) continue;
    const isSubEligible = await isPersonEligibleForAutoBroadcast(subscriber, settings.audiences, 'subscriber', 'sms', nowMs);
    if (!isSubEligible || !hasSmsBroadcastConsent(subscriber)) continue;
    processedSmsPhones.add(pKey);
    eligible += 1;
    for (const packet of packets) {
      const rendered = renderBroadcastMessage('sms', packet.rawBody, String(subscriber.name || 'Subscriber'), websiteUrl);
      try {
        const res = await deliverChannelMessageWithDetails(
          subscriber,
          'sms',
          packet.subject,
          rendered.text,
          `auto-job-digest:${fingerprint}:${packet.kind}:${String(subscriber.id)}:sms`,
          { providerOverride: providerOverrides.sms }
        );
        if (res.ok || res.queued) queuedOrSent += 1;
        else failed += 1;
      } catch (error: any) {
        failed += 1;
        console.error('[AutoJobBroadcast] Subscriber delivery failed:', subscriber.id, error?.message || error);
      }
    }
  }

  const completeDelivery = shouldCommitAutoBroadcastRun({ eligible, queuedOrSent, failed });
  const summary = `Dispatched ${pendingJobs.length} job(s)${promoAds.length ? ` + ${promoAds.length} ad(s)` : ''} to ${eligible} eligible recipient(s): ${queuedOrSent} accepted/queued, ${failed} failed.`;
  // Never mark jobs or a schedule slot complete when nobody was eligible or any
  // delivery failed. This keeps failed/empty runs retryable instead of silently
  // losing the broadcast. Stable per-recipient event IDs above prevent successful
  // deliveries from being re-enqueued when a partial run is retried.
  await saveState({
    ...state,
    sentJobIds: completeDelivery
      ? Array.from(new Set([...state.sentJobIds, ...pendingJobs.map(j => String(j.id))]))
      : state.sentJobIds,
    executedSlotKeys: completeDelivery && slotKey
      ? [...state.executedSlotKeys, slotKey]
      : state.executedSlotKeys,
    lastRunAt: now.toISOString(),
    lastRunStatus: completeDelivery ? 'sent' : failed > 0 ? 'error' : 'skipped',
    lastRunSummary: summary,
    lastRunMeta: {
      triggerSource,
      jobsIncluded: pendingJobs.length,
      adsIncluded: promoAds.length,
      eligible,
      queuedOrSent,
      failed,
      dateKey
    }
  });

  return {
    skipped: false,
    jobsIncluded: pendingJobs.length,
    adsIncluded: promoAds.length,
    eligible,
    queuedOrSent,
    failed
  };
}


async function acquireAutoBroadcastRunLock(): Promise<null | (() => Promise<void>)> {
  if (!isMongoConfigured()) {
    if (localBroadcastRunBusy) return null;
    localBroadcastRunBusy = true;
    return async () => { localBroadcastRunBusy = false; };
  }

  const db = await getMongoDb();
  const locks = db.collection(LOCK_COLLECTION);
  const ownerToken = randomUUID();
  const now = new Date();
  const leaseUntil = new Date(now.getTime() + LOCK_LEASE_MS);
  try {
    const result: any = await locks.updateOne(
      {
        _id: LOCK_ID,
        $or: [
          { leaseUntil: { $lte: now } },
          { leaseUntil: { $exists: false } }
        ]
      } as any,
      { $set: { ownerToken, leaseUntil, heartbeatAt: now, updatedAt: now } },
      { upsert: true }
    );
    if (result.modifiedCount !== 1 && result.upsertedCount !== 1) return null;
  } catch (error: any) {
    // A competing upsert against the same _id means another instance owns the lease.
    if (error?.code === 11000) return null;
    throw error;
  }

  let released = false;
  const heartbeat = setInterval(() => {
    if (released) return;
    const beatAt = new Date();
    void locks.updateOne(
      { _id: LOCK_ID, ownerToken } as any,
      { $set: { heartbeatAt: beatAt, leaseUntil: new Date(beatAt.getTime() + LOCK_LEASE_MS), updatedAt: beatAt } }
    ).catch(error => console.error('[AutoJobBroadcast] Lease heartbeat failed:', error?.message || error));
  }, LOCK_HEARTBEAT_MS);
  (heartbeat as any).unref?.();

  return async () => {
    if (released) return;
    released = true;
    clearInterval(heartbeat);
    await locks.updateOne(
      { _id: LOCK_ID, ownerToken } as any,
      { $set: { leaseUntil: new Date(0), releasedAt: new Date(), updatedAt: new Date() }, $unset: { ownerToken: '' } }
    );
  };
}

export async function runAutoJobBroadcastDigest(options: {
  now?: Date;
  force?: boolean;
  triggerSource?: 'scheduler' | 'manual_run';
} = {}) {
  let release: null | (() => Promise<void>) = null;
  try {
    release = await acquireAutoBroadcastRunLock();
    if (!release) {
      return {
        skipped: true,
        reason: 'Another automatic job broadcast is already running. This run was safely skipped.',
        jobsIncluded: 0,
        adsIncluded: 0,
        eligible: 0,
        queuedOrSent: 0,
        failed: 0
      };
    }
    return await runAutoJobBroadcastDigestUnlocked(options);
  } catch (error: any) {
    console.error('[AutoJobBroadcast] Could not safely acquire or execute broadcast lock:', error?.message || error);
    return {
      skipped: true,
      reason: 'Broadcast did not start because its safety lock could not be confirmed.',
      jobsIncluded: 0,
      adsIncluded: 0,
      eligible: 0,
      queuedOrSent: 0,
      failed: 1
    };
  } finally {
    if (release) {
      try { await release(); }
      catch (error: any) { console.error('[AutoJobBroadcast] Could not release broadcast lease:', error?.message || error); }
    }
  }
}

export async function processScheduledNewJobBroadcast(now = new Date()): Promise<number> {
  if (scheduledTickBusy) return 0;
  scheduledTickBusy = true;
  try {
    const result = await runAutoJobBroadcastDigest({ now, force: false, triggerSource: 'scheduler' });
    return result.skipped ? 0 : 1;
  } catch (error: any) {
    console.error('[AutoJobBroadcast] Scheduled tick failed:', error?.message || error);
    return 0;
  } finally {
    scheduledTickBusy = false;
  }
}
