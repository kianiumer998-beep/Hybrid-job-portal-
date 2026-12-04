process.env.IS_TEST = 'true';
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = '';
process.env.MONGO_URI = '';

import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import {
  ensureCollectionIndexesIfMissing,
  withMongoTimeout
} from '../db/mongodb';
import { AdRepository } from '../db/repositories/AdRepository';
import {
  PaymentRepository,
  setMockTransactionsCollectionForTests
} from '../db/repositories/PaymentRepository';
import { SubscriberRepository } from '../db/repositories/SubscriberRepository';
import { PricingRepository } from '../db/repositories/PricingRepository';
import { ScraperRepository } from '../db/repositories/ScraperRepository';
import { UserRepository } from '../db/repositories/UserRepository';
import {
  authMiddleware,
  createScopedMediaToken,
  createToken
} from '../auth/authManager';
import { adRouter } from '../routes/adRoutes';

async function testEnsureCollectionIndexesIfMissing(): Promise<void> {
  // 1. Existing indexes should NOT issue createIndex DDL calls
  let createCalls = 0;
  const mockExistingColl = {
    collectionName: 'system_settings',
    listIndexes: () => ({
      toArray: async () => [{ name: '_id_', key: { _id: 1 } }, { name: 'key_1', key: { key: 1 } }]
    }),
    createIndex: async () => {
      createCalls += 1;
      return 'created';
    }
  };
  const existingRes = await ensureCollectionIndexesIfMissing(mockExistingColl as any, [
    { key: { key: 1 } }
  ]);
  assert.equal(existingRes.checked, 1);
  assert.equal(existingRes.created, 0);
  assert.equal(createCalls, 0, 'existing index pattern must skip createIndex DDL');

  // 2. Missing indexes or NamespaceNotFound (code 26) must create only missing indexes
  const createdSpecs: Array<{ key: Record<string, 1 | -1>; options: Record<string, any> }> = [];
  const mockMissingColl = {
    collectionName: 'scraper_settings',
    listIndexes: () => ({
      toArray: async () => {
        const err: any = new Error('ns does not exist');
        err.code = 26;
        throw err;
      }
    }),
    createIndex: async (key: Record<string, 1 | -1>, options: Record<string, any>) => {
      createdSpecs.push({ key, options });
      return 'id_1';
    }
  };
  const missingRes = await ensureCollectionIndexesIfMissing(mockMissingColl as any, [
    { key: { id: 1 } }
  ]);
  assert.equal(missingRes.created, 1);
  assert.deepEqual(createdSpecs, [{ key: { id: 1 }, options: {} }]);
}

async function testWithMongoTimeoutCursorCleanup(): Promise<void> {
  let cursorClosed = false;
  let customCleanupCalled = false;
  let lateRejectionHandled = false;

  const hangingPromise = new Promise<string>((_resolve, reject) => {
    setTimeout(() => {
      lateRejectionHandled = true;
      reject(new Error('late cursor failure after timeout'));
    }, 60);
  });

  await assert.rejects(
    withMongoTimeout(hangingPromise, 20, 'test cursor timeout', {
      cursor: {
        close: async () => {
          cursorClosed = true;
        }
      },
      onTimeout: () => {
        customCleanupCalled = true;
      },
      collection: 'ads',
      slowThresholdMs: 10
    }),
    (err: any) => err?.name === 'MongoNetworkTimeoutError' && /timed out after 20ms/.test(err.message)
  );

  // Give late rejection tick a moment to settle cleanly without triggering unhandledRejection
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(cursorClosed, true, 'cursor.close() must run on timeout');
  assert.equal(customCleanupCalled, true, 'onTimeout() must run on timeout');
  assert.equal(lateRejectionHandled, true, 'late promise rejection must be swallowed safely');
}

async function testAdBase64StrippingAndLazyCreativeEndpoint(): Promise<void> {
  const pngBytes = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex'
  );
  const inlinePng = `data:image/png;base64,${pngBytes.toString('base64')}`;
  const bigInlinePng = `${inlinePng}${'A'.repeat(2400)}`;
  const hugeSvg = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');

  const docs: any[] = [
    {
      _id: 'm-1',
      id: 'ad-inline-public',
      title: 'Public Inline Banner',
      type: 'banner',
      placement: 'top-header',
      status: 'active',
      approvalStatus: 'Approved',
      submittedByUserId: 'owner-1',
      imageUrl: bigInlinePng,
      scheduledStartAt: '2026-01-01T00:00:00.000Z',
      scheduledEndAt: '2099-01-01T00:00:00.000Z',
      targetPages: ['all'],
      createdAt: '2026-12-03T10:00:00.000Z'
    },
    {
      _id: 'm-2',
      id: 'ad-inline-pending',
      title: 'Private Pending Banner',
      type: 'banner',
      placement: 'top-header',
      status: 'pending_approval',
      approvalStatus: 'Pending',
      submittedByUserId: 'owner-1',
      imageUrl: inlinePng,
      targetPages: ['all'],
      createdAt: '2026-12-02T10:00:00.000Z'
    },
    {
      _id: 'm-3',
      id: 'ad-hosted-https',
      title: 'Hosted Banner',
      type: 'banner',
      placement: 'top-header',
      status: 'active',
      approvalStatus: 'Approved',
      submittedByUserId: 'owner-2',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/banner.png',
      scheduledStartAt: '2026-01-01T00:00:00.000Z',
      scheduledEndAt: '2099-01-01T00:00:00.000Z',
      targetPages: ['all'],
      createdAt: '2026-12-01T10:00:00.000Z'
    },
    {
      _id: 'm-4',
      id: 'ad-svg-blocked',
      title: 'SVG Creative',
      type: 'banner',
      placement: 'top-header',
      status: 'active',
      approvalStatus: 'Approved',
      submittedByUserId: 'owner-3',
      imageUrl: hugeSvg,
      scheduledStartAt: '2026-01-01T00:00:00.000Z',
      scheduledEndAt: '2099-01-01T00:00:00.000Z',
      targetPages: ['all'],
      createdAt: '2026-11-30T10:00:00.000Z'
    }
  ];

  const aggregateCalls: Array<{ pipeline: any[]; options: Record<string, any> }> = [];
  const updateCalls: Array<{ filter: any; update: any }> = [];

  const mockAdsColl = {
    aggregate: (pipeline: any[], options: Record<string, any> = {}) => {
      aggregateCalls.push({ pipeline, options });
      const matchStage = pipeline.find((s) => s.$match)?.$match || {};
      const unsetStage = pipeline.find((s) => s.$unset)?.$unset || [];
      const setStage = pipeline.find((s) => s.$set)?.$set || null;
      const filtered = docs.filter((d) => {
        if (matchStage.id && d.id !== matchStage.id) return false;
        if (matchStage.status && typeof matchStage.status === 'string' && d.status !== matchStage.status) return false;
        if (matchStage.approvalStatus && d.approvalStatus !== matchStage.approvalStatus) return false;
        if (matchStage.placement && d.placement !== matchStage.placement) return false;
        if (matchStage.$or && Array.isArray(matchStage.$or)) {
          const ok = matchStage.$or.some((branch: any) =>
            Object.entries(branch).every(([k, v]) => d[k] === v)
          );
          if (!ok) return false;
        }
        return true;
      });
      const projected = filtered.map((orig) => {
        const d: any = { ...orig };
        if (setStage) {
          const rawUrl = typeof d.imageUrl === 'string' ? d.imageUrl : '';
          const isInline = rawUrl.length > 2048 || /^\s*data:/i.test(rawUrl);
          d.hasInlineCreative = isInline;
          if (isInline || !rawUrl) {
            delete d.imageUrl;
          }
        }
        for (const f of unsetStage) {
          delete d[f];
        }
        return d;
      });
      return {
        close: async () => {},
        toArray: async () => projected
      };
    },
    findOne: async (query: Record<string, any>, _options: Record<string, any> = {}) => {
      return docs.find((d) => d.id === query.id) || null;
    },
    findOneAndUpdate: async (filter: Record<string, any>, update: Record<string, any>) => {
      updateCalls.push({ filter, update });
      const idx = docs.findIndex((d) => d.id === filter.id);
      if (idx === -1) return null;
      docs[idx] = { ...docs[idx], ...(update.$set || {}) };
      return { ...docs[idx] };
    }
  };

  const originalUserGetById = UserRepository.getByIdAsync;
  let server: http.Server | null = null;

  try {
    AdRepository.setMockCollectionForTests(mockAdsColl);
    UserRepository.getByIdAsync = async (id: string) => ({
      id,
      name: `User ${id}`,
      email: `${id}@example.com`,
      role: id === 'admin-1' ? 'Admin' : 'User'
    });

    const app = express();
    app.use(express.json());
    app.use(authMiddleware);
    app.use('/api/ads', adRouter);
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${port}/api/ads`;

    // 1. Verify aggregate pipeline runs with allowDiskUse + maxTimeMS and strips Base64 before Node
    const publicRes = await fetch(baseUrl);
    assert.equal(publicRes.status, 200);
    const publicJson: any = await publicRes.json();
    assert.ok(aggregateCalls.length >= 1, 'real Mongo aggregate path executes buildAdListPipeline');
    assert.equal(aggregateCalls[0].options.allowDiskUse, true);
    assert.equal(typeof aggregateCalls[0].options.maxTimeMS, 'number');

    const publicInline = publicJson.advertisements.find((a: any) => a.id === 'ad-inline-public');
    const publicHosted = publicJson.advertisements.find((a: any) => a.id === 'ad-hosted-https');
    assert.equal(publicInline.imageUrl, '/api/ads/ad-inline-public/creative');
    assert.equal(publicHosted.imageUrl, 'https://res.cloudinary.com/demo/image/upload/v1/banner.png');
    assert.equal('hasInlineCreative' in publicInline, false, 'internal marker must not leak to API clients');

    // 2. Pending inline creative denies anonymous access (403)
    const unauthPendingRes = await fetch(`${baseUrl}/ad-inline-pending/creative`);
    assert.equal(unauthPendingRes.status, 403);

    // 3. Pending inline creative allows owner / admin / scoped ct token
    const ownerToken = createToken({ userId: 'owner-1', id: 'owner-1', role: 'User', name: 'Owner', email: 'owner@example.com' });
    const adminToken = createToken({ userId: 'admin-1', id: 'admin-1', role: 'Admin', name: 'Admin', email: 'admin@example.com' });
    const ownerListRes = await fetch(baseUrl, { headers: { Authorization: `Bearer ${ownerToken}` } });
    const ownerListJson: any = await ownerListRes.json();
    const ownerPending = ownerListJson.advertisements.find((a: any) => a.id === 'ad-inline-pending');
    assert.ok(ownerPending.imageUrl.startsWith('/api/ads/ad-inline-pending/creative?ct='), 'private/admin ads carry scoped HMAC token');

    const scopedCreativeRes = await fetch(`http://127.0.0.1:${port}${ownerPending.imageUrl}`);
    assert.equal(scopedCreativeRes.status, 200);
    assert.equal(scopedCreativeRes.headers.get('content-type'), 'image/png');
    assert.equal(scopedCreativeRes.headers.get('x-content-options') || scopedCreativeRes.headers.get('x-content-type-options'), 'nosniff');

    const adminCreativeRes = await fetch(`${baseUrl}/ad-inline-pending/creative`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(adminCreativeRes.status, 200);

    // 4. SVG inline data URL is rejected (415)
    const svgRes = await fetch(`${baseUrl}/ad-svg-blocked/creative`);
    assert.equal(svgRes.status, 415);

    // 5. PUT /api/ads/:id ignores synthetic /api/ads/:id/creative?ct=... so title edit doesn't clobber legacy creative
    const validCt = createScopedMediaToken('ad-inline-pending');
    const putRes = await fetch(`${baseUrl}/ad-inline-pending`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        title: 'Updated Private Title',
        imageUrl: `/api/ads/ad-inline-pending/creative?ct=${encodeURIComponent(validCt)}`
      })
    });
    assert.equal(putRes.status, 200);
    assert.equal(updateCalls.length, 1);
    assert.equal('imageUrl' in updateCalls[0].update.$set, false, 'synthetic creative path must be stripped before Mongo $set');
    assert.equal(updateCalls[0].update.$set.title, 'Updated Private Title');
  } finally {
    AdRepository.setMockCollectionForTests(null);
    UserRepository.getByIdAsync = originalUserGetById;
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
  }
}

async function testSubscriberBatchReconciliationAndNoOpWriteSkip(): Promise<void> {
  let subscriberFindCalls = 0;
  let subscriberUpdateCalls = 0;
  let txFindCalls = 0;
  let txFindOneCalls = 0;

  const mockSubscribers = [
    {
      _id: 's-1',
      id: 'sub-tx-matched',
      name: 'Matched User',
      email: 'matched@example.com',
      phone: '03001112233',
      plan: 'Pro Alerts',
      paymentMethod: 'Manual',
      amountPaid: 1200,
      currency: 'PKR',
      status: 'Active',
      whatsappEnabled: true,
      paymentTransactionId: 'tx-matched',
      proofScreenshotUrl: 'data:image/png;base64,LARGEPROOF'
    },
    {
      _id: 's-2',
      id: 'sub-tx-refunded',
      name: 'Refunded User',
      email: 'refunded@example.com',
      phone: '03009998877',
      plan: 'VIP Alerts',
      paymentMethod: 'Manual',
      amountPaid: 3000,
      currency: 'PKR',
      status: 'Active',
      whatsappEnabled: false,
      paymentTransactionId: 'tx-refunded'
    }
  ];

  const mockTransactions = [
    {
      _id: 't-1',
      id: 'tx-matched',
      type: 'Subscription',
      status: 'Success',
      amount: 1200,
      currency: 'PKR',
      plan: 'Pro Alerts'
    },
    {
      _id: 't-2',
      id: 'tx-refunded',
      type: 'Subscription',
      status: 'Refunded',
      refunded: true,
      amount: 3000,
      currency: 'PKR',
      plan: 'VIP Alerts'
    }
  ];

  const mockSubColl = {
    find: (_query: any, options: any) => {
      subscriberFindCalls += 1;
      assert.equal(options?.maxTimeMS, 8000);
      assert.equal(options?.projection?.proofScreenshotUrl, 0);
      return {
        close: async () => {},
        toArray: async () => mockSubscribers.map(({ _id, proofScreenshotUrl, ...rest }) => rest)
      };
    },
    updateOne: async (filter: any, update: any, options: any) => {
      subscriberUpdateCalls += 1;
      assert.equal(options?.maxTimeMS, 5000);
      const target = mockSubscribers.find((s) => s.id === filter.id);
      if (target && target.status === filter.status) {
        Object.assign(target, update.$set);
        return { matchedCount: 1, modifiedCount: 1 };
      }
      return { matchedCount: 0, modifiedCount: 0 };
    }
  };

  const mockTxColl = {
    find: (query: any, options: any) => {
      txFindCalls += 1;
      assert.equal(options?.maxTimeMS, 8000);
      const ids: string[] = query?.id?.$in || [];
      return {
        close: async () => {},
        toArray: async () => mockTransactions.filter((t) => ids.includes(t.id))
      };
    },
    findOne: async () => {
      txFindOneCalls += 1;
      return null;
    }
  };

  try {
    SubscriberRepository.setMockCollectionForTests(mockSubColl);
    setMockTransactionsCollectionForTests(mockTxColl);

    const list = await SubscriberRepository.getAllSubscribers();
    assert.equal(list.length, 2);
    assert.equal(subscriberFindCalls, 1);
    assert.equal(txFindCalls, 1, 'transactions must be batch-loaded in a single query');
    assert.equal(txFindOneCalls, 0, 'N+1 per-subscriber findOne queries must not execute');
    assert.equal(subscriberUpdateCalls, 1, 'matched subscriber skips redundant updateOne; only changed refunded subscriber persists Expired');

    const matched = list.find((s) => s.id === 'sub-tx-matched');
    const refunded = list.find((s) => s.id === 'sub-tx-refunded');
    assert.equal(matched?.status, 'Active');
    assert.equal(refunded?.status, 'Expired');
    assert.equal('proofScreenshotUrl' in (matched as any), false);
  } finally {
    SubscriberRepository.setMockCollectionForTests(null);
    setMockTransactionsCollectionForTests(null);
  }
}

async function testPricingCoalescingAndScraperMaxTimeMS(): Promise<void> {
  let pricingFindOneCalls = 0;
  let capturedPricingMaxTimeMS: number | undefined;

  try {
    PricingRepository.setMockCollection({
      findOne: async (_query: any, options: any) => {
        pricingFindOneCalls += 1;
        capturedPricingMaxTimeMS = options?.maxTimeMS;
        await new Promise((r) => setTimeout(r, 30));
        return {
          key: 'authoritative_pricing_config',
          settings: { currency: 'PKR' }
        };
      }
    });

    const results = await Promise.all([
      PricingRepository.get(),
      PricingRepository.get(),
      PricingRepository.get(),
      PricingRepository.get(),
      PricingRepository.get()
    ]);
    assert.equal(results.length, 5);
    assert.equal(pricingFindOneCalls, 1, 'concurrent PricingRepository.get calls must coalesce into one Mongo findOne');
    assert.equal(capturedPricingMaxTimeMS, 8000, 'PricingRepository.get must enforce maxTimeMS');

    let capturedScraperMaxTimeMS: number | undefined;
    const settings = await ScraperRepository.getSchedulerSettings({
      isMongoConfiguredFn: () => true,
      getDbFn: async () => ({
        collection: (name: string) => {
          assert.equal(name, 'scraper_settings');
          return {
            findOne: async (_query: any, options: any) => {
              capturedScraperMaxTimeMS = options?.maxTimeMS;
              return { id: 'global_scheduler_settings', enabled: true, interval: '24h', scope: 'all' };
            }
          };
        }
      })
    });
    assert.equal(settings.isPersistedToMongo, true);
    assert.equal(capturedScraperMaxTimeMS, 8000, 'ScraperRepository.getSchedulerSettings must pass maxTimeMS');
  } finally {
    PricingRepository.setMockCollection(null);
  }
}

async function run() {
  await testEnsureCollectionIndexesIfMissing();
  await testWithMongoTimeoutCursorCleanup();
  await testAdBase64StrippingAndLazyCreativeEndpoint();
  await testSubscriberBatchReconciliationAndNoOpWriteSkip();
  await testPricingCoalescingAndScraperMaxTimeMS();
  console.log('PASS: mongo timeout root cause tests passed');
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
