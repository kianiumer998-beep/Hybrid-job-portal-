import { matchesSubscribedMemberAudience } from './subscribedMemberAudiencePolicy';
import { hasActiveSmsAlertPackageConsent, hasSmsBroadcastConsent } from './smsConsentPolicy';

export type BroadcastAudienceSource = 'user' | 'subscriber';

const ALLOWED_PROFESSIONAL_AUDIENCES = new Set([
  'All Users',
  'Job Seekers Only',
  'Employers / Posters',
  'Subscribed Members',
  'Premium Members',
  'SMS Subscribers',
  'Unpaid / Expired Users',
  'Government Job Seekers',
  'Overseas / Gulf Candidates'
]);

/** Professional campaigns encode an OR/union of selected portal segments.
 * @professional:none deliberately matches nobody; it is used for manual-contact-only campaigns.
 */
function professionalSegments(target: string): string[] | null {
  if (!target.startsWith('@professional:')) return null;
  const raw = target.slice('@professional:'.length);
  if (raw === 'none' || !raw.trim()) return [];
  return raw.split('|').map(value => value.trim()).filter(value => ALLOWED_PROFESSIONAL_AUDIENCES.has(value)).slice(0, 9);
}

function matchesSingle(person: any, target: string, source: BroadcastAudienceSource, now: number): boolean {
  if (source === 'subscriber') {
    if (target === 'Subscribed Members' || target === 'Premium Members') return matchesSubscribedMemberAudience(person, 'subscriber', now);
    if (target === 'SMS Subscribers') return hasActiveSmsAlertPackageConsent(person, now);
    if (target === 'All Users') return true;
    if (target === 'Unpaid / Expired Users') {
      const expiry = Date.parse(String(person?.expiryDate || ''));
      return person?.status === 'Expired' || person?.status === 'Pending' || (Number.isFinite(expiry) && expiry <= now);
    }
    return false;
  }
  const role = String(person?.role || '').toLowerCase();
  switch (target) {
    case 'Job Seekers Only': return !role.includes('employer') && !person?.companyName;
    case 'Employers / Posters': return role.includes('employer') || Boolean(person?.companyName);
    case 'Unpaid / Expired Users': {
      const expiry = Date.parse(String(person?.subscriptionExpiresAt || ''));
      return person?.plan === 'Free' || person?.membershipStatus === 'Expired' || (Number.isFinite(expiry) && expiry <= now);
    }
    case 'Government Job Seekers': return Array.isArray(person?.skills) && person.skills.some((s: any) => /govt|bps/i.test(String(s || '')));
    case 'Overseas / Gulf Candidates': return Boolean(person?.address) && /gulf|dubai|uk|saudi|uae/i.test(String(person.address));
    case 'Subscribed Members':
    case 'Premium Members': return matchesSubscribedMemberAudience(person, 'user', now);
    case 'SMS Subscribers': return hasSmsBroadcastConsent(person);
    default: return target === 'All Users';
  }
}

export function matchesBroadcastTargetAudience(person: any, target: string, source: BroadcastAudienceSource, now = Date.now()): boolean {
  const segments = professionalSegments(String(target || ''));
  if (segments !== null) return segments.some(segment => matchesSingle(person, segment, source, now));
  return matchesSingle(person, target, source, now);
}
