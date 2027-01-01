import assert from 'node:assert/strict';
import { getPriorityCountryFilterValues, matchesPriorityJobCountry } from '../db/repositories/JobRepository';

assert.ok(getPriorityCountryFilterValues('Germany').includes('DE'));
assert.ok(matchesPriorityJobCountry({ region: 'Europe', country: 'Germany' }, 'Germany'), 'country selection matches a country field even when region stores a continent');
assert.ok(matchesPriorityJobCountry({ region: 'DE' }, 'Germany'), 'country selection matches ISO alpha-2 values');
assert.ok(!matchesPriorityJobCountry({ region: 'Europe', country: 'France' }, 'Germany'), 'Germany selection does not show every European country');
assert.ok(matchesPriorityJobCountry({ region: 'UAE' }, 'United Arab Emirates'), 'UAE alias is matched');
assert.ok(matchesPriorityJobCountry({ region: 'UK' }, 'United Kingdom'), 'UK alias is matched');
assert.ok(matchesPriorityJobCountry({ country: 'PK' }, 'Pakistan'), 'Pakistan ISO code is matched');
assert.ok(getPriorityCountryFilterValues('Germany').includes('de'), 'lowercase ISO code is included for case-sensitive database queries');
assert.ok(matchesPriorityJobCountry({ country: 'de' }, 'Germany'), 'lowercase ISO country values are matched');
assert.ok(getPriorityCountryFilterValues('United States').includes('United States of America'), 'long-form country aliases are included in server queries');
assert.ok(matchesPriorityJobCountry({ country: 'United States of America' }, 'United States'), 'long-form US aliases match the country filter');
assert.ok(matchesPriorityJobCountry({ country: 'Turkey' }, 'Türkiye'), 'alternate official country names match the country filter');
assert.ok(matchesPriorityJobCountry({ country: 'Britain' }, 'United Kingdom'), 'common country aliases match the country filter');
assert.ok(matchesPriorityJobCountry({ country: 'GL' }, 'Greenland'), 'Greenland ISO code is matched despite the separate Global selector code');
assert.ok(matchesPriorityJobCountry({ region: 'Global' }, 'Global'), 'Global Remote filter remains available');
assert.ok(matchesPriorityJobCountry({ region: 'France' }, 'All'), 'All Regions does not filter jobs');

console.log('Priority job country filter tests passed.');
