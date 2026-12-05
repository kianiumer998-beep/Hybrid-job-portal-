export function hasUnsettledCampaignFunds(campaign: any, payment: any, paymentId: string): boolean {
  const campaignPaymentStatus = String(campaign?.paymentStatus || '').trim().toLowerCase();
  const campaignEscrowStatus = String(campaign?.escrowStatus || '').trim().toUpperCase();
  const paymentEscrowStatus = String(payment?.escrowStatus || '').trim().toUpperCase();
  const paymentTransactionStatus = String(payment?.status || '').trim().toLowerCase();
  const knownSettledCampaignStatuses = new Set(['paid', 'refunded', 'exempt', 'subscription credit']);
  const activeEscrowStates = new Set([
    'HELD', 'PENDING', 'SETTLING', 'SETTLING_RELEASE', 'SETTLING_CAPTURE',
    'SETTLING_REFUND', 'VERIFICATION_UNCERTAIN', 'UNKNOWN'
  ]);
  const campaignSignalsUnsettledFunds =
    activeEscrowStates.has(campaignEscrowStatus) ||
    ['pending', 'pending wallet deduction', 'escrow', 'verification uncertain', 'payment under review'].includes(campaignPaymentStatus) ||
    !knownSettledCampaignStatuses.has(campaignPaymentStatus);
  const paymentSignalsUnsettledFunds = Boolean(payment && (
    activeEscrowStates.has(paymentEscrowStatus) ||
    ['pending', 'processing', 'verification_uncertain'].includes(paymentTransactionStatus) ||
    !['success', 'refunded'].includes(paymentTransactionStatus)
  ));
  const paymentReferenceUnresolved = Boolean(paymentId && !payment);
  const missingPaymentWithUnsettledCampaignState = !paymentId && !knownSettledCampaignStatuses.has(campaignPaymentStatus);
  return campaignSignalsUnsettledFunds || paymentSignalsUnsettledFunds ||
    paymentReferenceUnresolved || missingPaymentWithUnsettledCampaignState;
}

export function isExactCampaignPaymentMatch(input: {
  campaignId: string;
  expectedOwner: string;
  payment: any;
  amount: number;
}): boolean {
  const { campaignId, expectedOwner, payment, amount } = input;
  if (!payment || !campaignId || !expectedOwner) return false;
  const paymentOwner = String(payment.userId || '');
  const paymentCampaignRefs = [payment.adIdRef, payment.campaignId]
    .filter((value) => value !== undefined && value !== null && String(value).trim() !== '')
    .map((value) => String(value).trim());
  const paidAmount = Number(payment.escrowAmount ?? payment.amount);
  const supportedType = ['Advertisement', 'Ad Campaign Fee'].includes(String(payment.type)) ||
    (payment.type === 'Wallet Deposit' && Boolean(payment.campaignPurchaseSnapshot));
  return supportedType &&
    paymentOwner === expectedOwner &&
    paymentCampaignRefs.length > 0 &&
    paymentCampaignRefs.every((reference) => reference === campaignId) &&
    Number.isFinite(amount) && amount > 0 &&
    Number.isFinite(paidAmount) && paidAmount === amount;
}
