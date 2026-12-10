import React, { useEffect, useState } from 'react';
import {
  X,
  MapPin,
  CheckCircle2,
  Send,
  ShieldCheck,
  Bookmark,
  AlertTriangle,
  ExternalLink,
  Paperclip,
  FileText,
  Eye,
  Download,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Crown,
  Lock,
  Image as ImageIcon
} from 'lucide-react';
import { Job, JobAttachment } from '../types/job';
import { sanitizeJob } from '../utils/jobSanitizer';
import { injectJobJsonLd } from '../utils/seoHelper';
import { api } from '../services/api';
import { PremiumUpgradeModal } from './PremiumUpgradeModal';

interface JobDetailModalProps {
  job: Job | null;
  onClose: () => void;
  onApply: (job: Job) => void;
  isSaved: boolean;
  onToggleSave: (jobId: string) => void;
  onUpgrade?: () => void;
}

const isRedactedUrl = (val?: unknown): boolean => {
  if (!val || typeof val !== 'string') return false;
  const str = val.trim();
  return (
    str.startsWith('🔒') ||
    str.includes('Unlock with Premium') ||
    str.includes('Premium Content') ||
    str === '[LOCKED]' ||
    str.includes('[LOCKED]')
  );
};

const isValidUrl = (url?: unknown): url is string => {
  if (!url || typeof url !== 'string') return false;
  const str = url.trim();
  if (isRedactedUrl(str)) return false;
  return (
    str.startsWith('http://') ||
    str.startsWith('https://') ||
    str.startsWith('/') ||
    str.startsWith('mailto:')
  );
};

const formatCompactDateValue = (value: unknown): string => {
  const str = String(value ?? '').trim();
  if (!str) return '';
  if (isRedactedUrl(str)) return str;
  if (/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(str)) {
    const parsed = new Date(str);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
    }
  }
  return str;
};

export const JobDetailModal: React.FC<JobDetailModalProps> = ({
  job: rawJob,
  onClose,
  onApply,
  isSaved,
  onToggleSave,
  onUpgrade
}) => {
  const [applySettings, setApplySettings] = useState<any>({
    applyButtonText: 'Apply Now',
    expiredJobMessage: 'Applications for this job are closed.'
  });

  useEffect(() => {
    if (rawJob) {
      injectJobJsonLd(rawJob);
      loadApplySettings();
    }
    return () => {
      const script = document.getElementById('google-job-schema');
      if (script) script.remove();
    };
  }, [rawJob]);

  const loadApplySettings = async () => {
    try {
      const data = await api.applySettings.get();
      if (data.success && data.settings) {
        setApplySettings(data.settings);
      }
    } catch {}
  };

  const [copiedText, setCopiedText] = useState(false);
  const [showFullExtracted, setShowFullExtracted] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<
    JobAttachment | { name: string; fileUrl: string; fileType: string } | null
  >(null);
  const [showPremiumUpgrade, setShowPremiumUpgrade] = useState(false);
  const [clippingImgError, setClippingImgError] = useState(false);

  useEffect(() => {
    setClippingImgError(false);
    setShowFullExtracted(false);
  }, [rawJob?.id]);

  const formatBytes = (bytes?: number) => {
    if (!bytes || bytes === 0) return '0 KB';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const handleCopyText = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 2000);
  };

  if (!rawJob) return null;

  const job = sanitizeJob(rawJob);
  const hints = (job as any)._visibilityHints || {};

  const isFieldLocked = (key: string, value?: unknown): boolean =>
    Boolean(hints?.[key]?.requiresUpgrade) || isRedactedUrl(value);

  const isExpired = Boolean(
    !isFieldLocked('deadlineDate', job.deadlineDate) &&
      job.deadlineDate &&
      !Number.isNaN(new Date(job.deadlineDate).getTime()) &&
      new Date(job.deadlineDate) < new Date()
  );

  // Independent field evaluation - NO FALLBACKS across different field types for security
  const hasValidApplicationUrl = isValidUrl(job.applicationUrl);
  const hasValidExternalApplyUrl = isValidUrl(job.externalApplyUrl);
  const isSourceUrlAuthorizedAsApplyDestination =
    (job.isGovtJob === true ||
      job.isNewspaperAd === true ||
      job.applicationType === 'external' ||
      job.applicationType === 'both' ||
      job.isScraped ||
      job.isPdfScraped ||
      job.sourceType === 'scraped' ||
      (job as any).visibilitySource === 'scraped' ||
      job.scraperSourceId) &&
    isValidUrl(job.sourceUrl);

  const isApplicationUrlRedacted =
    isRedactedUrl(job.applicationUrl) || Boolean(hints.applicationUrl?.requiresUpgrade);
  const isExternalApplyUrlRedacted =
    isRedactedUrl(job.externalApplyUrl) || Boolean(hints.externalApplyUrl?.requiresUpgrade);
  const isSourceUrlRedacted =
    isRedactedUrl(job.sourceUrl) ||
    (isSourceUrlAuthorizedAsApplyDestination && Boolean(hints.sourceUrl?.requiresUpgrade));

  const applyGate = (job as any)._applyGate;
  const isApplyRestricted =
    isApplicationUrlRedacted ||
    isExternalApplyUrlRedacted ||
    (isSourceUrlAuthorizedAsApplyDestination && isSourceUrlRedacted) ||
    Boolean(applyGate?.requiresUpgrade);

  const rawExternalUrl =
    applySettings.allowExternalApplication === false
      ? undefined
      : hasValidExternalApplyUrl
      ? job.externalApplyUrl
      : hasValidApplicationUrl
      ? job.applicationUrl
      : isSourceUrlAuthorizedAsApplyDestination
      ? job.sourceUrl
      : undefined;

  const validExternalUrl = isApplyRestricted ? undefined : rawExternalUrl;

  const hasRedactedExternal =
    isApplyRestricted &&
    (Boolean(rawExternalUrl) ||
      isApplicationUrlRedacted ||
      isExternalApplyUrlRedacted ||
      isSourceUrlRedacted ||
      isRedactedUrl(job.externalApplyUrl) ||
      isRedactedUrl(job.applicationUrl) ||
      (isSourceUrlAuthorizedAsApplyDestination && isRedactedUrl(job.sourceUrl)));

  const isExternal =
    applySettings.allowExternalApplication !== false &&
    (job.applicationType === 'external' ||
      job.applicationType === 'both' ||
      ((Boolean(rawExternalUrl) || hasRedactedExternal) &&
        (job.isGovtJob === true ||
          job.isNewspaperAd === true ||
          job.applicationType !== 'internal')));

  // Location parts (supports country + excludes raw redacted strings and renders lock button if locked)
  const locationFields: Array<{ key: string; val: unknown }> = [
    { key: 'city', val: job.city },
    { key: 'district', val: job.district },
    { key: 'province', val: job.province },
    { key: 'region', val: job.region },
    { key: 'country', val: job.country }
  ];
  const isLocationLocked = locationFields.some((f) => isFieldLocked(f.key, f.val));
  const locationParts = locationFields
    .map((f) =>
      typeof f.val === 'string' && !isRedactedUrl(f.val) ? f.val.trim() : ''
    )
    .filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx);

  // Header fields
  const isTitleLocked = isFieldLocked('title', job.title);
  const isCompanyLocked = isFieldLocked('company', job.company);
  const isSalaryLocked = isFieldLocked('salary', job.salary);
  const isJobTypeLocked = isFieldLocked('jobType', job.jobType);
  const isExpLocked = isFieldLocked('experienceLevel', job.experienceLevel);

  // Key Info items preserving ALL Admin-configured / Premium-gated fields
  interface KeyInfoItem {
    key: string;
    label: string;
    value: string;
    locked: boolean;
  }
  const keyInfoItems: KeyInfoItem[] = [];
  const pushKeyInfo = (key: string, label: string, rawVal: unknown, lockedOverride?: boolean) => {
    const locked = Boolean(lockedOverride) || isFieldLocked(key, rawVal);
    if (locked) {
      keyInfoItems.push({ key, label, value: 'Unlock', locked: true });
      return;
    }
    if (rawVal === undefined || rawVal === null) return;
    const str = Array.isArray(rawVal)
      ? rawVal
          .filter((v) => v !== undefined && v !== null && !isRedactedUrl(String(v)))
          .map((v) => String(v).trim())
          .filter(Boolean)
          .join(', ')
      : String(rawVal).trim();
    if (!str) return;
    keyInfoItems.push({ key, label, value: str, locked: false });
  };

  pushKeyInfo('employmentType', 'Type', job.employmentType);
  pushKeyInfo('department', 'Department', job.department);
  pushKeyInfo('jobCategory', 'Category', job.jobCategory);
  pushKeyInfo('totalVacancies', 'Vacancies', job.totalVacancies);
  pushKeyInfo('advertisedPositions', 'Positions', (rawJob as any).advertisedPositions);

  const postedRaw = job.datePosted || job.createdAt || job.postedAt;
  const postedLocked =
    isFieldLocked('datePosted', job.datePosted) ||
    isFieldLocked('createdAt', job.createdAt) ||
    isFieldLocked('postedAt', job.postedAt);
  pushKeyInfo(
    'posted',
    'Posted',
    postedLocked ? undefined : formatCompactDateValue(postedRaw),
    postedLocked
  );

  pushKeyInfo('applicationStartDate', 'Opens', formatCompactDateValue(job.applicationStartDate));
  pushKeyInfo('deadlineDate', 'Deadline', formatCompactDateValue(job.deadlineDate));
  pushKeyInfo('expiryDate', 'Closes', formatCompactDateValue(job.expiryDate));

  const ageLocked =
    isFieldLocked('ageLimit', job.ageLimit) ||
    isFieldLocked('minimumAge', job.minimumAge) ||
    isFieldLocked('maximumAge', job.maximumAge);
  const derivedAge =
    job.ageLimit && !isRedactedUrl(job.ageLimit)
      ? job.ageLimit
      : job.minimumAge && job.maximumAge
      ? `${job.minimumAge}–${job.maximumAge} yrs`
      : job.minimumAge
      ? `Min ${job.minimumAge} yrs`
      : job.maximumAge
      ? `Max ${job.maximumAge} yrs`
      : undefined;
  pushKeyInfo('ageLimit', 'Age Limit', derivedAge, ageLocked);
  pushKeyInfo('ageRelaxationNote', 'Age Relaxation', job.ageRelaxationNote);
  pushKeyInfo('qualificationSummary', 'Education', job.qualificationSummary);
  pushKeyInfo('domicile', 'Domicile', job.domicile);
  pushKeyInfo('domicileQuota', 'Quota', job.domicileQuota);
  pushKeyInfo('challanFee', 'Challan Fee', job.challanFee);

  const contactLocked =
    isFieldLocked('contactEmailOrPhone', job.contactEmailOrPhone) ||
    isFieldLocked('contactEmail', job.contactEmail);
  const contactVal =
    !isRedactedUrl(job.contactEmailOrPhone) && job.contactEmailOrPhone
      ? job.contactEmailOrPhone
      : !isRedactedUrl(job.contactEmail) && job.contactEmail
      ? job.contactEmail
      : undefined;
  pushKeyInfo('contact', 'Contact', contactVal, contactLocked);

  pushKeyInfo('pdfCaseNumber', 'Case No.', job.pdfCaseNumber);
  pushKeyInfo('pdfTotalVacanciesInCase', 'Case Vacancies', job.pdfTotalVacanciesInCase);
  pushKeyInfo('newspaperPtid', 'PTID', job.newspaperPtid);
  pushKeyInfo('futureIntakeDate', 'Next Intake', formatCompactDateValue(job.futureIntakeDate));

  // Rich list fields with safe handling when backend sends a redacted string instead of an array
  const isDescriptionLocked = isFieldLocked('description', job.description);
  const isReqLocked = isFieldLocked('requirements', (rawJob as any).requirements);
  const requirements = isReqLocked
    ? []
    : (job.requirements || []).filter((r) => !isRedactedUrl(r));

  const isTagsLocked = isFieldLocked('tags', (rawJob as any).tags);
  const tags = isTagsLocked ? [] : (job.tags || []).filter((t) => !isRedactedUrl(t));

  const isRespLocked =
    isFieldLocked('responsibilities', (rawJob as any).responsibilities) ||
    isFieldLocked('responsibilitiesList', (rawJob as any).responsibilitiesList);
  const rawResponsibilities = Array.isArray(job.responsibilities) && job.responsibilities.length > 0
    ? job.responsibilities
    : Array.isArray((job as any).responsibilitiesList)
    ? (job as any).responsibilitiesList
    : [];
  const responsibilities: string[] = isRespLocked
    ? []
    : rawResponsibilities
        .filter((item: unknown) => typeof item === 'string' && !isRedactedUrl(item))
        .map((item: string) => item.trim())
        .filter(Boolean);

  const isBenefitsLocked = isFieldLocked('benefits', (rawJob as any).benefits);
  const benefits = isBenefitsLocked
    ? []
    : (job.benefits || []).filter((b) => !isRedactedUrl(b));

  // Govt metadata
  const isGovtFlagLocked = isFieldLocked('isGovtJob', (rawJob as any).isGovtJob);
  const showGovtStrip = job.isGovtJob === true || isGovtFlagLocked;
  const isGovtDeptLocked = isFieldLocked('govtDepartment', job.govtDepartment);
  const isGovtScaleLocked = isFieldLocked('govtScale', job.govtScale);
  const isGovtCatLocked = isFieldLocked('govtCategory', job.govtCategory);

  // Documents, Newspaper Clipping, PDF, Source URLs & Media URL
  const publicAttachments = (job.attachments || []).filter((att) => att && att.isPublic === true);
  const hasPremiumAttachments =
    Boolean(hints.attachments?.requiresUpgrade) ||
    isRedactedUrl((rawJob as any)?.attachments) ||
    Boolean(
      job.attachments &&
        job.attachments.length === 0 &&
        Array.isArray(rawJob?.attachments) &&
        rawJob.attachments.length > 0
    );

  const validPdfUrl = isValidUrl(job.pdfSourceUrl)
    ? job.pdfSourceUrl
    : isValidUrl(job.sourceUrl) && job.sourceUrl.toLowerCase().endsWith('.pdf')
    ? job.sourceUrl
    : undefined;
  const isPdfLocked =
    !validPdfUrl &&
    (isFieldLocked('pdfSourceUrl', job.pdfSourceUrl) ||
      ((Boolean(job.isPdfScraped) || Boolean(job.pdfFileName)) &&
        isFieldLocked('sourceUrl', job.sourceUrl)));
  const hasPdfSource = Boolean(validPdfUrl || isPdfLocked);
  const isPdfNameLocked = isFieldLocked('pdfFileName', job.pdfFileName);

  const isClippingLocked = isFieldLocked('clippingImageUrl', job.clippingImageUrl);
  const validClippingUrl =
    !isClippingLocked && isValidUrl(job.clippingImageUrl) ? job.clippingImageUrl : undefined;
  const hasClippingSource = Boolean(validClippingUrl || isClippingLocked);

  const isNewspaperFlagLocked = isFieldLocked('isNewspaperAd', (rawJob as any).isNewspaperAd);
  const isNewspaperNameLocked = isFieldLocked('newspaperName', job.newspaperName);
  const isNewspaperDateLocked = isFieldLocked('newspaperDate', job.newspaperDate);
  const hasNewspaperMeta =
    job.isNewspaperAd === true ||
    isNewspaperFlagLocked ||
    Boolean(job.newspaperName) ||
    Boolean(job.newspaperDate) ||
    isNewspaperNameLocked ||
    isNewspaperDateLocked ||
    hasClippingSource;

  const isSourcePdf = Boolean(
    isValidUrl(job.sourceUrl) && job.sourceUrl.toLowerCase().endsWith('.pdf')
  );
  const validSourceLinkUrl =
    !isSourcePdf && isValidUrl(job.sourceUrl) ? job.sourceUrl : undefined;
  const isSourceLinkLocked =
    !validSourceLinkUrl &&
    !isSourcePdf &&
    !(Boolean(job.isPdfScraped) && isPdfLocked) &&
    isFieldLocked('sourceUrl', job.sourceUrl);
  const hasSourceLinkRow = Boolean(validSourceLinkUrl || isSourceLinkLocked);

  const validMediaUrl = isValidUrl(job.mediaUrl) ? job.mediaUrl : undefined;
  const isMediaLocked = !validMediaUrl && isFieldLocked('mediaUrl', job.mediaUrl);
  const hasMediaRow = Boolean(validMediaUrl || isMediaLocked);

  const isRelatedUrlsLocked = isFieldLocked('relatedSourceUrls', (rawJob as any).relatedSourceUrls);
  const validRelatedUrls = isRelatedUrlsLocked || !Array.isArray(job.relatedSourceUrls)
    ? []
    : job.relatedSourceUrls.filter((u) => isValidUrl(u));

  const hasExtractedText = Boolean(job.extractedText && job.extractedText.trim().length > 0);

  const hasDocumentsOrNotice =
    publicAttachments.length > 0 ||
    hasPremiumAttachments ||
    hasPdfSource ||
    hasClippingSource ||
    hasSourceLinkRow ||
    hasMediaRow ||
    validRelatedUrls.length > 0 ||
    isRelatedUrlsLocked ||
    hasNewspaperMeta ||
    hasExtractedText;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-1 sm:p-4 bg-slate-950/80 backdrop-blur-sm overflow-hidden">
      <div className="relative w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-[94dvh] sm:max-h-[86vh] overflow-hidden my-auto animate-in fade-in zoom-in duration-150">
        {/* Compact Sticky Header: Title, Meta, Location */}
        <div className="sticky top-0 z-20 shrink-0 px-3 py-2 sm:px-4 sm:py-3 bg-slate-950 border-b border-slate-800 flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-0.5">
            {isTitleLocked ? (
              <button
                type="button"
                onClick={() => setShowPremiumUpgrade(true)}
                className="inline-flex items-center gap-1.5 text-sm sm:text-base font-bold text-amber-300 hover:text-amber-200 cursor-pointer text-left"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Unlock Job Title</span>
              </button>
            ) : (
              <h2 className="text-sm sm:text-lg font-bold text-white leading-snug line-clamp-2">
                {job.title}
              </h2>
            )}

            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] sm:text-xs text-slate-400 leading-tight">
              {isCompanyLocked ? (
                <button
                  type="button"
                  onClick={() => setShowPremiumUpgrade(true)}
                  className="inline-flex items-center gap-1 text-amber-300 font-semibold hover:text-amber-200 cursor-pointer text-left"
                >
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>Unlock Company</span>
                </button>
              ) : (
                <span className="text-slate-200 font-semibold">{job.company}</span>
              )}

              {(job.salary || isSalaryLocked) && (
                <>
                  <span aria-hidden="true">·</span>
                  {isSalaryLocked ? (
                    <button
                      type="button"
                      onClick={() => setShowPremiumUpgrade(true)}
                      className="inline-flex items-center gap-1 text-amber-300 font-semibold hover:text-amber-200 cursor-pointer text-left tabular-nums"
                    >
                      <Lock className="w-3 h-3 shrink-0" />
                      <span>Unlock Salary</span>
                    </button>
                  ) : (
                    <span className="text-emerald-400 font-semibold tabular-nums">{job.salary}</span>
                  )}
                </>
              )}

              {(job.jobType || isJobTypeLocked) && (
                <>
                  <span aria-hidden="true">·</span>
                  {isJobTypeLocked ? (
                    <button
                      type="button"
                      onClick={() => setShowPremiumUpgrade(true)}
                      className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 cursor-pointer"
                    >
                      <Lock className="w-2.5 h-2.5 shrink-0" />
                      <span>Job Type</span>
                    </button>
                  ) : (
                    <span>{job.jobType}</span>
                  )}
                </>
              )}

              {(job.experienceLevel || isExpLocked) && (
                <>
                  <span aria-hidden="true">·</span>
                  {isExpLocked ? (
                    <button
                      type="button"
                      onClick={() => setShowPremiumUpgrade(true)}
                      className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 cursor-pointer"
                    >
                      <Lock className="w-2.5 h-2.5 shrink-0" />
                      <span>Experience</span>
                    </button>
                  ) : (
                    <span>{job.experienceLevel}</span>
                  )}
                </>
              )}

              {job.priorityTier === 'vip_bundle' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300 font-semibold">VIP</span>
                </>
              )}

              {job.urgent && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-rose-300 font-semibold">Urgent</span>
                </>
              )}
            </div>

            {(locationParts.length > 0 || isLocationLocked) && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400 leading-tight pt-0.5">
                <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                {locationParts.length > 0 && (
                  <span className="truncate">{locationParts.join(' · ')}</span>
                )}
                {isLocationLocked && (
                  <button
                    type="button"
                    onClick={() => setShowPremiumUpgrade(true)}
                    className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 font-medium cursor-pointer"
                  >
                    <Lock className="w-2.5 h-2.5 shrink-0" />
                    <span>{locationParts.length > 0 ? 'Full Location' : 'Unlock Location'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors shrink-0 flex items-center justify-center cursor-pointer"
            aria-label="Close job details"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        {/* Scrollable Modal Body */}
        <div className="px-3 py-2.5 sm:px-4 sm:py-3 flex-1 overflow-y-auto space-y-2.5 sm:space-y-3 text-xs text-slate-300 break-words">
          {/* Compact Status / Govt Strip */}
          {(job.isEarlyAccess || isExpired || showGovtStrip) && (
            <div className="space-y-1.5">
              {job.isEarlyAccess && (
                <div className="px-2.5 py-1.5 bg-emerald-500/10 border border-emerald-500/30 rounded-lg flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-emerald-200 leading-tight">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Crown className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Early Access</span>
                  </span>
                  {job.earlyAccessEndsAt && (
                    <span className="font-mono tabular-nums text-emerald-300">
                      Public: {formatCompactDateValue(job.earlyAccessEndsAt)}
                    </span>
                  )}
                </div>
              )}

              {isExpired && (
                <div className="px-2.5 py-1.5 bg-rose-500/10 border border-rose-500/30 rounded-lg flex items-center gap-1.5 text-[11px] text-rose-300 leading-tight">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span>{applySettings.expiredJobMessage}</span>
                </div>
              )}

              {showGovtStrip && (
                <div className="px-2.5 py-1.5 bg-amber-950/35 border border-amber-500/35 rounded-lg flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-amber-200 leading-tight">
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-300 shrink-0">
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Govt Job</span>
                  </span>
                  {isGovtFlagLocked && job.isGovtJob !== true ? (
                    <>
                      <span aria-hidden="true" className="text-amber-500/70">·</span>
                      <button
                        type="button"
                        onClick={() => setShowPremiumUpgrade(true)}
                        className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 font-medium cursor-pointer"
                      >
                        <Lock className="w-3 h-3 shrink-0" />
                        <span>Unlock Govt Details</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <span aria-hidden="true" className="text-amber-500/70">·</span>
                      {isGovtDeptLocked ? (
                        <button
                          type="button"
                          onClick={() => setShowPremiumUpgrade(true)}
                          className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 font-medium cursor-pointer"
                        >
                          <Lock className="w-3 h-3 shrink-0" />
                          <span>Department</span>
                        </button>
                      ) : (
                        <span>{job.govtDepartment || 'Public Service'}</span>
                      )}

                      <span aria-hidden="true" className="text-amber-500/70">·</span>
                      {isGovtScaleLocked ? (
                        <button
                          type="button"
                          onClick={() => setShowPremiumUpgrade(true)}
                          className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 font-medium cursor-pointer"
                        >
                          <Lock className="w-3 h-3 shrink-0" />
                          <span>Scale</span>
                        </button>
                      ) : (
                        <span className="tabular-nums">{job.govtScale || 'BPS'}</span>
                      )}

                      <span aria-hidden="true" className="text-amber-500/70">·</span>
                      {isGovtCatLocked ? (
                        <button
                          type="button"
                          onClick={() => setShowPremiumUpgrade(true)}
                          className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 font-medium cursor-pointer"
                        >
                          <Lock className="w-3 h-3 shrink-0" />
                          <span>Category</span>
                        </button>
                      ) : (
                        <span>{job.govtCategory || 'Federal'}</span>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Key Info Grid (Single flat container, zero nested cards, preserves all Admin-allowed & Premium fields) */}
          {keyInfoItems.length > 0 && (
            <div className="px-2.5 py-2 bg-slate-950/70 rounded-xl border border-slate-800/90">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1.5 text-[11px]">
                {keyInfoItems.map((item) => (
                  <div key={item.key} className="min-w-0 leading-tight">
                    <span className="block text-[10px] text-slate-400 font-medium">{item.label}</span>
                    {item.locked ? (
                      <button
                        type="button"
                        onClick={() => setShowPremiumUpgrade(true)}
                        className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 font-semibold text-[10px] cursor-pointer transition-colors"
                      >
                        <Lock className="w-2.5 h-2.5 shrink-0" />
                        <span>Unlock</span>
                      </button>
                    ) : (
                      <span className="text-slate-100 font-medium break-words tabular-nums">
                        {item.value}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* About This Role */}
          {(isDescriptionLocked || Boolean(job.description)) && (
            <div className="space-y-1">
              <h3 className="text-xs sm:text-sm font-semibold text-white">About This Role</h3>
              {isDescriptionLocked ? (
                <button
                  type="button"
                  onClick={() => setShowPremiumUpgrade(true)}
                  className="w-full px-2.5 py-2 rounded-lg bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors text-left"
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Unlock full role description with Premium</span>
                </button>
              ) : (
                <p className="text-[11px] sm:text-xs leading-[1.45] text-slate-300 whitespace-pre-line">
                  {job.description}
                </p>
              )}
            </div>
          )}

          {/* Requirements & Skills (Merged) */}
          {(isReqLocked || requirements.length > 0 || isTagsLocked || tags.length > 0) && (
            <div className="pt-2 border-t border-slate-800/70 space-y-1.5">
              <h3 className="text-xs sm:text-sm font-semibold text-white">Requirements &amp; Skills</h3>
              {isReqLocked ? (
                <button
                  type="button"
                  onClick={() => setShowPremiumUpgrade(true)}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>Unlock Requirements with Premium</span>
                </button>
              ) : (
                requirements.length > 0 && (
                  <ul className="space-y-1 text-[11px] sm:text-xs leading-snug">
                    {requirements.map((req, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{req}</span>
                      </li>
                    ))}
                  </ul>
                )
              )}

              {isTagsLocked ? (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowPremiumUpgrade(true)}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>Unlock Skills</span>
                  </button>
                </div>
              ) : (
                tags.length > 0 && (
                  <p className="text-[11px] text-slate-300 leading-snug">
                    <span className="text-slate-400 font-medium">Skills: </span>
                    {tags.join(' · ')}
                  </p>
                )
              )}
            </div>
          )}

          {/* Duties & Benefits (Merged compactly) */}
          {(isRespLocked || responsibilities.length > 0 || isBenefitsLocked || benefits.length > 0) && (
            <div
              className={`pt-2 border-t border-slate-800/70 grid gap-2.5 ${
                (isRespLocked || responsibilities.length > 0) &&
                (isBenefitsLocked || benefits.length > 0)
                  ? 'grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-1'
              }`}
            >
              {(isRespLocked || responsibilities.length > 0) && (
                <div className="space-y-1">
                  <h3 className="text-xs sm:text-sm font-semibold text-white">Duties</h3>
                  {isRespLocked ? (
                    <button
                      type="button"
                      onClick={() => setShowPremiumUpgrade(true)}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Lock className="w-3 h-3 shrink-0" />
                      <span>Unlock Duties</span>
                    </button>
                  ) : (
                    <ul className="space-y-1 text-[11px] sm:text-xs leading-snug">
                      {responsibilities.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-teal-400 shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {(isBenefitsLocked || benefits.length > 0) && (
                <div className="space-y-1">
                  <h3 className="text-xs sm:text-sm font-semibold text-white">Benefits</h3>
                  {isBenefitsLocked ? (
                    <button
                      type="button"
                      onClick={() => setShowPremiumUpgrade(true)}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Lock className="w-3 h-3 shrink-0" />
                      <span>Unlock Benefits</span>
                    </button>
                  ) : (
                    <ul className="space-y-1 text-[11px] sm:text-xs leading-snug">
                      {benefits.map((ben, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
                          <span>{ben}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Unified Documents, Newspaper Clipping, Source Links & Full Ad Text */}
          {hasDocumentsOrNotice && (
            <div className="p-2.5 bg-slate-950/80 rounded-xl border border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Paperclip className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Documents &amp; Official Notice</span>
                </h3>

                {hasNewspaperMeta && (
                  <div className="flex items-center gap-1.5 text-[11px] text-teal-300 truncate">
                    {isNewspaperNameLocked ? (
                      <button
                        type="button"
                        onClick={() => setShowPremiumUpgrade(true)}
                        className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 font-medium cursor-pointer"
                      >
                        <Lock className="w-3 h-3 shrink-0" />
                        <span>Newspaper</span>
                      </button>
                    ) : (
                      job.newspaperName && <span className="truncate">{job.newspaperName}</span>
                    )}

                    {isNewspaperDateLocked ? (
                      <button
                        type="button"
                        onClick={() => setShowPremiumUpgrade(true)}
                        className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 font-medium cursor-pointer"
                      >
                        <Lock className="w-3 h-3 shrink-0" />
                        <span>Date</span>
                      </button>
                    ) : (
                      job.newspaperDate && (
                        <span className="shrink-0 tabular-nums">
                          {!isNewspaperNameLocked && job.newspaperName ? `· ${job.newspaperDate}` : job.newspaperDate}
                        </span>
                      )
                    )}
                  </div>
                )}
              </div>

              {/* Compact Newspaper Clipping Thumbnail (ONLY rendered when clipping URL is genuinely valid & unlocked) */}
              {validClippingUrl && (
                <button
                  type="button"
                  onClick={() =>
                    setPreviewDoc({
                      name: `${
                        !isNewspaperNameLocked && job.newspaperName ? job.newspaperName : 'Newspaper'
                      }_Clipping.jpg`,
                      fileUrl: validClippingUrl,
                      fileType: 'image/jpeg'
                    })
                  }
                  className="w-full rounded-lg overflow-hidden border border-slate-800 bg-black flex items-center justify-center relative group cursor-pointer"
                >
                  {clippingImgError ? (
                    <div className="py-4 px-3 w-full flex items-center justify-center gap-2 text-[11px] text-slate-400 bg-slate-900">
                      <ImageIcon className="w-4 h-4 text-teal-400" />
                      <span>Tap to open newspaper clipping</span>
                    </div>
                  ) : (
                    <img
                      src={validClippingUrl}
                      alt="Newspaper job ad clipping"
                      referrerPolicy="no-referrer"
                      onError={() => setClippingImgError(true)}
                      className="object-cover max-h-24 sm:max-h-32 w-full"
                    />
                  )}
                  <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded bg-slate-950/85 text-[10px] font-medium text-white border border-slate-700">
                    Tap to enlarge
                  </span>
                </button>
              )}

              {/* Source PDF / Locked Clipping / Official Links / Uploaded Attachments */}
              {(hasPdfSource ||
                isClippingLocked ||
                hasSourceLinkRow ||
                hasMediaRow ||
                validRelatedUrls.length > 0 ||
                isRelatedUrlsLocked ||
                publicAttachments.length > 0 ||
                hasPremiumAttachments) && (
                <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800/80 bg-slate-900/60 overflow-hidden">
                  {hasPdfSource && (
                    <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <span className="flex items-center gap-1.5 text-slate-200 truncate">
                        <FileText className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        <span className="truncate">
                          {isPdfNameLocked ? 'Official Job PDF' : job.pdfFileName || 'Official Job PDF'}
                        </span>
                      </span>
                      {validPdfUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewDoc({
                              name:
                                (!isPdfNameLocked && job.pdfFileName) ||
                                `${job.title}_Advertisement.pdf`,
                              fileUrl: validPdfUrl,
                              fileType: 'application/pdf'
                            })
                          }
                          className="px-2.5 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500 text-rose-200 hover:text-white font-semibold shrink-0 cursor-pointer transition-colors"
                        >
                          View PDF
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setShowPremiumUpgrade(true)}
                          className="px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                        >
                          <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                          <span>View PDF</span>
                        </button>
                      )}
                    </div>
                  )}

                  {isClippingLocked && (
                    <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <span className="flex items-center gap-1.5 text-slate-200 truncate">
                        <ImageIcon className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                        <span className="truncate">Newspaper Ad Clipping</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowPremiumUpgrade(true)}
                        className="px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                      >
                        <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                        <span>View Image</span>
                      </button>
                    </div>
                  )}

                  {hasSourceLinkRow && (
                    <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <span className="flex items-center gap-1.5 text-slate-200 truncate">
                        <ExternalLink className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="truncate">Official Source Page</span>
                      </span>
                      {validSourceLinkUrl ? (
                        <a
                          href={validSourceLinkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold inline-flex items-center gap-1 shrink-0 transition-colors"
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setShowPremiumUpgrade(true)}
                          className="px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                        >
                          <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                          <span>Official Source</span>
                        </button>
                      )}
                    </div>
                  )}

                  {hasMediaRow && (
                    <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <span className="flex items-center gap-1.5 text-slate-200 truncate">
                        <ImageIcon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                        <span className="truncate">Official Media Link</span>
                      </span>
                      {validMediaUrl ? (
                        <a
                          href={validMediaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold inline-flex items-center gap-1 shrink-0 transition-colors"
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setShowPremiumUpgrade(true)}
                          className="px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                        >
                          <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                          <span>Media Link</span>
                        </button>
                      )}
                    </div>
                  )}

                  {isRelatedUrlsLocked ? (
                    <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <span className="flex items-center gap-1.5 text-slate-200 truncate">
                        <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">Related Official Links</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowPremiumUpgrade(true)}
                        className="px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                      >
                        <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                        <span>Unlock Links</span>
                      </button>
                    </div>
                  ) : (
                    validRelatedUrls.map((relUrl, idx) => (
                      <div key={relUrl + idx} className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                        <span className="flex items-center gap-1.5 text-slate-200 truncate">
                          <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">Related Link {validRelatedUrls.length > 1 ? idx + 1 : ''}</span>
                        </span>
                        <a
                          href={relUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold inline-flex items-center gap-1 shrink-0 transition-colors"
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      </div>
                    ))
                  )}

                  {publicAttachments.length === 0 && hasPremiumAttachments && (
                    <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <span className="flex items-center gap-1.5 text-slate-200 truncate">
                        <FileText className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        <span className="truncate">
                          Official File
                          {Array.isArray(rawJob?.attachments) && rawJob.attachments.length > 1
                            ? `s (${rawJob.attachments.length})`
                            : ''}
                        </span>
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setShowPremiumUpgrade(true)}
                          className="px-2 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                          <span>View</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowPremiumUpgrade(true)}
                          className="px-2 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Lock className="w-3 h-3 text-slate-950 shrink-0" />
                          <span>Save</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {publicAttachments.map((att) => {
                    const attName = att.name || att.fileName || '';
                    const isPdf =
                      att.fileType === 'application/pdf' || attName.toLowerCase().endsWith('.pdf');
                    return (
                      <div key={att.id} className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          {isPdf ? (
                            <FileText className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          ) : (
                            <ImageIcon className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                          )}
                          <span className="text-slate-200 truncate" title={att.name}>
                            {att.name}
                          </span>
                          <span className="text-slate-500 shrink-0 tabular-nums">
                            ({formatBytes(att.sizeBytes)})
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(att)}
                            className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3 text-indigo-400" />
                            <span>View</span>
                          </button>
                          <a
                            href={`${att.fileUrl}${att.fileUrl.includes('?') ? '&' : '?'}download=1`}
                            download={att.name}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2 py-1 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold inline-flex items-center gap-1"
                          >
                            <Download className="w-3 h-3" />
                            <span>Save</span>
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Collapsible Full Ad Text */}
              {hasExtractedText && (
                <div className="pt-1 border-t border-slate-800/80 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowFullExtracted((prev) => !prev)}
                      className="text-[11px] font-semibold text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {showFullExtracted ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      <span>{showFullExtracted ? 'Hide Full Ad Text' : 'Read Full Ad Text'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyText(job.extractedText || '')}
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedText ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span className="text-emerald-400">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  {showFullExtracted && (
                    <div className="rounded-lg border border-slate-800 bg-slate-900/90 p-2.5 max-h-56 overflow-y-auto">
                      <pre className="font-mono text-[11px] text-slate-300 whitespace-pre-wrap leading-snug select-text">
                        {job.extractedText}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Compact External Site Notice */}
          {isExternal && (
            <div className="px-2.5 py-2 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <p className="text-slate-300 leading-snug flex-1 min-w-[180px]">
                {applySettings.externalApplicationWarning ||
                  'Apply directly on the official employer website.'}
              </p>
              {validExternalUrl ? (
                <a
                  href={validExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-lg shrink-0 whitespace-nowrap"
                >
                  <span>Official Site</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowPremiumUpgrade(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold rounded-lg shrink-0 whitespace-nowrap cursor-pointer"
                >
                  <Lock className="w-3 h-3 text-slate-950 shrink-0" />
                  <span>Official Site</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Compact Single-Row Sticky Footer */}
        <div className="sticky bottom-0 z-20 shrink-0 px-3 py-2 sm:px-4 sm:py-2.5 bg-slate-950 border-t border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="hidden sm:inline-flex min-h-[40px] px-3 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors items-center gap-1.5 cursor-pointer whitespace-nowrap"
              aria-label="Close modal"
            >
              <X className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>Close</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleSave(job.id)}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                isSaved
                  ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                  : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5 fill-current shrink-0" />
              <span>{isSaved ? 'Saved' : 'Save'}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 justify-end">
            {validExternalUrl ? (
              <a
                href={validExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-3 rounded-xl font-semibold text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 inline-flex items-center gap-1 transition-colors shrink-0 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Official Link</span>
              </a>
            ) : hasRedactedExternal ? (
              <button
                type="button"
                onClick={() => setShowPremiumUpgrade(true)}
                className="min-h-[40px] px-3 rounded-xl font-semibold text-xs bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/40 inline-flex items-center gap-1 transition-colors shrink-0 cursor-pointer whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span>Official Link</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => {
                if (isApplyRestricted) {
                  setShowPremiumUpgrade(true);
                  return;
                }
                onClose();
                onApply(job);
              }}
              disabled={isExpired || applySettings.enableApplyButton === false}
              className={`min-h-[40px] px-4 sm:px-5 rounded-xl font-bold text-xs sm:text-sm shadow-lg transition-all inline-flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap ${
                isExpired || applySettings.enableApplyButton === false
                  ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  : isApplyRestricted
                  ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 shadow-amber-500/20 active:scale-95 cursor-pointer'
                  : 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 shadow-emerald-500/20 active:scale-95 cursor-pointer'
              }`}
            >
              {isApplyRestricted ? (
                <Lock className="w-3.5 h-3.5 text-slate-950 shrink-0" />
              ) : (
                <Send className="w-3.5 h-3.5 text-slate-950 shrink-0" />
              )}
              <span>{applySettings.applyButtonText || 'Apply Now'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Document Preview Lightbox Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-2 sm:p-4 bg-black/90 backdrop-blur-md animate-in fade-in duration-150">
          <div className="relative w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
            <div className="px-3 py-2.5 sm:px-4 sm:py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {previewDoc.fileType === 'application/pdf' ||
                previewDoc.name.toLowerCase().endsWith('.pdf') ? (
                  <FileText className="w-4 h-4 text-rose-400 shrink-0" />
                ) : (
                  <ImageIcon className="w-4 h-4 text-teal-400 shrink-0" />
                )}
                <h4 className="font-semibold text-xs sm:text-sm text-white truncate" title={previewDoc.name}>
                  {previewDoc.name}
                </h4>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={`${previewDoc.fileUrl}${previewDoc.fileUrl.includes('?') ? '&' : '?'}download=1`}
                  download={previewDoc.name}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Save</span>
                </a>
                <a
                  href={previewDoc.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs inline-flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Open</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer"
                  aria-label="Close document preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-2.5 sm:p-4 flex-1 overflow-auto bg-slate-950/80 flex items-center justify-center min-h-[50vh]">
              {previewDoc.fileType === 'application/pdf' ||
              previewDoc.name.toLowerCase().endsWith('.pdf') ? (
                <iframe
                  src={previewDoc.fileUrl}
                  title={previewDoc.name}
                  className="w-full h-[70vh] rounded-lg border border-slate-800 bg-white"
                />
              ) : (
                <img
                  src={previewDoc.fileUrl}
                  alt={previewDoc.name}
                  referrerPolicy="no-referrer"
                  className="max-h-[70vh] max-w-full object-contain rounded-lg shadow-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}

      <PremiumUpgradeModal
        isOpen={showPremiumUpgrade}
        onClose={() => setShowPremiumUpgrade(false)}
        jobTitle={isTitleLocked ? undefined : job.title}
        customTitle={applyGate?.title}
        customMessage={applyGate?.message}
        onUpgradeClick={() => {
          setShowPremiumUpgrade(false);
          if (onUpgrade) onUpgrade();
        }}
      />
    </div>
  );
};
