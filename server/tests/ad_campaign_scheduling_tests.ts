import assert from 'node:assert/strict';
import { resolveCampaignSchedule } from '../services/adCampaignScheduling';

const now = new Date('2026-11-30T10:00:00.000Z');
const baseCampaign = {
  id: 'new-campaign',
  placement: 'top-header',
  status: 'pending_approval',
  durationUnit: 'hours',
  durationValue: 24,
  scheduledStartAt: now.toISOString()
};

function run() {
  const fullSlot = resolveCampaignSchedule({
    ads: [{
      id: 'existing',
      placement: 'top-header',
      status: 'active',
      approvalStatus: 'Approved',
      paymentStatus: 'Paid',
      scheduledStartAt: now.toISOString(),
      scheduledEndAt: '2026-12-01T10:00:00.000Z'
    }],
    campaign: baseCampaign,
    maxConcurrentSlots: 1,
    now
  });
  assert.equal(fullSlot.startAt, '2026-12-01T10:00:00.000Z');
  assert.equal(fullSlot.endAt, '2026-12-02T10:00:00.000Z');
  assert.equal(fullSlot.wasRescheduled, true);

  const spareCapacity = resolveCampaignSchedule({
    ads: [{
      id: 'existing',
      placement: 'top-header',
      status: 'active',
      scheduledStartAt: now.toISOString(),
      scheduledEndAt: '2026-12-01T10:00:00.000Z'
    }],
    campaign: baseCampaign,
    maxConcurrentSlots: 2,
    now
  });
  assert.equal(spareCapacity.startAt, now.toISOString());

  const twoOccupiedSlots = resolveCampaignSchedule({
    ads: [1, 2].map((n) => ({
      id: `existing-${n}`,
      placement: 'top-header',
      status: 'active',
      scheduledStartAt: now.toISOString(),
      scheduledEndAt: n === 1 ? '2026-11-30T14:00:00.000Z' : '2026-11-30T16:00:00.000Z'
    })),
    campaign: baseCampaign,
    maxConcurrentSlots: 2,
    now
  });
  assert.equal(twoOccupiedSlots.startAt, '2026-11-30T14:00:00.000Z');

  const ignoredRecords = resolveCampaignSchedule({
    ads: [
      { id: 'rejected', placement: 'top-header', status: 'rejected', scheduledStartAt: now.toISOString(), scheduledEndAt: '2026-12-02T10:00:00.000Z' },
      { id: 'refunded', placement: 'top-header', status: 'active', paymentStatus: 'Refunded', scheduledStartAt: now.toISOString(), scheduledEndAt: '2026-12-02T10:00:00.000Z' },
      { id: 'other-placement', placement: 'sidebar', status: 'active', scheduledStartAt: now.toISOString(), scheduledEndAt: '2026-12-02T10:00:00.000Z' },
      { id: 'pending-review', placement: 'top-header', status: 'pending', scheduledStartAt: now.toISOString(), scheduledEndAt: '2026-12-02T10:00:00.000Z' },
      { id: 'pending-approval', placement: 'top-header', status: 'pending_approval', scheduledStartAt: now.toISOString(), scheduledEndAt: '2026-12-02T10:00:00.000Z' }
    ],
    campaign: baseCampaign,
    maxConcurrentSlots: 1,
    now
  });
  assert.equal(ignoredRecords.startAt, now.toISOString());

  assert.throws(() => resolveCampaignSchedule({
    ads: [{ id: 'legacy-live', placement: 'top-header', status: 'active' }],
    campaign: baseCampaign,
    maxConcurrentSlots: 1,
    now
  }), /active campaign without a scheduled end date/, 'an ongoing legacy active ad without an end date must not be overbooked');

  const legacyWithSpareSlot = resolveCampaignSchedule({
    ads: [{ id: 'legacy-live', placement: 'top-header', status: 'active' }],
    campaign: baseCampaign,
    maxConcurrentSlots: 2,
    now
  });
  assert.equal(legacyWithSpareSlot.startAt, now.toISOString(), 'legacy live ads consume one slot, not every slot');

  const excludesSelf = resolveCampaignSchedule({
    ads: [{
      id: 'new-campaign',
      placement: 'top-header',
      status: 'pending_approval',
      scheduledStartAt: now.toISOString(),
      scheduledEndAt: '2026-12-01T10:00:00.000Z'
    }],
    campaign: baseCampaign,
    maxConcurrentSlots: 1,
    now
  });
  assert.equal(excludesSelf.startAt, now.toISOString());
  console.log('Ad campaign scheduling tests passed.');
}

run();
