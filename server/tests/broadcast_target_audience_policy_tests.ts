import assert from 'node:assert/strict';
import { matchesBroadcastTargetAudience } from '../services/broadcastTargetAudiencePolicy';

const future = new Date(Date.now() + 7 * 86400000).toISOString();
const past = new Date(Date.now() - 7 * 86400000).toISOString();

assert.equal(matchesBroadcastTargetAudience({ status: 'Expired', smsEnabled: true }, 'Expired SMS Subscribers', 'subscriber'), true);
assert.equal(matchesBroadcastTargetAudience({ status: 'Expired', smsEnabled: false }, 'Expired SMS Subscribers', 'subscriber'), false);
assert.equal(matchesBroadcastTargetAudience({ status: 'Active', smsEnabled: true, expiryDate: future }, 'Expired SMS Subscribers', 'subscriber'), false);
assert.equal(matchesBroadcastTargetAudience({ plan: 'Premium', membershipStatus: 'Expired', subscriptionExpiresAt: past }, 'Expired Premium Members', 'user'), true);
assert.equal(matchesBroadcastTargetAudience({ plan: 'Premium', membershipStatus: 'Active', subscriptionExpiresAt: future }, 'Premium Membership Members', 'user'), true);
assert.equal(matchesBroadcastTargetAudience({ plan: 'Premium', membershipStatus: 'Revoked', subscriptionExpiresAt: future }, 'Premium Membership Members', 'user'), false);
assert.equal(matchesBroadcastTargetAudience({ membershipStatus: 'Active', subscriptionExpiresAt: future }, 'Expiring Soon Memberships', 'user'), true);
assert.equal(matchesBroadcastTargetAudience({ membershipStatus: 'Expired', subscriptionExpiresAt: future }, 'Expiring Soon Memberships', 'user'), false);
assert.equal(matchesBroadcastTargetAudience({ subscriptionFeatureIds: ['inline-feed'] }, 'Paid Service Customers', 'user'), true);

console.log('Broadcast target audience policy tests passed (9 assertions).');
