import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';

export type ServiceNoticeLocation = 'featurePage' | 'subscriptionAlerts' | 'allPackages';

let cachedNoticeConfig: any = null;
let noticeConfigPromise: Promise<any> | null = null;
let noticeConfigFetchedAt = 0;

async function loadNoticeConfig(): Promise<any> {
  if (cachedNoticeConfig && Date.now() - noticeConfigFetchedAt < 60_000) return cachedNoticeConfig;
  if (!noticeConfigPromise) {
    noticeConfigPromise = api.pricing.get()
      .then((result: any) => {
        cachedNoticeConfig = result?.success ? result.pricing?.availabilityNotices || null : null;
        noticeConfigFetchedAt = Date.now();
        return cachedNoticeConfig;
      })
      .catch(() => null)
      .finally(() => { noticeConfigPromise = null; });
  }
  return noticeConfigPromise;
}
export const SERVICE_NOTICE_LABELS: Record<string, string> = {
  advertisements: 'Paid Ad Campaigns & Placements',
  'ad_placement_top-header': 'Top Header Announcement Banner',
  'ad_placement_top-header-mini-bar': 'Mini Scrolling Bar',
  'ad_placement_feed-inline': 'Jobs Feed Inline Card',
  'ad_placement_popup-modal': 'Popup Window Ad',
  'ad_placement_toast-float': 'Floating Notification',
  'ad_placement_sidebar': 'Sidebar Ad Card',
  'ad_placement_sms-broadcast': 'Direct SMS Broadcast',
  'ad_placement_promo-discount-banner': 'Promotional Discount Banner',
  'ad_placement_dynamic-announcement-card': 'Dynamic Announcement Card',
  job_posting: 'Paid Job Posting',
  cv_builder: 'CV Builder Paid Features',
  premium_membership: 'Premium Membership',
  early_access: 'Early Access',
  whatsapp_alerts: 'WhatsApp Alerts',
  email_alerts: 'Email Alerts',
  sms_alerts: 'SMS Alerts'
};

function getServiceNoticeLabel(serviceId: string): string {
  const known = SERVICE_NOTICE_LABELS[serviceId];
  if (known) return known;
  return serviceId
    .replace(/^ad_placement_/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export const ServiceAvailabilityNotice: React.FC<{
  config?: any;
  serviceId: string;
  location: ServiceNoticeLocation;
  compact?: boolean;
}> = ({ config: suppliedConfig, serviceId, location, compact = false }) => {
  const [loadedConfig, setLoadedConfig] = useState<any>(null);
  useEffect(() => {
    if (suppliedConfig) return;
    let active = true;
    loadNoticeConfig().then((value) => {
      if (active) setLoadedConfig(value);
    });
    return () => { active = false; };
  }, [suppliedConfig]);
  const config = suppliedConfig || loadedConfig;
  const item = config?.services?.[serviceId];
  if (!item || item.locations?.[location] !== true) return null;
  const statusText: Record<string, string> = {
    coming_soon: 'Coming Soon',
    in_development: 'In Development',
    launching_soon: 'Launching Soon',
    custom: 'Update'
  };
  const message = typeof item.customText === 'string' && item.customText.trim()
    ? item.customText.trim()
    : (config?.defaultMessage || "We’re working on this service and plan to make it available soon. Stay tuned for updates.");
  return (
    <div role="status" className={`rounded-xl border border-amber-400/30 bg-amber-500/10 ${compact ? 'p-2' : 'p-3'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-black text-amber-100">{getServiceNoticeLabel(serviceId)}</span>
        <span className="text-[9px] font-black uppercase tracking-wide text-amber-300">{statusText[item.status] || 'Coming Soon'}</span>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-amber-100">{message}</p>
    </div>
  );
};

export const ServiceAvailabilityNoticeGroup: React.FC<{
  serviceIds: string[];
  location: ServiceNoticeLocation;
  compact?: boolean;
  config?: any;
}> = ({ serviceIds, location, compact = false, config: suppliedConfig }) => {
  const [loadedConfig, setLoadedConfig] = useState<any>(null);
  useEffect(() => {
    if (suppliedConfig) return;
    let active = true;
    loadNoticeConfig().then((value) => {
      if (active) setLoadedConfig(value);
    });
    return () => { active = false; };
  }, [suppliedConfig]);
  const config = suppliedConfig || loadedConfig;
  if (!config) return null;
  return <div className="space-y-2">
    {serviceIds.map((serviceId) => (
      <ServiceAvailabilityNotice key={serviceId} config={config} serviceId={serviceId} location={location} compact={compact} />
    ))}
  </div>;
};
