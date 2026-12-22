import cron from 'node-cron';
import { createHash } from 'crypto';
import { FeatureFlagsRepository, UserRepository } from '../db/repositories';
import { SubscriberRepository } from '../db/repositories/SubscriberRepository';
import { BroadcastRepository } from '../db/repositories/BroadcastRepository';
import { BroadcastRecipientRepository } from '../db/repositories/BroadcastRecipientRepository';
import { BroadcastScheduleRepository } from '../db/repositories/BroadcastScheduleRepository';
import { hasEmailBroadcastConsent, hasSmsBroadcastConsent, hasWhatsAppBroadcastConsent } from './smsConsentPolicy';
import { allowsBroadcastRecipientConsentOverride, matchesBroadcastAudienceFilters, parseBroadcastAudienceFilters } from './broadcastAudiencePolicy';
import { matchesBroadcastTargetAudience } from './broadcastTargetPolicy';
import { deliverChannelMessageWithDetails, getCommunicationChannelReadiness } from './communicationDeliveryService';
import { processDueTransactionalMessages } from './transactionalMessageService';
import { processScheduledNewJobBroadcast } from './autoJobBroadcastService';
import { getPublicWebsiteUrl, normalizeLegacyBrandText } from './brandIdentity';

let task: ReturnType<typeof cron.schedule> | null = null;
let tickRunning = false;

function matchesTarget(person: any, target: string, subscriber = false): boolean {
  return matchesBroadcastTargetAudience(person, target, subscriber ? 'subscriber' : 'user');
}

function maskContact(value: string, channel: 'Email' | 'WhatsApp' | 'SMS'): string {
  if (channel === 'Email') {
    const parts = value.split('@');
    return parts.length === 2 ? parts[0].slice(0, 2) + '***@' + parts[1] : 'email';
  }
  return value.length > 4 ? '***' + value.slice(-4) : 'phone';
}

async function dispatchScheduledCampaign(campaignId: string): Promise<{ complete: boolean; note: string }> {
  const campaign = await BroadcastRepository.getById(campaignId);
  if (!campaign) return { complete: true, note: 'Campaign no longer exists; schedule closed.' };
  if (campaign.status !== 'Scheduled') return { complete: true, note: 'Campaign is no longer scheduled; automatic dispatch skipped.' };
  const [flags, readiness, users, subscribers] = await Promise.all([
    FeatureFlagsRepository.getFlags(),
    getCommunicationChannelReadiness({
      email: campaign.providers?.Email || 'system',
      whatsapp: campaign.providers?.WhatsApp || 'system',
      sms: campaign.providers?.SMS || 'system'
    }),
    UserRepository.getAllAsync(),
    SubscriberRepository.getAllSubscribers()
  ]);
  const requested: Array<'Email' | 'WhatsApp' | 'SMS'> =
    campaign.channel === 'Email' ? ['Email'] :
    campaign.channel === 'WhatsApp' ? ['WhatsApp'] :
    campaign.channel === 'SMS' ? ['SMS'] :
    campaign.channel === 'Multi-Channel' ? (campaign.selectedChannels?.length ? campaign.selectedChannels : ['Email', 'WhatsApp', 'SMS']) : [];
  const enabledRequested = requested.filter((channel) =>
    channel === 'Email' ? flags.enableEmailAlerts === true :
      channel === 'WhatsApp' ? flags.enableWhatsAppAlerts === true : flags.enableSmsAlerts === true
  );
  const active = enabledRequested.filter((channel) =>
    channel === 'Email' ? readiness.email.ready :
      channel === 'WhatsApp' ? readiness.whatsapp.ready : readiness.sms.ready
  );
  const waitingChannels = enabledRequested.filter((channel) => !active.includes(channel));
  if (!active.length) return { complete: false, note: 'Waiting for a selected, globally enabled communication provider to become ready.' };

  const filters = parseBroadcastAudienceFilters(campaign.categoryFilter);
  const personById = new Map<string, any>();
  const prepared: Array<{ subscriberId: string; recipientName?: string; channel: 'Email' | 'WhatsApp' | 'SMS'; contactMask?: string }> = [];
  const addPerson = (person: any) => {
    const id = String(person?.id || '').trim();
    if (!id) return;
    personById.set(id, person);
    const email = String(person?.email || '').trim();
    const phone = String(person?.phone || person?.phoneNumber || person?.whatsappNumber || '').trim();
    for (const channel of active) {
      const contact = channel === 'Email' ? email : phone;
      const consentOverrideAllowed = allowsBroadcastRecipientConsentOverride(filters, channel, id);
      const hasConsent = channel === 'Email' ? hasEmailBroadcastConsent(person) : channel === 'WhatsApp' ? hasWhatsAppBroadcastConsent(person) : hasSmsBroadcastConsent(person);
      if (!contact || (!consentOverrideAllowed && !hasConsent)) continue;
      prepared.push({ subscriberId: id, recipientName: String(person?.name || '').slice(0, 120), channel, contactMask: maskContact(contact, channel) });
    }
  };
  for (const user of users) {
    if (matchesTarget(user, campaign.targetAudience) && matchesBroadcastAudienceFilters(user, filters, Date.now(), 'user')) addPerson(user);
  }
  for (const subscriber of subscribers) {
    if (matchesTarget(subscriber, campaign.targetAudience, true) && matchesBroadcastAudienceFilters(subscriber, filters, Date.now(), 'subscriber')) addPerson(subscriber);
  }
  await BroadcastRecipientRepository.prepare(campaign.id, prepared.slice(0, 10000));
  const rows = await BroadcastRecipientRepository.listWaitingForDispatch(campaign.id, 500);
  for (const row of rows) {
    const person = await BroadcastRecipientRepository.resolveRecipientPerson(row, personById.get(row.subscriberId));
    let result: any;
    if (!person) {
      result = { ok: false, provider: 'directory', error: 'Recipient record is no longer available.' };
    } else if (!allowsBroadcastRecipientConsentOverride(filters, row.channel, row.subscriberId) && (
      (row.channel === 'SMS' && !hasSmsBroadcastConsent(person)) ||
      (row.channel === 'Email' && !hasEmailBroadcastConsent(person)) ||
      (row.channel === 'WhatsApp' && !hasWhatsAppBroadcastConsent(person))
    )) {
      result = { ok: false, provider: 'consent', error: row.channel + ' recipient has not opted in.' };
    } else {
      const name = String(person.name || row.recipientName || 'Candidate');
      const websiteUrl = getPublicWebsiteUrl();
      const subject = normalizeLegacyBrandText(String(campaign.subject || campaign.title).replace(/\{\{\s*candidate_name\s*\}\}/gi, name));
      const message = normalizeLegacyBrandText(String(campaign.messageBody || '')
        .replace(/\{\{\s*candidate_name\s*\}\}/gi, name)
        .replace(/\{\{\s*website_url\s*\}\}/gi, websiteUrl));

      result = await deliverChannelMessageWithDetails(
        person, row.channel.toLowerCase() as 'email' | 'whatsapp' | 'sms',
        subject, message,
        `broadcast:${campaign.id}:${row.subscriberId}:${row.channel.toLowerCase()}`,
        {
          ...(row.channel === 'SMS' ? { broadcastCampaignId: campaign.id, broadcastSubscriberId: row.subscriberId, broadcastChannel: 'SMS' as const } : {}),
          ...(campaign.providers?.[row.channel] && campaign.providers[row.channel] !== 'system' ? { providerOverride: campaign.providers[row.channel] === 'android-sim' ? 'android-sim' : campaign.providers[row.channel] } : {})
        }
      );
    }
    await BroadcastRecipientRepository.recordProviderOutcome({
      campaignId: campaign.id, subscriberId: row.subscriberId, channel: row.channel,
      outcome: result.queued ? 'Queued' : result.ok ? 'Sent' : result.provider === 'consent' ? 'Skipped' : 'Failed',
      providerMessageId: result.messageId, failureReason: result.error
    });
  }
  const summary = await BroadcastRecipientRepository.summary(campaign.id);
  const waiting = Number(summary.counts.WaitingForProvider || 0);
  const sent = Number(summary.counts.Sent || 0) + Number(summary.counts.Delivered || 0);
  const queued = Number(summary.counts.Queued || 0);
  const failed = Number(summary.counts.Failed || 0);
  // Queued is not a completed delivery: Android SIM and assisted-mode items still
  // need a handset/provider outcome before the scheduled campaign can be closed.
  const pending = waiting + queued;
  await BroadcastRepository.markCampaignDeliveryResult(campaign.id, {
    status: pending > 0 ? 'Scheduled' : (sent > 0 ? 'Sent' : 'Failed'),
    sentAt: new Date().toISOString(),
    recipientsCount: summary.total,
    sentCount: sent,
    failedCount: failed
  });
  return pending > 0 || waitingChannels.length > 0
    ? { complete: false, note: waitingChannels.length
        ? `Processed ready channels; waiting for provider readiness: ${waitingChannels.join(', ')}. ${waiting} recipients await dispatch and ${queued} await handset/provider confirmation.`
        : `Processed a batch; ${waiting} recipients await dispatch and ${queued} await handset/provider confirmation.` }
    : { complete: true, note: `Automatic dispatch finished: ${sent} sent/delivered, ${failed} failed. No queued deliveries remain.` };
}


function nextRecurringAt(current: string, recurrence: string | undefined, intervalMinutes: number | undefined, now = new Date()): string | null {
  const next = new Date(current);
  if (!Number.isFinite(next.getTime())) return null;
  const advance = () => {
    if (recurrence === 'daily') next.setUTCDate(next.getUTCDate() + 1);
    else if (recurrence === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
    else if (recurrence === 'monthly') {
      const day = next.getUTCDate(); next.setUTCDate(1); next.setUTCMonth(next.getUTCMonth() + 1);
      const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate(); next.setUTCDate(Math.min(day, last));
    } else if (recurrence === 'custom') next.setTime(next.getTime() + Math.max(15, Math.min(525600, Number(intervalMinutes) || 1440)) * 60000);
    else return false;
    return true;
  };
  if (!['daily', 'weekly', 'monthly', 'custom'].includes(String(recurrence))) return null;
  let guard = 0;
  do { if (!advance()) return null; guard++; } while (next.getTime() <= now.getTime() && guard < 10000);
  return next.getTime() > now.getTime() ? next.toISOString() : null;
}

async function createNextRecurringCampaign(schedule: any, now = new Date()): Promise<boolean> {
  const nextAt = nextRecurringAt(schedule.scheduledAt, schedule.recurrence, schedule.intervalMinutes, now);
  if (!nextAt) return false;
  const previous = await BroadcastRepository.getById(schedule.campaignId);
  if (!previous || !['Sent', 'Failed'].includes(String(previous.status))) return false;
  // Reserve a deterministic ID before inserting. If a worker crashes after the insert,
  // the next lease retry reuses the same ID instead of creating a duplicate campaign.
  const reservation = 'camp-repeat-' + createHash('sha256').update(String(schedule.campaignId) + '|' + nextAt).digest('hex').slice(0, 40);
  const reserved = await BroadcastScheduleRepository.reserveNextRecurringCampaign(schedule.campaignId, reservation, nextAt);
  const nextId = reserved.campaignId;
  const reservedNextAt = reserved.scheduledAt;
  let next = await BroadcastRepository.getById(nextId);
  if (!next) {
    try {
      next = await BroadcastRepository.createCampaign({
        title: previous.title, channel: previous.channel, targetAudience: previous.targetAudience,
        categoryFilter: previous.categoryFilter, linkedAdId: previous.linkedAdId,
        subject: previous.subject, messageBody: previous.messageBody,
        providers: previous.providers, selectedChannels: previous.selectedChannels,
        recipientsCount: previous.recipientsCount
      }, undefined, nextId);
    } catch (error: any) {
      // Concurrent retry may have inserted the same deterministic ID first.
      next = await BroadcastRepository.getById(nextId);
      if (!next) throw error;
    }
  }
  await BroadcastScheduleRepository.schedule(next.id, reservedNextAt, schedule.timezone || 'Asia/Karachi', {
    purpose: schedule.purpose || 'campaign', mode: 'recurring', recurrence: schedule.recurrence,
    intervalMinutes: schedule.intervalMinutes, eventDelayMinutes: schedule.eventDelayMinutes
  });
  await BroadcastRepository.setCampaignStatus(next.id, 'Scheduled', reservedNextAt);
  return true;
}

export async function processDueBroadcastSchedules(now = new Date()): Promise<number> {
  if (tickRunning) return 0;
  tickRunning = true;
  let processed = 0;
  try {
    // Bound each tick so broadcast processing cannot starve the portal's other schedulers.
    processed += await processDueTransactionalMessages(now).catch((error: any) => { console.error('[Transactional Message Scheduler] Tick failed:', error?.message || error); return 0; });
    processed += await processScheduledNewJobBroadcast(now).catch((error: any) => { console.error('[Auto Job Broadcast Scheduler] Tick failed:', error?.message || error); return 0; });
    for (let i = 0; i < 5; i++) {
      const schedule = await BroadcastScheduleRepository.claimDue(now);
      if (!schedule) break;
      try {
        const outcome = await dispatchScheduledCampaign(schedule.campaignId);
        if (outcome.complete) {
          const repeated = await createNextRecurringCampaign(schedule, now);
          await BroadcastScheduleRepository.finish(schedule.campaignId, 'Completed', repeated ? `${outcome.note} Next recurring campaign has been scheduled.` : outcome.note);
        } else {
          await BroadcastScheduleRepository.finish(
            schedule.campaignId, 'Scheduled', outcome.note,
            new Date(Date.now() + 60 * 1000).toISOString()
          );
        }
      } catch (error: any) {
        const note = String(error?.message || 'Scheduled dispatch failed.').slice(0, 450);
        await BroadcastScheduleRepository.finish(
          schedule.campaignId, 'WaitingForProvider', note,
          new Date(Date.now() + 5 * 60 * 1000).toISOString()
        );
        console.error('[Broadcast Scheduler] Campaign dispatch failed:', schedule.campaignId, note);
      }
      processed++;
    }
  } catch (error: any) {
    console.error('[Broadcast Scheduler] Tick failed:', error?.message || error);
  } finally {
    tickRunning = false;
  }
  return processed;
}

export function initBroadcastScheduleWorker(): void {
  if (task) return;
  task = cron.schedule('* * * * *', () => { void processDueBroadcastSchedules(); });
  void processDueBroadcastSchedules();
  console.log('[Broadcast Scheduler] Broadcast and transactional message dispatcher initialized (every minute).');
}
