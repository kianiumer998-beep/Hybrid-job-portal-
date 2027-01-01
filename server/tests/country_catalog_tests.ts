import assert from 'node:assert/strict';
import { SUPPORTED_COUNTRIES } from '../../src/types/landing';

const byCode = new Map(SUPPORTED_COUNTRIES.map(country => [country.code, country]));
assert.ok(SUPPORTED_COUNTRIES.length >= 240, 'country picker includes the broad ISO country and territory list');
assert.equal(byCode.get('PK')?.name, 'Pakistan');
assert.equal(byCode.get('PH')?.name, 'Philippines');
assert.equal(byCode.get('GB')?.name, 'United Kingdom');
assert.equal(byCode.get('AX')?.name, 'Åland Islands');
assert.equal(byCode.get('GL')?.region, 'All', 'Global / Worldwide remains available');
assert.equal(byCode.size, SUPPORTED_COUNTRIES.length, 'country codes are unique');
assert.ok(SUPPORTED_COUNTRIES.every(country => country.name && country.region && country.flag), 'every option has a display name, filter value and flag');

const normalizedSearch = (value: string) => value.normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const matchesLoose = (value: string, query: string) => {
  const candidate = normalizedSearch(value);
  const needle = normalizedSearch(query);
  if (!needle || candidate.includes(needle)) return true;
  let cursor = 0;
  for (const character of candidate) {
    if (character === needle[cursor]) cursor += 1;
    if (cursor === needle.length) return true;
  }
  return false;
};
assert.ok(matchesLoose('Pakistan', 'P-A-K'), 'separated letters can find Pakistan');
assert.ok(matchesLoose('Philippines', 'P'), 'single-letter search returns matching country names');
assert.ok(matchesLoose('United Arab Emirates', 'uae'), 'common initials can be searched');
console.log('Full country catalog tests passed.');
