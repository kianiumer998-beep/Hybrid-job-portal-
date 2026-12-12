import { JobVisibilityRepository, JobSourceType } from '../db/repositories/JobVisibilityRepository';
import { classifyPaidJob } from '../../src/utils/adminPaidJobs';

export type EarlyAccessDisplayPosition =
  | 'above_filters'
  | 'below_filters'
  | 'below_hero'
  | 'above_promo'
  | 'above_announcements';

export interface EarlyAccessConfig {
  enabled?: boolean;
  sourceTypes?: JobSourceType[];
  /** When false, paid/priority jobs remain in the regular public feed instead of Early Access. */
  includePaidJobs?: boolean;
  durationHours?: number;
  showOnLanding?: boolean;
  displayPosition?: EarlyAccessDisplayPosition;
  displayLocation?: EarlyAccessDisplayPosition;
  showJobCount?: boolean;
  showCountdown?: boolean;
  maxJobs?: number;
  heading?: string;
  description?: string;
  displayFields?: string[];
  showSource?: boolean;
  /** Explicit, independently controlled fields exposed to non-entitled Early Access visitors. */
  unpaidPreviewFields?: string[];
  unpaidShowSource?: boolean;
  updatedAt?: string;
  jobOverrides?: Array<{ jobId: string; enabled?: boolean; displayTitle?: string; activatedAt?: string }>;
}

const ALLOWED_DISPLAY_FIELDS = new Set([
  'title', 'company', 'department', 'city', 'province', 'jobType',
  'deadlineDate', 'salary', 'totalVacancies', 'experienceLevel', 'jobCategory'
]);

function isExplicitlyIncludedOverride(jobOverride: { enabled?: boolean } | undefined): boolean {
  return jobOverride?.enabled === true;
}

export function getEarlyAccessReleaseAt(
  job: any,
  config: EarlyAccessConfig | undefined
): string | null {
  if (!job || config?.enabled !== true) return null;
  const jobOverride = Array.isArray(config.jobOverrides)
    ? config.jobOverrides.find((item) => item && item.jobId === String(job.id || ''))
    : undefined;
  if (jobOverride?.enabled === false) return null;

  const explicitlyIncluded = isExplicitlyIncludedOverride(jobOverride);
  if (!explicitlyIncluded && config.includePaidJobs === false && classifyPaidJob(job).isPaid) return null;
  const source: JobSourceType = JobVisibilityRepository.deriveJobSource(job);
  const selectedSources = Array.isArray(config.sourceTypes) ? config.sourceTypes : [];
  if (!explicitlyIncluded && !selectedSources.includes(source)) return null;

  const durationHours = Number(config.durationHours ?? 24);
  if (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 8760) return null;

  // Every job receives its own clock, anchored to its approval/publication timestamp.
  // A later job never resets the release timer of an earlier job.
  // Do not let an invalid first field (for example, malformed approvedAt) mask a
  // later valid timestamp such as createdAt or postedAt.
  const timestampCandidates = [
    job.approvedAt,
    job.verifiedDate,
    job.publishedAt,
    job.createdAt,
    job.postedAt,
    job.datePosted
  ];
  const normalStart = timestampCandidates
    .map((value) => {
      if (value === undefined || value === null || value === '') return Number.NaN;
      const parsed = new Date(value).getTime();
      return Number.isFinite(parsed) ? parsed : Number.NaN;
    })
    .find((timestamp) => Number.isFinite(timestamp)) ?? Number.NaN;

  const activatedCandidates = explicitlyIncluded
    ? [jobOverride?.activatedAt, config.updatedAt]
    : [];
  const activatedStart = activatedCandidates
    .map((value) => {
      if (value === undefined || value === null || value === '') return Number.NaN;
      const parsed = new Date(value).getTime();
      return Number.isFinite(parsed) ? parsed : Number.NaN;
    })
    .find((timestamp) => Number.isFinite(timestamp)) ?? Number.NaN;

  let start = normalStart;
  if (explicitlyIncluded && Number.isFinite(activatedStart)) {
    start = Number.isFinite(normalStart) ? Math.max(normalStart, activatedStart) : activatedStart;
  }

  if (!Number.isFinite(start)) return null;
  return new Date(start + durationHours * 60 * 60 * 1000).toISOString();
}

export function isEarlyAccessJobLocked(
  job: any,
  config: EarlyAccessConfig | undefined,
  now: number = Date.now()
): boolean {
  if (!job || config?.enabled !== true) return false;
  const jobOverride = Array.isArray(config.jobOverrides)
    ? config.jobOverrides.find((item) => item && item.jobId === String(job.id || ''))
    : undefined;
  if (jobOverride?.enabled === false) return false;
  const explicitlyIncluded = isExplicitlyIncludedOverride(jobOverride);
  if (!explicitlyIncluded && config.includePaidJobs === false && classifyPaidJob(job).isPaid) return false;
  const source: JobSourceType = JobVisibilityRepository.deriveJobSource(job);
  const selectedSources = Array.isArray(config.sourceTypes) ? config.sourceTypes : [];
  if (!explicitlyIncluded && !selectedSources.includes(source)) return false;

  const releaseAt = getEarlyAccessReleaseAt(job, config);
  // Fail closed when a qualifying job has no valid release clock: making it
  // public immediately would bypass the Premium Early Access window. A valid
  // alternate timestamp is selected above; truly timestamp-less records need
  // their source data repaired rather than being silently released early.
  if (!releaseAt) return true;
  return now < new Date(releaseAt).getTime();
}

export function buildEarlyAccessDisplayJob(job: any, config: EarlyAccessConfig): Record<string, any> {
  const fields = Array.isArray(config.displayFields)
    ? config.displayFields.filter((field) => ALLOWED_DISPLAY_FIELDS.has(field))
    : ['title', 'company', 'department', 'city', 'deadlineDate'];

  const jobOverride = Array.isArray(config.jobOverrides) ? config.jobOverrides.find((item) => item && item.jobId === String(job.id || '')) : undefined;
  const display: Record<string, any> = { id: String(job.id || '') };
  for (const field of fields) {
    const value = job[field];
    if (value !== undefined && value !== null && value !== '') {
      display[field] =
        field === 'title' && jobOverride?.displayTitle && !String(value).startsWith('🔒')
          ? jobOverride.displayTitle
          : value;
    }
  }

  if (config.showSource === true) {
    display.sourceType = JobVisibilityRepository.deriveJobSource(job);
    display.sourceLabel = String(job.scraperSourceName || job.sourcePortal || job.sourceWebsite || display.sourceType);
  }

  display.earlyAccessEndsAt = getEarlyAccessReleaseAt(job, config);
  return display;
}

export function getEarlyAccessLandingConfig(config: EarlyAccessConfig): Record<string, any> {
  const position = ['above_filters', 'below_filters', 'below_hero', 'above_promo', 'above_announcements'].includes(config.displayPosition as any)
    ? config.displayPosition
    : (['above_filters', 'below_filters', 'below_hero', 'above_promo', 'above_announcements'].includes(config.displayLocation as any)
      ? config.displayLocation
      : 'above_filters');
  return {
    enabled: config.enabled === true,
    includePaidJobs: config.includePaidJobs !== false,
    showOnLanding: config.showOnLanding !== false,
    displayPosition: position,
    displayLocation: position,
    showJobCount: config.showJobCount !== false,
    showCountdown: config.showCountdown !== false,
    maxJobs: Math.min(100, Math.max(1, Number(config.maxJobs) || 10)),
    heading: typeof config.heading === 'string' ? config.heading.slice(0, 100) : 'Premium Early Access',
    description: typeof config.description === 'string' ? config.description.slice(0, 300) : '',
    durationHours: Math.min(8760, Math.max(1, Number(config.durationHours) || 24))
  };
}
