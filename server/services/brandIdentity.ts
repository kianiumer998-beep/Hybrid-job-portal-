export const JOB_MARKAZ_NAME = 'Job Markaz';
export const JOB_MARKAZ_WEBSITE_URL = 'https://jobmarkaz.pk';

/** Use the registered canonical host for production communications, even if an old preview URL remains configured. */
export function getPublicWebsiteUrl(): string {
  const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);
  if (isProduction) return JOB_MARKAZ_WEBSITE_URL;
  const configured = String(process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  return configured || JOB_MARKAZ_WEBSITE_URL;
}

/** Normalize only known former product names; leave employer, job and user-authored proper names intact. */
export function normalizeLegacyBrandText(value: unknown): string {
  return String(value ?? '').replace(
    /\b(?:CAREER\s*PAK|CAREERPAK|HYBRID\s*JOB\s*PORTAL|HYBRIDJOBS?\s*PORTAL|HYBRID\s*JOBS?(?:\.PK)?|HIRE\s*JOB)\b/gi,
    JOB_MARKAZ_NAME
  );
}
