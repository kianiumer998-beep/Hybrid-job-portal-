# Five-stage SEO rollout checklist

This is a rollout checklist, not evidence that production or external accounts are configured. Do not expose credentials in Git or chat.

## 1. Technical
- Compare Render deployed SHA with the approved main SHA; check canonical host, robots, sitemap, job detail and representative landing HTML.
- Verify original employer posting date, location and remote eligibility before emitting JobPosting. Audit legacy metadata helpers and meaningful lastmod before changing them.
- Run production build, SEO regression tests, canonical collision tests and mobile/desktop performance checks. Preserve ad layout and existing admin settings.

## 2. Pakistan
- Verify current approved inventory and distinct employers per province, city, district and category. Do not index empty or thin pages.
- Check government domicile, quota, age, BPS and deadlines against original notices. Never infer eligibility from a city name.

## 3. International
- Verify country and applicant eligibility against original notices; do not imply sponsorship.
- Distinguish fully remote from hybrid and on-site; only use TELECOMMUTE when the source supports it. Check country pages against real inventory.

## 4. Indexing
- Owner: verify Search Console and Bing ownership; submit https://jobmarkaz.pk/sitemap.xml.
- Owner: resolve service-account access and configure Render secrets privately. Never commit keys.
- Keep Indexing API limited to eligible job details. Queued, submitted, crawled and indexed are different states; verify indexed status in Search Console.

## 5. Growth
- Review Search Console impressions, clicks, CTR and position monthly; prioritize useful content, not keyword stuffing.
- Review source accuracy, editorial policy, correction process and scam guidance. Use genuine editorial outreach, not paid link schemes.
- Track apply clicks, CV completions and alert signups only with appropriate consent. Verify analytics delivery before relying on reports.

## Release gate
Compare against latest main; run tests and build; inspect CI and preview; verify live deployment separately. Do not merge on failed or missing checks. Preserve approvals, visibility, payments, ads, alerts, messaging and scraper behavior.
