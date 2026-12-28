import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {deviceYear} from '../packages/cli/lib/annual-devices.mjs';
import {openDeviceFolder} from '../packages/cli/lib/device-files.mjs';
import {codexRows,jsonl,MARKER,seedAnnualHome} from './annual-fixture.mjs';

const project=fileURLToPath(new URL('../',import.meta.url));
async function fixture(t){
  const parent=await fs.realpath(await fs.mkdtemp(join(tmpdir(),'cs-device-test-')));
  t.after(()=>fs.rm(parent,{recursive:true,force:true,maxRetries:4}));
  const directory=join(parent,'sync');
  const year=2026,group=join(directory,'ContextStudio-private-2026');
  const homes=[];
  for(const user of ['first','second','third']){
    const path=join(parent,user);
    await fs.mkdir(path);
    homes.push(path);
  }
  const write=async(index,name,turns,tokens)=>{
    const rows=codexRows(join(homes[index],'PRIVATE-PROJECT'),name,turns);
    if(tokens)rows.push({type:'event_msg',timestamp:turns.at(-1)[0],payload:{type:'token_count',info:{
      total_token_usage:{input_tokens:tokens-5,output_tokens:5,cached_input_tokens:2,total_tokens:tokens}
    }}});
    await jsonl(join(homes[index],'.codex','sessions',name+'.jsonl'),rows);
  };
  const scan=(index,opts={})=>deviceYear({directory,year,homeDir:homes[index],local:true,...opts});
  const merge=()=>deviceYear({directory,year});
  const run=(script,i,...args)=>spawnSync(process.execPath,[join(project,script),...args],{
    cwd:parent,timeout:35000,encoding:'utf8',env:{
      ...process.env,HOME:homes[i],USERPROFILE:homes[i],CODEX_HOME:join(homes[i],'.codex'),
      CONTEXT_WRAPPED_DIR:'',CONTEXTSTUDIO_NO_AUTO_ICONS:'1'
    }
  });
  return {directory,year,group,homes,write,scan,merge,run,parent};
}
const a='2026-04-02T06:00:00Z',b='2026-05-03T06:00:00Z',c='2026-06-04T06:00:00Z';

test('merges overlapping threads before counting prompts, days and metered tokens, repeatable offline',async t=>{
  const {write,scan,merge,group,directory,year}=await fixture(t);
  await write(0,'shared',[[a,'继续'],[b,MARKER]],25);
  await write(1,'shared',[[a,'继续'],[b,MARKER],[c,'继续']],40);
  await write(0,'other',[[a,'继续']],10);
  await write(1,'other-copy',[[c,'继续']]);
  const one=await scan(0,{device:'Home'});
  const two=await scan(1,{device:'书房'});
  assert.equal(one.book.devices.length,1);
  assert.equal(two.book.devices.length,2);
  assert.deepEqual(two.book.compare,{removedInputs:2,removedSessions:1,removedDays:2,overlapDays:2});
  const r=two.book.combined;
  assert.deepEqual(r.sessions,{n:3,userInputs:5});
  assert.equal(r.usage.tokens,50);
  assert.equal(r.usage.tokenSessions,2);
  assert.equal(r.usage.tokenBreakdown.total,50);
  assert.equal(r.commandRanking[0].count,4);
  const m=r.promptTrend.series[0].months.filter(Boolean);
  assert.deepEqual(m.map(s=>s.all.n),[2,1,2]);
  assert.deepEqual(m.map(s=>s.first?.n||0),[2,0,1]);
  assert.equal((await merge()).coverage.length,0);
  assert.deepEqual((await merge()).book,two.book);
  const again=await scan(0);
  assert.equal(again.localId,one.localId);
  assert.deepEqual(again.book,two.book);
  assert.deepEqual((await deviceYear({directory:group,year})).book,two.book);
  assert.deepEqual((await scan(0,{directory:group})).book,two.book);
  await assert.rejects(scan(0,{directory:group,year:2025}),/年份不匹配/);
  await assert.rejects(fs.stat(join(group,'ContextStudio-private-2026')),{code:'ENOENT'});
  const {packets}=await openDeviceFolder({directory,year});
  assert.doesNotMatch(JSON.stringify(packets),/PRIVATE-PROJECT|SyntheticAnnual|shared|other-copy|继续|\.jsonl/);
  assert.ok(!JSON.stringify(two.book).includes(packets[0].records[0][1]));
  for(const f of await fs.readdir(group)){
    assert.ok(!(await fs.readFile(join(group,f))).includes(MARKER));
    if(process.platform!=='win32')assert.equal((await fs.stat(join(group,f))).mode&0o077,0);
  }
});

test('selects the calendar of the first computer and restores TZ even when a device is missing',async t=>{
  const {write,scan,merge}=await fixture(t);
  const before=process.env.TZ;
  try{
    process.env.TZ='Asia/Shanghai';
    const turns=[['2025-12-31T15:59:00Z','too early'],['2025-12-31T16:01:00Z','继续'],['2026-12-31T15:59:00Z','检查'],['2026-12-31T16:00:00Z','too late']];
    await write(0,'calendar',turns);
    await write(1,'calendar',turns);
    await scan(0);
    process.env.TZ='America/Los_Angeles';
    await scan(1);
    await assert.rejects(scan(2),/没有可统计/);
    const {book}=await merge();
    assert.equal(book.timeZone,'Asia/Shanghai');
    assert.equal(process.env.TZ,'America/Los_Angeles');
    assert.equal(book.combined.daily[0],1);
    assert.equal(book.combined.daily.at(-1),1);
    assert.equal(book.combined.sessions.userInputs,2);
    assert.equal(book.combined.hours[0],1);
    assert.equal(book.combined.hours[23],1);
    assert.equal(book.devices.length,2);
  }finally{if(before===undefined)delete process.env.TZ;else process.env.TZ=before;}
});

test('all 14 native sources survive a complete mirrored profile without double counting',async t=>{
  const {homes,scan,merge}=await fixture(t);
  for(const h of homes.slice(0,2))await seedAnnualHome(h);
  const first=await scan(0);const second=await scan(1);
  assert.equal(second.book.devices.length,2);
  assert.equal(new Set(second.book.devices.map(d=>d.label)).size,2);
  assert.equal(second.book.combined.sources.length,14);
  assert.equal(second.book.combined.sessions.userInputs,15);
  assert.equal(second.book.compare.removedInputs,15);
  assert.deepEqual(second.book.combined,first.book.combined);
  await fs.rename(homes[0],homes[0]+'-offline');
  assert.deepEqual((await merge()).book,second.book);
});

test('missing snapshots, invalid labels, partial rescans, stale keys and damaged packets fail closed',async t=>{
  const {directory,write,scan,merge,group}=await fixture(t);
  await assert.rejects(merge(),/还没有设备包/);
  await assert.rejects(fs.stat(directory),{code:'ENOENT'});
  await write(0,'one',[[a,'甲'],[b,'乙']]);
  await write(1,'two',[[a,'甲']]);
  const {localId,book}=await scan(0,{device:'Office'});
  const path=join(group,localId+'.csdevice');
  const bytes=await fs.readFile(path);
  for(const device of ['../PRIVATE','https://example.invalid','ghp_SECRET','', '<img>', 'office'])
    await assert.rejects(scan(1,{device}),/设备|名字|电脑/);
  await write(0,'one',[[a,'甲']]);
  await assert.rejects(scan(0),/缺少上次/);
  assert.deepEqual(await fs.readFile(path),bytes);
  assert.deepEqual((await merge()).book,book);
  await fs.writeFile(join(group,'extra.csdevice'),bytes);
  await assert.rejects(merge(),/损坏/);
  await fs.unlink(join(group,'extra.csdevice'));
  await fs.writeFile(path,bytes.subarray(0,-1));
  await assert.rejects(merge(),/损坏/);
  await fs.writeFile(path,bytes);
  const saved=await fs.readFile(join(group,'group.key'));
  await fs.unlink(join(group,'group.key'));
  await assert.rejects(scan(1),/缺失/);
  await fs.writeFile(join(group,'group.key'),saved);
  assert.deepEqual((await merge()).book,book);
  if(process.platform!=='win32'){
    await fs.rename(path,path+'.other');await fs.symlink(path+'.other',path);
    await assert.rejects(merge(),/损坏/);
  }
});

test('recap, installed CLI and public Pages share one private folder and export only the requested outputs', async t=>{
  const {write,run,parent,directory}=await fixture(t);
  const inputOptions=['--devices',directory,'--year','2026','--out',join(parent,'out')];
  const output=r=>{assert.equal(r.status,0,r.stderr);return r.stdout.match(/输出目录 (.+)$/m)[1];};
  await write(0,'primary',[[a,'继续 '+MARKER]],23);
  await write(1,'secondary',[[b,'继续 '+MARKER]]);
  const recap=(i,...args)=>run('scripts/recap.mjs',i,...inputOptions,...args);
  assert.equal(recap(0,'--local','--metadata').status,1);
  assert.equal(recap(0,'--device','other').status,1);
  assert.equal(recap(0,'--source',parent).status,1);
  assert.equal(recap(0).status,1);
  const first=output(recap(0,'--local','--device','Alpha'));
  assert.deepEqual((await fs.readdir(first)).sort(),['report.html','site']);
  const install=run('packages/cli/bin/contextstudio.mjs',1,'report',...inputOptions,'--local','--device','Beta');
  assert.equal(install.status,0,install.stderr);
  const di=JSON.parse(install.stdout);
  assert.equal(di.devices,2);
  assert.equal(di.sessions.userInputs,2);
  assert.ok((await fs.readFile(join(parent,'out',di.output),'utf8')).includes('Beta'));
  const last=output(recap(2,'--format','report'));
  const stable=(await fs.readdir(join(last,'site'))).sort();
  assert.equal(stable.length,4);
  assert.ok(stable.includes('.nojekyll'));
  const site=(...args)=>output(run('scripts/pages.mjs',2,...inputOptions,'--alias','River',...args));
  for(const [args,hasUsage,hasTrend] of [[[],false,false],[['--include-usage'],true,false],[['--include-trends'],false,true]]){
    const where=site(...args);
    assert.deepEqual((await fs.readdir(where)).sort(),stable);
    const text=await fs.readFile(join(where,'index.html'),'utf8');
    assert.doesNotMatch(text,/\.csdevice|group\.key|SyntheticAnnual|PRIVATE-PROJECT|[0-9a-f]{64}/);
    const report=JSON.parse(text.match(/globalThis\.WrappedExample = (.*?);<\/script>/)[1]);
    assert.equal(report.byline,'River');
    assert.equal(report.total,2);
    assert.equal(!!report.insights.tokenUsage,hasUsage);
    assert.equal(!!report.insights.promptTrend,hasTrend);
  }
});
