import assert from 'node:assert/strict';
import { matchesBroadcastAudienceFilters, parseBroadcastAudienceFilters } from '../services/broadcastAudiencePolicy';
import { hasSmsBroadcastConsent } from '../services/smsConsentPolicy';

const now = Date.parse('2026-12-14T12:00:00.000Z');
const active = {
  id: 'u-active', membershipStatus: 'Active',
  subscriptionExpiresAt: '2027-01-01T00:00:00.000Z',
  subscriptionFeatureIds: ['sms_alerts', 'candidate_premium_membership', 'campaign_credits'],
  subscriptionEntitlements: {
    sms_alerts: { enabled: true, expiresAt: '2027-01-01T00:00:00.000Z' },
    candidate_premium_membership: { enabled: true, expiresAt: '2027-01-01T00:00:00.000Z' },
    campaign_credits: { enabled: true, expiresAt: '2027-01-01T00:00:00.000Z', campaignCredits: [{ placement: 'feed-inline', quantity: 2 }] }
  }
};
const membershipExpiryStages = {
  id: 'u-stage', membershipStatus: 'Active',
  activationDate: '2026-12-01T00:00:00.000Z',
  subscriptionExpiresAt: '2026-12-31T00:00:00.000Z'
};
const expiringSoon = {
  id: 'u-expiring', membershipStatus: 'Active',
  subscriptionExpiresAt: '2026-12-18T00:00:00.000Z',
  subscriptionFeatureIds: ['candidate_premium_membership'],
  subscriptionEntitlements: {
    candidate_premium_membership: { enabled: true, expiresAt: '2026-12-18T00:00:00.000Z' }
  }
};
const expired = {
  id: 'u-expired', membershipStatus: 'Expired',
  subscriptionExpiresAt: '2026-12-01T00:00:00.000Z',
  subscriptionFeatureIds: ['sms_alerts'],
  subscriptionEntitlements: { sms_alerts: { enabled: false, expiresAt: '2026-12-01T00:00:00.000Z' } }
};

assert.equal(matchesBroadcastAudienceFilters(active, parseBroadcastAudienceFilters({ smsAlertPackageStatus: 'active' }), now), true);
assert.equal(matchesBroadcastAudienceFilters(expired, parseBroadcastAudienceFilters({ smsAlertPackageStatus: 'active' }), now), false);
assert.equal(matchesBroadcastAudienceFilters(expired, parseBroadcastAudienceFilters({ smsAlertPackageStatus: 'expired' }), now), true);
assert.equal(matchesBroadcastAudienceFilters(active, parseBroadcastAudienceFilters({ paidFeatureIds: ['candidate_premium_membership'], featureStatus: 'active' }), now), true);
assert.equal(matchesBroadcastAudienceFilters(expired, parseBroadcastAudienceFilters({ paidFeatureIds: ['candidate_premium_membership'], featureStatus: 'active' }), now), false);
assert.equal(matchesBroadcastAudienceFilters(active, parseBroadcastAudienceFilters({ adPlacements: ['feed-inline'], featureStatus: 'active' }), now), true);
assert.equal(matchesBroadcastAudienceFilters(active, parseBroadcastAudienceFilters({ membershipStatus: ['active'] }), now), true);
assert.equal(matchesBroadcastAudienceFilters(expired, parseBroadcastAudienceFilters({ membershipStatus: ['active'] }), now), false);
assert.equal(matchesBroadcastAudienceFilters({ status: 'Expired', expiryDate: '2026-12-01T00:00:00.000Z' }, parseBroadcastAudienceFilters({ smsAlertPackageStatus: 'expired' }), now, 'subscriber'), true);
assert.equal(matchesBroadcastAudienceFilters({ status: 'Active', expiryDate: '2027-01-01T00:00:00.000Z' }, parseBroadcastAudienceFilters({ smsAlertPackageStatus: 'active' }), now, 'subscriber'), true);
assert.equal(matchesBroadcastAudienceFilters({ status: 'Expiring Soon', expiryDate: '2027-02-01T00:00:00.000Z' }, parseBroadcastAudienceFilters({ smsAlertPackageStatus: 'expiring_soon' }), now, 'subscriber'), true);
assert.equal(matchesBroadcastAudienceFilters({ id: 'u-active', ...active }, parseBroadcastAudienceFilters({ selectedUserIds: ['u-active'] }), now), true);
assert.equal(matchesBroadcastAudienceFilters({ id: 'u-expired', ...expired }, parseBroadcastAudienceFilters({ selectedUserIds: ['u-active'] }), now), false);
assert.equal(matchesBroadcastAudienceFilters(active, parseBroadcastAudienceFilters({ paidFeatureIds: ['sms_alerts'], featureStatus: 'expiring_soon' }), now), false);
assert.equal(matchesBroadcastAudienceFilters(expiringSoon, parseBroadcastAudienceFilters({ paidFeatureIds: ['candidate_premium_membership'], featureStatus: 'expiring_soon' }), now), true);
assert.equal(matchesBroadcastAudienceFilters(active, parseBroadcastAudienceFilters({ paidFeatureIds: ['candidate_premium_membership'], featureStatus: 'expiring_soon' }), now), false);
assert.equal(matchesBroadcastAudienceFilters(expiringSoon, parseBroadcastAudienceFilters({ membershipExpiryWithinDays: 7 }), now), true);
assert.equal(matchesBroadcastAudienceFilters(active, parseBroadcastAudienceFilters({ membershipExpiryWithinDays: 7 }), now), false);
assert.equal(matchesBroadcastAudienceFilters(membershipExpiryStages, parseBroadcastAudienceFilters({ membershipRemainingPercentStage: 30 }), Date.parse('2026-12-23T00:00:00.000Z')), true);
assert.equal(matchesBroadcastAudienceFilters(membershipExpiryStages, parseBroadcastAudienceFilters({ membershipRemainingPercentStage: 20 }), Date.parse('2026-12-26T00:00:00.000Z')), true);
assert.equal(matchesBroadcastAudienceFilters(membershipExpiryStages, parseBroadcastAudienceFilters({ membershipRemainingPercentStage: 30 }), Date.parse('2026-12-26T00:00:00.000Z')), false);
assert.equal(matchesBroadcastAudienceFilters({ id: 'u-active', ...active }, parseBroadcastAudienceFilters({ selectedUserIds: ['u-active'] }), now), true);
assert.equal(matchesBroadcastAudienceFilters({ id: 's-1' }, parseBroadcastAudienceFilters({ selectedSubscriberIds: ['s-1'] }), now, 'subscriber'), true);
assert.equal(matchesBroadcastAudienceFilters({ id: 's-other' }, parseBroadcastAudienceFilters({ selectedUserIds: ['u-active'] }), now, 'subscriber'), false);
assert.equal(matchesBroadcastAudienceFilters({ id: 'u-other' }, parseBroadcastAudienceFilters({ selectedSubscriberIds: ['s-1'] }), now, 'user'), false);

assert.equal(hasSmsBroadcastConsent({ smsAlertsEnabled: true }), true);
assert.equal(hasSmsBroadcastConsent({ smsEnabled: true }), true);
assert.equal(hasSmsBroadcastConsent({ smsAlertsEnabled: false, smsEnabled: false }), false);

console.log('Broadcast audience segment tests passed (13 assertions).');
