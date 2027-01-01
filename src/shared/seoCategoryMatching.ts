export const SEO_CATEGORIES = [
  { slug: 'government', title: 'Government Jobs in Pakistan', description: 'Explore current public-sector vacancies, federal and provincial recruitment, and government career opportunities in Pakistan.', pattern: /government|public sector|federal|provincial|fpsc|ppsc|spsc|kppsc|civil service/i },
  { slug: 'private', title: 'Private Jobs in Pakistan', description: 'Browse private-sector and corporate vacancies from employers across Pakistan.', pattern: /private sector|private company|private employer|corporate employer|private limited/i },
  { slug: 'remote', title: 'Remote and Online Jobs', description: 'Find remote, online and work-from-home opportunities with location requirements shown on each listing.', pattern: /remote|work.?from.?home|online|telecommute/i },
  { slug: 'development', title: 'Development Sector Jobs', description: 'Find development-sector roles in programmes, community services, research, projects and humanitarian work.', pattern: /development sector|development project|humanitarian|donor funded|programme officer|project officer/i },
  { slug: 'ngo', title: 'NGO Jobs in Pakistan', description: 'Explore vacancies with non-governmental and non-profit organizations working across Pakistan.', pattern: /\bngo\b|non.?governmental|non.?profit|not.?for.?profit|charity/i },
  { slug: 'un', title: 'United Nations and International Organization Jobs', description: 'Browse opportunities associated with the United Nations and international organizations.', pattern: /united nations|international organizations?|\bun\b|world health organization|\bundp\b|\bunicef\b|\bunhcr\b|\bwfp\b|\bfao\b|\bilo\b|\bunesco\b/i },
  { slug: 'armed-forces', title: 'Army, Navy and Air Force Jobs', description: 'Explore recruitment and civilian career opportunities in Pakistan Army, Navy and Air Force.', pattern: /army|navy|air force|armed forces|defen[cs]e|military/i },
  { slug: 'banking', title: 'Banking Jobs in Pakistan', description: 'Find banking, branch operations, finance, audit and financial-services opportunities.', pattern: /bank|banking|finance|financial services|microfinance/i },
  { slug: 'teaching', title: 'Teaching and Education Jobs', description: 'Browse teaching, lecturer, academic, school, college and university opportunities.', pattern: /teach|teacher|lecturer|professor|education|school|college|university|academic/i },
  { slug: 'healthcare', title: 'Healthcare and Medical Jobs', description: 'Explore healthcare, medical, nursing, hospital, clinical and public-health vacancies.', pattern: /health|medical|hospital|nurs|doctor|clinical|pharma|pharmacy|public health/i },
  { slug: 'engineering', title: 'Engineering Jobs in Pakistan', description: 'Find engineering, technical, maintenance and infrastructure career opportunities.', pattern: /engineer|engineering|technician|technical|mechanical|electrical|civil works/i },
  { slug: 'it', title: 'IT and Software Jobs', description: 'Browse information technology, software, data, cybersecurity, networking and digital roles.', pattern: /information technology|software|developer|programmer|cyber|network|data analyst|artificial intelligence/i },
  { slug: 'overseas', title: 'Overseas Jobs for Pakistani Candidates', description: 'Explore international vacancies and review each listing for its actual country and applicant requirements.', pattern: /overseas|international vacancy|abroad|foreign employment|work visa/i },
  { slug: 'newspaper', title: 'Newspaper Jobs in Pakistan', description: 'Browse job advertisements published in Pakistani and international newspapers, with source details where available.', pattern: /newspaper classified|newspaper advertisement|classified ad|daily jang|dawn newspaper|express tribune|nawa.?i.?waqt/i }
] as const;

export function normalizeSeoCitySlug(value: unknown): string {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

// Avoid using long descriptions for category classification: they often contain
// generic phrases (for example "government requirements") unrelated to the employer.
function getSeoJobText(job: any): string {
  const tags = Array.isArray(job.tags) ? job.tags.join(' ') : '';
  return [job.title, job.company, job.jobCategory, job.category, job.govtCategory, job.govtDepartment, job.department, job.jobType, job.employmentType, job.region, job.country, job.newspaperName, tags]
    .filter(Boolean).join(' ').toLowerCase();
}

export function matchesSeoCategory(job: any, slug: string): boolean {
  const config = SEO_CATEGORIES.find(item => item.slug === slug);
  if (!config) return Boolean(slug) && normalizeSeoCitySlug(job.jobCategory || job.category) === slug;

  const category = String(job.jobCategory || job.category || '').trim().toLowerCase();
  const isExplicitPrivate = /private|corporate|commercial company/.test(category);
  const isExplicitGovernment = /government|public sector|federal|provincial|civil service/.test(category);
  const isKnownAdminCategory = [
    'government sector',
    'private corporate',
    'newspaper classified',
    'tech / it & software',
    'banking & finance',
    'healthcare & medical',
    'education & academic',
    'engineering & construction',
    'international remote',
    'development sector',
    'ngo / non-profit',
    'non-profit organization',
    'armed forces',
    'defense',
    'defence'
  ].includes(category);
  const manuallyCorrectedFields = [
    ...(Array.isArray(job.manuallyCorrectedFields) ? job.manuallyCorrectedFields : []),
    ...(Array.isArray(job.metadata?.manuallyCorrectedFields) ? job.metadata.manuallyCorrectedFields : [])
  ].map((field: unknown) => String(field || '').trim().toLowerCase());
  const isAdminEditedCategory = manuallyCorrectedFields.includes('jobcategory') || manuallyCorrectedFields.includes('category');

  if (slug === 'government') {
    // An administrator's explicit category choice takes precedence over stale
    // scraper-derived government flags/scales, without removing those admin controls.
    if (isExplicitPrivate) return false;
    if (isExplicitGovernment) return true;
    if (isAdminEditedCategory || isKnownAdminCategory) return false;
    if (job.isGovtJob === true || Boolean(job.govtDepartment || job.govtCategory || job.govtScale)) return true;
    return config.pattern.test(getSeoJobText(job));
  }
  if (slug === 'private') {
    if (isExplicitPrivate) return true;
    if (isExplicitGovernment || isKnownAdminCategory || job.isGovtJob === true || job.govtDepartment || job.govtCategory || job.govtScale) return false;
    return config.pattern.test(getSeoJobText(job));
  }
  if (slug === 'newspaper') {
    if (job.isNewspaperAd === true || category === 'newspaper classified') return true;
    return config.pattern.test(getSeoJobText(job));
  }
  if (slug === 'remote' && (job.jobType === 'Remote' || category === 'international remote')) return true;
  if (slug === 'overseas' && job.region && !['Pakistan', 'Global'].includes(String(job.region))) return true;
  return config.pattern.test(getSeoJobText(job));
}
