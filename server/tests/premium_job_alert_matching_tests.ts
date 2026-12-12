import assert from 'node:assert/strict';
process.env.IS_TEST = 'true';

async function run() {
const { matchesAlert } = await import('../services/premiumJobAlertService');
const accountantJob = {
  id: 'job-accountant-1',
  title: 'Senior Accountant',
  company: 'Example Ltd',
  jobType: 'On-site',
  country: 'Pakistan',
  province: 'Punjab',
  city: 'Lahore',
  department: 'Accounting & Finance',
  tags: ['Excel', 'QuickBooks'],
  requirements: ['Bachelor degree in Accounting', '3 years experience'],
  experienceLevel: 'Mid'
};

assert.equal(matchesAlert({ keyword: 'accountant', city: 'Lahore', jobType: 'On-site' }, accountantJob), true,
  'legacy keyword, city and job type filters remain supported');
assert.equal(matchesAlert({ city: 'Karachi' }, accountantJob), false,
  'legacy city filter excludes a different city');
assert.equal(matchesAlert({ provinces: ['Sindh', 'Punjab'] }, accountantJob), true,
  'province multi-select matches any selected province');
assert.equal(matchesAlert({ country: 'Pakistan', category: 'accounting' }, accountantJob), true,
  'country and category filters can be combined');
assert.equal(matchesAlert({ profession: 'accountant', skills: ['QuickBooks', 'SAP'] }, accountantJob), true,
  'profession and skill filters match job title and tags');
assert.equal(matchesAlert({ experienceLevel: 'Senior' }, accountantJob), false,
  'experience filter excludes a different experience level');
assert.equal(matchesAlert({ education: 'Bachelor degree' }, accountantJob), true,
  'education filter can match job requirements');
assert.equal(matchesAlert({ city: 'Lahore, Karachi' }, accountantJob), true,
  'comma-separated city values are normalized');
assert.equal(matchesAlert({}, accountantJob), false,
  'an empty alert does not match every job');
assert.equal(matchesAlert({ country: 'UAE' }, accountantJob), false,
  'country mismatch is excluded');

console.log('Premium job alert matching tests passed (10 assertions).');
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
