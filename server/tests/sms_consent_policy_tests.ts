import assert from 'node:assert/strict';
import { hasEmailBroadcastConsent, hasSmsBroadcastConsent, hasWhatsAppBroadcastConsent, hasActiveSmsAlertPackageConsent } from '../services/smsConsentPolicy';

assert.equal(hasSmsBroadcastConsent({ smsAlertsEnabled: true }), true);
assert.equal(hasSmsBroadcastConsent({ smsAlertsEnabled: false }), false);
assert.equal(hasSmsBroadcastConsent({}), false);
assert.equal(hasSmsBroadcastConsent(null), false);
assert.equal(hasSmsBroadcastConsent({ smsAlertsEnabled: 'true' }), false);
assert.equal(hasSmsBroadcastConsent({ smsEnabled: true }), true);
assert.equal(hasSmsBroadcastConsent({ smsEnabled: false }), false);


// Email and WhatsApp promotional broadcasts also require explicit channel opt-in.
assert.equal(hasEmailBroadcastConsent({ emailAlertsEnabled: true }), true);
assert.equal(hasEmailBroadcastConsent({ emailAlertsEnabled: false }), false);
assert.equal(hasEmailBroadcastConsent({}), false);
assert.equal(hasEmailBroadcastConsent({ emailAlertsEnabled: 'true' }), false);
assert.equal(hasEmailBroadcastConsent({ emailEnabled: true }), true);
assert.equal(hasWhatsAppBroadcastConsent({ whatsappAlertsEnabled: true }), true);
assert.equal(hasWhatsAppBroadcastConsent({ whatsappAlertsEnabled: false }), false);
assert.equal(hasWhatsAppBroadcastConsent({}), false);
assert.equal(hasWhatsAppBroadcastConsent({ whatsappAlertsEnabled: 'true' }), false);
assert.equal(hasWhatsAppBroadcastConsent({ whatsappEnabled: true }), true);

const now = Date.parse('2026-12-14T12:00:00.000Z');
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Active', smsEnabled: true, phone: '+923001234567', expiryDate: '2026-12-20T00:00:00.000Z' }, now), true);
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Expiring Soon', smsEnabled: true, phone: '+923001234567', expiryDate: '2026-12-15T00:00:00.000Z' }, now), true);
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Expired', smsEnabled: true, phone: '+923001234567', expiryDate: '2026-12-01T00:00:00.000Z' }, now), false);
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Active', smsEnabled: false, phone: '+923001234567' }, now), false);
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Active', smsEnabled: true, phone: '' }, now), false);
assert.equal(hasActiveSmsAlertPackageConsent({ status: 'Active', smsEnabled: true, phone: '+923001234567', expiryDate: '2026-12-13T00:00:00.000Z' }, now), false);

console.log('Communication broadcast consent policy tests passed (23 assertions).');

