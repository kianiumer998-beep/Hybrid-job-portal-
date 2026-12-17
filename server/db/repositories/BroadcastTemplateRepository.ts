import crypto from 'crypto';
import { getMongoDb, isMongoConfigured } from '../mongodb';

export interface BroadcastTemplateRecord {
  id: string;
  name: string;
  channel: 'Email' | 'WhatsApp' | 'SMS' | 'Multi-Channel';
  audience: string;
  category?: 'Jobs' | 'Ads' | 'Subscription' | 'Service' | 'General';
  subject: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

const COLLECTION = 'broadcast_message_templates';
const initialized = new WeakSet<any>();

export const BroadcastTemplateRepository = {
  async collection() {
    if (!isMongoConfigured()) throw new Error('MongoDB is not configured.');
    const db = await getMongoDb();
    const collection = db.collection<BroadcastTemplateRecord>(COLLECTION);
    if (!initialized.has(collection)) {
      await collection.createIndex({ id: 1 }, { unique: true, name: 'uniq_broadcast_template_id' });
      await collection.createIndex({ updatedAt: -1 }, { name: 'idx_broadcast_template_updated' });
      initialized.add(collection);
    }
    return collection;
  },
  async list(): Promise<BroadcastTemplateRecord[]> {
    const collection = await this.collection();
    const rows = await collection.find({}).sort({ updatedAt: -1 }).limit(100).toArray();
    return rows.map(({ _id, ...row }: any) => row as BroadcastTemplateRecord);
  },
  async create(input: any): Promise<BroadcastTemplateRecord> {
    const name = String(input?.name || '').trim().slice(0, 80);
    const subject = String(input?.subject || '').trim().slice(0, 300);
    const body = String(input?.body || '').trim().slice(0, 4000);
    const channel = String(input?.channel || 'SMS');
    const audience = String(input?.audience || 'All Users');
    const category = String(input?.category || 'General');
    if (!['Jobs','Ads','Subscription','Service','General'].includes(category)) throw new Error('Invalid template category.');
    if (name.length < 2 || !subject || !body) throw new Error('Template name, subject and message body are required.');
    if (!['Email','WhatsApp','SMS','Multi-Channel'].includes(channel)) throw new Error('Invalid template channel.');
    const allowedAudiences = ['All Users','Job Seekers Only','Employers / Posters','Subscribed Members','Unpaid / Expired Users','Government Job Seekers','Overseas / Gulf Candidates'];
    if (!allowedAudiences.includes(audience)) throw new Error('Invalid template audience.');
    const collection = await this.collection();
    const now = new Date().toISOString();
    const record: BroadcastTemplateRecord = {
      id: 'bmt-' + crypto.randomUUID(), name, channel: channel as any, audience,
      category: category as any, subject, body, createdAt: now, updatedAt: now
    };
    await collection.insertOne(record as any);
    return record;
  },
  async update(id: string, input: any): Promise<BroadcastTemplateRecord | null> {
    const cleanId = String(id || '').trim().slice(0, 120);
    const name = String(input?.name || '').trim().slice(0, 80);
    const subject = String(input?.subject || '').trim().slice(0, 300);
    const body = String(input?.body || '').trim().slice(0, 4000);
    const channel = String(input?.channel || 'SMS');
    const audience = String(input?.audience || 'All Users');
    const category = String(input?.category || 'General');
    const allowedAudiences = ['All Users','Job Seekers Only','Employers / Posters','Subscribed Members','Unpaid / Expired Users','Government Job Seekers','Overseas / Gulf Candidates'];
    if (!cleanId || name.length < 2 || !subject || !body) throw new Error('Template ID, name, subject and body are required.');
    if (!['Email','WhatsApp','SMS','Multi-Channel'].includes(channel) || !allowedAudiences.includes(audience) || !['Jobs','Ads','Subscription','Service','General'].includes(category)) throw new Error('Invalid template channel or audience.');
    const collection = await this.collection();
    const result = await collection.updateOne(
      { id: cleanId },
      { $set: { name, subject, body, channel, audience, category, updatedAt: new Date().toISOString() } }
    );
    if (!result.matchedCount) return null;
    const updated = await collection.findOne({ id: cleanId });
    if (!updated) return null;
    const { _id, ...record } = updated as any;
    return record as BroadcastTemplateRecord;
  },
  async delete(id: string): Promise<boolean> {
    const cleanId = String(id || '').trim().slice(0, 120);
    if (!cleanId) throw new Error('Template ID is required.');
    const collection = await this.collection();
    const result = await collection.deleteOne({ id: cleanId });
    return result.deletedCount === 1;
  }
};
