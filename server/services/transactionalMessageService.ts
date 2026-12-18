import { randomUUID } from 'crypto';
import { getMongoDb, isMongoConfigured } from '../db/mongodb';
import { FeatureFlagsRepository, UserRepository } from '../db/repositories';
import { SystemSettingsRepository } from '../db/repositories/SystemSettingsRepository';
import { deliverChannelMessageWithDetails, getCommunicationChannelReadiness } from './communicationDeliveryService';

export type TransactionalChannel = 'Email' | 'WhatsApp' | 'SMS';
export type TransactionalPurpose = 'account' | 'security' | 'service' | 'subscription' | 'payment';

export const TRANSACTIONAL_EVENT_DEFINITIONS = [
  { id: 'welcome', label: 'Welcome / Account Created', purpose: 'account' },
  { id: 'job_application_update', label: 'Job Application Update', purpose: 'service' },
  { id: 'job_status_update', label: 'Job Status Update', purpose: 'service' },
  { id: 'subscription_renewal', label: 'Subscription Renewal Receipt', purpose: 'subscription' },
  { id: 'subscription_expiry', label: 'Subscription Expiry Reminder', purpose: 'subscription' },
  { id: 'payment_status', label: 'Payment / Transaction Status', purpose: 'payment' },
  { id: 'security_alert', label: 'Security / Account Alert', purpose: 'security' }
] as const;

const SETTINGS_KEY = 'transactional_message_center_v1';
const DEFAULT_CONFIG: any = {
  masterEnabled: false,
  events: Object.fromEntries(TRANSACTIONAL_EVENT_DEFINITIONS.map(event => [event.id, {
    enabled: false,
    subject: event.label,
    body: 'Hello {{candidate_name}},\\n\\n{{message}}',
    channels: ['Email', 'WhatsApp', 'SMS'],
    providers: { Email: 'system', WhatsApp: 'system', SMS: 'system' }
  }]))
};

async function ensureTransactionalIndexes() {
  const db = await getMongoDb();
  await Promise.all([
    db.collection('transactional_message_jobs').createIndex({ id: 1 }, { unique: true, name: 'transactional_message_job_id_unique' }),
    db.collection('transactional_message_jobs').createIndex({ status: 1, scheduledAt: 1 }, { name: 'transactional_message_due_schedule' }),
    db.collection('transactional_message_logs').createIndex({ messageId: 1, userId: 1, channel: 1 }, { unique: true, name: 'transactional_message_recipient_unique' })
  ]);
}

function cleanProvider(channel: TransactionalChannel, value: any): string {
  const allowed: Record<TransactionalChannel, string[]> = {
    Email: ['system', 'resend', 'sendgrid'],
    WhatsApp: ['system', 'meta-cloud', 'twilio', 'qr-gateway', 'android-assisted'],
    SMS: ['system', 'twilio', 'android-sim']
  };
  const provider = String(value || 'system').trim();
  if (!allowed[channel].includes(provider)) throw new Error('Invalid ' + channel + ' provider selection.');
  return provider;
}

export async function getTransactionalMessageConfig(): Promise<any> {
  const saved = await SystemSettingsRepository.getSetting<any>(SETTINGS_KEY, DEFAULT_CONFIG);
  const events: any = {};
  for (const definition of TRANSACTIONAL_EVENT_DEFINITIONS) {
    const raw = saved?.events?.[definition.id] || DEFAULT_CONFIG.events[definition.id];
    events[definition.id] = {
      enabled: raw.enabled === true,
      subject: String(raw.subject || definition.label).slice(0, 160),
      body: String(raw.body || '').slice(0, 4000),
      channels: Array.isArray(raw.channels) ? raw.channels.filter((c: any) => ['Email', 'WhatsApp', 'SMS'].includes(c)) : ['Email'],
      providers: {
        Email: cleanProvider('Email', raw.providers?.Email),
        WhatsApp: cleanProvider('WhatsApp', raw.providers?.WhatsApp),
        SMS: cleanProvider('SMS', raw.providers?.SMS)
      }
    };
  }
  return { masterEnabled: saved?.masterEnabled === true, events };
}

export async function saveTransactionalMessageConfig(input: any): Promise<any> {
  if (!input || typeof input.masterEnabled !== 'boolean' || !input.events || typeof input.events !== 'object') {
    throw new Error('Invalid Transactional Message Center settings.');
  }
  const next: any = { masterEnabled: input.masterEnabled, events: {} };
  for (const definition of TRANSACTIONAL_EVENT_DEFINITIONS) {
    const raw = input.events[definition.id];
    if (!raw || typeof raw.enabled !== 'boolean' || typeof raw.subject !== 'string' || typeof raw.body !== 'string' ||
        raw.subject.length > 160 || !raw.subject.trim() || raw.body.length > 4000 ||
        !Array.isArray(raw.channels) || raw.channels.some((c: any) => !['Email', 'WhatsApp', 'SMS'].includes(c)) ||
        (raw.enabled === true && raw.channels.length === 0)) {
      throw new Error('Invalid template settings for ' + definition.label + '.');
    }
    next.events[definition.id] = {
      enabled: raw.enabled,
      subject: raw.subject.trim(),
      body: raw.body,
      channels: [...new Set(raw.channels)] as TransactionalChannel[],
      providers: {
        Email: cleanProvider('Email', raw.providers?.Email),
        WhatsApp: cleanProvider('WhatsApp', raw.providers?.WhatsApp),
        SMS: cleanProvider('SMS', raw.providers?.SMS)
      }
    };
  }
  await SystemSettingsRepository.saveSetting(SETTINGS_KEY, next);
  return next;
}

function renderTemplate(template: string, user: any, message: string): string {
  const websiteUrl = String(process.env.FRONTEND_URL || 'https://hybrid-job-portal.vercel.app').replace(/\/+$/, '');
  return String(template || '')
    .replace(/\{\{\s*candidate_name\s*\}\}/gi, String(user?.name || 'there'))
    .replace(/\{\{\s*website_url\s*\}\}/gi, websiteUrl)
    .replace(/\{\{\s*message\s*\}\}/gi, message);
}

function providerOverride(channel: TransactionalChannel, selected: string): string | undefined {
  if (!selected || selected === 'system') return undefined;
  return channel === 'SMS' && selected === 'android-sim' ? 'disabled' : selected;
}

async function sendOne(user: any, channel: TransactionalChannel, subject: string, body: string, key: string, provider: string) {
  const lower = channel.toLowerCase() as 'email' | 'whatsapp' | 'sms';
  return deliverChannelMessageWithDetails(user, lower, subject, body, key, {
    sensitiveMessage: false, // Generic transactional messages must not bypass STOP or SMS opt-out; OTP has its own protected path.
    providerOverride: providerOverride(channel, provider)
  });
}

async function reserveDeliveryLog(row: any): Promise<boolean> {
  const db = await getMongoDb();
  try {
    await db.collection('transactional_message_logs').insertOne(row);
    return true;
  } catch (error: any) {
    if (error?.code === 11000) return false;
    throw error;
  }
}

async function updateDeliveryLog(messageId: string, userId: string, channel: string, values: any) {
  const db = await getMongoDb();
  await db.collection('transactional_message_logs').updateOne(
    { messageId, userId, channel },
    { $set: { ...values, updatedAt: new Date().toISOString() } }
  );
}

async function dispatchJob(job: any): Promise<any> {
  await ensureTransactionalIndexes();
  const operationalConfig = await getTransactionalMessageConfig();
  const db = await getMongoDb();
  if (operationalConfig.masterEnabled !== true) {
    await db.collection('transactional_message_jobs').updateOne(
      { id: job.id },
      { $set: { status: 'Scheduled', scheduledAt: new Date(Date.now() + 60_000).toISOString(), error: 'Waiting: Transactional master switch is OFF.' } }
    );
    return { sent: 0, failed: 0, pending: 0, skipped: 0, status: 'Scheduled' };
  }

  const [flags, readiness, users] = await Promise.all([
    FeatureFlagsRepository.getFlags(), getCommunicationChannelReadiness(), UserRepository.getAllAsync()
  ]);
  const userMap = new Map(users.map((user: any) => [String(user.id), user]));
  const allUserIds = Array.isArray(job.selectedUserIds) ? job.selectedUserIds as string[] : [];
  const cursor = Math.max(0, Number(job.cursor) || 0);
  const batchUserIds = allUserIds.slice(cursor, cursor + 25);
  let sent = 0, failed = 0, pending = 0, skipped = 0;

  let processedUsers = 0;
  let pausedByMasterSwitch = false;
  for (const userId of batchUserIds) {
    // Re-check the master switch between recipients. If an administrator turns it
    // OFF during a batch, stop before starting another recipient and resume safely
    // from that recipient on the next scheduler tick.
    const latestConfig = await getTransactionalMessageConfig();
    if (latestConfig.masterEnabled !== true) {
      pausedByMasterSwitch = true;
      break;
    }
    const user: any = userMap.get(userId);
    // This recipient is now claimed by this batch. All configured channels for
    // this recipient are processed before the next master-switch check.
    processedUsers++;
    if (!user) {
      const reserved = await reserveDeliveryLog({
        messageId: job.id, userId, channel: 'N/A', status: 'Processing', provider: 'directory',
        error: null, purpose: job.purpose, title: job.title, createdAt: new Date().toISOString()
      });
      if (!reserved) {
        const existing = await db.collection('transactional_message_logs').findOne({ messageId: job.id, userId, channel: 'N/A' });
        if (existing?.status === 'Failed') failed++; else if (existing?.status === 'Processing' || existing?.status === 'Pending') pending++; else skipped++;
        continue;
      }
      failed++;
      await updateDeliveryLog(job.id, userId, 'N/A', { status: 'Failed', error: 'Selected account no longer exists.' });
      continue;
    }

    for (const channel of job.channels as TransactionalChannel[]) {
      const globalEnabled = channel === 'Email' ? flags.enableEmailAlerts === true : channel === 'WhatsApp' ? flags.enableWhatsAppAlerts === true : flags.enableSmsAlerts === true;
      const ready = channel === 'Email' ? readiness.email.ready : channel === 'WhatsApp' ? readiness.whatsapp.ready : readiness.sms.ready;
      const contact = channel === 'Email' ? String(user.email || '').trim() : String(user.phone || user.phoneNumber || user.whatsappNumber || '').trim();
      const idempotencyKey = 'transactional:' + job.id + ':' + userId + ':' + channel;
      const logBase = {
        messageId: job.id, userId, idempotencyKey,
        recipientMasked: channel === 'Email'
          ? (contact.includes('@') ? contact.slice(0, 2) + '***@' + contact.split('@')[1] : 'email')
          : (contact.length > 4 ? '***' + contact.slice(-4) : 'phone'),
        channel, purpose: job.purpose, title: job.title, createdAt: new Date().toISOString()
      };
      const reserved = await reserveDeliveryLog({ ...logBase, status: 'Processing', provider: 'pending' });
      if (!reserved) {
        const existing = await db.collection('transactional_message_logs').findOne({ messageId: job.id, userId, channel });
        if (existing?.status === 'Sent' || existing?.status === 'Delivered') sent++;
        else if (existing?.status === 'Pending' || existing?.status === 'Processing') pending++;
        else if (existing?.status === 'Failed') failed++;
        else skipped++;
        continue;
      }

      if (!globalEnabled || !ready || !contact) {
        skipped++;
        await updateDeliveryLog(job.id, userId, channel, {
          status: 'Skipped', provider: 'readiness',
          error: !globalEnabled ? channel + ' global switch is OFF.' : !ready ? 'Selected gateway is not ready.' : 'Recipient contact is missing.'
        });
        continue;
      }

      try {
        const result = await sendOne(
          user, channel, renderTemplate(job.subject, user, job.description),
          renderTemplate(job.messageBody, user, job.description),
          idempotencyKey, job.providers?.[channel] || 'system'
        );
        const deliveryStatus = result.queued ? 'Pending' : result.ok ? 'Sent' : 'Failed';
        if (deliveryStatus === 'Sent') sent++; else if (deliveryStatus === 'Pending') pending++; else failed++;
        await updateDeliveryLog(job.id, userId, channel, {
          status: deliveryStatus, provider: result.provider,
          providerMessageId: result.provider === 'android-assisted' ? null : result.messageId,
          error: result.error || null
        });
      } catch (deliveryError: any) {
        failed++;
        await updateDeliveryLog(job.id, userId, channel, {
          status: 'Failed', provider: 'delivery',
          error: String(deliveryError?.message || 'Transactional delivery failed.').slice(0, 300)
        });
      }
    }
  }

  const nextCursor = cursor + processedUsers;
  const complete = !pausedByMasterSwitch && nextCursor >= allUserIds.length;
  const totalSent = Number(job.sentCount || 0) + sent;
  const totalFailed = Number(job.failedCount || 0) + failed;
  const totalPending = Number(job.pendingCount || 0) + pending;
  const totalSkipped = Number(job.skippedCount || 0) + skipped;
  const finalStatus = totalFailed > 0
    ? (totalSent + totalPending > 0 ? 'Partially Sent' : 'Failed')
    : totalPending > 0 ? (totalSent > 0 ? 'Partially Sent' : 'Pending')
      : totalSkipped > 0 ? (totalSent > 0 ? 'Partially Sent' : 'Skipped') : 'Sent';

  await db.collection('transactional_message_jobs').updateOne({ id: job.id }, { $set: {
    status: complete ? finalStatus : 'Scheduled',
    cursor: nextCursor,
    scheduledAt: complete ? job.scheduledAt : new Date(Date.now() + 60_000).toISOString(),
    ...(pausedByMasterSwitch ? { error: 'Paused: Transactional master switch was turned OFF during dispatch. Remaining selected recipients will resume only if re-enabled.' } : {}),
    sentCount: totalSent, failedCount: totalFailed, pendingCount: totalPending,
    skippedCount: totalSkipped,
    ...(complete ? { completedAt: new Date().toISOString() } : {})
  } });
  return { sent: totalSent, failed: totalFailed, pending: totalPending, skipped: totalSkipped, status: complete ? finalStatus : 'Scheduled' };
}

export async function createTransactionalMessage(input: any, actor: any): Promise<any> {
  if (!isMongoConfigured()) throw new Error('Database unavailable.');
  const operationalConfig = await getTransactionalMessageConfig();
  if (operationalConfig.masterEnabled !== true) throw new Error('Transactional Message Center master switch is OFF. Enable it before sending or scheduling messages.');
  const title = String(input?.title || '').trim().slice(0, 120);
  const description = String(input?.description || '').trim().slice(0, 1000);
  const purpose = String(input?.purpose || '');
  const allowedPurposes: TransactionalPurpose[] = ['account', 'security', 'service', 'subscription', 'payment'];
  if (!title || !description || !allowedPurposes.includes(purpose as TransactionalPurpose)) throw new Error('Title, description and a valid transactional purpose are required. Promotional content must use Broadcast Campaigns.');
  if (!Array.isArray(input?.selectedUserIds) || input.selectedUserIds.length < 1 || input.selectedUserIds.length > 200) throw new Error('Select between 1 and 200 specific portal accounts. Transactional messages do not support broad audiences.');
  const selectedUserIds = [...new Set(input.selectedUserIds.map((id: any) => String(id || '').trim()).filter(Boolean))];
  if (!selectedUserIds.length) throw new Error('No valid selected account IDs were supplied.');
  const channels = [...new Set((Array.isArray(input.channels) ? input.channels : []).filter((c: any) => ['Email', 'WhatsApp', 'SMS'].includes(c)))] as TransactionalChannel[];
  if (!channels.length) throw new Error('Select at least one communication channel.');
  const messageBody = String(input.messageBody || '').trim();
  const subject = String(input.subject || title).trim().slice(0, 160);
  if (!messageBody || messageBody.length > 4000) throw new Error('Message body is required and must be no longer than 4,000 characters.');
  const providers: any = {};
  for (const channel of channels) providers[channel] = cleanProvider(channel, input.providers?.[channel]);
  const now = new Date();
  const scheduledAt = input.sendAt ? new Date(input.sendAt) : now;
  if (!Number.isFinite(scheduledAt.getTime())) throw new Error('Invalid scheduled date/time.');
  if (scheduledAt.getTime() < now.getTime() - 60_000) throw new Error('Scheduled time cannot be in the past.');
  const job = {
    id: 'txn-' + randomUUID(),
    title, description, purpose, subject, messageBody, channels, providers, selectedUserIds,
    status: 'Scheduled',
    cursor: 0,
    scheduledAt: scheduledAt.getTime() > now.getTime() + 30_000 ? scheduledAt.toISOString() : now.toISOString(),
    createdAt: now.toISOString(),
    createdBy: String(actor?.email || actor?.name || 'Administrator').slice(0, 160),
    sentCount: 0, failedCount: 0, pendingCount: 0, deliveredCount: 0, skippedCount: 0
  };
  const db = await getMongoDb();
  await ensureTransactionalIndexes();
  await db.collection('transactional_message_jobs').insertOne(job);
  const immediate = scheduledAt.getTime() <= now.getTime() + 30_000;
  return { job, result: null, immediate };
}

export async function processDueTransactionalMessages(now = new Date()): Promise<number> {
  if (!isMongoConfigured()) return 0;
  const config = await getTransactionalMessageConfig();
  if (config.masterEnabled !== true) return 0;
  const db = await getMongoDb();
  const collection = db.collection('transactional_message_jobs');
  const staleBefore = new Date(now.getTime() - 15 * 60 * 1000).toISOString();
  await collection.updateMany(
    { status: 'Processing', startedAt: { $lte: staleBefore } },
    { $set: { status: 'Scheduled', scheduledAt: now.toISOString(), error: 'Recovered an interrupted dispatch; already reserved recipients will not be sent twice.' } }
  );
  const due = await collection.find({ status: 'Scheduled', scheduledAt: { $lte: now.toISOString() } }).sort({ scheduledAt: 1 }).limit(1).toArray();
  let processed = 0;
  for (const job of due) {
    const claim = await collection.updateOne({ id: job.id, status: 'Scheduled' }, { $set: { status: 'Processing', startedAt: new Date().toISOString() } });
    if (!claim.modifiedCount) continue;
    try { await dispatchJob(job); }
    catch (error: any) {
      await collection.updateOne({ id: job.id }, { $set: { status: 'Failed', error: String(error?.message || 'Scheduled delivery failed.').slice(0, 400), completedAt: new Date().toISOString() } });
    }
    processed++;
  }
  return processed;
}

export async function getTransactionalMessageHistory(limit = 100): Promise<any[]> {
  if (!isMongoConfigured()) throw new Error('Database unavailable.');
  const db = await getMongoDb();
  return db.collection('transactional_message_jobs').find({}, { projection: { _id: 0, selectedUserIds: 0, messageBody: 0, description: 0, eventKey: 0, providers: 0, cursor: 0 } }).sort({ createdAt: -1 }).limit(Math.min(200, Math.max(1, limit))).toArray();
}

export async function getTransactionalDeliveryReport(messageId: string): Promise<any> {
  if (!isMongoConfigured()) throw new Error('Database unavailable.');
  const db = await getMongoDb();
  const items = await db.collection('transactional_message_logs').find({ messageId }, { projection: { _id: 0 } }).sort({ createdAt: -1 }).limit(1000).toArray();
  const smsQueue = db.collection('android_sms_queue');
  for (const item of items) {
    if (item.channel !== 'SMS' || item.messageId !== messageId || item.status === 'Skipped') continue;
    const queueKey = 'premium:' + String(item.idempotencyKey || ('transactional:' + messageId + ':' + String(item.userId) + ':SMS'));
    const queued = await smsQueue.findOne({ idempotencyKey: queueKey });
    if (!queued) continue;
    const deliveryStatus = String(queued.deliveryStatus || '').toLowerCase();
    const queueStatus = String(queued.status || '').toLowerCase();
    const reconciledStatus = deliveryStatus === 'delivered'
      ? 'Delivered'
      : deliveryStatus === 'delivery_failed' || deliveryStatus === 'submission_failed' || queueStatus === 'failed'
        ? 'Failed'
        : queueStatus === 'queued' || queueStatus === 'sending'
          ? 'Pending'
          : queueStatus === 'sent' ? 'Sent' : item.status;
    if (reconciledStatus !== item.status) {
      item.status = reconciledStatus;
      item.provider = 'android-sim';
      item.providerMessageId = queued.idempotencyKey;
      item.deliveryStatus = deliveryStatus || 'pending';
      item.error = queued.deliveryError || queued.error || null;
      await db.collection('transactional_message_logs').updateOne(
        { messageId: item.messageId, userId: item.userId, channel: item.channel },
        { $set: { status: reconciledStatus, deliveryStatus: item.deliveryStatus, error: item.error, updatedAt: new Date().toISOString() } }
      );
    }
  }
  const summary = { Sent: 0, Failed: 0, Pending: 0, Delivered: 0, Skipped: 0 };
  for (const item of items) { const status = item.status === 'Processing' ? 'Pending' : item.status; if (status in summary) (summary as any)[status]++; }
  await db.collection('transactional_message_jobs').updateOne(
    { id: messageId },
    { $set: { deliveredCount: summary.Delivered, sentCount: summary.Sent, failedCount: summary.Failed, pendingCount: summary.Pending } }
  );
  return { summary, items };
}

export async function sendTransactionalTest(channel: TransactionalChannel, provider: string, recipient: string, message: string): Promise<any> {
  if (!['Email', 'WhatsApp', 'SMS'].includes(channel)) throw new Error('Invalid test channel.');
  const cleanMessage = String(message || '').trim().slice(0, 1000);
  const cleanRecipient = String(recipient || '').trim();
  if (!cleanMessage) throw new Error('Test message is required.');
  if (!cleanRecipient) throw new Error(channel === 'Email' ? 'Enter a test email address.' : 'Enter a test phone number.');
  if (channel === 'Email' && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(cleanRecipient)) throw new Error('Enter a valid test email address.');
  if (channel !== 'Email' && cleanRecipient.replace(/[^0-9]/g, '').length < 7) throw new Error('Enter a valid test phone number with country code.');
  const flags = await FeatureFlagsRepository.getFlags();
  const enabled = channel === 'Email' ? flags.enableEmailAlerts === true : channel === 'WhatsApp' ? flags.enableWhatsAppAlerts === true : flags.enableSmsAlerts === true;
  if (!enabled) throw new Error(channel + ' global communication switch is OFF.');
  cleanProvider(channel, provider);
  const testUser = channel === 'Email' ? { email: cleanRecipient } : { phone: cleanRecipient };
  return sendOne(testUser, channel, 'Transactional Message Center Test', cleanMessage, 'transactional-test:' + randomUUID(), provider);
}

export async function sendConfiguredTransactionalEvent(user: any, eventId: string, vars: { message: string; subject?: string; eventKey?: string; allowedChannels?: TransactionalChannel[]; quotaFeatureId?: 'email_alerts' | 'whatsapp_alerts' | 'sms_alerts' }): Promise<any> {
  const config = await getTransactionalMessageConfig();
  const definition = TRANSACTIONAL_EVENT_DEFINITIONS.find(event => event.id === eventId);
  const event = config.events[eventId];
  if (!definition || !config.masterEnabled || !event?.enabled) return { ok: false, skipped: true, reason: 'Transactional event is disabled.' };
  const configuredChannels = (event.channels || []) as TransactionalChannel[];
  const eventChannels = vars.allowedChannels
    ? configuredChannels.filter((channel: TransactionalChannel) => vars.allowedChannels!.includes(channel))
    : configuredChannels;
  if (!eventChannels.length) return { ok: false, skipped: true, reason: 'No allowed channels are enabled for this transactional event.' };
  const userId = String(user?.id || '').trim();
  if (!userId) return { ok: false, skipped: true, reason: 'Transactional recipient account ID is missing.' };
  await ensureTransactionalIndexes();
  const eventKey = String(vars.eventKey || 'default').trim().slice(0, 120);
  const messageId = 'event:' + eventId + ':' + eventKey + ':' + userId;
  const db = await getMongoDb();
  const jobs = db.collection('transactional_message_jobs');
  const createdAt = new Date().toISOString();
  try {
    await jobs.insertOne({
      id: messageId, title: String(vars.subject || event.subject || definition.label).slice(0, 160),
      purpose: definition.purpose, channels: eventChannels, providers: event.providers,
      selectedUserIds: [userId], status: 'Processing', scheduledAt: createdAt,
      createdAt, createdBy: 'System Event: ' + eventId,
      sentCount: 0, failedCount: 0, pendingCount: 0, deliveredCount: 0, skippedCount: 0,
      eventId, eventKey
    });
  } catch (error: any) {
    if (error?.code === 11000) return { ok: true, skipped: true, reason: 'This transactional event was already processed for this recipient.' };
    throw error;
  }

  const flags = await FeatureFlagsRepository.getFlags();
  const readiness = await getCommunicationChannelReadiness();
  const results: any[] = [];
  let sent = 0, failed = 0, pending = 0, skipped = 0;
  for (const channel of eventChannels) {
    const enabled = channel === 'Email' ? flags.enableEmailAlerts === true : channel === 'WhatsApp' ? flags.enableWhatsAppAlerts === true : flags.enableSmsAlerts === true;
    const ready = channel === 'Email' ? readiness.email.ready : channel === 'WhatsApp' ? readiness.whatsapp.ready : readiness.sms.ready;
    const contact = channel === 'Email' ? String(user.email || '').trim() : String(user.phone || user.phoneNumber || '').trim();
    const idempotencyKey = 'transactional-event:' + eventId + ':' + eventKey + ':' + userId + ':' + channel;
    const logRow = {
      messageId, userId, channel, purpose: definition.purpose,
      title: vars.subject || event.subject,
      idempotencyKey,
      recipientMasked: channel === 'Email'
        ? (contact.includes('@') ? contact.slice(0, 2) + '***@' + contact.split('@')[1] : 'email')
        : (contact.length > 4 ? '***' + contact.slice(-4) : 'phone'),
      status: 'Processing', provider: 'pending', createdAt
    };
    try {
      await db.collection('transactional_message_logs').insertOne(logRow);
    } catch (error: any) {
      if (error?.code === 11000) {
        skipped++;
        results.push({ ok: true, skipped: true, reason: 'This transactional channel event was already processed.' });
        continue;
      }
      throw error;
    }

    if (!enabled || !ready || !contact) {
      skipped++;
      const reason = !enabled ? channel + ' global switch is OFF.' : !ready ? 'Selected gateway is not ready.' : 'Recipient contact is missing.';
      await db.collection('transactional_message_logs').updateOne(
        { messageId, userId, channel },
        { $set: { status: 'Skipped', provider: 'readiness', error: reason, updatedAt: new Date().toISOString() } }
      );
      results.push({ ok: false, skipped: true, reason });
      continue;
    }

    let quotaReservation: { ok: boolean; reason: string; month: string } | null = null;
    let quotaRepository: any = null;
    const quotaFeatureId = vars.quotaFeatureId;
    const quotaEventId = quotaFeatureId ? 'transactional-expiry:' + userId + ':' + eventKey + ':' + channel : '';
    try {
      if (quotaFeatureId) {
        const module = await import('../db/repositories/SubscriptionUsageRepository');
        quotaRepository = module.SubscriptionUsageRepository;
        quotaReservation = await quotaRepository.reserveMessageQuota(userId, quotaFeatureId, quotaEventId);
        if (!quotaReservation.ok) {
          const reason = quotaReservation.reason === 'quota_exhausted'
            ? 'Subscription message quota is exhausted.'
            : quotaReservation.reason === 'already_processed'
              ? 'This subscription reminder was already counted or processed.'
              : 'Subscription message entitlement is unavailable.';
          skipped++;
          await db.collection('transactional_message_logs').updateOne(
            { messageId, userId, channel },
            { $set: { status: 'Skipped', provider: 'subscription-quota', error: reason, updatedAt: new Date().toISOString() } }
          );
          results.push({ ok: false, skipped: true, reason });
          continue;
        }
      }
      const delivery = await sendOne(
        user, channel,
        renderTemplate(event.subject || vars.subject || definition.label, user, vars.message),
        renderTemplate(event.body, user, vars.message),
        idempotencyKey,
        event.providers[channel] || 'system'
      );
      const accepted = delivery.ok === true;
      const status = delivery.queued ? 'Pending' : accepted ? 'Sent' : 'Failed';
      if (status === 'Sent') sent++; else if (status === 'Pending') pending++; else failed++;
      await db.collection('transactional_message_logs').updateOne(
        { messageId, userId, channel },
        { $set: { status, provider: delivery.provider, providerMessageId: delivery.provider === 'android-assisted' ? null : delivery.messageId, error: delivery.error || null, updatedAt: new Date().toISOString() } }
      );
      if (quotaRepository && quotaReservation?.ok && quotaFeatureId) {
        try {
          await quotaRepository.logMessageDelivery({
            eventId: quotaEventId, userId, featureId: quotaFeatureId,
            channel: channel.toLowerCase(), provider: String(delivery.provider || 'disabled'),
            status: delivery.queued ? 'QUEUED' : accepted ? 'SENT' : 'FAILED'
          });
        } catch (logError: any) {
          console.error('[Transactional Message Center] Could not persist expiry quota delivery log:', logError?.message || logError);
        }
        if (accepted) {
          const completed = await quotaRepository.completeMessageQuota(userId, quotaFeatureId, quotaEventId);
          if (!completed) console.error('[Transactional Message Center] Accepted expiry reminder needs quota reconciliation:', quotaEventId);
        } else {
          await quotaRepository.releaseMessageQuota(userId, quotaFeatureId, quotaEventId, quotaReservation.month);
        }
      }
      results.push(delivery);
    } catch (deliveryError: any) {
      if (quotaRepository && quotaReservation?.ok) {
        await quotaRepository.releaseMessageQuota(userId, vars.quotaFeatureId!, quotaEventId, quotaReservation.month).catch((quotaError: any) => {
          console.error('[Transactional Message Center] Could not release expiry quota reservation:', quotaError?.message || quotaError);
        });
      }
      failed++;
      const error = String(deliveryError?.message || 'Transactional event delivery failed.').slice(0, 300);
      await db.collection('transactional_message_logs').updateOne(
        { messageId, userId, channel },
        { $set: { status: 'Failed', provider: 'delivery', error, updatedAt: new Date().toISOString() } }
      );
      results.push({ ok: false, error });
    }
  }
  const status = failed > 0 ? (sent + pending > 0 ? 'Partially Sent' : 'Failed') : pending > 0 ? (sent > 0 ? 'Partially Sent' : 'Pending') : skipped > 0 ? (sent > 0 ? 'Partially Sent' : 'Skipped') : 'Sent';
  await jobs.updateOne({ id: messageId }, { $set: {
    status, sentCount: sent, failedCount: failed, pendingCount: pending,
    skippedCount: skipped, completedAt: new Date().toISOString()
  } });
  return { ok: sent + pending > 0, status, results, messageId };
}
