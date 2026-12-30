import assert from 'node:assert/strict';
import {
  buildDurationFilterOptions,
  buildEligibleCommercialCatalog,
  resolveCommercialPackagePrice,
  computeAdPlacementOptionCounts,
  computeAdSubGroupCounts,
  computeMegaPackagesSummary,
  deduplicateCommercialPackages,
  filterAdminEligiblePackages,
  findEligiblePackageForCheckout,
  findActiveMatchForPackage,
  getEnabledAlertChannels,
  getEnabledMembershipOptions,
  getEnabledPaidCvTools,
  getPackageCategories,
  getPlacementShortLabel,
  getResolvedPackageFeatureLines,
  getUserActiveCommercialSnapshot,
  isCatalogPackageEligibleByPricing,
  matchesAllEnabledSubFilter,
  matchesDurationFilter,
  matchesJobTierPackage,
  matchesMembershipSubOption,
  resolveInitialModalTarget,
  resolveModalChannelAvailability,
  resolveCommercialPackagePrice,
  buildEligibleCommercialCatalog
} from '../../src/utils/subscriptionModalFilters';
import type { UserAccount } from '../../src/types/job';

function run() {
  // Admin package editor stores the authoritative amount in configuredPricePkr.
  // A stale legacy pricePkr: 0 must not mask that configured amount in either catalog surface.
  const configuredAlertPricing = {
    subscriptionFeatureCatalog: [
      { id: 'whatsapp_alerts', label: 'WhatsApp', enabled: true },
      { id: 'email_alerts', label: 'Email', enabled: true },
      { id: 'sms_alerts', label: 'SMS', enabled: true }
    ],
    subscriptionPackages: [
      { id: 'wa-configured', name: 'WhatsApp Admin Plan', enabled: true, pricingMode: 'fixed', pricePkr: 0, configuredPricePkr: 450, durationDays: 30, featureIds: ['whatsapp_alerts'] },
      { id: 'email-configured', name: 'Email Admin Plan', enabled: true, pricingMode: 'fixed', pricePkr: 0, configuredPricePkr: 275, durationDays: 30, featureIds: ['email_alerts'] },
      { id: 'sms-configured', name: 'SMS Admin Plan', enabled: true, pricingMode: 'fixed', pricePkr: 0, configuredPricePkr: 325, durationDays: 30, featureIds: ['sms_alerts'] },
      { id: 'job-unchanged', name: 'Urgent Job Package', enabled: true, pricePkr: 1200, configuredPricePkr: 1400, durationDays: 30, featureIds: ['urgent_job_posting'] },
      { id: 'ad-unchanged', name: 'Campaign Package', enabled: true, pricePkr: 2200, configuredPricePkr: 2500, durationDays: 30, featureIds: ['campaign_credits'] }
    ]
  };
  const configuredCatalog = buildEligibleCommercialCatalog(configuredAlertPricing);
  const configuredPrices = Object.fromEntries(
    configuredCatalog.eligiblePackages.map((pkg) => [pkg.id, pkg.pricePkr])
  );
  assert.equal(configuredPrices['wa-configured'], 450);
  assert.equal(configuredPrices['email-configured'], 275);
  assert.equal(configuredPrices['sms-configured'], 325);
  // The fix is scoped to subscription package price resolution; other paid products retain legacy pricePkr.
  assert.equal(configuredPrices['job-unchanged'], 1200);
  assert.equal(configuredPrices['ad-unchanged'], 2200);

  // Catalog-mode prices are recomputed by the server; configuredPricePkr may legitimately remain 0.
  // The computed display/price must win in both dashboard and modal price resolution.
  const computedCatalogPackage = {
    id: 'wa-catalog-computed',
    name: 'WhatsApp Catalog Plan',
    enabled: true,
    pricingMode: 'catalog',
    configuredPricePkr: 0,
    displayPricePkr: 450,
    pricePkr: 450,
    durationDays: 30,
    featureIds: ['whatsapp_alerts']
  };
  assert.equal(resolveCommercialPackagePrice(computedCatalogPackage), 450);
  const computedCatalog = buildEligibleCommercialCatalog({
    subscriptionFeatureCatalog: [
      { id: 'whatsapp_alerts', label: 'WhatsApp', enabled: true, pricePkr: 450, durationDays: 30, unlimitedMessages: true }
    ],
    subscriptionPackages: [computedCatalogPackage]
  });
  assert.equal(computedCatalog.eligiblePackages.find((pkg) => pkg.id === 'wa-catalog-computed')?.pricePkr, 450);

  // Checkout may only resolve a package that remains in the current eligible/visible list.
  const checkoutEligible = [{ id: 'visible-plan', enabled: true }, { id: 'visible-bundle', enabled: true }];
  assert.equal(findEligiblePackageForCheckout(checkoutEligible, 'visible-plan')?.id, 'visible-plan');
  assert.equal(findEligiblePackageForCheckout(checkoutEligible, 'hidden-disabled-plan'), null);
  assert.equal(findEligiblePackageForCheckout(checkoutEligible, ''), null);

  const samplePackages = [
    {
      id: 'wa-weekly',
      name: 'WhatsApp Weekly Alerts',
      pricePkr: 150,
      durationDays: 7,
      featureIds: ['whatsapp_alerts'],
      isIndividualFeature: true,
      enabled: true
    },
    {
      id: 'wa-monthly',
      name: 'WhatsApp Monthly Alerts',
      pricePkr: 500,
      durationDays: 30,
      featureIds: ['whatsapp_alerts'],
      isIndividualFeature: true,
      enabled: true
    },
    {
      id: 'email-15d',
      name: 'Email 15-Day Digest',
      pricePkr: 250,
      durationDays: 15,
      featureIds: ['email_alerts'],
      isIndividualFeature: true,
      enabled: true
    },
    {
      id: 'sms-monthly',
      name: 'SMS Monthly Alerts',
      pricePkr: 350,
      durationDays: 30,
      featureIds: ['sms_alerts'],
      isIndividualFeature: true,
      enabled: true
    },
    {
      id: 'early-access-monthly',
      name: 'Early Access Pro',
      pricePkr: 900,
      durationDays: 30,
      featureIds: ['early_access'],
      isIndividualFeature: true,
      enabled: true
    },
    {
      id: 'premium-membership-yearly',
      name: 'Candidate Premium Annual',
      pricePkr: 4500,
      durationDays: 365,
      featureIds: ['candidate_premium_membership'],
      isIndividualFeature: true,
      enabled: true
    },
    {
      id: 'urgent-job-pack',
      name: 'Urgent Job Pack',
      // Intentionally mentions email in copy despite having explicit non-alert featureIds
      cvBenefitsDescription: 'Includes email confirmation after urgent job post',
      pricePkr: 1200,
      durationDays: 15,
      featureIds: ['urgent_job_posting'],
      isIndividualFeature: true,
      enabled: true
    },
    {
      id: 'campaign-banner-pack',
      name: 'Header Banner Bundle',
      pricePkr: 2200,
      durationDays: 30,
      featureIds: ['campaign_credits'],
      campaignCredits: [{ placement: 'top-header', durationHours: 24, quantity: 2 }],
      isIndividualFeature: true,
      enabled: true
    },
    {
      id: 'mega-pro',
      name: 'Mega Career & Employer Bundle',
      pricePkr: 3500,
      undiscountedPricePkr: 5000,
      bundleDiscountPercent: 30,
      durationDays: 90,
      featureIds: ['whatsapp_alerts', 'email_alerts', 'early_access', 'cv_builder'],
      isIndividualFeature: false,
      enabled: true
    }
  ];

  // 1. Categories strictly follow featureIds when present, without leaking text-only mentions
  const waCats = getPackageCategories(samplePackages[0]);
  assert.equal(waCats.has('alerts_early_access'), true);
  assert.equal(waCats.has('membership_plans'), false);

  const urgentCats = getPackageCategories(samplePackages[6]);
  assert.equal(urgentCats.has('job_posting'), true);
  assert.equal(urgentCats.has('alerts_early_access'), false);

  const earlyCats = getPackageCategories(samplePackages[4]);
  assert.equal(earlyCats.has('membership_plans'), true);
  assert.equal(earlyCats.has('alerts_early_access'), false);

  const premiumCats = getPackageCategories(samplePackages[5]);
  assert.equal(premiumCats.has('membership_plans'), true);
  assert.equal(premiumCats.has('job_posting'), false);

  // 2. Backwards-compatible initial target routing from App / Hub
  const resolvedEarly = resolveInitialModalTarget({
    initialCategory: 'alerts_early_access',
    initialFeatureId: 'early_access'
  });
  assert.equal(resolvedEarly.category, 'membership_plans');
  assert.equal(resolvedEarly.membershipSubOption, 'early_access');

  const resolvedPremium = resolveInitialModalTarget({
    initialCategory: 'job_posting',
    initialFeatureId: 'candidate_premium_membership'
  });
  assert.equal(resolvedPremium.category, 'membership_plans');
  assert.equal(resolvedPremium.membershipSubOption, 'candidate_premium_membership');

  // 3. Enabled Alert Channels & filterAdminEligiblePackages exclude admin-disabled standalone channels
  const pricingDataMock = {
    earlyAccess: { enabled: true, durationHours: 24 },
    subscriptionFeatureCatalog: [
      { id: 'whatsapp_alerts', label: 'WhatsApp Job Alerts', enabled: true },
      { id: 'email_alerts', label: 'Email Job Alerts', enabled: true },
      { id: 'sms_alerts', label: 'SMS Job Alerts', enabled: false }, // Disabled by admin in catalog
      { id: 'early_access', label: 'Early Access Jobs', enabled: true },
      { id: 'candidate_premium_membership', label: 'Candidate Premium Membership', enabled: true }
    ]
  };
  const eligiblePackages = filterAdminEligiblePackages(samplePackages, pricingDataMock, {
    whatsapp: true,
    email: true,
    sms: true
  });
  assert.equal(eligiblePackages.some((p) => p.id === 'sms-monthly'), false);
  assert.equal(eligiblePackages.some((p) => p.id === 'mega-pro'), true);

  const enabledChannels = getEnabledAlertChannels(pricingDataMock, eligiblePackages, {
    whatsapp: true,
    email: true,
    sms: true
  });
  assert.deepEqual(
    enabledChannels.map((c) => ({ id: c.id, count: c.count })),
    [
      { id: 'whatsapp', count: 3 }, // wa-weekly, wa-monthly, mega-pro
      { id: 'email', count: 2 } // email-15d, mega-pro
    ]
  );

  // Also test runtime channelAvailability flag disabling email
  const whatsappOnlyChannels = getEnabledAlertChannels(pricingDataMock, eligiblePackages, {
    whatsapp: true,
    email: false,
    sms: false
  });
  assert.deepEqual(
    whatsappOnlyChannels.map((c) => c.id),
    ['whatsapp']
  );

  // 4. Membership sub-options filtering
  const membershipOptions = getEnabledMembershipOptions(pricingDataMock, eligiblePackages);
  assert.deepEqual(
    membershipOptions.map((m) => ({ id: m.id, count: m.count })),
    [
      { id: 'early_access', count: 2 }, // early-access-monthly + mega-pro
      { id: 'candidate_premium_membership', count: 1 }
    ]
  );
  assert.equal(matchesMembershipSubOption(samplePackages[4], 'early_access'), true);
  assert.equal(matchesMembershipSubOption(samplePackages[4], 'candidate_premium_membership'), false);

  // 5. Job tier & Ad placement sub-group counts
  assert.equal(matchesJobTierPackage(samplePackages[6], 'urgent'), true);
  assert.equal(matchesJobTierPackage(samplePackages[6], 'vip_bundle'), false);

  const adCounts = computeAdSubGroupCounts(
    [{ group: 'campaign_ads' }, { group: 'banners' }],
    eligiblePackages,
    pricingDataMock.subscriptionFeatureCatalog
  );
  assert.deepEqual(adCounts, {
    campaign_ads: 1,
    banners: 2, // 1 placement + campaign-banner-pack
    advertisements: 0
  });

  // 6. Dynamic duration filter generation & filtering
  const alertPackages = eligiblePackages.filter((p) => getPackageCategories(p).has('alerts_early_access'));
  const durations = buildDurationFilterOptions(alertPackages);
  assert.deepEqual(
    durations.map((d) => ({ key: d.key, label: d.label, count: d.count })),
    [
      { key: 'all', label: 'All Durations', count: 4 },
      { key: '7', label: 'Weekly (7d)', count: 1 },
      { key: '15', label: '15 Days', count: 1 },
      { key: '30', label: 'Monthly (30d)', count: 1 },
      { key: '90', label: 'Quarterly (90d)', count: 1 }
    ]
  );
  assert.equal(
    alertPackages.filter((p) => matchesDurationFilter(p, '7')).length,
    1
  );
  assert.equal(
    alertPackages.filter((p) => matchesDurationFilter(p, '15')).length,
    1
  );

  // 7. Highlighted Mega Packages discount & savings summary
  const megaSummary = computeMegaPackagesSummary(eligiblePackages);
  assert.equal(megaSummary.count, 1);
  assert.equal(megaSummary.maxDiscountPercent, 30);
  assert.equal(megaSummary.maxSavingsPkr, 1500);
  assert.equal(megaSummary.minPricePkr, 3500);

  // 8. Active User Commercial Snapshot (Start/End dates, active counts, auto-renew, package match)
  const nowMs = Date.parse('2026-12-01T00:00:00Z');
  const mockUser: UserAccount = {
    id: 'usr-1',
    name: 'Test User',
    email: 'test@example.com',
    plan: 'Monthly',
    membershipStatus: 'Active',
    membershipTier: 'Mega Career & Employer Bundle',
    activationDate: '2026-11-15T00:00:00Z',
    subscriptionExpiresAt: '2026-12-31T00:00:00Z',
    walletBalance: 4500,
    autoRenew: true,
    autoRenewMaxCycles: 3,
    autoRenewCyclesRemaining: 2,
    subscriptionEntitlements: {
      whatsapp_alerts: {
        enabled: true,
        grantedAt: '2026-11-15T00:00:00Z',
        expiresAt: '2026-12-31T00:00:00Z',
        unlimitedMessages: true
      },
      early_access: {
        enabled: true,
        grantedAt: '2026-11-20T00:00:00Z',
        expiresAt: '2026-12-20T00:00:00Z'
      }
    }
  };

  const snapshot = getUserActiveCommercialSnapshot(mockUser, pricingDataMock, nowMs);
  assert.equal(snapshot.isPaidMember, true);
  assert.equal(snapshot.planName, 'Mega Career & Employer Bundle');
  assert.equal(snapshot.daysRemaining, 30);
  assert.equal(snapshot.startedAtText !== null, true);
  assert.equal(snapshot.expiresAtText !== null, true);
  assert.equal(snapshot.activeItems.length, 2);
  assert.equal(snapshot.activeCountByCategory.alerts_early_access, 1);
  assert.equal(snapshot.activeCountByCategory.membership_plans, 1);
  assert.equal(snapshot.activeCountByCategory.mega_packages, 1);

  const matchedMega = findActiveMatchForPackage(samplePackages[8], snapshot);
  assert.equal(matchedMega.isActive, true);
  assert.equal(matchedMega.startedAtText !== null, true);
  assert.equal(matchedMega.expiresAtText !== null, true);

  const unmatchedUrgent = findActiveMatchForPackage(samplePackages[6], snapshot);
  assert.equal(unmatchedUrgent.isActive, false);

  // 9. Admin-enabled alert channels & membership options stay visible even with count === 0
  const zeroPackageSmsPricing = {
    earlyAccess: { enabled: true, durationHours: 24 },
    subscriptionFeatureCatalog: [
      { id: 'whatsapp_alerts', label: 'WhatsApp', enabled: true },
      { id: 'email_alerts', label: 'Email', enabled: true },
      { id: 'sms_alerts', label: 'SMS', enabled: true },
      { id: 'early_access', label: 'Early Access', enabled: true },
      { id: 'candidate_premium_membership', label: 'Premium Membership', enabled: true }
    ]
  };
  const channelsWithZeroSms = getEnabledAlertChannels(zeroPackageSmsPricing, [], {
    whatsapp: true,
    email: true,
    sms: true
  });
  assert.deepEqual(
    channelsWithZeroSms.map((c) => ({ id: c.id, count: c.count })),
    [
      { id: 'whatsapp', count: 0 },
      { id: 'email', count: 0 },
      { id: 'sms', count: 0 }
    ]
  );
  const zeroMembershipOptions = getEnabledMembershipOptions(zeroPackageSmsPricing, []);
  assert.equal(zeroMembershipOptions.length, 2);

  // 10. Smart deduplication prevents duplicate synthetic feature:<id> when exact single-feature package exists
  const deduped = deduplicateCommercialPackages([
    {
      id: 'pkg-wa-500',
      name: 'WhatsApp 30d Plan',
      pricePkr: 500,
      durationDays: 30,
      featureIds: ['whatsapp_alerts'],
      isIndividualFeature: false,
      enabled: true
    },
    {
      id: 'feature:whatsapp_alerts',
      name: 'WhatsApp Job Alerts',
      pricePkr: 500,
      durationDays: 30,
      featureIds: ['whatsapp_alerts'],
      isIndividualFeature: true,
      enabled: true
    },
    {
      id: 'feature:email_alerts',
      name: 'Email Job Alerts',
      pricePkr: 250,
      durationDays: 30,
      featureIds: ['email_alerts'],
      isIndividualFeature: true,
      enabled: true
    }
  ]);
  assert.equal(deduped.some((p) => p.id === 'pkg-wa-500'), true);
  assert.equal(deduped.some((p) => p.id === 'feature:whatsapp_alerts'), false);
  assert.equal(deduped.some((p) => p.id === 'feature:email_alerts'), true);

  // 11. Placement short labels, counts & paid CV tools
  assert.equal(getPlacementShortLabel('top-header'), 'Top Header Banner');
  assert.equal(getPlacementShortLabel('dynamic-announcement-card'), 'Announcement Card');
  const placementCounts = computeAdPlacementOptionCounts(
    [{ id: 'top-header', durationOptions: [{ id: '1d' }, { id: '7d' }] }],
    eligiblePackages,
    pricingDataMock.subscriptionFeatureCatalog
  );
  assert.equal(placementCounts['top-header'], 3); // 2 durations + campaign-banner-pack

  const paidCvTools = getEnabledPaidCvTools({
    cvBuilder: {
      packages: [
        { id: 'cvp-1', name: 'Pro Exports', enabled: true, pricePkr: 400, durationDays: 30, cvCreateLimit: 5, pdfExportLimit: 5, atsExportLimit: 5, noWatermark: true },
        { id: 'cvp-free', name: 'Free Pack', enabled: true, pricePkr: 0 }
      ],
      templates: [
        { id: 't-free', name: 'Basic', enabled: true, free: true, pricePkr: 0 },
        { id: 't-exec', name: 'Executive', enabled: true, free: false, pricePkr: 250, cvCreateLimit: 3, pdfExportLimit: 3, atsExportLimit: 3, exportWatermarkMode: 'never' }
      ]
    }
  });
  assert.equal(paidCvTools.length, 2);
  assert.equal(paidCvTools[0].pricePkr, 250);
  assert.equal(paidCvTools[1].pricePkr, 400);

  // 12. resolveModalChannelAvailability keeps Admin-enabled alert channels & packages visible
  // even when global broadcast flags (FeatureFlags) default to false
  const pricingWithEnabledAlertCatalogAndFixedSms = {
    subscriptionFeatureCatalog: [
      { id: 'whatsapp_alerts', label: 'WhatsApp', enabled: true, pricePkr: 500 },
      { id: 'email_alerts', label: 'Email', enabled: true, pricePkr: 300 },
      { id: 'sms_alerts', label: 'SMS', enabled: false, pricePkr: 0 }
    ],
    subscriptionPackages: [
      {
        id: 'sms-fixed-pack',
        name: 'SMS Instant Alerts Fixed',
        pricingMode: 'fixed',
        pricePkr: 350,
        durationDays: 30,
        featureIds: ['sms_alerts'],
        enabled: true
      }
    ]
  };
  const resolvedWithBroadcastDefaultsFalse = resolveModalChannelAvailability(
    pricingWithEnabledAlertCatalogAndFixedSms,
    { whatsapp: false, email: false, sms: false }
  );
  assert.deepEqual(resolvedWithBroadcastDefaultsFalse, {
    whatsapp: true,
    email: true,
    sms: true
  });

  const eligibleWithAllAlerts = filterAdminEligiblePackages(
    samplePackages,
    pricingWithEnabledAlertCatalogAndFixedSms,
    resolvedWithBroadcastDefaultsFalse
  );
  const resolvedChannels = getEnabledAlertChannels(
    pricingWithEnabledAlertCatalogAndFixedSms,
    eligibleWithAllAlerts,
    resolvedWithBroadcastDefaultsFalse
  );
  assert.deepEqual(
    resolvedChannels.map((c) => c.id),
    ['whatsapp', 'email', 'sms']
  );

  // Disabled channel with no enabled packages and disabled flag stays hidden
  const resolvedDisabledSms = resolveModalChannelAvailability(
    {
      subscriptionFeatureCatalog: [
        { id: 'whatsapp_alerts', enabled: true },
        { id: 'email_alerts', enabled: false },
        { id: 'sms_alerts', enabled: false }
      ],
      subscriptionPackages: []
    },
    { whatsapp: true, email: false, sms: false }
  );
  assert.deepEqual(resolvedDisabledSms, {
    whatsapp: true,
    email: false,
    sms: false
  });

  // 13. matchesAllEnabledSubFilter covers All view channel & category filter buttons
  assert.equal(matchesAllEnabledSubFilter(samplePackages[0], 'all'), true);
  assert.equal(matchesAllEnabledSubFilter(samplePackages[0], 'whatsapp'), true);
  assert.equal(matchesAllEnabledSubFilter(samplePackages[0], 'email'), false);
  assert.equal(matchesAllEnabledSubFilter(samplePackages[2], 'email'), true);
  assert.equal(matchesAllEnabledSubFilter(samplePackages[3], 'sms'), true);
  assert.equal(matchesAllEnabledSubFilter(samplePackages[0], 'alerts_early_access'), true);
  assert.equal(matchesAllEnabledSubFilter(samplePackages[4], 'membership_plans'), true);
  assert.equal(matchesAllEnabledSubFilter(samplePackages[6], 'job_posting'), true);
  assert.equal(matchesAllEnabledSubFilter(samplePackages[7], 'ads_campaigns'), true);
  assert.equal(matchesAllEnabledSubFilter(samplePackages[8], 'cv_career'), true);
  assert.equal(matchesAllEnabledSubFilter(samplePackages[8], 'mega_packages'), true);

  // 14. isCatalogPackageEligibleByPricing excludes broken catalog-mode packages referencing disabled catalog features
  const catalogPricingMock = {
    subscriptionFeatureCatalog: [
      {
        id: 'whatsapp_alerts',
        label: 'WhatsApp Priority Alerts',
        enabled: true,
        pricePkr: 400,
        durationDays: 30,
        unlimitedMessages: true
      },
      {
        id: 'sms_alerts',
        label: 'SMS Alerts',
        enabled: false,
        pricePkr: 0,
        durationDays: 15,
        monthlyMessageQuota: 80
      },
      {
        id: 'email_alerts',
        label: 'Email Digest Pro',
        enabled: true,
        pricePkr: 250,
        durationDays: 45,
        unlimitedMessages: false,
        monthlyMessageQuota: 120
      }
    ],
    subscriptionReminderSettings: {
      whatsappEnabled: true,
      whatsappDaysBefore: 5,
      emailEnabled: false,
      smsEnabled: true,
      daysBefore: 3
    },
    subscriptionPackages: [
      {
        id: 'sms-broken-catalog',
        name: 'SMS Catalog Disabled',
        pricingMode: 'catalog',
        featureIds: ['sms_alerts'],
        enabled: true
      },
      {
        id: 'sms-fixed-custom',
        name: 'SMS Fixed Custom',
        pricingMode: 'fixed',
        pricePkr: 350,
        durationDays: 30,
        featureIds: ['sms_alerts'],
        enabled: true
      },
      {
        id: 'wa-catalog-live',
        name: 'WhatsApp Catalog Active',
        pricingMode: 'catalog',
        featureIds: ['whatsapp_alerts'],
        enabled: true
      }
    ]
  };
  assert.equal(
    isCatalogPackageEligibleByPricing(catalogPricingMock.subscriptionPackages[0], catalogPricingMock),
    false
  );
  assert.equal(
    isCatalogPackageEligibleByPricing(catalogPricingMock.subscriptionPackages[1], catalogPricingMock),
    true
  );
  assert.equal(
    isCatalogPackageEligibleByPricing(catalogPricingMock.subscriptionPackages[2], catalogPricingMock),
    true
  );

  // 15. Enriched getEnabledAlertChannels exposes Admin quotas, duration, labels, and expiry reminders
  const enrichedChannels = getEnabledAlertChannels(
    catalogPricingMock,
    filterAdminEligiblePackages(catalogPricingMock.subscriptionPackages, catalogPricingMock, {
      whatsapp: true,
      email: true,
      sms: true
    }),
    { whatsapp: true, email: true, sms: true }
  );
  const waEnriched = enrichedChannels.find((c) => c.id === 'whatsapp');
  const emailEnriched = enrichedChannels.find((c) => c.id === 'email');
  const smsEnriched = enrichedChannels.find((c) => c.id === 'sms');
  assert.equal(waEnriched?.catalogLabel, 'WhatsApp Priority Alerts');
  assert.equal(waEnriched?.unlimitedMessages, true);
  assert.equal(waEnriched?.durationDays, 30);
  assert.equal(waEnriched?.reminderEnabled, true);
  assert.equal(waEnriched?.reminderDaysBefore, 5);
  assert.equal(emailEnriched?.unlimitedMessages, false);
  assert.equal(emailEnriched?.monthlyMessageQuota, 120);
  assert.equal(emailEnriched?.durationDays, 45);
  assert.equal(emailEnriched?.reminderEnabled, false);
  assert.equal(smsEnriched?.count, 1); // Only fixed package counts; broken catalog package excluded

  // 16. getResolvedPackageFeatureLines resolves live overrides & filters stale auto-generated alert lines
  const pkgWithOverrides = {
    id: 'pkg-email-override',
    name: 'Email Custom Quota',
    featureIds: ['email_alerts'],
    featureOverrides: {
      email_alerts: {
        unlimitedMessages: false,
        monthlyMessageQuota: 500
      }
    },
    features: ['120 Email alerts / month', '30-day active validity', 'Priority inbox delivery'],
    enabled: true
  };
  const resolvedLines = getResolvedPackageFeatureLines(pkgWithOverrides, catalogPricingMock);
  assert.equal(resolvedLines.includes('Email Digest Pro (500 alerts/mo quota)'), true);
  assert.equal(resolvedLines.includes('Priority inbox delivery'), true);
  assert.equal(resolvedLines.includes('120 Email alerts / month'), false);
  assert.equal(resolvedLines.includes('30-day active validity'), false);

  // 17. Fixed/manual plans must use the Admin-configured price, not stale legacy zero.
  const staleFixedPrice = {
    id: 'fixed-wa-admin-price',
    name: 'WhatsApp Admin Fixed Plan',
    pricingMode: 'fixed',
    configuredPricePkr: 1250,
    displayPricePkr: 1250,
    pricePkr: 0,
    undiscountedPricePkr: 0,
    durationDays: 30,
    featureIds: ['whatsapp_alerts'],
    enabled: true
  };
  assert.equal(resolveCommercialPackagePrice(staleFixedPrice), 1250);
  const fixedCatalog = buildEligibleCommercialCatalog({
    subscriptionFeatureCatalog: [{ id: 'whatsapp_alerts', label: 'WhatsApp', enabled: true, pricePkr: 500 }],
    subscriptionPackages: [staleFixedPrice]
  }, { whatsapp: true, email: false, sms: false });
  const fixedCatalogPlan = fixedCatalog.eligiblePackages.find((pkg: any) => pkg.id === 'fixed-wa-admin-price');
  assert.equal(fixedCatalogPlan?.pricePkr, 1250);
  assert.equal(fixedCatalogPlan?.undiscountedPricePkr, 1250);
  const fixedCatalogWithCentralDiscount = buildEligibleCommercialCatalog({
    paidServiceDiscounts: {
      enabled: true,
      services: { subscriptions: { enabled: true, percent: 20 } }
    },
    subscriptionFeatureCatalog: [{ id: 'whatsapp_alerts', label: 'WhatsApp', enabled: true, pricePkr: 500 }],
    subscriptionPackages: [staleFixedPrice]
  }, { whatsapp: true, email: false, sms: false });
  const discountedFixedCatalogPlan = fixedCatalogWithCentralDiscount.eligiblePackages.find(
    (pkg: any) => pkg.id === 'fixed-wa-admin-price'
  );
  assert.equal(discountedFixedCatalogPlan?.pricePkr, 1000);
  assert.equal(discountedFixedCatalogPlan?.undiscountedPricePkr, 1250);

  // An explicit Admin-configured zero is a genuine free override, not a reason to fall back.
  assert.equal(resolveCommercialPackagePrice({
    pricingMode: 'fixed',
    configuredPricePkr: 0,
    displayPricePkr: 950,
    pricePkr: 950
  }), 0);

  // Catalog packages retain their computed catalog price even if another field is zero.
  assert.equal(resolveCommercialPackagePrice({
    pricingMode: 'catalog',
    pricePkr: 375,
    displayPricePkr: 0,
    configuredPricePkr: 0
  }), 375);

  console.log('subscription_modal_filters_tests passed');
}

run();

