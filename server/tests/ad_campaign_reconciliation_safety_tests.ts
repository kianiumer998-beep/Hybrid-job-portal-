import assert from 'node:assert/strict';
import {
  hasUnsettledCampaignFunds,
  isExactCampaignPaymentMatch
} from '../services/adCampaignReconciliationSafety';

const paidCampaign = { paymentStatus: 'Paid', escrowStatus: 'CAPTURED' };
const settledPayment = {
  userId: 'advertiser-1',
  type: 'Advertisement',
  adIdRef: 'campaign-1',
  amount: 500,
  status: 'Success',
  escrowStatus: 'CAPTURED'
};

assert.equal(hasUnsettledCampaignFunds(paidCampaign, settledPayment, 'tx-1'), false,
  'a fully paid and captured campaign can be archived');
assert.equal(hasUnsettledCampaignFunds({ paymentStatus: 'Pending', escrowStatus: 'HELD' }, settledPayment, 'tx-1'), true,
  'pending campaign status blocks archive');
assert.equal(hasUnsettledCampaignFunds({ paymentStatus: 'Paid', escrowStatus: 'VERIFICATION_UNCERTAIN' }, settledPayment, 'tx-1'), true,
  'uncertain campaign escrow blocks archive');
assert.equal(hasUnsettledCampaignFunds(paidCampaign, { ...settledPayment, status: 'Pending' }, 'tx-1'), true,
  'pending payment transaction blocks archive even if campaign says Paid');
assert.equal(hasUnsettledCampaignFunds(paidCampaign, { ...settledPayment, escrowStatus: 'SETTLING_RELEASE' }, 'tx-1'), true,
  'in-flight escrow settlement blocks archive');
assert.equal(hasUnsettledCampaignFunds(paidCampaign, null, 'missing-tx'), true,
  'missing linked payment blocks archive');
assert.equal(hasUnsettledCampaignFunds({ paymentStatus: 'Unknown' }, null, ''), true,
  'unknown campaign payment state blocks archive');
assert.equal(hasUnsettledCampaignFunds({ paymentStatus: 'Refunded', escrowStatus: 'RELEASED' }, {
  ...settledPayment, status: 'Refunded', escrowStatus: 'RELEASED'
}, 'tx-refunded'), false,
  'fully refunded and released campaign can be archived');

const validMatch = {
  campaignId: 'campaign-1',
  expectedOwner: 'advertiser-1',
  payment: settledPayment,
  amount: 500
};
assert.equal(isExactCampaignPaymentMatch(validMatch), true,
  'refund validation accepts exact owner, campaign, type and amount');
assert.equal(isExactCampaignPaymentMatch({ ...validMatch, expectedOwner: 'different-owner' }), false,
  'refund validation rejects wrong payment owner');
assert.equal(isExactCampaignPaymentMatch({ ...validMatch, campaignId: 'campaign-other' }), false,
  'refund validation rejects wrong campaign reference');
assert.equal(isExactCampaignPaymentMatch({ ...validMatch, amount: 501 }), false,
  'refund validation rejects amount mismatch');
assert.equal(isExactCampaignPaymentMatch({ ...validMatch, payment: { ...settledPayment, adIdRef: 'campaign-1', campaignId: 'campaign-other' } }), false,
  'refund validation rejects conflicting campaign references');
assert.equal(isExactCampaignPaymentMatch({ ...validMatch, payment: { ...settledPayment, adIdRef: undefined, campaignId: undefined } }), false,
  'refund validation rejects payment with no campaign link');
assert.equal(isExactCampaignPaymentMatch({ ...validMatch, payment: { ...settledPayment, type: 'Wallet Deposit', campaignPurchaseSnapshot: { totalCostPkr: 500 } } }), true,
  'linked wallet deposit with campaign purchase snapshot is supported');
assert.equal(isExactCampaignPaymentMatch({ ...validMatch, payment: { ...settledPayment, type: 'Wallet Deposit' } }), false,
  'generic wallet deposit without campaign snapshot is rejected');

console.log('Campaign reconciliation safety tests passed.');
