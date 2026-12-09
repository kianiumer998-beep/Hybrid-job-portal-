import { randomUUID } from 'node:crypto';
import { validateAttachmentMagicBytes } from './attachmentStorage';

const MAX_CAMPAIGN_IMAGE_BYTES = 5 * 1024 * 1024;
const CAMPAIGN_IMAGE_FIELDS = ['imageUrl', 'image', 'imageData', 'imageBase64', 'creativeImage'] as const;

type CampaignCloudinaryCredentials = {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  source: 'CLOUDINARY_URL' | 'individual environment variables';
};

function cleanCloudinaryEnvValue(value?: string): string {
  let normalized = String(value || '').trim();
  if (
    (normalized.startsWith('"') && normalized.endsWith('"')) ||
    (normalized.startsWith("'") && normalized.endsWith("'"))
  ) normalized = normalized.slice(1, -1).trim();
  return normalized;
}

function decodeCloudinaryUrlCredential(value: string): string {
  try { return decodeURIComponent(value).trim(); }
  catch { return value.trim(); }
}

/**
 * Prefer the complete CLOUDINARY_URL tuple, but keep a complete individual
 * variable tuple as fallback. Retry is permitted only after explicit 401/403.
 */
function getCampaignCloudinaryCredentialCandidates(): CampaignCloudinaryCredentials[] {
  const candidates: CampaignCloudinaryCredentials[] = [];
  const add = (candidate: CampaignCloudinaryCredentials) => {
    if (!candidate.cloudName || !candidate.apiKey || !candidate.apiSecret) return;
    if (!candidates.some((item) =>
      item.cloudName === candidate.cloudName &&
      item.apiKey === candidate.apiKey &&
      item.apiSecret === candidate.apiSecret
    )) candidates.push(candidate);
  };

  const cloudinaryUrl = cleanCloudinaryEnvValue(process.env.CLOUDINARY_URL);
  if (cloudinaryUrl.startsWith('cloudinary://')) {
    try {
      const parsed = new URL(cloudinaryUrl);
      add({
        cloudName: parsed.hostname.trim(),
        apiKey: cleanCloudinaryEnvValue(decodeCloudinaryUrlCredential(parsed.username)),
        apiSecret: cleanCloudinaryEnvValue(decodeCloudinaryUrlCredential(parsed.password)),
        source: 'CLOUDINARY_URL'
      });
    } catch {
      // Continue to the individual-variable tuple if the URL cannot be parsed.
    }
  }

  add({
    cloudName: cleanCloudinaryEnvValue(process.env.CLOUDINARY_CLOUD_NAME) ||
      cleanCloudinaryEnvValue(process.env.VITE_CLOUDINARY_CLOUD_NAME),
    apiKey: cleanCloudinaryEnvValue(process.env.CLOUDINARY_API_KEY),
    apiSecret: cleanCloudinaryEnvValue(process.env.CLOUDINARY_API_SECRET),
    source: 'individual environment variables'
  });

  return candidates;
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

  const credentialCandidates = getCampaignCloudinaryCredentialCandidates();
  if (!credentialCandidates.length) {
    const error: any = new Error('Campaign image storage requires complete Cloudinary API credentials.');
    error.statusCode = 503;
    throw error;
  }

  const publicId = `hybrid_job_portal/campaigns/${randomUUID()}`;
  let secureUrl = '';
  let uploadConfig: CampaignCloudinaryCredentials | null = null;
  try {
    for (let index = 0; index < credentialCandidates.length; index += 1) {
      const config = credentialCandidates[index];
      const form = new FormData();
      form.append('file', new Blob([imageBuffer], { type: mimeType }), `campaign${extension}`);
      form.append('public_id', publicId);

      // Cloudinary officially supports Basic Auth for server-side Upload API calls.
      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`,
        {
          method: 'POST',
          headers: { Authorization: `Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64')}` },
          body: form,
          signal: AbortSignal.timeout(20000)
        }
      );
      const result: any = await response.json().catch(() => null);

      // A 401/403 confirms authentication/authorization rejection. It is safe to
      // try another configured tuple; never retry a timeout or ambiguous response.
      if ((response.status === 401 || response.status === 403) && index < credentialCandidates.length - 1) {
        console.warn('[CampaignCreativeStorage] Cloudinary rejected one credential source; trying configured fallback:', {
          httpStatus: response.status,
          credentialSource: config.source,
          fallbackSource: credentialCandidates[index + 1].source,
          cloudName: config.cloudName
        });
        continue;
      }

      if (!response.ok || typeof result?.secure_url !== 'string' ||
          !result.secure_url.startsWith('https://') || result.public_id !== publicId) {
        const providerMessage = String(result?.error?.message || '').replace(/[\\r\\n]+/g, ' ').slice(0, 240);
        console.error('[CampaignCreativeStorage] Cloudinary rejected campaign image upload:', {
          httpStatus: response.status,
          credentialSource: config.source,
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
      uploadConfig = config;
      break;
    }
  } catch (uploadError: any) {
    if (uploadError?.statusCode) throw uploadError;
    console.error('[CampaignCreativeStorage] Cloudinary campaign image upload request failed:', {
      credentialSource: credentialCandidates[0]?.source,
      cloudName: credentialCandidates[0]?.cloudName,
      errorName: String(uploadError?.name || 'Error').slice(0, 80),
      errorCode: String(uploadError?.code || '').slice(0, 80) || undefined,
      errorMessage: String(uploadError?.message || 'Unknown upload error').replace(/[\\r\\n]+/g, ' ').slice(0, 200)
    });
    const error: any = new Error('Campaign image upload failed. Please try again.');
    error.statusCode = 503;
    throw error;
  }

  if (!uploadConfig || !secureUrl) {
    const error: any = new Error('Campaign image could not be stored securely. Please try again.');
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
    const deleteForm = new FormData();
    deleteForm.append('public_id', publicId);
    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${uploadConfig.cloudName}/image/destroy`,
      { method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${uploadConfig.apiKey}:${uploadConfig.apiSecret}`).toString('base64')}` }, body: deleteForm, signal: AbortSignal.timeout(15000) }
    );
    const result: any = await response.json().catch(() => null);
    if (!response.ok || !['ok', 'not found'].includes(String(result?.result || '').toLowerCase())) {
      throw new Error('Cloudinary campaign creative cleanup was not confirmed.');
    }
  };
}


/**
 * Delete only campaign creatives created by this service. Legacy/external URLs and
 * Cloudinary assets outside our dedicated campaign folder are deliberately ignored.
 * Call only after the corresponding Mongo update/delete has been confirmed.
 */
export async function deleteManagedCampaignCreative(creativeUrl?: string | null): Promise<boolean> {
  if (typeof creativeUrl !== 'string' || !creativeUrl.trim()) return false;

  let parsed: URL;
  try { parsed = new URL(creativeUrl.trim()); } catch { return false; }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com') return false;

  const credentialCandidates = getCampaignCloudinaryCredentialCandidates();
  for (const config of credentialCandidates) {
    const uploadPrefix = `/${config.cloudName}/image/upload/`;
    if (!parsed.pathname.startsWith(uploadPrefix)) continue;

    const segments = parsed.pathname.slice(uploadPrefix.length).split('/').filter(Boolean);
    const managedFolderIndex = segments.findIndex((segment) => segment === 'hybrid_job_portal');
    if (managedFolderIndex < 0) return false;

    const managedSegments = segments.slice(managedFolderIndex);
    if (managedSegments.length < 3 || managedSegments[1] !== 'campaigns') return false;
    const filename = managedSegments[managedSegments.length - 1];
    managedSegments[managedSegments.length - 1] = filename.replace(/\.[a-z0-9]+$/i, '');
    const publicId = managedSegments.join('/');
    if (!/^hybrid_job_portal\/campaigns\/[a-z0-9-]+$/i.test(publicId)) return false;

    const form = new FormData();
    form.append('public_id', publicId);
    form.append('invalidate', 'true');
    try {
      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${config.cloudName}/image/destroy`,
        {
          method: 'POST',
          headers: { Authorization: `Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64')}` },
          body: form,
          signal: AbortSignal.timeout(15000)
        }
      );
      const result: any = await response.json().catch(() => null);
      if ((response.status === 401 || response.status === 403)) continue;
      return response.ok && ['ok', 'not found'].includes(String(result?.result || '').toLowerCase());
    } catch (error: any) {
      console.warn('[CampaignCreativeStorage] Managed creative cleanup could not be confirmed:', {
        cloudName: config.cloudName,
        errorName: String(error?.name || 'Error').slice(0, 80)
      });
      return false;
    }
  }
  return false;
}
