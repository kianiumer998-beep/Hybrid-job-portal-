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
const selectedOverride = parseBroadcastAudienceFilters(JSON.stringify({
  selectedUserIds: ['user-123'],
  recipientPolicies: { SMS: 'all_selected', Email: 'consented_only', WhatsApp: 'all_selected' }
}));
assert.deepEqual(selectedOverride.recipientPolicies, {
  SMS: 'all_selected', Email: 'consented_only', WhatsApp: 'all_selected'
});
assert.deepEqual(selectedOverride.selectedUserIds, ['user-123']);
const legacySmsOverride = parseBroadcastAudienceFilters(JSON.stringify({ smsRecipientPolicy: 'all_selected' }));
assert.equal(legacySmsOverride.recipientPolicies?.SMS, 'all_selected');
console.log('All Selected recipient policy parsing tests passed (3 additional assertions).');

