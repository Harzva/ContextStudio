// One private snapshot per machine. Join inputs before computing distributions,
// rather than adding up daily totals, percentiles, top tens or public reports.
import {collectLocalYears,localReport} from './local-annual.mjs';
import {summarizeActivity} from './annual-report.mjs';
import {commandIndexes,safeRanking,vocabulary} from './command-ranking.mjs';
import {promptCounter,promptLength} from './prompt-trend.mjs';
import {safeUsage} from './report-usage.mjs';
import {tools} from './vendor/context-wrapped/local/movie-vocabulary.mjs';
import {openDeviceFolder,DeviceError} from './device-files.mjs';

const systems={darwin:'macOS',linux:'Linux',win32:'Windows'};
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const int=n=>Number.isSafeInteger(n)&&n>=0;
const tag=x=>typeof x==='string' && /^[0-9a-f]{64}$/.test(x);
const check=ok=>{if(!ok)throw new DeviceError('设备包格式或统计不一致。请核对同一年份、目录和工具版本，未写入新统计。');};
const usageKeys=['input','output','cacheRead','cacheWrite','total'];
const family=source=>source.startsWith('Antigravity ')?'Antigravity':source;
function labelOk(s) {
  return typeof s==='string' && /^[\p{L}\p{N}][\p{L}\p{N} ._()+-]{0,31}$/u.test(s) &&
    s===s.trim() && !/(?:^|[ ._+-])(?:token|secret|password|cookie|credential|api[_-]?key)(?:$|[ ._+-])|^(?:sk[-_]|gh[pousr][_-]|github[-_]pat[-_]|glpat-|xox[baprs]-|(?:ASIA|AKIA)[A-Z0-9]{16}|[a-z0-9]{24,})/i.test(s);
}
const labelKey=name=>name.normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
function chooseName(label,previous,platform,others){
  const taken=new Set(others.map(p=>labelKey(p.label)));
  if(label===undefined){
    if(previous)return previous.label;
    const base=platform==='macOS'?'Mac':platform;
    let result=base;
    for(let i=2;taken.has(labelKey(result));i++)result=base+' '+i;
    return result;
  }
  if(!labelOk(label))throw new DeviceError('设备名请使用 1 至 32 个字母、汉字或数字，可带空格、连字符、点号和括号。不要填写路径或私密信息。');
  if(taken.has(labelKey(label)))throw new DeviceError('另一台电脑已经用了这个名字。请用 --device 为本机另取一个名字。');
  return label;
}

function capture({year,sign},packet) {
  return {
    year,
    input({source,key,session_id,at,n,estimated,text}){
      const usable=!estimated&&!!text;
      const hits=usable?commandIndexes(text):[];
      const len=usable?promptLength(text):0;
      const template=hits.length&&text.length>160?sign('template',text.slice(0,4097)):'';
      const sid=sign('session',session_id);
      // A count-only row covers the undated remainder of this session, not
      // one new event per copy of the log. Prefer the larger remainder.
      const remainder=estimated&&!text;
      const eid=remainder?sign('remainder',session_id):sign('event',key);
      packet.records.push([source,sid,eid,Date.parse(at),n,remainder?2:estimated?1:0,len,hits,template,usable?1:0]);
    },
    usage(sid,value){
      const tokenBreakdown=value.input===undefined?undefined:value;
      const u=safeUsage({tokens:value.total,tokenSessions:1,tokenBreakdown},1);
      if(u)packet.usage.push([sign('session',sid),u]);
    }
  };
}
function checkPacket(packet,year) {
  const {id,label,platform,records,usage}=packet;
  check(/^device-[0-9a-f]{16}$/.test(id)&&labelOk(label)&&Object.values(systems).includes(platform));
  check(Array.isArray(records)&&records.length>0&&Array.isArray(usage));
  const events=new Set(),sessions=new Map(),meter=new Set();
  for(const r of records){
    check(Array.isArray(r)&&r.length===10);
    const [tool,sid,eid,time,n,est,len,hits,template,usable]=r;
    check(tools.includes(tool)&&tag(sid)&&tag(eid)&&!events.has(eid));
    check(int(time)&&new Date(time).getFullYear()===year&&int(n)&&n>0&&n<=1e8);
    check([0,1,2].includes(est)&&(est===2||n===1)&&[0,1].includes(usable)&&(!est||!usable));
    check(int(len)&&len<=1e9&&Array.isArray(hits)&&hits.length<=vocabulary.length);
    check(hits.every(i=>int(i)&&i<vocabulary.length)&&new Set(hits).size===hits.length);
    check((template===''||(tag(template)&&hits.length>0))&&(usable||(!len&&!hits.length)));
    if(sessions.has(sid))check(sessions.get(sid)===family(tool));
    sessions.set(sid,family(tool));
    events.add(eid);
  }
  for(const e of usage){
    check(Array.isArray(e)&&e.length===2);
    const [sid,u]=e;
    check(sessions.has(sid)&&!meter.has(sid)&&u?.tokenSessions===1);
    check(JSON.stringify(u)===JSON.stringify(safeUsage(u,1)));
    meter.add(sid);
  }
}
function measured(samples) {
  if(!samples.size)return;
  const values=[...samples.values()];
  const tokens=sum(values.map(s=>s.tokens));
  const split=values.every(s=>s.tokenBreakdown)?Object.fromEntries(
    usageKeys.map(key=>[key,sum(values.map(s=>s.tokenBreakdown[key]))])):undefined;
  const result=safeUsage({tokens,tokenSessions:values.length,tokenBreakdown:split},values.length);
  check(result);
  return result;
}
function aggregate(year,packets) {
  const entries=new Map(),meters=new Map(),sources=new Map();
  for(const packet of packets){
    for(const row of packet.records){
      const [tool,sid,eid,time,n,est]=row;
      if(sources.has(sid))check(sources.get(sid)===family(tool));
      sources.set(sid,family(tool));
      const old=entries.get(eid);
      if(old){
        check(old[1]===sid&&old[5]===est&&family(old[0])===family(tool));
        if(est===2){
          if(n>old[4]||n===old[4]&&time<old[3])entries.set(eid,row);
          continue;
        }
        // Native IDs must not mask conflicting times or measurements.
        check(JSON.stringify(old.slice(1))===JSON.stringify(row.slice(1)));
        continue;
      }
      entries.set(eid,row);
    }
    for(const [id,sample] of packet.usage) {
      const current=meters.get(id);
      if(!current||current.tokens<sample.tokens||
        current.tokens===sample.tokens&&!current.tokenBreakdown&&sample.tokenBreakdown)meters.set(id,sample);
    }
  }
  const trend=promptCounter(),votes=new Map(),templates=new Set();
  let commandInputs=0;
  const rows=[...entries.values()].sort((a,b)=>a[3]-b[3]).map(
    ([source,session_id,,time,n,est,len,indexes,template,usable])=>{
      if(usable){
        commandInputs++;
        const hits=(template&&templates.has(template)?[]:indexes).map(i=>vocabulary[i]);
        if(template)templates.add(template);
        for(const word of hits)votes.set(word,(votes.get(word)||0)+1);
        trend.measured({source,session_id,occurred_at:time},hits,len);
      }
      return {session_id,source,at:new Date(time).toISOString(),n,estimated:!!est};
    });
  const source=summarizeActivity(year,[year],rows);
  check(int(source.sessions.userInputs)&&source.sessions.userInputs<=1e9);
  const usage=measured(meters),promptTrend=trend.result();
  return {...source,commandInputs,
    ...(commandInputs?{commandRanking:safeRanking([...votes].map(([name,count])=>({name,count})),commandInputs)}:{}),
    ...(promptTrend?{promptTrend}:{}),...(usage?{usage}:{})};
}
function makeBook(group,packets) {
  const {year,timeZone}=group;
  check(packets.length>=1&&packets.length<=32);
  check(new Set(packets.map(p=>p.id)).size===packets.length);
  if(new Set(packets.map(p=>labelKey(p.label))).size!==packets.length)
    throw new DeviceError('有两台电脑重名。请在其中一台用 --device 换一个名字，再同步。');
  const devices=packets.map(({id,label,platform,...data})=>({
    id,label,platform,source:aggregate(year,[data])
  }));
  const combined=aggregate(year,packets);
  const summary=devices.map(({source})=>source);
  const compare={
    removedInputs:sum(summary.map(r=>r.sessions.userInputs))-combined.sessions.userInputs,
    removedSessions:sum(summary.map(r=>r.sessions.n))-combined.sessions.n,
    removedDays:sum(summary.map(r=>r.daily.filter(Boolean).length))-combined.daily.filter(Boolean).length,
    overlapDays:combined.daily.filter((_,day)=>summary.filter(r=>r.daily[day]).length>1).length
  };
  check(Object.values(compare).every(int));
  return {year,timeZone,combined,devices,compare};
}

// CLI entry points serialize the scan and restore the calling process's TZ.
// One device set uses the calendar of its first computer, including DST.
export async function deviceYear({directory,year,local=false,device,sources,homeDir,codexHome,getKernel,onProgress,signal}) {
  if(!local&&(device!==undefined||sources!==undefined))
    throw new DeviceError('--device 和 --sources 只在同时指定 --local 时可用。');
  if(device!==undefined&&!labelOk(device))throw new DeviceError('请用 --device 指定简单的设备昵称，不要用路径、账号或密钥。');
  const previousTZ=process.env.TZ;
  try{
    const {group,packets,save,id}=await openDeviceFolder({directory,year,local,profile:homeDir});
    process.env.TZ=group.timeZone;
    check(Intl.DateTimeFormat().resolvedOptions().timeZone===group.timeZone);
    for(const packet of packets)checkPacket(packet,year);
    if(!local)return {book:makeBook(group,packets),coverage:[]};
    const existing=packets.find(p=>p.id===id);
    const others=packets.filter(p=>p.id!==id);
    const platform=systems[process.platform];
    check(platform);
    const label=chooseName(device,existing,platform,others);
    const packet={id,label,platform,records:[],usage:[]};
    const scan=await collectLocalYears({sources,homeDir,codexHome,getKernel,onProgress,signal,device:capture(group,packet)});
    const report=localReport(scan,year);
    if(!report.sessions.userInputs)throw new DeviceError(year+' 年在本机没有可统计的输入，未创建或替换设备包。若只需汇总，请去掉 --local。');
    checkPacket(packet,year);
    if(existing){
      const current=new Set(packet.records.map(r=>r[2]));
      if(existing.records.some(r=>!current.has(r[2])))throw new DeviceError('本次扫描缺少上次的记录，已保留原包。请检查同步、来源和读取权限。如要缩小范围，请先把对应的旧包移出私人目录。');
    }
    const book=makeBook(group,[...others,packet].sort((a,b)=>a.id.localeCompare(b.id)));
    const own=book.devices.find(d=>d.id===id).source;
    check(own.sessions.userInputs===report.sessions.userInputs && own.sessions.n===report.sessions.n);
    signal?.throwIfAborted();
    await save(packet);
    return {book,coverage:scan.coverage,localId:id};
  }catch(e){
    if(signal?.aborted)signal.throwIfAborted();
    if(e instanceof DeviceError)throw e;
    throw new DeviceError('无法核对多机目录。请检查文件权限、同步状态和采集器，避免复制独立创建的目录。');
  }finally{
    if(previousTZ===undefined)delete process.env.TZ;
    else process.env.TZ=previousTZ;
  }
}
