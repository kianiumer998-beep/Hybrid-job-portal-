import assert from 'node:assert/strict';
import { persistCampaignCreative } from '../services/adCreativeStorage';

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
  const calls: Array<{ url: string; body: BodyInit | null | undefined }> = [];

  try {
    for (const name of envNames) delete process.env[name];

    // Legacy hosted URLs remain unchanged and do not require Cloudinary.
    const legacy = { imageUrl: 'https://cdn.example.com/legacy-banner.jpg' };
    assert.equal(await persistCampaignCreative(legacy), null);
    assert.equal(legacy.imageUrl, 'https://cdn.example.com/legacy-banner.jpg');

    // Signed uploads must use multipart/form-data (Cloudinary's upload API contract).
    process.env.CLOUDINARY_URL = 'cloudinary://test-key:test-secret@demo-cloud';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, body: init?.body });
      return {
        ok: true,
        json: async () => url.endsWith('/image/upload')
          ? {
              secure_url: 'https://res.cloudinary.com/demo-cloud/image/upload/campaign.jpg',
              public_id: new FormData() && (init?.body as FormData).get('public_id')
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
    assert.equal(typeof cleanup, 'function');

    // Cleanup deletes only the newly uploaded asset using the signed destroy API.
    await cleanup?.();
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url.endsWith('/image/destroy'), true);
    assert.equal(calls[1].body instanceof FormData, true);

    // Invalid inline content is rejected before any network call.
    const beforeInvalid = calls.length;
    const invalid = { imageUrl: 'data:text/html;base64,PGh0bWw+' };
    await assert.rejects(() => persistCampaignCreative(invalid), (error: any) => error.statusCode === 400);
    assert.equal(calls.length, beforeInvalid);

    // Missing Cloudinary configuration fails safely; base64 is not silently persisted.
    delete process.env.CLOUDINARY_URL;
    const noConfig = { imageUrl: 'data:image/png;base64,iVBORw0KGgo=' };
    await assert.rejects(() => persistCampaignCreative(noConfig), (error: any) => error.statusCode === 503);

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
