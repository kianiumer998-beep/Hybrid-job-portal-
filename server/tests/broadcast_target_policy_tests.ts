import assert from 'node:assert/strict';
import { matchesBroadcastTargetAudience } from '../services/broadcastTargetPolicy';

const now = Date.parse('2026-12-14T12:00:00.000Z');
assert.equal(matchesBroadcastTargetAudience({ membershipStatus: 'Active', subscriptionExpiresAt: '2027-01-01T00:00:00.000Z' }, 'Subscribed Members', 'user', now), true);
assert.equal(matchesBroadcastTargetAudience({ membershipStatus: 'Expired', subscriptionExpiresAt: '2027-01-01T00:00:00.000Z' }, 'Subscribed Members', 'user', now), false);
assert.equal(matchesBroadcastTargetAudience({ status: 'Active', expiryDate: '2027-01-01T00:00:00.000Z' }, 'Subscribed Members', 'subscriber', now), true);
assert.equal(matchesBroadcastTargetAudience({ status: 'Active', expiryDate: '2026-12-01T00:00:00.000Z' }, 'Subscribed Members', 'subscriber', now), false);
assert.equal(matchesBroadcastTargetAudience({ status: 'Expired' }, 'Unpaid / Expired Users', 'subscriber', now), true);
console.log('Broadcast target audience tests passed (5 assertions).');
