import assert from 'node:assert/strict';
import { evaluateBulkJobDeleteOutcome } from '../../src/utils/bulkJobDelete';

function run() {
  assert.deepEqual(
    evaluateBulkJobDeleteOutcome({ success: true, deletedCount: 3 }, ['a', 'b', 'c']),
    { success: true, deletedCount: 3, requestedCount: 3 }
  );

  const partial = evaluateBulkJobDeleteOutcome(
    { success: true, deletedCount: 2 },
    ['a', 'b', 'c']
  );
  assert.equal(partial.success, false, 'Partial server success must not be treated as complete');
  assert.equal(partial.deletedCount, 2);
  assert.equal(partial.requestedCount, 3);
  assert.match(partial.message || '', /2 of 3/);

  assert.equal(
    evaluateBulkJobDeleteOutcome({ success: true }, ['a']).success,
    false,
    'Missing deletedCount must fail closed'
  );
  assert.equal(
    evaluateBulkJobDeleteOutcome({ success: false, message: 'Denied' }, ['a']).message,
    'Denied'
  );
  assert.equal(
    evaluateBulkJobDeleteOutcome({ success: true, deletedCount: 2 }, ['a', 'a', 'b']).success,
    true,
    'Duplicate requested IDs are counted once'
  );
  assert.equal(
    evaluateBulkJobDeleteOutcome({ success: true, deletedCount: 0 }, []).success,
    false,
    'An empty selection is never a successful deletion'
  );

  console.log('✓ bulk_job_delete_confirmation_tests passed');
}

run();
