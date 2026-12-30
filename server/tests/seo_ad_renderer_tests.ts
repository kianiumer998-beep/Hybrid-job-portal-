import assert from 'node:assert/strict';
import { AdRepository } from '../db/repositories/AdRepository';
import { PricingRepository } from '../db/repositories/PricingRepository';
import { SeoRepository } from '../db/repositories/SeoRepository';
import { renderSeoJobTierBadges, renderSeoSponsoredPlacements } from '../services/seoAdRenderer';

const originalAds = AdRepository.getPublicActiveApprovedAsync;
const originalPricing = PricingRepository.getResilientReadOnlyConfig;
const originalSeo = SeoRepository.getConfig;
const now = Date.now();
let dynamicAnnouncementEnabled = true;
const ads = [
  { id: 'top-1', title: 'Top Campaign', headline: 'Top Campaign', placement: 'top-header', status: 'active', approvalStatus: 'Approved', targetPages: ['jobs'], startDate: new Date(now - 60_000).toISOString(), endDate: new Date(now + 60_000).toISOString(), ctaUrl: 'https://example.com' },
  { id: 'mini-1', title: 'Mini Campaign', headline: 'Mini Campaign', placement: 'top-header-mini-bar', status: 'active', approvalStatus: 'Approved', targetPages: ['all'] },
  { id: 'promo-1', title: 'Promo Campaign', headline: 'Promo Campaign', placement: 'promo-discount-banner', status: 'active', approvalStatus: 'Approved', targetPages: ['jobs'] },
  { id: 'feed-1', title: 'Feed Campaign', headline: 'Feed Campaign', placement: 'feed-inline', status: 'active', approvalStatus: 'Approved', targetPages: ['jobs'] },
  { id: 'feed-legacy', title: 'Legacy Feed Campaign', headline: 'Legacy Feed Campaign', placement: 'feed-inline', status: 'active', approvalStatus: 'Approved', targetPages: ['cv'] },
  { id: 'sidebar-1', title: 'Sidebar Campaign', headline: 'Sidebar Campaign', placement: 'sidebar', status: 'active', approvalStatus: 'Approved', targetPages: ['jobs'] },
  { id: 'pending-1', title: 'Pending Campaign', headline: 'Pending Campaign', placement: 'top-header', status: 'pending', approvalStatus: 'Pending', targetPages: ['jobs'] },
  { id: 'wrong-page', title: 'Wrong Page Campaign', headline: 'Wrong Page Campaign', placement: 'top-header', status: 'active', approvalStatus: 'Approved', targetPages: ['cv'] },
  { id: 'expired-1', title: 'Expired Campaign', headline: 'Expired Campaign', placement: 'top-header', status: 'active', approvalStatus: 'Approved', targetPages: ['jobs'], endDate: new Date(now - 60_000).toISOString() }
] as any[];

AdRepository.getPublicActiveApprovedAsync = async () => ads as any;
SeoRepository.getConfig = async () => ({ announcementBanner: { enabled: true, text: 'Test site announcement', linkUrl: 'https://example.com', linkText: 'Read more' } } as any);
PricingRepository.getResilientReadOnlyConfig = async () => ({
  pricing: {
    campaignCustomizationConfig: {
      placementOptions: [
        { id: 'top-header', isEnabled: true },
        { id: 'top-header-mini-bar', isEnabled: true, miniBarLocations: ['below-navbar'], miniBarHeightPx: 34, miniBarScrollDirection: 'left-to-right', miniBarScrollDurationSeconds: 22, miniBarDesktopFontSize: 'standard', miniBarMobileFontSize: 'compact', miniBarShowSponsoredLabel: false },
        { id: 'promo-discount-banner', isEnabled: true, maxConcurrentSlots: 1 },
        { id: 'dynamic-announcement-card', isEnabled: dynamicAnnouncementEnabled },
        { id: 'feed-inline', isEnabled: true },
        { id: 'sidebar', isEnabled: true },
        { id: 'popup-modal', isEnabled: true },
        { id: 'toast-float', isEnabled: true }
      ],
      feedInlineSettings: { maxAdsPerPage: 2 }
    },
    landingPageConfig: {
      sections: [
        { id: 'top-sponsor-ads', isEnabled: true },
        { id: 'promo-banners', isEnabled: true },
        { id: 'custom-announcements', isEnabled: true },
        { id: 'jobs-feed', isEnabled: true }
      ],
      customCards: [{ isEnabled: true, title: 'Admin Custom Announcement', description: 'Admin controlled card content.' }]
    }
  },
  degraded: false,
  source: 'test'
} as any);

try {
  const result = await renderSeoSponsoredPlacements('jobs');
  assert.match(result.announcement, /Test site announcement/);
  assert.match(result.announcement, /global-admin-announcement/, 'announcement uses the global site banner container');
  assert.match(result.announcement, /Dismiss announcement/, 'announcement can be dismissed like the main app banner');
  assert.match(result.announcement, /background:rgba\(30,27,75,.92\)/, 'announcement tone follows its configured banner type');
  assert.match(result.top, /Top Campaign/);
  assert.match(result.top, /--jm-desktop-width/ , 'top banner uses admin responsive width settings');
  assert.match(result.top, /--jm-mobile-height/ , 'top banner uses admin responsive height settings');
  assert.match(result.mini, /Mini Campaign/);
  assert.match(result.mini, /data-jm-mini-location="below-navbar"/);
  assert.match(result.mini, /data-jm-mini-height="34"/);
  assert.match(result.mini, /data-jm-mini-duration="22"/);
  assert.match(result.mini, /data-jm-mini-sponsored="false"/);
  assert.match(result.promos, /Promo Campaign/);
  assert.match(result.promos, /Admin Custom Announcement/, 'enabled Admin custom cards are rendered');
  assert.doesNotMatch(result.promos, /Sidebar Campaign/, 'sidebar inventory is not misplaced into the promo slot');
  assert.equal(result.inlineAds.length, 1, 'feed ads targeted to another page must not appear on job SEO pages');
  assert.doesNotMatch(result.inlineAds.join(''), /Legacy Feed Campaign/);
  assert.doesNotMatch(result.top, /Pending Campaign|Wrong Page Campaign|Expired Campaign/);
  assert.ok(result.trackingScript.includes('/api/ads/'));
  assert.ok(result.trackingScript.includes('/api/ads/'));
  assert.doesNotMatch(result.promos, /popup-modal|toast-float/);

  dynamicAnnouncementEnabled = false;
  const disabledCustomCards = await renderSeoSponsoredPlacements('jobs');
  assert.doesNotMatch(disabledCustomCards.promos, /Admin Custom Announcement/, 'disabled Admin dynamic-announcement placement hides custom cards');
  dynamicAnnouncementEnabled = true;

  const career = await renderSeoSponsoredPlacements('career');
  assert.equal(career.top, '', 'jobs-only top campaigns must not appear on career guidance pages');
  assert.match(career.mini, /Mini Campaign/, 'all-page campaigns remain eligible on career guidance pages');
  const tierBadges = renderSeoJobTierBadges({ urgent: true, featured: true }, { urgent: 'Admin Urgent' }, { urgent: true, featured: false });
  assert.match(tierBadges, /Admin Urgent/);
  assert.doesNotMatch(tierBadges, /Featured/);
  assert.equal(renderSeoJobTierBadges({ urgent: true, subscriptionSlotExpired: true }), '');
  console.log('SEO sponsored placement tests passed.');
} finally {
  AdRepository.getPublicActiveApprovedAsync = originalAds;
  PricingRepository.getResilientReadOnlyConfig = originalPricing;
  SeoRepository.getConfig = originalSeo;
}
