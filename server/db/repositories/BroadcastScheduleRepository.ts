import { Collection } from 'mongodb';
import { getMongoDb, isMongoConfigured } from '../mongodb';

export type BroadcastScheduleState = 'Scheduled' | 'Dispatching' | 'Completed' | 'Paused' | 'Cancelled' | 'WaitingForProvider' | 'Failed';

export interface BroadcastScheduleRecord {
  id: string;
  campaignId: string;
  scheduledAt: string;
  dispatchAt?: string;
  timezone: string;
  state: BroadcastScheduleState;
  createdAt: string;
  updatedAt: string;
  note: string;
  leaseUntil?: string;
  purpose?: string;
  mode?: 'manual' | 'automatic' | 'recurring';
  recurrence?: 'once' | 'daily' | 'weekly' | 'monthly' | 'custom';
  intervalMinutes?: number;
  eventDelayMinutes?: number;
  nextCampaignId?: string;
}

const COLLECTION = 'broadcast_campaign_schedules';
const ready = new WeakSet<Collection<any>>();

export const BroadcastScheduleRepository = {
  async collection(): Promise<Collection<BroadcastScheduleRecord>> {
    if (!isMongoConfigured()) throw new Error('MongoDB is not configured.');
    const db = await getMongoDb();
    const collection = db.collection<BroadcastScheduleRecord>(COLLECTION);
    if (!ready.has(collection)) {
      await collection.createIndex({ campaignId: 1 }, { unique: true, name: 'uniq_campaign_schedule' });
      // Keep the legacy scheduledAt index intact on existing MongoDB deployments.
      // A new name avoids IndexOptionsConflict when the collection already has the old index.
      await collection.createIndex({ state: 1, dispatchAt: 1 }, { name: 'idx_due_broadcast_dispatch_at' });
      ready.add(collection);
    }
    return collection;
  },

  async schedule(campaignId: string, scheduledAt: string, timezone: string, options: { purpose?: string; mode?: 'manual' | 'automatic' | 'recurring'; recurrence?: 'once' | 'daily' | 'weekly' | 'monthly' | 'custom'; intervalMinutes?: number; eventDelayMinutes?: number } = {}) {
    const id = String(campaignId || '').trim().slice(0, 160);
    const date = new Date(scheduledAt);
    if (!id || !Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) {
      throw new Error('Choose a valid future schedule date and time.');
    }
    const safeTimezone = String(timezone || 'Asia/Karachi').trim().slice(0, 80);
    try {
      Intl.DateTimeFormat('en-US', { timeZone: safeTimezone });
    } catch {
      throw new Error('Invalid timezone.');
    }
    const collection = await this.collection();
    const now = new Date().toISOString();
    const record: BroadcastScheduleRecord = {
      id: 'bcs-' + id,
      campaignId: id,
      scheduledAt: date.toISOString(),
      dispatchAt: new Date(date.getTime() + Math.max(0, Math.min(43200, Math.floor(Number(options.eventDelayMinutes) || 0))) * 60000).toISOString(),
      timezone: safeTimezone,
      state: 'Scheduled',
      createdAt: now,
      updatedAt: now,
      note: 'Scheduled for automatic dispatch when the configured provider is ready.',
      purpose: String(options.purpose || 'campaign').slice(0, 80),
      mode: options.mode || 'manual',
      recurrence: options.recurrence || 'once',
      intervalMinutes: options.recurrence === 'custom' ? Math.max(15, Math.min(525600, Math.floor(Number(options.intervalMinutes) || 1440))) : undefined,
      eventDelayMinutes: Math.max(0, Math.min(43200, Math.floor(Number(options.eventDelayMinutes) || 0)))
    };
    const { createdAt, ...updateFields } = record;
    await collection.updateOne(
      { campaignId: id },
      { $set: updateFields, $setOnInsert: { createdAt } },
      { upsert: true }
    );
    return record;
  },

  async list() {
    const collection = await this.collection();
    const items = await collection.find({}).sort({ scheduledAt: 1 }).limit(500).toArray();
    return items.map(({ _id, ...item }: any) => item);
  },

  async updateState(campaignId: string, state: 'Paused' | 'Cancelled' | 'WaitingForProvider' | 'Scheduled' | 'Completed', note?: string) {
    const collection = await this.collection();
    const id = String(campaignId || '').trim().slice(0, 160);
    const result = await collection.updateOne(
      { campaignId: id },
      { $set: { state, updatedAt: new Date().toISOString(), note: note || (state === 'Paused' ? 'Paused by administrator.' : state === 'Cancelled' ? 'Cancelled by administrator.' : state === 'Completed' ? 'Scheduled campaign dispatch completed.' : state === 'Scheduled' ? 'Scheduled for automatic dispatch.' : 'Waiting for provider integration.') } }
    );
    if (!result.matchedCount) throw new Error('Schedule not found.');
    return { campaignId: id, state };
  },


  async reserveNextRecurringCampaign(campaignId: string, nextCampaignId: string, nextScheduledAt: string): Promise<{ campaignId: string; scheduledAt: string }> {
    const id = String(campaignId || '').trim().slice(0, 160);
    const proposed = String(nextCampaignId || '').trim().slice(0, 160);
    const proposedDate = new Date(nextScheduledAt);
    if (!id || !/^[a-zA-Z0-9_-]+$/.test(proposed) || !Number.isFinite(proposedDate.getTime())) throw new Error('Invalid recurring campaign reservation.');
    const collection = await this.collection();
    await collection.updateOne(
      { campaignId: id, state: 'Dispatching', nextCampaignId: { $exists: false } } as any,
      { $set: { nextCampaignId: proposed, nextScheduledAt: proposedDate.toISOString(), updatedAt: new Date().toISOString() } }
    );
    const record = await collection.findOne({ campaignId: id } as any);
    if (!record?.nextCampaignId || !record?.nextScheduledAt) throw new Error('Could not reserve the next recurring campaign.');
    return { campaignId: String(record.nextCampaignId), scheduledAt: String(record.nextScheduledAt) };
  },

  async reschedule(campaignId: string, scheduledAt: string, timezone = 'Asia/Karachi') {
    const id = String(campaignId || '').trim().slice(0, 160);
    const date = new Date(scheduledAt);
    if (!id || !Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) throw new Error('Choose a valid future schedule date and time.');
    const safeTimezone = String(timezone || 'Asia/Karachi').trim().slice(0, 80);
    try { Intl.DateTimeFormat('en-US', { timeZone: safeTimezone }); } catch { throw new Error('Invalid timezone.'); }
    const collection = await this.collection();
    const existing = await collection.findOne({ campaignId: id });
    if (!existing) throw new Error('An active schedule was not found.');
    const delay = Math.max(0, Math.min(43200, Math.floor(Number(existing.eventDelayMinutes) || 0)));
    const result = await collection.updateOne(
      { campaignId: id, state: { $in: ['Scheduled', 'Paused', 'WaitingForProvider'] } },
      { $set: { scheduledAt: date.toISOString(), dispatchAt: new Date(date.getTime() + delay * 60000).toISOString(), timezone: safeTimezone, state: 'Scheduled', updatedAt: new Date().toISOString(), note: 'Schedule updated by administrator.' }, $unset: { leaseUntil: '' } }
    );
    if (!result.matchedCount) throw new Error('An active schedule was not found.');
    return { campaignId: id, scheduledAt: date.toISOString(), timezone: safeTimezone, state: 'Scheduled' };
  },

  async remove(campaignId: string) {
    const id = String(campaignId || '').trim().slice(0, 160);
    const result = await (await this.collection()).deleteOne({ campaignId: id, state: { $ne: 'Dispatching' } } as any);
    if (!result.deletedCount) throw new Error('Schedule not found or currently dispatching.');
    return { campaignId: id, deleted: true };
  },

  async claimDue(now = new Date()) {
    const collection = await this.collection();
    const nowIso = now.toISOString();
    const result = await collection.findOneAndUpdate(
      { $or: [
        { state: { $in: ['Scheduled', 'WaitingForProvider'] }, $or: [{ dispatchAt: { $lte: nowIso } }, { dispatchAt: { $exists: false }, scheduledAt: { $lte: nowIso } }] },
        { state: 'Dispatching', leaseUntil: { $lte: nowIso } }
      ] } as any,
      { $set: { state: 'Dispatching', updatedAt: nowIso, leaseUntil: new Date(now.getTime() + 5 * 60 * 1000).toISOString(), note: 'Claimed by automatic broadcast scheduler.' } },
      { sort: { scheduledAt: 1 }, returnDocument: 'after' }
    );
    const record = result && typeof result === 'object' && 'value' in (result as any) ? (result as any).value : result;
    if (!record) return null;
    const { _id, ...safe } = record as any;
    return safe as BroadcastScheduleRecord;
  },

  async finish(campaignId: string, state: 'Scheduled' | 'WaitingForProvider' | 'Completed' | 'Failed', note: string, nextAttemptAt?: string) {
    const collection = await this.collection();
    const id = String(campaignId || '').trim().slice(0, 160);
    const result = await collection.updateOne(
      { campaignId: id, state: 'Dispatching' } as any,
      { $set: { state, updatedAt: new Date().toISOString(), note: String(note || '').slice(0, 500), ...(nextAttemptAt ? { dispatchAt: nextAttemptAt } : {}) }, $unset: { leaseUntil: '' } }
    );
    return { success: result.modifiedCount > 0, campaignId: id, state };
  }
};
