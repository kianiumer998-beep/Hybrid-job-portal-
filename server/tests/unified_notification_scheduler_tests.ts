import { strict as assert } from 'assert';
import {
  normalizeSmartScheduleInput,
  nextSmartScheduleDate,
  matchesSmartScheduleAudience,
  matchesSmartScheduleEventConditions,
  nextSmartScheduleWindowDate
} from '../services/unifiedNotificationScheduler';

const base = {
  title: 'Scheduler policy test',
  message: 'Hello {{candidate_name}}',
  channels: ['sms' as const],
  scheduledAt: '2027-01-31T04:00:00.000Z',
  timezone: 'Asia/Karachi',
  frequency: 'daily' as const
};

function localParts(value: string, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(value));
  return Object.fromEntries(parts.map(part => [part.type, part.value]));
}

const normalized = normalizeSmartScheduleInput({
  ...base,
  batchSize: 5000,
  audience: {
    userIds: ['user-1'],
    recipientPolicy: 'all_selected',
    membershipStatus: 'Active',
    membershipTier: 'Gold',
    minWalletBalance: 0
  }
});
assert.equal(normalized.batchSize, 1000, 'batch size is capped safely');
assert.equal(normalized.audience.recipientPolicy, 'all_selected');
assert.equal(normalized.audience.minWalletBalance, 0);
const externalSubscriber = { id: 'subscriber:sub-1', sourceId: 'sub-1', role: 'Subscriber', isSubscriber: true, status: 'Active', plan: 'Pro Alerts' };
assert.equal(matchesSmartScheduleAudience(externalSubscriber, { roles: ['Subscriber'], userIds: ['sub-1'], membershipTier: 'Pro Alerts' }), true);
assert.equal(matchesSmartScheduleAudience({ ...externalSubscriber, status: 'Pending' }, { roles: ['Subscriber'] }), false, 'external subscribers default to active-only audience');
assert.equal(matchesSmartScheduleAudience({ ...externalSubscriber, status: 'Pending' }, { roles: ['Subscriber'], membershipStatus: 'Pending' }), true);

const user = {
  id: 'user-1', role: 'Candidate', country: 'Pakistan', province: 'Punjab', city: 'Rawalpindi',
  membershipStatus: 'Active', membershipTier: 'Gold', walletBalance: 250
};
assert.equal(matchesSmartScheduleAudience(user, normalized.audience), true, 'matching user satisfies all audience conditions');
assert.equal(matchesSmartScheduleAudience({ ...user, role: 'Job Seeker' }, { ...normalized.audience, roles: ['Candidate'] }), true, 'Candidate audience includes the portal Job Seeker role');
assert.equal(matchesSmartScheduleAudience({ ...user, walletBalance: 0 }, { ...normalized.audience, minWalletBalance: 100 }), false);
assert.equal(matchesSmartScheduleAudience({ ...user, membershipTier: 'Silver' }, normalized.audience), false);
assert.equal(matchesSmartScheduleAudience({ ...user, id: 'user-2' }, normalized.audience), false);

const daily = nextSmartScheduleDate('2027-01-31T04:00:00.000Z', 'daily', 1440, 'Asia/Karachi');
assert.equal(localParts(daily!, 'Asia/Karachi').day, '01');
assert.equal(localParts(daily!, 'Asia/Karachi').hour, '09');

const monthly = nextSmartScheduleDate('2027-01-31T04:00:00.000Z', 'monthly', 1440, 'Asia/Karachi');
const monthlyParts = localParts(monthly!, 'Asia/Karachi');
assert.equal(monthlyParts.month, '02');
assert.equal(monthlyParts.day, '28', 'monthly recurrence clamps to the final day of shorter months');
assert.equal(monthlyParts.hour, '09', 'local wall-clock time is preserved');
const monthlyMarch = nextSmartScheduleDate(monthly!, 'monthly', 1440, 'Asia/Karachi', 31, true);
assert.equal(localParts(monthlyMarch!, 'Asia/Karachi').month, '03');
assert.equal(localParts(monthlyMarch!, 'Asia/Karachi').day, '31', 'end-of-month anchor remains end-of-month after February');
const anchored30February = nextSmartScheduleDate('2027-01-30T04:00:00.000Z', 'monthly', 1440, 'Asia/Karachi', 30, false);
const anchored30March = nextSmartScheduleDate(anchored30February!, 'monthly', 1440, 'Asia/Karachi', 30, false);
assert.equal(localParts(anchored30March!, 'Asia/Karachi').day, '30', 'day-30 anchor is restored after February');

assert.equal(
  nextSmartScheduleDate('2027-01-31T04:00:00.000Z', 'custom', 30, 'Asia/Karachi'),
  '2027-01-31T04:30:00.000Z'
);
assert.equal(nextSmartScheduleDate('2027-01-31T04:00:00.000Z', 'once', 1440, 'Asia/Karachi'), null);
const dateSeries = ['2027-02-01T04:00:00.000Z', '2027-02-15T04:00:00.000Z'];
const specificSchedule = normalizeSmartScheduleInput({ ...base, frequency: 'specific_dates', scheduledAt: undefined, specificDates: dateSeries });
assert.equal(specificSchedule.scheduledAt, dateSeries[0]);
assert.equal(nextSmartScheduleDate(dateSeries[0], 'specific_dates', 1440, 'Asia/Karachi', undefined, false, dateSeries), dateSeries[1]);
assert.equal(nextSmartScheduleDate(dateSeries[1], 'specific_dates', 1440, 'Asia/Karachi', undefined, false, dateSeries), null);
assert.throws(() => normalizeSmartScheduleInput({ ...base, frequency: 'specific_dates', eventKey: 'job.saved', specificDates: dateSeries }), /cannot use specific dates/);
const specificDateSchedule = normalizeSmartScheduleInput({
  ...base,
  frequency: 'specific_dates',
  scheduledAt: '2027-01-31T04:00:00.000Z',
  specificDates: ['2027-02-15T04:00:00.000Z', '2027-02-01T04:00:00.000Z', '2027-02-15T04:00:00.000Z']
});
assert.deepEqual(specificDateSchedule.specificDates, ['2027-02-01T04:00:00.000Z', '2027-02-15T04:00:00.000Z']);
assert.equal(specificDateSchedule.scheduledAt, '2027-02-01T04:00:00.000Z', 'first selected date anchors the schedule');
assert.equal(nextSmartScheduleDate('2027-02-01T04:00:00.000Z', 'specific_dates', 1440, 'Asia/Karachi', undefined, false, specificDateSchedule.specificDates), '2027-02-15T04:00:00.000Z');
assert.equal(nextSmartScheduleDate('2027-02-15T04:00:00.000Z', 'specific_dates', 1440, 'Asia/Karachi', undefined, false, specificDateSchedule.specificDates), null);
assert.throws(() => normalizeSmartScheduleInput({ ...base, frequency: 'specific_dates', specificDates: [] }), /At least one specific date\/time is required/);


assert.throws(() => normalizeSmartScheduleInput({ ...base, timezone: 'Not/A_Timezone' }), /valid IANA timezone/);
const eventTemplate = normalizeSmartScheduleInput({ ...base, scheduledAt: undefined, eventKey: 'account.registered' });
assert.equal(eventTemplate.eventKey, 'account.registered', 'event-driven templates may omit a fixed date');
assert.ok(Number.isFinite(Date.parse(eventTemplate.scheduledAt)));
assert.throws(() => normalizeSmartScheduleInput({ ...base, scheduledAt: undefined }), /scheduledAt is required/);
assert.throws(() => normalizeSmartScheduleInput({
  ...base, endAt: '2027-01-30T00:00:00.000Z'
}), /endAt must be later/);

assert.throws(() => normalizeSmartScheduleInput({
  ...base, audience: { recipientPolicy: 'all_selected', userIds: [] }
}), /at least one explicitly selected user ID/);
assert.throws(() => normalizeSmartScheduleInput({
  ...base, audience: { minWalletBalance: 500, maxWalletBalance: 100 }
}), /cannot exceed maximum/);
assert.throws(() => normalizeSmartScheduleInput({
  ...base, scheduledAt: '2027-01-31T04:00:00.000Z', delayMinutes: 120,
  endAt: '2027-01-31T05:00:00.000Z'
}), /including its delay/);

assert.throws(() => normalizeSmartScheduleInput({ ...base, sendWindowStart: '09:00' }), /both start and end/);
assert.throws(() => normalizeSmartScheduleInput({
  ...base, conditions: { minDaysRemaining: 10, maxDaysRemaining: 3 }
}), /Minimum days remaining/);
assert.throws(() => normalizeSmartScheduleInput({
  ...base, conditions: { minUsagePercent: 90, maxUsagePercent: 50 }
}), /Minimum usage percent/);
assert.equal(matchesSmartScheduleEventConditions({ minDaysRemaining: 3, maxDaysRemaining: 7 }, { daysRemaining: 5 }), true);
assert.equal(matchesSmartScheduleEventConditions({ minDaysRemaining: 3 }, { daysRemaining: 2 }), false);
assert.equal(matchesSmartScheduleEventConditions({ featureIds: ['sms_alerts'] }, { featureId: 'email_alerts' }), false);
assert.equal(nextSmartScheduleWindowDate('2027-01-31T00:00:00.000Z', 'Asia/Karachi', '09:00', '17:00'), '2027-01-31T04:00:00.000Z');
assert.equal(nextSmartScheduleWindowDate('2027-01-31T13:00:00.000Z', 'Asia/Karachi', '09:00', '17:00'), '2027-02-01T04:00:00.000Z');
assert.equal(nextSmartScheduleWindowDate('2027-01-31T12:00:00.000Z', 'Asia/Karachi', '22:00', '06:00'), '2027-01-31T17:00:00.000Z', 'overnight window resumes at the same local day start');
const dateList = ['2027-02-01T04:00:00.000Z', '2027-02-08T04:00:00.000Z'];
assert.equal(nextSmartScheduleDate(dateList[0], 'specific_dates', 1440, 'Asia/Karachi', undefined, false, dateList), dateList[1]);
assert.equal(nextSmartScheduleDate(dateList[1], 'specific_dates', 1440, 'Asia/Karachi', undefined, false, dateList), null);
assert.throws(() => normalizeSmartScheduleInput({ ...base, frequency: 'specific_dates', specificDates: [] }), /At least one specific date/);
assert.throws(() => normalizeSmartScheduleInput({ ...base, conditions: { minUsagePercent: 'not-a-number' as any } }), /valid number/);
assert.throws(() => normalizeSmartScheduleInput({ ...base, audience: { minWalletBalance: 'not-a-number' as any } }), /Minimum wallet balance must be a valid non-negative number/);
assert.throws(() => normalizeSmartScheduleInput({ ...base, audience: { maxWalletBalance: -1 } }), /Maximum wallet balance must be a valid non-negative number/);
assert.throws(() => normalizeSmartScheduleInput({ ...base, audience: { recipientPolicy: 'all_selected' } }), /Admin override requires at least one explicitly selected user ID/);
assert.equal(normalizeSmartScheduleInput({ ...base, audience: { recipientPolicy: 'all_selected', userIds: ['u-1'] } }).audience.recipientPolicy, 'all_selected');

assert.throws(() => normalizeSmartScheduleInput({ ...base, sendWindowStart: '25:00', sendWindowEnd: '06:00' }), /HH:mm/);
assert.throws(() => normalizeSmartScheduleInput({ ...base, sendWindowStart: '09:00', sendWindowEnd: '09:00' }), /HH:mm/);
assert.equal(matchesSmartScheduleEventConditions({ minUsagePercent: 50, maxUsagePercent: 90 }, { usagePercent: 75 }), true);
assert.equal(matchesSmartScheduleEventConditions({ minUsagePercent: 80 }, { usagePercent: 75 }), false);
assert.equal(matchesSmartScheduleAudience({ id: 'sub-42', role: 'Subscriber', status: 'Active' }, { roles: ['Subscriber'] }), true);

console.log('Unified notification scheduler policy tests passed.');
