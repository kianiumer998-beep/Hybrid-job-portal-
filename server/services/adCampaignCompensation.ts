/**
 * A wallet compensation is complete only when the persisted transaction confirms
 * both the terminal Refunded status and the durable Compensated state.
 */
export function isCampaignWalletCompensationConfirmed(transaction: any): boolean {
  return Boolean(
    transaction &&
    transaction.status === 'Refunded' &&
    transaction.compensationStatus === 'Compensated' &&
    (transaction.compensated === true || transaction.refunded === true)
  );
}
