import { Router } from 'express';
import { getMongoDb, isMongoConfigured } from '../db/mongodb';
import { requireAdminPermission } from '../auth/authManager';
import { isSyntheticDemoSubscriber } from '../db/repositories/SubscriberRepository';
import { FeeLogRepository } from '../db/repositories/FeeLogRepository';

export const centralHistoryRouter = Router();

type HistoryRow = {
  id: string; source: string; type: string; title: string; channel: string; provider: string;
  status: string; userId?: string; recipient?: string; createdAt: string; updatedAt?: string;
  relatedId?: string; attempts?: number; failureReason?: string; amount?: number; currency?: string;
  details?: Record<string, string | number | boolean>;
};
type SourceResult = { name: string; rows: any[]; ok: boolean; error?: string; capped?: boolean };

function safeText(value: unknown, max = 180): string {
  return String(value ?? '').trim().slice(0, max);
}
function maskRecipient(value: unknown): string {
  const raw = safeText(value, 254);
  if (!raw) return '';
  if (raw.startsWith('***')) return raw.slice(0, 40);
  if (raw.includes('@')) {
    const [name, domain] = raw.split('@');
    return (name.length <= 2 ? name[0] || '*' : name.slice(0, 2)) + '***@' + domain;
  }
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 4 ? '***' + digits.slice(-4) : 'Hidden';
}
function dateOf(row: any): string {
  const candidate = row?.createdAt || row?.subscribedAt || row?.timestamp || row?.scheduledAt || row?.lastAttemptAt || row?.updatedAt || row?.completedAt || row?.deliveredAt;
  if (candidate instanceof Date) return candidate.toISOString();
  const raw = safeText(candidate, 80);
  if (!raw) return '';
  // Fee Log legacy timestamps may include the literal Pakistan timezone suffix.
  const parseable = /\sPKT$/i.test(raw)
    ? raw.replace(/\sPKT$/i, '+05:00').replace(' ', 'T')
    : raw;
  const parsed = Date.parse(parseable);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : '';
}
function safeFailure(value: unknown): string {
  return safeText(value, 300)
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email masked]')
    .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, '[phone masked]');
}
function normalizeStatus(value: unknown): string {
  const raw = safeText(value, 60).replace(/[\s-]+/g, '_').toLowerCase();
  const aliases: Record<string, string> = {
    delivered: 'Delivered', delivery_success: 'Delivered', success: 'Sent', sent: 'Sent',
    accepted: 'Sent', provider_accepted: 'Sent', queued: 'Queued', pending: 'Pending',
    processing: 'Processing', dispatching: 'Dispatching', waitingforprovider: 'WaitingForProvider',
    waiting_for_provider: 'WaitingForProvider', waiting_event: 'Waiting_Event', failed: 'Failed', delivery_failed: 'Failed',
    submission_failed: 'Failed', error: 'Failed', skipped: 'Skipped', cancelled: 'Cancelled',
    canceled: 'Cancelled', created: 'Created', partially_sent: 'Partially Sent'
  };
  return aliases[raw] || (raw ? raw.replace(/\b\w/g, c => c.toUpperCase()).replace(/_/g, ' ') : 'Unknown');
}
function normalizePaymentStatus(value: unknown): string {
  const raw = safeText(value, 60).replace(/[\s-]+/g, '_').toLowerCase();
  const aliases: Record<string, string> = {
    success: 'Success', approved: 'Success', pending: 'Pending', failed: 'Failed', rejected: 'Failed',
    verifying: 'Verifying', verification_uncertain: 'VerificationUncertain', verificationuncertain: 'VerificationUncertain', cancelled: 'Cancelled', canceled: 'Cancelled'
  };
  return aliases[raw] || (raw ? raw.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : 'Unknown');
}

function row(input: Partial<HistoryRow>): HistoryRow {
  return {
    id: safeText(input.id, 240) || 'unknown',
    source: safeText(input.source, 60) || 'Other',
    type: safeText(input.type, 100) || 'Activity',
    title: safeText(input.title, 200) || 'Activity record',
    channel: safeText(input.channel, 60) || '—',
    provider: safeText(input.provider, 80) || '—',
    status: input.source === 'Payment Transaction' ? normalizePaymentStatus(input.status) : normalizeStatus(input.status),
    ...(input.userId ? { userId: safeText(input.userId, 120) } : {}),
    ...(input.recipient ? { recipient: maskRecipient(input.recipient) } : {}),
    createdAt: safeText(input.createdAt, 80),
    ...(input.updatedAt ? { updatedAt: safeText(input.updatedAt, 80) } : {}),
    ...(input.relatedId ? { relatedId: safeText(input.relatedId, 240) } : {}),
    ...(Number.isFinite(Number(input.attempts)) ? { attempts: Number(input.attempts) } : {}),
    ...(input.failureReason ? { failureReason: safeFailure(input.failureReason) } : {}),
    ...(Number.isFinite(Number(input.amount)) ? { amount: Number(input.amount) } : {}),
    ...(input.currency ? { currency: safeText(input.currency, 12) } : {}),
    ...(input.details ? { details: Object.fromEntries(Object.entries(input.details).filter(([, value]) => value !== undefined && value !== null && value !== '').slice(0, 24).map(([key, value]) => [safeText(key, 60), typeof value === 'number' || typeof value === 'boolean' ? value : safeText(value, 240)])) } : {})
  };
}

async function readRecent(db: any, name: string, limit: number, projection: Record<string, number>, sortField = 'createdAt', dateFilter: Record<string, any> = {}): Promise<SourceResult> {
  try {
    const rows = await db.collection(name).find(dateFilter, { projection, maxTimeMS: 8000 })
      .sort({ [sortField]: -1, _id: -1 }).limit(limit + 1).toArray();
    return { name, rows: rows.slice(0, limit), ok: true, capped: rows.length > limit };
  } catch (error: any) {
    console.warn('[CentralHistory] Source read failed:', name, error?.message || error);
    return { name, rows: [], ok: false, error: 'Source temporarily unavailable' };
  }
}

centralHistoryRouter.get('/', requireAdminPermission('settings.manage'), async (req, res) => {
  const limit = Math.min(100, Math.max(10, Math.floor(Number(req.query.limit) || 25)));
  const page = Math.min(10000, Math.max(1, Math.floor(Number(req.query.page) || 1)));
  // Fetch enough recent candidates from every source to construct a globally sorted page.
  // The explicit cap and partial-data metadata prevent the UI from claiming an unlimited archive.
  const candidateLimit = Math.min(5000, Math.max(250, page * limit + limit));
  try {
    const specs = [
      ['Broadcast Campaign', 'broadcast_campaigns', { _id: 1, id: 1, title: 1, channel: 1, status: 1, createdAt: 1, updatedAt: 1, audience: 1, totalRecipients: 1, sentCount: 1, deliveredCount: 1, failedCount: 1, scheduledAt: 1, completedAt: 1 }],
      ['Broadcast Recipient', 'broadcast_campaign_recipients', { _id: 1, id: 1, campaignId: 1, subscriberId: 1, recipientName: 1, channel: 1, status: 1, contactMask: 1, providerMessageId: 1, failureReason: 1, attempts: 1, createdAt: 1, updatedAt: 1, lastAttemptAt: 1, deliveredAt: 1, error: 1, deliveryStatus: 1 }],
      ['Transactional Job', 'transactional_message_jobs', { _id: 1, id: 1, title: 1, purpose: 1, channels: 1, status: 1, createdAt: 1, updatedAt: 1, scheduledAt: 1, sentCount: 1, deliveredCount: 1, failedCount: 1, audience: 1, startedAt: 1, completedAt: 1 }],
      ['Transactional Delivery', 'transactional_message_logs', { _id: 1, messageId: 1, userId: 1, channel: 1, purpose: 1, title: 1, status: 1, provider: 1, recipientMasked: 1, error: 1, createdAt: 1, updatedAt: 1, deliveredAt: 1, providerMessageId: 1, attempts: 1 }, 'createdAt'],
      ['Subscription Delivery', 'subscription_message_delivery_logs', { _id: 1, eventId: 1, userId: 1, featureId: 1, channel: 1, provider: 1, status: 1, attempts: 1, createdAt: 1, lastAttemptAt: 1, error: 1, deliveredAt: 1 }],
      ['Subscription', 'subscribers', { _id: 1, id: 1, userId: 1, name: 1, email: 1, phone: 1, plan: 1, paymentMethod: 1, amountPaid: 1, currency: 1, status: 1, subscribedAt: 1, expiryDate: 1, whatsappEnabled: 1, emailEnabled: 1, smsEnabled: 1, paymentTransactionId: 1, transactionRef: 1, updatedAt: 1, isDemo: 1, isSynthetic: 1 }, 'subscribedAt'],
      ['Android SMS Queue', 'android_sms_queue', { _id: 1, id: 1, idempotencyKey: 1, to: 1, status: 1, provider: 1, attempts: 1, createdAt: 1, updatedAt: 1, scheduledAt: 1, completedAt: 1, error: 1, deliveryStatus: 1, deliveredAt: 1, lastRetryAt: 1, recipientMasked: 1, messagePreview: 1, deliveryError: 1, providerMessageId: 1 }],
      ['Scheduler', 'unified_notification_schedules', { _id: 1, id: 1, title: 1, category: 1, channels: 1, status: 1, enabled: 1, eventKey: 1, scheduledAt: 1, nextRunAt: 1, timezone: 1, frequency: 1, runCount: 1, retryCount: 1, lastRunAt: 1, updatedAt: 1, createdAt: 1, lastResult: 1, parentScheduleId: 1 }],
      ['Scheduler Delivery', 'unified_notification_deliveries', { _id: 1, id: 1, scheduleId: 1, eventId: 1, userId: 1, channel: 1, provider: 1, status: 1, attempts: 1, createdAt: 1, updatedAt: 1, error: 1, deliveredAt: 1, scheduledAt: 1, purpose: 1 }],
      ['In-App Notification', 'notifications', { _id: 1, id: 1, userId: 1, title: 1, type: 1, channel: 1, recipient: 1, createdAt: 1, eventId: 1, message: 1, body: 1, readAt: 1 }],
      ['Payment Transaction', 'transactions', { _id: 1, id: 1, transactionId: 1, userId: 1, userName: 1, type: 1, itemName: 1, description: 1, status: 1, amount: 1, currency: 1, paymentMethod: 1, senderName: 1, createdAt: 1, updatedAt: 1, subscriptionId: 1, packageName: 1, gateway: 1, gatewayTransactionId: 1, paymentReference: 1, failureReason: 1, hasProofScreenshot: 1, paymentResubmissionAllowed: 1, rejectionReason: 1, verifiedAt: 1, walletMutationState: 1 }],
      ['Admin Audit', 'audit_logs', { _id: 1, id: 1, user: 1, role: 1, action: 1, target: 1, status: 1, timestamp: 1, details: 1, ip: 1, ipAddress: 1 }, 'timestamp']
    ] as Array<[string, string, Record<string, number>, string?]>;
    const fromRaw = safeText(req.query.from, 40);
    const toRaw = safeText(req.query.to, 40);
    const fromTime = fromRaw && Number.isFinite(Date.parse(fromRaw)) ? Date.parse(fromRaw) : null;
    const toTime = toRaw && Number.isFinite(Date.parse(toRaw)) ? Date.parse(toRaw) + (toRaw.length === 10 ? 86399999 : 0) : null;
    if ((fromRaw && fromTime === null) || (toRaw && toTime === null)) {
      return res.status(400).json({ success: false, message: 'Invalid date filter. Use YYYY-MM-DD or a valid ISO date.' });
    }
    if (fromTime !== null && toTime !== null && fromTime > toTime) {
      return res.status(400).json({ success: false, message: 'The From date must be earlier than or equal to the To date.' });
    }
    if (!isMongoConfigured()) {
      return res.status(503).json({ success: false, message: 'Database unavailable; central history requires MongoDB.' });
    }
    const db = await getMongoDb();
    const buildDateFilter = (field: string) => {
      if (fromTime === null && toTime === null) return {};
      const dateCondition: Record<string, Date> = {};
      const stringCondition: Record<string, string> = {};
      const legacyStringCondition: Record<string, string> = {};
      if (fromTime !== null) {
        dateCondition.$gte = new Date(fromTime);
        stringCondition.$gte = new Date(fromTime).toISOString();
        legacyStringCondition.$gte = new Date(fromTime).toISOString().replace('T', ' ').slice(0, 16);
      }
      if (toTime !== null) {
        dateCondition.$lte = new Date(toTime);
        stringCondition.$lte = new Date(toTime).toISOString();
        legacyStringCondition.$lte = new Date(toTime).toISOString().replace('T', ' ').slice(0, 16);
      }
      return { $or: [{ [field]: dateCondition }, { [field]: stringCondition }, { [field]: legacyStringCondition }] };
    };
    const results: SourceResult[] = await Promise.all(specs.map(spec => readRecent(db, spec[1], candidateLimit, spec[2], spec[3] || 'createdAt', buildDateFilter(spec[3] || 'createdAt'))));
    // Reuse the authoritative FeeLogRepository so archived entries stay hidden and
    // transaction-backed fee rows are deduplicated exactly as in the original Fee Log screen.
    try {
      // Read one extra record so the UI can truthfully report when the per-source cap is reached.
      const feeLogs = await FeeLogRepository.getAllFeeLogs(candidateLimit + 1);
      const filteredFeeLogs = feeLogs.filter(item => {
        const timestamp = Date.parse(dateOf({ createdAt: item.dateTime }));
        return (fromTime === null || (Number.isFinite(timestamp) && timestamp >= fromTime)) &&
          (toTime === null || (Number.isFinite(timestamp) && timestamp <= toTime));
      });
      results.push({ name: 'fee_logs', rows: filteredFeeLogs.slice(0, candidateLimit), ok: true, capped: Boolean((feeLogs as any).capped) || feeLogs.length > candidateLimit });
    } catch (feeLogError: any) {
      console.warn('[CentralHistory] Fee Log source read failed:', feeLogError?.message || feeLogError);
      results.push({ name: 'fee_logs', rows: [], ok: false, error: 'Fee Log source temporarily unavailable' });
    }
    // Keep large receipt image payloads out of the history list. Fetch only the IDs
    // that have a stored proof image, then lazy-load the image through /transactions/:id/proof.
    const proofTransactionIds = new Set<string>();
    try {
      const proofRows = await db.collection('transactions').find(
        { $and: [buildDateFilter('createdAt'), { proofScreenshotUrl: { $type: 'string', $ne: '' } }] },
        { projection: { _id: 1, id: 1 }, maxTimeMS: 8000 }
      ).sort({ createdAt: -1, _id: -1 }).limit(candidateLimit).toArray();
      for (const proofRow of proofRows) proofTransactionIds.add(String(proofRow.id || proofRow._id));
    } catch (proofError: any) {
      console.warn('[CentralHistory] Could not inspect payment proof availability:', proofError?.message || proofError);
    }
    const byName = new Map(results.map(result => [result.name, result]));
    const rows: HistoryRow[] = [];
    const add = (items: any[], mapper: (item: any) => HistoryRow) => {
      for (const item of items) rows.push(mapper(item));
    };
    add(byName.get('fee_logs')?.rows || [], x => row({ id: x.id, source: 'Fee Log', type: 'Job posting fee', title: x.jobTitle || 'Job Posting', channel: 'Payment record', provider: x.paymentMethod, status: x.status, userId: x.userId, recipient: x.userEmail, createdAt: dateOf({ createdAt: x.dateTime }), relatedId: x.id, amount: x.amount, currency: x.currency, details: { userName: x.userName, paymentMethod: x.paymentMethod, authoritativeRecord: true } }));
    add( byName.get('broadcast_campaigns')!.rows, x => row({ id: x.id || x._id, source: 'Broadcast Campaign', type: 'Campaign', title: x.title, channel: x.channel, status: x.status, createdAt: dateOf(x), updatedAt: x.updatedAt, relatedId: x.id || x._id, details: { audience: x.audience, totalRecipients: x.totalRecipients, sentCount: x.sentCount, deliveredCount: x.deliveredCount, failedCount: x.failedCount, scheduledAt: x.scheduledAt, completedAt: x.completedAt } }));
    add( byName.get('broadcast_campaign_recipients')!.rows, x => row({ id: x.id || x._id, source: 'Broadcast Recipient', type: 'Recipient delivery', title: x.recipientName || 'Campaign recipient', channel: x.channel, status: x.status, userId: x.subscriberId, recipient: x.contactMask, provider: x.providerMessageId ? 'Provider reference saved' : '—', createdAt: dateOf(x), updatedAt: x.updatedAt, relatedId: x.campaignId, attempts: x.attempts, failureReason: x.failureReason || x.error, details: { deliveryStatus: x.deliveryStatus, providerMessageId: x.providerMessageId, attempts: x.attempts, lastAttemptAt: x.lastAttemptAt, deliveredAt: x.deliveredAt } }));
    add( byName.get('transactional_message_jobs')!.rows, x => row({ id: x.id || x._id, source: 'Transactional Job', type: x.purpose || 'Transactional', title: x.title, channel: Array.isArray(x.channels) ? x.channels.join(', ') : '', status: x.status, createdAt: dateOf(x), updatedAt: x.updatedAt, relatedId: x.id || x._id, attempts: Number(x.sentCount || 0) + Number(x.failedCount || 0), details: { audience: x.audience, sentCount: x.sentCount, deliveredCount: x.deliveredCount, failedCount: x.failedCount, scheduledAt: x.scheduledAt, startedAt: x.startedAt, completedAt: x.completedAt } }));
    add( byName.get('transactional_message_logs')!.rows, x => row({ id: x.id || x._id || [x.messageId, x.userId, x.channel].join(':'), source: 'Transactional Delivery', type: x.purpose || 'Transactional delivery', title: x.title || 'Transactional message', channel: x.channel, provider: x.provider, status: x.status, userId: x.userId, recipient: x.recipientMasked, createdAt: dateOf(x), updatedAt: x.updatedAt, relatedId: x.messageId, failureReason: x.error, attempts: x.attempts, details: { messageId: x.messageId, purpose: x.purpose, providerMessageId: x.providerMessageId, deliveredAt: x.deliveredAt } }));
    add( byName.get('subscription_message_delivery_logs')!.rows, x => row({ id: x.id || x._id || [x.eventId, x.userId, x.channel].join(':'), source: 'Subscription Delivery', type: x.featureId || 'Subscription message', title: 'Subscription message delivery', channel: x.channel, provider: x.provider, status: x.status, userId: x.userId, createdAt: dateOf(x), updatedAt: x.lastAttemptAt, relatedId: x.eventId, attempts: x.attempts, failureReason: x.error, details: { eventId: x.eventId, featureId: x.featureId, lastAttemptAt: x.lastAttemptAt, deliveredAt: x.deliveredAt } }));
    add(byName.get('subscribers')!.rows.filter(x => !isSyntheticDemoSubscriber(x)), x => row({ id: x.id || x._id, source: 'Subscription', type: 'Subscriber entitlement', title: x.plan || 'Subscription', channel: 'Subscriber account', provider: x.paymentMethod || '—', status: x.status, userId: x.userId, recipient: x.email || x.phone, createdAt: dateOf(x), updatedAt: x.updatedAt, relatedId: x.paymentTransactionId || x.transactionRef, amount: x.amountPaid, currency: x.currency, details: { plan: x.plan, paymentMethod: x.paymentMethod, expiryDate: x.expiryDate, subscribedAt: x.subscribedAt, paymentTransactionId: x.paymentTransactionId, transactionRef: x.transactionRef, whatsappEnabled: x.whatsappEnabled, emailEnabled: x.emailEnabled, smsEnabled: x.smsEnabled } }));
    add( byName.get('android_sms_queue')!.rows, x => row({ id: x.id || x._id, source: 'Android SMS Queue', type: 'SMS gateway job', title: 'SMS gateway delivery', channel: 'SMS', provider: x.provider || 'Android SIM', status: x.status, recipient: x.recipientMasked || x.to, createdAt: dateOf(x), updatedAt: x.updatedAt || x.completedAt, relatedId: x.idempotencyKey, attempts: x.attempts, failureReason: x.error || x.deliveryError, details: { queueId: x.id || x._id, idempotencyKey: x.idempotencyKey, deliveryStatus: x.deliveryStatus, scheduledAt: x.scheduledAt, completedAt: x.completedAt, deliveredAt: x.deliveredAt, lastRetryAt: x.lastRetryAt, providerMessageId: x.providerMessageId, messagePreview: x.messagePreview } }));
    add( byName.get('unified_notification_schedules')!.rows.filter(x => !x.parentScheduleId), x => row({ id: x.id || x._id, source: 'Scheduler', type: x.eventKey ? 'Event-triggered schedule' : 'Scheduled notification', title: x.title || x.category || 'Notification schedule', channel: Array.isArray(x.channels) ? x.channels.join(', ') : '', status: x.status, createdAt: dateOf(x), updatedAt: x.updatedAt, relatedId: x.id || x._id, attempts: x.retryCount, details: { scheduleId: x.id || x._id, category: x.category, enabled: x.enabled, eventKey: x.eventKey, scheduledAt: x.scheduledAt, nextRunAt: x.nextRunAt, timezone: x.timezone, frequency: x.frequency, runCount: x.runCount, retryCount: x.retryCount, lastRunAt: x.lastRunAt, lastResult: x.lastResult } }));
    add( byName.get('unified_notification_deliveries')!.rows, x => row({ id: x.id || x._id || [x.scheduleId, x.eventId, x.userId, x.channel].join(':'), source: 'Scheduler Delivery', type: 'Scheduled notification', title: 'Scheduled notification delivery', channel: x.channel, provider: x.provider, status: x.status, userId: x.userId, createdAt: dateOf(x), updatedAt: x.updatedAt, relatedId: x.scheduleId || x.eventId, attempts: x.attempts, failureReason: x.error, details: { scheduleId: x.scheduleId, eventId: x.eventId, purpose: x.purpose, deliveredAt: x.deliveredAt, scheduledAt: x.scheduledAt } }));
    add( byName.get('notifications')!.rows, x => row({ id: x.id || x._id, source: 'In-App Notification', type: x.type || 'Notification', title: x.title, channel: x.channel || 'in-app', status: 'Created', userId: x.userId, recipient: x.recipient, createdAt: dateOf(x), relatedId: x.eventId, details: { eventId: x.eventId, readAt: x.readAt } }));
    add( byName.get('transactions')!.rows, x => row({ id: x.id || x._id, source: 'Payment Transaction', type: x.type || 'Payment', title: x.itemName || x.packageName || x.description || 'Payment transaction', channel: x.paymentMethod || '—', status: x.status, userId: x.userId, createdAt: dateOf(x), updatedAt: x.updatedAt, relatedId: x.transactionId || x.id, amount: x.amount, currency: x.currency, failureReason: x.failureReason, details: { transactionId: x.transactionId, transactionType: x.type, userName: x.userName, paymentMethod: x.paymentMethod, senderName: x.senderName, hasProofScreenshot: x.hasProofScreenshot === true || proofTransactionIds.has(String(x.id || x._id)), paymentResubmissionAllowed: x.paymentResubmissionAllowed === true, rejectionReason: x.rejectionReason, verifiedAt: x.verifiedAt, walletMutationState: x.walletMutationState, subscriptionId: x.subscriptionId, packageName: x.packageName, gateway: x.gateway, gatewayTransactionId: x.gatewayTransactionId, paymentReference: x.paymentReference } }));
    add( byName.get('audit_logs')!.rows, x => row({ id: x.id || x._id, source: 'Admin Audit', type: x.role || 'Admin action', title: x.action || 'Administrative activity', channel: 'Admin', provider: 'Admin Audit Log', status: x.status, userId: x.user, createdAt: dateOf(x), relatedId: x.target, failureReason: x.details?.description && String(x.status).toLowerCase() !== 'success' ? x.details.description : undefined, details: { actor: x.user, role: x.role, target: x.target, description: x.details?.description, category: x.details?.category, severity: x.details?.severity, source: x.details?.source } }));

    rows.sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '') || b.id.localeCompare(a.id));
    const query = safeText(req.query.q, 120).toLowerCase();
    const sourceFilter = safeText(req.query.source, 60).toLowerCase();
    const statusFilter = safeText(req.query.status, 60).toLowerCase();
    const filtered = rows.filter(item => {
      const itemTime = Date.parse(item.createdAt || '');
      return (!sourceFilter || item.source.toLowerCase() === sourceFilter) &&
        (!statusFilter || item.status.toLowerCase() === statusFilter) &&
        (fromTime === null || (Number.isFinite(itemTime) && itemTime >= fromTime)) &&
        (toTime === null || (Number.isFinite(itemTime) && itemTime <= toTime)) &&
        (!query || [item.id, item.title, item.type, item.source, item.channel, item.provider, item.status, item.userId, item.recipient, item.relatedId, item.failureReason].join(' ').toLowerCase().includes(query));
    });
    const offset = (page - 1) * limit;
    const sourceLabels: Record<string, string> = { fee_logs: 'Fee Log', subscribers: 'Subscription', broadcast_campaigns: 'Broadcast Campaign', broadcast_campaign_recipients: 'Broadcast Recipient', transactional_message_jobs: 'Transactional Job', transactional_message_logs: 'Transactional Delivery', subscription_message_delivery_logs: 'Subscription Delivery', android_sms_queue: 'Android SMS Queue', unified_notification_schedules: 'Scheduler', unified_notification_deliveries: 'Scheduler Delivery', notifications: 'In-App Notification', transactions: 'Payment Transaction', audit_logs: 'Admin Audit' };
    const sourceHealth = results.map(result => ({ source: sourceLabels[result.name] || result.name, status: result.ok ? (result.capped ? 'limited' : 'ok') : 'error', error: result.error || null, recordsRead: result.rows.length }));
    const limitedSources = sourceHealth.filter(item => item.status === 'limited').map(item => item.source);
    const counts = {
      total: filtered.length,
      delivered: filtered.filter(x => x.status === 'Delivered').length,
      sent: filtered.filter(x => x.status === 'Sent').length,
      approved: filtered.filter(x => x.source === 'Payment Transaction' && x.status === 'Success').length,
      review: filtered.filter(x => x.source === 'Payment Transaction' && ['Verifying', 'VerificationUncertain'].includes(x.status)).length,
      activeSubscriptions: filtered.filter(x => x.source === 'Subscription' && x.status === 'Active').length,
      expiringSubscriptions: filtered.filter(x => x.source === 'Subscription' && x.status === 'Expiring Soon').length,
      expiredSubscriptions: filtered.filter(x => x.source === 'Subscription' && x.status === 'Expired').length,
      feeLogs: filtered.filter(x => x.source === 'Fee Log').length,
      paidFees: filtered.filter(x => x.source === 'Fee Log' && x.status === 'Paid').length,
      pendingFees: filtered.filter(x => x.source === 'Fee Log' && x.status === 'Pending').length,
      failedFees: filtered.filter(x => x.source === 'Fee Log' && x.status === 'Failed').length,
      pending: filtered.filter(x => ['Pending', 'Queued', 'Processing', 'Dispatching', 'WaitingForProvider'].includes(x.status)).length,
      failed: filtered.filter(x => x.status === 'Failed').length,
      skipped: filtered.filter(x => x.status === 'Skipped').length
    };
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({
      success: true, rows: filtered.slice(offset, offset + limit), counts,
      pagination: { page, limit, totalCandidates: filtered.length, hasMore: offset + limit < filtered.length },
      sourceHealth, partial: sourceHealth.some(x => x.status !== 'ok'),
      warning: limitedSources.length ? 'Some sources reached the safe read cap. Narrow the date range or source filter for more reliable browsing.' : undefined,
      readOnly: true
    });
  } catch (error: any) {
    console.error('[CentralHistory] Could not load central history:', error?.message || error);
    return res.status(503).json({ success: false, message: 'Central history is temporarily unavailable.' });
  }
});
