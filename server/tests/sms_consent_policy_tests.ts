import assert from 'node:assert/strict';
import { hasSmsBroadcastConsent } from '../services/smsConsentPolicy';

assert.equal(hasSmsBroadcastConsent({ smsAlertsEnabled: true }), true);
assert.equal(hasSmsBroadcastConsent({ smsAlertsEnabled: false }), false);
assert.equal(hasSmsBroadcastConsent({ smsEnabled: true }), true, 'legacy paid subscriber SMS opt-in must be recognized');
assert.equal(hasSmsBroadcastConsent({ smsEnabled: false }), false);
assert.equal(hasSmsBroadcastConsent({}), false);
assert.equal(hasSmsBroadcastConsent(null), false);
assert.equal(hasSmsBroadcastConsent({ smsAlertsEnabled: 'true' }), false);

console.log('SMS broadcast consent policy tests passed (7 assertions).');
