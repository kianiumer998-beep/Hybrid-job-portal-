import React, { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw, Search, AlertTriangle, CheckCircle2, Clock3, Send, XCircle, ChevronLeft, ChevronRight, Info, Download, Filter, ShieldCheck } from 'lucide-react';
import { api } from '../../services/api';

type HistoryRow = {
  id: string; source: string; type: string; title: string; channel: string; provider: string;
  status: string; userId?: string; recipient?: string; createdAt: string; updatedAt?: string;
  relatedId?: string; attempts?: number; failureReason?: string; amount?: number; currency?: string;
};
type SourceHealth = { source: string; status: 'ok' | 'limited' | 'error'; error?: string | null; recordsRead: number };
const statusTone = (status: string) => {
  const value = String(status || '').toLowerCase();
  if (['delivered', 'sent', 'created'].includes(value)) return 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30';
  if (value.includes('fail')) return 'text-rose-300 bg-rose-500/10 border-rose-500/30';
  if (['skipped', 'cancelled'].includes(value)) return 'text-amber-300 bg-amber-500/10 border-amber-500/30';
  return 'text-sky-300 bg-sky-500/10 border-sky-500/30';
};
const csvCell = (value: unknown) => {
  let text = String(value ?? '');
  // Prevent spreadsheet formula execution when CSV is opened in Excel/Sheets.
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
};

export const CentralHistoryAuditPanel: React.FC = () => {
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [counts, setCounts] = useState<any>({});
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, totalCandidates: 0, hasMore: false });
  const [sourceHealth, setSourceHealth] = useState<SourceHealth[]>([]);
  const [partial, setPartial] = useState(false);
  const [warning, setWarning] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => { setPage(1); setQuery(queryInput.trim()); }, 350);
    return () => window.clearTimeout(timer);
  }, [queryInput]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const result = await api.broadcasts.getCentralHistory({ q: query, source: source === 'ALL' ? '' : source, status: status === 'ALL' ? '' : status, from: fromDate, to: toDate, limit: 25, page });
      if (!result?.success) throw new Error(result?.message || 'Central history could not be loaded.');
      setRows(Array.isArray(result.rows) ? result.rows : []);
      setCounts(result.counts || {});
      setPagination(result.pagination || { page, limit: 25, totalCandidates: 0, hasMore: false });
      setSourceHealth(Array.isArray(result.sourceHealth) ? result.sourceHealth : []);
      setPartial(Boolean(result.partial));
      setWarning(result.warning || '');
      setLastUpdated(new Date().toISOString());
    } catch (e: any) {
      setError(e?.message || 'Central history could not be loaded.');
    } finally { setLoading(false); }
  }, [query, source, status, fromDate, toDate, page]);

  useEffect(() => { void load(); }, [load]);
  const resetFilters = () => { setQueryInput(''); setQuery(''); setSource('ALL'); setStatus('ALL'); setFromDate(''); setToDate(''); setPage(1); };
  const exportCsv = () => {
    const columns = ['id', 'source', 'type', 'title', 'channel', 'provider', 'status', 'userId', 'recipient', 'createdAt', 'updatedAt', 'relatedId', 'attempts', 'failureReason', 'amount', 'currency'];
    const csv = [columns.join(','), ...rows.map(item => columns.map(key => csvCell((item as any)[key])).join(','))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = 'central-history-page-' + page + '-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const sources = ['Admin Audit', 'Android SMS Queue', 'Broadcast Campaign', 'Broadcast Recipient', 'In-App Notification', 'Payment Transaction', 'Scheduler Delivery', 'Subscription Delivery', 'Transactional Delivery', 'Transactional Job'];
  const statuses = ['Created', 'Delivered', 'Dispatching', 'Failed', 'Partially Sent', 'Pending', 'Processing', 'Queued', 'Sent', 'Skipped', 'WaitingForProvider', 'Cancelled'];

  return (
    <section className="space-y-3 text-white">
      <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2"><Activity className="h-5 w-5 text-indigo-300" /><div><h3 className="font-black">Central History & Audit Center</h3><p className="text-xs text-slate-300">Combined read-only operational history. Original records and delivery systems remain unchanged.</p></div></div>
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 px-3 py-2 text-xs font-bold disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
        {[
          ['Matching records', counts.total ?? rows.length, Activity],
          ['Delivered', counts.delivered ?? 0, CheckCircle2],
          ['Sent', counts.sent ?? 0, Send],
          ['Pending', counts.pending ?? 0, Clock3],
          ['Failed', counts.failed ?? 0, AlertTriangle],
          ['Skipped', counts.skipped ?? 0, XCircle]
        ].map(([label, value, Icon]: any) => <div key={label} className="rounded-xl border border-slate-700 bg-slate-900 p-3"><div className="flex items-center justify-between gap-1 text-slate-400"><span className="text-[10px] font-bold uppercase">{label}</span><Icon className="h-3.5 w-3.5" /></div><div className="mt-1 text-xl font-black">{value}</div></div>)}
      </div>
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-300"><ShieldCheck className="h-4 w-4" /> History source health</div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {sourceHealth.map(item => <div key={item.source} className="rounded-lg border border-slate-700 bg-slate-950 p-2 text-[10px]">
            <div className="font-bold text-slate-200">{item.source}</div>
            <div className={item.status === 'ok' ? 'text-emerald-300' : item.status === 'limited' ? 'text-amber-300' : 'text-rose-300'}>{item.status === 'ok' ? 'Available' : item.status === 'limited' ? 'Read cap reached' : 'Unavailable'}</div>
            <div className="text-slate-500">{item.recordsRead} records read</div>
          </div>)}
        </div>
        {partial && <div className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200"><Info className="h-4 w-4 shrink-0" /> Some sources are limited or unavailable. Results may be incomplete; check source health before relying on totals.</div>}
        {warning && <p className="text-[11px] text-amber-200">{warning}</p>}
      </div>
      <div className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-slate-900 p-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <label className="relative flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" /><input value={queryInput} onChange={e => setQueryInput(e.target.value)} placeholder="Search title, user ID, campaign or transaction..." className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-xs text-white" /></label>
          <select value={source} onChange={e => { setPage(1); setSource(e.target.value); }} aria-label="Filter by source" className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs"><option value="ALL">All sources</option>{sources.map(item => <option key={item}>{item}</option>)}</select>
          <select value={status} onChange={e => { setPage(1); setStatus(e.target.value); }} aria-label="Filter by status" className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs"><option value="ALL">All statuses</option>{statuses.map(item => <option key={item}>{item}</option>)}</select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[10px] text-slate-400">From <input type="date" value={fromDate} onChange={e => { setPage(1); setFromDate(e.target.value); }} className="ml-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" /></label>
          <label className="text-[10px] text-slate-400">To <input type="date" value={toDate} onChange={e => { setPage(1); setToDate(e.target.value); }} className="ml-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" /></label>
          <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1 rounded-lg border border-slate-600 px-3 py-2 text-xs"><Filter className="h-3 w-3" /> Clear filters</button>
          <button type="button" onClick={exportCsv} disabled={!rows.length} className="inline-flex items-center gap-1 rounded-lg border border-emerald-600/50 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-200 disabled:opacity-40"><Download className="h-3 w-3" /> Export this page</button>
        </div>
      </div>
      {error && <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</div>}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-2 text-xs"><strong>Activity Records · Page {page}</strong><span className="text-slate-500">{lastUpdated ? 'Updated ' + new Date(lastUpdated).toLocaleTimeString() : 'Not loaded'}</span></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-slate-950 text-slate-400"><tr>{['Activity','Source','Channel / Provider','Status','User / Recipient','Time','Reference','Details'].map(h => <th key={h} className="px-3 py-3 font-bold">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-800">
          {rows.map(item => <React.Fragment key={item.source + ':' + item.id}><tr className="hover:bg-slate-800/50"><td className="max-w-[240px] px-3 py-3"><div className="font-bold text-slate-100">{item.title}</div><div className="mt-1 text-[10px] text-slate-500">{item.type} · {item.id.slice(0, 36)}</div></td><td className="px-3 py-3 text-slate-300">{item.source}</td><td className="px-3 py-3"><div>{item.channel}</div><div className="text-[10px] text-slate-500">{item.provider}</div></td><td className="px-3 py-3"><span className={`inline-flex rounded-md border px-2 py-1 text-[10px] font-bold ${statusTone(item.status)}`}>{item.status}</span></td><td className="px-3 py-3"><div>{item.userId || '—'}</div><div className="text-[10px] text-slate-500">{item.recipient || ''}</div></td><td className="px-3 py-3 text-slate-300">{item.createdAt ? new Date(item.createdAt).toLocaleString() : '—'}</td><td className="px-3 py-3 text-slate-400">{item.relatedId || '—'}</td><td className="px-3 py-3"><button type="button" onClick={() => setExpanded(expanded === item.source + ':' + item.id ? null : item.source + ':' + item.id)} className="rounded border border-slate-600 px-2 py-1 text-[10px]"> {expanded === item.source + ':' + item.id ? 'Hide' : 'View'} </button></td></tr>
            {expanded === item.source + ':' + item.id && <tr className="bg-slate-950/70"><td colSpan={8} className="px-4 py-3"><div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]"><div><span className="text-slate-500">Record ID</span><div className="break-all">{item.id}</div></div><div><span className="text-slate-500">Related reference</span><div className="break-all">{item.relatedId || '—'}</div></div><div><span className="text-slate-500">Updated</span><div>{item.updatedAt ? new Date(item.updatedAt).toLocaleString() : '—'}</div></div><div><span className="text-slate-500">Attempts</span><div>{item.attempts ?? '—'}</div></div><div><span className="text-slate-500">Amount</span><div>{item.amount !== undefined ? `${item.currency || ''} ${item.amount}` : '—'}</div></div><div><span className="text-slate-500">Recipient</span><div>{item.recipient || 'Masked / not available'}</div></div>{item.failureReason && <div className="sm:col-span-3"><span className="text-rose-300">Failure reason</span><div className="break-words text-rose-200">{item.failureReason}</div></div>}</div></td></tr>}</React.Fragment>)}
          {!loading && rows.length === 0 && <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-500">No matching history records were found.</td></tr>}
          {loading && rows.length === 0 && <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-400">Loading combined history...</td></tr>}
        </tbody></table></div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-3 py-3 text-xs">
          <span className="text-slate-400">Showing {rows.length} records · {pagination.totalCandidates} matching candidates in the current safe read window</span>
          <div className="flex gap-2"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage(p => Math.max(1, p - 1))} className="inline-flex items-center gap-1 rounded-lg border border-slate-600 px-3 py-2 disabled:opacity-40"><ChevronLeft className="h-3 w-3" /> Previous</button><span className="self-center text-slate-300">Page {page}</span><button type="button" disabled={!pagination.hasMore || loading} onClick={() => setPage(p => p + 1)} className="inline-flex items-center gap-1 rounded-lg border border-slate-600 px-3 py-2 disabled:opacity-40">Next <ChevronRight className="h-3 w-3" /></button></div>
        </div>
      </div>
      <p className="text-[10px] text-slate-500">Safety: read-only view. Export includes only the currently displayed page and masked recipient values. This is a bounded view of existing source collections, not yet a permanent unified archive.</p>
    </section>
  );
};
