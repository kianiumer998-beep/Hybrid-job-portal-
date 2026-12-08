import { Advertisement } from '../types/ad';
import { Job, PaymentTransaction, UserAccount } from '../types/job';

export interface UserDashboardFinancialSummary {
  totalDeposited: number;
  approvedDepositCount: number;
  pendingDepositAmount: number;
  pendingDepositCount: number;
  rejectedDepositAmount: number;
  rejectedDepositCount: number;

  availableWallet: number;
  escrowHeld: number;
  totalAccountValue: number;

  campaignsInEscrowCount: number;
  campaignsInEscrowAmount: number;
  jobsInEscrowCount: number;
  jobsInEscrowAmount: number;
  topUpNeededCount: number;

  totalSpent: number;
  totalSpentCount: number;
  subscriptionsSpent: number;
  subscriptionsSpentCount: number;
  campaignsSpent: number;
  campaignsSpentCount: number;
  jobsSpent: number;
  jobsSpentCount: number;
  cvSpent: number;
  cvSpentCount: number;
  otherSpent: number;
  otherSpentCount: number;

  totalRefunded: number;
  refundedCount: number;
  refundedAdsAmount: number;
  refundedAdsCount: number;
  refundedJobsAmount: number;
  refundedJobsCount: number;
  refundedOtherAmount: number;
  refundedOtherCount: number;

  postedJobsTotal: number;
  standardJobsCount: number;
  paidJobsCount: number;
  paidJobsAmount: number;
  approvedJobsCount: number;
  pendingJobsCount: number;
  otherJobsCount: number;
  readyJobPackagesCount: number;

  campaignsTotal: number;
  activeAdsCount: number;
  pendingAdsCount: number;
  otherAdsCount: number;
  readyCampaignPackagesCount: number;
}

export interface ComputeUserDashboardSummaryInput {
  currentUser: Pick<
    UserAccount,
    | 'walletBalance'
    | 'walletEscrowBalance'
  >;
  transactions: PaymentTransaction[];
  userAds: Advertisement[];
  userJobs: Job[];
  readyCampaignPurchases: PaymentTransaction[];
  campaignPurchasesNeedingTopUp: PaymentTransaction[];
  pendingEscrowAds: Advertisement[];
  readyJobPurchases: PaymentTransaction[];
  jobPurchasesNeedingTopUp: PaymentTransaction[];
  pendingEscrowJobs: Job[];
}

const toSafePositiveAmount = (val: unknown): number => {
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : 0;
};

const isPendingStatus = (status: string): boolean =>
  status === 'Pending' || status === 'Verifying' || status === 'VerificationUncertain';

const isRejectedStatus = (status: string): boolean =>
  status === 'Failed' || status === 'Rejected' || status === 'Cancelled';

const isVerifiedDepositTransaction = (tx: any): boolean => {
  if (!tx || tx.type !== 'Wallet Deposit') return false;
  const status = String(tx.status || '').trim();
  if (status === 'Success') return true;
  if (status === 'Refunded') {
    const escrow = String(tx.escrowStatus || '').toUpperCase();
    return Boolean(
      tx.walletCredited === true ||
      tx.verifiedAt ||
      tx.verificationState === 'Completed' ||
      ['HELD', 'CAPTURED', 'RELEASED'].includes(escrow)
    );
  }
  return false;
};

const isRefundedTransaction = (tx: any): boolean => {
  if (!tx) return false;
  const status = String(tx.status || '').trim();
  const escrow = String(tx.escrowStatus || '').toUpperCase();
  if (tx.type === 'Refund' && (status === 'Success' || status === 'Refunded')) return true;
  if (status === 'Refunded') return true;
  if (escrow === 'RELEASED') return true;
  if (tx.refunded === true || tx.compensated === true || tx.jobContentRefunded === true) return true;
  return false;
};

export function computeUserDashboardSummary(
  input: ComputeUserDashboardSummaryInput
): UserDashboardFinancialSummary {
  const {
    currentUser,
    transactions,
    userAds,
    userJobs,
    readyCampaignPurchases,
    campaignPurchasesNeedingTopUp,
    pendingEscrowAds,
    readyJobPurchases,
    jobPurchasesNeedingTopUp,
    pendingEscrowJobs
  } = input;

  let totalDeposited = 0;
  let approvedDepositCount = 0;
  let pendingDepositAmount = 0;
  let pendingDepositCount = 0;
  let rejectedDepositAmount = 0;
  let rejectedDepositCount = 0;

  let subscriptionsSpent = 0;
  let subscriptionsSpentCount = 0;
  let campaignsSpent = 0;
  let campaignsSpentCount = 0;
  let jobsSpent = 0;
  let jobsSpentCount = 0;
  let cvSpent = 0;
  let cvSpentCount = 0;
  let otherSpent = 0;
  let otherSpentCount = 0;

  let refundedAdsAmount = 0;
  let refundedAdsCount = 0;
  let refundedJobsAmount = 0;
  let refundedJobsCount = 0;
  let refundedOtherAmount = 0;
  let refundedOtherCount = 0;

  for (const rawTx of Array.isArray(transactions) ? transactions : []) {
    if (!rawTx) continue;
    const tx: any = rawTx;
    const type = String(tx.type || '').trim();
    const status = String(tx.status || '').trim();
    const escrow = String(tx.escrowStatus || '').toUpperCase();
    const txAmount = toSafePositiveAmount(tx.amount);

    // 1. Deposit accounting: strictly exclude Pending and Rejected deposits from Total Deposited
    if (type === 'Wallet Deposit') {
      if (isVerifiedDepositTransaction(tx)) {
        totalDeposited += txAmount;
        approvedDepositCount += 1;
      } else if (isPendingStatus(status)) {
        pendingDepositAmount += txAmount;
        pendingDepositCount += 1;
      } else if (isRejectedStatus(status)) {
        rejectedDepositAmount += txAmount;
        rejectedDepositCount += 1;
      }

      // Direct deposit-to-escrow campaign/job purchase settles via CAPTURED on the deposit record itself
      if (
        escrow === 'CAPTURED' &&
        !isRejectedStatus(status) &&
        !isPendingStatus(status) &&
        tx.refunded !== true &&
        tx.compensated !== true
      ) {
        const captured = toSafePositiveAmount(tx.capturedAmount ?? tx.escrowAmount ?? tx.amount);
        if (tx.campaignPurchaseSnapshot || tx.requestedCampaignPurchase || tx.adIdRef) {
          campaignsSpent += captured;
          campaignsSpentCount += 1;
        } else if (tx.jobPurchaseSnapshot || tx.requestedJobPurchase || tx.jobIdRef) {
          jobsSpent += captured;
          jobsSpentCount += 1;
        } else if (tx.cvPurchaseSnapshot || tx.cvTemplateId || tx.cvEntitlementGranted) {
          cvSpent += captured;
          cvSpentCount += 1;
        } else if (captured > 0) {
          otherSpent += captured;
          otherSpentCount += 1;
        }
      }
    }

    // 2. Refund accounting (released escrow + explicit refunds + compensation credits)
    if (isRefundedTransaction(tx)) {
      const refundedAmt = toSafePositiveAmount(
        tx.refundedAmount ?? tx.originalRestoredAmount ?? tx.escrowAmount ?? tx.amount
      );
      if (
        type === 'Advertisement' ||
        type === 'Ad Campaign Fee' ||
        Boolean(tx.campaignPurchaseSnapshot || tx.requestedCampaignPurchase || tx.adIdRef)
      ) {
        refundedAdsAmount += refundedAmt;
        refundedAdsCount += 1;
      } else if (
        type === 'Job Posting' ||
        type === 'Job Posting Fee' ||
        Boolean(tx.jobPurchaseSnapshot || tx.requestedJobPurchase || tx.jobIdRef)
      ) {
        refundedJobsAmount += refundedAmt;
        refundedJobsCount += 1;
      } else {
        refundedOtherAmount += refundedAmt;
        refundedOtherCount += 1;
      }
    }

    // 3. Direct non-deposit spend accounting (only confirmed/captured spends, never pending/held/refunded)
    if (type !== 'Wallet Deposit' && type !== 'Refund') {
      const isActiveHoldOrReleased =
        escrow === 'HELD' ||
        escrow === 'HOLDING' ||
        escrow === 'SETTLING_RELEASE' ||
        escrow === 'SETTLING_CAPTURE' ||
        escrow === 'RELEASED';

      if (
        status === 'Success' &&
        !isActiveHoldOrReleased &&
        tx.refunded !== true &&
        tx.compensated !== true &&
        tx.jobContentRefunded !== true
      ) {
        const spentAmt = toSafePositiveAmount(
          tx.capturedAmount ?? (escrow === 'CAPTURED' ? tx.escrowAmount : undefined) ?? tx.amount
        );

        if (type === 'Subscription') {
          subscriptionsSpent += spentAmt;
          subscriptionsSpentCount += 1;
        } else if (type === 'Advertisement' || type === 'Ad Campaign Fee') {
          campaignsSpent += spentAmt;
          campaignsSpentCount += 1;
        } else if (type === 'Job Posting' || type === 'Job Posting Fee') {
          jobsSpent += spentAmt;
          jobsSpentCount += 1;
        } else if (
          type.toLowerCase().includes('cv') ||
          Boolean(tx.cvTemplateId || tx.cvPurchaseSnapshot || tx.cvEntitlementGranted)
        ) {
          cvSpent += spentAmt;
          cvSpentCount += 1;
        } else {
          otherSpent += spentAmt;
          otherSpentCount += 1;
        }
      }
    }
  }

  const availableWallet = toSafePositiveAmount(currentUser?.walletBalance ?? 0);
  const escrowHeld = toSafePositiveAmount(currentUser?.walletEscrowBalance ?? 0);
  const totalAccountValue = availableWallet + escrowHeld;

  const campaignsInEscrowAmount =
    readyCampaignPurchases.reduce(
      (sum, tx: any) => sum + toSafePositiveAmount(tx?.escrowAmount ?? tx?.campaignPurchaseSnapshot?.totalCostPkr),
      0
    ) +
    pendingEscrowAds.reduce(
      (sum, ad: any) => sum + toSafePositiveAmount(ad?.escrowAmount ?? ad?.escrowAmountPkr ?? ad?.campaignCostPkr),
      0
    );

  const jobsInEscrowAmount =
    readyJobPurchases.reduce(
      (sum, tx: any) => sum + toSafePositiveAmount(tx?.escrowAmount ?? tx?.jobPurchaseSnapshot?.totalCostPkr),
      0
    ) +
    pendingEscrowJobs.reduce(
      (sum, job: any) => sum + toSafePositiveAmount(job?.escrowAmount ?? job?.escrowAmountPkr ?? job?.postingFee),
      0
    );

  const totalSpent = subscriptionsSpent + campaignsSpent + jobsSpent + cvSpent + otherSpent;
  const totalSpentCount = subscriptionsSpentCount + campaignsSpentCount + jobsSpentCount + cvSpentCount + otherSpentCount;

  const totalRefunded = refundedAdsAmount + refundedJobsAmount + refundedOtherAmount;
  const refundedCount = refundedAdsCount + refundedJobsCount + refundedOtherCount;

  // 4. Jobs & Campaigns activity breakdown
  let approvedJobsCount = 0;
  let pendingJobsCount = 0;
  let otherJobsCount = 0;
  let standardJobsCount = 0;
  let paidJobsCount = 0;
  for (const job of Array.isArray(userJobs) ? userJobs : []) {
    const st = String(job?.status || '').trim().toLowerCase();
    if (st === 'approved') approvedJobsCount += 1;
    else if (st === 'pending' || !st) pendingJobsCount += 1;
    else otherJobsCount += 1;

    const payStatus = String(job?.paymentStatus || '').trim().toLowerCase();
    const escrowStatus = String((job as any)?.escrowStatus || '').trim().toUpperCase();
    const isPaidOrEscrowBacked =
      ['paid', 'escrow', 'captured'].includes(payStatus) ||
      ['HELD', 'CAPTURED'].includes(escrowStatus);
    if (isPaidOrEscrowBacked) {
      paidJobsCount += 1;
    } else {
      standardJobsCount += 1;
    }
  }
  // Captured transaction totals and active escrow records are separate ledger states.
  // Never infer paid value from postingFee/priorityTier fields on unpaid job documents.
  const paidJobsAmount = jobsSpent + jobsInEscrowAmount;

  let activeAdsCount = 0;
  let pendingAdsCount = 0;
  let otherAdsCount = 0;
  for (const ad of Array.isArray(userAds) ? userAds : []) {
    const st = String(ad?.status || '').trim().toLowerCase();
    const ap = String(ad?.approvalStatus || '').trim().toLowerCase();
    if (st === 'rejected' || ap === 'rejected' || st === 'completed' || st === 'paused') {
      otherAdsCount += 1;
    } else if (st === 'pending_approval' || ap === 'pending') {
      pendingAdsCount += 1;
    } else {
      activeAdsCount += 1;
    }
  }

  return {
    totalDeposited,
    approvedDepositCount,
    pendingDepositAmount,
    pendingDepositCount,
    rejectedDepositAmount,
    rejectedDepositCount,

    availableWallet,
    escrowHeld,
    totalAccountValue,

    campaignsInEscrowCount: readyCampaignPurchases.length + pendingEscrowAds.length,
    campaignsInEscrowAmount,
    jobsInEscrowCount: readyJobPurchases.length + pendingEscrowJobs.length,
    jobsInEscrowAmount,
    topUpNeededCount: campaignPurchasesNeedingTopUp.length + jobPurchasesNeedingTopUp.length,

    totalSpent,
    totalSpentCount,
    subscriptionsSpent,
    subscriptionsSpentCount,
    campaignsSpent,
    campaignsSpentCount,
    jobsSpent,
    jobsSpentCount,
    cvSpent,
    cvSpentCount,
    otherSpent,
    otherSpentCount,

    totalRefunded,
    refundedCount,
    refundedAdsAmount,
    refundedAdsCount,
    refundedJobsAmount,
    refundedJobsCount,
    refundedOtherAmount,
    refundedOtherCount,

    postedJobsTotal: Array.isArray(userJobs) ? userJobs.length : 0,
    standardJobsCount,
    paidJobsCount,
    paidJobsAmount,
    approvedJobsCount,
    pendingJobsCount,
    otherJobsCount,
    readyJobPackagesCount: readyJobPurchases.length,

    campaignsTotal: Array.isArray(userAds) ? userAds.length : 0,
    activeAdsCount,
    pendingAdsCount,
    otherAdsCount,
    readyCampaignPackagesCount: readyCampaignPurchases.length
  };
}
