import {
  buildAutoBroadcastFingerprint,
  shouldCommitAutoBroadcastRun
} from '../services/autoJobBroadcastService';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const base = {
  dateKey: '2026-12-21',
  jobIds: ['job-b', 'job-a'],
  adIds: ['ad-1'],
  customMessage: 'Career update',
  deliveryFormat: 'combined' as const,
  channels: ['SMS', 'Email'] as const
};

const first = buildAutoBroadcastFingerprint({ ...base, channels: [...base.channels] });
const samePayloadDifferentOrder = buildAutoBroadcastFingerprint({
  ...base,
  jobIds: ['job-a', 'job-b'],
  channels: ['Email', 'SMS']
});
assert(first === samePayloadDifferentOrder, 'Fingerprint must be stable when job/channel ordering changes.');

const changedPayload = buildAutoBroadcastFingerprint({
  ...base,
  jobIds: ['job-a', 'job-c'],
  channels: [...base.channels]
});
assert(first !== changedPayload, 'A changed job set must produce a different fingerprint.');

assert(shouldCommitAutoBroadcastRun({ eligible: 3, queuedOrSent: 3, failed: 0 }), 'Fully accepted run should be committed.');
assert(!shouldCommitAutoBroadcastRun({ eligible: 0, queuedOrSent: 0, failed: 0 }), 'Empty audience must remain retryable.');
assert(!shouldCommitAutoBroadcastRun({ eligible: 2, queuedOrSent: 1, failed: 1 }), 'Partial failure must remain retryable.');
assert(!shouldCommitAutoBroadcastRun({ eligible: 2, queuedOrSent: 0, failed: 0 }), 'No accepted deliveries must remain retryable.');

console.log('[PASS] Auto job broadcast retry policy tests passed.');
