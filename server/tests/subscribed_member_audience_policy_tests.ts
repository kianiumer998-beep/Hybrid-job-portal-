import assert from 'node:assert/strict';
import {
  isActiveSubscriberSubscription,
  isActiveUserSubscription,
  matchesSubscribedMemberAudience
} from '../services/subscribedMemberAudiencePolicy';

const now = Date.parse('2026-12-14T10:00:00.000Z');
const future = '2027-01-01T00:00:00.000Z';
const past = '2026-12-01T00:00:00.000Z';

assert.equal(isActiveUserSubscription({ membershipStatus: 'Active', subscriptionExpiresAt: future }, now), true);
assert.equal(isActiveUserSubscription({ membershipStatus: 'Expired', subscriptionExpiresAt: future }, now), false);
assert.equal(isActiveUserSubscription({ membershipStatus: 'Active', subscriptionExpiresAt: past }, now), false);
assert.equal(isActiveUserSubscription({ membershipStatus: 'Active' }, now), false);
assert.equal(isActiveSubscriberSubscription({ status: 'Active', expiryDate: future }, now), true);
assert.equal(isActiveSubscriberSubscription({ status: 'Expiring Soon', expiryDate: future }, now), true);
assert.equal(isActiveSubscriberSubscription({ status: 'Active', expiryDate: past }, now), false);
assert.equal(isActiveSubscriberSubscription({ status: 'Expired', expiryDate: future }, now), false);
assert.equal(matchesSubscribedMemberAudience({ membershipStatus: 'Active', subscriptionExpiresAt: future }, 'user', now), true);
assert.equal(matchesSubscribedMemberAudience({ status: 'Active', expiryDate: past }, 'subscriber', now), false);

console.log('Subscribed member audience policy tests passed (10 assertions).');
