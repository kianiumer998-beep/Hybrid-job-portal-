import assert from 'node:assert/strict';
import express from 'express';
import { createServer, Server } from 'node:http';
import { JobRepository } from '../db/repositories/JobRepository';
import { PricingRepository } from '../db/repositories/PricingRepository';
import { extendedSeoRouter } from '../routes/extendedSeoRoutes';

const future = '2099-12-31T23:59:00.000Z';
const fixtures = [
  { id: 'emp-1', slug: 'hr-officer-lahore', title: 'HR Officer', company: 'Example Pakistan Ltd', companyWebsite: 'https://example.com', city: 'Lahore', status: 'Approved', deadlineDate: future, description: 'A genuine published HR vacancy.' },
  { id: 'emp-2', slug: 'finance-officer-lahore', title: 'Finance Officer', company: 'Example Pakistan Ltd', companyWebsite: 'https://example.com', city: 'Lahore', status: 'Approved', deadlineDate: future, description: 'A genuine published finance vacancy.' },
  { id: 'emp-3', slug: 'it-officer-islamabad', title: 'IT Officer', company: 'Example Pakistan Ltd', companyWebsite: 'https://example.com', city: 'Islamabad', status: 'Approved', deadlineDate: future, description: 'A genuine published IT vacancy.' },
  { id: 'emp-4', slug: 'assistant-pending', title: 'Private Pending Role', company: 'Example Pakistan Ltd', status: 'Pending', deadlineDate: future },
  { id: 'thin-1', slug: 'single-role', title: 'Single Role', company: 'Thin Employer', status: 'Approved', deadlineDate: future }
];

const originalGetAll = JobRepository.getAll;
const originalPricingRead = PricingRepository.getResilientReadOnlyConfig;
PricingRepository.getResilientReadOnlyConfig = async () => ({ pricing: { earlyAccess: { enabled: false } }, degraded: false, source: 'authoritative' } as any);
JobRepository.getAll = async () => ({ jobs: fixtures, total: fixtures.length, page: 1, limit: 1000 } as any);

const app = express();
app.use('/api/seo', extendedSeoRouter);
const server: Server = createServer(app);
await new Promise<void>(resolve => server.listen(0, resolve));
const address = server.address() as { port: number };
const base = 'http://127.0.0.1:' + address.port + '/api/seo';

try {
  const index = await fetch(base + '/public-career-guidance');
  const indexHtml = await index.text();
  assert.equal(index.status, 200);
  assert.match(indexHtml, /Career Guidance/);
  assert.match(indexHtml, /Career Guidance for Pakistan &amp; Global Job Seekers \| CV, Jobs &amp; Interview Guides/);
  assert.match(indexHtml, /name="description" content="Free career guidance for Pakistan and global job seekers/);
  assert.match(indexHtml, /CollectionPage/);
  assert.match(indexHtml, /og:type/);
  assert.match(indexHtml, /name="twitter:card" content="summary"/, 'career guidance includes a social preview card in initial HTML');
  assert.match(indexHtml, /Career Guidance for Pakistan &amp; Global Job Seekers \| CV, Jobs &amp; Interview Guides/, 'career guidance exposes its purpose-specific SEO title before JavaScript');
  assert.match(indexHtml, /name="description" content="Free career guidance for Pakistan and global job seekers/, 'career guidance exposes its description before JavaScript');
  const indexSchemaMatch = indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(indexSchemaMatch, 'career guidance emits structured data in initial HTML');
  const indexSchema = JSON.parse(indexSchemaMatch[1]);
  const collectionPage = indexSchema['@graph'].find((entry: any) => entry['@type'] === 'CollectionPage');
  const breadcrumb = indexSchema['@graph'].find((entry: any) => entry['@type'] === 'BreadcrumbList');
  assert.equal(collectionPage.mainEntity.numberOfItems, 8, 'career guidance structured data lists all eight visible guide cards');
  assert.equal(breadcrumb.itemListElement.length, 2, 'career guidance structured data includes its breadcrumb path');
  assert.match(indexHtml, /class="jm-app-header"/, 'career guidance uses the shared app navigation header');
  assert.ok(indexHtml.indexOf('jm-public-top-slot') < indexHtml.indexOf('jm-app-header') && indexHtml.indexOf('jm-app-header') < indexHtml.indexOf('jm-public-content'), 'career guidance renders top placements, shared navigation and page content in the correct order');
  assert.match(indexHtml, /class="jm-app-brand"/, 'career guidance keeps the branded home link');
  assert.match(indexHtml, /href="\/career-guidance" aria-current="page">Career Guidance &amp; Free Guides/, 'career guidance is marked as the active navigation destination');
  assert.match(indexHtml, /href="\/job-discovery">Explore Job Directory/, 'career guidance links back to the public job directory');
  assert.match(indexHtml, /Quick Navigation/, 'career guidance link is grouped in the shared public menu');
  assert.match(indexHtml, /Career Guidance &amp; Free Guides/, 'guest menu includes the career guidance destination');
  assert.match(indexHtml, /Explore Job Directory/, 'public menu exposes the job directory destination');
  assert.match(indexHtml, /color:#6ee7b7/, 'career content links use the high-contrast emerald theme');
  assert.match(indexHtml, /how-to-find-jobs-in-pakistan/);
  assert.ok(indexHtml.includes('international-job-search-checklist'), 'career guidance includes the international job-search guide');
  assert.ok(indexHtml.includes('remote-job-country-eligibility'), 'career guidance includes the remote country-eligibility guide');
  assert.match(indexHtml, /@media/, 'career guide index includes mobile responsive styling');
  assert.ok(indexHtml.includes('history.scrollRestoration="manual"'), 'career guidance starts at the top after navigation');

  const guideData = await fetch(base + '/career-guide/cv-writing-checklist');
  const guideDataPayload = await guideData.json() as any;
  assert.equal(guideData.status, 200, 'the shared React guide view receives canonical server-side guide content');
  assert.equal(guideDataPayload.guide.slug, 'cv-writing-checklist');
  assert.equal(guideDataPayload.guide.categoryLinks[0].href, '/jobs');

  const guide = await fetch(base + '/public-career-guidance/cv-writing-checklist');
  const guideHtml = await guide.text();
  assert.equal(guide.status, 200);
  assert.match(guideHtml, /<h1>CV Writing Checklist/);
  assert.match(guideHtml, /og:type" content="article/);
  assert.match(guideHtml, /name="twitter:card"/);
  assert.match(guideHtml, /class="jm-app-header"/, 'individual career guides use the shared app navigation header');
  assert.match(guideHtml, /class="jm-app-actions"/, 'individual career guides expose the responsive app navigation controls');
  assert.match(guideHtml, /jm-public-ticker/, 'individual career guides preserve the shared sponsored ticker');
  assert.ok(guideHtml.indexOf('jm-public-top-slot') < guideHtml.indexOf('jm-app-header') && guideHtml.indexOf('jm-app-header') < guideHtml.indexOf('jm-public-content'), 'individual guide pages keep the shared ad, header and content order');
  assert.match(guideHtml, /aria-current="page">Career Guidance &amp; Free Guides/, 'individual guides mark the guidance section as active');
  assert.match(guideHtml, /@media/);
  assert.ok(guideHtml.includes('history.scrollRestoration="manual"'));
  assert.match(guideHtml, /CV Writing Checklist for Job Applications/);
  assert.match(guideHtml, /schema.org/);
  assert.match(guideHtml, /rel="canonical"/);
  assert.match(guideHtml, /jobs\/category\/private/);

  const internationalGuideData = await fetch(base + '/career-guide/international-job-search-checklist');
  const internationalGuidePayload = await internationalGuideData.json() as any;
  assert.equal(internationalGuideData.status, 200);
  assert.equal(internationalGuidePayload.guide.slug, 'international-job-search-checklist');
  assert.ok(internationalGuidePayload.guide.sections.some((section: any) => section.heading === 'Check whether the role accepts applicants in your country'));

  const internationalGuide = await fetch(base + '/public-career-guidance/international-job-search-checklist');
  const internationalGuideHtml = await internationalGuide.text();
  assert.equal(internationalGuide.status, 200);
  assert.match(internationalGuideHtml, /How to Search and Apply for Jobs in Other Countries/);
  assert.match(internationalGuideHtml, /work authorization/);
  assert.match(internationalGuideHtml, /official careers website/);

  const remoteGuideData = await fetch(base + '/career-guide/remote-job-country-eligibility');
  const remoteGuidePayload = await remoteGuideData.json() as any;
  assert.equal(remoteGuideData.status, 200);
  assert.equal(remoteGuidePayload.guide.slug, 'remote-job-country-eligibility');

  const remoteGuide = await fetch(base + '/public-career-guidance/remote-job-country-eligibility');
  const remoteGuideHtml = await remoteGuide.text();
  assert.equal(remoteGuide.status, 200);
  assert.match(remoteGuideHtml, /Remote Jobs: Country Eligibility and Work Arrangements/);
  assert.match(remoteGuideHtml, /Remote does not always mean worldwide/);

  const missingGuide = await fetch(base + '/public-career-guidance/not-a-real-guide');
  assert.equal(missingGuide.status, 404);
  assert.equal(missingGuide.headers.get('x-robots-tag'), 'noindex,follow');

  const employer = await fetch(base + '/public-employer/example-pakistan-ltd');
  const employerHtml = await employer.text();
  assert.equal(employer.status, 200);
  assert.match(employerHtml, /Jobs at Example Pakistan Ltd in Pakistan/);
  assert.match(employerHtml, /og:type" content="website/);
  assert.match(employerHtml, /name="description" content="Browse 3 current approved job listings/);
  assert.match(employerHtml, /https:\/\/example.com/);
  assert.match(employerHtml, /\/jobs\/hr-officer-lahore/);
  assert.doesNotMatch(employerHtml, /Private Pending Role/);

  const thinEmployer = await fetch(base + '/public-employer/thin-employer');
  const thinEmployerHtml = await thinEmployer.text();
  assert.equal(thinEmployer.status, 200, 'Thin employer pages remain available for users');
  assert.equal(thinEmployer.headers.get('x-robots-tag'), 'noindex,follow', 'Thin employer pages must not be indexed');
  assert.match(thinEmployerHtml, /<meta name="robots" content="noindex,follow/);
} finally {
  server.close();
  JobRepository.getAll = originalGetAll;
  PricingRepository.getResilientReadOnlyConfig = originalPricingRead;
}
console.log('Extended SEO route tests passed.');
