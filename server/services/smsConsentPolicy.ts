/** Explicit opt-in gate for promotional/admin broadcast SMS. Transactional messages
 * use their own lawful basis and consent policy. Broadcast SMS requires an explicit true.
 * User accounts use smsAlertsEnabled; legacy subscriber records use smsEnabled.
 */
export function hasSmsBroadcastConsent(person: any): boolean {
  return person?.smsAlertsEnabled === true || person?.smsEnabled === true;
}
