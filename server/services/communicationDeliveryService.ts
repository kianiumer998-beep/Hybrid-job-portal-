import crypto from 'crypto';
import { CommunicationProviderRepository } from '../db/repositories/CommunicationProviderRepository';
import { getMongoDb } from '../db/mongodb';
import { encryptSensitiveSmsPayload } from './phoneOtpSecurity';
import { getWhatsAppQrGatewayStatus, sendWhatsAppViaQr } from './whatsappQrGateway';
import { getSmsOperationsPolicy, getSmsCountryAllowlist, isSmsCountryAllowed, isSmsNumberOptedOut, normalizeSmsE164, reserveSmsRateSlot, releaseSmsRateSlot, SmsRateReservation } from './smsOperationsPolicy';
import { JOB_MARKAZ_NAME } from './brandIdentity';

type DeliveryChannel = 'email' | 'whatsapp' | 'sms';

/** Map the UI's explicit Android SIM choice to the internal queue adapter. */
export function normalizeCommunicationProviderSelection(channel: DeliveryChannel, provider: string): string {
  return channel === 'sms' && provider === 'android-sim' ? 'disabled' : provider;
}

export interface DirectDeliveryResult {
  ok: boolean;
  provider: string;
  messageId?: string;
  queued?: boolean;
  error?: string;
}

export interface ChannelReadinessItem {
  ready: boolean;
  provider: string;
  reason?: string;
}

export interface CommunicationChannelReadiness {
  email: ChannelReadinessItem;
  whatsapp: ChannelReadinessItem;
  sms: ChannelReadinessItem;
}

/** A paired handset is not necessarily online; require a recent authenticated poll heartbeat. */
export function isAndroidSmsDeviceOnline(device: any, now = Date.now()): boolean {
  if (device?.active !== true) return false;
  const lastSeen = Date.parse(String(device.lastSeenAt || ''));
  const age = now - lastSeen;
  return Number.isFinite(lastSeen) && age >= 0 && age <= 45_000;
}

function normalizePhoneNumber(value: unknown): string {
  let phone = String(value || '').trim().replace(/[^0-9+]/g, '');
  if (phone.startsWith('00')) phone = '+' + phone.slice(2);
  if (/^03[0-9]{9}$/.test(phone)) phone = '+92' + phone.slice(1);
  else if (/^3[0-9]{9}$/.test(phone)) phone = '+92' + phone;
  else if (/^92[0-9]{10}$/.test(phone)) phone = '+' + phone;
  return phone;
}

function basicAuth(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64');
}

async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return `${fallback} (HTTP ${response.status})`;
    try {
      const json = JSON.parse(text);
      const msg =
        json?.message ||
        json?.error?.message ||
        json?.errors?.[0]?.message ||
        json?.detail ||
        text;
      return `${String(msg).slice(0, 220)} (HTTP ${response.status})`;
    } catch {
      return `${text.slice(0, 220)} (HTTP ${response.status})`;
    }
  } catch {
    return `${fallback} (HTTP ${response.status})`;
  }
}

export async function getCommunicationChannelReadiness(providerOverrides?: Partial<Record<DeliveryChannel, string>>): Promise<CommunicationChannelReadiness> {
  const config = await CommunicationProviderRepository.getConfig();
  // Readiness must reflect the provider selected for this job, not only the global default.
  // The system option intentionally keeps the configured global provider.
  if (providerOverrides?.email && providerOverrides.email !== 'system') config.emailProvider = providerOverrides.email as any;
  if (providerOverrides?.whatsapp && providerOverrides.whatsapp !== 'system') config.whatsappProvider = providerOverrides.whatsapp as any;
  if (providerOverrides?.sms && providerOverrides.sms !== 'system') config.smsProvider = providerOverrides.sms as any;

  // Email readiness
  const emailProvider = config.emailProvider || 'smtp';
  let emailReady = false;
  let emailReason: string | undefined;
  if (emailProvider === 'resend') {
    const key = await CommunicationProviderRepository.getDecryptedSecret('resendApiKey');
    if (!key) emailReason = 'Resend API key missing';
    else if (!config.smtpSenderEmail) emailReason = 'Sender email missing';
    else emailReady = true;
  } else if (emailProvider === 'sendgrid') {
    const key = await CommunicationProviderRepository.getDecryptedSecret('sendgridApiKey');
    if (!key) emailReason = 'SendGrid API key missing';
    else if (!config.smtpSenderEmail) emailReason = 'Sender email missing';
    else emailReady = true;
  } else {
    emailReason = 'SMTP adapter selected; configure Resend or SendGrid for API broadcast';
  }

  // WhatsApp readiness
  const whatsappProvider = config.whatsappProvider || 'meta-cloud';
  let whatsappReady = false;
  let whatsappReason: string | undefined;
  if (whatsappProvider === 'qr-gateway') {
    const qrStatus = getWhatsAppQrGatewayStatus();
    whatsappReady = qrStatus.status === 'connected';
    if (!whatsappReady) whatsappReason = qrStatus.lastError || 'Scan the QR code from WhatsApp Gateway Settings.';
  } else if (whatsappProvider === 'android-assisted') {
    whatsappReady = true;
    whatsappReason = 'Manual mode: dispatch creates WhatsApp links; an admin must open each link on an Android phone and tap Send.';
  } else if (whatsappProvider === 'meta-cloud') {
    const token = await CommunicationProviderRepository.getDecryptedSecret('whatsappCloudApiToken');
    if (!token) whatsappReason = 'Meta WhatsApp Cloud API access token is missing';
    else if (!String(config.whatsappPhoneNumberId || '').trim()) whatsappReason = 'Meta WhatsApp Phone Number ID is missing';
    else whatsappReady = true;
  } else if (whatsappProvider === 'twilio') {
    const token = await CommunicationProviderRepository.getDecryptedSecret('twilioAuthToken');
    if (!config.twilioAccountSid) whatsappReason = 'Twilio Account SID missing';
    else if (!token) whatsappReason = 'Twilio Auth Token missing';
    else if (!config.twilioPhoneNumber) whatsappReason = 'Twilio WhatsApp sender missing';
    else whatsappReady = true;
  }

  // SMS readiness
  const smsProvider = config.smsProvider || 'disabled';
  let smsReady = false;
  let smsReason: string | undefined;
  if (smsProvider === 'twilio') {
    const token = await CommunicationProviderRepository.getDecryptedSecret('twilioAuthToken');
    const from = String(config.smsFromNumber || '').trim();
    if (!config.twilioAccountSid) smsReason = 'Twilio Account SID missing';
    else if (!token) smsReason = 'Twilio Auth Token missing';
    else if (!from) smsReason = 'SMS Sender Number missing';
    else smsReady = true;
  } else {
    try {
      const policy = await getSmsOperationsPolicy();
      if (policy.enabled !== true) {
        smsReason = 'SMS operations are paused in SMS Gateway policy.';
      } else {
        const db = await getMongoDb();
        const device = await db.collection('android_sms_devices').findOne({ active: true }, { projection: { active: 1, lastSeenAt: 1 } });
        if (isAndroidSmsDeviceOnline(device)) { smsReady = true; smsReason = undefined; }
        else if (device) smsReason = 'Android SIM device is paired but offline. Turn on the Android SMS Gateway and confirm its last sync.';
        else smsReason = 'No Android SIM device is paired. Pair a phone in the Android SIM Gateway.';
      }
    } catch { smsReason = 'Android SIM gateway or SMS operations policy is not available.'; }
  }

  return {
    email: { ready: emailReady, provider: emailProvider, reason: emailReason },
    whatsapp: { ready: whatsappReady, provider: whatsappProvider, reason: whatsappReason },
    sms: { ready: smsReady, provider: smsProvider, reason: smsReason }
  };
}

export async function deliverChannelMessageWithDetails(
  user: any,
  channel: DeliveryChannel,
  subject: string,
  message: string,
  idempotencyKey?: string,
  deliveryContext?: { broadcastCampaignId?: string; broadcastSubscriberId?: string; broadcastChannel?: 'SMS'; premiumDelivery?: { eventId: string; userId: string; featureId: string }; sensitiveMessage?: boolean; emailHtml?: string; providerOverride?: string }
): Promise<DirectDeliveryResult> {
  let smsRateReservation: SmsRateReservation | null = null;
  const releaseSmsReservation = async () => {
    if (smsRateReservation) {
      await releaseSmsRateSlot(smsRateReservation).catch((error: any) => console.error('[SMS Policy] Could not release reserved rate slot:', error?.message || error));
      smsRateReservation = null;
    }
  };
  try {
    const config = await CommunicationProviderRepository.getConfig();
    if (deliveryContext?.providerOverride) {
      if (channel === 'email') config.emailProvider = deliveryContext.providerOverride as any;
      else if (channel === 'whatsapp') config.whatsappProvider = deliveryContext.providerOverride as any;
      else if (channel === 'sms') {
        // Android SIM is the app-level provider name; the shared SMS adapter uses
        // `disabled` to route into the paired Android device queue.
        config.smsProvider = normalizeCommunicationProviderSelection('sms', deliveryContext.providerOverride) as any;
      }
    }
    if (channel === 'email') {
      const provider = config.emailProvider || 'smtp';
      const recipient = String(user?.email || '').trim();
      if (!recipient) {
        return { ok: false, provider, error: 'Recipient email address is missing.' };
      }
      if (provider === 'resend') {
        const key = await CommunicationProviderRepository.getDecryptedSecret('resendApiKey');
        if (!key || !config.smtpSenderEmail) {
          return {
            ok: false,
            provider: 'resend',
            error: 'Resend API key or sender email is not configured in Gateway Settings.'
          };
        }
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: config.smtpSenderEmail, to: [recipient], subject, text: message, ...(deliveryContext?.emailHtml ? { html: deliveryContext.emailHtml } : {}) })
        });
        if (!response.ok) {
          return {
            ok: false,
            provider: 'resend',
            error: await readApiError(response, 'Resend delivery rejected')
          };
        }
        const data: any = await response.json().catch(() => ({}));
        return { ok: true, provider: 'resend', messageId: data?.id ? String(data.id) : undefined };
      }
      if (provider === 'sendgrid') {
        const key = await CommunicationProviderRepository.getDecryptedSecret('sendgridApiKey');
        if (!key || !config.smtpSenderEmail) {
          return {
            ok: false,
            provider: 'sendgrid',
            error: 'SendGrid API key or sender email is not configured in Gateway Settings.'
          };
        }
        const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            personalizations: [{ to: [{ email: recipient }] }],
            from: { email: config.smtpSenderEmail },
            subject,
            content: [{ type: 'text/plain', value: message }, ...(deliveryContext?.emailHtml ? [{ type: 'text/html', value: deliveryContext.emailHtml }] : [])]
          })
        });
        if (!response.ok) {
          return {
            ok: false,
            provider: 'sendgrid',
            error: await readApiError(response, 'SendGrid delivery rejected')
          };
        }
        const msgId = response.headers.get('x-message-id') || undefined;
        return { ok: true, provider: 'sendgrid', messageId: msgId };
      }
      return {
        ok: false,
        provider: 'smtp',
        error: 'SMTP adapter has no live API transport; switch Email adapter to Resend or SendGrid.'
      };
    }

    const rawPhone = normalizePhoneNumber(user?.phone || user?.phoneNumber);
    if (!rawPhone) {
      const provider = channel === 'whatsapp' ? config.whatsappProvider || 'meta-cloud' : config.smsProvider || 'disabled';
      return { ok: false, provider, error: `Recipient ${channel.toUpperCase()} phone number is missing.` };
    }

    if (channel === 'sms') {
      const countryAllowlist = await getSmsCountryAllowlist();
      if (!isSmsCountryAllowed(normalizeSmsE164(rawPhone), countryAllowlist.allowedCallingCodes)) {
        return { ok: false, provider: 'sms-country-allowlist', error: 'SMS blocked: recipient country is not enabled in the administrator country allowlist.' };
      }
      if (await isSmsNumberOptedOut(rawPhone)) {
        return { ok: false, provider: 'sms-policy', error: 'SMS blocked: this phone number has opted out. Send START to the SMS number or contact support to re-enable.' };
      }
      const rate = await reserveSmsRateSlot();
      if (rate.ok === false) return { ok: false, provider: 'sms-policy', error: rate.reason };
      smsRateReservation = rate.reservation;
    }

    if (channel === 'whatsapp' && config.whatsappProvider === 'qr-gateway') {
      const qrStatus = getWhatsAppQrGatewayStatus();
      if (qrStatus.status !== 'connected') return { ok: false, provider: 'qr-gateway', error: 'WhatsApp QR gateway is not connected. Scan the QR code in Gateway Settings.' };
      try {
        const sent = await sendWhatsAppViaQr(rawPhone, message);
        return { ok: true, provider: 'qr-gateway', messageId: sent.messageId };
      } catch (error: any) {
        return { ok: false, provider: 'qr-gateway', error: String(error?.message || 'WhatsApp QR delivery failed.').slice(0, 220) };
      }
    }

    if (channel === 'whatsapp' && config.whatsappProvider === 'android-assisted') {
      // Never send from the server in assisted mode. Return a WhatsApp deep link for a human to review and tap Send on the Android device.
      const digits = rawPhone.replace(/[^0-9]/g, '');
      if (!digits) return { ok: false, provider: 'android-assisted', error: 'Recipient phone number is not valid for WhatsApp.' };
      // Use the Android WhatsApp app scheme so the queued action opens the installed app directly.
      // Do not truncate the manually reviewed message: all selected jobs/details must be preserved.
      const composeUrl = 'https://wa.me/' + digits + '?text=' + encodeURIComponent(String(message));
      return { ok: true, provider: 'android-assisted', messageId: composeUrl, queued: true };
    }

    if (channel === 'whatsapp' && config.whatsappProvider === 'meta-cloud') {
      const token = await CommunicationProviderRepository.getDecryptedSecret('whatsappCloudApiToken');
      if (!token || !config.whatsappPhoneNumberId) {
        return {
          ok: false,
          provider: 'meta-cloud',
          error: 'Meta Cloud API token or WhatsApp Phone Number ID is not configured.'
        };
      }
      const response = await fetch(
        'https://graph.facebook.com/v20.0/' + encodeURIComponent(config.whatsappPhoneNumberId) + '/messages',
        {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: rawPhone.replace(/^\+/, ''),
            type: 'text',
            text: { preview_url: false, body: message.slice(0, 4000) }
          })
        }
      );
      if (!response.ok) {
        return {
          ok: false,
          provider: 'meta-cloud',
          error: await readApiError(response, 'WhatsApp Cloud API rejected')
        };
      }
      const data: any = await response.json().catch(() => ({}));
      const waId = data?.messages?.[0]?.id ? String(data.messages[0].id) : undefined;
      return { ok: true, provider: 'meta-cloud', messageId: waId };
    }

    if (channel === 'whatsapp' && config.whatsappProvider === 'twilio') {
      const sid = String(config.twilioAccountSid || '').trim();
      const token = await CommunicationProviderRepository.getDecryptedSecret('twilioAuthToken');
      const from = String(config.twilioPhoneNumber || '').trim();
      if (!sid || !token || !from) {
        await releaseSmsReservation();
        return {
          ok: false,
          provider: 'twilio',
          error: 'Twilio WhatsApp Account SID, Auth Token, or Sender is not configured.'
        };
      }
      const formattedPhone = rawPhone.startsWith('+') ? rawPhone : '+' + rawPhone;
      const to = 'whatsapp:' + formattedPhone;
      const fromAddress = !from.startsWith('whatsapp:') ? 'whatsapp:' + from : from;
      const form = new URLSearchParams({ To: to, From: fromAddress, Body: message.slice(0, 1500) });
      const response = await fetch(
        'https://api.twilio.com/2010-04-01/Accounts/' + encodeURIComponent(sid) + '/Messages.json',
        {
          method: 'POST',
          headers: {
            Authorization: 'Basic ' + basicAuth(sid + ':' + token),
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: form.toString()
        }
      );
      if (!response.ok) {
        return {
          ok: false,
          provider: 'twilio',
          error: await readApiError(response, 'Twilio WhatsApp rejected')
        };
      }
      const data: any = await response.json().catch(() => ({}));
      return { ok: true, provider: 'twilio', messageId: data?.sid ? String(data.sid) : undefined };
    }

    if (channel === 'sms' && (config.smsProvider || 'disabled') === 'disabled') {
      const db = await getMongoDb();
      const devices = db.collection('android_sms_devices');
      const ready = await devices.findOne({ active: true });
      if (ready) {
        const queue = db.collection('android_sms_queue');
        const eventKey = 'premium:' + String(idempotencyKey || crypto.randomUUID()).slice(0, 140);
        const resolveExisting = (existing: any): DirectDeliveryResult => {
          if (existing?.status === 'sent') return { ok: true, provider: 'android-sim', messageId: eventKey };
          if (existing?.status === 'queued' || existing?.status === 'sending') return { ok: true, provider: 'android-sim', messageId: eventKey, queued: true };
          return { ok: false, provider: 'android-sim', messageId: eventKey, error: 'This SMS event already has a ' + String(existing?.status || 'completed') + ' gateway record. Retry it from the SMS Gateway queue.' };
        };
        const existing = await queue.findOne({ idempotencyKey: eventKey });
        if (existing) { await releaseSmsReservation(); return resolveExisting(existing); }
        try {
          const messagePayload = deliveryContext?.sensitiveMessage
            ? { messageEncrypted: encryptSensitiveSmsPayload(String(message).slice(0, 1200), String(process.env.JWT_SECRET || process.env.AUTH_SECRET || process.env.ENCRYPTION_KEY || '')) }
            : { message: String(message).slice(0, 1200) };
          const queuedAt = new Date().toISOString();
          await queue.insertOne({ to: rawPhone, ...messagePayload, idempotencyKey: eventKey, status: 'queued', attempts: 0, createdAt: queuedAt, queuedAt, stageEvents: [{ stage: 'queued', at: queuedAt }], scheduledAt: queuedAt, provider: 'android-sim', ...(deliveryContext?.broadcastCampaignId && deliveryContext?.broadcastSubscriberId ? { broadcastDelivery: { campaignId: deliveryContext.broadcastCampaignId, subscriberId: deliveryContext.broadcastSubscriberId, channel: deliveryContext.broadcastChannel || 'SMS' } } : {}), ...(deliveryContext?.premiumDelivery ? { premiumDelivery: deliveryContext.premiumDelivery } : {}) });
          // Keep the reserved slot: queue admission is the SMS rate-limit boundary for Android SIM sends.
          return { ok: true, provider: 'android-sim', messageId: eventKey, queued: true };
        } catch (error: any) {
          if (error?.code === 11000) {
            const duplicate = await queue.findOne({ idempotencyKey: eventKey });
            await releaseSmsReservation();
            return duplicate ? resolveExisting(duplicate) : { ok: false, provider: 'android-sim', error: 'Duplicate SMS event could not be reconciled.' };
          }
          throw error;
        }
      }
    }

    if (channel === 'sms' && config.smsProvider === 'twilio') {
      const sid = String(config.twilioAccountSid || '').trim();
      const token = await CommunicationProviderRepository.getDecryptedSecret('twilioAuthToken');
      const from = String(config.smsFromNumber || '').trim();
      if (!sid || !token || !from) {
        return {
          ok: false,
          provider: 'twilio',
          error: 'Twilio SMS Account SID, Auth Token, or From Number is not configured.'
        };
      }
      const formattedPhone = rawPhone.startsWith('+') ? rawPhone : '+' + rawPhone;
      const form = new URLSearchParams({ To: formattedPhone, From: from, Body: message.slice(0, 1500) });
      const response = await fetch(
        'https://api.twilio.com/2010-04-01/Accounts/' + encodeURIComponent(sid) + '/Messages.json',
        {
          method: 'POST',
          headers: {
            Authorization: 'Basic ' + basicAuth(sid + ':' + token),
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: form.toString()
        }
      );
      if (!response.ok) {
        await releaseSmsReservation();
        return {
          ok: false,
          provider: 'twilio',
          error: await readApiError(response, 'Twilio SMS rejected')
        };
      }
      const data: any = await response.json().catch(() => ({}));
      return { ok: true, provider: 'twilio', messageId: data?.sid ? String(data.sid) : undefined };
    }

    if (channel === 'sms') await releaseSmsReservation();
    return {
      ok: false,
      provider: channel === 'sms' ? config.smsProvider || 'disabled' : 'disabled',
      error: `${channel.toUpperCase()} gateway provider is disabled or not configured.`
    };
  } catch (error: any) {
    await releaseSmsReservation();
    console.error('[Communication Delivery] Delivery attempt failed:', error?.message || error);
    return {
      ok: false,
      provider: 'network',
      error: error?.message || 'Network/gateway error while dispatching message.'
    };
  }
}

async function deliverConfiguredPremiumAlert(user: any, channel: DeliveryChannel, subject: string, message: string, idempotencyKey?: string): Promise<boolean> {
  const result = await deliverChannelMessageWithDetails(user, channel, subject, message, idempotencyKey);
  return result.ok;
}

/** Sends a single administrator-requested provider test without consuming a customer subscription quota. */
export async function sendProviderTestMessage(channel: DeliveryChannel, recipient: string, subject: string, message: string): Promise<DirectDeliveryResult> {
  const cleanRecipient = String(recipient || '').trim();
  if (!cleanRecipient || !String(message || '').trim()) return { ok: false, provider: 'disabled', error: 'A recipient and message are required.' };
  const testUser = channel === 'email' ? { email: cleanRecipient } : { phone: cleanRecipient };
  return deliverChannelMessageWithDetails(testUser, channel, String(subject || JOB_MARKAZ_NAME + ' provider test').slice(0, 120), String(message).slice(0, 1500));
}

/** Applies the paid subscription quota around a real provider delivery. Failed provider
 * attempts release their reservation; repeated event IDs cannot send twice. */
export async function sendConfiguredPremiumAlert(user: any, channel: DeliveryChannel, subject: string, message: string, eventId: string, providerOverride?: string): Promise<boolean> {
  const cleanEventId = String(eventId || '').trim();
  if (!user?.id || !cleanEventId) return false;
  const featureId = channel === 'email' ? 'email_alerts' : channel === 'whatsapp' ? 'whatsapp_alerts' : 'sms_alerts';
  const { SubscriptionUsageRepository } = await import('../db/repositories/SubscriptionUsageRepository');
  let reservation: { ok: boolean; reason: string; month: string };
  try {
    reservation = await SubscriptionUsageRepository.reserveMessageQuota(String(user.id), featureId, cleanEventId);
  } catch (error: any) {
    console.error('[Communication Delivery] Subscription quota reservation failed:', error?.message || error);
    return false;
  }
  if (!reservation.ok) {
    // A prior attempt may already have completed this exact event. Treat only
    // a durable SENT marker as success; RESERVED is ambiguous (possibly an
    // interrupted/in-flight delivery) and must not be reported as delivered.
    if (reservation.reason === 'already_processed') {
      const operationStatus = await SubscriptionUsageRepository.getMessageQuotaOperationStatus(String(user.id), featureId, cleanEventId);
      return operationStatus === 'SENT';
    }
    return false;
  }
  const delivery = await deliverChannelMessageWithDetails(
    user,
    channel,
    subject,
    message,
    cleanEventId,
    channel === 'sms' ? { premiumDelivery: { eventId: cleanEventId, userId: String(user.id), featureId }, ...(providerOverride ? { providerOverride } : {}) } : (providerOverride ? { providerOverride } : undefined)
  );
  const delivered = delivery.ok;
  try {
    await SubscriptionUsageRepository.logMessageDelivery({
      eventId: cleanEventId,
      userId: String(user.id),
      featureId,
      channel,
      provider: String(delivery.provider || 'disabled'),
      status: delivery.queued ? 'QUEUED' : delivered ? 'SENT' : 'FAILED'
    });
  } catch (logError: any) {
    console.error('[Communication Delivery] Could not persist provider delivery log:', logError?.message || logError);
  }
  if (delivered) {
    const completed = await SubscriptionUsageRepository.completeMessageQuota(String(user.id), featureId, cleanEventId);
    if (!completed) console.error('[Communication Delivery] Provider accepted a message but quota completion needs reconciliation:', cleanEventId);
    return true;
  }
  await SubscriptionUsageRepository.releaseMessageQuota(String(user.id), featureId, cleanEventId, reservation.month).catch((error: any) => {
    console.error('[Communication Delivery] Failed to release message quota reservation:', error?.message || error);
  });
  return false;
}
