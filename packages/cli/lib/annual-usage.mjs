// Measured usage only. The caller supplies the same opaque per-source
// session keys used by summarizeActivity. Nothing from a JSONL row crosses
// the annual report boundary except totals and the number of covered sessions.
import {createHash} from 'node:crypto';
import {readUsageRows} from './annual-usage-reader.mjs';

const count=n=>Number.isSafeInteger(n) && n>=0;
const fields=['input','output','cacheRead','cacheWrite'];
const date=value=>typeof value==='string' && /^\d{4}-\d\d-\d\d[T ]/.test(value) ? Date.parse(value) : NaN;
const year=ms=>new Date(ms).getFullYear();
const key=value=>createHash('sha256').update(value).digest('hex');

function measured(total, input, output, cacheRead, cacheWrite) {
  if (!count(total) || !total) return null;
  if ([input,output,cacheRead,cacheWrite].every(count) && input+output+cacheRead+cacheWrite===total)
    return {total,input,output,cacheRead,cacheWrite};
  return {total};
}

// In Codex a cache hit is part of input_tokens, and reasoning is part of
// output_tokens. Never sum a context-window fill counter as actual usage.
function codex(u) {
  if (!u || typeof u!=='object') return null;
  const {input_tokens:i,output_tokens:o,cached_input_tokens:r,cache_write_input_tokens:w=0,total_tokens:t}=u;
  if ([i,o,r,w,t].some(n=>n!==undefined && !count(n)) || r>i) return null;
  if (i===undefined || o===undefined) return [i,o,r,w].some(n=>n>t) ? null : measured(t);
  if (t!==undefined && t!==i+o && t!==i+o+w) return null;
  if (w && t===undefined) return null;
  return measured(t??i+o,i-r-(t===i+o?w:0),o,r,w);
}

// Claude's cache fields are additional input. Nested cache_creation fields
// break down the same writes, so they are never added a second time.
function claude(u) {
  if (!u || typeof u!=='object') return null;
  const {input_tokens:i,output_tokens:o,cache_read_input_tokens:r,cache_creation_input_tokens:w,total_tokens:t}=u;
  if ([i,o,r,w,t].some(n=>n!==undefined && !count(n))) return null;
  if (i===undefined || o===undefined) return [i,o,r,w].some(n=>n>t) ? null : measured(t);
  const sum=i+o+(r??0)+(w??0);
  if (t!==undefined && (t<sum || (r!==undefined && w!==undefined && t!==sum))) return null;
  return measured(t??sum,i,o,r,w);
}

function observation(row,session) {
  const at=date(row.timestamp);
  if (session.source==='codex') {
    const p=row.payload;
    if (row.type!=='event_msg' || p?.type!=='token_count' || !p.info) return;
    const cumulative=codex(p.info.total_token_usage);
    const last=codex(p.info.last_token_usage);
    if (cumulative) return {at,cumulative,last};
    if (p.info.total_token_usage!=null || !last) return;
    // Without a running counter, identical "last" snapshots may be repeated
    // on rate-limit updates. Only count a distinct response once.
    const id=p.response_id || p.info.response_id;
    return {at,reading:last,id:typeof id==='string' ? key(id) : JSON.stringify(last)};
  }
  if (row.type!=='assistant' || (row.sessionId && row.sessionId!==session.id) ||
      row.isSidechain || row.isMeta || row.synthetic || row.syntheticReason ||
      row.isCompactSummary || row.origin==='agent' || row.parent_thread_id ||
      (row.message?.role && row.message.role!=='assistant')) return;
  const reading=claude(row.message?.usage);
  if (!reading) return;
  // Claude emits several content blocks for one message, sometimes with
  // progressively larger output counters. A row UUID need not identify a call.
  const id=row.message.id || row.requestId || row.uuid;
  return {at,reading,id:typeof id==='string' ? key(id) : JSON.stringify([at,reading])};
}

// Normalize repeated snapshots before retaining them. In particular, a
// Codex rate-limit notification can repeat the very same cumulative value.
function bucket(first) {
  return {first,snapshots:new Map(),calls:new Map()};
}
function record(data,e) {
  if (e.cumulative) {
    const n=e.cumulative.total;
    const prev=data.snapshots.get(n);
    if (!prev || e.order<prev.order) data.snapshots.set(n,e);
  } else if (Number.isFinite(e.at)) {
    const prev=data.calls.get(e.id);
    if (!prev || e.reading.total>prev.reading.total ||
        (e.reading.total===prev.reading.total && e.reading.input!==undefined && prev.reading.input===undefined))
      data.calls.set(e.id,e);
  }
}

function difference(now,before) {
  if (!before) return now;
  return measured(now.total-before.total,...fields.map(k=>now[k]-before[k]));
}

function add(prev,reading) {
  if (!prev || !reading) return prev || reading;
  const total=prev.total+reading.total;
  if (prev.input===undefined || reading.input===undefined) return {total};
  return {total,input:prev.input+reading.input,output:prev.output+reading.output,
    cacheRead:prev.cacheRead+reading.cacheRead,cacheWrite:prev.cacheWrite+reading.cacheWrite};
}

// Assign counters to their local year. A duplicate or stale lower counter
// never increases the result. An undated snapshot can establish a baseline
// but cannot be credited to a year.
function byYear({snapshots,calls,first}) {
  const years=new Map();
  if (!snapshots.size) {
    for (const {at,reading} of calls.values()) {
      const y=year(at);
      years.set(y,add(years.get(y),reading));
    }
    return years;
  }
  let previous;
  for (const e of [...snapshots.values()].sort((a,b)=>a.order-b.order || a.cumulative.total-b.cumulative.total)) {
    if (previous && e.cumulative.total<=previous.cumulative.total) continue;
    const y=year(e.at);
    if (Number.isFinite(y)) {
      const delta=difference(e.cumulative,previous?.cumulative);
      const last=e.last && e.last.total<=delta.total ? e.last : null;
      let reading=delta;
      if (!previous && first!==y) {
        // The available log starts mid-thread, with usage from earlier years.
        // Only its explicit last call can be assigned without a baseline.
        reading=last;
      } else if (last && previous && year(previous.at)!==y && last.total<delta.total) {
        // A gap straddles a year boundary. Avoid allocating the entire gap.
        reading=last;
      } else if (last?.total===delta.total && delta.input===undefined) {
        reading=last;
      }
      if (reading) years.set(y,add(years.get(y),reading));
    }
    previous=e;
  }
  return years;
}

export function usageCounter() {
  const sessions=new Map();
  async function read(sid,session,check,signal) {
    let order=date(session.firstAt);
    const data=bucket(year(order));
    let mismatch=false;
    await readUsageRows(session,check,signal,row=>{
      if (session.source==='codex' && row.type==='session_meta') {
        const id=row.payload?.id || row.payload?.session_id;
        if (typeof id==='string' && id!==session.id) mismatch=true;
        return;
      }
      const e=observation(row,session);
      if (!e) return;
      if (Number.isFinite(e.at)) order=e.at;
      e.order=Number.isFinite(order) ? order : -Infinity;
      record(data,e);
    });
    if (mismatch || !(data.snapshots.size || data.calls.size)) return;
    const saved=sessions.get(sid);
    if (!saved) sessions.set(sid,data);
    else {
      saved.first=Math.min(saved.first,data.first);
      for (const e of data.snapshots.values()) record(saved,e);
      for (const e of data.calls.values()) record(saved,e);
    }
  }
  function finish() {
    for (const [sid,data] of sessions) sessions.set(sid,byYear(data));
    return (y,rows,onSample)=>{
      const seen=new Set();
      let value;
      for (const {session_id:sid} of rows) {
        if (seen.has(sid)) continue;
        const sample=sessions.get(sid)?.get(y);
        if (!sample) continue;
        seen.add(sid);
        onSample?.(sid,sample);
        value=add(value,sample);
      }
      if (!value || !count(value.total)) return;
      const result={tokens:value.total,tokenSessions:seen.size};
      if (fields.every(k=>count(value[k]))) result.tokenBreakdown=value;
      return result;
    };
  }
  return {read,finish};
}
