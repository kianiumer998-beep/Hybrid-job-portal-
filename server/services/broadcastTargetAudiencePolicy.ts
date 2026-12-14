import { hasSmsBroadcastConsent } from './smsConsentPolicy';
import { matchesSubscribedMemberAudience } from './subscribedMemberAudiencePolicy';

function isExpired(person: any, subscriber: boolean): boolean {
  const status = String(subscriber ? person?.status : person?.membershipStatus || '').trim().toLowerCase();
  const expiry = Date.parse(String(subscriber ? person?.expiryDate || '' : person?.subscriptionExpiresAt || person?.expiryDate || ''));
  return status === 'expired' || (Number.isFinite(expiry) && expiry <= Date.now());
}

function isPremium(person: any): boolean {
  return String(person?.plan || '').toLowerCase() === 'premium' ||
    String(person?.membershipTier || '').toLowerCase().includes('premium') ||
    String(person?.membershipPlan || '').toLowerCase().includes('premium');
}

function isExpiringWithin(person: any, days = 30): boolean {
  const expiry = Date.parse(String(person?.subscriptionExpiresAt || person?.expiryDate || ''));
  if (!Number.isFinite(expiry)) return false;
  const remaining = expiry - Date.now();
  return remaining >= 0 && remaining <= Math.max(1, Math.min(365, days)) * 86400000;
}

function hasPaidService(person: any): boolean {
  const ids = person?.subscriptionFeatureIds;
  if (Array.isArray(ids) && ids.length > 0) return true;
  const collections = [person?.subscriptionEntitlements, person?.featureEntitlements, person?.adEntitlements, person?.campaignEntitlements];
  return collections.some(value => value && typeof value === 'object' && Object.values(value).some((entry: any) => entry === true || entry?.active === true || entry?.status === 'Active' || entry?.status === 'Expired'));
}

export function matchesBroadcastTargetAudience(person: any, target: string, source: 'user' | 'subscriber' = 'user'): boolean {
  const subscriber = source === 'subscriber';
  const role = String(person?.role || '').toLowerCase();
  switch (target) {
    case 'Job Seekers Only': return !role.includes('employer') && !person?.companyName;
    case 'Employers / Posters': return role.includes('employer') || Boolean(person?.companyName);
    case 'Unpaid / Expired Users': return subscriber
      ? person?.status === 'Expired' || person?.status === 'Pending'
      : person?.plan === 'Free' || person?.membershipStatus === 'Expired' || person?.paymentStatus === 'Unpaid';
    case 'Government Job Seekers': return Array.isArray(person?.skills) && person.skills.some((s: any) => /govt|bps/i.test(String(s || '')));
    case 'Overseas / Gulf Candidates': return Boolean(person?.address) && /gulf|dubai|uk|saudi|uae/i.test(String(person.address));
    case 'Subscribed Members': return matchesSubscribedMemberAudience(person, source);
    case 'All Subscription Records': return subscriber
      ? Boolean(person?.status || person?.expiryDate)
      : Boolean(person?.membershipStatus || person?.subscriptionExpiresAt || person?.expiryDate);
    case 'Expired Subscription Records': return isExpired(person, subscriber);
    case 'Expiring Soon Memberships': return subscriber
      ? (String(person?.status || '').toLowerCase() === 'expiring soon' || isExpiringWithin(person, 30))
      : isExpiringWithin(person, 30);
    case 'SMS Opted-in Users': return hasSmsBroadcastConsent(person);
    case 'Expired SMS Subscribers': return hasSmsBroadcastConsent(person) && isExpired(person, subscriber);
    case 'Premium Membership Members': return isPremium(person) && (subscriber
      ? ['active','expiring soon'].includes(String(person?.status || '').toLowerCase()) && !isExpired(person, true)
      : String(person?.membershipStatus || '').toLowerCase() === 'active' && isExpiringWithin(person, 365));
    case 'Expired Premium Members': return isPremium(person) && isExpired(person, subscriber);
    case 'Paid Service Customers': return hasPaidService(person) || (subscriber && String(person?.plan || '').toLowerCase() !== 'free');
    case 'All Users': return true;
    default: return true;
  }
}
