process.env.IS_TEST = 'true';

import assert from 'node:assert/strict';
import { DEFAULT_AD_PRICING_CONFIG, DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG } from '../../src/types/ad';
import { PricingRepository } from '../db/repositories/PricingRepository';

async function run() {
  const makeCampaignConfig = (updates: Record<string, unknown> = {}) => {
    const config = JSON.parse(JSON.stringify(DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG));
    const placement = config.placementOptions.find((item: any) => item.id === 'top-header');
    Object.assign(placement, updates);
    return config;
  };

  const setPricing = (campaignCustomizationConfig: any) => {
    PricingRepository.setMockCollection({
      findOne: async () => ({
        key: 'authoritative_pricing_config',
        settings: {
          adPricingConfig: JSON.parse(JSON.stringify(DEFAULT_AD_PRICING_CONFIG)),
          campaignCustomizationConfig
        }
      })
    });
  };

  try {
    setPricing(makeCampaignConfig({ isEnabled: false }));
    await assert.rejects(
      () => PricingRepository.calculateAdPrice({
        placement: 'top-header',
        durationUnit: 'hours',
        durationValue: 1,
        targetPages: ['jobs']
      }),
      /placement is currently disabled or unavailable/,
      'server rejects a disabled placement even when it is not a landing-page placement'
    );

    const disabledDurationConfig = makeCampaignConfig({
      minDurationHours: 1,
      allowedDurationIds: ['fullday-24h']
    });
    const disabledDuration = disabledDurationConfig.durationPresets.find((item: any) => item.id === 'fullday-24h');
    disabledDuration.isEnabled = false;
    setPricing(disabledDurationConfig);
    await assert.rejects(
      () => PricingRepository.calculateAdPrice({
        placement: 'top-header',
        durationPresetId: 'fullday-24h',
        durationUnit: 'days',
        durationValue: 1,
        targetPages: ['jobs']
      }),
      /duration package is no longer enabled/,
      'server rejects a globally disabled duration even if the placement allowlist still contains it'
    );

    const customDisabledByDefault = makeCampaignConfig({ minDurationHours: 1 });
    setPricing(customDisabledByDefault);
    await assert.rejects(
      () => PricingRepository.calculateAdPrice({
        placement: 'top-header',
        durationPresetId: 'custom',
        durationUnit: 'days',
        durationValue: 2,
        targetPages: ['jobs']
      }),
      /Custom campaign duration is not enabled for this placement/,
      'server rejects custom duration when the administrator has not enabled it'
    );

    const customAllowedForHeader = makeCampaignConfig({ minDurationHours: 1 });
    customAllowedForHeader.formRules.allowCustomDateRange = true;
    customAllowedForHeader.formRules.allowCustomDateRangePlacementIds = ['top-header'];
    setPricing(customAllowedForHeader);
    const customHeaderPrice = await PricingRepository.calculateAdPrice({
      placement: 'top-header',
      durationPresetId: 'custom',
      durationUnit: 'days',
      durationValue: 2,
      targetPages: ['jobs']
    });
    assert.equal(customHeaderPrice.durationHours, 48, 'custom duration works for a placement explicitly selected by the administrator');

    await assert.rejects(
      () => PricingRepository.calculateAdPrice({
        placement: 'feed-inline',
        durationPresetId: 'custom',
        durationUnit: 'days',
        durationValue: 2,
        targetPages: ['jobs']
      }),
      /Custom campaign duration is not enabled for this placement/,
      'custom duration remains unavailable on a different placement not selected by the administrator'
    );

    const customFreePlacement = makeCampaignConfig({ minDurationHours: 1, isFreeOverride: true });
    customFreePlacement.formRules.allowCustomDateRange = true;
    customFreePlacement.formRules.allowCustomDateRangePlacementIds = ['top-header'];
    setPricing(customFreePlacement);
    await assert.rejects(
      () => PricingRepository.calculateAdPrice({
        placement: 'top-header',
        durationPresetId: 'custom',
        durationUnit: 'days',
        durationValue: 2,
        targetPages: ['jobs']
      }),
      /Custom campaign duration is not enabled for this placement/,
      'custom duration cannot be enabled for a placement configured as free'
    );

    setPricing(makeCampaignConfig({ minDurationHours: 24, percentageUpliftPercent: 25 }));
    const calculated = await PricingRepository.calculateAdPrice({
      placement: 'top-header',
      durationUnit: 'days',
      durationValue: 1,
      targetPages: ['jobs']
    });
    assert.equal(calculated.durationHours, 24, 'one day resolves to 24 hours');
    assert.equal(calculated.finalPrice, 1250, '25% uplift is applied after the 1.25x placement multiplier');

    await assert.rejects(
      () => PricingRepository.calculateAdPrice({
        placement: 'top-header',
        durationUnit: 'hours',
        durationValue: 23,
        targetPages: ['jobs']
      }),
      /minimum campaign duration.*24 hour/,
      'server rejects a campaign shorter than the configured minimum'
    );

    setPricing(makeCampaignConfig({ minDurationHours: 1, percentageUpliftPercent: 25, fixedPriceOverridePkr: 200 }));
    const fixed = await PricingRepository.calculateAdPrice({
      placement: 'top-header',
      durationUnit: 'hours',
      durationValue: 1,
      targetPages: ['jobs']
    });
    assert.equal(fixed.finalPrice, 200, 'fixed PKR rate takes precedence over multiplier and percentage uplift');

    setPricing(makeCampaignConfig({ minDurationHours: 1, isFreeOverride: true, fixedPriceOverridePkr: 200 }));
    const free = await PricingRepository.calculateAdPrice({
      placement: 'top-header',
      durationUnit: 'hours',
      durationValue: 1,
      targetPages: ['jobs']
    });
    assert.equal(free.finalPrice, 0, 'free placement override remains higher priority than fixed pricing');

    const legacyCampaignConfig = JSON.parse(JSON.stringify(DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG));
    const legacyFeedInline = legacyCampaignConfig.placementOptions.find((item: any) => item.id === 'feed-inline');
    delete legacyFeedInline.allowedPageIds;
    setPricing(legacyCampaignConfig);
    const feedInlineJobs = await PricingRepository.calculateAdPrice({
      placement: 'feed-inline',
      durationUnit: 'hours',
      durationValue: 24,
      targetPages: ['jobs']
    });
    assert.deepEqual(feedInlineJobs.targetPages, ['jobs'], 'feed-inline campaigns retain the Jobs feed as their supported target');
    await assert.rejects(
      () => PricingRepository.calculateAdPrice({
        placement: 'feed-inline',
        durationUnit: 'hours',
        durationValue: 24,
        targetPages: ['alerts']
      }),
      /placement is only available on the landing page jobs section/,
      'server rejects an Alerts target for a placement rendered only in the Jobs feed'
    );
    await assert.rejects(
      () => PricingRepository.calculateAdPrice({
        placement: 'feed-inline',
        durationUnit: 'hours',
        durationValue: 24,
        targetPages: ['all']
      }),
      /placement is only available on the landing page jobs section/,
      'server rejects a site-wide target that has no feed-inline slot outside Jobs'
    );

    setPricing(makeCampaignConfig());
    await assert.rejects(
      () => PricingRepository.update({
        campaignCustomizationConfig: { placementOptions: [{ id: 'top-header', minDurationHours: 0 }] }
      }),
      /minDurationHours must be an integer between 1 and 2160/,
      'invalid minimum duration is rejected before persistence'
    );
    await assert.rejects(
      () => PricingRepository.update({
        campaignCustomizationConfig: { placementOptions: [{ id: 'top-header', percentageUpliftPercent: 1001 }] }
      }),
      /percentageUpliftPercent/,
      'percentage uplift above the supported limit is rejected'
    );

    setPricing(makeCampaignConfig({
      minDurationHours: 1,
      rateEditMode: 'manual',
      timeframeFixedRatesPkr: { hourly: 150, daily: 2200 }
    }));
    const manualHourly = await PricingRepository.calculateAdPrice({
      placement: 'top-header',
      durationUnit: 'hours',
      durationValue: 2,
      targetPages: ['jobs']
    });
    assert.equal(manualHourly.finalPrice, 300, 'manual hourly rate applies per hour when rateEditMode is manual');

    const manualDaily = await PricingRepository.calculateAdPrice({
      placement: 'top-header',
      durationUnit: 'days',
      durationValue: 1,
      targetPages: ['jobs']
    });
    assert.equal(manualDaily.finalPrice, 2200, 'manual daily rate applies independently for 24h');

    setPricing(makeCampaignConfig({
      minDurationHours: 1,
      rateEditMode: 'multiplier',
      percentageUpliftPercent: 25,
      timeframeFixedRatesPkr: { hourly: 150, daily: 2200 }
    }));
    const backToMultiplier = await PricingRepository.calculateAdPrice({
      placement: 'top-header',
      durationUnit: 'days',
      durationValue: 1,
      targetPages: ['jobs']
    });
    assert.equal(backToMultiplier.finalPrice, 1250, 'switching back to multiplier ignores preserved manual rates');

    // Verify placementImageLayouts server-side validation and persistence
    let persistedLayoutsPayload: any = null;
    PricingRepository.setMockCollection({
      findOne: async () => ({
        key: 'authoritative_pricing_config',
        settings: {
          adPricingConfig: JSON.parse(JSON.stringify(DEFAULT_AD_PRICING_CONFIG)),
          campaignCustomizationConfig: JSON.parse(JSON.stringify(DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG))
        }
      }),
      updateOne: async (_filter: any, updateDoc: any) => {
        persistedLayoutsPayload = updateDoc?.$set?.settings?.campaignCustomizationConfig?.placementImageLayouts;
        return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
      }
    } as any);

    await assert.rejects(
      () =>
        PricingRepository.update({
          campaignCustomizationConfig: {
            placementImageLayouts: {
              'feed-inline': { layoutMode: 'floating-bad' as any, imagePercent: 25, imageFit: 'contain' }
            }
          }
        }),
      /layoutMode must be left, right, top, background, or hidden/,
      'invalid placementImageLayouts.layoutMode is rejected'
    );

    await assert.rejects(
      () =>
        PricingRepository.update({
          campaignCustomizationConfig: {
            placementImageLayouts: {
              'feed-inline': { layoutMode: 'left', imagePercent: 10, imageFit: 'contain' }
            }
          }
        }),
      /imagePercent must be between 15 and 70/,
      'out-of-range placementImageLayouts.imagePercent is rejected'
    );

    await assert.rejects(
      () =>
        PricingRepository.update({
          campaignCustomizationConfig: {
            placementImageLayouts: {
              'top-header': { layoutMode: 'background', imagePercent: 25, imageFit: 'contain', backgroundOverlayOpacity: 10 }
            }
          }
        }),
      /backgroundOverlayOpacity must be between 20 and 95/,
      'out-of-range backgroundOverlayOpacity is rejected'
    );

    const updatedLayoutConfig = await PricingRepository.update({
      campaignCustomizationConfig: {
        placementImageLayouts: {
          'feed-inline': {
            enabled: true,
            layoutMode: 'right',
            imagePercent: 25,
            imageFit: 'contain',
            imageAspectPreset: 'tall',
            backgroundOverlayOpacity: 72,
            imageFocalPosition: 'top',
            frameStyle: 'glass'
          }
        }
      }
    });
    assert.equal(
      updatedLayoutConfig.campaignCustomizationConfig?.placementImageLayouts?.['feed-inline']?.layoutMode,
      'right',
      'valid placementImageLayouts update persists layoutMode'
    );
    assert.equal(
      updatedLayoutConfig.campaignCustomizationConfig?.placementImageLayouts?.['feed-inline']?.imagePercent,
      25,
      'valid placementImageLayouts update persists imagePercent'
    );
    assert.ok(persistedLayoutsPayload?.['popup-modal'], 'default layouts for other placements are preserved on update');

    // Verify AdminAdHub removes Rate Card & Pricing Matrix AND Card Image & Creative Layouts from setup-only mode
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { AdminAdHub } = await import('../../src/components/ads/AdminAdHub');
    const { AdminPlacementImageStudio } = await import('../../src/components/ads/AdminPlacementImageStudio');
    const { InlineFeedAd } = await import('../../src/components/ads/InlineFeedAd');
    const { TopBannerAd } = await import('../../src/components/ads/TopBannerAd');
    const { RotatingPromoBannersSection, RotatingAnnouncementCardsSection } = await import(
      '../../src/components/ads/RotatingPlacementWidgets'
    );

    const setupOnlyHtml = renderToStaticMarkup(
      React.createElement(AdminAdHub, {
        ads: [],
        onAddAd: () => {},
        onUpdateAd: () => {},
        onDeleteAd: () => {},
        onResetAdMetrics: () => {},
        canManageAdConfiguration: true,
        isPricingReady: true,
        mode: 'setup-only'
      })
    );
    assert.ok(
      !setupOnlyHtml.includes('Rate Card &amp; Pricing Matrix') && !setupOnlyHtml.includes('Rate Card & Pricing Matrix'),
      'setup-only mode (Campaign Setup, Slots & Rates) must not show Rate Card & Pricing Matrix tab'
    );
    assert.ok(
      !setupOnlyHtml.includes('Card Image &amp; Creative Layouts') && !setupOnlyHtml.includes('Card Image & Creative Layouts'),
      'setup-only mode (Campaign Setup, Slots & Rates) must not show duplicate Card Image & Creative Layouts tab'
    );

    const rateCardOnlyHtml = renderToStaticMarkup(
      React.createElement(AdminAdHub, {
        ads: [],
        onAddAd: () => {},
        onUpdateAd: () => {},
        onDeleteAd: () => {},
        onResetAdMetrics: () => {},
        canManageAdConfiguration: true,
        isPricingReady: true,
        mode: 'rate-card-only'
      })
    );
    assert.ok(
      rateCardOnlyHtml.includes('Rate Card &amp; Pricing Matrix'),
      'rate-card-only workspace still shows Rate Card & Pricing Matrix tab'
    );
    assert.ok(
      rateCardOnlyHtml.includes('Card Image &amp; Creative Layouts'),
      'rate-card-only workspace includes Card Image & Creative Layouts sub-tab'
    );

    // Verify AdminPlacementImageStudio Live Preview renders Left Side horizontally without flex-col fallback
    const studioLeftHtml = renderToStaticMarkup(
      React.createElement(AdminPlacementImageStudio, {
        layouts: {
          'feed-inline': {
            enabled: true,
            layoutMode: 'left',
            imagePercent: 25,
            imageFit: 'contain',
            imageAspectPreset: 'balanced',
            backgroundOverlayOpacity: 70,
            imageFocalPosition: 'center',
            frameStyle: 'glass'
          }
        },
        onChangeLayout: () => {},
        onReplaceAllLayouts: () => {},
        onSave: () => {}
      })
    );
    assert.ok(studioLeftHtml.includes('flex flex-row items-center'), 'Live preview uses flex-row for Left Side');
    assert.ok(studioLeftHtml.includes('flex-basis:25%'), 'Live preview applies explicit 25% flex-basis for Left Side');

    // Verify InlineFeedAd, TopBannerAd, PromoBanner, and AnnouncementCard keep Left/Right side-by-side at all widths
    const sampleAd: any = {
      id: 'ad-test-1',
      title: 'Test Campaign',
      type: 'card',
      targetPages: ['all'],
      placement: 'feed-inline',
      status: 'active',
      headline: 'Hire Senior Engineers',
      bodyText: 'Apply directly through our verified portal.',
      imageUrl: 'https://example.com/poster.png',
      ctaText: 'Apply Now',
      ctaUrl: 'https://example.com/apply',
      theme: 'emerald',
      dismissable: false,
      impressions: 0,
      clicks: 0,
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01'
    };

    const leftLayout25: any = {
      enabled: true,
      layoutMode: 'left',
      imagePercent: 25,
      imageFit: 'contain',
      imageAspectPreset: 'balanced',
      backgroundOverlayOpacity: 70,
      imageFocalPosition: 'center',
      frameStyle: 'glass'
    };

    const split25RightHtml = renderToStaticMarkup(
      React.createElement(InlineFeedAd, {
        ad: sampleAd,
        onAdClick: () => {},
        imageLayout: { ...leftLayout25, layoutMode: 'right' }
      })
    );
    assert.ok(split25RightHtml.includes('flex-basis:25%'), 'InlineFeedAd applies explicit 25% flex-basis');
    assert.ok(split25RightHtml.includes('flex flex-row-reverse'), 'InlineFeedAd positions image on the right at all widths');
    assert.ok(split25RightHtml.includes('object-contain'), 'InlineFeedAd uses object-contain for full uncropped image display');

    const topBannerLeftHtml = renderToStaticMarkup(
      React.createElement(TopBannerAd, {
        ads: [{ ...sampleAd, placement: 'top-header', type: 'banner' }],
        currentPage: 'jobs',
        onAdClick: () => {},
        imageLayout: leftLayout25
      })
    );
    assert.ok(topBannerLeftHtml.includes('flex flex-row items-center'), 'TopBannerAd uses flex-row when Left Side is enabled');
    assert.ok(topBannerLeftHtml.includes('flex-basis:25%'), 'TopBannerAd applies explicit 25% split width');

    const promoBannerLeftHtml = renderToStaticMarkup(
      React.createElement(RotatingPromoBannersSection, {
        ads: [{ ...sampleAd, placement: 'promo-discount-banner', type: 'banner' }],
        activeBanners: [],
        imageLayout: leftLayout25,
        onPaidAdCta: () => {},
        onPromoBannerCta: () => {}
      })
    );
    assert.ok(promoBannerLeftHtml.includes('flex flex-row items-center'), 'PromoBanner uses flex-row when Left Side is enabled');
    assert.ok(promoBannerLeftHtml.includes('flex-basis:25%'), 'PromoBanner applies explicit 25% split width');

    const announcementLeftHtml = renderToStaticMarkup(
      React.createElement(RotatingAnnouncementCardsSection, {
        activeCards: [],
        paidAnnouncementAds: [{ ...sampleAd, placement: 'dynamic-announcement-card', type: 'banner' }],
        showPromoDesktop: false,
        showPromoMobile: false,
        imageLayout: leftLayout25,
        onPaidAdCta: () => {},
        onAdDestination: () => {}
      })
    );
    assert.ok(announcementLeftHtml.includes('flex flex-row items-center'), 'AnnouncementCard uses flex-row when Left Side is enabled');
    assert.ok(announcementLeftHtml.includes('flex-basis:25%'), 'AnnouncementCard applies explicit 25% split width');

    const bgHtml = renderToStaticMarkup(
      React.createElement(InlineFeedAd, {
        ad: sampleAd,
        onAdClick: () => {},
        imageLayout: {
          enabled: true,
          layoutMode: 'background',
          imagePercent: 30,
          imageFit: 'cover',
          imageAspectPreset: 'balanced',
          backgroundOverlayOpacity: 78,
          imageFocalPosition: 'top',
          frameStyle: 'glass'
        }
      })
    );
    assert.ok(bgHtml.includes('linear-gradient'), 'InlineFeedAd renders readability overlay scrim in background mode');

    console.log('Ad campaign pricing tests passed.');
  } finally {
    PricingRepository.setMockCollection(null);
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
