import { Database } from '../database';
import { getMongoDb, isMongoConfigured, withMongoTimeout } from '../mongodb';

const COLLECTION_NAME = 'advertisements';
const isTest = () => process.env.IS_TEST === 'true';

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

const processedClickKeys = new Map<string, number>();
const processedImpressionKeys = new Map<string, number>();
const MAX_IDEMPOTENCY_ENTRIES = 5000;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function hasProcessedIdempotencyKey(store: Map<string, number>, key: string): boolean {
  const timestamp = store.get(key);
  if (timestamp === undefined) return false;
  if (Date.now() - timestamp > IDEMPOTENCY_TTL_MS) {
    store.delete(key);
    return false;
  }
  return true;
}

function recordBoundedIdempotencyKey(store: Map<string, number>, key: string): void {
  const now = Date.now();
  if (store.size >= MAX_IDEMPOTENCY_ENTRIES) {
    for (const [k, ts] of store.entries()) {
      if (now - ts > IDEMPOTENCY_TTL_MS) {
        store.delete(k);
      }
    }
    while (store.size >= MAX_IDEMPOTENCY_ENTRIES) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      store.delete(oldestKey);
    }
  }
  store.set(key, now);
}

export class AdRepository {
  static mockCollection: any | null = null;

  private static async getCollection(): Promise<any> {
    if (AdRepository.mockCollection) {
      return AdRepository.mockCollection;
    }
    if (!isMongoConfigured()) {
      if (isTest()) {
        // Test fallback
      }
      throw new Error('Database unavailable: Cannot perform advertisement operation when MongoDB is not configured.');
    }
    const db = await getMongoDb();
    return db.collection(COLLECTION_NAME);
  }

  static getAll(filters?: { status?: string; placement?: string }): AdvertisementRecord[] {
    let ads = Database.getAds() || [];
    if (filters?.status) {
      ads = ads.filter(a => a.status === filters.status);
    }
    if (filters?.placement) {
      ads = ads.filter(a => a.placement === filters.placement);
    }
    return ads;
  }

  static getById(id: string): AdvertisementRecord | null {
    const ads = Database.getAds() || [];
    return ads.find(a => a.id === id) || null;
  }

  static findByWalletTxId(walletTxId: string): AdvertisementRecord | null {
    if (!walletTxId) return null;
    const ads = Database.getAds() || [];
    return (
      ads.find(
        (a: any) =>
          a &&
          (String(a.walletTxId || '') === String(walletTxId) ||
            String(a.paymentTransactionId || '') === String(walletTxId) ||
            String(a.transactionRef || '') === String(walletTxId))
      ) || null
    );
  }

  static findByIdempotencyKey(key: string): AdvertisementRecord | null {
    if (!key) return null;
    const ads = Database.getAds() || [];
    return ads.find((a: any) => a && String(a.idempotencyKey || '') === String(key)) || null;
  }

  static create(adData: Partial<AdvertisementRecord>): AdvertisementRecord {
    const ads = Database.getAds() || [];
    const newAd: AdvertisementRecord = {
      id: adData.id || `ad-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      title: adData.title || 'Untitled Advertisement',
      placement: adData.placement || 'sidebar',
      status: adData.status || 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...adData,
      clicks: adData.clicks ?? 0,
      impressions: adData.impressions ?? 0
    };
    ads.push(newAd);
    Database.saveAds(ads);
    return newAd;
  }

  static update(id: string, updates: Partial<AdvertisementRecord>): AdvertisementRecord | null {
    const ads = Database.getAds() || [];
    const idx = ads.findIndex(a => a.id === id);
    if (idx === -1) return null;

    const updated = {
      ...ads[idx],
      ...updates,
      updatedAt: new Date().toISOString()
    };
    ads[idx] = updated;
    Database.saveAds(ads);
    return updated;
  }

  static delete(id: string): boolean {
    const ads = Database.getAds() || [];
    const filtered = ads.filter(a => a.id !== id);
    if (filtered.length === ads.length) return false;
    Database.saveAds(filtered);
    return true;
  }

  static recordClick(id: string): boolean {
    const ad = this.getById(id);
    if (!ad) return false;
    this.update(id, { clicks: (ad.clicks || 0) + 1 });
    return true;
  }

  static recordImpression(id: string): boolean {
    const ad = this.getById(id);
    if (!ad) return false;
    this.update(id, { impressions: (ad.impressions || 0) + 1 });
    return true;
  }

  static async getAllAsync(filters?: { status?: string; placement?: string }): Promise<AdvertisementRecord[]> {
    if (!isMongoConfigured() && !AdRepository.mockCollection) {
      return this.getAll(filters);
    }
    try {
      const coll = await this.getCollection();
      const query: any = {};
      if (filters?.status) query.status = filters.status;
      if (filters?.placement) query.placement = filters.placement;
      const docs = await withMongoTimeout(coll.find(query).toArray(), 10000, 'getAll advertisements');
      return docs.map((doc: any) => {
        const { _id, ...rest } = doc;
        return rest as AdvertisementRecord;
      });
    } catch (err) {
      if (isTest()) {
        return this.getAll(filters);
      }
      throw err;
    }
  }

  static async getByIdAsync(id: string): Promise<AdvertisementRecord | null> {
    if (!isMongoConfigured() && !AdRepository.mockCollection) {
      return this.getById(id);
    }
    try {
      const coll = await this.getCollection();
      const doc = await withMongoTimeout(coll.findOne({ id }), 10000, `get advertisement ${id}`);
      if (!doc) return this.getById(id);
      const { _id, ...rest } = doc;
      return rest as AdvertisementRecord;
    } catch (err) {
      if (isTest()) {
        return this.getById(id);
      }
      throw err;
    }
  }

  static async findByWalletTxIdAsync(walletTxId: string): Promise<AdvertisementRecord | null> {
    if (!walletTxId) return null;
    if (!isMongoConfigured() && !AdRepository.mockCollection) {
      return this.findByWalletTxId(walletTxId);
    }
    try {
      const coll = await this.getCollection();
      const doc = await withMongoTimeout(
        coll.findOne({
          $or: [
            { walletTxId: String(walletTxId) },
            { paymentTransactionId: String(walletTxId) },
            { transactionRef: String(walletTxId) }
          ]
        }),
        10000,
        `find ad by walletTxId ${walletTxId}`
      );
      if (!doc) return this.findByWalletTxId(walletTxId);
      const { _id, ...rest } = doc;
      return rest as AdvertisementRecord;
    } catch (err) {
      if (isTest()) {
        return this.findByWalletTxId(walletTxId);
      }
      throw err;
    }
  }

  static async findByIdempotencyKeyAsync(key: string): Promise<AdvertisementRecord | null> {
    if (!key) return null;
    if (!isMongoConfigured() && !AdRepository.mockCollection) {
      return this.findByIdempotencyKey(key);
    }
    try {
      const coll = await this.getCollection();
      const doc = await withMongoTimeout(coll.findOne({ idempotencyKey: String(key) }), 10000, `find ad by idempotencyKey ${key}`);
      if (!doc) return this.findByIdempotencyKey(key);
      const { _id, ...rest } = doc;
      return rest as AdvertisementRecord;
    } catch (err) {
      if (isTest()) {
        return this.findByIdempotencyKey(key);
      }
      throw err;
    }
  }

  static async createAsync(adData: Partial<AdvertisementRecord>): Promise<AdvertisementRecord> {
    const newAd: AdvertisementRecord = {
      id: adData.id || `ad-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      title: adData.title || 'Untitled Advertisement',
      placement: adData.placement || 'sidebar',
      status: adData.status || 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...adData,
      clicks: adData.clicks ?? 0,
      impressions: adData.impressions ?? 0
    };

    this.create(newAd);

    if (!isMongoConfigured() && !AdRepository.mockCollection) {
      if (isTest()) {
        return newAd;
      }
      throw new Error('Database unavailable: Cannot persist advertisement when MongoDB is not configured.');
    }

    try {
      const coll = await this.getCollection();
      await withMongoTimeout(coll.insertOne({ ...newAd }), 10000, `create advertisement ${newAd.id}`);
      return newAd;
    } catch (err: any) {
      if (isTest() && !isMongoConfigured()) {
        return newAd;
      }
      throw new Error(`Failed to persist advertisement campaign in MongoDB: ${err?.message || err}`);
    }
  }

  static async updateAsync(id: string, updates: Partial<AdvertisementRecord>): Promise<AdvertisementRecord | null> {
    const updatedLocal = this.update(id, updates);

    if (!isMongoConfigured() && !AdRepository.mockCollection) {
      if (isTest()) {
        return updatedLocal;
      }
      throw new Error('Database unavailable: Cannot update advertisement when MongoDB is not configured.');
    }

    try {
      const coll = await this.getCollection();
      const updateDoc = {
        ...updates,
        updatedAt: new Date().toISOString()
      };
      delete (updateDoc as any).id;
      const result = await withMongoTimeout(
        coll.findOneAndUpdate(
          { id },
          { $set: updateDoc },
          { returnDocument: 'after' }
        ),
        10000,
        `update advertisement ${id}`
      );

      const doc = result && (result as any).value !== undefined ? (result as any).value : result;
      if (!doc) {
        return updatedLocal;
      }
      const { _id, ...rest } = doc;
      return rest as AdvertisementRecord;
    } catch (err: any) {
      if (isTest() && !isMongoConfigured()) {
        return updatedLocal;
      }
      throw new Error(`Failed to update advertisement campaign in MongoDB: ${err?.message || err}`);
    }
  }

  static async deleteAsync(id: string): Promise<boolean> {
    const deletedLocal = this.delete(id);

    if (!isMongoConfigured() && !AdRepository.mockCollection) {
      if (isTest()) {
        return deletedLocal;
      }
      return deletedLocal;
    }

    try {
      const coll = await this.getCollection();
      const res = await withMongoTimeout(coll.deleteOne({ id }), 10000, `delete advertisement ${id}`);
      return Boolean(res.deletedCount && res.deletedCount > 0) || deletedLocal;
    } catch (err) {
      if (isTest()) {
        return deletedLocal;
      }
      throw err;
    }
  }

  static async trackClickAsync(id: string, _options?: any): Promise<AdvertisementRecord | null> {
    const idempotencyKey = typeof _options?.idempotencyKey === 'string' ? _options.idempotencyKey.trim() : '';
    if (idempotencyKey) {
      const compositeKey = `${id}:${idempotencyKey}`;
      if (hasProcessedIdempotencyKey(processedClickKeys, compositeKey)) {
        return this.getByIdAsync(id);
      }
      const ad = await this.getByIdAsync(id);
      if (!ad) return null;
      const updated = await this.updateAsync(id, { clicks: (ad.clicks || 0) + 1 });
      if (updated) {
        recordBoundedIdempotencyKey(processedClickKeys, compositeKey);
      }
      return updated;
    }

    const ad = await this.getByIdAsync(id);
    if (!ad) return null;
    return this.updateAsync(id, { clicks: (ad.clicks || 0) + 1 });
  }

  static async trackImpressionAsync(id: string, _options?: any): Promise<AdvertisementRecord | null> {
    const idempotencyKey = typeof _options?.idempotencyKey === 'string' ? _options.idempotencyKey.trim() : '';
    if (idempotencyKey) {
      const compositeKey = `${id}:${idempotencyKey}`;
      if (hasProcessedIdempotencyKey(processedImpressionKeys, compositeKey)) {
        return this.getByIdAsync(id);
      }
      const ad = await this.getByIdAsync(id);
      if (!ad) return null;
      const updated = await this.updateAsync(id, { impressions: (ad.impressions || 0) + 1 });
      if (updated) {
        recordBoundedIdempotencyKey(processedImpressionKeys, compositeKey);
      }
      return updated;
    }

    const ad = await this.getByIdAsync(id);
    if (!ad) return null;
    return this.updateAsync(id, { impressions: (ad.impressions || 0) + 1 });
  }
}
