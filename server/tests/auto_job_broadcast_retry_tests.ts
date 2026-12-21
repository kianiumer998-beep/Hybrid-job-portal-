import {
  buildAutoBroadcastFingerprint,
  shouldCommitAutoBroadcastRun,
  getAutoBroadcastRecipientPhone
} from '../services/autoJobBroadcastService';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const base = {
  dateKey: '2026-12-21',
  runKey: '2026-12-21T09:00@Asia/Karachi',
  jobIds: ['job-b', 'job-a'],
  adIds: ['ad-1'],
  customMessage: 'Career update',
  deliveryFormat: 'combined' as const,
  channels: ['SMS', 'Email'] as const,
  packets: [{ kind: 'combined', subject: 'New Jobs', rawBody: 'Job A details' }]
};

const first = buildAutoBroadcastFingerprint({ ...base, channels: [...base.channels] });
const samePayloadDifferentOrder = buildAutoBroadcastFingerprint({
  ...base,
  jobIds: ['job-a', 'job-b'],
  channels: ['Email', 'SMS']
});
assert(first === samePayloadDifferentOrder, 'Fingerprint must be stable when job/channel ordering changes.');
const secondScheduledSlot = buildAutoBroadcastFingerprint({
  ...base,
  runKey: '2026-12-21T18:00@Asia/Karachi'
});
assert(first !== secondScheduledSlot, 'Different scheduled slots must have distinct delivery identities.');

const changedPayload = buildAutoBroadcastFingerprint({
  ...base,
  jobIds: ['job-a', 'job-c'],
  channels: [...base.channels]
});
assert(first !== changedPayload, 'A changed job set must produce a different fingerprint.');
const changedContent = buildAutoBroadcastFingerprint({
  ...base,
  packets: [{ kind: 'combined', subject: 'Updated Jobs', rawBody: 'Updated Job A details' }]
});
assert(first !== changedContent, 'Changed message content must produce a different fingerprint even when record IDs are unchanged.');

assert(shouldCommitAutoBroadcastRun({ eligible: 3, queuedOrSent: 3, failed: 0 }), 'Fully accepted run should be committed.');
assert(!shouldCommitAutoBroadcastRun({ eligible: 0, queuedOrSent: 0, failed: 0 }), 'Empty audience must remain retryable.');
assert(!shouldCommitAutoBroadcastRun({ eligible: 2, queuedOrSent: 1, failed: 1 }), 'Partial failure must remain retryable.');
assert(!shouldCommitAutoBroadcastRun({ eligible: 2, queuedOrSent: 0, failed: 0 }), 'No accepted deliveries must remain retryable.');

assert(getAutoBroadcastRecipientPhone({ whatsappNumber: '+923001112233', phone: '03001112233' }, 'whatsapp') === '+923001112233', 'WhatsApp must prefer the dedicated WhatsApp number.');
assert(getAutoBroadcastRecipientPhone({ phoneNumber: '03001112233' }, 'whatsapp') === '03001112233', 'WhatsApp must fall back to the account phone number.');
assert(getAutoBroadcastRecipientPhone({ phone: '03001112233' }, 'sms') === '03001112233', 'SMS must continue using the account phone number.');

console.log('[PASS] Auto job broadcast retry and recipient-routing tests passed.');
