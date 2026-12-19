import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';

function zonedInputToUtc(value:string, timezone:string):string {
  const [datePart,timePart='00:00']=value.split('T');
  const [year,month,day]=datePart.split('-').map(Number);
  const [hour,minute]=timePart.split(':').map(Number);
  const target=Date.UTC(year,month-1,day,hour,minute,0);
  let guess=target;
  for(let attempt=0;attempt<4;attempt++){
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(guess));
    const valueOf=(type:string)=>Number(parts.find(p=>p.type===type)?.value||0);
    const represented=Date.UTC(valueOf('year'),valueOf('month')-1,valueOf('day'),valueOf('hour'),valueOf('minute'),valueOf('second'));
    const delta=target-represented;
    if(!delta) break;
    guess+=delta;
  }
  return new Date(guess).toISOString();
}
function utcToZonedInput(value:string, timezone:string):string {
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value));
  const valueOf=(type:string)=>parts.find(p=>p.type===type)?.value||'00';
  return valueOf('year')+'-'+valueOf('month')+'-'+valueOf('day')+'T'+valueOf('hour')+':'+valueOf('minute');
}

const blank = () => ({ title:'', category:'announcement', subject:'', message:'', channels:['in-app'] as string[], scheduledAt:'', timezone:'Asia/Karachi', frequency:'once', intervalMinutes:1440, batchSize:100, endAt:'', delayMinutes:0, eventKey:'', audience:{ roles:[] as string[], country:'', province:'', city:'', userIds:[] as string[], recipientPolicy:'consented_only', membershipStatus:'', membershipTier:'', minWalletBalance:'', maxWalletBalance:'' } });

export const UnifiedNotificationSchedulerPanel: React.FC<{ onNotice?: (message:string)=>void }> = ({onNotice}) => {
  const [form,setForm]=useState<any>(blank());
  const [rows,setRows]=useState<any[]>([]);
  const [busy,setBusy]=useState(false);
  const [editingId,setEditingId]=useState<string|null>(null);
  const [error,setError]=useState('');
  const [deliveryLogs,setDeliveryLogs]=useState<any[]|null>(null);
  const [logsFor,setLogsFor]=useState('');
  const load=async()=>{const r=await api.broadcasts.getUnifiedSchedules();if(!r?.success)throw new Error(r?.message||'Schedules could not be loaded.');setRows(Array.isArray(r.schedules)?r.schedules:[]);};
  useEffect(()=>{void load().catch(e=>setError(e?.message||'Load failed.'));},[]);
  const viewLogs=async(id:string)=>{setBusy(true);setError('');try{const r=await api.broadcasts.getUnifiedScheduleDeliveries(id);if(!r?.success)throw new Error(r?.message||'Delivery logs could not be loaded.');setDeliveryLogs(Array.isArray(r.deliveries)?r.deliveries:[]);setLogsFor(id);}catch(e:any){setError(e?.message||'Delivery logs failed.');}finally{setBusy(false);}};
  const patch=(key:string,value:any)=>setForm((p:any)=>({...p,[key]:value}));
  const patchAudience=(key:string,value:any)=>setForm((p:any)=>({...p,audience:{...p.audience,[key]:value}}));
  const submit=async()=>{setBusy(true);setError('');try{if(!form.title.trim()||!form.message.trim()||!form.scheduledAt||!form.channels.length)throw new Error('Title, message, date/time aur kam az kam aik channel select karein.');const payload={...form,scheduledAt:zonedInputToUtc(form.scheduledAt,form.timezone||'Asia/Karachi'),endAt:form.endAt?zonedInputToUtc(form.endAt,form.timezone||'Asia/Karachi'):undefined};const r=editingId?await api.broadcasts.updateUnifiedSchedule(editingId,payload):await api.broadcasts.createUnifiedSchedule(payload);if(!r?.success)throw new Error(r?.message||'Schedule save failed.');await load();setForm(blank());setEditingId(null);onNotice?.('Unified notification schedule save ho gaya.');}catch(e:any){setError(e?.message||'Schedule save failed.');}finally{setBusy(false);}};
  const action=async(id:string,a:'pause'|'resume'|'cancel'|'delete'|'run'|'duplicate')=>{setBusy(true);try{if(a==='duplicate'){const row=rows.find(x=>x.id===id);if(!row)throw new Error('Schedule not found.');setEditingId(null);setForm({...row,id:undefined,title:row.title+' (Copy)',scheduledAt:'',endAt:'',enabled:true});onNotice?.('Schedule copy form mein load ho gaya. Date/time select karke save karein.');return;}const r=await api.broadcasts.controlUnifiedSchedule(id,a);if(!r?.success)throw new Error(r?.message||'Action failed.');if(a==='delete')setRows(p=>p.filter(x=>x.id!==id));else await load();}catch(e:any){setError(e?.message||'Action failed.');}finally{setBusy(false);}};
  const field='w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs text-white';
  return <section className="rounded-2xl border border-indigo-500/30 bg-slate-950 p-4 sm:p-6 space-y-4">
    <div><h3 className="text-sm font-black text-white">Unified Smart Notification Scheduler</h3><p className="mt-1 text-xs text-slate-400">In-App, Email, SMS aur WhatsApp schedules. External channels par existing user consent aur gateway policies apply hoti hain.</p></div>
    {error&&<div className="rounded-lg bg-rose-500/10 p-2 text-xs text-rose-300">{error}</div>}
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label className="text-xs text-slate-300">Schedule title<input className={field} value={form.title} onChange={e=>patch('title',e.target.value)} /></label>
      <label className="text-xs text-slate-300">Category<select className={field} value={form.category} onChange={e=>patch('category',e.target.value)}><option value="announcement">Announcement</option><option value="promotion">Promotion</option><option value="job-alert">Job alert</option><option value="account">Account</option><option value="subscription">Subscription</option><option value="custom">Custom event</option></select></label>
      <label className="text-xs text-slate-300 sm:col-span-2">Subject / title<input className={field} value={form.subject} onChange={e=>patch('subject',e.target.value)} /></label>
      <label className="text-xs text-slate-300 sm:col-span-2">Message<textarea rows={3} className={field} value={form.message} onChange={e=>patch('message',e.target.value)} placeholder="Use {{candidate_name}}, {{user_email}}, {{website_url}}, {{job_title}}, {{job_company}}, {{job_location}}, {{job_link}}" /></label>
      <label className="text-xs text-slate-300">Date & time (Pakistan default)<input type="datetime-local" className={field} value={form.scheduledAt} onChange={e=>patch('scheduledAt',e.target.value)} /></label>
      <label className="text-xs text-slate-300">Frequency<select className={field} value={form.frequency} onChange={e=>patch('frequency',e.target.value)}><option value="once">One time</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="custom">Custom interval</option></select></label>
      <label className="text-xs text-slate-300">Timezone (IANA)<input className={field} value={form.timezone} onChange={e=>patch('timezone',e.target.value)} placeholder="Asia/Karachi"/></label>
      <label className="text-xs text-slate-300">End date/time (optional)<input type="datetime-local" className={field} value={form.endAt} onChange={e=>patch('endAt',e.target.value)}/></label>
      <label className="text-xs text-slate-300">Start delay (minutes)<input type="number" min="0" max="43200" className={field} value={form.delayMinutes} onChange={e=>patch('delayMinutes',Number(e.target.value))}/></label>
      <label className="text-xs text-slate-300">Recipients per batch (10–1000)<input type="number" min="10" max="1000" className={field} value={form.batchSize||100} onChange={e=>patch('batchSize',Number(e.target.value))}/><span className="mt-1 block text-[10px] text-slate-500">Large audiences are processed in controlled one-minute batches.</span></label>
      <label className="text-xs text-slate-300">Event key (optional)<input className={field} value={form.eventKey} onChange={e=>patch('eventKey',e.target.value)} placeholder="subscription.expiring"/></label>
      {form.frequency==='custom'&&<label className="text-xs text-slate-300">Interval minutes<input type="number" min="15" max="525600" className={field} value={form.intervalMinutes} onChange={e=>patch('intervalMinutes',Number(e.target.value))}/></label>}
      <label className="text-xs text-slate-300">Audience role<select className={field} value={form.audience.roles[0]||''} onChange={e=>patchAudience('roles',e.target.value?[e.target.value]:[])}><option value="">All users</option><option value="Candidate">Candidates</option><option value="Employer">Employers</option></select></label>
      <label className="text-xs text-slate-300">Country<input className={field} value={form.audience.country} onChange={e=>patchAudience('country',e.target.value)} placeholder="Blank = all countries"/></label>
      <label className="text-xs text-slate-300">Province<input className={field} value={form.audience.province} onChange={e=>patchAudience('province',e.target.value)}/></label>
      <label className="text-xs text-slate-300">City<input className={field} value={form.audience.city} onChange={e=>patchAudience('city',e.target.value)}/></label>
      <label className="text-xs text-slate-300 sm:col-span-2">Selected user IDs (comma-separated; blank = filter-based audience)<textarea rows={2} className={field} value={(form.audience.userIds||[]).join(', ')} onChange={e=>patchAudience('userIds',e.target.value.split(',').map((v:string)=>v.trim()).filter(Boolean))} placeholder="user-id-1, user-id-2"/></label>
      <label className="text-xs text-slate-300">Recipient permission policy<select className={field} value={form.audience.recipientPolicy||'consented_only'} onChange={e=>patchAudience('recipientPolicy',e.target.value)}><option value="consented_only">Only users with channel consent ON</option><option value="all_selected">All explicitly selected users (admin override)</option></select><span className="mt-1 block text-[10px] text-slate-500">Admin override only applies to the explicit user IDs above; contact details and enabled gateways are still required.</span></label>
      <label className="text-xs text-slate-300">Membership status condition<select className={field} value={form.audience.membershipStatus||''} onChange={e=>patchAudience('membershipStatus',e.target.value)}><option value="">Any status</option><option value="Active">Active</option><option value="Expired">Expired</option><option value="Inactive">Inactive</option></select></label>
      <label className="text-xs text-slate-300">Membership tier condition<input className={field} value={form.audience.membershipTier||''} onChange={e=>patchAudience('membershipTier',e.target.value)} placeholder="Exact tier name; blank = any"/></label>
      <label className="text-xs text-slate-300">Minimum wallet balance<input type="number" min="0" className={field} value={form.audience.minWalletBalance} onChange={e=>patchAudience('minWalletBalance',e.target.value===''?'':Number(e.target.value))}/></label>
      <label className="text-xs text-slate-300">Maximum wallet balance<input type="number" min="0" className={field} value={form.audience.maxWalletBalance} onChange={e=>patchAudience('maxWalletBalance',e.target.value===''?'':Number(e.target.value))}/></label>
    </div>
    <div className="flex flex-wrap items-center gap-4">{['in-app','email','sms','whatsapp'].map(ch=><label key={ch} className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={form.channels.includes(ch)} onChange={e=>patch('channels',e.target.checked?[...form.channels,ch]:form.channels.filter((x:string)=>x!==ch))}/>{ch.toUpperCase()}</label>)}
      <button disabled={busy} onClick={()=>void submit()} className="ml-auto rounded-lg bg-indigo-500 px-4 py-2 text-xs font-black text-white disabled:opacity-40">{busy?'Saving…':editingId?'Update schedule':'Create schedule'}</button>
    </div>
    <div className="space-y-2">{rows.map(row=><div key={row.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900 p-3"><div><div className="text-xs font-bold text-white">{row.title} • {row.status}</div><div className="text-[10px] text-slate-400">{row.status==='waiting_event'?'Waiting for event':row.nextRunAt?new Intl.DateTimeFormat(undefined,{timeZone:row.timezone||'Asia/Karachi',dateStyle:'medium',timeStyle:'short'}).format(new Date(row.nextRunAt)):row.status==='failed'?'Failed':'Completed'} • {row.timezone} • {row.frequency} • {(row.channels||[]).join(', ')}</div><div className="text-[10px] text-slate-500">Sent {row.lastResult?.sent||0} • Queued {row.lastResult?.queued||0} • Skipped {row.lastResult?.skipped||0} • Failed {row.lastResult?.failed||0}{row.lastResult?.retryScheduled?' • Retry queued':row.lastResult?.retryExhausted?' • Retry limit reached':''}</div><div className="text-[10px] text-slate-500">{Object.entries(row.lastResult?.channels||{}).map(([channel,value]:[string,any])=>channel.toUpperCase()+': '+value.sent+' sent / '+(value.queued||0)+' queued / '+value.skipped+' skipped / '+value.failed+' failed').join(' • ')}</div></div><div className="flex flex-wrap gap-1"><button disabled={busy} onClick={()=>{setEditingId(row.id);setForm({...row,scheduledAt:utcToZonedInput(row.scheduledAt||row.nextRunAt||new Date().toISOString(),row.timezone||'Asia/Karachi'),endAt:row.endAt?utcToZonedInput(row.endAt,row.timezone||'Asia/Karachi'):'',audience:{...row.audience,userIds:row.audience?.userIds||[]}});}} className="rounded-md border border-slate-700 px-2 py-1 text-[10px] text-slate-200">EDIT</button>{(['run','duplicate','pause','resume','cancel','delete'] as const).map(a=><button key={a} disabled={busy} onClick={()=>void action(row.id,a)} className="rounded-md border border-slate-700 px-2 py-1 text-[10px] text-slate-200 disabled:opacity-40">{a.toUpperCase()}</button>)}<button disabled={busy} onClick={()=>void viewLogs(row.id)} className="rounded-md border border-cyan-700 px-2 py-1 text-[10px] text-cyan-200">LOGS</button></div></div>)}{!rows.length&&<div className="text-xs text-slate-500">No unified schedules created.</div>}</div>
    {logsFor&&<div className="rounded-xl border border-cyan-900/60 bg-slate-900 p-3"><div className="mb-2 flex items-center justify-between"><h4 className="text-xs font-bold text-cyan-200">Delivery logs • {logsFor}</h4><button onClick={()=>{setLogsFor('');setDeliveryLogs(null);}} className="text-xs text-slate-400">Close</button></div>{!deliveryLogs?.length?<p className="text-xs text-slate-500">No external-channel delivery records.</p>:<div className="max-h-72 space-y-1 overflow-auto">{deliveryLogs.map((item:any)=><div key={item.idempotencyKey} className="grid grid-cols-2 gap-2 border-b border-slate-800 py-2 text-[10px] sm:grid-cols-4"><span className="text-slate-300">{item.channel} • {item.userId}</span><span className="text-slate-300">{item.status}</span><span className="text-slate-500">{item.provider||'Provider pending'}</span><span className="text-rose-300">{item.error||item.outcome||''}</span></div>)}</div>}</div>}
  </section>;
};
