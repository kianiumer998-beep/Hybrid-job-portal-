process.env.IS_TEST = 'true';

import assert from 'node:assert/strict';
import { PaymentRepository } from '../db/repositories/PaymentRepository';
import { UserRepository } from '../db/repositories/UserRepository';
import { isCampaignWalletCompensationConfirmed } from '../services/adCampaignCompensation';

const makeCampaignSnapshot = (pricePkr: number) => ({
  requestedPlanId: 'ad_dynamic-announcement-card_announce-24h',
  placement: 'dynamic-announcement-card',
  durationPresetId: 'announce-24h',
  durationUnit: 'days',
  durationValue: 1,
  durationHours: 24,
  durationDays: 1,
  durationDisplay: '24 hours',
  targetPages: ['jobs'],
  smsRecipientsCount: 0,
  totalCostPkr: pricePkr
});

async function submitCampaignDeposit(userId: string, amount: number, pricePkr: number, suffix: string) {
  return PaymentRepository.createAsync({
    amount,
    currency: 'PKR',
    type: 'Wallet Deposit',
    paymentMethod: 'EasyPaisa',
    transactionId: `AD-PROOF-${suffix}`,
    userId,
    userName: userId,
    userEmail: `${userId}@example.test`,
    status: 'Pending',
    requestedPlanId: makeCampaignSnapshot(pricePkr).requestedPlanId,
    requestedCampaignPurchase: makeCampaignSnapshot(pricePkr),
    campaignPurchaseStatus: 'AWAITING_PAYMENT_VERIFICATION',
    createdAt: new Date().toISOString()
  });
}

async function run() {
  assert.equal(
    isCampaignWalletCompensationConfirmed({
      status: 'Success',
      compensationStatus: 'Compensating',
      compensated: false
    }),
    false,
    'an in-progress compensation must never be reported as a completed wallet restoration'
  );
  assert.equal(
    isCampaignWalletCompensationConfirmed({
      status: 'Pending',
      compensationStatus: 'CompensationUncertain',
      compensated: false
    }),
    false,
    'an uncertain compensation must require reconciliation'
  );
  assert.equal(
    isCampaignWalletCompensationConfirmed({
      status: 'Refunded',
      compensationStatus: 'Compensated',
      compensated: true,
      refunded: true
    }),
    true,
    'only a persisted terminal refund state confirms wallet restoration'
  );
  const walletDraftUserId = 'ad-escrow-wallet-draft-user';
  await UserRepository.createAsync({ id: walletDraftUserId, walletBalance: 0, walletEscrowBalance: 100 });
  const walletDraftTx = await PaymentRepository.createAsync({
    amount: 100, currency: 'PKR', type: 'Advertisement', paymentMethod: 'Wallet Balance',
    userId: walletDraftUserId, status: 'Success', walletMutationState: 'DEDUCTED',
    escrowStatus: 'HELD', escrowAmount: 100, adIdRef: 'ad-user-draft-abc',
    idempotencyKey: 'ad-pay-wallet-draft-abc'
  });
  const sameIdDraftUserId = 'ad-escrow-same-id-draft-user';
  await UserRepository.createAsync({ id: sameIdDraftUserId, walletBalance: 0, walletEscrowBalance: 75 });
  const sameIdDraftTx = await PaymentRepository.createAsync({
    amount: 75, currency: 'PKR', type: 'Advertisement', paymentMethod: 'Wallet Balance',
    userId: sameIdDraftUserId, status: 'Success', walletMutationState: 'DEDUCTED',
    escrowStatus: 'HELD', escrowAmount: 75, adIdRef: 'ad-user-same-id-draft'
  });
  const sameIdFinalized = await PaymentRepository.linkAdvertisement(
    String(sameIdDraftTx.id), 'ad-user-same-id-draft', 'Same-ID draft campaign', 'ad-user-same-id-draft'
  );
  assert.equal(sameIdFinalized?.adIdRef, 'ad-user-same-id-draft', 'a draft ID equal to the final campaign ID is finalized only through the guarded draft path');

  const invalidSameIdDraftTx = await PaymentRepository.createAsync({
    amount: 75, currency: 'PKR', type: 'Advertisement', paymentMethod: 'Wallet Balance',
    userId: sameIdDraftUserId, status: 'Pending', walletMutationState: 'PENDING',
    escrowStatus: 'HELD', escrowAmount: 75, adIdRef: 'ad-user-invalid-same-id'
  });
  await assert.rejects(
    () => PaymentRepository.linkAdvertisement(String(invalidSameIdDraftTx.id), 'ad-user-invalid-same-id', 'Invalid same-ID draft', 'ad-user-invalid-same-id'),
    /unfinalized draft/,
    'a same-ID draft reference cannot bypass the wallet state and atomic-finalization guard'
  );

  const finalizedDraft = await PaymentRepository.linkAdvertisement(
    String(walletDraftTx.id), 'ad-server-final-abc', 'Wallet draft campaign', 'ad-user-draft-abc'
  );
  assert.equal(finalizedDraft?.adIdRef, 'ad-server-final-abc', 'server campaign ID safely replaces the matching wallet draft reference');
  const repeatedDraftFinalization = await PaymentRepository.linkAdvertisement(
    String(walletDraftTx.id), 'ad-server-final-abc', 'Wallet draft campaign', 'ad-user-draft-abc'
  );
  assert.equal(repeatedDraftFinalization?.adIdRef, 'ad-server-final-abc', 'finalized campaign payment link remains idempotent');
  await assert.rejects(
    () => PaymentRepository.linkAdvertisement(String(walletDraftTx.id), 'ad-server-other-abc', 'Wrong campaign', 'ad-user-draft-abc'),
    /already linked to a different advertisement campaign/,
    'a finalized payment cannot be reassigned to a second campaign'
  );

  const refundUserId = 'ad-escrow-refund-user';
  await UserRepository.createAsync({ id: refundUserId, walletBalance: 100, walletEscrowBalance: 0 });
  const refundTx = await submitCampaignDeposit(refundUserId, 500, 400, 'REFUND');
  const approvedForRefund = await PaymentRepository.verify(String(refundTx.id), 'approve');
  assert.equal(approvedForRefund.status, 'Success', 'manual campaign deposit is verified successfully');
  assert.equal(approvedForRefund.campaignPurchaseStatus, 'READY_FOR_CAMPAIGN', 'approved deposit unlocks campaign completion');
  assert.equal(approvedForRefund.escrowStatus, 'HELD', 'exact campaign price is held in escrow');
  assert.equal(approvedForRefund.escrowAmount, 400, 'escrow amount is the campaign price, not the full deposit');
  let refundUser = await UserRepository.getByIdAsync(refundUserId);
  assert.equal(refundUser.walletBalance, 200, 'excess deposit and prior wallet funds remain available');
  assert.equal(refundUser.walletEscrowBalance, 400, 'only the purchased campaign amount is reserved');
  await PaymentRepository.linkAdvertisement(String(refundTx.id), 'ad-escrow-refund-1', 'Refund test campaign');
  const linkedRefundTx = await PaymentRepository.getByIdAsync(String(refundTx.id));
  assert.equal(linkedRefundTx.campaignPurchaseStatus, 'CAMPAIGN_SUBMITTED', 'campaign link advances the purchase to content review');
  assert.equal(linkedRefundTx.adIdRef, 'ad-escrow-refund-1', 'campaign link is durably written back to its payment transaction');
  const repeatedCampaignLink = await PaymentRepository.linkAdvertisement(String(refundTx.id), 'ad-escrow-refund-1', 'Refund test campaign');
  assert.equal(repeatedCampaignLink?.adIdRef, 'ad-escrow-refund-1', 'repeating the same campaign link is idempotent');
  await assert.rejects(
    () => PaymentRepository.linkAdvertisement(String(refundTx.id), 'ad-escrow-other-campaign', 'Wrong campaign'),
    /already linked to a different advertisement campaign/,
    'a payment transaction cannot silently be reassigned to another campaign'
  );

  const refunded = await PaymentRepository.resolveAdvertisementEscrow(
    String(refundTx.id), 'refund', 'Test Admin', 'Admin', 'Campaign content rejected'
  );
  assert.equal(refunded.transaction.status, 'Refunded', 'campaign rejection refunds the reserved purchase');
  assert.equal(refunded.transaction.escrowStatus, 'RELEASED', 'campaign rejection releases escrow exactly once');
  refundUser = await UserRepository.getByIdAsync(refundUserId);
  assert.equal(refundUser.walletBalance, 600, 'rejected campaign escrow returns to flexible wallet balance');
  assert.equal(refundUser.walletEscrowBalance, 0, 'rejected campaign no longer holds escrow');
  const repeatedRefund = await PaymentRepository.resolveAdvertisementEscrow(
    String(refundTx.id), 'refund', 'Test Admin', 'Admin', 'Repeated rejection'
  );
  assert.equal(repeatedRefund.alreadySettled, true, 'repeated rejection is idempotent');
  refundUser = await UserRepository.getByIdAsync(refundUserId);
  assert.equal(refundUser.walletBalance, 600, 'repeated rejection cannot credit the wallet twice');

  const captureUserId = 'ad-escrow-capture-user';
  await UserRepository.createAsync({ id: captureUserId, walletBalance: 0, walletEscrowBalance: 0 });
  const captureTx = await submitCampaignDeposit(captureUserId, 500, 400, 'CAPTURE');
  const approvedForCapture = await PaymentRepository.verify(String(captureTx.id), 'approve');
  assert.equal(approvedForCapture.escrowStatus, 'HELD', 'campaign awaits content approval while funds remain held');
  await PaymentRepository.linkAdvertisement(String(captureTx.id), 'ad-escrow-capture-1', 'Capture test campaign');
  const captured = await PaymentRepository.resolveAdvertisementEscrow(
    String(captureTx.id), 'approve', 'Test Admin', 'Admin'
  );
  assert.equal(captured.transaction.escrowStatus, 'CAPTURED', 'campaign approval captures held funds');
  const captureUser = await UserRepository.getByIdAsync(captureUserId);
  assert.equal(captureUser.walletBalance, 100, 'excess funds remain available after campaign approval');
  assert.equal(captureUser.walletEscrowBalance, 0, 'captured campaign amount leaves escrow');
  const repeatedCapture = await PaymentRepository.resolveAdvertisementEscrow(
    String(captureTx.id), 'approve', 'Test Admin', 'Admin'
  );
  assert.equal(repeatedCapture.alreadySettled, true, 'repeated approval is idempotent');

  const topUpUserId = 'ad-escrow-topup-user';
  await UserRepository.createAsync({ id: topUpUserId, walletBalance: 0, walletEscrowBalance: 0 });
  const firstTopUpTx = await submitCampaignDeposit(topUpUserId, 200, 400, 'TOPUP-1');
  const firstTopUpApproval = await PaymentRepository.verify(String(firstTopUpTx.id), 'approve');
  assert.equal(firstTopUpApproval.campaignPurchaseStatus, 'NEEDS_TOP_UP', 'partial approved deposit does not falsely reserve an underfunded campaign');
  assert.equal(firstTopUpApproval.campaignPurchaseShortfallPkr, 200, 'partial deposit records exact remaining shortfall');
  const secondTopUpTx = await submitCampaignDeposit(topUpUserId, 200, 400, 'TOPUP-2');
  const secondTopUpApproval = await PaymentRepository.verify(String(secondTopUpTx.id), 'approve');
  assert.equal(secondTopUpApproval.campaignPurchaseStatus, 'READY_FOR_CAMPAIGN', 'later approved top-up can reserve the full package');
  const supersededTopUp = await PaymentRepository.getByIdAsync(String(firstTopUpTx.id));
  assert.equal(supersededTopUp.campaignPurchaseStatus, 'SUPERSEDED_BY_PURCHASE', 'older top-up action is hidden after the newer approved purchase replaces it');
  assert.equal(secondTopUpApproval.escrowAmount, 400, 'full package amount is reserved after top-up');
  const topUpUser = await UserRepository.getByIdAsync(topUpUserId);
  assert.equal(topUpUser.walletBalance, 0, 'full top-up package amount is no longer spendable');
  assert.equal(topUpUser.walletEscrowBalance, 400, 'full campaign amount is held after top-up');

  const normalDepositUserId = 'ad-escrow-normal-deposit-user';
  await UserRepository.createAsync({ id: normalDepositUserId, walletBalance: 25, walletEscrowBalance: 0 });
  const normalDeposit = await PaymentRepository.createAsync({
    amount: 100, currency: 'PKR', type: 'Wallet Deposit', paymentMethod: 'EasyPaisa',
    transactionId: 'NORMAL-DEPOSIT', userId: normalDepositUserId, status: 'Pending'
  });
  const normalApproved = await PaymentRepository.verify(String(normalDeposit.id), 'approve');
  assert.equal(normalApproved.campaignPurchaseStatus, undefined, 'ordinary wallet deposits do not enter campaign fulfilment');
  const normalUser = await UserRepository.getByIdAsync(normalDepositUserId);
  assert.equal(normalUser.walletBalance, 125, 'ordinary wallet deposit still credits the full amount');
  assert.equal(normalUser.walletEscrowBalance, 0, 'ordinary wallet deposit remains outside campaign escrow');

  console.log('Ad campaign purchase escrow tests passed (34+ assertions).');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
