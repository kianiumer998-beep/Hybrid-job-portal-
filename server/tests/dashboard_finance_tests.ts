import assert from 'node:assert/strict';
import { computeUserDashboardSummary } from '../../src/utils/dashboardFinance';

function run() {
  const transactions: any[] = [
    // 1. Approved wallet deposit -> counts in Total Deposited
    {
      id: 'tx-dep-ok-1',
      type: 'Wallet Deposit',
      status: 'Success',
      amount: 5000,
      currency: 'PKR',
      paymentMethod: 'JazzCash'
    },
    // 2. Pending wallet deposit -> MUST NOT count in Total Deposited
    {
      id: 'tx-dep-pending',
      type: 'Wallet Deposit',
      status: 'Pending',
      amount: 3000,
      currency: 'PKR',
      paymentMethod: 'Bank Transfer'
    },
    // 3. Verifying & VerificationUncertain deposits -> MUST NOT count in Total Deposited
    {
      id: 'tx-dep-verifying',
      type: 'Wallet Deposit',
      status: 'Verifying',
      amount: 1200,
      currency: 'PKR',
      paymentMethod: 'Easypaisa'
    },
    // 4. Rejected / Failed wallet deposits -> MUST NOT count in Total Deposited
    {
      id: 'tx-dep-failed',
      type: 'Wallet Deposit',
      status: 'Failed',
      amount: 4500,
      currency: 'PKR',
      paymentMethod: 'JazzCash'
    },
    {
      id: 'tx-dep-rejected',
      type: 'Wallet Deposit',
      status: 'Rejected',
      amount: 2000,
      currency: 'PKR',
      paymentMethod: 'Bank Transfer'
    },
    // 5. Verified deposit that funded an ad escrow which was later CAPTURED -> counts in Total Deposited AND campaignsSpent
    {
      id: 'tx-dep-captured-ad',
      type: 'Wallet Deposit',
      status: 'Success',
      amount: 2500,
      currency: 'PKR',
      paymentMethod: 'Easypaisa',
      walletCredited: true,
      escrowStatus: 'CAPTURED',
      escrowAmount: 2500,
      capturedAmount: 2500,
      campaignPurchaseSnapshot: { placement: 'top-header', totalCostPkr: 2500 }
    },
    // 6. Verified deposit that funded a job escrow which was later RELEASED/Refunded -> counts in Total Deposited AND totalRefunded (NOT totalSpent)
    {
      id: 'tx-dep-released-job',
      type: 'Wallet Deposit',
      status: 'Refunded',
      amount: 1500,
      currency: 'PKR',
      paymentMethod: 'Bank Transfer',
      walletCredited: true,
      escrowStatus: 'RELEASED',
      escrowAmount: 1500,
      refunded: true,
      refundedAmount: 1500,
      jobPurchaseSnapshot: { priorityTier: 'featured', totalCostPkr: 1500 }
    },
    // 7. Confirmed Subscription spend
    {
      id: 'tx-sub-ok',
      type: 'Subscription',
      status: 'Success',
      amount: 2000,
      currency: 'PKR',
      paymentMethod: 'Wallet Balance'
    },
    // 8. Wallet-paid Advertisement currently HELD in Escrow -> MUST NOT count in Total Spent yet
    {
      id: 'tx-ad-held',
      type: 'Advertisement',
      status: 'Success',
      amount: 1000,
      currency: 'PKR',
      paymentMethod: 'Wallet Balance',
      escrowStatus: 'HELD',
      escrowAmount: 1000
    },
    // 9. Wallet-paid Job Posting CAPTURED on approval -> counts in Total Spent
    {
      id: 'tx-job-captured',
      type: 'Job Posting',
      status: 'Success',
      amount: 800,
      currency: 'PKR',
      paymentMethod: 'Wallet Balance',
      escrowStatus: 'CAPTURED',
      escrowAmount: 800,
      capturedAmount: 800
    },
    // 10. Pending Subscription payment -> MUST NOT count in Total Spent
    {
      id: 'tx-sub-pending',
      type: 'Subscription',
      status: 'Pending',
      amount: 1999,
      currency: 'PKR',
      paymentMethod: 'Easypaisa'
    }
  ];

  const summary = computeUserDashboardSummary({
    currentUser: {
      walletBalance: 3700,
      walletEscrowBalance: 1000
    },
    transactions,
    userAds: [
      { id: 'ad-1', status: 'active', approvalStatus: 'Approved' } as any,
      { id: 'ad-2', status: 'pending_approval', approvalStatus: 'Pending' } as any,
      { id: 'ad-3', status: 'rejected', approvalStatus: 'Rejected' } as any
    ],
    userJobs: [
      { id: 'job-1', status: 'Approved' } as any,
      { id: 'job-2', status: 'Pending' } as any,
      { id: 'job-3', status: 'Rejected' } as any
    ],
    readyCampaignPurchases: [],
    campaignPurchasesNeedingTopUp: [],
    pendingEscrowAds: [{ id: 'ad-2', escrowAmount: 1000, campaignCostPkr: 1000 } as any],
    readyJobPurchases: [],
    jobPurchasesNeedingTopUp: [],
    pendingEscrowJobs: []
  });

  // Total Deposited = 5000 + 2500 + 1500 = 9000 (strictly excludes Pending 3000+1200 and Rejected/Failed 4500+2000)
  assert.equal(summary.totalDeposited, 9000, 'Total Deposited includes only verified deposits');
  assert.equal(summary.approvedDepositCount, 3);
  assert.equal(summary.pendingDepositAmount, 4200, 'Pending deposits tracked separately');
  assert.equal(summary.pendingDepositCount, 2);
  assert.equal(summary.rejectedDepositAmount, 6500, 'Rejected/failed deposits tracked separately');
  assert.equal(summary.rejectedDepositCount, 2);

  assert.equal(summary.availableWallet, 3700);
  assert.equal(summary.escrowHeld, 1000);
  assert.equal(summary.totalAccountValue, 4700);

  // Total Spent = 2000 (Sub) + 2500 (Captured deposit-ad) + 800 (Captured job) = 5300 (excludes Held 1000, Refunded 1500, Pending 1999)
  assert.equal(summary.totalSpent, 5300, 'Total Spent includes only confirmed/captured spends');
  assert.equal(summary.subscriptionsSpent, 2000);
  assert.equal(summary.campaignsSpent, 2500);
  assert.equal(summary.jobsSpent, 800);

  // Refunded = 1500
  assert.equal(summary.totalRefunded, 1500);
  assert.equal(summary.refundedCount, 1);
  assert.equal(summary.refundedJobsAmount, 1500);

  // Activity counts
  assert.equal(summary.postedJobsTotal, 3);
  assert.equal(summary.approvedJobsCount, 1);
  assert.equal(summary.pendingJobsCount, 1);
  assert.equal(summary.otherJobsCount, 1);

  assert.equal(summary.campaignsTotal, 3);
  assert.equal(summary.activeAdsCount, 1);
  assert.equal(summary.pendingAdsCount, 1);
  assert.equal(summary.otherAdsCount, 1);

  console.log('✓ dashboard_finance_tests passed');
}

run();
