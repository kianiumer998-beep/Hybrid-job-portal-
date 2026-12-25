import assert from 'node:assert/strict';
import {
  applySmartJobMetadata,
  generateSmartJobTags,
  generateSmartSeoDescription,
  generateSmartSeoTitle
} from '../services/smartJobMetadata';

const baseJob = {
  title: 'Assistant Director (BPS-17)',
  company: 'National Accountability Bureau',
  description: 'NAB requires qualified candidates for Assistant Director positions in Islamabad. Apply online before the published deadline.',
  jobCategory: 'Government Sector',
  isGovtJob: true,
  govtScale: 'BPS-17',
  jobType: 'On-site',
  employmentType: 'Contract',
  experienceLevel: 'Mid',
  city: 'Islamabad',
  province: 'ICT',
  country: 'Pakistan',
  deadlineDate: '2027-01-15',
  tags: [],
  tagMode: 'auto'
};

const tags = generateSmartJobTags(baseJob);
assert.ok(tags.includes('Government Jobs'));
assert.ok(tags.includes('BPS-17'));
assert.ok(tags.includes('Islamabad'));
assert.equal(tags[0], 'Government Jobs');
assert.equal(tags[1], 'BPS-17');
assert.ok(tags.length <= 10);

// A normal sentence containing the word "who" must not classify an unrelated role as NGO.
const unrelatedWhoText = generateSmartJobTags({
  title: 'Customer Support Officer',
  company: 'Example Services',
  description: 'The person who joins will support customer operations.',
  jobCategory: 'Private Corporate'
});
assert.ok(!unrelatedWhoText.includes('Development & NGO'));

// Missing application deadline is valid and must not be invented in SEO copy.
const noDeadlineDescription = generateSmartSeoDescription({
  ...baseJob,
  deadlineDate: '',
  expiryDate: ''
});
assert.ok(!noDeadlineDescription.includes('Application deadline:'));
assert.ok(!noDeadlineDescription.includes('Listing expiry:'));


const scrapedAuto = applySmartJobMetadata({
  ...baseJob,
  sourceType: 'scraped',
  tags: ['Unverified Old Tag']
});
assert.equal(scrapedAuto.tagMode, 'auto');
assert.ok(!scrapedAuto.tags.includes('Unverified Old Tag'));
assert.ok(scrapedAuto.tags.includes('Government Jobs'));

const seoTitle = generateSmartSeoTitle(baseJob);
assert.ok(seoTitle.includes('Assistant Director'));
assert.ok(seoTitle.includes('JobMarkaz'));
assert.ok(seoTitle.length <= 70);

const seoDescription = generateSmartSeoDescription(baseJob);
assert.ok(seoDescription.length <= 160);
assert.ok(!seoDescription.includes('<p>'));

const longDescription = generateSmartSeoDescription({
  ...baseJob,
  description: 'A detailed role description '.repeat(30),
  deadlineDate: '2027-01-15',
  expiryDate: '2027-02-01'
});
assert.ok(longDescription.length <= 160);
assert.ok(longDescription.includes('Application deadline: 2027-01-15'));
assert.ok(!longDescription.includes('Listing expiry:'));

const expiryOnlyDescription = generateSmartSeoDescription({
  ...baseJob,
  deadlineDate: '',
  expiryDate: '2027-02-01'
});
assert.ok(expiryOnlyDescription.includes('Listing expiry: 2027-02-01'));

const auto = applySmartJobMetadata(baseJob);
assert.equal(auto.seoMode, 'auto');
assert.deepEqual(auto.tags, tags);
assert.ok(auto.seoTitle.length > 0);
assert.ok(auto.seoDescription.length > 0);

const manual = applySmartJobMetadata({
  ...baseJob,
  tagMode: 'manual',
  tags: ['Custom Tag', 'FPSC'],
  seoMode: 'manual',
  seoTitle: 'My approved SEO title',
  seoDescription: 'My approved SEO description',
  seoKeywords: ['My Keyword']
});
assert.deepEqual(manual.tags, ['Custom Tag', 'FPSC']);
assert.equal(manual.seoTitle, 'My approved SEO title');
assert.equal(manual.seoDescription, 'My approved SEO description');
assert.deepEqual(manual.seoKeywords, ['My Keyword']);

// Bulk-added tags are saved in manual mode so the metadata engine does not replace them.
const bulkEditedTags = applySmartJobMetadata({
  ...baseJob,
  tagMode: 'manual',
  tags: ['Government Jobs', 'BPS-17', 'Bulk Campaign']
});
assert.ok(bulkEditedTags.tags.includes('Bulk Campaign'));
assert.equal(bulkEditedTags.tagMode, 'manual');


const edited = applySmartJobMetadata({
  ...baseJob,
  title: 'Senior Assistant Director',
  description: 'Updated factual description for the role.',
  seoMode: 'auto'
});
assert.ok(edited.seoTitle.includes('Senior Assistant Director'));
assert.ok(edited.seoDescription.includes('Updated factual description'));

console.log('Smart job metadata tests passed.');
