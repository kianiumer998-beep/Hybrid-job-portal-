import { createHash } from 'crypto';
import { Database } from '../db/database';
import { NotificationRepository, UserRepository } from '../db/repositories';
import { hasActiveSubscriptionFeature } from './subscriptionEntitlements';
import { hasActiveSmsAlertPackageConsent, hasEmailBroadcastConsent, hasSmsBroadcastConsent, hasWhatsAppBroadcastConsent } from './smsConsentPolicy';
import { deliverChannelMessageWithDetails, sendConfiguredPremiumAlert } from './communicationDeliveryService';
import { SubscriberRepository } from '../db/repositories/SubscriberRepository';
import { FeatureFlagsRepository, JobRepository, PricingRepository } from '../db/repositories';
import { isEarlyAccessJobLocked } from './earlyAccessPolicy';
import { triggerUnifiedEvent } from './unifiedNotificationScheduler';
import {
  buildAutoBroadcastMessages,
  isPersonEligibleForAutoBroadcast,
  normalizeAutoJobBroadcastSettings,
  recordInstantBroadcastSentJob
} from './autoJobBroadcastService';
import { renderBroadcastMessage } from './broadcastMessageFormatter';


function normalizeAlertValues(value: unknown): string[] {
  const values = Array.isArray(value) ? value : value == null ? [] : [value];
  return values
    .flatMap((item) => String(item || '').split(','))
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0 && item !== 'all' && item !== 'any');
}

function includesAny(haystack: string, values: string[]): boolean {
  return !values.length || values.some((value) => haystack.includes(value));
}

export function matchesAlert(alert: any, job: any): boolean {
  // Keep legacy keyword/city/jobType alerts working while supporting richer,
  // additive preferences saved by newer alert forms.
  const keyword = String(alert?.keyword || '').trim().toLowerCase();
  const city = normalizeAlertValues(alert?.city);
  const jobType = normalizeAlertValues(alert?.jobType);

  const searchable = [
    job?.title, job?.company, job?.department, job?.description,
    job?.jobCategory, job?.category, job?.qualificationSummary,
    ...(Array.isArray(job?.tags) ? job.tags : []),
    ...(Array.isArray(job?.requirements) ? job.requirements : [])
  ].map((value) => String(value || '').toLowerCase()).join(' ');

  if (keyword && !searchable.includes(keyword)) return false;
  if (!includesAny(String(job?.city || job?.location || '').toLowerCase(), city)) return false;
  if (!includesAny(String(job?.jobType || '').toLowerCase(), jobType)) return false;

  const province = normalizeAlertValues(alert?.province ?? alert?.provinces);
  const country = normalizeAlertValues(alert?.country ?? alert?.countries);
  const category = normalizeAlertValues(alert?.category ?? alert?.categories ?? alert?.department);
  const profession = normalizeAlertValues(alert?.profession ?? alert?.professions);
  const skills = normalizeAlertValues(alert?.skills ?? alert?.skill);
  const experience = normalizeAlertValues(alert?.experienceLevel ?? alert?.experience ?? alert?.experienceLevels);
  const education = normalizeAlertValues(alert?.education ?? alert?.qualification ?? alert?.degree);

  const jobProvince = String(job?.province || '').toLowerCase();
  const jobCountry = String(job?.country || job?.region || '').toLowerCase();
  const jobCategory = [job?.jobCategory, job?.category, job?.department].map((value) => String(value || '').toLowerCase()).join(' ');
  const jobProfession = [job?.title, job?.department, job?.jobCategory, job?.category].map((value) => String(value || '').toLowerCase()).join(' ');
  const jobSkills = [job?.title, job?.description, ...(Array.isArray(job?.tags) ? job.tags : []), ...(Array.isArray(job?.requirements) ? job.requirements : [])].map((value) => String(value || '').toLowerCase()).join(' ');
  const jobExperience = String(job?.experienceLevel || job?.experience || '').toLowerCase();
  const jobEducation = [job?.qualificationSummary, job?.education, job?.requirements, job?.description].flat().map((value) => String(value || '').toLowerCase()).join(' ');

  if (!includesAny(jobProvince, province)) return false;
  if (!includesAny(jobCountry, country)) return false;
  if (!includesAny(jobCategory, category)) return false;
  if (!includesAny(jobProfession, profession)) return false;
  if (!includesAny(jobSkills, skills)) return false;
  if (!includesAny(jobExperience, experience)) return false;
  if (!includesAny(jobEducation, education)) return false;

  return Boolean(keyword || city.length || jobType.length || province.length || country.length || category.length || profession.length || skills.length || experience.length || education.length);
}

export async function dispatchPremiumInstantJobAlerts(job: any): Promise<{ matchedUsers: number; deliveredChannels: number }> {
  if (!job?.id || job?.status !== 'Approved') return { matchedUsers: 0, deliveredChannels: 0 };
  let matchedUsers = 0;
  let deliveredChannels = 0;
  const [users, channelFlags, pricing] = await Promise.all([UserRepository.getAllAsync(), FeatureFlagsRepository.getFlags(), PricingRepository.get()]);
  let frontendBaseUrl = String(process.env.FRONTEND_URL || 'https://hybrid-job-portal.vercel.app');
  while (frontendBaseUrl.endsWith('/')) frontendBaseUrl = frontendBaseUrl.slice(0, -1);
  const jobUrl = frontendBaseUrl + '/jobs/' + encodeURIComponent(String(job.slug || job.id));
  const priorityLabel = job?.vipBundle === true || job?.priorityTier === 'vip_bundle' ? 'VIP JOB' : job?.urgent === true || job?.priorityTier === 'urgent' ? 'URGENT JOB' : job?.featured === true || String(job?.priorityTier || '').includes('featured') ? 'FEATURED JOB' : '';
  const message = [
    priorityLabel ? priorityLabel + ' — a priority job matching your saved alert is now available.' : 'A new job matching your saved alert is now available.',
    'Job: ' + String(job.title || 'New Job'),
    'Company: ' + String(job.company || 'Not specified'),
    'City: ' + String(job.city || job.location || 'Not specified'),
    'Apply / details: ' + jobUrl
  ].join('\n');

  for (const user of users || []) {
    if (!user?.id || user.role === 'Admin' || user.role === 'Super Admin') continue;
    const alerts = Database.getJobAlerts(String(user.id)) || [];
    const matches = alerts.filter((alert: any) => String(alert?.frequency || 'daily').toLowerCase() === 'instant' && matchesAlert(alert, job));
    if (!matches.length) continue;
    matchedUsers += 1;
    try {
      try { await triggerUnifiedEvent('job.alert.instant', { userId: String(user.id), jobId: String(job.id), jobTitle: String(job.title || ''), jobCompany: String(job.company || ''), jobLocation: String(job.city || job.location || ''), featureId: String(job.priorityTier || ''), eventId: 'instant:' + String(job.id) + ':' + String(user.id) }); }
      catch (eventError: any) { console.warn('[Unified Notification Scheduler] Instant job alert event failed:', eventError?.message || eventError); }
      await NotificationRepository.createAsync({
        userId: String(user.id),
        title: priorityLabel ? priorityLabel + ': New Job Matches Your Alert' : 'New Job Matches Your Alert',
        message,
        type: 'info',
        channel: 'in-app',
        eventId: 'premium-instant-job-alert:' + String(job.id) + ':' + String(user.id),
        metadata: { jobId: String(job.id), jobTitle: String(job.title || ''), jobUrl, priorityLabel: priorityLabel || null, priorityTier: String(job.priorityTier || '') }
      });
      if (channelFlags.enableEmailAlerts === true && user.emailAlertsEnabled === true && await hasActiveSubscriptionFeature(String(user.id), 'email_alerts')) {
        if (await sendConfiguredPremiumAlert(user, 'email', 'New job matching your alert: ' + String(job.title || ''), message, 'premium-instant-job-alert:' + String(job.id) + ':' + String(user.id) + ':email')) deliveredChannels += 1;
      }
      if (channelFlags.enableWhatsAppAlerts === true && user.whatsappAlertsEnabled === true && await hasActiveSubscriptionFeature(String(user.id), 'whatsapp_alerts')) {
        if (await sendConfiguredPremiumAlert(user, 'whatsapp', 'New job alert', message, 'premium-instant-job-alert:' + String(job.id) + ':' + String(user.id) + ':whatsapp')) deliveredChannels += 1;
      }
      if (channelFlags.enableSmsAlerts === true && user.smsAlertsEnabled === true && await hasActiveSubscriptionFeature(String(user.id), 'sms_alerts')) {
        // When general SMS Alert package broadcasting is ON, the all-live-jobs sender
        // handles this account too; avoid a second personalized SMS for the same job.
        const autoBroadcastSettings = normalizeAutoJobBroadcastSettings(pricing?.smsJobBroadcastSettings);
        const autoSmsEnabled = autoBroadcastSettings.autoSendOnNewLiveJob && autoBroadcastSettings.scheduleMode === 'instant' && autoBroadcastSettings.channels.includes('SMS');
        if (!autoSmsEnabled) {
          if (await sendConfiguredPremiumAlert(user, 'sms', 'New job alert', message, 'premium-instant-job-alert:' + String(job.id) + ':' + String(user.id) + ':sms')) deliveredChannels += 1;
        }
      }
    } catch (error: any) {
      console.error('[Premium Job Alerts] Delivery failed for user:', user.id, error?.message || error);
    }
  }

  return { matchedUsers, deliveredChannels };
}

/**
 * General SMS Alert package broadcast: sends every newly-live job to every
 * active SMS Alert package holder, without applying saved job-category preferences.
 * This is separately admin-controlled and OFF by default.
 */
export async function dispatchAllSmsPackageJobAlert(job: any): Promise<{ eligible: number; queuedOrSent: number; failed: number; skipped: boolean }> {
  if (!job?.id || job?.status !== 'Approved') return { eligible: 0, queuedOrSent: 0, failed: 0, skipped: true };
  const [pricing, channelFlags] = await Promise.all([PricingRepository.get(), FeatureFlagsRepository.getFlags()]);
  const settings = normalizeAutoJobBroadcastSettings(pricing?.smsJobBroadcastSettings);
  if (settings.autoSendOnNewLiveJob !== true) return { eligible: 0, queuedOrSent: 0, failed: 0, skipped: true };
  // Scheduled modes (daily_slots / interval) are dispatched by the cron scheduler worker instead of immediately.
  if (settings.scheduleMode !== 'instant') return { eligible: 0, queuedOrSent: 0, failed: 0, skipped: true };
  const channels = {
    sms: settings.channels.includes('SMS'),
    email: settings.channels.includes('Email'),
    whatsapp: settings.channels.includes('WhatsApp')
  };
  const providers = {
    sms: settings.providers.SMS && settings.providers.SMS !== 'system' ? settings.providers.SMS : undefined,
    email: settings.providers.Email && settings.providers.Email !== 'system' ? settings.providers.Email : undefined,
    whatsapp: settings.providers.WhatsApp && settings.providers.WhatsApp !== 'system' ? settings.providers.WhatsApp : undefined
  };
  const [users, subscribers] = await Promise.all([
    UserRepository.getAllAsync().catch((error: any) => { console.error('[All Job Alerts] Could not load portal accounts:', error?.message || error); return []; }),
    channels.sms && channelFlags.enableSmsAlerts === true ? SubscriberRepository.getAllSubscribers().catch((error: any) => { console.error('[All Job Alerts] Could not load SMS package subscribers:', error?.message || error); return []; }) : Promise.resolve([])
  ]);
  let frontendBaseUrl = String(process.env.FRONTEND_URL || 'https://hybrid-job-portal.vercel.app');
  while (frontendBaseUrl.endsWith('/')) frontendBaseUrl = frontendBaseUrl.slice(0, -1);
  const packets = buildAutoBroadcastMessages({
    jobs: [job],
    ads: [],
    customMessage: settings.customMessage,
    deliveryFormat: settings.deliveryFormat,
    websiteUrl: frontendBaseUrl
  });
  let eligible = 0, queuedOrSent = 0, failed = 0;
  const processedPhoneKeys = new Set<string>();
  const phoneKey = (value: unknown) => {
    let digits = String(value || '').replace(/[^0-9]/g, '');
    if (/^03[0-9]{9}$/.test(digits)) digits = '92' + digits.slice(1);
    else if (/^3[0-9]{9}$/.test(digits)) digits = '92' + digits;
    return digits;
  };
  const nowMs = Date.now();
  for (const user of users || []) {
    if (!user?.id || user.role === 'Admin' || user.role === 'Super Admin') continue;
    const eligibleChannels: Array<'sms' | 'email' | 'whatsapp'> = [];
    if (channels.sms && channelFlags.enableSmsAlerts === true && hasSmsBroadcastConsent(user) && phoneKey(user.phone || user.phoneNumber) && await isPersonEligibleForAutoBroadcast(user, settings.audiences, 'user', 'sms', nowMs)) eligibleChannels.push('sms');
    if (channels.email && channelFlags.enableEmailAlerts === true && hasEmailBroadcastConsent(user) && String(user.email || '').trim() && await isPersonEligibleForAutoBroadcast(user, settings.audiences, 'user', 'email', nowMs)) eligibleChannels.push('email');
    if (channels.whatsapp && channelFlags.enableWhatsAppAlerts === true && hasWhatsAppBroadcastConsent(user) && String(user.whatsappNumber || user.phone || '').trim() && await isPersonEligibleForAutoBroadcast(user, settings.audiences, 'user', 'whatsapp', nowMs)) eligibleChannels.push('whatsapp');
    if (!eligibleChannels.length) continue;
    eligible += 1;
    const recipientName = String(user.name || 'Candidate');
    for (const channel of eligibleChannels) {
      const key = phoneKey(user.phone || user.phoneNumber);
      if (channel === 'sms' && key && processedPhoneKeys.has(key)) continue;
      if (channel === 'sms' && key) processedPhoneKeys.add(key);
      for (const packet of packets) {
        const rendered = renderBroadcastMessage(channel, packet.rawBody, recipientName, frontendBaseUrl);
        try {
          const result = await sendConfiguredPremiumAlert(user, channel, packet.subject, rendered.text, 'all-job-package-job-alert:' + String(job.id) + ':' + packet.kind + ':' + String(user.id) + ':' + channel, providers[channel]);
          if (result) queuedOrSent++; else failed++;
        } catch (error: any) { failed++; console.error('[All Job Alerts] User delivery failed:', user.id, channel, error?.message || error); }
      }
    }
  }
  for (const subscriber of subscribers || []) {
    if (!subscriber?.id || !channels.sms || channelFlags.enableSmsAlerts !== true) continue;
    const key = phoneKey(subscriber.phone);
    if (!key || processedPhoneKeys.has(key)) continue;
    if (!(await isPersonEligibleForAutoBroadcast(subscriber, settings.audiences, 'subscriber', 'sms', nowMs))) continue;
    if (!hasSmsBroadcastConsent(subscriber)) continue;
    processedPhoneKeys.add(key); eligible++;
    for (const packet of packets) {
      const rendered = renderBroadcastMessage('sms', packet.rawBody, String(subscriber.name || 'Subscriber'), frontendBaseUrl);
      try {
        const result = await deliverChannelMessageWithDetails(subscriber, 'sms', packet.subject, rendered.text, 'all-job-package-job-alert:' + String(job.id) + ':' + packet.kind + ':' + String(subscriber.id) + ':sms', { providerOverride: providers.sms });
        if (result.ok || result.queued) queuedOrSent++; else failed++;
      } catch (error: any) { failed++; console.error('[All Job Alerts] Subscriber delivery failed:', subscriber.id, error?.message || error); }
    }
  }
  await recordInstantBroadcastSentJob(String(job.id));
  return { eligible, queuedOrSent, failed, skipped: false };
}

export async function dispatchPremiumJobAlertDigests(now = new Date()): Promise<number> {
  let digestCount = 0;
  const nowMs = now.getTime();
  const [users, jobsResult, pricing, channelFlags] = await Promise.all([
    UserRepository.getAllAsync(),
    JobRepository.getAll({ page: 1, limit: 1000, status: 'Approved' }),
    PricingRepository.get(),
    FeatureFlagsRepository.getFlags()
  ]);
  const jobs = jobsResult?.jobs || [];
  for (const user of users || []) {
    if (!user?.id) continue;
    const alerts = Database.getJobAlerts(String(user.id)) || [];
    for (const frequency of ['daily', 'weekly'] as const) {
      const dueAlerts = alerts.filter((alert: any) => String(alert?.frequency || 'daily').toLowerCase() === frequency);
      if (!dueAlerts.length) continue;
      const lastSentField = frequency === 'daily' ? 'lastDailyJobAlertDigestAt' : 'lastWeeklyJobAlertDigestAt';
      const lastSent = Date.parse(String(user[lastSentField] || ''));
      const intervalMs = frequency === 'daily' ? 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000;
      if (Number.isFinite(lastSent) && nowMs - lastSent < intervalMs) continue;
      const cutoff = Number.isFinite(lastSent) ? lastSent : nowMs - intervalMs;
      const hasEarlyAccess = await hasActiveSubscriptionFeature(String(user.id), 'early_access');
      const matchedJobs = jobs.filter((job: any) => {
        const postedAt = Date.parse(String(job.createdAt || job.postedAt || job.datePosted || ''));
        if (!Number.isFinite(postedAt) || postedAt < cutoff) return false;
        if (!hasEarlyAccess && isEarlyAccessJobLocked(job, pricing?.earlyAccess, nowMs)) return false;
        return dueAlerts.some((alert: any) => matchesAlert(alert, job));
      }).slice(0, 20);
      // Advance the digest cursor only after there is nothing to send or every
      // eligible channel accepted the delivery. A transient provider failure must
      // leave the same window eligible for retry on the next scheduler tick.
      if (!matchedJobs.length) {
        await UserRepository.updateAsync(String(user.id), { [lastSentField]: now.toISOString() });
        continue;
      }

      // Stable digest identity across retries and scheduler restarts. It changes only when
      // the matching job set changes, so a failed delivery cannot create a new daily duplicate.
      const digestFingerprint = createHash('sha256').update(matchedJobs.map((job: any) => String(job.id)).sort().join('|')).digest('hex').slice(0, 24);
      const dateKey = digestFingerprint;
      const jobLines = matchedJobs.slice(0, 10).map((job: any, index: number) =>
        (index + 1) + '. ' + String(job.title || 'Job') + ' — ' + String(job.company || 'Company') + ' (' + String(job.city || job.location || 'Pakistan') + ')'
      );
      const message = frequency === 'daily'
        ? 'Your daily job-alert digest contains ' + matchedJobs.length + ' new matching job(s):\n' + jobLines.join('\n')
        : 'Your weekly job-alert roundup contains ' + matchedJobs.length + ' new matching job(s):\n' + jobLines.join('\n');
      const eventId = 'job-alert-digest:' + String(user.id) + ':' + frequency + ':' + dateKey;
      try {
        try { await triggerUnifiedEvent(frequency === 'daily' ? 'job.digest.daily' : 'job.digest.weekly', { userId: String(user.id), featureId: frequency + '_digest', eventId }); }
        catch (eventError: any) { console.warn('[Unified Notification Scheduler] Job digest event failed:', eventError?.message || eventError); }
        await NotificationRepository.createAsync({
          userId: String(user.id),
          title: frequency === 'daily' ? 'Your Daily Job Alert Digest' : 'Your Weekly Job Round-up',
          message,
          type: 'info',
          channel: 'in-app',
          eventId,
          idempotencyKey: eventId,
          metadata: { frequency, matchedJobCount: matchedJobs.length, jobIds: matchedJobs.map((job: any) => String(job.id)) }
        });
      } catch (error: any) {
        // A prior attempt may already have persisted the in-app digest before an
        // external provider failed. Treat only the same event's duplicate as success.
        if (error?.code !== 11000 && !/duplicate key/i.test(String(error?.message || ''))) throw error;
      }
      let allEligibleDeliveriesAccepted = true;
      const attemptChannel = async (enabled: boolean, consented: boolean, featureId: 'email_alerts' | 'whatsapp_alerts' | 'sms_alerts', channel: 'email' | 'whatsapp' | 'sms', subject: string) => {
        if (!enabled || !consented) return;
        if (!(await hasActiveSubscriptionFeature(String(user.id), featureId))) return;
        try {
          const accepted = await sendConfiguredPremiumAlert(user, channel, subject, message, eventId + ':' + channel);
          if (!accepted) allEligibleDeliveriesAccepted = false;
        } catch (error: any) {
          allEligibleDeliveriesAccepted = false;
          console.error('[Job Alert Digest] Channel delivery failed:', channel, error?.message || error);
        }
      };
      await attemptChannel(channelFlags.enableEmailAlerts === true, user.emailAlertsEnabled === true && hasEmailBroadcastConsent(user), 'email_alerts', 'email',
        frequency === 'daily' ? 'Your Daily Job Alert Digest' : 'Your Weekly Job Round-up');
      await attemptChannel(channelFlags.enableWhatsAppAlerts === true, user.whatsappAlertsEnabled === true && hasWhatsAppBroadcastConsent(user), 'whatsapp_alerts', 'whatsapp', 'Your job alert digest');
      await attemptChannel(channelFlags.enableSmsAlerts === true, user.smsAlertsEnabled === true && hasSmsBroadcastConsent(user), 'sms_alerts', 'sms', 'Your job alert digest');

      // Stable event IDs plus quota reservations make successful channels idempotent;
      // failed channels can retry without resending channels already accepted.
      if (allEligibleDeliveriesAccepted) {
        await UserRepository.updateAsync(String(user.id), { [lastSentField]: now.toISOString() });
      }
      digestCount += 1;
    }
  }
  return digestCount;
}
