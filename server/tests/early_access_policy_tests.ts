process.env.IS_TEST = 'true';

import assert from 'node:assert/strict';
import type { EarlyAccessConfig } from '../services/earlyAccessPolicy';

async function run() {
  const { isEarlyAccessJobLocked, buildEarlyAccessDisplayJob, getEarlyAccessLandingConfig, getEarlyAccessReleaseAt } = await import('../services/earlyAccessPolicy');
  const config: EarlyAccessConfig = {
    enabled: true,
    sourceTypes: ['scraped', 'user_posted'],
    durationHours: 24,
    showOnLanding: true,
    showJobCount: true,
    showCountdown: true,
    maxJobs: 5,
    displayFields: ['title', 'department'],
    showSource: true
  };
  const now = Date.parse('2026-11-23T12:00:00.000Z');
  const scraped = { id: 's1', title: 'Scraped role', isScraped: true, createdAt: '2026-11-23T00:00:00.000Z', department: 'MES', paymentStatus: 'private' };
  const userPosted = { id: 'u1', title: 'User role', submittedByUserId: 'user-1', createdAt: '2026-11-23T00:00:00.000Z' };
  const adminPosted = { id: 'a1', title: 'Admin role', isAdminCreated: true, createdAt: '2026-11-23T00:00:00.000Z' };

  assert.equal(isEarlyAccessJobLocked(scraped, config, now), true, 'selected scraped source is held during the early window');
  const approvedAfterPending = { id: 'u2', title: 'Approved user job', submittedByUserId: 'user-2', createdAt: '2026-11-20T00:00:00.000Z', verifiedDate: '2026-11-23T00:00:00.000Z' };
  assert.equal(isEarlyAccessJobLocked(approvedAfterPending, config, now), true, 'user job early-access window starts from approval verification, not initial submission');
  assert.equal(getEarlyAccessReleaseAt(approvedAfterPending, config), '2026-11-24T00:00:00.000Z', 'release timestamp uses approval verification rather than original submission time');
  assert.equal(getEarlyAccessReleaseAt(scraped, { ...config, jobOverrides: [{ jobId: 's1', enabled: false }] }), null, 'disabled per-job override removes that job from early-access release timers');
  assert.equal(isEarlyAccessJobLocked(approvedAfterPending, config, Date.parse('2026-11-24T01:00:00.000Z')), false, 'user job becomes public 24 hours after approval verification');
  assert.equal(isEarlyAccessJobLocked(userPosted, config, now), true, 'selected user source is held during the early window');

  const paidUrgentJob = {
    id: 'paid-urgent-1',
    title: 'Paid urgent role',
    submittedByUserId: 'employer-1',
    priorityTier: 'urgent',
    paymentStatus: 'Paid',
    createdAt: '2026-11-23T00:00:00.000Z'
  };
  assert.equal(isEarlyAccessJobLocked(paidUrgentJob, config, now), true, 'paid jobs remain included by default for backward compatibility');
  assert.equal(isEarlyAccessJobLocked(paidUrgentJob, { ...config, includePaidJobs: false }, now), false, 'admin can keep paid jobs in the regular public feed');
  assert.equal(isEarlyAccessJobLocked(paidUrgentJob, { ...config, includePaidJobs: true }, now), true, 'admin can include paid jobs in Early Access');
  assert.equal(getEarlyAccessReleaseAt(paidUrgentJob, { ...config, includePaidJobs: false }), null, 'excluded paid jobs have no Early Access release timer');
  assert.equal(
    isEarlyAccessJobLocked(paidUrgentJob, {
      ...config,
      includePaidJobs: false,
      jobOverrides: [{ jobId: 'paid-urgent-1', enabled: true }]
    }, now),
    true,
    'manual per-job inclusion takes precedence over the paid-jobs OFF switch'
  );
  const paidCategories = [
    { id: 'paid-featured', priorityTier: 'featured' },
    { id: 'paid-pinned', priorityTier: 'featured_top' },
    { id: 'paid-vip', priorityTier: 'vip_bundle' },
    { id: 'paid-future', priorityTier: 'future_job' },
    { id: 'paid-standard', paymentStatus: 'Paid', paymentTransactionId: 'tx-standard' }
  ];
  for (const paidJob of paidCategories) {
    const candidate = {
      ...paidUrgentJob,
      ...paidJob,
      createdAt: '2026-11-23T00:00:00.000Z'
    };
    assert.equal(
      isEarlyAccessJobLocked(candidate, { ...config, includePaidJobs: false }, now),
      false,
      `paid category ${paidJob.id} remains in the regular feed when paid inclusion is OFF`
    );
    assert.equal(
      isEarlyAccessJobLocked(candidate, { ...config, includePaidJobs: true }, now),
      true,
      `paid category ${paidJob.id} follows its source rule when paid inclusion is ON`
    );
  }

  const manuallyIncludedSources = [
    { id: 'manual-scraper', isScraped: true },
    { id: 'manual-user', submittedByUserId: 'user-2' },
    { id: 'manual-admin', isAdminCreated: true },
    { id: 'manual-paid', priorityTier: 'urgent', paymentStatus: 'Paid', submittedByUserId: 'employer-1' }
  ];
  for (const job of manuallyIncludedSources) {
    const candidate = { ...job, createdAt: '2026-11-23T00:00:00.000Z' };
    assert.equal(
      isEarlyAccessJobLocked(candidate, {
        ...config,
        sourceTypes: [],
        includePaidJobs: false,
        jobOverrides: [{ jobId: String(job.id), enabled: true }]
      }, now),
      true,
      `manual inclusion overrides global source and paid-job switches for ${job.id}`
    );
  }
  assert.equal(
    isEarlyAccessJobLocked(scraped, {
      ...config,
      jobOverrides: [{ jobId: 's1', enabled: false }]
    }, now),
    false,
    'manual removal keeps a job out even when its source is enabled'
  );

  const staggeredJob = { id: 's2', title: 'Later job', isScraped: true, createdAt: '2026-11-23T06:00:00.000Z' };
  assert.equal(getEarlyAccessReleaseAt(scraped, config), '2026-11-24T00:00:00.000Z', 'first job has its own 24-hour release timestamp');
  assert.equal(getEarlyAccessReleaseAt(staggeredJob, config), '2026-11-24T06:00:00.000Z', 'later job receives a separate release timestamp');
  assert.equal(getEarlyAccessReleaseAt({ ...scraped, createdAt: '2026-11-23T00:00:00.000Z' }, { ...config, durationHours: undefined }), '2026-11-24T00:00:00.000Z', 'missing duration safely defaults to 24 hours');
  assert.equal(isEarlyAccessJobLocked(staggeredJob, config, Date.parse('2026-11-24T01:00:00.000Z')), true, 'later job remains locked until its own release time');
  assert.equal(isEarlyAccessJobLocked(staggeredJob, config, Date.parse('2026-11-24T06:00:00.000Z')), false, 'later job unlocks at its own 24-hour release time');
  assert.equal(isEarlyAccessJobLocked(adminPosted, config, now), false, 'unselected admin source remains public');
  assert.equal(isEarlyAccessJobLocked(scraped, config, Date.parse('2026-11-24T00:00:00.000Z')), false, 'job becomes public after 24 hours');
  assert.equal(isEarlyAccessJobLocked(scraped, { ...config, enabled: false }, now), false, 'disabled policy does not hold jobs');
  assert.equal(isEarlyAccessJobLocked({ ...scraped, createdAt: 'invalid' }, config, now), true, 'selected source with invalid start time fails closed');

  const display = buildEarlyAccessDisplayJob(scraped, config);
  assert.deepEqual(Object.keys(display).sort(), ['department', 'earlyAccessEndsAt', 'id', 'sourceLabel', 'sourceType', 'title'].sort(), 'display payload includes only configured fields and approved metadata');
  assert.equal(display.paymentStatus, undefined, 'internal payment fields are never included in the landing payload');
  assert.equal(display.earlyAccessEndsAt, '2026-11-24T00:00:00.000Z', 'premium job details include the exact individual public release time');

  const unpaidPreview = buildEarlyAccessDisplayJob(scraped, {
    ...config,
    displayFields: ['title', 'company', 'department', 'city', 'province', 'jobType', 'deadlineDate', 'salary', 'totalVacancies', 'experienceLevel', 'jobCategory'],
    showSource: true,
    unpaidPreviewFields: ['title', 'city'],
    unpaidShowSource: false
  });
  assert.equal(unpaidPreview.title, 'Scraped role', 'unpaid preview exposes the explicitly selected job title');
  assert.equal(unpaidPreview.city, undefined, 'unpaid preview does not invent or expose unselected fields');
  assert.equal(unpaidPreview.paymentStatus, undefined, 'unpaid preview excludes internal payment metadata');
  assert.equal(unpaidPreview.sourceLabel, undefined, 'unpaid preview source remains hidden when its separate toggle is OFF');
  const unpaidTitleOnly = buildEarlyAccessDisplayJob(scraped, { ...config, displayFields: [], showSource: false });
  assert.equal(unpaidTitleOnly.title, undefined, 'an empty unpaid field selection preserves anonymous slot-only previews');
  assert.equal(unpaidTitleOnly.sourceLabel, undefined, 'an empty unpaid field selection does not expose source metadata');

  const landing = getEarlyAccessLandingConfig(config);
  assert.equal(landing.maxJobs, 5);
  assert.equal(landing.showCountdown, true);

  const { JobVisibilityRepository } = await import('../db/repositories/JobVisibilityRepository');
  const futureExpiry = new Date(Date.now() + 86400000).toISOString();
  assert.equal(
    JobVisibilityRepository.evaluateUserDocForPremium({
      membershipStatus: 'Active',
      subscriptionExpiresAt: futureExpiry,
      subscriptionFeatureIds: ['early_access'],
      subscriptionEntitlements: { early_access: { enabled: true, expiresAt: futureExpiry } }
    }),
    false,
    'early_access-only subscriber does NOT unlock candidate_premium_membership job fields'
  );
  assert.equal(
    JobVisibilityRepository.evaluateUserDocForPremium({
      membershipStatus: 'Active',
      subscriptionExpiresAt: futureExpiry,
      subscriptionFeatureIds: ['candidate_premium_membership'],
      subscriptionEntitlements: {}
    }),
    false,
    'a Premium feature ID without an active entitlement snapshot fails closed'
  );
  assert.equal(
    JobVisibilityRepository.evaluateUserDocForPremium({
      membershipStatus: 'Active',
      subscriptionExpiresAt: futureExpiry,
      membershipTier: 'Premium',
      subscriptionFeatureIds: []
    }),
    true,
    'legacy Premium Membership records without a feature snapshot retain Premium field access'
  );
  assert.equal(
    JobVisibilityRepository.evaluateUserDocForPremium({
      membershipStatus: 'Active',
      subscriptionExpiresAt: futureExpiry,
      membershipTier: 'Starter',
      subscriptionFeatureIds: []
    }),
    false,
    'generic legacy subscriptions without a Premium plan name do not unlock Premium fields'
  );

  assert.equal(
    JobVisibilityRepository.evaluateUserDocForPremium({
      membershipStatus: 'Active',
      subscriptionExpiresAt: futureExpiry,
      subscriptionFeatureIds: ['early_access', 'candidate_premium_membership'],
      subscriptionEntitlements: {
        early_access: { enabled: true, expiresAt: futureExpiry },
        candidate_premium_membership: { enabled: true, expiresAt: futureExpiry }
      }
    }),
    true,
    'subscriber with candidate_premium_membership unlocks Premium job fields'
  );

  const policyJob = {
    id: 'ea-vis-1',
    title: 'Senior Backend Engineer',
    company: 'Tech Corp',
    department: 'Engineering',
    salary: 'PKR 400,000',
    applicationUrl: 'https://techcorp.example/apply',
    fieldVisibility: {
      title: 'Free',
      department: 'Hidden',
      salary: 'Premium',
      applicationUrl: 'Premium'
    }
  };
  const filteredNonPremiumEa = JobVisibilityRepository.filterJobForUser(policyJob, { id: 'u-ea', role: 'Job Seeker' }, false);
  const displayNonPremiumEa = buildEarlyAccessDisplayJob(filteredNonPremiumEa, {
    ...config,
    displayFields: ['title', 'department', 'salary']
  });
  assert.equal(displayNonPremiumEa.title, 'Senior Backend Engineer', 'Free fields remain visible on Early Access card');
  assert.equal(displayNonPremiumEa.department, undefined, 'Hidden fields remain hidden on Early Access card');
  assert.equal(displayNonPremiumEa.salary, '🔒 Unlock with Premium Subscription', 'Premium-locked fields remain locked for Early-Access-only users');
  assert.equal(filteredNonPremiumEa.applicationUrl, '🔒 Unlock with Premium Subscription', 'Premium-locked apply URL remains locked for Early-Access-only users');

  console.log('Premium early access policy tests passed (34+ assertions).');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
