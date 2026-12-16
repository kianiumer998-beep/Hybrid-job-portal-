import assert from 'node:assert/strict';
import { getBroadcastContactFingerprint } from '../db/repositories/BroadcastRecipientRepository';

process.env.JWT_SECRET = 'professional-broadcast-dedupe-test-secret-32-characters-minimum';

const emailA = getBroadcastContactFingerprint(' User@Example.com ', 'Email');
const emailB = getBroadcastContactFingerprint('user@example.com', 'Email');
const phoneA = getBroadcastContactFingerprint('+92 (300) 123-4567', 'SMS');
const phoneB = getBroadcastContactFingerprint('923001234567', 'SMS');
const whatsapp = getBroadcastContactFingerprint('923001234567', 'WhatsApp');

assert.equal(emailA, emailB, 'email fingerprints normalize case and whitespace');
assert.equal(phoneA, phoneB, 'phone fingerprints normalize punctuation');
assert.notEqual(phoneA, whatsapp, 'channel-specific fingerprints remain isolated');
assert.notEqual(emailA, phoneA, 'email and phone fingerprints remain isolated');

console.log('Broadcast contact deduplication tests passed (4 assertions).');
