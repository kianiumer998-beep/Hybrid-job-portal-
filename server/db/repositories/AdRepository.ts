import { randomUUID } from 'node:crypto';
import type { Collection } from 'mongodb';
import { Database } from '../database';
import { getAdsCollection, isMongoConfigured, withMongoTimeout } from '../mongodb';

const isTest = () => process.env.IS_TEST === 'true';
const isProductionRuntime = () =>
  process.env.NODE_ENV === 'production' ||
  process.env.RENDER === 'true' ||
  Boolean(process.env.RENDER_SERVICE_ID) ||
  process.env.VERCEL === '1';
// In production, never silently fall back to ephemeral JSON storage when MongoDB is missing.
// Tests and local development retain the existing JSON fallback behavior.
let mockAdsCollection: any = null;
const usesMongo = () => (isTest() && mockAdsCollection !== null) || (!isTest() && (isMongoConfigured() || isProductionRuntime()));

const STANDARD_AD_READ_PROJECTION = {
  _id: 0,
  image: 0,
  imageData: 0,
  imageBase64: 0,
  creativeImage: 0
} as const;

const LIGHTWEIGHT_AD_READ_PROJECTION = {
  _id: 0,
  imageUrl: 0,
  image: 0,
  imageData: 0,
  imageBase64: 0,
  creativeImage: 0
} as const;

function stripCreativeImageFields<T extends Record<string, any>>(doc: T): T {
  if (!doc || typeof doc !== 'object') return doc;
  const { imageUrl: _iu, image: _i, imageData: _id, imageBase64: _ib, creativeImage: _ci, ...rest } = doc;
  return rest as T;
}

function getCursorProjection(includeCreativeImage?: boolean) {
  return includeCreativeImage === false ? LIGHTWEIGHT_AD_READ_PROJECTION : STANDARD_AD_READ_PROJECTION;
}

function applySafeSortAndDiskUse(cursor: any, sortSpec: Record<string, 1 | -1>) {
  let next = cursor;
  if (next && typeof next.sort === 'function') {
    next = next.sort(sortSpec);
  }
  if (next && typeof next.allowDiskUse === 'function') {
    next = next.allowDiskUse(true);
  }
  return next;
}

async function resolveAdsCollection(): Promise<Collection<any>> {
  if (isTest() && mockAdsCollection !== null) {
    return mockAdsCollection as Collection<any>;
  }
  return getAdsCollection();
}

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
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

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
    for (const [k, ts] of store.entries()) if (now - ts > IDEMPOTENCY_TTL_MS) store.delete(k);
    while (store.size >= MAX_IDEMPOTENCY_ENTRIES) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      store.delete(oldestKey);
    }
  }
  store.set(key, now);
}

function withoutMongoId<T extends Record<string, any>>(doc: T | null): T | null {
  if (!doc) return null;
  const { _id, ...safe } = doc;
  return safe as T;
}

let migrationPromise: Promise<void> | null = null;
async function ensureLegacyAdsMigrated(): Promise<void> {
  if (!usesMongo() || (isTest() && mockAdsCollection !== null)) return;
  if (!migrationPromise) {
    migrationPromise = (async () => {
      const collection = await resolveAdsCollection();
      // Do not create or rename indexes during a campaign read. Production Atlas already
      // owns the ads indexes (including id_1 and the status/placement + createdAt indexes).
      // Recreating equivalent indexes here with custom names can raise
      // IndexOptionsConflict when Atlas has the same key pattern under its canonical
      // generated name. Because this migration promise gates every ads read, that error
      // makes public, advertiser, and admin campaign lists all fail before querying data.
      // Keep index provisioning out of this request path; only perform the safe,
      // insert-only legacy JSON migration below.
      // Only migrate records from an existing saved file, excluding built-in seed ads.
      // Upsert with $setOnInsert preserves Mongo's current authoritative records.
      const legacyAds = Database.getPersistedAdsForMigration()
        .filter((ad: any) => ad && typeof ad.id === 'string' && ad.id.trim());
      if (!legacyAds.length) return;
      await collection.bulkWrite(legacyAds.map((ad: any) => ({
        updateOne: { filter: { id: String(ad.id) }, update: { $setOnInsert: { ...ad } }, upsert: true }
      })), { ordered: false });
    })().catch((err) => {
      migrationPromise = null;
      throw err;
    });
  }
  await migrationPromise;
}

function buildAdListPipeline(query: Record<string, any>, includeCreativeImage: boolean): any[] {
  const unsetFields = includeCreativeImage
    ? ['_id', 'image', 'imageData', 'imageBase64', 'creativeImage']
    : ['_id', 'imageUrl', 'image', 'imageData', 'imageBase64', 'creativeImage'];

  const stages: any[] = [
    { $match: query },
    { $sort: { createdAt: -1 } }
  ];

  if (includeCreativeImage) {
    // Strip inline data: / oversized Base64 imageUrl payloads inside MongoDB before wire transfer,
    // while keeping normal short hosted URLs (https://...) inline and marking hasInlineCreative.
    const safeImageUrlExpr = {
      $cond: [{ $eq: [{ $type: '$imageUrl' }, 'string'] }, '$imageUrl', '']
    };
    stages.push({
      $set: {
        hasInlineCreative: {
          $let: {
            vars: { iu: safeImageUrlExpr },
            in: {
              $or: [
                { $gt: [{ $strLenCP: '$$iu' }, 2048] },
                { $regexMatch: { input: '$$iu', regex: '^\\s*data:', options: 'i' } },
                { $and: [{ $eq: [{ $type: '$image' }, 'string'] }, { $ne: ['$image', ''] }] },
                { $and: [{ $eq: [{ $type: '$imageData' }, 'string'] }, { $ne: ['$imageData', ''] }] },
                { $and: [{ $eq: [{ $type: '$imageBase64' }, 'string'] }, { $ne: ['$imageBase64', ''] }] },
                { $and: [{ $eq: [{ $type: '$creativeImage' }, 'string'] }, { $ne: ['$creativeImage', ''] }] }
              ]
            }
          }
        },
        imageUrl: {
          $let: {
            vars: { iu: safeImageUrlExpr },
            in: {
              $cond: {
                if: {
                  $and: [
                    { $gt: [{ $strLenCP: '$$iu' }, 0] },
                    { $lte: [{ $strLenCP: '$$iu' }, 2048] },
                    { $not: [{ $regexMatch: { input: '$$iu', regex: '^\\s*data:', options: 'i' } }] }
                  ]
                },
                then: '$$iu',
                else: '$$REMOVE'
              }
            }
          }
        }
      }
    });
  }

  stages.push({ $unset: unsetFields });
  return stages;
}

function sanitizeInlineDataUrlField<T extends Record<string, any>>(doc: T | null): T | null {
  if (!doc || typeof doc !== 'object') return doc;
  const copy: Record<string, any> = { ...doc };
  const rawImageUrl = typeof copy.imageUrl === 'string' ? copy.imageUrl : '';
  const hasHugeOrDataUrl = rawImageUrl.length > 2048 || /^\s*data:/i.test(rawImageUrl);
  const hasOtherInline = ['image', 'imageData', 'imageBase64', 'creativeImage'].some(
    (k) => typeof copy[k] === 'string' && copy[k].length > 0
  );
  delete copy.image;
  delete copy.imageData;
  delete copy.imageBase64;
  delete copy.creativeImage;
  if (hasHugeOrDataUrl) {
    delete copy.imageUrl;
  }
  if (hasHugeOrDataUrl || hasOtherInline) {
    copy.hasInlineCreative = true;
  }
  return copy as T;
}

async function executeAdListQuery(
  collection: Collection<any>,
  query: Record<string, any>,
  includeCreativeImage: boolean,
  maxTimeMS: number,
  timeoutMs: number,
  label: string
): Promise<AdvertisementRecord[]> {
  if (typeof (collection as any).aggregate === 'function') {
    const pipeline = buildAdListPipeline(query, includeCreativeImage);
    const cursor = (collection as any).aggregate(pipeline, {
      allowDiskUse: true,
      maxTimeMS
    });
    const docs = await withMongoTimeout<any[]>(
      cursor.toArray(),
      timeoutMs,
      label,
      { cursor, collection: 'ads', slowThresholdMs: 500 }
    );
    return (docs || []).map((doc: any) => withoutMongoId(doc) as AdvertisementRecord);
  }

  const projection = getCursorProjection(includeCreativeImage);
  const cursor = applySafeSortAndDiskUse(
    collection.find(query, { maxTimeMS, projection }),
    { createdAt: -1 }
  );
  const docs = await withMongoTimeout<any[]>(
    cursor.toArray(),
    timeoutMs,
    label,
    { cursor, collection: 'ads', slowThresholdMs: 500 }
  );
  return (docs || []).map((doc: any) => {
    const clean = withoutMongoId(doc) as AdvertisementRecord;
    return includeCreativeImage ? (sanitizeInlineDataUrlField(clean) as AdvertisementRecord) : stripCreativeImageFields(clean);
  });
}

export class AdRepository {
  static setMockCollectionForTests(collection: any | null): void {
    if (!isTest()) return;
    mockAdsCollection = collection;
  }

  // Synchronous methods are retained for legacy/test callers. Production Mongo routes use
  // the async methods below so they never read/write ads.json accidentally.
  static getAll(filters?: { status?: string; placement?: string }): AdvertisementRecord[] {
    if (usesMongo()) throw new Error('MongoDB is configured. Use AdRepository.getAllAsync for authoritative campaign reads.');
    let ads = Database.getAds() || [];
    if (filters?.status) ads = ads.filter(a => a.status === filters.status);
    if (filters?.placement) ads = ads.filter(a => a.placement === filters.placement);
    return ads;
  }

  static getById(id: string): AdvertisementRecord | null {
    if (usesMongo()) throw new Error('MongoDB is configured. Use AdRepository.getByIdAsync for authoritative campaign reads.');
    const ads = Database.getAds() || [];
    return ads.find(a => a.id === id) || null;
  }

  static findByWalletTxId(walletTxId: string): AdvertisementRecord | null {
    if (usesMongo()) throw new Error('MongoDB is configured. Use AdRepository.findByWalletTxIdAsync.');
    if (!walletTxId) return null;
    return (Database.getAds() || []).find((a: any) => a &&
      [a.walletTxId, a.paymentTransactionId, a.transactionRef].some(v => String(v || '') === String(walletTxId))) || null;
  }

  static findByIdempotencyKey(key: string): AdvertisementRecord | null {
    if (usesMongo()) throw new Error('MongoDB is configured. Use AdRepository.findByIdempotencyKeyAsync.');
    if (!key) return null;
    return (Database.getAds() || []).find((a: any) => a && String(a.idempotencyKey || '') === String(key)) || null;
  }

  static create(adData: Partial<AdvertisementRecord>): AdvertisementRecord {
    if (usesMongo()) throw new Error('MongoDB is configured. Use AdRepository.createAsync for authoritative campaign persistence.');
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
    if (usesMongo()) throw new Error('MongoDB is configured. Use AdRepository.updateAsync for authoritative campaign persistence.');
    const ads = Database.getAds() || [];
    const idx = ads.findIndex(a => a.id === id);
    if (idx === -1) return null;
    const updated = { ...ads[idx], ...updates, updatedAt: new Date().toISOString() };
    ads[idx] = updated;
    Database.saveAds(ads);
    return updated;
  }

  static delete(id: string): boolean {
    if (usesMongo()) throw new Error('MongoDB is configured. Use AdRepository.deleteAsync for authoritative campaign persistence.');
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


  static async getAllAsync(
    filters?: { status?: string; statuses?: string[]; placement?: string },
    options?: { includeCreativeImage?: boolean }
  ): Promise<AdvertisementRecord[]> {
    const includeCreativeImage = options?.includeCreativeImage !== false;
    if (!usesMongo()) {
      let ads = this.getAll({ status: filters?.status, placement: filters?.placement });
      if (Array.isArray(filters?.statuses) && filters.statuses.length > 0) {
        const allowed = new Set(filters.statuses);
        ads = ads.filter((a) => allowed.has(String(a.status)));
      }
      return includeCreativeImage ? ads : ads.map((ad) => stripCreativeImageFields(ad));
    }
    await ensureLegacyAdsMigrated();
    const query: Record<string, any> = {};
    if (Array.isArray(filters?.statuses) && filters.statuses.length > 0) {
      query.status = { $in: filters.statuses };
    } else if (filters?.status) {
      query.status = filters.status;
    }
    if (filters?.placement) query.placement = filters.placement;
    const collection = await resolveAdsCollection();
    return executeAdListQuery(collection, query, includeCreativeImage, 18000, 22000, 'ads list');
  }

  /**
   * Reads only approved, currently-active campaign records used by public placements.
   * Filtering approval status in MongoDB avoids loading pending/rejected campaigns
   * into the public inventory before the schedule check.
   */
  static async getPublicActiveApprovedAsync(filters?: { placement?: string }): Promise<AdvertisementRecord[]> {
    if (!usesMongo()) {
      return this.getAll({ status: 'active', placement: filters?.placement })
        .filter((ad: any) => ad && ad.approvalStatus === 'Approved');
    }
    await ensureLegacyAdsMigrated();
    const query: Record<string, any> = { status: 'active', approvalStatus: 'Approved' };
    if (filters?.placement) query.placement = filters.placement;
    const collection = await resolveAdsCollection();
    return executeAdListQuery(collection, query, true, 12000, 15000, 'public ads list');
  }

  /**
   * Retrieves campaigns for one authenticated owner with a Mongo-side owner filter.
   * This replaces fetching the entire campaign collection and filtering it in Node.
   * All legacy owner aliases are included to preserve older account records.
   */
  static async getOwnedAsync(
    userId: string,
    filters?: { status?: string; placement?: string }
  ): Promise<AdvertisementRecord[]> {
    const ownerId = String(userId || '').trim();
    if (!ownerId) return [];
    const ownerFields = ['submittedByUserId', 'ownerUserId', 'advertiserUserId', 'createdByUserId', 'userId'];
    if (!usesMongo()) {
      return this.getAll(filters).filter((ad: any) =>
        ownerFields.some((field) => ad && ad[field] !== undefined && ad[field] !== null && String(ad[field]).trim() === ownerId)
      );
    }
    await ensureLegacyAdsMigrated();
    const query: Record<string, any> = {
      $or: ownerFields.map((field) => ({ [field]: ownerId }))
    };
    if (filters?.status) query.status = filters.status;
    if (filters?.placement) query.placement = filters.placement;
    const collection = await resolveAdsCollection();
    return executeAdListQuery(collection, query, true, 12000, 15000, 'owner ads list');
  }

  static async getCreativeByIdAsync(id: string): Promise<AdvertisementRecord | null> {
    if (!id) return null;
    if (!usesMongo()) return this.getById(id);
    await ensureLegacyAdsMigrated();
    const collection = await resolveAdsCollection();
    return withoutMongoId(
      await withMongoTimeout(
        collection.findOne(
          { id: String(id) },
          {
            maxTimeMS: 8000,
            projection: {
              _id: 0,
              id: 1,
              status: 1,
              approvalStatus: 1,
              scheduledStartAt: 1,
              scheduledEndAt: 1,
              startDate: 1,
              endDate: 1,
              submittedByUserId: 1,
              ownerUserId: 1,
              advertiserUserId: 1,
              createdByUserId: 1,
              userId: 1,
              imageUrl: 1,
              image: 1,
              imageData: 1,
              imageBase64: 1,
              creativeImage: 1
            }
          }
        ),
        10000,
        'ad creative lookup',
        { collection: 'ads', slowThresholdMs: 500 }
      )
    );
  }

  static async getByIdAsync(id: string): Promise<AdvertisementRecord | null> {
    if (!id) return null;
    if (!usesMongo()) return this.getById(id);
    await ensureLegacyAdsMigrated();
    const collection = await resolveAdsCollection();
    if (typeof (collection as any).aggregate === 'function') {
      const docs = await executeAdListQuery(collection, { id: String(id) }, true, 8000, 10000, 'ad lookup');
      return docs[0] || null;
    }
    return sanitizeInlineDataUrlField(withoutMongoId(
      await withMongoTimeout(
        collection.findOne(
          { id: String(id) },
          { maxTimeMS: 8000, projection: STANDARD_AD_READ_PROJECTION }
        ),
        10000,
        'ad lookup',
        { collection: 'ads', slowThresholdMs: 500 }
      )
    ));
  }

  static async findByWalletTxIdAsync(walletTxId: string): Promise<AdvertisementRecord | null> {
    if (!walletTxId) return null;
    if (!usesMongo()) return this.findByWalletTxId(walletTxId);
    await ensureLegacyAdsMigrated();
    const collection = await resolveAdsCollection();
    const doc = await withMongoTimeout(
      collection.findOne(
        {
          $or: [
            { walletTxId: String(walletTxId) },
            { paymentTransactionId: String(walletTxId) },
            { transactionRef: String(walletTxId) }
          ]
        },
        { maxTimeMS: 8000, projection: LIGHTWEIGHT_AD_READ_PROJECTION }
      ),
      10000,
      'ad transaction lookup',
      { collection: 'ads', slowThresholdMs: 500 }
    );
    return withoutMongoId(doc);
  }

  static async findByIdempotencyKeyAsync(key: string): Promise<AdvertisementRecord | null> {
    if (!key) return null;
    if (!usesMongo()) return this.findByIdempotencyKey(key);
    await ensureLegacyAdsMigrated();
    const collection = await resolveAdsCollection();
    return withoutMongoId(
      await withMongoTimeout(
        collection.findOne(
          { idempotencyKey: String(key) },
          { maxTimeMS: 8000, projection: LIGHTWEIGHT_AD_READ_PROJECTION }
        ),
        10000,
        'ad idempotency lookup',
        { collection: 'ads', slowThresholdMs: 500 }
      )
    );
  }

  static async createAsync(adData: Partial<AdvertisementRecord>): Promise<AdvertisementRecord> {
    if (!usesMongo()) return this.create(adData);

    const persistenceStartedAt = Date.now();
    const persistenceRequestId = randomUUID();
    const persistenceStages: Record<string, number> = {};
    const measurePersistenceStage = async <T>(stage: string, operation: () => Promise<T>): Promise<T> => {
      const stageStartedAt = Date.now();
      try {
        return await operation();
      } finally {
        persistenceStages[stage] = (persistenceStages[stage] || 0) + (Date.now() - stageStartedAt);
      }
    };

    try {
      // Split the old campaign_insert measurement into its actual components.
      // This distinguishes migration/connection setup delay from the MongoDB insert.
      await measurePersistenceStage('legacy_ads_migration', () => ensureLegacyAdsMigrated());
      const collection = await measurePersistenceStage('ads_collection_acquisition', () => resolveAdsCollection());

      // The unique id index is provisioned in MongoDB, not created during campaign submission.
      // Keeping index DDL out of request handlers avoids Atlas index-option conflicts and
      // prevents every new campaign submission from depending on index-management privileges.
      const now = new Date().toISOString();
      // Store authenticated ownership consistently for both current and legacy account readers.
      const authenticatedOwnerId = String(adData.submittedByUserId || '').trim();
      const newAd: AdvertisementRecord = {
        id: adData.id || `ad-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        title: adData.title || 'Untitled Advertisement',
        placement: adData.placement || 'sidebar',
        status: adData.status || 'active',
        createdAt: now,
        updatedAt: now,
        clicks: adData.clicks ?? 0,
        impressions: adData.impressions ?? 0,
        ...adData,
        ...(authenticatedOwnerId ? {
          submittedByUserId: authenticatedOwnerId,
          ownerUserId: authenticatedOwnerId,
          advertiserUserId: authenticatedOwnerId,
          createdByUserId: authenticatedOwnerId,
          userId: authenticatedOwnerId
        } : {})
      };
      try {
        await measurePersistenceStage('mongo_insert', () =>
          withMongoTimeout(collection.insertOne({ ...newAd }), 12000, 'ad create', { collection: 'ads', slowThresholdMs: 500 })
        );
      } catch (insertError: any) {
        // Promise.race timeouts do not cancel the MongoDB write. The insert may still
        // commit after the HTTP request times out, so callers must NOT refund/release
        // payment or subscription credit until the same purchase is reconciled.
        if (insertError?.name === 'MongoNetworkTimeoutError' &&
            String(insertError?.message || '').includes('ad create timed out')) {
          const uncertainError: any = new Error('Campaign save is taking longer than expected; persistence must be reconciled.');
          uncertainError.name = 'AdCampaignPersistenceUncertainError';
          uncertainError.statusCode = 503;
          uncertainError.persistenceOutcomeUnknown = true;
          uncertainError.campaignId = newAd.id;
          throw uncertainError;
        }
        throw insertError;
      }
      return newAd;
    } finally {
      // No campaign, user, payment, or idempotency identifiers are logged here.
      console.info('[AdPersistenceTiming]', JSON.stringify({
        requestId: persistenceRequestId,
        operation: 'create',
        totalMs: Date.now() - persistenceStartedAt,
        stages: persistenceStages
      }));
    }
  }

  static async updateAsync(id: string, updates: Partial<AdvertisementRecord>): Promise<AdvertisementRecord | null> {
    if (!usesMongo()) return this.update(id, updates);
    await ensureLegacyAdsMigrated();
    const collection = await resolveAdsCollection();
    const safeUpdates: Record<string, any> = { ...updates };
    delete safeUpdates._id;
    delete safeUpdates.id;
    const updated = await withMongoTimeout(collection.findOneAndUpdate(
      { id: String(id) },
      { $set: { ...safeUpdates, updatedAt: new Date().toISOString() } },
      { returnDocument: 'after', projection: STANDARD_AD_READ_PROJECTION, maxTimeMS: 10000 }
    ), 12000, 'ad update', { collection: 'ads', slowThresholdMs: 500 });
    return sanitizeInlineDataUrlField(withoutMongoId(updated as any));
  }

  /**
   * Atomically claims a campaign review settlement across all application instances.
   * A stale PROCESSING lease can be reclaimed for the same review action after timeout;
   * a different action is never allowed to steal an unresolved settlement.
   */
  static async claimReviewSettlementAsync(
    id: string,
    operation: Record<string, any>
  ): Promise<AdvertisementRecord | null> {
    const now = new Date();
    const leaseExpiresAt = new Date(now.getTime() + 2 * 60 * 1000).toISOString();
    const claim = {
      ...operation,
      state: 'PROCESSING',
      claimId: randomUUID(),
      leaseExpiresAt
    };

    if (!usesMongo()) {
      // This synchronous read/check/write has no await point, so it is serialized
      // within the single-process JSON fallback. Production is guarded to use MongoDB.
      const current = this.getById(id);
      const currentSettlement = current?.reviewSettlement;
      if (currentSettlement?.state === 'PROCESSING') {
        // Never let an expired or legacy lease for another action be taken over.
        if (String(currentSettlement.action || '') !== String(operation.action || '')) return null;
        const expiresAt = Date.parse(String(currentSettlement.leaseExpiresAt || ''));
        if (Number.isFinite(expiresAt) && expiresAt > now.getTime()) return null;
      }
      return this.update(id, { reviewSettlement: claim });
    }

    await ensureLegacyAdsMigrated();
    const collection = await resolveAdsCollection();
    const updated = await withMongoTimeout(collection.findOneAndUpdate(
      {
        id: String(id),
        $or: [
          { reviewSettlement: { $exists: false } },
          { 'reviewSettlement.state': { $ne: 'PROCESSING' } },
          {
            $and: [
              { 'reviewSettlement.state': 'PROCESSING' },
              { 'reviewSettlement.action': String(operation.action || '') },
              {
                $or: [
                  { 'reviewSettlement.leaseExpiresAt': { $lte: now.toISOString() } },
                  { 'reviewSettlement.leaseExpiresAt': { $exists: false } },
                  { 'reviewSettlement.leaseExpiresAt': null }
                ]
              }
            ]
          }
        ]
      },
      { $set: { reviewSettlement: claim, updatedAt: now.toISOString() } },
      { returnDocument: 'after', projection: STANDARD_AD_READ_PROJECTION, maxTimeMS: 10000 }
    ), 12000, 'campaign review settlement claim', { collection: 'ads', slowThresholdMs: 500 });
    return sanitizeInlineDataUrlField(withoutMongoId(updated as any));
  }

  static async deleteAsync(id: string): Promise<boolean> {
    if (!usesMongo()) return this.delete(id);
    await ensureLegacyAdsMigrated();
    const collection = await resolveAdsCollection();
    const result = await withMongoTimeout(
      collection.deleteOne({ id: String(id) }, { maxTimeMS: 10000 }),
      12000,
      'ad delete',
      { collection: 'ads', slowThresholdMs: 500 }
    );
    return result.deletedCount === 1;
  }

  static async trackClickAsync(id: string, options?: any): Promise<AdvertisementRecord | null> {
    const key = typeof options?.idempotencyKey === 'string' ? options.idempotencyKey.trim() : '';
    const composite = key ? `${id}:${key}` : '';
    if (composite && hasProcessedIdempotencyKey(processedClickKeys, composite)) return this.getByIdAsync(id);
    if (!usesMongo()) {
      this.recordClick(id);
      if (composite) recordBoundedIdempotencyKey(processedClickKeys, composite);
      return this.getByIdAsync(id);
    }
    await ensureLegacyAdsMigrated();
    const collection = await resolveAdsCollection();
    const result = await withMongoTimeout(collection.findOneAndUpdate(
      { id: String(id) },
      { $inc: { clicks: 1 }, $set: { updatedAt: new Date().toISOString() } },
      { returnDocument: 'after', projection: STANDARD_AD_READ_PROJECTION, maxTimeMS: 8000 }
    ), 10000, 'ad click', { collection: 'ads', slowThresholdMs: 500 });
    if (result && composite) recordBoundedIdempotencyKey(processedClickKeys, composite);
    return sanitizeInlineDataUrlField(withoutMongoId(result as any));
  }

  static async trackImpressionAsync(id: string, options?: any): Promise<AdvertisementRecord | null> {
    const key = typeof options?.idempotencyKey === 'string' ? options.idempotencyKey.trim() : '';
    const composite = key ? `${id}:${key}` : '';
    if (composite && hasProcessedIdempotencyKey(processedImpressionKeys, composite)) return this.getByIdAsync(id);
    if (!usesMongo()) {
      this.recordImpression(id);
      if (composite) recordBoundedIdempotencyKey(processedImpressionKeys, composite);
      return this.getByIdAsync(id);
    }
    await ensureLegacyAdsMigrated();
    const collection = await resolveAdsCollection();
    const result = await withMongoTimeout(collection.findOneAndUpdate(
      { id: String(id) },
      { $inc: { impressions: 1 }, $set: { updatedAt: new Date().toISOString() } },
      { returnDocument: 'after', projection: STANDARD_AD_READ_PROJECTION, maxTimeMS: 8000 }
    ), 10000, 'ad impression', { collection: 'ads', slowThresholdMs: 500 });
    if (result && composite) recordBoundedIdempotencyKey(processedImpressionKeys, composite);
    return sanitizeInlineDataUrlField(withoutMongoId(result as any));
  }
}
