import { matchesSubscribedMemberAudience } from './subscribedMemberAudiencePolicy';

export type BroadcastAudienceSource = 'user' | 'subscriber';

export function matchesBroadcastTargetAudience(person: any, target: string, source: BroadcastAudienceSource, now = Date.now()): boolean {
  if (source === 'subscriber') {
    if (target === 'Subscribed Members') return matchesSubscribedMemberAudience(person, 'subscriber', now);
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
    case 'Subscribed Members': return matchesSubscribedMemberAudience(person, 'user', now);
    default: return true;
  }
}
