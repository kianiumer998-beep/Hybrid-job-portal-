import assert from 'node:assert/strict';
import { matchesBroadcastTargetAudience } from '../services/broadcastTargetPolicy';

const now = Date.parse('2026-12-14T12:00:00.000Z');
assert.equal(matchesBroadcastTargetAudience({ membershipStatus: 'Active', subscriptionExpiresAt: '2027-01-01T00:00:00.000Z' }, 'Subscribed Members', 'user', now), true);
assert.equal(matchesBroadcastTargetAudience({ membershipStatus: 'Expired', subscriptionExpiresAt: '2027-01-01T00:00:00.000Z' }, 'Subscribed Members', 'user', now), false);
assert.equal(matchesBroadcastTargetAudience({ status: 'Active', expiryDate: '2027-01-01T00:00:00.000Z' }, 'Subscribed Members', 'subscriber', now), true);
assert.equal(matchesBroadcastTargetAudience({ status: 'Active', expiryDate: '2026-12-01T00:00:00.000Z' }, 'Subscribed Members', 'subscriber', now), false);
assert.equal(matchesBroadcastTargetAudience({ status: 'Expired' }, 'Unpaid / Expired Users', 'subscriber', now), true);
assert.equal(matchesBroadcastTargetAudience({ role: 'Job Seeker' }, '@professional:Job Seekers Only|Employers / Posters', 'user', now), true, 'professional audience segments use OR/union semantics');
assert.equal(matchesBroadcastTargetAudience({ role: 'Employer' }, '@professional:Job Seekers Only|Employers / Posters', 'user', now), true, 'any selected professional segment may match');
assert.equal(matchesBroadcastTargetAudience({ role: 'Job Seeker' }, '@professional:none', 'user', now), false, 'manual-only campaigns exclude portal users');
assert.equal(matchesBroadcastTargetAudience({ role: 'Employer' }, '@professional:', 'user', now), false, 'empty professional audience fails closed');
assert.equal(matchesBroadcastTargetAudience({ role: 'jobseeker', skills: ['BPS-17'] }, '@professional:Employers / Posters|Government Job Seekers', 'user', now), true, 'government job seekers match one selected segment');
assert.equal(matchesBroadcastTargetAudience({ role: 'jobseeker' }, '@professional:unknown-segment', 'user', now), false, 'unknown segments fail closed');
console.log('Broadcast target audience tests passed (11 assertions).');
