import React, { useEffect, useMemo, useState } from 'react';
import { History, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { PaymentTransaction } from '../../types/job';
import {
  computeFilteredPaymentSummary,
  DEFAULT_PAYMENT_HISTORY_FILTERS,
  extractAvailablePaymentMethods,
  filterAndSortPaymentTransactions,
  hasActivePaymentFilters,
  PaymentDateRangeFilter,
  PaymentHistoryFilterState,
  PaymentSortOrder,
  PaymentStatusFilter,
  PaymentTypeFilter,
  resolveTransactionItemLabel
} from '../../utils/paymentHistoryFilters';

export interface PaymentHistoryPanelProps {
  transactions: PaymentTransaction[];
  initialTypeFilter?: PaymentTypeFilter;
  initialStatusFilter?: PaymentStatusFilter;
  filterNonce?: number;
  getStatusPresentation: (status: PaymentTransaction['status'] | string | undefined) => {
    label: string;
    className: string;
  };
  onSelectTransaction: (tx: PaymentTransaction) => void;
}

const TYPE_OPTIONS: Array<{ value: PaymentTypeFilter; label: string }> = [
  { value: 'all', label: 'All Types' },
  { value: 'deposit', label: 'Deposits' },
  { value: 'subscription', label: 'Subscriptions' },
  { value: 'job', label: 'Jobs' },
  { value: 'ad', label: 'Ad Campaigns' },
  { value: 'cv', label: 'CV' },
  { value: 'escrow', label: 'Escrow Held' },
  { value: 'refund', label: 'Refunds' }
];

const STATUS_OPTIONS: Array<{ value: PaymentStatusFilter; label: string }> = [
  { value: 'all', label: 'All Statuses' },
  { value: 'approved', label: 'Approved' },
  { value: 'pending', label: 'Pending / Verifying' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'rejected', label: 'Failed / Rejected' }
];

const DATE_RANGE_OPTIONS: Array<{ value: PaymentDateRangeFilter; label: string }> = [
  { value: 'all', label: 'All Time' },
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 Days' },
  { value: '30d', label: 'Last 30 Days' },
  { value: 'custom', label: 'Custom Dates' }
];

const SORT_OPTIONS: Array<{ value: PaymentSortOrder; label: string }> = [
  { value: 'newest', label: 'Newest First' },
  { value: 'oldest', label: 'Oldest First' },
  { value: 'amount_desc', label: 'Highest Amount' },
  { value: 'amount_asc', label: 'Lowest Amount' }
];

export const PaymentHistoryPanel: React.FC<PaymentHistoryPanelProps> = ({
  transactions,
  initialTypeFilter = 'all',
  initialStatusFilter = 'all',
  filterNonce = 0,
  getStatusPresentation,
  onSelectTransaction
}) => {
  const [filters, setFilters] = useState<PaymentHistoryFilterState>({
    ...DEFAULT_PAYMENT_HISTORY_FILTERS,
    type: initialTypeFilter,
    status: initialStatusFilter
  });
  const [showMoreFilters, setShowMoreFilters] = useState<boolean>(false);

  useEffect(() => {
    setFilters({
      ...DEFAULT_PAYMENT_HISTORY_FILTERS,
      type: initialTypeFilter,
      status: initialStatusFilter
    });
  }, [initialTypeFilter, initialStatusFilter, filterNonce]);

  const availableMethods = useMemo(
    () => extractAvailablePaymentMethods(transactions),
    [transactions]
  );

  const filteredTransactions = useMemo(
    () => filterAndSortPaymentTransactions(transactions, filters),
    [transactions, filters]
  );

  const summary = useMemo(
    () => computeFilteredPaymentSummary(filteredTransactions),
    [filteredTransactions]
  );

  const filtersActive = hasActivePaymentFilters(filters);

  const resetFilters = () => {
    setFilters(DEFAULT_PAYMENT_HISTORY_FILTERS);
  };

  return (
    <div className="p-3.5 sm:p-6 bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl text-white space-y-4">
      {/* Header + Summary Metrics */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-800 pb-3">
        <div>
          <h3 className="text-base sm:text-lg font-black flex items-center gap-2">
            <History className="w-5 h-5 text-emerald-400 shrink-0" />
            <span>Payment History</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            All your payments, deposits, plan renewals, escrow holds, and receipts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
          <span className="font-bold text-slate-300">
            Showing{' '}
            <strong className="text-white font-mono">{summary.count}</strong> of{' '}
            <strong className="text-slate-300 font-mono">{transactions.length}</strong>
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="font-bold text-emerald-400 font-mono">
            PKR {summary.totalAmountPkr.toLocaleString()}
          </span>
          {filtersActive && (
            <button
              type="button"
              onClick={resetFilters}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar: Search + Quick Category Row + Advanced Selectors */}
      <div className="space-y-2.5">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={filters.search}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
              placeholder="Search by TID, item name, bank, method, or amount..."
              aria-label="Search payment history"
              className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="Filter by payment status"
              value={filters.status}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, status: e.target.value as PaymentStatusFilter }))
              }
              className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-semibold text-slate-200 focus:outline-none focus:border-emerald-500"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              aria-expanded={showMoreFilters}
              onClick={() => setShowMoreFilters((prev) => !prev)}
              className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                showMoreFilters || filters.method !== 'all' || filters.dateRange !== 'all' || filters.sort !== 'newest'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>More Filters</span>
            </button>
          </div>
        </div>

        {/* Category Quick Filter Buttons */}
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filter payments by category"
        >
          {TYPE_OPTIONS.map((opt) => {
            const active = filters.type === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setFilters((prev) => ({ ...prev, type: opt.value }))}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-emerald-500 text-slate-950 font-black'
                    : 'bg-slate-950 border border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Expandable Advanced Filters: Payment Method, Date Range, Custom Dates, Sort */}
        {showMoreFilters && (
          <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="payment-filter-method" className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Payment Method
              </label>
              <select
                id="payment-filter-method"
                value={filters.method}
                onChange={(e) => setFilters((prev) => ({ ...prev, method: e.target.value }))}
                className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
              >
                <option value="all">All Methods</option>
                {availableMethods.map((method) => (
                  <option key={method} value={method}>
                    {method}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="payment-filter-date" className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Date Period
              </label>
              <select
                id="payment-filter-date"
                value={filters.dateRange}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    dateRange: e.target.value as PaymentDateRangeFilter,
                    ...(e.target.value !== 'custom' ? { fromDate: '', toDate: '' } : {})
                  }))
                }
                className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
              >
                {DATE_RANGE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="payment-filter-sort" className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Sort By
              </label>
              <select
                id="payment-filter-sort"
                value={filters.sort}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, sort: e.target.value as PaymentSortOrder }))
                }
                className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={resetFilters}
                disabled={!filtersActive}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 disabled:opacity-40 cursor-pointer"
              >
                Clear All Filters
              </button>
            </div>

            {filters.dateRange === 'custom' && (
              <>
                <div className="space-y-1">
                  <label htmlFor="payment-filter-from" className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    From Date
                  </label>
                  <input
                    id="payment-filter-from"
                    type="date"
                    value={filters.fromDate}
                    onChange={(e) => setFilters((prev) => ({ ...prev, fromDate: e.target.value }))}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="payment-filter-to" className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    To Date
                  </label>
                  <input
                    id="payment-filter-to"
                    type="date"
                    value={filters.toDate}
                    onChange={(e) => setFilters((prev) => ({ ...prev, toDate: e.target.value }))}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Empty States */}
      {transactions.length === 0 ? (
        <div className="py-10 px-4 text-center text-xs text-slate-400 border border-slate-800 rounded-xl bg-slate-950/50">
          No payments yet.
        </div>
      ) : filteredTransactions.length === 0 ? (
        <div className="py-10 px-4 text-center space-y-2.5 border border-slate-800 rounded-xl bg-slate-950/50">
          <div className="text-xs font-bold text-slate-300">No payments match the selected filters.</div>
          <button
            type="button"
            onClick={resetFilters}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <>
          {/* Mobile List View */}
          <div className="md:hidden divide-y divide-slate-800 border border-slate-800 rounded-xl bg-slate-950/50">
            {filteredTransactions.map((tx) => {
              const status = getStatusPresentation(tx.status);
              const itemLabel = resolveTransactionItemLabel(tx);
              const escrow = String((tx as any).escrowStatus || '').toUpperCase();
              return (
                <div key={`mob-hist-${tx.id}`} className="p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{itemLabel}</div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                        {tx.type} · {tx.dateTime}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-black text-emerald-400 font-mono tabular-nums">
                        {tx.currency} {Number(tx.amount || 0).toLocaleString()}
                      </div>
                      <div className="text-[10px] font-bold text-slate-300 mt-0.5">
                        {status.label}
                        {escrow === 'HELD' ? ' · Escrow' : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-slate-400">
                    <span className="truncate">
                      {tx.paymentMethod}
                      {tx.transactionId ? ` · TID ${tx.transactionId}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectTransaction(tx)}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-bold text-[11px] shrink-0 cursor-pointer"
                    >
                      View details
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-950 text-slate-400 uppercase text-[10px] font-bold border-b border-slate-800">
                <tr>
                  <th className="py-3 px-4">Date &amp; Time</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4">Payment Method</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filteredTransactions.map((tx) => {
                  const status = getStatusPresentation(tx.status);
                  const escrow = String((tx as any).escrowStatus || '').toUpperCase();
                  return (
                    <tr key={tx.id} className="hover:bg-slate-800/50 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-semibold text-white whitespace-nowrap tabular-nums">
                        {tx.dateTime}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-emerald-400 whitespace-nowrap">
                        {tx.type}
                      </td>
                      <td className="py-3.5 px-4 text-slate-300">
                        <div className="max-w-[220px] truncate">{resolveTransactionItemLabel(tx)}</div>
                        {tx.transactionId && (
                          <div className="text-[10px] font-mono text-slate-500 truncate">
                            TID: {tx.transactionId}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-black text-white font-mono whitespace-nowrap tabular-nums">
                        {tx.currency} {Number(tx.amount || 0).toLocaleString()}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-300 whitespace-nowrap">
                        {tx.paymentMethod}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${status.className}`}>
                          {status.label}
                        </span>
                        {escrow === 'HELD' && (
                          <span className="ml-1.5 text-[10px] font-bold text-amber-300">· Escrow</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectTransaction(tx)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-bold text-[10px] cursor-pointer"
                        >
                          View details
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
