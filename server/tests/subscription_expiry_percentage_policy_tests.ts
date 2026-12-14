import assert from 'node:assert/strict';
import { getRemainingSubscriptionPercent, getReachedPercentThresholds, normalizePercentThresholds } from '../services/subscriptionExpiryReminderPolicy';

const start = Date.parse('2026-12-01T00:00:00.000Z');
const end = Date.parse('2026-12-31T00:00:00.000Z');
const user = { activationDate: new Date(start).toISOString(), subscriptionExpiresAt: new Date(end).toISOString() };
assert.equal(getRemainingSubscriptionPercent(user, start), 100);
assert.equal(getRemainingSubscriptionPercent(user, start + 1 * 86400000), 96.67);
assert.deepEqual(getReachedPercentThresholds(user, [20, 30], start + 22 * 86400000), [30]);
assert.deepEqual(getReachedPercentThresholds(user, [20, 30], start + 25 * 86400000), [30, 20]);
assert.deepEqual(getReachedPercentThresholds(user, [20, 30], end), []);
assert.deepEqual(getReachedPercentThresholds({ subscriptionExpiresAt: new Date(end).toISOString() }, [20, 30], start), []);
assert.deepEqual(normalizePercentThresholds([20, 30, 20, 5, 90]), [90, 30, 20]);
assert.deepEqual(normalizePercentThresholds([80, 70, 50, 20]), [80, 70, 50, 20]); // Master usage milestones mapped to remaining-term thresholds.
console.log('Subscription expiry percentage policy tests passed (7 assertions).');
