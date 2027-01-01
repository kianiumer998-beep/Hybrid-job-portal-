export interface SeoProvinceConfig { slug: string; name: string; aliases: string[]; }

export const SEO_PROVINCES: SeoProvinceConfig[] = [
  { slug: 'punjab', name: 'Punjab', aliases: ['punjab'] },
  { slug: 'islamabad-capital-territory', name: 'Islamabad Capital Territory', aliases: ['islamabad capital territory', 'islamabad', 'ict'] },
  { slug: 'khyber-pakhtunkhwa', name: 'Khyber Pakhtunkhwa', aliases: ['khyber pakhtunkhwa', 'kpk', 'khyber-pakhtunkhwa', 'nwfp'] },
  { slug: 'sindh', name: 'Sindh', aliases: ['sindh'] },
  { slug: 'balochistan', name: 'Balochistan', aliases: ['balochistan', 'baluchistan'] },
  { slug: 'azad-kashmir', name: 'Azad Jammu and Kashmir', aliases: ['azad kashmir', 'azad jammu and kashmir', 'azad jammu kashmir', 'ajk'] },
  { slug: 'gilgit-baltistan', name: 'Gilgit-Baltistan', aliases: ['gilgit baltistan', 'gilgit-baltistan', 'gb'] }
];

export function normalizeSeoProvinceSlug(value: unknown): string {
  const normalized = String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const match = SEO_PROVINCES.find(province => province.slug === normalized || province.aliases.some(alias => {
    const aliasSlug = alias.replace(/[^a-z0-9]+/g, '-');
    return aliasSlug === normalized || normalized.startsWith(aliasSlug + '-') || normalized.endsWith('-' + aliasSlug);
  }));
  return match?.slug || '';
}

export function getSeoProvince(value: unknown): SeoProvinceConfig | undefined {
  const slug = normalizeSeoProvinceSlug(value);
  return SEO_PROVINCES.find(province => province.slug === slug);
}

export function jobMatchesSeoProvince(job: any, province: SeoProvinceConfig): boolean {
  const value = String(job?.province || '').trim().toLowerCase();
  if (!value) return false;
  const normalizedValue = value.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return province.aliases.some(alias => {
    const aliasValue = alias.replace(/[^a-z0-9]+/g, '-');
    return aliasValue === normalizedValue || normalizedValue.startsWith(aliasValue + '-') || normalizedValue.endsWith('-' + aliasValue);
  }) || normalizeSeoProvinceSlug(value) === province.slug;
}
