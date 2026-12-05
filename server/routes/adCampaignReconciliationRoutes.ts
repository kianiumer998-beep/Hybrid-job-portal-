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
  try {
    const campaignId = String(req.params.campaignId || '').trim();
    const action = String(req.body?.action || '');
    const reason = cleanReason(req.body?.reason);
    if (!['approve_unverified', 'reject_keep_payment', 'refund_verified', 'archive'].includes(action) || !reason) {
      return res.status(400).json({ success: false, message: 'A supported decision and a clear reason are required.' });
    }
    const collection = await getCollection();
    const caseDoc = (await withMongoTimeout(collection.findOne({ campaignId }), 10000, 'read reconciliation case')) as any;
    if (!caseDoc || caseDoc.status !== 'open') return res.status(409).json({ success: false, message: 'An open reconciliation case is required.' });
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
      if (!supportedType || !expectedOwner || expectedOwner !== paymentOwner ||
          (payment.adIdRef && String(payment.adIdRef) !== campaignId) ||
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
      const campaignSignalsUnsettledFunds = campaign.escrowStatus === 'HELD' || ['Pending Wallet Deduction', 'Escrow'].includes(String(campaign.paymentStatus || ''));
      const paymentSignalsUnsettledFunds = Boolean(payment && (payment.escrowStatus === 'HELD' || ['SETTLING_RELEASE', 'SETTLING_CAPTURE'].includes(String(payment.escrowStatus || ''))));
      const hasUnsettledFunds = campaignSignalsUnsettledFunds || paymentSignalsUnsettledFunds || (!payment && Boolean(paymentId) && campaign.paymentStatus !== 'Refunded' && campaign.paymentStatus !== 'Paid' && campaign.paymentStatus !== 'Exempt' && campaign.paymentStatus !== 'Subscription Credit');
      if (hasUnsettledFunds) return res.status(409).json({ success: false, message: 'Campaign has potentially unsettled funds. Refund or resolve the payment before archiving.' });
      updatedCampaign = await AdRepository.updateAsync(campaignId, { status: 'completed', approvalStatus: 'Archived', archivedAt: new Date().toISOString(), archiveReason: reason });
    }

    if (!updatedCampaign) return res.status(503).json({ success: false, message: 'Campaign decision could not be saved.' });
    const now = new Date().toISOString();
    const decision = { action, reason, actorId: String(req.user?.userId || req.user?.id || ''), actorName: String(req.user?.name || 'Super Admin'), at: now, refundReferenceId: refundReferenceId || null };
    const history = [...(Array.isArray(caseDoc.history) ? caseDoc.history : []), decision];
    if (campaign.submittedByUserId) {
      const notificationId = `notif-campaign-reconciliation-${campaignId}-${action}-${now}`;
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
    await withMongoTimeout(collection.updateOne({ campaignId, status: 'open' }, { $set: { status: 'resolved', decision, history, updatedAt: now } }), 10000, 'close reconciliation case');
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({ user: String(req.user?.name || 'Super Admin'), role: 'Super Admin', action: 'Campaign reconciliation decision: ' + action, target: campaignId, status: action === 'refund_verified' ? 'Warning' : 'Success', details: reason, metadata: { campaignId, refundReferenceId: refundReferenceId || null } }, 'Campaign Reconciliation Decision');
    return res.json({ success: true, campaign: updatedCampaign, decision, refundReferenceId: refundReferenceId || null, ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning }) });
  } catch (error: any) {
    return res.status(503).json({ success: false, message: error?.message || 'Reconciliation decision failed. Review the case before retrying.' });
  }
});
