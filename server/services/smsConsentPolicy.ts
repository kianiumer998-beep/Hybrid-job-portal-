/** Explicit opt-in gate for promotional/admin broadcast SMS. Transactional messages
 * should use their own lawful basis and consent policy; broadcast SMS requires true.
 * Subscriber records use smsEnabled; user accounts use smsAlertsEnabled. */
export function hasSmsBroadcastConsent(person: any): boolean {
  return person?.smsAlertsEnabled === true || person?.smsEnabled === true;
}
