import { Router } from 'express';
import {
  PaymentRepository,
  AuditRepository,
  FeatureFlagsRepository,
  UserRepository,
  PricingRepository,
  JobRepository,
  PaymentSettingsRepository,
  NotificationRepository,
  MongoDuplicateTransactionError,
  TransactionIndexInitializationError,
  InvalidIdempotencyKeyError,
  normalizeIdempotencyKey
} from '../db/repositories';
import type { PublicPaymentSettings, PublicPaymentMethodConfig, CustomProofField } from '../../src/types/adminPayment';
import { Database } from '../db/database';
import { requireAdminPermission, requireAuth } from '../auth/authManager';
import { resolveSubscriptionPackage } from '../services/subscriptionEntitlements';
import { deliverChannelMessageWithDetails } from '../services/communicationDeliveryService';
import { getTransactionalMessageConfig, sendConfiguredTransactionalEvent } from '../services/transactionalMessageService';
import { triggerUnifiedEvent } from '../services/unifiedNotificationScheduler';

export const transactionRouter = Router();

// Lightweight in-memory concurrency locks to prevent per-user wallet double-spend and concurrent transaction verification races
const activeUserTransactionLocks = new Set<string>();
const activeTransactionVerificationLocks = new Set<string>();

type WalletMutationState =
  | 'NONE'
  | 'DEDUCTING'
  | 'DEDUCTED'
  | 'ROLLING_BACK'
  | 'ROLLED_BACK'
  | 'ROLLBACK_FAILED'
  | 'UNCERTAIN';

const UNCERTAIN_OR_ACTIVE_WALLET_STATES = new Set<WalletMutationState>([
  'DEDUCTING',
  'DEDUCTED',
  'ROLLING_BACK',
  'ROLLBACK_FAILED',
  'UNCERTAIN'
]);

function isTransactionWalletStateLocked(tx: any): boolean {
  if (!tx) return false;
  const state = String(tx.walletMutationState || '') as WalletMutationState;
  return UNCERTAIN_OR_ACTIVE_WALLET_STATES.has(state);
}

function canSafelyMarkTransactionFailed(state: WalletMutationState): boolean {
  return state === 'NONE' || state === 'ROLLED_BACK';
}

async function persistTransactionState(
  txId: string,
  updates: Record<string, any>,
  verifyField?: { key: string; expected: any }
): Promise<any> {
  const updated = await PaymentRepository.updateAsync(txId, updates);
  if (!updated) {
    throw new Error(`Transaction ${txId} not found in storage.`);
  }

  if (verifyField) {
    const reloaded = await PaymentRepository.getByIdAsync(txId);
    if (!reloaded || reloaded[verifyField.key] !== verifyField.expected) {
      throw new Error(`Failed to persist durable transaction state (${verifyField.key}=${String(verifyField.expected)}).`);
    }
    return reloaded;
  }

  return updated;
}

function isDuplicateTransactionError(err: any): boolean {
  return Boolean(
    err instanceof MongoDuplicateTransactionError ||
    err?.code === 11000 ||
    err?.code === '11000'
  );
}

function isIndexReadinessError(err: any): boolean {
  return Boolean(
    err instanceof TransactionIndexInitializationError ||
    err?.code === 'TRANSACTION_INDEX_NOT_READY'
  );
}

function isInvalidIdempotencyKeyError(err: any): boolean {
  return Boolean(
    err instanceof InvalidIdempotencyKeyError ||
    err?.code === 'INVALID_IDEMPOTENCY_KEY'
  );
}

function sendSafeTransactionError(res: any, err: any, fallbackMessage: string) {
  if (isInvalidIdempotencyKeyError(err)) {
    return res.status(400).json({
      success: false,
      message: err?.message || 'Invalid idempotencyKey.'
    });
  }
  if (isDuplicateTransactionError(err)) {
    return res.status(409).json({
      success: false,
      message: 'A transaction with this payment reference or idempotency key has already been recorded.'
    });
  }
  if (isIndexReadinessError(err)) {
    return res.status(503).json({
      success: false,
      message: 'Transaction storage is temporarily not ready. Please try again shortly; no new payment was submitted.'
    });
  }
  if (typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 500) {
    return res.status(err.statusCode).json({
      success: false,
      message: typeof err?.message === 'string' ? err.message : fallbackMessage
    });
  }
  const rawMessage = typeof err?.message === 'string' ? err.message : '';
  const safeMessage =
    rawMessage && !/mongodb|e11000|keyvalue|duplicate key/i.test(rawMessage)
      ? rawMessage
      : fallbackMessage;
  return res.status(500).json({ success: false, message: safeMessage });
}

// 1. Get transactions (all for admin, or scoped to authenticated user)
transactionRouter.get('/', requireAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const adminRoles = ['Super Admin', 'Admin', 'Payment Manager', 'Finance Manager'];
    const isAdmin = user && adminRoles.includes(user.role);

    let targetUserId: string | undefined;
    if (isAdmin) {
      const { userId } = req.query as Record<string, string>;
      targetUserId = userId;
    } else {
      targetUserId = user.userId || user.id;
    }

    const txs = await PaymentRepository.getAllAsync(targetUserId, { includeProofScreenshot: false });
    res.json({ success: true, transactions: txs });
  } catch (err: any) {
    return sendSafeTransactionError(res, err, 'Error fetching transactions');
  }
});

// 1b. Fetch individual transaction receipt screenshot on demand (owner or authorized finance/admin only)
transactionRouter.get('/:id/proof', requireAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const adminRoles = ['Super Admin', 'Admin', 'Payment Manager', 'Finance Manager'];
    const isAdmin = Boolean(user && adminRoles.includes(user.role));
    const authUserId = String(user?.userId || user?.id || '').trim();

    const tx = await PaymentRepository.getByIdAsync(String(req.params.id));
    if (!tx) {
      return res.status(404).json({ success: false, message: 'Transaction not found.' });
    }
    if (!isAdmin && String(tx.userId || '') !== authUserId) {
      return res.status(403).json({ success: false, message: 'Forbidden: Cannot access another user payment proof.' });
    }

    return res.json({
      success: true,
      id: tx.id,
      proofScreenshotUrl: tx.proofScreenshotUrl || null
    });
  } catch (err: any) {
    return sendSafeTransactionError(res, err, 'Error fetching payment proof');
  }
});

function resolvePaymentMethod(
  rawMethod: string,
  settings: PublicPaymentSettings
): { method?: PublicPaymentMethodConfig; error?: string } {
  if (!rawMethod || typeof rawMethod !== 'string') {
    return { error: 'Payment method is required.' };
  }

  const cleanRaw = rawMethod.trim().toLowerCase();
  const allMethods: PublicPaymentMethodConfig[] = Object.values(settings?.methods || {});

  // Collect all currently enabled methods that have an account title and account number
  const enabledMethods = allMethods.filter(
    (m) => m && m.enabled && m.accountTitle && m.accountNumber
  );

  if (enabledMethods.length === 0) {
    return { error: 'No manual payment methods are currently enabled by the administrator.' };
  }

  // 1. Exact ID match (case-insensitive)
  const idMatches = enabledMethods.filter((m) => m.id.toLowerCase() === cleanRaw);
  if (idMatches.length === 1) {
    return { method: idMatches[0] };
  }

  // 2. Exact Name match (case-insensitive)
  const nameMatches = enabledMethods.filter((m) => m.name.trim().toLowerCase() === cleanRaw);
  if (nameMatches.length === 1) {
    return { method: nameMatches[0] };
  }

  // 3. Fallback normalized match for standard base methods (bank transfer / easypaisa / jazzcash)
  let aliasMatches: PublicPaymentMethodConfig[] = [];
  if (cleanRaw === 'bank' || cleanRaw === 'bank transfer' || cleanRaw.startsWith('bank transfer')) {
    aliasMatches = enabledMethods.filter((m) => m.id === 'bank');
  } else if (cleanRaw === 'easypaisa' || cleanRaw === 'easy paisa' || cleanRaw.startsWith('easypaisa')) {
    aliasMatches = enabledMethods.filter((m) => m.id === 'easypaisa');
  } else if (cleanRaw === 'jazzcash' || cleanRaw === 'jazz cash' || cleanRaw.startsWith('jazzcash')) {
    aliasMatches = enabledMethods.filter((m) => m.id === 'jazzcash');
  }

  if (aliasMatches.length === 1) {
    return { method: aliasMatches[0] };
  }

  // Check if it matched multiple (ambiguous)
  const combined = Array.from(new Set([...idMatches, ...nameMatches, ...aliasMatches]));
  if (combined.length > 1) {
    return { error: `Ambiguous payment method "${rawMethod}". Multiple enabled methods matched.` };
  }

  // Check if it's a known method that is disabled
  const disabledMatch = allMethods.find(
    (m) =>
      m &&
      (m.id.toLowerCase() === cleanRaw || m.name.trim().toLowerCase() === cleanRaw) &&
      !m.enabled
  );
  if (disabledMatch) {
    return { error: `Payment method "${disabledMatch.name}" is currently disabled.` };
  }

  return { error: `Payment method "${rawMethod}" is not recognized or not enabled.` };
}

function extractCustomFieldAnswers(
  proofNote: any,
  bodyCustomValues: any,
  bodyCustomFields: any
): Map<string, string> {
  const answers = new Map<string, string>();

  // 1. From body.customFieldValues (if object)
  if (bodyCustomValues && typeof bodyCustomValues === 'object' && !Array.isArray(bodyCustomValues)) {
    for (const [k, v] of Object.entries(bodyCustomValues)) {
      if (k && v !== undefined && v !== null) {
        answers.set(String(k).trim().toLowerCase(), String(v).trim());
      }
    }
  }

  // 2. From body.customFields (if object or array)
  if (bodyCustomFields && typeof bodyCustomFields === 'object') {
    if (Array.isArray(bodyCustomFields)) {
      for (const item of bodyCustomFields) {
        if (item && typeof item === 'object') {
          const key = item.id || item.label;
          const val = item.value !== undefined ? item.value : item.val;
          if (key && val !== undefined && val !== null) {
            answers.set(String(key).trim().toLowerCase(), String(val).trim());
          }
        }
      }
    } else {
      for (const [k, v] of Object.entries(bodyCustomFields)) {
        if (k && v !== undefined && v !== null) {
          answers.set(String(k).trim().toLowerCase(), String(v).trim());
        }
      }
    }
  }

  // 3. From proofNote string
  if (typeof proofNote === 'string' && proofNote.includes('--- Custom Proof Details ---')) {
    const sep = '--- Custom Proof Details ---';
    const sepIdx = proofNote.indexOf(sep);
    const customSection = proofNote.substring(sepIdx + sep.length);
    const lines = customSection.split('\n').map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx > 0) {
        const label = line.slice(0, colonIdx).trim().toLowerCase();
        const val = line.slice(colonIdx + 1).trim();
        if (label && !answers.has(label)) {
          answers.set(label, val);
        }
      }
    }
  }

  return answers;
}

interface ReceiptValidationResult {
  isValid: boolean;
  status: number;
  message: string;
  sanitizedUrl?: string;
}

function validateJobPostingReceiptScreenshot(rawInput: unknown): ReceiptValidationResult {
  if (typeof rawInput !== 'string') {
    return {
      isValid: false,
      status: 400,
      message: 'Receipt screenshot must be a valid image data URL string.'
    };
  }

  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    return {
      isValid: false,
      status: 400,
      message: 'Receipt screenshot cannot be an empty string.'
    };
  }

  // Reject external HTTP/HTTPS URLs
  if (/^https?:\/\//i.test(trimmed)) {
    return {
      isValid: false,
      status: 400,
      message: 'External image URLs are not permitted. Please upload a receipt image directly.'
    };
  }

  // Reject dangerous schemes
  if (/^(javascript|vbscript):/i.test(trimmed)) {
    return {
      isValid: false,
      status: 400,
      message: 'Unsupported image format or dangerous URI scheme.'
    };
  }

  // Strict data URL format: accept ONLY JPEG, PNG, and WebP Base64
  const match = trimmed.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    if (/^data:(text\/html|application\/)/i.test(trimmed) || /^data:image\/(svg\+xml|gif|bmp)/i.test(trimmed)) {
      return {
        isValid: false,
        status: 400,
        message: 'Unsupported image format. Allowed formats: JPEG, PNG, WebP.'
      };
    }
    return {
      isValid: false,
      status: 400,
      message: 'Invalid receipt screenshot format. Only JPEG, PNG, and WebP data URLs are accepted.'
    };
  }

  const declaredMime = match[1].toLowerCase();
  const base64Data = match[2];

  // Maximum decoded size: 5 MiB = 5,242,880 bytes
  const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
  // Maximum possible encoded Base64 length for 5 MiB accurately calculated (4 * Math.ceil(MAX_RECEIPT_BYTES / 3) = 6,990,508)
  const MAX_BASE64_LENGTH = 4 * Math.ceil(MAX_RECEIPT_BYTES / 3);

  if (base64Data.length > MAX_BASE64_LENGTH) {
    return {
      isValid: false,
      status: 413,
      message: 'Payment receipt exceeds the maximum allowed size of 5 MB.'
    };
  }

  // Validate Base64 canonical format and padding
  if (base64Data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64Data)) {
    return {
      isValid: false,
      status: 400,
      message: 'Invalid receipt image: malformed Base64 data.'
    };
  }

  const buffer = Buffer.from(base64Data, 'base64');

  if (buffer.length === 0) {
    return {
      isValid: false,
      status: 400,
      message: 'Invalid receipt image: empty file data.'
    };
  }

  if (buffer.length > MAX_RECEIPT_BYTES) {
    return {
      isValid: false,
      status: 413,
      message: 'Payment receipt exceeds the maximum allowed size of 5 MB.'
    };
  }

  // Canonical Base64 check
  if (buffer.toString('base64') !== base64Data) {
    return {
      isValid: false,
      status: 400,
      message: 'Invalid receipt image: non-canonical Base64 encoding.'
    };
  }

  // Actual file signature validation (magic bytes)
  if (declaredMime === 'jpeg') {
    const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if (!isJpeg) {
      return {
        isValid: false,
        status: 400,
        message: 'File signature does not match declared JPEG image format.'
      };
    }
  } else if (declaredMime === 'png') {
    const isPng =
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a;
    if (!isPng) {
      return {
        isValid: false,
        status: 400,
        message: 'File signature does not match declared PNG image format.'
      };
    }
  } else if (declaredMime === 'webp') {
    const isWebp =
      buffer.length >= 12 &&
      buffer[0] === 0x52 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x46 && // 'RIFF'
      buffer[8] === 0x57 &&
      buffer[9] === 0x45 &&
      buffer[10] === 0x42 &&
      buffer[11] === 0x50; // 'WEBP'
    if (!isWebp) {
      return {
        isValid: false,
        status: 400,
        message: 'File signature does not match declared WebP image format.'
      };
    }
  }

  return {
    isValid: true,
    status: 200,
    message: 'Valid receipt image',
    sanitizedUrl: trimmed
  };
}

// 2. Submit payment proof with Idempotency Protection & Authoritative Pricing Authority
transactionRouter.post('/', async (req, res) => {
  try {
    const {
      amount,
      currency,
      type,
      paymentMethod,
      transactionId,
      senderName,
      senderPhoneOrAccount,
      depositBankOrWalletName,
      proofScreenshotUrl,
      proofNote,
      userNote,
      userId,
      userName,
      userEmail,
      jobTitleRef,
      jobIdRef,
      adIdRef,
      adTitleRef,
      jobPricingOptions,
      jobDraftSnapshot,
      adPricingOptions,
      plan,
      requestedPlanId,
      cvTemplateId,
      expectedAmount,
      idempotencyKey
    } = req.body;

    let cleanIdempotencyKey: string | undefined = undefined;
    try {
      cleanIdempotencyKey = normalizeIdempotencyKey(idempotencyKey);
    } catch (keyErr: any) {
      return res.status(400).json({
        success: false,
        message: keyErr?.message || 'Invalid idempotencyKey.'
      });
    }

    const authUser = (req as any).user;
    const authUserId = authUser?.userId || authUser?.id;
    const adminRoles = ['Super Admin', 'Admin', 'Payment Manager', 'Finance Manager'];
    const isAdmin = Boolean(authUser && adminRoles.includes(authUser.role));

    const effectiveType = type || 'Wallet Deposit';
    const effectiveCurrency = effectiveType === 'CV Design Purchase' ? 'PKR' : (currency || 'PKR');

    if (!authUserId) {
      if (effectiveType === 'Subscription' && paymentMethod !== 'Wallet Balance' && (userEmail || senderPhoneOrAccount)) {
        // Guest subscription permitted for manual payment proof submission (Pending admin review)
      } else {
        return res.status(401).json({ success: false, message: 'Authentication required.' });
      }
    }

    if (authUserId && !isAdmin && userId && String(userId) !== String(authUserId)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Cannot submit a transaction for another user.'
      });
    }

    const effectiveUserId = authUserId ? (isAdmin ? (userId || authUserId) : authUserId) : undefined;
    const effectiveUserName = authUserId
      ? (isAdmin ? (userName || authUser?.name) : (authUser?.name || userName))
      : (userName || senderName || 'Subscriber');
    const effectiveUserEmail = authUserId
      ? (isAdmin ? (userEmail || authUser?.email) : (authUser?.email || ''))
      : (userEmail || '');

    const userLockKey = String(effectiveUserId || effectiveUserEmail || senderPhoneOrAccount || 'anon-tx');
    if (activeUserTransactionLocks.has(userLockKey)) {
      return res.status(409).json({
        success: false,
        message: 'Another transaction for this user is currently being processed. Please try again.'
      });
    }

    activeUserTransactionLocks.add(userLockKey);
    try {
      if (!paymentMethod) {
        return res.status(400).json({ success: false, message: 'Payment method is required.' });
      }

      const ALLOWED_TRANSACTION_TYPES = [
        'Wallet Deposit',
        'Job Posting',
        'Advertisement',
        'Subscription',
        'CV Design Purchase'
      ];

      if (!ALLOWED_TRANSACTION_TYPES.includes(effectiveType)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid transaction type.'
        });
      }

      const safeJobIdRef =
        effectiveType === 'Job Posting' && jobIdRef !== undefined && jobIdRef !== null && String(jobIdRef).trim() !== ''
          ? String(jobIdRef).trim()
          : undefined;

      const safeAdIdRef =
        effectiveType === 'Advertisement' && adIdRef !== undefined && adIdRef !== null && String(adIdRef).trim() !== ''
          ? String(adIdRef).trim()
          : undefined;

      const safeAdTitleRef =
        effectiveType === 'Advertisement' && (adTitleRef || jobTitleRef)
          ? String(adTitleRef || jobTitleRef).trim()
          : undefined;

      if (effectiveType === 'Wallet Deposit' && paymentMethod === 'Wallet Balance') {
        return res.status(400).json({
          success: false,
          message: 'Wallet Deposit cannot be funded using Wallet Balance.'
        });
      }
      if (effectiveType === 'Advertisement' && paymentMethod === 'Wallet Balance' && !safeAdIdRef) {
        return res.status(400).json({
          success: false,
          message: 'A campaign reference is required before wallet funds can be placed into escrow.'
        });
      }

      let targetJob: any = null;
      if (effectiveType === 'Job Posting') {
        if (!safeJobIdRef) {
          return res.status(400).json({
            success: false,
            message: 'A valid jobIdRef is required for Job Posting transactions.'
          });
        }
        const matchedJobs = await JobRepository.getJobsByIds([String(safeJobIdRef)]);
        targetJob = matchedJobs[0] || null;
        if (!targetJob) {
          return res.status(400).json({
            success: false,
            message: 'Referenced job posting was not found.'
          });
        }
        if (!isAdmin) {
          const jobOwnerId = targetJob?.submittedByUserId || targetJob?.postedByUserId || targetJob?.userId;
          if (!jobOwnerId || String(jobOwnerId) !== String(effectiveUserId)) {
            return res.status(403).json({
              success: false,
              message: 'Forbidden: Referenced job does not belong to the authenticated user.'
            });
          }
        }
        if (targetJob.status !== 'Pending') {
          return res.status(409).json({
            success: false,
            message: 'This job has already been paid for or is already active.'
          });
        }
      }

      let enforcedAmount = Number(amount);
      let pricingBreakdown: Array<{ name: string; amount: number }> = [];
      let safeSubscriptionPlan: string | undefined = undefined;
      let authoritativeSubDuration = 0;
      let isAdFreeOverride = false;
      let isJobFreeOverride = false;
      let resolvedAdPricingSnapshot: Record<string, any> | undefined = undefined;
      let resolvedJobPricingSnapshot: Record<string, any> | undefined = undefined;

      if (effectiveType === 'Job Posting') {
        const calc = await PricingRepository.calculateJobPostingPrice({
          ...(jobPricingOptions || {}),
          userEmail: effectiveUserEmail,
          userId: req.body?.userId || effectiveUserId,
          jobCategory: targetJob?.jobCategory || jobPricingOptions?.jobCategory,
          priorityTier: targetJob?.priorityTier || jobPricingOptions?.priorityTier
        });
        enforcedAmount = calc.finalPrice;
        pricingBreakdown = calc.breakdown;
        if (calc.finalPrice === 0) {
          isJobFreeOverride = true;
        }
        resolvedJobPricingSnapshot = {
          plan: jobPricingOptions?.priorityTier || targetJob?.priorityTier || 'Standard',
          basePrice: calc.basePrice,
          addonsTotal: calc.addonsTotal,
          originalPrice: calc.originalPrice,
          discountPercent: calc.discountPercent,
          discountAmount: calc.discountAmount,
          finalPrice: calc.finalPrice,
          currency: calc.currency,
          breakdown: calc.breakdown,
          timestamp: new Date().toISOString()
        };
      } else if (effectiveType === 'Advertisement') {
        const adCalcInput =
          adPricingOptions && typeof adPricingOptions === 'object' && Object.keys(adPricingOptions).length > 0
            ? adPricingOptions
            : {
                placement: req.body?.placement,
                durationUnit: req.body?.durationUnit,
                durationValue: req.body?.durationValue,
                durationPresetId: req.body?.durationPresetId || req.body?.selectedDurationId,
                selectedDurationId: req.body?.selectedDurationId || req.body?.durationPresetId,
                durationDays: req.body?.durationDays,
                targetPages: req.body?.targetPages,
                smsRecipientsCount: req.body?.smsRecipientsCount,
                type: req.body?.adType || req.body?.campaignType || req.body?.type
              };
        const calc = await PricingRepository.calculateAdPrice(adCalcInput);
        enforcedAmount = calc.finalPrice;
        pricingBreakdown = calc.breakdown;
        isAdFreeOverride = Boolean(calc.isFreeOverride && calc.finalPrice === 0);
        resolvedAdPricingSnapshot = {
          placement: calc.placement,
          durationUnit: calc.durationUnit,
          durationValue: calc.durationValue,
          durationHours: calc.durationHours,
          durationDays: calc.durationDays,
          durationDisplay: calc.durationDisplay,
          targetPages: calc.targetPages,
          smsRecipientsCount: calc.smsRecipientsCount,
          placementMultiplier: calc.placementMultiplier,
          pageMultiplier: calc.pageMultiplier,
          baseCost: calc.baseCost,
          smsFee: calc.smsFee,
          totalCostPkr: calc.totalCostPkr,
          originalPrice: calc.originalPrice,
          discountPercent: calc.discountPercent,
          discountAmount: calc.discountAmount,
          finalPrice: calc.finalPrice,
          isFreeOverride: calc.isFreeOverride,
          fixedPriceOverridePkr: calc.fixedPriceOverridePkr,
          percentageUpliftPercent: calc.percentageUpliftPercent,
          durationPresetId: adCalcInput.durationPresetId || adCalcInput.selectedDurationId
        };
      } else if (effectiveType === 'CV Design Purchase') {
        if (!effectiveUserId || typeof cvTemplateId !== 'string' || !cvTemplateId.trim()) {
          return res.status(400).json({ success: false, message: 'A signed-in account and valid CV design or package are required.' });
        }
        const pricingConfig = (await PricingRepository.get()) || {};
        const cvSettings = pricingConfig.cvBuilder || {};
        const purchaseId = cvTemplateId.trim();
        const expectedCvPrice = Number(expectedAmount);
        if (purchaseId.startsWith('cvpkg:')) {
          const packageId = purchaseId.slice('cvpkg:'.length).trim();
          const packages = Array.isArray(cvSettings.packages) ? cvSettings.packages : [];
          const selectedPackage = packages.find((item: any) => item && String(item.id) === packageId && item.enabled !== false);
          if (!selectedPackage) return res.status(400).json({ success: false, message: 'This CV package is no longer available.' });
          const cvPackageOriginalPrice = Number(selectedPackage.pricePkr);
          const cvPackageDiscount = PricingRepository.resolvePaidServiceDiscount(pricingConfig, 'cvBuilder', cvPackageOriginalPrice);
          enforcedAmount = cvPackageDiscount.finalPrice;
          const durationDays = Number(selectedPackage.durationDays);
          const quotaFields = ['cvCreateLimit', 'editLimit', 'pdfExportLimit', 'atsExportLimit', 'shareLimit'];
          const validQuotas = quotaFields.every((field) => Number.isInteger(Number(selectedPackage[field])) && Number(selectedPackage[field]) >= 0 && Number(selectedPackage[field]) <= 10000);
          if (!Number.isFinite(enforcedAmount) || enforcedAmount <= 0 || enforcedAmount > 10000000 ||
            !Number.isInteger(durationDays) || durationDays <= 0 || durationDays > 3650 || !validQuotas) {
            return res.status(400).json({ success: false, message: 'The administrator has not configured a valid price, validity or quota for this CV package.' });
          }
          if (!Number.isFinite(expectedCvPrice) ||
            (Math.abs(expectedCvPrice - enforcedAmount) > 0.01 && Math.abs(expectedCvPrice - cvPackageOriginalPrice) > 0.01)) {
            return res.status(409).json({ success: false, message: 'The CV package price has changed. Please review the updated price and try again.' });
          }
          const cvOwner = await UserRepository.getByIdAsync(effectiveUserId);
          if (!cvOwner) return res.status(404).json({ success: false, message: 'Your account could not be found.' });
          const existingPackageTransactions = await PaymentRepository.getAllAsync(effectiveUserId, { includeProofScreenshot: false });
          const pendingPackagePurchase = existingPackageTransactions.find((item: any) => item && item.type === 'CV Design Purchase' && item.cvTemplateId === purchaseId && ['Pending', 'Verifying', 'VerificationUncertain'].includes(String(item.status)));
          if (pendingPackagePurchase) {
            const alreadyGranted = (Array.isArray(cvOwner.cvPackageEntitlements) ? cvOwner.cvPackageEntitlements : [])
              .some((entry: any) => String(entry?.transactionId || '') === String(pendingPackagePurchase.id));
            if (alreadyGranted && pendingPackagePurchase.paymentMethod === 'Wallet Balance' &&
              ['Pending', 'VerificationUncertain'].includes(String(pendingPackagePurchase.status))) {
              const reconciled = await PaymentRepository.updateAsync(pendingPackagePurchase.id, {
                status: 'Success',
                walletMutationState: 'DEDUCTED',
                cvPackageEntitlementGranted: true,
                verifiedAt: pendingPackagePurchase.verifiedAt || new Date().toISOString(),
                adminNote: pendingPackagePurchase.adminNote || 'Wallet CV package purchase reconciled from the confirmed account entitlement.'
              });
              if (reconciled) return res.json({ success: true, transaction: reconciled, message: 'Your previous wallet CV package purchase has been reconciled and activated.' });
            }
            return res.status(409).json({ success: false, transaction: pendingPackagePurchase, message: 'A payment for this CV package is already awaiting verification.' });
          }
          const packageName = String(selectedPackage.name || packageId).slice(0, 80);
          (req as any).cvPurchaseSnapshot = {
            kind: 'package',
            packageId,
            packageName,
            pricePkr: enforcedAmount,
            originalPricePkr: cvPackageDiscount.originalPrice,
            discountAmountPkr: cvPackageDiscount.discountAmount,
            discountPercent: cvPackageDiscount.discountPercent,
            durationDays,
            cvCreateLimit: Number(selectedPackage.cvCreateLimit),
            editLimit: Number(selectedPackage.editLimit),
            pdfExportLimit: Number(selectedPackage.pdfExportLimit),
            atsExportLimit: Number(selectedPackage.atsExportLimit),
            shareLimit: Number(selectedPackage.shareLimit),
            noWatermark: selectedPackage.noWatermark === true,
            timestamp: new Date().toISOString()
          };
          pricingBreakdown = [{ name: `${packageName} CV Package (${durationDays} days)`, amount: cvPackageOriginalPrice }];
          if (cvPackageDiscount.discountAmount > 0) pricingBreakdown.push({ name: `Paid-Service Discount (${cvPackageDiscount.discountPercent}% Off)`, amount: -cvPackageDiscount.discountAmount });
        } else {
          const templates = Array.isArray(cvSettings.templates) ? cvSettings.templates : [];
          const selectedTemplate = templates.find((item: any) => item && item.id === purchaseId);
          if (!selectedTemplate || selectedTemplate.enabled === false) {
            return res.status(400).json({ success: false, message: 'This CV design is no longer available.' });
          }
          const freeDesignLimit = Math.min(5, Math.max(0, Math.floor(Number(cvSettings.freeDesignLimit ?? 2))));
          const freeTemplateIds = new Set(templates.filter((item: any) => item && item.enabled !== false && item.free === true).slice(0, freeDesignLimit).map((item: any) => String(item.id)));
          if (freeTemplateIds.has(purchaseId)) {
            return res.status(400).json({ success: false, message: 'This CV design is free under the current Admin policy and does not require a purchase.' });
          }
          const cvTemplateOriginalPrice = Number(selectedTemplate.pricePkr);
          const cvTemplateDiscount = PricingRepository.resolvePaidServiceDiscount(pricingConfig, 'cvBuilder', cvTemplateOriginalPrice);
          enforcedAmount = cvTemplateDiscount.finalPrice;
          if (!Number.isFinite(enforcedAmount) || enforcedAmount <= 0 || enforcedAmount > 10000000) {
            return res.status(400).json({ success: false, message: 'The administrator has not configured a valid one-time price for this CV design.' });
          }
          const purchaseName = String(selectedTemplate.name || selectedTemplate.id).slice(0, 80);
          if (!Number.isFinite(expectedCvPrice) ||
            (Math.abs(expectedCvPrice - enforcedAmount) > 0.01 && Math.abs(expectedCvPrice - cvTemplateOriginalPrice) > 0.01)) {
            return res.status(409).json({ success: false, message: 'The CV design price has changed. Please review the updated price and try again.' });
          }
          const cvOwner = await UserRepository.getByIdAsync(effectiveUserId);
          if (!cvOwner) return res.status(404).json({ success: false, message: 'Your account could not be found.' });
          const ownedDesigns = Array.isArray(cvOwner.cvDesignEntitlements) ? cvOwner.cvDesignEntitlements : [];
          const existingCvTransactions = await PaymentRepository.getAllAsync(effectiveUserId, { includeProofScreenshot: false });
          const activePurchase = existingCvTransactions.find((item: any) =>
            item && item.type === 'CV Design Purchase' && item.cvTemplateId === purchaseId &&
            ['Pending', 'Verifying', 'VerificationUncertain', 'Success'].includes(String(item.status))
          );
          if (activePurchase) {
            const confirmedEntitlement = ownedDesigns.find((item: any) => item?.templateId === purchaseId && String(item?.transactionId || '') === String(activePurchase.id));
            if (activePurchase.status === 'Pending' && activePurchase.paymentMethod === 'Wallet Balance' && confirmedEntitlement) {
              const reconciled = await PaymentRepository.updateAsync(activePurchase.id, {
                status: 'Success', walletMutationState: 'DEDUCTED', cvEntitlementGranted: true,
                verifiedAt: activePurchase.verifiedAt || new Date().toISOString(),
                adminNote: activePurchase.adminNote || 'Wallet purchase reconciled from the confirmed account entitlement.'
              });
              if (reconciled) return res.json({ success: true, transaction: reconciled, message: 'Your previous wallet purchase has been reconciled and the CV item is unlocked.' });
            }
            return res.status(409).json({
              success: false, transaction: activePurchase,
              message: activePurchase.status === 'Success' ? 'This CV design has already been purchased.' : 'A payment for this CV item is already awaiting verification.'
            });
          }
          if (ownedDesigns.some((item: any) => item?.templateId === purchaseId)) {
            return res.status(409).json({ success: false, message: 'You already own this CV design.' });
          }
          (req as any).cvPurchaseSnapshot = {
            templateId: purchaseId, templateName: purchaseName, pricePkr: enforcedAmount,
            originalPricePkr: cvTemplateDiscount.originalPrice,
            discountAmountPkr: cvTemplateDiscount.discountAmount,
            discountPercent: cvTemplateDiscount.discountPercent,
            timestamp: new Date().toISOString()
          };
          pricingBreakdown = [{ name: `${purchaseName} (one-time)`, amount: cvTemplateOriginalPrice }];
          if (cvTemplateDiscount.discountAmount > 0) pricingBreakdown.push({ name: `Paid-Service Discount (${cvTemplateDiscount.discountPercent}% Off)`, amount: -cvTemplateDiscount.discountAmount });
        }
      } else if (effectiveType === 'Subscription') {
        const rawPlan = typeof plan === 'string' ? plan.trim() : '';
        const pricingConfig = (await PricingRepository.get()) || {};
        const packages = pricingConfig.subscriptionPackages || [];
        let targetPackage: any = packages.find((p: any) => p.id === rawPlan && p.enabled === true);
        if (!targetPackage && rawPlan.startsWith('feature:')) {
          const featureId = rawPlan.slice('feature:'.length);
          const feature = (pricingConfig.subscriptionFeatureCatalog || []).find((item: any) => item?.id === featureId && item.enabled === true);
          if (feature) {
            targetPackage = {
              id: `feature-${feature.id}`,
              name: feature.label,
              enabled: true,
              pricingMode: 'catalog',
              durationDays: feature.durationDays,
              featureIds: [feature.id],
              bundleDiscountPercent: 0
            };
          }
        }

        if (!targetPackage || !targetPackage.enabled) {
          return res.status(400).json({
            success: false,
            message: `The selected subscription plan or feature "${rawPlan}" is no longer available or is disabled.`
          });
        }

        safeSubscriptionPlan = targetPackage.name;
        authoritativeSubDuration = Number(targetPackage.durationDays);
        let resolvedPackage: any;
        try { resolvedPackage = resolveSubscriptionPackage(targetPackage, pricingConfig); }
        catch (packageError: any) { return res.status(400).json({ success: false, message: packageError?.message || 'Invalid subscription feature configuration.' }); }
        const subscriptionOriginalPrice = Number(resolvedPackage.undiscountedPricePkr ?? resolvedPackage.pricePkr);
        const subscriptionDiscountService = Array.isArray(resolvedPackage.featureIds) && resolvedPackage.featureIds.length === 1 && resolvedPackage.featureIds[0] === 'early_access'
          ? 'earlyAccess'
          : 'subscriptions';
        const subscriptionDiscount = PricingRepository.resolvePaidServiceDiscount(
          pricingConfig,
          subscriptionDiscountService,
          subscriptionOriginalPrice,
          Number(resolvedPackage.pricePkr)
        );
        enforcedAmount = subscriptionDiscount.finalPrice;
        resolvedPackage.pricePkr = enforcedAmount;

        if (!Number.isFinite(enforcedAmount) || enforcedAmount <= 0) {
          return res.status(400).json({
            success: false,
            message: 'Invalid subscription plan pricing configuration.'
          });
        }

        if (!Number.isFinite(authoritativeSubDuration) || authoritativeSubDuration <= 0 || !Number.isInteger(authoritativeSubDuration)) {
          return res.status(400).json({
            success: false,
            message: `Authoritative server-side duration configuration is missing or invalid for subscription plan "${safeSubscriptionPlan}".`
          });
        }

        pricingBreakdown = [{ name: `${safeSubscriptionPlan} Subscription`, amount: subscriptionOriginalPrice }];
        if (subscriptionDiscount.discountAmount > 0) pricingBreakdown.push({ name: `${subscriptionDiscount.centralApplied ? 'Admin Paid-Service Discount' : 'Existing Package Bundle Discount'} (${subscriptionDiscount.discountPercent}% Off)`, amount: -subscriptionDiscount.discountAmount });

        (req as any).packageSnapshot = {
          id: targetPackage.id,
          name: targetPackage.name,
          pricePkr: resolvedPackage.pricePkr,
          originalPricePkr: subscriptionDiscount.originalPrice,
          discountAmountPkr: subscriptionDiscount.discountAmount,
          discountPercent: subscriptionDiscount.discountPercent,
          durationDays: targetPackage.durationDays,
          featureIds: resolvedPackage.featureIds,
          featureSnapshots: resolvedPackage.featureSnapshots,
          bundleDiscountPercent: resolvedPackage.bundleDiscountPercent,
          cvBenefitsEnabled: targetPackage.cvBenefitsEnabled === true,
          ...(targetPackage.cvBenefitsEnabled === true ? { cvBenefits: targetPackage.cvBenefits || {}, cvBenefitsDescription: String(targetPackage.cvBenefitsDescription || '').slice(0, 240) } : {}),
          undiscountedPricePkr: resolvedPackage.undiscountedPricePkr,
          pricingMode: targetPackage.pricingMode === 'catalog' ? 'catalog' : 'fixed',
          timestamp: new Date().toISOString()
        };
      } else {
        const numericAmount = Number(amount);
        if (amount === undefined || amount === null || amount === '' || !Number.isFinite(numericAmount) || numericAmount <= 0) {
          return res.status(400).json({ success: false, message: 'Valid positive deposit amount is required.' });
        }
        if (Math.abs(Math.round(numericAmount * 100) - numericAmount * 100) > 1e-6) {
          return res.status(400).json({
            success: false,
            message: 'Deposit amount must have at most 2 decimal places.'
          });
        }
        enforcedAmount = numericAmount;

        const rawRequestedPlan = typeof requestedPlanId === 'string' && requestedPlanId.trim()
          ? requestedPlanId.trim()
          : (typeof plan === 'string' && plan.trim() ? plan.trim() : '');
        // Ad placement/duration and paid job-tier selections are checkout purchase
        // contexts, not subscription package IDs. Keep them out of subscription
        // package resolution; their authoritative purchase snapshots are handled
        // by their dedicated payment/fulfilment flow.
        const isCampaignPlacementIntent = rawRequestedPlan.startsWith('ad_');
        const isJobTierIntent = rawRequestedPlan.startsWith('job_tier_');
        if (effectiveType === 'Wallet Deposit' && rawRequestedPlan && !isCampaignPlacementIntent && !isJobTierIntent) {
          const pricingConfig = (await PricingRepository.get()) || {};
          const packages = pricingConfig.subscriptionPackages || [];
          let targetPackage: any = packages.find((p: any) => p.id === rawRequestedPlan && p.enabled === true);
          if (!targetPackage && rawRequestedPlan.startsWith('feature:')) {
            const featureId = rawRequestedPlan.slice('feature:'.length);
            const feature = (pricingConfig.subscriptionFeatureCatalog || []).find((item: any) => item?.id === featureId && item.enabled === true);
            if (feature) {
              targetPackage = {
                id: `feature-${feature.id}`,
                name: feature.label,
                enabled: true,
                pricingMode: 'catalog',
                durationDays: feature.durationDays,
                featureIds: [feature.id],
                bundleDiscountPercent: 0
              };
            }
          }
          if (!targetPackage || !targetPackage.enabled) {
            return res.status(400).json({
              success: false,
              message: `The selected plan "${rawRequestedPlan}" is no longer available or is disabled.`
            });
          }
          const planDuration = Number(targetPackage.durationDays);
          let resolvedPackage: any;
          try {
            resolvedPackage = resolveSubscriptionPackage(targetPackage, pricingConfig);
          } catch (packageError: any) {
            return res.status(400).json({
              success: false,
              message: packageError?.message || 'Invalid subscription feature configuration for attached plan.'
            });
          }
          if (!Number.isFinite(resolvedPackage.pricePkr) || resolvedPackage.pricePkr <= 0 || !Number.isInteger(planDuration) || planDuration <= 0) {
            return res.status(400).json({
              success: false,
              message: `Invalid pricing or duration configuration for plan "${targetPackage.name}".`
            });
          }
          (req as any).requestedPlanDetails = {
            requestedPlanId: rawRequestedPlan,
            requestedPlanName: String(targetPackage.name),
            requestedPackageSnapshot: {
              id: targetPackage.id,
              name: targetPackage.name,
              pricePkr: resolvedPackage.pricePkr,
              durationDays: planDuration,
              featureIds: resolvedPackage.featureIds,
              featureSnapshots: resolvedPackage.featureSnapshots,
              bundleDiscountPercent: resolvedPackage.bundleDiscountPercent,
              cvBenefitsEnabled: targetPackage.cvBenefitsEnabled === true,
              ...(targetPackage.cvBenefitsEnabled === true
                ? {
                    cvBenefits: targetPackage.cvBenefits || {},
                    cvBenefitsDescription: String(targetPackage.cvBenefitsDescription || '').slice(0, 240)
                  }
                : {}),
              undiscountedPricePkr: resolvedPackage.undiscountedPricePkr,
              pricingMode: targetPackage.pricingMode === 'catalog' ? 'catalog' : 'fixed',
              timestamp: new Date().toISOString()
            }
          };
        }
      }

      // Your Ad Here checkout is a reserved campaign purchase, not a generic wallet top-up.
      // Resolve the ad_<placement>_<durationPresetId> token against current admin settings;
      // never trust the client-supplied amount or campaign configuration.
      if (effectiveType === 'Wallet Deposit' && typeof requestedPlanId === 'string' && requestedPlanId.trim().startsWith('ad_')) {
        const requestedAdPlanId = requestedPlanId.trim();
        const pricingConfig = (await PricingRepository.get()) || {};
        const campaignConfig = pricingConfig.campaignCustomizationConfig || {};
        const placements = Array.isArray(campaignConfig.placementOptions) ? campaignConfig.placementOptions : [];
        const presets = Array.isArray(campaignConfig.durationPresets) ? campaignConfig.durationPresets : [];
        let matchedPlacement: any = null;
        let matchedPreset: any = null;
        for (const placement of placements) {
          for (const preset of presets) {
            if (requestedAdPlanId === `ad_${String(placement?.id || '')}_${String(preset?.id || '')}`) {
              matchedPlacement = placement;
              matchedPreset = preset;
              break;
            }
          }
          if (matchedPlacement) break;
        }
        if (!matchedPlacement || !matchedPreset || matchedPlacement.isEnabled === false || matchedPreset.isEnabled === false) {
          return res.status(400).json({ success: false, message: 'The selected campaign placement or duration is no longer available. Please select it again.' });
        }
        const defaultPages = String(matchedPlacement.id) === 'feed-inline'
          ? ['jobs']
          : Array.isArray(matchedPlacement.allowedPageIds) && matchedPlacement.allowedPageIds.length
            ? [String(matchedPlacement.allowedPageIds[0])]
            : ['all'];
        let campaignCalc: any;
        try {
          campaignCalc = await PricingRepository.calculateAdPrice({
            placement: String(matchedPlacement.id),
            durationPresetId: String(matchedPreset.id),
            targetPages: defaultPages,
            type: String(matchedPlacement.id) === 'sms-broadcast' ? 'sms' : 'banner',
            smsRecipientsCount: 0
          });
        } catch (campaignPricingError: any) {
          return res.status(campaignPricingError?.statusCode || 400).json({
            success: false,
            message: campaignPricingError?.message || 'The selected campaign package could not be priced.'
          });
        }
        if (!Number.isFinite(Number(campaignCalc.finalPrice)) || Number(campaignCalc.finalPrice) <= 0) {
          return res.status(400).json({ success: false, message: 'This campaign package does not have a valid paid price.' });
        }
        (req as any).requestedCampaignPurchase = {
          requestedPlanId: requestedAdPlanId,
          placement: campaignCalc.placement,
          durationPresetId: String(matchedPreset.id),
          durationUnit: campaignCalc.durationUnit,
          durationValue: campaignCalc.durationValue,
          durationHours: campaignCalc.durationHours,
          durationDays: campaignCalc.durationDays,
          durationDisplay: campaignCalc.durationDisplay,
          targetPages: campaignCalc.targetPages,
          smsRecipientsCount: campaignCalc.smsRecipientsCount,
          totalCostPkr: campaignCalc.finalPrice,
          placementMultiplier: campaignCalc.placementMultiplier,
          pageMultiplier: campaignCalc.pageMultiplier,
          baseCost: campaignCalc.baseCost,
          smsFee: campaignCalc.smsFee,
          isFreeOverride: campaignCalc.isFreeOverride === true,
          pricingBreakdown: campaignCalc.breakdown,
          purchasedAt: new Date().toISOString()
        };
      }

      // Your Job Here checkout is a reserved paid job tier purchase, not a generic wallet top-up.
      // Resolve the job_tier_<priorityTier> token against authoritative admin job pricing;
      // never trust the client-supplied amount or job tier flags.
      if (effectiveType === 'Wallet Deposit' && typeof requestedPlanId === 'string' && requestedPlanId.trim().startsWith('job_tier_')) {
        const requestedJobPlanId = requestedPlanId.trim();
        const tierId = requestedJobPlanId.slice('job_tier_'.length).trim();
        const validJobTiers = ['standard', 'urgent', 'featured', 'featured_top', 'future_job', 'vip_bundle'];
        if (!validJobTiers.includes(tierId)) {
          return res.status(400).json({ success: false, message: 'Invalid job posting tier selection.' });
        }
        const pricingConfig = (await PricingRepository.get()) || {};
        const jp = pricingConfig.jobPosting || {};
        const enabledByTier: Record<string, boolean> = {
          standard: jp.enableStandard !== false,
          urgent: jp.enableUrgent !== false,
          featured: jp.enableFeatured !== false,
          featured_top: jp.enableFeaturedTop !== false,
          future_job: jp.enableFutureJob !== false,
          vip_bundle: jp.enableVipBundle !== false
        };
        if (!enabledByTier[tierId]) {
          return res.status(400).json({ success: false, message: 'The selected job posting tier is currently disabled by administrator.' });
        }
        let jobCalc: any;
        try {
          jobCalc = await PricingRepository.calculateJobPostingPrice({
            priorityTier: tierId as any,
            userEmail: effectiveUserEmail,
            userId: effectiveUserId
          });
        } catch (jobPricingError: any) {
          return res.status(jobPricingError?.statusCode || 400).json({
            success: false,
            message: jobPricingError?.message || 'The selected job posting tier could not be priced.'
          });
        }
        if (!Number.isFinite(Number(jobCalc.finalPrice)) || Number(jobCalc.finalPrice) <= 0) {
          return res.status(400).json({ success: false, message: 'This job posting tier is currently free and does not require a paid deposit.' });
        }
        const tierNames: Record<string, string> = {
          standard: 'Standard Job Post',
          urgent: 'Urgent Job Post',
          featured: 'Featured Job Post',
          featured_top: 'Pinned Top #1 Job Post',
          future_job: 'Future Job (Advance Intake)',
          vip_bundle: 'VIP Ultimate Job Bundle'
        };
        const tierDurations: Record<string, number> = {
          standard: Number(jp.standardDurationDays || 30),
          urgent: Number(jp.urgentDurationDays || 15),
          featured: Number(jp.featuredDurationDays || 30),
          featured_top: Number(jp.featuredTopDurationDays || 30),
          future_job: Number(jp.futureJobDurationDays || 60),
          vip_bundle: Number(jp.vipBundleDurationDays || 45)
        };
        let safeJobDraftSnapshot: Record<string, any> | undefined;
        if (jobDraftSnapshot && typeof jobDraftSnapshot === 'object' && !Array.isArray(jobDraftSnapshot)) {
          try {
            const serializedDraft = JSON.stringify(jobDraftSnapshot);
            if (serializedDraft.length > 40000) {
              return res.status(413).json({ success: false, message: 'Job draft is too large to attach to this deposit. Please shorten the description or requirements and try again.' });
            }
            safeJobDraftSnapshot = JSON.parse(serializedDraft);
          } catch {
            return res.status(400).json({ success: false, message: 'Invalid saved Job draft. Please review the form and try again.' });
          }
        }
        if (safeJobDraftSnapshot && String(safeJobDraftSnapshot.priorityTier || tierId) !== tierId) {
          return res.status(400).json({ success: false, message: 'The saved Job draft tier does not match the selected paid package. Please review the Job form and try again.' });
        }
        if (safeJobDraftSnapshot) {
          safeJobDraftSnapshot.priorityTier = tierId;
          safeJobDraftSnapshot.submittedByUserId = String(effectiveUserId || '');
        }
        (req as any).requestedJobPurchase = {
          requestedPlanId: requestedJobPlanId,
          priorityTier: tierId,
          tierName: tierNames[tierId] || tierId,
          durationDays: tierDurations[tierId] || 30,
          featured: tierId === 'featured' || tierId === 'featured_top' || tierId === 'vip_bundle',
          urgent: tierId === 'urgent' || tierId === 'vip_bundle',
          isPinnedTop: tierId === 'featured_top' || tierId === 'vip_bundle',
          isFutureJob: tierId === 'future_job' || tierId === 'vip_bundle',
          vipBundle: tierId === 'vip_bundle',
          totalCostPkr: jobCalc.finalPrice,
          basePrice: jobCalc.basePrice,
          discountAmount: jobCalc.discountAmount,
          currency: jobCalc.currency || 'PKR',
          pricingBreakdown: jobCalc.breakdown,
          jobDraftSnapshot: safeJobDraftSnapshot,
          purchasedAt: new Date().toISOString()
        };
      }

      if (!Number.isFinite(enforcedAmount) || (enforcedAmount <= 0 && !isAdFreeOverride && !isJobFreeOverride)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid transaction amount.'
        });
      }

      if (cleanIdempotencyKey) {
        const existing = await PaymentRepository.findByIdempotencyKeyAsync(cleanIdempotencyKey);
        if (existing && (existing.status !== 'Failed' || isTransactionWalletStateLocked(existing))) {
          if (!isAdmin && existing.userId && String(existing.userId) !== String(effectiveUserId)) {
            return res.status(403).json({
              success: false,
              message: 'Forbidden: Cannot access another user transaction.'
            });
          }
          if (PaymentRepository.isTransactionCompensated(existing)) {
            return res.json({
              success: true,
              compensated: true,
              alreadyCompensated: true,
              transaction: existing,
              message: 'Advertisement payment was already refunded/compensated after a previous campaign creation failure (idempotent result).'
            });
          }
          if (existing.status === 'Pending' && existing.paymentMethod === 'Wallet Balance' && isTransactionWalletStateLocked(existing)) {
            return res.status(409).json({
              success: false,
              transaction: existing,
              message: 'Previous wallet transaction outcome is pending reconciliation and cannot be retried automatically.'
            });
          }
          return res.json({
            success: true,
            transaction: existing,
            message: 'Payment proof already submitted (idempotent result).'
          });
        }
      }

      if (effectiveType === 'Advertisement' && safeAdIdRef) {
        const allTxs = await PaymentRepository.getAllAsync(undefined, { includeProofScreenshot: false });
        const existingAdTx = allTxs.find(
          (t: any) =>
            t &&
            t.type === 'Advertisement' &&
            String(t.adIdRef) === String(safeAdIdRef) &&
            (t.status === 'Pending' || t.status === 'Success' || PaymentRepository.isTransactionCompensated(t) || isTransactionWalletStateLocked(t))
        );
        if (existingAdTx) {
          if (!isAdmin && existingAdTx.userId && String(existingAdTx.userId) !== String(effectiveUserId)) {
            return res.status(403).json({
              success: false,
              message: 'Forbidden: Cannot access another user advertisement transaction.'
            });
          }
          if (PaymentRepository.isTransactionCompensated(existingAdTx)) {
            return res.json({
              success: true,
              compensated: true,
              alreadyCompensated: true,
              transaction: existingAdTx,
              message: 'Advertisement payment was already refunded/compensated after a previous campaign creation failure (idempotent result).'
            });
          }
          if (existingAdTx.status === 'Pending' && existingAdTx.paymentMethod === 'Wallet Balance' && isTransactionWalletStateLocked(existingAdTx)) {
            return res.status(409).json({
              success: false,
              transaction: existingAdTx,
              message: 'Previous advertisement wallet transaction outcome is pending reconciliation and cannot be retried automatically.'
            });
          }
          return res.json({
            success: true,
            transaction: existingAdTx,
            message: 'Advertisement payment already processed (idempotent result).'
          });
        }
      }

      if (effectiveType === 'Job Posting' && safeJobIdRef) {
        const allTxs = await PaymentRepository.getAllAsync(undefined, { includeProofScreenshot: false });
        const existingJobTx = allTxs.find(
          (t: any) =>
            t &&
            t.type === 'Job Posting' &&
            String(t.jobIdRef) === String(safeJobIdRef) &&
            (t.status === 'Pending' || t.status === 'Success' || isTransactionWalletStateLocked(t))
        );
        if (existingJobTx) {
          return res.status(409).json({
            success: false,
            message: 'This job already has a pending or completed payment transaction.'
          });
        }
      }

      let resolvedPaymentMethodName = paymentMethod;
      const cleanTid = typeof transactionId === 'string' && transactionId.trim().length > 0 ? transactionId.trim() : undefined;
      let cleanScreenshot: string | undefined = typeof proofScreenshotUrl === 'string' && proofScreenshotUrl.trim().length > 0 ? proofScreenshotUrl.trim() : undefined;
      const cleanSenderName = typeof senderName === 'string' && senderName.trim().length > 0 ? senderName.trim() : undefined;
      const cleanSenderPhone = typeof senderPhoneOrAccount === 'string' && senderPhoneOrAccount.trim().length > 0 ? senderPhoneOrAccount.trim() : undefined;

      // Strict server-side receipt screenshot validation for manual Job Posting payments
      if ((effectiveType === 'Job Posting' || effectiveType === 'CV Design Purchase') && paymentMethod !== 'Wallet Balance') {
        if (proofScreenshotUrl !== undefined && proofScreenshotUrl !== null) {
          if (typeof proofScreenshotUrl !== 'string') {
            return res.status(400).json({
              success: false,
              message: 'Receipt screenshot must be a valid image data URL string.'
            });
          }
          if (proofScreenshotUrl.length > 0 && proofScreenshotUrl.trim().length === 0) {
            return res.status(400).json({
              success: false,
              message: 'Invalid receipt screenshot format. Only JPEG, PNG, and WebP data URLs are accepted.'
            });
          }
          if (cleanScreenshot) {
            const validation = validateJobPostingReceiptScreenshot(cleanScreenshot);
            if (!validation.isValid) {
              return res.status(validation.status).json({
                success: false,
                message: validation.message
              });
            }
            cleanScreenshot = validation.sanitizedUrl;
          }
        }
      }

      // Authoritative manual payment proof validation
      let authoritativeJobProofNote: string | undefined = undefined;

      if (paymentMethod !== 'Wallet Balance') {
        let savedSettings: PublicPaymentSettings | null = null;
        let isConfigured = false;

        try {
          const resSettings = await PaymentSettingsRepository.getPublicSettings();
          isConfigured = Boolean(resSettings?.isConfigured);
          savedSettings = resSettings?.settings || null;
        } catch (err: any) {
          console.error('[transactionRoutes] Failed to fetch payment settings:', err?.message || err);
          return res.status(503).json({
            success: false,
            message: 'Payment configuration service is temporarily unavailable.'
          });
        }

        if (!isConfigured || !savedSettings) {
          return res.status(400).json({
            success: false,
            message: 'Payment instructions are currently unconfigured or unavailable.'
          });
        }

        const resolved = resolvePaymentMethod(paymentMethod, savedSettings);
        if (!resolved.method) {
          return res.status(400).json({
            success: false,
            message: resolved.error || `Payment method "${paymentMethod}" is not enabled or available for payments.`
          });
        }

        const methodConfig = resolved.method;
        resolvedPaymentMethodName = methodConfig.name;

        // Wallet Deposit amount policy is enforced on the server; subscription, job and campaign payments are untouched.
        if (effectiveType === 'Wallet Deposit') {
          const isJobTierDeposit = typeof requestedPlanId === 'string' && requestedPlanId.trim().startsWith('job_tier_');
          const fixedAmounts = Array.isArray(methodConfig.walletDepositFixedAmounts)
            ? methodConfig.walletDepositFixedAmounts.filter((item) => item && item.enabled && Number.isSafeInteger(item.amount) && item.amount > 0)
            : [];
          // Paid-job top-ups always require one of this payment method's enabled fixed amounts,
          // even when standard wallet deposits permit custom amounts. Campaign deposits are unchanged.
          const customAmountAllowed = !isJobTierDeposit && methodConfig.walletDepositAllowCustomAmount !== false;
          const isConfiguredFixedAmount = fixedAmounts.some((item) => item.amount === enforcedAmount);
          if (!customAmountAllowed && !isConfiguredFixedAmount) {
            return res.status(400).json({
              success: false,
              message: fixedAmounts.length
                ? `Please select one of the enabled fixed deposit amounts for ${methodConfig.name}.`
                : `Wallet deposits are not currently configured for ${methodConfig.name}. Please contact support.`
            });
          }
          if (customAmountAllowed && (!Number.isSafeInteger(enforcedAmount) || enforcedAmount <= 0)) {
            return res.status(400).json({ success: false, message: 'Wallet deposit amount must be a positive whole PKR amount.' });
          }
          if (customAmountAllowed && !isConfiguredFixedAmount && methodConfig.walletDepositMinimumAmount !== undefined && enforcedAmount < methodConfig.walletDepositMinimumAmount) {
            return res.status(400).json({
              success: false,
              message: `Minimum wallet deposit for ${methodConfig.name} is PKR ${Number(methodConfig.walletDepositMinimumAmount).toLocaleString()}.`
            });
          }
          if (customAmountAllowed && !isConfiguredFixedAmount && methodConfig.walletDepositMaximumAmount !== undefined && enforcedAmount > methodConfig.walletDepositMaximumAmount) {
            return res.status(400).json({
              success: false,
              message: `Maximum wallet deposit for ${methodConfig.name} is PKR ${Number(methodConfig.walletDepositMaximumAmount).toLocaleString()}.`
            });
          }
        }

        // 1. Transaction ID requirement
        if (methodConfig.transactionIdRequired && !cleanTid) {
          return res.status(400).json({
            success: false,
            message: `Please enter the ${methodConfig.transactionIdLabel || 'Transaction ID (TID)'}.`
          });
        }

        // 2. Receipt Screenshot requirement
        if (methodConfig.screenshotRequired && !cleanScreenshot) {
          return res.status(400).json({
            success: false,
            message: `Please upload a ${methodConfig.screenshotLabel || 'Payment Receipt Screenshot'}.`
          });
        }

        // At least one proof mechanism must be present for manual payments
        if (!cleanTid && !cleanScreenshot) {
          return res.status(400).json({
            success: false,
            message: 'Please provide either the Transaction ID or upload a Payment Receipt Screenshot.'
          });
        }

        // 3. Sender Name requirement
        if (methodConfig.senderNameRequired && !cleanSenderName) {
          return res.status(400).json({
            success: false,
            message: `Please enter the ${methodConfig.senderNameLabel || 'Sender Name / Account Holder'}.`
          });
        }

        // 4. Sender Phone / Mobile / Account requirement
        if (methodConfig.senderPhoneRequired && !cleanSenderPhone) {
          return res.status(400).json({
            success: false,
            message: `Please enter the ${methodConfig.senderPhoneLabel || 'Sender Mobile / Account Number'}.`
          });
        }

        // 5. Depositor Note requirement & extraction
        let userNoteContent = '';
        if (typeof userNote === 'string') {
          userNoteContent = userNote.trim();
        } else if (typeof proofNote === 'string') {
          const sepIdx = proofNote.indexOf('--- Custom Proof Details ---');
          const notePart = sepIdx !== -1 ? proofNote.substring(0, sepIdx) : proofNote;
          userNoteContent = notePart.replace(/^User Note:\s*/i, '').trim();
        }

        // Defang user note so it cannot contain the reserved separator token
        userNoteContent = userNoteContent
          .replace(/--+[\s\t]*Custom Proof Details[\s\t]*--+/gi, '[Custom Proof Details]')
          .trim();

        if (methodConfig.proofNoteRequired && !userNoteContent) {
          return res.status(400).json({
            success: false,
            message: `Please provide ${methodConfig.proofNoteLabel || 'a deposit note'}.`
          });
        }

        // 6. Custom Proof Fields requirements (validated strictly against authoritative saved definitions)
        const authoritativeCustomLines: string[] = [];

        if (Array.isArray(methodConfig.customFields) && methodConfig.customFields.length > 0) {
          const submittedCustomAnswers = extractCustomFieldAnswers(
            proofNote,
            req.body?.customFieldValues,
            req.body?.customFields
          );

          const sortedFields = [...methodConfig.customFields].sort(
            (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0)
          );

          for (const cf of sortedFields) {
            const cleanId = String(cf.id || '').trim().toLowerCase();
            const cleanLabel = String(cf.label || '').trim().toLowerCase();
            const strippedLabel = String(cf.label || '').replace(/[:\r\n]+/g, ' ').trim().toLowerCase();

            const submittedVal =
              submittedCustomAnswers.get(cleanId) ??
              submittedCustomAnswers.get(cleanLabel) ??
              submittedCustomAnswers.get(strippedLabel) ??
              '';

            const trimmedVal = typeof submittedVal === 'string' ? submittedVal.trim() : String(submittedVal || '').trim();
            const isMissing = !trimmedVal || trimmedVal === 'N/A';

            if (cf.required && isMissing) {
              return res.status(400).json({
                success: false,
                message: `Please enter the required field "${cf.label}".`
              });
            }

            if (!isMissing) {
              if (cf.type === 'number') {
                const numericClean = trimmedVal.replace(/[\s,]+/g, '');
                if (!/^-?\d+(\.\d+)?$/.test(numericClean)) {
                  return res.status(400).json({
                    success: false,
                    message: `Field "${cf.label}" must be a valid number.`
                  });
                }
              }
              if (trimmedVal.length > 500) {
                return res.status(400).json({
                  success: false,
                  message: `Field "${cf.label}" exceeds maximum allowed length.`
                });
              }

              // Use authoritative label from saved configuration, sanitized of line breaks and colons
              const safeLabel = String(cf.label || '').replace(/[\r\n:]+/g, ' ').trim();
              const safeVal = trimmedVal.replace(/[\r\n]+/g, ' ').trim();
              if (safeLabel && safeVal) {
                authoritativeCustomLines.push(`${safeLabel}: ${safeVal}`);
              }
            }
          }
        }

        let authoritativeProofNote = '';
        if (authoritativeCustomLines.length > 0) {
          const header = userNoteContent ? `User Note: ${userNoteContent}` : 'User Note:';
          authoritativeProofNote = `${header}\n\n--- Custom Proof Details ---\n${authoritativeCustomLines.join('\n')}`;
        } else {
          authoritativeProofNote = userNoteContent;
        }

        if (effectiveType === 'Job Posting') {
          authoritativeJobProofNote = authoritativeProofNote;
        }
      }

      if (cleanTid) {
        const existingTid = await PaymentRepository.findByTransactionIdAsync(cleanTid);
        if (existingTid) {
          return res.status(409).json({
            success: false,
            message: `A transaction with reference ID ${cleanTid} has already been recorded.`
          });
        }
      }

      const tid = cleanTid || `TXN-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

      let previousWalletBalance = 0;
      if (paymentMethod === 'Wallet Balance') {
        if (!Number.isFinite(enforcedAmount) || (enforcedAmount <= 0 && !isAdFreeOverride)) {
          return res.status(400).json({
            success: false,
            message: 'A positive payment amount is required for Wallet Balance transactions.'
          });
        }
        if (effectiveType === 'Job Posting' && safeJobIdRef) {
          if (!targetJob || targetJob.status === 'Approved' || targetJob.status !== 'Pending') {
            return res.status(409).json({
              success: false,
              message: 'This job has already been paid for or is already active.'
            });
          }
        }
        const user = await UserRepository.getByIdAsync(effectiveUserId);
        const rawBal = Number(user?.walletBalance || 0);
        previousWalletBalance = Number.isFinite(rawBal) && rawBal >= 0 ? rawBal : 0;
        if (!user || previousWalletBalance < enforcedAmount) {
          return res.status(400).json({
            success: false,
            message: `Insufficient wallet balance. Required: ${enforcedAmount} PKR, Available: ${user?.walletBalance || 0} PKR.`
          });
        }
      }

      const requestedPlanDetails = (req as any).requestedPlanDetails;
      const effectiveJobTitleRef = jobTitleRef || safeAdTitleRef || (
        requestedPlanDetails?.requestedPlanName
          ? `Plan Request: ${requestedPlanDetails.requestedPlanName} (PKR ${Number(requestedPlanDetails.requestedPackageSnapshot?.pricePkr || 0).toLocaleString()})`
          : undefined
      );

      const newTx = await PaymentRepository.createAsync({
        amount: enforcedAmount,
        currency: effectiveCurrency,
        type: effectiveType,
        ...(safeSubscriptionPlan ? { plan: safeSubscriptionPlan } : {}),
        ...(effectiveType === 'Subscription' ? { packageSnapshot: (req as any).packageSnapshot } : {}),
        ...(effectiveType === 'Wallet Deposit' && requestedPlanDetails ? {
          requestedPlanId: requestedPlanDetails.requestedPlanId,
          requestedPlanName: requestedPlanDetails.requestedPlanName,
          requestedPackageSnapshot: requestedPlanDetails.requestedPackageSnapshot
        } : {}),
        ...(effectiveType === 'Wallet Deposit' && (req as any).requestedCampaignPurchase ? {
          requestedPlanId: (req as any).requestedCampaignPurchase.requestedPlanId,
          requestedPlanName: `${String((req as any).requestedCampaignPurchase.placement || 'Campaign')} (${String((req as any).requestedCampaignPurchase.durationDisplay || (req as any).requestedCampaignPurchase.durationPresetId || 'Selected package')})`,
          adTitleRef: `Your Ad Here — ${String((req as any).requestedCampaignPurchase.placement || 'Campaign')}`,
          requestedCampaignPurchase: (req as any).requestedCampaignPurchase,
          campaignPurchaseStatus: 'AWAITING_PAYMENT_VERIFICATION'
        } : {}),
        ...(effectiveType === 'Wallet Deposit' && (req as any).requestedJobPurchase ? {
          requestedPlanId: (req as any).requestedJobPurchase.requestedPlanId,
          requestedPlanName: `${String((req as any).requestedJobPurchase.tierName || 'Job Posting')} (${Number((req as any).requestedJobPurchase.durationDays || 30)} days)`,
          jobTitleRef: `Your Job Here — ${String((req as any).requestedJobPurchase.tierName || 'Paid Job Tier')}`,
          requestedJobPurchase: (req as any).requestedJobPurchase,
          jobPurchaseStatus: 'AWAITING_PAYMENT_VERIFICATION'
        } : {}),
        ...(effectiveType === 'CV Design Purchase' ? {
          cvTemplateId: (req as any).cvPurchaseSnapshot.templateId,
          cvPurchaseSnapshot: (req as any).cvPurchaseSnapshot
        } : {}),
        status: 'Pending',
        paymentMethod: resolvedPaymentMethodName,
        ...(paymentMethod === 'Wallet Balance' ? { walletMutationState: 'NONE' as WalletMutationState } : {}),
        transactionId: tid,
        ...(cleanIdempotencyKey ? { idempotencyKey: cleanIdempotencyKey } : {}),
        senderName: cleanSenderName || senderName || effectiveUserName || 'Customer',
        senderPhoneOrAccount: cleanSenderPhone || senderPhoneOrAccount,
        depositBankOrWalletName,
        proofScreenshotUrl: effectiveType === 'Job Posting' ? cleanScreenshot : (cleanScreenshot || proofScreenshotUrl),
        proofNote: effectiveType === 'Job Posting' && paymentMethod !== 'Wallet Balance'
          ? (authoritativeJobProofNote || undefined)
          : proofNote,
        userId: effectiveUserId,
        userName: effectiveUserName,
        userEmail: effectiveUserEmail,
        jobTitleRef: effectiveJobTitleRef,
        jobIdRef: safeJobIdRef,
        ...(safeAdIdRef ? { adIdRef: safeAdIdRef } : {}),
        ...(safeAdTitleRef ? { adTitleRef: safeAdTitleRef } : {}),
        ...(resolvedAdPricingSnapshot ? { adPricingSnapshot: resolvedAdPricingSnapshot } : {}),
        ...(resolvedJobPricingSnapshot ? { jobPricingSnapshot: resolvedJobPricingSnapshot } : {}),
        pricingBreakdown,
        createdAt: new Date().toISOString()
      });

      // Record the exact pending job Purchase ID before a manual proof enters review.
      // This blocks content approval until PaymentRepository.verify marks this same purchase Paid.
      if (effectiveType === 'Job Posting' && safeJobIdRef && enforcedAmount > 0 && paymentMethod !== 'Wallet Balance') {
        const pendingPaymentJob = await JobRepository.update(safeJobIdRef, {
          paymentStatus: 'Pending',
          paymentTransactionId: String(newTx.id),
          pendingJobPricingSnapshot: resolvedJobPricingSnapshot
        });
        if (!pendingPaymentJob) {
          return res.status(503).json({
            success: false,
            transaction: newTx,
            message: 'Payment proof was recorded, but the linked job payment state needs reconciliation. Job content approval remains blocked until this Purchase ID is reconciled.'
          });
        }
      }

      let finalStatus: 'Pending' | 'Success' = 'Pending';

      if (paymentMethod === 'Wallet Balance') {
        let walletMutationState: WalletMutationState = 'NONE';
        let effectiveBalanceBefore = previousWalletBalance;
        let effectiveBalanceAfter = previousWalletBalance;

        try {
          if (effectiveType === 'CV Design Purchase') {
            const purchaseSnapshot = (req as any).cvPurchaseSnapshot;
            await persistTransactionState(
              newTx.id,
              { walletMutationState: 'DEDUCTING', updatedAt: new Date().toISOString() },
              { key: 'walletMutationState', expected: 'DEDUCTING' }
            );
            walletMutationState = 'DEDUCTING';
            newTx.walletMutationState = 'DEDUCTING';
            const purchase = purchaseSnapshot?.kind === 'package'
              ? await UserRepository.purchaseCvPackageWithWalletAsync(effectiveUserId, enforcedAmount, purchaseSnapshot, newTx.id)
              : await UserRepository.purchaseCvDesignWithWalletAsync(
                  effectiveUserId,
                  enforcedAmount,
                  {
                    templateId: purchaseSnapshot.templateId,
                    templateName: purchaseSnapshot.templateName,
                    transactionId: newTx.id,
                    amount: enforcedAmount,
                    purchasedAt: new Date().toISOString()
                  }
                );
            if (!purchase.ok || !purchase.user) {
              walletMutationState = 'NONE';
              const reason = purchase.reason === 'already_owned'
                ? 'You already own this CV design.'
                : purchase.reason === 'insufficient'
                  ? 'Your wallet balance is insufficient for this CV purchase.'
                  : 'Your account could not be updated for this CV purchase.';
              throw new Error(reason);
            }
            walletMutationState = 'DEDUCTED';
            effectiveBalanceAfter = Number(purchase.user.walletBalance);
            effectiveBalanceBefore = effectiveBalanceAfter + enforcedAmount;
            await persistTransactionState(
              newTx.id,
              {
                walletMutationState: 'DEDUCTED',
                balanceBefore: effectiveBalanceBefore,
                balanceAfter: effectiveBalanceAfter,
                cvEntitlementGranted: purchaseSnapshot?.kind !== 'package',
                cvPackageEntitlementGranted: purchaseSnapshot?.kind === 'package',
                updatedAt: new Date().toISOString()
              }
            );
            newTx.walletMutationState = 'DEDUCTED';
            newTx.cvEntitlementGranted = purchaseSnapshot?.kind !== 'package';
            newTx.cvPackageEntitlementGranted = purchaseSnapshot?.kind === 'package';
          } else if (effectiveType === 'Subscription') {
            await persistTransactionState(
              newTx.id,
              { walletMutationState: 'DEDUCTING', updatedAt: new Date().toISOString() },
              { key: 'walletMutationState', expected: 'DEDUCTING' }
            );
            walletMutationState = 'DEDUCTING';
            newTx.walletMutationState = 'DEDUCTING';

            const subDurationDays = authoritativeSubDuration;
            const subscriptionActivatedAt = new Date().toISOString();
            const subscriptionExpiresAt = new Date(Date.now() + subDurationDays * 24 * 60 * 60 * 1000).toISOString();
            const walletPackageSnapshot = (req as any).packageSnapshot || {};
            const walletFeatureSnapshots = Array.isArray(walletPackageSnapshot.featureSnapshots) ? walletPackageSnapshot.featureSnapshots : [];
            const walletUserBeforePurchase = await UserRepository.getByIdAsync(effectiveUserId);
            const walletEntitlements = { ...(walletUserBeforePurchase?.subscriptionEntitlements || {}) };
            for (const feature of walletFeatureSnapshots) {
              const featureId = String(feature?.id || '');
              if (!featureId) continue;
              const featureDays = Number.isInteger(Number(feature.durationDays)) && Number(feature.durationDays) > 0 ? Math.min(subDurationDays, Number(feature.durationDays)) : subDurationDays;
              walletEntitlements[featureId] = {
                enabled: true,
                grantedAt: subscriptionActivatedAt,
                expiresAt: new Date(Date.now() + featureDays * 24 * 60 * 60 * 1000).toISOString(),
                includedSlots: Number.isInteger(Number(feature.includedSlots)) ? Math.max(0, Number(feature.includedSlots)) : 0,
                remainingSlots: Number.isInteger(Number(feature.includedSlots)) ? Math.max(0, Number(feature.includedSlots)) : 0,
                slotDurationDays: Number.isInteger(Number(feature.slotDurationDays)) ? Math.max(1, Number(feature.slotDurationDays)) : subDurationDays,
                ...(typeof feature.unlimitedMessages === 'boolean' ? { unlimitedMessages: feature.unlimitedMessages } : {}),
                ...(Number.isInteger(Number(feature.monthlyMessageQuota)) && Number(feature.monthlyMessageQuota) >= 1 ? { monthlyMessageQuota: Number(feature.monthlyMessageQuota) } : {}),
                ...(featureId === 'campaign_credits' && Array.isArray(feature.campaignCredits) ? { campaignCredits: feature.campaignCredits.map((credit: any) => ({ placement: String(credit.placement), durationHours: Number(credit.durationHours), smsRecipientsCount: Number(credit.smsRecipientsCount || 0), includedQuantity: Number(credit.quantity), remaining: Number(credit.quantity) })) } : {}),
                sourcePackageId: String(walletPackageSnapshot.id || '')
              };
            }
            let updatedUser: any = null;
            try {
              updatedUser = await UserRepository.deductWalletBalanceAsync(
                effectiveUserId,
                enforcedAmount,
                {
                  membershipTier: safeSubscriptionPlan || 'Pro Alerts',
                  membershipStatus: 'Active',
                  subscriptionExpiresAt,
                  subscriptionEntitlements: walletEntitlements,
                  // New featureless plans are explicitly empty; legacy fallback applies only to older records.
                  subscriptionFeatureIds: walletFeatureSnapshots.length
                    ? walletFeatureSnapshots.map((feature: any) => String(feature.id))
                    : ['__no_features__']
                }
              );
            } catch (deductErr) {
              walletMutationState = 'UNCERTAIN';
              throw deductErr;
            }

            if (!updatedUser) {
              walletMutationState = 'NONE';
              throw new Error('Failed to deduct wallet balance and activate subscription.');
            }

            if (walletPackageSnapshot.cvBenefitsEnabled === true) {
              try {
                const benefits = walletPackageSnapshot.cvBenefits || {};
                const cvGrant = await UserRepository.grantCvPackageEntitlementAsync(effectiveUserId, {
                  packageId: `subscription:${walletPackageSnapshot.id}`,
                  packageName: `${String(walletPackageSnapshot.name || safeSubscriptionPlan || 'Subscription')} CV Benefits`,
                  pricePkr: enforcedAmount,
                  durationDays: subDurationDays,
                  cvCreateLimit: Number(benefits.cvCreateLimit ?? 0),
                  editLimit: Number(benefits.editLimit ?? 0),
                  pdfExportLimit: Number(benefits.pdfExportLimit ?? 0),
                  atsExportLimit: Number(benefits.atsExportLimit ?? 0),
                  shareLimit: Number(benefits.shareLimit ?? 0),
                  noWatermark: benefits.noWatermark === true,
                  premiumDesignIds: Array.isArray(benefits.premiumDesignIds) ? benefits.premiumDesignIds : []
                }, String(newTx.id));
                if (!cvGrant) throw new Error('Subscription was charged, but its CV benefits could not be saved.');
              } catch (cvBenefitError) {
                walletMutationState = 'UNCERTAIN';
                throw cvBenefitError;
              }
            }

            walletMutationState = 'DEDUCTED';
            effectiveBalanceAfter = Number(updatedUser.walletBalance);
            effectiveBalanceBefore = effectiveBalanceAfter + enforcedAmount;
            await persistTransactionState(
              newTx.id,
              {
                walletMutationState: 'DEDUCTED',
                balanceBefore: effectiveBalanceBefore,
                balanceAfter: effectiveBalanceAfter,
                ...(walletPackageSnapshot.cvBenefitsEnabled === true ? { cvPackageEntitlementGranted: true } : {}),
                updatedAt: new Date().toISOString()
              }
            );
            newTx.walletMutationState = 'DEDUCTED';
            if (walletPackageSnapshot.cvBenefitsEnabled === true) newTx.cvPackageEntitlementGranted = true;
          } else {
            if ((effectiveType === 'Advertisement' || effectiveType === 'Job Posting') && enforcedAmount > 0) {
              await persistTransactionState(
                newTx.id,
                { walletMutationState: 'DEDUCTING', escrowStatus: 'HOLDING', escrowAmount: enforcedAmount, updatedAt: new Date().toISOString() },
                { key: 'walletMutationState', expected: 'DEDUCTING' }
              );
              walletMutationState = 'DEDUCTING';
              newTx.walletMutationState = 'DEDUCTING';
              newTx.escrowStatus = 'HOLDING';
              newTx.escrowAmount = enforcedAmount;

              let heldUser: any = null;
              try {
                heldUser = await UserRepository.holdWalletBalanceInEscrowAsync(
                  effectiveUserId,
                  enforcedAmount,
                  `hold-${newTx.id}`
                );
              } catch (holdErr) {
                walletMutationState = 'UNCERTAIN';
                throw holdErr;
              }
              if (!heldUser) {
                walletMutationState = 'NONE';
                throw new Error(effectiveType === 'Job Posting'
                  ? 'Insufficient available wallet balance for this job posting.'
                  : 'Insufficient available wallet balance for campaign escrow.');
              }

              walletMutationState = 'DEDUCTED';
              newTx.escrowStatus = 'HELD';
              newTx.escrowAmount = enforcedAmount;
              effectiveBalanceAfter = Number(heldUser.walletBalance);
              effectiveBalanceBefore = effectiveBalanceAfter + enforcedAmount;
              const heldAmount = Number(heldUser.walletEscrowBalance || 0);
              await persistTransactionState(newTx.id, {
                walletMutationState: 'DEDUCTED',
                escrowStatus: 'HELD',
                escrowAmount: enforcedAmount,
                escrowBalanceAfter: heldAmount,
                balanceBefore: effectiveBalanceBefore,
                balanceAfter: effectiveBalanceAfter,
                updatedAt: new Date().toISOString()
              });
              newTx.walletMutationState = 'DEDUCTED';
              newTx.escrowStatus = 'HELD';
              newTx.escrowAmount = enforcedAmount;
              newTx.escrowBalanceAfter = heldAmount;
            } else if (enforcedAmount > 0) {
              await persistTransactionState(
                newTx.id,
                { walletMutationState: 'DEDUCTING', updatedAt: new Date().toISOString() },
                { key: 'walletMutationState', expected: 'DEDUCTING' }
              );
              walletMutationState = 'DEDUCTING';
              newTx.walletMutationState = 'DEDUCTING';

              let updatedUser: any = null;
              try {
                updatedUser = await UserRepository.deductWalletBalanceAsync(effectiveUserId, enforcedAmount);
              } catch (deductErr) {
                walletMutationState = 'UNCERTAIN';
                throw deductErr;
              }

              if (!updatedUser) {
                walletMutationState = 'NONE';
                throw new Error('Failed to deduct wallet balance.');
              }

              walletMutationState = 'DEDUCTED';
              effectiveBalanceAfter = Number(updatedUser.walletBalance);
              effectiveBalanceBefore = effectiveBalanceAfter + enforcedAmount;
              await persistTransactionState(
                newTx.id,
                {
                  walletMutationState: 'DEDUCTED',
                  balanceBefore: effectiveBalanceBefore,
                  balanceAfter: effectiveBalanceAfter,
                  updatedAt: new Date().toISOString()
                }
              );
              newTx.walletMutationState = 'DEDUCTED';
            }

            if (effectiveType === 'Job Posting' && safeJobIdRef && enforcedAmount > 0) {
              // Wallet payment completes the payment leg only. Keep the job pending
              // moderation until its content is separately approved by an administrator.
              const paymentVerifiedAt = new Date().toISOString();
              const paymentMarkedJob = await JobRepository.update(safeJobIdRef, {
                paymentStatus: 'Paid',
                paymentTransactionId: String(newTx.id),
                paymentVerifiedAt,
                ...(resolvedJobPricingSnapshot ? { paidJobPricingSnapshot: resolvedJobPricingSnapshot } : {})
              });
              if (!paymentMarkedJob) {
                throw new Error('Wallet payment was deducted but the linked pending job payment state could not be saved. Wallet reconciliation is required.');
              }
            }
          }

          const verifiedAt = new Date().toISOString();
          await PaymentRepository.updateAsync(newTx.id, {
            status: 'Success',
            walletMutationState,
            verifiedAt,
            balanceBefore: effectiveBalanceBefore,
            balanceAfter: effectiveBalanceAfter
          });
          newTx.status = 'Success';
          newTx.walletMutationState = walletMutationState;
          newTx.verifiedAt = verifiedAt;
          newTx.balanceBefore = effectiveBalanceBefore;
          newTx.balanceAfter = effectiveBalanceAfter;
          finalStatus = 'Success';
          if (effectiveType === 'Subscription') {
            try {
              const renewedUser = await UserRepository.getByIdAsync(effectiveUserId);
              await triggerUnifiedEvent('subscription.renewed', {
                userId: String(effectiveUserId),
                expiryDate: String(renewedUser?.subscriptionExpiresAt || '').slice(0, 10),
                eventId: String(effectiveUserId) + ':renewed:' + String(renewedUser?.subscriptionExpiresAt || '')
              });
            } catch (eventError: any) {
              console.warn('[Unified Notification Scheduler] Wallet subscription event failed:', eventError?.message || eventError);
            }
          }
        } catch (walletProcessingErr: any) {
          const failureReason = walletProcessingErr?.message || 'Wallet Balance processing failed.';
          let escrowReleaseConfirmed = false;

          // If the wallet hold succeeded but transaction finalization failed, release that hold
          // immediately instead of leaving money stranded without a campaign record.
          if ((effectiveType === 'Advertisement' || effectiveType === 'Job Posting') && walletMutationState === 'DEDUCTED' && newTx.escrowStatus === 'HELD') {
            try {
              const restoredUser = await UserRepository.settleWalletEscrowAsync(
                effectiveUserId,
                enforcedAmount,
                `settle-${newTx.id}`,
                true
              );
              if (restoredUser) {
                const refundReferenceId = effectiveType === 'Job Posting'
                  ? `JOB-REF-${newTx.transactionId || newTx.id}`
                  : `AD-REF-${newTx.transactionId || newTx.id}`;
                const refundedTx = await PaymentRepository.updateAsync(newTx.id, {
                  status: 'Refunded',
                  walletMutationState: 'ROLLED_BACK',
                  escrowStatus: 'RELEASED',
                  refunded: true,
                  refundedAmount: enforcedAmount,
                  refundedAt: new Date().toISOString(),
                  refundReferenceId,
                  balanceAfter: Number(restoredUser.walletBalance),
                  rejectionReason: failureReason
                });
                if (refundedTx) {
                  Object.assign(newTx, refundedTx);
                  escrowReleaseConfirmed = true;
                }
              }
            } catch (releaseErr) {
              console.error('[Transactions] Campaign escrow release after wallet processing failure is uncertain:', releaseErr);
            }
          }

          if (!escrowReleaseConfirmed) {
            const nextStatus = canSafelyMarkTransactionFailed(walletMutationState) ? 'Failed' : 'Pending';
            await PaymentRepository.updateAsync(newTx.id, {
              status: nextStatus,
              walletMutationState,
              ...(newTx.escrowStatus === 'HELD' ? { escrowStatus: 'SETTLING_RELEASE' } : {}),
              rejectionReason: failureReason
            });
            newTx.status = nextStatus;
            newTx.walletMutationState = walletMutationState;
            newTx.rejectionReason = failureReason;
          }
          throw walletProcessingErr;
        }
      }

      const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
        user: effectiveUserName || 'User',
        role: 'Member',
        action: finalStatus === 'Success' ? 'Payment Completed (Wallet)' : 'Payment Proof Submitted',
        target: `${enforcedAmount} ${effectiveCurrency} via ${resolvedPaymentMethodName} (Ref: ${tid})`,
        status: 'Success',
        metadata: {
          transactionId: tid,
          amount: enforcedAmount,
          paymentMethod,
          paymentMethodId: paymentMethod,
          paymentMethodName: resolvedPaymentMethodName,
          type: effectiveType
        }
      }, 'POST /api/transactions');

      if (effectiveUserId) {
        try {
          await NotificationRepository.createAsync({
            userId: effectiveUserId,
            title: finalStatus === 'Success' && effectiveType === 'Subscription' ? 'Subscription Purchased' : (finalStatus === 'Success' ? 'Payment Approved' : 'Payment Submitted'),
            message: finalStatus === 'Success' && effectiveType === 'Subscription' && paymentMethod === 'Wallet Balance'
              ? `Your ${safeSubscriptionPlan || 'subscription'} package has been activated. PKR ${enforcedAmount.toLocaleString()} was deducted from your wallet; remaining balance: PKR ${Number(newTx.balanceAfter || 0).toLocaleString()}.`
              : finalStatus === 'Success'
                ? `Your payment of ${enforcedAmount} ${effectiveCurrency} for ${effectiveType} via ${resolvedPaymentMethodName} has been processed.`
                : `Your payment of ${enforcedAmount} ${effectiveCurrency} for ${effectiveType} via ${resolvedPaymentMethodName} has been submitted for review.`,
            type: finalStatus === 'Success' ? 'success' : 'info',
            eventId: finalStatus === 'Success' ? `payment-approved-${newTx.id}` : `payment-submitted-${newTx.id}`,
            idempotencyKey: finalStatus === 'Success' ? `payment-approved-${newTx.id}` : `payment-submitted-${newTx.id}`,
            metadata: {
              transactionId: newTx.id,
              amount: enforcedAmount,
              type: effectiveType,
              actionType: 'view_wallet',
              actionLabel: 'Open Dashboard',
              actionTab: 'overview',
              targetId: newTx.id,
              ...(paymentMethod === 'Wallet Balance' ? { balanceAfter: Number(newTx.balanceAfter || 0) } : {})
            }
          });
        } catch (notifErr) {
          console.error('[Notification Submission Trigger Error]:', notifErr);
        }
      }

      // Dispatch real-time activity notification to Administrators with direct action button
      try {
        const adminEventId = `admin-tx-notif-${newTx.id}`;
        const isPendingProof = finalStatus !== 'Success';
        await NotificationRepository.createAsync({
          userId: 'admin',
          forAdmin: true,
          recipientRole: 'admin',
          title: isPendingProof
            ? `New ${effectiveType} Verification Request - PKR ${enforcedAmount.toLocaleString()}`
            : `Completed ${effectiveType} - PKR ${enforcedAmount.toLocaleString()}`,
          message: `${effectiveUserName || 'A user'} submitted a ${effectiveType} of PKR ${enforcedAmount.toLocaleString()} via ${resolvedPaymentMethodName}.${effectiveJobTitleRef ? ` Ref Job: "${effectiveJobTitleRef}".` : ''} Ref: ${tid}. ${isPendingProof ? 'Admin approval required.' : 'Completed via wallet balance.'}`,
          type: isPendingProof ? 'warning' : 'success',
          channel: 'in-app',
          eventId: adminEventId,
          idempotencyKey: adminEventId,
          metadata: {
            actionType: 'review_deposit',
            actionLabel: isPendingProof ? 'Review Payment' : 'View Transaction',
            actionTab: 'payment-proofs',
            targetId: newTx.id,
            transactionId: newTx.id,
            amount: enforcedAmount,
            type: effectiveType,
            userName: effectiveUserName,
            userId: effectiveUserId
          }
        }, 'System - Financial Notifications');
      } catch (adminNotifErr) {
        console.error('[Admin Notification Deposit Error]:', adminNotifErr);
      }

      const hasProof = Boolean(typeof newTx?.proofScreenshotUrl === 'string' && newTx.proofScreenshotUrl.trim().length > 0);
      const responseTx = hasProof && String(newTx.proofScreenshotUrl).length > 65536
        ? (() => {
            const { proofScreenshotUrl: _omittedLargeProof, ...lightTx } = newTx;
            return { ...lightTx, hasProofScreenshot: true };
          })()
        : { ...newTx, hasProofScreenshot: hasProof };

      return res.status(201).json({
        success: true,
        transaction: responseTx,
        message: finalStatus === 'Success'
          ? 'Payment processed and verified immediately via wallet balance!'
          : 'Payment proof submitted successfully! Administrator verification is pending.',
        ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
      });
    } finally {
      activeUserTransactionLocks.delete(userLockKey);
    }
  } catch (err: any) {
    return sendSafeTransactionError(res, err, 'Error creating transaction');
  }
});

// 3. Resubmit rejected proof against the same immutable purchase transaction.
transactionRouter.patch('/:id/resubmit', requireAuth, async (req: any, res) => {
  try {
    const userId = String(req.user?.userId || req.user?.id || '').trim();
    if (!userId) return res.status(401).json({ success: false, message: 'Authentication required.' });

    const tx = await PaymentRepository.getByIdAsync(String(req.params.id));
    if (!tx) return res.status(404).json({ success: false, message: 'Purchase transaction not found.' });
    if (String(tx.userId || '') !== userId) {
      return res.status(403).json({ success: false, message: 'You cannot resubmit proof for another account.' });
    }
    if (tx.status !== 'Failed' || tx.paymentResubmissionAllowed !== true) {
      return res.status(409).json({ success: false, message: 'This Purchase ID is not eligible for payment-proof resubmission.' });
    }
    if ((!['Advertisement', 'Job Posting', 'Job Posting Fee'].includes(String(tx.type)) && !(tx.type === 'Wallet Deposit' && (Boolean(tx.requestedCampaignPurchase) || Boolean(tx.requestedJobPurchase)))) || tx.paymentMethod === 'Wallet Balance') {
      return res.status(409).json({ success: false, message: 'Only rejected manual Ad Here or Job Posting payments can be resubmitted through this action.' });
    }

    const settingsResult = await PaymentSettingsRepository.getPublicSettings();
    const settings = settingsResult?.settings || null;
    if (!settingsResult?.isConfigured || !settings) {
      return res.status(503).json({ success: false, message: 'Payment instructions are temporarily unavailable. Your Purchase ID has not been changed.' });
    }
    const resolvedMethod = resolvePaymentMethod(String(tx.paymentMethod || ''), settings);
    if (!resolvedMethod.method) {
      return res.status(409).json({ success: false, message: resolvedMethod.error || 'The original payment method is no longer enabled. Contact support before paying again.' });
    }
    const methodConfig = resolvedMethod.method;

    const rawTid = typeof req.body?.transactionId === 'string' ? req.body.transactionId.trim().slice(0, 160) : '';
    const cleanScreenshot = typeof req.body?.proofScreenshotUrl === 'string' ? req.body.proofScreenshotUrl.trim() : '';
    const cleanSenderName = typeof req.body?.senderName === 'string' ? req.body.senderName.trim().slice(0, 120) : '';
    const cleanSenderPhone = typeof req.body?.senderPhoneOrAccount === 'string' ? req.body.senderPhoneOrAccount.trim().slice(0, 80) : '';
    const cleanBank = typeof req.body?.depositBankOrWalletName === 'string' ? req.body.depositBankOrWalletName.trim().slice(0, 120) : '';
    let cleanProofNote = typeof req.body?.proofNote === 'string' ? req.body.proofNote.trim().slice(0, 2000) : '';

    if (methodConfig.transactionIdRequired && !rawTid) {
      return res.status(400).json({ success: false, message: `Please enter the ${methodConfig.transactionIdLabel || 'Transaction ID (TID)'}.` });
    }
    if (methodConfig.screenshotRequired && !cleanScreenshot) {
      return res.status(400).json({ success: false, message: `Please upload a ${methodConfig.screenshotLabel || 'Payment Receipt Screenshot'}.` });
    }
    if (!rawTid && !cleanScreenshot) {
      return res.status(400).json({ success: false, message: 'Please provide a new transaction reference or payment receipt screenshot.' });
    }
    if (cleanScreenshot) {
      const validation = validateJobPostingReceiptScreenshot(cleanScreenshot);
      if (!validation.isValid) return res.status(validation.status).json({ success: false, message: validation.message });
    }
    if (methodConfig.senderNameRequired && !cleanSenderName) {
      return res.status(400).json({ success: false, message: `Please enter the ${methodConfig.senderNameLabel || 'Sender Name / Account Holder'}.` });
    }
    if (methodConfig.senderPhoneRequired && !cleanSenderPhone) {
      return res.status(400).json({ success: false, message: `Please enter the ${methodConfig.senderPhoneLabel || 'Sender Mobile / Account Number'}.` });
    }
    if (methodConfig.proofNoteRequired && !cleanProofNote) {
      return res.status(400).json({ success: false, message: `Please provide ${methodConfig.proofNoteLabel || 'a payment note'}.` });
    }

    const resubmissionAnswers = extractCustomFieldAnswers(cleanProofNote, req.body?.customFieldValues, req.body?.customFields);
    if (Array.isArray(methodConfig.customFields) && methodConfig.customFields.length > 0) {
      for (const field of methodConfig.customFields) {
        if (!field?.required) continue;
        const fieldId = String(field.id || '').trim().toLowerCase();
        const fieldLabel = String(field.label || '').trim().toLowerCase();
        const answer = resubmissionAnswers.get(fieldId) ?? resubmissionAnswers.get(fieldLabel) ?? '';
        if (!String(answer || '').trim()) {
          return res.status(400).json({ success: false, message: `Please enter the required field "${field.label}".` });
        }
      }
    }

    if (rawTid) {
      const existingReference = await PaymentRepository.findByTransactionIdAsync(rawTid);
      if (existingReference && String(existingReference.id) !== String(tx.id)) {
        return res.status(409).json({ success: false, message: 'This payment reference is already recorded against another transaction.' });
      }
    }

    cleanProofNote = cleanProofNote
      .replace(/-{2,}\s*Custom Proof Details\s*-{2,}/gi, '[Custom Proof Details]')
      .trim();

    // Persist custom proof answers using the administrator-defined labels, just as the
    // original payment submission does. Validation alone is not enough: finance reviewers
    // must be able to see the resubmitted custom details in Payment History.
    const authoritativeCustomLines = (Array.isArray(methodConfig.customFields) ? [...methodConfig.customFields] : [])
      .sort((a: any, b: any) => (Number(a.order) || 0) - (Number(b.order) || 0))
      .map((field: any) => {
        const fieldId = String(field?.id || '').trim().toLowerCase();
        const fieldLabel = String(field?.label || '').trim().toLowerCase();
        const strippedLabel = String(field?.label || '').replace(/[:\r\n]+/g, ' ').trim().toLowerCase();
        const answer = resubmissionAnswers.get(fieldId) ?? resubmissionAnswers.get(fieldLabel) ?? resubmissionAnswers.get(strippedLabel) ?? '';
        const safeLabel = String(field?.label || '').replace(/[\r\n:]+/g, ' ').trim();
        const safeValue = String(answer || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 500);
        return safeLabel && safeValue && safeValue !== 'N/A' ? `${safeLabel}: ${safeValue}` : '';
      })
      .filter(Boolean);
    if (authoritativeCustomLines.length > 0) {
      const userNote = cleanProofNote.replace(/^User Note:\s*/i, '').trim();
      cleanProofNote = `${userNote ? `User Note: ${userNote}` : 'User Note:'}\n\n--- Custom Proof Details ---\n${authoritativeCustomLines.join('\n')}`;
    }

    const updated = await PaymentRepository.updateAsync(String(tx.id), {
      status: 'Pending',
      ...(rawTid ? { transactionId: rawTid } : {}),
      ...(cleanScreenshot ? { proofScreenshotUrl: cleanScreenshot } : {}),
      ...(cleanSenderName ? { senderName: cleanSenderName } : {}),
      ...(cleanSenderPhone ? { senderPhoneOrAccount: cleanSenderPhone } : {}),
      ...(cleanBank ? { depositBankOrWalletName: cleanBank } : {}),
      ...(cleanProofNote ? { proofNote: cleanProofNote } : {}),
      paymentResubmissionAllowed: false,
      paymentResubmittedAt: new Date().toISOString(),
      rejectionReason: undefined,
      updatedAt: new Date().toISOString()
    });
    if (!updated) return res.status(503).json({ success: false, message: 'Your proof could not be saved. Please retry; the original Purchase ID is unchanged.' });

    await AuditRepository.addAfterPrimaryOperation({
      user: req.user?.name || 'Customer',
      role: req.user?.role || 'Member',
      action: 'Payment Proof Resubmitted',
      target: `Purchase ID ${tx.id} (${tx.amount} ${tx.currency || 'PKR'})`,
      status: 'Success',
      metadata: { transactionId: tx.id, type: tx.type, paymentMethod: tx.paymentMethod }
    }, 'PATCH /api/transactions/:id/resubmit');

    const resubmittedAtKey = String(updated.paymentResubmittedAt || Date.now());
    try {
      await NotificationRepository.createAsync({
        userId,
        title: 'Payment Proof Resubmitted',
        message: `New payment proof for Purchase ID ${tx.id} (PKR ${Number(tx.amount || 0).toLocaleString()}) has been submitted for administrator verification.`,
        type: 'info',
        channel: 'in-app',
        eventId: `payment-resubmitted-${tx.id}-${resubmittedAtKey}`,
        idempotencyKey: `payment-resubmitted-${tx.id}-${resubmittedAtKey}`,
        metadata: {
          actionType: 'view_wallet',
          actionLabel: 'View Payment Status',
          actionTab: 'overview',
          targetId: tx.id,
          transactionId: tx.id,
          amount: tx.amount,
          type: tx.type
        }
      });
    } catch (userResubmitNotifErr) {
      console.error('[User Notification Payment Resubmit Error]:', userResubmitNotifErr);
    }

    try {
      const adminResubmitId = `admin-tx-resubmit-${tx.id}-${resubmittedAtKey}`;
      await NotificationRepository.createAsync({
        userId: 'admin',
        forAdmin: true,
        recipientRole: 'admin',
        title: `Resubmitted Payment Proof - PKR ${Number(tx.amount || 0).toLocaleString()}`,
        message: `${req.user?.name || tx.userName || 'A user'} resubmitted proof for ${tx.type} (Purchase ID: ${tx.id}, Ref: ${updated.transactionId || tx.transactionId || tx.id}). Review required.`,
        type: 'warning',
        channel: 'in-app',
        eventId: adminResubmitId,
        idempotencyKey: adminResubmitId,
        metadata: {
          actionType: 'review_deposit',
          actionLabel: 'Review Resubmitted Proof',
          actionTab: 'payment-proofs',
          targetId: tx.id,
          transactionId: tx.id,
          amount: tx.amount,
          type: tx.type,
          userName: req.user?.name || tx.userName,
          userId
        }
      }, 'System - Financial Notifications');
    } catch (adminResubmitNotifErr) {
      console.error('[Admin Notification Payment Resubmit Error]:', adminResubmitNotifErr);
    }

    return res.json({
      success: true,
      transaction: updated,
      message: 'New payment proof has been submitted against the same Purchase ID. Administrator verification is pending.'
    });
  } catch (err: any) {
    return sendSafeTransactionError(res, err, 'Could not resubmit payment proof.');
  }
});

// 4. Admin Approve / Reject Payment Verification Proof
transactionRouter.patch('/:id/verify', requireAdminPermission('payments.manage'), async (req, res) => {
  try {
    const { action, note, reason } = req.body;
    if (!['approve', 'reject'].includes(action)) {
      return res.status(400).json({ success: false, message: 'Action must be "approve" or "reject".' });
    }

    const verifyLockKey = String(req.params.id);
    if (activeTransactionVerificationLocks.has(verifyLockKey)) {
      return res.status(409).json({
        success: false,
        message: 'This transaction is currently being processed. Please try again.'
      });
    }

    activeTransactionVerificationLocks.add(verifyLockKey);
    try {
      const tx = await PaymentRepository.verify(req.params.id, action, note, reason);
      if (!tx) {
        return res.status(404).json({ success: false, message: 'Transaction not found.' });
      }

      const expectedStatus = action === 'approve' ? 'Success' : 'Failed';
      if (tx.status !== expectedStatus) {
        return res.status(422).json({
          success: false,
          transaction: tx,
          message: `Transaction verification did not achieve the required "${expectedStatus}" status (current status: "${tx.status}").`
        });
      }

      const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
        user: 'Administrator',
        role: 'Payment Manager',
        action: action === 'approve' ? 'Payment Approved' : 'Payment Rejected',
        target: `Transaction ID ${tx.transactionId || tx.id} (${tx.amount} ${tx.currency})`,
        status: action === 'approve' ? 'Success' : 'Warning',
        metadata: { action, note, reason }
      }, 'PATCH /api/transactions/:id/verify');

      if (tx.userId) {
        try {
          const isApprove = action === 'approve';
          const rejReason = reason || note || tx.rejectionReason || 'No reason specified';
          const isDepositWithActivatedPlan = isApprove && tx.type === 'Wallet Deposit' && tx.attachedPlanActivated === true;
          const isDepositWithShortfallPlan = isApprove && tx.type === 'Wallet Deposit' && tx.requestedPlanName && tx.attachedPlanActivated === false;
          const isCampaignPurchaseReady = isApprove && tx.type === 'Wallet Deposit' && tx.campaignPurchaseStatus === 'READY_FOR_CAMPAIGN';
          const isCampaignPurchaseShortfall = isApprove && tx.type === 'Wallet Deposit' && tx.campaignPurchaseStatus === 'NEEDS_TOP_UP';
          const isJobPurchaseReady = isApprove && tx.type === 'Wallet Deposit' && tx.jobPurchaseStatus === 'READY_FOR_JOB';
          const isJobPurchaseShortfall = isApprove && tx.type === 'Wallet Deposit' && tx.jobPurchaseStatus === 'NEEDS_TOP_UP';
          const attachedPlanTitle = tx.requestedPlanName || tx.requestedPackageSnapshot?.name || 'selected plan';
          const attachedPlanPrice = Number(tx.requestedPackageSnapshot?.pricePkr || 0);

          const notifTitle = isCampaignPurchaseReady
            ? 'Campaign Payment Verified — Complete Your Ad'
            : isCampaignPurchaseShortfall
              ? 'Wallet Credited — Campaign Needs Top-up'
              : isJobPurchaseReady
                ? 'Job Payment Verified — Complete Your Job Listing'
                : isJobPurchaseShortfall
                  ? 'Wallet Credited — Job Tier Needs Top-up'
                  : isDepositWithActivatedPlan
                    ? 'Deposit Verified & Plan Activated'
                    : isDepositWithShortfallPlan
                      ? 'Wallet Credited (Plan Needs Top-up)'
                      : isApprove && tx.type === 'Wallet Deposit'
                        ? 'Wallet Balance Credited'
                        : (isApprove ? 'Payment Approved' : 'Payment Rejected');

          const notifMessage = isCampaignPurchaseReady
            ? `Your campaign payment of PKR ${Number(tx.escrowAmount || tx.campaignPurchaseSnapshot?.totalCostPkr || 0).toLocaleString()} has been verified and reserved in campaign escrow. Open Dashboard → Campaigns and select "Complete Campaign" to submit your creative for admin approval. Your placement and duration are locked.`
            : isCampaignPurchaseShortfall
              ? `Your deposit of PKR ${Number(tx.amount).toLocaleString()} was verified and credited to your wallet. Add PKR ${Number(tx.campaignPurchaseShortfallPkr || 0).toLocaleString()} more to reserve your selected campaign package.`
              : isJobPurchaseReady
                ? `Your job posting payment of PKR ${Number(tx.escrowAmount || tx.jobPurchaseSnapshot?.totalCostPkr || 0).toLocaleString()} has been verified and reserved in escrow. Open Dashboard → Overview or Post Job and select "Complete Job" to submit your listing for admin approval. Your placement tier is locked.`
                : isJobPurchaseShortfall
                  ? `Your deposit of PKR ${Number(tx.amount).toLocaleString()} was verified and credited to your wallet. Add PKR ${Number(tx.jobPurchaseShortfallPkr || 0).toLocaleString()} more to reserve your selected job posting tier.`
                  : isDepositWithActivatedPlan
                    ? `Your deposit of PKR ${Number(tx.amount).toLocaleString()} was verified, and "${attachedPlanTitle}" (PKR ${attachedPlanPrice.toLocaleString()}) has been activated from your wallet.`
                    : isDepositWithShortfallPlan
                      ? `Your deposit of PKR ${Number(tx.amount).toLocaleString()} was verified and credited (Wallet: PKR ${Number(tx.balanceAfter || 0).toLocaleString()}). Add PKR ${Number(tx.attachedPlanShortfallPkr || 0).toLocaleString()} more to activate "${attachedPlanTitle}".`
                      : isApprove && tx.type === 'Wallet Deposit'
                        ? `Your wallet deposit of PKR ${Number(tx.amount).toLocaleString()} has been verified and credited. ${Number.isFinite(Number(tx.balanceAfter)) ? `Your new wallet balance is PKR ${Number(tx.balanceAfter).toLocaleString()}. ` : ''}You can now use your wallet balance to purchase available subscriptions and packages.`
                        : isApprove
                          ? `Your payment of ${tx.amount} ${tx.currency || 'PKR'} for ${tx.type} has been approved.`
                          : `Your payment of ${tx.amount} ${tx.currency || 'PKR'} for ${tx.type} was rejected. Reason: ${rejReason}${tx.paymentResubmissionAllowed === true ? ' You can submit new proof for the same Purchase ID from Payment History.' : ''}`;

          const resubmitSuffix = tx.paymentResubmittedAt ? `-${String(tx.paymentResubmittedAt)}` : '';
          const verifyEventId = isApprove
            ? `payment-approved-${tx.id}${resubmitSuffix}`
            : `payment-rejected-${tx.id}${resubmitSuffix}`;
          const actionMeta = isCampaignPurchaseReady
            ? { actionType: 'complete_campaign', actionLabel: 'Complete Campaign', actionTab: 'campaigns', campaignSubTab: 'create', targetId: tx.id }
            : isCampaignPurchaseShortfall
              ? { actionType: 'topup_campaign', actionLabel: 'Top Up Wallet', actionTab: 'campaigns', campaignSubTab: 'wallet', targetId: tx.id }
              : isJobPurchaseReady
                ? { actionType: 'complete_job', actionLabel: 'Complete Job', actionTab: 'post-job', targetId: tx.id }
                : isJobPurchaseShortfall
                  ? { actionType: 'topup_job', actionLabel: 'Top Up Wallet', actionTab: 'overview', targetId: tx.id }
                  : !isApprove && tx.paymentResubmissionAllowed === true
                    ? { actionType: 'resubmit_payment', actionLabel: 'Resubmit Payment Proof', actionTab: 'overview', targetId: tx.id }
                    : isDepositWithActivatedPlan
                      ? { actionType: 'view_wallet', actionLabel: 'View Active Plan', actionTab: 'overview', targetId: tx.id }
                      : { actionType: 'view_wallet', actionLabel: 'View Wallet & History', actionTab: 'overview', targetId: tx.id };

          await NotificationRepository.createAsync({
            userId: tx.userId,
            title: notifTitle,
            message: notifMessage,
            type: isApprove ? 'success' : 'warning',
            eventId: verifyEventId,
            idempotencyKey: verifyEventId,
            metadata: {
              ...actionMeta,
              transactionId: tx.id,
              amount: tx.amount,
              type: tx.type,
              action,
              reason: rejReason,
              paymentResubmissionAllowed: tx.paymentResubmissionAllowed === true,
              ...(tx.type === 'Wallet Deposit' ? {
                balanceAfter: tx.balanceAfter,
                attachedPlanActivated: tx.attachedPlanActivated,
                requestedPlanName: tx.requestedPlanName
              } : {})
            }
          });

          // Payment status is transactional; use configured event templates when enabled.
          try {
            const [recipient, transactionalConfig] = await Promise.all([
              UserRepository.getByIdAsync(String(tx.userId)),
              getTransactionalMessageConfig()
            ]);
            if (recipient && transactionalConfig.masterEnabled === true) {
              if (transactionalConfig.events?.payment_status?.enabled === true) {
                await sendConfiguredTransactionalEvent(recipient, 'payment_status', {
                  subject: notifTitle,
                  message: notifMessage,
                  eventKey: verifyEventId
                });
              }
            } else if (recipient) {
              // Preserve the existing SMS opt-in path while the transactional center is OFF.
              const flags = await FeatureFlagsRepository.getFlags();
              if (recipient.smsAlertsEnabled === true && flags.enableSmsAlerts === true && String(recipient.phone || '').trim()) {
                await deliverChannelMessageWithDetails(recipient, 'sms', notifTitle, notifMessage, verifyEventId + ':sms');
              }
            }
          } catch (smsErr: any) {
            console.warn('[Payment Lifecycle Message] Could not queue payment status alert:', smsErr?.message || smsErr);
          }
        } catch (notifErr) {
          console.error('[Notification Verification Trigger Error]:', notifErr);
        }
      }

      return res.json({
        success: true,
        transaction: tx,
        message: `Transaction ${tx.transactionId || tx.id} has been ${action === 'approve' ? 'approved and activated' : 'rejected'}.`,
        ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
      });
    } finally {
      activeTransactionVerificationLocks.delete(verifyLockKey);
    }
  } catch (err: any) {
    return sendSafeTransactionError(res, err, 'Error verifying transaction');
  }
});
