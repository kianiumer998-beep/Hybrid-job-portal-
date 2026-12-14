import { Collection } from 'mongodb';
import { getMongoDb, isMongoConfigured } from '../mongodb';

export type BroadcastScheduleState = 'Scheduled' | 'Dispatching' | 'Completed' | 'Paused' | 'Cancelled' | 'WaitingForProvider';

export interface BroadcastScheduleRecord {
  id: string;
  campaignId: string;
  scheduledAt: string;
  timezone: string;
  state: BroadcastScheduleState;
  createdAt: string;
  updatedAt: string;
  note: string;
  leaseUntil?: string;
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
      await collection.createIndex({ state: 1, scheduledAt: 1 }, { name: 'idx_due_broadcast_schedules' });
      ready.add(collection);
    }
    return collection;
  },

  async schedule(campaignId: string, scheduledAt: string, timezone: string) {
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
      timezone: safeTimezone,
      state: 'Scheduled',
      createdAt: now,
      updatedAt: now,
      note: 'Scheduled for automatic dispatch when the configured provider is ready.'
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

  async claimDue(now = new Date()) {
    const collection = await this.collection();
    const nowIso = now.toISOString();
    const result = await collection.findOneAndUpdate(
      { $or: [
        { state: { $in: ['Scheduled', 'WaitingForProvider'] }, scheduledAt: { $lte: nowIso } },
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
      { $set: { state, updatedAt: new Date().toISOString(), note: String(note || '').slice(0, 500), ...(nextAttemptAt ? { scheduledAt: nextAttemptAt } : {}) }, $unset: { leaseUntil: '' } }
    );
    return { success: result.modifiedCount > 0, campaignId: id, state };
  }
};
