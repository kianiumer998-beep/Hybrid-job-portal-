/**
 * Central, deterministic job metadata generation.
 *
 * This intentionally uses only facts already present on the job record.
 * It does not invent salary, dates, employer details, or qualifications.
 */
const cleanText = (value: unknown): string =>
  String(value ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();

const uniqueText = (values: unknown[], limit = 10): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const text = cleanText(value).slice(0, 80);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length >= limit) break;
  }
  return result;
};

export function generateSmartJobTags(job: Record<string, any>): string[] {
  const text = [
    job.title, job.description, job.company, job.jobCategory, job.govtCategory,
    job.govtDepartment, job.department, job.employmentType, job.govtScale
  ].map(cleanText).join(' ').toLowerCase();
  const suggestions: unknown[] = [];

  if (job.isGovtJob === true || job.jobCategory === 'Government Sector' ||
      /\b(government|public sector|federal|provincial|fpsc|ppsc|spsc|kppsc|bps[- ]?\d+)\b/i.test(text)) {
    suggestions.push('Government Jobs');
  }
  if (/\b(army|navy|air force|armed forces|military|defen[cs]e)\b/i.test(text)) suggestions.push('Armed Forces');
  if (/\b(ngo|non.?profit|humanitarian|development sector|donor funded|united nations|\bundp\b|\bunicef\b|World Health Organization)\b/i.test(text)) suggestions.push('Development & NGO');
  if (/\b(teacher|teaching|lecturer|professor|school|college|university|education)\b/i.test(text)) suggestions.push('Education');
  if (/\b(doctor|nurse|medical|healthcare|hospital|pharmacy|public health)\b/i.test(text)) suggestions.push('Healthcare');
  if (/\b(engineer|engineering|technician|mechanical|electrical|civil)\b/i.test(text)) suggestions.push('Engineering');
  if (/\b(software|developer|programmer|information technology|\bit\b|cybersecurity|data analyst)\b/i.test(text)) suggestions.push('IT & Software');
  if (job.jobCategory === 'Private Corporate') suggestions.push('Private Sector');
  if (job.jobCategory === 'Newspaper Classified') suggestions.push('Newspaper Jobs');
  if (job.jobCategory === 'International Remote') suggestions.push('Remote Jobs');
  // Put the most useful category, scale, department and location tags first because
  // the public job card displays only a small number of tags.
  if (job.govtScale) suggestions.push(job.govtScale);
  if (job.department) suggestions.push(job.department);
  if (job.city) suggestions.push(job.city);
  if (job.province) suggestions.push(job.province);
  if (job.country || job.region) suggestions.push(job.country || job.region);
  if (job.jobType) suggestions.push(job.jobType);
  if (job.employmentType) suggestions.push(job.employmentType);
  if (job.experienceLevel) suggestions.push(job.experienceLevel);

  return uniqueText(suggestions, 10);
}

export function generateSmartSeoTitle(job: Record<string, any>): string {
  const title = cleanText(job.title);
  const company = cleanText(job.company);
  const location = cleanText(job.city || job.country || job.region);
  const context = [title, company ? 'at ' + company : '', location ? '| ' + location : '']
    .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const suffix = ' | JobMarkaz';
  if (context.length + suffix.length <= 70) return context + suffix;
  const available = Math.max(8, 70 - suffix.length - 3);
  return context.slice(0, available).trimEnd() + '...' + suffix;
}

export function generateSmartSeoDescription(job: Record<string, any>): string {
  const description = cleanText(job.description);
  const location = cleanText([job.city, job.province, job.country].filter(Boolean).join(', '));
  const deadline = cleanText(job.deadlineDate);
  const listingExpiry = cleanText(job.expiryDate);
  const facts = [
    location ? 'Location: ' + location + '.' : '',
    deadline ? 'Application deadline: ' + deadline + '.' : (!deadline && listingExpiry ? 'Listing expiry: ' + listingExpiry + '.' : '')
  ].filter(Boolean).join(' ');
  const fallback = cleanText([job.title, job.company, 'View job details on JobMarkaz.'].filter(Boolean).join(' '));
  const sourceText = description || fallback;
  const suffix = facts.length > 75 ? facts.slice(0, 72).trimEnd() + '...' : facts;
  const availableDescription = Math.max(0, 160 - suffix.length - (suffix ? 1 : 0));
  const descriptionPart = sourceText.length > availableDescription && availableDescription >= 4
    ? sourceText.slice(0, availableDescription - 3).trimEnd() + '...'
    : sourceText.slice(0, availableDescription);
  return [descriptionPart, suffix].filter(Boolean).join(' ').slice(0, 160);
}

export function applySmartJobMetadata<T extends Record<string, any>>(job: T): T {
  const suppliedTags = uniqueText(Array.isArray(job.tags) ? job.tags : [], 20);
  const isAutomatedSource = job.sourceType === 'scraped' || job.sourceType === 'user_posted' ||
    job.isScraped === true || Boolean(job.scraperSourceId || job.scrapedAt || job.scraperRunType);
  const tagMode = job.tagMode === 'auto' || job.tagMode === 'manual'
    ? job.tagMode
    : (isAutomatedSource || !suppliedTags.length ? 'auto' : 'manual');
  const tags = tagMode === 'manual' ? suppliedTags : generateSmartJobTags(job);

  const seoMode = job.seoMode === 'manual' ? 'manual' : 'auto';
  const manualKeywords = uniqueText(Array.isArray(job.seoKeywords) ? job.seoKeywords : [], 20);
  const seoKeywords = seoMode === 'manual' && manualKeywords.length ? manualKeywords : tags;

  return {
    ...job,
    tagMode,
    tags,
    seoMode,
    seoTitle: seoMode === 'manual' && cleanText(job.seoTitle)
      ? cleanText(job.seoTitle).slice(0, 120)
      : generateSmartSeoTitle(job),
    seoDescription: seoMode === 'manual' && cleanText(job.seoDescription)
      ? cleanText(job.seoDescription).slice(0, 320)
      : generateSmartSeoDescription(job),
    seoKeywords
  };
}
