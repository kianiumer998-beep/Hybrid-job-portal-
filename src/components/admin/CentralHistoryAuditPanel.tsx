import React, { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw, Search, AlertTriangle, CheckCircle2, Clock3, Send, XCircle, ChevronLeft, ChevronRight, Eye, X } from 'lucide-react';
import { api } from '../../services/api';

type HistoryRow = {
  id: string; source: string; type: string; title: string; channel: string; provider: string;
  status: string; userId?: string; recipient?: string; createdAt: string; updatedAt?: string;
  relatedId?: string; attempts?: number; failureReason?: string; amount?: number; currency?: string;
  details?: Record<string, any>;
};
type SourceHealth = { source: string; status: 'ok' | 'limited' | 'error'; error?: string | null; recordsRead: number };

const statusTone = (status: string) => {
  const value = String(status || '').toLowerCase();
  if (['delivered', 'sent', 'created', 'success', 'completed', 'paid'].includes(value)) return 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30';
  if (value === 'refunded') return 'text-amber-300 bg-amber-500/10 border-amber-500/30';
  if (value.includes('fail') || value.includes('error')) return 'text-rose-300 bg-rose-500/10 border-rose-500/30';
  if (['skipped', 'cancelled', 'canceled'].includes(value)) return 'text-amber-300 bg-amber-500/10 border-amber-500/30';
  return 'text-sky-300 bg-sky-500/10 border-sky-500/30';
};
const safeCsvCell = (value: unknown) => {
  let raw = String(value ?? '');
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(raw)) raw = "'" + raw;
  return '"' + raw.replace(/"/g, '""') + '"';
};

export const CentralHistoryAuditPanel: React.FC<{ onOpenSchedulerSchedule?: (scheduleId: string, mode: 'edit' | 'duplicate') => void }> = ({ onOpenSchedulerSchedule }) => {
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [counts, setCounts] = useState<any>({});
  const [health, setHealth] = useState<SourceHealth[]>([]);
  const [partial, setPartial] = useState(false);
  const [sourceWarning, setSourceWarning] = useState('');
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [source, setSource] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState('');
  const [selected, setSelected] = useState<HistoryRow | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [reportData, setReportData] = useState<any>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [paymentProof, setPaymentProof] = useState<string | null>(null);
  const [paymentProofBusy, setPaymentProofBusy] = useState(false);
  const [broadcastReportData, setBroadcastReportData] = useState<any>(null);
  const [broadcastReportBusy, setBroadcastReportBusy] = useState(false);
  const [selectedFeeLogIds, setSelectedFeeLogIds] = useState<string[]>([]);

  useEffect(() => {
    const timer = window.setTimeout(() => { setPage(1); setAppliedQuery(query.trim()); }, 350);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const result = await api.broadcasts.getCentralHistory({
        q: appliedQuery, source: source === 'ALL' ? '' : source, status: status === 'ALL' ? '' : status,
        from: fromDate, to: toDate, limit: 50, page
      });
      if (!result?.success) throw new Error(result?.message || 'Central history could not be loaded.');
      setRows(Array.isArray(result.rows) ? result.rows : []);
      setSelectedFeeLogIds([]);
      setCounts(result.counts || {});
      setHealth(Array.isArray(result.sourceHealth) ? result.sourceHealth : []);
      setPartial(Boolean(result.partial));
      setSourceWarning(String(result.warning || ''));
      setTotalPages(Math.max(1, Math.ceil((Number(result.pagination?.totalCandidates ?? result.counts?.total) || 0) / 50)));
      setLastUpdated(new Date().toISOString());
    } catch (e: any) {
      setError(e?.message || 'Central history could not be loaded.');
    } finally { setLoading(false); }
  }, [appliedQuery, source, status, fromDate, toDate, page]);

  useEffect(() => { void load(); }, [load]);

  const runSmsAction = async (item: HistoryRow, resend: boolean) => {
    if (item.source !== 'Android SMS Queue') return;
    if (resend && !window.confirm('This SMS may already have been sent. Resending can create a duplicate message. Continue?')) return;
    if (!resend && !window.confirm('Retry this failed SMS using the existing Android SIM gateway queue?')) return;
    setActionBusyId(item.id); setActionError(''); setActionNotice('');
    try {
      const result: any = await api.communicationProviders.retryAndroidSms(item.id, resend);
      if (!result?.success) throw new Error(result?.message || (resend ? 'Resend failed.' : 'Retry failed.'));
      setActionNotice(result.message || (resend ? 'SMS queued for resend.' : 'SMS queued for retry.'));
      await load();
      setSelected(null);
    } catch (e: any) {
      setActionError(e?.message || 'SMS action failed.');
    } finally { setActionBusyId(null); }
  };

  const completeSms = async (item: HistoryRow) => {
    if (item.source !== 'Android SMS Queue' || !window.confirm('Mark this SMS complete? It will not be sent again.')) return;
    setActionBusyId(item.id); setActionError(''); setActionNotice('');
    try {
      const result: any = await api.communicationProviders.completeAndroidSms(item.id);
      if (!result?.success) throw new Error(result?.message || 'Could not complete SMS.');
      setActionNotice(result.message || 'SMS marked complete.');
      await load(); setSelected(null);
    } catch (e: any) { setActionError(e?.message || 'Could not complete SMS.'); }
    finally { setActionBusyId(null); }
  };

  const runBroadcastRecipientAction = async (item: HistoryRow, resend: boolean) => {
    const campaignId = String(item.relatedId || '');
    const subscriberId = String(item.userId || '');
    const channel = item.channel as 'Email' | 'WhatsApp' | 'SMS';
    if (!campaignId || !subscriberId || !['Email', 'WhatsApp', 'SMS'].includes(channel)) {
      setActionError('Original campaign, recipient or channel reference is missing. Open the original Broadcast history to review this record.');
      return;
    }
    if (resend && !window.confirm('This recipient was already sent or delivered. Resending may create a duplicate. Continue?')) return;
    if (!resend && !window.confirm('Retry this failed recipient using the original campaign delivery handler?')) return;
    setActionBusyId(item.id); setActionError(''); setActionNotice('');
    try {
      const result: any = await api.broadcasts.dispatchSingleRecipient(campaignId, subscriberId, { channel, resend });
      if (!result?.success) throw new Error(result?.message || 'Recipient action failed.');
      setActionNotice(result.message || (resend ? 'Recipient resend requested.' : 'Recipient retry requested.'));
      await load(); setSelected(null);
    } catch (e: any) { setActionError(e?.message || 'Recipient action failed.'); }
    finally { setActionBusyId(null); }
  };

  const confirmManualWhatsApp = async (item: HistoryRow) => {
    const campaignId = String(item.relatedId || '');
    const subscriberId = String(item.userId || '');
    if (item.channel !== 'WhatsApp' || !campaignId || !subscriberId) return;
    if (!window.confirm('Confirm that you manually pressed Send in the WhatsApp chat? Only confirm after the message was actually sent.')) return;
    setActionBusyId(item.id); setActionError(''); setActionNotice('');
    try {
      const result: any = await api.broadcasts.confirmAndroidAssistedWhatsAppSend(campaignId, subscriberId);
      if (!result?.success) throw new Error(result?.message || 'WhatsApp send confirmation failed.');
      setActionNotice(result.message || 'Manual WhatsApp send confirmation recorded.');
      await load(); setSelected(null);
    } catch (e: any) { setActionError(e?.message || 'WhatsApp send confirmation failed.'); }
    finally { setActionBusyId(null); }
  };

  const runScheduleControl = async (item: HistoryRow, action: 'pause' | 'resume' | 'cancel' | 'run' | 'retry-failed') => {
    const scheduleId = String(item.details?.scheduleId || item.relatedId || '');
    if (!scheduleId) { setActionError('Schedule reference is missing.'); return; }
    const prompts: Record<string, string> = { pause: 'Pause this schedule?', resume: 'Resume this schedule?', cancel: 'Cancel this schedule and its pending occurrences? Delivery history will be preserved.', run: 'Run this schedule now? Existing delivery protections will prevent replay of accepted or uncertain deliveries.', 'retry-failed': 'Retry only explicitly failed deliveries? Accepted, queued, skipped and uncertain deliveries will not be resent.' };
    if (!window.confirm(prompts[action])) return;
    setActionBusyId(item.id); setActionError(''); setActionNotice('');
    try {
      const result: any = await api.broadcasts.controlUnifiedSchedule(scheduleId, action);
      if (!result?.success) throw new Error(result?.message || 'Scheduler retry failed.');
      setActionNotice(result.message || (action === 'retry-failed' ? 'Failed scheduler deliveries queued for retry.' : `Schedule ${action} completed.`));
      await load(); setSelected(null);
    } catch (e: any) { setActionError(e?.message || 'Scheduler retry failed.'); }
    finally { setActionBusyId(null); }
  };

  const runSchedulerAction = async (item: HistoryRow) => runScheduleControl(item, 'retry-failed');

  const runCampaignAction = async (item: HistoryRow, dispatch: boolean) => {
    const campaignId = String(item.relatedId || item.id || '');
    if (!campaignId) return;
    if (!window.confirm(dispatch ? 'Dispatch this campaign using its original provider and consent checks?' : 'Retry only failed recipients in this campaign?')) return;
    setActionBusyId(item.id); setActionError(''); setActionNotice('');
    try {
      const result: any = await api.broadcasts.dispatchCampaign(campaignId, dispatch ? {} : { retryFailedOnly: true });
      if (!result?.success) throw new Error(result?.message || 'Campaign action failed.');
      setActionNotice(result.message || (dispatch ? 'Campaign dispatch requested.' : 'Failed campaign recipients queued.'));
      await load(); setSelected(null);
    } catch (e: any) { setActionError(e?.message || 'Campaign action failed.'); }
    finally { setActionBusyId(null); }
  };

  const viewBroadcastReport = async (item: HistoryRow) => {
    if (item.source !== 'Broadcast Campaign') return;
    const campaignId = String(item.relatedId || item.id || '');
    if (!campaignId) return;
    setSelected(item);
    setBroadcastReportBusy(true);
    setBroadcastReportData(null);
    setActionError('');
    try {
      const [summaryResult, historyResult] = await Promise.all([
        api.broadcasts.getRecipientSummary(campaignId),
        api.broadcasts.getRecipientHistory(campaignId, 1, 100, 'ALL')
      ]);
      if (!summaryResult?.success) throw new Error(summaryResult?.message || 'Recipient summary could not be loaded.');
      if (!historyResult?.success) throw new Error(historyResult?.message || 'Recipient delivery report could not be loaded.');
      setBroadcastReportData({
        summary: summaryResult.summary || {},
        items: Array.isArray(historyResult.items) ? historyResult.items : [],
        total: Number(historyResult.total || 0),
        pageSize: 100
      });
    } catch (e: any) {
      setActionError(e?.message || 'Recipient delivery report could not be loaded.');
    } finally {
      setBroadcastReportBusy(false);
    }
  };

  const viewTransactionalReport = async (item: HistoryRow) => {
    const messageId = String(item.details?.messageId || item.relatedId || item.id || '');
    if (!messageId) return;
    setReportBusy(true); setReportData(null); setActionError('');
    try {
      const result: any = await api.broadcasts.getTransactionalMessageReport(messageId);
      if (!result?.success) throw new Error(result?.message || 'Transactional report could not be loaded.');
      setReportData(result.report || result);
    } catch (e: any) { setActionError(e?.message || 'Transactional report could not be loaded.'); }
    finally { setReportBusy(false); }
  };

  const viewPaymentProof = async (item: HistoryRow) => {
    if (item.source !== 'Payment Transaction' || item.details?.hasProofScreenshot !== true) return;
    setSelected(item);
    setPaymentProof(null);
    setPaymentProofBusy(true);
    setActionError('');
    try {
      const result = await api.transactions.getProof(item.id);
      if (!result?.success) throw new Error(result?.message || 'Payment proof could not be loaded.');
      setPaymentProof(result.proofScreenshotUrl || null);
      if (!result.proofScreenshotUrl) setActionNotice('No receipt image is attached to this transaction.');
    } catch (e: any) {
      setActionError(e?.message || 'Payment proof could not be loaded.');
    } finally {
      setPaymentProofBusy(false);
    }
  };

  const verifyPayment = async (item: HistoryRow, action: 'approve' | 'reject') => {
    if (item.source !== 'Payment Transaction' || item.status !== 'Pending') return;
    const promptText = action === 'approve'
      ? 'Optional approval note (leave blank for the standard admin note):'
      : 'Enter a reason for rejecting this payment:';
    const entered = window.prompt(promptText, action === 'approve' ? 'Verified and approved by admin' : '');
    if (entered === null) return;
    if (action === 'reject' && !entered.trim()) {
      setActionError('A rejection reason is required.');
      return;
    }
    const confirmation = action === 'approve'
      ? 'Approve this payment? The original payment handler may credit the wallet or activate the purchased service.'
      : 'Reject this payment? The original payment handler will record the rejection and may allow proof resubmission.';
    if (!window.confirm(confirmation)) return;
    setActionBusyId(item.id);
    setActionError('');
    setActionNotice('');
    try {
      const result: any = await api.transactions.verify(item.id, action, action === 'approve' ? (entered.trim() || 'Verified and approved by admin') : undefined, action === 'reject' ? entered.trim() : undefined);
      const expected = action === 'approve' ? 'Success' : 'Failed';
      if (!result?.success || result?.transaction?.status !== expected) {
        throw new Error(result?.message || 'Payment verification did not complete with the expected status.');
      }
      setActionNotice(result.message || (action === 'approve' ? 'Payment approved through the original verification workflow.' : 'Payment rejected through the original verification workflow.'));
      await load();
      setSelected(null);
      setPaymentProof(null);
    } catch (e: any) {
      setActionError(e?.message || 'Payment verification failed.');
    } finally {
      setActionBusyId(null);
    }
  };

  const archiveFeeLog = async (item: HistoryRow) => {
    if (item.source !== 'Fee Log' || !item.id) return;
    if (!window.confirm('Archive this Fee Log entry from the Fee Log view? The original payment transaction and financial records will remain unchanged.')) return;
    setActionBusyId(item.id); setActionError(''); setActionNotice('');
    try {
      const result: any = await api.feeLogs.delete(item.id);
      if (!result?.success) throw new Error(result?.message || 'Fee Log archive failed.');
      setActionNotice(result.message || 'Fee Log entry archived. Original payment transaction preserved.');
      await load();
      setSelected(null);
    } catch (e: any) {
      setActionError(e?.message || 'Fee Log archive failed. Check finance.manage / payments.manage permission.');
    } finally { setActionBusyId(null); }
  };

  const bulkArchiveFeeLogs = async () => {
    const ids = Array.from(new Set(selectedFeeLogIds.filter(Boolean)));
    if (!ids.length) return;
    if (!window.confirm('Archive ' + ids.length + ' selected Fee Log entries? Original payment transactions and financial records will remain unchanged.')) return;
    setActionBusyId('fee-log-bulk'); setActionError(''); setActionNotice('');
    try {
      const result: any = await api.feeLogs.bulkDelete(ids);
      if (!result?.success) throw new Error(result?.message || 'Bulk Fee Log archive failed.');
      setActionNotice(result.message || String(Number(result.archivedCount || 0)) + ' Fee Log entries archived. Original payments preserved.');
      setSelectedFeeLogIds([]);
      await load();
    } catch (e: any) {
      setActionError(e?.message || 'Bulk Fee Log archive failed. Check finance.manage / payments.manage permission.');
    } finally { setActionBusyId(null); }
  };

  const clearFilters = () => { setQuery(''); setAppliedQuery(''); setSource('ALL'); setStatus('ALL'); setFromDate(''); setToDate(''); setPage(1); };
  const exportCsv = () => {
    const columns: (keyof HistoryRow)[] = ['id', 'source', 'type', 'title', 'channel', 'provider', 'status', 'userId', 'recipient', 'createdAt', 'updatedAt', 'relatedId', 'attempts', 'failureReason', 'amount', 'currency'];
    const csv = [columns.join(','), ...rows.map(item => columns.map(key => safeCsvCell(item[key] && typeof item[key] === 'object' ? JSON.stringify(item[key]) : item[key])).join(','))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = 'central-history-page-' + page + '-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section className="space-y-3 text-white">
      <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2"><Activity className="h-5 w-5 text-indigo-300" /><div><h3 className="font-black">Central History & Audit Center</h3><p className="text-xs text-slate-300">Combined history and report view. Actions use verified original handlers; source history remains available.</p></div></div>
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 px-3 py-2 text-xs font-bold disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
        </div>
      </div>
      {(actionNotice || actionError) && <div className={`rounded-lg border p-3 text-xs ${actionError ? 'border-rose-500/30 bg-rose-500/10 text-rose-200' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'}`}>{actionError || actionNotice}</div>}
      {partial && <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-100"><strong>Partial history warning:</strong> {sourceWarning || 'One or more sources failed or reached the current read window.'} Review Source Health below before relying on totals.</div>}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
        {[
          ['Total matching', counts.total ?? rows.length, Activity],
          ['Delivered', counts.delivered ?? 0, CheckCircle2],
          ['Sent', counts.sent ?? 0, Send],
          ['Approved', counts.approved ?? 0, CheckCircle2],
          ['Payment Review', counts.review ?? 0, Clock3],
          ['Active Subs', counts.activeSubscriptions ?? 0, CheckCircle2],
          ['Expiring Subs', counts.expiringSubscriptions ?? 0, Clock3],
          ['Expired Subs', counts.expiredSubscriptions ?? 0, AlertTriangle],
          ['Fee Logs', counts.feeLogs ?? 0, Activity],
          ['Paid Fees', counts.paidFees ?? 0, CheckCircle2],
          ['Pending Fees', counts.pendingFees ?? 0, Clock3],
          ['Failed Fees', counts.failedFees ?? 0, AlertTriangle],
          ['Pending', counts.pending ?? 0, Clock3],
          ['Failed', counts.failed ?? 0, AlertTriangle],
          ['Skipped', counts.skipped ?? 0, XCircle]
        ].map(([label, value, Icon]: any) => <div key={label} className="rounded-xl border border-slate-700 bg-slate-900 p-3"><div className="flex items-center justify-between text-slate-400"><span className="text-[10px] font-bold uppercase">{label}</span><Icon className="h-3.5 w-3.5" /></div><div className="mt-1 text-xl font-black">{value}</div></div>)}
      </div>
      <div className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-slate-900 p-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          <label className="relative sm:col-span-2"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search title, user ID, campaign, fee or transaction..." className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-xs text-white" /></label>
          <select value={source} onChange={e => { setSource(e.target.value); setPage(1); }} aria-label="Filter by source" className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs"><option value="ALL">All sources</option>{['Admin Audit','Android SMS Queue','Broadcast Campaign','Broadcast Recipient','Fee Log','In-App Notification','Payment Transaction','Scheduler','Scheduler Delivery','Subscription','Subscription Delivery','Transactional Delivery','Transactional Job'].map(item => <option key={item}>{item}</option>)}</select>
          <select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }} aria-label="Filter by status" className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs"><option value="ALL">All statuses</option>{['Active','Created','Delivered','Dispatching','Expired','Expiring Soon','Failed','Partially Sent','Paid','Pending','Processing','Queued','Refunded','Sent','Success','Verifying','VerificationUncertain','Skipped','WaitingForProvider','Waiting_Event','Cancelled','Completed'].map(item => <option key={item}>{item}</option>)}</select>
          <div className="flex gap-2"><input type="date" value={fromDate} onChange={e => { setFromDate(e.target.value); setPage(1); }} aria-label="From date" className="min-w-0 w-1/2 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs" /><input type="date" value={toDate} onChange={e => { setToDate(e.target.value); setPage(1); }} aria-label="To date" className="min-w-0 w-1/2 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs" /></div>
        </div>
        <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={clearFilters} className="rounded-lg border border-slate-600 px-3 py-2 text-xs font-bold">Clear filters</button><button type="button" onClick={exportCsv} disabled={!rows.length} className="rounded-lg border border-emerald-600/50 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-200 disabled:opacity-40">Export current page CSV</button></div>
      </div>
      <details className="rounded-xl border border-slate-800 bg-slate-900 p-3" open>
        <summary className="cursor-pointer text-xs font-bold">Source Health ({health.filter(x => x.status === 'ok').length}/{health.length} healthy)</summary>
        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">{health.map(item => <div key={item.source} className="rounded-lg border border-slate-700 p-2 text-xs"><div className="flex justify-between gap-2"><strong>{item.source}</strong><span className={item.status === 'ok' ? 'text-emerald-300' : item.status === 'limited' ? 'text-amber-300' : 'text-rose-300'}>{item.status === 'ok' ? 'Available' : item.status === 'limited' ? 'Read limited' : 'Read failed'}</span></div><div className="mt-1 text-slate-400">Records loaded: {item.recordsRead}{item.error ? ' · ' + item.error : ''}</div>{item.status === 'limited' && <div className="mt-1 text-amber-300">Safe read cap reached; older records may not be included.</div>}</div>)}</div>
      </details>
      {error && <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</div>}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-2 text-xs"><strong>Activity Records ({rows.length} on this page)</strong><span className="text-slate-500">{lastUpdated ? 'Updated ' + new Date(lastUpdated).toLocaleTimeString() : 'Not loaded'}</span></div>
        {selectedFeeLogIds.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs"><span className="text-amber-100">{selectedFeeLogIds.length} Fee Log entries selected. Payment transactions will not be deleted.</span><button type="button" disabled={actionBusyId === 'fee-log-bulk'} onClick={() => void bulkArchiveFeeLogs()} className="rounded border border-rose-500/40 px-3 py-1.5 font-bold text-rose-200 disabled:opacity-40">{actionBusyId === 'fee-log-bulk' ? 'Archiving…' : 'Archive selected Fee Logs'}</button></div>}
        <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-slate-950 text-slate-400"><tr>{['Activity','Source','Channel / Provider','Status','User / Recipient','Time','Reference','Details'].map(h => <th key={h} className="px-3 py-3 font-bold">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-800">
          {rows.map(item => <tr key={item.source + ':' + item.id} className="hover:bg-slate-800/50"><td className="max-w-[240px] px-3 py-3"><div className="flex items-start gap-2">{item.source === 'Fee Log' && <input type="checkbox" aria-label="Select Fee Log entry for archive" checked={selectedFeeLogIds.includes(item.id)} onChange={event => setSelectedFeeLogIds(current => event.target.checked ? Array.from(new Set([...current, item.id])) : current.filter(id => id !== item.id))} className="mt-0.5 h-3.5 w-3.5 accent-amber-400" />}<div><div className="font-bold text-slate-100">{item.title}</div><div className="mt-1 text-[10px] text-slate-500">{item.type} · {item.id.slice(0, 36)}</div></div></div></td><td className="px-3 py-3 text-slate-300">{item.source}</td><td className="px-3 py-3"><div>{item.channel}</div><div className="text-[10px] text-slate-500">{item.provider}</div></td><td className="px-3 py-3"><span className={`inline-flex rounded-md border px-2 py-1 text-[10px] font-bold ${statusTone(item.status)}`}>{item.status}</span></td><td className="px-3 py-3"><div>{item.userId || '—'}</div><div className="text-[10px] text-slate-500">{item.recipient || ''}</div></td><td className="px-3 py-3 text-slate-300">{item.createdAt ? new Date(item.createdAt).toLocaleString() : '—'}</td><td className="px-3 py-3 text-slate-400">{item.relatedId || '—'}{item.attempts !== undefined && <div className="text-[10px]">Attempts: {item.attempts}</div>}</td><td className="px-3 py-3"><div className="flex flex-wrap gap-1"><button type="button" onClick={() => { setSelected(item); setReportData(null); setPaymentProof(null); setPaymentProofBusy(false); setBroadcastReportData(null); setBroadcastReportBusy(false); }} className="inline-flex items-center gap-1 rounded border border-slate-600 px-2 py-1"><Eye className="h-3 w-3" /> Details / Report</button>{item.source === 'Broadcast Campaign' && ['draft','pending','queued','scheduled'].includes(item.status.toLowerCase()) && <button type="button" disabled={actionBusyId === item.id} onClick={() => void runCampaignAction(item, true)} className="rounded border border-emerald-500/40 px-2 py-1 text-emerald-200 disabled:opacity-40">Dispatch</button>}{item.source === 'Broadcast Campaign' && ['failed','partially sent','partially_sent'].includes(item.status.toLowerCase()) && <button type="button" disabled={actionBusyId === item.id} onClick={() => void runCampaignAction(item, false)} className="rounded border border-amber-500/40 px-2 py-1 text-amber-200 disabled:opacity-40">Retry failed</button>}{item.source === 'Broadcast Recipient' && item.status.toLowerCase() === 'failed' && <button type="button" disabled={actionBusyId === item.id} onClick={() => void runBroadcastRecipientAction(item, false)} className="rounded border border-amber-500/40 px-2 py-1 text-amber-200 disabled:opacity-40">Retry</button>}{item.source === 'Broadcast Recipient' && item.channel === 'WhatsApp' && item.status.toLowerCase() === 'waitingforprovider' && <button type="button" disabled={actionBusyId === item.id} onClick={() => void confirmManualWhatsApp(item)} className="rounded border border-emerald-500/40 px-2 py-1 text-emerald-200 disabled:opacity-40">Confirm sent</button>}{item.source === 'Broadcast Recipient' && ['sent','delivered'].includes(item.status.toLowerCase()) && <button type="button" disabled={actionBusyId === item.id} onClick={() => void runBroadcastRecipientAction(item, true)} className="rounded border border-sky-500/40 px-2 py-1 text-sky-200 disabled:opacity-40">Resend</button>}{item.source === 'Scheduler' && ['scheduled','waiting_event'].includes(item.status.toLowerCase()) && <><button type="button" disabled={actionBusyId === item.id} onClick={() => void runScheduleControl(item, 'pause')} className="rounded border border-amber-500/40 px-2 py-1 text-amber-200">Pause</button><button type="button" disabled={actionBusyId === item.id} onClick={() => void runScheduleControl(item, 'run')} className="rounded border border-emerald-500/40 px-2 py-1 text-emerald-200">Run now</button></>}{item.source === 'Scheduler' && ['paused','failed','attention required','cancelled'].includes(item.status.toLowerCase()) && <button type="button" disabled={actionBusyId === item.id} onClick={() => void runScheduleControl(item, 'resume')} className="rounded border border-sky-500/40 px-2 py-1 text-sky-200">Resume</button>}{item.source === 'Scheduler' && ['scheduled','waiting_event','paused','failed','attention required'].includes(item.status.toLowerCase()) && <button type="button" disabled={actionBusyId === item.id} onClick={() => void runScheduleControl(item, 'cancel')} className="rounded border border-rose-500/40 px-2 py-1 text-rose-200">Cancel</button>}{item.source === 'Scheduler' && ['failed','attention required'].includes(item.status.toLowerCase()) && <button type="button" disabled={actionBusyId === item.id} onClick={() => void runScheduleControl(item, 'retry-failed')} className="rounded border border-amber-500/40 px-2 py-1 text-amber-200">Retry failed</button>}{item.source === 'Scheduler Delivery' && item.status.toLowerCase() === 'failed' && <button type="button" disabled={actionBusyId === item.id} onClick={() => void runSchedulerAction(item)} className="rounded border border-amber-500/40 px-2 py-1 text-amber-200 disabled:opacity-40">Retry failed</button>}{item.source === 'Payment Transaction' && item.status === 'Pending' && <><button type="button" disabled={actionBusyId === item.id} onClick={() => void verifyPayment(item, 'approve')} className="rounded border border-emerald-500/40 px-2 py-1 text-emerald-200 disabled:opacity-40">Approve</button><button type="button" disabled={actionBusyId === item.id} onClick={() => void verifyPayment(item, 'reject')} className="rounded border border-rose-500/40 px-2 py-1 text-rose-200 disabled:opacity-40">Reject</button></>}{item.source === 'Payment Transaction' && item.details?.hasProofScreenshot === true && <button type="button" disabled={paymentProofBusy} onClick={() => void viewPaymentProof(item)} className="rounded border border-indigo-500/40 px-2 py-1 text-indigo-200 disabled:opacity-40">View proof</button>}{item.source === 'Fee Log' && <button type="button" disabled={actionBusyId === item.id} onClick={() => void archiveFeeLog(item)} className="rounded border border-rose-500/40 px-2 py-1 text-rose-200 disabled:opacity-40">Archive fee log</button>}{item.source === 'Scheduler' && onOpenSchedulerSchedule && <><button type="button" onClick={() => onOpenSchedulerSchedule(String(item.relatedId || item.id), 'edit')} className="rounded border border-indigo-500/40 px-2 py-1 text-indigo-200">Edit</button><button type="button" onClick={() => onOpenSchedulerSchedule(String(item.relatedId || item.id), 'duplicate')} className="rounded border border-sky-500/40 px-2 py-1 text-sky-200">Duplicate</button></>}{item.source === 'Broadcast Campaign' && <button type="button" disabled={broadcastReportBusy} onClick={() => void viewBroadcastReport(item)} className="rounded border border-emerald-500/40 px-2 py-1 text-emerald-200 disabled:opacity-40">Recipient report</button>}{['Transactional Job','Transactional Delivery'].includes(item.source) && <button type="button" disabled={reportBusy} onClick={() => { setSelected(item); void viewTransactionalReport(item); }} className="rounded border border-indigo-500/40 px-2 py-1 text-indigo-200 disabled:opacity-40">View report</button>}{item.source === 'Android SMS Queue' && item.status.toLowerCase() === 'failed' && <button type="button" disabled={actionBusyId === item.id} onClick={() => void runSmsAction(item, false)} className="rounded border border-amber-500/40 px-2 py-1 text-amber-200 disabled:opacity-40">{actionBusyId === item.id ? 'Working…' : 'Retry'}</button>}{item.source === 'Android SMS Queue' && (item.status.toLowerCase() === 'queued' || (item.status.toLowerCase() === 'sent' && item.details?.deliveryStatus === 'pending')) && <button type="button" disabled={actionBusyId === item.id} onClick={() => void completeSms(item)} className="rounded border border-emerald-500/40 px-2 py-1 text-emerald-200 disabled:opacity-40">Complete</button>}{item.source === 'Android SMS Queue' && ['sent','delivered'].includes(item.status.toLowerCase()) && <button type="button" disabled={actionBusyId === item.id} onClick={() => void runSmsAction(item, true)} className="rounded border border-sky-500/40 px-2 py-1 text-sky-200 disabled:opacity-40">{actionBusyId === item.id ? 'Working…' : 'Resend'}</button>}</div></td></tr>)}
          {!loading && rows.length === 0 && <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-500">No matching history records were found.</td></tr>}
          {loading && rows.length === 0 && <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-400">Loading combined history...</td></tr>}
        </tbody></table></div>
        <div className="flex items-center justify-between gap-3 border-t border-slate-800 px-3 py-3 text-xs"><span className="text-slate-400">Page {page} of {totalPages} · {counts.total ?? 0} matching records</span><div className="flex gap-2"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage(p => Math.max(1, p - 1))} className="inline-flex items-center gap-1 rounded border border-slate-600 px-3 py-2 disabled:opacity-40"><ChevronLeft className="h-3 w-3" /> Previous</button><button type="button" disabled={page >= totalPages || loading} onClick={() => setPage(p => p + 1)} className="inline-flex items-center gap-1 rounded border border-slate-600 px-3 py-2 disabled:opacity-40">Next <ChevronRight className="h-3 w-3" /></button></div></div>
      </div>
      {selected && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3" role="dialog" aria-modal="true" aria-label="History record details"><div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-700 bg-slate-950 p-4 shadow-2xl"><div className="mb-3 flex items-center justify-between"><div><h4 className="font-black">History Record Details & Delivery Report</h4><p className="mt-1 text-[10px] text-slate-400">Source: {selected.source} · Status: {selected.status}</p></div><button type="button" onClick={() => { setSelected(null); setPaymentProof(null); setPaymentProofBusy(false); setBroadcastReportData(null); setBroadcastReportBusy(false); }} aria-label="Close details" className="rounded border border-slate-600 p-2"><X className="h-4 w-4" /></button></div><dl className="grid grid-cols-1 sm:grid-cols-2 gap-2">{Object.entries({ ...selected, ...(selected.details || {}) }).filter(([key]) => key !== 'details').map(([key, value]) => <div key={key} className="rounded-lg border border-slate-800 p-2"><dt className="text-[10px] uppercase text-slate-500">{key}</dt><dd className="mt-1 break-words text-xs text-slate-100">{value === undefined || value === '' ? '—' : String(value)}</dd></div>)}</dl><div className="mt-3 space-y-2"><div className="rounded-lg border border-slate-800 bg-slate-900 p-3"><div className="text-[10px] font-bold uppercase text-slate-400">Report summary</div><div className="mt-1 text-xs text-slate-200">{selected.status === 'Failed' ? 'Delivery failed. Review the failure reason and original source history before taking action.' : selected.status === 'Delivered' ? 'Delivery is marked delivered by the recorded source.' : selected.status === 'Sent' ? 'The source accepted or recorded this as sent; carrier delivery may be separate.' : ['Pending','Queued','Processing','Dispatching','WaitingForProvider'].includes(selected.status) ? 'This record is waiting or being processed by its original delivery system.' : 'This is an informational or administrative record.'}</div>{selected.failureReason && <div className="mt-2 break-words text-xs text-rose-200"><strong>Failure / note:</strong> {selected.failureReason}</div>}</div>{selected.source === 'Android SMS Queue' && selected.status === 'Failed' && <button type="button" disabled={actionBusyId === selected.id} onClick={() => void runSmsAction(selected, false)} className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-bold text-amber-200 disabled:opacity-40">{actionBusyId === selected.id ? 'Retrying…' : 'Retry through Android SIM Gateway'}</button>}{selected.source === 'Android SMS Queue' && (selected.status === 'Queued' || (selected.status === 'Sent' && selected.details?.deliveryStatus === 'pending')) && <button type="button" disabled={actionBusyId === selected.id} onClick={() => void completeSms(selected)} className="rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-200 disabled:opacity-40">{actionBusyId === selected.id ? 'Completing…' : 'Mark Complete (do not send)'}</button>}{selected.source === 'Android SMS Queue' && ['Sent','Delivered'].includes(selected.status) && <button type="button" disabled={actionBusyId === selected.id} onClick={() => void runSmsAction(selected, true)} className="rounded-lg border border-sky-500/40 px-3 py-2 text-xs font-bold text-sky-200 disabled:opacity-40">{actionBusyId === selected.id ? 'Resending…' : 'Resend SMS (possible duplicate)'}</button>}{selected.source === 'Payment Transaction' && <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3"><div className="text-xs font-bold text-emerald-200">Original Payment Verification</div>{selected.status === 'Pending' && <div className="flex flex-wrap gap-2"><button type="button" disabled={actionBusyId === selected.id} onClick={() => void verifyPayment(selected, 'approve')} className="rounded border border-emerald-500/40 px-3 py-2 text-xs text-emerald-200 disabled:opacity-40">Approve payment</button><button type="button" disabled={actionBusyId === selected.id} onClick={() => void verifyPayment(selected, 'reject')} className="rounded border border-rose-500/40 px-3 py-2 text-xs text-rose-200 disabled:opacity-40">Reject payment</button></div>}{selected.details?.hasProofScreenshot === true && <button type="button" disabled={paymentProofBusy} onClick={() => void viewPaymentProof(selected)} className="rounded border border-indigo-500/40 px-3 py-2 text-xs text-indigo-200 disabled:opacity-40">{paymentProofBusy ? 'Loading proof…' : 'Load receipt proof'}</button>}{paymentProofBusy && <p className="text-xs text-slate-300">Loading receipt image from the original payment proof endpoint…</p>}{paymentProof && <img src={paymentProof} alt="Payment receipt proof" className="max-h-[420px] w-full rounded-lg border border-slate-700 bg-black object-contain" />}</div>}{selected.source === 'Broadcast Campaign' && <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div className="text-xs font-bold text-emerald-200">Original Sent / Failed Recipient Report</div><button type="button" disabled={broadcastReportBusy} onClick={() => void viewBroadcastReport(selected)} className="rounded border border-emerald-500/40 px-2 py-1 text-[11px] text-emerald-200 disabled:opacity-40">{broadcastReportBusy ? 'Loading…' : 'Refresh report'}</button></div>{broadcastReportBusy && <p className="mt-2 text-xs text-slate-300">Loading original recipient report…</p>}{broadcastReportData && <><div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">{Object.entries(broadcastReportData.summary?.counts || {}).map(([key,value]) => <div key={key} className="rounded border border-slate-700 p-2"><div className="text-slate-400">{key}</div><strong className="text-white">{String(value)}</strong></div>)}</div><div className="mt-2 text-[10px] text-slate-400">Showing {broadcastReportData.items.length} of {broadcastReportData.total} recipients (first 100 from the original report).</div><div className="mt-2 max-h-64 space-y-1 overflow-auto">{broadcastReportData.items.map((entry: any, index: number) => <div key={String(entry.id || entry.subscriberId || index) + ':' + String(entry.channel || '')} className="rounded border border-slate-800 p-2 text-[11px]"><div className="flex flex-wrap justify-between gap-2"><strong>{entry.recipientName || entry.subscriberId || 'Recipient'}</strong><span>{entry.channel} · {entry.status}</span></div><div className="mt-1 text-slate-400">Attempts: {entry.attempts ?? 0}{entry.error || entry.failureReason ? ' · ' + String(entry.error || entry.failureReason).slice(0,180) : ''}</div></div>)}</div></>}</div>}{reportBusy && <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-200">Loading original transactional delivery report…</div>}{reportData && <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3"><div className="mb-2 text-xs font-bold text-indigo-200">Original Transactional Report</div><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-[10px] text-slate-200">{JSON.stringify(reportData, null, 2)}</pre></div>}{selected.source === 'Broadcast Recipient' && selected.status === 'Failed' && <button type="button" disabled={actionBusyId === selected.id} onClick={() => void runBroadcastRecipientAction(selected, false)} className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-bold text-amber-200 disabled:opacity-40">Retry this recipient</button>}{selected.source === 'Broadcast Recipient' && selected.channel === 'WhatsApp' && selected.status === 'WaitingForProvider' && <button type="button" disabled={actionBusyId === selected.id} onClick={() => void confirmManualWhatsApp(selected)} className="rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-200 disabled:opacity-40">Confirm manual WhatsApp send</button>}{selected.source === 'Broadcast Recipient' && ['Sent','Delivered'].includes(selected.status) && <button type="button" disabled={actionBusyId === selected.id} onClick={() => void runBroadcastRecipientAction(selected, true)} className="rounded-lg border border-sky-500/40 px-3 py-2 text-xs font-bold text-sky-200 disabled:opacity-40">Resend this recipient (possible duplicate)</button>}{selected.source === 'Fee Log' && <button type="button" disabled={actionBusyId === selected.id} onClick={() => void archiveFeeLog(selected)} className="rounded-lg border border-rose-500/40 px-3 py-2 text-xs text-rose-200 disabled:opacity-40">Archive Fee Log entry (payment preserved)</button>}{selected.source === 'Scheduler' && onOpenSchedulerSchedule && <div className="flex flex-wrap gap-2"><button type="button" onClick={() => onOpenSchedulerSchedule(String(selected.relatedId || selected.id), 'edit')} className="rounded-lg border border-indigo-500/40 px-3 py-2 text-xs text-indigo-200">Edit in Scheduler</button><button type="button" onClick={() => onOpenSchedulerSchedule(String(selected.relatedId || selected.id), 'duplicate')} className="rounded-lg border border-sky-500/40 px-3 py-2 text-xs text-sky-200">Duplicate in Scheduler</button></div>}{selected.source === 'Scheduler' && <div className="flex flex-wrap gap-2">{['scheduled','waiting_event'].includes(selected.status.toLowerCase()) && <><button type="button" onClick={() => void runScheduleControl(selected, 'pause')} className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs text-amber-200">Pause</button><button type="button" onClick={() => void runScheduleControl(selected, 'run')} className="rounded-lg border border-emerald-500/40 px-3 py-2 text-xs text-emerald-200">Run now</button></>}{['paused','failed','attention required','cancelled'].includes(selected.status.toLowerCase()) && <button type="button" onClick={() => void runScheduleControl(selected, 'resume')} className="rounded-lg border border-sky-500/40 px-3 py-2 text-xs text-sky-200">Resume</button>}{['scheduled','waiting_event','paused','failed','attention required'].includes(selected.status.toLowerCase()) && <button type="button" onClick={() => void runScheduleControl(selected, 'cancel')} className="rounded-lg border border-rose-500/40 px-3 py-2 text-xs text-rose-200">Cancel</button>}{['failed','attention required'].includes(selected.status.toLowerCase()) && <button type="button" onClick={() => void runScheduleControl(selected, 'retry-failed')} className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs text-amber-200">Retry failed</button>}</div>}{selected.source === 'Scheduler Delivery' && selected.status === 'Failed' && <button type="button" disabled={actionBusyId === selected.id} onClick={() => void runSchedulerAction(selected)} className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-bold text-amber-200 disabled:opacity-40">Retry failed schedule deliveries</button>}<p className="text-[10px] text-slate-500">Actions are shown only when a verified original handler exists. Subscription delivery retries remain in their original management view. Scheduler Edit/Duplicate open the original scheduler builder; permanent schedule deletion is withheld because it would erase delivery logs.</p></div></div></div>}
      <p className="text-[10px] text-slate-500">Safety: central actions call only verified original handlers; other actions remain in their original source screens. CSV export includes the current page only. Database source windows are bounded and reported above if truncated.</p>
    </section>
  );
};
