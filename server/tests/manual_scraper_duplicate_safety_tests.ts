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
  Database.savePendingJobs([]);

  console.log('Manual scraper duplicate-safety / ADB extraction tests passed.');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
