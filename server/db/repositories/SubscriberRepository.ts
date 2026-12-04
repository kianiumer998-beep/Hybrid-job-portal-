import { Subscriber } from '../../../src/types/job';
import { PaymentRepository } from './PaymentRepository';
import { getMongoDb, isMongoConfigured, withMongoTimeout } from '../mongodb';

const isTest = () => process.env.IS_TEST === 'true';

// Test-isolated in-memory store (only active when process.env.IS_TEST === 'true')
const testSubscribers = new Map<string, any>();

export interface StoredSubscriberRecord extends Subscriber {
  normalizedEmail?: string;
  normalizedPhone?: string;
  paymentTransactionId?: string;
  createdAt?: string;
  updatedAt?: string;
  importedAt?: string;
  isDemo?: boolean;
}

export function normalizeEmail(email?: string): string {
  return String(email || '').trim().toLowerCase();
}

export function normalizePhone(phone?: string): string {
  return String(phone || '').replace(/\D/g, '');
}

export function isSyntheticDemoSubscriber(record: any): boolean {
  if (!record || typeof record !== 'object') return true;
  const id = String(record.id || '').trim().toLowerCase();
  const email = normalizeEmail(record.email);
  const name = String(record.name || '').trim().toLowerCase();

  if (
    id === 'sub-1' ||
    id === 'demo' ||
    id.startsWith('demo-') ||
    id.startsWith('sub-demo') ||
    record.isDemo === true ||
    record.isSynthetic === true
  ) {
    return true;
  }

  // Hard-coded default fallback demo record from initial App state
  if (id === 'sub-1' || (email === 'usman.c@example.com' && name.includes('usman chaudhry'))) {
    return true;
  }

  return false;
}

export const VALID_SUBSCRIBER_STATUSES = ['Active', 'Pending', 'Expiring Soon', 'Expired'] as const;
export type SubscriberStatus = typeof VALID_SUBSCRIBER_STATUSES[number];

export function validateSubscriberRecord(
  record: any,
  isUpdate = false
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!record || typeof record !== 'object') {
    return { valid: false, errors: ['Record must be a non-null object.'] };
  }

  if (!isUpdate || record.id !== undefined) {
    const id = String(record.id || '').trim();
    if (!id || id.length === 0 || id.length > 120) {
      errors.push('Subscriber ID must be a non-empty string under 120 characters.');
    }
  }

  if (!isUpdate || record.name !== undefined) {
    const name = String(record.name || '').trim();
    if (!name || name.length === 0 || name.length > 200) {
      errors.push('Subscriber name must be a non-empty string under 200 characters.');
    }
  }

  if (!isUpdate || record.phone !== undefined) {
    const phone = String(record.phone || '').trim();
    if (!phone || phone.length === 0 || phone.length > 50) {
      errors.push('Subscriber phone number must be a non-empty string under 50 characters.');
    }
  }

  if (record.email !== undefined && record.email !== null && record.email !== '') {
    if (typeof record.email !== 'string' || record.email.length > 255) {
      errors.push('Subscriber email must be a valid string under 255 characters.');
    }
  }

  if (!isUpdate || record.amountPaid !== undefined) {
    const amount = Number(record.amountPaid);
    if (typeof record.amountPaid !== 'number' || !Number.isFinite(amount) || amount < 0) {
      errors.push('amountPaid must be a finite, non-negative number.');
    }
  }

  if (!isUpdate || record.status !== undefined) {
    if (!VALID_SUBSCRIBER_STATUSES.includes(record.status)) {
      errors.push(
        `Subscriber status must be one of: ${VALID_SUBSCRIBER_STATUSES.join(', ')}. Received: '${record.status}'`
      );
    }
  }

  if (record.whatsappEnabled !== undefined && typeof record.whatsappEnabled !== 'boolean') {
    errors.push('whatsappEnabled must be a boolean.');
  }

  return { valid: errors.length === 0, errors };
}

let mockSubscribersCollection: any = null;
const usesMockMongo = () => isTest() && mockSubscribersCollection !== null;
const usesMongo = () => usesMockMongo() || (!isTest() && isMongoConfigured());

async function getSubscribersCollection() {
  if (usesMockMongo()) {
    return mockSubscribersCollection;
  }
  const db = await getMongoDb();
  return db.collection('subscribers');
}

export class SubscriberRepository {
  static setMockCollectionForTests(collection: any | null): void {
    if (!isTest()) return;
    mockSubscribersCollection = collection;
  }
  /**
   * Reset in-memory test store (for automated test isolation only)
   */
  static resetTestStore(): void {
    if (!isTest()) return;
    testSubscribers.clear();
  }

  /**
   * Inject a subscriber directly into the in-memory test store (test isolation only)
   */
  static injectTestSubscriber(sub: StoredSubscriberRecord): void {
    if (!isTest()) return;
    testSubscribers.set(sub.id, {
      ...sub,
      normalizedEmail: normalizeEmail(sub.email),
      normalizedPhone: normalizePhone(sub.phone)
    });
  }

  /**
   * Helper: Reconciles subscriber status against authoritative payment transaction if linked.
   * - Compensation/refund checks execute BEFORE successful-status checks.
   * - If transaction is refunded, compensated, compensation-in-progress, or compensation-uncertain, never Active.
   * - Strict transaction type validation: only explicitly present 'Subscription' type may activate.
   * - Missing transaction and lookup exceptions persist safe Pending status.
   */
  private static async reconcileSubscriberStatus(
    sub: StoredSubscriberRecord,
    preloadedTx?: { found: boolean; tx?: any; error?: Error }
  ): Promise<StoredSubscriberRecord> {
    if (!sub || !sub.paymentTransactionId) {
      // Manually created admin subscriber without paymentTransactionId preserves current status (Rule 14 & 26)
      return sub;
    }

    let tx: any = null;
    try {
      if (preloadedTx) {
        if (preloadedTx.error) throw preloadedTx.error;
        tx = preloadedTx.tx ?? null;
      } else {
        tx = await PaymentRepository.getByIdAsync(sub.paymentTransactionId);
      }
    } catch (err: any) {
      // Transaction lookup exception: fail safely, persist safe Pending status if previously Active
      const failedReconciled: StoredSubscriberRecord = {
        ...sub,
        status: sub.status === 'Active' ? 'Pending' : sub.status
      };
      await this.persistReconciledStatus(failedReconciled, sub);
      return failedReconciled;
    }

    if (!tx) {
      // Missing transaction: fail safely, persist safe Pending status if previously Active
      const missingReconciled: StoredSubscriberRecord = {
        ...sub,
        status: sub.status === 'Active' ? 'Pending' : sub.status
      };
      await this.persistReconciledStatus(missingReconciled, sub);
      return missingReconciled;
    }

    // 1. COMPENSATION & REFUND CHECKS (Execute BEFORE successful-status checks)
    const isCompensatedOrRefunded =
      PaymentRepository.isTransactionCompensated(tx) ||
      tx.status === 'Refunded' ||
      tx.refunded === true;

    const isCompensationPendingOrUncertain =
      PaymentRepository.isCompensationInProgressOrUncertain(tx);

    if (isCompensatedOrRefunded || isCompensationPendingOrUncertain) {
      const rawTxAmount = Number(tx.amount);
      const validAmount = (typeof rawTxAmount === 'number' && Number.isFinite(rawTxAmount) && rawTxAmount >= 0)
        ? rawTxAmount
        : sub.amountPaid;

      const compensatedReconciled: StoredSubscriberRecord = {
        ...sub,
        status: 'Expired',
        amountPaid: validAmount,
        currency: (tx.currency as any) || sub.currency,
        plan: tx.plan || sub.plan
      };
      await this.persistReconciledStatus(compensatedReconciled, sub);
      return compensatedReconciled;
    }

    // 2. STRICT TRANSACTION TYPE VALIDATION (Only explicitly present 'Subscription' type may activate)
    const txType = String(tx.type || '').trim().toLowerCase();
    if (!txType || txType !== 'subscription') {
      const rawTxAmount = Number(tx.amount);
      const validAmount = (typeof rawTxAmount === 'number' && Number.isFinite(rawTxAmount) && rawTxAmount >= 0)
        ? rawTxAmount
        : sub.amountPaid;

      const invalidTypeReconciled: StoredSubscriberRecord = {
        ...sub,
        status: sub.status === 'Active' ? 'Pending' : sub.status,
        amountPaid: validAmount,
        currency: (tx.currency as any) || sub.currency,
        plan: tx.plan || sub.plan
      };
      await this.persistReconciledStatus(invalidTypeReconciled, sub);
      return invalidTypeReconciled;
    }

    const txStatus = String(tx.status || '').trim();

    // Safe amount parsing (reject NaN, Infinity, -Infinity)
    const rawTxAmount = Number(tx.amount);
    const validAmount = (typeof rawTxAmount === 'number' && Number.isFinite(rawTxAmount) && rawTxAmount >= 0)
      ? rawTxAmount
      : sub.amountPaid;

    // 3. SUCCESSFUL STATUS CHECK
    if (txStatus === 'Success' || txStatus === 'Paid' || txStatus === 'Approved') {
      const activeReconciled: StoredSubscriberRecord = {
        ...sub,
        status: sub.status === 'Expiring Soon' ? 'Expiring Soon' : 'Active',
        amountPaid: validAmount,
        currency: (tx.currency as any) || sub.currency,
        plan: tx.plan || sub.plan
      };
      await this.persistReconciledStatus(activeReconciled, sub);
      return activeReconciled;
    }

    // 4. PENDING / VERIFYING CHECKS
    if (
      txStatus === 'Pending' ||
      txStatus === 'Verifying' ||
      txStatus === 'VerificationUncertain' ||
      txStatus === 'Under Review'
    ) {
      const pendingReconciled: StoredSubscriberRecord = {
        ...sub,
        status: 'Pending',
        amountPaid: validAmount,
        currency: (tx.currency as any) || sub.currency,
        plan: tx.plan || sub.plan
      };
      await this.persistReconciledStatus(pendingReconciled, sub);
      return pendingReconciled;
    }

    // 5. FAILED / REJECTED CHECKS
    if (txStatus === 'Failed' || txStatus === 'Rejected') {
      const failedReconciled: StoredSubscriberRecord = {
        ...sub,
        status: 'Expired',
        amountPaid: validAmount,
        currency: (tx.currency as any) || sub.currency,
        plan: tx.plan || sub.plan
      };
      await this.persistReconciledStatus(failedReconciled, sub);
      return failedReconciled;
    }

    // 6. UNKNOWN STATUS: Fail safely
    const unknownReconciled: StoredSubscriberRecord = {
      ...sub,
      status: sub.status === 'Active' ? 'Pending' : sub.status,
      amountPaid: validAmount
    };
    await this.persistReconciledStatus(unknownReconciled, sub);
    return unknownReconciled;
  }

  /**
   * Concurrency-safe persistence helper (Fix 1 & Fix 2).
   * - MongoDB filter checks subscriber ID, original paymentTransactionId, AND original status.
   * - If any of these values changed after original read, stale reconciliation MUST NOT update.
   * - Never retry a failed or unmatched update using an ID-only filter.
   * - On concurrency conflict (matchedCount === 0), throws an explicit error / treats as conflict, NOT successful persistence.
   * - Propagates database persistence errors to caller instead of swallowing.
   */
  private static async persistReconciledStatus(reconciled: StoredSubscriberRecord, original: StoredSubscriberRecord): Promise<void> {
    if (!reconciled || !reconciled.id) return;
    if (
      reconciled.status === original.status &&
      reconciled.amountPaid === original.amountPaid &&
      reconciled.currency === original.currency &&
      reconciled.plan === original.plan
    ) {
      return;
    }

    if (isTest() && !usesMockMongo()) {
      const existing = testSubscribers.get(reconciled.id);
      if (existing) {
        // Concurrency guard: check paymentTransactionId AND status match original
        if (
          existing.paymentTransactionId === original.paymentTransactionId &&
          existing.status === original.status
        ) {
          testSubscribers.set(reconciled.id, {
            ...existing,
            status: reconciled.status,
            amountPaid: reconciled.amountPaid,
            currency: reconciled.currency,
            plan: reconciled.plan,
            updatedAt: new Date().toISOString()
          });
        } else {
          throw new Error(`Concurrency conflict: Subscriber '${reconciled.id}' status or paymentTransactionId changed concurrently.`);
        }
      }
      return;
    }

    if (!usesMongo()) return;

    try {
      const coll = await getSubscribersCollection();
      const res = await withMongoTimeout<any>(
        coll.updateOne(
          {
            id: reconciled.id,
            paymentTransactionId: original.paymentTransactionId || { $exists: false },
            status: original.status
          },
          {
            $set: {
              status: reconciled.status,
              amountPaid: reconciled.amountPaid,
              currency: reconciled.currency,
              plan: reconciled.plan,
              updatedAt: new Date().toISOString()
            }
          },
          { maxTimeMS: 5000 }
        ),
        5000,
        'persist reconciled subscriber status',
        { collection: 'subscribers', slowThresholdMs: 500 }
      );

      if (res.matchedCount === 0) {
        throw new Error(`Concurrency conflict: Subscriber '${reconciled.id}' state or paymentTransactionId changed concurrently (matchedCount === 0).`);
      }
    } catch (err: any) {
      console.error('[SubscriberRepository] Error persisting reconciled status:', err?.message || err);
      // Propagate safe error to caller; do NOT report success (Fix 2)
      throw err;
    }
  }

  /**
   * Cleans sensitive fields before returning to client (Rule 61)
   */
  private static sanitizeForClient(sub: StoredSubscriberRecord): Subscriber {
    const { _id, normalizedEmail, normalizedPhone, isDemo, proofScreenshotUrl, ...clean } = sub as any;
    return clean as Subscriber;
  }

  private static async getRawById(cleanId: string): Promise<StoredSubscriberRecord | null> {
    if (isTest() && !usesMockMongo()) {
      return testSubscribers.get(cleanId) || null;
    }
    if (!usesMongo()) return null;
    try {
      const coll = await getSubscribersCollection();
      const doc = await withMongoTimeout<any>(
        coll.findOne(
          { id: cleanId, isDemo: { $ne: true } },
          { maxTimeMS: 6000, projection: { _id: 0, proofScreenshotUrl: 0 } }
        ),
        8000,
        'fetch raw subscriber by id',
        { collection: 'subscribers', slowThresholdMs: 500 }
      );
      if (doc) {
        const { _id, ...safe } = doc;
        return safe as StoredSubscriberRecord;
      }
    } catch (err: any) {
      throw err;
    }
    return null;
  }

  /**
   * Retrieves all subscribers.
   */
  static async getAllSubscribers(): Promise<Subscriber[]> {
    if (!isTest() && !usesMockMongo()) {
      if (!isMongoConfigured()) {
        throw new Error('MongoDB is not configured. Persistent Subscribers require MongoDB.');
      }
    }

    let rawRecords: StoredSubscriberRecord[] = [];

    if (isTest() && !usesMockMongo()) {
      rawRecords = Array.from(testSubscribers.values());
    } else {
      try {
        const coll = await getSubscribersCollection();
        const cursor = coll.find(
          { isDemo: { $ne: true } },
          { maxTimeMS: 8000, projection: { _id: 0, proofScreenshotUrl: 0 } }
        );
        const docs = await withMongoTimeout<any[]>(
          cursor.toArray(),
          10000,
          'fetch subscribers',
          { cursor, collection: 'subscribers', slowThresholdMs: 500 }
        );
        rawRecords = (docs || []).map((doc: any) => {
          const { _id, ...safe } = doc;
          return safe as StoredSubscriberRecord;
        });
      } catch (err: any) {
        throw new Error(`MongoDB subscribers query failed: ${err?.message || err}`);
      }
    }

    // Exclude synthetic demo records
    rawRecords = rawRecords.filter((r) => !isSyntheticDemoSubscriber(r));

    const txIds = rawRecords
      .map((sub) => String(sub?.paymentTransactionId || '').trim())
      .filter(Boolean);
    const shouldBatchLookup = usesMongo() && txIds.length > 0;
    let txMap: Map<string, any> | null = null;
    let batchTxError: Error | null = null;
    if (shouldBatchLookup) {
      try {
        txMap = await PaymentRepository.getByIdsMapAsync(txIds);
      } catch (err: any) {
        batchTxError = err instanceof Error ? err : new Error(String(err || 'Batch transaction lookup failed'));
      }
    }

    // Reconcile each linked record with authoritative payment transactions
    const reconciledList: Subscriber[] = [];
    for (const sub of rawRecords) {
      try {
        const preloaded = shouldBatchLookup && sub.paymentTransactionId
          ? (batchTxError
              ? { found: false, error: batchTxError }
              : { found: true, tx: txMap?.get(String(sub.paymentTransactionId).trim()) || null })
          : undefined;
        const reconciled = await this.reconcileSubscriberStatus(sub, preloaded);
        reconciledList.push(this.sanitizeForClient(reconciled));
      } catch (err: any) {
        if (err?.message && (err.message.includes('Concurrency conflict') || err.message.includes('matchedCount === 0'))) {
          const latest = await this.getRawById(sub.id);
          if (latest) {
            reconciledList.push(this.sanitizeForClient(latest));
            continue;
          }
        }
        // Genuine persistence/database error: propagate safely without swallowing
        throw err;
      }
    }

    // Sort by subscribedAt descending
    reconciledList.sort((a, b) => {
      const dateA = new Date(a.subscribedAt).getTime() || 0;
      const dateB = new Date(b.subscribedAt).getTime() || 0;
      return dateB - dateA;
    });

    return reconciledList;
  }

  /**
   * Retrieves a subscriber by unique ID.
   */
  static async getById(id: string): Promise<Subscriber | null> {
    if (!id || typeof id !== 'string') return null;
    const cleanId = id.trim();

    if (!isTest() && !usesMockMongo()) {
      if (!isMongoConfigured()) {
        throw new Error('MongoDB is not configured. Persistent Subscribers require MongoDB.');
      }
    }

    let record: StoredSubscriberRecord | null = await this.getRawById(cleanId);

    if (!record || isSyntheticDemoSubscriber(record)) return null;

    try {
      const reconciled = await this.reconcileSubscriberStatus(record);
      return this.sanitizeForClient(reconciled);
    } catch (err: any) {
      if (err?.message && (err.message.includes('Concurrency conflict') || err.message.includes('matchedCount === 0'))) {
        const latest = await this.getRawById(cleanId);
        if (latest) {
          return this.sanitizeForClient(latest);
        }
        throw new Error(`Concurrency conflict and latest record not found for subscriber '${cleanId}'.`);
      }
      // Genuine database / persistence error: propagate safely, do NOT swallow
      throw err;
    }
  }

  /**
   * Retrieves a subscriber linked to an internal payment transaction ID.
   */
  static async getByPaymentTransactionId(txId: string): Promise<Subscriber | null> {
    if (!txId) return null;
    const cleanTxId = String(txId).trim();

    if (!isTest() && !usesMockMongo()) {
      if (!isMongoConfigured()) {
        throw new Error('MongoDB is not configured. Persistent Subscribers require MongoDB.');
      }
    }

    let record: StoredSubscriberRecord | null = null;

    if (isTest() && !usesMockMongo()) {
      for (const item of testSubscribers.values()) {
        if (item.paymentTransactionId === cleanTxId || item.id === cleanTxId) {
          record = item;
          break;
        }
      }
    } else {
      try {
        const coll = await getSubscribersCollection();
        const doc = await withMongoTimeout<any>(
          coll.findOne(
            {
              $or: [{ paymentTransactionId: cleanTxId }, { id: cleanTxId }],
              isDemo: { $ne: true }
            },
            { maxTimeMS: 6000, projection: { _id: 0, proofScreenshotUrl: 0 } }
          ),
          8000,
          'fetch subscriber by paymentTransactionId',
          { collection: 'subscribers', slowThresholdMs: 500 }
        );
        if (doc) {
          const { _id, ...safe } = doc;
          record = safe as StoredSubscriberRecord;
        }
      } catch (err: any) {
        throw new Error(`MongoDB subscribers getByPaymentTransactionId failed: ${err?.message || err}`);
      }
    }

    if (!record || isSyntheticDemoSubscriber(record)) return null;

    try {
      const reconciled = await this.reconcileSubscriberStatus(record);
      return this.sanitizeForClient(reconciled);
    } catch (err: any) {
      if (err?.message && (err.message.includes('Concurrency conflict') || err.message.includes('matchedCount === 0'))) {
        const latest = await this.getRawById(record.id);
        if (latest) {
          return this.sanitizeForClient(latest);
        }
        throw new Error(`Concurrency conflict and latest record not found for transaction '${cleanTxId}'.`);
      }
      throw err;
    }
  }

  /**
   * Creates a Pending subscriber record linked to a verified internal payment transaction (Rules 52-60).
   */
  static async createPendingSubscription(params: {
    paymentTransactionId: string;
    authUserId?: string;
    authUserEmail?: string;
    guestName?: string;
    guestEmail?: string;
    guestPhone?: string;
    whatsappEnabled?: boolean;
    senderPhoneOrAccount?: string;
  }): Promise<Subscriber> {
    const { paymentTransactionId, authUserId, authUserEmail, guestName, guestEmail, guestPhone, senderPhoneOrAccount } = params;

    if (!paymentTransactionId || typeof paymentTransactionId !== 'string') {
      throw new Error('Valid paymentTransactionId is required.');
    }
    const cleanTxId = paymentTransactionId.trim();

    if (!isTest()) {
      if (!isMongoConfigured()) {
        throw new Error('MongoDB is not configured. Persistent Subscribers require MongoDB.');
      }
    }

    // 1. Authoritative transaction lookup (Rule 53 & 71-72)
    let tx: any = null;
    try {
      tx = await PaymentRepository.getByIdAsync(cleanTxId);
    } catch (err: any) {
      throw new Error(`Authoritative transaction verification failed: ${err?.message || err}`);
    }

    if (!tx) {
      throw new Error(`Payment transaction '${cleanTxId}' was not found.`);
    }

    // Verify type is Subscription (Rule 71)
    const txType = String(tx.type || '').trim().toLowerCase();
    if (txType !== 'subscription') {
      throw new Error(`Transaction '${cleanTxId}' is not a Subscription transaction (type: ${tx.type}).`);
    }

    // Verify transaction status is Pending (Rule 72)
    const txStatus = String(tx.status || '').trim();
    if (txStatus !== 'Pending') {
      throw new Error(
        `Subscription subscriber can only be created for Pending transactions. Current status: '${txStatus}'.`
      );
    }

    // Ownership & Guest verification (Rule 68, 69, 73, 74)
    if (authUserId) {
      const normalizedAuthUserId = String(authUserId).trim();
      const txUserId =
        tx.userId !== undefined && tx.userId !== null ? String(tx.userId).trim() : '';
      const txUserEmail = normalizeEmail(tx.userEmail);
      const normalizedAuthEmail = normalizeEmail(authUserEmail);

      // When transaction already has a userId, require an exact userId match; email must never override a mismatched userId.
      const isOwner = txUserId
        ? txUserId === normalizedAuthUserId
        : Boolean(normalizedAuthEmail && txUserEmail && txUserEmail === normalizedAuthEmail);

      if (!isOwner) {
        throw new Error('Access denied: You are not authorized to create a subscriber for another user transaction.');
      }
    } else {
      const txEmail = normalizeEmail(tx.userEmail);
      const txSenderPhone = normalizePhone(tx.senderPhoneOrAccount);
      const subEmail = normalizeEmail(guestEmail);
      // Compare separate senderPhoneOrAccount against tx.senderPhoneOrAccount
      const guestSenderPhone = normalizePhone(senderPhoneOrAccount || guestPhone);

      const matchesEmail = Boolean(txEmail && subEmail && txEmail === subEmail);
      const matchesPhone = Boolean(txSenderPhone && guestSenderPhone && txSenderPhone === guestSenderPhone);

      if (!matchesEmail || !matchesPhone) {
        throw new Error(
          'Guest identity verification failed: Submitted email and payment sender phone/account must both match the payment transaction record.'
        );
      }
    }

    const subId = `sub-${cleanTxId}`;

    // Check if subscriber ID already exists for a DIFFERENT transaction (Rule 79)
    const existingById = await this.getById(subId);
    if (existingById && (existingById as any).paymentTransactionId && (existingById as any).paymentTransactionId !== cleanTxId) {
      throw new Error(`Subscriber ID '${subId}' is already linked to a different transaction.`);
    }

    // Idempotency: If subscriber already exists with this transaction reference, return it (Rule 76)
    const existing = await this.getByPaymentTransactionId(cleanTxId);
    if (existing) {
      return existing;
    }

    const rawTxAmount = Number(tx.amount);
    const authoritativeAmount = (typeof rawTxAmount === 'number' && Number.isFinite(rawTxAmount) && rawTxAmount >= 0) ? rawTxAmount : 0;
    const authoritativePlan = tx.plan || tx.packageSnapshot?.name || 'Pro Alerts';
    const authoritativeMethod = tx.paymentMethod || 'Manual';
    const authoritativeCurrency = tx.currency || 'PKR';
    const subscriberName = String(guestName || tx.userName || tx.senderName || 'Subscriber').trim();
    const subscriberEmail = String(guestEmail || tx.userEmail || '').trim();
    // Rule 70: Store the subscriber's actual contact phone in the subscriber "phone" field
    const subscriberPhone = String(guestPhone || tx.senderPhoneOrAccount || '').trim();

    const newSubscriber: StoredSubscriberRecord = {
      id: subId,
      name: subscriberName,
      email: subscriberEmail,
      phone: subscriberPhone,
      normalizedEmail: normalizeEmail(subscriberEmail),
      normalizedPhone: normalizePhone(subscriberPhone),
      plan: authoritativePlan,
      paymentMethod: authoritativeMethod,
      amountPaid: authoritativeAmount,
      currency: authoritativeCurrency as any,
      status: 'Pending',
      subscribedAt: tx.dateTime || tx.createdAt || new Date().toISOString(),
      whatsappEnabled: params.whatsappEnabled !== false,
      transactionRef: tx.transactionId || cleanTxId,
      paymentTransactionId: cleanTxId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const validation = validateSubscriberRecord(newSubscriber);
    if (!validation.valid) {
      throw new Error(`Subscriber validation error: ${validation.errors.join(', ')}`);
    }

    if (isTest()) {
      testSubscribers.set(newSubscriber.id, { ...newSubscriber });
      const readBackTest = await this.getById(newSubscriber.id);
      if (!readBackTest || (readBackTest as any).paymentTransactionId !== cleanTxId) {
        throw new Error(`Persistence verification failed: Stored subscriber does not match transaction '${cleanTxId}'.`);
      }
      return readBackTest;
    }

    try {
      const coll = await getSubscribersCollection();
      await withMongoTimeout(
        coll.updateOne(
          { id: newSubscriber.id },
          { $setOnInsert: newSubscriber },
          { upsert: true }
        ),
        10000,
        'insert pending subscriber'
      );
    } catch (err: any) {
      throw new Error(`MongoDB failed to create subscriber record: ${err?.message || err}`);
    }

    // Rules 77 & 78: Read back stored subscriber and verify paymentTransactionId matches
    const readBack = await this.getById(newSubscriber.id);
    if (!readBack || (readBack as any).paymentTransactionId !== cleanTxId) {
      throw new Error(`Persistence verification failed: Stored subscriber does not match transaction '${cleanTxId}'.`);
    }

    return readBack;
  }

  /**
   * Creates a subscriber administratively (Admin only).
   */
  static async createAdminSubscriber(data: Partial<Subscriber>): Promise<Subscriber> {
    if (!isTest()) {
      if (!isMongoConfigured()) {
        throw new Error('MongoDB is not configured. Persistent Subscribers require MongoDB.');
      }
    }

    const subId = String(data.id || `sub-${Date.now()}`).trim();
    const existing = await this.getById(subId);
    if (existing) {
      throw new Error(`Subscriber with ID '${subId}' already exists.`);
    }

    const rawAmount = Number(data.amountPaid);
    const validAmount = (typeof rawAmount === 'number' && Number.isFinite(rawAmount) && rawAmount >= 0) ? rawAmount : 0;

    const subscriber: StoredSubscriberRecord = {
      id: subId,
      name: String(data.name || '').trim(),
      email: String(data.email || '').trim(),
      phone: String(data.phone || '').trim(),
      normalizedEmail: normalizeEmail(data.email),
      normalizedPhone: normalizePhone(data.phone),
      plan: String(data.plan || 'Pro Alerts'),
      paymentMethod: String(data.paymentMethod || 'Manual'),
      amountPaid: validAmount,
      currency: (data.currency || 'PKR') as any,
      status: (data.status || 'Active') as any,
      subscribedAt: data.subscribedAt || new Date().toISOString(),
      whatsappEnabled: Boolean(data.whatsappEnabled),
      transactionRef: data.transactionRef ? String(data.transactionRef).trim() : undefined,
      paymentTransactionId: data.paymentTransactionId ? String(data.paymentTransactionId).trim() : undefined,
      notes: data.notes ? String(data.notes) : undefined,
      categories: Array.isArray(data.categories) ? data.categories : undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const validation = validateSubscriberRecord(subscriber);
    if (!validation.valid) {
      throw new Error(`Validation failed: ${validation.errors.join('; ')}`);
    }

    if (isTest()) {
      testSubscribers.set(subscriber.id, { ...subscriber });
      return this.sanitizeForClient(subscriber);
    }

    try {
      const coll = await getSubscribersCollection();
      await withMongoTimeout(
        coll.insertOne(subscriber),
        10000,
        'create admin subscriber'
      );
    } catch (err: any) {
      throw new Error(`MongoDB error creating subscriber: ${err?.message || err}`);
    }

    return this.sanitizeForClient(subscriber);
  }

  /**
   * Updates an existing subscriber (Admin only).
   * Uses an explicit allowed-field whitelist and keeps subscriber ID and paymentTransactionId strictly immutable.
   */
  static async updateSubscriber(id: string, updates: Partial<Subscriber>): Promise<Subscriber> {
    if (!id || typeof id !== 'string') {
      throw new Error('Subscriber ID is required for update.');
    }
    const cleanId = id.trim();

    if (!isTest()) {
      if (!isMongoConfigured()) {
        throw new Error('MongoDB is not configured. Persistent Subscribers require MongoDB.');
      }
    }

    let existing: StoredSubscriberRecord | null = null;
    if (isTest()) {
      existing = testSubscribers.get(cleanId) || null;
    } else {
      try {
        const coll = await getSubscribersCollection();
        const doc = await withMongoTimeout<any>(
          coll.findOne({ id: cleanId }),
          10000,
          'fetch subscriber for update'
        );
        if (doc) {
          const { _id, ...safe } = doc;
          existing = safe as StoredSubscriberRecord;
        }
      } catch (err: any) {
        throw new Error(`MongoDB error reading subscriber for update: ${err?.message || err}`);
      }
    }

    if (!existing) {
      throw new Error(`Subscriber '${cleanId}' was not found.`);
    }

    // Validate update fields
    const validation = validateSubscriberRecord(updates, true);
    if (!validation.valid) {
      throw new Error(`Validation failed: ${validation.errors.join('; ')}`);
    }

    // Explicit allowed-field whitelist
    const allowedUpdates: Partial<StoredSubscriberRecord> = {};
    if (updates.name !== undefined) allowedUpdates.name = String(updates.name).trim();
    if (updates.phone !== undefined) allowedUpdates.phone = String(updates.phone).trim();
    if (updates.email !== undefined) allowedUpdates.email = String(updates.email || '').trim();
    if (updates.plan !== undefined) allowedUpdates.plan = String(updates.plan);
    if (updates.paymentMethod !== undefined) allowedUpdates.paymentMethod = String(updates.paymentMethod);
    if (updates.amountPaid !== undefined) {
      const rawUpAmount = Number(updates.amountPaid);
      if (typeof rawUpAmount === 'number' && Number.isFinite(rawUpAmount) && rawUpAmount >= 0) {
        allowedUpdates.amountPaid = rawUpAmount;
      }
    }
    if (updates.currency !== undefined) allowedUpdates.currency = updates.currency;
    if (updates.status !== undefined) allowedUpdates.status = updates.status;
    if (updates.whatsappEnabled !== undefined) allowedUpdates.whatsappEnabled = Boolean(updates.whatsappEnabled);
    if (updates.emailEnabled !== undefined) allowedUpdates.emailEnabled = Boolean(updates.emailEnabled);
    if (updates.smsEnabled !== undefined) allowedUpdates.smsEnabled = Boolean(updates.smsEnabled);
    if (updates.categories !== undefined) allowedUpdates.categories = Array.isArray(updates.categories) ? updates.categories : undefined;
    if (updates.notes !== undefined) allowedUpdates.notes = updates.notes ? String(updates.notes) : undefined;
    if (updates.expiryDate !== undefined) allowedUpdates.expiryDate = updates.expiryDate;

    // Keep subscriber ID and paymentTransactionId strictly immutable
    const updatedRecord: StoredSubscriberRecord = {
      ...existing,
      ...allowedUpdates,
      id: existing.id,
      paymentTransactionId: existing.paymentTransactionId,
      normalizedEmail: updates.email !== undefined ? normalizeEmail(updates.email) : existing.normalizedEmail,
      normalizedPhone: updates.phone !== undefined ? normalizePhone(updates.phone) : existing.normalizedPhone,
      updatedAt: new Date().toISOString()
    };

    if (isTest()) {
      testSubscribers.set(cleanId, updatedRecord);
      const reconciled = await this.reconcileSubscriberStatus(updatedRecord);
      return this.sanitizeForClient(reconciled);
    }

    try {
      const coll = await getSubscribersCollection();
      await withMongoTimeout(
        coll.updateOne(
          { id: cleanId },
          { $set: updatedRecord }
        ),
        10000,
        'update subscriber'
      );
    } catch (err: any) {
      throw new Error(`MongoDB error updating subscriber: ${err?.message || err}`);
    }

    const reconciled = await this.reconcileSubscriberStatus(updatedRecord);
    return this.sanitizeForClient(reconciled);
  }

  /**
   * Deletes a single subscriber (Admin only).
   * CRITICAL: Does NOT delete or alter underlying payment transactions.
   */
  static async deleteSubscriber(id: string): Promise<boolean> {
    if (!id || typeof id !== 'string') {
      throw new Error('Subscriber ID is required for deletion.');
    }
    const cleanId = id.trim();

    if (!isTest()) {
      if (!isMongoConfigured()) {
        throw new Error('MongoDB is not configured. Persistent Subscribers require MongoDB.');
      }
    }

    if (isTest()) {
      const existed = testSubscribers.has(cleanId);
      testSubscribers.delete(cleanId);
      return existed;
    }

    try {
      const coll = await getSubscribersCollection();
      const res = await withMongoTimeout<any>(
        coll.deleteOne({ id: cleanId }),
        10000,
        'delete subscriber'
      );
      return (res.deletedCount || 0) > 0;
    } catch (err: any) {
      throw new Error(`MongoDB error deleting subscriber '${cleanId}': ${err?.message || err}`);
    }
  }

  /**
   * Bulk-deletes subscribers by ID (Admin only).
   * CRITICAL: Does NOT delete or alter underlying payment transactions.
   */
  static async bulkDeleteSubscribers(ids: string[]): Promise<number> {
    if (!Array.isArray(ids) || ids.length === 0) {
      return 0;
    }
    const cleanIds = ids.map((id) => String(id).trim()).filter(Boolean);
    if (cleanIds.length === 0) return 0;

    if (!isTest()) {
      if (!isMongoConfigured()) {
        throw new Error('MongoDB is not configured. Persistent Subscribers require MongoDB.');
      }
    }

    if (isTest()) {
      let count = 0;
      for (const id of cleanIds) {
        if (testSubscribers.delete(id)) {
          count++;
        }
      }
      return count;
    }

    try {
      const coll = await getSubscribersCollection();
      const res = await withMongoTimeout<any>(
        coll.deleteMany({ id: { $in: cleanIds } }),
        10000,
        'bulk delete subscribers'
      );
      return res.deletedCount || 0;
    } catch (err: any) {
      throw new Error(`MongoDB error during bulk subscriber deletion: ${err?.message || err}`);
    }
  }

  /**
   * Imports legacy LocalStorage records with validation, deduplication, idempotency, and database read-back verification.
   */
  static async importLegacySubscribers(records: any[]): Promise<{
    success: boolean;
    importedCount: number;
    verifiedCount: number;
    alreadyRepresentedCount: number;
    skippedCount: number;
    records: Subscriber[];
    errors?: string[];
  }> {
    if (!Array.isArray(records)) {
      throw new Error('Records must be an array of subscriber objects.');
    }

    if (!isTest()) {
      if (!isMongoConfigured()) {
        throw new Error('MongoDB is not configured. Legacy migration requires active MongoDB.');
      }
    }

    let importedCount = 0;
    let alreadyRepresentedCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];
    const validRecordsToInsert: StoredSubscriberRecord[] = [];

    // 1. Inspect and filter records
    for (let i = 0; i < records.length; i++) {
      const raw = records[i];

      // Exclude hardcoded demo record and synthetic records
      if (isSyntheticDemoSubscriber(raw)) {
        skippedCount++;
        continue;
      }

      // Validate legitimate record
      const validation = validateSubscriberRecord(raw);
      if (!validation.valid) {
        errors.push(`Record index ${i} ('${raw?.id || 'unidentified'}'): ${validation.errors.join('; ')}`);
        continue;
      }

      const cleanId = String(raw.id).trim();

      // Check if already in storage (idempotent migration - never overwrite existing legitimate record)
      const existing = await this.getById(cleanId);
      if (existing) {
        alreadyRepresentedCount++;
        continue;
      }

      const rawImpAmount = Number(raw.amountPaid);
      const validImpAmount = (typeof rawImpAmount === 'number' && Number.isFinite(rawImpAmount) && rawImpAmount >= 0) ? rawImpAmount : 0;

      const storedItem: StoredSubscriberRecord = {
        id: cleanId,
        name: String(raw.name).trim(),
        email: String(raw.email || '').trim(),
        phone: String(raw.phone).trim(),
        normalizedEmail: normalizeEmail(raw.email),
        normalizedPhone: normalizePhone(raw.phone),
        plan: String(raw.plan || 'Pro Alerts'),
        paymentMethod: String(raw.paymentMethod || 'Manual'),
        amountPaid: validImpAmount,
        currency: (raw.currency || 'PKR') as any,
        status: (raw.status || 'Active') as any,
        subscribedAt: raw.subscribedAt || new Date().toISOString(),
        expiryDate: raw.expiryDate || undefined,
        whatsappEnabled: Boolean(raw.whatsappEnabled),
        emailEnabled: raw.emailEnabled !== undefined ? Boolean(raw.emailEnabled) : undefined,
        smsEnabled: raw.smsEnabled !== undefined ? Boolean(raw.smsEnabled) : undefined,
        categories: Array.isArray(raw.categories) ? raw.categories : undefined,
        transactionRef: raw.transactionRef ? String(raw.transactionRef).trim() : undefined,
        paymentTransactionId: raw.paymentTransactionId ? String(raw.paymentTransactionId).trim() : undefined,
        notes: raw.notes ? String(raw.notes) : undefined,
        importedAt: new Date().toISOString(),
        createdAt: raw.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      validRecordsToInsert.push(storedItem);
    }

    if (errors.length > 0) {
      return {
        success: false,
        importedCount: 0,
        verifiedCount: alreadyRepresentedCount,
        alreadyRepresentedCount,
        skippedCount,
        records: [],
        errors
      };
    }

    // 2. Persist new records idempotently
    if (validRecordsToInsert.length > 0) {
      if (isTest()) {
        for (const item of validRecordsToInsert) {
          if (!testSubscribers.has(item.id)) {
            testSubscribers.set(item.id, { ...item });
            importedCount++;
          }
        }
      } else {
        try {
          const coll = await getSubscribersCollection();
          for (const item of validRecordsToInsert) {
            const existingDoc = await coll.findOne({ id: item.id });
            if (!existingDoc) {
              await withMongoTimeout(
                coll.updateOne(
                  { id: item.id },
                  { $setOnInsert: item },
                  { upsert: true }
                ),
                10000,
                'insert legacy subscriber'
              );
              importedCount++;
            }
          }
        } catch (err: any) {
          throw new Error(`MongoDB failed to persist migrated subscribers: ${err?.message || err}`);
        }
      }
    }

    // 3. Read back from database and verify every legitimate expected subscriber ID
    for (const item of validRecordsToInsert) {
      const verifiedRecord = await this.getById(item.id);
      if (!verifiedRecord) {
        return {
          success: false,
          importedCount: 0,
          verifiedCount: alreadyRepresentedCount,
          alreadyRepresentedCount,
          skippedCount,
          records: [],
          errors: [`Migration verification failed: Record '${item.id}' could not be verified via database read-back.`]
        };
      }
    }

    const verifiedCount = importedCount + alreadyRepresentedCount;
    const allCurrentSubscribers = await this.getAllSubscribers();

    return {
      success: true,
      importedCount,
      verifiedCount,
      alreadyRepresentedCount,
      skippedCount,
      records: allCurrentSubscribers
    };
  }
}
