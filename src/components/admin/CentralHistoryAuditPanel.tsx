import React, { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw, Search, AlertTriangle, CheckCircle2, Clock3, Send, XCircle } from 'lucide-react';
import { api } from '../../services/api';

type HistoryRow = {
  id: string; source: string; type: string; title: string; channel: string; provider: string;
  status: string; userId?: string; recipient?: string; createdAt: string; relatedId?: string;
  attempts?: number; failureReason?: string; amount?: number; currency?: string;
};

const statusTone = (status: string) => {
  const value = String(status || '').toLowerCase();
  if (value === 'delivered' || value === 'sent' || value === 'created') return 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30';
  if (value.includes('fail')) return 'text-rose-300 bg-rose-500/10 border-rose-500/30';
  if (value === 'skipped' || value === 'cancelled') return 'text-amber-300 bg-amber-500/10 border-amber-500/30';
  return 'text-sky-300 bg-sky-500/10 border-sky-500/30';
};

export const CentralHistoryAuditPanel: React.FC = () => {
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [counts, setCounts] = useState<any>({});
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const result = await api.broadcasts.getCentralHistory({ q: query, source: source === 'ALL' ? '' : source, status: status === 'ALL' ? '' : status, from: fromDate, to: toDate, limit: 200 });
      if (!result?.success) throw new Error(result?.message || 'Central history could not be loaded.');
      setRows(Array.isArray(result.rows) ? result.rows : []);
      setCounts(result.counts || {});
      setLastUpdated(new Date().toISOString());
    } catch (e: any) {
      setError(e?.message || 'Central history could not be loaded.');
    } finally { setLoading(false); }
  }, [query, source, status, fromDate, toDate]);

  useEffect(() => { void load(); }, [load]);

  const sources = ['Admin Audit', 'Android SMS Queue', 'Broadcast Campaign', 'Broadcast Recipient', 'In-App Notification', 'Payment Transaction', 'Scheduler Delivery', 'Subscription Delivery', 'Transactional Delivery', 'Transactional Job'];
  const statuses = ['Created', 'Delivered', 'Dispatching', 'Failed', 'Partially Sent', 'Pending', 'Processing', 'Queued', 'Sent', 'Skipped', 'WaitingForProvider', 'Cancelled'];
  const exportCsv = () => {
    const columns = ['id', 'source', 'type', 'title', 'channel', 'provider', 'status', 'userId', 'recipient', 'createdAt', 'relatedId', 'attempts', 'failureReason', 'amount', 'currency'];
    const escape = (value: unknown) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
    const csv = [columns.join(','), ...rows.map(item => columns.map(key => escape((item as any)[key])).join(','))].join('\\r\\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = 'central-history-' + new Date().toISOString().slice(0, 10) + '.csv';
    link.click(); URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-3 text-white">
      <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 sm:p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2"><Activity className="h-5 w-5 text-indigo-300" /><div><h3 className="font-black">Central History & Audit Center</h3><p className="text-xs text-slate-300">Combined read-only view of existing records. Original history systems remain unchanged.</p></div></div>
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 px-3 py-2 text-xs font-bold disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
        {[
          ['Total', counts.total ?? rows.length, Activity],
          ['Delivered', counts.delivered ?? 0, CheckCircle2],
          ['Sent', counts.sent ?? 0, Send],
          ['Pending', counts.pending ?? 0, Clock3],
          ['Failed', counts.failed ?? 0, AlertTriangle],
          ['Skipped', counts.skipped ?? 0, XCircle]
        ].map(([label, value, Icon]: any) => <div key={label} className="rounded-xl border border-slate-700 bg-slate-900 p-3"><div className="flex items-center justify-between text-slate-400"><span className="text-[10px] font-bold uppercase">{label}</span><Icon className="h-3.5 w-3.5" /></div><div className="mt-1 text-xl font-black">{value}</div></div>)}
      </div>
      <div className="flex flex-col sm:flex-row gap-2 rounded-xl border border-slate-800 bg-slate-900 p-3">
        <label className="relative flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search title, user ID, campaign or transaction..." className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-xs text-white" /></label>
        <select value={source} onChange={e => setSource(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs"><option value="ALL">All sources</option>{sources.map(item => <option key={item}>{item}</option>)}</select>
        <select value={status} onChange={e => setStatus(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs"><option value="ALL">All statuses</option>{statuses.map(item => <option key={item}>{item}</option>)}</select>
        <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} aria-label="From date" className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs" />
        <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} aria-label="To date" className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs" />
        <button type="button" onClick={exportCsv} disabled={!rows.length} className="rounded-lg border border-emerald-600/50 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-200 disabled:opacity-40">Export CSV</button>
      </div>
      {error && <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</div>}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2 text-xs"><strong>Activity Records ({rows.length})</strong><span className="text-slate-500">{lastUpdated ? 'Updated ' + new Date(lastUpdated).toLocaleTimeString() : 'Not loaded'}</span></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-slate-950 text-slate-400"><tr>{['Activity','Source','Channel / Provider','Status','User / Recipient','Time','Reference'].map(h => <th key={h} className="px-3 py-3 font-bold">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-800">
          {rows.map(item => <tr key={item.source + ':' + item.id} className="hover:bg-slate-800/50"><td className="max-w-[240px] px-3 py-3"><div className="font-bold text-slate-100">{item.title}</div><div className="mt-1 text-[10px] text-slate-500">{item.type} · {item.id.slice(0, 36)}</div>{item.failureReason && <div className="mt-1 max-w-[220px] text-[10px] text-rose-300">{item.failureReason}</div>}</td><td className="px-3 py-3 text-slate-300">{item.source}</td><td className="px-3 py-3"><div>{item.channel}</div><div className="text-[10px] text-slate-500">{item.provider}</div></td><td className="px-3 py-3"><span className={`inline-flex rounded-md border px-2 py-1 text-[10px] font-bold ${statusTone(item.status)}`}>{item.status}</span></td><td className="px-3 py-3"><div>{item.userId || '—'}</div><div className="text-[10px] text-slate-500">{item.recipient || ''}</div></td><td className="px-3 py-3 text-slate-300">{item.createdAt ? new Date(item.createdAt).toLocaleString() : '—'}</td><td className="px-3 py-3 text-slate-400">{item.relatedId || '—'}{item.attempts !== undefined && <div className="text-[10px]">Attempts: {item.attempts}</div>}</td></tr>)}
          {!loading && rows.length === 0 && <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">No matching history records were found.</td></tr>}
          {loading && rows.length === 0 && <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400">Loading combined history...</td></tr>}
        </tbody></table></div>
      </div>
      <p className="text-[10px] text-slate-500">Safety: this first-stage panel only reads existing collections. It does not resend messages, alter subscription quotas, change payment records, or delete legacy history.</p>
    </section>
  );
};
