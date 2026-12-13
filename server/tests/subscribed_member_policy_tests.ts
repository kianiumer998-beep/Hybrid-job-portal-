import assert from 'node:assert/strict';
import { isUserActiveSubscribedMember } from '../services/subscribedMemberPolicy';

const now = new Date('2026-12-13T18:00:00.000Z');
assert.equal(isUserActiveSubscribedMember({ plan: 'Premium', membershipStatus: 'Active', subscriptionExpiresAt: '2026-12-14T00:00:00.000Z' }, now), true);
assert.equal(isUserActiveSubscribedMember({ plan: 'Premium', membershipStatus: 'Active', subscriptionExpiresAt: '2026-12-13T17:59:59.000Z' }, now), false);
assert.equal(isUserActiveSubscribedMember({ plan: 'Premium', membershipStatus: 'Expired', subscriptionExpiresAt: '2026-12-14T00:00:00.000Z' }, now), false);
assert.equal(isUserActiveSubscribedMember({ plan: 'Free', membershipStatus: 'Active' }, now), false);
assert.equal(isUserActiveSubscribedMember({ plan: 'Premium', membershipStatus: 'Active', subscriptionExpiresAt: 'not-a-date' }, now), false);
assert.equal(isUserActiveSubscribedMember({ plan: 'Premium', membershipStatus: 'Active' }, now), true);
console.log('Subscribed member policy tests passed (6 assertions).');
