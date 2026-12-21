import { Database } from '../database';
import { UserRepository } from './UserRepository';
import { JobRepository } from './JobRepository';
import { AuditRepository } from './AuditRepository';
import { AdRepository } from './AdRepository';
import { PricingRepository } from './PricingRepository';
import { getMongoDb, isMongoConfigured, withMongoTimeout } from '../mongodb';

const activeCompensationLocks = new Set<string>();
const activeEscrowSettlementLocks = new Set<string>();
const isTest = () => process.env.IS_TEST === 'true';
let mockTransactionsCollection: any = null;
const isMockMongoActive = () =>
  isTest() && process.env.NODE_ENV !== 'production' && mockTransactionsCollection !== null;
const isProductionRuntime = () =>
  process.env.NODE_ENV === 'production' ||
  process.env.RENDER === 'true' ||
  Boolean(process.env.RENDER_SERVICE_ID) ||
  process.env.VERCEL === '1';
const isMongoActive = () =>
  isMockMongoActive() || (!isTest() && (isMongoConfigured() || isProductionRuntime()));
const isPureInMemoryTest = () => isTest() && !isMockMongoActive();
const inMemoryTransactions = new Map<string, any>();

export const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

export class TransactionIndexInitializationError extends Error {
  code: string;
  statusCode: number;
  constructor(
    message = 'Transaction storage is temporarily not ready while verifying database indexes. No new payment was recorded.'
  ) {
    super(message);
    this.name = 'TransactionIndexInitializationError';
    this.code = 'TRANSACTION_INDEX_NOT_READY';
    this.statusCode = 503;
  }
}

export class InvalidIdempotencyKeyError extends Error {
  code: string;
  statusCode: number;
  constructor(message = 'Invalid idempotencyKey.') {
    super(message);
    this.name = 'InvalidIdempotencyKeyError';
    this.code = 'INVALID_IDEMPOTENCY_KEY';
    this.statusCode = 400;
  }
}

function sanitizeKeyPattern(rawPattern: unknown): Record<string, 1 | -1 | true> | undefined {
  if (!rawPattern || typeof rawPattern !== 'object' || Array.isArray(rawPattern)) {
    return undefined;
  }
  const allowedFields = new Set(['id', 'transactionId', 'idempotencyKey']);
  const safe: Record<string, 1 | -1 | true> = {};
  for (const [k, v] of Object.entries(rawPattern)) {
    if (allowedFields.has(k) && (v === 1 || v === -1 || v === true)) {
      safe[k] = v;
    }
  }
  return Object.keys(safe).length > 0 ? safe : undefined;
}

export class MongoDuplicateTransactionError extends Error {
  code: number;
  keyPattern?: Record<string, 1 | -1 | true>;
  constructor(
    message = 'A transaction with this reference or idempotency key already exists.',
    code: number = 11000,
    keyPattern?: unknown
  ) {
    super(message);
    this.name = 'MongoDuplicateTransactionError';
    this.code = code;
    const safePattern = sanitizeKeyPattern(keyPattern);
    if (safePattern) {
      this.keyPattern = safePattern;
    }
  }
}

function wrapMongoTransactionError(err: any): never {
  if (
    err instanceof TransactionIndexInitializationError ||
    err instanceof MongoDuplicateTransactionError ||
    err instanceof InvalidIdempotencyKeyError
  ) {
    throw err;
  }
  if (
    err &&
    (err.code === 11000 ||
      err.code === '11000' ||
      (typeof err.message === 'string' && (err.message.includes('E11000') || /duplicate key/i.test(err.message))))
  ) {
    throw new MongoDuplicateTransactionError(
      'A transaction with this reference or idempotency key already exists.',
      11000,
      err.keyPattern
    );
  }
  throw new Error('Transaction database operation failed.');
}

export function normalizeIdempotencyKey(key: unknown): string | undefined {
  if (key === undefined || key === null) {
    return undefined;
  }
  if (typeof key !== 'string') {
    throw new InvalidIdempotencyKeyError('Invalid idempotencyKey: must be a string.');
  }
  const trimmed = key.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (trimmed.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new InvalidIdempotencyKeyError(
      `idempotencyKey exceeds maximum length of ${MAX_IDEMPOTENCY_KEY_LENGTH} characters.`
    );
  }
  return trimmed;
}

export type CompensationStatusState =
  | 'Compensating'
  | 'Compensated'
  | 'CompensationUncertain';

export type DepositVerificationState =
  | 'Crediting'
  | 'Completed'
  | 'CreditUncertain';

async function getTransactionsCollection() {
  if (isMockMongoActive()) {
    return mockTransactionsCollection;
  }
  const db = await getMongoDb();
  return db.collection('transactions');
}

let indexInitializationPromise: Promise<void> | null = null;
let indexesReady = false;

type TransactionUniqueField = 'id' | 'transactionId' | 'idempotencyKey';

function isPlainRecord(value: unknown): value is Record<string, any> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function hasExactSingleFieldKey(index: any, field: TransactionUniqueField): boolean {
  if (!index || !isPlainRecord(index.key)) return false;
  const keys = Object.entries(index.key);
  return keys.length === 1 && keys[0][0] === field && keys[0][1] === 1;
}

function isExactStringPartialFilter(filter: unknown, field: TransactionUniqueField): boolean {
  if (!isPlainRecord(filter)) return false;
  const topKeys = Object.keys(filter);
  if (topKeys.length !== 1 || topKeys[0] !== field) return false;
  const condition = filter[field];
  if (!isPlainRecord(condition)) return false;
  const condKeys = Object.keys(condition);
  return condKeys.length === 1 && condKeys[0] === '$type' && condition.$type === 'string';
}

function isCompatibleTransactionIndex(index: any, field: TransactionUniqueField): boolean {
  if (!hasExactSingleFieldKey(index, field)) return false;
  if (index.unique !== true) return false;
  if (field === 'id') {
    return !index.partialFilterExpression;
  }
  if (index.sparse === true) {
    return false;
  }
  return isExactStringPartialFilter(index.partialFilterExpression, field);
}

function getTargetIndexOptions(field: TransactionUniqueField): Record<string, any> {
  if (field === 'id') {
    return { unique: true, sparse: true };
  }
  return {
    unique: true,
    partialFilterExpression: { [field]: { $type: 'string' } }
  };
}

async function ensureUniqueTransactionIndex(coll: any, field: TransactionUniqueField): Promise<void> {
  const keyPattern = { [field]: 1 };
  const indexes = await coll.listIndexes().toArray();
  const matching = (Array.isArray(indexes) ? indexes : []).filter((index: any) =>
    hasExactSingleFieldKey(index, field)
  );

  if (matching.length > 0) {
    const compatible = matching.length === 1 && isCompatibleTransactionIndex(matching[0], field);
    if (compatible) return;
    const reason = matching.some((index: any) => index?.unique !== true)
      ? 'is not unique'
      : 'has an incompatible index definition or partialFilterExpression';
    const conflict: any = new Error(
      `Existing transactions index for "${field}" ${reason}. A safe index migration is required; no index was dropped.`
    );
    conflict.code = 86;
    conflict.keyPattern = keyPattern;
    throw conflict;
  }

  try {
    await coll.createIndex(keyPattern, getTargetIndexOptions(field));
  } catch (createError: any) {
    // Another server instance may have created the index between listIndexes
    // and createIndex. Re-check before treating the operation as a failure.
    const refreshed = await coll.listIndexes().toArray();
    const refreshedMatching = (Array.isArray(refreshed) ? refreshed : []).filter((index: any) =>
      hasExactSingleFieldKey(index, field)
    );
    const compatible =
      refreshedMatching.length === 1 && isCompatibleTransactionIndex(refreshedMatching[0], field);
    if (!compatible) throw createError;
  }
}

export async function ensureTransactionIndexesReady(): Promise<void> {
  if (isPureInMemoryTest() || !isMongoActive()) {
    indexesReady = true;
    return;
  }
  if (indexesReady) return;

  if (indexInitializationPromise) {
    return indexInitializationPromise;
  }

  const currentInit = (async () => {
    try {
      const coll = await getTransactionsCollection();
      // Verify existing MongoDB indexes before creating any index:
      // - `id` uses a global unique index.
      // - `transactionId` and `idempotencyKey` use Option B partial unique indexes
      //   scoped to `{ [field]: { $type: 'string' } }` so omitted/null keys do not collide.
      await ensureUniqueTransactionIndex(coll, 'id');
      await ensureUniqueTransactionIndex(coll, 'transactionId');
      await ensureUniqueTransactionIndex(coll, 'idempotencyKey');
      indexesReady = true;
      console.log('[PaymentRepository] MongoDB unique indexes verified successfully on transactions collection.');
    } catch (err: any) {
      indexesReady = false;
      console.error(
        '[PaymentRepository] Error: Transaction index initialization failed:',
        {
          code: err?.code ?? 'INDEX_INIT_FAILED',
          name: err?.name ?? 'Error',
          message: typeof err?.message === 'string' ? err.message : 'No error message provided'
        }
      );
      throw new TransactionIndexInitializationError();
    } finally {
      if (indexInitializationPromise === currentInit) {
        indexInitializationPromise = null;
      }
    }
  })();

  indexInitializationPromise = currentInit;
  return currentInit;
}

export function areTransactionIndexesReady(): boolean {
  if (isPureInMemoryTest() || !isMongoActive()) return true;
  return indexesReady;
}

export function setMockTransactionsCollectionForTests(coll: any): void {
  if (!isTest() || process.env.NODE_ENV === 'production') {
    throw new Error('Mock transactions collection can only be configured in non-production test mode.');
  }
  mockTransactionsCollection = coll;
}

export function resetTransactionIndexStateForTests(): void {
  if (!isTest() || process.env.NODE_ENV === 'production') {
    throw new Error('Transaction index state reset is restricted to non-production test mode.');
  }
  indexesReady = false;
  indexInitializationPromise = null;
  mockTransactionsCollection = null;
  inMemoryTransactions.clear();
}

export class PaymentRepository {
  static isTransactionCompensated(tx: any): boolean {
    if (!tx) return false;
    return Boolean(
      tx.compensated === true ||
      tx.refunded === true ||
      tx.status === 'Refunded' ||
      tx.compensationStatus === 'Compensated' ||
      tx.compensatedAt ||
      tx.refundReferenceId
    );
  }

  static isCompensationInProgressOrUncertain(tx: any): boolean {
    if (!tx) return false;
    return Boolean(
      tx.compensationStatus === 'Compensating' ||
      tx.compensationStatus === 'CompensationUncertain'
    );
  }

  static getAll(userId?: string, options?: { includeProofScreenshot?: boolean }): any[] {
    const includeProof = options?.includeProofScreenshot !== false;
    let txs = isPureInMemoryTest()
      ? Array.from(inMemoryTransactions.values())
      : Database.getTransactions();
    if (userId) {
      txs = txs.filter(t => t && String(t.userId || '') === String(userId));
    }
    if (!includeProof) {
      return txs.map((t: any) => {
        if (!t) return t;
        const { proofScreenshotUrl, ...rest } = t;
        return {
          ...rest,
          hasProofScreenshot: Boolean(
            t.hasProofScreenshot ||
            (typeof proofScreenshotUrl === 'string' && proofScreenshotUrl.trim().length > 0)
          )
        };
      });
    }
    return txs;
  }

  static async getAllAsync(userId?: string, options?: { includeProofScreenshot?: boolean }, maxRecords?: number): Promise<any[]> {
    const includeProof = options?.includeProofScreenshot !== false;
    const boundedLimit = Number.isSafeInteger(maxRecords) && Number(maxRecords) > 0
      ? Math.min(10000, Number(maxRecords))
      : undefined;
    if (isPureInMemoryTest()) {
      const records = this.getAll(userId, options);
      return boundedLimit ? records.slice(0, boundedLimit) : records;
    }
    if (isMongoActive()) {
      try {
        const coll = await getTransactionsCollection();
        const query = userId ? { userId: String(userId) } : {};
        if (!includeProof && !isMockMongoActive()) {
          let cursor = coll.find(query, { maxTimeMS: 12000, projection: { _id: 0, proofScreenshotUrl: 0 } }).sort({ createdAt: -1 });
          if (boundedLimit) cursor = cursor.limit(boundedLimit);
          if (typeof (cursor as any).allowDiskUse === 'function') {
            cursor = (cursor as any).allowDiskUse(true);
          }
          let proofCursor = coll.find(
            { ...query, proofScreenshotUrl: { $type: 'string', $ne: '' } },
            { maxTimeMS: 12000, projection: { _id: 0, id: 1 } }
          );
          if (boundedLimit) proofCursor = proofCursor.limit(boundedLimit);
          const [docs, proofDocs] = await Promise.all([
            withMongoTimeout<any[]>(cursor.toArray(), 15000, 'transactions list', {
              cursor,
              collection: 'transactions',
              slowThresholdMs: 500
            }),
            withMongoTimeout<any[]>(proofCursor.toArray(), 15000, 'transactions proof-id list', {
              cursor: proofCursor,
              collection: 'transactions',
              slowThresholdMs: 500
            })
          ]);
          const proofIdSet = new Set((proofDocs || []).map((d: any) => String(d?.id || '')));
          return (docs || []).map((d: any) => {
            const { _id, ...safe } = d;
            return {
              ...safe,
              hasProofScreenshot: Boolean(safe.hasProofScreenshot || proofIdSet.has(String(safe.id || '')))
            };
          });
        }

        let cursor = coll.find(query, { maxTimeMS: 12000 }).sort({ createdAt: -1 });
        if (boundedLimit) cursor = cursor.limit(boundedLimit);
        if (typeof (cursor as any).allowDiskUse === 'function') {
          cursor = (cursor as any).allowDiskUse(true);
        }
        const docs = await withMongoTimeout<any[]>(cursor.toArray(), 15000, 'transactions list', {
          cursor,
          collection: 'transactions',
          slowThresholdMs: 500
        });
        return (docs || []).map((d: any) => {
          const { _id, ...safe } = d;
          if (!includeProof) {
            const { proofScreenshotUrl, ...withoutProof } = safe;
            return {
              ...withoutProof,
              hasProofScreenshot: Boolean(
                safe.hasProofScreenshot ||
                (typeof proofScreenshotUrl === 'string' && proofScreenshotUrl.trim().length > 0)
              )
            };
          }
          return safe;
        });
      } catch (err: any) {
        wrapMongoTransactionError(err);
      }
    }
    return this.getAll(userId, options);
  }

  static getById(id: string): any | null {
    if (isPureInMemoryTest()) return inMemoryTransactions.get(id) || null;
    const txs = Database.getTransactions();
    return txs.find(t => t && String(t.id) === String(id)) || null;
  }

  static async getByIdAsync(id: string): Promise<any | null> {
    if (!id) return null;
    if (isPureInMemoryTest()) return this.getById(id);
    if (isMongoActive()) {
      try {
        const coll = await getTransactionsCollection();
        const doc = await withMongoTimeout<any>(
          coll.findOne({ id: String(id) }, { maxTimeMS: 8000 }),
          10000,
          'transaction lookup by id',
          { collection: 'transactions', slowThresholdMs: 500 }
        );
        if (doc) {
          const { _id, ...safe } = doc;
          return safe;
        }
        return null;
      } catch (err: any) {
        wrapMongoTransactionError(err);
      }
    }
    return this.getById(id);
  }

  static async getByIdsMapAsync(ids: string[]): Promise<Map<string, any>> {
    const result = new Map<string, any>();
    const uniqueIds = Array.from(
      new Set((Array.isArray(ids) ? ids : []).map((id) => String(id || '').trim()).filter(Boolean))
    );
    if (uniqueIds.length === 0) return result;

    if (isPureInMemoryTest()) {
      for (const id of uniqueIds) {
        const tx = inMemoryTransactions.get(id);
        if (tx) result.set(id, tx);
      }
      return result;
    }

    if (isMongoActive()) {
      try {
        const coll = await getTransactionsCollection();
        const cursor = coll.find(
          { id: { $in: uniqueIds } },
          {
            maxTimeMS: 8000,
            projection: {
              _id: 0,
              id: 1,
              type: 1,
              status: 1,
              amount: 1,
              currency: 1,
              plan: 1,
              refunded: 1,
              compensated: 1,
              compensationStatus: 1,
              compensatedAt: 1,
              refundReferenceId: 1
            }
          }
        );
        const docs = await withMongoTimeout<any[]>(
          cursor.toArray(),
          10000,
          'batch transactions by id',
          { cursor, collection: 'transactions', slowThresholdMs: 500 }
        );
        for (const doc of docs || []) {
          if (doc && doc.id) {
            const { _id, ...safe } = doc;
            result.set(String(safe.id), safe);
          }
        }
        return result;
      } catch (err: any) {
        wrapMongoTransactionError(err);
      }
    }

    const idSet = new Set(uniqueIds);
    for (const tx of Database.getTransactions()) {
      if (tx && tx.id && idSet.has(String(tx.id))) {
        result.set(String(tx.id), tx);
      }
    }
    return result;
  }

  static findByIdempotencyKey(key: string): any | null {
    const cleanKey = normalizeIdempotencyKey(key);
    if (!cleanKey) return null;
    if (isPureInMemoryTest()) {
      return Array.from(inMemoryTransactions.values()).find(t => t && String(t.idempotencyKey) === cleanKey) || null;
    }
    const txs = Database.getTransactions();
    return txs.find(t => t && String(t.idempotencyKey) === cleanKey) || null;
  }

  static async findByIdempotencyKeyAsync(key: string): Promise<any | null> {
    const cleanKey = normalizeIdempotencyKey(key);
    if (!cleanKey) return null;
    if (isPureInMemoryTest()) return this.findByIdempotencyKey(cleanKey);
    if (isMongoActive()) {
      try {
        const coll = await getTransactionsCollection();
        const doc = await withMongoTimeout<any>(
          coll.findOne({ idempotencyKey: cleanKey }, { maxTimeMS: 8000 }),
          10000,
          'transaction lookup by idempotencyKey',
          { collection: 'transactions', slowThresholdMs: 500 }
        );
        if (doc) {
          const { _id, ...safe } = doc;
          return safe;
        }
        return null;
      } catch (err: any) {
        wrapMongoTransactionError(err);
      }
    }
    return this.findByIdempotencyKey(cleanKey);
  }

  static findByTransactionId(tid: string): any | null {
    if (!tid) return null;
    if (isPureInMemoryTest()) {
      return Array.from(inMemoryTransactions.values()).find(t => t && String(t.transactionId) === String(tid)) || null;
    }
    const txs = Database.getTransactions();
    return txs.find(t => t && String(t.transactionId) === String(tid)) || null;
  }

  static async findByTransactionIdAsync(tid: string): Promise<any | null> {
    if (!tid) return null;
    if (isPureInMemoryTest()) return this.findByTransactionId(tid);
    if (isMongoActive()) {
      try {
        const coll = await getTransactionsCollection();
        const doc = await withMongoTimeout<any>(
          coll.findOne({ transactionId: String(tid) }, { maxTimeMS: 8000 }),
          10000,
          'transaction lookup by transactionId',
          { collection: 'transactions', slowThresholdMs: 500 }
        );
        if (doc) {
          const { _id, ...safe } = doc;
          return safe;
        }
        return null;
      } catch (err: any) {
        wrapMongoTransactionError(err);
      }
    }
    return this.findByTransactionId(tid);
  }

  static create(txData: any): any {
    if (isPureInMemoryTest()) {
      const id = txData?.id || `TXN-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
      const cleanKey = normalizeIdempotencyKey(txData?.idempotencyKey);
      const { _id: _ignored, idempotencyKey: _ignoredKey, ...clean } = txData || {};
      const tx = { ...clean, id, ...(cleanKey ? { idempotencyKey: cleanKey } : {}) };
      inMemoryTransactions.set(id, tx);
      return tx;
    }
    if (isMongoActive()) {
      throw new Error('MongoDB is configured. Synchronous create is prohibited; use createAsync.');
    }
    return Database.addTransaction(txData);
  }

  static async createAsync(txData: any): Promise<any> {
    const id = txData?.id || `TXN-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
    const cleanKey = normalizeIdempotencyKey(txData?.idempotencyKey);
    const { _id: _ignored, idempotencyKey: _rawKey, ...clean } = txData || {};
    const txToSave = {
      ...clean,
      id,
      ...(cleanKey ? { idempotencyKey: cleanKey } : {}),
      createdAt: txData?.createdAt || new Date().toISOString(),
      updatedAt: txData?.updatedAt || new Date().toISOString()
    };

    if (isPureInMemoryTest()) {
      inMemoryTransactions.set(id, txToSave);
      return txToSave;
    }
    if (isMongoActive()) {
      await ensureTransactionIndexesReady();
      try {
        const coll = await getTransactionsCollection();
        await coll.insertOne({ ...txToSave });
        return txToSave;
      } catch (err: any) {
        wrapMongoTransactionError(err);
      }
    }
    return Database.addTransaction(txToSave);
  }

  static async updateAsync(id: string, updates: Record<string, any>): Promise<any | null> {
    const updatedAt = new Date().toISOString();
    const hasKeyUpdate = Boolean(updates && Object.prototype.hasOwnProperty.call(updates, 'idempotencyKey'));
    const cleanKey = hasKeyUpdate ? normalizeIdempotencyKey(updates.idempotencyKey) : undefined;
    const { idempotencyKey: _rawKey, ...restUpdates } = updates || {};
    const updatePayload: Record<string, any> = {
      ...restUpdates,
      ...(hasKeyUpdate && cleanKey ? { idempotencyKey: cleanKey } : {}),
      updatedAt
    };

    if (isPureInMemoryTest()) {
      const existing = inMemoryTransactions.get(id);
      if (!existing) return null;
      const updated = { ...existing, ...updatePayload };
      if (hasKeyUpdate && !cleanKey) {
        delete updated.idempotencyKey;
      }
      inMemoryTransactions.set(id, updated);
      return updated;
    }
    if (isMongoActive()) {
      await ensureTransactionIndexesReady();
      try {
        const coll = await getTransactionsCollection();
        const mongoUpdateOp: Record<string, any> = { $set: updatePayload };
        if (hasKeyUpdate && !cleanKey) {
          mongoUpdateOp.$unset = { idempotencyKey: '' };
        }
        await coll.updateOne({ id: String(id) }, mongoUpdateOp);
        const doc = await coll.findOne({ id: String(id) });
        if (doc) {
          const { _id, ...safe } = doc;
          return safe;
        }
        return null;
      } catch (err: any) {
        wrapMongoTransactionError(err);
      }
    }
    const txs = Database.getTransactions();
    const idx = txs.findIndex(t => t && String(t.id) === String(id));
    if (idx === -1) return null;
    txs[idx] = { ...txs[idx], ...updatePayload };
    Database.saveTransactions(txs);
    return txs[idx];
  }

  static async linkAdvertisement(txId: string, adId: string, adTitle?: string, expectedDraftAdId?: string): Promise<any | null> {
    if (!txId || !adId) return null;
    const tx = await this.getByIdAsync(txId);
    if (!tx) return null;

    const existingAdId = String(tx.adIdRef || '').trim();
    const draftRef = String(expectedDraftAdId || '').trim();
    const mayFinalizeDraft = Boolean(
      existingAdId &&
      existingAdId === draftRef &&
      /^ad-user-[a-z0-9-]+$/i.test(existingAdId) &&
      tx.type === 'Advertisement' &&
      tx.paymentMethod === 'Wallet Balance' &&
      tx.status === 'Success' &&
      tx.walletMutationState === 'DEDUCTED' &&
      tx.escrowStatus === 'HELD' &&
      !tx.campaignId &&
      tx.campaignPurchaseStatus !== 'CAMPAIGN_SUBMITTED'
    );

    const isUnfinalizedDraftReference = /^ad-user-[a-z0-9-]+$/i.test(existingAdId);
    if (existingAdId && !mayFinalizeDraft && (existingAdId !== String(adId) || isUnfinalizedDraftReference)) {
      throw new Error('This payment transaction is already linked to a different advertisement campaign or an unfinalized draft. Finance reconciliation is required.');
    }

    const hasCampaignPurchaseSnapshot = Boolean(tx.requestedCampaignPurchase || tx.campaignPurchaseSnapshot);
    const updates: Record<string, any> = {
      adIdRef: String(adId),
      ...(tx.type === 'Wallet Deposit' && hasCampaignPurchaseSnapshot
        ? { campaignPurchaseStatus: 'CAMPAIGN_SUBMITTED', campaignId: String(adId) }
        : {}),
      updatedAt: new Date().toISOString()
    };
    if (adTitle) {
      updates.adTitleRef = adTitle;
      if (!tx.jobTitleRef) updates.jobTitleRef = adTitle;
    }

    if (mayFinalizeDraft && isMongoActive()) {
      await ensureTransactionIndexesReady();
      try {
        const coll = await getTransactionsCollection();
        const result = await coll.updateOne(
          {
            id: String(tx.id),
            adIdRef: draftRef,
            status: 'Success',
            paymentMethod: 'Wallet Balance',
            walletMutationState: 'DEDUCTED',
            escrowStatus: 'HELD'
          },
          { $set: updates }
        );
        const current = await this.getByIdAsync(String(tx.id));
        if (current && String(current.adIdRef || '') === String(adId)) return current;
        if (!result?.matchedCount && current && String(current.adIdRef || '')) {
          throw new Error('This payment transaction was finalized by another campaign submission. Finance reconciliation is required.');
        }
        throw new Error('Campaign Purchase ID draft reference could not be safely finalized.');
      } catch (err: any) {
        if (/Finance reconciliation|draft reference/.test(String(err?.message || ''))) throw err;
        wrapMongoTransactionError(err);
      }
    }

    if (mayFinalizeDraft && isPureInMemoryTest()) {
      const current = inMemoryTransactions.get(String(tx.id));
      if (!current || String(current.adIdRef || '') !== draftRef) {
        throw new Error('This payment transaction was finalized by another campaign submission. Finance reconciliation is required.');
      }
      const finalized = { ...current, ...updates };
      inMemoryTransactions.set(String(tx.id), finalized);
      return finalized;
    }

    const linked = await this.updateAsync(String(tx.id), updates);
    if (!linked || String(linked.adIdRef || '') !== String(adId)) {
      throw new Error('Advertisement campaign link could not be confirmed in the payment transaction.');
    }
    return linked;
  }

  static async linkJob(txId: string, jobId: string, jobTitle?: string): Promise<any | null> {
    if (!txId || !jobId) return null;
    const tx = await this.getByIdAsync(txId);
    if (!tx) return null;

    const updates: Record<string, any> = {
      jobIdRef: jobId,
      ...(tx.type === 'Wallet Deposit' && tx.requestedJobPurchase
        ? { jobPurchaseStatus: 'JOB_SUBMITTED', jobId }
        : {}),
      updatedAt: new Date().toISOString()
    };
    if (jobTitle) {
      updates.jobTitleRef = jobTitle;
    }
    return await this.updateAsync(txId, updates);
  }

  static async compensateAdvertisementPayment(
    txIdOrRef: string,
    options: {
      authenticatedUserId: string;
      isAdmin?: boolean;
      failureReason?: string;
      adIdRef?: string;
      adTitleRef?: string;
      idempotencyKey?: string;
      actorName?: string;
    }
  ): Promise<{
    compensated: boolean;
    alreadyCompensated: boolean;
    restoredAmount: number;
    transaction: any | null;
    refundReferenceId?: string;
    reason?: string;
    auditPersisted?: boolean;
    auditWarning?: string;
  }> {
    const lookupKey = String(txIdOrRef || options?.idempotencyKey || '').trim();
    if (!lookupKey) {
      return {
        compensated: false,
        alreadyCompensated: false,
        restoredAmount: 0,
        transaction: null,
        reason: 'Transaction identifier is required for compensation.'
      };
    }

    const initialTx =
      (await this.getByIdAsync(lookupKey)) ||
      (await this.findByTransactionIdAsync(lookupKey)) ||
      (options?.idempotencyKey ? await this.findByIdempotencyKeyAsync(options.idempotencyKey) : null);

    if (!initialTx) {
      return {
        compensated: false,
        alreadyCompensated: false,
        restoredAmount: 0,
        transaction: null,
        reason: 'Original Advertisement transaction not found.'
      };
    }

    const lockKey = String(initialTx.id);
    if (activeCompensationLocks.has(lockKey)) {
      return {
        compensated: true,
        alreadyCompensated: true,
        restoredAmount: 0,
        transaction: (await this.getByIdAsync(lockKey)) || initialTx,
        reason: 'Compensation is already in progress for this transaction.'
      };
    }

    activeCompensationLocks.add(lockKey);
    try {
      const tx = await this.getByIdAsync(lockKey);
      if (!tx) {
        return {
          compensated: false,
          alreadyCompensated: false,
          restoredAmount: 0,
          transaction: null,
          reason: 'Original Advertisement transaction not found.'
        };
      }

      const authUserId = String(options?.authenticatedUserId || '').trim();
      if (!authUserId) {
        throw new Error('Authentication required to compensate advertisement transaction.');
      }
      if (!options?.isAdmin && String(tx.userId || '') !== authUserId) {
        throw new Error('Forbidden: Payment transaction does not belong to the authenticated user.');
      }

      if (tx.type !== 'Advertisement' || tx.paymentMethod !== 'Wallet Balance') {
        return {
          compensated: false,
          alreadyCompensated: false,
          restoredAmount: 0,
          transaction: tx,
          reason: 'Only Advertisement Wallet Balance transactions are eligible for automatic failure compensation.'
        };
      }

      if (this.isTransactionCompensated(tx)) {
        return {
          compensated: true,
          alreadyCompensated: true,
          restoredAmount: 0,
          transaction: tx,
          refundReferenceId: tx.refundReferenceId,
          reason: 'Transaction has already been compensated.'
        };
      }

      if (this.isCompensationInProgressOrUncertain(tx)) {
        throw new Error(
          `Cannot compensate Advertisement transaction: compensation state is ${tx.compensationStatus} and requires reconciliation.`
        );
      }

      // Campaign records may be MongoDB-authoritative in production. Never consult
      // the local ads.json file when deciding whether a paid campaign already exists.
      const linkedAd =
        (await AdRepository.findByWalletTxIdAsync(String(tx.id))) ||
        (tx.transactionId
          ? await AdRepository.findByWalletTxIdAsync(String(tx.transactionId))
          : null) ||
        (tx.idempotencyKey
          ? await AdRepository.findByIdempotencyKeyAsync(String(tx.idempotencyKey))
          : null);
      if (linkedAd) {
        return {
          compensated: false,
          alreadyCompensated: false,
          restoredAmount: 0,
          transaction: tx,
          reason: 'Cannot compensate payment: advertisement campaign was already created.'
        };
      }

      if (tx.status !== 'Success') {
        return {
          compensated: false,
          alreadyCompensated: false,
          restoredAmount: 0,
          transaction: tx,
          reason: `Transaction status is ${tx.status}; no wallet deduction to compensate.`
        };
      }

      const originalAmount = Number(tx.amount);
      if (!Number.isFinite(originalAmount) || originalAmount < 0) {
        throw new Error('Invalid original transaction amount for compensation.');
      }

      const targetUserId = String(tx.userId || '');
      if (!targetUserId) {
        throw new Error('Cannot compensate Advertisement transaction: missing userId on transaction.');
      }

      const user = await UserRepository.getByIdAsync(targetUserId);
      if (!user) {
        throw new Error('Cannot compensate Advertisement transaction: transaction owner not found.');
      }

      const rawCurrentBal = Number(user.walletBalance || 0);
      let currentBal = Number.isFinite(rawCurrentBal) && rawCurrentBal >= 0 ? rawCurrentBal : 0;
      let restoredBalance = currentBal + originalAmount;
      const isEscrowHeld = tx.escrowStatus === 'HELD' || tx.escrowStatus === 'SETTLING_RELEASE';

      if (originalAmount > 0) {
        await this.updateAsync(lockKey, {
          compensationStatus: 'Compensating' as CompensationStatusState,
          ...(isEscrowHeld ? { escrowStatus: 'SETTLING_RELEASE' } : {}),
          updatedAt: new Date().toISOString()
        });

        const persistedClaim = await this.getByIdAsync(lockKey);
        if (!persistedClaim || persistedClaim.compensationStatus !== 'Compensating') {
          throw new Error('Failed to persist durable compensation claim before wallet credit.');
        }

        let updatedUser: any = null;
        try {
          updatedUser = isEscrowHeld
            ? await UserRepository.settleWalletEscrowAsync(user.id, originalAmount, `settle-${lockKey}`, true)
            : await UserRepository.creditWalletBalanceAsync(user.id, originalAmount);
        } catch (creditErr) {
          await this.updateAsync(lockKey, {
            originalStatus: tx.status,
            status: 'Pending',
            compensationStatus: 'CompensationUncertain' as CompensationStatusState,
            ...(isEscrowHeld ? { escrowStatus: 'SETTLING_RELEASE' } : {}),
            updatedAt: new Date().toISOString()
          });
          throw creditErr;
        }

        if (!updatedUser) {
          await this.updateAsync(lockKey, {
            compensationStatus: undefined,
            ...(isEscrowHeld ? { escrowStatus: 'HELD' } : {}),
            updatedAt: new Date().toISOString()
          });
          throw new Error('Failed to restore user wallet balance during Advertisement payment compensation.');
        }

        restoredBalance = Number(updatedUser.walletBalance);
        currentBal = restoredBalance - (isEscrowHeld ? originalAmount : originalAmount);
      }

      const compensatedAt = new Date().toISOString();
      const refundReferenceId = `CMP-${tx.transactionId || tx.id}`;
      const effectiveReason =
        options?.failureReason || 'Advertisement campaign creation failed after wallet deduction.';

      const updatedTx = await this.updateAsync(lockKey, {
        originalStatus: tx.status,
        status: 'Refunded',
        compensated: true,
        refunded: true,
        compensationStatus: 'Compensated' as CompensationStatusState,
        ...(isEscrowHeld ? { escrowStatus: 'RELEASED' } : {}),
        originalChargedAmount: originalAmount,
        refundedAmount: originalAmount,
        compensatedAt,
        refundedAt: compensatedAt,
        refundReferenceId,
        compensationReason: effectiveReason,
        compensationBalanceBefore: currentBal,
        compensationBalanceAfter: restoredBalance,
        compensationMetadata: {
          refundReferenceId,
          originalTransactionId: tx.transactionId || tx.id,
          originalChargedAmount: originalAmount,
          restoredAmount: originalAmount,
          balanceBeforeRefund: currentBal,
          balanceAfterRefund: restoredBalance,
          failureReason: effectiveReason,
          adIdRef: options?.adIdRef || tx.adIdRef,
          adTitleRef: options?.adTitleRef || tx.adTitleRef || tx.jobTitleRef,
          idempotencyKey: options?.idempotencyKey || tx.idempotencyKey,
          compensatedAt
        },
        adminNote: `Wallet payment of ${originalAmount} ${tx.currency || 'PKR'} automatically restored due to campaign creation failure (${effectiveReason}). Ref: ${refundReferenceId}`
      });

      const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
        user: options?.actorName || tx.userName || user.name || 'Advertiser',
        role: 'Advertiser',
        action: 'Ad Payment Compensated (Wallet Refund)',
        target: `Transaction ${tx.transactionId || tx.id} (${originalAmount} ${tx.currency || 'PKR'})`,
        status: 'Warning',
        metadata: {
          walletTxId: tx.id,
          transactionId: tx.transactionId,
          refundReferenceId,
          userId: tx.userId,
          originalChargedAmount: originalAmount,
          restoredAmount: originalAmount,
          balanceBeforeRefund: currentBal,
          balanceAfterRefund: restoredBalance,
          failureReason: effectiveReason,
          adIdRef: options?.adIdRef || tx.adIdRef,
          idempotencyKey: options?.idempotencyKey || tx.idempotencyKey
        }
      }, 'PaymentRepository.compensateAdvertisementPayment');

      return {
        compensated: true,
        alreadyCompensated: false,
        restoredAmount: originalAmount,
        transaction: updatedTx,
        refundReferenceId,
        ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
      };
    } finally {
      activeCompensationLocks.delete(lockKey);
    }
  }

  static async resolveAdvertisementEscrow(
    txId: string,
    action: 'approve' | 'refund',
    actorName: string,
    actorRole: string,
    reason?: string
  ): Promise<{ transaction: any; alreadySettled: boolean; refundReferenceId?: string }> {
    const cleanId = String(txId || '').trim();
    if (!cleanId) throw new Error('Campaign wallet transaction reference is required.');
    if (activeEscrowSettlementLocks.has(cleanId)) throw new Error('This campaign wallet settlement is already being processed.');
    activeEscrowSettlementLocks.add(cleanId);
    try {
      const tx = await this.getByIdAsync(cleanId);
      const isReservedManualCampaignPurchase =
        tx?.type === 'Wallet Deposit' &&
        tx?.campaignPurchaseSnapshot &&
        ['READY_FOR_CAMPAIGN', 'CAMPAIGN_SUBMITTED'].includes(String(tx?.campaignPurchaseStatus || '')) &&
        ['HELD', 'SETTLING_RELEASE', 'SETTLING_CAPTURE', 'CAPTURED', 'RELEASED'].includes(String(tx?.escrowStatus || ''));
      if (!tx || (!['Advertisement', 'Ad Campaign Fee'].includes(String(tx.type)) && !isReservedManualCampaignPurchase)) {
        throw new Error('The linked campaign payment transaction could not be verified.');
      }
      if (!tx.userId) throw new Error('Campaign payment transaction is missing its user account reference.');
      const amount = Number(tx.escrowAmount ?? tx.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Campaign payment amount is invalid.');
      const now = new Date().toISOString();
      const isRefund = action === 'refund';

      // Legacy manual campaign payments without an escrow hold were externally received:
      // rejection credits their verified amount to the wallet once. New Your Ad Here deposit
      // purchases carry escrowStatus=HELD and are settled through the escrow path below.
      if (!isReservedManualCampaignPurchase && tx.paymentMethod !== 'Wallet Balance' && !['HELD', 'SETTLING_RELEASE', 'SETTLING_CAPTURE'].includes(String(tx.escrowStatus || ''))) {
        if (tx.status !== 'Success' && !(isRefund && tx.status === 'Refunded')) {
          throw new Error(`Campaign payment is not verified (transaction status: ${tx.status}).`);
        }
        if (isRefund && tx.status === 'Refunded') {
          return { transaction: tx, alreadySettled: true, ...(tx.refundReferenceId ? { refundReferenceId: tx.refundReferenceId } : {}) };
        }
        if (!isRefund) {
          const approvedTx = await this.updateAsync(cleanId, {
            campaignContentApprovedAt: now,
            campaignContentApprovedBy: actorName || 'Administrator',
            updatedAt: now
          });
          if (!approvedTx) throw new Error('Campaign approval was saved but payment transaction metadata could not be updated.');
          return { transaction: approvedTx, alreadySettled: false };
        }
        const restoredUser = await UserRepository.creditWalletBalanceOnceAsync(
          String(tx.userId), amount, `ad-manual-content-refund-${cleanId}`
        );
        if (!restoredUser) throw new Error('Verified campaign payment could not be released to the user wallet. Manual reconciliation is required.');
        const refundReferenceId = `AD-REF-${tx.transactionId || cleanId}`;
        const refundedTx = await this.updateAsync(cleanId, {
          status: 'Refunded',
          refunded: true,
          refundedAmount: amount,
          refundedAt: now,
          refundReferenceId,
          compensationReason: reason || 'Campaign content rejected by administrator; verified payment released to wallet.',
          compensationBalanceAfter: Number(restoredUser.walletBalance),
          adminNote: `Campaign payment of ${amount} PKR released to wallet. Ref: ${refundReferenceId}`,
          updatedAt: now
        });
        if (!refundedTx) throw new Error('Wallet refund completed but transaction finalization failed. Retry the same review action to reconcile safely.');
        await AuditRepository.addAfterPrimaryOperation({
          user: actorName || 'Administrator', role: actorRole || 'Admin',
          action: 'Campaign Manual Payment Released to Wallet',
          target: `Transaction ${tx.transactionId || cleanId} (${amount} PKR)`,
          status: 'Warning',
          metadata: { transactionId: cleanId, userId: tx.userId, adId: tx.adIdRef, amount, refundReferenceId }
        }, 'PaymentRepository.resolveAdvertisementEscrow');
        return { transaction: refundedTx, alreadySettled: false, refundReferenceId };
      }

      const settledState = isRefund ? 'RELEASED' : 'CAPTURED';
      const settlingState = isRefund ? 'SETTLING_RELEASE' : 'SETTLING_CAPTURE';

      if (tx.escrowStatus === settledState || (isRefund && this.isTransactionCompensated(tx))) {
        return { transaction: tx, alreadySettled: true, ...(tx.refundReferenceId ? { refundReferenceId: tx.refundReferenceId } : {}) };
      }
      if (tx.escrowStatus && !['HELD', settlingState].includes(tx.escrowStatus)) {
        throw new Error(`Campaign escrow is already in state ${tx.escrowStatus} and cannot be ${action === 'approve' ? 'approved' : 'refunded'}.`);
      }
      if (tx.status !== 'Success' && tx.escrowStatus !== settlingState) {
        throw new Error(`Campaign payment is not settled (transaction status: ${tx.status}).`);
      }

      let updatedUser: any = null;
      if (tx.escrowStatus === 'HELD' || tx.escrowStatus === settlingState) {
        if (tx.escrowStatus === 'HELD') {
          const claimed = await this.updateAsync(cleanId, {
            escrowStatus: settlingState,
            escrowSettlementAction: action,
            escrowSettlementStartedAt: now
          });
          if (!claimed || claimed.escrowStatus !== settlingState) {
            throw new Error('Could not safely claim this campaign escrow settlement.');
          }
        } else if (tx.escrowSettlementAction && tx.escrowSettlementAction !== action) {
          throw new Error('A different campaign escrow settlement action is already in progress.');
        }

        updatedUser = await UserRepository.settleWalletEscrowAsync(
          String(tx.userId),
          amount,
          `settle-${cleanId}`,
          isRefund
        );
        if (!updatedUser) {
          throw new Error('Campaign escrow could not be settled because the held wallet amount is unavailable. Manual reconciliation is required.');
        }
      } else if (isRefund && !tx.escrowStatus) {
        // Backward compatibility: refund paid campaigns created before escrow tracking existed.
        updatedUser = await UserRepository.creditWalletBalanceOnceAsync(
          String(tx.userId),
          amount,
          `ad-refund-${cleanId}`
        );
        if (!updatedUser) throw new Error('Could not restore the legacy campaign payment to the user wallet.');
      }

      const refundReferenceId = isRefund ? `AD-REF-${tx.transactionId || cleanId}` : undefined;
      const finalTx = await this.updateAsync(cleanId, {
        escrowStatus: settledState,
        escrowAmount: amount,
        escrowSettledAt: now,
        escrowSettlementAction: action,
        ...(isRefund ? {
          status: 'Refunded',
          refunded: true,
          refundedAmount: amount,
          refundedAt: now,
          refundReferenceId,
          compensationReason: reason || 'Campaign rejected by administrator; escrow released to user wallet.',
          compensationBalanceAfter: Number(updatedUser?.walletBalance ?? 0),
          adminNote: `Campaign payment of ${amount} PKR refunded to wallet. Ref: ${refundReferenceId}`
        } : {
          status: 'Success',
          capturedAmount: amount,
          capturedAt: now,
          adminNote: 'Campaign approved; escrow captured as campaign payment.'
        })
      });
      if (!finalTx) throw new Error('Wallet settlement completed but its transaction record could not be finalized. Retry the same action to reconcile safely.');

      const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
        user: actorName || 'Administrator',
        role: actorRole || 'Admin',
        action: isRefund ? 'Campaign Escrow Refunded' : 'Campaign Escrow Captured',
        target: `Transaction ${tx.transactionId || cleanId} (${amount} PKR)`,
        status: isRefund ? 'Warning' : 'Success',
        metadata: {
          transactionId: cleanId,
          userId: tx.userId,
          adId: tx.adIdRef,
          amount,
          escrowStatus: settledState,
          refundReferenceId
        }
      }, 'PaymentRepository.resolveAdvertisementEscrow');

      return {
        transaction: finalTx,
        alreadySettled: false,
        ...(refundReferenceId ? { refundReferenceId } : {}),
        ...(auditOutcome.persisted ? {} : {})
      };
    } finally {
      activeEscrowSettlementLocks.delete(cleanId);
    }
  }

  static async verify(id: string, action: 'approve' | 'reject', note?: string, reason?: string): Promise<any | null> {
    // Safe recovery for a previously approved CV package/subscription whose entitlement write or
    // transaction finalization was uncertain. The transaction ID makes the grant idempotent.
    if (action === 'approve') {
      const recoverable = await this.getByIdAsync(id);
      if (recoverable?.status === 'VerificationUncertain') {
        const snapshot = recoverable.type === 'CV Design Purchase'
          ? recoverable.cvPurchaseSnapshot
          : recoverable.type === 'Subscription' ? recoverable.packageSnapshot : null;
        const hasCvBenefitSnapshot = recoverable.type === 'CV Design Purchase'
          ? snapshot?.kind === 'package'
          : recoverable.type === 'Subscription' && snapshot?.cvBenefitsEnabled === true;
        if (hasCvBenefitSnapshot) {
          let owner: any = recoverable.userId ? await UserRepository.getByIdAsync(String(recoverable.userId)) : null;
          if (!owner && recoverable.type === 'Subscription' && recoverable.userEmail) {
            owner = await UserRepository.getByEmailAsync(String(recoverable.userEmail));
          }
          const subscriptionIsActive = recoverable.type !== 'Subscription' ||
            (owner?.membershipStatus === 'Active' && String(owner?.membershipTier || '') === String(snapshot?.name || '') &&
              Date.parse(String(owner?.subscriptionExpiresAt || '')) > Date.now());
          if (!owner || !subscriptionIsActive) {
            throw new Error('This uncertain payment requires administrator reconciliation. The linked account or subscription activation could not be confirmed.');
          }
          const grantSnapshot = recoverable.type === 'CV Design Purchase' ? snapshot : {
            packageId: `subscription:${snapshot.id}`,
            packageName: `${String(snapshot.name || snapshot.id)} CV Benefits`,
            pricePkr: Number(snapshot.pricePkr),
            durationDays: Number(snapshot.durationDays),
            cvCreateLimit: Number(snapshot.cvBenefits?.cvCreateLimit ?? 0),
            editLimit: Number(snapshot.cvBenefits?.editLimit ?? 0),
            pdfExportLimit: Number(snapshot.cvBenefits?.pdfExportLimit ?? 0),
            atsExportLimit: Number(snapshot.cvBenefits?.atsExportLimit ?? 0),
            shareLimit: Number(snapshot.cvBenefits?.shareLimit ?? 0),
            noWatermark: snapshot.cvBenefits?.noWatermark === true,
            premiumDesignIds: Array.isArray(snapshot.cvBenefits?.premiumDesignIds) ? snapshot.cvBenefits.premiumDesignIds : []
          };
          const granted = await UserRepository.grantCvPackageEntitlementAsync(owner.id, grantSnapshot, String(recoverable.id));
          if (!granted) throw new Error('CV entitlement recovery could not be confirmed. The transaction remains under reconciliation.');
          return await this.updateAsync(id, {
            status: 'Success',
            ...(recoverable.type === 'CV Design Purchase' ? { cvPackageEntitlementGranted: true } : { cvPackageEntitlementGranted: true }),
            userId: owner.id,
            verifiedAt: recoverable.verifiedAt || new Date().toISOString(),
            adminNote: note || 'Previously uncertain CV entitlement was reconciled and activated.',
            rejectionReason: undefined,
            updatedAt: new Date().toISOString()
          });
        }
      }
    }
    if (isPureInMemoryTest()) {
      const tx = inMemoryTransactions.get(id);
      if (!tx) return null;
      if (tx.status !== 'Pending') {
        throw new Error(`Transaction is already ${tx.status} and cannot be processed.`);
      }
      tx.status = 'Verifying';
      tx.updatedAt = new Date().toISOString();
      inMemoryTransactions.set(id, tx);
    } else if (isMongoActive()) {
      await ensureTransactionIndexesReady();
      try {
        const coll = await getTransactionsCollection();
        const res: any = await coll.findOneAndUpdate(
          { id: String(id), status: 'Pending' },
          { $set: { status: 'Verifying', updatedAt: new Date().toISOString() } },
          { returnDocument: 'after' }
        );
        const claimed = res && typeof res === 'object' ? ('value' in res ? res.value : res) : null;
        if (!claimed) {
          const existing = await this.getByIdAsync(id);
          if (!existing) return null;
          throw new Error(`Transaction is already ${existing.status} or being processed concurrently.`);
        }
      } catch (err: any) {
        if (err.message && err.message.includes('already')) throw err;
        wrapMongoTransactionError(err);
      }
    } else {
      const txs = Database.getTransactions();
      const idx = txs.findIndex(t => t && String(t.id) === String(id));
      if (idx === -1) return null;
      const tx = txs[idx];
      if (tx.status !== 'Pending') {
        throw new Error(`Transaction is already ${tx.status} and cannot be processed.`);
      }
      tx.status = 'Verifying';
      tx.updatedAt = new Date().toISOString();
      Database.saveTransactions(txs);
    }

    const tx = await this.getByIdAsync(id);
    if (!tx) return null;

    const supportedVerificationTypes = [
      'Wallet Deposit',
      'Subscription',
      'Job Posting',
      'Job Posting Fee',
      'Advertisement',
      'Ad Campaign Fee',
      'CV Design Purchase'
    ];

    if (!supportedVerificationTypes.includes(tx.type)) {
      await this.updateAsync(id, {
        status: 'Pending',
        rejectionReason: `Unsupported transaction type "${tx.type}".`,
        updatedAt: new Date().toISOString()
      });
      throw new Error(`Cannot ${action} transaction: unsupported transaction type "${tx.type}".`);
    }

    if (
      tx.type === 'Wallet Deposit' &&
      (tx.walletCredited === true ||
        tx.verificationState === 'Crediting' ||
        tx.verificationState === 'CreditUncertain')
    ) {
      await this.updateAsync(id, { status: 'VerificationUncertain', rejectionReason: 'Wallet deposit verification state conflict.', updatedAt: new Date().toISOString() });
      throw new Error(
        `Cannot ${action} Wallet Deposit: verification state is ${tx.verificationState || 'Completed'} and requires reconciliation.`
      );
    }

    if (action === 'approve') {
      if (tx.paymentMethod === 'Wallet Balance') {
        await this.updateAsync(id, { status: 'Pending', updatedAt: new Date().toISOString() });
        throw new Error('Wallet Balance transactions cannot be manually approved.');
      }

      if (tx.type === 'Wallet Deposit') {
        if (!tx.userId) {
          await this.updateAsync(id, { status: 'VerificationUncertain', rejectionReason: 'Missing userId on Wallet Deposit.', updatedAt: new Date().toISOString() });
          throw new Error('Cannot approve Wallet Deposit: transaction is missing userId.');
        }

        const depositAmount = Number(tx.amount);
        if (!Number.isFinite(depositAmount) || depositAmount <= 0) {
          await this.updateAsync(id, { status: 'VerificationUncertain', rejectionReason: 'Invalid deposit amount.', updatedAt: new Date().toISOString() });
          throw new Error('Cannot approve Wallet Deposit: invalid deposit amount.');
        }

        const user = await UserRepository.getByIdAsync(tx.userId);
        if (!user) {
          await this.updateAsync(id, { status: 'VerificationUncertain', rejectionReason: 'Target user not found.', updatedAt: new Date().toISOString() });
          throw new Error('Cannot approve Wallet Deposit: target user not found.');
        }

        await this.updateAsync(id, {
          verificationState: 'Crediting' as DepositVerificationState,
          updatedAt: new Date().toISOString()
        });

        let updatedUser: any = null;
        try {
          updatedUser = await UserRepository.creditWalletBalanceAsync(user.id, depositAmount);
        } catch (creditErr: any) {
          await this.updateAsync(id, {
            verificationState: 'CreditUncertain' as DepositVerificationState,
            status: 'VerificationUncertain',
            rejectionReason: creditErr?.message || 'Wallet credit failed',
            updatedAt: new Date().toISOString()
          });
          throw creditErr;
        }

        if (!updatedUser) {
          await this.updateAsync(id, {
            verificationState: 'CreditUncertain' as DepositVerificationState,
            status: 'VerificationUncertain',
            rejectionReason: 'Failed to update user wallet balance.',
            updatedAt: new Date().toISOString()
          });
          throw new Error('Cannot approve Wallet Deposit: failed to update user wallet balance.');
        }

        const balanceAfterDeposit = Number(updatedUser.walletBalance);
        const balanceBeforeDeposit = balanceAfterDeposit - depositAmount;
        const verifiedAtIso = new Date().toISOString();

        const requestedSnap = tx.requestedPackageSnapshot;
        let depositAdminNote = note || 'Verified and approved by administrator';
        let attachedPlanUpdates: Record<string, any> = {};
        let balanceAfterVerification = balanceAfterDeposit;

        if (requestedSnap && typeof requestedSnap === 'object' && !Array.isArray(requestedSnap)) {
          const snapPrice = Number(requestedSnap.pricePkr);
          const snapDuration = Number(requestedSnap.durationDays);
          const membershipTier = String(requestedSnap.name || tx.requestedPlanName || '').trim();

          if (
            requestedSnap.id &&
            membershipTier &&
            Number.isFinite(snapPrice) && snapPrice > 0 &&
            Number.isInteger(snapDuration) && snapDuration > 0
          ) {
            if (balanceAfterDeposit >= snapPrice) {
              const subscriptionExpiresAt = new Date(Date.now() + snapDuration * 24 * 60 * 60 * 1000).toISOString();
              const featureSnapshots = Array.isArray(requestedSnap.featureSnapshots) ? requestedSnap.featureSnapshots : [];
              const nextEntitlements: Record<string, any> = { ...(updatedUser?.subscriptionEntitlements || {}) };
              const subscriptionFeatureIds: string[] = [];

              for (const feature of featureSnapshots) {
                const featureId = String(feature?.id || '').trim();
                if (!featureId) continue;
                const rawFeatureDays = Number(feature?.durationDays);
                const featureDays = Number.isInteger(rawFeatureDays) && rawFeatureDays > 0
                  ? Math.min(snapDuration, rawFeatureDays)
                  : snapDuration;
                const includedSlots = Number.isInteger(Number(feature?.includedSlots)) ? Math.max(0, Number(feature.includedSlots)) : 0;
                const slotDurationDays = Number.isInteger(Number(feature?.slotDurationDays)) ? Math.min(snapDuration, Math.max(1, Number(feature.slotDurationDays))) : snapDuration;
                subscriptionFeatureIds.push(featureId);
                nextEntitlements[featureId] = {
                  enabled: true,
                  grantedAt: verifiedAtIso,
                  expiresAt: new Date(Date.now() + featureDays * 24 * 60 * 60 * 1000).toISOString(),
                  includedSlots,
                  remainingSlots: includedSlots,
                  slotDurationDays,
                  sourcePackageId: String(requestedSnap.id),
                  ...(typeof feature.unlimitedMessages === 'boolean' ? { unlimitedMessages: feature.unlimitedMessages } : {}),
                  ...(Number.isInteger(Number(feature.monthlyMessageQuota)) && Number(feature.monthlyMessageQuota) >= 0
                    ? { monthlyMessageQuota: Number(feature.monthlyMessageQuota) } : {}),
                  ...(featureId === 'campaign_credits' && Array.isArray(feature.campaignCredits)
                    ? {
                        campaignCredits: feature.campaignCredits.map((credit: any) => ({
                          placement: String(credit.placement),
                          durationHours: Number(credit.durationHours),
                          smsRecipientsCount: Number(credit.smsRecipientsCount || 0),
                          includedQuantity: Number(credit.quantity),
                          remaining: Number(credit.quantity)
                        }))
                      }
                    : {})
                };
              }

              const deductedUser = await UserRepository.deductWalletBalanceAsync(
                user.id,
                snapPrice,
                {
                  membershipTier,
                  membershipStatus: 'Active',
                  subscriptionExpiresAt,
                  subscriptionEntitlements: nextEntitlements,
                  subscriptionFeatureIds: subscriptionFeatureIds.length ? subscriptionFeatureIds : ['__no_features__']
                }
              );

              if (deductedUser) {
                const autoSubIdemKey = `auto-sub-dep-${id}`;
                let subTx = await this.findByIdempotencyKeyAsync(autoSubIdemKey);
                if (!subTx) {
                  const balAfterPlan = Number(deductedUser.walletBalance);
                  subTx = await this.createAsync({
                    amount: snapPrice,
                    currency: tx.currency || 'PKR',
                    type: 'Subscription',
                    plan: membershipTier,
                    packageSnapshot: requestedSnap,
                    status: 'Success',
                    paymentMethod: 'Wallet Balance',
                    walletMutationState: 'DEDUCTED',
                    transactionId: `SUB-DEP-${String(tx.transactionId || id).slice(0, 24)}`,
                    idempotencyKey: autoSubIdemKey,
                    userId: user.id,
                    userName: tx.userName || deductedUser.name,
                    userEmail: tx.userEmail || deductedUser.email,
                    balanceBefore: balanceAfterDeposit,
                    balanceAfter: balAfterPlan,
                    verifiedAt: verifiedAtIso,
                    adminNote: `Auto-activated from verified deposit ${tx.transactionId || id}`,
                    createdAt: verifiedAtIso
                  });
                }

                if (requestedSnap.cvBenefitsEnabled === true) {
                  const benefits = requestedSnap.cvBenefits || {};
                  await UserRepository.grantCvPackageEntitlementAsync(
                    user.id,
                    {
                      packageId: `subscription:${requestedSnap.id}`,
                      packageName: `${membershipTier} CV Benefits`,
                      pricePkr: snapPrice,
                      durationDays: snapDuration,
                      cvCreateLimit: Number(benefits.cvCreateLimit ?? 0),
                      editLimit: Number(benefits.editLimit ?? 0),
                      pdfExportLimit: Number(benefits.pdfExportLimit ?? 0),
                      atsExportLimit: Number(benefits.atsExportLimit ?? 0),
                      shareLimit: Number(benefits.shareLimit ?? 0),
                      noWatermark: benefits.noWatermark === true,
                      premiumDesignIds: Array.isArray(benefits.premiumDesignIds) ? benefits.premiumDesignIds : []
                    },
                    String(subTx?.id || id)
                  ).catch(() => null);
                }

                const remainingBal = Number(deductedUser.walletBalance);
                attachedPlanUpdates = {
                  attachedPlanActivated: true,
                  ...(subTx?.id ? { attachedSubscriptionTxId: subTx.id } : {})
                };
                depositAdminNote = `${note ? `${note} · ` : ''}Deposit credited (PKR ${depositAmount.toLocaleString()}) and plan "${membershipTier}" activated (PKR ${snapPrice.toLocaleString()} deducted; remaining wallet: PKR ${remainingBal.toLocaleString()}).`;
              }
            } else {
              const shortfall = Math.max(0, Math.round((snapPrice - balanceAfterDeposit) * 100) / 100);
              attachedPlanUpdates = {
                attachedPlanActivated: false,
                attachedPlanShortfallPkr: shortfall
              };
              depositAdminNote = `${note ? `${note} · ` : ''}Deposit credited (PKR ${depositAmount.toLocaleString()}). Requested plan "${membershipTier}" (PKR ${snapPrice.toLocaleString()}) requires PKR ${shortfall.toLocaleString()} more to activate.`;
            }
          }
        }

        const campaignPurchase = tx.requestedCampaignPurchase;
        if (campaignPurchase && typeof campaignPurchase === 'object') {
          const campaignAmount = Number(campaignPurchase.totalCostPkr);
          if (!Number.isFinite(campaignAmount) || campaignAmount <= 0) {
            await this.updateAsync(id, {
              status: 'VerificationUncertain',
              verificationState: 'CreditUncertain' as DepositVerificationState,
              rejectionReason: 'The linked campaign purchase snapshot has an invalid authoritative amount; manual reconciliation is required.',
              updatedAt: new Date().toISOString()
            });
            throw new Error('Campaign purchase amount is invalid. Wallet credit completed but escrow reservation requires administrator reconciliation.');
          }
          if (balanceAfterDeposit >= campaignAmount) {
            const heldUser = await UserRepository.holdWalletBalanceInEscrowAsync(
              user.id,
              campaignAmount,
              `ad-purchase-${id}`
            );
            if (heldUser) {
              balanceAfterVerification = Number(heldUser.walletBalance || 0);
              attachedPlanUpdates = {
                ...attachedPlanUpdates,
                campaignPurchaseStatus: 'READY_FOR_CAMPAIGN',
                campaignPurchaseSnapshot: campaignPurchase,
                campaignPurchaseReservedAt: verifiedAtIso,
                campaignPurchaseReservedAmount: campaignAmount,
                adPricingSnapshot: campaignPurchase,
                escrowStatus: 'HELD',
                escrowAmount: campaignAmount,
                escrowBalanceAfter: Number(heldUser.walletEscrowBalance || 0)
              };
              depositAdminNote = `${depositAdminNote} Campaign purchase reserved: PKR ${campaignAmount.toLocaleString()} held in escrow for ${String(campaignPurchase.placement)} / ${String(campaignPurchase.durationPresetId)}. Available wallet after reservation: PKR ${balanceAfterVerification.toLocaleString()}.`;
            } else {
              attachedPlanUpdates = {
                ...attachedPlanUpdates,
                campaignPurchaseStatus: 'NEEDS_TOP_UP',
                campaignPurchaseShortfallPkr: Math.max(0, Math.round((campaignAmount - Number((await UserRepository.getByIdAsync(user.id))?.walletBalance || 0)) * 100) / 100)
              };
              depositAdminNote = `${depositAdminNote} Campaign purchase needs additional wallet funds before its reserved amount can be held.`;
            }
          } else {
            attachedPlanUpdates = {
              ...attachedPlanUpdates,
              campaignPurchaseStatus: 'NEEDS_TOP_UP',
              campaignPurchaseShortfallPkr: Math.max(0, Math.round((campaignAmount - balanceAfterDeposit) * 100) / 100)
            };
            depositAdminNote = `${depositAdminNote} Campaign package requires PKR ${Number(attachedPlanUpdates.campaignPurchaseShortfallPkr).toLocaleString()} more before escrow reservation.`;
          }
        }

        const jobPurchase = tx.requestedJobPurchase;
        if (jobPurchase && typeof jobPurchase === 'object') {
          const jobAmount = Number(jobPurchase.totalCostPkr);
          if (!Number.isFinite(jobAmount) || jobAmount <= 0) {
            await this.updateAsync(id, {
              status: 'VerificationUncertain',
              verificationState: 'CreditUncertain' as DepositVerificationState,
              rejectionReason: 'The linked job posting purchase snapshot has an invalid authoritative amount; manual reconciliation is required.',
              updatedAt: new Date().toISOString()
            });
            throw new Error('Job posting purchase amount is invalid. Wallet credit completed but escrow reservation requires administrator reconciliation.');
          }
          if (balanceAfterVerification >= jobAmount) {
            const heldUser = await UserRepository.holdWalletBalanceInEscrowAsync(
              user.id,
              jobAmount,
              `job-purchase-${id}`
            );
            if (heldUser) {
              balanceAfterVerification = Number(heldUser.walletBalance || 0);
              attachedPlanUpdates = {
                ...attachedPlanUpdates,
                jobPurchaseStatus: 'READY_FOR_JOB',
                jobPurchaseSnapshot: jobPurchase,
                jobPurchaseReservedAt: verifiedAtIso,
                jobPurchaseReservedAmount: jobAmount,
                jobPricingSnapshot: jobPurchase,
                escrowStatus: 'HELD',
                escrowAmount: jobAmount,
                escrowBalanceAfter: Number(heldUser.walletEscrowBalance || 0)
              };
              depositAdminNote = `${depositAdminNote} Job tier purchase reserved: PKR ${jobAmount.toLocaleString()} held in escrow for ${String(jobPurchase.tierName || jobPurchase.priorityTier || 'Paid Job Tier')}. Available wallet after reservation: PKR ${balanceAfterVerification.toLocaleString()}.`;
            } else {
              attachedPlanUpdates = {
                ...attachedPlanUpdates,
                jobPurchaseStatus: 'NEEDS_TOP_UP',
                jobPurchaseShortfallPkr: Math.max(0, Math.round((jobAmount - Number((await UserRepository.getByIdAsync(user.id))?.walletBalance || 0)) * 100) / 100)
              };
              depositAdminNote = `${depositAdminNote} Job tier purchase needs additional wallet funds before its reserved amount can be held.`;
            }
          } else {
            attachedPlanUpdates = {
              ...attachedPlanUpdates,
              jobPurchaseStatus: 'NEEDS_TOP_UP',
              jobPurchaseShortfallPkr: Math.max(0, Math.round((jobAmount - balanceAfterVerification) * 100) / 100)
            };
            depositAdminNote = `${depositAdminNote} Job tier package requires PKR ${Number(attachedPlanUpdates.jobPurchaseShortfallPkr).toLocaleString()} more before escrow reservation.`;
          }
        }

        const finalizedDeposit = await this.updateAsync(id, {
          walletCredited: true,
          verificationState: 'Completed' as DepositVerificationState,
          balanceBefore: balanceBeforeDeposit,
          balanceAfter: balanceAfterVerification,
          status: 'Success',
          verifiedAt: verifiedAtIso,
          adminNote: depositAdminNote,
          ...attachedPlanUpdates
        });
        if (!finalizedDeposit) {
          // The external deposit has already been credited and a campaign/job escrow may already
          // be held. Mark the purchase uncertain so a retry cannot credit the same proof twice.
          await this.updateAsync(id, {
            walletCredited: true,
            verificationState: 'CreditUncertain' as DepositVerificationState,
            status: 'VerificationUncertain',
            balanceBefore: balanceBeforeDeposit,
            balanceAfter: balanceAfterVerification,
            ...attachedPlanUpdates,
            rejectionReason: 'Deposit credit completed but final transaction persistence failed. Wallet and escrow require reconciliation before reuse.',
            updatedAt: new Date().toISOString()
          });
          throw new Error('Deposit credit completed, but its final transaction record could not be saved. The Purchase ID is locked for safe administrator reconciliation; do not submit another payment.');
        }
        if (campaignPurchase?.requestedPlanId) {
          const relatedCampaignPurchases = await this.getAllAsync(String(user.id));
          for (const priorPurchase of relatedCampaignPurchases) {
            if (
              String(priorPurchase?.id || '') !== String(id) &&
              priorPurchase?.status === 'Success' &&
              priorPurchase?.campaignPurchaseStatus === 'NEEDS_TOP_UP' &&
              String(priorPurchase?.requestedPlanId || '') === String(campaignPurchase.requestedPlanId)
            ) {
              await this.updateAsync(String(priorPurchase.id), {
                campaignPurchaseStatus: 'SUPERSEDED_BY_PURCHASE',
                supersededByTransactionId: String(id),
                supersededAt: verifiedAtIso
              });
            }
          }
        }
        if (jobPurchase?.requestedPlanId) {
          const relatedJobPurchases = await this.getAllAsync(String(user.id));
          for (const priorPurchase of relatedJobPurchases) {
            if (
              String(priorPurchase?.id || '') !== String(id) &&
              priorPurchase?.status === 'Success' &&
              priorPurchase?.jobPurchaseStatus === 'NEEDS_TOP_UP' &&
              String(priorPurchase?.requestedPlanId || '') === String(jobPurchase.requestedPlanId)
            ) {
              await this.updateAsync(String(priorPurchase.id), {
                jobPurchaseStatus: 'SUPERSEDED_BY_PURCHASE',
                supersededByTransactionId: String(id),
                supersededAt: verifiedAtIso
              });
            }
          }
        }
      } else if (tx.type === 'Subscription') {
        let user: any = null;
        if (tx.userId) {
          user = await UserRepository.getByIdAsync(tx.userId);
        }
        if (!user && tx.userEmail) {
          user = await UserRepository.getByEmailAsync(tx.userEmail);
        }

        if (!user) {
          await this.updateAsync(id, {
            status: 'VerificationUncertain',
            rejectionReason: 'Explicit verified user account could not be resolved.',
            updatedAt: new Date().toISOString()
          });
          throw new Error('Cannot approve Subscription: explicit verified user account could not be resolved from transaction.');
        }

        const planName = tx.plan;
        if (!planName) {
           await this.updateAsync(id, {
            status: 'Pending',
            rejectionReason: 'Missing plan information in subscription transaction.',
            updatedAt: new Date().toISOString()
          });
          throw new Error('Cannot approve Subscription: transaction is missing plan information.');
        }
        
        const pricing = (await PricingRepository.get()) || {};
        
        // Priority: Use the server-verified snapshot stored at transaction creation
        const snapshot = tx.packageSnapshot;
        let durationDays = 0;
        let membershipTier = '';

        const failSnapshot = async (reason: string) => {
          await this.updateAsync(id, {
            status: 'Pending',
            rejectionReason: reason,
            updatedAt: new Date().toISOString()
          });
          throw new Error(`Cannot approve Subscription: ${reason}`);
        };

        if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
          await failSnapshot('Manual Review Required: Missing or invalid package snapshot.');
        }

        // 1. Snapshot ID & Name
        if (!snapshot.id || typeof snapshot.id !== 'string' || !snapshot.id.trim()) {
          await failSnapshot('Invalid package ID in snapshot.');
        }
        if (!snapshot.name || typeof snapshot.name !== 'string' || !snapshot.name.trim()) {
          await failSnapshot('Invalid package name in snapshot.');
        }

        // 2. Snapshot Price vs Transaction Amount
        const snapPrice = Number(snapshot.pricePkr);
        const txAmount = Number(tx.amount);
        if (!Number.isFinite(snapPrice) || snapPrice <= 0) {
          await failSnapshot('Invalid price in package snapshot.');
        }
        if (!Number.isFinite(txAmount) || Math.abs(txAmount - snapPrice) > 0.01) {
          await failSnapshot(`Transaction amount mismatch (Tx: ${txAmount}, Snapshot: ${snapPrice}).`);
        }

        // 3. Duration Days
        const snapDuration = Number(snapshot.durationDays);
        if (!Number.isFinite(snapDuration) || snapDuration <= 0 || !Number.isInteger(snapDuration)) {
          await failSnapshot('Invalid duration in package snapshot.');
        }

        durationDays = snapDuration;
        membershipTier = snapshot.name;

        const subscriptionActivatedAt = new Date().toISOString();
        const subscriptionExpiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();
        const featureSnapshots = Array.isArray(snapshot.featureSnapshots) ? snapshot.featureSnapshots : [];
        const subscriptionEntitlements: Record<string, any> = {};
        const subscriptionFeatureIds: string[] = [];
        for (const feature of featureSnapshots) {
          const featureId = String(feature?.id || '').trim();
          const featureDuration = Number(feature?.durationDays);
          const includedSlots = Number(feature?.includedSlots);
          const slotDurationDays = Number(feature?.slotDurationDays);
          if (!/^(early_access|candidate_premium_membership|whatsapp_alerts|email_alerts|sms_alerts|cv_builder|urgent_job_posting|featured_job_posting|pinned_job_posting|vip_job_posting|future_job_posting|premium_job_posting|campaign_credits)$/.test(featureId) ||
              subscriptionFeatureIds.includes(featureId) ||
              !Number.isInteger(featureDuration) || featureDuration <= 0 || featureDuration > 3650 ||
              !Number.isInteger(includedSlots) || includedSlots < 0 || includedSlots > 1000 ||
              !Number.isInteger(slotDurationDays) || slotDurationDays <= 0 || slotDurationDays > 3650) {
            await failSnapshot('Invalid or unsupported feature entitlement in package snapshot.');
          }
          if (featureId === 'campaign_credits') {
            const allowedPlacements = new Set(['top-header', 'feed-inline', 'sidebar', 'popup-modal', 'toast-float', 'sms-broadcast', 'promo-discount-banner', 'dynamic-announcement-card']);
            const credits = Array.isArray(feature.campaignCredits) ? feature.campaignCredits : [];
            const seenCredits = new Set<string>();
            if (!credits.length || credits.some((credit: any) => {
              const placement = String(credit?.placement || '');
              const creditDuration = Number(credit?.durationHours);
              const quantity = Number(credit?.quantity);
              const recipients = Number(credit?.smsRecipientsCount || 0);
              const key = placement + ':' + creditDuration + ':' + recipients;
              const invalid = !allowedPlacements.has(placement) ||
                !Number.isInteger(creditDuration) || creditDuration < 1 || creditDuration > 8760 ||
                !Number.isInteger(quantity) || quantity < 1 || quantity > 1000 ||
                (placement === 'sms-broadcast' && (!Number.isInteger(recipients) || recipients < 1 || recipients > 100000)) ||
                seenCredits.has(key);
              seenCredits.add(key);
              return invalid;
            })) {
              await failSnapshot('Invalid campaign credit rules in package snapshot.');
            }
          }
          const entitlementDays = Math.min(durationDays, featureDuration);
          subscriptionFeatureIds.push(featureId);
          subscriptionEntitlements[featureId] = {
            enabled: true,
            grantedAt: subscriptionActivatedAt,
            expiresAt: new Date(Date.now() + entitlementDays * 24 * 60 * 60 * 1000).toISOString(),
            includedSlots,
            remainingSlots: includedSlots,
            slotDurationDays: Math.min(slotDurationDays, durationDays),
            sourcePackageId: snapshot.id,
            ...(typeof feature.unlimitedMessages === 'boolean' ? { unlimitedMessages: feature.unlimitedMessages } : {}),
            ...(Number.isInteger(Number(feature.monthlyMessageQuota)) && Number(feature.monthlyMessageQuota) >= 0
              ? { monthlyMessageQuota: Number(feature.monthlyMessageQuota) } : {}),
            ...(featureId === 'campaign_credits' && Array.isArray(feature.campaignCredits) ? { campaignCredits: feature.campaignCredits.map((credit: any) => ({ placement: String(credit.placement), durationHours: Number(credit.durationHours), smsRecipientsCount: Number(credit.smsRecipientsCount || 0), includedQuantity: Number(credit.quantity), remaining: Number(credit.quantity) })) } : {})
          };
        }

        let updatedUser: any = null;
        try {
          updatedUser = await UserRepository.updateAsync(user.id, {
            membershipTier: membershipTier,
            membershipStatus: 'Active',
            subscriptionExpiresAt,
            subscriptionEntitlements,
            // A newly purchased featureless plan must not inherit the legacy all-features fallback.
            subscriptionFeatureIds: subscriptionFeatureIds.length ? subscriptionFeatureIds : ['__no_features__']
          });
        } catch (subErr: any) {
          await this.updateAsync(id, {
            status: 'VerificationUncertain',
            rejectionReason: subErr?.message || 'Membership update uncertain',
            updatedAt: new Date().toISOString()
          });
          throw subErr;
        }

        if (!updatedUser) {
          await this.updateAsync(id, {
            status: 'VerificationUncertain',
            rejectionReason: 'Failed to activate user membership.',
            updatedAt: new Date().toISOString()
          });
          throw new Error('Cannot approve Subscription: failed to activate user membership.');
        }

        if (snapshot.cvBenefitsEnabled === true) {
          const benefits = snapshot.cvBenefits || {};
          try {
            const cvGrant = await UserRepository.grantCvPackageEntitlementAsync(user.id, {
              packageId: `subscription:${snapshot.id}`,
              packageName: `${membershipTier} CV Benefits`,
              pricePkr: snapPrice,
              durationDays,
              cvCreateLimit: Number(benefits.cvCreateLimit ?? 0),
              editLimit: Number(benefits.editLimit ?? 0),
              pdfExportLimit: Number(benefits.pdfExportLimit ?? 0),
              atsExportLimit: Number(benefits.atsExportLimit ?? 0),
              shareLimit: Number(benefits.shareLimit ?? 0),
              noWatermark: benefits.noWatermark === true,
              premiumDesignIds: Array.isArray(benefits.premiumDesignIds) ? benefits.premiumDesignIds : []
            }, String(tx.id));
            if (!cvGrant) throw new Error('Subscription activated, but its CV benefits could not be saved to the account.');
          } catch (cvBenefitErr: any) {
            await this.updateAsync(id, {
              status: 'VerificationUncertain',
              rejectionReason: cvBenefitErr?.message || 'Subscription CV benefit activation is uncertain; manual reconciliation is required.',
              updatedAt: new Date().toISOString()
            });
            throw cvBenefitErr;
          }
        }

        await this.updateAsync(id, {
          userId: user.id,
          status: 'Success',
          ...(snapshot.cvBenefitsEnabled === true ? { cvPackageEntitlementGranted: true } : {}),
          verifiedAt: new Date().toISOString(),
          adminNote: note || 'Verified and approved by administrator'
        });
      } else if (tx.type === 'CV Design Purchase') {
        const snapshot = tx.cvPurchaseSnapshot;
        if (snapshot?.kind === 'package') {
          const packageId = String(snapshot.packageId || '').trim();
          const snapshotPrice = Number(snapshot.pricePkr);
          const transactionAmount = Number(tx.amount);
          const durationDays = Number(snapshot.durationDays);
          const quotaFields = ['cvCreateLimit', 'editLimit', 'pdfExportLimit', 'atsExportLimit', 'shareLimit'];
          const validQuotas = quotaFields.every((field) => Number.isInteger(Number(snapshot[field])) && Number(snapshot[field]) >= 0 && Number(snapshot[field]) <= 10000);
          if (!tx.userId || !packageId || String(tx.cvTemplateId || '') !== `cvpkg:${packageId}` || !Number.isInteger(durationDays) || durationDays <= 0 || durationDays > 3650 ||
            !Number.isFinite(snapshotPrice) || snapshotPrice <= 0 || !Number.isFinite(transactionAmount) ||
            Math.abs(snapshotPrice - transactionAmount) > 0.01 || !validQuotas) {
            await this.updateAsync(id, { status: 'VerificationUncertain', rejectionReason: 'CV package purchase details or server price/quota snapshot are missing or inconsistent.', updatedAt: new Date().toISOString() });
            throw new Error('Cannot approve CV package purchase: its server-verified package and price details are invalid.');
          }
          try {
            const user = await UserRepository.getByIdAsync(String(tx.userId));
            if (!user) throw new Error('The purchasing user account could not be found.');
            const updatedUser = await UserRepository.grantCvPackageEntitlementAsync(user.id, snapshot, String(tx.id));
            if (!updatedUser) throw new Error('The CV package entitlement could not be saved to the user account.');
            await this.updateAsync(id, {
              status: 'Success',
              cvPackageEntitlementGranted: true,
              verifiedAt: new Date().toISOString(),
              adminNote: note || 'CV package payment verified and quota package activated.'
            });
          } catch (packageErr: any) {
            await this.updateAsync(id, {
              status: 'VerificationUncertain',
              rejectionReason: packageErr?.message || 'CV package entitlement update is uncertain; manual reconciliation is required.',
              updatedAt: new Date().toISOString()
            });
            throw packageErr;
          }
        } else {

        const templateId = String(snapshot?.templateId || tx.cvTemplateId || '').trim();
        const templateName = String(snapshot?.templateName || '').trim();
        const snapshotPrice = Number(snapshot?.pricePkr);
        const transactionAmount = Number(tx.amount);
        if (!tx.userId || !templateId || !templateName ||
          !Number.isFinite(snapshotPrice) || snapshotPrice <= 0 ||
          !Number.isFinite(transactionAmount) || Math.abs(snapshotPrice - transactionAmount) > 0.01 ||
          String(tx.cvTemplateId || '') !== templateId) {
          await this.updateAsync(id, {
            status: 'VerificationUncertain',
            rejectionReason: 'CV design purchase details or server price snapshot are missing or inconsistent.',
            updatedAt: new Date().toISOString()
          });
          throw new Error('Cannot approve CV design purchase: its server-verified design and price details are invalid.');
        }
        let user: any = null;
        try {
          user = await UserRepository.getByIdAsync(String(tx.userId));
          if (!user) throw new Error('The purchasing user account could not be found.');
          const updatedUser = await UserRepository.grantCvDesignEntitlementAsync(user.id, {
            templateId,
            templateName,
            transactionId: String(tx.id),
            amount: transactionAmount,
            purchasedAt: new Date().toISOString()
          });
          if (!updatedUser) throw new Error('The CV design entitlement could not be saved to the user account.');
          await this.updateAsync(id, {
            status: 'Success',
            cvEntitlementGranted: true,
            verifiedAt: new Date().toISOString(),
            adminNote: note || 'CV design payment verified and one-time design access granted.'
          });
        } catch (purchaseErr: any) {
          await this.updateAsync(id, {
            status: 'VerificationUncertain',
            rejectionReason: purchaseErr?.message || 'CV design entitlement update is uncertain; manual reconciliation is required.',
            updatedAt: new Date().toISOString()
          });
          throw purchaseErr;
        }
        }
      } else if (tx.type === 'Job Posting Fee' || tx.type === 'Job Posting') {
        if (!tx.jobIdRef) {
          await this.updateAsync(id, {
            status: 'VerificationUncertain',
            rejectionReason: 'Missing jobIdRef on Job Posting transaction.',
            updatedAt: new Date().toISOString()
          });
          throw new Error('Cannot approve Job Posting: transaction is missing jobIdRef.');
        }

        const pendingJob = await JobRepository.getById(String(tx.jobIdRef));
        if (!pendingJob || String(pendingJob.status || '').toLowerCase() !== 'pending') {
          await this.updateAsync(id, {
            status: 'VerificationUncertain',
            rejectionReason: 'Linked job is missing or is no longer awaiting content review.',
            updatedAt: new Date().toISOString()
          });
          throw new Error('Cannot approve Job Posting payment: linked job is missing or no longer pending content review.');
        }

        const paymentVerifiedAt = new Date().toISOString();
        const paymentMarkedJob = await JobRepository.update(String(tx.jobIdRef), {
          paymentStatus: 'Paid',
          paymentTransactionId: String(tx.id),
          paymentVerifiedAt,
          ...(tx.jobPricingSnapshot ? { paidJobPricingSnapshot: tx.jobPricingSnapshot } : {})
        });
        if (!paymentMarkedJob) {
          await this.updateAsync(id, {
            status: 'VerificationUncertain',
            rejectionReason: 'Payment was verified but the linked job payment state could not be saved.',
            updatedAt: new Date().toISOString()
          });
          throw new Error('Job payment was verified but its linked job record could not be updated. Manual reconciliation is required.');
        }

        await this.updateAsync(id, {
          status: 'Success',
          verifiedAt: paymentVerifiedAt,
          adminNote: note || 'Payment verified. Job remains pending separate content approval.'
        });
      } else if (tx.type === 'Ad Campaign Fee' || tx.type === 'Advertisement') {
        const paymentVerifiedAt = new Date().toISOString();
        if (tx.adIdRef) {
          const linkedAd = await AdRepository.getByIdAsync(String(tx.adIdRef));
          if (!linkedAd) {
            await this.updateAsync(id, {
              status: 'VerificationUncertain',
              rejectionReason: 'Linked campaign was not found during payment verification.',
              updatedAt: paymentVerifiedAt
            });
            throw new Error('Cannot approve campaign payment: linked campaign was not found.');
          }
          // Payment verification is not content approval. Keep the campaign's existing
          // moderation status and let the dedicated campaign review action start its duration.
          const paymentMarkedAd = await AdRepository.updateAsync(String(tx.adIdRef), {
            paymentStatus: 'Paid',
            paymentTransactionId: String(tx.id),
            transactionRef: String(tx.transactionId || tx.id),
            paymentVerifiedAt,
            ...(tx.adPricingSnapshot ? { paidAdPricingSnapshot: tx.adPricingSnapshot } : {})
          });
          if (!paymentMarkedAd) {
            await this.updateAsync(id, {
              status: 'VerificationUncertain',
              rejectionReason: 'Payment was verified but the linked campaign payment state could not be saved.',
              updatedAt: paymentVerifiedAt
            });
            throw new Error('Campaign payment was verified but its linked campaign record could not be updated. Manual reconciliation is required.');
          }
        }
        await this.updateAsync(id, {
          status: 'Success',
          verifiedAt: paymentVerifiedAt,
          adminNote: note || 'Payment verified. Campaign remains subject to separate content approval.'
        });
      } else {
        await this.updateAsync(id, {
          status: 'Pending',
          rejectionReason: `Unsupported transaction type "${tx.type}".`,
          updatedAt: new Date().toISOString()
        });
        throw new Error(`Cannot approve transaction: unsupported transaction type "${tx.type}".`);
      }
    } else {
      // Payment-proof rejection is separate from content rejection. Keep the linked
      // job/campaign pending so the same Purchase ID can be submitted again.
      await this.updateAsync(id, {
        status: 'Failed',
        rejectionReason: reason || 'Payment proof verification rejected.',
        ...((['Advertisement', 'Job Posting', 'Job Posting Fee'].includes(String(tx.type)) || (tx.type === 'Wallet Deposit' && (Boolean(tx.requestedCampaignPurchase) || Boolean(tx.requestedJobPurchase)))) && tx.paymentMethod !== 'Wallet Balance'
          ? { paymentResubmissionAllowed: true, paymentRejectedAt: new Date().toISOString() }
          : {}),
        updatedAt: new Date().toISOString()
      });
    }

    return await this.getByIdAsync(id);
  }

  static async resolveJobPostingPayment(
    txId: string,
    action: 'approve' | 'refund',
    actorName: string,
    actorRole: string,
    reason?: string
  ): Promise<{ transaction: any; alreadySettled: boolean; refundReferenceId?: string }> {
    const cleanId = String(txId || '').trim();
    if (!cleanId) throw new Error('Job posting payment transaction reference is required.');
    const tx = await this.getByIdAsync(cleanId);
    const isEscrowJobPurchase = Boolean(tx && tx.type === 'Wallet Deposit' && tx.jobPurchaseSnapshot);
    const isEscrowBackedWalletJobPosting = Boolean(
      tx && tx.type === 'Job Posting' &&
      (['HELD', 'CAPTURED', 'RELEASED'].includes(String(tx.escrowStatus || '')) || tx.jobContentRefunded === true)
    );
    if (!tx || (!['Job Posting', 'Job Posting Fee'].includes(String(tx.type)) && !isEscrowJobPurchase)) {
      throw new Error('The linked job posting payment transaction could not be verified.');
    }
    if (!tx.userId) throw new Error('Job posting payment is missing its user account reference.');
    const amount = (isEscrowJobPurchase || isEscrowBackedWalletJobPosting)
      ? Number(tx.escrowAmount || tx.jobPurchaseSnapshot?.totalCostPkr || tx.amount)
      : Number(tx.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Job posting payment amount is invalid.');
    const now = new Date().toISOString();

    if (isEscrowJobPurchase || isEscrowBackedWalletJobPosting) {
      if (action === 'approve') {
        if (tx.escrowStatus === 'CAPTURED') {
          return { transaction: tx, alreadySettled: true };
        }
        if (tx.status !== 'Success') {
          throw new Error(`Job posting payment is not verified (transaction status: ${tx.status}).`);
        }
        if (tx.escrowStatus !== 'HELD') {
          throw new Error(`Job escrow is not currently held (escrow status: ${tx.escrowStatus || 'NONE'}).`);
        }
        const settledUser = await UserRepository.settleWalletEscrowAsync(
          String(tx.userId),
          amount,
          `settle-job-${cleanId}`,
          false
        );
        if (!settledUser) {
          throw new Error('Job escrow capture failed. Manual reconciliation is required.');
        }
        const approvedTx = await this.updateAsync(cleanId, {
          escrowStatus: 'CAPTURED',
          escrowSettledAt: now,
          escrowSettledAction: 'CAPTURED',
          escrowBalanceAfter: Number(settledUser.walletEscrowBalance || 0),
          jobContentApprovedAt: now,
          jobContentApprovedBy: actorName || 'Administrator',
          adminNote: `Job listing approved; PKR ${amount.toLocaleString()} captured from job escrow.`,
          updatedAt: now
        });
        if (!approvedTx) throw new Error('Job escrow was captured but the transaction record could not be updated.');
        await AuditRepository.addAfterPrimaryOperation({
          user: actorName || 'Administrator',
          role: actorRole || 'Admin',
          action: 'Job Escrow Captured on Content Approval',
          target: `Transaction ${tx.transactionId || cleanId} (${amount} PKR)`,
          status: 'Success',
          metadata: { transactionId: cleanId, userId: tx.userId, jobId: tx.jobIdRef, amount }
        }, 'PaymentRepository.resolveJobPostingPayment');
        return { transaction: approvedTx, alreadySettled: false };
      }

      if (tx.status === 'Refunded' || tx.escrowStatus === 'RELEASED' || tx.jobContentRefunded === true) {
        return { transaction: tx, alreadySettled: true, ...(tx.refundReferenceId ? { refundReferenceId: tx.refundReferenceId } : {}) };
      }
      if (tx.status !== 'Success' || tx.escrowStatus !== 'HELD') {
        throw new Error(`Job escrow is not held and cannot be released (status: ${tx.status}, escrow: ${tx.escrowStatus || 'NONE'}).`);
      }

      const restoredUser = await UserRepository.settleWalletEscrowAsync(
        String(tx.userId),
        amount,
        `settle-job-${cleanId}`,
        true
      );
      if (!restoredUser) throw new Error('Verified job escrow could not be released to the user wallet. Manual reconciliation is required.');
      const refundReferenceId = `JOB-REF-${tx.transactionId || cleanId}`;
      const refundedTx = await this.updateAsync(cleanId, {
        status: 'Refunded',
        escrowStatus: 'RELEASED',
        escrowSettledAt: now,
        escrowSettledAction: 'RELEASED',
        escrowBalanceAfter: Number(restoredUser.walletEscrowBalance || 0),
        balanceAfter: Number(restoredUser.walletBalance),
        refunded: true,
        refundedAmount: amount,
        refundedAt: now,
        refundReferenceId,
        jobContentRefunded: true,
        compensationReason: reason || 'Job content rejected by administrator; verified escrow released to wallet.',
        compensationBalanceAfter: Number(restoredUser.walletBalance),
        adminNote: `Job escrow of ${amount} PKR released back to wallet. Ref: ${refundReferenceId}`,
        updatedAt: now
      });
      if (!refundedTx) throw new Error('Wallet escrow release completed but job payment transaction finalization failed. Retry the same action to reconcile safely.');
      await AuditRepository.addAfterPrimaryOperation({
        user: actorName || 'Administrator',
        role: actorRole || 'Admin',
        action: 'Job Escrow Released to Wallet',
        target: `Transaction ${tx.transactionId || cleanId} (${amount} PKR)`,
        status: 'Warning',
        metadata: { transactionId: cleanId, userId: tx.userId, jobId: tx.jobIdRef, amount, refundReferenceId }
      }, 'PaymentRepository.resolveJobPostingPayment');
      return { transaction: refundedTx, alreadySettled: false, refundReferenceId };
    }

    if (action === 'approve') {
      if (tx.status !== 'Success') throw new Error(`Job posting payment is not verified (transaction status: ${tx.status}).`);
      const approvedTx = await this.updateAsync(cleanId, {
        jobContentApprovedAt: now,
        jobContentApprovedBy: actorName || 'Administrator',
        updatedAt: now
      });
      if (!approvedTx) throw new Error('Job content approval could not be recorded against its payment transaction.');
      return { transaction: approvedTx, alreadySettled: Boolean(tx.jobContentApprovedAt) };
    }

    if (tx.status === 'Refunded' || tx.jobContentRefunded === true) {
      return { transaction: tx, alreadySettled: true, ...(tx.refundReferenceId ? { refundReferenceId: tx.refundReferenceId } : {}) };
    }
    if (tx.status !== 'Success') {
      throw new Error(`Job posting payment is not verified and cannot be refunded (transaction status: ${tx.status}).`);
    }

    // Both wallet-deducted and externally verified job payments are released to the
    // wallet after content rejection. The operation key makes retries exactly-once.
    const restoredUser = await UserRepository.creditWalletBalanceOnceAsync(
      String(tx.userId), amount, `job-content-refund-${cleanId}`
    );
    if (!restoredUser) throw new Error('Verified job payment could not be released to the user wallet. Manual reconciliation is required.');
    const refundReferenceId = `JOB-REF-${tx.transactionId || cleanId}`;
    const refundedTx = await this.updateAsync(cleanId, {
      status: 'Refunded',
      refunded: true,
      refundedAmount: amount,
      refundedAt: now,
      refundReferenceId,
      jobContentRefunded: true,
      compensationReason: reason || 'Job content rejected by administrator; verified payment released to wallet.',
      compensationBalanceAfter: Number(restoredUser.walletBalance),
      adminNote: `Job posting payment of ${amount} PKR released to wallet. Ref: ${refundReferenceId}`,
      updatedAt: now
    });
    if (!refundedTx) throw new Error('Wallet refund completed but job payment transaction finalization failed. Retry the same action to reconcile safely.');
    await AuditRepository.addAfterPrimaryOperation({
      user: actorName || 'Administrator',
      role: actorRole || 'Admin',
      action: 'Job Posting Payment Released to Wallet',
      target: `Transaction ${tx.transactionId || cleanId} (${amount} PKR)`,
      status: 'Warning',
      metadata: { transactionId: cleanId, userId: tx.userId, jobId: tx.jobIdRef, amount, refundReferenceId }
    }, 'PaymentRepository.resolveJobPostingPayment');
    return { transaction: refundedTx, alreadySettled: false, refundReferenceId };
  }

  static async getUserWalletAsync(userId: string): Promise<any> {
    const user = await UserRepository.getByIdAsync(userId);
    const balance = Number(user?.walletBalance || 0);
    const txs = await this.getAllAsync(userId);
    return {
      userId,
      balance,
      availableBalance: balance,
      escrowBalance: Number(user?.walletEscrowBalance || 0),
      transactions: txs
    };
  }
}
