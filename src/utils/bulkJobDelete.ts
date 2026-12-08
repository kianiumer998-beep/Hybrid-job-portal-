export interface BulkJobDeleteOutcome {
  success: boolean;
  deletedCount: number;
  requestedCount: number;
  remainingIds: string[];
  message?: string;
}

/**
 * The bulk-delete API can report success even when only part of the requested
 * batch was removed. Treat deletion as complete only when every unique ID is
 * confirmed by the server.
 */
export function evaluateBulkJobDeleteOutcome(
  result: any,
  requestedIds: string[]
): BulkJobDeleteOutcome {
  const requestedCount = new Set(
    requestedIds.map((id) => String(id).trim()).filter(Boolean)
  ).size;
  const rawDeletedCount = Number(result?.deletedCount);
  const deletedCount = Number.isFinite(rawDeletedCount) && rawDeletedCount >= 0
    ? Math.floor(rawDeletedCount)
    : 0;

  const hasRemainingIds = Array.isArray(result?.remainingIds);
  const remainingIds = hasRemainingIds
    ? result.remainingIds.map((id: unknown) => String(id)).filter((id: string) => id.length > 0)
    : [];

  if (
    result?.success === true &&
    requestedCount > 0 &&
    (hasRemainingIds ? remainingIds.length === 0 : deletedCount === requestedCount)
  ) {
    return { success: true, deletedCount, requestedCount, remainingIds: [] };
  }

  const serverMessage = typeof result?.message === 'string' ? result.message.trim() : '';
  return {
    success: false,
    deletedCount,
    requestedCount,
    remainingIds: hasRemainingIds ? remainingIds : requestedIds.map((id) => String(id)),
    message: serverMessage || (
      requestedCount === 0
        ? 'No valid jobs were selected for deletion.'
        : `Bulk deletion was only partially confirmed: ${deletedCount} of ${requestedCount} selected jobs were deleted. The selection was kept; refresh the list and retry only the remaining jobs.`
    )
  };
}
