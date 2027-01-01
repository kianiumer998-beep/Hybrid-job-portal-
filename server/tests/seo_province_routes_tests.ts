import assert from 'node:assert/strict';
import express from 'express';
import { createServer, Server } from 'node:http';

process.env.IS_TEST = 'true';
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = '';
process.env.MONGO_URI = '';

import { JobRepository } from '../db/repositories/JobRepository';
import { PricingRepository } from '../db/repositories/PricingRepository';
import { seoRouter } from '../routes/seoRoutes';

const future = '2099-12-31T23:59:00.000Z';
const jobs = [
  { id: 'pb-1', slug: 'teacher-lahore-1', title: 'Teacher', jobCategory: 'Government', company: 'Punjab Schools', city: 'Lahore', district: 'Lahore', province: 'Punjab', status: 'Approved', deadlineDate: future, description: 'Teaching vacancy in Punjab.' },
  { id: 'pb-2', slug: 'nurse-lahore-2', title: 'Nurse', jobCategory: 'Healthcare', company: 'Punjab Health', city: 'Lahore', district: 'Lahore', province: 'Punjab', status: 'Approved', deadlineDate: future, description: 'Healthcare vacancy in Punjab.' },
  { id: 'pb-3', slug: 'engineer-multan-3', title: 'Engineer', jobCategory: 'Engineering', company: 'Punjab Works', city: 'Lahore', district: 'Lahore', province: 'Punjab', status: 'Approved', deadlineDate: future, description: 'Engineering vacancy in Punjab.' },
  { id: 'sd-1', slug: 'analyst-karachi-1', title: 'Analyst', company: 'Sindh Data', city: 'Karachi', province: 'Sindh', status: 'Approved', deadlineDate: future, description: 'Analyst vacancy in Sindh.' },
  { id: 'sd-2', slug: 'officer-karachi-2', title: 'Officer', company: 'Sindh Office', city: 'Karachi', province: 'Sindh', status: 'Approved', deadlineDate: future, description: 'Officer vacancy in Sindh.' },
  { id: 'pending-1', slug: 'secret-role', title: 'Private Pending Role', company: 'Private', city: 'Lahore', province: 'Punjab', status: 'Pending', deadlineDate: future }
];
const originalGetAll = JobRepository.getAll;
const originalPricing = PricingRepository.getResilientReadOnlyConfig;
JobRepository.getAll = async () => ({ jobs, total: jobs.length, page: 1, limit: 1000 } as any);
PricingRepository.getResilientReadOnlyConfig = async () => ({ pricing: { earlyAccess: { enabled: false } }, degraded: false, source: 'authoritative' } as any);

const app = express();
app.use('/api/seo', seoRouter);
const server: Server = createServer(app);
await new Promise<void>(resolve => server.listen(0, resolve));
const base = 'http://127.0.0.1:' + (server.address() as any).port + '/api/seo';
try {
  const punjab = await fetch(base + '/public-province/punjab');
  const punjabHtml = await punjab.text();
  assert.equal(punjab.status, 200);
  assert.match(punjabHtml, /Latest Jobs in Punjab, Pakistan/);
  assert.match(punjabHtml, /name="description" content="Browse 3 current job vacancies across Punjab, Pakistan/);
  assert.match(punjabHtml, /og:title/);
  assert.match(punjabHtml, /BreadcrumbList/);
  assert.match(punjabHtml, /rel="canonical" href="http:\/\/127\.0\.0\.1/);
  assert.match(punjabHtml, /index,follow/);
  assert.doesNotMatch(punjabHtml, /Private Pending Role/);

  const district = await fetch(base + '/public-district/lahore');
  const districtHtml = await district.text();
  assert.equal(district.status, 200);
  assert.match(districtHtml, /Latest Jobs in Lahore, Pakistan/);
  assert.match(districtHtml, /Find 3 current job vacancies in Lahore, Pakistan/);
  assert.match(districtHtml, /rel="canonical" href="http:\/\/127\.0\.0\.1[^"]*\/jobs\/district\/lahore"/);
  assert.match(districtHtml, /data-jm-placement="top-header"/);
  assert.match(districtHtml, /class="jm-app-header"/, 'district pages use the shared public header');
  assert.match(districtHtml, /jm-public-ticker/, 'district pages preserve the existing admin-controlled ticker placement');
  const districtTopIndex = districtHtml.indexOf('data-jm-placement="top-header"');
  const districtHeaderIndex = districtHtml.indexOf('class="jm-app-header"');
  const districtTickerIndex = districtHtml.indexOf('class="jm-public-ticker"');
  const districtContentIndex = districtHtml.indexOf('class="jm-public-content"');
  assert.ok(districtTopIndex < districtHeaderIndex && districtHeaderIndex < districtContentIndex && (districtTickerIndex < 0 || districtTickerIndex < districtContentIndex), 'district page preserves shared paid banner and header order while respecting admin-controlled ticker visibility and placement');

  const directoryApi = await fetch(base + '/directory');
  const directoryPayload = await directoryApi.json() as any;
  assert.equal(directoryApi.status, 200);
  assert.equal(directoryPayload.totals.districts, 1);
  assert.ok(directoryPayload.districts.some((item: any) => item.href === '/jobs/district/lahore' && item.count === 3));

  const islamabad = await fetch(base + '/public-province/islamabad-capital-territory');
  const islamabadHtml = await islamabad.text();
  assert.equal(islamabad.status, 200);
  assert.match(islamabadHtml, /Latest Jobs in Islamabad Capital Territory, Pakistan/);
  assert.equal(islamabad.headers.get('x-robots-tag'), 'noindex,follow', 'a province page with fewer than three jobs stays noindex');

  const sindh = await fetch(base + '/public-province/sindh');
  assert.equal(sindh.status, 200);
  assert.equal(sindh.headers.get('x-robots-tag'), 'noindex,follow');

  const kpkAlias = await fetch(base + '/public-province/kpk');
  assert.equal(kpkAlias.status, 200, 'KPK alias resolves to the canonical province');
  assert.equal(kpkAlias.headers.get('x-robots-tag'), 'noindex,follow');

  const discovery = await fetch(base + '/public-discovery');
  const discoveryHtml = await discovery.text();
  assert.equal(discovery.status, 200);
  assert.match(discoveryHtml, /Explore Jobs/);
  assert.match(discoveryHtml, /@media/, 'job directory has responsive shared styling');
  assert.match(discoveryHtml, /Jobs by Category/);
  assert.match(discoveryHtml, /Jobs by Province/);
  assert.match(discoveryHtml, /Jobs by District/);
  assert.ok(discoveryHtml.includes('/jobs/district/lahore'), 'district pages with at least three active jobs are linked in the SEO directory');
  assert.match(discoveryHtml, /schema.org/);
  assert.match(discoveryHtml, /CollectionPage/);
  assert.match(discoveryHtml, /og:type/);
  assert.ok(discoveryHtml.includes('/jobs/city/lahore'));
  assert.ok(!discoveryHtml.includes('/jobs/city/karachi'), 'city pages with fewer than three jobs are not promoted in the SEO directory');
  assert.ok(!discoveryHtml.includes('/jobs/category/government'), 'category pages with fewer than three jobs are not promoted in the SEO directory');

  const sitemap = await fetch(base + '/sitemap.xml');
  const sitemapIndex = await sitemap.text();
  assert.equal(sitemap.status, 200);
  assert.match(sitemapIndex, /<sitemapindex/);
  const childSitemap = await fetch(base + '/sitemap-1.xml');
  const xml = await childSitemap.text();
  assert.equal(childSitemap.status, 200);
  assert.match(xml, /<urlset/);
  assert.match(xml, /\/jobs\/province\/punjab/);
  assert.match(xml, /\/jobs\/district\/lahore/);
  assert.doesNotMatch(xml, /\/jobs\/province\/sindh/);
  assert.doesNotMatch(xml, /\/jobs\/province\/khyber-pakhtunkhwa/);
  console.log('SEO province and district route and sitemap tests passed.');
} finally {
  server.close();
  JobRepository.getAll = originalGetAll;
  PricingRepository.getResilientReadOnlyConfig = originalPricing;
}
