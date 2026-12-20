import { Router } from 'express';
import { getMongoDb, isMongoConfigured } from '../db/mongodb';
import { requireAdminPermission } from '../auth/authManager';

export const centralHistoryRouter = Router();

type HistoryRow = {
  id: string;
  source: string;
  type: string;
  title: string;
  channel: string;
  provider: string;
  status: string;
  userId?: string;
  recipient?: string;
  createdAt: string;
  updatedAt?: string;
  relatedId?: string;
  attempts?: number;
  failureReason?: string;
  amount?: number;
  currency?: string;
};

function text(value: unknown, max = 180): string {
  return String(value ?? '').trim().slice(0, max);
}
function maskRecipient(value: unknown): string {
  const raw = text(value, 254);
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
  const candidate = row?.createdAt || row?.timestamp || row?.scheduledAt || row?.lastAttemptAt || row?.updatedAt;
  if (candidate instanceof Date) return candidate.toISOString();
  const raw = text(candidate, 80);
  return Number.isFinite(Date.parse(raw)) ? new Date(raw).toISOString() : '';
}
function row(input: Partial<HistoryRow>): HistoryRow {
  return {
    id: text(input.id, 240) || 'unknown',
    source: text(input.source, 60) || 'Other',
    type: text(input.type, 100) || 'Activity',
    title: text(input.title, 200) || 'Activity record',
    channel: text(input.channel, 40) || '—',
    provider: text(input.provider, 80) || '—',
    status: text(input.status, 60) || 'Unknown',
    ...(input.userId ? { userId: text(input.userId, 120) } : {}),
    ...(input.recipient ? { recipient: maskRecipient(input.recipient) } : {}),
    createdAt: text(input.createdAt, 80),
    ...(input.updatedAt ? { updatedAt: text(input.updatedAt, 80) } : {}),
    ...(input.relatedId ? { relatedId: text(input.relatedId, 240) } : {}),
    ...(Number.isFinite(Number(input.attempts)) ? { attempts: Number(input.attempts) } : {}),
    ...(input.failureReason ? { failureReason: text(input.failureReason, 300) } : {}),
    ...(Number.isFinite(Number(input.amount)) ? { amount: Number(input.amount) } : {}),
    ...(input.currency ? { currency: text(input.currency, 12) } : {})
  };
}

async function readRecent(db: any, collectionName: string, limit: number, projection: Record<string, number>, sortField = 'createdAt'): Promise<any[]> {
  try {
    return await db.collection(collectionName)
      .find({}, { projection, maxTimeMS: 8000 })
      .sort({ [sortField]: -1, _id: -1 })
      .limit(limit)
      .toArray();
  } catch (error: any) {
    console.warn('[CentralHistory] Source read failed:', collectionName, error?.message || error);
    return [];
  }
}

/**
 * Read-only first-stage history view. Existing source collections remain authoritative;
 * this endpoint does not mutate, migrate, delete, or retry any delivery.
 */
centralHistoryRouter.get('/', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable; central history requires MongoDB.' });
  const limit = Math.min(200, Math.max(10, Math.floor(Number(req.query.limit) || 100)));
  try {
    const db = await getMongoDb();
    const sources = await Promise.all([
      readRecent(db, 'broadcast_campaigns', limit, { _id: 0, id: 1, title: 1, channel: 1, targetAudience: 1, status: 1, createdAt: 1, updatedAt: 1, recipientsCount: 1 }),
      readRecent(db, 'broadcast_campaign_recipients', limit, { _id: 0, id: 1, campaignId: 1, subscriberId: 1, recipientName: 1, channel: 1, status: 1, contactMask: 1, providerMessageId: 1, failureReason: 1, attempts: 1, createdAt: 1, updatedAt: 1, lastAttemptAt: 1 }, 'updatedAt'),
      readRecent(db, 'transactional_message_jobs', limit, { _id: 0, id: 1, title: 1, purpose: 1, channels: 1, status: 1, createdAt: 1, updatedAt: 1, scheduledAt: 1, sentCount: 1, deliveredCount: 1, failedCount: 1, pendingCount: 1 }),
      readRecent(db, 'transactional_message_logs', limit, { _id: 0, messageId: 1, userId: 1, channel: 1, purpose: 1, title: 1, status: 1, provider: 1, recipientMasked: 1, error: 1, createdAt: 1, updatedAt: 1, idempotencyKey: 1 }, 'createdAt'),
      readRecent(db, 'subscription_message_delivery_logs', limit, { _id: 0, eventId: 1, userId: 1, featureId: 1, channel: 1, provider: 1, status: 1, attempts: 1, createdAt: 1, lastAttemptAt: 1 }, 'lastAttemptAt'),
      readRecent(db, 'android_sms_queue', limit, { _id: 1, idempotencyKey: 1, to: 1, status: 1, provider: 1, attempts: 1, createdAt: 1, updatedAt: 1, scheduledAt: 1, completedAt: 1, error: 1, deliveryStatus: 1, deliveredAt: 1 }, 'createdAt'),
      readRecent(db, 'unified_notification_deliveries', limit, { _id: 0, id: 1, scheduleId: 1, eventId: 1, userId: 1, channel: 1, provider: 1, status: 1, attempts: 1, createdAt: 1, updatedAt: 1, error: 1 }, 'createdAt'),
      readRecent(db, 'notifications', limit, { _id: 0, id: 1, userId: 1, title: 1, type: 1, channel: 1, recipient: 1, createdAt: 1, eventId: 1, metadata: 1 }),
      readRecent(db, 'transactions', limit, { _id: 0, id: 1, transactionId: 1, userId: 1, type: 1, itemName: 1, description: 1, status: 1, amount: 1, currency: 1, paymentMethod: 1, createdAt: 1, updatedAt: 1, subscriptionId: 1, packageName: 1 }),
      readRecent(db, 'audit_logs', limit, { _id: 0, id: 1, user: 1, role: 1, action: 1, target: 1, status: 1, timestamp: 1, details: 1 }, 'timestamp')
    ]);

    const [campaigns, recipients, txJobs, txLogs, subscriptionLogs, smsQueue, scheduledDeliveries, notifications, payments, auditLogs] = sources;
    const rows: HistoryRow[] = [];

    for (const item of campaigns) rows.push(row({ id: item.id, source: 'Broadcast Campaign', type: 'Campaign', title: item.title, channel: item.channel, status: item.status, createdAt: dateOf(item), updatedAt: item.updatedAt, relatedId: item.id }));
    for (const item of recipients) rows.push(row({ id: item.id, source: 'Broadcast Recipient', type: 'Recipient delivery', title: item.recipientName || 'Campaign recipient', channel: item.channel, status: item.status, userId: item.subscriberId, recipient: item.contactMask, provider: item.providerMessageId ? 'Provider reference saved' : '—', createdAt: dateOf(item), updatedAt: item.updatedAt, relatedId: item.campaignId, attempts: item.attempts, failureReason: item.failureReason }));
    for (const item of txJobs) rows.push(row({ id: item.id, source: 'Transactional Job', type: item.purpose || 'Transactional', title: item.title, channel: Array.isArray(item.channels) ? item.channels.join(', ') : '', status: item.status, createdAt: dateOf(item), updatedAt: item.updatedAt, relatedId: item.id, attempts: Number(item.sentCount || 0) + Number(item.failedCount || 0) }));
    for (const item of txLogs) rows.push(row({ id: [item.messageId, item.userId, item.channel].join(':'), source: 'Transactional Delivery', type: item.purpose || 'Transactional delivery', title: item.title || 'Transactional message', channel: item.channel, provider: item.provider, status: item.status, userId: item.userId, recipient: item.recipientMasked, createdAt: dateOf(item), updatedAt: item.updatedAt, relatedId: item.messageId, failureReason: item.error }));
    for (const item of subscriptionLogs) rows.push(row({ id: [item.eventId, item.channel].join(':'), source: 'Subscription Delivery', type: item.featureId || 'Subscription message', title: 'Subscription message delivery', channel: item.channel, provider: item.provider, status: item.status, userId: item.userId, createdAt: dateOf(item), updatedAt: item.lastAttemptAt, relatedId: item.eventId, attempts: item.attempts }));
    for (const item of smsQueue) rows.push(row({ id: item.idempotencyKey || item._id, source: 'Android SMS Queue', type: 'SMS gateway job', title: 'SMS gateway delivery', channel: 'SMS', provider: item.provider || 'Android SIM', status: item.deliveryStatus || item.status, recipient: item.to, createdAt: dateOf(item), updatedAt: item.updatedAt || item.completedAt, relatedId: item.idempotencyKey, attempts: item.attempts, failureReason: item.error }));
    for (const item of scheduledDeliveries) rows.push(row({ id: item.id || [item.scheduleId, item.eventId, item.userId, item.channel].join(':'), source: 'Scheduler Delivery', type: 'Scheduled notification', title: 'Scheduled notification delivery', channel: item.channel, provider: item.provider, status: item.status, userId: item.userId, createdAt: dateOf(item), updatedAt: item.updatedAt, relatedId: item.scheduleId || item.eventId, attempts: item.attempts, failureReason: item.error }));
    for (const item of notifications) rows.push(row({ id: item.id, source: 'In-App Notification', type: item.type || 'Notification', title: item.title, channel: item.channel || 'in-app', status: 'Created', userId: item.userId, recipient: item.recipient, createdAt: dateOf(item), relatedId: item.eventId }));
    for (const item of payments) rows.push(row({ id: item.id || item.transactionId, source: 'Payment Transaction', type: item.type || 'Payment', title: item.itemName || item.packageName || item.description || 'Payment transaction', channel: item.paymentMethod || '—', status: item.status, userId: item.userId, createdAt: dateOf(item), updatedAt: item.updatedAt, relatedId: item.transactionId || item.id, amount: item.amount, currency: item.currency }));
    for (const item of auditLogs) rows.push(row({ id: item.id, source: 'Admin Audit', type: item.role || 'Admin action', title: item.action || 'Administrative activity', channel: 'Admin', provider: 'Admin Audit Log', status: item.status || 'Unknown', userId: item.user, createdAt: dateOf(item), relatedId: item.target, failureReason: item.details?.description && String(item.status).toLowerCase() !== 'success' ? item.details.description : undefined }));

    rows.sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
    const query = text(req.query.q, 120).toLowerCase();
    const sourceFilter = text(req.query.source, 60).toLowerCase();
    const statusFilter = text(req.query.status, 60).toLowerCase();
    const fromRaw = text(req.query.from, 40);
    const toRaw = text(req.query.to, 40);
    const fromTime = fromRaw && Number.isFinite(Date.parse(fromRaw)) ? Date.parse(fromRaw) : null;
    const toTime = toRaw && Number.isFinite(Date.parse(toRaw)) ? Date.parse(toRaw) + (toRaw.length === 10 ? 86399999 : 0) : null;
    const filtered = rows.filter(item => {
      const itemTime = Date.parse(item.createdAt || '');
      return (!sourceFilter || item.source.toLowerCase() === sourceFilter) &&
        (!statusFilter || item.status.toLowerCase() === statusFilter) &&
        (fromTime === null || (Number.isFinite(itemTime) && itemTime >= fromTime)) &&
        (toTime === null || (Number.isFinite(itemTime) && itemTime <= toTime)) &&
        (!query || [item.id, item.title, item.type, item.source, item.channel, item.provider, item.status, item.userId, item.relatedId].join(' ').toLowerCase().includes(query));
    });
    const counts = {
      total: filtered.length,
      delivered: filtered.filter(item => item.status.toLowerCase() === 'delivered').length,
      sent: filtered.filter(item => ['sent', 'provider accepted'].includes(item.status.toLowerCase())).length,
      pending: filtered.filter(item => ['pending', 'queued', 'processing', 'dispatching', 'waitingforprovider'].includes(item.status.toLowerCase())).length,
      failed: filtered.filter(item => ['failed', 'delivery_failed', 'submission_failed'].includes(item.status.toLowerCase())).length,
      skipped: filtered.filter(item => item.status.toLowerCase() === 'skipped').length
    };
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ success: true, rows: filtered.slice(0, 500), counts, sources: ['Broadcast Campaign', 'Broadcast Recipient', 'Transactional Job', 'Transactional Delivery', 'Subscription Delivery', 'Android SMS Queue', 'Scheduler Delivery', 'In-App Notification', 'Payment Transaction', 'Admin Audit'], sourceReadLimit: limit, readOnly: true });
  } catch (error: any) {
    console.error('[CentralHistory] Could not load central history:', error?.message || error);
    return res.status(503).json({ success: false, message: 'Central history is temporarily unavailable.' });
  }
});
