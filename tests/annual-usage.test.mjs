import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import zlib from 'node:zlib';
import * as kernel from 'contextstudio-kernel';
import {readUsageRows} from '../packages/cli/lib/annual-usage-reader.mjs';
import {collectLocalYears, localReport} from '../packages/cli/lib/local-annual.mjs';
import {at, codexRows, jsonl, MARKER, put} from './annual-fixture.mjs';

const sid='private-thread-01';
const jan=new Date(2026,0,1,0,0,0).toISOString();
const dec=new Date(2025,11,31,23,59,59).toISOString();
const plus=(iso,n=1)=>new Date(Date.parse(iso)+n).toISOString();
const usage=(input,output,cache=0)=>({
  input_tokens:input,cached_input_tokens:cache,output_tokens:output,
  reasoning_output_tokens:Math.floor(output/2),total_tokens:input+output,
});
const meter=(timestamp,total,last)=>({
  type:'event_msg',timestamp,payload:{type:'token_count',info:{total_token_usage:total,last_token_usage:last}},
});
const user=(timestamp=at())=>({type:'user',sessionId:sid,timestamp,message:{role:'user',content:MARKER}});
function reply(timestamp,id,out,extra={}) {
  return {
    type:'assistant',sessionId:sid,timestamp,uuid:'uuid-'+out,
    message:{id,role:'assistant',content:MARKER,usage:{
      input_tokens:20,output_tokens:out,cache_read_input_tokens:8,cache_creation_input_tokens:2,
      cache_creation:{ephemeral_5m_input_tokens:2,ephemeral_1h_input_tokens:0},
    }},
    ...extra,
  };
}
const asText=rows=>rows.map(r=>JSON.stringify(r)).join('\n');
async function fixture(t) {
  const homeDir=await fs.realpath(await fs.mkdtemp(path.join(tmpdir(),'usage-')));
  t.after(()=>fs.rm(homeDir,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
  const file=(...rest)=>path.join(homeDir,...rest);
  return {
    homeDir,
    active:file('.codex','sessions','thread.jsonl'),
    archive:file('.codex','archived_sessions','thread.jsonl'),
    claude:file('.claude','projects','workspace','thread.jsonl'),
    scan:options=>collectLocalYears({homeDir,...options}),
  };
}

test('Codex cumulative usage, mirrors and Claude streaming updates count once across local New Year',async t=>{
  const {active,archive,claude,scan,homeDir}=await fixture(t);
  const [meta,old,now]=codexRows(homeDir,sid,[[dec,'last-year'],[jan,MARKER]]);
  const before=usage(100,20,30),after=usage(250,30,80);
  const rows=[meta,old,meter(dec,before,before),now,meter(jan,before,before),
    meter(plus(jan),after,usage(150,10,50)),meter(plus(jan,2),after,usage(150,10,50))];
  await jsonl(active,rows);
  await jsonl(archive,rows.slice(0,-1));
  await put(claude,asText([
    user(dec),reply(dec,'a',10),user(jan),reply(jan,'b',3),reply(plus(jan),'b',5),
    reply(plus(jan),'b',5),reply(plus(jan),'mirror',700,{isSidechain:true}),
    reply(jan,'wrong-session',100,{sessionId:'other'}),
  ]));
  const result=await scan();
  assert.deepEqual(result.coverage.map(r=>r.warnings),[0,0]);
  assert.deepEqual(localReport(result,2025).usage,{
    tokens:160,tokenSessions:2,tokenBreakdown:{input:90,output:30,cacheRead:38,cacheWrite:2,total:160},
  });
  assert.deepEqual(localReport(result,2026).usage,{
    tokens:195,tokenSessions:2,tokenBreakdown:{input:120,output:15,cacheRead:58,cacheWrite:2,total:195},
  });
  assert.equal(localReport(result,2026).sessions.n,2);
  assert.ok(!('usage' in localReport(result,2024)));
  const raw=JSON.stringify([[...result.reports],result.coverage]);
  for (const value of [homeDir,MARKER,sid,'uuid-']) assert.ok(!raw.includes(value));
  assert.equal(localReport(await scan({sources:'claude'}),2026).usage.tokens,35);
  assert.equal(localReport(await scan({sources:'codex'}),2026).usage.tokens,160);
});

test('metadata never collects usage, partial counts keep only measured totals and covered sessions',async t=>{
  const {active,archive,claude,scan,homeDir}=await fixture(t);
  await jsonl(active,[...codexRows(homeDir,sid),meter(at(),{total_tokens:100}),meter(at(),{total_tokens:140})]);
  await jsonl(archive,codexRows(homeDir,'no-usage'));
  await jsonl(claude,[user(),reply(at(),'one',5)]);
  const r=localReport(await scan(),2026);
  assert.deepEqual(r.sessions,{n:3,userInputs:3});
  assert.deepEqual(r.usage,{tokens:175,tokenSessions:2});
  assert.ok(!('usage' in localReport(await scan({metadata:true}),2026)));
});

test('no year extrapolation from undated records, lifetime totals, context-window placeholders or invalid values',async t=>{
  const {active,claude,scan,homeDir}=await fixture(t);
  const rows=codexRows(homeDir,sid,[[dec,'prior'],[jan,MARKER]]);
  await jsonl(active,[...rows,meter(jan,usage(1000,10)),
    meter(plus(jan),{...usage(0,0),total_tokens:250000}),
    meter(plus(jan),{total_tokens:Number.MAX_SAFE_INTEGER+1}),
    meter(plus(jan),{total_tokens:'3000'}),meter(plus(jan),{total_tokens:-6}),
    meter(plus(jan),{total_tokens:3.3}),meter(plus(jan),usage(1,2,5)),
    meter(at(2027),usage(2010,1000)),meter(undefined,usage(3010,1000)),
  ]);
  await jsonl(claude,[user(),reply('invalid','bad',50),reply(at(),'negative',-1),
    reply(at(),'overflow',Number.MAX_SAFE_INTEGER),reply(at(),'fraction',3.5),
    reply(at(),'fabricated',300,{synthetic:true}),reply(at(),'meta',300,{isMeta:true})]);
  const result=await scan();
  for (const y of [2025,2026,2027]) assert.ok(!('usage' in localReport(result,y)),String(y));
  await jsonl(active,[...rows,meter(jan,usage(1000,10),usage(35,3,2))]);
  assert.deepEqual(localReport(await scan(),2026).usage,{
    tokens:38,tokenSessions:1,tokenBreakdown:{input:33,output:3,cacheRead:2,cacheWrite:0,total:38},
  });
});

test('Codex last-only records require distinct observations and are never added on top of cumulative totals',async t=>{
  const {active,scan,homeDir}=await fixture(t);
  const last=meter(at(),undefined,usage(10,10,1));
  const rows=[...codexRows(homeDir,sid),last,{...last,timestamp:plus(at())},meter(plus(at(),2),undefined,usage(11,10,1))];
  await jsonl(active,rows);
  assert.equal(localReport(await scan(),2026).usage.tokens,41);
  await jsonl(active,[...rows,meter(plus(at(),3),usage(45,15,4))]);
  assert.equal(localReport(await scan(),2026).usage.tokens,60);
});

test('multi-frame compressed archive joins across record boundaries, ignores shadowed twins and survives sibling corruption',
  {skip:!zlib.createZstdDecompress},async t=>{
    const {archive,scan,homeDir}=await fixture(t);
    const rows=[...codexRows(homeDir,sid),meter(at(),usage(180,5,29))];
    const bytes=Buffer.from(asText(rows));
    const boundary=bytes.indexOf('"total_token_usage"')+5;
    assert.ok(boundary>5);
    const frames=[bytes.subarray(0,12),bytes.subarray(12,boundary),bytes.subarray(boundary)];
    await fs.mkdir(path.dirname(archive),{recursive:true});
    await fs.writeFile(archive+'.zst',Buffer.concat(frames.map(frame=>zlib.zstdCompressSync(frame))));
    await put(path.join(path.dirname(archive),'broken.jsonl.zst'),'broken archive');
    const result=await scan();
    assert.ok(result.coverage[0].warnings>0);
    assert.deepEqual(localReport(result,2026).usage,{
      tokens:185,tokenSessions:1,tokenBreakdown:{input:151,output:5,cacheRead:29,cacheWrite:0,total:185},
    });
    await jsonl(archive,[...codexRows(homeDir,sid),meter(at(),usage(10,20,8))]);
    assert.equal(localReport(await scan(),2026).usage.tokens,30);
  });

test('very large content before usage, quoted fake events and malformed JSON do not interfere with reading later rows',async t=>{
  const {claude,scan}=await fixture(t);
  const real=reply(at(),'real',6);
  real.message.content='x'.repeat(3*1024*1024)+'\\"'+JSON.stringify(reply(at(),'fake',20000))+'汉字';
  const fake=user(plus(at(),2));
  fake.message.content=JSON.stringify(reply(at(),'fake',999999));
  await put(claude,asText([user(),real,fake])+'\n{"broken":"usage"\n'+asText([reply(plus(at(),3),'next',4)]));
  const result=await scan();
  assert.equal(result.coverage[0].warnings,1);
  assert.deepEqual(localReport(result,2026).usage,{
    tokens:70,tokenSessions:1,tokenBreakdown:{input:40,output:10,cacheRead:16,cacheWrite:4,total:70},
  });
});

test('even a changed kernel path cannot read usage outside the selected root or through a symlink',async t=>{
  const {active,scan,homeDir}=await fixture(t);
  const outside=path.join(homeDir,'unselected.jsonl');
  await jsonl(active,codexRows(homeDir,sid));
  await jsonl(outside,[...codexRows(homeDir,sid),meter(at(),usage(9,10))]);
  const paths=[outside];
  if (process.platform!=='win32') {
    const link=active+'.link.jsonl';
    await fs.symlink(outside,link);
    paths.push(link);
  }
  for (const file of paths) {
    const result=await scan({getKernel:()=>({scan:async(...args)=>{
      const res=await kernel.scan(...args);
      res.sessions[0].path=file;
      return res;
    }})});
    assert.equal(result.coverage[0].warnings,1);
    const report=localReport(result,2026);
    assert.equal(report.sessions.userInputs,1);
    assert.ok(!('usage' in report));
  }
});

test('late lower totals do not move last year’s usage, and unassigned deltas are not invented',async t=>{
  const {active,scan,homeDir}=await fixture(t);
  const [header,older,newer]=codexRows(homeDir,sid,[[dec,'prior'],[jan,MARKER]]);
  await jsonl(active,[header,older,meter(dec,usage(470,30,200)),newer,
    meter(jan,usage(100,10,20)),meter(plus(jan),usage(490,35,210)),
    meter(undefined,usage(495,35,213)),meter(plus(jan,2),usage(515,45,223))]);
  const result=await scan();
  assert.equal(localReport(result,2025).usage.tokens,500);
  assert.deepEqual(localReport(result,2026).usage,{
    tokens:55,tokenSessions:1,tokenBreakdown:{input:20,output:15,cacheRead:20,cacheWrite:0,total:55},
  });
});

test('Codex explicit cache writes reconcile before producing disjoint fields',async t=>{
  const {active,archive,scan,homeDir}=await fixture(t);
  const parts={...usage(100,15,50),cache_write_input_tokens:10};
  await jsonl(active,[...codexRows(homeDir,sid),meter(at(),parts)]);
  await jsonl(archive,[...codexRows(homeDir,'other'),meter(at(),{...parts,total_tokens:125})]);
  assert.deepEqual(localReport(await scan(),2026).usage,{
    tokens:240,tokenSessions:2,tokenBreakdown:{input:90,output:30,cacheRead:100,cacheWrite:20,total:240},
  });
});

test('unverified files, unsafe sums and delegated-only sessions cannot inflate coverage',async t=>{
  const {active,archive,scan,homeDir}=await fixture(t);
  const rows=[...codexRows(homeDir,sid),meter(at(),usage(10,20))];
  await jsonl(active,rows);
  await jsonl(archive,[...codexRows(homeDir,'other'),meter(at(),{total_tokens:Number.MAX_SAFE_INTEGER})]);
  assert.ok(!('usage' in localReport(await scan(),2026)));
  await fs.rename(archive,path.join(path.dirname(archive),'agent-delegated.jsonl'));
  const result=await scan();
  assert.equal(localReport(result,2026).usage.tokenSessions,1);
  assert.equal(localReport(result,2026).usage.tokens,30);
  const changed=await scan({getKernel:()=>({scan:async(...args)=>{
    const data=await kernel.scan(...args);
    await jsonl(active,[...codexRows(homeDir,'new-thread'),meter(at(),usage(90,100))]);
    return data;
  }})});
  assert.equal(localReport(changed,2026).sessions.userInputs,1);
  assert.ok(!('usage' in localReport(changed,2026)));
});

test('cancel interrupts a single Zstd chunk expanding into many records', {skip:!zlib.createZstdDecompress},async t=>{
  const {archive}=await fixture(t);
  const file=archive+'.zst';
  const line=JSON.stringify(meter(at(),usage(20,3)))+'\n';
  await fs.mkdir(path.dirname(file),{recursive:true});
  await fs.writeFile(file,zlib.zstdCompressSync(Buffer.from(line.repeat(5000))));
  const controller=new AbortController();
  const reason=Error('cancelled');
  let seen=0;
  await assert.rejects(readUsageRows({source:'codex',path:file},fs.lstat,controller.signal,()=>{
    if (++seen===2) controller.abort(reason);
  }),e=>e===reason);
  assert.equal(seen,2);
});
