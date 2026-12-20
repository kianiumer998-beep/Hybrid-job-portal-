import assert from 'node:assert/strict';
import { BroadcastRepository } from '../db/repositories/BroadcastRepository';
import { CommunicationProviderRepository } from '../db/repositories/CommunicationProviderRepository';
import { BroadcastRecipientRepository } from '../db/repositories/BroadcastRecipientRepository';
import { encryptSensitiveSmsPayload } from '../services/phoneOtpSecurity';
import { normalizeCommunicationProviderSelection, isAndroidSmsDeviceOnline } from '../services/communicationDeliveryService';

async function run() {
  assert.equal(normalizeCommunicationProviderSelection('sms', 'android-sim'), 'disabled', 'Android SIM must route through the paired-device queue adapter');
  assert.equal(normalizeCommunicationProviderSelection('sms', 'twilio'), 'twilio', 'Twilio SMS selection must remain independent');
  assert.equal(normalizeCommunicationProviderSelection('whatsapp', 'android-assisted'), 'android-assisted', 'WhatsApp manual mode must remain independent');
  const readinessNow = Date.parse('2026-12-20T10:00:00.000Z');
  assert.equal(isAndroidSmsDeviceOnline({ active: true, lastSeenAt: '2026-12-20T09:59:30.000Z' }, readinessNow), true, 'SMS readiness requires a recent authenticated device heartbeat');
  assert.equal(isAndroidSmsDeviceOnline({ active: true, lastSeenAt: '2026-12-20T09:58:00.000Z' }, readinessNow), false, 'A paired but stale Android device must be reported offline');
  assert.equal(isAndroidSmsDeviceOnline({ active: true, pairedAt: '2026-12-20T09:59:50.000Z' }, readinessNow), false, 'Pairing alone must not report the SMS worker online');
  assert.equal(isAndroidSmsDeviceOnline({ active: false, lastSeenAt: '2026-12-20T09:59:30.000Z' }, readinessNow), false, 'Revoked devices must not report online');
  let insertedCampaign: any = null;
  const fakeCampaignCollection: any = {
    createIndex: async () => 'ok',
    insertOne: async (document: any) => { insertedCampaign = document; return { acknowledged: true }; }
  };
  await BroadcastRepository.createCampaign({
    title: 'Manual WhatsApp provider persistence test',
    channel: 'WhatsApp',
    targetAudience: 'All Users',
    subject: 'Provider persistence test',
    messageBody: 'Test only',
    providers: { Email: 'system', WhatsApp: 'android-assisted', SMS: 'system' }
  }, fakeCampaignCollection);
  assert.equal(insertedCampaign?.providers?.WhatsApp, 'android-assisted', 'Manual WhatsApp selection must persist on the saved campaign');
  assert.equal(insertedCampaign?.providers?.SMS, 'system', 'Other channel provider settings must remain independent');

  const legacyWhatsAppOnly = await CommunicationProviderRepository.getConfig({
    findOne: async () => ({
      key: 'communication_provider_config',
      whatsappProvider: 'twilio',
      twilioAccountSid: 'AC_TEST_ACCOUNT',
      twilioPhoneNumber: '+15550001111'
    })
  } as any);
  assert.equal(legacyWhatsAppOnly.whatsappProvider, 'twilio');
  assert.equal(legacyWhatsAppOnly.smsProvider, 'disabled', 'WhatsApp Twilio must never activate SMS implicitly');
  assert.equal(legacyWhatsAppOnly.smsFromNumber, '', 'WhatsApp sender must never become the SMS sender');

  const explicitSms = await CommunicationProviderRepository.getConfig({
    findOne: async () => ({
      key: 'communication_provider_config',
      whatsappProvider: 'qr-gateway',
      smsProvider: 'twilio',
      smsFromNumber: '+15550002222',
      twilioAccountSid: 'AC_TEST_ACCOUNT',
      twilioPhoneNumber: '+15550001111'
    })
  } as any);
  assert.equal(explicitSms.whatsappProvider, 'qr-gateway');
  assert.equal(explicitSms.smsProvider, 'twilio');
  assert.equal(explicitSms.smsFromNumber, '+15550002222');

  const priorSecret = process.env.JWT_SECRET;
  const testSecret = 'manual-contact-test-secret-with-at-least-32-characters';
  process.env.JWT_SECRET = testSecret;
  try {
    const encrypted = encryptSensitiveSmsPayload(JSON.stringify({
      phone: '+923001234567',
      email: 'manual@example.test',
      consentConfirmed: true
    }), testSecret);
    const resolved = await BroadcastRecipientRepository.resolveRecipientPerson({
      subscriberId: 'manual-contact-1',
      recipientName: 'Manual Contact',
      customContactEncrypted: encrypted
    } as any);
    assert.equal(resolved?.smsAlertsEnabled, true, 'Explicitly consented manual contacts must retain SMS consent');
    assert.equal(resolved?.emailAlertsEnabled, true, 'Explicitly consented manual contacts must retain Email consent');
    assert.equal(resolved?.whatsappAlertsEnabled, true, 'Explicitly consented manual contacts must retain WhatsApp consent');
    assert.equal(resolved?.phone, '+923001234567');
    assert.equal(resolved?.email, 'manual@example.test');
  } finally {
    if (priorSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = priorSecret;
  }
  console.log('Communication provider isolation and manual-contact consent tests passed (15 assertions).');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
