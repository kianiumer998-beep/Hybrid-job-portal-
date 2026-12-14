import { strict as assert } from 'node:assert';
import { matchesBroadcastAudienceFilters, parseBroadcastAudienceFilters } from '../services/broadcastAudiencePolicy';

const filters = parseBroadcastAudienceFilters(JSON.stringify({
  city: 'Lahore, Islamabad', province: ['Punjab'], country: 'Pakistan',
  profession: 'Software Engineer', skills: ['React', 'TypeScript'],
  education: 'Bachelor', experience: '3-5 years', jobCategory: 'IT'
}));
assert.equal(matchesBroadcastAudienceFilters({
  city: 'Lahore', province: 'Punjab', country: 'Pakistan',
  profession: 'Software Engineer', skills: ['React', 'Node.js'],
  education: 'Bachelor of Science', experience: '3-5 years', jobCategory: 'IT'
}, filters), true);
assert.equal(matchesBroadcastAudienceFilters({ city: 'Karachi', province: 'Sindh', country: 'Pakistan' }, filters), false);
assert.deepEqual(parseBroadcastAudienceFilters('legacy free text'), {});

const paidFilters = parseBroadcastAudienceFilters(JSON.stringify({
  membershipStatus: 'Expired', membershipTier: 'Premium',
  smsSubscriptionStatus: 'Active', paidService: ['ad-posting', 'inline-feed'],
  paidServiceStatus: 'Expired'
}));
assert.equal(matchesBroadcastAudienceFilters({
  membershipStatus: 'Expired', membershipTier: 'Premium',
  smsEnabled: true, subscriptionFeatureIds: ['ad-posting', 'inline-feed'],
  entitlementStatus: 'Expired'
}, paidFilters), true);
assert.equal(matchesBroadcastAudienceFilters({
  membershipStatus: 'Active', membershipTier: 'Premium',
  smsEnabled: true, subscriptionFeatureIds: ['ad-posting'],
  entitlementStatus: 'Active'
}, paidFilters), false);
assert.equal(matchesBroadcastAudienceFilters({
  subscriptionEntitlements: { 'inline-feed': { status: 'Expired', active: false } }
}, parseBroadcastAudienceFilters({ paidService: 'inline-feed', paidServiceStatus: 'Expired' })), true);
assert.equal(matchesBroadcastAudienceFilters({ smsAlertsEnabled: true }, parseBroadcastAudienceFilters({ smsSubscriptionStatus: 'Active' })), true);
assert.equal(matchesBroadcastAudienceFilters({ smsAlertsEnabled: false }, parseBroadcastAudienceFilters({ smsSubscriptionStatus: 'Expired' })), false);
const startedAt = new Date(Date.now() - 80 * 86400000).toISOString();
const expiresAt = new Date(Date.now() + 20 * 86400000).toISOString();
assert.equal(matchesBroadcastAudienceFilters({ subscribedAt: startedAt, expiryDate: expiresAt }, parseBroadcastAudienceFilters({ expiryRemainingPercent: '30' })), true);
assert.equal(matchesBroadcastAudienceFilters({ subscribedAt: startedAt, expiryDate: expiresAt }, parseBroadcastAudienceFilters({ expiryRemainingPercent: '10' })), false);
const twentyFivePercentExpiry = new Date(Date.now() + 25 * 86400000).toISOString();
assert.equal(matchesBroadcastAudienceFilters({ subscribedAt: startedAt, expiryDate: twentyFivePercentExpiry }, parseBroadcastAudienceFilters({ expiryRemainingPercent: '20,30' })), true);

const manyIds = Array.from({ length: 80 }, (_, index) => 'user-' + index);
const manualSelection = parseBroadcastAudienceFilters({ selectedUserIds: manyIds });
assert.equal(manualSelection.selectedUserIds?.length, 80, 'manual bulk selection must not be truncated to the 30-value demographic filter limit');

console.log('Broadcast audience policy tests passed (9 assertions).');
