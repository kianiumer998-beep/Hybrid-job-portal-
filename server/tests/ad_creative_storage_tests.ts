import assert from 'node:assert/strict';
import { deleteManagedCampaignCreative, persistCampaignCreative } from '../services/adCreativeStorage';

async function run() {
  const originalFetch = globalThis.fetch;
  const envNames = [
    'CLOUDINARY_URL',
    'CLOUDINARY_CLOUD_NAME',
    'CLOUDINARY_API_KEY',
    'CLOUDINARY_API_SECRET',
    'VITE_CLOUDINARY_UPLOAD_PRESET'
  ];
  const originalEnv = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
  const calls: Array<{ url: string; body: BodyInit | null | undefined; headers?: HeadersInit }> = [];

  try {
    for (const name of envNames) delete process.env[name];

    // Legacy hosted URLs remain unchanged and do not require Cloudinary.
    const legacy = { imageUrl: 'https://cdn.example.com/legacy-banner.jpg' };
    assert.equal(await persistCampaignCreative(legacy), null);
    assert.equal(legacy.imageUrl, 'https://cdn.example.com/legacy-banner.jpg');

    // Signed uploads must use multipart/form-data (Cloudinary's upload API contract).
    process.env.CLOUDINARY_URL = 'cloudinary://test-key:test%2Fsecret@demo-cloud';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, body: init?.body, headers: init?.headers });
      if (url.includes('/v1_1/invalid-cloud/')) {
        return { ok: false, status: 401, json: async () => ({ error: { message: 'Invalid API credentials' } }) } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => url.endsWith('/image/upload')
          ? {
              secure_url: 'https://res.cloudinary.com/demo-cloud/image/upload/campaign.jpg',
              public_id: (init?.body as FormData).get('public_id')
            }
          : { result: 'ok' }
      } as Response;
    }) as typeof fetch;

    const inline = {
      imageUrl: 'data:image/png;base64,iVBORw0KGgo=',
      imageBase64: 'data:image/png;base64,iVBORw0KGgo=',
      headline: 'Campaign'
    };
    const cleanup = await persistCampaignCreative(inline);
    assert.equal(inline.imageUrl, 'https://res.cloudinary.com/demo-cloud/image/upload/campaign.jpg');
    assert.equal('imageBase64' in inline, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url.endsWith('/image/upload'), true);
    assert.equal(calls[0].body instanceof FormData, true);
    const uploadForm = calls[0].body as FormData;
    assert.equal(uploadForm.get('public_id') !== null, true);
    assert.equal(uploadForm.get('timestamp'), null, 'Basic Auth upload does not require a manually signed timestamp');
    const uploadHeaders = new Headers(calls[0].headers);
    assert.equal(uploadHeaders.get('authorization'), `Basic ${Buffer.from('test-key:test/secret').toString('base64')}`);
    assert.equal(typeof cleanup, 'function');

    // Cleanup deletes only the newly uploaded asset using the signed destroy API.
    await cleanup?.();
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url.endsWith('/image/destroy'), true);
    assert.equal(calls[1].body instanceof FormData, true);

    // Match the previously working reference: CLOUDINARY_URL is the complete
    // credential tuple and takes precedence over any individual variables.
    process.env.CLOUDINARY_CLOUD_NAME = 'other-cloud';
    process.env.CLOUDINARY_API_KEY = 'other-key';
    process.env.CLOUDINARY_API_SECRET = 'other-secret';
    const urlPriorityCreative = { imageUrl: 'data:image/png;base64,iVBORw0KGgo=' };
    const urlPriorityCleanup = await persistCampaignCreative(urlPriorityCreative);
    assert.equal(calls[2].url.includes('/v1_1/demo-cloud/image/upload'), true);
    const urlPriorityHeaders = new Headers(calls[2].headers);
    assert.equal(urlPriorityHeaders.get('authorization'), `Basic ${Buffer.from('test-key:test/secret').toString('base64')}`);
    await urlPriorityCleanup?.();

    // A stale CLOUDINARY_URL can fall back to the complete individual tuple
    // after an explicit authentication rejection, without retrying ambiguous errors.
    process.env.CLOUDINARY_URL = 'cloudinary://bad-key:bad-secret@invalid-cloud';
    process.env.CLOUDINARY_CLOUD_NAME = 'demo-cloud';
    process.env.CLOUDINARY_API_KEY = 'test-key';
    process.env.CLOUDINARY_API_SECRET = 'test/secret';
    const fallbackStart = calls.length;
    const fallbackCreative = { imageUrl: 'data:image/png;base64,iVBORw0KGgo=' };
    const fallbackCleanup = await persistCampaignCreative(fallbackCreative);
    assert.equal(calls.length, fallbackStart + 2);
    assert.equal(calls[fallbackStart].url.includes('/v1_1/invalid-cloud/image/upload'), true);
    assert.equal(calls[fallbackStart + 1].url.includes('/v1_1/demo-cloud/image/upload'), true);
    const fallbackHeaders = new Headers(calls[fallbackStart + 1].headers);
    assert.equal(fallbackHeaders.get('authorization'), `Basic ${Buffer.from('test-key:test/secret').toString('base64')}`);
    await fallbackCleanup?.();
    assert.equal(calls[calls.length - 1].url.includes('/v1_1/demo-cloud/image/destroy'), true);
    const cleanupHeaders = new Headers(calls[calls.length - 1].headers);
    assert.equal(cleanupHeaders.get('authorization'), `Basic ${Buffer.from('test-key:test/secret').toString('base64')}`);

    // Invalid inline content is rejected before any network call.
    const beforeInvalid = calls.length;
    const invalid = { imageUrl: 'data:text/html;base64,PGh0bWw+' };
    await assert.rejects(() => persistCampaignCreative(invalid), (error: any) => error.statusCode === 400);
    assert.equal(calls.length, beforeInvalid);

    // Missing Cloudinary configuration fails safely; base64 is not silently persisted.
    delete process.env.CLOUDINARY_URL;
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;
    const noConfig = { imageUrl: 'data:image/png;base64,iVBORw0KGgo=' };
    await assert.rejects(() => persistCampaignCreative(noConfig), (error: any) => error.statusCode === 503);

    // An unsigned preset alone cannot authorize cleanup, so campaign image upload is rejected.
    process.env.CLOUDINARY_CLOUD_NAME = 'demo-cloud';
    process.env.VITE_CLOUDINARY_UPLOAD_PRESET = 'unsigned-preset';
    const unsignedOnly = { imageUrl: 'data:image/png;base64,iVBORw0KGgo=' };
    const beforeUnsigned = calls.length;
    await assert.rejects(() => persistCampaignCreative(unsignedOnly), (error: any) => error.statusCode === 503);
    assert.equal(calls.length, beforeUnsigned);

    // Managed campaign assets can be deleted after a confirmed replacement/removal.
    process.env.CLOUDINARY_URL = 'cloudinary://test-key:test-secret@demo-cloud';
    const cleanupCalls: Array<{ url: string; body: FormData | null }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      cleanupCalls.push({ url: String(input), body: init?.body as FormData });
      return { ok: true, status: 200, json: async () => ({ result: 'ok' }) } as Response;
    }) as typeof fetch;
    const removedManagedAsset = await deleteManagedCampaignCreative(
      'https://res.cloudinary.com/demo-cloud/image/upload/v123456/hybrid_job_portal/campaigns/abc-123.webp'
    );
    assert.equal(removedManagedAsset, true);
    assert.equal(cleanupCalls.length, 1);
    assert.equal(cleanupCalls[0].url.endsWith('/image/destroy'), true);
    assert.equal(cleanupCalls[0].body.get('public_id'), 'hybrid_job_portal/campaigns/abc-123');
    assert.equal(cleanupCalls[0].body.get('invalidate'), 'true');

    const beforeIgnoredUrls = cleanupCalls.length;
    assert.equal(await deleteManagedCampaignCreative('https://cdn.example.com/legacy.jpg'), false);
    assert.equal(await deleteManagedCampaignCreative(
      'https://res.cloudinary.com/demo-cloud/image/upload/v123456/other_folder/keep.webp'
    ), false);
    assert.equal(cleanupCalls.length, beforeIgnoredUrls, 'external and non-campaign Cloudinary assets are never deleted');

    console.log('PASS: campaign creative storage tests');
  } finally {
    globalThis.fetch = originalFetch;
    for (const name of envNames) {
      const value = originalEnv[name];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
