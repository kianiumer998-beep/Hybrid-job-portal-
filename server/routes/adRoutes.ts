import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { AdRepository, AuditRepository, NotificationRepository, PaymentRepository, PricingRepository, SubscriptionUsageRepository } from '../db/repositories';
import { requireAdminPermission, requireAuth, authMiddleware, hasAdminPermission, createScopedMediaToken, verifyScopedMediaToken } from '../auth/authManager';
import { resolveCampaignSchedule } from '../services/adCampaignScheduling';
import { deleteManagedCampaignCreative, persistCampaignCreative } from '../services/adCreativeStorage';
import { isCampaignWalletCompensationConfirmed } from '../services/adCampaignCompensation';

export const adRouter = Router();

const activeAdCreationLocks = new Set<string>();
const activePlacementCreationLocks = new Set<string>();

type CampaignTextLimitKey = 'headline' | 'bodyText' | 'badgeText' | 'ctaText';

async function enforceConfiguredCampaignTextLimits(
  data: Record<string, any>,
  fieldsToValidate?: string[]
): Promise<void> {
  const pricing = await PricingRepository.get();
  const configured = pricing?.campaignCustomizationConfig?.textLimits || {};
  const enabled = configured.enabled !== false;
  const boundedLimit = (value: any, fallback: number, min: number, max: number): number => {
    const parsed = Number(value);
    return Number.isInteger(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
  };
  const limits: Record<CampaignTextLimitKey, number> = enabled
    ? {
        headline: boundedLimit(configured.headingMaxLength, 60, 10, 200),
        bodyText: boundedLimit(configured.descriptionMaxLength, 200, 20, 1000),
        badgeText: boundedLimit(configured.badgeMaxLength, 30, 5, 60),
        ctaText: boundedLimit(configured.ctaLabelMaxLength, 30, 5, 60)
      }
    : { headline: 200, bodyText: 1000, badgeText: 100, ctaText: 100 };

  const labels: Record<CampaignTextLimitKey, string> = {
    headline: 'Campaign headline',
    bodyText: 'Campaign description',
    badgeText: 'Badge label',
    ctaText: 'CTA button text'
  };
  const keys: CampaignTextLimitKey[] = ['headline', 'bodyText', 'badgeText', 'ctaText'];
  for (const key of keys) {
    if (fieldsToValidate && !fieldsToValidate.includes(key)) continue;
    if (!Object.prototype.hasOwnProperty.call(data, key) || data[key] === undefined || data[key] === null) continue;
    const value = typeof data[key] === 'string' ? data[key].trim() : String(data[key]);
    if (value.length > limits[key]) {
      const error: any = new Error(`${labels[key]} exceeds the configured maximum of ${limits[key]} characters.`);
      error.statusCode = 400;
      throw error;
    }
    data[key] = value;
  }
}


function isCampaignWithinSchedule(ad: any, now = Date.now()): boolean {
  const startValue = ad?.scheduledStartAt || ad?.startDate;
  const endValue = ad?.scheduledEndAt || ad?.endDate;
  const parse = (value: any): number | null => {
    if (typeof value !== 'string' || !value.trim()) return null;
    const timestamp = new Date(value.trim().replace(' ', 'T')).getTime();
    return Number.isFinite(timestamp) ? timestamp : Number.NaN;
  };
  const start = parse(startValue);
  const end = parse(endValue);
  if (Number.isNaN(start) || Number.isNaN(end)) return false;
  if (start !== null && now < start) return false;
  if (end !== null && now >= end) return false;
  return true;
}


 
async function assertMiniBarPlacementCapacity(): Promise<void> {
  const placementId = 'top-header-mini-bar';
  const pricing = await PricingRepository.get();
  const option = pricing?.campaignCustomizationConfig?.placementOptions?.find((item: any) => item.id === placementId);
  if (!option || option.isEnabled !== true) {
    const error: any = new Error('The mini-bar placement is disabled or unavailable.');
    error.statusCode = 409;
    throw error;
  }
  const maxSlots = Number(option.maxConcurrentSlots || 0);
  const ads = await AdRepository.getAllAsync(
    { placement: placementId, statuses: ['active', 'pending', 'pending_approval'] },
    { includeCreativeImage: false }
  );
  const now = Date.now();
  const occupied = ads.filter((ad: any) => {
    if (ad?.placement !== placementId || !['active', 'pending', 'pending_approval'].includes(String(ad.status))) return false;
    if (ad.approvalStatus === 'Rejected' || ad.paymentStatus === 'Refunded') return false;
    const endValue = ad.scheduledEndAt || ad.endDate;
    if (endValue) {
      const endMs = new Date(String(endValue).replace(' ', 'T')).getTime();
      if (Number.isFinite(endMs) && endMs < now) return false;
    }
    return true;
  }).length;
  if (!Number.isInteger(maxSlots) || maxSlots < 1 || maxSlots > 50 || occupied >= maxSlots) {
    const error: any = new Error('All mini-bar campaign slots are currently reserved or the slot limit is not configured.');
    error.statusCode = 409;
    throw error;
  }
}

function isCampaignOwnedBy(ad: any, userId: string): boolean {
  if (!ad || !userId) return false;
  return [ad.submittedByUserId, ad.ownerUserId, ad.advertiserUserId, ad.createdByUserId, ad.userId]
    .some((ownerId) => ownerId !== undefined && ownerId !== null && String(ownerId).trim() === userId);
}

// Legacy feed-inline records may have been saved with an Alerts/CV target even though
// the only real feed-inline renderer is the Jobs listings feed. Normalize the API
// response only; do not rewrite or reprice the authoritative MongoDB document.
function normalizeFeedInlineTargetPages(ad: any): any {
  if (!ad || ad.placement !== 'feed-inline') return ad;
  const targetPages = Array.isArray(ad.targetPages)
    ? ad.targetPages.map((page: any) => String(page || '').trim()).filter(Boolean)
    : [];
  if (targetPages.includes('jobs') || targetPages.includes('all')) return ad;
  // Older inline campaigns with a missing/empty/other-page target must still map
  // to the only page that actually renders this placement.
  return { ...ad, targetPages: ['jobs'] };
}

function attachLazyCreativeUrl<T extends Record<string, any>>(ad: T, allowPrivateToken = false): T {
  if (!ad || typeof ad !== 'object') return ad;
  const { hasInlineCreative, ...clean } = ad as any;
  if (hasInlineCreative && !clean.imageUrl && clean.id && clean.placement !== 'top-header-mini-bar') {
    const encodedId = encodeURIComponent(String(clean.id));
    clean.imageUrl = allowPrivateToken
      ? `/api/ads/${encodedId}/creative?ct=${encodeURIComponent(createScopedMediaToken(String(clean.id)))}`
      : `/api/ads/${encodedId}/creative`;
  }
  return clean as T;
}

// 0. Lazy Creative Image Endpoint (streams decoded raster image bytes for legacy inline ads)
adRouter.get('/:id/creative', authMiddleware, async (req: any, res) => {
  try {
    const adId = String(req.params.id || '').trim();
    if (!adId) {
      return res.status(404).json({ success: false, message: 'Ad creative not found.' });
    }
    const ad = await AdRepository.getCreativeByIdAsync(adId);
    if (!ad) {
      return res.status(404).json({ success: false, message: 'Ad creative not found.' });
    }

    const user = req.user;
    const authUserId = user?.userId || user?.id ? String(user.userId || user.id).trim() : '';
    const isPublicVisible = ad.status === 'active' && ad.approvalStatus === 'Approved' && isCampaignWithinSchedule(ad);
    const isAdminOrFinance = Boolean(
      user &&
      (user.role === 'Admin' ||
        user.role === 'Super Admin' ||
        hasAdminPermission(user.role, 'advertisements.manage') ||
        hasAdminPermission(user.role, 'finance.manage'))
    );
    const isOwner = Boolean(authUserId && isCampaignOwnedBy(ad, authUserId));
    const ct = typeof req.query?.ct === 'string' ? req.query.ct : '';
    const hasValidToken = Boolean(ct && verifyScopedMediaToken(adId, ct));

    if (!isPublicVisible && !isAdminOrFinance && !isOwner && !hasValidToken) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const rawCreative = [ad.imageUrl, ad.image, ad.imageData, ad.imageBase64, ad.creativeImage]
      .find((value) => typeof value === 'string' && value.trim().length > 0);
    if (!rawCreative) {
      return res.status(404).json({ success: false, message: 'Ad creative not found.' });
    }

    const trimmed = rawCreative.trim();
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        res.setHeader('Cache-Control', `${isPublicVisible ? 'public' : 'private'}, max-age=300`);
        return res.redirect(302, parsed.toString());
      }
      return res.status(415).json({ success: false, message: 'Unsupported creative URL protocol.' });
    }

    const match = trimmed.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([a-z0-9+/=\r\n]+)$/i);
    if (!match) {
      return res.status(415).json({ success: false, message: 'Unsupported creative media format.' });
    }

    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    if (!buffer.length) {
      return res.status(404).json({ success: false, message: 'Ad creative not found.' });
    }

    res.setHeader('Content-Type', mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', `${isPublicVisible ? 'public' : 'private'}, max-age=300`);
    return res.status(200).send(buffer);
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || 'Error loading ad creative' });
  }
});

// 1. Get Ads (Public active ads, plus authenticated user's own campaigns, or all for admin)
adRouter.get('/', authMiddleware, async (req, res) => {
  const readStartedAt = Date.now();
  const readRequestId = randomUUID();
  const readStages: Record<string, number> = {};
  let readScope = 'public';
  let returnedCampaignCount = 0;
  const measureReadStage = async <T>(stage: string, operation: () => Promise<T>): Promise<T> => {
    const stageStartedAt = Date.now();
    try {
      return await operation();
    } finally {
      readStages[stage] = (readStages[stage] || 0) + (Date.now() - stageStartedAt);
    }
  };
  res.once('finish', () => {
    console.info('[AdCampaignReadTiming]', JSON.stringify({
      requestId: readRequestId,
      method: 'GET',
      route: '/api/ads',
      statusCode: res.statusCode,
      scope: readScope,
      returnedCampaignCount,
      totalMs: Date.now() - readStartedAt,
      stages: readStages
    }));
  });
  try {
    const { status, placement } = req.query as Record<string, string>;
    const user = (req as any).user;
    const canManageCampaigns = Boolean(
      user &&
      (hasAdminPermission(user.role, 'advertisements.manage') || hasAdminPermission(user.role, 'finance.manage'))
    );

    if (canManageCampaigns) {
      readScope = 'admin';
      const isFullAdmin = user?.role === 'Admin' || user?.role === 'Super Admin';
      const canManageAdvertisements = isFullAdmin || hasAdminPermission(user?.role, 'advertisements.manage');
      const rawAds = await measureReadStage('admin_campaign_query', () =>
        AdRepository.getAllAsync({ status, placement }, { includeCreativeImage: canManageAdvertisements })
      );
      returnedCampaignCount = rawAds.length;

      // Admins retain the complete campaign record. Finance-only access is deliberately
      // limited to campaign/payment identifiers and financial fields, never contact details.
      if (canManageAdvertisements) {
        return res.json({
          success: true,
          advertisements: rawAds.map((ad: any) => attachLazyCreativeUrl(ad, true))
        });
      }

      const financeCampaigns = rawAds.map((ad: any) => {
        const financeView: Record<string, any> = {};
        const financeVisibleFields = [
          'id', 'title', 'type', 'placement', 'status', 'approvalStatus',
          'durationUnit', 'durationValue', 'durationDisplay',
          'targetPages', 'campaignCostPkr', 'paymentStatus', 'walletTxId',
          'paymentTransactionId', 'transactionRef', 'budget', 'startDate', 'endDate',
          'scheduledStartAt', 'scheduledEndAt', 'createdAt', 'updatedAt'
        ];
        for (const field of financeVisibleFields) {
          if (Object.prototype.hasOwnProperty.call(ad || {}, field)) {
            financeView[field] = (ad as any)[field];
          }
        }
        return financeView;
      });

      return res.json({ success: true, advertisements: financeCampaigns });
    }

    readScope = user ? 'authenticated_user' : 'anonymous';
    const authUserId = user?.userId || user?.id ? String(user.userId || user.id).trim() : '';
    // Public placement inventory and the current user's private campaign history are
    // independent reads. Fetch them concurrently and apply status/owner filtering in
    // MongoDB rather than downloading every campaign and filtering it in Node.
    const [rawPublicAds, ownAds] = await Promise.all([
      measureReadStage('public_active_query', () => AdRepository.getPublicActiveApprovedAsync({ placement })),
      authUserId
        ? measureReadStage('owned_campaign_query', () => AdRepository.getOwnedAsync(authUserId, { status, placement }))
        : Promise.resolve([])
    ]);
    const publicActiveAds = rawPublicAds.filter((ad: any) => isCampaignWithinSchedule(ad));

    let combinedAds: any[] = [...publicActiveAds];
    if (authUserId) {
      const seenIds = new Set<string>();
      const merged: any[] = [];
      for (const ad of [...ownAds, ...publicActiveAds]) {
        if (ad && ad.id && !seenIds.has(String(ad.id))) {
          seenIds.add(String(ad.id));
          merged.push(ad);
        }
      }
      combinedAds = merged;
    }

    const ads = combinedAds.map((rawAd: any) => {
      const ad = normalizeFeedInlineTargetPages(rawAd);
      const isOwnAd = Boolean(authUserId && isCampaignOwnedBy(rawAd, authUserId));
      if (isOwnAd) {
        // The authenticated identity is the canonical owner key for this response.
        // Legacy records can contain conflicting owner aliases (for example, an old
        // submittedByUserId alongside a matching ownerUserId). Returning the first
        // stored alias can make the frontend's currentUser.id filter hide a campaign
        // that the server has already verified belongs to this authenticated user.
        // Do not rewrite the MongoDB document here; normalize only the API response.
        return attachLazyCreativeUrl({
          ...ad,
          submittedByUserId: authUserId,
          // This is a server-verified ownership marker for the current response only.
          // It lets the UI distinguish private owner results from public inventory
          // without assuming the frontend profile ID equals the JWT subject ID.
          isOwnedByCurrentUser: true
        }, true);
      }
      const {
        clientEmail,
        submittedByUserEmail,
        submittedByUserId,
        submittedByUserPhone,
        isOwnedByCurrentUser: _ignoredOwnerMarker,
        ...publicAd
      } = ad || {};
      return attachLazyCreativeUrl(publicAd, false);
    });

    returnedCampaignCount = ads.length;
    res.json({ success: true, advertisements: ads });
  } catch (err: any) {
    console.error('[AdCampaignReadError]', JSON.stringify({
      requestId: readRequestId,
      scope: readScope,
      errorName: err?.name || 'Error',
      message: err?.message || 'Error fetching advertisements',
      totalMs: Date.now() - readStartedAt,
      stages: readStages
    }));
    res.status(500).json({ success: false, message: err.message || 'Error fetching advertisements' });
  }
});

// 2. Create Advertisement
adRouter.post('/', requireAuth, async (req: any, res) => {
  let campaignCreativeCleanup: (() => Promise<void>) | null = null;
  let campaignPersisted = false;
  let campaignPersistenceUncertain = false;
  const timingStartedAt = Date.now();
  res.once('finish', () => {
    if (!campaignCreativeCleanup || campaignPersisted || campaignPersistenceUncertain) return;
    void campaignCreativeCleanup().catch((cleanupError) => {
      console.error('[Ad Campaign] Uploaded creative cleanup requires reconciliation:', cleanupError?.message || cleanupError);
    });
  });
  const timingRequestId = randomUUID();
  const timingStages: Record<string, number> = {};
  const measureCampaignStage = async (stage: string, operation: () => Promise<any>): Promise<any> => {
    const stageStartedAt = Date.now();
    try {
      return await operation();
    } finally {
      timingStages[stage] = (timingStages[stage] || 0) + (Date.now() - stageStartedAt);
    }
  };
  res.once('finish', () => {
    console.info('[AdCampaignTiming]', JSON.stringify({
      requestId: timingRequestId,
      method: 'POST',
      route: '/api/ads',
      statusCode: res.statusCode,
      totalMs: Date.now() - timingStartedAt,
      stages: timingStages
    }));
  });
  try {
    const adData = { ...(req.body || {}) };
    // Ownership markers are response-only and must never be accepted from clients
    // or persisted as part of a campaign document.
    delete adData.isOwnedByCurrentUser;
    delete adData.reviewSettlement;
    delete adData.campaignCreativePublicId;
    delete adData.campaignCreativeCloudName;
    delete adData.campaignCreativeManaged;
    if (String(adData.placement || '') === 'top-header-mini-bar') {
      const submittedImage = [adData.imageUrl, adData.image, adData.imageData, adData.imageBase64, adData.creativeImage]
        .some((value) => typeof value === 'string' && value.trim().length > 0);
      if (submittedImage) {
        return res.status(400).json({ success: false, message: 'Mini Bar campaigns are text-only. Remove the image and submit text with an optional CTA link.' });
      }
      const destination = typeof adData.ctaUrl === 'string' ? adData.ctaUrl.trim() : '';
      const destinationLower = destination.toLowerCase();
      if (destination && !(destinationLower.startsWith('https://') || destinationLower.startsWith('http://') || destination.startsWith('#'))) {
        return res.status(400).json({ success: false, message: 'Mini Bar destination must be a valid http(s) URL or an internal # route.' });
      }
      delete adData.imageUrl;
      delete adData.image;
      delete adData.imageData;
      delete adData.imageBase64;
      delete adData.creativeImage;
      adData.type = 'banner';
      adData.headline = String(adData.headline || adData.title || '').trim();
      adData.bodyText = String(adData.bodyText || '').trim();
      adData.ctaUrl = destination || undefined;
      adData.ctaText = destination ? String(adData.ctaText || '').trim() || 'Click Now' : undefined;
    }
    await measureCampaignStage('text_limits', () => enforceConfiguredCampaignTextLimits(adData));
    const authUserId = req.user?.userId || req.user?.id;
    const isAdmin =
      req.user?.role === 'Admin' ||
      req.user?.role === 'Super Admin' ||
      Boolean(req.user && hasAdminPermission(req.user.role, 'advertisements.manage'));

    const requestedDraftAdId = typeof adData.id === 'string' ? adData.id.trim() : '';
    const walletTxId = adData.walletTxId || adData.paymentTransactionId || adData.transactionId;
    const idempotencyKey =
      (typeof adData.idempotencyKey === 'string' && adData.idempotencyKey.trim()) ||
      (typeof req.headers['x-idempotency-key'] === 'string' && req.headers['x-idempotency-key'].trim()) ||
      undefined;

    const creationLockKey = String(walletTxId || idempotencyKey || `${authUserId || 'anon'}:${adData.id || ''}`).trim();
    if (creationLockKey && activeAdCreationLocks.has(creationLockKey)) {
      return res.status(409).json({
        success: false,
        message: 'This advertisement campaign submission is currently being processed. Please wait.'
      });
    }

    if (creationLockKey) {
      activeAdCreationLocks.add(creationLockKey);
    }

    try {
      // 1. Idempotency protection: check if campaign was already created for this transaction or idempotency key
      if (walletTxId) {
        const existingByTx = await measureCampaignStage('idempotency_ad_lookup', () => AdRepository.findByWalletTxIdAsync(String(walletTxId)));
        if (existingByTx) {
          if (!isAdmin && !isCampaignOwnedBy(existingByTx, String(authUserId || ''))) {
            return res.status(403).json({
              success: false,
              message: 'Forbidden: Payment transaction is already linked to another user campaign.'
            });
          }
          // A previous request may have saved the campaign but failed before linking the
          // payment record. Repair that link and verify it before reporting idempotent success.
          const linkedTx = await measureCampaignStage('payment_link_repair_lookup', () => PaymentRepository.getByIdAsync(String(existingByTx.walletTxId || existingByTx.paymentTransactionId || walletTxId)));
          const expectedDraftRef = /^ad-user-[a-z0-9-]+$/i.test(String(linkedTx?.adIdRef || '')) ? String(linkedTx.adIdRef) : undefined;
          const repairedPayment = await measureCampaignStage('payment_link_repair', () => PaymentRepository.linkAdvertisement(
            String(existingByTx.walletTxId || existingByTx.paymentTransactionId || walletTxId),
            existingByTx.id,
            existingByTx.title,
            expectedDraftRef
          ));
          if (!repairedPayment || String(repairedPayment.adIdRef || '') !== String(existingByTx.id)) {
            return res.status(503).json({
              success: false,
              advertisement: existingByTx,
              message: 'Campaign exists, but its Purchase ID link is not confirmed. Do not pay again; administrator reconciliation is required.'
            });
          }
          return res.status(200).json({
            success: true,
            advertisement: existingByTx,
            message: 'Advertisement campaign already created for this transaction (idempotent result).'
          });
        }
      }

      if (idempotencyKey) {
        const existingByKey = await measureCampaignStage('idempotency_ad_lookup', () => AdRepository.findByIdempotencyKeyAsync(idempotencyKey));
        if (existingByKey) {
          if (!isAdmin && !isCampaignOwnedBy(existingByKey, String(authUserId || ''))) {
            return res.status(403).json({
              success: false,
              message: 'Forbidden: Cannot access another user campaign.'
            });
          }
          const existingPaymentId = String(existingByKey.walletTxId || existingByKey.paymentTransactionId || '').trim();
          if (existingPaymentId) {
            const linkedTx = await measureCampaignStage('payment_link_repair_lookup', () => PaymentRepository.getByIdAsync(existingPaymentId));
            const expectedDraftRef = /^ad-user-[a-z0-9-]+$/i.test(String(linkedTx?.adIdRef || '')) ? String(linkedTx.adIdRef) : undefined;
            const repairedPayment = await measureCampaignStage('payment_link_repair', () => PaymentRepository.linkAdvertisement(existingPaymentId, existingByKey.id, existingByKey.title, expectedDraftRef));
            if (!repairedPayment || String(repairedPayment.adIdRef || '') !== String(existingByKey.id)) {
              return res.status(503).json({
                success: false,
                advertisement: existingByKey,
                message: 'Campaign exists, but its Purchase ID link is not confirmed. Do not pay again; administrator reconciliation is required.'
              });
            }
          }
          return res.status(200).json({
            success: true,
            advertisement: existingByKey,
            message: 'Advertisement campaign already created (idempotent result).'
          });
        }
      }

      // Creative uploads are performed inside the matching payment/credit
      // compensation boundary below. MongoDB stores only the hosted Cloudinary URL.

      const adPricingInput =
        adData.adPricingOptions && typeof adData.adPricingOptions === 'object' && Object.keys(adData.adPricingOptions).length > 0
          ? adData.adPricingOptions
          : {
              placement: adData.placement,
              type: adData.type,
              durationUnit: adData.durationUnit,
              durationValue: adData.durationValue,
              durationPresetId: adData.durationPresetId || adData.selectedDurationId,
              selectedDurationId: adData.selectedDurationId || adData.durationPresetId,
              targetPages: adData.targetPages,
              smsRecipientsCount:
                adData.type === 'sms' || adData.placement === 'sms-broadcast'
                  ? adData.smsRecipientsCount
                  : 0
            };

      // Subscription campaign credits are an alternative prepaid route; the placement and exact
      // duration are verified against the server-side campaign pricing engine before redemption.
      const existingPaymentForIdempotency = idempotencyKey
        ? await measureCampaignStage('idempotency_payment_lookup', () => PaymentRepository.findByIdempotencyKeyAsync(idempotencyKey))
        : null;
      if (!isAdmin && !walletTxId && !existingPaymentForIdempotency) {
        if (!idempotencyKey || idempotencyKey.length > 200) {
          return res.status(400).json({ success: false, message: 'A valid idempotency key (maximum 200 characters) is required when redeeming a subscription campaign credit.' });
        }
        let redeemedCredit: any = null;
        let campaignCalc: any = null;
        let createdCreditCampaign: any = null;
        let creditPlacementLockKey: string | undefined;
        try {
          const requestedPlacement = String(adPricingInput.placement || adData.placement || '');
          if (requestedPlacement === 'promo-discount-banner' || requestedPlacement === 'dynamic-announcement-card' || requestedPlacement === 'top-header-mini-bar') {
            creditPlacementLockKey = requestedPlacement;
            if (activePlacementCreationLocks.has(creditPlacementLockKey)) {
              const slotLockError: any = new Error('A campaign for this placement is currently being booked. Please retry in a moment.');
              slotLockError.statusCode = 409; throw slotLockError;
            }
            activePlacementCreationLocks.add(creditPlacementLockKey);
            if (creditPlacementLockKey === 'top-header-mini-bar') await measureCampaignStage('mini_bar_capacity', () => assertMiniBarPlacementCapacity());
          }
          campaignCalc = await measureCampaignStage('pricing_calculation', () => PricingRepository.calculateAdPrice(adPricingInput));
          if (!Number.isInteger(campaignCalc.durationHours)) {
            const durationErr: any = new Error('Subscription campaign credits require a whole-hour duration. Select a preset or enter whole hours.');
            durationErr.statusCode = 400; throw durationErr;
          }
          if (!adData.title || typeof adData.title !== 'string' || !adData.title.trim()) {
            const titleErr: any = new Error('A valid campaign title is required to create an advertisement.');
            titleErr.statusCode = 400; throw titleErr;
          }
          if (campaignCalc.placement === 'promo-discount-banner' || campaignCalc.placement === 'dynamic-announcement-card') {
            if (typeof adData.headline !== 'string' || !adData.headline.trim()) {
              const creativeErr: any = new Error('A campaign headline is required for this landing page placement.');
              creativeErr.statusCode = 400; throw creativeErr;
            }
          }
          campaignCreativeCleanup = await measureCampaignStage('creative_upload', () => persistCampaignCreative(adData));
          redeemedCredit = await measureCampaignStage('subscription_credit_redemption', () => SubscriptionUsageRepository.consumeCampaignCredit(
            String(authUserId), campaignCalc.placement, campaignCalc.durationHours, idempotencyKey, campaignCalc.smsRecipientsCount
          ));
          if (!redeemedCredit) {
            const creditErr: any = new Error('No active subscription campaign credit matches this placement and exact duration.');
            creditErr.statusCode = 402; throw creditErr;
          }

          delete adData.id;
          adData.submittedByUserId = String(authUserId);
          adData.submittedByUserName = req.user.name || adData.submittedByUserName;
          adData.submittedByUserEmail = req.user.email || adData.submittedByUserEmail;
          adData.status = 'pending';
          adData.approvalStatus = 'Pending';
          adData.placement = campaignCalc.placement;
          adData.durationUnit = campaignCalc.durationUnit;
          adData.durationValue = campaignCalc.durationValue;
          adData.durationDisplay = campaignCalc.durationDisplay;
          adData.targetPages = campaignCalc.targetPages;
          if (adData.type === 'sms' || campaignCalc.placement === 'sms-broadcast') adData.smsRecipientsCount = campaignCalc.smsRecipientsCount;
          adData.campaignCostPkr = campaignCalc.finalPrice;
          adData.budget = campaignCalc.finalPrice;
          adData.paymentStatus = 'Subscription Credit';
          adData.subscriptionCreditRedemption = {
            featureId: 'campaign_credits',
            placement: campaignCalc.placement,
            durationHours: campaignCalc.durationHours,
            smsRecipientsCount: campaignCalc.smsRecipientsCount,
            durationDisplay: campaignCalc.durationDisplay,
            idempotencyKey,
            creditValuePkr: campaignCalc.finalPrice,
            redeemedAt: new Date().toISOString()
          };
          adData.idempotencyKey = idempotencyKey;
          const created = await measureCampaignStage('campaign_insert', () => AdRepository.createAsync(adData));
          createdCreditCampaign = created || null;
          if (created?.id) campaignPersisted = true;
          if (!created?.id) throw new Error('Campaign credit was reserved but the campaign record could not be saved.');
          const auditOutcome = await measureCampaignStage('audit_write', () => AuditRepository.addAfterPrimaryOperation({
            user: req.user?.name || 'Advertiser', role: req.user?.role || 'Advertiser',
            action: 'Ad Campaign Created Using Subscription Credit', target: created.title, status: 'Success',
            metadata: { adId: created.id, placement: campaignCalc.placement, durationHours: campaignCalc.durationHours, creditValuePkr: campaignCalc.finalPrice }
          }, 'POST /api/ads (subscription credit)'));

          try {
            const adminAdEventId = `admin-ad-pending-${created.id}`;
            await measureCampaignStage('notification_write', () => NotificationRepository.createAsync({
              userId: 'admin',
              forAdmin: true,
              recipientRole: 'admin',
              title: `New Ad Campaign: ${created.title}`,
              message: `New advertisement campaign "${created.title}" (${created.placement}) created with subscription credit by ${req.user?.name || 'an advertiser'}. Admin review required.`,
              type: 'info',
              channel: 'in-app',
              eventId: adminAdEventId,
              idempotencyKey: adminAdEventId,
              metadata: {
                actionType: 'review_ad',
                actionLabel: 'Review Campaign',
                actionTab: 'campaign-center',
                targetId: created.id,
                adId: created.id,
                adTitle: created.title,
                placement: created.placement
              }
            }, 'System - Campaign Notifications'));
          } catch (e) {
            console.error('[Admin Notification Ad Error]:', e);
          }

          if (authUserId) {
            try {
              const userAdEventId = `notif-ad-submitted-${created.id}`;
              await measureCampaignStage('notification_write', () => NotificationRepository.createAsync({
                userId: String(authUserId),
                title: 'Campaign Submitted for Review',
                message: `Your campaign "${created.title}" (${created.placement}) was submitted using subscription credit and is pending admin approval.`,
                type: 'info',
                channel: 'in-app',
                eventId: userAdEventId,
                idempotencyKey: userAdEventId,
                metadata: {
                  actionType: 'view_campaigns',
                  actionLabel: 'View My Campaigns',
                  actionTab: 'campaigns',
                  campaignSubTab: 'my-campaigns',
                  targetId: created.id,
                  adId: created.id
                }
              }, 'System - Campaign Notifications'));
            } catch (e) {
              console.error('[User Notification Ad Error]:', e);
            }
          }

          return res.status(201).json({ success: true, advertisement: created,
            ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning }) });
        } catch (creditErr: any) {
          if (creditErr?.persistenceOutcomeUnknown) {
            campaignPersistenceUncertain = true;
            // The insert may still finish after the local timeout. Keep the redeemed
            // credit reserved; retry/reconcile with the SAME idempotency key.
            // Do not write idempotency keys or purchase identifiers to application logs.
            console.error('[Ad Campaign] Campaign persistence outcome is uncertain:', {
              campaignId: creditErr.campaignId
            });
            return res.status(503).json({
              success: false,
              persistencePending: true,
              message: 'Your campaign submission is still being processed. Please wait a moment and check My Campaigns before trying again. Do not submit or pay again.'
            });
          }
          if (!createdCreditCampaign) {
            createdCreditCampaign = await measureCampaignStage('idempotency_ad_lookup', () => AdRepository.findByIdempotencyKeyAsync(idempotencyKey));
          }
          if (createdCreditCampaign?.id) {
            campaignPersisted = true;
            return res.status(201).json({ success: true, advertisement: createdCreditCampaign, auditPersisted: false,
              auditWarning: 'Campaign was saved; its audit record may require administrator reconciliation.' });
          }
          let creditCompensated = false;
          if (redeemedCredit) {
            creditCompensated = await SubscriptionUsageRepository.restoreCampaignCredit(
              String(authUserId), campaignCalc.placement, campaignCalc.durationHours, idempotencyKey, campaignCalc.smsRecipientsCount
            ).catch(() => false);
            if (!creditCompensated) console.error('[Ad Campaign] Subscription credit restoration requires reconciliation:', idempotencyKey);
          }
          const statusCode = typeof creditErr?.statusCode === 'number' && creditErr.statusCode >= 400 ? creditErr.statusCode : 500;
          const safeCreditMessage = statusCode >= 500
            ? 'We could not confirm your campaign submission. Please check My Campaigns before retrying. Do not submit or pay again until the status is clear.'
            : (creditErr?.message || 'Unable to redeem subscription campaign credit.');
          return res.status(statusCode).json({ success: false, compensated: creditCompensated, message: safeCreditMessage });
        } finally {
          if (creditPlacementLockKey) activePlacementCreationLocks.delete(creditPlacementLockKey);
        }
      }

      // 2. Strictly enforce verified Advertisement wallet transaction for non-admin campaigns (and any campaign supplying walletTxId)
      if (!isAdmin || walletTxId) {
        // Never trust client-supplied paymentStatus or campaignCostPkr
        delete adData.paymentStatus;
        delete adData.campaignCostPkr;

        let verifiedTx: any = null;
        if (walletTxId) {
          verifiedTx =
            await measureCampaignStage('payment_verification', () => PaymentRepository.getByIdAsync(String(walletTxId))) ||
            await measureCampaignStage('payment_verification', () => PaymentRepository.findByTransactionIdAsync(String(walletTxId)));
        }
        if (!verifiedTx && idempotencyKey) {
          verifiedTx = await measureCampaignStage('idempotency_payment_lookup', () => PaymentRepository.findByIdempotencyKeyAsync(idempotencyKey));
        }

        if (!verifiedTx) {
          return res.status(400).json({
            success: false,
            message: 'A verified Advertisement purchase payment transaction is required before creating a campaign.'
          });
        }

        if (!['Advertisement', 'Ad Campaign Fee'].includes(String(verifiedTx.type)) && !(verifiedTx.type === 'Wallet Deposit' && (verifiedTx.requestedCampaignPurchase || verifiedTx.campaignPurchaseSnapshot))) {
          return res.status(400).json({
            success: false,
            message: 'Invalid payment transaction type for advertisement campaign.'
          });
        }

        if (!isAdmin && String(verifiedTx.userId || '') !== String(authUserId)) {
          return res.status(403).json({
            success: false,
            message: 'Forbidden: Payment transaction does not belong to the authenticated user.'
          });
        }

        const alreadyLinkedAd = await measureCampaignStage('idempotency_ad_lookup', () => AdRepository.findByWalletTxIdAsync(String(verifiedTx.id)));
        if (alreadyLinkedAd) {
          if (!isAdmin && alreadyLinkedAd.submittedByUserId && String(alreadyLinkedAd.submittedByUserId) !== String(authUserId)) {
            return res.status(403).json({
              success: false,
              message: 'Forbidden: Payment transaction is already linked to another campaign.'
            });
          }
          let repairedLinkedPayment: any = null;
          try {
            const expectedDraftRef = /^ad-user-[a-z0-9-]+$/i.test(String(verifiedTx.adIdRef || '')) ? String(verifiedTx.adIdRef) : undefined;
            repairedLinkedPayment = await PaymentRepository.linkAdvertisement(verifiedTx.id, alreadyLinkedAd.id, alreadyLinkedAd.title, expectedDraftRef);
          } catch (linkErr: any) {
            return res.status(503).json({
              success: false,
              advertisement: alreadyLinkedAd,
              transaction: verifiedTx,
              message: linkErr?.message || 'Campaign exists, but its Purchase ID link needs finance reconciliation.'
            });
          }
          if (!repairedLinkedPayment || String(repairedLinkedPayment.adIdRef || '') !== String(alreadyLinkedAd.id)) {
            return res.status(503).json({
              success: false,
              advertisement: alreadyLinkedAd,
              transaction: verifiedTx,
              message: 'Campaign exists, but its Purchase ID link could not be confirmed. Do not pay again; finance reconciliation is required.'
            });
          }
          return res.status(200).json({
            success: true,
            advertisement: alreadyLinkedAd,
            message: 'Advertisement campaign already created for this transaction (idempotent result).'
          });
        }

        // Wallet Balance transactions initially reserve escrow against the client draft ID.
        // Only that exact unfinalized draft reference may be replaced by the server-created
        // campaign ID. A finalized/unknown reference must be reconciled before creating another ad.
        const paymentAdRef = String(verifiedTx.adIdRef || '').trim();
        const isExpectedDraftRef = Boolean(
          requestedDraftAdId &&
          paymentAdRef === requestedDraftAdId &&
          /^ad-user-[a-z0-9-]+$/i.test(requestedDraftAdId) &&
          verifiedTx.type === 'Advertisement' &&
          verifiedTx.paymentMethod === 'Wallet Balance' &&
          verifiedTx.status === 'Success' &&
          verifiedTx.walletMutationState === 'DEDUCTED' &&
          verifiedTx.escrowStatus === 'HELD' &&
          !verifiedTx.campaignId &&
          verifiedTx.campaignPurchaseStatus !== 'CAMPAIGN_SUBMITTED'
        );
        if (paymentAdRef && paymentAdRef !== requestedDraftAdId && !alreadyLinkedAd) {
          return res.status(409).json({
            success: false,
            transaction: verifiedTx,
            message: 'This Purchase ID already has a finalized or unknown campaign reference. No new campaign was created; finance reconciliation is required.'
          });
        }
        if (paymentAdRef && paymentAdRef === requestedDraftAdId && !isExpectedDraftRef) {
          return res.status(409).json({
            success: false,
            transaction: verifiedTx,
            message: 'The campaign draft reference cannot be safely finalized from this payment. No new campaign was created; finance reconciliation is required.'
          });
        }

        // If the payment transaction was already compensated/refunded after a previous campaign creation failure,
        // return the safe idempotent state without refunding again and without reusing the transaction as a valid payment.
        if (PaymentRepository.isTransactionCompensated(verifiedTx)) {
          return res.status(409).json({
            success: false,
            compensated: true,
            alreadyCompensated: true,
            restoredAmount: 0,
            originalRestoredAmount: Number(verifiedTx.refundedAmount ?? verifiedTx.amount ?? 0),
            refundReferenceId: verifiedTx.refundReferenceId,
            transaction: verifiedTx,
            message:
              'Advertisement payment transaction was already refunded/compensated after a previous campaign creation failure and cannot be reused or refunded again.'
          });
        }

        if (verifiedTx.status !== 'Success' || PaymentRepository.isTransactionCompensated(verifiedTx)) {
          return res.status(400).json({
            success: false,
            message: 'The selected Advertisement purchase payment has not been verified or has already been refunded.'
          });
        }

        // 3. Payment is verified as a completed, uncompensated Advertisement purchase transaction owned by user.
        // Wallet purchases must carry a held escrow; manual payments must match the immutable
        // server-calculated placement and duration snapshot stored with the payment proof.
        // If campaign creation fails at any point below, safely compensate the user's wallet exactly once.
        let newAd: any = null;
        let calc: any = null;
        let placementLockKey: string | undefined;
        try {
          const requestedPlacement = String(adPricingInput.placement || adData.placement || '');
          if (requestedPlacement === 'promo-discount-banner' || requestedPlacement === 'dynamic-announcement-card' || requestedPlacement === 'top-header-mini-bar') {
            placementLockKey = requestedPlacement;
            if (activePlacementCreationLocks.has(placementLockKey)) {
              const slotLockError: any = new Error('A campaign for this placement is currently being booked. Please retry in a moment.');
              slotLockError.statusCode = 409;
              throw slotLockError;
            }
            activePlacementCreationLocks.add(placementLockKey);
            if (placementLockKey === 'top-header-mini-bar') await measureCampaignStage('mini_bar_capacity', () => assertMiniBarPlacementCapacity());
          }
          const paidSnapshot = verifiedTx.adPricingSnapshot || (verifiedTx.type === 'Wallet Deposit' ? verifiedTx.campaignPurchaseSnapshot : null);
          const isReservedManualCampaignPurchase = verifiedTx.type === 'Wallet Deposit' && Boolean(verifiedTx.campaignPurchaseSnapshot);

          if (isReservedManualCampaignPurchase) {
            // The payment-time server snapshot is the source of truth. Do not re-price a package
            // against today's admin rates: the user has already paid and its amount/selections are locked.
            const snapshotAmount = Number(paidSnapshot?.totalCostPkr);
            const snapshotPages = Array.isArray(paidSnapshot?.targetPages) ? paidSnapshot.targetPages.map(String).sort() : [];
            const requestedPages = Array.isArray(adPricingInput.targetPages) ? adPricingInput.targetPages.map(String).sort() : [];
            if (!paidSnapshot || !Number.isFinite(snapshotAmount) || snapshotAmount <= 0 ||
              Number(verifiedTx.escrowAmount ?? verifiedTx.amount) !== snapshotAmount) {
              const mismatchErr: any = new Error('The held escrow amount does not match the immutable campaign purchase snapshot.');
              mismatchErr.statusCode = 409;
              throw mismatchErr;
            }
            if (
              String(adPricingInput.placement || '') !== String(paidSnapshot.placement || '') ||
              String(adPricingInput.durationPresetId || adPricingInput.selectedDurationId || '') !== String(paidSnapshot.durationPresetId || '') ||
              String(adPricingInput.durationUnit || '') !== String(paidSnapshot.durationUnit || '') ||
              Number(adPricingInput.durationValue) !== Number(paidSnapshot.durationValue) ||
              JSON.stringify(requestedPages) !== JSON.stringify(snapshotPages) ||
              Number(adPricingInput.smsRecipientsCount || 0) !== Number(paidSnapshot.smsRecipientsCount || 0)
            ) {
              const selectionErr: any = new Error('The selected campaign placement, duration or audience does not match the paid Purchase ID. The original package selections cannot be changed.');
              selectionErr.statusCode = 409;
              throw selectionErr;
            }
            const expectedType = paidSnapshot.placement === 'sms-broadcast' ? 'sms'
              : paidSnapshot.placement === 'popup-modal' ? 'popup'
              : paidSnapshot.placement === 'toast-float' ? 'notification'
              : paidSnapshot.placement === 'sidebar' ? 'text' : 'banner';
            if (String(adData.type || '') !== expectedType) {
              const typeErr: any = new Error('Campaign format does not match the format included in the paid package.');
              typeErr.statusCode = 409;
              throw typeErr;
            }
            calc = {
              ...paidSnapshot,
              placement: String(paidSnapshot.placement),
              durationUnit: String(paidSnapshot.durationUnit),
              durationValue: Number(paidSnapshot.durationValue),
              durationDisplay: String(paidSnapshot.durationDisplay || paidSnapshot.durationPresetId),
              targetPages: Array.isArray(paidSnapshot.targetPages) ? paidSnapshot.targetPages : [],
              smsRecipientsCount: Number(paidSnapshot.smsRecipientsCount || 0),
              finalPrice: snapshotAmount,
              isFreeOverride: false
            };
          } else {
            calc = await measureCampaignStage('pricing_calculation', () => PricingRepository.calculateAdPrice(adPricingInput));
            if (Number(verifiedTx.escrowAmount ?? verifiedTx.amount) !== Number(calc.finalPrice)) {
              const mismatchErr: any = new Error(
                `Reserved campaign amount (${verifiedTx.escrowAmount ?? verifiedTx.amount} PKR) does not match authoritative campaign price (${calc.finalPrice} PKR).`
              );
              mismatchErr.statusCode = 400;
              throw mismatchErr;
            }
            if (!paidSnapshot ||
              String(paidSnapshot.placement || '') !== String(calc.placement || '') ||
              String(paidSnapshot.durationPresetId || '') !== String(adPricingInput.durationPresetId || adPricingInput.selectedDurationId || '') ||
              String(paidSnapshot.durationUnit || '') !== String(calc.durationUnit || '') ||
              Number(paidSnapshot.durationValue) !== Number(calc.durationValue) ||
              JSON.stringify([...(paidSnapshot.targetPages || [])].sort()) !== JSON.stringify([...(calc.targetPages || [])].sort()) ||
              Number(paidSnapshot.smsRecipientsCount || 0) !== Number(calc.smsRecipientsCount || 0)) {
              const selectionErr: any = new Error('The selected campaign placement, duration or audience does not match the paid Purchase ID. Start a new purchase if you want to change these selections.');
              selectionErr.statusCode = 409;
              throw selectionErr;
            }
          }
          if (verifiedTx.escrowStatus !== 'HELD' && Number(calc.finalPrice) > 0) {
            const escrowErr: any = new Error('The campaign wallet payment is not safely held in escrow and cannot be attached to a campaign.');
            escrowErr.statusCode = 409;
            throw escrowErr;
          }

          if (adData.simulateFailure === true || adData.simulateCreationFailure === true) {
            throw new Error('Simulated campaign creation failure.');
          }

          if (!adData.title || typeof adData.title !== 'string' || !adData.title.trim()) {
            const titleErr: any = new Error('A valid campaign title is required to create an advertisement.');
            titleErr.statusCode = 400;
            throw titleErr;
          }
          if (calc.placement === 'promo-discount-banner' || calc.placement === 'dynamic-announcement-card') {
            if (typeof adData.headline !== 'string' || !adData.headline.trim()) {
              const creativeErr: any = new Error('A campaign headline is required for this landing page placement.');
              creativeErr.statusCode = 400;
              throw creativeErr;
            }
          }
          if (!isAdmin) {
            // The Wallet Balance transaction is reserved against this exact draft ID.
            // Keep that server-validated ID as the campaign's canonical ID so the
            // payment's initial reference and final campaign reference cannot diverge.
            if (isExpectedDraftRef) {
              adData.id = requestedDraftAdId;
            } else {
              delete adData.id;
            }
            adData.submittedByUserId = authUserId;
            adData.submittedByUserName = req.user.name || adData.submittedByUserName;
            adData.submittedByUserEmail = req.user.email || adData.submittedByUserEmail;
            adData.status = 'pending_approval';
            adData.approvalStatus = 'Pending';
          }

          adData.placement = calc.placement;
          adData.durationUnit = calc.durationUnit;
          adData.durationValue = calc.durationValue;
          adData.durationDisplay = calc.durationDisplay;
          adData.targetPages = calc.targetPages;
          if (adData.type === 'sms' || calc.placement === 'sms-broadcast') {
            adData.smsRecipientsCount = calc.smsRecipientsCount;
          }
          adData.campaignCostPkr = calc.finalPrice;
          adData.budget = calc.finalPrice;
          if (calc.finalPrice > 0 && verifiedTx.escrowStatus === 'HELD') {
            adData.paymentStatus = 'Escrow';
            adData.escrowStatus = 'HELD';
            adData.escrowAmountPkr = calc.finalPrice;
          } else if (calc.finalPrice > 0) {
            // A verified manual payment is assigned to this exact campaign purchase;
            // it is not credited to the wallet or treated as a wallet escrow hold.
            adData.paymentStatus = 'Paid';
            delete adData.escrowStatus;
            delete adData.escrowAmountPkr;
          } else {
            adData.paymentStatus = 'Exempt';
            delete adData.escrowStatus;
            delete adData.escrowAmountPkr;
          }
          adData.walletTxId = verifiedTx.id;
          adData.paymentTransactionId = verifiedTx.id;
          adData.transactionRef = verifiedTx.transactionId || verifiedTx.id;
          if (idempotencyKey || verifiedTx.idempotencyKey) {
            adData.idempotencyKey = idempotencyKey || verifiedTx.idempotencyKey;
          }

          campaignCreativeCleanup = await measureCampaignStage('creative_upload', () => persistCampaignCreative(adData));
          newAd = await measureCampaignStage('campaign_insert', () => AdRepository.createAsync(adData));
          if (newAd?.id) campaignPersisted = true;
          if (!newAd || !newAd.id) {
            throw new Error('Failed to persist advertisement campaign record.');
          }
        } catch (creationErr: any) {
          if (creationErr?.persistenceOutcomeUnknown) {
            campaignPersistenceUncertain = true;
            // A timed-out Mongo insert is not proof of failure: the write can still
            // commit. Never compensate/refund a wallet debit while that outcome is unknown.
            console.error('[Ad Campaign] Wallet campaign persistence outcome is uncertain:', {
              campaignId: creationErr.campaignId,
              transactionId: verifiedTx?.id
            });
            return res.status(503).json({
              success: false,
              persistencePending: true,
              transactionId: verifiedTx?.id,
              message: 'Your campaign submission is still being processed. Please wait and check My Campaigns. Your payment is being kept safe; do not pay or submit again.'
            });
          }
          const statusCode =
            typeof creationErr?.statusCode === 'number' && creationErr.statusCode >= 400
              ? creationErr.statusCode
              : 500;
          const safeCreationMessage = statusCode >= 500
            ? 'We could not confirm your campaign submission. Your Purchase ID remains available for safe reconciliation; do not pay again.'
            : (creationErr?.message || 'Unable to create advertisement campaign.');

          if (verifiedTx.paymentMethod !== 'Wallet Balance') {
            // External/manual payments cannot be auto-refunded on a transient campaign
            // creation failure. Keep the verified Purchase ID intact for a safe retry.
            return res.status(statusCode).json({
              success: false,
              compensated: false,
              transaction: verifiedTx,
              message: `${safeCreationMessage} Your verified payment remains linked to this Purchase ID; retry campaign creation without paying again.`
            });
          }

          const compensation = await PaymentRepository.compensateAdvertisementPayment(String(verifiedTx.id), {
            authenticatedUserId: String(authUserId),
            isAdmin,
            failureReason: creationErr?.message || 'Error creating advertisement campaign after wallet deduction.',
            adIdRef: adData.id,
            adTitleRef: adData.title,
            idempotencyKey: idempotencyKey || verifiedTx.idempotencyKey,
            actorName: req.user?.name || adData.submittedByUserName || adData.clientName
          });

          const compensationConfirmed = isCampaignWalletCompensationConfirmed(compensation.transaction);
          const compensationMessage = compensationConfirmed
            ? `${safeCreationMessage} Wallet payment of PKR ${verifiedTx.amount} has been confirmed as restored.`
            : `${safeCreationMessage} Wallet restoration is NOT confirmed yet. Do not pay again; this Purchase ID requires reconciliation. ${compensation.reason || 'Please contact the administrator.'}`;

          return res.status(compensationConfirmed ? statusCode : 503).json({
            success: false,
            compensated: compensationConfirmed,
            alreadyCompensated: compensationConfirmed && compensation.alreadyCompensated,
            compensationPending: !compensationConfirmed,
            restoredAmount: compensationConfirmed ? compensation.restoredAmount : 0,
            refundReferenceId: compensationConfirmed ? compensation.refundReferenceId : undefined,
            transaction: compensation.transaction,
            message: compensationMessage,
            ...(compensation.auditPersisted === false
              ? { auditPersisted: false, auditWarning: compensation.auditWarning }
              : {})
          });
        } finally {
          if (placementLockKey) activePlacementCreationLocks.delete(placementLockKey);
        }

        const linkedPayment = await measureCampaignStage('payment_link', () => PaymentRepository.linkAdvertisement(verifiedTx.id, newAd.id, newAd.title, isExpectedDraftRef ? requestedDraftAdId : undefined));
        if (!linkedPayment || String(linkedPayment.adIdRef || '') !== String(newAd.id)) {
          return res.status(503).json({
            success: false,
            advertisement: newAd,
            message: 'Campaign was created, but its Purchase ID link could not be confirmed. Retry using the same Purchase ID; do not submit another payment.'
          });
        }

        const auditOutcome = await measureCampaignStage('audit_write', () => AuditRepository.addAfterPrimaryOperation({
          user: req.user?.name || 'Advertiser',
          role: req.user?.role || 'Advertiser',
          action: 'Ad Campaign Created',
          target: newAd.title,
          status: 'Success',
          metadata: {
            adId: newAd.id,
            walletTxId: verifiedTx.id,
            transactionId: verifiedTx.transactionId,
            amount: calc.finalPrice
          }
        }, 'POST /api/ads (wallet)'));

        try {
          const adminAdEventId = `admin-ad-pending-${newAd.id}`;
          await measureCampaignStage('notification_write', () => NotificationRepository.createAsync({
            userId: 'admin',
            forAdmin: true,
            recipientRole: 'admin',
            title: `New Ad Campaign: ${newAd.title}`,
            message: `Advertisement campaign "${newAd.title}" (${newAd.placement}, PKR ${(newAd.campaignCostPkr || newAd.budget || 0).toLocaleString()}) was created by ${req.user?.name || newAd.submittedByUserName || 'an advertiser'}. Admin review required.`,
            type: 'info',
            channel: 'in-app',
            eventId: adminAdEventId,
            idempotencyKey: adminAdEventId,
            metadata: {
              actionType: 'review_ad',
              actionLabel: 'Review Campaign',
              actionTab: 'campaign-center',
              targetId: newAd.id,
              adId: newAd.id,
              adTitle: newAd.title,
              placement: newAd.placement,
              costPkr: newAd.campaignCostPkr || newAd.budget
            }
          }, 'System - Campaign Notifications'));
        } catch (adminNotifErr) {
          console.error('[Admin Notification Ad Error]:', adminNotifErr);
        }

        if (!isAdmin && authUserId) {
          try {
            const userAdEventId = `notif-ad-submitted-${newAd.id}`;
            await measureCampaignStage('notification_write', () => NotificationRepository.createAsync({
              userId: String(authUserId),
              title: 'Campaign Submitted for Review',
              message: `Your advertisement campaign "${newAd.title}" (${newAd.placement}) has been submitted and is awaiting administrator review.`,
              type: 'info',
              channel: 'in-app',
              eventId: userAdEventId,
              idempotencyKey: userAdEventId,
              metadata: {
                actionType: 'view_campaigns',
                actionLabel: 'View My Campaigns',
                actionTab: 'campaigns',
                campaignSubTab: 'my-campaigns',
                targetId: newAd.id,
                adId: newAd.id
              }
            }, 'System - Campaign Notifications'));
          } catch (userAdErr) {
            console.error('[User Notification Ad Submit Error]:', userAdErr);
          }
        }

        return res.status(201).json({
          success: true,
          advertisement: newAd,
          ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
        });
      }

      let newAd: any;
      let adminMiniBarLockHeld = false;
      try {
        if (String(adData.placement || '') === 'top-header-mini-bar') {
          const lockKey = 'top-header-mini-bar';
          if (activePlacementCreationLocks.has(lockKey)) {
            const lockError: any = new Error('A mini-bar campaign is currently being booked. Please retry in a moment.');
            lockError.statusCode = 409;
            throw lockError;
          }
          activePlacementCreationLocks.add(lockKey);
          adminMiniBarLockHeld = true;
          await measureCampaignStage('mini_bar_capacity', () => assertMiniBarPlacementCapacity());
        }
        campaignCreativeCleanup = await measureCampaignStage('creative_upload', () => persistCampaignCreative(adData));
        newAd = await measureCampaignStage('campaign_insert', () => AdRepository.createAsync(adData));
        if (newAd?.id) campaignPersisted = true;
      } finally {
        if (adminMiniBarLockHeld) activePlacementCreationLocks.delete('top-header-mini-bar');
      }

      const auditOutcome = await measureCampaignStage('audit_write', () => AuditRepository.addAfterPrimaryOperation({
        user: req.user?.name || 'Advertiser',
        role: req.user?.role || 'Advertiser',
        action: 'Ad Campaign Created',
        target: newAd.title,
        status: 'Success'
      }, 'POST /api/ads'));

      try {
        const adminAdEventId = `admin-ad-pending-${newAd.id}`;
        await measureCampaignStage('notification_write', () => NotificationRepository.createAsync({
          userId: 'admin',
          forAdmin: true,
          recipientRole: 'admin',
          title: `New Ad Campaign: ${newAd.title}`,
          message: `Advertisement campaign "${newAd.title}" (${newAd.placement}) was created by ${req.user?.name || 'an advertiser'}.`,
          type: 'info',
          channel: 'in-app',
          eventId: adminAdEventId,
          idempotencyKey: adminAdEventId,
          metadata: {
            actionType: 'review_ad',
            actionLabel: 'Review Campaign',
            actionTab: 'campaign-center',
            targetId: newAd.id,
            adId: newAd.id,
            adTitle: newAd.title,
            placement: newAd.placement
          }
        }, 'System - Campaign Notifications'));
      } catch (adminNotifErr) {
        console.error('[Admin Notification Ad Error]:', adminNotifErr);
      }

      return res.status(201).json({
        success: true,
        advertisement: newAd,
        ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
      });
    } finally {
      if (creationLockKey) {
        activeAdCreationLocks.delete(creationLockKey);
      }
    }
  } catch (err: any) {
    console.error('[Ad Campaign] Request failed:', err);
    const statusCode = typeof err?.statusCode === 'number' && err.statusCode >= 400 ? err.statusCode : 500;
    const message = statusCode >= 500
      ? 'We could not confirm your campaign submission right now. Please check My Campaigns before retrying. If it is not listed, contact support with your Purchase ID.'
      : (err?.message || 'Unable to create advertisement campaign.');
    res.status(statusCode).json({ success: false, message });
  }
});

// 3. Administrator campaign review: capture escrow on approval or release/refund it on rejection.
adRouter.patch('/:id/review', requireAuth, async (req: any, res) => {
  try {
    const role = String(req.user?.role || '');
    const action = String(req.body?.action || '');
    const canManageAds = hasAdminPermission(role, 'advertisements.manage');
    const canManageFinance = hasAdminPermission(role, 'finance.manage');
    if (!['approve', 'refund'].includes(action)) {
      return res.status(400).json({ success: false, message: 'Review action must be approve or refund.' });
    }
    if (action === 'approve' && !canManageAds) {
      return res.status(403).json({ success: false, message: 'Advertisement management permission is required to approve campaigns.' });
    }
    if (action === 'refund' && !canManageAds && !canManageFinance) {
      return res.status(403).json({ success: false, message: 'Advertisement or Finance permission is required to reject and refund campaigns.' });
    }

    const existingAd = await AdRepository.getByIdAsync(String(req.params.id));
    if (!existingAd) return res.status(404).json({ success: false, message: 'Campaign not found.' });

    const pendingSettlement = existingAd.reviewSettlement;
    if (pendingSettlement?.state === 'PROCESSING' && pendingSettlement.action !== action) {
      return res.status(409).json({
        success: false,
        reviewSettlementPending: true,
        message: 'A previous campaign review action has an unresolved payment settlement. Retry the same action or complete finance reconciliation before choosing a different action.'
      });
    }

    // Repeated approval must never restart or extend an already-approved campaign's paid duration.
    if (action === 'approve' && existingAd.status === 'active' && existingAd.approvalStatus === 'Approved') {
      return res.json({
        success: true,
        advertisement: existingAd,
        alreadyApproved: true,
        message: 'Campaign is already approved. Its existing schedule and paid duration were preserved.'
      });
    }

    const placementLockKey = action === 'approve' ? String(existingAd.placement || '').trim() : '';
    if (placementLockKey && activePlacementCreationLocks.has(placementLockKey)) {
      return res.status(409).json({ success: false, message: 'Another campaign operation is being processed for this placement. Please retry in a moment.' });
    }
    if (placementLockKey) activePlacementCreationLocks.add(placementLockKey);

    try {
    const amount = Number(existingAd.campaignCostPkr || 0);
    const linkedPaymentId = String(existingAd.walletTxId || existingAd.paymentTransactionId || '').trim();
    const linkedPayment = linkedPaymentId ? await PaymentRepository.getByIdAsync(linkedPaymentId) : null;
    const hasLinkedPayment = Boolean(linkedPaymentId && linkedPayment);
    if (linkedPayment && (
      (!['Advertisement', 'Ad Campaign Fee'].includes(String(linkedPayment.type)) && !(linkedPayment.type === 'Wallet Deposit' && linkedPayment.campaignPurchaseSnapshot)) ||
      (linkedPayment.adIdRef && String(linkedPayment.adIdRef) !== String(existingAd.id)) ||
      (existingAd.submittedByUserId && String(linkedPayment.userId || '') !== String(existingAd.submittedByUserId)) ||
      Number(linkedPayment.escrowAmount ?? linkedPayment.amount) !== amount
    )) {
      return res.status(409).json({
        success: false,
        message: 'The linked payment does not match this campaign, owner or purchase amount. Finance reconciliation is required.'
      });
    }
    const hasWalletEscrow = Boolean(linkedPayment?.escrowStatus === 'HELD' && existingAd.escrowStatus === 'HELD');
    const hasPrepaidCampaignCredit = existingAd.paymentStatus === 'Subscription Credit';
    if (action === 'approve' && amount > 0 && !hasPrepaidCampaignCredit &&
      !['Paid', 'Escrow'].includes(String(existingAd.paymentStatus || ''))) {
      return res.status(409).json({
        success: false,
        message: 'Campaign payment must be verified before content approval. Please complete the linked Purchase ID payment first.'
      });
    }
    if (action === 'approve' && existingAd.paymentStatus === 'Escrow' && !hasLinkedPayment) {
      return res.status(409).json({
        success: false,
        message: 'Campaign wallet escrow transaction is missing. Approval is blocked until finance reconciliation is complete.'
      });
    }
    // Resolve placement capacity before settling escrow. If the requested window is full,
    // queue the campaign at the earliest available slot instead of publishing over capacity.
    let approvedSchedule: { startAt: string; endAt: string; wasRescheduled: boolean } | null = null;
    if (action === 'approve') {
      const pricing = await PricingRepository.get();
      const placementOptions = pricing?.campaignCustomizationConfig?.placementOptions;
      const placementOption = Array.isArray(placementOptions)
        ? placementOptions.find((option: any) => String(option?.id || '') === String(existingAd.placement || ''))
        : undefined;
      const maxConcurrentSlots = Number(placementOption?.maxConcurrentSlots ?? 1);
      const allAds = await AdRepository.getAllAsync(undefined, { includeCreativeImage: false });
      approvedSchedule = resolveCampaignSchedule({ ads: allAds, campaign: existingAd, maxConcurrentSlots, now: new Date() });
    }

    let settlement: any = null;
    const settlementRequired = Boolean(hasLinkedPayment && existingAd.paymentStatus !== 'Exempt' && amount > 0);
    const reviewOperation = settlementRequired ? {
      state: 'PROCESSING',
      action,
      paymentId: linkedPaymentId,
      requestedBy: req.user?.name || role || 'Administrator',
      requestedAt: new Date().toISOString(),
      reason: typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 1000) : undefined
    } : null;

    // Persist a durable review intent before moving escrow. If the process stops after
    // settlement but before the final campaign update, the pending marker remains visible
    // to administrators and the same action can be retried idempotently.
    if (reviewOperation) {
      const marked = await AdRepository.claimReviewSettlementAsync(String(req.params.id), reviewOperation);
      if (!marked) {
        return res.status(409).json({
          success: false,
          reviewSettlementPending: true,
          message: 'Another campaign review settlement is already being processed. Do not repeat the action yet; retry after the current settlement finishes or its recovery window expires.'
        });
      }
    }

    if (settlementRequired) {
      try {
        settlement = await PaymentRepository.resolveAdvertisementEscrow(
          linkedPaymentId,
          action as 'approve' | 'refund',
          req.user?.name || role || 'Administrator',
          role || 'Admin',
          typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 1000) : undefined
        );
      } catch (settlementError: any) {
        console.error('[Campaign Review] Escrow settlement result requires same-action reconciliation:', {
          campaignId: String(req.params.id),
          action,
          paymentId: linkedPaymentId,
          errorName: String(settlementError?.name || 'Error')
        });
        return res.status(503).json({
          success: false,
          reviewSettlementPending: true,
          message: 'The campaign payment settlement could not be confirmed. Do not make another payment or choose a different review action. Retry this same action or contact finance with the campaign ID.'
        });
      }
    } else if (action === 'refund' && existingAd.paymentStatus === 'Paid' && amount > 0) {
      return res.status(409).json({
        success: false,
        message: 'This paid campaign has no linked wallet transaction. Refund was not attempted; finance reconciliation is required.'
      });
    }

    const now = new Date();
    const timestamp = now.toISOString().replace('T', ' ').substring(0, 16);
    const scheduledForLater = Boolean(approvedSchedule && Date.parse(approvedSchedule.startAt) > now.getTime());
    let updates: Record<string, any>;
    if (action === 'approve') {
      if (!approvedSchedule) {
        throw new Error('Campaign schedule could not be allocated safely. No payment settlement was attempted.');
      }
      updates = {
        status: 'active',
        approvalStatus: 'Approved',
        paymentStatus: amount > 0 && hasLinkedPayment && existingAd.paymentStatus !== 'Exempt' ? 'Paid' : amount <= 0 && existingAd.paymentStatus === 'Escrow' ? 'Exempt' : existingAd.paymentStatus,
        escrowStatus: hasWalletEscrow && amount > 0 ? 'CAPTURED' : existingAd.escrowStatus,
        approvedAt: timestamp,
        approvedBy: req.user?.name || 'Admin',
        scheduledStartAt: approvedSchedule.startAt,
        // Paid duration begins at the allocated slot, including when capacity requires queuing.
        scheduledEndAt: approvedSchedule.endAt,
        rejectionReason: undefined,
        ...(reviewOperation ? { reviewSettlement: {
          ...reviewOperation,
          state: 'COMPLETED',
          completedAt: new Date().toISOString(),
          settlementReferenceId: settlement?.refundReferenceId || settlement?.transaction?.id || undefined
        } } : {})
      };
    } else {
      updates = {
        status: 'rejected',
        approvalStatus: 'Rejected',
        paymentStatus: settlement?.refundReferenceId ? 'Refunded' : amount <= 0 && existingAd.paymentStatus === 'Escrow' ? 'Exempt' : existingAd.paymentStatus,
        escrowStatus: hasWalletEscrow && amount > 0 ? 'RELEASED' : existingAd.escrowStatus,
        rejectionReason: typeof req.body?.reason === 'string' && req.body.reason.trim()
          ? req.body.reason.trim().slice(0, 1000)
          : 'Rejected by administrator',
        rejectedAt: timestamp,
        ...(reviewOperation ? { reviewSettlement: {
          ...reviewOperation,
          state: 'COMPLETED',
          completedAt: new Date().toISOString(),
          settlementReferenceId: settlement?.refundReferenceId || settlement?.transaction?.id || undefined
        } } : {})
      };
    }

    let updated: any = null;
    try {
      updated = await AdRepository.updateAsync(String(req.params.id), updates);
    } catch (updateError: any) {
      if (settlement) {
        console.error('[Campaign Review] Payment settled but campaign finalization is pending reconciliation:', {
          campaignId: String(req.params.id),
          action,
          paymentId: linkedPaymentId,
          errorName: String(updateError?.name || 'Error')
        });
        return res.status(503).json({
          success: false,
          settlementConfirmed: true,
          reviewSettlementPending: true,
          transaction: settlement.transaction,
          refundReferenceId: settlement.refundReferenceId,
          message: 'Payment settlement was confirmed, but the campaign status update is pending. Do not pay again. Retry the same review action or contact finance with this campaign ID.'
        });
      }
      throw updateError;
    }
    if (!updated) {
      return res.status(settlement ? 503 : 404).json({
        success: false,
        settlementConfirmed: Boolean(settlement),
        reviewSettlementPending: Boolean(settlement),
        transaction: settlement?.transaction,
        refundReferenceId: settlement?.refundReferenceId,
        message: settlement
          ? 'Payment settlement was confirmed, but campaign status update is pending. Do not pay again; retry the same review action or contact finance.'
          : 'Campaign could not be updated.'
      });
    }
    if (action === 'refund' && existingAd.subscriptionCreditRedemption && !existingAd.subscriptionCreditRedemption.creditRestoredAt) {
      const redemption = existingAd.subscriptionCreditRedemption;
      const restored = await SubscriptionUsageRepository.restoreCampaignCredit(
        String(existingAd.submittedByUserId || ''), String(redemption.placement || ''),
        Number(redemption.durationHours), String(redemption.idempotencyKey || ''), Number(redemption.smsRecipientsCount || 0)
      ).catch(() => false);
      if (!restored) {
        return res.status(503).json({ success: false, advertisement: updated, creditRestored: false,
          message: 'Campaign was rejected, but its subscription credit restoration needs administrator reconciliation.' });
      }
      updated = await AdRepository.updateAsync(String(req.params.id), {
        subscriptionCreditRedemption: { ...redemption, creditRestoredAt: new Date().toISOString() }
      }) || updated;
    }
    if (updated.submittedByUserId) {
      try {
        const isApproved = action === 'approve';
        const eventAt = isApproved ? updated.approvedAt || updated.updatedAt || timestamp : updated.rejectedAt || updated.updatedAt || timestamp;
        const eventId = `notif-campaign-review-${updated.id}-${action}-${eventAt}`;
        await NotificationRepository.createAsync({
          userId: String(updated.submittedByUserId),
          title: isApproved ? 'Campaign Approved' : 'Campaign Rejected',
          message: isApproved
            ? approvedSchedule?.wasRescheduled
              ? `Your campaign "${updated.title}" has been approved and queued because its placement was full. It is scheduled to start at ${updated.scheduledStartAt}.`
              : scheduledForLater
                ? `Your campaign "${updated.title}" has been approved and is scheduled to start at ${updated.scheduledStartAt}.`
                : `Your campaign "${updated.title}" has been approved and is now live.`
            : `Your campaign "${updated.title}" was rejected. Reason: ${updated.rejectionReason || 'Please review the campaign details and contact support if needed.'}${settlement?.refundReferenceId ? ` Verified payment of PKR ${amount.toLocaleString()} has been released to your wallet.` : ''}`,
          type: isApproved ? 'success' : 'warning', channel: 'in-app', eventId, idempotencyKey: eventId,
          metadata: {
            campaignId: updated.id,
            adId: updated.id,
            action,
            status: updated.status,
            approvalStatus: updated.approvalStatus,
            paymentStatus: updated.paymentStatus,
            scheduledStartAt: updated.scheduledStartAt,
            scheduledEndAt: updated.scheduledEndAt,
            rejectionReason: updated.rejectionReason,
            actionType: 'view_campaigns',
            actionLabel: isApproved ? 'View Live Campaign' : 'View Campaigns',
            actionTab: 'campaigns',
            campaignSubTab: 'my-campaigns',
            targetId: updated.id
          }
        }, 'System - Campaign Review');
      } catch (notificationError) { console.error('[Campaign Review Notification] Failed to notify advertiser:', notificationError); }
    }

    return res.json({
      success: true,
      advertisement: updated,
      transaction: settlement?.transaction,
      refundReferenceId: settlement?.refundReferenceId,
      alreadySettled: settlement?.alreadySettled === true,
      queuedForSlot: action === 'approve' && approvedSchedule?.wasRescheduled === true,
      scheduledForLater,
      message: action === 'approve'
        ? approvedSchedule?.wasRescheduled
          ? `Campaign approved and queued for the next available ${existingAd.placement} slot (${approvedSchedule.startAt}).`
          : scheduledForLater
            ? `Campaign approved and scheduled to start at ${approvedSchedule?.startAt}.`
            : 'Campaign approved and is now live.'
        : settlement?.refundReferenceId
          ? 'Campaign rejected and wallet funds refunded.'
          : 'Campaign rejected.'
    });
    } finally {
      if (placementLockKey) activePlacementCreationLocks.delete(placementLockKey);
    }
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message || 'Campaign review failed.' });
  }
});

// 4. Update Advertisement
adRouter.put('/:id', requireAuth, async (req: any, res) => {
  let campaignCreativeCleanup: (() => Promise<void>) | null = null;
  let campaignUpdated = false;
  let campaignUpdateUncertain = false;
  res.once('finish', () => {
    if (!campaignCreativeCleanup || campaignUpdated || campaignUpdateUncertain) return;
    void campaignCreativeCleanup().catch((cleanupError) => {
      console.error('[Ad Campaign] Updated creative cleanup requires reconciliation:', cleanupError?.message || cleanupError);
    });
  });
  try {
    const role = String(req.user?.role || '');
    const canManageAds = hasAdminPermission(role, 'advertisements.manage');
    const canManageFinance = hasAdminPermission(role, 'finance.manage');
    if (!canManageAds && !canManageFinance) {
      return res.status(403).json({ success: false, message: 'Access denied: Advertisement or Finance permission required.' });
    }

    const existingAd = await AdRepository.getByIdAsync(req.params.id);
    if (!existingAd) {
      return res.status(404).json({ success: false, message: 'Ad not found.' });
    }

    const rawBody = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? { ...req.body } : {};
    if (typeof rawBody.imageUrl === 'string' && /^(?:https?:\/\/[^/]+)?\/api\/ads\/[^/]+\/creative(?:\?|$)/i.test(rawBody.imageUrl.trim())) {
      delete rawBody.imageUrl;
    }
    const updates = rawBody;
    // Storage and review metadata are server-owned; clients cannot nominate assets for deletion.
    delete updates.reviewSettlement;
    delete updates.campaignCreativePublicId;
    delete updates.campaignCreativeCloudName;
    delete updates.campaignCreativeManaged;
    // Compare only actual changes. Admin campaign records can legitimately carry a
    // legacy/manual "Paid" label without a wallet Purchase ID; creative-only edits
    // (for example, correcting the title) must not be blocked by finance validation.
    const changedFields = Object.keys(updates).filter(
      (key) => key !== 'updatedAt' && key !== 'isOwnedByCurrentUser' && JSON.stringify((existingAd as any)[key]) !== JSON.stringify(updates[key])
    );
    const financeOrLifecycleFieldsWithoutVerifiedPurchase = new Set([
      'walletTxId', 'paymentTransactionId', 'transactionRef', 'paymentStatus',
      'campaignCostPkr', 'budget', 'type', 'placement', 'durationUnit',
      'durationValue', 'durationDisplay', 'durationPresetId', 'selectedDurationId',
      'targetPages', 'smsRecipientsCount', 'status', 'approvalStatus', 'escrowStatus'
    ]);
    if (existingAd.subscriptionCreditRedemption && (
      (Object.prototype.hasOwnProperty.call(updates, 'placement') && updates.placement !== existingAd.placement) ||
      (Object.prototype.hasOwnProperty.call(updates, 'durationUnit') && updates.durationUnit !== existingAd.durationUnit) ||
      (Object.prototype.hasOwnProperty.call(updates, 'durationValue') && Number(updates.durationValue) !== Number(existingAd.durationValue)) ||
      Object.prototype.hasOwnProperty.call(updates, 'subscriptionCreditRedemption') ||
      (Object.prototype.hasOwnProperty.call(updates, 'paymentStatus') && updates.paymentStatus !== existingAd.paymentStatus)
    )) {
      return res.status(409).json({
        success: false,
        message: 'Subscription-credit campaign placement, duration and redemption record are locked. Use the dedicated review action for approval or rejection.'
      });
    }
    const linkedPaidTransaction = existingAd.paymentTransactionId
      ? await PaymentRepository.getByIdAsync(String(existingAd.paymentTransactionId))
      : existingAd.walletTxId
        ? await PaymentRepository.getByIdAsync(String(existingAd.walletTxId))
        : null;
    const hasPaidPurchaseRecord = Number(existingAd.campaignCostPkr || 0) > 0 &&
      ['Paid', 'Escrow', 'Refunded'].includes(String(existingAd.paymentStatus || ''));
    const paidPurchaseSelectionLocked = Boolean(
      Number(existingAd.campaignCostPkr || 0) > 0 &&
      (linkedPaidTransaction || hasPaidPurchaseRecord)
    );
    if (
      hasPaidPurchaseRecord &&
      !linkedPaidTransaction &&
      changedFields.some((key) => financeOrLifecycleFieldsWithoutVerifiedPurchase.has(key))
    ) {
      return res.status(409).json({
        success: false,
        message: 'This campaign has a paid financial status but its Purchase ID cannot be verified. Payment, package, approval and escrow changes are blocked until finance reconciliation; title and creative-only edits are allowed.'
      });
    }
    if (paidPurchaseSelectionLocked && (
      (Object.prototype.hasOwnProperty.call(updates, 'walletTxId') && updates.walletTxId !== existingAd.walletTxId) ||
      (Object.prototype.hasOwnProperty.call(updates, 'paymentTransactionId') && updates.paymentTransactionId !== existingAd.paymentTransactionId) ||
      (Object.prototype.hasOwnProperty.call(updates, 'transactionRef') && updates.transactionRef !== existingAd.transactionRef) ||
      (Object.prototype.hasOwnProperty.call(updates, 'paymentStatus') && updates.paymentStatus !== existingAd.paymentStatus) ||
      (Object.prototype.hasOwnProperty.call(updates, 'type') && updates.type !== existingAd.type) ||
      (Object.prototype.hasOwnProperty.call(updates, 'placement') && updates.placement !== existingAd.placement) ||
      (Object.prototype.hasOwnProperty.call(updates, 'durationUnit') && updates.durationUnit !== existingAd.durationUnit) ||
      (Object.prototype.hasOwnProperty.call(updates, 'durationValue') && Number(updates.durationValue) !== Number(existingAd.durationValue)) ||
      (Object.prototype.hasOwnProperty.call(updates, 'durationDisplay') && updates.durationDisplay !== existingAd.durationDisplay) ||
      (Object.prototype.hasOwnProperty.call(updates, 'durationPresetId') && updates.durationPresetId !== existingAd.durationPresetId) ||
      (Object.prototype.hasOwnProperty.call(updates, 'selectedDurationId') && updates.selectedDurationId !== existingAd.selectedDurationId) ||
      (Object.prototype.hasOwnProperty.call(updates, 'campaignCostPkr') && Number(updates.campaignCostPkr) !== Number(existingAd.campaignCostPkr)) ||
      (Object.prototype.hasOwnProperty.call(updates, 'budget') && Number(updates.budget) !== Number(existingAd.budget)) ||
      (Object.prototype.hasOwnProperty.call(updates, 'smsRecipientsCount') && Number(updates.smsRecipientsCount) !== Number(existingAd.smsRecipientsCount)) ||
      (Object.prototype.hasOwnProperty.call(updates, 'targetPages') && JSON.stringify(updates.targetPages) !== JSON.stringify(existingAd.targetPages))
    )) {
      return res.status(409).json({
        success: false,
        message: 'This paid Purchase ID has locked its placement, duration, audience and price. Create a new purchase to change these selections.'
      });
    }
    if (
      existingAd.paymentStatus === 'Escrow' &&
      (['active', 'rejected'].includes(String(updates.status || '')) ||
        ['Approved', 'Rejected'].includes(String(updates.approvalStatus || '')) ||
        (Object.prototype.hasOwnProperty.call(updates, 'paymentStatus') && updates.paymentStatus !== 'Escrow') ||
        (Object.prototype.hasOwnProperty.call(updates, 'campaignCostPkr') && Number(updates.campaignCostPkr) !== Number(existingAd.campaignCostPkr)) ||
        (Object.prototype.hasOwnProperty.call(updates, 'walletTxId') && updates.walletTxId !== existingAd.walletTxId) ||
        (Object.prototype.hasOwnProperty.call(updates, 'paymentTransactionId') && updates.paymentTransactionId !== existingAd.paymentTransactionId))
    ) {
      return res.status(409).json({
        success: false,
        message: 'Campaign funds are held in escrow. Use the dedicated Approve or Reject & Refund action to settle the wallet safely.'
      });
    }
    if (
      (existingAd.walletTxId || existingAd.paymentTransactionId) &&
      ((updates.status === 'rejected' && existingAd.status !== 'rejected') ||
        (updates.approvalStatus === 'Rejected' && existingAd.approvalStatus !== 'Rejected') ||
        (updates.paymentStatus === 'Refunded' && existingAd.paymentStatus !== 'Refunded') ||
        (existingAd.approvalStatus === 'Pending' && (updates.status === 'active' || updates.approvalStatus === 'Approved')) ||
        (Object.prototype.hasOwnProperty.call(updates, 'escrowStatus') && updates.escrowStatus !== existingAd.escrowStatus) ||
        (Object.prototype.hasOwnProperty.call(updates, 'walletTxId') && updates.walletTxId !== existingAd.walletTxId) ||
        (Object.prototype.hasOwnProperty.call(updates, 'paymentTransactionId') && updates.paymentTransactionId !== existingAd.paymentTransactionId))
    ) {
      return res.status(409).json({
        success: false,
        message: 'Wallet-backed campaign approval, rejection, and refunds must use the dedicated review action so escrow cannot be bypassed.'
      });
    }
    // updatedAt is server-managed by the repository and must never be trusted from the client.
    const isFullAdmin = role === 'Admin' || role === 'Super Admin';

    // Only fields used by the existing campaign-operation and creative UI are editable
    // by Advertisement Managers. Identity, ownership, payment references and unknown
    // properties remain immutable for delegated roles.
    const advertisementEditableFields = new Set([
      'title', 'type', 'placement', 'status', 'approvalStatus', 'targetPages',
      'durationUnit', 'durationValue', 'durationDisplay', 'scheduledStartAt',
      'scheduledEndAt', 'approvedAt', 'rejectionReason', 'rejectedAt',
      'headline', 'bodyText', 'imageUrl', 'ctaText', 'ctaUrl', 'badgeText',
      'theme', 'dismissable', 'autoCloseDelay', 'smsSenderId', 'smsAudience',
      'impressions', 'clicks'
    ]);
    const financeWaiverFields = new Set(['paymentStatus', 'campaignCostPkr']);

    // Apply only fields that actually changed against the authoritative stored
    // campaign. Admin edit forms submit a complete campaign object; forwarding that
    // entire object can rewrite payment/escrow metadata or stale legacy fields.
    let safeUpdates: Record<string, any> = Object.fromEntries(
      changedFields.map((key) => [key, updates[key]])
    );
    delete safeUpdates.isOwnedByCurrentUser;
    delete safeUpdates.updatedAt;
    if (!isFullAdmin) {
      const unsupportedFields = changedFields.filter((key) =>
        canManageAds
          ? !advertisementEditableFields.has(key) && !(canManageFinance && financeWaiverFields.has(key))
          : !financeWaiverFields.has(key)
      );

      if (unsupportedFields.length > 0) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: One or more campaign fields are not editable with this role.'
        });
      }

      const changedFinanceFields = changedFields.filter((key) => financeWaiverFields.has(key));
      if (changedFinanceFields.length > 0) {
        if (!canManageFinance) {
          return res.status(403).json({
            success: false,
            message: 'Access denied: Finance permission is required to waive campaign fees.'
          });
        }
        if (updates.paymentStatus !== 'Exempt' || Number(updates.campaignCostPkr) !== 0) {
          return res.status(403).json({
            success: false,
            message: 'Finance Managers may only apply the approved fee-waiver action (Exempt / PKR 0).'
          });
        }
      }

      if (changedFields.length > 0 && !canManageAds && changedFinanceFields.length === 0) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: Advertisement management permission is required for campaign operations.'
        });
      }

      // Never pass unchanged client-supplied fields to the repository. This prevents
      // full-object UI payloads from writing protected ownership/payment metadata.
      safeUpdates = Object.fromEntries(changedFields.map((key) => [key, updates[key]]));
      delete safeUpdates.isOwnedByCurrentUser;
      delete safeUpdates.updatedAt;
    }

    const effectivePlacement = String(safeUpdates.placement ?? existingAd.placement ?? '');
    if (effectivePlacement === 'top-header-mini-bar') {
      const destination = typeof safeUpdates.ctaUrl === 'string'
        ? safeUpdates.ctaUrl.trim()
        : String(existingAd.ctaUrl || '').trim();
      const destinationLower = destination.toLowerCase();
      if (destination && !(destinationLower.startsWith('https://') || destinationLower.startsWith('http://') || destination.startsWith('#'))) {
        return res.status(400).json({ success: false, message: 'Mini Bar destination must be a valid http(s) URL or an internal # route.' });
      }
      safeUpdates.imageUrl = '';
      delete safeUpdates.image;
      delete safeUpdates.imageData;
      delete safeUpdates.imageBase64;
      delete safeUpdates.creativeImage;
      if (Object.prototype.hasOwnProperty.call(safeUpdates, 'headline')) {
        safeUpdates.headline = String(safeUpdates.headline ?? '').trim();
      }
      if (Object.prototype.hasOwnProperty.call(safeUpdates, 'bodyText')) {
        safeUpdates.bodyText = String(safeUpdates.bodyText ?? '').trim();
      }
      safeUpdates.ctaUrl = destination || '';
      if (!destination) {
        safeUpdates.ctaText = '';
      } else if (Object.prototype.hasOwnProperty.call(safeUpdates, 'ctaText')) {
        safeUpdates.ctaText = String(safeUpdates.ctaText ?? '').trim() || 'Click Now';
      }
    }

    await enforceConfiguredCampaignTextLimits(safeUpdates, Object.keys(safeUpdates));

    const incomingImageWasChanged = Object.prototype.hasOwnProperty.call(safeUpdates, 'imageUrl') &&
      String(safeUpdates.imageUrl || '').trim() !== String(existingAd.imageUrl || '').trim();
    if (incomingImageWasChanged && !String(safeUpdates.imageUrl || '').trim().startsWith('data:')) {
      delete safeUpdates.campaignCreativePublicId;
      delete safeUpdates.campaignCreativeCloudName;
      delete safeUpdates.campaignCreativeManaged;
    }

    if (effectivePlacement !== 'top-header-mini-bar') {
      // Offload inline base64 creative images to Cloudinary before Mongo persistence so
      // admin campaign edits cannot write multi-megabyte data URIs into MongoDB.
      campaignCreativeCleanup = await persistCampaignCreative(safeUpdates);
      delete safeUpdates.image;
      delete safeUpdates.imageData;
      delete safeUpdates.imageBase64;
      delete safeUpdates.creativeImage;
    }

    let updated: any = null;
    try {
      updated = await AdRepository.updateAsync(req.params.id, safeUpdates);
    } catch (updateErr: any) {
      if (updateErr?.name === 'MongoNetworkTimeoutError') {
        campaignUpdateUncertain = true;
      }
      throw updateErr;
    }
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Ad not found.' });
    }
    campaignUpdated = true;

    const previousCreativePublicId = String(existingAd.campaignCreativePublicId || '').trim();
    const currentCreativePublicId = String(updated.campaignCreativePublicId || '').trim();
    if (previousCreativePublicId && previousCreativePublicId !== currentCreativePublicId) {
      const removed = await deleteManagedCampaignCreative(
        previousCreativePublicId,
        String(existingAd.campaignCreativeCloudName || '')
      ).catch(() => false);
      if (!removed) {
        console.warn('[Ad Campaign] Previous managed creative cleanup was not confirmed after update:', String(existingAd.id));
      }
    }

    res.json({ success: true, advertisement: updated });
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message || 'Error updating advertisement' });
  }
});

// 4. Delete Advertisement
adRouter.delete('/:id', requireAuth, async (req: any, res) => {
  try {
    const user = req.user;
    const authUserId = user?.userId || user?.id ? String(user.userId || user.id).trim() : '';
    if (!user || !authUserId) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }

    const canManageAds =
      user.role === 'Admin' ||
      user.role === 'Super Admin' ||
      Boolean(hasAdminPermission(user.role, 'advertisements.manage'));

    const existingAd = await AdRepository.getByIdAsync(req.params.id);
    if (!existingAd) {
      return res.status(404).json({ success: false, message: 'Ad not found.' });
    }

    // Authorize ownership before any credit restoration or lifecycle mutation.
    if (!canManageAds) {
      if (!existingAd.submittedByUserId || String(existingAd.submittedByUserId) !== authUserId) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: You can only delete your own advertisement campaigns.'
        });
      }
    }

    const redemption = existingAd.subscriptionCreditRedemption;
    const pendingSubscriptionCredit = Boolean(
      redemption &&
      existingAd.approvalStatus === 'Pending' &&
      !redemption.creditRestoredAt
    );
    const hasWalletPayment = Boolean(existingAd.walletTxId || existingAd.paymentTransactionId);

    // Advertiser withdrawal of a pending subscription-credit campaign is safe:
    // restore the exact redeemed credit first, then mark it withdrawn and delete.
    // The repository operation marker makes retries idempotent, so a failed
    // delete/retry cannot add the same credit twice.
    if (pendingSubscriptionCredit && !hasWalletPayment && existingAd.paymentStatus === 'Subscription Credit') {
      const restored = await SubscriptionUsageRepository.restoreCampaignCredit(
        String(existingAd.submittedByUserId || ''),
        String(redemption.placement || ''),
        Number(redemption.durationHours),
        String(redemption.idempotencyKey || ''),
        Number(redemption.smsRecipientsCount || 0)
      ).catch(() => false);

      if (!restored) {
        return res.status(503).json({
          success: false,
          creditRestored: false,
          message: 'Campaign credit could not be safely restored. Campaign was not deleted; administrator reconciliation is required.'
        });
      }

      const withdrawnAt = new Date().toISOString();
      const updated = await AdRepository.updateAsync(String(existingAd.id), {
        status: 'rejected',
        approvalStatus: 'Rejected',
        rejectionReason: 'Withdrawn by advertiser before review',
        rejectedAt: withdrawnAt,
        subscriptionCreditRedemption: {
          ...redemption,
          creditRestoredAt: redemption.creditRestoredAt || withdrawnAt
        }
      });
      if (!updated) {
        return res.status(503).json({
          success: false,
          creditRestored: true,
          message: 'Credit was safely restored, but campaign withdrawal could not be saved. Please retry; the credit will not be restored twice.'
        });
      }
    } else if (
      existingAd.paymentStatus === 'Escrow' ||
      (hasWalletPayment && existingAd.approvalStatus === 'Pending') ||
      (pendingSubscriptionCredit && !redemption.creditRestoredAt)
    ) {
      return res.status(409).json({
        success: false,
        message: 'This wallet-backed campaign is awaiting administrator review. Please use Reject & Refund to release its escrow before deleting it.'
      });
    }

    const deleted = await AdRepository.deleteAsync(req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Ad not found.' });
    }
    const managedPublicId = String(existingAd.campaignCreativePublicId || '').trim();
    if (managedPublicId) {
      const deletedCreative = await deleteManagedCampaignCreative(
        managedPublicId,
        String(existingAd.campaignCreativeCloudName || '')
      ).catch(() => false);
      if (!deletedCreative) {
        console.warn('[Ad Campaign] Managed creative cleanup was not confirmed after campaign deletion:', String(existingAd.id));
      }
    }
    res.json({ success: true, message: 'Advertisement deleted.' });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error deleting advertisement' });
  }
});

// 5. Track Click (Server-authoritative CPC billing against advertiser wallet)
adRouter.post('/:id/click', authMiddleware, async (req: any, res) => {
  try {
    const idempotencyKey = req.body?.idempotencyKey || (req.headers['x-idempotency-key'] as string);
    const updated = await AdRepository.trackClickAsync(req.params.id, {
      idempotencyKey,
      authUser: req.user
    });
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Ad campaign not found' });
    }
    res.json({ success: true, advertisement: updated });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message || 'Failed to record ad click' });
  }
});

// 6. Track Impression (Server-authoritative CPM billing against advertiser wallet)
adRouter.post('/:id/impression', authMiddleware, async (req: any, res) => {
  try {
    const idempotencyKey = req.body?.idempotencyKey || (req.headers['x-idempotency-key'] as string);
    const updated = await AdRepository.trackImpressionAsync(req.params.id, {
      idempotencyKey,
      authUser: req.user
    });
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Ad campaign not found' });
    }
    res.json({ success: true, advertisement: updated });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message || 'Failed to record ad impression' });
  }
});