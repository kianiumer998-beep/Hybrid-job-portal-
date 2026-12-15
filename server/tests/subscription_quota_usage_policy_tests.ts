import assert from 'node:assert/strict';
import { getQuotaUsageSnapshots, getReachedQuotaMilestones } from '../services/subscriptionQuotaUsagePolicy';

const now = new Date('2026-12-15T12:00:00.000Z');
const user = {
  subscriptionExpiresAt: '2027-01-15T00:00:00.000Z',
  subscriptionEntitlements: {
    email_alerts: { enabled: true, expiresAt: '2027-01-15T00:00:00.000Z', dailyMessageQuota: 500, monthlyMessageQuota: 6000 },
    whatsapp_alerts: { enabled: true, monthlyMessageQuota: 1500 },
    sms_alerts: { enabled: true, unlimitedMessages: true, monthlyMessageQuota: 9000 }
  },
  subscriptionMessageUsage: {
    email_alerts: {
      '2026-12-15': { used: 400 },
      '2026-12': { used: 4800 }
    },
    whatsapp_alerts: { '2026-12': { used: 750 } },
    sms_alerts: { '2026-12': { used: 9000 } }
  }
};
const snapshots = getQuotaUsageSnapshots(user, now);
assert.equal(snapshots.length, 3);
const daily = snapshots.find(item => item.featureId === 'email_alerts' && item.period === 'daily');
assert.deepEqual(daily && { used: daily.used, remaining: daily.remaining, consumedPercent: daily.consumedPercent }, { used: 400, remaining: 100, consumedPercent: 80 });
const monthly = snapshots.find(item => item.featureId === 'email_alerts' && item.period === 'monthly');
assert.deepEqual(monthly && { used: monthly.used, remaining: monthly.remaining, consumedPercent: monthly.consumedPercent }, { used: 4800, remaining: 1200, consumedPercent: 80 });
const whatsapp = snapshots.find(item => item.featureId === 'whatsapp_alerts');
assert.deepEqual(whatsapp && { used: whatsapp.used, remaining: whatsapp.remaining, consumedPercent: whatsapp.consumedPercent }, { used: 750, remaining: 750, consumedPercent: 50 });
assert.equal(snapshots.some(item => item.featureId === 'sms_alerts'), false);
assert.deepEqual(getReachedQuotaMilestones(daily!, [50, 80, 90, 80, 0, 110]), [50, 80]);
assert.equal(getQuotaUsageSnapshots({ subscriptionEntitlements: { sms_alerts: { enabled: true, monthlyMessageQuota: 100 } }, subscriptionMessageUsage: {} }, now).length, 0);
console.log('Subscription quota usage policy tests passed.');
