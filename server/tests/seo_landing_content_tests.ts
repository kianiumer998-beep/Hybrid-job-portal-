import assert from 'node:assert/strict';
import { buildSeoLandingContent } from '../services/seoLandingContent';

const lahoreJobs = [
  { title: 'Frontend Developer', company: 'Alpha Tech', city: 'Lahore', province: 'Punjab', jobType: 'Full-time' },
  { title: 'Backend Developer', company: 'Beta Systems', city: 'Lahore', province: 'Punjab', jobType: 'Remote' },
  { title: 'QA Engineer', company: 'Alpha Tech', city: 'Lahore', province: 'Punjab', jobType: 'Full-time' }
];
const karachiJobs = [
  { title: 'Accountant', company: 'Coastal Finance', city: 'Karachi', province: 'Sindh' },
  { title: 'Branch Manager', company: 'City Bank', city: 'Karachi', province: 'Sindh' },
  { title: 'Risk Analyst', company: 'Coastal Finance', city: 'Karachi', province: 'Sindh' }
];

const lahore = buildSeoLandingContent({ kind: 'city', title: 'Latest Jobs in Lahore', description: 'Generic', keyword: 'Lahore jobs', jobs: lahoreJobs });
const karachi = buildSeoLandingContent({ kind: 'city', title: 'Latest Jobs in Karachi', description: 'Generic', keyword: 'Karachi jobs', jobs: karachiJobs });
assert.notEqual(lahore.metaDescription, karachi.metaDescription);
assert.ok(lahore.paragraphs.join(' ').includes('Frontend Developer'));
assert.ok(karachi.paragraphs.join(' ').includes('Accountant'));
assert.ok(lahore.paragraphs.join(' ').includes('Alpha Tech'));
assert.ok(lahore.metaDescription.length <= 160);
assert.match(lahore.metaDescription, /job vacancies in Lahore, Pakistan/i);
assert.doesNotMatch(lahore.metaDescription, /lahore jobs vacancies/i);
assert.match(karachi.pageTitle, /Karachi/);
assert.ok(lahore.pageTitle.length <= 70);
assert.ok(lahore.highlights.some(item => item.label === 'Current vacancies' && item.value === '3'));

const category = buildSeoLandingContent({ kind: 'category', title: 'Government Jobs in Pakistan', description: 'Generic', keyword: 'Government jobs', jobs: [
  { title: 'Assistant Director', company: 'FPSC', city: 'Islamabad', jobType: 'Full-time' },
  { title: 'Inspector', company: 'FPSC', city: 'Islamabad', jobType: 'Full-time' },
  { title: 'Lecturer', company: 'PPSC', city: 'Lahore', jobType: 'Contract' }
] });
assert.ok(category.paragraphs.join(' ').includes('Assistant Director'));
assert.ok(category.paragraphs.join(' ').includes('FPSC'));
assert.match(category.metaDescription, /government jobs in Pakistan/i);
assert.doesNotMatch(category.metaDescription, /government jobs in Pakistan jobs/i);
console.log('SEO landing page unique content tests passed.');
