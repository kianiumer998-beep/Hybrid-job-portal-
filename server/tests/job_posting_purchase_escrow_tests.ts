process.env.IS_TEST = 'true';

import assert from 'node:assert/strict';
import { PaymentRepository } from '../db/repositories/PaymentRepository';
import { UserRepository } from '../db/repositories/UserRepository';

const makeJobPurchaseSnapshot = (pricePkr: number, priorityTier: string = 'featured_top') => ({
  requestedPlanId: `job_tier_${priorityTier}`,
  priorityTier,
  tierName: priorityTier === 'featured_top' ? 'Pinned Top #1 Job Post' : 'Urgent Job Post',
  durationDays: 30,
  featured: true,
  urgent: priorityTier === 'vip_bundle' || priorityTier === 'urgent',
  isPinnedTop: priorityTier === 'featured_top' || priorityTier === 'vip_bundle',
  isFutureJob: priorityTier === 'future_job' || priorityTier === 'vip_bundle',
  vipBundle: priorityTier === 'vip_bundle',
  totalCostPkr: pricePkr,
  basePrice: pricePkr,
  discountAmount: 0,
  currency: 'PKR'
});

async function submitJobTierDeposit(userId: string, amount: number, pricePkr: number, suffix: string) {
  return PaymentRepository.createAsync({
    amount,
    currency: 'PKR',
    type: 'Wallet Deposit',
    paymentMethod: 'EasyPaisa',
    transactionId: `JOB-PROOF-${suffix}`,
    userId,
    userName: userId,
    userEmail: `${userId}@example.test`,
    status: 'Pending',
    requestedPlanId: makeJobPurchaseSnapshot(pricePkr).requestedPlanId,
    requestedJobPurchase: makeJobPurchaseSnapshot(pricePkr),
    jobPurchaseStatus: 'AWAITING_PAYMENT_VERIFICATION',
    createdAt: new Date().toISOString()
  });
}

async function run() {
  // 1. Approved deposit holds exact job tier cost in escrow -> linkJob -> reject releases escrow idempotently
  const refundUserId = 'job-escrow-refund-user';
  await UserRepository.createAsync({ id: refundUserId, walletBalance: 500, walletEscrowBalance: 0 });
  const refundTx = await submitJobTierDeposit(refundUserId, 2600, 2500, 'REFUND');
  const approvedForRefund = await PaymentRepository.verify(String(refundTx.id), 'approve');
  assert.equal(approvedForRefund.status, 'Success', 'manual job tier deposit is verified successfully');
  assert.equal(approvedForRefund.jobPurchaseStatus, 'READY_FOR_JOB', 'approved deposit unlocks job completion');
  assert.equal(approvedForRefund.escrowStatus, 'HELD', 'exact job tier price is held in escrow');
  assert.equal(approvedForRefund.escrowAmount, 2500, 'escrow amount equals job tier price, not excess deposit');
  let refundUser = await UserRepository.getByIdAsync(refundUserId);
  assert.equal(refundUser.walletBalance, 600, 'excess deposit and existing wallet balance remain spendable');
  assert.equal(refundUser.walletEscrowBalance, 2500, 'only the purchased job tier amount is reserved in escrow');

  await PaymentRepository.linkJob(String(refundTx.id), 'job-escrow-refund-1', 'Refund test pinned job');
  const linkedRefundTx = await PaymentRepository.getByIdAsync(String(refundTx.id));
  assert.equal(linkedRefundTx.jobPurchaseStatus, 'JOB_SUBMITTED', 'job link advances purchase to admin review');
  assert.equal(linkedRefundTx.jobIdRef, 'job-escrow-refund-1', 'linked jobIdRef is recorded');

  const refunded = await PaymentRepository.resolveJobPostingPayment(
    String(refundTx.id), 'refund', 'Test Admin', 'Admin', 'Job details rejected'
  );
  assert.equal(refunded.transaction.status, 'Refunded', 'job rejection refunds the reserved purchase');
  assert.equal(refunded.transaction.escrowStatus, 'RELEASED', 'job rejection releases escrow once');
  refundUser = await UserRepository.getByIdAsync(refundUserId);
  assert.equal(refundUser.walletBalance, 3100, 'rejected job escrow returns to flexible wallet balance');
  assert.equal(refundUser.walletEscrowBalance, 0, 'rejected job no longer holds escrow');
  const repeatedRefund = await PaymentRepository.resolveJobPostingPayment(
    String(refundTx.id), 'refund', 'Test Admin', 'Admin', 'Repeated rejection'
  );
  assert.equal(repeatedRefund.alreadySettled, true, 'repeated job rejection is idempotent');
  refundUser = await UserRepository.getByIdAsync(refundUserId);
  assert.equal(refundUser.walletBalance, 3100, 'repeated rejection cannot credit the wallet twice');

  // 2. Approved deposit -> linkJob -> approve captures held funds idempotently
  const captureUserId = 'job-escrow-capture-user';
  await UserRepository.createAsync({ id: captureUserId, walletBalance: 0, walletEscrowBalance: 0 });
  const captureTx = await submitJobTierDeposit(captureUserId, 2600, 2500, 'CAPTURE');
  const approvedForCapture = await PaymentRepository.verify(String(captureTx.id), 'approve');
  assert.equal(approvedForCapture.escrowStatus, 'HELD', 'job awaits approval while funds remain held');
  await PaymentRepository.linkJob(String(captureTx.id), 'job-escrow-capture-1', 'Capture test pinned job');
  const captured = await PaymentRepository.resolveJobPostingPayment(
    String(captureTx.id), 'approve', 'Test Admin', 'Admin'
  );
  assert.equal(captured.transaction.escrowStatus, 'CAPTURED', 'job approval captures held funds');
  const captureUser = await UserRepository.getByIdAsync(captureUserId);
  assert.equal(captureUser.walletBalance, 100, 'excess funds remain available after job approval');
  assert.equal(captureUser.walletEscrowBalance, 0, 'captured job escrow leaves walletEscrowBalance');
  const repeatedCapture = await PaymentRepository.resolveJobPostingPayment(
    String(captureTx.id), 'approve', 'Test Admin', 'Admin'
  );
  assert.equal(repeatedCapture.alreadySettled, true, 'repeated job approval is idempotent');

  // 3. Partial deposit -> NEEDS_TOP_UP -> subsequent full deposit reserves escrow & supersedes older NEEDS_TOP_UP
  const topUpUserId = 'job-escrow-topup-user';
  await UserRepository.createAsync({ id: topUpUserId, walletBalance: 0, walletEscrowBalance: 0 });
  const firstTopUpTx = await submitJobTierDeposit(topUpUserId, 1000, 2500, 'TOPUP-1');
  const firstTopUpApproval = await PaymentRepository.verify(String(firstTopUpTx.id), 'approve');
  assert.equal(firstTopUpApproval.jobPurchaseStatus, 'NEEDS_TOP_UP', 'partial deposit marks NEEDS_TOP_UP');
  assert.equal(firstTopUpApproval.jobPurchaseShortfallPkr, 1500, 'partial deposit records exact shortfall');
  const secondTopUpTx = await submitJobTierDeposit(topUpUserId, 1500, 2500, 'TOPUP-2');
  const secondTopUpApproval = await PaymentRepository.verify(String(secondTopUpTx.id), 'approve');
  assert.equal(secondTopUpApproval.jobPurchaseStatus, 'READY_FOR_JOB', 'top-up deposit reserves full job tier');
  const supersededTopUp = await PaymentRepository.getByIdAsync(String(firstTopUpTx.id));
  assert.equal(supersededTopUp.jobPurchaseStatus, 'SUPERSEDED_BY_PURCHASE', 'older NEEDS_TOP_UP is superseded cleanly');
  const topUpUser = await UserRepository.getByIdAsync(topUpUserId);
  assert.equal(topUpUser.walletBalance, 0, 'full job tier amount is moved out of spendable balance');
  assert.equal(topUpUser.walletEscrowBalance, 2500, 'full job tier amount is held in escrow');

  // 4. Rejected deposit proof permits resubmission against the same purchase ID
  const rejectProofUserId = 'job-escrow-reject-proof-user';
  await UserRepository.createAsync({ id: rejectProofUserId, walletBalance: 0, walletEscrowBalance: 0 });
  const badProofTx = await submitJobTierDeposit(rejectProofUserId, 2500, 2500, 'BAD-PROOF');
  const rejectedProof = await PaymentRepository.verify(String(badProofTx.id), 'reject', 'Blurred receipt');
  assert.equal(rejectedProof.status, 'Failed', 'rejected proof marks transaction failed');
  assert.equal(rejectedProof.paymentResubmissionAllowed, true, 'rejected paid job proof allows resubmission');

  // 5. Ordinary wallet deposit remains isolated
  const normalUserId = 'job-escrow-normal-user';
  await UserRepository.createAsync({ id: normalUserId, walletBalance: 50, walletEscrowBalance: 0 });
  const normalTx = await PaymentRepository.createAsync({
    amount: 500, currency: 'PKR', type: 'Wallet Deposit', paymentMethod: 'EasyPaisa',
    transactionId: 'NORMAL-JOB-ISOLATION', userId: normalUserId, status: 'Pending'
  });
  const normalApproved = await PaymentRepository.verify(String(normalTx.id), 'approve');
  assert.equal(normalApproved.jobPurchaseStatus, undefined, 'ordinary wallet deposit never enters job purchase flow');
  const normalUser = await UserRepository.getByIdAsync(normalUserId);
  assert.equal(normalUser.walletBalance, 550, 'ordinary wallet deposit credits walletBalance directly');
  assert.equal(normalUser.walletEscrowBalance, 0, 'ordinary wallet deposit leaves escrow at 0');

  // 6. Direct wallet-funded Job Posting reserves funds in escrow and captures once on approval.
  const walletJobUserId = 'job-wallet-checkout-user';
  await UserRepository.createAsync({ id: walletJobUserId, walletBalance: 2900, walletEscrowBalance: 0 });
  const walletJobTx = await PaymentRepository.createAsync({
    amount: 1800, currency: 'PKR', type: 'Job Posting', paymentMethod: 'Wallet Balance',
    transactionId: 'JOB-WALLET-CHECKOUT', userId: walletJobUserId,
    jobIdRef: 'job-wallet-checkout-1', status: 'Pending', walletMutationState: 'NONE'
  });
  const walletJobHold = await UserRepository.holdWalletBalanceInEscrowAsync(
    walletJobUserId, 1800, `hold-${walletJobTx.id}`
  );
  assert.ok(walletJobHold, 'wallet-funded job checkout reserves sufficient available balance');
  await PaymentRepository.updateAsync(walletJobTx.id, {
    status: 'Success', walletMutationState: 'DEDUCTED', escrowStatus: 'HELD',
    escrowAmount: 1800, balanceBefore: 2900, balanceAfter: 1100
  });
  let walletJobUser = await UserRepository.getByIdAsync(walletJobUserId);
  assert.equal(walletJobUser.walletBalance, 1100, 'PKR 1,800 is reserved from PKR 2,900 wallet balance');
  assert.equal(walletJobUser.walletEscrowBalance, 1800, 'job fee remains protected in escrow while pending');
  const walletJobCaptured = await PaymentRepository.resolveJobPostingPayment(
    String(walletJobTx.id), 'approve', 'Test Admin', 'Admin'
  );
  assert.equal(walletJobCaptured.transaction.escrowStatus, 'CAPTURED', 'approved wallet-funded job captures escrow');
  walletJobUser = await UserRepository.getByIdAsync(walletJobUserId);
  assert.equal(walletJobUser.walletBalance, 1100, 'approval does not deduct the wallet amount a second time');
  assert.equal(walletJobUser.walletEscrowBalance, 0, 'approved job escrow is settled');
  const walletJobCaptureRetry = await PaymentRepository.resolveJobPostingPayment(
    String(walletJobTx.id), 'approve', 'Test Admin', 'Admin'
  );
  assert.equal(walletJobCaptureRetry.alreadySettled, true, 'wallet-funded job approval is idempotent');

  // 7. Rejected wallet-funded Job Posting releases the full escrow once.
  const walletJobRefundUserId = 'job-wallet-checkout-refund-user';
  await UserRepository.createAsync({ id: walletJobRefundUserId, walletBalance: 2900, walletEscrowBalance: 0 });
  const walletJobRefundTx = await PaymentRepository.createAsync({
    amount: 1800, currency: 'PKR', type: 'Job Posting', paymentMethod: 'Wallet Balance',
    transactionId: 'JOB-WALLET-CHECKOUT-REFUND', userId: walletJobRefundUserId,
    jobIdRef: 'job-wallet-checkout-refund-1', status: 'Pending', walletMutationState: 'NONE'
  });
  const walletJobRefundHold = await UserRepository.holdWalletBalanceInEscrowAsync(
    walletJobRefundUserId, 1800, `hold-${walletJobRefundTx.id}`
  );
  assert.ok(walletJobRefundHold, 'rejected wallet-funded job amount is initially reserved');
  await PaymentRepository.updateAsync(walletJobRefundTx.id, {
    status: 'Success', walletMutationState: 'DEDUCTED', escrowStatus: 'HELD',
    escrowAmount: 1800, balanceBefore: 2900, balanceAfter: 1100
  });
  const walletJobRefunded = await PaymentRepository.resolveJobPostingPayment(
    String(walletJobRefundTx.id), 'refund', 'Test Admin', 'Admin', 'Test rejection'
  );
  assert.equal(walletJobRefunded.transaction.escrowStatus, 'RELEASED', 'rejected wallet-funded job releases escrow');
  let walletJobRefundUser = await UserRepository.getByIdAsync(walletJobRefundUserId);
  assert.equal(walletJobRefundUser.walletBalance, 2900, 'rejected job restores the full amount to available wallet');
  assert.equal(walletJobRefundUser.walletEscrowBalance, 0, 'rejected job leaves no escrow balance');
  const walletJobRefundRetry = await PaymentRepository.resolveJobPostingPayment(
    String(walletJobRefundTx.id), 'refund', 'Test Admin', 'Admin', 'Repeated rejection'
  );
  assert.equal(walletJobRefundRetry.alreadySettled, true, 'wallet-funded job refund is idempotent');
  walletJobRefundUser = await UserRepository.getByIdAsync(walletJobRefundUserId);
  assert.equal(walletJobRefundUser.walletBalance, 2900, 'repeated rejection cannot refund the wallet twice');

  // 8. Exact-balance wallet checkout is allowed; insufficient funds never mutate the wallet.
  const exactBalanceUserId = 'job-wallet-exact-balance-user';
  await UserRepository.createAsync({ id: exactBalanceUserId, walletBalance: 1800, walletEscrowBalance: 0 });
  const exactBalanceHold = await UserRepository.holdWalletBalanceInEscrowAsync(
    exactBalanceUserId, 1800, 'hold-job-exact-balance'
  );
  assert.ok(exactBalanceHold, 'wallet checkout accepts an exact balance match');
  assert.equal(exactBalanceHold.walletBalance, 0, 'exact-balance checkout leaves zero available funds');
  assert.equal(exactBalanceHold.walletEscrowBalance, 1800, 'exact-balance checkout reserves the full fee');

  const insufficientUserId = 'job-wallet-insufficient-user';
  await UserRepository.createAsync({ id: insufficientUserId, walletBalance: 1000, walletEscrowBalance: 0 });
  const insufficientHold = await UserRepository.holdWalletBalanceInEscrowAsync(
    insufficientUserId, 1800, 'hold-job-insufficient'
  );
  assert.equal(insufficientHold, null, 'wallet checkout rejects insufficient available balance');
  const insufficientUser = await UserRepository.getByIdAsync(insufficientUserId);
  assert.equal(insufficientUser.walletBalance, 1000, 'insufficient balance does not deduct any wallet funds');
  assert.equal(insufficientUser.walletEscrowBalance, 0, 'insufficient balance does not create escrow funds');

  console.log('Job posting purchase escrow tests passed (49 assertions).');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
