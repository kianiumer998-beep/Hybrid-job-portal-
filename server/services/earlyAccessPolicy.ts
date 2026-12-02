import { JobVisibilityRepository, JobSourceType } from '../db/repositories/JobVisibilityRepository';

export type EarlyAccessDisplayPosition =
  | 'above_filters'
  | 'below_filters'
  | 'below_hero'
  | 'above_promo'
  | 'above_announcements';

export interface EarlyAccessConfig {
  enabled?: boolean;
  sourceTypes?: JobSourceType[];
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
  const source: JobSourceType = JobVisibilityRepository.deriveJobSource(job);
  const selectedSources = Array.isArray(config.sourceTypes) ? config.sourceTypes : [];
  if (!explicitlyIncluded && !selectedSources.includes(source)) return null;

  const durationHours = Number(config.durationHours ?? 24);
  if (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 8760) return null;

  // Every job receives its own clock, anchored to its approval/publication timestamp.
  // A later job never resets the release timer of an earlier job.
  const rawStart = job.approvedAt || job.verifiedDate || job.publishedAt || job.createdAt || job.postedAt || job.datePosted;
  const normalStart = rawStart ? new Date(rawStart).getTime() : Number.NaN;
  const rawActivated = explicitlyIncluded ? (jobOverride?.activatedAt || config.updatedAt) : undefined;
  const activatedStart = rawActivated ? new Date(rawActivated).getTime() : Number.NaN;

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
  const source: JobSourceType = JobVisibilityRepository.deriveJobSource(job);
  const selectedSources = Array.isArray(config.sourceTypes) ? config.sourceTypes : [];
  if (!explicitlyIncluded && !selectedSources.includes(source)) return false;

  const releaseAt = getEarlyAccessReleaseAt(job, config);
  // Missing/invalid release timestamps must not keep an approved job locked forever.
  // Without a valid release clock, leave the job available through the normal public flow.
  if (!releaseAt) return false;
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
    if (value !== undefined && value !== null && value !== '') display[field] = field === 'title' && jobOverride?.displayTitle ? jobOverride.displayTitle : value;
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
