import React, { useState, useEffect } from 'react';
import { Job, JobType, Region, Currency, JobStatus, PakistanLocation } from '../../types/job';
import { X, Save, Edit3, Briefcase, Building2, MapPin, DollarSign, Calendar, Tag, FileText, CheckCircle2, ShieldCheck, Sparkles, AlertCircle, PlusCircle, Check } from 'lucide-react';
import { PAKISTAN_LOCATIONS } from '../../data/pakistanLocations';
import { calculateJobMissingFields, isScrapedJob } from '../../utils/jobValidation';
import { getProvinceForCity, isKnownCity } from '../../utils/locationCatalog';
import { SUPPORTED_COUNTRIES } from '../../types/landing';
import { api } from '../../services/api';

interface AdminQuickEditJobModalProps {
  job: Job | null;
  selectedJobs?: Job[]; // For bulk edit mode
  jobs?: Job[]; // Alias for bulk edit mode
  isOpen: boolean;
  onClose: () => void;
  onSaveJob: (updatedJob: Job) => void | Promise<any>;
  onBulkSaveJobs?: (updatedJobs: Job[]) => void | Promise<any>;
  onSaveJobs?: (updatedJobs: Job[]) => void | Promise<any>;
  onSaveAndApproveJob?: (updatedJob: Job) => Promise<{ success: boolean; message?: string } | void> | void;
  allowBulkStatusChange?: boolean;
}

const createDefaultBulkFields = () => ({
    applyCategory: false,
    jobCategory: 'Government Sector',
    applyGovtScale: false,
    govtScale: 'BPS-17',
    applyStatus: false,
    status: 'Approved' as JobStatus,
    applyRegion: false,
    region: 'Pakistan' as Region,
    applyProvince: false,
    province: 'Punjab',
    applyCity: false,
    city: 'Islamabad',
    applyJobType: false,
    jobType: 'On-site' as JobType,
    applyDeadline: false,
    deadlineDate: '2026-12-31',
    applyFeatured: false,
    featured: true,
    applyUrgent: false,
    urgent: true,
    applyTags: false,
    tagsToAdd: 'Verified, Recommended',
    applyCountry: false,
    country: 'Pakistan',
    applyDistrict: false,
    district: '',
    applyLocationConfirmed: false,
    locationConfirmed: true,
    applyExpiry: false,
    expiryDate: '',
    applyApplyUrl: false,
    applicationUrl: '',
    applySourceUrl: false,
    sourceUrl: '',
    applySourcePortal: false,
    sourcePortal: '',
    applyCompany: false,
    company: '',
    applyDescription: false,
    description: '',
    applyRequirements: false,
    requirementsText: ''
});

export const AdminQuickEditJobModal: React.FC<AdminQuickEditJobModalProps> = ({
  job,
  selectedJobs: propSelectedJobs,
  jobs: propJobs,
  isOpen,
  onClose,
  onSaveJob,
  onBulkSaveJobs,
  onSaveJobs,
  onSaveAndApproveJob,
  allowBulkStatusChange = true
}) => {
  const activeBulkJobs = propSelectedJobs || propJobs || [];
  const isBulkMode = activeBulkJobs.length > 1 || (activeBulkJobs.length === 1 && !job);
  const selectedJobs = activeBulkJobs;
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Single job state
  const [formData, setFormData] = useState<Job>(() => {
    if (job) return { ...job };
    return {
      id: 'job-' + Date.now(),
      title: '',
      company: '',
      jobType: 'On-site',
      region: 'Pakistan',
      province: 'Punjab',
      city: 'Lahore',
      salary: '',
      currency: 'PKR',
      experienceLevel: 'Mid',
      department: 'General Operations',
      tags: [],
      tagMode: 'auto',
      seoMode: 'auto',
      seoTitle: '',
      seoDescription: '',
      seoKeywords: [],
      description: '',
      requirements: ['Relevant Bachelor degree', '2+ years experience'],
      benefits: ['Medical coverage', 'Paid leaves'],
      postedAt: new Date().toISOString().split('T')[0],
      applicationsCount: 0,
      status: 'Pending',
      featured: false,
      urgent: false,
      isPinnedTop: false,
      isFutureJob: false,
      futureIntakeDate: '',
      priorityTier: 'standard',
      jobCategory: 'Private Corporate',
      govtScale: 'BPS-17',
      isGovtJob: false,
      deadlineDate: ''
    };
  });

  useEffect(() => {
    if (job) {
      const automatedSource = job.sourceType === 'scraped' || job.sourceType === 'user_posted' ||
        job.isScraped === true || Boolean(job.scraperSourceId || job.scrapedAt || job.scraperRunType);
      setFormData({
        ...job,
        tagMode: job.tagMode || (automatedSource || !job.tags?.length ? 'auto' : 'manual'),
        seoMode: job.seoMode || 'auto'
      });
    }
  }, [job]);

  const [bulkFields, setBulkFields] = useState(createDefaultBulkFields);
  const selectedJobKey = selectedJobs.map(selectedJob => selectedJob.id).join('|');

  useEffect(() => {
    if (isOpen && isBulkMode) setBulkFields(createDefaultBulkFields());
  }, [isOpen, isBulkMode, selectedJobKey]);

  const [tagInput, setTagInput] = useState('');

  // Location Catalog & Auto Mapping State (Hooks declared unconditionally at top level)
  const [locationCatalog, setLocationCatalog] = useState<PakistanLocation[]>(PAKISTAN_LOCATIONS);
  const [isAddingCity, setIsAddingCity] = useState(false);
  const [newCityProvince, setNewCityProvince] = useState('Punjab');
  const [addCityError, setAddCityError] = useState<string | null>(null);
  const [addCitySuccess, setAddCitySuccess] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.locations.getAll().then((res: any) => {
      if (active && res?.success && Array.isArray(res.locations)) {
        setLocationCatalog(res.locations);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  if (!isOpen || (!job && selectedJobs.length === 0)) return null;

  const handleAddTag = () => {
    if (tagInput.trim() && !(formData.tags || []).includes(tagInput.trim())) {
      setFormData(prev => ({ ...prev, tags: [...(prev.tags || []), tagInput.trim()], tagMode: 'manual' }));
      setTagInput('');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setFormData(prev => ({ ...prev, tags: (prev.tags || []).filter(t => t !== tagToRemove), tagMode: 'manual' }));
  };

  const handleCityChange = (newCityText: string) => {
    const trimmed = newCityText.trim();
    if (!trimmed) {
      // If city is cleared, do not retain an incorrect automatically inferred province
      setFormData(prev => ({ ...prev, city: '', province: '' }));
      return;
    }

    const detected = getProvinceForCity(trimmed, locationCatalog);
    if (detected) {
      setFormData(prev => ({ ...prev, city: newCityText, province: detected }));
    } else {
      setFormData(prev => ({ ...prev, city: newCityText }));
    }
  };

  const handleSaveNewCityToCatalog = async () => {
    const cityName = (formData.city || '').trim();
    if (!cityName) return;
    try {
      setAddCityError(null);
      const res = await api.locations.addCity({
        cityName,
        provinceName: newCityProvince
      });
      if (res?.success) {
        if (Array.isArray(res.locations)) {
          setLocationCatalog(res.locations);
        }
        setFormData(prev => ({ ...prev, city: cityName, province: newCityProvince }));
        setIsAddingCity(false);
        setAddCitySuccess(`"${cityName}" added to ${newCityProvince} in catalog!`);
        setTimeout(() => setAddCitySuccess(null), 3000);
      } else {
        setAddCityError(res?.message || 'Failed to add city.');
      }
    } catch (err: any) {
      setAddCityError(err?.message || 'Error saving city.');
    }
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const changedFields: string[] = [];
    if (job) {
      for (const key of Object.keys(formData)) {
        if (JSON.stringify((job as any)[key]) !== JSON.stringify((formData as any)[key])) {
          changedFields.push(key);
        }
      }
    } else {
      changedFields.push('title', 'company', 'description');
    }

    const hasLocationChanged = changedFields.some(f => ['city', 'province', 'region', 'country', 'district'].includes(f));
    const now = new Date().toISOString();
    const resolvedCountry = formData.country || (formData.region === 'Pakistan' ? 'Pakistan' : (formData.region || 'Pakistan'));
    const updatedJob: Job = {
      ...formData,
      country: resolvedCountry,
      status: formData.status,
      isManuallyCorrected: changedFields.length > 0,
      manuallyCorrectedAt: changedFields.length > 0 ? now : formData.manuallyCorrectedAt,
      isLocationConfirmed: hasLocationChanged ? true : (job?.isLocationConfirmed || false),
      locationConfirmedAt: hasLocationChanged ? now : job?.locationConfirmedAt,
      metadata: {
        ...(formData.metadata || {}),
        isManuallyCorrected: changedFields.length > 0,
        manuallyCorrectedAt: changedFields.length > 0 ? now : formData.metadata?.manuallyCorrectedAt,
        isLocationConfirmed: hasLocationChanged ? true : (formData.metadata?.isLocationConfirmed || false),
        locationConfirmedAt: hasLocationChanged ? now : formData.metadata?.locationConfirmedAt,
        manuallyCorrectedFields: Array.from(new Set([...(job?.metadata?.manuallyCorrectedFields || []), ...changedFields])),
        confirmedBy: 'Admin User'
      }
    };
    try {
      setIsSubmitting(true);
      // Pending -> Live must use the existing moderation approval workflow.
      // A plain update intentionally keeps Pending records out of the Live collection.
      if (job?.status === 'Pending' && formData.status === 'Approved') {
        if (!onSaveAndApproveJob) {
          throw new Error('Approval workflow is unavailable for this job. It remains Pending.');
        }
        const approvalResult = await onSaveAndApproveJob(updatedJob);
        if (approvalResult && typeof approvalResult === 'object' && 'success' in approvalResult && !(approvalResult as any).success) {
          throw new Error((approvalResult as any).message || 'Job approval was not confirmed. The job remains Pending.');
        }
      } else {
        await onSaveJob(updatedJob);
        onClose();
      }
    } catch (err: any) {
      console.error('Error saving job:', err);
      alert(`Error saving job: ${err?.message || 'Operation failed'}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveAndApprove = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const missing = calculateJobMissingFields(formData);
    if (missing.length > 0) {
      alert(`Cannot approve job yet! Missing required factual fields: ${missing.join(', ')}. Please fill in these details before publishing.`);
      return;
    }
    const now = new Date().toISOString();
    const resolvedCountry = formData.country || (formData.region === 'Pakistan' ? 'Pakistan' : (formData.region || 'Pakistan'));
    const updatedJobToApprove: Job = {
      ...formData,
      country: resolvedCountry,
      status: 'Pending' as JobStatus,
      isManuallyCorrected: true,
      manuallyCorrectedAt: now,
      isLocationConfirmed: true,
      locationConfirmedAt: now,
      metadata: {
        ...(formData.metadata || {}),
        isManuallyCorrected: true,
        manuallyCorrectedAt: now,
        isLocationConfirmed: true,
        locationConfirmedAt: now,
        confirmedBy: 'Admin User'
      }
    };

    if (onSaveAndApproveJob) {
      try {
        setIsSubmitting(true);
        const result = await onSaveAndApproveJob(updatedJobToApprove);
        if (result && typeof result === 'object' && 'success' in result && !(result as any).success) {
          // Validation or server approval failed - do NOT close modal
          return;
        }
        onClose();
      } catch (err: any) {
        console.error('Error during save & approve:', err);
        alert(`Error during save & approve: ${err?.message || 'Operation failed'}`);
      } finally {
        setIsSubmitting(false);
      }
    } else {
      alert('Save & Approve to Live is not supported in this view.');
    }
  };

  const currentMissingFields = job ? calculateJobMissingFields(formData) : [];

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const saveFn = onBulkSaveJobs || onSaveJobs;
    if (!saveFn) {
      onClose();
      return;
    }

    setIsSubmitting(true);
    const now = new Date().toISOString();
    const updated = selectedJobs.map(j => {
      const updatedJob = { ...j };
      if (bulkFields.applyCategory) updatedJob.jobCategory = bulkFields.jobCategory;
      if (bulkFields.applyGovtScale) {
        updatedJob.govtScale = bulkFields.govtScale;
        updatedJob.isGovtJob = true;
      }
      if (allowBulkStatusChange && bulkFields.applyStatus) updatedJob.status = bulkFields.status;
      if (bulkFields.applyRegion || bulkFields.applyProvince || bulkFields.applyCity) {
        if (bulkFields.applyRegion) updatedJob.region = bulkFields.region;
        if (bulkFields.applyProvince) updatedJob.province = bulkFields.province;
        if (bulkFields.applyCity) updatedJob.city = bulkFields.city;
        updatedJob.isManuallyCorrected = true;
        updatedJob.manuallyCorrectedAt = now;
        updatedJob.isLocationConfirmed = true;
        updatedJob.locationConfirmedAt = now;
        updatedJob.metadata = {
          ...(updatedJob.metadata || {}),
          isManuallyCorrected: true,
          manuallyCorrectedAt: now,
          isLocationConfirmed: true,
          locationConfirmedAt: now
        };
      }
      if (bulkFields.applyJobType) updatedJob.jobType = bulkFields.jobType;
      if (bulkFields.applyDeadline) updatedJob.deadlineDate = bulkFields.deadlineDate;
      if (bulkFields.applyCountry) updatedJob.country = bulkFields.country;
      if (bulkFields.applyDistrict) updatedJob.district = bulkFields.district;
      if (bulkFields.applyLocationConfirmed) {
        updatedJob.isLocationConfirmed = bulkFields.locationConfirmed;
        updatedJob.metadata = { ...(updatedJob.metadata || {}), isLocationConfirmed: bulkFields.locationConfirmed };
      }
      if (bulkFields.applyExpiry) updatedJob.expiryDate = bulkFields.expiryDate;
      if (bulkFields.applyApplyUrl) (updatedJob as any).applicationUrl = bulkFields.applicationUrl;
      if (bulkFields.applySourceUrl) (updatedJob as any).sourceUrl = bulkFields.sourceUrl;
      if (bulkFields.applySourcePortal) (updatedJob as any).sourcePortal = bulkFields.sourcePortal;
      if (bulkFields.applyCompany) updatedJob.company = bulkFields.company;
      if (bulkFields.applyDescription) updatedJob.description = bulkFields.description;
      if (bulkFields.applyRequirements) updatedJob.requirements = bulkFields.requirementsText.split(/\r?\n|,/).map(value => value.trim()).filter(Boolean);
      if (bulkFields.applyFeatured) updatedJob.featured = bulkFields.featured;
      if (bulkFields.applyUrgent) updatedJob.urgent = bulkFields.urgent;
      if (bulkFields.applyTags && bulkFields.tagsToAdd.trim()) {
        const extraTags = bulkFields.tagsToAdd.split(',').map(t => t.trim()).filter(Boolean);
        updatedJob.tags = Array.from(new Set([...(updatedJob.tags || []), ...extraTags]));
        // A deliberate bulk tag edit must switch off auto-generation so the new tags are retained.
        updatedJob.tagMode = 'manual';
      }
      return updatedJob;
    });

    try {
      await saveFn(updated);
      onClose();
    } catch (err: any) {
      alert(`Bulk update failed: ${err?.message || 'Please retry.'}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/85 backdrop-blur-md overflow-y-auto">
      <div className="relative w-full max-w-3xl bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden my-3 sm:my-6 text-white animate-in fade-in zoom-in duration-200">
        {/* Header */}
        <div className="p-3.5 sm:p-6 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30 shrink-0">
              <Edit3 className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-lg font-black text-white truncate">
                {isBulkMode ? `Bulk Edit ${selectedJobs.length} Selected Jobs` : `Quick Edit Job: ${formData.title || 'Untitled'}`}
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-400 truncate">
                {isBulkMode
                  ? 'Apply standardized updates to all selected job postings at once.'
                  : 'Modify title, department, scale, salary, deadlines, and live visibility status.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 sm:p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        {/* BULK EDIT FORM */}
        {isBulkMode ? (
          <form onSubmit={handleBulkSubmit} className="p-3.5 sm:p-6 space-y-3.5 sm:space-y-5 max-h-[78vh] overflow-y-auto text-xs">
            <div className="p-3 sm:p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl sm:rounded-2xl flex items-center space-x-2.5 sm:space-x-3 text-amber-300">
              <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 flex-shrink-0" />
              <div>
                <strong className="block text-xs sm:text-sm font-black">Bulk Attribute Batch Editor</strong>
                <span className="text-[11px] sm:text-xs">Check boxes below to apply attributes across all {selectedJobs.length} selected postings.</span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-4">
              {/* Category */}
              <div className={`p-4 rounded-xl border transition-all ${bulkFields.applyCategory ? 'bg-slate-950 border-amber-500/60' : 'bg-slate-950/50 border-slate-800'}`}>
                <label className="flex items-center space-x-2 cursor-pointer mb-2">
                  <input
                    type="checkbox"
                    checked={bulkFields.applyCategory}
                    onChange={(e) => setBulkFields(p => ({ ...p, applyCategory: e.target.checked }))}
                    className="w-4 h-4 rounded text-amber-500"
                  />
                  <span className="font-bold text-slate-200">Update Job Category</span>
                </label>
                <select
                  disabled={!bulkFields.applyCategory}
                  value={bulkFields.jobCategory}
                  onChange={(e) => setBulkFields(p => ({ ...p, jobCategory: e.target.value }))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold disabled:opacity-40"
                >
                  <option value="Government Sector">Government Sector</option>
                  <option value="Private Corporate">Private Corporate</option>
                  <option value="Newspaper Classified">Newspaper Classified</option>
                  <option value="Tech / IT & Software">Tech / IT & Software</option>
                  <option value="Banking & Finance">Banking & Finance</option>
                  <option value="Healthcare & Medical">Healthcare & Medical</option>
                  <option value="Education & Academic">Education & Academic</option>
                  <option value="Engineering & Construction">Engineering & Construction</option>
                  <option value="International Remote">International Remote</option>
                </select>
              </div>

              {/* Changing moderation status from scraper review could bypass approval workflow. */}
              {allowBulkStatusChange && (
                <div className={`p-4 rounded-xl border transition-all ${bulkFields.applyStatus ? 'bg-slate-950 border-amber-500/60' : 'bg-slate-950/50 border-slate-800'}`}>
                  <label className="flex items-center space-x-2 cursor-pointer mb-2">
                    <input
                      type="checkbox"
                      checked={bulkFields.applyStatus}
                      onChange={(e) => setBulkFields(p => ({ ...p, applyStatus: e.target.checked }))}
                      className="w-4 h-4 rounded text-amber-500"
                    />
                    <span className="font-bold text-slate-200">Update Visibility Status</span>
                  </label>
                  <select
                    disabled={!bulkFields.applyStatus}
                    value={bulkFields.status}
                    onChange={(e) => setBulkFields(p => ({ ...p, status: e.target.value as JobStatus }))}
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold disabled:opacity-40"
                  >
                    <option value="Approved">Approved (Live on Site)</option>
                    <option value="Pending">Pending (Moderation Queue)</option>
                    <option value="Suspended">Suspended</option>
                    <option value="Expired">Expired</option>
                    <option value="Rejected">Rejected</option>
                  </select>
                </div>
              )}

              {/* Scale */}
              <div className={`p-4 rounded-xl border transition-all ${bulkFields.applyGovtScale ? 'bg-slate-950 border-amber-500/60' : 'bg-slate-950/50 border-slate-800'}`}>
                <label className="flex items-center space-x-2 cursor-pointer mb-2">
                  <input
                    type="checkbox"
                    checked={bulkFields.applyGovtScale}
                    onChange={(e) => setBulkFields(p => ({ ...p, applyGovtScale: e.target.checked }))}
                    className="w-4 h-4 rounded text-amber-500"
                  />
                  <span className="font-bold text-slate-200">Set Govt BPS Scale / Grade</span>
                </label>
                <select
                  disabled={!bulkFields.applyGovtScale}
                  value={bulkFields.govtScale}
                  onChange={(e) => setBulkFields(p => ({ ...p, govtScale: e.target.value }))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold disabled:opacity-40"
                >
                  {['BPS-01', 'BPS-05', 'BPS-07', 'BPS-09', 'BPS-11', 'BPS-14', 'BPS-16', 'BPS-17', 'BPS-18', 'BPS-19', 'BPS-20', 'BPS-21', 'BPS-22'].map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              {/* Deadline */}
              <div className={`p-4 rounded-xl border transition-all ${bulkFields.applyDeadline ? 'bg-slate-950 border-amber-500/60' : 'bg-slate-950/50 border-slate-800'}`}>
                <label className="flex items-center space-x-2 cursor-pointer mb-2">
                  <input
                    type="checkbox"
                    checked={bulkFields.applyDeadline}
                    onChange={(e) => setBulkFields(p => ({ ...p, applyDeadline: e.target.checked }))}
                    className="w-4 h-4 rounded text-amber-500"
                  />
                  <span className="font-bold text-slate-200">Set Common Application Deadline</span>
                </label>
                <input
                  type="date"
                  disabled={!bulkFields.applyDeadline}
                  value={bulkFields.deadlineDate}
                  onChange={(e) => setBulkFields(p => ({ ...p, deadlineDate: e.target.value }))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white disabled:opacity-40"
                />
              </div>

              {/* Region */}
              <div className={`p-4 rounded-xl border transition-all ${bulkFields.applyRegion ? 'bg-slate-950 border-amber-500/60' : 'bg-slate-950/50 border-slate-800'}`}>
                <label className="flex items-center space-x-2 cursor-pointer mb-2">
                  <input
                    type="checkbox"
                    checked={bulkFields.applyRegion}
                    onChange={(e) => setBulkFields(p => ({ ...p, applyRegion: e.target.checked }))}
                    className="w-4 h-4 rounded text-amber-500"
                  />
                  <span className="font-bold text-slate-200">Set Location Region</span>
                </label>
                <select
                  disabled={!bulkFields.applyRegion}
                  value={bulkFields.region}
                  onChange={(e) => setBulkFields(p => ({ ...p, region: e.target.value as Region }))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold disabled:opacity-40"
                >
                  <option value="Pakistan">Pakistan</option>
                  <option value="Gulf / Middle East">Gulf / Middle East</option>
                  <option value="International Remote">International Remote</option>
                  <option value="Europe / UK">Europe / UK</option>
                  <option value="North America">North America</option>
                </select>
              </div>

              {/* Province / Region */}
              <div className={`p-4 rounded-xl border transition-all ${bulkFields.applyProvince ? 'bg-slate-950 border-amber-500/60' : 'bg-slate-950/50 border-slate-800'}`}>
                <label className="flex items-center space-x-2 cursor-pointer mb-2">
                  <input
                    type="checkbox"
                    checked={bulkFields.applyProvince}
                    onChange={(e) => setBulkFields(p => ({ ...p, applyProvince: e.target.checked }))}
                    className="w-4 h-4 rounded text-amber-500"
                  />
                  <span className="font-bold text-slate-200">Set Province / State</span>
                </label>
                <select
                  disabled={!bulkFields.applyProvince}
                  value={bulkFields.province}
                  onChange={(e) => setBulkFields(p => ({ ...p, province: e.target.value }))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold disabled:opacity-40"
                >
                  {PAKISTAN_LOCATIONS.map(p => (
                    <option key={p.province} value={p.province}>{p.province}</option>
                  ))}
                  <option value="Islamabad Capital Territory">Islamabad Capital Territory</option>
                  <option value="Gulf / Middle East">Gulf / Middle East</option>
                  <option value="Remote / Global">Remote / Global</option>
                </select>
              </div>

              {/* City */}
              <div className={`p-4 rounded-xl border transition-all ${bulkFields.applyCity ? 'bg-slate-950 border-amber-500/60' : 'bg-slate-950/50 border-slate-800'}`}>
                <label className="flex items-center space-x-2 cursor-pointer mb-2">
                  <input
                    type="checkbox"
                    checked={bulkFields.applyCity}
                    onChange={(e) => setBulkFields(p => ({ ...p, applyCity: e.target.checked }))}
                    className="w-4 h-4 rounded text-amber-500"
                  />
                  <span className="font-bold text-slate-200">Set City / Location</span>
                </label>
                <input
                  type="text"
                  list="bulk-location-cities-list"
                  disabled={!bulkFields.applyCity}
                  value={bulkFields.city}
                  onChange={(e) => {
                    const nextCity = e.target.value;
                    const detectedProvince = getProvinceForCity(nextCity.trim(), locationCatalog);
                    setBulkFields(p => ({
                      ...p,
                      city: nextCity,
                      ...(detectedProvince ? { province: detectedProvince, applyProvince: true } : {})
                    }));
                  }}
                  placeholder="e.g. Lahore, Karachi, Islamabad, Dubai..."
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold disabled:opacity-40"
                />
                <datalist id="bulk-location-cities-list">
                  {Array.from(new Set(locationCatalog.flatMap((loc) => loc.cities.map((c) => typeof c === 'string' ? c : c.name)))).map((cityName) => (
                    <option key={cityName} value={cityName} />
                  ))}
                </datalist>
              </div>

              {/* Featured & Urgent Badges */}
              <div className="p-4 rounded-xl border bg-slate-950/50 border-slate-800 space-y-2">
                <label className="flex items-center space-x-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkFields.applyFeatured}
                    onChange={(e) => setBulkFields(p => ({ ...p, applyFeatured: e.target.checked }))}
                    className="w-4 h-4 rounded text-amber-500"
                  />
                  <span className="font-bold text-amber-400">✨ Mark all as Featured</span>
                </label>

                <label className="flex items-center space-x-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkFields.applyUrgent}
                    onChange={(e) => setBulkFields(p => ({ ...p, applyUrgent: e.target.checked }))}
                    className="w-4 h-4 rounded text-rose-500"
                  />
                  <span className="font-bold text-rose-400">🔥 Mark all as Urgent Hiring</span>
                </label>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-black uppercase tracking-wider text-slate-400">Additional Shared Fields — Only checked fields will change</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl border border-slate-800 bg-slate-950/50">
                  <label className="flex items-center gap-2 text-slate-200 font-bold mb-2"><input type="checkbox" checked={bulkFields.applyCountry} onChange={e => setBulkFields(p => ({ ...p, applyCountry: e.target.checked }))} /> Country</label>
                  <input list="admin-job-country-options" disabled={!bulkFields.applyCountry} value={bulkFields.country} onChange={e => setBulkFields(p => ({ ...p, country: e.target.value }))} placeholder="Choose or type a country" className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white disabled:opacity-40" />
                </div>
                <div className="p-3 rounded-xl border border-slate-800 bg-slate-950/50">
                  <label className="flex items-center gap-2 text-slate-200 font-bold mb-2"><input type="checkbox" checked={bulkFields.applyDistrict} onChange={e => setBulkFields(p => ({ ...p, applyDistrict: e.target.checked }))} /> District</label>
                  <input disabled={!bulkFields.applyDistrict} value={bulkFields.district} onChange={e => setBulkFields(p => ({ ...p, district: e.target.value }))} placeholder="District name" className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white disabled:opacity-40" />
                </div>
                <div className="p-3 rounded-xl border border-slate-800 bg-slate-950/50">
                  <label className="flex items-center gap-2 text-slate-200 font-bold mb-2"><input type="checkbox" checked={bulkFields.applyLocationConfirmed} onChange={e => setBulkFields(p => ({ ...p, applyLocationConfirmed: e.target.checked }))} /> Location Confirmation</label>
                  <select disabled={!bulkFields.applyLocationConfirmed} value={String(bulkFields.locationConfirmed)} onChange={e => setBulkFields(p => ({ ...p, locationConfirmed: e.target.value === 'true' }))} className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white disabled:opacity-40"><option value="true">Confirmed</option><option value="false">Unconfirmed</option></select>
                </div>
                <div className="p-3 rounded-xl border border-slate-800 bg-slate-950/50">
                  <label className="flex items-center gap-2 text-slate-200 font-bold mb-2"><input type="checkbox" checked={bulkFields.applyExpiry} onChange={e => setBulkFields(p => ({ ...p, applyExpiry: e.target.checked }))} /> Expiry Date (separate from deadline)</label>
                  <input type="date" disabled={!bulkFields.applyExpiry} value={bulkFields.expiryDate} onChange={e => setBulkFields(p => ({ ...p, expiryDate: e.target.value }))} className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white disabled:opacity-40" />
                </div>
                <div className="p-3 rounded-xl border border-slate-800 bg-slate-950/50">
                  <label className="flex items-center gap-2 text-slate-200 font-bold mb-2"><input type="checkbox" checked={bulkFields.applyApplyUrl} onChange={e => setBulkFields(p => ({ ...p, applyApplyUrl: e.target.checked }))} /> Application / Apply URL</label>
                  <input type="url" disabled={!bulkFields.applyApplyUrl} value={bulkFields.applicationUrl} onChange={e => setBulkFields(p => ({ ...p, applicationUrl: e.target.value }))} placeholder="https://..." className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white disabled:opacity-40" />
                </div>
                <div className="p-3 rounded-xl border border-slate-800 bg-slate-950/50">
                  <label className="flex items-center gap-2 text-slate-200 font-bold mb-2"><input type="checkbox" checked={bulkFields.applySourceUrl} onChange={e => setBulkFields(p => ({ ...p, applySourceUrl: e.target.checked }))} /> Scraper Source URL</label>
                  <input type="url" disabled={!bulkFields.applySourceUrl} value={bulkFields.sourceUrl} onChange={e => setBulkFields(p => ({ ...p, sourceUrl: e.target.value }))} placeholder="https://original-source..." className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white disabled:opacity-40" />
                </div>
                <div className="p-3 rounded-xl border border-slate-800 bg-slate-950/50">
                  <label className="flex items-center gap-2 text-slate-200 font-bold mb-2"><input type="checkbox" checked={bulkFields.applySourcePortal} onChange={e => setBulkFields(p => ({ ...p, applySourcePortal: e.target.checked }))} /> Source Portal</label>
                  <input disabled={!bulkFields.applySourcePortal} value={bulkFields.sourcePortal} onChange={e => setBulkFields(p => ({ ...p, sourcePortal: e.target.value }))} placeholder="e.g. FPSC / PPSC" className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white disabled:opacity-40" />
                </div>
                <div className="p-3 rounded-xl border border-slate-800 bg-slate-950/50">
                  <label className="flex items-center gap-2 text-slate-200 font-bold mb-2"><input type="checkbox" checked={bulkFields.applyCompany} onChange={e => setBulkFields(p => ({ ...p, applyCompany: e.target.checked }))} /> Company / Organization</label>
                  <input disabled={!bulkFields.applyCompany} value={bulkFields.company} onChange={e => setBulkFields(p => ({ ...p, company: e.target.value }))} placeholder="Shared organization name" className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white disabled:opacity-40" />
                </div>
                <div className="p-3 rounded-xl border border-slate-800 bg-slate-950/50 md:col-span-2">
                  <label className="flex items-center gap-2 text-slate-200 font-bold mb-2"><input type="checkbox" checked={bulkFields.applyDescription} onChange={e => setBulkFields(p => ({ ...p, applyDescription: e.target.checked }))} /> Description — replaces each selected job's description</label>
                  <textarea disabled={!bulkFields.applyDescription} rows={3} value={bulkFields.description} onChange={e => setBulkFields(p => ({ ...p, description: e.target.value }))} className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white disabled:opacity-40" />
                </div>
                <div className="p-3 rounded-xl border border-slate-800 bg-slate-950/50 md:col-span-2">
                  <label className="flex items-center gap-2 text-slate-200 font-bold mb-2"><input type="checkbox" checked={bulkFields.applyRequirements} onChange={e => setBulkFields(p => ({ ...p, applyRequirements: e.target.checked }))} /> Requirements — one item per line or comma-separated</label>
                  <textarea disabled={!bulkFields.applyRequirements} rows={3} value={bulkFields.requirementsText} onChange={e => setBulkFields(p => ({ ...p, requirementsText: e.target.value }))} className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white disabled:opacity-40" />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end space-x-3 pt-4 border-t border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-6 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl shadow-lg shadow-amber-500/20 cursor-pointer flex items-center space-x-2 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{isSubmitting ? "Saving..." : `Save Changes to ${selectedJobs.length} Jobs`}</span>
              </button>
            </div>
          </form>
        ) : (
          /* SINGLE JOB EDIT FORM */
          <form onSubmit={handleSingleSubmit} className="p-3.5 sm:p-6 space-y-3 sm:space-y-4 max-h-[78vh] overflow-y-auto text-xs">
            {job && isScrapedJob(job) && currentMissingFields.length > 0 && (
              <div className="p-3 bg-amber-500/10 border border-amber-500/40 rounded-xl sm:rounded-2xl flex items-start space-x-2.5 text-amber-300">
                <AlertCircle className="w-4 h-4 flex-shrink-0 text-amber-400 mt-0.5" />
                <div className="text-xs">
                  <div className="font-black text-amber-300">
                    Missing Required Factual Fields: <span className="text-rose-400 font-bold">{currentMissingFields.join(', ')}</span>
                  </div>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    To maintain data accuracy, scraped listings must have factual Title, Company, Location, and Job Type before being published live.
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2 space-y-1">
                <label className="font-bold text-slate-300">Job Title *</label>
                <input
                  type="text"
                  required
                  value={formData.title}
                  onChange={(e) => setFormData(p => ({ ...p, title: e.target.value }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 sm:px-3.5 py-2 sm:py-2.5 text-white font-bold focus:border-amber-400 outline-none text-xs sm:text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Company / Organization *</label>
                <input
                  type="text"
                  required
                  value={formData.company}
                  onChange={(e) => setFormData(p => ({ ...p, company: e.target.value }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold focus:border-amber-400 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Job Category *</label>
                <select
                  value={formData.jobCategory || 'Private Corporate'}
                  onChange={(e) => setFormData(p => ({ ...p, jobCategory: e.target.value, isGovtJob: e.target.value === 'Government Sector' }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold focus:border-amber-400 outline-none"
                >
                  <option value="Government Sector">Government Sector</option>
                  <option value="Private Corporate">Private Corporate</option>
                  <option value="Newspaper Classified">Newspaper Classified</option>
                  <option value="Tech / IT & Software">Tech / IT & Software</option>
                  <option value="Banking & Finance">Banking & Finance</option>
                  <option value="Healthcare & Medical">Healthcare & Medical</option>
                  <option value="Education & Academic">Education & Academic</option>
                  <option value="Engineering & Construction">Engineering & Construction</option>
                  <option value="International Remote">International Remote</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Govt BPS Scale (If Govt Job)</label>
                <select
                  value={formData.govtScale || 'BPS-17'}
                  onChange={(e) => setFormData(p => ({ ...p, govtScale: e.target.value, isGovtJob: true }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold focus:border-amber-400 outline-none"
                >
                  {['N/A (Private)', 'BPS-01', 'BPS-05', 'BPS-07', 'BPS-09', 'BPS-11', 'BPS-14', 'BPS-16', 'BPS-17', 'BPS-18', 'BPS-19', 'BPS-20', 'BPS-21', 'BPS-22'].map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Salary / Pay Scale (Optional if not disclosed)</label>
                <div className="flex items-center space-x-2">
                  <input
                    type="text"
                    value={formData.salary || ''}
                    placeholder="e.g. PKR 75,000 - 100,000 / month (Leave empty if not disclosed)"
                    onChange={(e) => setFormData(p => ({ ...p, salary: e.target.value }))}
                    className="flex-1 bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-xl px-3 py-2 text-white font-medium outline-none"
                  />
                  <select
                    value={formData.currency || 'PKR'}
                    onChange={(e) => setFormData(p => ({ ...p, currency: e.target.value as Currency }))}
                    className="w-24 bg-slate-950 border border-slate-800 rounded-xl px-2 py-2 text-white font-bold focus:border-amber-400 outline-none text-xs"
                  >
                    <option value="PKR">PKR</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                    <option value="AED">AED</option>
                    <option value="SAR">SAR</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Experience Level (Optional)</label>
                <select
                  value={formData.experienceLevel || ''}
                  onChange={(e) => setFormData(p => ({ ...p, experienceLevel: e.target.value as any }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold focus:border-amber-400 outline-none"
                >
                  <option value="">-- Not Specified / Any Experience --</option>
                  <option value="Entry">Entry Level (0-2 years)</option>
                  <option value="Mid">Mid Level (2-5 years)</option>
                  <option value="Senior">Senior Level (5-8 years)</option>
                  <option value="Lead">Lead / Staff (8+ years)</option>
                  <option value="Executive">Executive / Director</option>
                </select>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-300 text-xs">City / Location</label>
                  {formData.city && formData.city.trim() && !isKnownCity(formData.city.trim(), locationCatalog) && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewCityProvince(formData.province || 'Punjab');
                        setIsAddingCity(true);
                      }}
                      className="text-[10px] text-amber-400 hover:text-amber-300 font-bold underline cursor-pointer"
                    >
                      + Add to Catalog
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={formData.city || ''}
                  onChange={(e) => handleCityChange(e.target.value)}
                  placeholder="e.g. Islamabad, Lahore, Karachi"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-amber-400 outline-none text-xs"
                />
                {addCitySuccess && (
                  <p className="text-[10px] text-emerald-400 font-semibold">{addCitySuccess}</p>
                )}
              </div>

              {/* Quick Add City Drawer if Unknown */}
              {isAddingCity && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-2 col-span-1 sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-300">
                      Add "{formData.city}" to Master Location Catalog
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsAddingCity(false)}
                      className="text-slate-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center space-x-2">
                    <select
                      value={newCityProvince}
                      onChange={(e) => setNewCityProvince(e.target.value)}
                      className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none flex-1"
                    >
                      {locationCatalog.map(p => (
                        <option key={p.province} value={p.province}>{p.province}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleSaveNewCityToCatalog}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer transition-colors"
                    >
                      Save City
                    </button>
                  </div>
                  {addCityError && (
                    <p className="text-[10px] text-rose-400">{addCityError}</p>
                  )}
                </div>
              )}

              <div className="space-y-1">
                <label className="font-bold text-slate-300 text-xs">Country</label>
                <input
                  type="text"
                  list="admin-job-country-options"
                  value={formData.country || ''}
                  onChange={(e) => setFormData(p => ({ ...p, country: e.target.value }))}
                  placeholder="Choose or type a country, e.g. Pakistan, Philippines, Germany"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-amber-400 outline-none text-xs"
                />
                <p className="text-[10px] text-slate-500">Country suggestions include all ISO countries and territories. Admin can still type a custom value.</p>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300 text-xs">Province / State / Region</label>
                <input
                  type="text"
                  list="admin-job-province-options"
                  value={formData.province || ''}
                  onChange={(e) => setFormData(p => ({ ...p, province: e.target.value }))}
                  placeholder="Choose or type any province, state or region"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold focus:border-amber-400 outline-none text-xs"
                />
                <p className="text-[10px] text-slate-500">Existing Pakistan provinces are suggested, but admin can enter any international state, province or region.</p>
              </div>

              <datalist id="admin-job-province-options">
                {locationCatalog.map(p => (
                  <option key={p.province} value={p.province} />
                ))}
                <option value="Gulf / Middle East" />
              </datalist>

              <datalist id="admin-job-country-options">
                {SUPPORTED_COUNTRIES.filter(country => country.code !== 'GL').map(country => (
                  <option key={country.code} value={country.name} />
                ))}
                <option value="Global" />
              </datalist>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Job Type</label>
                <select
                  value={formData.jobType}
                  onChange={(e) => setFormData(p => ({ ...p, jobType: e.target.value as JobType }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold focus:border-amber-400 outline-none"
                >
                  <option value="On-site">On-site</option>
                  <option value="Hybrid">Hybrid</option>
                  <option value="Remote">Remote</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Application Start Date (Source-Stated)</label>
                <input
                  type="text"
                  value={formData.applicationStartDate || ''}
                  onChange={(e) => setFormData(p => ({ ...p, applicationStartDate: e.target.value }))}
                  placeholder="Enter the date exactly as confirmed by the source"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-amber-400 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Job Expiry Date (Source-Stated)</label>
                <input
                  type="text"
                  value={formData.expiryDate || ''}
                  onChange={(e) => setFormData(p => ({ ...p, expiryDate: e.target.value }))}
                  placeholder="Enter the date exactly as confirmed by the source"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-amber-400 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Application Deadline (Optional)</label>
                <p className="text-[10px] text-slate-500">Agar original job ad mein deadline nahi di gayi, is field ko blank chhor dein. Listing expiry alag control hota hai.</p>
                <input
                  type="date"
                  value={formData.deadlineDate || ''}
                  onChange={(e) => setFormData(p => ({ ...p, deadlineDate: e.target.value }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-amber-400 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Live Status *</label>
                <select
                  value={formData.status || 'Approved'}
                  onChange={(e) => setFormData(p => ({ ...p, status: e.target.value as JobStatus }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold focus:border-amber-400 outline-none"
                >
                  <option value="Approved">Approved (Live on Site)</option>
                  <option value="Pending">Pending (Moderation Queue)</option>
                  <option value="Suspended">Suspended</option>
                  <option value="Expired">Expired</option>
                  <option value="Rejected">Rejected</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Official Case Number / Ref</label>
                <input
                  type="text"
                  value={formData.pdfCaseNumber || ''}
                  onChange={(e) => setFormData(p => ({ ...p, pdfCaseNumber: e.target.value }))}
                  placeholder="e.g. Case No. F.4-142/2026-R"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:border-amber-400 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Application URL (Apply Link)</label>
                <input
                  type="url"
                  value={formData.applicationUrl || ''}
                  onChange={(e) => setFormData(p => ({ ...p, applicationUrl: e.target.value }))}
                  placeholder="https://company.com/apply"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:border-amber-400 outline-none text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">External Apply URL (Direct Portal)</label>
                <input
                  type="url"
                  value={formData.externalApplyUrl || ''}
                  onChange={(e) => setFormData(p => ({ ...p, externalApplyUrl: e.target.value }))}
                  placeholder="https://careers.company.com/apply"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:border-amber-400 outline-none text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Application Method</label>
                <select
                  value={formData.applicationType || 'internal'}
                  onChange={(e) => setFormData(p => ({ ...p, applicationType: e.target.value as Job['applicationType'] }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-amber-400 outline-none text-xs"
                >
                  <option value="internal">Internal Application Form</option>
                  <option value="external">External Portal</option>
                  <option value="both">Internal Form + External Portal</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Source Web Page URL</label>
                <input
                  type="url"
                  value={formData.sourceUrl || ''}
                  onChange={(e) => setFormData(p => ({ ...p, sourceUrl: e.target.value }))}
                  placeholder="https://fpsc.gov.pk/node/401"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:border-amber-400 outline-none text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Original Apply URL (Admin-Only)</label>
                <input
                  type="url"
                  value={formData.originalApplyUrl || ''}
                  onChange={(e) => setFormData(p => ({ ...p, originalApplyUrl: e.target.value }))}
                  placeholder="https://fpsc.gov.pk/apply"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:border-amber-400 outline-none text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Total Vacancies</label>
                <input
                  type="number"
                  value={formData.totalVacancies !== undefined ? formData.totalVacancies : ''}
                  onChange={(e) => setFormData(p => ({ ...p, totalVacancies: e.target.value ? parseInt(e.target.value, 10) : undefined }))}
                  placeholder="e.g. 5"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:border-amber-400 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Employment Type</label>
                <input
                  type="text"
                  value={formData.employmentType || ''}
                  onChange={(e) => setFormData(p => ({ ...p, employmentType: e.target.value }))}
                  placeholder="e.g. Permanent, Contract"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-amber-400 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Age Limit & Relaxation</label>
                <input
                  type="text"
                  value={formData.ageLimit || ''}
                  onChange={(e) => setFormData(p => ({ ...p, ageLimit: e.target.value }))}
                  placeholder="e.g. 21-30 years plus 5 years relaxation"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-amber-400 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Minimum Age (Years)</label>
                <input
                  type="number"
                  value={formData.minimumAge !== undefined ? formData.minimumAge : ''}
                  onChange={(e) => setFormData(p => ({ ...p, minimumAge: e.target.value ? parseInt(e.target.value, 10) : undefined }))}
                  placeholder="e.g. 18"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:border-amber-400 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Maximum Age (Years)</label>
                <input
                  type="number"
                  value={formData.maximumAge !== undefined ? formData.maximumAge : ''}
                  onChange={(e) => setFormData(p => ({ ...p, maximumAge: e.target.value ? parseInt(e.target.value, 10) : undefined }))}
                  placeholder="e.g. 30"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:border-amber-400 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Domicile / Quota</label>
                <input
                  type="text"
                  value={formData.domicile || ''}
                  onChange={(e) => setFormData(p => ({ ...p, domicile: e.target.value }))}
                  placeholder="e.g. Punjab, Sindh (R), KPK"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-amber-400 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Contact Email</label>
                <input
                  type="email"
                  value={formData.contactEmail || ''}
                  onChange={(e) => setFormData(p => ({ ...p, contactEmail: e.target.value }))}
                  placeholder="e.g. info@fpsc.gov.pk"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:border-amber-400 outline-none text-xs"
                />
              </div>

              <div className="md:col-span-2 space-y-1">
                <label className="font-bold text-slate-300">Qualification Summary</label>
                <textarea
                  rows={2}
                  value={formData.qualificationSummary || ''}
                  onChange={(e) => setFormData(p => ({ ...p, qualificationSummary: e.target.value }))}
                  placeholder="Summary of required educational qualifications or degree requirements"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-white focus:border-amber-400 outline-none"
                />
              </div>

              <div className="md:col-span-2 space-y-1">
                <label className="font-bold text-slate-300">Job Description & Details</label>
                <textarea
                  rows={4}
                  value={formData.description}
                  onChange={(e) => setFormData(p => ({ ...p, description: e.target.value }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-white focus:border-amber-400 outline-none leading-relaxed"
                />
              </div>

              <div className="md:col-span-2 space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-300">Complete Extracted Gazette / Document Text (Preserves Tables & Columns)</label>
                  <span className="text-[10px] text-slate-500 font-mono">{(formData.extractedText || '').length} chars</span>
                </div>
                <textarea
                  rows={6}
                  value={formData.extractedText || ''}
                  onChange={(e) => setFormData(p => ({ ...p, extractedText: e.target.value }))}
                  placeholder="Full advertisement text, tabular rows, age limit, quota distributions, syllabus, etc."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-slate-200 font-mono text-xs focus:border-amber-400 outline-none leading-relaxed"
                />
              </div>

              <div className="md:col-span-2 space-y-2 rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <label className="font-bold text-slate-200">Job Tags</label>
                    <p className="text-[11px] text-slate-500">Auto mode sirf job ki asli details se tags banata hai. Manual mode mein aap khud tags add/remove kar sakte hain.</p>
                  </div>
                  <select
                    value={formData.tagMode || 'manual'}
                    onChange={(e) => setFormData(p => ({ ...p, tagMode: e.target.value as 'auto' | 'manual' }))}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white text-xs font-bold"
                  >
                    <option value="auto">Automatic Tags</option>
                    <option value="manual">Manual Tags</option>
                  </select>
                </div>
                {formData.tagMode !== 'auto' && (
                  <div className="flex items-center space-x-2">
                    <input
                      type="text"
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddTag(); } }}
                      placeholder="Tag likhein aur Add dabayein..."
                      className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white"
                    />
                    <button type="button" onClick={handleAddTag} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-amber-300 rounded-xl font-bold">Add Tag</button>
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(formData.tags || []).map(tag => (
                    <span key={tag} className="px-2.5 py-1 bg-slate-800 text-slate-200 rounded-lg text-xs font-semibold flex items-center space-x-1">
                      <span>{tag}</span>
                      {formData.tagMode !== 'auto' && <button type="button" onClick={() => handleRemoveTag(tag)} className="text-slate-400 hover:text-rose-400 ml-1">×</button>}
                    </span>
                  ))}
                  {formData.tagMode === 'auto' && <span className="text-[10px] text-emerald-300">Auto tags save ke waqt latest job details se update honge.</span>}
                </div>
              </div>

              <div className="md:col-span-2 space-y-3 rounded-2xl border border-indigo-500/20 bg-indigo-950/20 p-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <label className="font-bold text-slate-200">Job SEO Settings</label>
                    <p className="text-[11px] text-slate-400">Har job ka Google title, description aur keywords yahan control karein.</p>
                  </div>
                  <select
                    value={formData.seoMode || 'auto'}
                    onChange={(e) => setFormData(p => ({ ...p, seoMode: e.target.value as 'auto' | 'manual' }))}
                    className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white text-xs font-bold"
                  >
                    <option value="auto">Automatic SEO</option>
                    <option value="manual">Manual SEO</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">SEO Title</label>
                  <input type="text" maxLength={120} value={formData.seoTitle || ''} disabled={formData.seoMode !== 'manual'}
                    onChange={(e) => setFormData(p => ({ ...p, seoTitle: e.target.value }))}
                    placeholder="Auto generated from job title, company and location"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white disabled:opacity-60" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">SEO Description</label>
                  <textarea rows={3} maxLength={320} value={formData.seoDescription || ''} disabled={formData.seoMode !== 'manual'}
                    onChange={(e) => setFormData(p => ({ ...p, seoDescription: e.target.value }))}
                    placeholder="Auto generated from the actual job description and dates"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white disabled:opacity-60" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">SEO Keywords (comma separated)</label>
                  <input type="text" value={(formData.seoKeywords || []).join(', ')} disabled={formData.seoMode !== 'manual'}
                    onChange={(e) => setFormData(p => ({ ...p, seoKeywords: e.target.value.split(',').map(v => v.trim()).filter(Boolean).slice(0, 20) }))}
                    placeholder="Government Jobs, FPSC, Lahore"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white disabled:opacity-60" />
                </div>
                <p className="text-[10px] text-slate-500">Manual SEO mode mein aapki values automatic overwrite nahi hongi. Auto mode mein job edit hone par SEO dobara banega.</p>
              </div>

              {/* PRIORITY & PLACEMENT BADGES */}
              <div className="md:col-span-2 p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
                  <span className="font-black text-amber-400 uppercase tracking-wider text-xs">
                    📌 Job Priority & Top-of-List Placement
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">
                    Priority listings appear at the very top of all jobs
                  </span>
                </div>

                <div className="flex items-center justify-between bg-slate-900/90 p-3 rounded-xl border border-amber-500/20 mb-3">
                  <div className="space-y-0.5">
                    <span className="font-bold text-white text-xs block">Priority Placement Tier</span>
                    <span className="text-[10px] text-slate-400">Assigns job to top priority homepage slots (VIP &gt; Pinned &gt; Featured &gt; Urgent)</span>
                  </div>
                  <select
                    value={formData.priorityTier || (formData.isPinnedTop && formData.featured && formData.urgent ? 'vip_bundle' : (formData.isPinnedTop ? 'featured_top' : (formData.featured ? 'featured' : (formData.urgent ? 'urgent' : 'standard'))))}
                    onChange={(e) => {
                      const val = e.target.value as any;
                      setFormData(p => ({
                        ...p,
                        priorityTier: val,
                        isPinnedTop: val === 'vip_bundle' || val === 'featured_top',
                        featured: val === 'vip_bundle' || val === 'featured_top' || val === 'featured',
                        urgent: val === 'vip_bundle' || val === 'urgent'
                      }));
                    }}
                    className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white font-bold text-xs focus:border-amber-400 outline-none"
                  >
                    <option value="standard">Standard Listing (Default)</option>
                    <option value="urgent">🔥 Urgent Hiring Tier</option>
                    <option value="featured">⭐ Featured Placement Tier</option>
                    <option value="featured_top">📌 Pinned Top #1 Tier</option>
                    <option value="vip_bundle">👑 VIP Ultimate Placement Tier</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                  <label className="flex items-center space-x-2 cursor-pointer p-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-amber-500/40">
                    <input
                      type="checkbox"
                      checked={formData.isPinnedTop || false}
                      onChange={(e) => setFormData(p => ({ 
                        ...p, 
                        isPinnedTop: e.target.checked,
                        priorityTier: e.target.checked ? (p.priorityTier === 'standard' ? 'featured_top' : p.priorityTier) : 'standard'
                      }))}
                      className="w-4 h-4 rounded text-amber-500"
                    />
                    <span className="font-bold text-amber-300">📌 Pin to Top of All Jobs</span>
                  </label>

                  <label className="flex items-center space-x-2 cursor-pointer p-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-purple-500/40">
                    <input
                      type="checkbox"
                      checked={formData.featured || false}
                      onChange={(e) => setFormData(p => ({ ...p, featured: e.target.checked }))}
                      className="w-4 h-4 rounded text-purple-500"
                    />
                    <span className="font-bold text-purple-300">⭐ Featured Badge</span>
                  </label>

                  <label className="flex items-center space-x-2 cursor-pointer p-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-rose-500/40">
                    <input
                      type="checkbox"
                      checked={formData.urgent || false}
                      onChange={(e) => setFormData(p => ({ ...p, urgent: e.target.checked }))}
                      className="w-4 h-4 rounded text-rose-500"
                    />
                    <span className="font-bold text-rose-300">🔥 Urgent Hiring Badge</span>
                  </label>

                  <label className="flex items-center space-x-2 cursor-pointer p-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-cyan-500/40">
                    <input
                      type="checkbox"
                      checked={formData.isFutureJob || false}
                      onChange={(e) => setFormData(p => ({ ...p, isFutureJob: e.target.checked }))}
                      className="w-4 h-4 rounded text-cyan-500"
                    />
                    <span className="font-bold text-cyan-300">📅 Future Opportunity</span>
                  </label>
                </div>

                {formData.isFutureJob && (
                  <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-900/90 p-3 rounded-xl border border-cyan-500/30">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-cyan-300">Future Intake / Batch Date Label</label>
                      <input
                        type="text"
                        value={formData.futureIntakeDate || ''}
                        onChange={(e) => setFormData(p => ({ ...p, futureIntakeDate: e.target.value }))}
                        placeholder="e.g. Oct 2026 Batch or 2026-11-15"
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white font-medium text-xs focus:border-cyan-400 outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-cyan-300">Priority Tier Level</label>
                      <select
                        value={formData.priorityTier || 'standard'}
                        onChange={(e) => setFormData(p => ({ ...p, priorityTier: e.target.value as any }))}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white font-bold text-xs focus:border-cyan-400 outline-none"
                      >
                        <option value="standard">Standard Placement</option>
                        <option value="urgent">Urgent Hiring Priority</option>
                        <option value="featured_top">Featured & Top Pinned Priority</option>
                        <option value="vip_bundle">🚀 VIP Top Priority Bundle</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end space-x-3 pt-4 border-t border-slate-800">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl shadow-lg shadow-amber-500/20 cursor-pointer flex items-center space-x-2 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{isSubmitting ? 'Saving...' : 'Save Changes'}</span>
              </button>
              {job?.status === 'Pending' && (
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleSaveAndApprove}
                  className="px-5 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-xl shadow-lg shadow-emerald-500/20 cursor-pointer flex items-center space-x-2 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isSubmitting ? 'Publishing...' : 'Save & Approve to Live'}</span>
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
