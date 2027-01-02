import { getSeoProvince } from './seoProvince';
import { getGoogleJobCountryCode, getGoogleJobCountryCodes, normalizeGoogleCountryCode } from './googleIndexingService';

export interface SeoLandingContentInput {
  kind: 'category' | 'city' | 'province' | 'district' | 'country';
  title: string;
  description: string;
  keyword: string;
  jobs: any[];
}

const clean = (value: unknown): string => String(value ?? '')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/\s+/g, ' ')
  .trim();

function topValues(jobs: any[], getter: (job: any) => unknown, limit = 4): string[] {
  const counts = new Map<string, number>();
  for (const job of jobs) {
    const value = clean(getter(job));
    if (!value || value.length > 80) continue;
    counts.set(value, (counts.get(value) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([value]) => value);
}

function sentenceList(values: string[]): string {
  if (!values.length) return '';
  if (values.length === 1) return values[0];
  if (values.length === 2) return values.join(' and ');
  return values.slice(0, -1).join(', ') + ' and ' + values[values.length - 1];
}

function countryLabel(value: unknown): string {
  const raw = clean(value);
  if (!raw || /^(global|worldwide|remote|unknown|not specified)$/i.test(raw)) return '';
  const code = normalizeGoogleCountryCode(raw);
  if (!code) return '';
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
  } catch {
    return code;
  }
}

/**
 * Infer a country only when the supplied active listings agree. This prevents
 * international city pages from being incorrectly labelled as Pakistan pages.
 */
export function inferSeoLocationCountry(jobs: any[]): string {
  const records = Array.isArray(jobs) ? jobs : [];
  const countries = new Map<string, string>();
  let unknownCountry = false;
  for (const job of records) {
    const codes = getGoogleJobCountryCodes(job);
    if (codes.length > 1) return '';
    const code = codes[0] || getGoogleJobCountryCode(job);
    const label = code ? countryLabel(code) : '';
    if (!label) unknownCountry = true;
    if (label && !countries.has(label.toLowerCase())) countries.set(label.toLowerCase(), label);
  }
  if (countries.size === 1) return unknownCountry ? '' : [...countries.values()][0];
  if (countries.size > 1 || !records.length) return '';

  // Older Pakistani listings may not have a country field. Infer Pakistan only
  // when every supplied province is an unambiguous Pakistan province/territory.
  const pakistanRegions = new Set([
    'punjab', 'sindh', 'khyber pakhtunkhwa', 'kpk', 'balochistan',
    'islamabad capital territory', 'islamabad', 'azad jammu and kashmir',
    'ajk', 'gilgit-baltistan', 'gilgit baltistan'
  ]);
  const provinces = records.map(job => clean(job.province || job.state || job.administrativeArea).toLowerCase());
  if (provinces.every(Boolean) && provinces.every(province => pakistanRegions.has(province))) return 'Pakistan';
  return '';
}

/**
 * Builds page-specific copy only from the active, approved job records supplied by the SEO route.
 * No employer, salary, deadline, location or vacancy details are invented.
 */
export function buildSeoLandingContent(input: SeoLandingContentInput) {
  const jobs = Array.isArray(input.jobs) ? input.jobs : [];
  const count = jobs.length;
  const roles = topValues(jobs, job => job.title, 4);
  const employers = topValues(jobs, job => job.company, 4);
  const workTypes = topValues(jobs, job => job.employmentType || job.jobType, 3);
  // A province stored in the city field is not a city. Do not repeat it as one.
  const cityValue = (job: any) => getSeoProvince(job.city) ? '' : job.city;
  const areas = topValues(jobs, job => [cityValue(job), job.province].filter(Boolean).join(', '), 4);
  const roleText = sentenceList(roles);
  const employerText = sentenceList(employers);
  const typeText = sentenceList(workTypes);
  const areaText = sentenceList(areas);
  const keyword = clean(input.keyword);
  const pageTitle = (input.title + ' | JobMarkaz').slice(0, 70);
  const keywordCore = keyword.replace(/\s+in\s+Pakistan$/i, '').replace(/\s+jobs?$/i, '').trim() || keyword;
  const inferredCountry = inferSeoLocationCountry(jobs);
  const isPakistanCategory = input.kind === 'category' && /pakistan/i.test(input.title);
  const locationCountry = input.kind === 'city'
    ? inferredCountry
    : input.kind === 'country'
      ? ''
      : input.kind === 'district'
      ? inferredCountry || 'Pakistan'
      : input.kind === 'province'
        ? 'Pakistan'
        : '';
  const countrySuffix = locationCountry ? ', ' + locationCountry : '';
  const metaLead = input.kind === 'city' || input.kind === 'district'
    ? 'Find ' + count + ' current job vacancies in ' + keywordCore + countrySuffix + ' on JobMarkaz.'
    : input.kind === 'country'
      ? 'Browse ' + count + ' current job vacancies in ' + keywordCore + countrySuffix + ' on JobMarkaz.'
      : input.kind === 'province'
        ? 'Browse ' + count + ' current job vacancies across ' + keywordCore + ', Pakistan on JobMarkaz.'
        : input.kind === 'category' && !isPakistanCategory
          ? 'Explore ' + count + ' current ' + keywordCore.toLowerCase() + ' jobs across available locations on JobMarkaz.'
          : 'Explore ' + count + ' current ' + keywordCore.toLowerCase() + ' jobs in Pakistan on JobMarkaz.';
  const roleDetail = roles.length ? ' Roles include ' + roleText + '.' : '';
  const actionDetail = ' Check employer, eligibility and application details.';
  let metaDescription = metaLead + roleDetail + actionDetail;
  if (metaDescription.length > 160) {
    metaDescription = metaLead;
    if (metaDescription.length > 160) metaDescription = metaDescription.slice(0, 157).trimEnd() + '...';
    else if (roleDetail && (metaDescription + roleDetail).length <= 160) metaDescription += roleDetail;
  }

  const pakistanLocation = (input.kind === 'province' || input.kind === 'district' || input.kind === 'city') && inferredCountry === 'Pakistan';
  const localCities = pakistanLocation ? topValues(jobs, job => cityValue(job), 6).filter(city => !/^(remote|unknown|not specified)$/i.test(city)) : [];
  const localDistricts = pakistanLocation ? topValues(jobs, job => job.district, 6).filter(district => !/^(unknown|not specified)$/i.test(district)) : [];
  const paragraphs: string[] = [];
  if (input.kind === 'city' || input.kind === 'province' || input.kind === 'district' || input.kind === 'country') {
    paragraphs.push('This page brings together ' + count + ' active, approved job listings associated with ' + keyword + (countrySuffix || '') + '. The vacancies currently shown are drawn from JobMarkaz listings and may change as employers publish, update or close opportunities.');
    if (roles.length) paragraphs.push('Current role examples in ' + keyword + ' include ' + roleText + '. Use the individual vacancy pages to check the employer, job description, eligibility criteria and any stated application deadline.');
    if (employers.length) paragraphs.push('Employers represented in the current ' + keyword + ' listings include ' + employerText + '. This reflects the vacancies currently available on the site, not a ranking or endorsement of employers.');
  } else if (input.kind === 'category' && !isPakistanCategory) {
    paragraphs.push('This page collects ' + count + ' active, approved vacancies relevant to ' + keyword + ' across the locations represented in current JobMarkaz listings. Listings are included only while they meet the site\'s public visibility and expiry checks.');
    if (roles.length) paragraphs.push('The current vacancy mix includes roles such as ' + roleText + '. Open each job to review its actual responsibilities, qualifications, location and application instructions.');
    if (employers.length) paragraphs.push('Organizations currently represented include ' + employerText + '. Employer names are taken from the published listings and are not an endorsement.');
  } else {
    paragraphs.push('This page collects ' + count + ' active, approved vacancies relevant to ' + keyword + ' in Pakistan from JobMarkaz. Listings are included only while they meet the site\'s public visibility and expiry checks.');
    if (roles.length) paragraphs.push('The current vacancy mix includes roles such as ' + roleText + '. Open each job to review its actual responsibilities, qualifications, location and application instructions.');
    if (employers.length) paragraphs.push('Organizations currently represented include ' + employerText + '. Employer names are taken from the published listings and are not an endorsement.');
  }
  if (pakistanLocation && input.kind === 'province' && localCities.length) {
    paragraphs.push('Cities represented in these current listings include ' + sentenceList(localCities) + '. Open each vacancy to confirm its duty station and domicile requirements.');
  }
  if (pakistanLocation && input.kind === 'province' && localDistricts.length) {
    paragraphs.push('Districts recorded in these listings include ' + sentenceList(localDistricts) + '. District names reflect the current job records, not a guarantee of eligibility.');
  }
  if (pakistanLocation) {
    paragraphs.push('For government vacancies, check the original notice for domicile, quota, age limits, BPS and the closing date. These requirements vary by post; do not assume that every listing is a government job.');
  }
  if (input.kind === 'country' && count > 0) {
    paragraphs.push('Check each vacancy for the stated work location, applicant eligibility, application method and closing date. A country listing does not imply visa sponsorship or permission to work.');
    if (areas.length) paragraphs.push('The locations shown are taken from current listings; confirm the actual duty station and any remote-work restrictions in the original vacancy notice.');
  }
  if (typeText) paragraphs.push('Work arrangements or employment types currently recorded include ' + typeText + '.');
  if (areaText) paragraphs.push('Locations represented in the current results include ' + areaText + '. Check each vacancy because eligibility and work location can differ by employer.');

  const highlights = [
    { label: 'Current vacancies', value: String(count) },
    ...(roles.length ? [{ label: 'Roles listed', value: roleText }] : []),
    ...(employers.length ? [{ label: 'Employers represented', value: employerText }] : []),
    ...(typeText ? [{ label: 'Work types recorded', value: typeText }] : [])
  ];
  return { pageTitle, metaDescription, paragraphs, highlights };
}
