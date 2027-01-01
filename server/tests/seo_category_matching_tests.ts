import assert from 'node:assert/strict';
import { matchesSeoCategory } from '../../src/shared/seoCategoryMatching';

const ngoFixtures = [
  { title: 'Programme Officer', company: 'Local NGO Network' },
  { title: 'Community Coordinator', company: 'ABC Non-Governmental Organization' },
  { title: 'Project Assistant', company: 'Helping Hands Charity' },
  { title: 'Finance Officer', jobCategory: 'Non-profit Organization' }
];
for (const job of ngoFixtures) assert.equal(matchesSeoCategory(job, 'ngo'), true, 'NGO/non-profit wording should match the NGO category');

const unFixtures = [
  { title: 'Programme Analyst', company: 'UNDP' },
  { title: 'Education Officer', company: 'UNICEF' },
  { title: 'Protection Associate', company: 'UNHCR' },
  { title: 'Field Monitor', company: 'WFP' },
  { title: 'Health Specialist', company: 'World Health Organization' },
  { title: 'Programme Officer', company: 'United Nations' }
];
for (const job of unFixtures) assert.equal(matchesSeoCategory(job, 'un'), true, 'UN agency names and acronyms should match the UN category');

assert.equal(matchesSeoCategory({ title: 'Accountant', company: 'Sunrise Traders' }, 'un'), false, 'UN acronym matching must not match inside unrelated words');
assert.equal(matchesSeoCategory({ title: 'Specialist BPS-17', company: 'Asian Development Bank', jobCategory: 'Development Sector' }, 'government'), false, 'BPS text alone must not classify an international development role as a government vacancy');
assert.equal(matchesSeoCategory({ title: 'Specialist BPS-17', company: 'Public Department', govtScale: 'BPS-17' }, 'government'), true, 'an explicit government scale field remains authoritative');
assert.equal(matchesSeoCategory({ title: 'Project Officer', company: 'Private Employer', jobCategory: 'Private Corporate', govtScale: 'BPS-17', isGovtJob: true }, 'government'), false, 'admin-selected Private category overrides stale scraped government metadata');
assert.equal(matchesSeoCategory({ title: 'Project Officer', company: 'Private Employer', jobCategory: 'Private Corporate', govtScale: 'BPS-17', isGovtJob: true }, 'private'), true, 'admin-selected Private category remains visible in the private category');
assert.equal(matchesSeoCategory({ title: 'Officer', company: 'Public Department', jobCategory: 'Government Sector' }, 'government'), true, 'admin-selected Government category remains authoritative');
assert.equal(matchesSeoCategory({ title: 'Programme Officer BPS-17', company: 'Development NGO', jobCategory: 'Development Sector', isGovtJob: true, govtScale: 'BPS-17', metadata: { manuallyCorrectedFields: ['jobCategory'] } }, 'government'), false, 'admin-edited Development category overrides stale scraper government flags and scale');
assert.equal(matchesSeoCategory({ title: 'Programme Officer BPS-17', company: 'Development NGO', jobCategory: 'Development Sector', isGovtJob: true, govtScale: 'BPS-17', metadata: { manuallyCorrectedFields: ['jobCategory'] } }, 'private'), false, 'admin-edited Development category is not reclassified as private from stale flags');
assert.equal(matchesSeoCategory({ title: 'Project Officer', company: 'International NGO', jobCategory: 'International Remote', isGovtJob: true, govtScale: 'BPS-17' }, 'government'), false, 'known admin-selected International Remote category overrides stale government flags');
assert.equal(matchesSeoCategory({ title: 'NGO', company: 'Private Company' }, 'ngo'), true, 'standalone NGO wording should match');
assert.equal(matchesSeoCategory({ title: 'Developer', company: 'Private Company' }, 'ngo'), false);
console.log('SEO NGO and UN category matching tests passed.');