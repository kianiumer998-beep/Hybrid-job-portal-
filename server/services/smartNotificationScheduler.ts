import cron from 'node-cron';
import { getMongoDb, isMongoConfigured } from '../db/mongodb';
import { UserRepository, NotificationRepository, FeatureFlagsRepository } from '../db/repositories';
import { deliverChannelMessageWithDetails } from './communicationDeliveryService';
import { hasEmailBroadcastConsent, hasSmsBroadcastConsent, hasWhatsAppBroadcastConsent } from './smsConsentPolicy';
import { triggerUnifiedEvent } from './unifiedNotificationScheduler';

type ReminderKind = 'profile_incomplete' | 'cv_incomplete';
const COLLECTION = 'smart_notification_events';
const SETTINGS_COLLECTION = 'smart_notification_settings';
const SETTINGS_ID = 'profile_cv_reminders';
export interface SmartNotificationSettings { profileDelayHours: number; cvDelayHours: number; updatedAt?: string; }
const DEFAULT_SETTINGS: SmartNotificationSettings = { profileDelayHours: 24, cvDelayHours: 48 };

export async function getSmartNotificationSettings(): Promise<SmartNotificationSettings> {
  if (!isMongoConfigured()) return { ...DEFAULT_SETTINGS };
  const saved = await (await getMongoDb()).collection(SETTINGS_COLLECTION).findOne({ _id: SETTINGS_ID } as any);
  return {
    profileDelayHours: Math.max(1, Math.min(720, Number(saved?.profileDelayHours) || Number(process.env.PROFILE_REMINDER_DELAY_HOURS) || 24)),
    cvDelayHours: Math.max(1, Math.min(720, Number(saved?.cvDelayHours) || Number(process.env.CV_REMINDER_DELAY_HOURS) || 48)),
    ...(saved?.updatedAt ? { updatedAt: String(saved.updatedAt) } : {})
  };
}

export async function saveSmartNotificationSettings(input: Partial<SmartNotificationSettings>): Promise<SmartNotificationSettings> {
  if (!isMongoConfigured()) throw new Error('MongoDB is not configured.');
  const profileInput = Number(input.profileDelayHours);
  const cvInput = Number(input.cvDelayHours);
  const profileDelayHours = Math.max(1, Math.min(720, Math.floor(Number.isFinite(profileInput) ? profileInput : 24)));
  const cvDelayHours = Math.max(1, Math.min(720, Math.floor(Number.isFinite(cvInput) ? cvInput : 48)));
  const updatedAt = new Date().toISOString();
  await (await getMongoDb()).collection(SETTINGS_COLLECTION).updateOne({ _id: SETTINGS_ID } as any, { $set: { profileDelayHours, cvDelayHours, updatedAt } }, { upsert: true });
  return { profileDelayHours, cvDelayHours, updatedAt };
}
const TZ = 'Asia/Karachi';
let task: ReturnType<typeof cron.schedule> | null = null;
let running = false;

function dateMs(value: unknown): number {
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function isCandidate(user: any): boolean {
  const role = String(user?.role || '').toLowerCase();
  return Boolean(user?.id) && !['admin', 'super admin', 'job moderator', 'scraper manager', 'payment manager', 'finance manager', 'seo manager', 'advertisement manager'].includes(role);
}

function hasContent(value: any): boolean {
  if (Array.isArray(value)) return value.some((item) => hasContent(item));
  if (value && typeof value === 'object') return Object.values(value).some((item) => hasContent(item));
  return Boolean(String(value ?? '').trim());
}

function profileComplete(user: any): boolean {
  if (user?.profileCompleted === true || String(user?.profileCompletionStatus || '').toLowerCase() === 'complete') return true;
  const hasName = hasContent(user?.name);
  const hasPhone = hasContent(user?.phone || user?.phoneNumber);
  const hasLocation = hasContent(user?.city || user?.location || user?.province);
  const hasProfession = hasContent(user?.profession || user?.jobTitle || user?.desiredJobTitle || user?.headline || user?.title);
  return hasName && hasPhone && hasLocation && hasProfession;
}

function cvComplete(user: any): boolean {
  if (user?.cvCompleted === true || user?.resumeCompleted === true || String(user?.cvCompletionStatus || '').toLowerCase() === 'complete') return true;
  const documents = Array.isArray(user?.cvDocuments) ? user.cvDocuments : [];
  const cv = user?.cvData || user?.resumeData || user?.cv || user?.resume || documents.find((item: any) => item?.data)?.data;
  const education = cv?.education || user?.education;
  const experience = cv?.experience || user?.experience;
  const rawSkills = cv?.skills || user?.skills;
  const skills = rawSkills && typeof rawSkills === 'object' && !Array.isArray(rawSkills)
    ? Object.values(rawSkills).flat()
    : rawSkills;
  const hasEducation = hasContent(education);
  const hasExperience = hasContent(experience);
  const hasSkills = hasContent(skills);
  const personalInfo = cv?.personalInfo || {};
  const hasCvIdentity = hasContent(personalInfo.fullName || user?.name) &&
    hasContent(personalInfo.email || user?.email);
  return hasEducation && hasExperience && hasSkills && (hasCvIdentity || hasContent(user?.cvUrl) || hasContent(user?.resumeUrl));
}

async function ensureIndexes() {
  const collection = (await getMongoDb()).collection(COLLECTION);
  await collection.createIndex({ eventId: 1 }, { unique: true, name: 'uniq_smart_notification_event' });
  await collection.createIndex({ state: 1, nextAttemptAt: 1, leaseUntil: 1 }, { name: 'idx_smart_notification_due' });
  return collection;
}

async function enqueueReminder(user: any, kind: ReminderKind, dueAt: number) {
  const createdAt = String(user.createdAt || user.registeredAt || '');
  const eventId = 'smart-reminder:' + kind + ':' + String(user.id) + ':' + (createdAt || 'legacy');
  const collection = await ensureIndexes();
  const now = new Date().toISOString();
  await collection.updateOne(
    { eventId },
    { $setOnInsert: {
      eventId, userId: String(user.id), kind, state: 'pending',
      dueAt: new Date(dueAt).toISOString(), nextAttemptAt: new Date(dueAt).toISOString(),
      attempts: 0, channelResults: {}, createdAt: now, updatedAt: now
    } },
    { upsert: true }
  );
}

async function dispatchReminder(event: any) {
  const user = await UserRepository.getByIdAsync(String(event.userId));
  if (!user || !isCandidate(user)) {
    await (await ensureIndexes()).updateOne({ eventId: event.eventId }, { $set: { state: 'completed', note: 'Recipient account is unavailable.', updatedAt: new Date().toISOString() } });
    return;
  }
  if ((event.kind === 'profile_incomplete' && profileComplete(user)) || (event.kind === 'cv_incomplete' && cvComplete(user))) {
    await (await ensureIndexes()).updateOne({ eventId: event.eventId }, { $set: { state: 'completed', note: 'No reminder needed; the user completed the required information.', updatedAt: new Date().toISOString() } });
    return;
  }

  try {
    await triggerUnifiedEvent(event.kind === 'cv_incomplete' ? 'cv.reminder.due' : 'profile.reminder.due', {
      userId: String(user.id)
    });
  } catch (eventError: any) {
    console.warn('[Unified Notification Scheduler] Profile/CV reminder event failed:', eventError?.message || eventError);
  }

  const isCv = event.kind === 'cv_incomplete';
  const title = isCv ? 'Complete Your CV' : 'Complete Your Profile';
  const message = isCv
    ? 'Your CV is not complete yet. Add your education, experience and skills to improve your job application profile.'
    : 'Your profile is still incomplete. Add your contact details, location and professional information to improve job matches.';
  const eventId = String(event.eventId);
  try {
    await NotificationRepository.createAsync({
      userId: String(user.id), title, message, type: 'info', channel: 'in-app',
      eventId, idempotencyKey: eventId,
      metadata: { reminderKind: event.kind, source: 'smart-notification-scheduler' }
    });
  } catch (error: any) {
    // A previous attempt may have persisted the in-app event before a provider failure.
    if (error?.code !== 11000 && !/duplicate key/i.test(String(error?.message || ''))) throw error;
  }

  const flags = await FeatureFlagsRepository.getFlags();
  const channels: Array<'email' | 'whatsapp' | 'sms'> = [];
  if (flags.enableEmailAlerts === true && user.emailAlertsEnabled === true && hasEmailBroadcastConsent(user) && user.email) channels.push('email');
  if (flags.enableWhatsAppAlerts === true && user.whatsappAlertsEnabled === true && hasWhatsAppBroadcastConsent(user) && (user.whatsappNumber || user.phone)) channels.push('whatsapp');
  if (flags.enableSmsAlerts === true && user.smsAlertsEnabled === true && hasSmsBroadcastConsent(user) && (user.phone || user.phoneNumber)) channels.push('sms');

  const results: Record<string, any> = { ...(event.channelResults || {}) };
  let failed = false;
  for (const channel of channels) {
    if (results[channel]?.accepted === true) continue;
    try {
      const result = await deliverChannelMessageWithDetails(user, channel, title, message, eventId + ':' + channel, { sensitiveMessage: false });
      const accepted = result.ok === true || result.queued === true;
      results[channel] = { accepted, provider: result.provider || '', error: result.error || '', attemptedAt: new Date().toISOString() };
      if (!accepted) failed = true;
    } catch (error: any) {
      results[channel] = { accepted: false, error: String(error?.message || error).slice(0, 300), attemptedAt: new Date().toISOString() };
      failed = true;
    }
  }
  const nextAttemptAt = new Date(Date.now() + Math.min(6 * 60 * 60 * 1000, 5 * Math.pow(2, Math.min(6, Number(event.attempts || 0))) * 60 * 1000)).toISOString();
  await (await ensureIndexes()).updateOne(
    { eventId },
    { $set: {
      channelResults: results,
      state: failed ? 'pending' : 'completed',
      attempts: Number(event.attempts || 0) + 1,
      nextAttemptAt: failed ? nextAttemptAt : null,
      note: failed ? 'One or more channels need retry.' : 'In-app reminder saved; all selected channel deliveries accepted.',
      updatedAt: new Date().toISOString()
    }, $unset: { leaseUntil: '' } }
  );
  if (!failed) {
    try { await triggerUnifiedEvent(isCv ? 'account.cv.incomplete' : 'account.profile.incomplete', { userId: String(user.id), eventId: String(event.eventId) }); }
    catch (error: any) { console.warn('[Unified Notification Scheduler] Profile/CV event trigger failed:', error?.message || error); }
  }
}

export async function processSmartNotificationEvents(now = new Date()): Promise<number> {
  if (running || !isMongoConfigured()) return 0;
  running = true;
  let processed = 0;
  try {
    const collection = await ensureIndexes();
    const settings = await getSmartNotificationSettings();
    const users = await UserRepository.getAllAsync();
    for (const user of users || []) {
      if (!isCandidate(user)) continue;
      const registeredAt = dateMs(user.createdAt || user.registeredAt);
      if (!registeredAt) continue;
      const profileDelay = settings.profileDelayHours * 60 * 60 * 1000;
      const cvDelay = settings.cvDelayHours * 60 * 60 * 1000;
      if (!profileComplete(user)) await enqueueReminder(user, 'profile_incomplete', registeredAt + profileDelay);
      if (!cvComplete(user)) await enqueueReminder(user, 'cv_incomplete', registeredAt + cvDelay);
    }

    for (let i = 0; i < 100; i++) {
      const nowIso = now.toISOString();
      const raw = await collection.findOneAndUpdate(
        { $and: [
          { $or: [{ state: 'pending' }, { state: 'processing', leaseUntil: { $lte: nowIso } }] },
          { nextAttemptAt: { $lte: nowIso } }
        ] },
        { $set: { state: 'processing', leaseUntil: new Date(now.getTime() + 4 * 60 * 1000).toISOString(), updatedAt: nowIso } },
        { sort: { nextAttemptAt: 1 }, returnDocument: 'after' }
      );
      const event = raw && typeof raw === 'object' && 'value' in (raw as any) ? (raw as any).value : raw;
      if (!event) break;
      try { await dispatchReminder(event); }
      catch (error: any) {
        await collection.updateOne(
          { eventId: event.eventId },
          { $set: { state: 'pending', nextAttemptAt: new Date(now.getTime() + 5 * 60 * 1000).toISOString(), note: String(error?.message || 'Reminder dispatch failed.').slice(0, 400), updatedAt: new Date().toISOString() }, $unset: { leaseUntil: '' } }
        );
        console.error('[Smart Notification Scheduler] Event retry queued:', event.eventId, error?.message || error);
      }
      processed++;
    }
  } catch (error: any) {
    console.error('[Smart Notification Scheduler] Tick failed:', error?.message || error);
  } finally {
    running = false;
  }
  return processed;
}

export function initSmartNotificationScheduler(): void {
  if (task) return;
  task = cron.schedule('*/15 * * * *', () => { void processSmartNotificationEvents(); }, { timezone: TZ });
  void processSmartNotificationEvents();
  console.log('[Smart Notification Scheduler] Profile/CV reminder worker initialized (15-minute cadence, Asia/Karachi).');
}
