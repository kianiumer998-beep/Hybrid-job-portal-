import assert from 'node:assert/strict';
import { matchesSeoCategory } from '../../src/shared/seoCategoryMatching';
import { matchesSeoFeedScope } from '../../src/shared/seoFeedScope';

assert.equal(matchesSeoCategory({ isGovtJob: true }, 'government'), true);
assert.equal(matchesSeoCategory({ jobCategory: 'Private Corporate', title: 'Government liaison' }, 'government'), true);
assert.equal(matchesSeoCategory({ jobCategory: 'Government Sector', title: 'Private company' }, 'private'), false);
assert.equal(matchesSeoCategory({ jobType: 'Remote' }, 'remote'), true);
assert.equal(matchesSeoCategory({ jobCategory: 'Custom Field' }, 'custom-field'), true);
assert.equal(matchesSeoCategory({ jobCategory: 'Custom Field' }, 'unknown'), false);
const scope = (kind: 'city' | 'province' | 'employer' | 'category', slug: string) => ({ kind, slug, title: '' });
assert.equal(matchesSeoFeedScope({ city: 'Rawalpindi' }, scope('city', 'rawalpindi')), true);
assert.equal(matchesSeoFeedScope({ city: 'Lahore' }, scope('city', 'rawalpindi')), false);
assert.equal(matchesSeoFeedScope({ province: 'KPK' }, scope('province', 'khyber-pakhtunkhwa')), true);
assert.equal(matchesSeoFeedScope({ company: 'Example Ltd' }, scope('employer', 'example-ltd')), true);
assert.equal(matchesSeoFeedScope({ title: 'Teacher' }, scope('category', 'teaching')), true);
assert.equal(matchesSeoFeedScope({}, null), true);
console.log('SEO feed scope tests passed');
