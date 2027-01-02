import assert from 'node:assert/strict';
import { buildSeoLandingContent, inferSeoLocationCountry } from '../services/seoLandingContent';

const manilaJobs = [
  { title: 'Project Officer', company: 'Example International', city: 'Manila', region: 'Philippines', status: 'Approved' },
  { title: 'Finance Specialist', company: 'Example International', city: 'Manila', region: 'Philippines', status: 'Approved' },
  { title: 'Programme Associate', company: 'Example International', city: 'Manila', region: 'Philippines', status: 'Approved' }
];

assert.equal(inferSeoLocationCountry(manilaJobs), 'Philippines');
assert.equal(inferSeoLocationCountry([
  { title: 'Analyst', company: 'International Employer', city: 'Manila', country: 'PH', region: 'Pakistan', status: 'Approved' }
]), 'Philippines', 'explicit job country is not confused by a stale region field');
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

const multiCountryRemoteJobs = [
  { title: 'Remote Developer', company: 'Global Employer', city: 'Remote', jobType: 'Remote', applicantLocationRequirements: [{ '@type': 'Country', name: 'Pakistan' }, { '@type': 'Country', name: 'Philippines' }] },
  { title: 'Remote Analyst', company: 'Global Employer', city: 'Remote', jobType: 'Remote', applicantLocationRequirements: [{ '@type': 'Country', name: 'Pakistan' }, { '@type': 'Country', name: 'Philippines' }] }
];
assert.equal(inferSeoLocationCountry(multiCountryRemoteJobs), '', 'a multi-country remote listing does not get a false single-country label');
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

const philippinesCountry = buildSeoLandingContent({
  kind: 'country',
  title: 'Latest Jobs in Philippines',
  description: 'Current jobs in Philippines.',
  keyword: 'Philippines jobs',
  jobs: manilaJobs
});
assert.match(philippinesCountry.metaDescription, /in Philippines on JobMarkaz/);
assert.doesNotMatch(philippinesCountry.metaDescription, /Philippines, Philippines/);

const globalCategory = buildSeoLandingContent({
  kind: 'category',
  title: 'United Nations and International Organization Jobs',
  description: 'International organization jobs.',
  keyword: 'United Nations jobs',
  jobs: manilaJobs
});
assert.match(globalCategory.metaDescription, /across available locations/);
assert.doesNotMatch(globalCategory.metaDescription, /in Pakistan/);

const pakistanCategory = buildSeoLandingContent({
  kind: 'category',
  title: 'Government Jobs in Pakistan',
  description: 'Government jobs in Pakistan.',
  keyword: 'Government Jobs in Pakistan',
  jobs: pakistanJobs
});
assert.match(pakistanCategory.metaDescription, /in Pakistan on JobMarkaz/);

console.log('SEO location-country description tests passed.');

const provinceCoverage = buildSeoLandingContent({
  kind: 'province', title: 'Jobs in Punjab', description: 'Punjab jobs',
  keyword: 'Punjab jobs', jobs: [
    { title: 'Teacher', company: 'School', city: 'Lahore', district: 'Lahore', country: 'Pakistan' },
    { title: 'Officer', company: 'Department', city: 'Rawalpindi', district: 'Rawalpindi', country: 'PK' }
  ]
});
assert.ok(provinceCoverage.paragraphs.some(p => p.includes('Cities represented') && p.includes('Lahore') && p.includes('Rawalpindi')));
assert.ok(provinceCoverage.paragraphs.some(p => p.includes('Districts recorded')));
assert.ok(!manila.paragraphs.some(p => p.includes('domicile requirements')));

assert.ok(philippinesCountry.paragraphs.some(p => p.includes('does not imply visa sponsorship')));
assert.ok(!manila.paragraphs.some(p => p.includes('does not imply visa sponsorship')));
const emptyCountry = buildSeoLandingContent({ kind: 'country', title: 'Jobs', description: '', keyword: 'Jobs', jobs: [] });
assert.ok(!emptyCountry.paragraphs.some(p => p.includes('does not imply visa sponsorship')));

assert.equal(inferSeoLocationCountry([{ country: 'PK' }, { country: 'Global' }]), '', 'unknown or global records must not inherit a single country');
assert.equal(inferSeoLocationCountry([{ country: 'PK' }, {}]), '', 'missing country must not inherit another record country');
assert.equal(inferSeoLocationCountry([{ country: 'PK' }, { country: 'Pakistan' }]), 'Pakistan');

const mixedLocation = buildSeoLandingContent({
  kind: 'province', title: 'Jobs in Punjab', description: '', keyword: 'Punjab jobs',
  jobs: [{ title: 'Officer', city: 'Khyber Pakhtunkhwa', province: 'Punjab', country: 'PK' },
         { title: 'Teacher', city: 'Lahore', province: 'Punjab', country: 'PK' }]
});
assert.ok(mixedLocation.paragraphs.some(p => p.includes('Cities represented') && p.includes('Lahore')));
assert.ok(!mixedLocation.paragraphs.some(p => p.includes('Cities represented') && p.includes('Khyber Pakhtunkhwa')));
assert.ok(!mixedLocation.paragraphs.some(p => p.includes('Locations represented') && p.includes('Khyber Pakhtunkhwa')));
