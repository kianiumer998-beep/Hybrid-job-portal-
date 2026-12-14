import { Collection } from 'mongodb';
import * as crypto from 'crypto';
import { getMongoDb, isMongoConfigured } from '../mongodb';

export interface BroadcastAudienceGroup {
  id: string;
  name: string;
  description?: string;
  targetAudience: string;
  filters: Record<string, string[]>;
  dynamic: true;
  createdAt: string;
  updatedAt: string;
}

const COLLECTION = 'broadcast_audience_groups';
const ready = new WeakSet<Collection<BroadcastAudienceGroup>>();

export const BroadcastAudienceGroupRepository = {
  async collection(): Promise<Collection<BroadcastAudienceGroup>> {
    if (!isMongoConfigured()) throw new Error('MongoDB is not configured.');
    const db = await getMongoDb();
    const collection = db.collection<BroadcastAudienceGroup>(COLLECTION);
    if (!ready.has(collection)) {
      await collection.createIndex({ id: 1 }, { unique: true, name: 'uniq_broadcast_audience_group_id' });
      await collection.createIndex({ name: 1 }, { name: 'idx_broadcast_audience_group_name' });
      ready.add(collection);
    }
    return collection;
  },

  async list(): Promise<BroadcastAudienceGroup[]> {
    const collection = await this.collection();
    const rows = await collection.find({}).sort({ updatedAt: -1 }).limit(300).toArray();
    return rows.map(({ _id, ...row }: any) => row as BroadcastAudienceGroup);
  },

  async getByIds(ids: string[]): Promise<BroadcastAudienceGroup[]> {
    const clean = Array.from(new Set((Array.isArray(ids) ? ids : []).map(v => String(v || '').trim()).filter(v => /^[a-zA-Z0-9_-]{1,100}$/.test(v)))).slice(0, 300);
    if (!clean.length) return [];
    const collection = await this.collection();
    const rows = await collection.find({ id: { $in: clean } }).toArray();
    return rows.map(({ _id, ...row }: any) => row as BroadcastAudienceGroup);
  },

  async create(input: any): Promise<BroadcastAudienceGroup> {
    const name = String(input?.name || '').trim().slice(0, 80);
    const description = String(input?.description || '').trim().slice(0, 240);
    const targetAudience = String(input?.targetAudience || 'All Users').trim().slice(0, 80);
    const allowedAudiences = ['All Users','Job Seekers Only','Employers / Posters','Subscribed Members','Unpaid / Expired Users','Government Job Seekers','Overseas / Gulf Candidates','All Subscription Records','Expired Subscription Records','Expiring Soon Memberships','SMS Opted-in Users','Expired SMS Subscribers','Premium Membership Members','Expired Premium Members','Paid Service Customers'];
    if (!allowedAudiences.includes(targetAudience)) throw new Error('Choose a supported target audience for this group.');
    if (!name) throw new Error('Group name is required.');
    if (!input?.filters || typeof input.filters !== 'object' || Array.isArray(input.filters)) throw new Error('Group filters are required.');
    const allowed = ['city','province','country','profession','skills','education','experience','jobCategory','membershipStatus','membershipTier','smsSubscriptionStatus','paidService','paidServiceStatus','expiryRemainingPercent','expiryWithinDays'];
    const filters: Record<string, string[]> = {};
    for (const key of allowed) {
      const raw = input.filters[key];
      const values = (Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [])
        .map((v: any) => String(v || '').trim().slice(0, 80)).filter(Boolean).slice(0, 30);
      if (values.length) filters[key] = values;
    }
    const now = new Date().toISOString();
    const record: BroadcastAudienceGroup = {
      id: 'bag-' + crypto.randomUUID(),
      name,
      description: description || undefined,
      targetAudience,
      filters,
      dynamic: true,
      createdAt: now,
      updatedAt: now
    };
    const collection = await this.collection();
    await collection.insertOne(record as any);
    return record;
  },

  async delete(id: string): Promise<boolean> {
    const clean = String(id || '').trim().slice(0, 120);
    if (!clean) throw new Error('Group ID is required.');
    const collection = await this.collection();
    const result = await collection.deleteOne({ id: clean });
    return result.deletedCount > 0;
  }
};
