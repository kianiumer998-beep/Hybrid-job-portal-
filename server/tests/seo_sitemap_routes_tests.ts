import assert from 'node:assert/strict';
import express from 'express';
import { createServer, Server } from 'node:http';
import { JobRepository } from '../db/repositories/JobRepository';
import { PricingRepository } from '../db/repositories/PricingRepository';
import { seoRouter } from '../routes/seoRoutes';

const jobs = [
  { id: 'sitemap-1', slug: 'hr-officer-lahore', title: 'HR Officer', company: 'Example Pakistan Ltd', city: 'Lahore', district: 'Lahore', province: 'Punjab', region: 'Pakistan', status: 'Approved', description: 'Current HR vacancy', deadlineDate: '2099-12-31' },
  { id: 'sitemap-2', slug: 'finance-officer-lahore', title: 'Finance Officer', company: 'Example Pakistan Ltd', city: 'Lahore', district: 'Lahore', province: 'Punjab', region: 'Pakistan', status: 'Approved', description: 'Current finance vacancy', deadlineDate: '2099-12-31' },
  { id: 'sitemap-3', slug: 'it-officer-lahore', title: 'IT Officer', company: 'Example Pakistan Ltd', city: 'Lahore', district: 'Lahore', province: 'Punjab', region: 'Pakistan', status: 'Approved', description: 'Current IT vacancy', deadlineDate: '2099-12-31' },
  { id: 'sitemap-4', slug: 'hr-officer-lahore', title: 'Duplicate URL record', company: 'Example Pakistan Ltd', city: 'Lahore', district: 'Lahore', province: 'Punjab', region: 'Pakistan', status: 'Approved', description: 'Duplicate slug fixture', deadlineDate: '2099-12-31' }
];
const originalGetAll = JobRepository.getAll;
const originalPricingRead = PricingRepository.getResilientReadOnlyConfig;
PricingRepository.getResilientReadOnlyConfig = async () => ({ pricing: { earlyAccess: { enabled: false } }, degraded: false, source: 'authoritative' } as any);
JobRepository.getAll = async () => ({ jobs, total: jobs.length, page: 1, limit: 1000 } as any);

const app = express();
app.use('/api/seo', seoRouter);
const server: Server = createServer(app);
await new Promise<void>(resolve => server.listen(0, resolve));
const address = server.address() as { port: number };
const originalSiteBaseUrl = process.env.SITE_BASE_URL;
process.env.SITE_BASE_URL = 'http://127.0.0.1:' + address.port;
const base = 'http://127.0.0.1:' + address.port + '/api/seo';

try {
  const indexResponse = await fetch(base + '/sitemap.xml');
  const indexXml = await indexResponse.text();
  assert.equal(indexResponse.status, 200);
  assert.match(indexResponse.headers.get('content-type') || '', /application\/xml/);
  assert.match(indexXml, /<sitemapindex/);
  assert.match(indexXml, /<loc>http:\/\/127\.0\.0\.1:\d+\/sitemap-1\.xml<\/loc>/);
  assert.ok(indexXml.includes('\n'), 'sitemap index uses real line breaks');

  const childResponse = await fetch(base + '/sitemap-1.xml');
  const childXml = await childResponse.text();
  assert.equal(childResponse.status, 200);
  assert.match(childXml, /<urlset/);
  assert.match(childXml, /\/jobs\/hr-officer-lahore/);
  assert.match(childXml, /\/jobs\/finance-officer-lahore/);
  assert.match(childXml, /\/jobs\/it-officer-lahore/);
  assert.match(childXml, /\/jobs\/city\/lahore/);
  assert.match(childXml, /\/jobs\/province\/punjab/);
  assert.match(childXml, /\/employers\/example-pakistan-ltd/);
  assert.equal((childXml.match(/\/jobs\/hr-officer-lahore/g) || []).length, 1, 'duplicate job slugs produce only one sitemap URL');
  assert.ok(childXml.includes('\n'), 'child sitemap uses real line breaks');

  const missing = await fetch(base + '/sitemap-999.xml');
  assert.equal(missing.status, 404);
  const invalid = await fetch(base + '/sitemap-0.xml');
  assert.equal(invalid.status, 404);
} finally {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  JobRepository.getAll = originalGetAll;
  PricingRepository.getResilientReadOnlyConfig = originalPricingRead;
  if (originalSiteBaseUrl === undefined) delete process.env.SITE_BASE_URL;
  else process.env.SITE_BASE_URL = originalSiteBaseUrl;
}
console.log('SEO sitemap index and child route tests passed.');
