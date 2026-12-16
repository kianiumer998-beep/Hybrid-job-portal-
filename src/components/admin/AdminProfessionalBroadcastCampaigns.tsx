import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api';
import type { UserAccount, Job, Subscriber, AdminFeatureFlags } from '../../types/job';
import type { Advertisement } from '../../types/ad';

type CampaignKind = 'job' | 'ad' | 'subscription' | 'renewal' | 'custom';
type Channel = 'Email' | 'WhatsApp' | 'SMS';
type Group = { id: string; name: string; description?: string; targetAudiences?: string[]; targetAudience?: string; filters?: Record<string, any>; estimatedRecipients?: number };
const AUDIENCES = ['All Users','Job Seekers Only','Employers / Posters','Subscribed Members','Premium Members','SMS Subscribers','Unpaid / Expired Users','Government Job Seekers','Overseas / Gulf Candidates'];
const CHANNELS: Channel[] = ['Email','WhatsApp','SMS'];
const label = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

interface Props {
  users: UserAccount[];
  subscribers: Subscriber[];
  jobs: Job[];
  ads: Advertisement[];
  featureFlags: AdminFeatureFlags;
  canManageSettings: boolean;
}

export const AdminProfessionalBroadcastCampaigns: React.FC<Props> = ({ users, subscribers, jobs, ads, featureFlags, canManageSettings }) => {
  const [kind, setKind] = useState<CampaignKind>('custom');
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [audiences, setAudiences] = useState<string[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [deliveryMode, setDeliveryMode] = useState<'bulk'|'batch'|'individual'>('bulk');
  const [batchLimit, setBatchLimit] = useState(100);
  const [individualUserId, setIndividualUserId] = useState('');
  const [filters, setFilters] = useState<Record<string, any>>({});
  const [selectedJob, setSelectedJob] = useState('');
  const [selectedAd, setSelectedAd] = useState('');
  const [selectedJobIds, setSelectedJobIds] = useState<string[]>([]);
  const [selectedAdIds, setSelectedAdIds] = useState<string[]>([]);
  const [featureIds, setFeatureIds] = useState<string[]>([]);
  const [lifecycle, setLifecycle] = useState('all');
  const [usageMilestone, setUsageMilestone] = useState('');
  const [manualText, setManualText] = useState('');
  const [includeManual, setIncludeManual] = useState(false);
  const [groups, setGroups] = useState<Group[]>([]);
  const [selectedGroup, setSelectedGroup] = useState('');
  const [isEditingGroup, setIsEditingGroup] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [groupsBusy, setGroupsBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [readiness, setReadiness] = useState<any>(null);
  const [previewData, setPreviewData] = useState<any>(null);
  const [activeCampaignId, setActiveCampaignId] = useState('');
  const [activeCampaignPending, setActiveCampaignPending] = useState(0);
  const [masterRules, setMasterRules] = useState<any>(null);
  const [savedTemplates, setSavedTemplates] = useState<any[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [templateBusy, setTemplateBusy] = useState(false);
  const [scheduleAt, setScheduleAt] = useState('');
  const [jobQuery, setJobQuery] = useState('');
  const [adQuery, setAdQuery] = useState('');

  const locationOptions = useMemo(() => {
    const locationPeople = [...users, ...subscribers] as any[];
    const countries = Array.from(new Set(locationPeople.map((u: any) => String(u.country || u.countryName || '').trim()).filter(Boolean))).sort();
    const provinces = Array.from(new Set(locationPeople.filter((u: any) => !filters.country?.length || filters.country.includes(String(u.country || u.countryName || '').trim())).map((u: any) => String(u.province || u.state || u.region || '').trim()).filter(Boolean))).sort();
    const cities = Array.from(new Set(locationPeople.filter((u: any) => (!filters.country?.length || filters.country.includes(String(u.country || u.countryName || '').trim())) && (!filters.province?.length || filters.province.includes(String(u.province || u.state || u.region || '').trim()))).map((u: any) => String(u.city || u.locationCity || '').trim()).filter(Boolean))).sort();
    return { countries, provinces, cities };
  }, [users, subscribers, filters.country, filters.province]);

  const filteredJobs = useMemo(() => jobs.filter((j: any) => !jobQuery || String(j.title || '').toLowerCase().includes(jobQuery.toLowerCase())), [jobs, jobQuery]);
  const filteredAds = useMemo(() => ads.filter((a: any) => !adQuery || String(a.title || a.name || '').toLowerCase().includes(adQuery.toLowerCase())), [ads, adQuery]);

  useEffect(() => {
    let alive = true;
    (async () => {
      setGroupsBusy(true);
      try {
        const [g, r, p, t] = await Promise.all([api.broadcasts.getAudienceGroups(), api.broadcasts.getChannelReadiness(), api.pricing.get(), api.broadcasts.getTemplates()]);
        if (!alive) return;
        setGroups(Array.isArray(g?.groups) ? g.groups : []);
        setSavedTemplates(Array.isArray(t?.templates) ? t.templates : []);
        setReadiness(r?.channels || null);
        const rules = p?.pricing?.subscriptionReminderSettings || {};
        setMasterRules({ enabled: rules.enabled === true, percentTriggers: Array.isArray(rules.percentTriggers) ? rules.percentTriggers : [], targetFeatureIds: Array.isArray(rules.targetFeatureIds) ? rules.targetFeatureIds : [], targetScopes: rules.targetScopes || {}, featureCatalog: Array.isArray(p?.pricing?.subscriptionFeatureCatalog) ? p.pricing.subscriptionFeatureCatalog : [], sms: rules.smsEnabled === true, email: rules.emailEnabled === true, whatsapp: rules.whatsappEnabled === true, days: { sms: rules.smsDaysBefore || rules.daysBefore, email: rules.emailDaysBefore || rules.daysBefore, whatsapp: rules.whatsappDaysBefore || rules.daysBefore, inApp: rules.inAppDaysBefore || rules.daysBefore, default: rules.daysBefore } });
      } catch (e: any) { if (alive) setError(e?.message || 'Could not load audience groups or Master Expiry rules.'); }
      finally { if (alive) setGroupsBusy(false); }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (kind === 'subscription') {
      setAudiences(['All Users']);
      setLifecycle('active');
    } else if (kind === 'renewal') {
      setAudiences(['All Users']);
      setLifecycle('expiring_soon');
    } else if (kind === 'job' || kind === 'ad') {
      setAudiences(['All Users']);
      setLifecycle('all');
    }
  }, [kind]);

  useEffect(() => {
    // Autofill a useful starter message when the campaign type changes; never overwrite admin-written content.
    const defaults: Record<CampaignKind, { title: string; subject: string; message: string }> = {
      job: { title: 'Job Opportunity Update', subject: 'New job opportunity', message: 'A job opportunity is available on our portal. Visit the website to review the details and apply if it matches your profile.' },
      ad: { title: 'Advertisement Campaign Update', subject: 'An update from our advertisers', message: 'A new advertisement campaign is available. Visit our portal to view the campaign details.' },
      subscription: { title: 'Subscription Status Update', subject: 'Your subscription status', message: 'This is an update about your subscription and available services. Please visit your account to review your current plan and options.' },
      renewal: { title: 'Subscription Renewal Reminder', subject: 'Your plan renewal reminder', message: 'Your subscription may need attention. Please sign in to review your plan status and renewal options.' },
      custom: { title: 'Portal Announcement', subject: 'Important portal announcement', message: 'We have an important update to share with you. Please visit our portal for more information.' }
    };
    const next = defaults[kind];
    setTitle(old => old.trim() ? old : next.title);
    setSubject(old => old.trim() ? old : next.subject);
    setMessage(old => old.trim() ? old : next.message);
  }, [kind]);

  useEffect(() => {
    const job: any = jobs.find((item: any) => String(item.id) === selectedJob);
    if (!job) return;
    const jobTitle = String(job.title || 'Job Opportunity').trim();
    setTitle(old => !old.trim() || old === 'Job Opportunity Update' ? `Job: ${jobTitle}` : old);
    setSubject(old => !old.trim() || old === 'New job opportunity' ? `Opportunity: ${jobTitle}` : old);
    setMessage(old => !old.trim() || old === 'A job opportunity is available on our portal. Visit the website to review the details and apply if it matches your profile.' ? `A job opportunity is available: ${jobTitle}. Sign in to the portal to review the complete job details and apply.` : old);
  }, [selectedJob, jobs]);

  useEffect(() => {
    const ad: any = ads.find((item: any) => String(item.id) === selectedAd);
    if (!ad) return;
    const adTitle = String(ad.title || ad.name || 'Advertisement').trim();
    setTitle(old => !old.trim() || old === 'Advertisement Campaign Update' ? `Ad: ${adTitle}` : old);
    setSubject(old => !old.trim() || old === 'An update from our advertisers' ? `Campaign: ${adTitle}` : old);
    setMessage(old => !old.trim() || old === 'A new advertisement campaign is available. Visit our portal to view the campaign details.' ? `Please view the advertisement campaign “${adTitle}” on our portal for more information.` : old);
  }, [selectedAd, ads]);

  function toggle<T extends string>(value: T, list: T[], setter: (v: T[]) => void) { setter(list.includes(value) ? list.filter(v => v !== value) : [...list, value]); }
  const isMasterFeatureMonitored = (id: string) => {
    const scopes = masterRules?.targetScopes || {};
    if (Array.isArray(masterRules?.targetFeatureIds) && masterRules.targetFeatureIds.length && !masterRules.targetFeatureIds.includes(id)) return false;
    if (/^sms_alerts$/i.test(id)) return scopes.smsPackages !== false;
    if (/^email_alerts$/i.test(id)) return scopes.emailPackages !== false;
    if (/^whatsapp_alerts$/i.test(id)) return scopes.whatsappPackages !== false;
    if (/cv/i.test(id)) return scopes.cvPackages !== false;
    if (/job.*(post|package|slot)|(?:post|package|slot).*job/i.test(id)) return scopes.jobPackages !== false;
    if (/urgent|featured/i.test(id)) return scopes.urgentFeaturedJobs !== false;
    if (/ad|campaign/i.test(id)) return scopes.adCampaignsPlcSic !== false;
    if (/early.?access/i.test(id)) return scopes.earlyAccessPass !== false;
    if (/premium|subscription|employer/i.test(id)) return scopes.employerSubscriptions !== false;
    return true;
  };
  const enabledChannels = CHANNELS.filter(ch => {
    const globallyEnabled = ch === 'Email' ? featureFlags?.enableEmailAlerts === true : ch === 'WhatsApp' ? featureFlags?.enableWhatsAppAlerts === true : featureFlags?.enableSmsAlerts === true;
    return globallyEnabled && readiness?.[ch.toLowerCase()]?.ready === true;
  });

  useEffect(() => {
    setChannels(current => current.filter(channel => enabledChannels.includes(channel)));
  }, [enabledChannels.join('|')]);
  const manualContacts = useMemo(() => {
    const seen = new Set<string>();
    return manualText.split(/[\n,;]+/).map(x => x.trim()).filter(Boolean).map((value, i) => {
      const isEmail = value.includes('@');
      const normalized = isEmail ? value.toLowerCase() : value.replace(/\D/g, '');
      return { value, isEmail, normalized, id: 'manual-' + i };
    }).filter(item => {
      if (seen.has(item.normalized)) return false;
      seen.add(item.normalized); return true;
    });
  }, [manualText]);

  const activeAudience = selectedGroup && !isEditingGroup ? (groups.find(g => g.id === selectedGroup)?.targetAudiences || (groups.find(g => g.id === selectedGroup)?.targetAudience ? [groups.find(g => g.id === selectedGroup)!.targetAudience!] : [])) : audiences;
  const effectiveFilters = selectedGroup && !isEditingGroup ? (groups.find(g => g.id === selectedGroup)?.filters || {}) : filters;

  const buildCampaignFilters = () => {
    const selectedMasterDays = channels.filter(ch => ch === 'SMS' ? masterRules?.sms === true : ch === 'Email' ? masterRules?.email === true : masterRules?.whatsapp === true).map(ch => ch === 'SMS' ? Number(masterRules?.days?.sms) : ch === 'Email' ? Number(masterRules?.days?.email) : Number(masterRules?.days?.whatsapp)).filter(v => Number.isInteger(v) && v >= 1 && v <= 365);
    const fallbackMasterDays = Number(masterRules?.days?.default);
    const masterExpiryDays = selectedMasterDays.length ? Math.min(...selectedMasterDays) : Number.isInteger(fallbackMasterDays) && fallbackMasterDays >= 1 && fallbackMasterDays <= 365 ? fallbackMasterDays : undefined;
    const savedResolver = selectedGroup && !isEditingGroup ? (effectiveFilters as any).professionalCampaign : null;
    const resolverKind = savedResolver?.kind || kind;
    const resolverFeatureIds = Array.isArray(savedResolver?.featureIds) ? savedResolver.featureIds : featureIds;
    const resolverScopes = masterRules?.targetScopes || savedResolver?.targetScopes || {};
    // Current saved Master Engine settings always override older snapshots inside saved groups.
    const resolverExpiryDays = masterExpiryDays;
    return { ...effectiveFilters, ...(deliveryMode === 'individual' && individualUserId ? { selectedUserIds: [individualUserId] } : {}), ...(featureIds.length ? { paidFeatureIds: featureIds, featureStatus: lifecycle } : {}), ...(lifecycle === 'expiring_soon' && masterExpiryDays ? { featureExpiryWithinDays: masterExpiryDays } : {}), ...(usageMilestone ? { membershipRemainingPercentStage: Math.max(0, 100 - Number(usageMilestone)) } : {}), professionalCampaign: { kind: resolverKind, lifecycle, selectedJob, selectedAd, selectedJobIds, selectedAdIds, featureIds: resolverFeatureIds, channels, targetAudiences: activeAudience, masterRuleSnapshot: masterRules?.percentTriggers || [], masterExpiryDays: resolverExpiryDays, masterRules: { enabled: masterRules?.enabled === true, channels: { inApp: true, email: masterRules?.email === true, whatsapp: masterRules?.whatsapp === true, sms: masterRules?.sms === true }, days: masterRules?.days || {}, percentTriggers: masterRules?.percentTriggers || [], targetFeatureIds: masterRules?.targetFeatureIds || [], targetScopes: resolverScopes }, targetScopes: resolverScopes } };
  };

  const runAudiencePreview = async (targetAudiences = activeAudience, currentFilters = effectiveFilters) => {
    const result = await api.broadcasts.previewProfessionalAudience({ targetAudiences, filters: currentFilters });
    if (!result?.success) throw new Error(result?.message || 'Audience preview unavailable.');
    setPreviewData(result);
    return result;
  };

  const saveGroup = async () => {
    setError(''); setNotice('');
    if (groupName.trim().length < 2) { setError('Audience group ka naam kam az kam 2 characters ka hona chahiye.'); return; }
    setBusy(true);
    try {
      const masterDays = channels.filter(ch => ch === 'SMS' ? masterRules?.sms === true : ch === 'Email' ? masterRules?.email === true : masterRules?.whatsapp === true).map(ch => ch === 'SMS' ? Number(masterRules?.days?.sms) : ch === 'Email' ? Number(masterRules?.days?.email) : Number(masterRules?.days?.whatsapp)).filter(v => Number.isInteger(v) && v >= 1 && v <= 365);
      const groupFilters = { ...effectiveFilters, ...(featureIds.length ? { paidFeatureIds: featureIds, featureStatus: lifecycle } : {}), ...(lifecycle === 'expiring_soon' && masterDays.length ? { featureExpiryWithinDays: Math.min(...masterDays) } : {}), ...(usageMilestone ? { membershipRemainingPercentStage: Math.max(0, 100 - Number(usageMilestone)) } : {}), professionalCampaign: { kind, lifecycle, selectedJob, selectedAd, selectedJobIds, selectedAdIds, featureIds, targetAudiences: activeAudience, masterExpiryDays: masterDays.length ? Math.min(...masterDays) : undefined, masterRuleSnapshot: masterRules?.percentTriggers || [], masterRules: { enabled: masterRules?.enabled === true, channels: { email: masterRules?.email === true, whatsapp: masterRules?.whatsapp === true, sms: masterRules?.sms === true }, days: masterRules?.days || {}, percentTriggers: masterRules?.percentTriggers || [], targetFeatureIds: masterRules?.targetFeatureIds || [], targetScopes: masterRules?.targetScopes || {} }, targetScopes: masterRules?.targetScopes || {} } };
      const encodedAudience = activeAudience.length ? `@professional:${activeAudience.join('|')}` : '@professional:none';
      const payload = { name: groupName.trim(), description: groupDescription.trim(), targetAudience: encodedAudience, targetAudiences: activeAudience, filters: groupFilters };
      const result = selectedGroup && isEditingGroup ? await api.broadcasts.updateAudienceGroup(selectedGroup, payload) : await api.broadcasts.createAudienceGroup(payload);
      if (!result?.success) throw new Error(result?.message || 'Group save nahi hua.');
      const fresh = await api.broadcasts.getAudienceGroups();
      setGroups(Array.isArray(fresh?.groups) ? fresh.groups : []);
      setSelectedGroup(result.group?.id || selectedGroup || '');
      setIsEditingGroup(false);
      setNotice('Audience group save ho gaya. Membership har preview/send par live database se dobara calculate hogi.');
    } catch (e: any) { setError(e?.message || 'Group save nahi hua.'); }
    finally { setBusy(false); }
  };

  const loadGroup = (id: string) => {
    setSelectedGroup(id);
    setIsEditingGroup(false);
    const group = groups.find(g => g.id === id);
    if (!group) return;
    setAudiences(group.targetAudiences || (group.targetAudience ? [group.targetAudience] : []));
    setFilters(group.filters || {});
    setFeatureIds(Array.isArray(group.filters?.paidFeatureIds) ? group.filters.paidFeatureIds : []);
    setLifecycle(group.filters?.featureStatus || 'all');
    setUsageMilestone(group.filters?.membershipRemainingPercentStage !== undefined ? String(100 - Number(group.filters.membershipRemainingPercentStage)) : '');
    setSelectedJob(group.filters?.professionalCampaign?.selectedJob || '');
    setSelectedAd(group.filters?.professionalCampaign?.selectedAd || '');
    setSelectedJobIds(Array.isArray(group.filters?.professionalCampaign?.selectedJobIds) ? group.filters.professionalCampaign.selectedJobIds : (group.filters?.professionalCampaign?.selectedJob ? [group.filters.professionalCampaign.selectedJob] : []));
    setSelectedAdIds(Array.isArray(group.filters?.professionalCampaign?.selectedAdIds) ? group.filters.professionalCampaign.selectedAdIds : (group.filters?.professionalCampaign?.selectedAd ? [group.filters.professionalCampaign.selectedAd] : []));
    setGroupName(group.name);
    setGroupDescription(group.description || '');
  };

  const continueCampaignBatch = async () => {
    if (!activeCampaignId) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const limit = deliveryMode === 'batch' ? batchLimit : deliveryMode === 'individual' ? 1 : 500;
      const result = await api.broadcasts.dispatchCampaign(activeCampaignId, { limit });
      if (!result?.success) throw new Error(result?.message || 'Next batch dispatch fail hua.');
      const pending = Number(result.summary?.counts?.WaitingForProvider || 0) + Number(result.summary?.counts?.Failed || 0);
      setActiveCampaignPending(pending);
      setNotice('Campaign ' + activeCampaignId + ': ' + (result.sentCount || 0) + ' sent, ' + (result.failedCount || 0) + ' failed, ' + pending + ' pending/failed. ' + (pending ? 'Continue next batch when ready.' : 'All recipients processed.'));
    } catch (e: any) { setError(e?.message || 'Could not continue campaign batch.'); }
    finally { setBusy(false); }
  };

  const send = async (mode: 'now' | 'schedule' | 'draft') => {
    setError(''); setNotice('');
    if (!canManageSettings) { setError('Settings management permission required.'); return; }
    if (!title.trim() || !message.trim()) { setError('Campaign title aur message required hain.'); return; }
    if (kind === 'job' && !selectedJob && selectedJobIds.length === 0) { setError('Job campaign ke liye pehle aik ya multiple jobs select karein.'); return; }
    if (kind === 'ad' && !selectedAd && selectedAdIds.length === 0) { setError('Ad campaign ke liye pehle aik ya multiple ads select karein.'); return; }
    if ((kind === 'subscription' || kind === 'renewal') && masterRules?.enabled !== true) { setError('Master Expiry & Usage Rule Engine disabled hai. Pehle us tab mein settings enable aur save karein.'); return; }
    if ((kind === 'subscription' || kind === 'renewal') && featureIds.length === 0) { setError('Expiry/renewal campaign ke liye kam az kam aik configured paid service select karein.'); return; }
    if ((kind === 'subscription' || kind === 'renewal') && channels.some(ch => ch === 'Email' ? masterRules?.email !== true : ch === 'WhatsApp' ? masterRules?.whatsapp !== true : masterRules?.sms !== true)) { setError('Selected reminder channel Master Expiry tab mein enabled nahi. Wahan settings save karke dobara select karein.'); return; }
    if ((kind === 'subscription' || kind === 'renewal') && Array.isArray(masterRules?.targetFeatureIds) && masterRules.targetFeatureIds.length && featureIds.some(id => !isMasterFeatureMonitored(id))) { setError('Selected paid service Master Expiry settings mein monitored nahi hai.'); return; }
    if (!channels.length) { setError('Kam az kam aik delivery channel select karein.'); return; }
    if (channels.some(ch => !enabledChannels.includes(ch))) { setError('Selected channel global settings mein disabled hai.'); return; }
    if (!activeAudience.length && !includeManual) { setError('Portal audience ya Manual Contacts select karein.'); return; }
    if (activeAudience.length === 0 && !manualContacts.length) { setError('No Portal Audience ke liye manual contacts enter karein.'); return; }
    if (includeManual && manualContacts.length === 0) { setError('Manual contacts empty hain.'); return; }
    if (deliveryMode === 'individual' && includeManual) { setError('Individual mode mein aik portal account select hota hai; manual contacts ko alag campaign mein send karein.'); return; }
    if (includeManual && manualContacts.length && !window.confirm('Confirm karein ke tamam manual contacts ne selected Email / WhatsApp / SMS channels par messages receive karne ki explicit permission di hai. Continue?')) return;
    setBusy(true);
    try {
      if (deliveryMode === 'individual' && !individualUserId) throw new Error('Individual delivery ke liye aik portal user select karein.');
      const filterPayload = buildCampaignFilters();
      const preview = await runAudiencePreview(activeAudience, filterPayload);
      if (mode !== 'draft') {
        const manualEstimate = includeManual || activeAudience.length === 0 ? manualContacts.length : 0;
        const summary = 'Portal accounts: ' + (preview.uniquePortalAccounts || 0) + ' · Email: ' + (preview.uniqueContacts?.email || 0) + ' · WhatsApp: ' + (preview.uniqueContacts?.whatsapp || 0) + ' · SMS opted-in: ' + (preview.uniqueContacts?.smsOptedIn || 0) + ' · Manual contacts: ' + manualEstimate;
        if (!window.confirm('Please verify recipient estimate before proceeding.\\n\\n' + summary + '\\n\\nContinue?')) return;
      }
      const campaign = await api.broadcasts.create({
        title: title.trim(), channel: channels.length === 1 ? channels[0] : 'Multi-Channel',
        targetAudience: activeAudience.length ? `@professional:${activeAudience.join('|')}` : '@professional:none', categoryFilter: JSON.stringify(filterPayload),
        subject: subject.trim() || title.trim(), messageBody: [message.trim(), ...(kind === 'job' && selectedJobIds.length ? ['Selected Jobs:\n' + selectedJobIds.map(id => jobs.find((item:any)=>String(item.id)===id)?.title).filter(Boolean).map(name => '• ' + name).join('\n')] : []), ...(kind === 'ad' && selectedAdIds.length ? ['Selected Ad Campaigns:\n' + selectedAdIds.map(id => { const item:any=ads.find((entry:any)=>String(entry.id)===id); return item?.title || item?.name; }).filter(Boolean).map(name => '• ' + name).join('\n')] : [])].join('\n\n'),
        recipientsCount: 0, linkedAdId: selectedAd || selectedAdIds[0] || undefined, linkedJobId: selectedJob || selectedJobIds[0] || undefined
      });
      if (!campaign?.success || !campaign.campaign?.id) throw new Error(campaign?.message || 'Campaign draft create nahi hua.');
      setActiveCampaignId(campaign.campaign.id);
      if (includeManual || activeAudience.length === 0) {
        const rows: any[] = [];
        for (const c of manualContacts) {
          if (c.isEmail && channels.includes('Email')) rows.push({ subscriberId: c.id, recipientName: c.value, channel: 'Email', customContact: { email: c.value, consentConfirmed: true } });
          if (!c.isEmail && channels.includes('SMS')) rows.push({ subscriberId: c.id, recipientName: c.value, channel: 'SMS', customContact: { phone: c.value, consentConfirmed: true } });
          if (!c.isEmail && channels.includes('WhatsApp')) rows.push({ subscriberId: c.id, recipientName: c.value, channel: 'WhatsApp', customContact: { phone: c.value, consentConfirmed: true } });
        }
        if (rows.length) {
          const prepared = await api.broadcasts.prepareRecipients(campaign.campaign.id, rows);
          if (!prepared?.success) throw new Error(prepared?.message || 'Manual recipients prepare nahi huay.');
        }
      }
      if (mode === 'schedule') {
        if (!scheduleAt || Date.parse(scheduleAt) <= Date.now()) throw new Error('Future schedule date/time select karein.');
        const scheduled = await api.broadcasts.scheduleCampaign(campaign.campaign.id, new Date(scheduleAt).toISOString(), 'Asia/Karachi');
        if (!scheduled?.success) throw new Error(scheduled?.message || 'Schedule save nahi hua.');
        setNotice('Campaign schedule ho gayi. Automatic dispatcher selected time par process karega.');
      } else if (mode === 'now') {
        const result = await api.broadcasts.dispatchCampaign(campaign.campaign.id, { selectedChannels: channels, limit: deliveryMode === 'individual' ? 1 : deliveryMode === 'batch' ? batchLimit : 500 });
        if (!result?.success) throw new Error(result?.message || 'Dispatch fail hua.');
        setActiveCampaignPending(Number(result.summary?.counts?.WaitingForProvider || 0) + Number(result.summary?.counts?.Failed || 0));
        setNotice(`Campaign dispatch complete: ${result.sentCount || 0} sent, ${result.queuedCount || 0} queued, ${result.failedCount || 0} failed. Pending/failed recipients: ${Number(result.summary?.counts?.WaitingForProvider || 0) + Number(result.summary?.counts?.Failed || 0)}. Delivery history check karein.`);
      } else setNotice('Draft save ho gaya. Abhi koi message send nahi hua.');
    } catch (e: any) { setError(e?.message || 'Campaign operation failed.'); }
    finally { setBusy(false); }
  };

  if (!canManageSettings) return <div className="rounded-xl border border-rose-500/30 bg-slate-950 p-4 text-sm text-rose-200">Professional Broadcast access ke liye settings.manage permission required hai.</div>;

  return <div className="space-y-4 text-white">
    <section className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-slate-950 to-indigo-950/40 p-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-base font-black">Broadcast &amp; Multi-Channel Center</h3><p className="text-xs text-slate-400">One place for campaigns, live audiences, manual contacts and multi-channel delivery.</p></div><span className="rounded-full border border-emerald-500/30 px-2 py-1 text-[10px] text-emerald-300">Integrated composer</span></div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">{(['job','ad','subscription','renewal','custom'] as CampaignKind[]).map(k => <button key={k} type="button" onClick={() => {setKind(k);setSelectedGroup('');}} className={`rounded-lg border px-2 py-2 text-xs font-bold ${kind===k?'border-indigo-400 bg-indigo-500/20 text-white':'border-slate-700 bg-slate-900 text-slate-300'}`}>{label(k)}</button>)}</div><div className="flex flex-wrap gap-2 text-[10px] text-slate-300"><span className="rounded-lg bg-slate-900 px-2 py-1">Selected jobs: {selectedJobIds.length}</span><span className="rounded-lg bg-slate-900 px-2 py-1">Selected ads: {selectedAdIds.length}</span></div>
    </section>
    {error && <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</div>}
    {notice && <div role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">{notice}</div>}
    {activeCampaignId && activeCampaignPending > 0 && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3"><div className="text-xs text-amber-100">Campaign {activeCampaignId} · {activeCampaignPending} pending/failed recipients remain.</div><button type="button" disabled={busy} onClick={continueCampaignBatch} className="rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50">Continue next batch / retry failed</button></div>}
    <section className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-3">
      <h4 className="text-sm font-bold">1. Campaign Source</h4>
      {kind==='job' && <><input value={jobQuery} onChange={e=>setJobQuery(e.target.value)} placeholder="Search jobs..." className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"/><div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-48 overflow-y-auto rounded-lg border border-slate-800 p-2">{filteredJobs.map((j:any)=><label key={j.id} className="flex items-start gap-2 p-1 text-xs"><input type="checkbox" checked={selectedJobIds.includes(String(j.id))} onChange={()=>setSelectedJobIds(old=>old.includes(String(j.id))?old.filter(id=>id!==String(j.id)):[...old,String(j.id)])}/><span>{j.title}</span></label>)}</div><p className="text-[10px] text-slate-500">Showing {filteredJobs.length} of {jobs.length} jobs · {selectedJobIds.length} selected. Selection stays saved while you search or switch campaign type.</p><select value={selectedJob} onChange={e=>{ const id=e.target.value; setSelectedJob(id); const job:any=jobs.find((item:any)=>String(item.id)===id); if(job){ const name=String(job.title||"Job Opportunity").trim(); setTitle(old=>!old.trim()||old==="Job Opportunity Update"||old==="Portal Announcement"||old.startsWith("Job: ")?`Job: ${name}`:old); setSubject(old=>!old.trim()||old==="New job opportunity"||old==="Important portal announcement"||old.startsWith("Opportunity: ")?`Opportunity: ${name}`:old); setMessage(old=>!old.trim()||old.includes("A job opportunity is available")||old==="We have an important update to share with you. Please visit our portal for more information."?`A job opportunity is available: ${name}. Sign in to the portal to review the complete job details and apply.`:old); } }} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"><option value="">Select a job</option>{filteredJobs.map((j:any)=><option key={j.id} value={j.id}>{j.title}</option>)}</select><p className="text-[10px] text-slate-500">Job select karne ke baad audience job seekers, employers ya all portal users ho sakti hai.</p></>}
      {kind==='ad' && <><input value={adQuery} onChange={e=>setAdQuery(e.target.value)} placeholder="Search ads/campaigns..." className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"/><div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-48 overflow-y-auto rounded-lg border border-slate-800 p-2">{filteredAds.map((a:any)=><label key={a.id} className="flex items-start gap-2 p-1 text-xs"><input type="checkbox" checked={selectedAdIds.includes(String(a.id))} onChange={()=>setSelectedAdIds(old=>old.includes(String(a.id))?old.filter(id=>id!==String(a.id)):[...old,String(a.id)])}/><span>{a.title || a.name || a.id}</span></label>)}</div><p className="text-[10px] text-slate-500">Showing {filteredAds.length} of {ads.length} ads · {selectedAdIds.length} selected. Selection stays saved while you search or switch campaign type.</p><select value={selectedAd} onChange={e=>{ const id=e.target.value; setSelectedAd(id); const ad:any=ads.find((item:any)=>String(item.id)===id); if(ad){ const name=String(ad.title||ad.name||"Advertisement").trim(); setTitle(old=>!old.trim()||old==="Advertisement Campaign Update"||old==="Portal Announcement"||old.startsWith("Ad: ")?`Ad: ${name}`:old); setSubject(old=>!old.trim()||old==="An update from our advertisers"||old==="Important portal announcement"||old.startsWith("Campaign: ")?`Campaign: ${name}`:old); setMessage(old=>!old.trim()||old.includes("A new advertisement campaign is available")||old==="We have an important update to share with you. Please visit our portal for more information."?`Please view the advertisement campaign “${name}” on our portal for more information.`:old); } }} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"><option value="">Select an ad campaign</option>{filteredAds.map((a:any)=><option key={a.id} value={a.id}>{a.title || a.name || a.id}</option>)}</select></>}
      {(kind==='subscription'||kind==='renewal') && <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs"><div className="font-bold text-amber-200">Master Expiry & Usage Rule Engine — Read-only saved settings</div><p className="mt-1 text-slate-300">Status: {masterRules?.enabled?'Enabled':'Disabled'} · Usage triggers (% consumed): {(masterRules?.percentTriggers || []).join(', ') || 'Not configured'}</p><p className="mt-1 text-slate-300">Expiry lead time: In-App {masterRules?.days?.inApp || masterRules?.days?.default || '—'}d · Email {masterRules?.email ? (masterRules?.days?.email || masterRules?.days?.default || '—')+'d' : 'OFF'} · WhatsApp {masterRules?.whatsapp ? (masterRules?.days?.whatsapp || masterRules?.days?.default || '—')+'d' : 'OFF'} · SMS {masterRules?.sms ? (masterRules?.days?.sms || masterRules?.days?.default || '—')+'d' : 'OFF'}</p><p className="mt-1 text-slate-500">Selected campaign channels aur monitored services isi saved configuration ke mutabiq restrict honge. Master Engine yahan se edit nahi hota.</p></div>}
      {(kind==='subscription'||kind==='renewal') && <><div className="grid grid-cols-2 gap-2">{['active','expiring_soon','expired','never_purchased','all'].map(v=><button key={v} onClick={()=>setLifecycle(v)} className={`rounded-lg border p-2 text-xs ${lifecycle===v?'border-amber-400 bg-amber-500/10':'border-slate-700 bg-slate-900'}`}>{label(v)}</button>)}</div><div><label className="mb-1 block text-[10px] text-slate-500">Usage milestone (read from Master Engine)</label><select value={usageMilestone} onChange={e=>setUsageMilestone(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"><option value="">No usage milestone filter</option>{(masterRules?.percentTriggers || []).filter((n:number)=>n < 100).map((n:number)=><option key={n} value={n}>{n}% usage consumed</option>)}</select></div><p className="text-[10px] text-slate-500">Expiring Soon uses the earliest enabled expiry window from selected Master Engine channels; usage milestones use configured percentage triggers; 100% consumed follows the Master Engine expiry-date reminder.</p><div className="flex flex-wrap gap-2">{(masterRules?.targetFeatureIds?.length ? masterRules.targetFeatureIds : (masterRules?.featureCatalog || []).filter((item:any)=>item?.enabled===true).map((item:any)=>String(item.id))).filter((id:string)=>isMasterFeatureMonitored(id)).map((id:string)=><label key={id} className="flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1 text-xs"><input type="checkbox" checked={featureIds.includes(id)} onChange={()=>toggle(id,featureIds,setFeatureIds)}/>{masterRules?.featureCatalog?.find((item:any)=>item.id===id)?.name || label(id)}</label>)}</div></>}
    </section>
    <section className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-3">
      <div className="flex items-center justify-between"><h4 className="text-sm font-bold">2. Audience Builder</h4><button onClick={()=>{setSelectedGroup('');setAudiences([]);setIncludeManual(true);}} className="text-[10px] font-bold text-amber-200 underline">No Audience (Manual Only)</button></div>
      <div className="space-y-2"><label className="block text-xs text-slate-400">Saved audience groups</label><select value={selectedGroup} onChange={e=>loadGroup(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"><option value="">Build a new audience</option>{groups.map(g=><option key={g.id} value={g.id}>{g.name} · {g.estimatedRecipients ?? 'live'} users</option>)}</select>{groupsBusy&&<p className="text-[10px] text-slate-500">Loading saved groups...</p>}</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{AUDIENCES.map(a=><label key={a} className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 p-2 text-xs"><input type="checkbox" checked={audiences.includes(a)} disabled={!!selectedGroup && !isEditingGroup} onChange={()=>toggle(a,audiences,setAudiences)}/>{a}</label>)}</div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">{(['country','province','city'] as const).map((field,i)=><div key={field}><label className="mb-1 block text-[10px] uppercase text-slate-500">{field}</label><select multiple value={filters[field] || []} disabled={!!selectedGroup && !isEditingGroup} onChange={e=>{const vals=Array.from(e.target.selectedOptions).map(o=>o.value);setFilters(old=>({...old,[field]:vals,...(i===0?{province:[],city:[]}:i===1?{city:[]}: {})}));}} className="min-h-24 w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs">{(i===0?locationOptions.countries:i===1?locationOptions.provinces:locationOptions.cities).map(v=><option key={v}>{v}</option>)}</select></div>)}</div>
      <div className="flex flex-wrap items-center gap-2"><button type="button" onClick={async()=>{setError("");try{await runAudiencePreview(activeAudience, buildCampaignFilters());}catch(e:any){setError(e?.message||"Preview failed.");}}} className="rounded-lg border border-sky-500/40 px-3 py-2 text-xs text-sky-200">Preview audience now</button>{previewData&&<span className="text-[10px] text-slate-300">Live unique accounts: {previewData.uniquePortalAccounts} · Email {previewData.uniqueContacts?.email} · WhatsApp {previewData.uniqueContacts?.whatsapp} · SMS opted-in {previewData.uniqueContacts?.smsOptedIn}</span>}</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><div><label className="text-[10px] text-slate-500">Paid service status</label><select value={filters.featureStatus || lifecycle} disabled={!!selectedGroup && !isEditingGroup} onChange={e=>setFilters(f=>({...f,featureStatus:e.target.value}))} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs">{['all','active','expiring_soon','expired','never_purchased'].map(v=><option value={v}>{label(v)}</option>)}</select></div><div><label className="text-[10px] text-slate-500">Expiry within days</label><input type="number" min="1" max="365" value={filters.membershipExpiryWithinDays || ''} disabled={!!selectedGroup && !isEditingGroup} onChange={e=>setFilters(f=>({...f,membershipExpiryWithinDays:e.target.value?Number(e.target.value):undefined}))} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"/></div></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><input value={groupName} onChange={e=>setGroupName(e.target.value)} placeholder="Save group name" className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"/><input value={groupDescription} onChange={e=>setGroupDescription(e.target.value)} placeholder="Group description (optional)" className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"/></div><div className="flex flex-wrap gap-2">{selectedGroup && !isEditingGroup && <button type="button" onClick={()=>setIsEditingGroup(true)} className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs text-amber-200">Edit selected group</button>}{selectedGroup && isEditingGroup && <button type="button" onClick={()=>{setIsEditingGroup(false);loadGroup(selectedGroup);}} className="rounded-lg border border-slate-600 px-3 py-2 text-xs">Cancel edit</button>}<button disabled={busy} onClick={saveGroup} className="rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-bold text-indigo-200 disabled:opacity-50">{selectedGroup && isEditingGroup ? "Save group changes" : "Save reusable audience group"}</button></div>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={includeManual} onChange={e=>setIncludeManual(e.target.checked)}/> Add Manual Contacts as extra recipients (separate from portal audience)</label><label className="block text-[10px] text-slate-400">Import CSV contacts (email / phone columns)</label><input type="file" accept=".csv,text/csv" onChange={e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>2097152){setError('CSV file 2 MB se chhoti honi chahiye.');e.currentTarget.value='';return;}void file.text().then(raw=>{const cells=raw.split(/[\r\n,;]+/).map(v=>v.trim().replace(/^\"|\"$/g,''));const valid=cells.filter(v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)||/^\+?[0-9][0-9\s()-]{6,18}$/.test(v));const map=new Map<string,string>();valid.forEach(v=>map.set(v.includes('@')?v.toLowerCase():v.replace(/\D/g,''),v));if(!map.size){setError('CSV mein valid email ya phone nahi mila.');return;}setManualText(old=>Array.from(new Set([...old.split(/[\n,;]+/).map(v=>v.trim()).filter(Boolean),...map.values()])).join('\n'));setIncludeManual(true);setNotice(map.size+' unique contacts import huay. Explicit consent confirm karna zaroori hai.');}).catch(()=>setError('CSV read nahi ho saki.'));e.currentTarget.value='';}} className="w-full text-xs text-slate-300 file:mr-2 file:rounded-lg file:border-0 file:bg-slate-700 file:px-3 file:py-2 file:text-xs"/><textarea value={manualText} onChange={e=>setManualText(e.target.value)} placeholder="Manual contacts: one email or international phone per line" rows={3} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"/><p className="text-[10px] text-slate-500">{manualContacts.length} unique manual contacts · No Portal Audience + manual contacts sends only to manual contacts.</p>
    </section>
    <section className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-3">
      <h4 className="text-sm font-bold">3. Content & Delivery</h4>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2"><select value={selectedTemplateId} onChange={e=>{const id=e.target.value;setSelectedTemplateId(id);setTemplateName(String(savedTemplates.find(item=>String(item.id)===id)?.name||""));}} className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"><option value="">Choose saved template</option>{savedTemplates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select><button type="button" disabled={!selectedTemplateId} onClick={()=>{const t=savedTemplates.find(item=>String(item.id)===selectedTemplateId);if(!t)return;setTitle(String(t.name||''));setSubject(String(t.subject||''));setMessage(String(t.body||''));if(t.channel==='Multi-Channel')setChannels(enabledChannels);else if(CHANNELS.includes(t.channel))setChannels([t.channel]);if(AUDIENCES.includes(String(t.audience||'')))setAudiences([t.audience]);setNotice('Saved template apply ho gaya. Send se pehle content aur audience review karein.');}} className="rounded-lg border border-sky-500/40 px-3 py-2 text-xs text-sky-200 disabled:opacity-40">Apply template</button><div className="flex gap-1"><input value={templateName} onChange={e=>setTemplateName(e.target.value)} placeholder="New template name" className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"/><button type="button" disabled={templateBusy} onClick={async()=>{if(templateName.trim().length<2||!subject.trim()||!message.trim()){setError('Template name, subject aur message required hain.');return;}setTemplateBusy(true);try{const data={name:templateName.trim(),channel:channels.length>1?'Multi-Channel':channels[0],audience:activeAudience[0]||'All Users',subject:subject.trim(),body:message.trim()};const r=selectedTemplateId?await api.broadcasts.updateTemplate(selectedTemplateId,data):await api.broadcasts.createTemplate(data);if(!r?.success)throw new Error(r?.message||'Template save nahi hua.');const fresh=await api.broadcasts.getTemplates();setSavedTemplates(Array.isArray(fresh?.templates)?fresh.templates:[]);setTemplateName('');setNotice('Message template save ho gaya.');}catch(err:any){setError(err?.message||'Template save nahi hua.');}finally{setTemplateBusy(false);}}} className="rounded-lg border border-indigo-500/40 px-3 py-2 text-xs">{selectedTemplateId?"Update":"Save"}</button>{selectedTemplateId&&<button type="button" disabled={templateBusy} onClick={async()=>{if(!window.confirm("Selected saved template delete karna hai?"))return;setTemplateBusy(true);try{const r=await api.broadcasts.deleteTemplate(selectedTemplateId);if(!r?.success)throw new Error(r?.message||"Template delete nahi hua.");const fresh=await api.broadcasts.getTemplates();setSavedTemplates(Array.isArray(fresh?.templates)?fresh.templates:[]);setSelectedTemplateId("");setTemplateName("");setNotice("Template delete ho gaya.");}catch(err:any){setError(err?.message||"Template delete nahi hua.");}finally{setTemplateBusy(false);}}} className="rounded-lg border border-rose-500/40 px-2 py-2 text-xs text-rose-200">Delete</button>}</div></div>
      <input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Campaign title" className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"/><input value={subject} onChange={e=>setSubject(e.target.value)} placeholder="Email subject (optional)" className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"/><textarea value={message} onChange={e=>setMessage(e.target.value)} rows={5} maxLength={5000} placeholder="Message body. Variables: {{candidate_name}}, {{website_url}}" className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"/>
      <div className="flex flex-wrap gap-3">{CHANNELS.map(ch=><label key={ch} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={channels.includes(ch)} disabled={!enabledChannels.includes(ch)} onChange={()=>toggle(ch,channels,setChannels)}/>{ch} {readiness?.[ch.toLowerCase()]?.ready?'(Ready)':'(Unavailable)'}</label>)}</div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2"><div><label className="text-[10px] text-slate-500">Delivery mode</label><select value={deliveryMode} onChange={e=>setDeliveryMode(e.target.value as any)} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"><option value="bulk">Bulk (up to 500 per run)</option><option value="batch">Batch</option><option value="individual">Individual (one selected account)</option></select></div>{deliveryMode==="batch"?<div><label className="text-[10px] text-slate-500">Batch size</label><select value={batchLimit} onChange={e=>setBatchLimit(Number(e.target.value))} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs">{[50,100,250,500].map(n=><option key={n} value={n}>{n} recipients</option>)}</select></div>:deliveryMode==="individual"?<div><label className="text-[10px] text-slate-500">Select one user</label><select value={individualUserId} onChange={e=>setIndividualUserId(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"><option value="">Choose portal user</option>{users.map((u:any)=><option key={u.id} value={u.id}>{u.name || u.email || u.id}</option>)}</select></div>:<p className="self-end text-[10px] text-slate-500">Bulk runs use the existing 500-recipient cap.</p>}</div>
      <div className="flex flex-wrap items-end gap-2"><div className="min-w-0 flex-1"><label className="text-[10px] text-slate-500">Schedule time (Pakistan)</label><input type="datetime-local" value={scheduleAt} onChange={e=>setScheduleAt(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs"/></div><button disabled={busy} onClick={()=>send('draft')} className="rounded-lg border border-slate-600 px-3 py-2 text-xs">Save Draft</button><button disabled={busy} onClick={()=>send('schedule')} className="rounded-lg border border-amber-500/50 px-3 py-2 text-xs text-amber-200">Schedule</button><button disabled={busy} onClick={()=>send('now')} className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-black text-white disabled:opacity-50">{busy?'Processing...':'Send Now'}</button></div>
      <p className="text-[10px] text-slate-500">SMS sirf explicit opted-in recipients ko send hoga. Manual contacts encryption aur consent confirmation required hai. Scheduled campaigns existing scheduler ke through run hongi.</p>
    </section>
  </div>;
};
