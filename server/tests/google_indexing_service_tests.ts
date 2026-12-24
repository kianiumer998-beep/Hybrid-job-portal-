import assert from 'node:assert/strict';
import {
  buildGoogleIndexingJobUrl,
  isEligibleGoogleIndexingJob,
  getGoogleIndexingRetryDelayMs
} from '../services/googleIndexingService';

assert.equal(buildGoogleIndexingJobUrl({ id: 'job-1', slug: 'assistant-director-islamabad' }), 'https://jobmarkaz.pk/jobs/assistant-director-islamabad');
assert.equal(buildGoogleIndexingJobUrl({ id: 'legacy-job-2' }), 'https://jobmarkaz.pk/jobs/legacy-job-2');
assert.equal(buildGoogleIndexingJobUrl({}), '');
assert.equal(isEligibleGoogleIndexingJob({ id: '1', status: 'Approved' }), true);
assert.equal(isEligibleGoogleIndexingJob({ id: '2', status: 'Pending' }), false);
assert.equal(isEligibleGoogleIndexingJob({ id: '3', status: 'Approved', isDuplicate: true }), false);
assert.equal(isEligibleGoogleIndexingJob({ id: '4', status: 'Approved', isSuspended: true }), false);
assert.equal(isEligibleGoogleIndexingJob({ id: '5', status: 'Approved', isExpired: true }), false);
assert.equal(isEligibleGoogleIndexingJob({ id: '6', status: 'Approved', deadlineDate: '2000-01-01' }), false, 'expired deadlines are not sent to the Indexing API');
assert.equal(isEligibleGoogleIndexingJob({ id: '7', status: 'Approved', deadlineDate: '31-12-2099' }), true, 'day-month-year deadlines are parsed safely');
assert.equal(isEligibleGoogleIndexingJob({ id: '8', status: 'Approved', deadlineDate: '2000-01-01', restoredAt: '2026-01-01T00:00:00.000Z', isExpired: false }), true, 'explicitly restored jobs retain the portal restore protection');
assert.equal(isEligibleGoogleIndexingJob({ id: '9', status: 'Approved', isEarlyAccess: true }), false, 'early-access-only jobs are never submitted to public indexing');
assert.equal(getGoogleIndexingRetryDelayMs(1), 60_000);
assert.equal(getGoogleIndexingRetryDelayMs(2), 120_000);
assert.equal(getGoogleIndexingRetryDelayMs(20), 24 * 60 * 60 * 1000);
console.log('Google Indexing API policy tests passed.');
