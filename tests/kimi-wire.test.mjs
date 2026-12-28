import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {listAnnualSources, collectLocalYears, localReport} from '../packages/cli/lib/local-annual.mjs';
import {collectJsonlAgents, listJsonlSources} from '../packages/cli/lib/vendor/context-wrapped/local/collectors/sources/jsonl-agents.js';
import {jsonl, put, MARKER} from './annual-fixture.mjs';

const jan=+new Date(2026,0,1);
const blocks=text=>[{type:'text',text}];
const begin=(ms,text)=>({timestamp:ms/1000,message:{type:'TurnBegin',payload:{user_input:text}}});
const prompt=(time,text,extra={})=>({type:'turn.prompt',time,input:blocks(text),...extra});
const context=(time,text)=>({type:'context.append_message',time,message:{role:'user',content:blocks(text)}});
const append=(time,text,id,meta={})=>({
  type:'agent.message.appended',time,message:{message:{id,role:'user',content:text},meta:{source:'input',...meta}},
});
const wire=dir=>path.join(dir,'wire.jsonl');
const main=dir=>wire(path.join(dir,'agents','main'));
async function fixture(t) {
  const homeDir=await fs.realpath(await fs.mkdtemp(path.join(tmpdir(),'kimi-test-')));
  t.after(()=>fs.rm(homeDir,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
  const old=path.join(homeDir,'.kimi','sessions','workspace');
  const modern=path.join(homeDir,'.kimi-code','sessions');
  const options={homeDir,sources:'kimi'};
  return {homeDir,old,modern,options,collect:()=>collectJsonlAgents(options),scan:()=>collectLocalYears(options)};
}

test('old Kimi direct wires use the session directory and split fractional epoch seconds by local year',async t=>{
  const {homeDir,old,options,scan,collect}=await fixture(t);
  await jsonl(wire(path.join(old,'first')),[
    begin(jan-125,'去年的话'),begin(jan+250,blocks('继续 '+MARKER)),begin(jan+1250,'继续 '+MARKER)
  ]);
  await jsonl(wire(path.join(old,'second')),[begin(jan+250,'继续 '+MARKER)]);
  const listed=listAnnualSources({homeDir}).filter(r=>r.id==='kimi');
  assert.deepEqual(listed,[{id:'kimi',name:'Kimi Code',available:true}]);
  assert.deepEqual(listAnnualSources({...options,sources:'kimi-code'}),listed);
  assert.equal(listJsonlSources(options)[0].path,'~/.kimi');
  const result=await collect();
  assert.deepEqual(new Set(result.records.map(r=>r.sessionId)),new Set(['first','second']));
  assert.ok(result.records.some(r=>r.timestamp===new Date(jan+250).toISOString()));
  const years=await scan();
  assert.deepEqual(localReport(years,2025).sessions,{n:1,userInputs:1});
  assert.deepEqual(localReport(years,2026).sessions,{n:2,userInputs:3});
  assert.deepEqual(localReport(years,2026).commandRanking,[{name:'继续',count:3}]);
  const serialized=JSON.stringify([[...years.reports],years.coverage]);
  assert.ok(!serialized.includes(MARKER) && !serialized.includes(homeDir));
});

test('old and current wires count explicit main inputs only, with no double count for context copies or a mixed upgrade',async t=>{
  const {old,modern,collect,scan}=await fixture(t);
  const dir=path.join(modern,'folder');
  await put(path.join(dir,'state.json'),{id:'session-a'});
  await jsonl(main(dir),[
    prompt(jan,'继续'),context(jan+1,'继续'),append(jan+4,'继续','latest'),
    context(jan+5,'<system-reminder>多余</system-reminder>'),
    prompt(jan+2000,'继续'),context(jan+2100,'继续'),
    prompt(jan+4000,'更新前',{promptId:'same'}),append(jan+6100,'更新后','m',{promptId:'same'}),
    append(jan+8000,'继续','id1'),append(jan+8000,'继续','id2'),
    context(jan+9000,'没有独立价值的镜像'),
  ]);
  await jsonl(wire(dir),[begin(jan+2000,'继续'),begin(jan+12000,'仅有旧版')]);
  await jsonl(wire(path.join(old,'session-a')),[begin(jan+2000,'继续'),begin(jan+12000,'仅有旧版')]);
  const result=await collect();
  assert.equal(result.sources[0].sessionsScanned,1);
  assert.equal(result.sessionMetrics.length,1);
  assert.deepEqual([...new Set(result.records.map(r=>r.sessionId))],['session-a']);
  assert.equal(result.records.length,6);
  assert.equal(result.records.find(r=>r.messageKey==='same').text,'更新后');
  assert.equal(result.records.find(r=>r.messageKey==='latest').timestamp,new Date(jan+4).toISOString());
  assert.deepEqual(localReport(await scan(),2026).sessions,{n:1,userInputs:6});
});

test('Kimi skips subagent paths, nested TurnBegin, tools, delegation and records without a reliable timestamp',async t=>{
  const {old,modern,scan}=await fixture(t);
  const dir=path.join(old,'s');
  await jsonl(wire(dir),[
    begin(jan,'继续'),
    {timestamp:jan/1000,message:{type:'SubagentEvent',payload:{event:begin(jan,'子任务').message}}},
    {type:'SubagentEvent',...begin(jan,'外层子任务')},
    {...begin(jan,'子任务'),parent_turn_id:'parent'},
    begin(jan,[{type:'tool_result',text:'工具消息'}]),begin(jan,[{type:'image_url'}]),
    begin(jan,blocks('<system-reminder>系统</system-reminder>')),
    begin(jan,'[botstudio-dispatch] 任务'),begin(NaN,'缺日期'),
  ]);
  await jsonl(wire(path.join(dir,'subagents','child')),[begin(jan,'任务')]);
  await jsonl(wire(path.join(modern,'s','agents','child')),[prompt(jan,'任务')]);
  await jsonl(main(path.join(modern,'s2')),[
    prompt(jan,'主任务'),prompt(jan+9,'非主',{agentId:'child'}),
    prompt(jan+5,'委派',{delegated:true}),append(jan+7,'代理','m',{source:'subagent'}),
    context(jan+10,'提醒'),{type:'turn.prompt',input:'无日期'},
  ]);
  const result=await scan();
  assert.deepEqual(localReport(result,2026).sessions,{n:2,userInputs:2});
  assert.equal(result.coverage[0].undated,2);
});

const link=async(from,to)=>fs.symlink(from,to,process.platform==='win32'?'junction':'dir');

test('Kimi allows both profile links and sessions links to a second disk while keeping source paths private',async t=>{
  const {homeDir,modern,options,scan,collect}=await fixture(t);
  const drive=await fs.mkdtemp(path.join(tmpdir(),'fake-volume-'));
  t.after(()=>fs.rm(drive,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
  const oldProfile=path.join(drive,'old');
  const newProfile=path.join(drive,'new');
  await jsonl(wire(path.join(oldProfile,'sessions','workspace','s')),[begin(jan,'旧版')]);
  await jsonl(main(path.join(newProfile,'sessions','s2')),[append(jan+1,'新版','a')]);
  await link(oldProfile,path.join(homeDir,'.kimi'));
  await link(newProfile,path.dirname(modern));
  assert.equal(listAnnualSources(options)[0].available,true);
  assert.equal(listJsonlSources(options)[0].symlink,true);
  assert.equal((await collect()).sources[0].path,'~/.kimi-code');
  assert.deepEqual(localReport(await scan(),2026).sessions,{n:2,userInputs:2});
  await fs.unlink(path.dirname(modern));
  await fs.mkdir(path.dirname(modern));
  await link(path.join(oldProfile,'sessions'),modern);
  assert.deepEqual(localReport(await scan(),2026).sessions,{n:1,userInputs:1});
  assert.equal((await collect()).sources[0].sessionsScanned,1);
});

test('Kimi refuses home and filesystem roots, linked descendants and wire files, and scans past an empty cache',async t=>{
  const {homeDir,old,modern,options,scan}=await fixture(t);
  const external=path.join(homeDir,'unrelated');
  await jsonl(wire(path.join(external,'sessions','escape')),[begin(jan,'外部')]);
  await fs.mkdir(path.join(homeDir,'.kimi'));
  await link(homeDir,path.join(homeDir,'.kimi','sessions'));
  await fs.mkdir(path.dirname(modern));
  await link(path.parse(homeDir).root,modern);
  assert.equal(listAnnualSources(options)[0].available,false);
  assert.deepEqual((await scan()).coverage,[]);
  await fs.unlink(modern);
  await fs.mkdir(modern);
  await fs.unlink(path.join(homeDir,'.kimi','sessions'));
  await fs.mkdir(old,{recursive:true});
  await link(path.join(external,'sessions','escape'),path.join(old,'linked'));
  if (process.platform!=='win32') {
    await fs.mkdir(path.join(old,'linked-file'));
    await fs.symlink(wire(path.join(external,'sessions','escape')),wire(path.join(old,'linked-file')));
  }
  assert.equal((await scan()).reports.size,0);
  await jsonl(wire(path.join(old,'s')),[begin(jan,'主任务')]);
  assert.deepEqual(localReport(await scan(),2026).sessions,{n:1,userInputs:1});
});

test('Kimi-only CLI discovers the old profile without a kernel or import',async t=>{
  const {old,homeDir}=await fixture(t);
  await jsonl(wire(path.join(old,'s')),[begin(jan,MARKER)]);
  const cli=fileURLToPath(new URL('../scripts/recap.mjs',import.meta.url));
  const {stdout}=await promisify(execFile)(process.execPath,[cli,'--local','--sources','kimi','--year','2026',
    '--format','copy','--out',path.join(homeDir,'out')],{env:{
    ...process.env,HOME:homeDir,USERPROFILE:homeDir,CODEX_HOME:'',CONTEXTSTUDIO_NO_AUTO_ICONS:'1',
  }});
  assert.ok(stdout.includes('Kimi Code 1') && !stdout.includes(MARKER));
});
