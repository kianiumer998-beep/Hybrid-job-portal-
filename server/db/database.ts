import fs from 'fs';
import path from 'path';
import { INITIAL_PAYMENT_TRANSACTIONS } from '../../src/data/mockTransactions';
import { INITIAL_ADVERTISEMENTS, DEFAULT_AD_PRICING_CONFIG, DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG } from '../../src/types/ad';
import { DEFAULT_JOB_POSTING_PRICING_CONFIG, DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG } from '../../src/types/job';
import { DEFAULT_LANDING_PAGE_CONFIG, DEFAULT_CATEGORY_POSTING_FEES } from '../../src/types/landing';
import { INITIAL_SITE_SEO_CONFIG } from '../../src/data/mockAdminSuiteData';
import { ALL_VERIFIED_SCRAPER_PORTALS } from '../../src/data/allScraperPortals';

const DATA_DIR = path.resolve(process.cwd(), 'data');

function validJobDate(value: any): string | null {
  if (value === undefined || value === null || value === '') return null;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function firstValidJobDate(...values: any[]): string | null {
  for (const value of values) {
    const parsed = validJobDate(value);
    if (parsed) return parsed;
  }
  return null;
}

function ensureDir(dirPath: string) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function safeReadJson<T>(filename: string, fallback: T): T {
  ensureDir(DATA_DIR);
  const filePath = path.join(DATA_DIR, filename);
  if (!fs.existsSync(filePath)) {
    safeWriteJson(filename, fallback);
    return fallback;
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      if (!raw || !raw.trim()) {
        if (attempt < 3) {
          continue;
        }
        return fallback;
      }
      return JSON.parse(raw);
    } catch (err) {
      if (attempt < 3) {
        continue;
      }
      console.error(`[DB Error] Failed reading ${filename} after ${attempt + 1} attempts:`, err);
      return fallback;
    }
  }
  return fallback;
}

function safeWriteJson<T>(filename: string, data: T): void {
  ensureDir(DATA_DIR);
  const filePath = path.join(DATA_DIR, filename);
  const tempPath = `${filePath}.tmp.${Date.now()}_${process.pid}_${Math.random().toString(36).substring(2, 9)}`;
  try {
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tempPath, filePath);
  } catch (err) {
    console.error(`[DB Error] Failed atomic rename for ${filename}, attempting direct write:`, err);
    try {
      fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
    } catch (directErr) {
      console.error(`[DB Error] Direct write fallback also failed for ${filename}:`, directErr);
    }
    if (fs.existsSync(tempPath)) {
      try { fs.unlinkSync(tempPath); } catch {}
    }
  }
}

export function generateJobSlug(title: string, city?: string, id?: string): string {
  const cleanTitle = (title || 'job')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '');
  const cleanCity = city
    ? city.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '')
    : '';
  const cleanId = id ? id.replace(/[^a-z0-9]+/gi, '').slice(-8) : Math.random().toString(36).substring(2, 8);
  
  if (cleanCity) {
    return `${cleanTitle}-${cleanCity}-${cleanId}`;
  }
  return `${cleanTitle}-${cleanId}`;
}

// Initial Data Seeders
const DEFAULT_USERS: any[] = [];

const DEFAULT_APPLY_SETTINGS = {
  enableApplyButton: true,
  applyButtonText: 'Apply Now',
  applicationModalTitle: 'Submit Job Application',
  applicationInstructions: 'Complete the verified application details below. The hiring employer or department will review your credentials directly.',
  successMessage: 'Your application has been received successfully and forwarded to the hiring team!',
  loginRequiredMessage: 'Please sign in or register a free candidate account to track this application in your dashboard.',
  confirmationMessage: 'Are you sure you want to submit your verified application for this vacancy?',
  requireCv: true,
  requireCoverLetter: false,
  requirePhone: true,
  requireEmail: true,
  allowExternalApplication: true,
  externalApplicationWarning: 'Notice: You will be redirected to the official department/portal hiring page to submit your application directly.',
  expiredJobMessage: 'This employment opportunity has passed its application deadline and is no longer accepting new submissions.',
  applyButtonRequiresPremium: false,
  premiumPopupTitle: "Premium Access Required",
  premiumPopupMessage: "This feature requires a premium subscription.",
  premiumCtaText: "Upgrade to Premium",
  premiumFieldMessages: {},
  modalSettings: {},
  customQuestions: [
    {
      id: 'q-notice',
      question: 'What is your current notice period or earliest available joining date?',
      type: 'select',
      options: ['Immediate', '15 Days', '30 Days', '60 Days', 'Negotiable'],
      required: true
    },
    {
      id: 'q-salary-exp',
      question: 'What is your expected monthly salary / remuneration (in PKR or USD)?',
      type: 'text',
      required: false
    }
  ]
};

const DEFAULT_COMPREHENSIVE_PRICING = {
  currency: 'PKR',
  jobPosting: {
    standardFeePkr: 1000,
    urgentFeePkr: 500,
    featuredFeePkr: 1000,
    featuredTopFeePkr: 1500,
    futureJobFeePkr: 800,
    vipBundleFeePkr: 2500,
    freePostingAllowed: true,
    enableStandard: true,
    enableUrgent: true,
    enableFeatured: true,
    enableFeaturedTop: true,
    enableFutureJob: true,
    enableVipBundle: true,
    standardDurationDays: 30,
    urgentDurationDays: 15,
    featuredDurationDays: 30,
    featuredTopDurationDays: 30,
    futureJobDurationDays: 60,
    vipBundleDurationDays: 45,
    pinnedBadgeText: '📌 Pinned Top #1',
    featuredBadgeText: '⭐ Featured Placement',
    featuredDescription: 'Highlighted Featured placement on homepage & search results right after Pinned Top.',
    homepagePrioritySlotConfig: DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG,
    categoryPostingFees: DEFAULT_CATEGORY_POSTING_FEES,
    exemptUserEmails: [],
    isFreeAllPostings: false,
    globalDiscount: 0,
    extraWeekRate: 500
  },
  landingPageConfig: DEFAULT_LANDING_PAGE_CONFIG,
  advertisements: {
    bannerPerDayPkr: 1500,
    topBannerPerDayPkr: 3000,
    popupPerDayPkr: 4500,
    feedAdPerDayPkr: 2000,
    featuredEmployerPerMonthPkr: 25000,
    allowDiscounts: true,
    defaultDiscountPercent: 10,
    minCampaignDurationDays: 3,
    maxCampaignDurationDays: 90
  },
  subscriptions: {
    freeTierPrice: 0,
    proMonthlyPkr: 1200,
    vipMonthlyPkr: 3000,
    govtAlertsWeeklyPkr: 400
  },
  subscriptionPackages: [],
  cvBuilder: {
    standardPdfExportPkr: 0,
    premiumAiOptimizerPkr: 500,
    unlimitedTemplatesPkr: 1000
  },
  addons: {
    highlightColor: 1000,
    whatsappBlast: 3000,
    socialShare: 2000,
    extraWeekRate: 500
  },
  adPricingConfig: DEFAULT_AD_PRICING_CONFIG,
  campaignCustomizationConfig: DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG
};

export class Database {
  // --- JOBS ---
  static getJobs(): any[] {
    const list = safeReadJson<any[]>('jobs.json', []);
    // Ensure all jobs have slugs and array fields
    return (list || []).filter(Boolean).map((j) => {
      if (!j.slug) {
        j.slug = generateJobSlug(j.title, j.city, j.id);
      }
      if (!Array.isArray(j.tags)) {
        j.tags = typeof j.tags === 'string' ? j.tags.split(',').map((s: string) => s.trim()).filter(Boolean) : [];
      }
      if (!Array.isArray(j.requirements)) {
        j.requirements = typeof j.requirements === 'string' ? j.requirements.split('\n').map((s: string) => s.trim()).filter(Boolean) : [];
      }
      if (!Array.isArray(j.benefits)) {
        j.benefits = typeof j.benefits === 'string' ? j.benefits.split('\n').map((s: string) => s.trim()).filter(Boolean) : [];
      }
      return j;
    });
  }

  static saveJobs(jobs: any[]): void {
    safeWriteJson('jobs.json', jobs);
  }

  static getJobById(id: string): any | null {
    const jobs = this.getJobs();
    return jobs.find((j) => j.id === id) || null;
  }

  static getJobBySlug(slug: string): any | null {
    const jobs = this.getJobs();
    return jobs.find((j) => j.slug === slug || j.id === slug) || null;
  }

  static addJob(job: any): any {
    const jobs = this.getJobs();
    const existingIdx = job.id ? jobs.findIndex((j) => j.id === job.id) : -1;
    if (existingIdx !== -1) {
      jobs[existingIdx] = {
        ...jobs[existingIdx],
        ...job,
        status: job.status || 'Approved',
        updatedAt: new Date().toISOString()
      };
      if (jobs[existingIdx].status === 'Approved') {
        const publishAt = firstValidJobDate(
          job.approvedAt, job.verifiedDate, job.publishedAt,
          jobs[existingIdx].approvedAt, jobs[existingIdx].verifiedDate, jobs[existingIdx].publishedAt
        ) || new Date().toISOString();
        jobs[existingIdx].approvedAt = validJobDate(job.approvedAt) || validJobDate(jobs[existingIdx].approvedAt) || publishAt;
        jobs[existingIdx].verifiedDate = validJobDate(job.verifiedDate) || validJobDate(jobs[existingIdx].verifiedDate) || publishAt;
        jobs[existingIdx].publishedAt = validJobDate(job.publishedAt) || validJobDate(jobs[existingIdx].publishedAt) || publishAt;
      }
      this.saveJobs(jobs);
      return jobs[existingIdx];
    }

    const newJob = {
      ...job,
      id: job.id || `job-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      slug: job.slug || generateJobSlug(job.title, job.city, job.id),
      postedAt: job.postedAt || 'Just now',
      status: job.status || 'Approved',
      applicationsCount: job.applicationsCount || 0,
      createdAt: validJobDate(job.createdAt) || new Date().toISOString()
    };
    if (newJob.status === 'Approved') {
      const publishAt = firstValidJobDate(newJob.approvedAt, newJob.verifiedDate, newJob.publishedAt) || new Date().toISOString();
      newJob.approvedAt = validJobDate(newJob.approvedAt) || publishAt;
      newJob.verifiedDate = validJobDate(newJob.verifiedDate) || publishAt;
      newJob.publishedAt = validJobDate(newJob.publishedAt) || publishAt;
    }
    jobs.unshift(newJob);
    this.saveJobs(jobs);
    return newJob;
  }

  static addJobsBatch(newJobs: any[], autoApprove: boolean = true): { inserted: number; updated: number; total: number } {
    if (!Array.isArray(newJobs) || newJobs.length === 0) {
      return { inserted: 0, updated: 0, total: this.getJobs().length };
    }

    const jobs = this.getJobs();
    const indexMap = new Map<string, number>();
    jobs.forEach((j, idx) => {
      if (j.id) indexMap.set(j.id, idx);
    });

    let inserted = 0;
    let updated = 0;
    const toPrepend: any[] = [];

    for (const item of newJobs) {
      if (!item || !item.title) continue;

      const targetId = item.id;
      if (targetId && indexMap.has(targetId)) {
        const existingIdx = indexMap.get(targetId)!;
        jobs[existingIdx] = {
          ...jobs[existingIdx],
          ...item,
          status: autoApprove ? 'Approved' : (item.status || 'Approved'),
          updatedAt: new Date().toISOString()
        };
        if (jobs[existingIdx].status === 'Approved') {
          const publishAt = firstValidJobDate(
            item.approvedAt, item.verifiedDate, item.publishedAt,
            jobs[existingIdx].approvedAt, jobs[existingIdx].verifiedDate, jobs[existingIdx].publishedAt
          ) || new Date().toISOString();
          jobs[existingIdx].approvedAt = validJobDate(item.approvedAt) || validJobDate(jobs[existingIdx].approvedAt) || publishAt;
          jobs[existingIdx].verifiedDate = validJobDate(item.verifiedDate) || validJobDate(jobs[existingIdx].verifiedDate) || publishAt;
          jobs[existingIdx].publishedAt = validJobDate(item.publishedAt) || validJobDate(jobs[existingIdx].publishedAt) || publishAt;
        }
        updated++;
      } else {
        const freshJob = {
          ...item,
          id: targetId || `job-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          slug: item.slug || generateJobSlug(item.title, item.city, targetId),
          postedAt: item.postedAt || 'Just now',
          status: autoApprove ? 'Approved' : (item.status || 'Approved'),
          applicationsCount: item.applicationsCount || 0,
          createdAt: validJobDate(item.createdAt) || new Date().toISOString()
        };
        if (freshJob.status === 'Approved') {
          const publishAt = firstValidJobDate(freshJob.approvedAt, freshJob.verifiedDate, freshJob.publishedAt) || new Date().toISOString();
          freshJob.approvedAt = validJobDate(freshJob.approvedAt) || publishAt;
          freshJob.verifiedDate = validJobDate(freshJob.verifiedDate) || publishAt;
          freshJob.publishedAt = validJobDate(freshJob.publishedAt) || publishAt;
        }
        toPrepend.push(freshJob);
        indexMap.set(freshJob.id, -1);
        inserted++;
      }
    }

    const combined = [...toPrepend, ...jobs];
    this.saveJobs(combined);
    return { inserted, updated, total: combined.length };
  }

  static addPendingJobsBatch(newPending: any[]): { inserted: number; updated: number; total: number } {
    if (!Array.isArray(newPending) || newPending.length === 0) {
      return { inserted: 0, updated: 0, total: this.getPendingJobs().length };
    }

    const pending = this.getPendingJobs();
    const indexMap = new Map<string, number>();
    pending.forEach((p, idx) => {
      if (p.id) indexMap.set(p.id, idx);
    });

    let inserted = 0;
    let updated = 0;
    const toPrepend: any[] = [];

    for (const item of newPending) {
      if (!item || !item.title) continue;

      const targetId = item.id;
      if (targetId && indexMap.has(targetId)) {
        const existingIdx = indexMap.get(targetId)!;
        pending[existingIdx] = {
          ...pending[existingIdx],
          ...item,
          status: 'Pending',
          updatedAt: new Date().toISOString()
        };
        updated++;
      } else {
        const freshJob = {
          ...item,
          id: targetId || `pending-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          slug: item.slug || generateJobSlug(item.title, item.city, targetId),
          status: 'Pending',
          postedAt: item.postedAt || 'Just now',
          createdAt: item.createdAt || new Date().toISOString()
        };
        toPrepend.push(freshJob);
        indexMap.set(freshJob.id, -1);
        inserted++;
      }
    }

    const combined = [...toPrepend, ...pending];
    this.savePendingJobs(combined);
    return { inserted, updated, total: combined.length };
  }

  static updateJob(id: string, updates: any): any | null {
    const jobs = this.getJobs();
    const idx = jobs.findIndex((j) => j.id === id);
    if (idx === -1) return null;
    jobs[idx] = { ...jobs[idx], ...updates, updatedAt: new Date().toISOString() };
    this.saveJobs(jobs);
    return jobs[idx];
  }

  static deleteJob(id: string): boolean {
    const jobs = this.getJobs();
    const filtered = jobs.filter((j) => j.id !== id);
    let deleted = filtered.length !== jobs.length;
    if (deleted) {
      this.saveJobs(filtered);
    }
    // Also remove from pending if exists
    const pending = this.getPendingJobs();
    const filteredPending = pending.filter((p) => p.id !== id);
    if (filteredPending.length !== pending.length) {
      this.savePendingJobs(filteredPending);
      deleted = true;
    }
    return deleted;
  }

  // --- PENDING JOBS ---
  static getPendingJobs(): any[] {
    const list = safeReadJson<any[]>('pending_jobs.json', []);
    return (list || []).filter(Boolean).map((j) => {
      if (!Array.isArray(j.tags)) {
        j.tags = typeof j.tags === 'string' ? j.tags.split(',').map((s: string) => s.trim()).filter(Boolean) : [];
      }
      if (!Array.isArray(j.requirements)) {
        j.requirements = typeof j.requirements === 'string' ? j.requirements.split('\n').map((s: string) => s.trim()).filter(Boolean) : [];
      }
      if (!Array.isArray(j.benefits)) {
        j.benefits = typeof j.benefits === 'string' ? j.benefits.split('\n').map((s: string) => s.trim()).filter(Boolean) : [];
      }
      return j;
    });
  }

  static savePendingJobs(jobs: any[]): void {
    safeWriteJson('pending_jobs.json', jobs);
  }

  static addPendingJob(job: any): any {
    const pending = this.getPendingJobs();
    const existingIdx = job.id ? pending.findIndex((j) => j.id === job.id) : -1;
    if (existingIdx !== -1) {
      pending[existingIdx] = {
        ...pending[existingIdx],
        ...job,
        status: 'Pending',
        updatedAt: new Date().toISOString()
      };
      this.savePendingJobs(pending);
      return pending[existingIdx];
    }

    const newJob = {
      ...job,
      id: job.id || `pending-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      slug: job.slug || generateJobSlug(job.title, job.city, job.id),
      status: 'Pending',
      postedAt: job.postedAt || 'Just now',
      createdAt: job.createdAt || new Date().toISOString()
    };
    pending.unshift(newJob);
    this.savePendingJobs(pending);
    return newJob;
  }

  static approvePendingJob(id: string): any | null {
    const pending = this.getPendingJobs();
    const jobToApprove = pending.find((j) => j.id === id);
    if (!jobToApprove) return null;

    const remainingPending = pending.filter((j) => j.id !== id);
    this.savePendingJobs(remainingPending);

    const approvedAt = new Date().toISOString();
    jobToApprove.status = 'Approved';
    jobToApprove.approvedAt = approvedAt;
    jobToApprove.verifiedDate = approvedAt;
    jobToApprove.publishedAt = approvedAt;
    return this.addJob(jobToApprove);
  }

  static rejectPendingJob(id: string, reason?: string): boolean {
    const pending = this.getPendingJobs();
    const idx = pending.findIndex((j) => j.id === id);
    if (idx === -1) return false;
    pending[idx].status = 'Rejected';
    pending[idx].rejectionReason = reason || 'Rejected by administrator';
    this.savePendingJobs(pending);
    return true;
  }

  // --- USERS ---
  static getUsers(): any[] {
    return safeReadJson<any[]>('users.json', DEFAULT_USERS);
  }

  static saveUsers(users: any[]): void {
    safeWriteJson('users.json', users);
  }

  static getUserById(id: string): any | null {
    const users = this.getUsers();
    return users.find((u) => u.id === id) || null;
  }

  static getUserByEmail(email: string): any | null {
    const users = this.getUsers();
    return users.find((u) => u.email?.toLowerCase() === email.toLowerCase()) || null;
  }

  static addUser(user: any): any {
    const users = this.getUsers();
    const newUser = {
      ...user,
      id: user.id || `user-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      createdAt: new Date().toISOString()
    };
    users.unshift(newUser);
    this.saveUsers(users);
    return newUser;
  }

  static updateUser(id: string, updates: any): any | null {
    const users = this.getUsers();
    const idx = users.findIndex((u) => u.id === id);
    if (idx === -1) return null;
    users[idx] = { ...users[idx], ...updates, updatedAt: new Date().toISOString() };
    this.saveUsers(users);
    return users[idx];
  }

  static deleteUser(id: string): boolean {
    const users = this.getUsers();
    const filtered = users.filter((u) => u.id !== id);
    if (filtered.length === users.length) return false;
    this.saveUsers(filtered);
    return true;
  }

  // --- APPLICATIONS ---
  static getApplications(): any[] {
    return safeReadJson<any[]>('applications.json', [
      {
        id: 'app-demo-1',
        jobId: 'job-1',
        jobTitle: 'Senior React & Node.js Engineer',
        companyName: 'Vercel Remote Tech',
        applicantId: 'user-demo-1',
        applicantName: 'Ali Raza',
        applicantEmail: 'ali.raza@example.com',
        applicantPhone: '+92 300 1122334',
        appliedAt: new Date().toISOString(),
        status: 'Applied',
        paymentStatus: 'Subscription Paid',
        coverLetter: 'I have 5 years experience with React, TypeScript and Node.js microservices.',
        answers: {
          'q-notice': '15 Days',
          'q-salary-exp': 'PKR 450,000 / month'
        }
      }
    ]);
  }

  static saveApplications(apps: any[]): void {
    safeWriteJson('applications.json', apps);
  }

  static addApplication(app: any): any {
    const apps = this.getApplications();
    const newApp = {
      ...app,
      id: app.id || `app-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      appliedAt: new Date().toISOString(),
      status: app.status || 'Applied'
    };
    apps.unshift(newApp);
    this.saveApplications(apps);
    return newApp;
  }

  // --- TRANSACTIONS ---
  static getTransactions(): any[] {
    return safeReadJson<any[]>('transactions.json', INITIAL_PAYMENT_TRANSACTIONS);
  }

  static saveTransactions(txs: any[]): void {
    safeWriteJson('transactions.json', txs);
  }

  static addTransaction(tx: any): any {
    const txs = this.getTransactions();
    const newTx = {
      ...tx,
      id: tx.id || `tx-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      dateTime: tx.dateTime || new Date().toISOString().replace('T', ' ').substring(0, 16)
    };
    txs.unshift(newTx);
    this.saveTransactions(txs);
    return newTx;
  }

  // --- ADVERTISEMENTS ---
  static getAds(): any[] {
    return safeReadJson<any[]>('ads.json', INITIAL_ADVERTISEMENTS);
  }

  // Read only an existing persisted file for one-time migration; never create or seed it.
  static getPersistedAdsForMigration(): any[] {
    const filePath = path.join(DATA_DIR, 'ads.json');
    if (!fs.existsSync(filePath)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      if (!Array.isArray(parsed)) return [];
      const seededIds = new Set((INITIAL_ADVERTISEMENTS || []).map((ad: any) => String(ad?.id || '')));
      return parsed.filter((ad: any) => ad && !seededIds.has(String(ad.id || '')));
    } catch (err) {
      console.error('[Ads Migration] Existing ads.json could not be parsed; migration skipped.', err);
      return [];
    }
  }

  static saveAds(ads: any[]): void {
    safeWriteJson('ads.json', ads);
  }

  // --- PRICING ---
  static getPricing(): any {
    const stored = safeReadJson<any>('pricing_config.json', DEFAULT_COMPREHENSIVE_PRICING);
    return {
      ...DEFAULT_COMPREHENSIVE_PRICING,
      ...(stored || {}),
      jobPosting: {
        ...DEFAULT_JOB_POSTING_PRICING_CONFIG,
        ...(stored?.jobPosting || {}),
        homepagePrioritySlotConfig: {
          ...DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG,
          ...(stored?.jobPosting?.homepagePrioritySlotConfig || {}),
          vip: {
            ...DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG.vip,
            ...(stored?.jobPosting?.homepagePrioritySlotConfig?.vip || {})
          },
          pinned: {
            ...DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG.pinned,
            ...(stored?.jobPosting?.homepagePrioritySlotConfig?.pinned || {})
          },
          featured: {
            ...DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG.featured,
            ...(stored?.jobPosting?.homepagePrioritySlotConfig?.featured || {})
          },
          urgent: {
            ...DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG.urgent,
            ...(stored?.jobPosting?.homepagePrioritySlotConfig?.urgent || {})
          },
          future: {
            ...(DEFAULT_HOMEPAGE_PRIORITY_SLOT_CONFIG.future || { enabled: true, maxSlots: 4, rotateOrder: 'sequential' }),
            ...(stored?.jobPosting?.homepagePrioritySlotConfig?.future || {})
          }
        },
        categoryPostingFees: Array.isArray(stored?.jobPosting?.categoryPostingFees)
          ? stored.jobPosting.categoryPostingFees
          : (Array.isArray(stored?.landingPageConfig?.categoryPostingFees)
            ? stored.landingPageConfig.categoryPostingFees
            : DEFAULT_CATEGORY_POSTING_FEES),
        exemptUserEmails: Array.isArray(stored?.jobPosting?.exemptUserEmails)
          ? stored.jobPosting.exemptUserEmails
          : (Array.isArray(stored?.landingPageConfig?.exemptUserEmails)
            ? stored.landingPageConfig.exemptUserEmails
            : []),
        isFreeAllPostings: Boolean(stored?.jobPosting?.isFreeAllPostings),
        globalDiscount: Number(stored?.jobPosting?.globalDiscount || 0),
        extraWeekRate: Number(stored?.jobPosting?.extraWeekRate ?? 500)
      },
      addons: {
        highlightColor: 1000,
        whatsappBlast: 3000,
        socialShare: 2000,
        extraWeekRate: 500,
        ...(stored?.addons || {})
      },
      subscriptionPackages: Array.isArray(stored?.subscriptionPackages)
        ? stored.subscriptionPackages
        : DEFAULT_COMPREHENSIVE_PRICING.subscriptionPackages,
      adPricingConfig: {
        ...DEFAULT_AD_PRICING_CONFIG,
        ...(stored?.adPricingConfig || {}),
        placementMultipliers: {
          ...DEFAULT_AD_PRICING_CONFIG.placementMultipliers,
          ...(stored?.adPricingConfig?.placementMultipliers || {})
        },
        pageMultipliers: {
          ...DEFAULT_AD_PRICING_CONFIG.pageMultipliers,
          ...(stored?.adPricingConfig?.pageMultipliers || {})
        }
      },
      campaignCustomizationConfig: {
        ...DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG,
        ...(stored?.campaignCustomizationConfig || {}),
        portalPages: Array.isArray(stored?.campaignCustomizationConfig?.portalPages)
          ? stored.campaignCustomizationConfig.portalPages
          : DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG.portalPages,
        durationPresets: Array.isArray(stored?.campaignCustomizationConfig?.durationPresets)
          ? stored.campaignCustomizationConfig.durationPresets
          : DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG.durationPresets,
        placementOptions: Array.isArray(stored?.campaignCustomizationConfig?.placementOptions)
          ? stored.campaignCustomizationConfig.placementOptions
          : DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG.placementOptions
      },
      landingPageConfig: {
        ...DEFAULT_LANDING_PAGE_CONFIG,
        ...(stored?.landingPageConfig || {}),
        hero: {
          ...DEFAULT_LANDING_PAGE_CONFIG.hero,
          ...(stored?.landingPageConfig?.hero || {})
        },
        sections: Array.isArray(stored?.landingPageConfig?.sections)
          ? stored.landingPageConfig.sections
          : DEFAULT_LANDING_PAGE_CONFIG.sections,
        customCards: Array.isArray(stored?.landingPageConfig?.customCards)
          ? stored.landingPageConfig.customCards
          : DEFAULT_LANDING_PAGE_CONFIG.customCards,
        jobCardDesign: {
          ...DEFAULT_LANDING_PAGE_CONFIG.jobCardDesign,
          ...(stored?.landingPageConfig?.jobCardDesign || {}),
          theme: {
            ...DEFAULT_LANDING_PAGE_CONFIG.jobCardDesign.theme,
            ...(stored?.landingPageConfig?.jobCardDesign?.theme || {})
          },
          visibility: {
            ...DEFAULT_LANDING_PAGE_CONFIG.jobCardDesign.visibility,
            ...(stored?.landingPageConfig?.jobCardDesign?.visibility || {})
          },
          labels: {
            ...DEFAULT_LANDING_PAGE_CONFIG.jobCardDesign.labels,
            ...(stored?.landingPageConfig?.jobCardDesign?.labels || {})
          },
          limits: {
            ...DEFAULT_LANDING_PAGE_CONFIG.jobCardDesign.limits,
            ...(stored?.landingPageConfig?.jobCardDesign?.limits || {})
          }
        }
      }
    };
  }

  static savePricing(pricing: any): void {
    safeWriteJson('pricing_config.json', pricing);
  }

  // --- APPLY SETTINGS ---
  static getApplySettings(): any {
    return safeReadJson<any>('apply_settings.json', DEFAULT_APPLY_SETTINGS);
  }

  static saveApplySettings(settings: any): void {
    safeWriteJson('apply_settings.json', settings);
  }

  // --- SCRAPER SOURCES & RUNS ---
  static getScraperSources(): any[] {
    const raw = safeReadJson<any[]>('scraper_sources.json', ALL_VERIFIED_SCRAPER_PORTALS);
    return (raw || []).map(s => ({
      ...s,
      url: s.url || s.portalUrl || s.pdfUrl || '',
      portalUrl: s.portalUrl || s.url || ''
    }));
  }

  static saveScraperSources(sources: any[]): void {
    safeWriteJson('scraper_sources.json', sources);
  }

  static getScraperRuns(): any[] {
    return safeReadJson<any[]>('scraper_runs.json', []);
  }

  static addScraperRun(run: any): any {
    const runs = this.getScraperRuns();
    const newRun = {
      ...run,
      id: run.id || `run-${Date.now()}`,
      timestamp: new Date().toISOString()
    };
    runs.unshift(newRun);
    safeWriteJson('scraper_runs.json', runs);
    return newRun;
  }

  // --- AUDIT LOGS ---
  static getAuditLogs(): any[] {
    return safeReadJson<any[]>('audit_logs.json', [
      {
        id: 'audit-init-1',
        timestamp: new Date().toISOString(),
        user: 'System Admin',
        role: 'Super Admin',
        action: 'System Bootstrapped',
        target: 'Hybrid Job Portal Database Engine',
        status: 'Success'
      }
    ]);
  }

  static addAuditLog(entry: any): void {
    const logs = this.getAuditLogs();
    logs.unshift({
      id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...entry
    });
    // Keep max 500 logs in memory/disk
    if (logs.length > 500) logs.length = 500;
    safeWriteJson('audit_logs.json', logs);
  }

  // --- SEO CONFIG ---
  static getSeoConfig(): any {
    return {
      ...INITIAL_SITE_SEO_CONFIG,
      metaKeywords: [...INITIAL_SITE_SEO_CONFIG.metaKeywords],
      announcementBanner: { ...INITIAL_SITE_SEO_CONFIG.announcementBanner }
    };
  }

  static saveSeoConfig(_config: any): void {
    throw new Error('Deprecated: SEO configuration must be persisted via SeoRepository in MongoDB, not data/seo_config.json.');
  }

  // --- USER SAVED JOBS ---
  static getSavedJobs(userId: string): any[] {
    const all = safeReadJson<Record<string, any[]>>('saved_jobs.json', {});
    return all[userId] || [];
  }

  static toggleSavedJob(userId: string, job: any): { saved: boolean; count: number } {
    const all = safeReadJson<Record<string, any[]>>('saved_jobs.json', {});
    let userSaved = all[userId] || [];
    const existsIndex = userSaved.findIndex(j => j.id === job.id);
    let saved = false;
    if (existsIndex >= 0) {
      userSaved.splice(existsIndex, 1);
      saved = false;
    } else {
      userSaved.unshift(job);
      saved = true;
    }
    all[userId] = userSaved;
    safeWriteJson('saved_jobs.json', all);
    return { saved, count: userSaved.length };
  }

  // --- USER JOB ALERTS ---
  static getJobAlerts(userId: string): any[] {
    const all = safeReadJson<Record<string, any[]>>('job_alerts.json', {});
    return all[userId] || [];
  }

  static addJobAlert(alertOrUserId: any, alertData?: any): any {
    const all = safeReadJson<Record<string, any[]>>('job_alerts.json', {});
    const alert = alertData ? { ...alertData, userId: alertOrUserId } : alertOrUserId;
    const userId = alert.userId || 'guest';
    const userAlerts = all[userId] || [];
    const newAlert = {
      id: alert.id || `alert-${Date.now()}`,
      createdAt: new Date().toISOString(),
      ...alert
    };
    userAlerts.unshift(newAlert);
    all[userId] = userAlerts;
    safeWriteJson('job_alerts.json', all);
    return newAlert;
  }

  static deleteJobAlert(alertId: string, userId?: string): boolean {
    const all = safeReadJson<Record<string, any[]>>('job_alerts.json', {});
    if (userId && all[userId]) {
      const initialLen = all[userId].length;
      all[userId] = all[userId].filter(a => a.id !== alertId);
      safeWriteJson('job_alerts.json', all);
      return all[userId].length !== initialLen;
    }
    let found = false;
    for (const uId of Object.keys(all)) {
      const initialLen = all[uId].length;
      all[uId] = all[uId].filter(a => a.id !== alertId);
      if (all[uId].length !== initialLen) found = true;
    }
    if (found) safeWriteJson('job_alerts.json', all);
    return found;
  }

  // --- USER DOCUMENTS ---
  static getUserDocuments(userId: string): any[] {
    const all = safeReadJson<Record<string, any[]>>('user_documents.json', {});
    return all[userId] || [];
  }

  static addUserDocument(docOrUserId: any, docData?: any): any {
    const all = safeReadJson<Record<string, any[]>>('user_documents.json', {});
    const doc = docData ? { ...docData, userId: docOrUserId } : docOrUserId;
    const userId = doc.userId || 'guest';
    const userDocs = all[userId] || [];
    const newDoc = {
      id: doc.id || `doc-${Date.now()}`,
      uploadedAt: new Date().toISOString(),
      ...doc
    };
    userDocs.unshift(newDoc);
    all[userId] = userDocs;
    safeWriteJson('user_documents.json', all);
    return newDoc;
  }

  static deleteUserDocument(docId: string, userId?: string): boolean {
    const all = safeReadJson<Record<string, any[]>>('user_documents.json', {});
    if (userId && all[userId]) {
      const initialLen = all[userId].length;
      all[userId] = all[userId].filter(d => d.id !== docId);
      safeWriteJson('user_documents.json', all);
      return all[userId].length !== initialLen;
    }
    let found = false;
    for (const uId of Object.keys(all)) {
      const initialLen = all[uId].length;
      all[uId] = all[uId].filter(d => d.id !== docId);
      if (all[uId].length !== initialLen) found = true;
    }
    if (found) safeWriteJson('user_documents.json', all);
    return found;
  }
}
