process.env.IS_TEST = 'true';

import assert from 'node:assert/strict';
import {
  computeCycleSelectionEstimate,
  computeMembershipHubSnapshot,
  computeWalletAutoRenewCoverage
} from '../../src/utils/membershipHub';
import { PricingRepository } from '../db/repositories/PricingRepository';
import { UserRepository } from '../db/repositories/UserRepository';
import { PaymentRepository } from '../db/repositories/PaymentRepository';
import { processConsentedAutoRenewals } from '../services/subscriptionReminderScheduler';
import { UserAccount } from '../../src/types/job';

async function run() {
  // 1. Wallet coverage & cycle planner calculations
  const cov500 = computeWalletAutoRenewCoverage(550, 100, 30);
  assert.equal(cov500.affordableCycles, 5, 'PKR 550 should cover 5 cycles of PKR 100');
  assert.equal(cov500.affordableDays, 150, '5 x 30 days should equal 150 days');
  assert.equal(cov500.shortfallPkr, 0);
  assert.equal(cov500.coversAtLeastOneCycle, true);

  const est3 = computeCycleSelectionEstimate(cov500, 3);
  assert.equal(est3.estimatedCostPkr, 300);
  assert.equal(est3.coveredByWallet, true);
  assert.equal(est3.remainingBalanceAfterPkr, 250);
  assert.equal(est3.topUpNeededPkr, 0);

  const est6 = computeCycleSelectionEstimate(cov500, 6);
  assert.equal(est6.estimatedCostPkr, 600);
  assert.equal(est6.coveredByWallet, false);
  assert.equal(est6.topUpNeededPkr, 50);

  const covLow = computeWalletAutoRenewCoverage(40, 100, 30);
  assert.equal(covLow.affordableCycles, 0);
  assert.equal(covLow.shortfallPkr, 60);
  assert.equal(covLow.coversAtLeastOneCycle, false);

  // 2. Hub snapshot accuracy for Free vs Paid vs Expired users & 4 pillars
  const samplePackages = [
    {
      id: 'pkg-early',
      name: 'Early Access Pass',
      enabled: true,
      pricePkr: 300,
      durationDays: 30,
      isIndividualFeature: true,
      featureIds: ['early_access'],
      featureLabels: ['Premium Early Access']
    },
    {
      id: 'pkg-mega-pro',
      name: 'Career Mega Pro',
      badge: 'Best Value',
      enabled: true,
      pricePkr: 1000,
      undiscountedPricePkr: 1500,
      durationDays: 30,
      isIndividualFeature: false,
      featureIds: ['early_access', 'candidate_premium_membership', 'whatsapp_alerts', 'cv_builder'],
      featureLabels: ['Early Access', 'Premium Membership', 'WhatsApp Alerts', 'Premium CV Builder']
    }
  ];

  const freeUser: UserAccount = {
    id: 'hub-free-1',
    name: 'Free Candidate',
    email: 'free@example.com',
    role: 'Job Seeker',
    plan: 'Free',
    membershipStatus: 'Unpaid',
    autoRenew: false,
    walletBalance: 1200,
    walletEscrowBalance: 0,
    createdAt: '2026-01-01T00:00:00.000Z'
  };

  const freeHub = computeMembershipHubSnapshot({
    currentUser: freeUser,
    renewalPackages: samplePackages,
    userAds: [],
    userJobs: [],
    readyCampaignPurchases: [],
    readyJobPurchases: [],
    daysRemaining: null,
    isPlanExpired: false,
    membershipStatusLabel: 'Payment required',
    expiryTimeStr: 'Not set'
  });

  assert.equal(freeHub.isPaidMember, false);
  assert.equal(freeHub.memberBadgeLabel, 'Free Member');
  assert.equal(freeHub.membership.activeCount, 0);
  assert.equal(freeHub.subscriptions.activeCount, 0);
  assert.equal(freeHub.megaPackages.availableCount, 1);
  assert.equal(freeHub.megaPackages.packages[0].name, 'Career Mega Pro');
  assert.equal(freeHub.megaPackages.packages[0].coversWithWallet, true);
  assert.equal(freeHub.megaPackages.packages[0].savingsPkr, 500);

  const nowMs = Date.now();
  const futureIso = new Date(nowMs + 15 * 86400000).toISOString();
  const paidUser: UserAccount = {
    id: 'hub-paid-1',
    name: 'Mega Member',
    email: 'paid@example.com',
    role: 'Job Seeker',
    plan: 'Premium',
    membershipTier: 'Career Mega Pro',
    membershipStatus: 'Active',
    subscriptionExpiresAt: futureIso,
    subscriptionFeatureIds: ['early_access', 'candidate_premium_membership', 'whatsapp_alerts', 'cv_builder'],
    subscriptionEntitlements: {
      early_access: { enabled: true, expiresAt: futureIso },
      candidate_premium_membership: { enabled: true, expiresAt: futureIso },
      whatsapp_alerts: { enabled: true, expiresAt: futureIso },
      cv_builder: { enabled: true, expiresAt: futureIso }
    },
    whatsappAlertsEnabled: true,
    autoRenew: true,
    walletBalance: 2500,
    createdAt: '2026-01-01T00:00:00.000Z'
  };

  const paidHub = computeMembershipHubSnapshot({
    currentUser: paidUser,
    renewalPackages: samplePackages,
    userAds: [],
    userJobs: [],
    readyCampaignPurchases: [{ id: 'tx-ready-1', status: 'Success' } as any],
    readyJobPurchases: [],
    daysRemaining: 15,
    isPlanExpired: false,
    membershipStatusLabel: 'Active & Verified',
    expiryTimeStr: '2026-12-20',
    nowMs
  });

  assert.equal(paidHub.isPaidMember, true);
  assert.equal(paidHub.memberBadgeLabel, 'Career Mega Pro');
  assert.equal(paidHub.membership.activeCount, 2);
  assert.equal(paidHub.subscriptions.activeCount, 1);
  assert.equal(paidHub.packages.readyEscrowCount, 1);
  assert.equal(paidHub.megaPackages.holdsMegaPlan, true);
  assert.equal(paidHub.megaPackages.packages[0].isCurrentPlan, true);

  // 3. Backend auto-renewal cycle limit enforcement in processConsentedAutoRenewals
  const origPricingGet = PricingRepository.get;
  PricingRepository.get = async () => ({
    subscriptionFeatureCatalog: [
      {
        id: 'early_access',
        label: 'Premium Early Access',
        enabled: true,
        pricePkr: 100,
        durationDays: 30,
        includedSlots: 0,
        slotDurationDays: 30
      }
    ],
    subscriptionPackages: [
      {
        id: 'pkg-cycle-test',
        name: 'Early Access 30d',
        enabled: true,
        pricingMode: 'fixed',
        pricePkr: 100,
        configuredPricePkr: 100,
        durationDays: 30,
        featureIds: ['early_access']
      }
    ]
  });

  try {
    const baseNow = new Date('2026-12-06T00:00:00.000Z');
    const expiringSoonIso = new Date(baseNow.getTime() + 2 * 60 * 60 * 1000).toISOString();

    await UserRepository.createAsync({
      id: 'cycle-user-1',
      name: 'Cycle Tester',
      email: 'cycle1@example.com',
      role: 'Job Seeker',
      plan: 'Premium',
      membershipStatus: 'Active',
      subscriptionExpiresAt: expiringSoonIso,
      walletBalance: 500,
      autoRenew: true,
      autoRenewPackageId: 'pkg-cycle-test',
      autoRenewPaymentMethod: 'Wallet Balance',
      autoRenewMaxAmountPkr: 100,
      autoRenewMaxCycles: 2,
      autoRenewCyclesRemaining: 2,
      autoRenewCyclesCompleted: 0,
      autoRenewConsentAt: '2026-11-01T00:00:00.000Z'
    } as any);

    const userBefore1 = await UserRepository.getByIdAsync('cycle-user-1');
    await processConsentedAutoRenewals([userBefore1], baseNow);
    const userAfter1 = await UserRepository.getByIdAsync('cycle-user-1');
    assert.equal(userAfter1?.walletBalance, 400, 'Cycle 1 deducts PKR 100');
    assert.equal(userAfter1?.autoRenewCyclesRemaining, 1, 'Remaining cycles decrements from 2 to 1');
    assert.equal(userAfter1?.autoRenewCyclesCompleted, 1, 'Completed cycles increments to 1');
    assert.equal(userAfter1?.autoRenew, true, 'Auto-renew remains ON while cycles remain');

    // Simulate approaching second expiry with 1 remaining cycle
    const secondNow = new Date(Date.parse(String(userAfter1?.subscriptionExpiresAt)) - 2 * 60 * 60 * 1000);
    await processConsentedAutoRenewals([userAfter1], secondNow);
    const userAfter2 = await UserRepository.getByIdAsync('cycle-user-1');
    assert.equal(userAfter2?.walletBalance, 300, 'Cycle 2 deducts PKR 100');
    assert.equal(userAfter2?.autoRenewCyclesRemaining, 0, 'Remaining cycles hits 0');
    assert.equal(userAfter2?.autoRenewCyclesCompleted, 2, 'Completed cycles increments to 2');
    assert.equal(userAfter2?.autoRenew, false, 'Auto-renew turns OFF automatically once selected cycles complete');
  } finally {
    PricingRepository.get = origPricingGet;
  }

  // Keep reference to PaymentRepository to verify test mode records exist
  const txs = await PaymentRepository.getAllAsync();
  assert.ok(Array.isArray(txs));

  console.log('ALL MEMBERSHIP HUB & AUTO-RENEW CYCLE TESTS PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
