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
assert.equal(getGoogleIndexingRetryDelayMs(1), 60_000);
assert.equal(getGoogleIndexingRetryDelayMs(2), 120_000);
assert.equal(getGoogleIndexingRetryDelayMs(20), 24 * 60 * 60 * 1000);
console.log('Google Indexing API policy tests passed.');
