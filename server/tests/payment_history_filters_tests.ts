process.env.IS_TEST = 'true';

import assert from 'node:assert/strict';
import {
  computeFilteredPaymentSummary,
  DEFAULT_PAYMENT_HISTORY_FILTERS,
  extractAvailablePaymentMethods,
  filterAndSortPaymentTransactions,
  hasActivePaymentFilters
} from '../../src/utils/paymentHistoryFilters';
import { PaymentTransaction } from '../../src/types/job';

const sampleTransactions: PaymentTransaction[] = [
  {
    id: 'tx-1',
    dateTime: '2026-12-06 00:05',
    amount: 2500,
    currency: 'PKR',
    type: 'Wallet Deposit',
    status: 'Success',
    paymentMethod: 'JazzCash',
    transactionId: 'JC-9001122'
  },
  {
    id: 'tx-2',
    dateTime: '2026-12-05 14:30',
    amount: 1000,
    currency: 'PKR',
    type: 'Subscription',
    status: 'Success',
    paymentMethod: 'Wallet Balance',
    requestedPlanName: 'Career Mega Pro'
  },
  {
    id: 'tx-3',
    dateTime: '2026-12-02 11:00',
    amount: 1800,
    currency: 'PKR',
    type: 'Job Posting Fee',
    status: 'Pending',
    paymentMethod: 'Easypaisa',
    jobTitleRef: 'Senior React Developer',
    escrowStatus: 'HELD',
    transactionId: 'EP-552211'
  },
  {
    id: 'tx-4',
    dateTime: '2026-11-20 09:15',
    amount: 3200,
    currency: 'PKR',
    type: 'Ad Campaign Fee',
    status: 'Refunded',
    paymentMethod: 'Bank Transfer',
    adTitleRef: 'Winter Hiring Drive',
    escrowStatus: 'RELEASED'
  },
  {
    id: 'tx-5',
    dateTime: '2026-10-15 16:40',
    amount: 500,
    currency: 'PKR',
    type: 'CV Design Purchase',
    status: 'Failed',
    paymentMethod: 'JazzCash',
    cvPurchaseSnapshot: {
      templateId: 'exec-gold',
      templateName: 'Executive Gold CV',
      pricePkr: 500,
      timestamp: '2026-10-15T16:40:00.000Z'
    }
  }
];

const nowMs = Date.parse('2026-12-06T01:00:00');

// 1. Default state & active filter detection
assert.equal(hasActivePaymentFilters(DEFAULT_PAYMENT_HISTORY_FILTERS), false);
const defaultSorted = filterAndSortPaymentTransactions(sampleTransactions, DEFAULT_PAYMENT_HISTORY_FILTERS, nowMs);
assert.deepEqual(defaultSorted.map((t) => t.id), ['tx-1', 'tx-2', 'tx-3', 'tx-4', 'tx-5']);

// 2. Method extraction deduplicates and sorts alphabetically
assert.deepEqual(
  extractAvailablePaymentMethods(sampleTransactions),
  ['Bank Transfer', 'Easypaisa', 'JazzCash', 'Wallet Balance']
);

// 3. Category/type filtering
assert.deepEqual(
  filterAndSortPaymentTransactions(sampleTransactions, { ...DEFAULT_PAYMENT_HISTORY_FILTERS, type: 'deposit' }, nowMs).map((t) => t.id),
  ['tx-1']
);
assert.deepEqual(
  filterAndSortPaymentTransactions(sampleTransactions, { ...DEFAULT_PAYMENT_HISTORY_FILTERS, type: 'escrow' }, nowMs).map((t) => t.id),
  ['tx-3']
);
assert.deepEqual(
  filterAndSortPaymentTransactions(sampleTransactions, { ...DEFAULT_PAYMENT_HISTORY_FILTERS, type: 'cv' }, nowMs).map((t) => t.id),
  ['tx-5']
);
assert.deepEqual(
  filterAndSortPaymentTransactions(sampleTransactions, { ...DEFAULT_PAYMENT_HISTORY_FILTERS, type: 'refund' }, nowMs).map((t) => t.id),
  ['tx-4']
);

// 4. Status filtering
assert.deepEqual(
  filterAndSortPaymentTransactions(sampleTransactions, { ...DEFAULT_PAYMENT_HISTORY_FILTERS, status: 'approved' }, nowMs).map((t) => t.id),
  ['tx-1', 'tx-2']
);
assert.deepEqual(
  filterAndSortPaymentTransactions(sampleTransactions, { ...DEFAULT_PAYMENT_HISTORY_FILTERS, status: 'pending' }, nowMs).map((t) => t.id),
  ['tx-3']
);
assert.deepEqual(
  filterAndSortPaymentTransactions(sampleTransactions, { ...DEFAULT_PAYMENT_HISTORY_FILTERS, status: 'rejected' }, nowMs).map((t) => t.id),
  ['tx-5']
);
assert.deepEqual(
  filterAndSortPaymentTransactions(
    sampleTransactions,
    { ...DEFAULT_PAYMENT_HISTORY_FILTERS, type: 'deposit', status: 'approved' },
    nowMs
  ).map((t) => t.id),
  ['tx-1']
);
assert.deepEqual(
  filterAndSortPaymentTransactions(
    sampleTransactions,
    { ...DEFAULT_PAYMENT_HISTORY_FILTERS, type: 'deposit', status: 'pending' },
    nowMs
  ).map((t) => t.id),
  []
);

// 5. Payment method filter
assert.deepEqual(
  filterAndSortPaymentTransactions(sampleTransactions, { ...DEFAULT_PAYMENT_HISTORY_FILTERS, method: 'jazzcash' }, nowMs).map((t) => t.id),
  ['tx-1', 'tx-5']
);

// 6. Search by TID / Item / Amount
assert.deepEqual(
  filterAndSortPaymentTransactions(sampleTransactions, { ...DEFAULT_PAYMENT_HISTORY_FILTERS, search: 'ep-5522' }, nowMs).map((t) => t.id),
  ['tx-3']
);
assert.deepEqual(
  filterAndSortPaymentTransactions(sampleTransactions, { ...DEFAULT_PAYMENT_HISTORY_FILTERS, search: 'Executive Gold' }, nowMs).map((t) => t.id),
  ['tx-5']
);

// 7. Date range presets & custom date range
assert.deepEqual(
  filterAndSortPaymentTransactions(sampleTransactions, { ...DEFAULT_PAYMENT_HISTORY_FILTERS, dateRange: 'today' }, nowMs).map((t) => t.id),
  ['tx-1']
);
assert.deepEqual(
  filterAndSortPaymentTransactions(sampleTransactions, { ...DEFAULT_PAYMENT_HISTORY_FILTERS, dateRange: '7d' }, nowMs).map((t) => t.id),
  ['tx-1', 'tx-2', 'tx-3']
);
assert.deepEqual(
  filterAndSortPaymentTransactions(
    sampleTransactions,
    { ...DEFAULT_PAYMENT_HISTORY_FILTERS, dateRange: 'custom', fromDate: '2026-11-01', toDate: '2026-12-03' },
    nowMs
  ).map((t) => t.id),
  ['tx-3', 'tx-4']
);

// 8. Sorting & filtered summary totals
const byHighestAmount = filterAndSortPaymentTransactions(
  sampleTransactions,
  { ...DEFAULT_PAYMENT_HISTORY_FILTERS, sort: 'amount_desc' },
  nowMs
);
assert.deepEqual(byHighestAmount.map((t) => t.id), ['tx-4', 'tx-1', 'tx-3', 'tx-2', 'tx-5']);

const summary = computeFilteredPaymentSummary(byHighestAmount);
assert.equal(summary.count, 5);
assert.equal(summary.totalAmountPkr, 9000);
assert.equal(summary.approvedCount, 2);
assert.equal(summary.pendingCount, 1);
assert.equal(summary.escrowCount, 1);

console.log('ALL PAYMENT HISTORY FILTER TESTS PASSED');
