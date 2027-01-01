export interface CareerGuideSection {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
}

export interface CareerGuide {
  slug: string;
  title: string;
  description: string;
  categoryLinks: Array<{ label: string; href: string }>;
  sections: CareerGuideSection[];
}

export const CAREER_GUIDES: CareerGuide[] = [
  {
    slug: 'how-to-find-jobs-in-pakistan',
    title: 'How to Find Jobs in Pakistan: A Practical Search Guide',
    description: 'A practical method for searching, checking and applying for job opportunities across Pakistan.',
    categoryLinks: [{ label: 'Latest Jobs', href: '/jobs' }, { label: 'Government Jobs', href: '/jobs/category/government' }, { label: 'Private Jobs', href: '/jobs/category/private' }],
    sections: [
      { heading: 'Start with a clear search plan', paragraphs: ['Choose the role, sector and locations that match your skills. Search by job title as well as related titles because employers may describe similar work in different ways.', 'Use filters to narrow results, then read the complete vacancy rather than relying only on the job-card headline.'] },
      { heading: 'Check every vacancy before applying', paragraphs: ['Confirm the employer name, work location, eligibility criteria, application method and closing date from the published vacancy and its original source where available.', 'Be careful with requests for money, passwords, one-time codes or sensitive documents sent through unofficial channels. A job listing on a portal is not a guarantee that an employer is genuine.'] },
      { heading: 'Keep your applications organized', paragraphs: [], bullets: ['Save the job title, employer, source link and deadline.', 'Prepare a CV version that matches the role without adding skills or experience you do not have.', 'Submit through the stated official application method and keep a copy of the confirmation.'] }
    ]
  },
  {
    slug: 'government-job-application-checklist',
    title: 'Government Jobs in Pakistan: Application Checklist',
    description: 'A clear checklist for reading public-sector vacancy notices and preparing an accurate application.',
    categoryLinks: [{ label: 'Government Jobs in Pakistan', href: '/jobs/category/government' }, { label: 'Latest Jobs', href: '/jobs' }],
    sections: [
      { heading: 'Read the original advertisement carefully', paragraphs: ['Check the recruiting department, post title, scale or grade where stated, number of vacancies, domicile or quota conditions, age limits and required qualifications. Do not assume that conditions from an older advertisement apply to a new vacancy.', 'Use the recruiting department or testing agency website named in the advertisement to confirm the current application instructions.'] },
      { heading: 'Prepare documents before starting', paragraphs: [], bullets: ['CNIC and contact details, where required.', 'Education certificates and transcripts relevant to the stated criteria.', 'Experience letters, professional registration or domicile documents only when the advertisement asks for them.', 'A recent CV and any required photograph or supporting form.'] },
      { heading: 'Submit and keep proof', paragraphs: ['Follow the exact application channel and deadline in the original notice. If a fee is specified, verify the payment instructions on the official recruiting website before paying.', 'Save the submitted form, receipt or tracking number. Check the official recruiting source for later notices and test or interview updates.'] }
    ]
  },
  {
    slug: 'ngo-un-development-jobs-guide',
    title: 'How to Apply for NGO, UN and Development Sector Jobs',
    description: 'Understand common application expectations for development, humanitarian and international organization roles.',
    categoryLinks: [{ label: 'Development Jobs', href: '/jobs/category/development' }, { label: 'NGO Jobs', href: '/jobs/category/ngo' }, { label: 'UN Jobs', href: '/jobs/category/un' }],
    sections: [
      { heading: 'Match your evidence to the role', paragraphs: ['Read the responsibilities and essential criteria first. Identify examples from your work, education or volunteering that demonstrate the required skills, rather than copying phrases without evidence.', 'For project roles, explain the work you personally completed, the people or partners you worked with and the result. Keep descriptions accurate and specific.'] },
      { heading: 'Prepare a focused application', paragraphs: [], bullets: ['Use a clear CV with dates, role names and measurable outcomes where you can support them.', 'Address each essential criterion in the requested application form or cover letter.', 'List language, field, technical or safeguarding experience only where it is relevant and accurate.', 'Follow the employer portal instructions and submit all requested documents before the deadline.'] },
      { heading: 'Verify the vacancy', paragraphs: ['Use the organization’s official careers page to confirm the vacancy and application destination. Be cautious of unofficial agents or anyone asking for recruitment payments or account credentials.'] }
    ]
  },
  {
    slug: 'cv-writing-checklist',
    title: 'CV Writing Checklist for Job Applications',
    description: 'A practical checklist for preparing a clear, accurate and role-focused CV.',
    categoryLinks: [{ label: 'Latest Jobs', href: '/jobs' }, { label: 'IT Jobs', href: '/jobs/category/it' }, { label: 'Private Jobs', href: '/jobs/category/private' }],
    sections: [
      { heading: 'Make the CV easy to scan', paragraphs: [], bullets: ['Use clear headings and consistent dates.', 'Put the most relevant experience and skills near the top.', 'Use simple formatting and readable text.', 'Check spelling, contact details and document naming before sending.'] },
      { heading: 'Show evidence, not just claims', paragraphs: ['Describe what you did, the tools or methods you used and the result. Add numbers only when you can verify them. Tailor the order and emphasis of your experience to the vacancy.', 'Do not add qualifications, certificates, employers or achievements that you cannot support.'] },
      { heading: 'Review the application requirements', paragraphs: ['Some employers request a particular form, file format or supporting documents. Follow the vacancy instructions even when you also attach a CV.'] }
    ]
  },
  {
    slug: 'job-interview-preparation',
    title: 'Job Interview Preparation: A Simple Checklist',
    description: 'Prepare clear examples, research the employer and plan practical interview details.',
    categoryLinks: [{ label: 'Latest Jobs', href: '/jobs' }, { label: 'Government Jobs', href: '/jobs/category/government' }, { label: 'Development Jobs', href: '/jobs/category/development' }],
    sections: [
      { heading: 'Understand the role and employer', paragraphs: ['Review the vacancy, the responsibilities and the employer’s official public information. Prepare a short explanation of why your experience is relevant.', 'For technical roles, revise the skills named in the vacancy and be ready to explain your own contribution to past work.'] },
      { heading: 'Prepare real examples', paragraphs: [], bullets: ['Choose examples that show problem-solving, teamwork and communication.', 'Explain the situation, your action and the result.', 'Be honest about what you know and what you would need to learn.'] },
      { heading: 'Confirm the interview details', paragraphs: ['Check the time, location or online meeting details and the documents requested. Do not share passwords, OTPs or banking information as part of an interview process.'] }
    ]
  },
  {
    slug: 'job-alerts-and-application-tracking',
    title: 'Use Job Alerts and Track Your Applications',
    description: 'Build a consistent job-search routine with relevant alerts and a simple application record.',
    categoryLinks: [{ label: 'Browse Jobs', href: '/jobs' }, { label: 'Government Jobs', href: '/jobs/category/government' }, { label: 'Remote Jobs', href: '/jobs/category/remote' }],
    sections: [
      { heading: 'Create useful alert criteria', paragraphs: ['Choose job titles, locations and sectors that genuinely match your goals. Too many broad alerts can make important opportunities harder to notice.', 'Review the vacancy details and deadline before applying. Alerts are a discovery aid, not confirmation that a vacancy remains open.'] },
      { heading: 'Keep a simple application tracker', paragraphs: [], bullets: ['Record the employer, role, application date and official source.', 'Note the next action or follow-up date when the employer provides one.', 'Keep copies of the submitted CV and application confirmation.', 'Update or close the record when the employer responds or the vacancy closes.'] },
      { heading: 'Protect your information', paragraphs: ['Use official employer application pages where available. Never send passwords, OTPs or account recovery codes to someone claiming to be a recruiter.'] }
    ]
  },
  {
    slug: 'international-job-search-checklist',
    title: 'How to Search and Apply for Jobs in Other Countries',
    description: 'A practical checklist for checking country eligibility, work authorization, employer details and international application requirements.',
    categoryLinks: [{ label: 'Explore Job Directory', href: '/job-discovery' }, { label: 'Browse All Jobs', href: '/jobs' }, { label: 'Development Jobs', href: '/jobs/category/development' }],
    sections: [
      { heading: 'Check whether the role accepts applicants in your country', paragraphs: ['Read the vacancy location and applicant eligibility carefully. A role based in another country may require existing work authorization, relocation or a specific right to work before you apply.', 'Confirm whether the employer accepts applications from overseas candidates and whether visa sponsorship or relocation support is explicitly offered. Do not assume either is available.'] },
      { heading: 'Verify the employer and application route', paragraphs: ['Find the vacancy on the employer’s official careers website where possible. Check the organization name, job title, location, closing date and application destination before sharing personal information.', 'Be cautious of anyone promising a guaranteed visa, interview or job in exchange for an advance fee, password or one-time code.'] },
      { heading: 'Prepare a country-aware application', paragraphs: [], bullets: ['Use the CV format and document requirements requested by the employer; do not assume every country uses the same format.', 'Explain relevant experience and qualifications clearly, and provide translations or credential evidence only when requested.', 'Check local work authorization, professional licensing and language requirements from official sources.', 'Keep the employer’s original vacancy link and application confirmation with your records.'] }
    ]
  },
  {
    slug: 'remote-job-country-eligibility',
    title: 'Remote Jobs: Country Eligibility and Work Arrangements',
    description: 'Understand why remote vacancies may still limit eligible countries, time zones, contracts and payroll arrangements.',
    categoryLinks: [{ label: 'Remote Jobs', href: '/jobs/category/remote' }, { label: 'Explore Job Directory', href: '/job-discovery' }, { label: 'Browse All Jobs', href: '/jobs' }],
    sections: [
      { heading: 'Remote does not always mean worldwide', paragraphs: ['Some employers hire remotely only within named countries or regions because of payroll, tax, legal, security or customer-support requirements. Check the applicant country list in the vacancy before applying.', 'If the listing names a time zone or working hours, compare them with your availability and ask the employer to clarify any unclear requirement.'] },
      { heading: 'Understand the work arrangement', paragraphs: ['Confirm whether the role is employment, a fixed-term contract or independent contracting. Ask how pay, equipment, leave, benefits and local tax responsibilities are handled before accepting an offer.', 'Do not treat a remote label as proof that the employer can legally hire in every country.'] },
      { heading: 'Prepare for a remote application', paragraphs: [], bullets: ['Describe relevant remote collaboration, communication and self-management experience.', 'Check internet, equipment and any data-security requirements stated by the employer.', 'Provide accurate country and time-zone details when the application asks for them.', 'Use the employer’s official application system and keep a copy of the submitted details.'] }
    ]
  }
];

export function getCareerGuide(slug: string): CareerGuide | undefined {
  return CAREER_GUIDES.find(guide => guide.slug === String(slug || '').trim().toLowerCase());
}
