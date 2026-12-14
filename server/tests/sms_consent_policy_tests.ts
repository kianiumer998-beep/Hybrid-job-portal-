import assert from 'node:assert/strict';
import { hasSmsBroadcastConsent, hasActiveSmsAlertPackageConsent } from '../services/smsConsentPolicy';

assert.equal(hasSmsBroadcastConsent({ smsAlertsEnabled: true }), true);
assert.equal(hasSmsBroadcastConsent({ smsAlertsEnabled: false }), false);
assert.equal(hasSmsBroadcastConsent({}), false);
assert.equal(hasSmsBroadcastConsent(null), false);
assert.equal(hasSmsBroadcastConsent({ smsAlertsEnabled: 'true' }), false);
assert.equal(hasSmsBroadcastConsent({ smsEnabled: true }), true);
assert.equal(hasSmsBroadcastConsent({ smsEnabled: false }), false);

const now = Date.parse('2026-12-14T12:00:00.000Z');
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Active', smsEnabled: true, phone: '+923001234567', expiryDate: '2026-12-20T00:00:00.000Z' }, now), true);
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Expiring Soon', smsEnabled: true, phone: '+923001234567', expiryDate: '2026-12-15T00:00:00.000Z' }, now), true);
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Expired', smsEnabled: true, phone: '+923001234567', expiryDate: '2026-12-01T00:00:00.000Z' }, now), false);
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Active', smsEnabled: false, phone: '+923001234567' }, now), false);
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Active', smsEnabled: true, phone: '' }, now), false);
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Active', smsEnabled: true, phone: '+923001234567', expiryDate: '2026-12-13T00:00:00.000Z' }, now), false);

console.log('SMS broadcast consent policy tests passed (13 assertions).');

const now = Date.parse('2026-12-14T12:00:00.000Z');
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Active', smsEnabled: true, phone: '+923001234567', expiryDate: '2027-01-01T00:00:00.000Z' }, now), true);
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Expired', smsEnabled: true, phone: '+923001234567', expiryDate: '2026-12-01T00:00:00.000Z' }, now), false);
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Active', smsEnabled: false, phone: '+923001234567', expiryDate: '2027-01-01T00:00:00.000Z' }, now), false);
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Active', smsEnabled: true, phone: '+923001234567', expiryDate: '2026-12-01T00:00:00.000Z' }, now), false);
