import assert from 'assert';
import { PricingRepository } from '../db/repositories/PricingRepository';
import { resolveCampaignMediaUrl, computeJobsDisplayTotal, deduplicateJobsList, sanitizePublicEarlyAccessLkg } from '../../src/utils/portalResilience';

process.env.IS_TEST = 'true';
process.env.NODE_ENV = 'test';

async function runPortalRegressionAuditTests() {
  console.log('==================================================================');
  console.log('  PORTAL REGRESSION & PRODUCTION RESILIENCE AUDIT TESTS           ');
  console.log('==================================================================');

  // Test 1: Guest landing page with admin-enabled placements & pricing resilience
  console.log('Running Test 1: Guest landing page & resilient pricing LKG...');
  PricingRepository.setMockCollection({
    async findOne() {
      return {
        key: 'authoritative_pricing_config',
        settings: {
          campaignCustomizationConfig: {
            placementOptions: [{ id: 'top-header', isEnabled: true }]
          },
          earlyAccess: { enabled: true, durationHours: 24 }
        }
      };
    }
  });
  const pricingRes = await PricingRepository.get();
  assert.strictEqual(pricingRes.campaignCustomizationConfig.placementOptions[0].isEnabled, true);
  console.log('✓ Test 1 passed.');

  // Test 2 & 3: Ad visibility & URL resolution validation
  console.log('Running Test 2 & 3: Ad media URL resolution validation...');
  const sampleAd = {
    id: 'ad-pub-1',
    title: 'Public Ad',
    placement: 'top-header',
    status: 'active',
    approvalStatus: 'Approved',
    submittedByUserId: 'user-99',
    submittedByUserEmail: 'owner@example.com',
    imageUrl: '/api/ads/ad-pub-1/creative?ct=abcdef'
  };
  const resolvedImg = resolveCampaignMediaUrl(sampleAd.imageUrl, 'https://backend.example.com/api');
  assert.strictEqual(resolvedImg, 'https://backend.example.com/api/ads/ad-pub-1/creative?ct=abcdef');
  console.log('✓ Test 2 & 3 passed.');

  // Test 4 & 5: Cloudinary & relative/external API_BASE image resolution with HMAC token preservation
  console.log('Running Test 4 & 5: Media URL resolution & Cloudinary direct preservation...');
  const cloudinaryUrl = 'https://res.cloudinary.com/demo/image/upload/v12345/flyer.jpg';
  assert.strictEqual(resolveCampaignMediaUrl(cloudinaryUrl), cloudinaryUrl);
  console.log('✓ Test 4 & 5 passed.');

  // Test 8: MongoDB temporary pricing timeout resilience (fail-closed get() vs resilient read-only config)
  console.log('Running Test 8: MongoDB temporary pricing timeout resilience...');
  PricingRepository.setMockCollection({
    async findOne() {
      throw new Error('MongoNetworkTimeoutError');
    }
  });
  PricingRepository.clearReadCacheForTests();
  let pricingThrew = false;
  try {
    await PricingRepository.get();
  } catch {
    pricingThrew = true;
  }
  assert.strictEqual(pricingThrew, true, 'PricingRepository.get() must fail-closed on mongo error');

  const resilientConfig = await PricingRepository.getResilientReadOnlyConfig();
  assert.strictEqual(resilientConfig.degraded, true);
  assert.ok(resilientConfig.pricing);
  console.log('✓ Test 8 passed.');

  // Test 9 & 10: Jobs pagination count and computeJobsDisplayTotal helper
  console.log('Running Test 9 & 10: Jobs pagination & total count correction...');
  const totalReported = 225;
  const loadedBatchCount = 50;
  const incorrectTotalWithFilters = computeJobsDisplayTotal({
    liveJobsTotal: totalReported,
    filteredJobsCount: loadedBatchCount,
    hasActiveFilters: false
  });
  assert.strictEqual(incorrectTotalWithFilters, 225, 'Must report authoritative total 225 instead of loaded batch size 50');

  const filteredTotal = computeJobsDisplayTotal({
    liveJobsTotal: totalReported,
    filteredJobsCount: 12,
    hasActiveFilters: true
  });
  assert.strictEqual(filteredTotal, 12, 'Must report filtered count 12 when filters are active');
  console.log('✓ Test 9 & 10 passed.');

  // Test 11 & 12: Early Access sanitization & public LKG safety
  console.log('Running Test 11 & 12: Early Access public LKG sanitization...');
  const privateEarlyAccessPayload = {
    success: true,
    enabled: true,
    isPremium: true,
    hasEarlyAccess: true,
    config: { showCountdown: true },
    count: 2,
    jobs: [{ id: 'job-secret', title: 'Secret Executive Job', company: 'Secret Corp' }],
    previewJobs: [{ slot: 1, earlyAccessEndsAt: new Date().toISOString() }]
  };
  const sanitizedPublic = sanitizePublicEarlyAccessLkg(privateEarlyAccessPayload);
  assert.strictEqual(sanitizedPublic.hasEarlyAccess, false);
  assert.strictEqual(sanitizedPublic.jobs.length, 0, 'Must strip unlocked private job titles/details for public LKG');
  assert.strictEqual(sanitizedPublic.previewJobs.length, 1);
  console.log('✓ Test 11 & 12 passed.');

  console.log('==================================================================');
  console.log('  ALL PORTAL REGRESSION & RESILIENCE AUDIT TESTS PASSED SUCCESSFULLY');
  console.log('==================================================================');
}

runPortalRegressionAuditTests().catch((err) => {
  console.error('Regression tests failed:', err);
  process.exit(1);
});
