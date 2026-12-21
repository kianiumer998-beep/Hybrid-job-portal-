// Centralized Production API Service for Hybrid Job Portal
import type { BroadcastCampaign, SafeCommunicationProviderConfig, UpdateCommunicationProviderPayload } from '../types/adminSuite';
import type { CustomFormField, JobPostingFeeLog, Subscriber } from '../types/job';
import { resolveCampaignMediaUrl as resolveMediaUrlImpl } from '../utils/portalResilience';

export function resolveCampaignMediaUrl(rawUrl?: string | null, apiBaseOverride?: string): string | undefined {
  return resolveMediaUrlImpl(rawUrl, apiBaseOverride ?? getResolvedApiBase());
}

/**
 * Deterministic API base resolution for HybridJobs.
 * - In all standard browser environments (development, preview, incognito mode, custom domains):
 *   defaults to '/api' so it accesses the unified Express backend on the same origin without CORS issues.
 * - If an explicit backend URL is provided via VITE_API_BASE_URL or window.__BACKEND_URL__, uses that.
 * - If user configured a custom backend in settings (localStorage: hybrid_backend_api_url), uses that.
 */
export function getResolvedApiBase(): string {
  const envUrl = (
    (import.meta as any).env?.VITE_API_BASE_URL ||
    (import.meta as any).env?.VITE_BACKEND_URL ||
    (import.meta as any).env?.VITE_RENDER_API_URL ||
    (typeof window !== 'undefined' && ((window as any).__BACKEND_URL__ || (window as any).VITE_API_BASE_URL || (window as any).VITE_BACKEND_URL)) ||
    ''
  ).toString().trim();

  // 1. Explicitly configured backend URL
  if (envUrl) {
    const stripped = envUrl.replace(/\/+$/, '').replace(/\/api\/?$/, '');
    return `${stripped}/api`;
  }

  // 2. User configured backend URL from local storage
  if (typeof window !== 'undefined') {
    try {
      const runtimeUrl = localStorage.getItem('hybrid_backend_api_url') || '';
      if (runtimeUrl.trim()) {
        const stripped = runtimeUrl.trim().replace(/\/+$/, '').replace(/\/api\/?$/, '');
        return `${stripped}/api`;
      }
    } catch {}
  }

  // 3. Same-origin '/api' for all standard full-stack browser and container environments
  return '/api';
}

export const API_BASE = getResolvedApiBase();

export function clearStoredAuthSession(expectedToken?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const current = localStorage.getItem('hybrid_auth_token') || '';
    if (expectedToken && current && current !== expectedToken) {
      return false;
    }
    localStorage.removeItem('hybrid_auth_token');
    localStorage.removeItem('hybrid_admin_dev_passkey');
    localStorage.removeItem('hybrid_current_user');
    localStorage.removeItem('hybrid_admin_view_preference');
    localStorage.removeItem('hybrid_user_is_subscribed');
    window.dispatchEvent(new CustomEvent('hybrid:session-expired'));
    return true;
  } catch {
    return false;
  }
}

function extractBearerToken(headers?: HeadersInit): string | null {
  if (!headers) return null;
  let authVal = '';
  if (headers instanceof Headers) {
    authVal = headers.get('Authorization') || headers.get('authorization') || '';
  } else if (Array.isArray(headers)) {
    const match = headers.find(([k]) => String(k).toLowerCase() === 'authorization');
    authVal = match ? String(match[1] || '') : '';
  } else {
    const record = headers as Record<string, string>;
    authVal = record.Authorization || record.authorization || '';
  }
  return authVal.startsWith('Bearer ') ? authVal.slice(7).trim() : null;
}

function getAuthHeader(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  const token = localStorage.getItem('hybrid_auth_token');
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export async function safeFetchJson<T = any>(url: string, init?: RequestInit): Promise<T> {
  const sentBearerToken = extractBearerToken(init?.headers);
  try {
    const res = await fetch(url, init);
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const text = await res.text();
      console.warn(`[API] Expected JSON but received ${contentType} (${res.status}) from ${url}:`, text.slice(0, 120));
      return {
        success: false,
        statusCode: res.status,
        message: `API endpoint returned non-JSON response (${res.status} ${res.statusText || ''})`.trim()
      } as unknown as T;
    }
    const data = await res.json();
    if (!res.ok && data && typeof data === 'object' && !Array.isArray(data) && (data as any).statusCode === undefined) {
      (data as any).statusCode = res.status;
    }
    if (
      res.status === 401 &&
      sentBearerToken &&
      !/\/auth\/(login|admin-login|register|change-password|bootstrap)/.test(url)
    ) {
      const msg = String((data as any)?.message || '');
      if (
        !msg ||
        /session is invalid or expired|session is no longer valid|administrative role has changed|authentication required/i.test(msg)
      ) {
        clearStoredAuthSession(sentBearerToken);
      }
    }
    return data;
  } catch (err: any) {
    console.error(`[API] Network error for ${url}:`, err);

    // If an absolute URL fetch failed, automatically attempt relative fallback
    if (url.startsWith('http://') || url.startsWith('https://')) {
      try {
        const relativePath = url.replace(/^https?:\/\/[^/]+/, '');
        if (relativePath.startsWith('/api')) {
          const fallbackRes = await fetch(relativePath, init);
          const contentType = fallbackRes.headers.get('content-type') || '';
          if (contentType.includes('application/json')) {
            return await fallbackRes.json();
          }
        }
      } catch {}
    }

    return {
      success: false,
      message: err?.message || 'Network error occurred while communicating with server'
    } as unknown as T;
  }
}

export const api = {
  // --- AUTH ---
  auth: {
    async register(data: { name: string; email: string; password: string; role?: string; phone?: string; companyName?: string; verificationToken?: string; smsAlertsEnabled?: boolean; emailAlertsEnabled?: boolean; whatsappAlertsEnabled?: boolean }) {
      const res = await safeFetchJson(`${getResolvedApiBase()}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      if (res?.success && res?.token) {
        try {
          localStorage.setItem('hybrid_auth_token', res.token);
          localStorage.removeItem('hybrid_current_user');
        } catch {}
      }
      return res;
    },
    async getCommunicationConsentPolicy() {
      return safeFetchJson<any>(`${getResolvedApiBase()}/auth/communication-consent-policy`, { cache: 'no-store' });
    },
    async updateCommunicationConsentPolicy(policy: any) {
      return safeFetchJson<any>(`${getResolvedApiBase()}/auth/communication-consent-policy`, {
        method: 'PUT', headers: { ...getAuthHeader(), 'Content-Type': 'application/json' }, body: JSON.stringify({ policy })
      });
    },
    async getSmsConsentPolicy() {
      return safeFetchJson<{ success: boolean; policy?: { registrationEnabled: boolean; requireChoice: boolean; consentText: string; version: string } }>(`${getResolvedApiBase()}/auth/sms-consent-policy`, { cache: 'no-store' });
    },
    async updateSmsConsentPolicy(policy: { registrationEnabled: boolean; requireChoice: boolean; consentText: string }) {
      return safeFetchJson<{ success: boolean; policy?: any; message?: string }>(`${getResolvedApiBase()}/auth/sms-consent-policy`, {
        method: 'PUT', headers: { ...getAuthHeader(), 'Content-Type': 'application/json' }, body: JSON.stringify({ policy })
      });
    },
    async getPhoneOtpMode() {
      return safeFetchJson<{ success: boolean; mode?: 'required' | 'optional' | 'disabled' }>(`${getResolvedApiBase()}/auth/phone-otp/mode`, { cache: 'no-store' });
    },
    async sendPhoneOtp(data: { phone: string; registration: { name: string; email: string; password: string; phone: string; role?: string; companyName?: string } }) {
      return safeFetchJson<{ success: boolean; challengeId?: string; retryAfterSeconds?: number; expiresInSeconds?: number; message?: string }>(`${getResolvedApiBase()}/auth/phone-otp/send`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
    },
    async verifyPhoneOtp(data: { challengeId: string; phone: string; code: string; registration: { name: string; email: string; password: string; phone: string; role?: string; companyName?: string } }) {
      return safeFetchJson<{ success: boolean; verificationToken?: string; message?: string }>(`${getResolvedApiBase()}/auth/phone-otp/verify`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
    },
    async login(data: { email: string; password: string }) {
      const res = await safeFetchJson(`${getResolvedApiBase()}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      if (res?.success && res?.token) {
        try {
          localStorage.setItem('hybrid_auth_token', res.token);
          localStorage.removeItem('hybrid_current_user');
        } catch {}
      }
      return res;
    },
    async adminLogin(emailOrPassword: string, passwordArg?: string) {
      let email = 'admin@jobportal.com';
      let password = '';

      if (passwordArg !== undefined) {
        email = (emailOrPassword || 'admin@jobportal.com').trim().toLowerCase();
        password = passwordArg.toString();
      } else {
        password = (emailOrPassword || '').toString();
      }

      const data = await safeFetchJson(`${getResolvedApiBase()}/auth/admin-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });

      // If backend returned success with token
      if (data?.success && data?.token) {
        try {
          localStorage.setItem('hybrid_auth_token', data.token);
          localStorage.removeItem('hybrid_current_user');
        } catch {}
      }

      return data;
    },
    async changePassword(passwords: { currentPassword: string; newPassword: string }) {
      const data = await safeFetchJson(`${getResolvedApiBase()}/auth/change-password`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(passwords)
      });
      if (data?.success && data?.token) {
        try {
          localStorage.setItem('hybrid_auth_token', data.token);
        } catch {}
      }
      return data;
    },
    async me() {
      return safeFetchJson(`${getResolvedApiBase()}/auth/me`, {
        headers: getAuthHeader()
      });
    },
    async updateUserRole(userId: string, role: string) {
      return safeFetchJson(`${getResolvedApiBase()}/auth/users/${encodeURIComponent(userId)}/role`, {
        method: 'PATCH',
        headers: getAuthHeader(),
        body: JSON.stringify({ role })
      });
    },
    async logout() {
      try {
        await safeFetchJson(`${getResolvedApiBase()}/auth/logout`, {
          method: 'POST',
          headers: getAuthHeader()
        });
      } catch {}
      try {
        localStorage.removeItem('hybrid_auth_token');
        localStorage.removeItem('hybrid_admin_dev_passkey');
        localStorage.removeItem('hybrid_current_user');
        localStorage.removeItem('hybrid_admin_view_preference');
      } catch {}
    }
  },

  // --- JOBS ---
  jobs: {
    async getAll(params?: Record<string, string>) {
      const qs = params ? new URLSearchParams(params).toString() : '';
      return safeFetchJson(`${API_BASE}/jobs${qs ? `?${qs}` : ''}`, { headers: getAuthHeader() });
    },
    async getPriority(params?: Record<string, string>) {
      const qs = params ? new URLSearchParams(params).toString() : '';
      return safeFetchJson(`${API_BASE}/jobs/priority${qs ? `?${qs}` : ''}`, { headers: getAuthHeader() });
    },
    async getEarlyAccess() {
      return safeFetchJson(`${API_BASE}/jobs/early-access`, {
        cache: 'no-store',
        headers: getAuthHeader()
      });
    },
    async getAdminAll(params?: { page?: number; limit?: number; livePage?: number; pendingPage?: number; status?: string; source?: string; owner?: string; scraper?: string; search?: string; visibility?: string; paidCategory?: string }) {
      const queryObj: Record<string, string> = {};
      if (params?.page) queryObj.page = String(params.page);
      if (params?.limit) queryObj.limit = String(params.limit);
      if (params?.livePage) queryObj.livePage = String(params.livePage);
      if (params?.pendingPage) queryObj.pendingPage = String(params.pendingPage);
      if (params?.status) queryObj.status = params.status;
      if (params?.source) queryObj.source = params.source;
      if (params?.owner) queryObj.owner = params.owner;
      if (params?.scraper) queryObj.scraper = params.scraper;
      if (params?.search) queryObj.search = params.search;
      if (params?.visibility) queryObj.visibility = params.visibility;
      if (params?.paidCategory && params.paidCategory !== 'all') queryObj.paidCategory = params.paidCategory;
      const qs = new URLSearchParams(queryObj).toString();
      return safeFetchJson(`${API_BASE}/jobs/admin/all${qs ? `?${qs}` : ''}`, { headers: getAuthHeader() });
    },
    async getById(id: string) {
      return safeFetchJson(`${API_BASE}/jobs/${id}`, { headers: getAuthHeader() });
    },
    async getBySlug(slug: string) {
      return safeFetchJson(`${API_BASE}/jobs/slug/${slug}`);
    },
    async redeemSubscriptionSlot(jobId: string, tier: 'urgent' | 'featured' | 'pinned' | 'vip' | 'future' | 'premium') {
      return safeFetchJson(`${API_BASE}/jobs/${encodeURIComponent(jobId)}/redeem-subscription-slot`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ tier })
      });
    },
    async create(jobData: any) {
      return safeFetchJson(`${API_BASE}/jobs`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(jobData)
      });
    },
    async update(id: string, updates: any) {
      return safeFetchJson(`${API_BASE}/jobs/${id}`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(updates)
      });
    },
    async delete(id: string) {
      return safeFetchJson(`${API_BASE}/jobs/${id}`, {
        method: 'DELETE',
        headers: getAuthHeader()
      });
    },
    async getMySubmissions() {
      return safeFetchJson(`${API_BASE}/jobs/my-submissions`, { headers: getAuthHeader() });
    },
    async getResubmissionSettings() {
      return safeFetchJson(`${API_BASE}/jobs/moderation/resubmission-settings`, { headers: getAuthHeader() });
    },
    async saveResubmissionSettings(maxAttempts: number) {
      return safeFetchJson(`${API_BASE}/jobs/moderation/resubmission-settings`, {
        method: 'PATCH',
        headers: getAuthHeader(),
        body: JSON.stringify({ maxAttempts })
      });
    },
    async getDisplaySettings() {
      return safeFetchJson(`${API_BASE}/jobs/display-settings`);
    },
    async saveDisplaySettings(moveExpiredJobsToEnd: boolean) {
      return safeFetchJson(`${API_BASE}/jobs/moderation/display-settings`, {
        method: 'PATCH',
        headers: getAuthHeader(),
        body: JSON.stringify({ moveExpiredJobsToEnd })
      });
    },
    async resubmitRejected(id: string, updates: Record<string, any>) {
      return safeFetchJson(`${API_BASE}/jobs/${encodeURIComponent(id)}/resubmit`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(updates)
      });
    },
    async getPendingQueue(params?: { page?: number; limit?: number; paidCategory?: string; paymentState?: string; search?: string; sourceType?: string }) {
      const queryObj: Record<string, string> = {};
      if (params?.page) queryObj.page = String(params.page);
      if (params?.limit) queryObj.limit = String(params.limit);
      if (params?.paidCategory && params.paidCategory !== 'all') queryObj.paidCategory = params.paidCategory;
      if (params?.paymentState && params.paymentState !== 'all') queryObj.paymentState = params.paymentState;
      if (params?.search) queryObj.search = params.search;
      if (params?.sourceType && params.sourceType !== 'All') queryObj.sourceType = params.sourceType;
      const qs = new URLSearchParams(queryObj).toString();
      return safeFetchJson(`${API_BASE}/jobs/queue/pending${qs ? `?${qs}` : ''}`, {
        headers: getAuthHeader()
      });
    },
    async uploadAttachment(data: { fileName: string; fileType: string; fileBase64: string; description?: string }) {
      return safeFetchJson(`${API_BASE}/jobs/attachments/upload`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(data)
      });
    },
    async attachDocument(jobId: string, attachment: any) {
      return safeFetchJson(`${API_BASE}/jobs/${jobId}/attachments`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ attachment })
      });
    },
    async deleteAttachment(jobId: string, attachmentId: string) {
      return safeFetchJson(`${API_BASE}/jobs/${jobId}/attachments/${attachmentId}`, {
        method: 'DELETE',
        headers: getAuthHeader()
      });
    },
    async updateAttachmentVisibility(jobId: string, attachmentId: string, isPublic: boolean) {
      return safeFetchJson(`${API_BASE}/jobs/${jobId}/attachments/${attachmentId}/visibility`, {
        method: 'PATCH',
        headers: getAuthHeader(),
        body: JSON.stringify({ isPublic })
      });
    },
    async approvePending(id: string) {
      return safeFetchJson(`${API_BASE}/jobs/queue/pending/${id}/approve`, {
        method: 'POST',
        headers: getAuthHeader()
      });
    },
    async rejectPending(id: string, reason?: string) {
      return safeFetchJson(`${API_BASE}/jobs/queue/pending/${id}/reject`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ reason })
      });
    },
    async detectDuplicates(jobData: any) {
      return safeFetchJson(`${API_BASE}/jobs/detect-duplicates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(jobData)
      });
    },
    async overrideDuplicate(jobId: string, reason?: string) {
      return safeFetchJson(`${API_BASE}/jobs/override-duplicate`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ jobId, reason })
      });
    },
    async mergeJobs(primaryJobId: string, secondaryJobId: string) {
      return safeFetchJson(`${API_BASE}/jobs/merge`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ primaryJobId, secondaryJobId })
      });
    },
    async bulkDelete(ids: string[]) {
      return safeFetchJson(`${API_BASE}/jobs/bulk-delete`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ ids })
      });
    },
    async bulkApprove(ids: string[]) {
      return safeFetchJson(`${API_BASE}/jobs/bulk-approve`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ ids })
      });
    },
    async bulkReject(ids: string[], reason?: string) {
      return safeFetchJson(`${API_BASE}/jobs/bulk-reject`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ ids, reason })
      });
    },
    async bulkUpdate(jobs: any[]) {
      return safeFetchJson(`${API_BASE}/jobs/bulk-update`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ jobs })
      });
    },
    async bulkAdd(jobs: any[], status: string = 'Approved') {
      return safeFetchJson(`${API_BASE}/jobs/bulk-add`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ jobs, status })
      });
    },
    async importBulk(jobs: any[]) {
      return safeFetchJson(`${API_BASE}/jobs/admin-import`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ jobs })
      });
    },
    async bulkDeleteDuplicates(ids: string[]) {
      return safeFetchJson(`${API_BASE}/jobs/bulk-delete-duplicates`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ ids })
      });
    },
    async keepOriginal(ids: string[]) {
      return safeFetchJson(`${API_BASE}/jobs/keep-original-delete-duplicates`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ ids })
      });
    },
    async keepOriginalDeleteDuplicates(ids: string[]) {
      return safeFetchJson(`${API_BASE}/jobs/keep-original-delete-duplicates`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ ids })
      });
    },
    async overwriteOriginal(ids: string[]) {
      return safeFetchJson(`${API_BASE}/jobs/overwrite-original`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ ids })
      });
    }
  },

  // --- APPLICATIONS ---
  applications: {
    async getAll(jobId?: string, applicantId?: string) {
      const params = new URLSearchParams();
      if (jobId) params.append('jobId', jobId);
      if (applicantId) params.append('applicantId', applicantId);
      return safeFetchJson(`${API_BASE}/applications?${params.toString()}`, {
        headers: getAuthHeader()
      });
    },
    async submit(data: any) {
      return safeFetchJson(`${API_BASE}/applications`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(data)
      });
    },
    async uploadCv(file: File): Promise<{ success: boolean; fileUrl?: string; fileName?: string; fileSize?: number; message?: string }> {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const base64 = reader.result as string;
            const data = await safeFetchJson(`${API_BASE}/applications/upload-cv`, {
              method: 'POST',
              headers: getAuthHeader(),
              body: JSON.stringify({
                fileName: file.name,
                fileType: file.type,
                fileBase64: base64
              })
            });
            resolve(data);
          } catch (err) {
            reject(err);
          }
        };
        reader.onerror = () => reject(new Error('Failed to read file from local system.'));
        reader.readAsDataURL(file);
      });
    },
    async updateStatus(id: string, status: string, notes?: string) {
      return safeFetchJson(`${API_BASE}/applications/${id}/status`, {
        method: 'PATCH',
        headers: getAuthHeader(),
        body: JSON.stringify({ status, notes })
      });
    }
  },

  // --- PRICING ---
  pricing: {
    async get() {
      return safeFetchJson(`${API_BASE}/pricing`, { cache: 'no-store' });
    },
    async calculateJob(options: any) {
      return safeFetchJson(`${API_BASE}/pricing/calculate-job`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(options)
      });
    },
    async calculateAd(options: any) {
      return safeFetchJson(`${API_BASE}/pricing/calculate-ad`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(options)
      });
    },
    async updateExpiryPercentReminders(data: { sms: number[]; email: number[]; whatsapp: number[] }) {
      return safeFetchJson<any>(`${API_BASE}/pricing/expiry-percent-reminders`, {
        method: 'PUT', headers: getAuthHeader(), body: JSON.stringify(data)
      });
    },
    async updateExpiryReminderProviders(providers: Record<string, string>) {
      return safeFetchJson<any>(`${API_BASE}/pricing/subscription-reminder-providers`, {
        method: 'PUT', headers: getAuthHeader(), body: JSON.stringify({ providers })
      });
    },
    async updateSmsJobBroadcastSettings(
      settings: boolean | {
        autoSendOnNewLiveJob: boolean;
        channels?: Array<'Email' | 'WhatsApp' | 'SMS'>;
        providers?: Record<string, string>;
        audiences?: string[];
        scheduleMode?: 'instant' | 'daily_slots' | 'interval';
        timezone?: string;
        dailyTimeSlots?: string[];
        intervalHours?: number;
        intervalStartTime?: string;
        onlySameDayJobs?: boolean;
        includePromoAds?: boolean;
        promoAdMode?: 'all_active' | 'selected';
        selectedAdIds?: string[];
        deliveryFormat?: 'combined' | 'separate';
        customMessage?: string;
        maxJobsPerMessage?: number;
        maxAdsPerMessage?: number;
      }
    ) {
      const payload = typeof settings === 'boolean' ? { autoSendOnNewLiveJob: settings } : settings;
      return safeFetchJson<any>(`${API_BASE}/pricing/sms-job-broadcast-settings`, {
        method: 'PUT', headers: getAuthHeader(), body: JSON.stringify(payload)
      });
    },
    async getSmsJobBroadcastState() {
      return safeFetchJson<any>(`${API_BASE}/pricing/sms-job-broadcast-settings/state`, {
        headers: getAuthHeader()
      });
    },
    async runSmsJobBroadcastNow() {
      return safeFetchJson<any>(`${API_BASE}/pricing/sms-job-broadcast-settings/run-now`, {
        method: 'POST', headers: getAuthHeader(), body: JSON.stringify({})
      });
    },
    async update(pricingData: any) {
      return safeFetchJson(`${API_BASE}/pricing`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(pricingData)
      });
    },
    async simulateReminder() {
      return safeFetchJson<any>(`${API_BASE}/pricing/reminders/simulate`, {
        method: 'POST', headers: getAuthHeader(), body: JSON.stringify({})
      });
    },
    async dispatchReminder(payload: {
      scope: 'early-access' | 'all-scheduled';
      customSubject?: string;
      customMessage?: string;
      channels?: { inApp?: boolean; email?: boolean; whatsapp?: boolean; sms?: boolean };
    }) {
      return safeFetchJson<{
        success: boolean;
        scope?: string;
        summary?: any;
        message?: string;
      }>(`${API_BASE}/pricing/reminders/dispatch`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(payload)
      });
    }
  },

  // --- APPLY SETTINGS ---
  applySettings: {
    async get() {
      return safeFetchJson(`${API_BASE}/apply-settings`);
    },
    async update(settingsData: any) {
      return safeFetchJson(`${API_BASE}/apply-settings`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(settingsData)
      });
    }
  },

  // --- SCRAPER ---
  scraper: {
    async getConfigs() {
      return safeFetchJson(`${API_BASE}/scraper/configs`, { headers: getAuthHeader() });
    },
    async saveConfigs(configs: any[]) {
      return safeFetchJson(`${API_BASE}/scraper/configs`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(configs)
      });
    },
    async run(options: any) {
      return safeFetchJson(`${API_BASE}/scraper/run`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(options)
      });
    },
    async getActiveRun() {
      return safeFetchJson(`${API_BASE}/scraper/active-run`, { headers: getAuthHeader() });
    },
    async pauseActiveRun() {
      return safeFetchJson(`${API_BASE}/scraper/active-run/pause`, {
        method: 'POST',
        headers: getAuthHeader()
      });
    },
    async resumeActiveRun() {
      return safeFetchJson(`${API_BASE}/scraper/active-run/resume`, {
        method: 'POST',
        headers: getAuthHeader()
      });
    },
    async stopActiveRun() {
      return safeFetchJson(`${API_BASE}/scraper/active-run/stop`, {
        method: 'POST',
        headers: getAuthHeader()
      });
    },
    async resetActiveRun() {
      return safeFetchJson(`${API_BASE}/scraper/active-run/reset`, {
        method: 'POST',
        headers: getAuthHeader()
      });
    },
    async getRuns() {
      return safeFetchJson(`${API_BASE}/scraper/runs`, { headers: getAuthHeader() });
    },
    async getRunsPage(offset = 0, limit = 50, cursor?: string) {
      const params = new URLSearchParams({ offset: String(offset), limit: String(limit) });
      if (cursor) params.set('cursor', cursor);
      return safeFetchJson(`${API_BASE}/scraper/runs/page?${params.toString()}`, { headers: getAuthHeader() });
    },
    async retrySources(sourceIds?: string[], retryAllFailed?: boolean) {
      return safeFetchJson(`${API_BASE}/scraper/retry-manual`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ sourceIds, retryAllFailed })
      });
    },
    async getGroups() {
      return safeFetchJson(`${API_BASE}/scraper/groups`, { headers: getAuthHeader() });
    },
    async createGroup(data: { name: string; description?: string; sourceIds?: string[] }) {
      return safeFetchJson(`${API_BASE}/scraper/groups`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(data)
      });
    },
    async updateGroup(id: string, updates: { name?: string; description?: string; sourceIds?: string[] }) {
      return safeFetchJson(`${API_BASE}/scraper/groups/${id}`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(updates)
      });
    },
    async deleteGroup(id: string) {
      return safeFetchJson(`${API_BASE}/scraper/groups/${id}`, {
        method: 'DELETE',
        headers: getAuthHeader()
      });
    },
    async addSourcesToGroup(id: string, sourceIds: string[]) {
      return safeFetchJson(`${API_BASE}/scraper/groups/${id}/add-sources`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ sourceIds })
      });
    },
    async removeSourcesFromGroup(id: string, sourceIds: string[]) {
      return safeFetchJson(`${API_BASE}/scraper/groups/${id}/remove-sources`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ sourceIds })
      });
    },
    async runGroup(id: string) {
      return safeFetchJson(`${API_BASE}/scraper/groups/${id}/run`, {
        method: 'POST',
        headers: getAuthHeader()
      });
    },
    async getSchedulerStatus() {
      return safeFetchJson(`${API_BASE}/scraper/scheduler-status`, { headers: getAuthHeader() });
    },
    async getSchedulerSettings() {
      return safeFetchJson(`${API_BASE}/scraper/scheduler-settings`, { headers: getAuthHeader() });
    },
    async saveSchedulerSettings(settings: any) {
      return safeFetchJson(`${API_BASE}/scraper/scheduler-settings`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(settings)
      });
    },
    async setSchedulerState(enabled: boolean) {
      return safeFetchJson(`${API_BASE}/scraper/scheduler-state`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ enabled })
      });
    },
    async schedulerTick() {
      return safeFetchJson(`${API_BASE}/scraper/scheduler-tick`, {
        method: 'POST',
        headers: getAuthHeader()
      });
    },
    async triggerSchedulerTick() {
      return safeFetchJson(`${API_BASE}/scraper/scheduler-tick`, {
        method: 'POST',
        headers: getAuthHeader()
      });
    },
    async parseUrl(dataOrUrl: { url: string; organization?: string; title?: string } | string, organization?: string, title?: string) {
      const payload = typeof dataOrUrl === 'string'
        ? { url: dataOrUrl, organization, title }
        : dataOrUrl;
      return safeFetchJson(`${API_BASE}/scraper/parse-url`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(payload)
      });
    }
  },

  // --- SEO ---
  seo: {
    async getConfig() {
      return safeFetchJson(`${API_BASE}/seo/config`);
    },
    async updateConfig(configData: any) {
      return safeFetchJson(`${API_BASE}/seo/config`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(configData)
      });
    }
  },

  // --- CURRENCY CONFIGURATION ---
  currency: {
    async getConfig() {
      return safeFetchJson<{
        success: boolean;
        isConfigured: boolean;
        config: any;
        message?: string;
      }>(`${API_BASE}/currency/config`);
    },
    async updateConfig(configData: any) {
      return safeFetchJson<{
        success: boolean;
        isConfigured: boolean;
        config: any;
        message?: string;
      }>(`${API_BASE}/currency/config`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(configData)
      });
    }
  },

  // --- EMPLOYER KYC VERIFICATION ---
  kyc: {
    async getAll() {
      return safeFetchJson(`${API_BASE}/kyc/requests`, { headers: getAuthHeader() });
    },
    async getMyRequest() {
      return safeFetchJson(`${API_BASE}/kyc/my-request`, { headers: getAuthHeader() });
    },
    async submitRequest(data: {
      companyName: string;
      contactPerson: string;
      phone: string;
      ntnOrTaxNumber: string;
      companyWebsite: string;
      secpRegistrationNumber?: string;
      officialDocUrl?: string;
    }) {
      return safeFetchJson(`${API_BASE}/kyc/requests`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(data)
      });
    },
    async updateRequest(id: string, updates: any) {
      return safeFetchJson(`${API_BASE}/kyc/requests/${id}`, {
        method: 'PATCH',
        headers: getAuthHeader(),
        body: JSON.stringify(updates)
      });
    },
    async importLegacy(requests: any[]) {
      return safeFetchJson(`${API_BASE}/kyc/requests/import`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ requests })
      });
    }
  },

  // --- BROADCAST CAMPAIGNS ---
  broadcasts: {
    async getCentralHistory(filters: { q?: string; source?: string; status?: string; from?: string; to?: string; limit?: number; page?: number } = {}) {
      const params = new URLSearchParams();
      if (filters.q) params.set('q', filters.q);
      if (filters.source) params.set('source', filters.source);
      if (filters.status) params.set('status', filters.status);
      if (filters.from) params.set('from', filters.from);
      if (filters.to) params.set('to', filters.to);
      params.set('limit', String(filters.limit || 25));
      params.set('page', String(filters.page || 1));
      return safeFetchJson<any>(`${API_BASE}/central-history?${params.toString()}`, { headers: getAuthHeader(), cache: 'no-store' });
    },
    async getAll() {
      return safeFetchJson<{ success: boolean; campaigns: BroadcastCampaign[]; message?: string }>(
        `${API_BASE}/broadcasts`,
        { headers: getAuthHeader() }
      );
    },
    async create(data: {
      title: string;
      channel: string;
      targetAudience: string;
      categoryFilter?: string;
      subject: string;
      messageBody: string;
      recipientsCount?: number;
      linkedAdId?: string;
    }) {
      return safeFetchJson<{ success: boolean; campaign?: BroadcastCampaign; message?: string }>(
        `${API_BASE}/broadcasts`,
        {
          method: 'POST',
          headers: getAuthHeader(),
          body: JSON.stringify(data)
        }
      );
    },
    async getTemplates() {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/templates`, { headers: getAuthHeader() });
    },
    async createTemplate(data: { name: string; channel: string; audience: string; subject: string; body: string }) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/templates`, {
        method: 'POST', headers: getAuthHeader(), body: JSON.stringify(data)
      });
    },
    async updateTemplate(templateId: string, data: { name: string; channel: string; audience: string; subject: string; body: string }) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/templates/${encodeURIComponent(templateId)}`, {
        method: 'PUT', headers: getAuthHeader(), body: JSON.stringify(data)
      });
    },
    async deleteTemplate(templateId: string) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/templates/${encodeURIComponent(templateId)}`, {
        method: 'DELETE', headers: getAuthHeader()
      });
    },
    async getAudienceGroups() {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/groups`, { headers: getAuthHeader() });
    },
    async createAudienceGroup(data: { name: string; targetAudience: string; filters: Record<string, any> }) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/groups`, {
        method: 'POST', headers: getAuthHeader(), body: JSON.stringify(data)
      });
    },
    async previewAudienceGroup(groupId: string) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/groups/${encodeURIComponent(groupId)}/preview`, { headers: getAuthHeader() });
    },
    async deleteAudienceGroup(groupId: string) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/groups/${encodeURIComponent(groupId)}`, {
        method: 'DELETE', headers: getAuthHeader()
      });
    },
    async getSmartNotificationSettings() {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/smart-notification-settings`, { headers: getAuthHeader() });
    },
    async updateSmartNotificationSettings(settings: { profileDelayHours: number; cvDelayHours: number }) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/smart-notification-settings`, { method: 'PUT', headers: getAuthHeader(), body: JSON.stringify(settings) });
    },
    async getSmartNotificationEvents() {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/smart-notification-events`, { headers: getAuthHeader() });
    },
    async retrySmartNotificationEvent(eventId: string) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/smart-notification-events/${encodeURIComponent(eventId)}/retry`, { method: 'POST', headers: getAuthHeader() });
    },
    async triggerUnifiedScheduleEvent(eventKey: string, context: Record<string, any> = {}) { return safeFetchJson<any>(`${API_BASE}/broadcasts/unified-schedules/trigger/${encodeURIComponent(eventKey)}`, { method: 'POST', headers: getAuthHeader(), body: JSON.stringify({ context }) }); },
    async previewUnifiedSchedule(payload: any) { return safeFetchJson<any>(`${API_BASE}/broadcasts/unified-schedules/preview`, { method: 'POST', headers: getAuthHeader(), body: JSON.stringify(payload) }); },
    async getUnifiedSchedules() { return safeFetchJson<any>(`${API_BASE}/broadcasts/unified-schedules`, { headers: getAuthHeader() }); },
    async getUnifiedScheduleDeliveries(id: string) { return safeFetchJson<any>(`${API_BASE}/broadcasts/unified-schedules/${encodeURIComponent(id)}/deliveries`, { headers: getAuthHeader() }); },
    async createUnifiedSchedule(payload: any) { return safeFetchJson<any>(`${API_BASE}/broadcasts/unified-schedules`, { method: 'POST', headers: getAuthHeader(), body: JSON.stringify(payload) }); },
    async updateUnifiedSchedule(id: string, payload: any) { return safeFetchJson<any>(`${API_BASE}/broadcasts/unified-schedules/${encodeURIComponent(id)}`, { method: 'PUT', headers: getAuthHeader(), body: JSON.stringify(payload) }); },
    async controlUnifiedSchedule(id: string, action: 'pause'|'resume'|'cancel'|'delete'|'run'|'retry-failed') { return safeFetchJson<any>(`${API_BASE}/broadcasts/unified-schedules/${encodeURIComponent(id)}/${action}`, { method: 'POST', headers: getAuthHeader() }); },
    async getSchedules() {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/schedules`, { headers: getAuthHeader() });
    },
    async scheduleCampaign(campaignId: string, scheduledAt: string, timezone = 'Asia/Karachi', options: { purpose?: string; mode?: 'manual' | 'automatic' | 'recurring'; recurrence?: 'once' | 'daily' | 'weekly' | 'monthly' | 'custom'; intervalMinutes?: number; eventDelayMinutes?: number } = {}) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/${encodeURIComponent(campaignId)}/schedule`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ scheduledAt, timezone, ...options })
      });
    },
    async rescheduleCampaign(campaignId: string, scheduledAt: string, timezone = 'Asia/Karachi') {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/${encodeURIComponent(campaignId)}/schedule`, {
        method: 'PATCH', headers: getAuthHeader(), body: JSON.stringify({ scheduledAt, timezone })
      });
    },
    async deleteSchedule(campaignId: string) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/${encodeURIComponent(campaignId)}/schedule`, { method: 'DELETE', headers: getAuthHeader() });
    },
    async updateScheduleState(campaignId: string, state: 'Paused' | 'Cancelled' | 'WaitingForProvider' | 'Scheduled') {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/${encodeURIComponent(campaignId)}/schedule-state`, {
        method: 'PATCH',
        headers: getAuthHeader(),
        body: JSON.stringify({ state })
      });
    },
    async getChannelReadiness() {
      return safeFetchJson<{
        success: boolean;
        flags?: any;
        channels?: {
          email: { ready: boolean; provider: string; reason?: string };
          whatsapp: { ready: boolean; provider: string; reason?: string };
          sms: { ready: boolean; provider: string; reason?: string };
        };
        message?: string;
      }>(`${API_BASE}/broadcasts/channel-readiness`, { headers: getAuthHeader() });
    },
    async prepareRecipients(campaignId: string, recipients: Array<{ subscriberId: string; recipientName?: string; channel: 'Email' | 'WhatsApp' | 'SMS'; contactMask?: string; customContact?: { phone?: string; email?: string; consentConfirmed: boolean } }>) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/${encodeURIComponent(campaignId)}/prepare-recipients`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ recipients })
      });
    },
    async dispatchCampaign(
      campaignId: string,
      options?: { retryFailedOnly?: boolean; resendAll?: boolean; resendOperationId?: string; selectedChannels?: Array<'Email' | 'WhatsApp' | 'SMS'>; providers?: { email?: string; whatsapp?: string; sms?: string }; limit?: number }
    ) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/${encodeURIComponent(campaignId)}/dispatch`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(options || {})
      });
    },
    async dispatchSingleRecipient(
      campaignId: string,
      subscriberId: string,
      options: { channel: 'Email' | 'WhatsApp' | 'SMS'; resend?: boolean; providers?: { email?: string; whatsapp?: string; sms?: string } }
    ) {
      return safeFetchJson<any>(
        `${API_BASE}/broadcasts/${encodeURIComponent(campaignId)}/recipients/${encodeURIComponent(subscriberId)}/dispatch`,
        {
          method: 'POST',
          headers: getAuthHeader(),
          body: JSON.stringify(options)
        }
      );
    },
    async getRecipientHistory(campaignId: string, page = 1, pageSize = 50, status = 'ALL') {
      return safeFetchJson<any>(
        `${API_BASE}/broadcasts/${encodeURIComponent(campaignId)}/recipients?page=${page}&pageSize=${pageSize}&status=${encodeURIComponent(status)}`,
        {
          headers: getAuthHeader()
        }
      );
    },
    async getRecipientSummary(campaignId: string) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/${encodeURIComponent(campaignId)}/recipient-summary`, {
        headers: getAuthHeader()
      });
    },
    async confirmAndroidAssistedWhatsAppSend(campaignId: string, subscriberId: string) {
      return safeFetchJson<any>(
        `${API_BASE}/broadcasts/${encodeURIComponent(campaignId)}/recipients/${encodeURIComponent(subscriberId)}/whatsapp-assisted-confirm`,
        {
          method: 'POST',
          headers: getAuthHeader(),
          body: JSON.stringify({})
        }
      );
    },
    async retryFailedRecipients(campaignId: string) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/${encodeURIComponent(campaignId)}/retry-failed`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({})
      });
    },
    async getTransactionalSettings() {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/transactional/settings`, { headers: getAuthHeader() });
    },
    async updateTransactionalSettings(config: any) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/transactional/settings`, { method: 'PUT', headers: getAuthHeader(), body: JSON.stringify({ config }) });
    },
    async sendTransactionalTest(data: { channel: 'Email' | 'WhatsApp' | 'SMS'; provider: string; recipient: string; message: string }) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/transactional/test`, { method: 'POST', headers: getAuthHeader(), body: JSON.stringify(data) });
    },
    async createTransactionalMessage(data: any) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/transactional/messages`, { method: 'POST', headers: getAuthHeader(), body: JSON.stringify(data) });
    },
    async getTransactionalMessages(limit = 100) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/transactional/messages?limit=${limit}`, { headers: getAuthHeader() });
    },
    async getTransactionalMessageReport(messageId: string) {
      return safeFetchJson<any>(`${API_BASE}/broadcasts/transactional/messages/${encodeURIComponent(messageId)}/report`, { headers: getAuthHeader() });
    },
    async importLegacy(campaigns: any[]) {
      return safeFetchJson<{
        success: boolean;
        imported?: number;
        duplicates?: number;
        failed?: number;
        totalProcessed?: number;
        eligibleCount?: number;
        syntheticSkipped?: number;
        importedIds?: string[];
        duplicateIds?: string[];
        failedItems?: Array<{ id?: string; title?: string; error: string }>;
        allEligibleSucceeded?: boolean;
        errors?: string[];
        message?: string;
      }>(`${API_BASE}/broadcasts/import-legacy`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ campaigns })
      });
    }
  },

  // --- TRANSACTIONS ---
  transactions: {
    async getAll(userId?: string) {
      const qs = userId ? `?userId=${userId}` : '';
      return safeFetchJson(`${API_BASE}/transactions${qs}`, {
        headers: getAuthHeader()
      });
    },
    async getProof(id: string) {
      return safeFetchJson<{ success: boolean; id?: string; proofScreenshotUrl?: string | null; message?: string }>(
        `${API_BASE}/transactions/${encodeURIComponent(id)}/proof`,
        {
          headers: getAuthHeader()
        }
      );
    },
    async submit(txData: any) {
      return safeFetchJson(`${API_BASE}/transactions`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(txData)
      });
    },
    async verify(id: string, action: 'approve' | 'reject', note?: string, reason?: string) {
      return safeFetchJson(`${API_BASE}/transactions/${id}/verify`, {
        method: 'PATCH',
        headers: getAuthHeader(),
        body: JSON.stringify({ action, note, reason })
      });
    },
    async resubmit(id: string, proof: {
      transactionId?: string;
      proofScreenshotUrl?: string;
      senderName?: string;
      senderPhoneOrAccount?: string;
      depositBankOrWalletName?: string;
      proofNote?: string;
      customFieldValues?: Record<string, string>;
    }) {
      return safeFetchJson(`${API_BASE}/transactions/${encodeURIComponent(id)}/resubmit`, {
        method: 'PATCH',
        headers: getAuthHeader(),
        body: JSON.stringify(proof)
      });
    }
  },

  // --- FEE LOGS (DURABLE) ---
  feeLogs: {
    async getAll() {
      return safeFetchJson<{ success: boolean; feeLogs: JobPostingFeeLog[]; message?: string }>(
        `${API_BASE}/fee-logs`,
        { headers: getAuthHeader() }
      );
    },
    async delete(id: string) {
      return safeFetchJson<{ success: boolean; message?: string; archivedId?: string }>(
        `${API_BASE}/fee-logs/${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
          headers: getAuthHeader()
        }
      );
    },
    async bulkDelete(logIds: string[]) {
      return safeFetchJson<{ success: boolean; archivedCount?: number; message?: string }>(
        `${API_BASE}/fee-logs/bulk-delete`,
        {
          method: 'POST',
          headers: getAuthHeader(),
          body: JSON.stringify({ logIds })
        }
      );
    },
    async importLegacy(records: any[]) {
      return safeFetchJson<{
        success: boolean;
        importedCount?: number;
        verifiedCount?: number;
        skippedCount?: number;
        records?: JobPostingFeeLog[];
        message?: string;
      }>(`${API_BASE}/fee-logs/import-legacy`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ records })
      });
    }
  },

  // --- SUBSCRIBERS (DURABLE) ---
  subscribers: {
    async getAll() {
      return safeFetchJson<{ success: boolean; subscribers: Subscriber[]; message?: string }>(
        `${API_BASE}/subscribers`,
        { headers: getAuthHeader() }
      );
    },
    async getById(id: string) {
      return safeFetchJson<{ success: boolean; subscriber?: Subscriber; message?: string }>(
        `${API_BASE}/subscribers/${encodeURIComponent(id)}`,
        { headers: getAuthHeader() }
      );
    },
    async createPending(data: {
      paymentTransactionId: string;
      name?: string;
      email?: string;
      phone?: string;
      whatsappEnabled?: boolean;
      senderPhoneOrAccount?: string;
    }) {
      return safeFetchJson<{ success: boolean; subscriber?: Subscriber; message?: string }>(
        `${API_BASE}/subscribers/pending`,
        {
          method: 'POST',
          headers: getAuthHeader(),
          body: JSON.stringify(data)
        }
      );
    },
    async create(subscriber: Partial<Subscriber>) {
      return safeFetchJson<{ success: boolean; subscriber?: Subscriber; message?: string }>(
        `${API_BASE}/subscribers`,
        {
          method: 'POST',
          headers: getAuthHeader(),
          body: JSON.stringify(subscriber)
        }
      );
    },
    async update(id: string, updates: Partial<Subscriber>) {
      return safeFetchJson<{ success: boolean; subscriber?: Subscriber; message?: string }>(
        `${API_BASE}/subscribers/${encodeURIComponent(id)}`,
        {
          method: 'PUT',
          headers: getAuthHeader(),
          body: JSON.stringify(updates)
        }
      );
    },
    async delete(id: string) {
      return safeFetchJson<{ success: boolean; deletedId?: string; message?: string }>(
        `${API_BASE}/subscribers/${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
          headers: getAuthHeader()
        }
      );
    },
    async bulkDelete(subscriberIds: string[]) {
      return safeFetchJson<{ success: boolean; deletedCount?: number; message?: string }>(
        `${API_BASE}/subscribers/bulk-delete`,
        {
          method: 'POST',
          headers: getAuthHeader(),
          body: JSON.stringify({ subscriberIds })
        }
      );
    },
    async importLegacy(records: any[]) {
      return safeFetchJson<{
        success: boolean;
        importedCount?: number;
        verifiedCount?: number;
        alreadyRepresentedCount?: number;
        skippedCount?: number;
        records?: Subscriber[];
        errors?: string[];
        message?: string;
      }>(`${API_BASE}/subscribers/import-legacy`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ records })
      });
    }
  },

  // --- PAYMENT SETTINGS ---
  paymentSettings: {
    async get() {
      return safeFetchJson<{
        success: boolean;
        configured: boolean;
        settings: any | null;
        message?: string;
      }>(`${API_BASE}/payment-settings`);
    },
    async update(settingsData: any) {
      return safeFetchJson<{
        success: boolean;
        configured: boolean;
        settings: any;
        message?: string;
      }>(`${API_BASE}/payment-settings`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(settingsData)
      });
    }
  },

  // --- ADVERTISEMENTS ---
  ads: {
    async getAll(status?: string, placement?: string) {
      const params = new URLSearchParams();
      if (status) params.append('status', status);
      if (placement) params.append('placement', placement);
      return safeFetchJson(`${API_BASE}/ads?${params.toString()}`, {
        // Account-scoped data must never be served from another user's cache.
        cache: 'no-store',
        headers: getAuthHeader()
      });
    },
    async create(adData: any) {
      return safeFetchJson(`${API_BASE}/ads`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(adData)
      });
    },
    async update(id: string, adData: any) {
      return safeFetchJson(`${API_BASE}/ads/${id}`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(adData)
      });
    },
    async review(id: string, action: 'approve' | 'refund', reason?: string) {
      return safeFetchJson(`${API_BASE}/ads/${encodeURIComponent(id)}/review`, {
        method: 'PATCH',
        headers: getAuthHeader(),
        body: JSON.stringify({ action, reason })
      });
    },
    async delete(id: string) {
      return safeFetchJson(`${API_BASE}/ads/${id}`, {
        method: 'DELETE',
        headers: getAuthHeader()
      });
    },
    async recordClick(id: string) {
      return safeFetchJson(`${API_BASE}/ads/${id}/click`, {
        method: 'POST',
        headers: getAuthHeader()
      });
    },
    async recordImpression(id: string) {
      try {
        await fetch(`${API_BASE}/ads/${id}/impression`, { method: 'POST' });
      } catch {}
    }
  },

  // --- AUDIT LOGS ---
  audit: {
    async getLogs() {
      return safeFetchJson(`${API_BASE}/audit-logs`, {
        headers: getAuthHeader()
      });
    },
    async addLog(payload: {
      action: string;
      target?: string;
      status?: 'Success' | 'Warning' | 'Error';
      details?: any;
      metadata?: Record<string, any>;
    }) {
      return safeFetchJson(`${API_BASE}/audit-logs`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(payload)
      });
    }
  },

  // ---USERS & ROLE MANAGEMENT ---
  users: {
    async getAll() {
      return safeFetchJson(`${API_BASE}/users`, {
        headers: getAuthHeader()
      });
    },
    async getProfile(userId: string) {
      return safeFetchJson(`${API_BASE}/users/${encodeURIComponent(userId)}`, {
        headers: getAuthHeader()
      });
    },
    async updateProfile(userId: string, updates: Record<string, any>) {
      return safeFetchJson(`${API_BASE}/users/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(updates)
      });
    },
    async consumeCvAction(action: 'pdf' | 'ats' | 'share', templateId: string) {
      return safeFetchJson(`${API_BASE}/users/cv/consume`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ action, templateId })
      });
    },
    async exportCv(format: 'pdf' | 'ats', cvData: Record<string, any>) {
      return safeFetchJson(`${API_BASE}/users/cv/export/${format}`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ cvData })
      });
    },
    async updateRenewalPreference(data: { enabled: boolean; packageId?: string; consent?: boolean; maxCycles?: number | null }) {
      return safeFetchJson(`${API_BASE}/users/subscription/renewal-preference`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(data)
      });
    },
    async updateRole(userId: string, role: string) {
      return safeFetchJson(`${getResolvedApiBase()}/auth/users/${encodeURIComponent(userId)}/role`, {
        method: 'PATCH',
        headers: getAuthHeader(),
        body: JSON.stringify({ role })
      });
    },
    async delete(userId: string) {
      return safeFetchJson(`${API_BASE}/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: getAuthHeader()
      });
    },
    async getSavedJobs() {
      return safeFetchJson(`${API_BASE}/users/saved-jobs`, {
        headers: getAuthHeader()
      });
    },
    async toggleSavedJob(job: Record<string, any>) {
      return safeFetchJson(`${API_BASE}/users/saved-jobs/toggle`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ job })
      });
    },
    async getJobAlerts() {
      return safeFetchJson(`${API_BASE}/users/job-alerts`, {
        headers: getAuthHeader()
      });
    },
    async createJobAlert(data: {
      keyword?: string;
      city?: string;
      jobType?: string;
      frequency?: string;
      email?: string;
    }) {
      return safeFetchJson(`${API_BASE}/users/job-alerts`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(data)
      });
    },
    async deleteJobAlert(id: string) {
      return safeFetchJson(`${API_BASE}/users/job-alerts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getAuthHeader()
      });
    },
    async getDocuments() {
      return safeFetchJson(`${API_BASE}/users/documents`, {
        headers: getAuthHeader()
      });
    },
    async addDocument(data: {
      title: string;
      type?: string;
      fileUrl: string;
      fileSize?: number;
      fileName?: string;
    }) {
      return safeFetchJson(`${API_BASE}/users/documents`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(data)
      });
    },
    async deleteDocument(id: string) {
      return safeFetchJson(`${API_BASE}/users/documents/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getAuthHeader()
      });
    }
  },

  // --- ADMIN SETTINGS & FLAGS ---
  admin: {
    async getFeatureFlags() {
      return safeFetchJson(`${API_BASE}/admin/feature-flags`, { headers: getAuthHeader() });
    },
    async updateFeatureFlags(flags: any) {
      return safeFetchJson(`${API_BASE}/admin/feature-flags`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(flags)
      });
    }
  },

  // --- LOCATION CATALOG & CITY/PROVINCE MANAGEMENT ---
  locations: {
    async getAll() {
      return safeFetchJson(`${API_BASE}/locations`);
    },
    async addCity(data: { cityName: string; provinceName: string; districts?: string[] }) {
      return safeFetchJson(`${API_BASE}/locations/cities`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(data)
      });
    },
    async updateCity(cityName: string, data: { newCityName: string; targetProvince: string; districts?: string[] }) {
      return safeFetchJson(`${API_BASE}/locations/cities/${encodeURIComponent(cityName)}`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(data)
      });
    },
    async getCityUsage(cityName: string) {
      return safeFetchJson(`${API_BASE}/locations/cities/${encodeURIComponent(cityName)}/usage`, {
        headers: getAuthHeader()
      });
    },
    async deleteCity(cityName: string) {
      return safeFetchJson(`${API_BASE}/locations/cities/${encodeURIComponent(cityName)}`, {
        method: 'DELETE',
        headers: getAuthHeader()
      });
    },
    async addProvince(provinceName: string) {
      return safeFetchJson(`${API_BASE}/locations/provinces`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ provinceName })
      });
    }
  },

  // --- UNIVERSAL JOB VISIBILITY & APPROVAL POLICIES ---
  jobsVisibility: {
    async getPolicies() {
      return safeFetchJson(`${API_BASE}/jobs-visibility/policies`, { headers: getAuthHeader() });
    },
    async savePolicy(policy: { source: string; fieldRules: Record<string, string>; sourceKey?: string }) {
      return safeFetchJson(`${API_BASE}/jobs-visibility/policies`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(policy)
      });
    },
    async updateJobVisibility(jobId: string, fieldVisibility: Record<string, string>) {
      return safeFetchJson(`${API_BASE}/jobs-visibility/jobs/${encodeURIComponent(jobId)}/visibility`, {
        method: 'PATCH',
        headers: getAuthHeader(),
        body: JSON.stringify({ fieldVisibility })
      });
    },
    async bulkUpdateVisibility(payload: { jobIds: string[]; fieldVisibility: Record<string, string>; selectedFields?: string[] }) {
      return safeFetchJson(`${API_BASE}/jobs-visibility/jobs/bulk-visibility`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(payload)
      });
    }
  },

  // --- NOTIFICATIONS ---
  notifications: {
    async getAll(params?: { type?: string; unreadOnly?: boolean }) {
      const queryObj: Record<string, string> = {};
      if (params?.type) queryObj.type = params.type;
      if (params?.unreadOnly !== undefined) queryObj.unreadOnly = String(params.unreadOnly);
      const qs = new URLSearchParams(queryObj).toString();
      return safeFetchJson(`${API_BASE}/notifications${qs ? `?${qs}` : ''}`, {
        headers: getAuthHeader()
      });
    },
    async getUnreadCount() {
      return safeFetchJson(`${API_BASE}/notifications/unread-count`, {
        headers: getAuthHeader()
      });
    },
    async markAsRead(id: string) {
      return safeFetchJson(`${API_BASE}/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
        headers: getAuthHeader()
      });
    },
    async markAllAsRead() {
      return safeFetchJson(`${API_BASE}/notifications/read-all`, {
        method: 'PATCH',
        headers: getAuthHeader()
      });
    }
  },

  // --- SETTINGS ---
  settings: {
    async getUserDashboardNavigation() {
      return safeFetchJson<{ success: boolean; config?: any; message?: string }>(`${API_BASE}/settings/user-dashboard-navigation`, {
        method: 'GET',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' }
      });
    },
    async updateUserDashboardNavigation(config: any) {
      return safeFetchJson<{ success: boolean; config?: any; message?: string }>(`${API_BASE}/settings/user-dashboard-navigation`, {
        method: 'PUT',
        cache: 'no-store',
        headers: { ...getAuthHeader(), 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' },
        body: JSON.stringify({ config })
      });
    },
    async getCommunication() {
      return safeFetchJson<{
        success: boolean;
        whatsAppSupportConfig?: any;
        channelAvailability?: { email: boolean; whatsapp: boolean; sms?: boolean };
        message?: string;
      }>(`${API_BASE}/settings/communication`, { headers: getAuthHeader() });
    },
    async updateCommunication(data: any) {
      return safeFetchJson(`${API_BASE}/settings/communication`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(data)
      });
    },
    async getCommunicationProviders() {
      return safeFetchJson<{
        success: boolean;
        config?: SafeCommunicationProviderConfig;
        message?: string;
      }>(`${API_BASE}/settings/communication/providers`, { headers: getAuthHeader() });
    },
    async updateCommunicationProviders(payload: UpdateCommunicationProviderPayload) {
      return safeFetchJson<{
        success: boolean;
        config?: SafeCommunicationProviderConfig;
        message?: string;
      }>(`${API_BASE}/settings/communication/providers`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(payload)
      });
    },
    async getCustomFormFields() {
      return safeFetchJson<{
        success: boolean;
        customFormFields?: CustomFormField[];
        message?: string;
      }>(`${API_BASE}/settings/custom-form-fields`);
    },
    async updateCustomFormFields(customFormFields: CustomFormField[]) {
      return safeFetchJson<{
        success: boolean;
        customFormFields?: CustomFormField[];
        message?: string;
      }>(`${API_BASE}/settings/custom-form-fields`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify({ customFormFields })
      });
    },
    async importLegacyCustomFormFields(customFormFields: CustomFormField[]) {
      return safeFetchJson<{
        success: boolean;
        saved?: boolean;
        customFormFields?: CustomFormField[];
        message?: string;
      }>(`${API_BASE}/settings/custom-form-fields/import-legacy`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ customFormFields })
      });
    }
  },

  communicationProviders: {
    async get() {
      return safeFetchJson<{
        success: boolean;
        config?: SafeCommunicationProviderConfig;
        message?: string;
      }>(`${API_BASE}/settings/communication/providers`, { headers: getAuthHeader() });
    },
    async update(payload: UpdateCommunicationProviderPayload) {
      return safeFetchJson<{
        success: boolean;
        config?: SafeCommunicationProviderConfig;
        message?: string;
      }>(`${API_BASE}/settings/communication/providers`, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify(payload)
      });
    },
    async test(payload: { channel: 'email' | 'whatsapp' | 'sms'; recipient: string }) {
      return safeFetchJson<{
        success: boolean;
        message?: string;
        auditPersisted?: boolean;
        auditWarning?: string;
      }>(`${API_BASE}/settings/communication/providers/test`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(payload)
      });
    },
    async logs(limit = 50) {
      const qs = new URLSearchParams({ limit: String(limit) }).toString();
      return safeFetchJson<{ success: boolean; logs?: Array<{ eventId: string; userId: string; featureId: string; channel: string; provider: string; status: string; attempts: number; lastAttemptAt: string }> }>(`${API_BASE}/settings/communication/providers/logs?${qs}`, { headers: getAuthHeader() });
    },
    async getWhatsAppQrStatus() {
      return safeFetchJson<{
        success: boolean;
        status?: 'disconnected' | 'connecting' | 'qr_pending' | 'connected' | 'error';
        qrDataUrl?: string | null;
        connectedNumber?: string | null;
        lastError?: string | null;
        qrUpdatedAt?: string | null;
        lastConnectedAt?: string | null;
        provider?: 'qr-gateway';
        message?: string;
      }>(`${API_BASE}/settings/communication/providers/whatsapp-qr/status`, {
        headers: getAuthHeader(),
        cache: 'no-store'
      });
    },
    async startWhatsAppQr() {
      return safeFetchJson<{
        success: boolean;
        status?: 'disconnected' | 'connecting' | 'qr_pending' | 'connected' | 'error';
        qrDataUrl?: string | null;
        connectedNumber?: string | null;
        lastError?: string | null;
        qrUpdatedAt?: string | null;
        lastConnectedAt?: string | null;
        provider?: 'qr-gateway';
        message?: string;
      }>(`${API_BASE}/settings/communication/providers/whatsapp-qr/start`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({})
      });
    },
    async disconnectWhatsAppQr(clearSession = false) {
      return safeFetchJson<{
        success: boolean;
        status?: 'disconnected' | 'connecting' | 'qr_pending' | 'connected' | 'error';
        qrDataUrl?: string | null;
        connectedNumber?: string | null;
        lastError?: string | null;
        qrUpdatedAt?: string | null;
        lastConnectedAt?: string | null;
        provider?: 'qr-gateway';
        message?: string;
      }>(`${API_BASE}/settings/communication/providers/whatsapp-qr/disconnect`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ clearSession })
      });
    },
    async getPhoneOtpPolicy() {
      return safeFetchJson<{ success: boolean; policy?: { mode: 'required' | 'optional' | 'disabled' }; message?: string }>(`${API_BASE}/settings/communication/providers/phone-otp-policy`, { headers: getAuthHeader() });
    },
    async updatePhoneOtpPolicy(mode: 'required' | 'optional' | 'disabled') {
      return safeFetchJson<{ success: boolean; policy?: { mode: 'required' | 'optional' | 'disabled' }; message?: string }>(`${API_BASE}/settings/communication/providers/phone-otp-policy`, {
        method: 'PUT', headers: getAuthHeader(), body: JSON.stringify({ mode })
      });
    },
    async getSmsPolicy() {
      return safeFetchJson<{ success: boolean; policy?: { enabled: boolean; dailyLimit: number; perMinuteLimit: number } }>(`${API_BASE}/settings/communication/providers/sms-policy`, { headers: getAuthHeader() });
    },
    async updateSmsPolicy(payload: { enabled: boolean; dailyLimit: number; perMinuteLimit: number }) {
      return safeFetchJson<{ success: boolean; policy?: { enabled: boolean; dailyLimit: number; perMinuteLimit: number }; message?: string }>(`${API_BASE}/settings/communication/providers/sms-policy`, {
        method: 'PUT', headers: getAuthHeader(), body: JSON.stringify(payload)
      });
    },
    async getSmsReport(days = 14) {
      const qs = new URLSearchParams({ days: String(days) }).toString();
      return safeFetchJson<{ success: boolean; report?: any }>(`${API_BASE}/settings/communication/providers/sms-policy/report?${qs}`, { headers: getAuthHeader() });
    },
    async getSmsOptOuts(limit = 100) {
      const qs = new URLSearchParams({ limit: String(limit) }).toString();
      return safeFetchJson<{ success: boolean; optOuts?: any[] }>(`${API_BASE}/settings/communication/providers/sms-policy/opt-outs?${qs}`, { headers: getAuthHeader() });
    },
    async getAndroidSmsHistory(limit = 100, status = '') {
      const qs = new URLSearchParams({ limit: String(limit), ...(status ? { status } : {}) }).toString();
      return safeFetchJson<{ success: boolean; items?: Array<{ id: string; recipientMasked: string; messagePreview: string; status: string; attempts: number; error: string; createdAt?: string | null; completedAt?: string | null; scheduledAt?: string | null; lastRetryAt?: string | null; providerMessageId?: string }> ; message?: string }>(`${API_BASE}/android-sim-gateway/history?${qs}`, { headers: getAuthHeader() });
    },
    async retryAndroidSms(id: string, confirmPossibleDuplicate = false) {
      return safeFetchJson<{ success: boolean; confirmationRequired?: boolean; message?: string }>(`${API_BASE}/android-sim-gateway/queue/${encodeURIComponent(id)}/retry-manual`, {
        method: 'POST', headers: getAuthHeader(), body: JSON.stringify({ confirmPossibleDuplicate })
      });
    },
    async completeAndroidSms(id: string, reason = 'Completed manually by administrator') {
      return safeFetchJson<{ success: boolean; message?: string }>(`${API_BASE}/android-sim-gateway/queue/${encodeURIComponent(id)}/complete`, {
        method: 'POST', headers: getAuthHeader(), body: JSON.stringify({ reason })
      });
    },
    async updateSmsOptOut(payload: { phone: string; active: boolean }) {
      return safeFetchJson<{ success: boolean; message?: string }>(`${API_BASE}/settings/communication/providers/sms-policy/opt-outs`, {
        method: 'POST', headers: getAuthHeader(), body: JSON.stringify(payload)
      });
    }
  },
  chat: {
    async getMyMessages() {
      return safeFetchJson(`${API_BASE}/chat`, { headers: getAuthHeader() });
    },
    async sendMessage(data: { id?: string; text: string; timestamp?: string; jobTitleRef?: string }) {
      return safeFetchJson(`${API_BASE}/chat`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(data)
      });
    },
    async adminGetAllMessages(limit?: number) {
      const qs = limit ? `?limit=${limit}` : '';
      return safeFetchJson(`${API_BASE}/chat/admin/all${qs}`, { headers: getAuthHeader() });
    },
    async adminSendReply(data: { userId: string; userName?: string; text: string; timestamp?: string; jobTitleRef?: string; id?: string }) {
      return safeFetchJson(`${API_BASE}/chat/admin/reply`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify(data)
      });
    },
    async importLegacy(messages: any[]) {
      return safeFetchJson(`${API_BASE}/chat/import-legacy`, {
        method: 'POST',
        headers: getAuthHeader(),
        body: JSON.stringify({ messages })
      });
    }
  }
};

export function setRuntimeBackendUrl(url: string): void {
  if (typeof window !== 'undefined') {
    if (url && url.trim()) {
      localStorage.setItem('hybrid_backend_api_url', url.trim());
    } else {
      localStorage.removeItem('hybrid_backend_api_url');
    }
  }
}

