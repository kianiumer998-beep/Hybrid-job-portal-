import crypto from 'crypto';
import { getMongoDb, isMongoConfigured } from '../mongodb';
import { BroadcastAudienceFilters, parseBroadcastAudienceFilters } from '../../services/broadcastAudiencePolicy';

export interface BroadcastAudienceGroup {
  id: string;
  name: string;
  targetAudience: string;
  filters: BroadcastAudienceFilters;
  mode: 'dynamic';
  createdAt: string;
  updatedAt: string;
}

const COLLECTION = 'broadcast_audience_groups';
const initialized = new WeakSet<any>();

export const BroadcastAudienceGroupRepository = {
  async collection() {
    if (!isMongoConfigured()) throw new Error('MongoDB is not configured.');
    const db = await getMongoDb();
    const collection = db.collection<BroadcastAudienceGroup>(COLLECTION);
    if (!initialized.has(collection)) {
      await collection.createIndex({ id: 1 }, { unique: true, name: 'uniq_broadcast_audience_group_id' });
      await collection.createIndex({ name: 1 }, { name: 'idx_broadcast_audience_group_name' });
      initialized.add(collection);
    }
    return collection;
  },

  async list(): Promise<BroadcastAudienceGroup[]> {
    const collection = await this.collection();
    const rows = await collection.find({}).sort({ updatedAt: -1, name: 1 }).limit(200).toArray();
    return rows.map(({ _id, ...row }: any) => row as BroadcastAudienceGroup);
  },

  async create(input: { name: unknown; targetAudience: unknown; filters: unknown }): Promise<BroadcastAudienceGroup> {
    const name = String(input?.name || '').trim().slice(0, 80);
    if (name.length < 2) throw new Error('Group name must contain at least 2 characters.');
    const allowed = ['All Users','Job Seekers Only','Employers / Posters','Subscribed Members','Unpaid / Expired Users','Government Job Seekers','Overseas / Gulf Candidates'];
    const targetAudience = String(input?.targetAudience || 'All Users').trim();
    if (!allowed.includes(targetAudience)) throw new Error('Invalid target audience for dynamic group.');
    const filters = parseBroadcastAudienceFilters(input?.filters);
    if (!Object.keys(filters).length) throw new Error('Add at least one filter before saving a dynamic group.');
    const collection = await this.collection();
    const now = new Date().toISOString();
    const record: BroadcastAudienceGroup = {
      id: 'bag-' + crypto.randomUUID(),
      name,
      targetAudience,
      filters,
      mode: 'dynamic',
      createdAt: now,
      updatedAt: now
    };
    await collection.insertOne(record as any);
    return record;
  },

  async delete(id: string): Promise<boolean> {
    const cleanId = String(id || '').trim().slice(0, 120);
    if (!cleanId) throw new Error('Group ID is required.');
    const collection = await this.collection();
    const result = await collection.deleteOne({ id: cleanId });
    return result.deletedCount === 1;
  }
};
