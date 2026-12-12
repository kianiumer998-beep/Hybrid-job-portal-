export interface BroadcastAudienceFilters {
  city?: string[];
  province?: string[];
  country?: string[];
  profession?: string[];
  skills?: string[];
  education?: string[];
  experience?: string[];
  jobCategory?: string[];
}

function values(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : [];
  return raw.map(v => String(v ?? '').trim().toLowerCase()).filter(Boolean).slice(0, 30);
}
function readField(person: any, keys: string[]): string[] {
  for (const key of keys) {
    const value = person?.[key];
    if (Array.isArray(value)) return values(value);
    if (typeof value === 'string' && value.trim()) return values(value);
  }
  return [];
}
export function parseBroadcastAudienceFilters(value: unknown): BroadcastAudienceFilters {
  if (!value) return {};
  let parsed: any = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); } catch { return {}; }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const result: BroadcastAudienceFilters = {};
  const fields: Array<keyof BroadcastAudienceFilters> = ['city','province','country','profession','skills','education','experience','jobCategory'];
  for (const field of fields) {
    const clean = values(parsed[field]);
    if (clean.length) result[field] = clean;
  }
  return result;
}
export function matchesBroadcastAudienceFilters(person: any, filters: BroadcastAudienceFilters): boolean {
  const checks: Array<[keyof BroadcastAudienceFilters, string[]]> = [
    ['city', readField(person, ['city','locationCity'])],
    ['province', readField(person, ['province','state','region'])],
    ['country', readField(person, ['country','countryName'])],
    ['profession', readField(person, ['profession','jobTitle','occupation'])],
    ['skills', readField(person, ['skills','skillSet'])],
    ['education', readField(person, ['education','qualification','degree'])],
    ['experience', readField(person, ['experience','experienceLevel','yearsOfExperience'])],
    ['jobCategory', readField(person, ['jobCategory','category','preferredCategory'])]
  ];
  return checks.every(([key, actual]) => {
    const wanted = filters[key] || [];
    return wanted.length === 0 || actual.some(value => wanted.some(target => value.includes(target) || target.includes(value)));
  });
}
