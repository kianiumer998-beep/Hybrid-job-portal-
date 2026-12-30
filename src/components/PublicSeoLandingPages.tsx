import React, { useEffect, useState } from 'react';
import { ArrowRight, BookOpenCheck, Building2, Layers3, MapPin } from 'lucide-react';

type DirectoryItem = { label: string; href: string; count: number };
type DirectoryPayload = {
  success?: boolean;
  totals?: { jobs?: number; categories?: number; cities?: number; provinces?: number; employers?: number };
  categories?: DirectoryItem[];
  cities?: DirectoryItem[];
  provinces?: DirectoryItem[];
  employers?: DirectoryItem[];
};

const CAREER_GUIDES = [
  { slug: 'how-to-find-jobs-in-pakistan', title: 'How to Find Jobs in Pakistan: A Practical Search Guide', description: 'A practical method for searching, checking and applying for job opportunities across Pakistan.', label: 'Job Search' },
  { slug: 'government-job-application-checklist', title: 'Government Jobs in Pakistan: Application Checklist', description: 'A clear checklist for reading public-sector vacancy notices and preparing an accurate application.', label: 'Government Jobs' },
  { slug: 'ngo-un-development-jobs-guide', title: 'How to Apply for NGO, UN and Development Sector Jobs', description: 'Understand common application expectations for development, humanitarian and international organization roles.', label: 'NGO & Development' },
  { slug: 'cv-writing-checklist', title: 'CV Writing Checklist for Job Applications', description: 'A practical checklist for preparing a clear, accurate and role-focused CV.', label: 'CV & Resume' },
  { slug: 'job-interview-preparation', title: 'Job Interview Preparation: A Simple Checklist', description: 'Prepare clear examples, research the employer and plan practical interview details.', label: 'Interview' },
  { slug: 'job-alerts-and-application-tracking', title: 'Use Job Alerts and Track Your Applications', description: 'Build a consistent job-search routine with relevant alerts and a simple application record.', label: 'Job Alerts' }
];

const directoryGroups = [
  { key: 'categories' as const, title: 'Jobs by Category', description: 'Explore vacancies across different career fields.', icon: Layers3 },
  { key: 'cities' as const, title: 'Jobs by City', description: 'Find opportunities in cities across Pakistan.', icon: MapPin },
  { key: 'provinces' as const, title: 'Jobs by Province', description: 'Browse vacancies by province and region.', icon: Building2 },
  { key: 'employers' as const, title: 'Employers', description: 'Explore employers with multiple current listings.', icon: BookOpenCheck }
];

export const PublicSeoLandingPages: React.FC<{ page: 'directory' | 'career' }> = ({ page }) => {
  const [directory, setDirectory] = useState<DirectoryPayload | null>(null);
  const [loading, setLoading] = useState(page === 'directory');

  useEffect(() => {
    const isDirectory = page === 'directory';
    document.title = isDirectory
      ? 'Pakistan Job Directory: Jobs by City & Category | JobMarkaz'
      : 'Career Guidance & Free Guides | JobMarkaz';
    const description = isDirectory
      ? 'Explore current approved jobs in Pakistan by category, city, province and employer. Browse updated vacancy counts and discover job listings on JobMarkaz.'
      : 'Read practical Pakistan job-search guides on CV writing, government job applications, NGO and UN careers, interviews and application tracking.';
    let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'description';
      document.head.appendChild(meta);
    }
    meta.content = description;
    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = window.location.origin + (isDirectory ? '/job-discovery' : '/career-guidance');
  }, [page]);

  useEffect(() => {
    if (page !== 'directory') return;
    let active = true;
    setLoading(true);
    fetch('/api/seo/directory', { headers: { Accept: 'application/json' } })
      .then(response => response.ok ? response.json() : null)
      .then(payload => {
        if (active && payload?.success) setDirectory(payload);
      })
      .catch(() => { if (active) setDirectory(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page]);

  if (page === 'career') {
    return (
      <section className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8" data-public-seo-page="career">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl sm:p-8">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-[11px] font-black uppercase tracking-[.14em] text-emerald-300">
            <BookOpenCheck className="h-3.5 w-3.5" /> JobMarkaz Career Resources
          </div>
          <h1 className="text-2xl font-black tracking-tight text-white sm:text-4xl">Career Guidance &amp; Free Guides</h1>
          <p className="mt-3 max-w-4xl text-sm leading-7 text-slate-300 sm:text-base">
            Practical guides to help you search for jobs, prepare accurate applications, improve your CV and get ready for interviews. Always confirm current requirements with the employer’s official vacancy notice.
          </p>
          <div className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {CAREER_GUIDES.map((guide, index) => (
              <a key={guide.slug} href={`/career-guidance/${guide.slug}`} className="group flex h-full flex-col rounded-xl border border-slate-700/80 bg-slate-950/70 p-5 transition hover:-translate-y-0.5 hover:border-emerald-500/50 hover:bg-slate-900">
                <span className="mb-3 w-fit rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">{guide.label}</span>
                <h2 className="text-base font-extrabold leading-snug text-slate-100 group-hover:text-emerald-300">{guide.title}</h2>
                <p className="mt-2 flex-1 text-sm leading-6 text-slate-400">{guide.description}</p>
                <span className="mt-4 inline-flex items-center gap-2 text-xs font-extrabold text-emerald-300">Read free guide <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-1" /></span>
              </a>
            ))}
          </div>
          <div className="mt-7 flex flex-wrap gap-3 border-t border-slate-800 pt-5">
            <a href="/jobs" className="rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400">Browse Current Jobs</a>
            <a href="/job-discovery" className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-bold text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300">Explore Job Directory</a>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8" data-public-seo-page="directory">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl sm:p-8">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-[11px] font-black uppercase tracking-[.14em] text-emerald-300">
          <Layers3 className="h-3.5 w-3.5" /> JobMarkaz · Pakistan Job Directory
        </div>
        <h1 className="text-2xl font-black tracking-tight text-white sm:text-4xl">Explore Jobs by Category, City &amp; Province</h1>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-slate-300 sm:text-base">
          Explore current approved job opportunities in Pakistan and overseas by category, city, province and employer. Counts update from active public listings. Only sections with enough current approved vacancies are linked here, helping visitors reach useful job listings.
        </p>
        {loading ? (
          <div className="mt-7 rounded-xl border border-slate-800 bg-slate-950/60 p-6 text-sm font-semibold text-slate-400">Loading current directory…</div>
        ) : (
          <div className="mt-7 grid gap-5 lg:grid-cols-2">
            {directoryGroups.map(group => {
              const Icon = group.icon;
              const items = directory?.[group.key] || [];
              return (
                <section key={group.key} id={group.key} className="rounded-xl border border-slate-700/80 bg-slate-950/60 p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-2 text-emerald-300"><Icon className="h-4 w-4" /></span>
                      <div><h2 className="text-lg font-extrabold text-slate-100">{group.title}</h2><p className="mt-1 text-xs leading-5 text-slate-400">{group.description}</p></div>
                    </div>
                    <span className="rounded-full bg-slate-800 px-2.5 py-1 text-xs font-bold text-emerald-300">{items.length}</span>
                  </div>
                  {items.length ? (
                    <div className="mt-4 grid gap-2 sm:grid-cols-2">
                      {items.map(item => <a key={item.href} href={item.href} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-emerald-500/40 hover:text-emerald-300"><span className="min-w-0 truncate">{item.label}</span><span className="shrink-0 rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">{item.count}</span></a>)}
                    </div>
                  ) : (
                    <p className="mt-4 rounded-lg border border-dashed border-slate-700 px-3 py-4 text-xs leading-5 text-slate-500">{directory ? 'No qualifying active listings are available in this section right now.' : 'Directory information is temporarily unavailable. Please refresh to try again.'}</p>
                  )}
                </section>
              );
            })}
          </div>
        )}
        <div className="mt-7 flex flex-wrap gap-3 border-t border-slate-800 pt-5">
          <a href="/jobs" className="rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400">Browse Current Jobs</a>
          <a href="/career-guidance" className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-bold text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300">Career Guidance &amp; Free Guides</a>
        </div>
      </div>
    </section>
  );
};
