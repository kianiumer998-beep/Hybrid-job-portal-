import assert from 'node:assert/strict';
import express from 'express';
import { createServer, Server } from 'node:http';
import { JobRepository } from '../db/repositories/JobRepository';
import { PricingRepository } from '../db/repositories/PricingRepository';
import { seoRouter } from '../routes/seoRoutes';

const future = '2099-12-31';
const jobs = [
  { id: 'ph-1', slug: 'project-officer-manila', title: 'Project Officer', company: 'Global Aid', city: 'Manila', district: 'Metro Manila', country: 'PH', region: 'Philippines', jobCategory: 'International Humanitarian Operations', status: 'Approved', description: 'Current programme vacancy with responsibilities and application instructions.', deadlineDate: future },
  { id: 'ph-2', slug: 'finance-officer-manila', title: 'Finance Officer', company: 'Global Aid', city: 'Manila', district: 'Metro Manila', country: 'PH', region: 'Philippines', jobCategory: 'International Humanitarian Operations', status: 'Approved', description: 'Current finance vacancy with responsibilities and application instructions.', deadlineDate: future },
  { id: 'ph-3', slug: 'analyst-makati', title: 'Analyst', company: 'Global Aid', city: 'Makati', country: 'PH', region: 'Philippines', jobCategory: 'International Humanitarian Operations', status: 'Approved', description: 'Current analyst vacancy with responsibilities and application instructions.', deadlineDate: future },
  { id: 'ph-conflict', slug: 'project-officer-manila-conflict', title: 'International Project Officer', company: 'Global Aid', city: 'Manila', province: 'Metro Manila', country: 'PH', addressCountry: 'PK', region: 'Pakistan', status: 'Approved', description: 'International vacancy with an outdated legacy address country.', deadlineDate: future },
  { id: 'pk-1', slug: 'teacher-lahore-1', title: 'Teacher', company: 'Local School', city: 'Lahore', province: 'Punjab', status: 'Approved', description: 'Current teaching vacancy.', deadlineDate: future },
  { id: 'pk-2', slug: 'teacher-lahore-2', title: 'Teacher', company: 'Local School', city: 'Lahore', province: 'Punjab', status: 'Approved', description: 'Current teaching vacancy.', deadlineDate: future },
  { id: 'pk-3', slug: 'teacher-lahore-3', title: 'Teacher', company: 'Local School', city: 'Lahore', province: 'Punjab', status: 'Approved', description: 'Current teaching vacancy.', deadlineDate: future },
  { id: 'ci-1', slug: 'officer-abidjan-1', title: 'Officer', company: 'West Africa Org', city: 'Abidjan', country: 'CI', region: 'Côte d’Ivoire', status: 'Approved', description: 'Current officer vacancy.', deadlineDate: future },
  { id: 'ci-2', slug: 'officer-abidjan-2', title: 'Officer', company: 'West Africa Org', city: 'Abidjan', country: 'CI', region: 'Côte d’Ivoire', status: 'Approved', description: 'Current officer vacancy.', deadlineDate: future },
  { id: 'ci-3', slug: 'officer-abidjan-3', title: 'Officer', company: 'West Africa Org', city: 'Abidjan', country: 'CI', region: 'Côte d’Ivoire', status: 'Approved', description: 'Current officer vacancy.', deadlineDate: future },
  { id: 'in-1', slug: 'engineer-amritsar', title: 'Engineer', company: 'India Works', city: 'Amritsar', district: 'Amritsar', province: 'Punjab', country: 'IN', region: 'India', status: 'Approved', description: 'Current engineering vacancy.', deadlineDate: future },
  { id: 'in-2', slug: 'public-officer-amritsar', title: 'Public Officer', company: 'India Works', city: 'Amritsar', district: 'Amritsar', province: 'Punjab', country: 'IN', region: 'India', jobCategory: 'Government Sector', isGovtJob: true, govtScale: 'BPS-17', status: 'Approved', description: 'Current public sector vacancy.', deadlineDate: future },
  { id: 'in-3', slug: 'public-analyst-amritsar', title: 'Public Analyst', company: 'India Works', city: 'Amritsar', district: 'Amritsar', province: 'Punjab', country: 'IN', region: 'India', jobCategory: 'Government Sector', isGovtJob: true, govtScale: 'BPS-17', status: 'Approved', description: 'Current public sector vacancy.', deadlineDate: future },
  { id: 'pending-ph', slug: 'pending-ph-role', title: 'Pending role', company: 'Global Aid', city: 'Manila', district: 'Metro Manila', country: 'PH', region: 'Philippines', status: 'Pending', description: 'Not public.', deadlineDate: future }
];

const originalGetAll = JobRepository.getAll;
const originalPricingRead = PricingRepository.getResilientReadOnlyConfig;
const originalBase = process.env.SITE_BASE_URL;
PricingRepository.getResilientReadOnlyConfig = async () => ({ pricing: { earlyAccess: { enabled: false } }, degraded: false, source: 'authoritative' } as any);
JobRepository.getAll = async () => ({ jobs, total: jobs.length, page: 1, limit: 1000 } as any);

const app = express();
app.use('/', seoRouter);
const server: Server = createServer(app);
await new Promise<void>(resolve => server.listen(0, resolve));
const address = server.address() as { port: number };
process.env.SITE_BASE_URL = 'http://127.0.0.1:' + address.port;
const base = 'http://127.0.0.1:' + address.port;

try {
  const response = await fetch(base + '/public-country/philippines');
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /Latest Jobs in Philippines/);
  assert.match(html, /Manila/);
  assert.doesNotMatch(html, /in Philippines, Philippines/);
  assert.doesNotMatch(html, /Pending role/);
  assert.match(html, /International Project Officer/, 'admin-edited Philippines country takes precedence over stale Pakistan address metadata');
  const pakistan = await fetch(base + '/public-country/pakistan');
  const pakistanHtml = await pakistan.text();
  assert.equal(pakistan.status, 200);
  assert.doesNotMatch(pakistanHtml, /International Project Officer/, 'stale addressCountry must not leak an international vacancy onto Pakistan country pages');
  assert.match(html, /rel="canonical" href="http:\/\/127\.0\.0\.1:\d+\/jobs\/country\/philippines"/);

  const unknown = await fetch(base + '/public-country/atlantis');
  assert.equal(unknown.status, 404);

  const directoryResponse = await fetch(base + '/directory');
  const directoryPayload = await directoryResponse.json() as any;
  assert.equal(directoryResponse.status, 200);
  assert.ok(directoryPayload.countries.some((item: any) => item.href === '/jobs/country/philippines'));
  assert.ok(directoryPayload.countries.some((item: any) => item.href === '/jobs/country/pakistan'));
  assert.ok(directoryPayload.countries.some((item: any) => item.href === '/jobs/country/india'), 'international country pages are listed when they have enough live jobs');
  const customInternationalCategory = directoryPayload.categories.find((item: any) => item.href === '/jobs/category/international-humanitarian-operations');
  assert.ok(customInternationalCategory, 'admin-defined international category is discoverable');
  assert.doesNotMatch(customInternationalCategory.label, /Pakistan/i, 'custom international categories are not incorrectly forced into Pakistan');
  assert.ok(!directoryPayload.categories.some((item: any) => item.href === '/jobs/category/government'), 'Pakistan-only Government category page excludes foreign government vacancies');
  assert.ok(directoryPayload.cities.some((item: any) => item.href === '/jobs/city/lahore'));
  assert.ok(!directoryPayload.cities.some((item: any) => item.href === '/jobs/city/manila' || item.href === '/jobs/city/amritsar'), 'Pakistan city pages exclude foreign city names');
  assert.equal(directoryPayload.provinces.find((item: any) => item.href === '/jobs/province/punjab')?.count, 3, 'foreign Punjab jobs are not added to Pakistan province counts');

  const discoveryResponse = await fetch(base + '/public-discovery');
  const discoveryHtml = await discoveryResponse.text();
  assert.equal(discoveryResponse.status, 200);
  assert.match(discoveryHtml, /Jobs by Country/);
  assert.match(discoveryHtml, /href="\/jobs\/country\/philippines"/);

  const sitemap = await fetch(base + '/sitemap.xml');
  const indexXml = await sitemap.text();
  const firstChildUrl = indexXml.match(/<loc>(.*?)<\/loc>/)?.[1];
  assert.ok(firstChildUrl);
  const child = await fetch(firstChildUrl!);
  const childXml = await child.text();
  assert.match(childXml, /\/jobs\/country\/philippines/);
  assert.match(childXml, /\/jobs\/country\/pakistan/);
  assert.doesNotMatch(childXml, /\/jobs\/country\/atlantis/);
  assert.doesNotMatch(childXml, /\/jobs\/city\/manila/);
  assert.doesNotMatch(childXml, /\/jobs\/city\/amritsar/);
  assert.doesNotMatch(childXml, /\/jobs\/district\/metro-manila/);
  assert.doesNotMatch(childXml, /\/jobs\/district\/amritsar/);
  assert.match(childXml, /\/career-guidance\/international-job-search-checklist/);
  assert.match(childXml, /\/career-guidance\/remote-job-country-eligibility/);
} finally {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  JobRepository.getAll = originalGetAll;
  PricingRepository.getResilientReadOnlyConfig = originalPricingRead;
  if (originalBase === undefined) delete process.env.SITE_BASE_URL;
  else process.env.SITE_BASE_URL = originalBase;
}
console.log('International country SEO route and sitemap tests passed.');
