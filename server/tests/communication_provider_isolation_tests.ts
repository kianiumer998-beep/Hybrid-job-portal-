import assert from 'node:assert/strict';
import { CommunicationProviderRepository } from '../db/repositories/CommunicationProviderRepository';

async function run() {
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
  console.log('Communication provider isolation tests passed (6 assertions).');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
