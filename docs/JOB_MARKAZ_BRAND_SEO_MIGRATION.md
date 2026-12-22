# Job Markaz Brand & SEO Migration — Implementation Specification

**Production brand:** Job Markaz  
**Primary domain:** https://jobmarkaz.pk  
**Preferred host:** apex domain; https://www.jobmarkaz.pk must permanently redirect to the apex domain.  
**Tagline:** Your Career. Your Next Opportunity. One Markaz.

## Non-negotiable implementation rules
- Work only on `feat/jobmarkaz-brand-seo-migration-2026-12-22` until implementation, review, and automated checks are complete.
- Keep `main` untouched; do not merge or deploy until all checks pass.
- Preserve existing job portal, employer/candidate accounts, CV builder, payments, wallet, subscriptions, paid listings, campaigns, admin approvals, alerts, scrapers, and integrations.
- Do not delete old routes or content blindly. Preserve useful URLs and implement redirects/canonical tags where appropriate.
- Do not invent jobs, employers, salary details, locations, dates, or structured-data fields.
- Do not promise a Google ranking. Implement technical/content SEO foundations and measure outcomes.

## Brand migration scope
Replace legacy public-facing brand names (including CareerPak, Career Pak, HybridJobs, Hire Job and temporary portal names) with Job Markaz wherever they describe this product:
- Public header, footer, homepage, landing-page variants, page titles, descriptions, social sharing metadata, favicons/manifest/PWA metadata and email layouts.
- SMS, WhatsApp, email, in-app, transactional, subscription/expiry, job-alert, employer and candidate notification templates.
- Admin defaults, campaign templates, saved templates and previews.
- Backend service identity, public API descriptions and website links.
Keep historical records/audit data intact. Normalize legacy saved template text at render/send time or provide a safe migration; do not corrupt user-authored content or external company/job names.

## SEO requirements
1. One crawlable, indexable, canonical public URL for every eligible active job; unique title/description and factual JobPosting JSON-LD. Expired/closed jobs must be updated or excluded from JobPosting eligibility and sitemap according to Google guidance.
2. Build useful indexable category/sector landing pages where matching job inventory exists: Government, Private, Remote/Online, Development Sector, NGO, UN/International Organizations, Banking, Teaching, Healthcare, Engineering, IT, Overseas, and Armed Forces (Army/Navy/Air Force). Do not publish thin empty pages; noindex or omit pages with insufficient useful content.
3. Build city/location landing pages for supported cities/regions (including Lahore, Karachi, Islamabad and Rawalpindi) only where real job inventory and useful unique page content exist. Support province/region and country filters without creating uncontrolled duplicate URL combinations.
4. Homepage SEO: clear H1, useful intro copy, crawlable links to important job categories/locations, latest jobs, employer/candidate value propositions, CV builder, and clear navigation. Keep paid campaign placements from hiding primary content or creating duplicate SEO text.
5. Technical SEO: canonical URLs, robots directives, XML sitemap index/segmentation, valid robots.txt, breadcrumbs, internal linking, pagination handling, mobile usability, performance/Core Web Vitals, image alt text, Open Graph/Twitter cards, 404/redirect behavior, HTTPS and single-host consistency.
6. Structured data: Organization/WebSite with SearchAction only where implemented, BreadcrumbList on applicable pages, and JobPosting only for eligible factual jobs. Validate JSON-LD and avoid fabricated aggregate ratings or unsupported claims.
7. Search Console/Bing Webmaster verification and analytics IDs must remain admin-configurable; do not overwrite secrets or user-configured values with mock defaults.
8. Preserve existing search/filter behavior, paid/featured/urgent job visibility rules, early access, campaign rendering, consent and notification preferences.

## Messaging and domain migration
- All new outgoing communications must identify Job Markaz and link to https://jobmarkaz.pk.
- Update templates and previews consistently across SMS, WhatsApp, Email and in-app channels.
- Preserve opt-in/consent rules, delivery status semantics, retry/history actions and channel-provider behavior.
- Ensure canonical/sitemap/job links use the production domain; retain safe redirects from any legacy domain only when its ownership and DNS configuration are verified.

## Acceptance checks before merge
- Repository-wide scan for legacy product-brand strings in public UI, metadata, templates and outgoing-message paths; explain any remaining historical or third-party occurrences.
- TypeScript/build/lint and relevant server/client tests pass.
- Test representative active, expired, remote, government, city and category job routes; inspect rendered metadata and structured data.
- Verify sitemap and robots output, canonical host, redirects, 404s, pagination and duplicate URL behavior.
- Verify messaging preview and send rendering for SMS, WhatsApp and Email, including saved legacy templates.
- Regression-test login, job search/apply, CV builder, employer posting, payments/wallet/subscriptions, campaigns and admin controls.
- Confirm production domain DNS/TLS/hosting configuration separately; code changes alone do not prove domain cutover.
