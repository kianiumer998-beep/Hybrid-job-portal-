import assert from 'node:assert/strict';
import { normalizeSmsE164, isSmsCountryAllowed, normalizeSmsCallingCode } from '../services/smsOperationsPolicy';

assert.equal(normalizeSmsE164('03001234567'), '+923001234567');
assert.equal(normalizeSmsE164('3001234567'), '+923001234567');
assert.equal(normalizeSmsE164('00923001234567'), '+923001234567');
assert.equal(normalizeSmsE164('+14155552671'), '+14155552671');
assert.equal(normalizeSmsE164('invalid'), '');
assert.equal(normalizeSmsE164('123'), '');
assert.equal(normalizeSmsCallingCode('92'), '+92');
assert.equal(normalizeSmsCallingCode('+1'), '+1');
assert.equal(normalizeSmsCallingCode('0092'), '+92');
assert.equal(normalizeSmsCallingCode('999'), '');
assert.equal(isSmsCountryAllowed('+923001234567', ['+92']), true);
assert.equal(isSmsCountryAllowed('00923001234567', ['+92']), true);
assert.equal(isSmsCountryAllowed('+14155552671', ['+92']), false);
assert.equal(isSmsCountryAllowed('+14155552671', ['+1', '+92']), true);
assert.equal(isSmsCountryAllowed('invalid', ['+92']), false);
console.log('SMS operations policy tests passed (15 assertions).');
