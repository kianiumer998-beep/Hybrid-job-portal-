import assert from 'node:assert/strict';
import { normalizeSmsE164 } from '../services/smsOperationsPolicy';

assert.equal(normalizeSmsE164('03001234567'), '+923001234567');
assert.equal(normalizeSmsE164('3001234567'), '+923001234567');
assert.equal(normalizeSmsE164('00923001234567'), '+923001234567');
assert.equal(normalizeSmsE164('+14155552671'), '+14155552671');
assert.equal(normalizeSmsE164('invalid'), '');
assert.equal(normalizeSmsE164('123'), '');
console.log('SMS operations policy tests passed (6 assertions).');
