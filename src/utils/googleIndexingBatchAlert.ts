export interface GoogleIndexingBatchAlertPayload {
  publicActiveApproved?: number;
  checked?: number;
  schemaEligible?: number;
  queued?: number;
  notQueued?: number;
  reasonCounts?: Record<string, number>;
  hasMore?: boolean;
}

/** Build a readable admin summary without leaking escaped newline sequences into alert text. */
export function formatGoogleIndexingBatchAlert(payload: GoogleIndexingBatchAlertPayload): string {
  const reasonSummary = Object.entries(payload.reasonCounts || {})
    .sort((a, b) => Number(b[1]) - Number(a[1]))
    .slice(0, 5)
    .map(([reason, count]) => `• ${reason}: ${count}`)
    .join('\n');

  return (
    `Batch check complete\n\n` +
    `Public approved active jobs: ${payload.publicActiveApproved ?? 0}\n` +
    `Checked in this batch: ${payload.checked ?? 0}\n` +
    `Schema-eligible: ${payload.schemaEligible ?? 0}\n` +
    `Added to queue: ${payload.queued ?? 0}\n` +
    `Skipped/not queued: ${payload.notQueued ?? 0}` +
    (reasonSummary ? `\n\nSkip details:\n${reasonSummary}` : '') +
    (payload.hasMore
      ? '\n\nMore jobs remain. Press the next-batch button to continue.'
      : '\n\nAll public approved active jobs have been checked.')
  );
}
