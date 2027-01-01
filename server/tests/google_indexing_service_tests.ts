import assert from 'node:assert/strict';
import {
  buildGoogleIndexingJobUrl,
  isEligibleGoogleIndexingJob,
  getGoogleIndexingEligibilityReasons,
  getGoogleIndexingRetryDelayMs,
  getGoogleIndexingDailySubmissionLimit,
  normalizeGoogleCountryCode,
  isRemoteGoogleJob,
  getGoogleJobCountryCode,
  getGoogleJobCountryCodes,
  normalizeGoogleJobDeadline
} from '../services/googleIndexingService';

assert.equal(buildGoogleIndexingJobUrl({ id: 'job-1', slug: 'assistant-director-islamabad' }), 'https://jobmarkaz.pk/jobs/assistant-director-islamabad');
assert.equal(buildGoogleIndexingJobUrl({ id: 'legacy-job-2' }), 'https://jobmarkaz.pk/jobs/legacy-job-2');
assert.equal(buildGoogleIndexingJobUrl({}), '');
assert.deepEqual(getGoogleJobCountryCodes({ applicantLocationRequirements: [{ '@type': 'Country', name: 'Pakistan' }, { '@type': 'Country', name: 'Philippines' }] }), ['PK', 'PH']);
assert.deepEqual(getGoogleJobCountryCodes({ country: 'Global', applicantCountries: ['PK', 'PH', 'PK'] }), ['PK', 'PH']);
assert.deepEqual(getGoogleJobCountryCodes({ country: 'PH', region: 'Pakistan' }), ['PH'], 'an explicit country overrides a stale broad region field');
assert.deepEqual(getGoogleJobCountryCodes({ country: 'Philippines', addressCountry: 'PK', region: 'Pakistan' }), ['PH'], 'admin-edited country overrides stale addressCountry and region fields');
assert.deepEqual(getGoogleJobCountryCodes({ country: 'Global', addressCountry: 'PK', region: 'Pakistan', applicantCountries: ['PH', 'IN'] }), ['PH', 'IN'], 'explicit Global uses applicant countries instead of stale Pakistan defaults');
assert.deepEqual(getGoogleJobCountryCodes({ country: '', addressCountry: 'PK', region: 'Pakistan' }), ['PK'], 'legacy addressCountry remains a fallback when primary country is blank');

assert.deepEqual(getGoogleJobCountryCodes({ country: 'Global', region: 'Pakistan', applicantCountries: ['PK', 'PH'] }), ['PK', 'PH'], 'explicit Global does not inherit a stale default Pakistan region when applicant countries are specified');
assert.deepEqual(getGoogleJobCountryCodes({ country: ' ', region: 'Pakistan' }), ['PK'], 'legacy region fallback remains available when the country field is blank');
assert.equal(normalizeGoogleJobDeadline('31-12-2099'), '2099-12-31', 'day-month-year deadline is normalized for JobPosting schema');
assert.equal(normalizeGoogleJobDeadline('31st December 2099'), '2099-12-31', 'ordinal date formats are normalized');
assert.equal(normalizeGoogleJobDeadline('2099-12-31'), '2099-12-31');
assert.equal(normalizeGoogleJobDeadline('31-13-2099'), null, 'invalid calendar dates are not emitted');
assert.equal(normalizeGoogleJobDeadline('not-a-date'), null);
const validJob = { id: '1', slug: 'valid-job', status: 'Approved', title: 'Project Officer', company: 'Example Organization', description: 'A current vacancy with responsibilities, eligibility requirements and application instructions.', datePosted: '2026-12-20T00:00:00.000Z', city: 'Islamabad', province: 'ICT', region: 'Pakistan' };
assert.equal(isEligibleGoogleIndexingJob(validJob), true);
const multiCountryRemoteJob = {
  id: 'remote-global-1',
  slug: 'remote-global-project-officer',
  status: 'Approved',
  title: 'Remote Project Officer',
  company: 'Global Employer',
  description: 'A remote role open to applicants in Pakistan and the Philippines.',
  jobType: 'Remote',
  datePosted: '2026-12-20T00:00:00.000Z',
  applicantLocationRequirements: [
    { '@type': 'Country', name: 'Pakistan' },
    { '@type': 'Country', name: 'Philippines' }
  ]
};
assert.equal(isEligibleGoogleIndexingJob(multiCountryRemoteJob), true, 'remote jobs with multiple valid applicant countries are eligible for Google indexing');
assert.deepEqual(getGoogleIndexingEligibilityReasons(multiCountryRemoteJob), []);
assert.equal(normalizeGoogleCountryCode('Pakistan'), 'PK');
assert.equal(normalizeGoogleCountryCode('pk'), 'PK');
assert.equal(normalizeGoogleCountryCode('United Kingdom'), 'GB');
assert.equal(normalizeGoogleCountryCode('UK'), 'GB', 'common UK alias is accepted without treating it as an ISO alpha-2 code');
assert.equal(normalizeGoogleCountryCode('UAE'), 'AE', 'UAE alias resolves to United Arab Emirates');
assert.equal(normalizeGoogleCountryCode('USA'), 'US', 'USA alias resolves to United States');
assert.equal(normalizeGoogleCountryCode('KSA'), 'SA', 'KSA alias resolves to Saudi Arabia');
assert.equal(normalizeGoogleCountryCode('GLD'), 'GL', 'Greenland picker alias resolves to ISO code GL');
assert.equal(normalizeGoogleCountryCode('Åland Islands'), 'AX', 'ICU country display names cover ISO-listed territories');
assert.equal(normalizeGoogleCountryCode('Côte d’Ivoire'), 'CI', 'accented country names normalize consistently');
assert.equal(normalizeGoogleCountryCode('Brazil'), 'BR', 'country names beyond the legacy short list are accepted');
assert.equal(normalizeGoogleCountryCode('Ghana'), 'GH', 'country names are resolved from the ISO display-name table');
assert.equal(normalizeGoogleCountryCode('Zimbabwe'), 'ZW', 'country names across the ISO list are accepted');
assert.equal(normalizeGoogleCountryCode('Egypt'), 'EG', 'the ISO country-code list includes Egypt');
assert.equal(normalizeGoogleCountryCode('xk'), null, 'unassigned pseudo-country codes are not accepted');
assert.equal(normalizeGoogleCountryCode('XX'), null);
assert.equal(normalizeGoogleCountryCode('Atlantis'), null);
assert.equal(normalizeGoogleCountryCode('Global'), null);
assert.equal(isRemoteGoogleJob({ workplaceType: 'Remote' }), true);
assert.equal(isRemoteGoogleJob({ jobType: 'Full-time', workplaceType: 'Remote' }), true);
assert.equal(getGoogleJobCountryCode({ country: 'invalid', addressCountry: 'PK' }), 'PK');
assert.equal(isRemoteGoogleJob({ jobLocationType: 'TELECOMMUTE' }), true);
assert.deepEqual(getGoogleIndexingEligibilityReasons(validJob), []);
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, company: '' }), true, 'anonymous employers can use the Google-supported confidential organization value');
assert.ok(getGoogleIndexingEligibilityReasons({ ...validJob, datePosted: '' }).includes('missing_or_invalid_date_posted'));
assert.ok(getGoogleIndexingEligibilityReasons({ ...validJob, city: '', province: '', jobType: 'On-site' }).includes('missing_location'));
assert.ok(getGoogleIndexingEligibilityReasons({ ...validJob, status: 'Pending' }).includes('status_not_approved'));
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, status: 'Pending' }), false);
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, isDuplicate: true }), false);
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, isSuspended: true }), false);
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, isExpired: true }), false);
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, deadlineDate: '2000-01-01' }), false, 'expired deadlines are not sent to the Indexing API');
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, deadlineDate: '31-12-2099' }), true, 'day-month-year deadlines are parsed safely');
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, deadlineDate: '2000-01-01', restoredAt: '2026-01-01T00:00:00.000Z', isExpired: false }), true, 'explicitly restored jobs retain the portal restore protection');
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, isEarlyAccess: true }), false, 'early-access-only jobs are never submitted to public indexing');
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, datePosted: '' }), false, 'datePosted is required when no safe publication timestamp fallback exists');
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, datePosted: '', createdAt: '2026-12-20T00:00:00.000Z' }), false, 'portal record creation time is not the employer publication date');
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, datePosted: '', createdAt: '', postedAt: '2026-12-19T00:00:00.000Z' }), false, 'legacy postedAt is not accepted unless mapped from a verified source publication date');
assert.ok(getGoogleIndexingEligibilityReasons({ ...validJob, datePosted: '', createdAt: 'not-a-date', postedAt: 'also-invalid' }).includes('missing_or_invalid_date_posted'));
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, company: '' }), true, 'anonymous employers are represented as confidential in public schema');
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, description: '' }), false, 'description is required by the rendered JobPosting schema');
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, city: '', province: '', jobType: 'On-site' }), false, 'a valid job location is required');
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, city: '', province: '', jobType: 'Remote' }), false, 'a remote job needs explicit applicant-country eligibility, not just the employer work location');
assert.ok(getGoogleIndexingEligibilityReasons({ ...validJob, region: '', country: '', addressCountry: '' }).includes('missing_applicant_or_job_country'));
assert.ok(getGoogleIndexingEligibilityReasons({ ...validJob, region: 'Atlantis' }).includes('missing_applicant_or_job_country'));
assert.ok(getGoogleIndexingEligibilityReasons({ ...validJob, region: 'XX' }).includes('missing_applicant_or_job_country'));
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, region: 'United Kingdom' }), true);
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, region: 'GB' }), true);
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, jobType: 'Remote', region: 'Global' }), false);
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, jobType: 'Remote', region: 'Global' }), false, 'global remote roles without a defined applicant country are not marked eligible');
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, jobType: '', workplaceType: 'Remote' }), false, 'workplaceType alone does not establish eligible applicant countries');
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, datePosted: '', createdAt: '2026-12-20T00:00:00.000Z' }), false, 'SSR schema does not invent datePosted from portal createdAt');
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, datePosted: '', createdAt: '', postedAt: '2026-12-19T00:00:00.000Z' }), false, 'legacy postedAt is not trusted without a verified source mapping');
assert.equal(isEligibleGoogleIndexingJob({ ...validJob, region: 'United Kingdom' }), true, 'valid international locations are not blocked by a narrow country allow-list');
assert.equal(getGoogleIndexingRetryDelayMs(1), 60_000);
assert.equal(getGoogleIndexingRetryDelayMs(2), 120_000);
assert.equal(getGoogleIndexingRetryDelayMs(20), 24 * 60 * 60 * 1000);
assert.equal(getGoogleIndexingDailySubmissionLimit(180), 180);
assert.equal(getGoogleIndexingDailySubmissionLimit(999), 200, 'configured quota cannot exceed the conservative hard safety ceiling');
assert.equal(getGoogleIndexingDailySubmissionLimit(0), 180, 'invalid or disabled quota values fall back to the safe default');
assert.equal(getGoogleIndexingDailySubmissionLimit('not-a-number'), 180);

console.log('Google Indexing API policy tests passed.');

assert.ok(getGoogleIndexingEligibilityReasons({ ...validJob, datePosted: '', createdAt: '2026-12-20', postedAt: '2026-12-20' }).includes('missing_or_invalid_date_posted'), 'portal timestamps are not source dates');
assert.ok(getGoogleIndexingEligibilityReasons({ ...multiCountryRemoteJob, applicantLocationRequirements: undefined, country: 'PK' }).includes('missing_remote_applicant_countries'));
assert.ok(getGoogleIndexingEligibilityReasons({ ...multiCountryRemoteJob, description: 'Hybrid remote role with office attendance required.' }).includes('remote_not_confirmed'));
assert.equal(isRemoteGoogleJob({ jobType: 'Remote', workplaceType: 'Hybrid' }), false);
