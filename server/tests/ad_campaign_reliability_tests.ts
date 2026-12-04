process.env.IS_TEST = 'true';

import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { DEFAULT_AD_PRICING_CONFIG, DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG } from '../../src/types/ad';
import { AdRepository } from '../db/repositories/AdRepository';
import { PricingRepository } from '../db/repositories/PricingRepository';
import { UserRepository } from '../db/repositories/UserRepository';
import { NotificationRepository } from '../db/repositories/NotificationRepository';
import { createToken } from '../auth/authManager';
import { adRouter } from '../routes/adRoutes';

interface CapturedFindCall {
  query: Record<string, any>;
  options: Record<string, any>;
  sortedBy?: Record<string, any>;
  allowDiskUseCalled: boolean;
}

class MockAdsCollection {
  docs: any[] = [];
  findCalls: CapturedFindCall[] = [];
  findOneCalls: Array<{ query: Record<string, any>; options: Record<string, any> }> = [];
  updateCalls: Array<{ filter: Record<string, any>; update: Record<string, any> }> = [];

  constructor(initialDocs: any[] = []) {
    this.docs = initialDocs.map((d) => ({ ...d }));
  }

  private projectDoc(doc: any, projection?: Record<string, 0 | 1>) {
    const cloned = { ...doc };
    if (!projection) return cloned;
    for (const [key, val] of Object.entries(projection)) {
      if (val === 0) {
        delete cloned[key];
      }
    }
    return cloned;
  }

  find(query: Record<string, any> = {}, options: Record<string, any> = {}) {
    const captured: CapturedFindCall = {
      query,
      options,
      allowDiskUseCalled: false
    };
    this.findCalls.push(captured);

    const matchesQuery = (doc: any) => {
      if (query.$or && Array.isArray(query.$or)) {
        const anyBranch = query.$or.some((branch: any) =>
          Object.entries(branch).every(([k, v]) => doc[k] === v)
        );
        if (!anyBranch) return false;
      }
      for (const [k, v] of Object.entries(query)) {
        if (k === '$or') continue;
        if (doc[k] !== v) return false;
      }
      return true;
    };

    let resultDocs = this.docs
      .filter(matchesQuery)
      .map((doc) => this.projectDoc(doc, options?.projection));

    const cursor: any = {
      sort: (sortSpec: Record<string, any>) => {
        captured.sortedBy = sortSpec;
        const [field, dir] = Object.entries(sortSpec)[0] || ['createdAt', -1];
        resultDocs = [...resultDocs].sort((a, b) => {
          const av = String(a[field] || '');
          const bv = String(b[field] || '');
          return Number(dir) < 0 ? bv.localeCompare(av) : av.localeCompare(bv);
        });
        return cursor;
      },
      allowDiskUse: (enabled: boolean) => {
        captured.allowDiskUseCalled = Boolean(enabled);
        return cursor;
      },
      toArray: async () => resultDocs
    };
    return cursor;
  }

  async findOne(query: Record<string, any> = {}, options: Record<string, any> = {}) {
    this.findOneCalls.push({ query, options });
    const match = this.docs.find((d) =>
      Object.entries(query).every(([k, v]) => d[k] === v)
    );
    return match ? this.projectDoc(match, options?.projection) : null;
  }

  async findOneAndUpdate(filter: Record<string, any>, update: Record<string, any>) {
    this.updateCalls.push({ filter, update });
    const idx = this.docs.findIndex((d) =>
      Object.entries(filter).every(([k, v]) => d[k] === v)
    );
    if (idx === -1) return null;
    const next = { ...this.docs[idx], ...(update?.$set || {}) };
    this.docs[idx] = next;
    return { ...next };
  }
}

async function run() {
  const originalFetch = globalThis.fetch;
  const originalUserGetById = UserRepository.getByIdAsync;
  const originalNotifCreate = NotificationRepository.createAsync;
  const envNames = ['CLOUDINARY_URL', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
  const originalEnv = Object.fromEntries(envNames.map((n) => [n, process.env[n]]));
  let server: http.Server | null = null;

  try {
    const hugeBase64 = 'data:image/png;base64,' + 'A'.repeat(4096);
    const mockColl = new MockAdsCollection([
      {
        _id: 'mongo-obj-1',
        id: 'ad-legacy-1',
        title: 'Legacy Big Campaign',
        type: 'banner',
        placement: 'top-header',
        status: 'pending_approval',
        approvalStatus: 'Pending',
        submittedByUserId: 'legacy-other',
        ownerUserId: 'user-owner-1',
        imageUrl: 'https://cdn.example.com/ad-1.jpg',
        imageBase64: hugeBase64,
        imageData: hugeBase64,
        creativeImage: hugeBase64,
        image: hugeBase64,
        targetPages: ['all'],
        createdAt: '2026-12-01T10:00:00.000Z'
      },
      {
        _id: 'mongo-obj-2',
        id: 'ad-public-1',
        title: 'Public Active Banner',
        type: 'banner',
        placement: 'top-header',
        status: 'active',
        approvalStatus: 'Approved',
        submittedByUserId: 'advertiser-2',
        imageUrl: 'https://cdn.example.com/ad-public.jpg',
        imageBase64: hugeBase64,
        targetPages: ['jobs'],
        scheduledStartAt: '2026-01-01T00:00:00.000Z',
        scheduledEndAt: '2099-01-01T00:00:00.000Z',
        createdAt: '2026-12-02T10:00:00.000Z'
      }
    ]);

    AdRepository.setMockCollectionForTests(mockColl);
    PricingRepository.setMockCollection({
      findOne: async () => ({
        key: 'authoritative_pricing_config',
        settings: {
          adPricingConfig: JSON.parse(JSON.stringify(DEFAULT_AD_PRICING_CONFIG)),
          campaignCustomizationConfig: JSON.parse(JSON.stringify(DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG))
        }
      })
    });
    UserRepository.getByIdAsync = async (id: string) => ({
      id,
      name: `User ${id}`,
      email: `${id}@example.com`,
      role: id === 'admin-1' ? 'Admin' : id === 'finance-1' ? 'Finance Manager' : 'User'
    });
    NotificationRepository.createAsync = async () => ({ id: 'notif-mock' } as any);

    // 1. Standard vs lightweight AdRepository projections + allowDiskUse(true)
    const fullList = await AdRepository.getAllAsync();
    assert.equal(fullList.length, 2);
    assert.equal(fullList[0].id, 'ad-public-1', 'default sort orders newest campaign first');
    assert.equal(fullList[1].imageUrl, 'https://cdn.example.com/ad-1.jpg', 'standard read retains imageUrl');
    assert.equal('imageBase64' in fullList[1], false, 'standard read projects out imageBase64 duplicate blob');
    assert.equal('imageData' in fullList[1], false, 'standard read projects out imageData duplicate blob');
    assert.equal('creativeImage' in fullList[1], false, 'standard read projects out creativeImage duplicate blob');
    assert.equal('image' in fullList[1], false, 'standard read projects out image duplicate blob');
    assert.equal(mockColl.findCalls[0].allowDiskUseCalled, true, 'sorted campaign query enables allowDiskUse(true)');

    const lightList = await AdRepository.getAllAsync(undefined, { includeCreativeImage: false });
    assert.equal('imageUrl' in lightList[0], false, 'lightweight read excludes imageUrl');
    assert.equal(mockColl.findCalls[1].options.projection?.imageUrl, 0, 'lightweight query sends imageUrl: 0 projection to MongoDB');
    assert.equal(mockColl.findCalls[1].allowDiskUseCalled, true, 'lightweight query enables allowDiskUse(true)');

    // 2. Express routes verification
    const app = express();
    app.use(express.json({ limit: '10mb' }));
    const { authMiddleware } = await import('../auth/authManager');
    app.use(authMiddleware);
    app.use('/api/ads', adRouter);

    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${port}/api/ads`;

    const ownerToken = createToken({ userId: 'user-owner-1', id: 'user-owner-1', role: 'User', name: 'Owner', email: 'owner@example.com' });
    const financeToken = createToken({ userId: 'finance-1', id: 'finance-1', role: 'Finance Manager', name: 'Finance', email: 'fin@example.com' });
    const adminToken = createToken({ userId: 'admin-1', id: 'admin-1', role: 'Admin', name: 'Admin', email: 'admin@example.com' });

    // 2a. Expired/invalid token returns 401 (never silent empty public fallback)
    const badAuthRes = await fetch(baseUrl, {
      headers: { Authorization: 'Bearer invalid.jwt.token' }
    });
    assert.equal(badAuthRes.status, 401, 'invalid Bearer token must return 401 on GET /api/ads');

    // 2b. Owner sees private pending campaign matched via ownerUserId alias with canonical owner normalization
    const ownerRes = await fetch(baseUrl, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    assert.equal(ownerRes.status, 200);
    const ownerJson: any = await ownerRes.json();
    const ownedItem = ownerJson.advertisements.find((a: any) => a.id === 'ad-legacy-1');
    assert.ok(ownedItem, 'owner GET /api/ads returns pending campaign matched via ownerUserId alias');
    assert.equal(ownedItem.isOwnedByCurrentUser, true);
    assert.equal(ownedItem.submittedByUserId, 'user-owner-1');
    assert.equal('imageBase64' in ownedItem, false);

    // 2c. Finance Manager GET /api/ads uses lightweight projection (includeCreativeImage: false)
    const findCountBeforeFinance = mockColl.findCalls.length;
    const financeRes = await fetch(baseUrl, {
      headers: { Authorization: `Bearer ${financeToken}` }
    });
    assert.equal(financeRes.status, 200);
    const financeJson: any = await financeRes.json();
    assert.equal(mockColl.findCalls[findCountBeforeFinance].options.projection?.imageUrl, 0, 'Finance GET /api/ads requests imageUrl: 0 from MongoDB');
    assert.equal('imageUrl' in financeJson.advertisements[0], false);

    // 2d. PUT /api/ads/:id offloads new inline image to Cloudinary and strips duplicate inline fields
    process.env.CLOUDINARY_URL = 'cloudinary://test-key:test-secret@demo-cloud';
    const cloudinaryCalls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://api.cloudinary.com/')) {
        cloudinaryCalls.push(url);
        return {
          ok: true,
          json: async () => url.endsWith('/image/upload')
            ? {
                secure_url: 'https://res.cloudinary.com/demo-cloud/image/upload/edited-banner.png',
                public_id: (init?.body as FormData).get('public_id')
              }
            : { result: 'ok' }
        } as Response;
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const putRes = await originalFetch(`${baseUrl}/ad-legacy-1`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        title: 'Updated Campaign Title',
        imageUrl: 'data:image/png;base64,iVBORw0KGgo=',
        imageBase64: 'data:image/png;base64,iVBORw0KGgo='
      })
    });
    assert.equal(putRes.status, 200, 'Admin PUT /api/ads/:id succeeds after offloading inline base64 creative');
    const putJson: any = await putRes.json();
    assert.equal(putJson.advertisement.imageUrl, 'https://res.cloudinary.com/demo-cloud/image/upload/edited-banner.png');
    const lastUpdatePayload = mockColl.updateCalls[mockColl.updateCalls.length - 1].update.$set;
    assert.equal(lastUpdatePayload.imageUrl, 'https://res.cloudinary.com/demo-cloud/image/upload/edited-banner.png');
    assert.equal('imageBase64' in lastUpdatePayload, false, 'PUT never forwards duplicate imageBase64 field to Mongo update');
    assert.equal(cloudinaryCalls.filter((u) => u.endsWith('/image/upload')).length, 1);

    // 2e. PUT on missing ad cleans up newly uploaded Cloudinary asset on 404
    const putMissingRes = await originalFetch(`${baseUrl}/ad-does-not-exist`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        title: 'Missing',
        imageUrl: 'data:image/png;base64,iVBORw0KGgo='
      })
    });
    assert.equal(putMissingRes.status, 404);
    assert.equal(cloudinaryCalls.filter((u) => u.endsWith('/image/destroy')).length, 0, '404 exits before Cloudinary upload because existing ad is checked first');

    // Simulate existing ad vanishing before updateAsync commits -> cleanup runs
    const origFindOneAndUpdate = mockColl.findOneAndUpdate.bind(mockColl);
    mockColl.findOneAndUpdate = async () => null;
    const putVanishedRes = await originalFetch(`${baseUrl}/ad-legacy-1`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        imageUrl: 'data:image/png;base64,iVBORw0KGgo='
      })
    });
    mockColl.findOneAndUpdate = origFindOneAndUpdate;
    assert.equal(putVanishedRes.status, 404);
    // Allow res.once('finish') microtask cleanup to run
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(cloudinaryCalls.filter((u) => u.endsWith('/image/destroy')).length, 1, 'uploaded Cloudinary asset is destroyed when updateAsync returns null');

    // 2f. PATCH /api/ads/:id/review approve uses lightweight schedule read (includeCreativeImage: false)
    const findCountBeforeReview = mockColl.findCalls.length;
    const reviewRes = await originalFetch(`${baseUrl}/ad-legacy-1/review`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ action: 'approve' })
    });
    assert.equal(reviewRes.status, 200);
    assert.equal(mockColl.findCalls[findCountBeforeReview].options.projection?.imageUrl, 0, 'approve schedule check uses lightweight imageUrl: 0 projection');

    console.log('PASS: campaign reliability, projection, index/sort, and PUT creative offload tests');
  } finally {
    AdRepository.setMockCollectionForTests(null);
    PricingRepository.setMockCollection(null);
    UserRepository.getByIdAsync = originalUserGetById;
    NotificationRepository.createAsync = originalNotifCreate;
    globalThis.fetch = originalFetch;
    for (const name of envNames) {
      if (originalEnv[name] === undefined) delete process.env[name];
      else process.env[name] = originalEnv[name];
    }
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
