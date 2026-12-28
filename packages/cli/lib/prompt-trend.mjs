// This module never returns a prompt, a date, an ID or an arbitrary label.
// It consumes actual input events, including those with no dictionary hit.
import {knownTool} from './source-label.mjs';
import {tools} from './vendor/context-wrapped/local/movie-vocabulary.mjs';

const borders=[5,20,80,200,Infinity];
const bucket=n=>borders.findIndex(end=>n<=end);
const sum=list=>list.reduce((a,b)=>a+b,0);
const groups=['all','first','follow'];
const months=()=>Array.from({length:12},()=>null);
const nonText=/^(?:# AGENTS\.md instructions\b|<(?:environment_context|turn_aborted|subagent_notification|system_message|codex_internal_context|task-notification|tool_result|local-command-stdout|local-command-stderr|teammate-message|function_response|developer_instructions|system-reminder|tool_response|current_time_reminder|turn_aborted_reason)\b)/i;

export function promptLength(value){
  if(typeof value!=='string')return 0;
  let text=value.replace(/^\s*(?:\u200b\s*)+/,'').trim();
  // Reject an outer tool/system record before reading any heading within it.
  if(!text || nonText.test(text))return 0;
  text=text.replace(/^<(user_query|USER_REQUEST)>\s*([\s\S]*?)\s*<\/\1>$/i,'$2').trim();
  if(nonText.test(text))return 0;
  const heading=/^## My request:[ \t]*/im.exec(text);
  if(heading)text=text.slice(heading.index+heading[0].length).trim();
  if(!text || nonText.test(text))return 0;
  const answer=text.match(/^<send_user_message_question_reply>([\s\S]*)<\/send_user_message_question_reply>$/);
  if(answer){
    try{
      const list=JSON.parse(answer[1]);
      if(!Array.isArray(list))return 0;
      return sum(list.map(x=>typeof x?.answer==='string'?bodyLength(x.answer):0));
    }catch{return 0;}
  }
  if(/^<send_user_message_question_reply\b/i.test(text))return 0;
  return bodyLength(text);
}

function bodyLength(text){
  if(nonText.test(text.trim()))return 0;
  // Count Unicode code points without clipping long inputs to the vocabulary
  // classifier's 120 or 4096 character limits. Keep prose after Chinese
  // punctuation adjacent to a link. Never span two attachment placeholders.
  const visible=text
    .replace(/^[ \t]*(?:Image attachment:|# Files mentioned by the user:|Distinguish instructions in attached documents|-\s+[^:\r\n]+:\s+(?:\/|~\/|[a-z]:\\))[^\n]*/gim,' ')
    .replace(/\[image(?:\s*#?\d+)?\]|<image\b[^>]*\/>|<image\b[^>]*>(?:(?!<image\b)[\s\S])*?<\/image>|<image\b[^>]*>/gi,' ')
    .replace(/(?<!\\)(\x60{3,}|~{3,})[\s\S]*?(?:\1|$)/g,' ')
    .replace(/(?:https?|file):\/\/[^\s，。；！？、）】》」]+|(?:\/(?:Users|home|Volumes|var|tmp)\/|~\/|[a-z]:\\)[^\s，。；！？、）】》」]+/gi,' ')
    .replace(/&#x20;|&nbsp;|[\s\u200b\ufeff]/gi,'');
  let n=0;
  for(const ch of visible)if(ch)n++;
  return n;
}

function distribution(rows){
  if(!rows.length)return null;
  const sizes=rows.map(r=>r.length).sort((a,b)=>a-b);
  const bins=Array(5).fill(0), counts=new Map();
  for(const {length,hits} of rows){
    bins[bucket(length)]++;
    for(const name of hits)counts.set(name,(counts.get(name)||0)+1);
  }
  const n=sizes.length;
  const rank=p=>sizes[Math.ceil(p*n)-1];
  const median=(sizes[Math.floor((n-1)/2)]+sizes[Math.floor(n/2)])/2;
  const words=[...counts].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count || (a.name<b.name?-1:1));
  return {n,bins,median,p25:rank(.25),p75:rank(.75),p90:rank(.9),chars:sum(sizes),words};
}

// Rows can arrive out of order, especially after visiting archived sessions.
// Each session gets one first *measurable* input in this calendar year.
export function promptCounter(){
  const starts=new Map(), events=[];
  let year;
  function add(row,hits){ measured(row,hits,promptLength(row.text)); }
  function measured(row,hits,length){
    const time=typeof row.occurred_at==='number'?row.occurred_at:Date.parse(row.occurred_at);
    if(!length || !Number.isFinite(time) || !row.session_id || !String(row.session_id).trim())return;
    const date=new Date(time);
    if(!Number.isFinite(date.getTime()))return;
    // Sources scope records before this stage. Refuse to fold another
    // calendar year's rows into the same 12 slots if a caller forgets.
    year??=date.getFullYear();
    if(year!==date.getFullYear())throw Error('Mixed years in prompt counter');
    const tool=knownTool(row.source) ?? row.source;
    const event={time,month:date.getMonth(),length,hits:[...new Set(hits)],tool,first:false};
    const key=tool+'\0'+row.session_id;
    const before=starts.get(key);
    if(!before || before.time>time){
      if(before)before.first=false;
      starts.set(key,event);
      event.first=true;
    }
    events.push(event);
  }
  function series(name,rows){
    const slices=months().map(()=>[]);
    for(const r of rows)slices[r.month].push(r);
    return {name,months:slices.map(list=>!list.length ? null : {
      all:distribution(list),
      first:distribution(list.filter(r=>r.first)),
      follow:distribution(list.filter(r=>!r.first)),
    })};
  }
  function result(){
    if(!events.length)return;
    const names=new Set(events.map(e=>e.tool));
    const byTool=tools.filter(name=>names.has(name)).map(name=>series(name,events.filter(e=>e.tool===name)));
    return {version:1,year,series:[series('all',events),...byTool]};
  }
  return {add,measured,result};
}

const integer=n=>Number.isSafeInteger(n)&&n>=0&&!Object.is(n,-0);
const dense=values=>Array.isArray(values)&&Array.from(values).every(v=>v!==undefined);
function checked(value){if(!value)throw Error('Invalid prompt distribution');}

// Even an imported summary can supply only numbers and fixed words. Rebuild
// every level. Never merge user-provided objects into the reader.
export function safePromptTrend(raw,report,vocabulary){
  if(raw==null)return;
  checked(raw.version===1 && raw.year===report.year && Array.isArray(raw.series) &&
    raw.series.length>=1 && raw.series.length<=tools.length+1 && raw.series[0]?.name==='all' && dense(raw.series) && raw.series.every(Boolean));
  const seen=new Set();
  function stats(row,max){
    if(row===null)return null;
    checked(row && typeof row==='object');
    const {n,bins,median,p25,p75,p90,chars,words}=row;
    checked(integer(n)&&n>0&&n<=max && Array.isArray(bins)&&bins.length===5&&dense(bins)&&bins.every(integer)&&sum(bins)===n);
    checked(integer(median*2)&&typeof median==='number' && [p25,p75,p90,chars].every(integer) &&
      p25>=1 && p25<=median && median<=p75 && p75<=p90 && chars>=n && chars>=p90);
    const lower=[1,6,21,81,201];
    checked(chars>=sum(bins.map((v,i)=>v*lower[i])) && (bins[4]>0 || chars<=sum(bins.slice(0,4).map((v,i)=>v*borders[i]))));
    const band=rank=>{
      let seen=0;
      return bins.findIndex(k=>(seen+=k)>=rank);
    };
    for(const [v,q] of [[p25,.25],[p75,.75],[p90,.90]])checked(band(Math.ceil(q*n))===bucket(v));
    const lo=band(Math.ceil(n/2)),hi=band(Math.floor(n/2)+1);
    checked((n%2===0 || integer(median)) && lower[lo]+lower[hi]<=median*2 && median*2<=borders[lo]+borders[hi]);
    checked(Array.isArray(words)&&words.length<=vocabulary.length&&dense(words)&&words.every(Boolean));
    const labels=new Set();
    const cleaned=words.map(({name,count})=>{
      checked(vocabulary.includes(name)&&!labels.has(name)&&integer(count)&&count>0&&count<=n);
      labels.add(name);
      return {name,count};
    });
    return {n,bins:[...bins],median,p25,p75,p90,chars,words:cleaned};
  }
  function additive(total,rows,complete) {
    const parts=rows.filter(Boolean);
    if(!total){checked(!parts.length);return;}
    const n=sum(parts.map(part=>part.n));
    checked(complete ? n===total.n : n<=total.n);
    const eq=(count,fn)=>{
      const actual=sum(parts.map(fn));
      checked(n===total.n ? count===actual : count>=actual);
    };
    eq(total.chars,r=>r.chars);
    total.bins.forEach((v,i)=>eq(v,r=>r.bins[i]));
    const tally=new Map();
    for(const r of parts)for(const {name,count} of r.words)tally.set(name,(tally.get(name)||0)+count);
    for(const {name,count} of total.words){
      const diff=count-(tally.get(name)||0);
      checked(diff>=0&&diff<=total.n-n);
      tally.delete(name);
    }
    checked(!tally.size);
  }
  const series=raw.series.map(({name,months:rows})=>{
    checked((name==='all'||tools.includes(name))&&!seen.has(name) && Array.isArray(rows)&&rows.length===12&&dense(rows));
    seen.add(name);
    const values=rows.map((row,i)=>{
      if(row===null)return null;
      checked(row);
      const [all,first,follow]=groups.map(key=>stats(row[key],report.months[i]));
      checked(all);
      additive(all,[first,follow],true);
      return {all,first,follow};
    });
    const size=sum(values.map(m=>m?.all.n||0));
    const max=name==='all'?report.total:report.tools?.find(t=>t.name===name)?.count;
    checked(size>0&&size<=max);
    return {name,months:values};
  });
  const all=series[0].months;
  for(let i=0;i<12;i++){
    for(const key of groups){
      additive(all[i]?.[key],series.slice(1).map(s=>s.months[i]?.[key]),false);
    }
  }
  return {version:1,year:raw.year,series};
}
