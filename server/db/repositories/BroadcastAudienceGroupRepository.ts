import crypto from 'crypto';
import { getMongoDb, isMongoConfigured } from '../mongodb';
import { BroadcastAudienceFilters, parseBroadcastAudienceFilters } from '../../services/broadcastAudiencePolicy';

export interface BroadcastAudienceGroup {
  id: string;
  name: string;
  targetAudience: string;
  targetAudiences?: string[];
  description?: string;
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

  async create(input: { name: unknown; description?: unknown; targetAudience: unknown; targetAudiences?: unknown; filters: unknown }): Promise<BroadcastAudienceGroup> {
    const name = String(input?.name || '').trim().slice(0, 80);
    if (name.length < 2) throw new Error('Group name must contain at least 2 characters.');
    const allowed = ['All Users','Job Seekers Only','Employers / Posters','Subscribed Members','Premium Members','SMS Subscribers','Unpaid / Expired Users','Government Job Seekers','Overseas / Gulf Candidates'];
    const rawAudiences = Array.isArray(input?.targetAudiences) ? input.targetAudiences : [input?.targetAudience || 'All Users'];
    const targetAudiences = Array.from(new Set(rawAudiences.map((value: any) => String(value || '').trim()).filter((value: string) => allowed.includes(value)))).slice(0, 9);
    if (rawAudiences.some((value: any) => !allowed.includes(String(value || '').trim()))) throw new Error('Invalid target audience for dynamic group.');
    const targetAudience = targetAudiences[0] || '@professional:none';
    const description = String(input?.description || '').trim().slice(0, 500);
    const filters = parseBroadcastAudienceFilters(input?.filters);
    if (!targetAudiences.length && !Object.keys(filters).length) throw new Error('Select at least one portal audience or add a filter before saving a dynamic group.');
    const collection = await this.collection();
    const now = new Date().toISOString();
    const record: BroadcastAudienceGroup = {
      id: 'bag-' + crypto.randomUUID(),
      name,
      targetAudience,
      targetAudiences,
      description,
      filters,
      mode: 'dynamic',
      createdAt: now,
      updatedAt: now
    };
    await collection.insertOne(record as any);
    return record;
  },

  async update(id: string, input: { name: unknown; description?: unknown; targetAudiences?: unknown; targetAudience?: unknown; filters: unknown }): Promise<BroadcastAudienceGroup | null> {
    const cleanId = String(id || '').trim().slice(0, 120);
    if (!cleanId) throw new Error('Group ID is required.');
    const name = String(input?.name || '').trim().slice(0, 80);
    if (name.length < 2) throw new Error('Group name must contain at least 2 characters.');
    const allowed = ['All Users','Job Seekers Only','Employers / Posters','Subscribed Members','Premium Members','SMS Subscribers','Unpaid / Expired Users','Government Job Seekers','Overseas / Gulf Candidates'];
    const rawAudiences = Array.isArray(input?.targetAudiences) ? input.targetAudiences : [input?.targetAudience || 'All Users'];
    const targetAudiences = Array.from(new Set(rawAudiences.map((value: any) => String(value || '').trim()).filter((value: string) => allowed.includes(value)))).slice(0, 7);
    if (rawAudiences.some((value: any) => !allowed.includes(String(value || '').trim()))) throw new Error('Invalid target audience for dynamic group.');
    const targetAudience = targetAudiences[0] || '@professional:none';
    const description = String(input?.description || '').trim().slice(0, 500);
    const filters = parseBroadcastAudienceFilters(input?.filters);
    if (!targetAudiences.length && !Object.keys(filters).length) throw new Error('Select at least one portal audience or add a filter before saving a dynamic group.');
    const collection = await this.collection();
    const updatedAt = new Date().toISOString();
    const result = await collection.updateOne({ id: cleanId }, { $set: { name, description, targetAudience, targetAudiences, filters, updatedAt } });
    if (!result.matchedCount) return null;
    const record = await collection.findOne({ id: cleanId });
    if (!record) return null;
    const { _id, ...safe } = record as any;
    return safe as BroadcastAudienceGroup;
  },

  async delete(id: string): Promise<boolean> {
    const cleanId = String(id || '').trim().slice(0, 120);
    if (!cleanId) throw new Error('Group ID is required.');
    const collection = await this.collection();
    const result = await collection.deleteOne({ id: cleanId });
    return result.deletedCount === 1;
  }
};
