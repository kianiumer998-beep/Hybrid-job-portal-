process.env.IS_TEST = 'true';

import assert from 'node:assert/strict';
async function run() {
  const { extractHtmlSemanticJobs } = await import('../../src/services/scraperService');

  const listingHtml = `
  <html><body>
    <h2>Current Opportunities</h2>
    <table>
      <thead><tr><th>Title</th><th>Grade</th><th>Department</th><th>Location</th><th>Posting Date</th><th>Closing Date</th></tr></thead>
      <tbody>
        <tr>
          <td><a href="/careers/261092">Advisor / 261092</a></td>
          <td>M1</td><td>Office of Anticorruption and Integrity</td>
          <td>Asian Development Bank Headquarters</td><td>26 Nov 2026</td><td>05 Jan 2027</td>
        </tr>
        <tr>
          <td><a href="/careers/260862">Economist / 260862</a></td>
          <td>TI1</td><td>Economic Research and Development Impact Department</td>
          <td>Asian Development Bank Headquarters</td><td>23 Oct 2026</td><td>28 Dec 2026</td>
        </tr>
      </tbody>
    </table>
  </body></html>
`;

const jobs = extractHtmlSemanticJobs(
  listingHtml,
  'https://www.adb.org/work-with-us/careers/current-opportunities',
  {
    id: 'manual-adb',
    name: 'Asian Development Bank',
    url: 'https://www.adb.org/work-with-us/careers/current-opportunities',
    autoApprove: false
  },
  { runId: 'MANUAL-ADB-TEST' }
);

assert.equal(jobs.length, 2, 'ADB current-opportunities table rows should each become a job');
assert.equal(jobs[0].title, 'Advisor', 'reference number should be removed from display title');
assert.equal(jobs[0].sourceJobId, '261092', 'ADB vacancy reference should be retained as stable source ID');
assert.equal(jobs[0].sourceUrl, 'https://www.adb.org/careers/261092', 'individual detail page URL should be absolute');
assert.equal(jobs[0].department, 'Office of Anticorruption and Integrity');
assert.equal(jobs[0].deadlineDate, '05 Jan 2027', 'source closing date should be retained');
assert.equal(jobs[0].status, 'Pending', 'manual ADB extraction must remain pending when auto approval is off');
assert.equal(jobs[0].isGovtJob, false, 'ADB international organization roles must not be mislabeled as government jobs');

  const { enrichJobFromDetailPage } = await import('../services/detailPageEnricher');
  const detailHtml = `<html><body><main>
    <h1>Advisor</h1>
    <p>Job Vacancy | Thursday, November 26, 2026</p>
    <h3>Qualifications</h3><p>You will need:</p><ul><li>Master's degree or equivalent in public administration or law.</li><li>At least 15 years of relevant experience.</li></ul>
    <h3>Benefits</h3><ul><li>Paid leave and medical benefits.</li></ul>
  </main></body></html>`;
  const enriched = await enrichJobFromDetailPage(jobs[0], {
    id: 'manual-adb', name: 'Asian Development Bank', url: 'https://www.adb.org/work-with-us/careers/current-opportunities'
  }, async () => new Response(detailHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }));
  assert.match(enriched.description || '', /At least 15 years of relevant experience/, 'individual ADB page text should enrich the full description');
  assert.ok((enriched.requirements || []).some((item: string) => item.includes('Master')),
    'individual ADB Qualifications section should be extracted');
  assert.ok((enriched.benefits || []).some((item: string) => item.includes('Paid leave')),
    'individual ADB Benefits section should be extracted');

  const { Database } = await import('../db/database');
  const { JobRepository } = await import('../db/repositories/JobRepository');
  Database.saveJobs([{ id: 'live-demote-1', title: 'Live role', company: 'Example Org', status: 'Approved', priorityTier: 'standard' }]);
  Database.savePendingJobs([]);
  const demoted = await JobRepository.update('live-demote-1', { status: 'Pending', priorityTier: 'urgent', urgent: true });
  assert.equal(demoted?.status, 'Pending', 'admin demotion should return a Pending job');
  assert.equal(Database.getJobs().some((job: any) => job.id === 'live-demote-1'), false, 'demoted job must leave the Live collection');
  const queued = Database.getPendingJobs().find((job: any) => job.id === 'live-demote-1');
  assert.equal(queued?.status, 'Pending', 'demoted job must appear in the Pending queue');
  assert.equal(queued?.priorityTier, 'urgent', 'priority changes must be preserved while moving queues');

  Database.saveJobs([]);
  Database.savePendingJobs([{ id: 'pending-promote-1', title: 'Pending role', company: 'Example Org', status: 'Pending' }]);
  const promoted = await JobRepository.approvePending('pending-promote-1');
  assert.equal(promoted?.status, 'Approved', 'Pending -> Live must use the approval workflow');
  assert.equal(Database.getPendingJobs().some((job: any) => job.id === 'pending-promote-1'), false, 'approved job must leave the Pending queue');
  assert.equal(Database.getJobs().some((job: any) => job.id === 'pending-promote-1'), true, 'approved job must appear in the Live collection');

  Database.saveJobs([]);
  Database.savePendingJobs([]);

  console.log('Manual scraper duplicate-safety / ADB extraction tests passed.');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
