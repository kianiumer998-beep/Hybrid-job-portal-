import { Collection } from 'mongodb';
import { getMongoDb, isMongoConfigured, withMongoTimeout } from '../mongodb';

export interface AdvertisementRecord {
  id: string;
  title: string;
  clientName?: string;
  clientEmail?: string;
  imageUrl?: string;
  destinationUrl?: string;
  placement: string;
  status: 'active' | 'pending' | 'expired' | 'paused' | string;
  approvalStatus?: 'Approved' | 'Pending' | 'Rejected';
  submittedByUserId?: string;
  submittedByUserName?: string;
  submittedByUserEmail?: string;
  submittedByUserPhone?: string;
  durationUnit?: string;
  durationValue?: number;
  durationDisplay?: string;
  targetPages?: string[];
  campaignCostPkr?: number;
  paymentStatus?: 'Paid' | 'Pending Wallet Deduction' | 'Escrow' | 'Refunded' | 'Exempt' | 'Subscription Credit';
  escrowStatus?: 'HELD' | 'CAPTURED' | 'RELEASED' | string;
  escrowAmountPkr?: number;
  walletTxId?: string;
  paymentTransactionId?: string;
  transactionRef?: string;
  idempotencyKey?: string;
  startDate?: string;
  endDate?: string;
  impressions?: number;
  clicks?: number;
  budget?: number;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: any;
}

const MAX_TRACKING_KEYS = 500;

function assertMongoConfigured(): void {
  if (!isMongoConfigured()) {
    throw new Error('MongoDB is required for advertisement campaigns. Configure MONGODB_URI; JSON/in-memory fallback is disabled.');
  }
}

async function getAdsCollection(): Promise<Collection<any>> {
  assertMongoConfigured();
  const db = await getMongoDb();
  return db.collection('ads');
}

function normalizeAd(doc: any): AdvertisementRecord | null {
  if (!doc) return null;
  const { _id, ...record } = doc;
  return {
    ...record,
    id: String(record.id || (_id ? _id.toString() : '')),
    impressions: Number.isFinite(Number(record.impressions)) ? Number(record.impressions) : 0,
    clicks: Number.isFinite(Number(record.clicks)) ? Number(record.clicks) : 0
  } as AdvertisementRecord;
}

function cleanUpdates(updates: Partial<AdvertisementRecord>): Record<string, any> {
  const safe = { ...(updates as Record<string, any>) };
  delete safe._id;
  delete safe.id;
  delete safe.createdAt;
  safe.updatedAt = new Date().toISOString();
  return safe;
}

export class AdRepository {
  static async getAllAsync(filters?: { status?: string; placement?: string }): Promise<AdvertisementRecord[]> {
    const collection = await getAdsCollection();
    const query: Record<string, any> = {};
    if (filters?.status) query.status = filters.status;
    if (filters?.placement) query.placement = filters.placement;
    const docs = await withMongoTimeout(
      collection.find(query).sort({ createdAt: -1, _id: -1 }).toArray(),
      12000,
      'advertisement campaign list'
    );
    return docs.map(normalizeAd).filter(Boolean) as AdvertisementRecord[];
  }

  static async getById(id: string): Promise<AdvertisementRecord | null> {
    const collection = await getAdsCollection();
    const doc = await withMongoTimeout(collection.findOne({ id: String(id) }), 10000, 'advertisement campaign lookup');
    return normalizeAd(doc);
  }

  static async findByWalletTxId(walletTxId: string): Promise<AdvertisementRecord | null> {
    if (!walletTxId) return null;
    const collection = await getAdsCollection();
    const value = String(walletTxId);
    const doc = await withMongoTimeout(collection.findOne({
      $or: [{ walletTxId: value }, { paymentTransactionId: value }, { transactionRef: value }]
    }), 10000, 'campaign payment lookup');
    return normalizeAd(doc);
  }

  static async findByIdempotencyKey(key: string): Promise<AdvertisementRecord | null> {
    if (!key) return null;
    const collection = await getAdsCollection();
    const doc = await withMongoTimeout(collection.findOne({ idempotencyKey: String(key) }), 10000, 'campaign idempotency lookup');
    return normalizeAd(doc);
  }

  static async createAsync(adData: Partial<AdvertisementRecord>): Promise<AdvertisementRecord> {
    const collection = await getAdsCollection();
    const now = new Date().toISOString();
    const newAd: AdvertisementRecord = {
      id: adData.id || `ad-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: adData.title || 'Untitled Advertisement',
      placement: adData.placement || 'sidebar',
      status: adData.status || 'active',
      createdAt: adData.createdAt || now,
      updatedAt: now,
      impressions: Number(adData.impressions) || 0,
      clicks: Number(adData.clicks) || 0,
      ...adData
    } as AdvertisementRecord;
    delete (newAd as any)._id;
    await withMongoTimeout(collection.insertOne(newAd), 12000, 'campaign create');
    return newAd;
  }

  static async updateAsync(id: string, updates: Partial<AdvertisementRecord>): Promise<AdvertisementRecord | null> {
    const collection = await getAdsCollection();
    const result = await withMongoTimeout(
      collection.updateOne({ id: String(id) }, { $set: cleanUpdates(updates) }),
      10000,
      'campaign update'
    );
    if (!result.matchedCount) return null;
    return this.getById(id);
  }

  static async deleteAsync(id: string): Promise<boolean> {
    const collection = await getAdsCollection();
    const result = await withMongoTimeout(collection.deleteOne({ id: String(id) }), 10000, 'campaign delete');
    return result.deletedCount === 1;
  }

  static async trackClickAsync(id: string, options?: any): Promise<AdvertisementRecord | null> {
    return this.trackMetricAsync(id, 'clicks', options?.idempotencyKey);
  }

  static async trackImpressionAsync(id: string, options?: any): Promise<AdvertisementRecord | null> {
    return this.trackMetricAsync(id, 'impressions', options?.idempotencyKey);
  }

  private static async trackMetricAsync(
    id: string,
    metric: 'clicks' | 'impressions',
    rawIdempotencyKey?: unknown
  ): Promise<AdvertisementRecord | null> {
    const collection = await getAdsCollection();
    const key = typeof rawIdempotencyKey === 'string' ? rawIdempotencyKey.trim().slice(0, 200) : '';
    const filter: Record<string, any> = { id: String(id) };
    const update: Record<string, any> = { $inc: { [metric]: 1 }, $set: { updatedAt: new Date().toISOString() } };
    if (key) {
      const keyField = metric === 'clicks' ? 'clickIdempotencyKeys' : 'impressionIdempotencyKeys';
      filter[keyField] = { $ne: key };
      update.$push = { [keyField]: { $each: [key], $slice: -MAX_TRACKING_KEYS } };
    }
    const result = await withMongoTimeout(collection.updateOne(filter, update), 10000, `campaign ${metric} tracking`);
    if (!result.matchedCount && key) {
      // A duplicate tracking key is an idempotent success; return the current campaign unchanged.
      return this.getById(id);
    }
    if (!result.matchedCount) return null;
    return this.getById(id);
  }
}
