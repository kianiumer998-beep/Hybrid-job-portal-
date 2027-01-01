import assert from 'node:assert/strict';
import { buildSeoLandingContent, inferSeoLocationCountry } from '../services/seoLandingContent';

const manilaJobs = [
  { title: 'Project Officer', company: 'Example International', city: 'Manila', region: 'Philippines', status: 'Approved' },
  { title: 'Finance Specialist', company: 'Example International', city: 'Manila', region: 'Philippines', status: 'Approved' },
  { title: 'Programme Associate', company: 'Example International', city: 'Manila', region: 'Philippines', status: 'Approved' }
];

assert.equal(inferSeoLocationCountry(manilaJobs), 'Philippines');
const manila = buildSeoLandingContent({
  kind: 'city',
  title: 'Latest Jobs in Manila',
  description: 'Current jobs in Manila.',
  keyword: 'Manila jobs',
  jobs: manilaJobs
});
assert.match(manila.metaDescription, /Manila, Philippines/);
assert.doesNotMatch(manila.metaDescription, /Pakistan/);
assert.ok(manila.metaDescription.length <= 160);
assert.ok(manila.paragraphs[0].includes('Manila jobs, Philippines'));

const pakistanJobs = [
  { title: 'Teacher', company: 'Public School', city: 'Lahore', country: 'PK' },
  { title: 'Lecturer', company: 'College', city: 'Lahore', country: 'Pakistan' },
  { title: 'Officer', company: 'Department', city: 'Lahore', country: 'Pakistan' }
];
const lahore = buildSeoLandingContent({
  kind: 'city',
  title: 'Latest Jobs in Lahore',
  description: 'Current jobs in Lahore.',
  keyword: 'Lahore jobs',
  jobs: pakistanJobs
});
assert.match(lahore.metaDescription, /Lahore, Pakistan/);
assert.doesNotMatch(lahore.metaDescription, /undefined|null/);

const mixedCountryJobs = [
  { title: 'Remote Developer', company: 'A', city: 'Remote', country: 'Pakistan' },
  { title: 'Remote Analyst', company: 'B', city: 'Remote', country: 'United Kingdom' },
  { title: 'Remote Designer', company: 'C', city: 'Remote', region: 'Global' }
];
assert.equal(inferSeoLocationCountry(mixedCountryJobs), '');
const mixed = buildSeoLandingContent({
  kind: 'city',
  title: 'Latest Jobs in Remote',
  description: 'Remote jobs.',
  keyword: 'Remote jobs',
  jobs: mixedCountryJobs
});
assert.doesNotMatch(mixed.metaDescription, /, Pakistan on JobMarkaz/);

const overseasDistrict = buildSeoLandingContent({
  kind: 'district',
  title: 'Jobs in Makati District',
  description: 'Current jobs in Makati.',
  keyword: 'Makati district jobs',
  jobs: manilaJobs
});
assert.match(overseasDistrict.metaDescription, /Makati district, Philippines/);

console.log('SEO location-country description tests passed.');
