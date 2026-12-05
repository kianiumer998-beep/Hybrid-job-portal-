import { Router } from 'express';
import { getMongoDb, isMongoConfigured, withMongoTimeout } from '../db/mongodb';
import { AdRepository } from '../db/repositories/AdRepository';
import { PaymentRepository } from '../db/repositories/PaymentRepository';
import { AuditRepository } from '../db/repositories/AuditRepository';
import { NotificationRepository } from '../db/repositories/NotificationRepository';
import { requireAuth } from '../auth/authManager';
import { PricingRepository } from '../db/repositories/PricingRepository';
import { resolveCampaignSchedule } from '../services/adCampaignScheduling';

export const adCampaignReconciliationRouter = Router();
const COLLECTION = 'ad_campaign_reconciliation';
const MAX_REASON = 1000;
const isSuperAdmin = (req: any) => String(req.user?.role || '') === 'Super Admin';

let collectionPromise: Promise<any> | null = null;
async function getCollection() {
  if (!isMongoConfigured()) throw new Error('MongoDB is required for durable campaign reconciliation.');
  if (!collectionPromise) {
    const init = (async () => {
      const db = await getMongoDb();
      const collection = db.collection<any>(COLLECTION);
      await withMongoTimeout(collection.createIndex({ campaignId: 1 }, { unique: true }), 10000, 'campaign reconciliation unique index');
      await withMongoTimeout(collection.createIndex({ status: 1, updatedAt: -1 }), 10000, 'campaign reconciliation queue index');
      return collection;
    })();
    collectionPromise = init;
    try {
      return await init;
    } catch (error) {
      if (collectionPromise === init) collectionPromise = null;
      throw error;
    }
  }
  return collectionPromise;
}

function cleanReason(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, MAX_REASON) : '';
}

adCampaignReconciliationRouter.use(requireAuth, (req: any, res, next) => {
  if (!isSuperAdmin(req)) return res.status(403).json({ success: false, message: 'Only Super Admin can access campaign finance reconciliation.' });
  next();
});

// Read-only queue. Original campaign and payment records are never changed by opening a case.
adCampaignReconciliationRouter.get('/', async (_req: any, res) => {
  try {
    const collection = await getCollection();
    const cases = (await withMongoTimeout(collection.find({}).sort({ updatedAt: -1 }).limit(300).toArray(), 10000, 'load campaign reconciliation queue')) as any[];
    return res.json({ success: true, cases: cases.map(({ _id, ...item }: any) => item) });
  } catch (error: any) {
    return res.status(503).json({ success: false, message: error?.message || 'Reconciliation queue is unavailable.' });
  }
});

// Open/update a reconciliation case without touching campaign lifecycle or financial balances.
adCampaignReconciliationRouter.post('/:campaignId/open', async (req: any, res) => {
  try {
    const campaignId = String(req.params.campaignId || '').trim();
    const reason = cleanReason(req.body?.reason);
    if (!campaignId || !reason) return res.status(400).json({ success: false, message: 'Campaign ID and reconciliation reason are required.' });
    const campaign = await AdRepository.getByIdAsync(campaignId);
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found.' });
    const paymentId = String(campaign.walletTxId || campaign.paymentTransactionId || '').trim();
    const payment = paymentId ? await PaymentRepository.getByIdAsync(paymentId) : null;
    const now = new Date().toISOString();
    const collection = await getCollection();
    const existing = (await withMongoTimeout(collection.findOne({ campaignId }), 10000, 'read reconciliation case')) as any;
    const entry = {
      id: existing?.id || `recon-${campaignId}`,
      campaignId,
      campaignTitle: String(campaign.title || campaign.headline || ''),
      advertiserId: String(campaign.submittedByUserId || ''),
      paymentId: paymentId || null,
      paymentFound: Boolean(payment),
      campaignPaymentStatus: String(campaign.paymentStatus || ''),
      campaignAmountPkr: Number(campaign.campaignCostPkr || 0),
      paymentAmountPkr: payment ? Number(payment.escrowAmount ?? payment.amount) : null,
      paymentOwnerId: payment ? String(payment.userId || '') : null,
      paymentType: payment ? String(payment.type || '') : null,
      paymentEscrowStatus: payment ? String(payment.escrowStatus || '') : null,
      status: 'open',
      reason,
      openedBy: String(req.user?.userId || req.user?.id || ''),
      openedByName: String(req.user?.name || 'Super Admin'),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      decision: existing?.decision || null,
      history: [...(Array.isArray(existing?.history) ? existing.history : []), { action: 'opened', reason, actorId: String(req.user?.userId || req.user?.id || ''), actorName: String(req.user?.name || 'Super Admin'), at: now }]
    };
    await withMongoTimeout(collection.updateOne({ campaignId }, { $set: entry }, { upsert: true }), 10000, 'save reconciliation case');
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({ user: String(req.user?.name || 'Super Admin'), role: 'Super Admin', action: 'Campaign sent to finance reconciliation', target: campaignId, status: 'Warning', details: reason, metadata: { campaignId, paymentId: paymentId || null } }, 'Campaign Reconciliation Open');
    return res.json({ success: true, case: entry, message: 'Campaign added to reconciliation. No payment or campaign status was changed.', ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning }) });
  } catch (error: any) {
    return res.status(503).json({ success: false, message: error?.message || 'Could not open reconciliation case.' });
  }
});

// Decisions are explicit and separately audited. No action silently fabricates a refund.
adCampaignReconciliationRouter.post('/:campaignId/decision', async (req: any, res) => {
  let claimedCampaignId: string | null = null;
  try {
    const campaignId = String(req.params.campaignId || '').trim();
    const action = String(req.body?.action || '');
    const reason = cleanReason(req.body?.reason);
    if (!['approve_unverified', 'reject_keep_payment', 'refund_verified', 'archive'].includes(action) || !reason) {
      return res.status(400).json({ success: false, message: 'A supported decision and a clear reason are required.' });
    }
    const collection = await getCollection();
    // Atomically claim the case before any campaign or wallet mutation. This prevents
    // two Super Admin requests from processing different decisions for the same case.
    // A five-minute lease allows recovery if a server process dies mid-decision.
    const claimAt = new Date().toISOString();
    const claimToken = `${claimAt}-${Math.random().toString(36).slice(2)}`;
    const staleLeaseBefore = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const claimResult = await withMongoTimeout<any>(collection.updateOne(
      {
        campaignId,
        $or: [
          { status: 'open' },
          // A crashed request may be reclaimed only if it never wrote a decision intent.
          // Once intent exists, automatic retry could repeat a wallet/refund side effect.
          { status: 'processing', processingAt: { $lt: staleLeaseBefore }, decisionIntent: { $exists: false } }
        ]
      },
      { $set: { status: 'processing', processingAt: claimAt, processingBy: String(req.user?.userId || req.user?.id || 'Super Admin'), processingToken: claimToken } }
    ), 10000, 'claim campaign reconciliation case');
    if (!claimResult?.modifiedCount) {
      return res.status(409).json({ success: false, message: 'This case is already being processed or is no longer open. Refresh the queue before trying again.' });
    }
    claimedCampaignId = campaignId;
    const caseDoc = (await withMongoTimeout(collection.findOne({ campaignId, status: 'processing', processingToken: claimToken }), 10000, 'read claimed reconciliation case')) as any;
    if (!caseDoc) return res.status(409).json({ success: false, message: 'The reconciliation case could not be claimed. Refresh and review its status.' });
    const decisionIntent = {
      action,
      reason,
      actorId: String(req.user?.userId || req.user?.id || ''),
      actorName: String(req.user?.name || 'Super Admin'),
      startedAt: claimAt,
      claimToken,
      stage: 'started'
    };
    const intentResult = await withMongoTimeout<any>(collection.updateOne(
      { campaignId, status: 'processing', processingToken: claimToken, decisionIntent: { $exists: false } },
      { $set: { decisionIntent, updatedAt: claimAt } }
    ), 10000, 'persist reconciliation decision intent');
    if (!intentResult?.modifiedCount) {
      return res.status(409).json({ success: false, message: 'A previous decision attempt needs review. No new financial action was started.' });
    }
    const campaign = await AdRepository.getByIdAsync(campaignId);
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found.' });

    let updatedCampaign: any = campaign;
    let refundReferenceId: string | undefined;
    if (action === 'approve_unverified') {
      // Require a valid pre-existing schedule; reconciliation must not invent or extend paid duration.
      const startMs = campaign.scheduledStartAt ? Date.parse(String(campaign.scheduledStartAt).replace(' ', 'T')) : NaN;
      const endMs = campaign.scheduledEndAt ? Date.parse(String(campaign.scheduledEndAt).replace(' ', 'T')) : NaN;
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || endMs <= Date.now()) {
        return res.status(409).json({ success: false, message: 'Campaign has no valid approved schedule. Fix its schedule before approving with an unverified payment.' });
      }
      // Keep the existing paid window unchanged and reject an override that would exceed
      // the admin-configured placement capacity. Never silently move or extend this campaign.
      const [pricing, allAds] = await Promise.all([
        PricingRepository.get(),
        AdRepository.getAllAsync(undefined, { includeCreativeImage: false })
      ]);
      const placementOptions = pricing?.campaignCustomizationConfig?.placementOptions;
      const placementOption = Array.isArray(placementOptions)
        ? placementOptions.find((option: any) => String(option?.id || '') === String(campaign.placement || ''))
        : undefined;
      const maxConcurrentSlots = Number(placementOption?.maxConcurrentSlots ?? 1);
      const scheduleCheck = resolveCampaignSchedule({
        ads: allAds,
        campaign,
        maxConcurrentSlots,
        now: new Date(Math.min(Date.now(), startMs))
      });
      if (Date.parse(scheduleCheck.startAt) !== startMs || Date.parse(scheduleCheck.endAt) !== endMs) {
        return res.status(409).json({ success: false, message: 'The existing campaign window conflicts with placement capacity or duration settings. Resolve the schedule before approving.' });
      }
      // Explicit Super Admin override: campaign is activated, but the payment is never marked Paid.
      updatedCampaign = await AdRepository.updateAsync(campaignId, {
        status: 'active',
        approvalStatus: 'Approved',
        paymentStatus: campaign.paymentStatus === 'Paid' || campaign.paymentStatus === 'Exempt'
          ? campaign.paymentStatus : 'Admin Approved - Payment Unverified',
        adminPaymentOverride: { approvedBy: String(req.user?.name || 'Super Admin'), approvedAt: new Date().toISOString(), reason }
      });
    } else if (action === 'reject_keep_payment') {
      updatedCampaign = await AdRepository.updateAsync(campaignId, {
        status: 'rejected', approvalStatus: 'Rejected', rejectionReason: reason, rejectedAt: new Date().toISOString()
      });
    } else if (action === 'refund_verified') {
      const paymentId = String(campaign.walletTxId || campaign.paymentTransactionId || '').trim();
      if (!paymentId) return res.status(409).json({ success: false, message: 'No linked payment exists. A refund cannot be created from an unverified or missing payment.' });
      const payment: any = await PaymentRepository.getByIdAsync(paymentId);
      if (!payment) return res.status(409).json({ success: false, message: 'Linked payment was not found. No refund was attempted.' });
      const expectedOwner = String(campaign.submittedByUserId || '');
      const paymentOwner = String(payment.userId || '');
      const amount = Number(campaign.campaignCostPkr || 0);
      const paidAmount = Number(payment.escrowAmount ?? payment.amount);
      const supportedType = ['Advertisement', 'Ad Campaign Fee'].includes(String(payment.type)) ||
        (payment.type === 'Wallet Deposit' && Boolean(payment.campaignPurchaseSnapshot));
      const paymentCampaignRef = String(payment.adIdRef || payment.campaignId || '').trim();
      const hasConflictingCampaignReference =
        (payment.adIdRef && String(payment.adIdRef) !== campaignId) ||
        (payment.campaignId && String(payment.campaignId) !== campaignId) ||
        paymentCampaignRef !== campaignId;
      if (!supportedType || !expectedOwner || expectedOwner !== paymentOwner ||
          hasConflictingCampaignReference ||
          !Number.isFinite(amount) || amount <= 0 || paidAmount !== amount) {
        return res.status(409).json({ success: false, message: 'Payment still fails owner, campaign, type or amount verification. No refund was attempted; retain this case for finance review.' });
      }
      const settlement: any = await PaymentRepository.resolveAdvertisementEscrow(paymentId, 'refund', String(req.user?.name || 'Super Admin'), 'Super Admin', reason);
      refundReferenceId = settlement?.refundReferenceId;
      if (!refundReferenceId && !settlement?.alreadySettled) return res.status(409).json({ success: false, message: 'Payment repository did not confirm a refund. Campaign status was not changed.' });
      updatedCampaign = await AdRepository.updateAsync(campaignId, {
        status: 'rejected', approvalStatus: 'Rejected',
        paymentStatus: refundReferenceId ? 'Refunded' : campaign.paymentStatus,
        escrowStatus: campaign.escrowStatus === 'HELD' ? 'RELEASED' : campaign.escrowStatus,
        rejectionReason: reason, rejectedAt: new Date().toISOString()
      });
    } else if (action === 'archive') {
      const paymentId = String(campaign.walletTxId || campaign.paymentTransactionId || '').trim();
      const payment: any = paymentId ? await PaymentRepository.getByIdAsync(paymentId) : null;
      const campaignPaymentStatus = String(campaign.paymentStatus || '').trim().toLowerCase();
      const campaignEscrowStatus = String(campaign.escrowStatus || '').trim().toUpperCase();
      const paymentEscrowStatus = String(payment?.escrowStatus || '').trim().toUpperCase();
      const paymentTransactionStatus = String(payment?.status || '').trim().toLowerCase();
      const knownSettledCampaignStatuses = new Set(['paid', 'refunded', 'exempt', 'subscription credit']);
      const activeEscrowStates = new Set(['HELD', 'PENDING', 'SETTLING', 'SETTLING_RELEASE', 'SETTLING_CAPTURE', 'SETTLING_REFUND', 'VERIFICATION_UNCERTAIN', 'UNKNOWN']);
      const campaignSignalsUnsettledFunds =
        activeEscrowStates.has(campaignEscrowStatus) ||
        ['pending', 'pending wallet deduction', 'escrow', 'verification uncertain', 'payment under review'].includes(campaignPaymentStatus) ||
        (!knownSettledCampaignStatuses.has(campaignPaymentStatus));
      const paymentSignalsUnsettledFunds = Boolean(payment && (
        activeEscrowStates.has(paymentEscrowStatus) ||
        paymentTransactionStatus === 'pending' ||
        paymentTransactionStatus === 'processing' ||
        paymentTransactionStatus === 'verification_uncertain' ||
        (!['success', 'refunded'].includes(paymentTransactionStatus))
      ));
      const paymentReferenceUnresolved = Boolean(paymentId && !payment);
      const missingPaymentWithUnsettledCampaignState = !paymentId && !knownSettledCampaignStatuses.has(campaignPaymentStatus);
      const hasUnsettledFunds = campaignSignalsUnsettledFunds || paymentSignalsUnsettledFunds || paymentReferenceUnresolved || missingPaymentWithUnsettledCampaignState;
      if (hasUnsettledFunds) return res.status(409).json({ success: false, message: 'Campaign has pending, uncertain, missing or unsettled payment information. Resolve and verify the linked payment before archiving.' });
      updatedCampaign = await AdRepository.updateAsync(campaignId, { status: 'completed', approvalStatus: 'Archived', archivedAt: new Date().toISOString(), archiveReason: reason });
    }

    if (!updatedCampaign) return res.status(503).json({ success: false, message: 'Campaign decision could not be saved.' });
    // Record the primary campaign mutation before notification/history finalization.
    // If finalization later fails, the case is quarantined for manual review, not retried.
    const mutationRecordedAt = new Date().toISOString();
    const stageResult = await withMongoTimeout<any>(collection.updateOne(
      { campaignId, status: 'processing', processingToken: claimToken },
      { $set: { 'decisionIntent.stage': 'campaign_updated', 'decisionIntent.campaignUpdatedAt': mutationRecordedAt, updatedAt: mutationRecordedAt } }
    ), 10000, 'record reconciliation campaign mutation');
    if (!stageResult?.modifiedCount) {
      throw new Error('Campaign update may have completed but its reconciliation journal could not be updated. Case requires manual finance review; do not retry.');
    }
    const now = mutationRecordedAt;
    const decision = { action, reason, actorId: String(req.user?.userId || req.user?.id || ''), actorName: String(req.user?.name || 'Super Admin'), at: now, refundReferenceId: refundReferenceId || null };
    const history = [...(Array.isArray(caseDoc.history) ? caseDoc.history : []), decision];
    if (campaign.submittedByUserId) {
      // Stable event key makes retries after a partial failure notification-idempotent.
      const notificationId = `notif-campaign-reconciliation-${campaignId}-${action}`;
      try {
        await NotificationRepository.createAsync({
          userId: String(campaign.submittedByUserId),
          title: action === 'approve_unverified' ? 'Campaign Approved by Super Admin' : action === 'refund_verified' ? 'Campaign Rejected and Refund Processed' : action === 'reject_keep_payment' ? 'Campaign Rejected - Payment Under Review' : 'Campaign Archived',
          message: action === 'approve_unverified'
            ? 'Your campaign was approved by a Super Admin. Its payment remains marked as unverified and may require further finance review.'
            : action === 'refund_verified'
              ? 'Your campaign was rejected and the verified campaign payment was refunded.'
              : action === 'reject_keep_payment'
                ? 'Your campaign was rejected. Its payment has not been refunded and remains under separate finance review.'
                : 'Your campaign was archived by a Super Admin.',
          type: action === 'approve_unverified' ? 'success' : 'warning',
          channel: 'in-app',
          eventId: notificationId,
          idempotencyKey: notificationId,
          metadata: { campaignId, action, refundReferenceId: refundReferenceId || null, actionType: 'view_campaigns', actionTab: 'campaigns', campaignSubTab: 'my-campaigns', targetId: campaignId }
        }, 'System - Campaign Reconciliation');
      } catch (notificationError: any) {
        console.error('[Campaign Reconciliation] Advertiser notification failed:', notificationError?.message || notificationError);
      }
    }
    const closeResult = await withMongoTimeout<any>(collection.updateOne(
      { campaignId, status: 'processing', processingToken: claimToken },
      {
        $set: { status: 'resolved', decision, history, decisionIntent: { ...decisionIntent, stage: 'resolved', campaignUpdatedAt: mutationRecordedAt, resolvedAt: now, refundReferenceId: refundReferenceId || null }, updatedAt: now },
        $unset: { processingAt: '', processingBy: '', processingToken: '' }
      }
    ), 10000, 'close reconciliation case');
    if (!closeResult?.modifiedCount) {
      throw new Error('Campaign action completed but the reconciliation case could not be finalized. Refresh the case and verify campaign/payment state before retrying.');
    }
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({ user: String(req.user?.name || 'Super Admin'), role: 'Super Admin', action: 'Campaign reconciliation decision: ' + action, target: campaignId, status: action === 'refund_verified' ? 'Warning' : 'Success', details: reason, metadata: { campaignId, refundReferenceId: refundReferenceId || null } }, 'Campaign Reconciliation Decision');
    return res.json({ success: true, campaign: updatedCampaign, decision, refundReferenceId: refundReferenceId || null, ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning }) });
  } catch (error: any) {
    // Never return an uncertain financial decision to the open queue. A refund or
    // campaign mutation may already have succeeded even if a later DB write failed.
    if (claimedCampaignId) {
      try {
        const collection = await getCollection();
        const reviewAt = new Date().toISOString();
        await withMongoTimeout(collection.updateOne(
          { campaignId: claimedCampaignId, status: 'processing', processingToken: claimToken },
          {
            $set: {
              status: 'needs_review',
              reviewRequiredAt: reviewAt,
              reviewError: String(error?.message || 'Unknown reconciliation failure').slice(0, 1000),
              updatedAt: reviewAt,
              'decisionIntent.stage': 'needs_review'
            },
            $push: {
              history: {
                action: 'decision_needs_review',
                reason: String(error?.message || 'Decision finalization failed').slice(0, 1000),
                actorId: String(req.user?.userId || req.user?.id || ''),
                actorName: String(req.user?.name || 'Super Admin'),
                at: reviewAt
              }
            },
            $unset: { processingAt: '', processingBy: '', processingToken: '' }
          }
        ), 10000, 'quarantine uncertain reconciliation decision');
      } catch (journalError: any) {
        console.error('[Campaign Reconciliation] CRITICAL: decision journal could not be quarantined:', journalError?.message || journalError);
      }
    }
    return res.status(503).json({ success: false, needsReview: Boolean(claimedCampaignId), message: error?.message || 'Reconciliation decision failed. The case may require manual finance review; do not retry.' });
  } finally {
    // Release only a case still owned by this in-flight decision. A resolved case
    // remains resolved; failed/aborted decisions return to the open queue.
    if (claimedCampaignId) {
      try {
        const collection = await getCollection();
        await withMongoTimeout(collection.updateOne(
          { campaignId: claimedCampaignId, status: 'processing', processingToken: claimToken },
          {
            $set: { status: 'open', updatedAt: new Date().toISOString() },
            $unset: { processingAt: '', processingBy: '', processingToken: '', decisionIntent: '' }
          }
        ), 10000, 'release campaign reconciliation claim');
      } catch (releaseError: any) {
        console.error('[Campaign Reconciliation] Could not release processing claim:', releaseError?.message || releaseError);
      }
    }
  }
});
