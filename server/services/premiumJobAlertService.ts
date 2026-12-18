import { Database } from '../db/database';
import { NotificationRepository, UserRepository } from '../db/repositories';
import { hasActiveSubscriptionFeature } from './subscriptionEntitlements';
import { hasActiveSmsAlertPackageConsent, hasEmailBroadcastConsent, hasSmsBroadcastConsent, hasWhatsAppBroadcastConsent } from './smsConsentPolicy';
import { deliverChannelMessageWithDetails, sendConfiguredPremiumAlert } from './communicationDeliveryService';
import { SubscriberRepository } from '../db/repositories/SubscriberRepository';
import { FeatureFlagsRepository, JobRepository, PricingRepository } from '../db/repositories';
import { isEarlyAccessJobLocked } from './earlyAccessPolicy';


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
  const jobUrl = String(process.env.FRONTEND_URL || 'https://hybrid-job-portal.vercel.app').replace(/\/+$/, '') + '/jobs/' + encodeURIComponent(String(job.slug || job.id));
  const message = [
    'A new job matching your saved alert is now available.',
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
      await NotificationRepository.createAsync({
        userId: String(user.id),
        title: 'New Job Matches Your Alert',
        message,
        type: 'info',
        channel: 'in-app',
        eventId: 'premium-instant-job-alert:' + String(job.id) + ':' + String(user.id),
        metadata: { jobId: String(job.id), jobTitle: String(job.title || ''), jobUrl }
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
        if (pricing?.smsJobBroadcastSettings?.autoSendOnNewLiveJob !== true) {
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
  const [pricing, channelFlags] = await Promise.all([
    PricingRepository.get(),
    FeatureFlagsRepository.getFlags()
  ]);
  const settings = pricing?.smsJobBroadcastSettings || {};
  const channels: Array<'Email' | 'WhatsApp' | 'SMS'> = Array.isArray(settings.channels)
    ? settings.channels.filter((item: unknown): item is 'Email' | 'WhatsApp' | 'SMS' => ['Email', 'WhatsApp', 'SMS'].includes(String(item)))
    : ['SMS'];
  if (settings.autoSendOnNewLiveJob !== true || channels.length === 0) {
    return { eligible: 0, queuedOrSent: 0, failed: 0, skipped: true };
  }
  const providerFor = (channel: 'Email' | 'WhatsApp' | 'SMS') => {
    const selected = String(settings.providers?.[channel] || 'system');
    if (selected === 'system') return undefined;
    if (channel === 'SMS' && selected === 'android-sim') return 'disabled';
    return selected;
  };
  const activeChannels = channels.filter(channel =>
    channel === 'Email' ? channelFlags.enableEmailAlerts === true :
    channel === 'WhatsApp' ? channelFlags.enableWhatsAppAlerts === true :
    channelFlags.enableSmsAlerts === true
  );
  if (!activeChannels.length) return { eligible: 0, queuedOrSent: 0, failed: 0, skipped: true };

  const [users, subscribers] = await Promise.all([
    UserRepository.getAllAsync().catch((error: any) => {
      console.error('[Automatic New Job Alerts] Could not load portal accounts:', error?.message || error);
      return [];
    }),
    activeChannels.includes('SMS') ? SubscriberRepository.getAllSubscribers().catch((error: any) => {
      console.error('[Automatic New Job Alerts] Could not load SMS package subscribers:', error?.message || error);
      return [];
    }) : Promise.resolve([])
  ]);

  const jobUrl = String(process.env.FRONTEND_URL || 'https://hybrid-job-portal.vercel.app').replace(/\/+$/, '') + '/jobs/' + encodeURIComponent(String(job.slug || job.id));
  const message = [
    'New job is now live on CareerPak.',
    'Job: ' + String(job.title || 'New Job'),
    'Company: ' + String(job.company || 'Not specified'),
    'Location: ' + String(job.city || job.location || 'Pakistan'),
    'Apply / details: ' + jobUrl
  ].join('\n');
  let eligible = 0;
  let queuedOrSent = 0;
  let failed = 0;
  const processedSmsPhoneKeys = new Set<string>();
  const phoneKey = (value: unknown) => {
    let digits = String(value || '').replace(/[^0-9]/g, '');
    if (/^03[0-9]{9}$/.test(digits)) digits = '92' + digits.slice(1);
    else if (/^3[0-9]{9}$/.test(digits)) digits = '92' + digits;
    return digits;
  };

  for (const user of users || []) {
    if (!user?.id || user.role === 'Admin' || user.role === 'Super Admin') continue;
    for (const channel of activeChannels) {
      const hasContact = channel === 'Email'
        ? Boolean(String(user.email || '').trim())
        : Boolean(String(user.phone || user.phoneNumber || user.whatsappNumber || '').trim());
      const consented = channel === 'Email'
        ? hasEmailBroadcastConsent(user)
        : channel === 'WhatsApp'
          ? hasWhatsAppBroadcastConsent(user)
          : hasSmsBroadcastConsent(user);
      const featureId = channel === 'Email' ? 'email_alerts' : channel === 'WhatsApp' ? 'whatsapp_alerts' : 'sms_alerts';
      if (!hasContact || !consented || !await hasActiveSubscriptionFeature(String(user.id), featureId)) continue;
      if (channel === 'SMS') {
        const key = phoneKey(user.phone || user.phoneNumber);
        if (!key || processedSmsPhoneKeys.has(key)) continue;
        processedSmsPhoneKeys.add(key);
      }
      eligible += 1;
      try {
        const lower = channel.toLowerCase() as 'email' | 'whatsapp' | 'sms';
        const deliveryUser = channel === 'WhatsApp' && !user.phone && !user.phoneNumber
          ? { ...user, phone: user.whatsappNumber }
          : user;
        const result = await sendConfiguredPremiumAlert(
          deliveryUser, lower, 'New Job Alert', message,
          'all-live-job-alert:' + String(job.id) + ':' + String(user.id) + ':' + lower,
          providerFor(channel)
        );
        if (result) queuedOrSent += 1;
        else failed += 1;
      } catch (error: any) {
        failed += 1;
        console.error('[Automatic New Job Alerts] User delivery failed:', user.id, channel, error?.message || error);
      }
    }
  }

  if (activeChannels.includes('SMS')) {
    const nowMs = Date.now();
    for (const subscriber of subscribers || []) {
      if (!subscriber?.id || !hasActiveSmsAlertPackageConsent(subscriber, nowMs)) continue;
      const key = phoneKey(subscriber.phone);
      if (!key || processedSmsPhoneKeys.has(key)) continue;
      processedSmsPhoneKeys.add(key);
      eligible += 1;
      try {
        const result = await deliverChannelMessageWithDetails(
          subscriber, 'sms', 'New Job Alert', message,
          'all-live-job-alert:' + String(job.id) + ':' + String(subscriber.id) + ':sms',
          { providerOverride: providerFor('SMS') }
        );
        if (result.ok || result.queued) queuedOrSent += 1;
        else failed += 1;
      } catch (error: any) {
        failed += 1;
        console.error('[Automatic New Job Alerts] SMS subscriber delivery failed:', subscriber.id, error?.message || error);
      }
    }
  }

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
      await UserRepository.updateAsync(String(user.id), { [lastSentField]: now.toISOString() });
      if (!matchedJobs.length) continue;

      const dateKey = now.toISOString().slice(0, 10);
      const jobLines = matchedJobs.slice(0, 10).map((job: any, index: number) =>
        (index + 1) + '. ' + String(job.title || 'Job') + ' — ' + String(job.company || 'Company') + ' (' + String(job.city || job.location || 'Pakistan') + ')'
      );
      const message = frequency === 'daily'
        ? 'Your daily job-alert digest contains ' + matchedJobs.length + ' new matching job(s):\n' + jobLines.join('\n')
        : 'Your weekly job-alert roundup contains ' + matchedJobs.length + ' new matching job(s):\n' + jobLines.join('\n');
      const eventId = 'job-alert-digest:' + String(user.id) + ':' + frequency + ':' + dateKey;
      await NotificationRepository.createAsync({
        userId: String(user.id),
        title: frequency === 'daily' ? 'Your Daily Job Alert Digest' : 'Your Weekly Job Round-up',
        message,
        type: 'info',
        channel: 'in-app',
        eventId,
        metadata: { frequency, matchedJobCount: matchedJobs.length, jobIds: matchedJobs.map((job: any) => String(job.id)) }
      });
      if (channelFlags.enableEmailAlerts === true && user.emailAlertsEnabled === true && await hasActiveSubscriptionFeature(String(user.id), 'email_alerts')) {
        await sendConfiguredPremiumAlert(user, 'email', frequency === 'daily' ? 'Your Daily Job Alert Digest' : 'Your Weekly Job Round-up', message, eventId + ':email');
      }
      if (channelFlags.enableWhatsAppAlerts === true && user.whatsappAlertsEnabled === true && await hasActiveSubscriptionFeature(String(user.id), 'whatsapp_alerts')) {
        await sendConfiguredPremiumAlert(user, 'whatsapp', 'Your job alert digest', message, eventId + ':whatsapp');
      }
      if (channelFlags.enableSmsAlerts === true && user.smsAlertsEnabled === true && await hasActiveSubscriptionFeature(String(user.id), 'sms_alerts')) {
        await sendConfiguredPremiumAlert(user, 'sms', 'Your job alert digest', message, eventId + ':sms');
      }
      digestCount += 1;
    }
  }
  return digestCount;
}
