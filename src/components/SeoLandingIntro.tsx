import React from 'react';
import type { SeoFeedScope } from '../shared/seoFeedScope';

type Props = { scope: SeoFeedScope; jobs: any[] };

const clean = (value: unknown) => String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const topValues = (jobs: any[], pick: (job: any) => unknown, limit = 5) => {
  const counts = new Map<string, number>();
  jobs.forEach(job => {
    const value = clean(pick(job));
    if (value && value.length < 90) counts.set(value, (counts.get(value) || 0) + 1);
  });
  return [...counts.entries()].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0])).slice(0,limit).map(([value]) => value);
};

export const SeoLandingIntro: React.FC<Props> = ({ scope, jobs }) => {
  const title = scope.title || 'Current job opportunities';
  const roles = topValues(jobs, job => job.title, 5);
  const employers = topValues(jobs, job => job.company, 5);
  const departments = topValues(jobs, job => job.govtDepartment || job.department, 5);
  const locations = topValues(jobs, job => [job.city, job.province].filter(Boolean).join(', '), 5);
  const isGovernment = scope.kind === 'category' && /government/i.test(title);
  const isProvince = scope.kind === 'province';
  const isCity = scope.kind === 'city';
  const lead = isGovernment
    ? 'Explore current public-sector vacancies listed on JobMarkaz, including federal, provincial and public-sector organization opportunities. This page brings together currently visible approved listings; the recruiting department’s official advertisement remains the final source for eligibility, dates and application instructions.'
    : isProvince
      ? `Explore current job vacancies across ${title.replace(/ jobs?$/i, '')}, Pakistan. This page brings together approved listings associated with the province, with each vacancy showing its own city, employer and application requirements.`
      : isCity
        ? `Find current job vacancies in ${title.replace(/ jobs?$/i, '')}, Pakistan. Review the employer, work arrangement, qualifications and application instructions on each individual vacancy before applying.`
        : `Browse current approved listings for ${title.toLowerCase()} on JobMarkaz. Review each vacancy's actual responsibilities, eligibility criteria, location and application instructions before applying.`;

  return (
    <section data-seo-page-intro={scope.kind} aria-labelledby="seo-page-title" className="mx-auto w-full max-w-7xl px-3 sm:px-6 lg:px-8">
      <div className="seo-intro-card overflow-hidden rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/40 p-4 shadow-xl sm:p-5">
        <p className="mb-2 text-xs font-extrabold uppercase tracking-[.16em] text-emerald-300">JobMarkaz · Pakistan Job Directory</p>
        <h1 id="seo-page-title" className="text-xl font-black leading-tight text-white sm:text-3xl">{title}</h1>
        <p className="mt-2 max-w-5xl text-sm leading-6 text-slate-300 sm:text-[15px]">{lead}</p>
        {isGovernment ? (
          <div className="mt-4 grid gap-x-5 gap-y-3 border-t border-slate-700/80 pt-4 md:grid-cols-2">
            <div>
              <h2 className="text-base font-extrabold leading-snug text-emerald-300">Federal Government Jobs in Pakistan</h2>
              <p className="mt-1 text-sm leading-6 text-slate-300">Federal recruitment may include ministries, divisions, attached departments, federal agencies and public-sector organizations. Some vacancies are advertised through the Federal Public Service Commission (FPSC), while others are announced directly by the recruiting department. Always follow the application channel stated in the original notice.</p>
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-emerald-300">Provincial Government Jobs</h2>
              <p className="mt-2 text-sm leading-7 text-slate-300">Provincial opportunities may be advertised by departments and commissions such as PPSC, SPSC, KPPSC and BPSC. Domicile, quota, age limits and district eligibility can differ by post, province and recruitment notice.</p>
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-emerald-300">Departments, Positions &amp; BPS Scales</h2>
              <p className="mt-2 text-sm leading-7 text-slate-300">Government vacancies can cover administration, education, health, engineering, law enforcement, finance and technical services. Where supplied by the employer, each listing may show the department, designation and Basic Pay Scale (BPS); not every public-sector role uses a BPS grade.</p>
              {departments.length > 0 && <p className="mt-1 break-words text-xs leading-5 text-slate-400"><strong className="text-slate-200">Departments in current listings:</strong> {departments.join(', ')}.</p>}
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-emerald-300">Eligibility &amp; How to Apply</h2>
              <p className="mt-2 text-sm leading-7 text-slate-300">Check education, experience, age limit, domicile, required documents, test or interview process, fee (if any) and closing date in the official advertisement. Apply only through the official portal or address named in that notice. JobMarkaz is an independent job listing platform and is not a government department.</p>
            </div>
          </div>
        ) : (
          <div className="mt-4 grid gap-3 border-t border-slate-700/80 pt-4 sm:grid-cols-2">
            <div><h2 className="font-extrabold text-emerald-300">{isProvince ? 'Jobs Across This Province' : isCity ? 'Current Vacancies in This City' : 'Explore Relevant Opportunities'}</h2><p className="mt-2 text-sm leading-7 text-slate-300">{isProvince ? 'Explore opportunities across the cities and districts represented in current listings. Check each post for domicile and location restrictions.' : isCity ? 'Listings may include public-sector, private, development-sector and other employers where currently available. The vacancy notice determines the actual work location.' : 'Use the individual job pages to compare role requirements, employer details, work arrangements and application deadlines.'}</p></div>
            <div><h2 className="font-extrabold text-emerald-300">Application Guidance</h2><p className="mt-2 text-sm leading-7 text-slate-300">Read the complete vacancy details before applying. Confirm qualifications, experience, documents, salary information and closing dates directly from the employer’s official notice.</p></div>
          </div>
        )}
        <div className="mt-4 flex min-w-0 flex-wrap gap-1.5 text-[11px]">
          <span className="max-w-full break-words rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 font-bold leading-4 text-emerald-200">{jobs.length} matching listings currently loaded</span>
          {roles.length > 0 && <span className="max-w-full break-words rounded-xl border border-slate-600 bg-slate-950/50 px-2.5 py-1 leading-4 text-slate-300">Roles: {roles.join(' · ')}</span>}
          {employers.length > 0 && <span className="rounded-full border border-slate-600 bg-slate-950/50 px-3 py-1.5 text-slate-300">Employers: {employers.join(' · ')}</span>}
          {locations.length > 0 && <span className="rounded-full border border-slate-600 bg-slate-950/50 px-3 py-1.5 text-slate-300">Locations: {locations.join(' · ')}</span>}
        </div>
      </div>
    </section>
  );
};
