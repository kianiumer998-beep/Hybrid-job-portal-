process.env.IS_TEST = 'true';

import assert from 'node:assert/strict';
import { DEFAULT_AD_PRICING_CONFIG, DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG } from '../../src/types/ad';
import { PricingRepository } from '../db/repositories/PricingRepository';

async function run() {
  const central = {
    enabled: true,
    bulkPercent: 20,
    services: {
      jobPosting: { enabled: true, percent: 20 },
      advertisement: { enabled: true, percent: 15 },
      subscriptions: { enabled: true, percent: 25 },
      cvBuilder: { enabled: true, percent: 10 },
      earlyAccess: { enabled: true, percent: 12 },
      addons: { enabled: true, percent: 30 }
    }
  };

  const strongerLegacy = PricingRepository.resolvePaidServiceDiscount(
    { paidServiceDiscounts: central },
    'subscriptions',
    1000,
    800
  );
  assert.equal(strongerLegacy.finalPrice, 750, 'central discount wins only when it is greater than the existing package discount');
  assert.equal(strongerLegacy.discountAmount, 250);
  assert.equal(strongerLegacy.centralApplied, true);

  const weakerCentral = PricingRepository.resolvePaidServiceDiscount(
    { paidServiceDiscounts: { ...central, services: { ...central.services, subscriptions: { enabled: true, percent: 10 } } } },
    'subscriptions',
    1000,
    800
  );
  assert.equal(weakerCentral.finalPrice, 800, 'a weaker central discount does not stack with an existing bundle discount');
  assert.equal(weakerCentral.discountAmount, 200);
  assert.equal(weakerCentral.centralApplied, false);

  const disabled = PricingRepository.resolvePaidServiceDiscount(
    { paidServiceDiscounts: { ...central, enabled: false } },
    'cvBuilder',
    1000
  );
  assert.equal(disabled.finalPrice, 1000, 'master switch off leaves the original amount unchanged');

  const store: any = {
    key: 'authoritative_pricing_config',
    settings: {
      currency: 'PKR',
      paidServiceDiscounts: central,
      jobPosting: { standardFeePkr: 1000, globalDiscount: 10, categoryPostingFees: [] },
      adPricingConfig: JSON.parse(JSON.stringify(DEFAULT_AD_PRICING_CONFIG)),
      campaignCustomizationConfig: JSON.parse(JSON.stringify(DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG))
    }
  };
  PricingRepository.setMockCollection({
    findOne: async () => JSON.parse(JSON.stringify(store))
  });

  const job = await PricingRepository.calculateJobPostingPrice({ priorityTier: 'standard' });
  assert.equal(job.originalPrice, 1000);
  assert.equal(job.discountAmount, 200, 'central job discount replaces, rather than stacks with, the lower legacy discount');
  assert.equal(job.finalPrice, 800);

  const ad = await PricingRepository.calculateAdPrice({
    placement: 'top-header',
    durationPresetId: 'fullday-24h',
    targetPages: ['jobs']
  });
  assert.ok(ad.originalPrice > 0);
  assert.equal(ad.totalCostPkr, ad.finalPrice, 'ad totalCostPkr retains its established final-payable semantics');
  assert.equal(ad.discountAmount, Math.round(ad.originalPrice * 0.15));
  assert.equal(ad.finalPrice, ad.originalPrice - ad.discountAmount, 'ad final price reflects the central discount');

  console.log('Paid service discount tests passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
