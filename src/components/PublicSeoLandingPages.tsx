import React, { useEffect, useState } from 'react';
import { ArrowRight, BookOpenCheck, Building2, Layers3, MapPin, Globe2 } from 'lucide-react';

type DirectoryItem = { label: string; href: string; count: number };
type CareerGuidePayload = {
  slug: string;
  title: string;
  description: string;
  categoryLinks: Array<{ label: string; href: string }>;
  sections: Array<{ heading: string; paragraphs?: string[]; bullets?: string[] }>;
};
type DirectoryPayload = {
  success?: boolean;
  totals?: { jobs?: number; categories?: number; cities?: number; countries?: number; provinces?: number; districts?: number; employers?: number };
  categories?: DirectoryItem[];
  cities?: DirectoryItem[];
  countries?: DirectoryItem[];
  provinces?: DirectoryItem[];
  districts?: DirectoryItem[];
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
  { key: 'countries' as const, title: 'Jobs by Country', description: 'Explore international opportunities by country, with live counts from approved listings.', icon: Globe2 },
  { key: 'cities' as const, title: 'Jobs by City', description: 'Find opportunities in cities across the countries we serve.', icon: MapPin },
  { key: 'provinces' as const, title: 'Jobs by Province', description: 'Browse vacancies by province and region.', icon: Building2 },
  { key: 'districts' as const, title: 'Jobs by District', description: 'Find approved vacancies by district.', icon: MapPin },
  { key: 'employers' as const, title: 'Employers', description: 'Explore employers with multiple current listings.', icon: BookOpenCheck }
];

export const PublicSeoLandingPages: React.FC<{ page: 'directory' | 'career' | 'guide'; slug?: string }> = ({ page, slug }) => {
  const [directory, setDirectory] = useState<DirectoryPayload | null>(null);
  const [loading, setLoading] = useState(page === 'directory');
  const [careerGuide, setCareerGuide] = useState<CareerGuidePayload | null>(null);
  const [guideLoading, setGuideLoading] = useState(page === 'guide');

  useEffect(() => {
    const isDirectory = page === 'directory';
    if (page !== 'guide') {
      document.title = isDirectory
        ? 'Global & Pakistan Job Directory by Country, City & Category | JobMarkaz'
        : 'Career Guidance & Free Guides | JobMarkaz';
      const description = isDirectory
        ? 'Explore current approved jobs across countries, including Pakistan, by country, category, city, district, province and employer. Browse updated vacancy counts and discover job listings on JobMarkaz.'
        : 'Read practical Pakistan job-search guides on CV writing, government job applications, NGO and UN careers, interviews and application tracking.';
      let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = 'description';
        document.head.appendChild(meta);
      }
      meta.content = description;
    }
    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    const canonicalPath = isDirectory ? '/job-discovery' : page === 'career' ? '/career-guidance' : '/career-guidance/' + encodeURIComponent(slug || '');
    canonical.href = window.location.origin + canonicalPath;
  }, [page, slug]);

  useEffect(() => {
    if (page !== 'guide' || !slug) return;
    let active = true;
    setGuideLoading(true);
    fetch('/api/seo/career-guide/' + encodeURIComponent(slug), { headers: { Accept: 'application/json' } })
      .then(response => response.ok ? response.json() : null)
      .then(payload => {
        if (active && payload?.success && payload.guide) setCareerGuide(payload.guide);
      })
      .catch(() => { if (active) setCareerGuide(null); })
      .finally(() => { if (active) setGuideLoading(false); });
    return () => { active = false; };
  }, [page, slug]);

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

  if (page === 'guide') {
    return (
      <section className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8" data-public-seo-page="guide">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl sm:p-8">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-[11px] font-black uppercase tracking-[.14em] text-emerald-300">
            <BookOpenCheck className="h-3.5 w-3.5" /> JobMarkaz Career Resources
          </div>
          {guideLoading ? (
            <p className="rounded-xl border border-slate-800 bg-slate-950/60 p-6 text-sm font-semibold text-slate-400">Loading career guide…</p>
          ) : careerGuide ? (
            <>
              <h1 className="text-2xl font-black tracking-tight text-white sm:text-4xl">{careerGuide.title}</h1>
              <p className="mt-3 max-w-4xl text-sm leading-7 text-slate-300 sm:text-base">{careerGuide.description}</p>
              <article className="mt-7 space-y-6 rounded-xl border border-slate-700/80 bg-slate-950/60 p-5 sm:p-7">
                {careerGuide.sections.map((section, index) => (
                  <section key={section.heading || index}>
                    <h2 className="text-lg font-extrabold text-white">{section.heading}</h2>
                    {section.paragraphs?.map((paragraph, paragraphIndex) => <p key={paragraphIndex} className="mt-2 text-sm leading-7 text-slate-300">{paragraph}</p>)}
                    {section.bullets?.length ? <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-7 text-slate-300">{section.bullets.map((bullet, bulletIndex) => <li key={bulletIndex}>{bullet}</li>)}</ul> : null}
                  </section>
                ))}
              </article>
              {careerGuide.categoryLinks?.length ? (
                <aside className="mt-7 rounded-xl border border-slate-700/80 bg-slate-950/60 p-5">
                  <h2 className="text-lg font-extrabold text-white">Related job categories</h2>
                  <div className="mt-4 grid gap-2 sm:grid-cols-2">
                    {careerGuide.categoryLinks.map(link => <a key={link.href + link.label} href={link.href} className="rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-2.5 text-sm font-semibold text-emerald-300 transition hover:border-emerald-500/50">{link.label}<ArrowRight className="ml-2 inline h-3.5 w-3.5" /></a>)}
                  </div>
                </aside>
              ) : null}
              <div className="mt-7 flex flex-wrap gap-3 border-t border-slate-800 pt-5">
                <a href="/career-guidance" className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-bold text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300">All Career Guides</a>
                <a href="/jobs" className="rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400">Browse Current Jobs</a>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-5 text-sm text-amber-200">This guide is temporarily unavailable. Please return to Career Guidance &amp; Free Guides.</div>
          )}
        </div>
      </section>
    );
  }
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
          <Layers3 className="h-3.5 w-3.5" /> JobMarkaz · Global & Pakistan Job Directory
        </div>
        <h1 className="text-2xl font-black tracking-tight text-white sm:text-4xl">Explore Jobs by Country, Category, City, District &amp; Province</h1>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-slate-300 sm:text-base">
          Explore current approved job opportunities in Pakistan and worldwide by country, category, city, district, province and employer. Counts update from active public listings. Only sections with enough current approved vacancies are linked here, helping visitors reach useful job listings.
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
