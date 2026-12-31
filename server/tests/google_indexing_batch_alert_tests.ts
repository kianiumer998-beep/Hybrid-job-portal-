import assert from 'node:assert/strict';
import { formatGoogleIndexingBatchAlert } from '../../src/utils/googleIndexingBatchAlert';

const alert = formatGoogleIndexingBatchAlert({
  publicActiveApproved: 120,
  checked: 50,
  schemaEligible: 42,
  queued: 38,
  notQueued: 12,
  reasonCounts: { missing_location: 7, missing_or_invalid_date_posted: 5 },
  hasMore: true
});

assert.match(alert, /Public approved active jobs: 120\nChecked in this batch: 50/);
assert.match(alert, /Added to queue: 38\nSkipped\/not queued: 12/);
assert.match(alert, /Skip details:\n• missing_location: 7\n• missing_or_invalid_date_posted: 5/);
assert.match(alert, /More jobs remain\. Press the next-batch button to continue\./);
assert.equal(alert.includes('\\n'), false, 'alert must not contain literal backslash-n sequences');

const finalBatch = formatGoogleIndexingBatchAlert({ hasMore: false });
assert.match(finalBatch, /All public approved active jobs have been checked\./);
assert.equal(finalBatch.includes('\\n'), false);

console.log('Google Indexing batch alert formatting tests passed.');
