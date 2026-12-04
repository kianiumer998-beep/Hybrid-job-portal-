import assert from 'node:assert/strict';
import { persistCampaignCreative } from '../services/adCreativeStorage';

async function run() {
  const originalFetch = globalThis.fetch;
  const originalCloudinaryUrl = process.env.CLOUDINARY_URL;
  const originalCloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const originalApiKey = process.env.CLOUDINARY_API_KEY;
  const originalApiSecret = process.env.CLOUDINARY_API_SECRET;
  const originalPreset = process.env.VITE_CLOUDINARY_UPLOAD_PRESET;

  let uploadCalls = 0;
  try {
    // Existing hosted URLs remain backward-compatible and do not require Cloudinary.
    delete process.env.CLOUDINARY_URL;
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;
    delete process.env.VITE_CLOUDINARY_UPLOAD_PRESET;
    const legacy = { imageUrl: 'https://cdn.example.com/legacy-banner.jpg' };
    await persistCampaignCreative(legacy);
    assert.equal(legacy.imageUrl, 'https://cdn.example.com/legacy-banner.jpg');

    // Inline campaign images are uploaded and only the resulting HTTPS URL remains.
    process.env.CLOUDINARY_URL = 'cloudinary://test-key:test-secret@demo-cloud';
    globalThis.fetch = (async () => {
      uploadCalls += 1;
      return {
        ok: true,
        json: async () => ({ secure_url: 'https://res.cloudinary.com/demo-cloud/image/upload/campaign.jpg' })
      } as Response;
    }) as typeof fetch;

    const inline = {
      imageUrl: 'data:image/png;base64,iVBORw0KGgo=',
      imageBase64: 'data:image/png;base64,iVBORw0KGgo=',
      headline: 'Campaign'
    };
    await persistCampaignCreative(inline);
    assert.equal(inline.imageUrl, 'https://res.cloudinary.com/demo-cloud/image/upload/campaign.jpg');
    assert.equal('imageBase64' in inline, false);
    assert.equal(uploadCalls, 1);

    // Invalid inline content is rejected before any upload attempt.
    const invalid = { imageUrl: 'data:text/html;base64,PGh0bWw+' };
    await assert.rejects(() => persistCampaignCreative(invalid), (error: any) => error.statusCode === 400);

    // Missing Cloudinary configuration fails safely instead of persisting base64 in MongoDB.
    delete process.env.CLOUDINARY_URL;
    const noConfig = { imageUrl: 'data:image/png;base64,iVBORw0KGgo=' };
    await assert.rejects(() => persistCampaignCreative(noConfig), (error: any) => error.statusCode === 503);

    console.log('PASS: campaign creative storage tests');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCloudinaryUrl === undefined) delete process.env.CLOUDINARY_URL; else process.env.CLOUDINARY_URL = originalCloudinaryUrl;
    if (originalCloudName === undefined) delete process.env.CLOUDINARY_CLOUD_NAME; else process.env.CLOUDINARY_CLOUD_NAME = originalCloudName;
    if (originalApiKey === undefined) delete process.env.CLOUDINARY_API_KEY; else process.env.CLOUDINARY_API_KEY = originalApiKey;
    if (originalApiSecret === undefined) delete process.env.CLOUDINARY_API_SECRET; else process.env.CLOUDINARY_API_SECRET = originalApiSecret;
    if (originalPreset === undefined) delete process.env.VITE_CLOUDINARY_UPLOAD_PRESET; else process.env.VITE_CLOUDINARY_UPLOAD_PRESET = originalPreset;
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
