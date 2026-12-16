import { Collection } from 'mongodb';
import * as crypto from 'crypto';
import { decryptSensitiveSmsPayload, encryptSensitiveSmsPayload } from '../../services/phoneOtpSecurity';
import { getMongoDb, isMongoConfigured } from '../mongodb';

export type BroadcastRecipientStatus =
  | 'WaitingForProvider'
  | 'Queued'
  | 'Sent'
  | 'Delivered'
  | 'Failed'
  | 'Skipped';

export interface BroadcastRecipientRecord {
  id: string;
  campaignId: string;
  subscriberId: string;
  recipientName?: string;
  channel: 'Email' | 'WhatsApp' | 'SMS';
  status: BroadcastRecipientStatus;
  contactMask?: string;
  customContactEncrypted?: { iv: string; tag: string; ciphertext: string };
  contactFingerprint?: string;
  providerMessageId?: string;
  failureReason?: string;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  lastAttemptAt?: string;
}

const COLLECTION = 'broadcast_campaign_recipients';
const indexesReady = new WeakSet<Collection<any>>();

function safeText(value: unknown, max = 300): string {
  return String(value ?? '').trim().slice(0, max);
}

export function getBroadcastContactFingerprint(contact: string, channel: 'Email' | 'WhatsApp' | 'SMS'): string {
  const normalized = channel === 'Email' ? String(contact || '').trim().toLowerCase() : String(contact || '').replace(/\\D/g, '');
  if (!normalized) return '';
  const secret = String(process.env.JWT_SECRET || process.env.AUTH_SECRET || process.env.ENCRYPTION_KEY || '');
  if (secret.length < 32) throw new Error('Contact deduplication unavailable: configure a 32-character JWT_SECRET, AUTH_SECRET, or ENCRYPTION_KEY.');
  return crypto.createHmac('sha256', secret).update(channel + '|' + normalized).digest('hex');
}

export const BroadcastRecipientRepository = {
  async collection(): Promise<Collection<BroadcastRecipientRecord>> {
    if (!isMongoConfigured()) throw new Error('MongoDB is not configured.');
    const db = await getMongoDb();
    const collection = db.collection<BroadcastRecipientRecord>(COLLECTION);
    if (!indexesReady.has(collection)) {
      await collection.createIndex({ campaignId: 1, subscriberId: 1, channel: 1 }, { unique: true, name: 'uniq_campaign_recipient_channel' });
      await collection.createIndex({ campaignId: 1, channel: 1, contactFingerprint: 1 }, { unique: true, partialFilterExpression: { contactFingerprint: { $type: 'string' } }, name: 'uniq_campaign_channel_contact_fingerprint' });
      await collection.createIndex({ campaignId: 1, status: 1, updatedAt: -1 }, { name: 'idx_campaign_recipient_status' });
      await collection.createIndex({ subscriberId: 1, updatedAt: -1 }, { name: 'idx_recipient_history' });
      indexesReady.add(collection);
    }
    return collection;
  },

  async prepare(
    campaignId: string,
    recipients: Array<{ subscriberId: string; recipientName?: string; channel: 'Email' | 'WhatsApp' | 'SMS'; contactMask?: string; contactFingerprint?: string; customContact?: { phone?: string; email?: string; consentConfirmed: boolean }; customContactEncrypted?: BroadcastRecipientRecord['customContactEncrypted'] }>
  ) {
    const id = safeText(campaignId, 160);
    if (!id) throw new Error('Campaign ID is required.');
    if (!Array.isArray(recipients) || recipients.length > 10000) throw new Error('Recipient list must contain no more than 10,000 entries.');
    const collection = await this.collection();
    const now = new Date().toISOString();
    const unique = new Map<string, typeof recipients[number]>();
    const fingerprints = new Set<string>();
    for (const recipient of recipients) {
      const subscriberId = safeText(recipient?.subscriberId, 160);
      const channel = recipient?.channel;
      if (!subscriberId || !['Email', 'WhatsApp', 'SMS'].includes(channel)) continue;
      let customContactEncrypted: BroadcastRecipientRecord['customContactEncrypted'];
      let contactFingerprint = safeText(recipient.contactFingerprint, 128);
      if (recipient.customContact) {
        const phone = safeText(recipient.customContact.phone, 40);
        const email = safeText(recipient.customContact.email, 254);
        if (recipient.customContact.consentConfirmed !== true || (!phone && !email)) {
          throw new Error('Manual contacts require a valid phone/email and explicit opt-in confirmation.');
        }
        if (channel === 'SMS' || channel === 'WhatsApp') {
          if (!/^\+?[0-9]{8,15}$/.test(phone.replace(/[\s()-]/g, ''))) throw new Error('Manual SMS/WhatsApp contacts must use an international phone number.');
        }
        if (channel === 'Email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Manual Email contacts must use a valid email address.');
        const secret = String(process.env.JWT_SECRET || process.env.AUTH_SECRET || process.env.ENCRYPTION_KEY || '');
        if (secret.length < 32) throw new Error('Manual contact encryption is unavailable: configure a 32-character JWT_SECRET, AUTH_SECRET, or ENCRYPTION_KEY.');
        customContactEncrypted = encryptSensitiveSmsPayload(JSON.stringify({ phone, email, consentConfirmed: true }), secret);
        contactFingerprint = getBroadcastContactFingerprint(channel === 'Email' ? email : phone, channel);
      }
      if (contactFingerprint) {
        if (fingerprints.has(contactFingerprint)) continue;
        fingerprints.add(contactFingerprint);
      }
      unique.set(subscriberId + ':' + channel, {
        subscriberId,
        recipientName: safeText(recipient.recipientName, 120) || undefined,
        channel,
        contactMask: safeText(recipient.contactMask, 80),
        ...(contactFingerprint ? { contactFingerprint } : {}),
        ...(customContactEncrypted ? { customContactEncrypted } : {})
      });
    }
    const candidateRows = Array.from(unique.values());
    const candidateFingerprints = candidateRows.map(r => (r as any).contactFingerprint).filter(Boolean);
    const existingFingerprints = candidateFingerprints.length
      ? new Set((await collection.find({ campaignId: id, channel: { $in: Array.from(new Set(candidateRows.map(r => r.channel))) }, contactFingerprint: { $in: candidateFingerprints } }, { projection: { contactFingerprint: 1 } }).toArray()).map((row: any) => String(row.contactFingerprint)))
      : new Set<string>();
    const deduplicatedRows = candidateRows.filter(r => !(r as any).contactFingerprint || !existingFingerprints.has(String((r as any).contactFingerprint)));
    const docs = deduplicatedRows.map((r) => ({
      id: 'bcr-' + crypto.createHash('sha256').update(id + '|' + r.subscriberId + '|' + r.channel).digest('hex'),
      campaignId: id,
      subscriberId: r.subscriberId,
      recipientName: r.recipientName,
      channel: r.channel,
      status: 'WaitingForProvider' as const,
      contactMask: r.contactMask,
      ...((r as any).contactFingerprint ? { contactFingerprint: (r as any).contactFingerprint } : {}),
      ...(r.customContactEncrypted ? { customContactEncrypted: r.customContactEncrypted } : {}),
      attempts: 0,
      createdAt: now,
      updatedAt: now
    }));
    let inserted = 0;
    if (docs.length) {
      try {
        const result = await collection.insertMany(docs as any, { ordered: false });
        inserted = result.insertedCount;
      } catch (err: any) {
        if (err?.code !== 11000 && !Array.isArray(err?.writeErrors)) throw err;
        inserted = Number(err?.result?.insertedCount || err?.insertedCount || 0);
      }
    }
    const total = await collection.countDocuments({ campaignId: id });
    return { campaignId: id, eligible: deduplicatedRows.length, newlyPrepared: inserted, totalRecipients: total, deliveryEnabled: false, status: 'WaitingForProvider' as const };
  },

  async list(campaignId: string, page = 1, pageSize = 50, statusFilter?: BroadcastRecipientStatus | 'ALL') {
    const collection = await this.collection();
    const safePage = Math.max(1, Math.floor(Number(page) || 1));
    const safeSize = Math.min(200, Math.max(1, Math.floor(Number(pageSize) || 50)));
    const filter: Record<string, any> = { campaignId: safeText(campaignId, 160) };
    if (statusFilter && statusFilter !== 'ALL') {
      filter.status = statusFilter;
    }
    const [items, total] = await Promise.all([
      collection.find(filter).sort({ updatedAt: -1, _id: -1 }).skip((safePage - 1) * safeSize).limit(safeSize).toArray(),
      collection.countDocuments(filter)
    ]);
    return { items: items.map(({ _id, customContactEncrypted, ...item }: any) => item), total, page: safePage, pageSize: safeSize };
  },

  async listForDispatch(campaignId: string, retryFailedOnly = false, limit = 500): Promise<BroadcastRecipientRecord[]> {
    const collection = await this.collection();
    const safeLimit = Math.min(10000, Math.max(1, Math.floor(Number(limit) || 500)));
    const statuses: BroadcastRecipientStatus[] = retryFailedOnly
      ? ['Failed', 'WaitingForProvider']
      : ['WaitingForProvider', 'Failed'];
    const items = await collection
      .find({ campaignId: safeText(campaignId, 160), status: { $in: statuses } })
      .sort({ createdAt: 1, _id: 1 })
      .limit(safeLimit)
      .toArray();
    return items.map(({ _id, ...item }: any) => item as BroadcastRecipientRecord);
  },

  async resolveRecipientPerson(row: BroadcastRecipientRecord, fallback?: any): Promise<any | null> {
    if (!row?.customContactEncrypted) return fallback || null;
    try {
      const secret = String(process.env.JWT_SECRET || process.env.AUTH_SECRET || process.env.ENCRYPTION_KEY || '');
      const decoded = JSON.parse(decryptSensitiveSmsPayload(row.customContactEncrypted, secret));
      if (decoded?.consentConfirmed !== true) return null;
      return {
        id: row.subscriberId,
        name: String(row.recipientName || 'Manual recipient'),
        phone: String(decoded.phone || ''),
        email: String(decoded.email || ''),
        smsAlertsEnabled: true,
        smsEnabled: true,
        broadcastConsentConfirmed: true,
        customContact: true
      };
    } catch (error: any) {
      console.error('[Broadcast] Could not decrypt manual recipient contact:', error?.message || error);
      return null;
    }
  },

  async listWaitingForDispatch(campaignId: string, limit = 500): Promise<BroadcastRecipientRecord[]> {
    const collection = await this.collection();
    const safeLimit = Math.min(1000, Math.max(1, Math.floor(Number(limit) || 500)));
    const items = await collection
      .find({ campaignId: safeText(campaignId, 160), status: 'WaitingForProvider' })
      .sort({ createdAt: 1, _id: 1 })
      .limit(safeLimit)
      .toArray();
    return items.map(({ _id, ...item }: any) => item as BroadcastRecipientRecord);
  },

  async summary(campaignId: string) {
    const collection = await this.collection();
    const rows = await collection.aggregate([
      { $match: { campaignId: safeText(campaignId, 160) } },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]).toArray();
    const counts: Record<string, number> = { WaitingForProvider: 0, Queued: 0, Sent: 0, Delivered: 0, Failed: 0, Skipped: 0 };
    for (const row of rows) if (typeof row._id === 'string' && row._id in counts) counts[row._id] = Number(row.count) || 0;
    return { campaignId: safeText(campaignId, 160), counts, total: Object.values(counts).reduce((a, b) => a + b, 0), deliveryEnabled: true };
  },

  // Internal provider-adapter hook. Call only after receiving a genuine provider response.
  async recordProviderOutcome(input: {
    campaignId: string;
    subscriberId: string;
    channel: 'Email' | 'WhatsApp' | 'SMS';
    outcome: 'Sent' | 'Delivered' | 'Failed' | 'Skipped' | 'Queued';
    providerMessageId?: string;
    failureReason?: string;
  }) {
    const collection = await this.collection();
    const campaignId = safeText(input.campaignId, 160);
    const subscriberId = safeText(input.subscriberId, 160);
    if (!campaignId || !subscriberId || !['Email', 'WhatsApp', 'SMS'].includes(input.channel)) {
      throw new Error('Invalid provider outcome identity.');
    }
    if (!['Sent', 'Delivered', 'Failed', 'Skipped', 'Queued'].includes(input.outcome)) {
      throw new Error('Provider outcome must be Sent, Delivered, Failed, Skipped, or Queued.');
    }
    const id = 'bcr-' + crypto.createHash('sha256').update(campaignId + '|' + subscriberId + '|' + input.channel).digest('hex');
    const now = new Date().toISOString();
    const updateOp: Record<string, any> = {
      $set: {
        status: input.outcome,
        providerMessageId: safeText(input.providerMessageId, 250) || undefined,
        updatedAt: now,
        lastAttemptAt: now
      },
      $inc: { attempts: 1 }
    };
    if (input.outcome === 'Failed' || input.outcome === 'Skipped') {
      updateOp.$set.failureReason = safeText(input.failureReason, 500) || 'Provider reported delivery failure.';
    } else {
      updateOp.$unset = { failureReason: '' };
    }
    const result = await collection.updateOne(
      { id, status: { $in: ['WaitingForProvider', 'Queued', 'Sent', 'Failed'] } },
      updateOp
    );
    if (result.matchedCount === 0) {
      throw new Error('Recipient record not found or is not in a provider-eligible state.');
    }
    return { success: true, status: input.outcome };
  },

  /** Admin-confirmed Android Assisted Mode send. A wa.me link alone is never treated as sent. */
  async confirmAndroidAssistedSend(campaignId: string, subscriberId: string) {
    const collection = await this.collection();
    const safeCampaignId = safeText(campaignId, 160);
    const safeSubscriberId = safeText(subscriberId, 160);
    if (!safeCampaignId || !safeSubscriberId) throw new Error('Campaign and recipient IDs are required.');
    const id = 'bcr-' + crypto.createHash('sha256').update(safeCampaignId + '|' + safeSubscriberId + '|WhatsApp').digest('hex');
    const now = new Date().toISOString();
    const result = await collection.updateOne(
      { id, campaignId: safeCampaignId, subscriberId: safeSubscriberId, channel: 'WhatsApp', status: 'Queued', providerMessageId: { $regex: '^https://wa\\.me/' } },
      { $set: { status: 'Sent', updatedAt: now, lastAttemptAt: now }, $unset: { failureReason: '' } }
    );
    if (!result.matchedCount) throw new Error('No pending Android Assisted WhatsApp item found. It may already be confirmed or is not an assisted-mode link.');
    return { success: true, status: 'Sent', deliveryNote: 'Manual Send confirmed by admin; recipient delivery is not verified.' };
  },

  async retryFailed(campaignId: string) {
    const collection = await this.collection();
    const now = new Date().toISOString();
    const result = await collection.updateMany(
      { campaignId: safeText(campaignId, 160), status: 'Failed' },
      { $set: { status: 'WaitingForProvider', updatedAt: now, failureReason: 'Retry requested; waiting for provider dispatch.' } }
    );
    return { retried: result.modifiedCount, deliveryEnabled: true };
  }
};