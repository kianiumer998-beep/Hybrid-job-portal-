/** Explicit opt-in gate for promotional/admin broadcast SMS. Transactional messages
 * should use their own lawful basis and consent policy; broadcast SMS requires true.
 * Subscriber records use smsEnabled; user accounts use smsAlertsEnabled. */
export function hasSmsBroadcastConsent(person: any): boolean {
  return person?.smsAlertsEnabled === true || person?.smsEnabled === true;
}

/** Active paid SMS Alert package recipients must be current and explicitly SMS-enabled. */
export function hasActiveSmsAlertPackageConsent(subscriber: any, now = Date.now()): boolean {
  const status = String(subscriber?.status || '').trim().toLowerCase();
  if (!['active', 'expiring soon'].includes(status)) return false;
  if (subscriber?.smsEnabled !== true || !String(subscriber?.phone || '').trim()) return false;
  const expiry = Date.parse(String(subscriber?.expiryDate || ''));
  return !Number.isFinite(expiry) || expiry > now;
}
