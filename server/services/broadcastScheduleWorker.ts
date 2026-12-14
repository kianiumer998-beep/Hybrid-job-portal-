import cron from 'node-cron';
import { FeatureFlagsRepository, UserRepository } from '../db/repositories';
import { SubscriberRepository } from '../db/repositories/SubscriberRepository';
import { BroadcastRepository } from '../db/repositories/BroadcastRepository';
import { BroadcastRecipientRepository } from '../db/repositories/BroadcastRecipientRepository';
import { BroadcastScheduleRepository } from '../db/repositories/BroadcastScheduleRepository';
import { BroadcastAudienceGroupRepository } from '../db/repositories/BroadcastAudienceGroupRepository';
import { hasSmsBroadcastConsent } from './smsConsentPolicy';
import { matchesBroadcastAudienceFilters, parseBroadcastAudienceFilters } from './broadcastAudiencePolicy';
import { matchesBroadcastTargetAudience } from './broadcastTargetAudiencePolicy';
import { deliverChannelMessageWithDetails, getCommunicationChannelReadiness } from './communicationDeliveryService';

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
    getCommunicationChannelReadiness(),
    UserRepository.getAllAsync(),
    SubscriberRepository.getAllSubscribers()
  ]);
  const requested: Array<'Email' | 'WhatsApp' | 'SMS'> =
    campaign.channel === 'Email' ? ['Email'] :
    campaign.channel === 'WhatsApp' ? ['WhatsApp'] :
    campaign.channel === 'SMS' ? ['SMS'] :
    campaign.channel === 'Multi-Channel' ? ['Email', 'WhatsApp', 'SMS'] : [];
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
  const selectedGroups = await BroadcastAudienceGroupRepository.getByIds(filters.groupIds || []);
  const selectedUserIds = new Set(filters.selectedUserIds || []);
  if ((filters.groupIds || []).length !== selectedGroups.length) throw new Error('One or more selected dynamic audience groups no longer exist. Refresh groups before scheduled dispatch.');
  const matchesSelectedGroups = (person: any, source: 'user' | 'subscriber') =>
    selectedGroups.length === 0 || selectedGroups.some(group =>
      matchesBroadcastTargetAudience(person, group.targetAudience, source) &&
      matchesBroadcastAudienceFilters(person, parseBroadcastAudienceFilters(group.filters))
    );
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
      if (!contact || (channel === 'SMS' && !hasSmsBroadcastConsent(person))) continue;
      prepared.push({ subscriberId: id, recipientName: String(person?.name || '').slice(0, 120), channel, contactMask: maskContact(contact, channel) });
    }
  };
  for (const user of users) {
    if ((selectedUserIds.size ? selectedUserIds.has(String(user?.id || '')) : selectedGroups.length ? matchesSelectedGroups(user, 'user') : matchesTarget(user, campaign.targetAudience)) && matchesBroadcastAudienceFilters(user, filters)) addPerson(user);
  }
  for (const subscriber of subscribers) {
    if ((selectedUserIds.size ? selectedUserIds.has(String(subscriber?.id || '')) : selectedGroups.length ? matchesSelectedGroups(subscriber, 'subscriber') : matchesTarget(subscriber, campaign.targetAudience, true)) && matchesBroadcastAudienceFilters(subscriber, filters)) addPerson(subscriber);
  }
  await BroadcastRecipientRepository.prepare(campaign.id, prepared.slice(0, 10000));
  const rows = await BroadcastRecipientRepository.listWaitingForDispatch(campaign.id, 500);
  for (const row of rows) {
    const person = personById.get(row.subscriberId);
    let result: any;
    if (!person) {
      result = { ok: false, provider: 'directory', error: 'Recipient record is no longer available.' };
    } else if (row.channel === 'SMS' && !hasSmsBroadcastConsent(person)) {
      result = { ok: false, provider: 'consent', error: 'SMS recipient has not opted in.' };
    } else {
      const name = String(person.name || row.recipientName || 'Candidate');
      const subject = String(campaign.subject || campaign.title).replace(/\\{\\{\\s*candidate_name\\s*\\}\\}/gi, name);
      const message = String(campaign.messageBody || '').replace(/\\{\\{\\s*candidate_name\\s*\\}\\}/gi, name);
      result = await deliverChannelMessageWithDetails(
        person, row.channel.toLowerCase() as 'email' | 'whatsapp' | 'sms',
        subject, message,
        `broadcast:${campaign.id}:${row.subscriberId}:${row.channel.toLowerCase()}`,
        row.channel === 'SMS' ? { broadcastCampaignId: campaign.id, broadcastSubscriberId: row.subscriberId, broadcastChannel: 'SMS' } : undefined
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
  await BroadcastRepository.markCampaignDeliveryResult(campaign.id, {
    status: waiting > 0 ? 'Scheduled' : (sent + queued > 0 ? 'Sent' : 'Failed'),
    sentAt: new Date().toISOString(),
    recipientsCount: summary.total,
    sentCount: sent,
    failedCount: failed
  });
  return waiting > 0 || waitingChannels.length > 0
    ? { complete: false, note: waitingChannels.length
        ? `Processed ready channels; waiting for provider readiness: ${waitingChannels.join(', ')}. Remaining recipient rows: ${waiting}.`
        : `Processed a batch; ${waiting} recipients remain queued for the next scheduler tick.` }
    : { complete: true, note: `Automatic dispatch finished: ${sent} sent, ${queued} queued, ${failed} failed.` };
}

export async function processDueBroadcastSchedules(now = new Date()): Promise<number> {
  if (tickRunning) return 0;
  tickRunning = true;
  let processed = 0;
  try {
    // Bound each tick so broadcast processing cannot starve the portal's other schedulers.
    for (let i = 0; i < 5; i++) {
      const schedule = await BroadcastScheduleRepository.claimDue(now);
      if (!schedule) break;
      try {
        const outcome = await dispatchScheduledCampaign(schedule.campaignId);
        if (outcome.complete) {
          await BroadcastScheduleRepository.finish(schedule.campaignId, 'Completed', outcome.note);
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
  console.log('[Broadcast Scheduler] Automatic campaign dispatcher initialized (every minute).');
}
