export const PRICING_LKG_STORAGE_KEY = 'hybrid_authoritative_pricing_lkg_v1';
export const PRICING_LKG_TTL_MS = 15 * 60 * 1000;
export const EARLY_ACCESS_PUBLIC_LKG_KEY = 'hybrid_early_access_public_lkg_v1';
export const EARLY_ACCESS_PUBLIC_LKG_TTL_MS = 10 * 60 * 1000;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getSafeSessionStorage(storageOverride?: StorageLike | null): StorageLike | null {
  if (storageOverride !== undefined) return storageOverride;
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Resolves campaign / landing image URLs across same-origin ('/api') and external
 * backend origins ('https://backend.example.com/api'), while keeping Cloudinary HTTPS
 * URLs and inline data URIs intact.
 */
export function resolveCampaignMediaUrl(
  rawUrl?: string | null,
  apiBaseOverride?: string
): string | undefined {
  if (typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;

  if (/^(?:data:|blob:|https?:\/\/|\/\/)/i.test(trimmed)) {
    return trimmed;
  }

  let apiBase = typeof apiBaseOverride === 'string' ? apiBaseOverride.trim() : '';
  if (!apiBase && typeof window !== 'undefined') {
    const winBackend = (
      (window as any).__BACKEND_URL__ ||
      (window as any).VITE_API_BASE_URL ||
      (window as any).VITE_BACKEND_URL ||
      ''
    )
      .toString()
      .trim();
    if (winBackend) {
      apiBase = winBackend;
    } else {
      try {
        apiBase = (window.localStorage.getItem('hybrid_backend_api_url') || '').trim();
      } catch {
        apiBase = '';
      }
    }
  }
  if (!apiBase) {
    try {
      const metaEnv = (import.meta as any)?.env;
      apiBase = (
        metaEnv?.VITE_API_BASE_URL ||
        metaEnv?.VITE_BACKEND_URL ||
        metaEnv?.VITE_RENDER_API_URL ||
        ''
      )
        .toString()
        .trim();
    } catch {
      apiBase = '';
    }
  }

  if (trimmed.startsWith('/api/') || trimmed === '/api' || trimmed.startsWith('/api?')) {
    if (apiBase && /^https?:\/\//i.test(apiBase)) {
      try {
        const origin = new URL(apiBase).origin;
        return `${origin}${trimmed}`;
      } catch {
        const stripped = apiBase.replace(/\/+$/, '').replace(/\/api\/?$/, '');
        return `${stripped}${trimmed}`;
      }
    }
    return trimmed;
  }

  return trimmed;
}

export function isNonRetryableHttpStatus(statusCode?: number, message?: string): boolean {
  if (typeof statusCode === 'number' && [400, 401, 403, 404, 409, 422].includes(statusCode)) {
    return true;
  }
  if (message && /\b(401|403|unauthorized|forbidden|permission)\b/i.test(message)) {
    return true;
  }
  return false;
}

export async function retryWithBackoff<T extends { success?: boolean; statusCode?: number; message?: string }>(
  operation: (attempt: number) => Promise<T>,
  options?: {
    maxAttempts?: number;
    baseDelayMs?: number;
    shouldStop?: (result: T | null, error: any) => boolean;
    sleep?: (ms: number) => Promise<void>;
  }
): Promise<T> {
  const maxAttempts = Math.max(1, options?.maxAttempts ?? 3);
  const baseDelayMs = Math.max(0, options?.baseDelayMs ?? 500);
  const sleep =
    options?.sleep ||
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let lastResult: any = null;
  let lastError: any = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const res = await operation(attempt);
      lastResult = res;
      if (res && res.success === true) {
        return res;
      }
      if (
        options?.shouldStop?.(res, null) ||
        isNonRetryableHttpStatus(res?.statusCode, res?.message)
      ) {
        return res;
      }
    } catch (err: any) {
      lastError = err;
      if (options?.shouldStop?.(null, err) || isNonRetryableHttpStatus(err?.statusCode, err?.message)) {
        throw err;
      }
    }

    if (attempt < maxAttempts - 1 && baseDelayMs > 0) {
      const delayMs = baseDelayMs * Math.pow(2, attempt);
      await sleep(delayMs);
    }
  }

  if (lastResult !== null && lastResult !== undefined) {
    return lastResult;
  }
  throw lastError || new Error('Request failed after retries');
}

export function writePricingLkgSnapshot(pricing: any, storageOverride?: StorageLike | null, now = Date.now()): void {
  const storage = getSafeSessionStorage(storageOverride);
  if (!storage || !pricing || typeof pricing !== 'object') return;
  try {
    storage.setItem(
      PRICING_LKG_STORAGE_KEY,
      JSON.stringify({
        savedAt: now,
        pricing
      })
    );
  } catch {
    // Ignore storage quota / private-mode restrictions safely
  }
}

export function readPricingLkgSnapshot(storageOverride?: StorageLike | null, now = Date.now()): any | null {
  const storage = getSafeSessionStorage(storageOverride);
  if (!storage) return null;
  try {
    const raw = storage.getItem(PRICING_LKG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.pricing || typeof parsed.savedAt !== 'number') {
      storage.removeItem(PRICING_LKG_STORAGE_KEY);
      return null;
    }
    if (now - parsed.savedAt > PRICING_LKG_TTL_MS || now < parsed.savedAt - 60_000) {
      storage.removeItem(PRICING_LKG_STORAGE_KEY);
      return null;
    }
    return parsed.pricing;
  } catch {
    return null;
  }
}

export function clearPricingLkgSnapshot(storageOverride?: StorageLike | null): void {
  const storage = getSafeSessionStorage(storageOverride);
  if (!storage) return;
  try {
    storage.removeItem(PRICING_LKG_STORAGE_KEY);
  } catch {}
}

export function sanitizePublicEarlyAccessLkg(payload: any): any | null {
  if (!payload || typeof payload !== 'object' || payload.success !== true) return null;
  // Store strictly public anonymous slot/timer metadata; never cache unlocked member job titles/details.
  return {
    success: true,
    enabled: Boolean(payload.enabled),
    isPremium: false,
    hasEarlyAccess: false,
    config: payload.config || {},
    count: typeof payload.count === 'number' ? payload.count : 0,
    nextReleaseAt: payload.nextReleaseAt || null,
    previewJobs: Array.isArray(payload.previewJobs)
      ? payload.previewJobs.map((item: any, idx: number) => ({
          slot: typeof item?.slot === 'number' ? item.slot : idx + 1,
          earlyAccessEndsAt: item?.earlyAccessEndsAt || null
        }))
      : [],
    jobs: []
  };
}

export function writeEarlyAccessPublicLkg(payload: any, storageOverride?: StorageLike | null, now = Date.now()): void {
  const storage = getSafeSessionStorage(storageOverride);
  if (!storage) return;
  const sanitized = sanitizePublicEarlyAccessLkg(payload);
  if (!sanitized) return;
  try {
    storage.setItem(
      EARLY_ACCESS_PUBLIC_LKG_KEY,
      JSON.stringify({ savedAt: now, payload: sanitized })
    );
  } catch {}
}

export function readEarlyAccessPublicLkg(storageOverride?: StorageLike | null, now = Date.now()): any | null {
  const storage = getSafeSessionStorage(storageOverride);
  if (!storage) return null;
  try {
    const raw = storage.getItem(EARLY_ACCESS_PUBLIC_LKG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.payload || typeof parsed.savedAt !== 'number') {
      storage.removeItem(EARLY_ACCESS_PUBLIC_LKG_KEY);
      return null;
    }
    if (now - parsed.savedAt > EARLY_ACCESS_PUBLIC_LKG_TTL_MS || now < parsed.savedAt - 60_000) {
      storage.removeItem(EARLY_ACCESS_PUBLIC_LKG_KEY);
      return null;
    }
    return sanitizePublicEarlyAccessLkg(parsed.payload);
  } catch {
    return null;
  }
}

export function deduplicateJobsList<T extends { id?: string | number }>(jobList: T[]): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const job of jobList || []) {
    if (!job) continue;
    const id = String(job.id ?? '').trim();
    if (!id) continue;
    if (!seen.has(id)) {
      seen.add(id);
      unique.push(job);
    }
  }
  return unique;
}

export function computeJobsDisplayTotal(params: {
  liveJobsTotal: number | null;
  filteredJobsCount: number;
  hasActiveFilters: boolean;
}): number {
  const { liveJobsTotal, filteredJobsCount, hasActiveFilters } = params;
  if (!hasActiveFilters && typeof liveJobsTotal === 'number' && Number.isFinite(liveJobsTotal) && liveJobsTotal > filteredJobsCount) {
    return liveJobsTotal;
  }
  return filteredJobsCount;
}
