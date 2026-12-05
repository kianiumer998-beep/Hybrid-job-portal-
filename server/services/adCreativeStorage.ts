import { createHash, randomUUID } from 'node:crypto';
import { validateAttachmentMagicBytes } from './attachmentStorage';
import { getCloudinaryConfig } from './cvStorage';

const MAX_CAMPAIGN_IMAGE_BYTES = 5 * 1024 * 1024;
const CAMPAIGN_IMAGE_FIELDS = ['imageUrl', 'image', 'imageData', 'imageBase64', 'creativeImage'] as const;

function signedCloudinaryParams(publicId: string, timestamp: number, apiSecret: string): string {
  return createHash('sha1').update(`public_id=${publicId}&timestamp=${timestamp}${apiSecret}`).digest('hex');
}

/**
 * Upload inline campaign artwork before Mongo persistence. The returned cleanup
 * callback is used only after a confirmed failed campaign save. Callers must not
 * clean up when Mongo reports an uncertain write outcome.
 */
export async function persistCampaignCreative(
  adData: Record<string, any>
): Promise<(() => Promise<void>) | null> {
  const inlineValues = CAMPAIGN_IMAGE_FIELDS
    .map((field) => ({ field, value: adData[field] }))
    .filter((item) => typeof item.value === 'string' && item.value.trim().startsWith('data:'));

  if (!inlineValues.length) return null;

  const selected = inlineValues.find((item) =>
    /^data:image\/(png|jpe?g|webp);base64,/i.test(item.value.trim())
  );
  if (!selected) {
    const error: any = new Error('Campaign image must be a PNG, JPEG, or WebP file.');
    error.statusCode = 400;
    throw error;
  }

  const match = selected.value.trim().match(
    /^data:(image\/(?:png|jpeg|jpg|webp));base64,([a-z0-9+/=\r\n]+)$/i
  );
  if (!match) {
    const error: any = new Error('Campaign image data is invalid. Please upload the image again.');
    error.statusCode = 400;
    throw error;
  }

  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const imageBuffer = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
  if (!imageBuffer.length || imageBuffer.length > MAX_CAMPAIGN_IMAGE_BYTES) {
    const error: any = new Error('Campaign image must be smaller than 5 MB.');
    error.statusCode = 400;
    throw error;
  }

  const extension = mimeType === 'image/jpeg' ? '.jpg' : mimeType === 'image/png' ? '.png' : '.webp';
  if (!validateAttachmentMagicBytes(imageBuffer, extension)) {
    const error: any = new Error('Campaign image content does not match its declared file type.');
    error.statusCode = 400;
    throw error;
  }

  const config = getCloudinaryConfig();
  if (!config?.cloudName) {
    const error: any = new Error('Campaign image storage is temporarily unavailable. Please try again later.');
    error.statusCode = 503;
    throw error;
  }

  const publicId = `hybrid_job_portal/campaigns/${randomUUID()}`;
  const timestamp = Math.floor(Date.now() / 1000);
  const form = new FormData();
  form.append('file', new Blob([imageBuffer], { type: mimeType }), `campaign${extension}`);
  form.append('public_id', publicId);
  form.append('timestamp', String(timestamp));

  // Campaign creatives require signed uploads so failed, confirmed campaign saves
  // can remove their exact Cloudinary asset. Unsigned presets cannot authorize destroy.
  if (!config.apiKey || !config.apiSecret) {
    const error: any = new Error('Campaign image storage requires signed Cloudinary credentials.');
    error.statusCode = 503;
    throw error;
  }
  form.append('api_key', config.apiKey);
  form.append('signature', signedCloudinaryParams(publicId, timestamp, config.apiSecret));

  let secureUrl = '';
  try {
    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`,
      { method: 'POST', body: form, signal: AbortSignal.timeout(20000) }
    );
    const result: any = await response.json().catch(() => null);
    if (!response.ok || typeof result?.secure_url !== 'string' ||
        !result.secure_url.startsWith('https://') || result.public_id !== publicId) {
      // Keep the advertiser-facing message generic, but retain the provider's
      // non-secret rejection reason in server logs so Render failures are actionable.
      const providerMessage = String(result?.error?.message || '').replace(/[\\r\\n]+/g, ' ').slice(0, 240);
      console.error('[CampaignCreativeStorage] Cloudinary rejected campaign image upload:', {
        httpStatus: response.status,
        cloudName: config.cloudName,
        providerCode: result?.error?.http_code || result?.error?.code || undefined,
        providerMessage: providerMessage || 'No provider error message returned',
        responseHadSecureUrl: typeof result?.secure_url === 'string',
        returnedPublicIdMatched: result?.public_id === publicId
      });
      const error: any = new Error('Campaign image could not be stored securely. Please try again.');
      error.statusCode = 503;
      throw error;
    }
    secureUrl = result.secure_url;
  } catch (uploadError: any) {
    if (uploadError?.statusCode) throw uploadError;
    console.error('[CampaignCreativeStorage] Cloudinary campaign image upload request failed:', {
      cloudName: config.cloudName,
      errorName: String(uploadError?.name || 'Error').slice(0, 80),
      errorCode: String(uploadError?.code || '').slice(0, 80) || undefined,
      errorMessage: String(uploadError?.message || 'Unknown upload error').replace(/[\\r\\n]+/g, ' ').slice(0, 200)
    });
    const error: any = new Error('Campaign image upload failed. Please try again.');
    error.statusCode = 503;
    throw error;
  }

  adData.imageUrl = secureUrl;
  for (const field of CAMPAIGN_IMAGE_FIELDS) {
    if (field !== 'imageUrl') delete adData[field];
  }

  // Unsigned upload presets cannot securely destroy assets. In that configuration,
  // leave cleanup unavailable rather than exposing credentials or using an unsafe call.
  return async () => {
    const deleteTimestamp = Math.floor(Date.now() / 1000);
    const deleteForm = new FormData();
    deleteForm.append('public_id', publicId);
    deleteForm.append('timestamp', String(deleteTimestamp));
    deleteForm.append('api_key', config.apiKey!);
    deleteForm.append('signature', signedCloudinaryParams(publicId, deleteTimestamp, config.apiSecret!));
    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${config.cloudName}/image/destroy`,
      { method: 'POST', body: deleteForm, signal: AbortSignal.timeout(15000) }
    );
    const result: any = await response.json().catch(() => null);
    if (!response.ok || !['ok', 'not found'].includes(String(result?.result || '').toLowerCase())) {
      throw new Error('Cloudinary campaign creative cleanup was not confirmed.');
    }
  };
}
