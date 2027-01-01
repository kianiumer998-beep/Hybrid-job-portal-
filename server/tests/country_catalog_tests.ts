import assert from 'node:assert/strict';
import { SUPPORTED_COUNTRIES, filterSupportedCountries, getCountrySearchValues } from '../../src/types/landing';

const byCode = new Map(SUPPORTED_COUNTRIES.map(country => [country.code, country]));
assert.equal(SUPPORTED_COUNTRIES.length, 250, 'country picker includes all 249 ISO-listed countries and territories plus Global / Worldwide');
assert.equal(byCode.get('PK')?.name, 'Pakistan');
assert.equal(byCode.get('PH')?.name, 'Philippines');
assert.equal(byCode.get('GB')?.name, 'United Kingdom');
assert.equal(byCode.get('AX')?.name, 'Åland Islands');
assert.equal(byCode.get('GLD')?.name, 'Greenland', 'Greenland remains selectable while GL stays reserved for Global');
assert.equal(byCode.get('GL')?.region, 'All', 'Global / Worldwide remains available');
assert.equal(byCode.size, SUPPORTED_COUNTRIES.length, 'country codes are unique');
assert.ok(SUPPORTED_COUNTRIES.every(country => country.name && country.region && country.flag), 'every option has a display name, filter value and flag');

assert.ok(filterSupportedCountries('P-A-K').some(country => country.code === 'PK'), 'separated letters can find Pakistan');
assert.ok(filterSupportedCountries('P').some(country => country.code === 'PH'), 'single-letter search returns matching country names');
assert.ok(filterSupportedCountries('P').every(country => country.name.toLowerCase().startsWith('p') || country.region.toLowerCase().startsWith('p')), 'single-letter search prioritizes names beginning with the typed letter');
assert.ok(!filterSupportedCountries('P').some(country => country.code === 'JP'), 'single-letter P search does not return Japan just because its name contains p');
assert.ok(filterSupportedCountries('uae').some(country => country.code === 'AE'), 'common initials can be searched');
assert.ok(filterSupportedCountries('pak').some(country => country.code === 'PK'), 'Pakistan is found by the PAK prefix');
assert.ok(filterSupportedCountries('KSA').some(country => country.code === 'SA'), 'Saudi Arabia is found by the KSA alias');
assert.ok(filterSupportedCountries('USA').some(country => country.code === 'US'), 'United States is found by the USA alias');
assert.ok(filterSupportedCountries('greenland').some(country => country.code === 'GLD'), 'Greenland is searchable');
assert.ok(filterSupportedCountries('Philippines').some(country => country.code === 'PH'));
assert.ok(filterSupportedCountries('Cote d Ivoire').some(country => country.code === 'CI'), 'accent-insensitive country search works');
const unitedStates = SUPPORTED_COUNTRIES.find(country => country.code === 'US')!;
assert.ok(getCountrySearchValues(unitedStates).includes('United States of America'), 'country aliases are shared with filtering');
assert.ok(getCountrySearchValues(unitedStates).includes('USA'), 'common country aliases are available to server and client filters');
console.log('Full country catalog tests passed.');
