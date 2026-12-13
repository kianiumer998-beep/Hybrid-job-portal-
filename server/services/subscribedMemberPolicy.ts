/**
 * Returns true only for a currently valid Premium membership on a website user.
 * membershipStatus is the authoritative activation flag; a supplied expiry date
 * must also be valid and in the future. Missing expiry is tolerated for legacy
 * active accounts, whose status was already activated by the membership flow.
 */
export function isUserActiveSubscribedMember(user: any, now = new Date()): boolean {
  if (!user || user.plan !== 'Premium' || user.membershipStatus !== 'Active') return false;
  const expiryValue = user.subscriptionExpiresAt || user.expiryDate;
  if (expiryValue === undefined || expiryValue === null || String(expiryValue).trim() === '') return true;
  const expiry = new Date(String(expiryValue));
  return Number.isFinite(expiry.getTime()) && expiry.getTime() > now.getTime();
}
