/** Authoritative subscription eligibility for the Subscribed Members broadcast audience.
 * User accounts require an active membership and a future subscription expiry.
 * Subscriber records are already reconciled against payment transactions by SubscriberRepository;
 * an explicit expiry date, when present, must also still be in the future.
 */
function futureDate(value: unknown, now: number): boolean {
  if (value === undefined || value === null || value === '') return false;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) && parsed > now;
}

export function isActiveUserSubscription(user: any, now = Date.now()): boolean {
  return String(user?.membershipStatus || '').trim().toLowerCase() === 'active' &&
    futureDate(user?.subscriptionExpiresAt, now);
}

export function isActiveSubscriberSubscription(subscriber: any, now = Date.now()): boolean {
  const status = String(subscriber?.status || '').trim().toLowerCase();
  return (status === 'active' || status === 'expiring soon') &&
    futureDate(subscriber?.expiryDate, now);
}

export function matchesSubscribedMemberAudience(person: any, source: 'user' | 'subscriber', now = Date.now()): boolean {
  return source === 'user'
    ? isActiveUserSubscription(person, now)
    : isActiveSubscriberSubscription(person, now);
}
