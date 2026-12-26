import { AdRepository } from '../db/repositories/AdRepository';
import { PricingRepository } from '../db/repositories/PricingRepository';
import { SeoRepository } from '../db/repositories/SeoRepository';

function escapeAdHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char] as string));
}

function isWithinCampaignWindow(ad: any, now = Date.now()): boolean {
  const startValue = ad?.scheduledStartAt || ad?.startDate;
  const endValue = ad?.scheduledEndAt || ad?.endDate;
  const start = startValue ? new Date(String(startValue).replace(' ', 'T')).getTime() : null;
  const end = endValue ? new Date(String(endValue).replace(' ', 'T')).getTime() : null;
  if (start !== null && !Number.isFinite(start)) return false;
  if (end !== null && !Number.isFinite(end)) return false;
  return (start === null || start <= now) && (end === null || end > now);
}

function safeDestination(value: unknown): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
  if (raw.startsWith('#')) return raw;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function safeCreative(value: unknown): string {
  const raw = String(value || '').trim();
  if (!raw || raw.length > 2048 || /^data:/i.test(raw)) return '';
  if (raw.startsWith('/api/ads/')) return raw;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function renderCampaign(ad: any, placement: string, compact = false, cardSettings: any = {}, imageLayout: any = {}, dimensions: any = {}, appearance: any = {}): string {
  const id = escapeAdHtml(ad.id);
  const title = escapeAdHtml(ad.headline || ad.title || 'Sponsored opportunity');
  const body = escapeAdHtml(ad.bodyText || '');
  const badge = escapeAdHtml(ad.badgeText || 'Sponsored');
  const cta = escapeAdHtml(ad.ctaText || 'Learn more');
  const href = safeDestination(ad.ctaUrl) || (ad.destinationUrl ? safeDestination(ad.destinationUrl) : '');
  const image = safeCreative(ad.imageUrl || (ad.hasInlineCreative && ad.id ? '/api/ads/' + encodeURIComponent(String(ad.id)) + '/creative' : ''));
  const contentMode = cardSettings?.contentMode || 'image-text';
  const showImage = Boolean(image) && contentMode !== 'text-only' && imageLayout?.layoutMode !== 'hidden' && imageLayout?.showImage !== false;
  const showText = contentMode !== 'image-only';
  if (contentMode === 'image-only' && !showImage) return '';
  const imageFit = imageLayout?.fitMode === 'contain' ? 'contain' : 'cover';
  const linkOpen = href
    ? '<a class="jm-sponsored-link" data-jm-ad-click="' + id + '" href="' + escapeAdHtml(href) + '" rel="sponsored noopener" target="_blank">'
    : '<div class="jm-sponsored-link">';
  const linkClose = href ? '</a>' : '</div>';
  const imageHtml = showImage && placement !== 'top-header-mini-bar'
    ? '<img loading="lazy" decoding="async" width="220" height="120" src="' + escapeAdHtml(image) + '" alt="' + title + '" style="width:100%;max-width:220px;max-height:120px;object-fit:' + imageFit + ';border-radius:12px">'
    : '';
  const cssLength = (value: unknown, fallback: string) => {
    const raw = String(value ?? '').trim();
    return /^(auto|100%|\d+(?:\\.\d+)?(?:px|%|vw|rem))$/i.test(raw) ? raw : fallback;
  };
  const desktopWidth = cssLength(dimensions?.desktopWidth, '100%');
  const mobileWidth = cssLength(dimensions?.mobileWidth, '100%');
  const desktopHeight = cssLength(dimensions?.desktopHeight, 'auto');
  const mobileHeight = cssLength(dimensions?.mobileHeight, 'auto');
  const desktopMin = Math.max(0, Math.min(1200, Number(cardSettings?.desktopMinHeightPx) || 0));
  const mobileMin = Math.max(0, Math.min(1200, Number(cardSettings?.mobileMinHeightPx) || 0));
  const radiusMap: Record<string,string> = { none: '0', sm: '4px', md: '6px', lg: '8px', xl: '12px', '2xl': '16px', full: '9999px' };
  const radius = radiusMap[String(appearance?.borderRadiusPreset || '')] || (compact ? '14px' : '16px');
  const padding = appearance?.paddingPreset === 'compact' ? '8px 12px' : appearance?.paddingPreset === 'spacious' ? '20px 24px' : (compact ? '10px 14px' : '16px');
  const textAlign = ['left','center','right'].includes(String(appearance?.textAlignment)) ? String(appearance.textAlignment) : 'left';
  const baseStyle = compact
    ? 'display:flex;align-items:center;gap:12px;border:1px solid #334155;background:#0b1220;color:#e2e8f0'
    : 'display:flex;align-items:center;gap:16px;border:1px solid #334155;background:linear-gradient(120deg,#0f172a,#102b2b);color:#e2e8f0;margin:14px 0';
  const style = baseStyle + ';box-sizing:border-box;width:100%;max-width:var(--jm-desktop-width);min-height:var(--jm-desktop-height);padding:' + padding + ';border-radius:' + radius + ';text-align:' + textAlign + ';--jm-desktop-width:' + desktopWidth + ';--jm-mobile-width:' + mobileWidth + ';--jm-desktop-height:' + (desktopHeight === 'auto' && desktopMin ? desktopMin + 'px' : desktopHeight) + ';--jm-mobile-height:' + (mobileHeight === 'auto' && mobileMin ? mobileMin + 'px' : mobileHeight);
  return '<section class="jm-sponsored" data-jm-ad-impression="' + id + '" data-jm-placement="' + escapeAdHtml(placement) + '" aria-label="Sponsored advertisement" style="' + style + '">' +
    linkOpen + imageHtml + (showText ? '<span style="min-width:0;display:block;flex:1"><small style="display:inline-block;color:#6ee7b7;font-weight:800;text-transform:uppercase;letter-spacing:.06em;font-size:10px;margin-bottom:5px">' + badge + ' · Sponsored</small><strong style="display:block;color:#f8fafc;font-size:16px">' + title + '</strong>' +
    (body ? '<span style="display:block;color:#cbd5e1;font-size:13px;margin-top:5px;line-height:1.6">' + body + '</span>' : '') +
    (href ? '<span style="display:inline-block;color:#6ee7b7;font-weight:800;font-size:12px;margin-top:8px">' + cta + ' →</span>' : '') +
    '</span>' : '') + linkClose + '</section>';
}

/**
 * Server-render only approved, active, scheduled and page-targeted paid inventory.
 * This is deliberately conservative: no demo/fallback creatives, no pending campaigns,
 * no inline data URLs, and no intrusive popup/toast overlays on crawler-facing SEO pages.
 */
export function renderSeoJobTierBadges(job: any, labels: Record<string, string> = {}, enabled: Record<string, boolean> = {}): string {
  const expiry = job?.subscriptionSlotExpiresAt ? new Date(job.subscriptionSlotExpiresAt).getTime() : null;
  if (job?.subscriptionSlotExpired === true || (expiry !== null && (!Number.isFinite(expiry) || expiry <= Date.now()))) return '';
  const badges: string[] = [];
  if (enabled.vip !== false && (job?.vipBundle === true || job?.priorityTier === 'vip_bundle')) badges.push(labels.vip || 'VIP');
  else if (enabled.pinned !== false && (job?.isPinnedTop === true || job?.priorityTier === 'featured_top')) badges.push(labels.pinned || 'Pinned Top');
  if (enabled.featured !== false && (job?.featured === true || job?.priorityTier === 'featured')) badges.push(labels.featured || 'Featured');
  if (enabled.urgent !== false && (job?.urgent === true || job?.priorityTier === 'urgent')) badges.push(labels.urgent || 'Urgent');
  if (enabled.future !== false && (job?.isFutureJob === true || job?.priorityTier === 'future_job')) badges.push(labels.future || 'Future Intake');
  return badges.map((label) => '<span style="display:inline-block;margin:3px 5px 3px 0;padding:3px 8px;border:1px solid #047857;border-radius:999px;background:#064e3b;color:#a7f3d0;font-size:10px;font-weight:800">' + escapeAdHtml(label) + '</span>').join('');
}

export async function renderSeoSponsoredPlacements(page: 'jobs' | 'career' = 'jobs'): Promise<{
  announcement: string; top: string; mini: string; promos: string; inlineAds: string[]; trackingScript: string; jobTierLabels: Record<string, string>; jobTierEnabled: Record<string, boolean>;
}> {
  try {
    const [{ pricing }, rawAds] = await Promise.all([
      PricingRepository.getResilientReadOnlyConfig(),
      AdRepository.getPublicActiveApprovedAsync()
    ]);
    const siteSeo = await SeoRepository.getConfig().catch(() => null);
    const banner = siteSeo?.announcementBanner;
    const bannerHref = safeDestination(banner?.linkUrl);
    const announcementTone = ({
      urgent: 'background:rgba(76,5,25,.92);color:#fecdd3;border-color:rgba(159,18,57,.8)',
      warning: 'background:rgba(69,26,3,.92);color:#fde68a;border-color:rgba(180,83,9,.8)',
      success: 'background:rgba(2,44,34,.92);color:#a7f3d0;border-color:rgba(5,150,105,.8)',
      info: 'background:rgba(30,27,75,.92);color:#c7d2fe;border-color:rgba(99,102,241,.8)'
    } as Record<string,string>)[String(banner?.bannerType || 'info')] || 'background:rgba(30,27,75,.92);color:#c7d2fe;border-color:rgba(99,102,241,.8)';
    const announcement = banner?.enabled === true && String(banner?.text || '').trim()
      ? '<aside id="global-admin-announcement" class="jm-seo-announcement" aria-label="Site announcement" style="box-sizing:border-box;position:relative;display:flex;align-items:center;gap:10px;width:100%;padding:8px 16px;border-bottom:1px solid;font-size:12px;font-weight:700;' + announcementTone + '"><div style="width:min(1280px,100%);margin:0 auto;display:flex;align-items:center;justify-content:center;gap:8px;text-align:center;flex:1;min-width:0"><span>' + escapeAdHtml(banner.text) + '</span>' + (bannerHref ? '<a href="' + escapeAdHtml(bannerHref) + '" rel="noopener" style="color:inherit;text-decoration:underline;font-weight:800">' + escapeAdHtml(banner.linkText || 'Learn more') + ' →</a>' : '') + '</div><button type="button" aria-label="Dismiss announcement" onclick="var n=document.getElementById(\'global-admin-announcement\');if(n)n.remove()" style="flex:0 0 auto;border:0;background:transparent;color:inherit;font-size:18px;line-height:1;padding:2px 4px;cursor:pointer">×</button></aside>'
      : '';
    const config = pricing?.campaignCustomizationConfig || {};
    const landing = pricing?.landingPageConfig || {};
    const landingSections = Array.isArray(landing.sections) ? landing.sections : [];
    const sectionEnabled = (id: string) => landingSections.find((section: any) => section?.id === id)?.isEnabled !== false;
    const placementOptions = Array.isArray(config.placementOptions) ? config.placementOptions : [];
    const optionEnabled = (id: string) => placementOptions.some((option: any) => option?.id === id && option?.isEnabled === true);
    const now = Date.now();
    const eligible = (rawAds || []).filter((ad: any) => {
      if (!ad || ad.status !== 'active' || ad.approvalStatus !== 'Approved' || !isWithinCampaignWindow(ad, now)) return false;
      const targets = Array.isArray(ad.targetPages) ? ad.targetPages.map((item: any) => String(item).toLowerCase()) : [];
      if (targets.includes('all') || targets.includes(page)) return true;
      return false;
    });
    const forPlacement = (id: string) => eligible.filter((ad: any) => ad.placement === id);
    const topAd = optionEnabled('top-header') && sectionEnabled('top-sponsor-ads') ? forPlacement('top-header')[0] : null;
    const miniOption = placementOptions.find((option: any) => option?.id === 'top-header-mini-bar');
    const miniLocations = Array.isArray(miniOption?.miniBarLocations) && miniOption.miniBarLocations.length ? miniOption.miniBarLocations : ['top-header'];
    const validMiniLocations = ['top-header', 'below-announcement', 'below-top-header', 'below-navbar'];
    const miniLocation = miniLocations.find((location: string) => validMiniLocations.includes(location)) || '';
    const miniAd = optionEnabled('top-header-mini-bar') && miniLocation ? forPlacement('top-header-mini-bar')[0] : null;
    const promoOption = placementOptions.find((option: any) => option?.id === 'promo-discount-banner');
    const announcementOption = placementOptions.find((option: any) => option?.id === 'dynamic-announcement-card');
    const promoAds = optionEnabled('promo-discount-banner') && sectionEnabled('promo-banners')
      ? forPlacement('promo-discount-banner').slice(0, Math.max(1, Math.min(5, Number(promoOption?.maxConcurrentSlots) || 1))) : [];
    const announcementAds = optionEnabled('dynamic-announcement-card') && sectionEnabled('custom-announcements')
      ? forPlacement('dynamic-announcement-card').slice(0, Math.max(1, Math.min(5, Number(announcementOption?.maxConcurrentSlots) || 2))) : [];
    const feedLimit = Math.max(0, Math.min(10, Number(config.feedInlineSettings?.maxAdsPerPage ?? 3) || 0));
    const inlineAds = optionEnabled('feed-inline') && sectionEnabled('jobs-feed')
      ? forPlacement('feed-inline').slice(0, feedLimit).map((ad: any) => renderCampaign(ad, 'feed-inline', false, config.placementCardSettings?.['feed-inline'], config.placementImageLayouts?.['feed-inline'])) : [];
    const top = topAd ? renderCampaign(topAd, 'top-header', false, config.placementCardSettings?.['top-header'], config.placementImageLayouts?.['top-header'], config.bannerDimensions || {}, config.bannerAppearance || {}) : '';
    const miniHeight = Math.max(20, Math.min(64, Math.floor(Number(miniOption?.miniBarHeightPx) || 28)));
    const miniDirection = miniOption?.miniBarScrollDirection === 'left-to-right' ? 'left-to-right' : 'right-to-left';
    const miniDuration = Math.max(8, Math.min(60, Number(miniOption?.miniBarScrollDurationSeconds) || 18));
    const miniDesktopFont = miniOption?.miniBarDesktopFontSize === 'standard' ? 'standard' : 'compact';
    const miniMobileFont = miniOption?.miniBarMobileFontSize === 'standard' ? 'standard' : 'compact';
    const miniSponsoredLabel = miniOption?.miniBarShowSponsoredLabel === false ? 'false' : 'true';
    const mini = miniAd ? renderCampaign(miniAd, 'top-header-mini-bar', true).replace('<section ', '<section data-jm-mini-location="' + miniLocation + '" data-jm-mini-height="' + miniHeight + '" data-jm-mini-direction="' + miniDirection + '" data-jm-mini-duration="' + miniDuration + '" data-jm-mini-desktop-font="' + miniDesktopFont + '" data-jm-mini-mobile-font="' + miniMobileFont + '" data-jm-mini-sponsored="' + miniSponsoredLabel + '" ') : '';
    const adminPromoBanners = sectionEnabled('promo-banners') && optionEnabled('promo-discount-banner')
      ? (config.promoBanners || []).filter((promo: any) => promo?.isEnabled === true && (!promo.validUntil || new Date(String(promo.validUntil) + 'T23:59:59').getTime() >= now)).slice(0, 3)
      : [];
    const customAnnouncementCards = optionEnabled('dynamic-announcement-card') && sectionEnabled('custom-announcements')
      ? (landing.customCards || []).filter((card: any) => card?.isEnabled === true).slice(0, 4)
      : [];
    const adminPromoHtml = adminPromoBanners.map((promo: any) => '<section aria-label="Promotional offer" style="padding:14px 16px;margin:12px 0;border:1px solid #475569;border-radius:16px;background:#172554;color:#f8fafc"><small style="color:#fde68a;font-weight:800">' + escapeAdHtml(promo.badgeText || 'SPECIAL OFFER') + '</small><h2 style="font-size:17px;margin:6px 0">' + escapeAdHtml(promo.title || 'Special offer') + '</h2><p style="margin:0;color:#cbd5e1;font-size:13px">' + escapeAdHtml(promo.description || '') + '</p></section>').join('');
    const customAnnouncementHtml = customAnnouncementCards.map((card: any) => '<section aria-label="JobMarkaz announcement" style="padding:14px 16px;margin:12px 0;border:1px solid #334155;border-radius:16px;background:#0b1220;color:#e2e8f0"><small style="color:#6ee7b7;font-weight:800">' + escapeAdHtml(card.badgeText || 'ANNOUNCEMENT') + '</small><h2 style="font-size:17px;margin:6px 0">' + escapeAdHtml(card.title || card.headline || 'Announcement') + '</h2><p style="margin:0;color:#cbd5e1;font-size:13px">' + escapeAdHtml(card.description || card.bodyText || '') + '</p></section>').join('');
    // These SEO SSR templates are single-column; sidebar campaigns stay in the main app's real sidebar slot.
    const promos = [...promoAds.map((ad: any) => renderCampaign(ad, 'promo-discount-banner', false, config.placementCardSettings?.['promo-discount-banner'], config.placementImageLayouts?.['promo-discount-banner'])),
      ...announcementAds.map((ad: any) => renderCampaign(ad, 'dynamic-announcement-card', false, config.placementCardSettings?.['dynamic-announcement-card'], config.placementImageLayouts?.['dynamic-announcement-card']))].join('') + adminPromoHtml + customAnnouncementHtml;
    const trackingScript = (eligible.length && (top || mini || promos || inlineAds.length))
      ? `<script>(function(){if(window.__jmSeoAdTracking)return;window.__jmSeoAdTracking=true;var sent={};function token(){try{return localStorage.getItem('hybrid_auth_token')||''}catch(e){return ''}}function track(id,kind){if(!id)return;var key=kind+':'+id;if(sent[key])return;sent[key]=1;var body=JSON.stringify({idempotencyKey:'seo-'+kind+'-'+id+'-'+Date.now()+'-'+Math.random().toString(36).slice(2)});var headers={'Content-Type':'application/json'};var auth=token();if(auth)headers.Authorization='Bearer '+auth;fetch('/api/ads/'+encodeURIComponent(id)+'/'+kind,{method:'POST',credentials:'same-origin',keepalive:true,headers:headers,body:body}).catch(function(){})}var nodes=document.querySelectorAll('[data-jm-ad-impression]');if('IntersectionObserver'in window){var io=new IntersectionObserver(function(entries){entries.forEach(function(entry){if(entry.isIntersecting){track(entry.target.getAttribute('data-jm-ad-impression'),'impression');io.unobserve(entry.target)}});},{threshold:.5});nodes.forEach(function(node){io.observe(node)})}else{nodes.forEach(function(node){track(node.getAttribute('data-jm-ad-impression'),'impression')})}document.addEventListener('click',function(event){var link=event.target&&event.target.closest?event.target.closest('[data-jm-ad-click]'):null;if(link)track(link.getAttribute('data-jm-ad-click'),'click')})})();</script>`
      : '';
    const jobPosting = pricing?.jobPosting || {};
    const jobTierLabels = { vip: String(jobPosting.vipBadgeText || 'VIP'), pinned: String(jobPosting.pinnedBadgeText || 'Pinned Top'), featured: String(jobPosting.featuredBadgeText || 'Featured'), urgent: String(jobPosting.urgentBadgeText || 'Urgent'), future: String(jobPosting.futureBadgeText || 'Future Intake') };
    const jobTierEnabled = { vip: jobPosting.enableVipBundle !== false, pinned: jobPosting.enableFeaturedTop !== false, featured: jobPosting.enableFeatured !== false, urgent: jobPosting.enableUrgent !== false, future: jobPosting.enableFutureJob !== false };
    return { announcement, top, mini, promos, inlineAds, trackingScript, jobTierLabels, jobTierEnabled };
  } catch (error) {
    console.error('[SEO sponsored placements] Public ad inventory could not be loaded safely:', error);
    return { announcement: '', top: '', mini: '', promos: '', inlineAds: [], trackingScript: '', jobTierLabels: {}, jobTierEnabled: {} };
  }
}
