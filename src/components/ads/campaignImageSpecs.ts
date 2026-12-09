import { AdPlacement } from '../../types/ad';

export interface CampaignImageSpec {
  width: number;
  height: number;
  aspectRatio: string;
  label: string;
  guidance: string;
}

/**
 * Recommended single-source artwork sizes for paid visual placements.
 * The same uploaded image is served to desktop and mobile; CSS scales it
 * responsively while preserving the full artwork by default.
 */
const CAMPAIGN_IMAGE_SPECS: Partial<Record<AdPlacement, CampaignImageSpec>> = {
  'top-header': {
    width: 1600,
    height: 400,
    aspectRatio: '4:1',
    label: 'Top Header Banner',
    guidance: 'Wide landscape artwork. Keep important text and logos away from the outer 5% edges.'
  },
  'feed-inline': {
    width: 1200,
    height: 600,
    aspectRatio: '2:1',
    label: 'Inline Job Feed Card',
    guidance: 'Landscape artwork that remains readable in a compact card on mobile.'
  },
  'promo-discount-banner': {
    width: 1200,
    height: 500,
    aspectRatio: '12:5',
    label: 'Promotional Banner',
    guidance: 'Wide promotional artwork; keep the offer and brand mark near the centre.'
  },
  'dynamic-announcement-card': {
    width: 1200,
    height: 600,
    aspectRatio: '2:1',
    label: 'Dynamic Announcement Card',
    guidance: 'Landscape artwork with a clear focal point and safe margins.'
  },
  'popup-modal': {
    width: 1200,
    height: 900,
    aspectRatio: '4:3',
    label: 'Popup Campaign',
    guidance: 'Landscape or near-square artwork; avoid placing small text close to the edges.'
  },
  sidebar: {
    width: 1000,
    height: 700,
    aspectRatio: '10:7',
    label: 'Sidebar Campaign',
    guidance: 'Balanced landscape artwork that can adapt to the narrow sidebar card.'
  },
  'toast-float': {
    width: 800,
    height: 800,
    aspectRatio: '1:1',
    label: 'Floating Toast',
    guidance: 'Square artwork that remains clear in the compact floating card.'
  }
};

export function getCampaignImageSpec(placement: AdPlacement): CampaignImageSpec | undefined {
  return CAMPAIGN_IMAGE_SPECS[placement];
}

export function formatCampaignImageDimensions(placement: AdPlacement): string | undefined {
  const spec = getCampaignImageSpec(placement);
  return spec ? `${spec.width} × ${spec.height} px (${spec.aspectRatio})` : undefined;
}
