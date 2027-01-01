import assert from 'node:assert/strict';
import { buildPriorityCountryMongoClause, getPriorityCountryFilterValues, matchesPriorityJobCountry } from '../db/repositories/JobRepository';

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

// Explicit admin country must win over stale addressCountry and legacy region.
assert.ok(matchesPriorityJobCountry({ country: 'Philippines', addressCountry: 'Pakistan', region: 'Pakistan' }, 'Philippines'), 'explicit Philippines country wins over stale Pakistan fields');
assert.ok(!matchesPriorityJobCountry({ country: 'Philippines', addressCountry: 'Pakistan', region: 'Pakistan' }, 'Pakistan'), 'stale Pakistan fields cannot leak a Philippines job into Pakistan');
assert.ok(matchesPriorityJobCountry({ country: 'Pakistan', addressCountry: 'Philippines', region: 'Philippines' }, 'Pakistan'), 'explicit Pakistan country wins over stale foreign fields');
assert.ok(!matchesPriorityJobCountry({ country: 'Pakistan', addressCountry: 'Philippines', region: 'Philippines' }, 'Philippines'), 'stale foreign fields cannot leak a Pakistan job internationally');

// Fallbacks are used only when higher-priority fields are genuinely absent.
assert.ok(matchesPriorityJobCountry({ addressCountry: 'Pakistan', region: 'Philippines' }, 'Pakistan'), 'addressCountry is used when country is absent');
assert.ok(!matchesPriorityJobCountry({ addressCountry: 'Pakistan', region: 'Philippines' }, 'Philippines'), 'legacy region is ignored when addressCountry is present');
assert.ok(matchesPriorityJobCountry({ region: 'Pakistan' }, 'Pakistan'), 'legacy region remains a fallback when country fields are absent');
assert.ok(!matchesPriorityJobCountry({ country: 'Unknown Custom Country', addressCountry: 'Pakistan', region: 'Pakistan' }, 'Pakistan'), 'unknown explicit country does not fall through to stale fields');
assert.ok(matchesPriorityJobCountry({ country: 'Pakistan', region: 'Global' }, 'Pakistan'), 'explicit country remains authoritative over Global legacy region');
assert.ok(matchesPriorityJobCountry({ country: 'Pakistan', region: 'Global' }, 'Global'), 'Global selector preserves its existing region-based behavior');
assert.ok(matchesPriorityJobCountry({ region: 'Global' }, 'Global'), 'Global Remote filter remains available');
assert.ok(matchesPriorityJobCountry({ region: 'France' }, 'All'), 'All Regions does not filter jobs');

const pakistanMongoClause = buildPriorityCountryMongoClause('Pakistan');
assert.ok(pakistanMongoClause?.$or?.length === 3, 'MongoDB filter has explicit-country, addressCountry-fallback and region-fallback branches');
assert.ok(pakistanMongoClause.$or[0].country.$in.includes('Pakistan'), 'MongoDB primary branch checks the explicit country field');
assert.ok(pakistanMongoClause.$or[1].$and[0].country.$in.includes(null), 'MongoDB address fallback requires country to be absent or empty');
assert.ok(pakistanMongoClause.$or[2].$and[1].addressCountry.$in.includes(null), 'MongoDB region fallback requires both higher-priority fields to be absent or empty');
assert.ok(buildPriorityCountryMongoClause('Global').region.$regex.test('GLOBAL'), 'MongoDB Global filter checks the Global region explicitly');

console.log('Priority job country filter tests passed.');
