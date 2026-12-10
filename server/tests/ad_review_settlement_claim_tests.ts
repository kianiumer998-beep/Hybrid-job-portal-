process.env.IS_TEST = 'true';

import assert from 'node:assert/strict';
import { AdRepository } from '../db/repositories/AdRepository';

class AtomicClaimMockCollection {
  docs: any[];
  constructor(docs: any[]) { this.docs = docs.map((doc) => ({ ...doc })); }

  private valueAt(doc: any, path: string): any {
    return path.split('.').reduce((value, key) => value == null ? undefined : value[key], doc);
  }

  private matches(doc: any, filter: any): boolean {
    return Object.entries(filter).every(([key, expected]: [string, any]) => {
      if (key === '$or') return Array.isArray(expected) && expected.some((branch) => this.matches(doc, branch));
      if (key === '$and') return Array.isArray(expected) && expected.every((branch) => this.matches(doc, branch));
      const actual = this.valueAt(doc, key);
      if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
        if ('$exists' in expected && Boolean(actual !== undefined) !== Boolean(expected.$exists)) return false;
        if ('$ne' in expected && actual === expected.$ne) return false;
        if ('$lte' in expected && !(actual !== undefined && actual <= expected.$lte)) return false;
        if ('$exists' in expected || '$ne' in expected || '$lte' in expected) return true;
      }
      return actual === expected;
    });
  }

  async findOneAndUpdate(filter: any, update: any) {
    // No await before the predicate/write: this models Mongo's single-document CAS.
    const index = this.docs.findIndex((doc) => this.matches(doc, filter));
    if (index < 0) return null;
    this.docs[index] = { ...this.docs[index], ...(update.$set || {}) };
    return { ...this.docs[index] };
  }
}

async function run() {
  try {
    const now = Date.now();
    const expired = new Date(now - 60_000).toISOString();

    const collection = new AtomicClaimMockCollection([{ id: 'campaign-new' }]);
    AdRepository.setMockCollectionForTests(collection);
    const first = await AdRepository.claimReviewSettlementAsync('campaign-new', { action: 'approve' });
    assert.ok(first, 'first action obtains the claim');
    const duplicate = await AdRepository.claimReviewSettlementAsync('campaign-new', { action: 'approve' });
    assert.equal(duplicate, null, 'a second request cannot take an active lease');

    const expiredOtherAction = new AtomicClaimMockCollection([{
      id: 'campaign-other-action',
      reviewSettlement: { state: 'PROCESSING', action: 'approve', leaseExpiresAt: expired }
    }]);
    AdRepository.setMockCollectionForTests(expiredOtherAction);
    assert.equal(
      await AdRepository.claimReviewSettlementAsync('campaign-other-action', { action: 'refund' }),
      null,
      'an expired lease cannot be stolen by a different action'
    );

    const expiredSameAction = new AtomicClaimMockCollection([{
      id: 'campaign-retry',
      reviewSettlement: { state: 'PROCESSING', action: 'approve', leaseExpiresAt: expired }
    }]);
    AdRepository.setMockCollectionForTests(expiredSameAction);
    assert.ok(
      await AdRepository.claimReviewSettlementAsync('campaign-retry', { action: 'approve' }),
      'the same action can recover an expired lease'
    );

    const legacySameAction = new AtomicClaimMockCollection([{
      id: 'campaign-legacy',
      reviewSettlement: { state: 'PROCESSING', action: 'refund' }
    }]);
    AdRepository.setMockCollectionForTests(legacySameAction);
    assert.ok(
      await AdRepository.claimReviewSettlementAsync('campaign-legacy', { action: 'refund' }),
      'legacy same-action PROCESSING records without a lease can recover'
    );

    const legacyDifferentAction = new AtomicClaimMockCollection([{
      id: 'campaign-legacy-other',
      reviewSettlement: { state: 'PROCESSING', action: 'approve' }
    }]);
    AdRepository.setMockCollectionForTests(legacyDifferentAction);
    assert.equal(
      await AdRepository.claimReviewSettlementAsync('campaign-legacy-other', { action: 'refund' }),
      null,
      'legacy PROCESSING records without a lease cannot be taken over by another action'
    );

    const concurrent = new AtomicClaimMockCollection([{ id: 'campaign-race' }]);
    AdRepository.setMockCollectionForTests(concurrent);
    const outcomes = await Promise.all([
      AdRepository.claimReviewSettlementAsync('campaign-race', { action: 'approve' }),
      AdRepository.claimReviewSettlementAsync('campaign-race', { action: 'refund' })
    ]);
    assert.equal(outcomes.filter(Boolean).length, 1, 'only one competing action can claim the campaign');

    console.log('PASS: campaign review settlement recovery claim tests');
  } finally {
    AdRepository.setMockCollectionForTests(null);
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
