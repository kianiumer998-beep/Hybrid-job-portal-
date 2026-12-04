import { createHash, randomUUID } from 'node:crypto';
import { validateAttachmentMagicBytes } from './attachmentStorage';
import { getCloudinaryConfig } from './cvStorage';

const MAX_CAMPAIGN_IMAGE_BYTES = 5 * 1024 * 1024;
const CAMPAIGN_IMAGE_FIELDS = ['imageUrl', 'image', 'imageData', 'imageBase64', 'creativeImage'] as const;

/**
 * Move inline campaign image data out of MongoDB before the campaign is persisted.
 * Existing HTTPS URLs are left unchanged for backward compatibility.
 */
export async function persistCampaignCreative(adData: Record<string, any>): Promise<void> {
  const inlineValues = CAMPAIGN_IMAGE_FIELDS
    .map((field) => ({ field, value: adData[field] }))
    .filter((item) => typeof item.value === 'string' && item.value.trim().startsWith('data:'));

  if (!inlineValues.length) return;

  const selected = inlineValues.find((item) => /^data:image\/(png|jpe?g|webp);base64,/i.test(item.value.trim()));
  if (!selected) {
    const error: any = new Error('Campaign image must be a PNG, JPEG, or WebP file.');
    error.statusCode = 400;
    throw error;
  }

  const dataUri = selected.value.trim();
  const match = dataUri.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([a-z0-9+/=\r\n]+)$/i);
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
  const payload: Record<string, string> = {
    file: `data:${mimeType};base64,${imageBuffer.toString('base64')}`,
    public_id: publicId,
    timestamp: String(timestamp)
  };

  if (config.apiKey && config.apiSecret) {
    payload.api_key = config.apiKey;
    const signature = `public_id=${publicId}&timestamp=${timestamp}${config.apiSecret}`;
    payload.signature = createHash('sha1').update(signature).digest('hex');
  } else if (config.uploadPreset) {
    payload.upload_preset = config.uploadPreset;
  } else {
    const error: any = new Error('Campaign image storage is not fully configured.');
    error.statusCode = 503;
    throw error;
  }

  try {
    const response = await fetch(`https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000)
    });
    const result: any = await response.json().catch(() => null);
    if (!response.ok || typeof result?.secure_url !== 'string' || !result.secure_url.startsWith('https://')) {
      const error: any = new Error('Campaign image could not be stored securely. Please try again.');
      error.statusCode = 503;
      throw error;
    }

    adData.imageUrl = result.secure_url;
    // Remove all alternate inline-image fields so base64 is never written to MongoDB.
    for (const field of CAMPAIGN_IMAGE_FIELDS) {
      if (field !== 'imageUrl') delete adData[field];
    }
  } catch (uploadError: any) {
    if (uploadError?.statusCode) throw uploadError;
    const error: any = new Error('Campaign image upload failed. Please try again.');
    error.statusCode = 503;
    throw error;
  }
}
