import { strict as assert } from 'node:assert';
import { matchesBroadcastAudienceFilters, parseBroadcastAudienceFilters } from '../services/broadcastAudiencePolicy';

const filters = parseBroadcastAudienceFilters(JSON.stringify({
  city: 'Lahore, Islamabad', province: ['Punjab'], country: 'Pakistan',
  profession: 'Software Engineer', skills: ['React', 'TypeScript'],
  education: 'Bachelor', experience: '3-5 years', jobCategory: 'IT'
}));
assert.equal(matchesBroadcastAudienceFilters({
  city: 'Lahore', province: 'Punjab', country: 'Pakistan',
  profession: 'Software Engineer', skills: ['React', 'Node.js'],
  education: 'Bachelor of Science', experience: '3-5 years', jobCategory: 'IT'
}, filters), true);
assert.equal(matchesBroadcastAudienceFilters({ city: 'Karachi', province: 'Sindh', country: 'Pakistan' }, filters), false);
assert.deepEqual(parseBroadcastAudienceFilters('legacy free text'), {});
console.log('Broadcast audience policy tests passed (3 assertions).');
