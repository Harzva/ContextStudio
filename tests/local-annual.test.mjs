import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import vm from 'node:vm';
import {annualSources, listAnnualSources} from '../packages/cli/lib/annual-sources.mjs';
import {collectLocalYears, localReport} from '../packages/cli/lib/local-annual.mjs';
import {buildWrappedReport} from '../packages/cli/lib/wrapped-bridge.mjs';
import {getJsonlSourceSpecs} from '../packages/cli/lib/vendor/context-wrapped/local/collectors/sources/jsonl-agents.js';
import {collectSqliteAgents} from '../packages/cli/lib/vendor/context-wrapped/local/collectors/sources/sqlite-agents.js';
import {collectBotStudioInputs} from '../packages/cli/lib/vendor/context-wrapped/local/collectors/sources/bot-studio.js';
import {collectAntigravity} from '../packages/cli/lib/antigravity-annual.mjs';
import {seedAnnualHome, SOURCE_NAMES, MARKER, prompt, at, put, jsonl, codexRows} from './annual-fixture.mjs';
export {seedAnnualHome} from './annual-fixture.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const scratch=await fs.realpath(await fs.mkdtemp(path.join(tmpdir(),'annual-regression-')));
// Keep scanner scratch files inside this isolated project, too. No shell or installs.
const original=Object.fromEntries(['TMPDIR','TMP','TEMP'].map(k=>[k,process.env[k]]));
for (const k of Object.keys(original)) process.env[k]=scratch;
after(async()=>{
  for (const [k,v] of Object.entries(original)) v===undefined ? delete process.env[k] : process.env[k]=v;
  await fs.rm(scratch,{recursive:true,force:true,maxRetries:5,retryDelay:100});
});
async function home(t,seed=true) {
  const homeDir=await fs.mkdtemp(path.join(scratch,'home-'));
  t.after(()=>fs.rm(homeDir,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
  if(seed) await seedAnnualHome(homeDir);
  return {homeDir,codexHome:''};
}
const sum=rows=>rows.reduce((a,b)=>a+b,0);
const counts=report=>Object.fromEntries(report.sources.map(r=>[r.source,r.userInputs]));
const run=promisify(execFile);
async function cli(options,args) {
  return run(process.execPath,[path.join(root,'scripts','recap.mjs'),...args],{
    cwd:root,timeout:30000,windowsHide:true,
    env:{...process.env,HOME:options.homeDir,USERPROFILE:options.homeDir,CODEX_HOME:'',
      APPDATA:path.join(options.homeDir,'AppData','Roaming'),LOCALAPPDATA:path.join(options.homeDir,'AppData','Local'),
      XDG_CONFIG_HOME:path.join(options.homeDir,'.config'),XDG_DATA_HOME:path.join(options.homeDir,'.local','share'),
      CONTEXTSTUDIO_NO_AUTO_ICONS:'1'},
  });
}

test('14-source discovery exposes only application names and availability; listing never collects',async t=>{
  const options=await home(t);
  const rows=listAnnualSources(options);
  assert.equal(rows.length,14);
  assert.deepEqual(Object.fromEntries(rows.map(r=>[r.id,r.name])),SOURCE_NAMES);
  assert.ok(rows.every(r=>r.available));
  assert.ok(rows.every(r=>Object.keys(r).sort().join(',')==='available,id,name'));
  assert.ok(!JSON.stringify(rows).includes(options.homeDir));
});

test('CLI lists sources without reading conversation bodies',async t=>{
  const options=await home(t);
  const {stdout,stderr}=await cli(options,['--list-sources']);
  assert.equal(stdout.trim().split('\n').length,14);
  assert.equal(stdout.split('发现记录位置').length-1,14);
  assert.ok(!stdout.includes(MARKER));
  assert.ok(!stderr.includes(options.homeDir));
  assert.deepEqual((await fs.readdir(options.homeDir)).filter(n=>n.startsWith('ContextStudio')),[]);
});

test('actual native kernel and adapters aggregate 14 tools, archives, duplicates, years and rankings',async t=>{
  const options=await home(t);
  const scan=await collectLocalYears({...options,includeInsights:true});
  assert.equal(scan.coverage.length,14);
  assert.ok(scan.coverage.every(r=>r.inputs>0),JSON.stringify(scan.coverage));
  const r=localReport(scan,2026);
  assert.deepEqual(r.sessions,{n:15,userInputs:15});
  assert.deepEqual(counts(r),{...Object.fromEntries(Object.values(SOURCE_NAMES).map(n=>[n,1])),Codex:2});
  assert.deepEqual(r.availableYears,[2026,2025]);
  assert.deepEqual(localReport(scan,2025).sessions,{n:1,userInputs:1});
  assert.equal(localReport(scan).year,2026);
  assert.equal(r.commandInputs,15);
  assert.deepEqual(r.commandRanking,[{name:'继续',count:15}]);
  assert.equal(r.estimatedInputs,0);
  assert.equal(sum(r.daily),15);
  assert.equal(sum(r.hours),15);
  assert.equal(sum(r.depth),15);
  assert.equal(sum(r.months.map(m=>m.userInputs)),15);
  assert.equal(r.longest,1);
  assert.equal(scan.coverage.find(c=>c.id==='codex').duplicates,2);
  assert.equal(scan.coverage.find(c=>c.id==='agy-cli').duplicates,1);
  const wrapped=buildWrappedReport(r,{year:2026});
  assert.equal(wrapped.tools.length,14);
  assert.equal(sum(wrapped.tools.map(r=>r.count)),15);
  for(const value of [MARKER,options.homeDir,'shared-session','Synthetic title','Synthetic bot']) {
    assert.ok(!JSON.stringify({reports:[...scan.reports],coverage:scan.coverage,wrapped}).includes(value),value);
  }
});

test('aggregation retains all 14 tools through video data and offline movie HTML',async t=>{
  const options=await home(t);
  const scan=await collectLocalYears({...options,includeInsights:true});
  const r=localReport(scan,2026);
  const wrapped=buildWrappedReport(r,{year:2026});
  const {buildMovieData,renderMovieHtml}=await import('../packages/cli/lib/annual-movie.mjs');
  const movie=buildMovieData(r,{year:2026,includeCommands:true,includeInsights:true});
  assert.equal(movie.agents.length,14);
  assert.equal(sum(movie.agents.map(a=>a.count)),15);
  assert.equal(movie.total,15);
  assert.deepEqual(movie.ranking,[{name:'继续',count:15}]);
  const {html,summary}=renderMovieHtml(r,{year:2026,includeCommands:true,autoIcons:false});
  assert.equal(summary.agents,14);
  assert.equal(summary.total,15);
  assert.equal(typeof html,'string');
  for(const name of Object.values(SOURCE_NAMES)) assert.ok(html.includes(name),name);
  for(const value of [MARKER,options.homeDir,'shared-session','Synthetic title','Synthetic bot']) {
    assert.ok(!JSON.stringify({reports:[...scan.reports],coverage:scan.coverage,movie,wrapped}).includes(value),value);
    assert.ok(!html.includes(value),value);
  }
});

test('each parser returns human input only; same IDs remain independent between tools',async t=>{
  const options=await home(t);
  for(const spec of getJsonlSourceSpecs(options.homeDir)) {
    const result=await spec.collector(spec,options.homeDir);
    assert.equal(result.records.length,1,spec.id);
    assert.ok(result.records[0].text.includes(MARKER),spec.id);
    assert.equal(result.records[0].classification,'human');
  }
  for(const id of ['opencode','zcode','hermes']) {
    const result=await collectSqliteAgents({...options,sources:[id]});
    assert.equal(result.records.length,1,id);
    assert.equal(result.records[0].timestamp,at());
  }
  const bot=await collectBotStudioInputs(options);
  assert.equal(bot.records.length,1);
  assert.equal(bot.delegated.length,1);
  const agy=await collectAntigravity({id:'agy-ide',dbPath:path.join(options.homeDir,'.gemini','antigravity','conversation_summaries.db')});
  assert.equal(agy.records.length,1);
});

test('source selection, aliases, Antigravity family, invalid filters and metadata boundaries',async t=>{
  const options=await home(t);
  const selected=await collectLocalYears({...options,sources:'kimi-code,openCode,kimi'});
  assert.deepEqual(counts(localReport(selected,2026)),{'Kimi Code':1,OpenCode:1});
  const family=await collectLocalYears({...options,sources:'antigravity'});
  assert.deepEqual(counts(localReport(family,2026)),{'Antigravity IDE':1,'Antigravity CLI':1});
  const only=await collectLocalYears({...options,sources:'agy-cli'});
  assert.equal(localReport(only,2026).sessions.userInputs,2);
  for(const sources of ['',[], 'codex,', 'unknown']) {
    assert.throws(()=>listAnnualSources({...options,sources}));
  }
  assert.throws(()=>annualSources({...options,metadata:true,sources:'kimi'}),/metadata/);
  const metadata=await collectLocalYears({...options,metadata:true});
  assert.deepEqual(metadata.coverage.map(r=>r.id),['codex','claude']);
  const r=localReport(metadata,2026);
  // Cross-year Codex session has no individual dates in metadata mode.
  assert.deepEqual(r.sessions,{n:2,userInputs:2});
  assert.equal(r.estimatedInputs,2);
  assert.equal(r.commandInputs,0);
  assert.equal(r.commandRanking,undefined);
  assert.ok(metadata.coverage.find(r=>r.id==='codex').undated>=2);
});

test('empty homes never fabricate activity',async t=>{
  const options=await home(t,false);
  assert.equal(listAnnualSources(options).filter(r=>r.available).length,0);
  const scan=await collectLocalYears(options);
  assert.deepEqual(scan.coverage,[]);
  const r=localReport(scan,2026);
  assert.deepEqual(r.sessions,{n:0,userInputs:0});
  assert.equal(sum(r.daily),0);
  assert.deepEqual(r.sources,[]);
  assert.equal(r.commandInputs,0);
  assert.throws(()=>localReport(scan,'1999'));
});

test('empty-home CLI exits 2 without creating output or leaking paths',async t=>{
  const options=await home(t,false);
  await assert.rejects(cli(options,['--local','--year','2026','--format','copy','--no-auto-icons']),e=>{
    assert.equal(e.code,2);
    assert.ok(e.stderr.includes('未找到'));
    assert.ok(!e.stderr.includes(options.homeDir));
    return true;
  });
  assert.deepEqual(await fs.readdir(options.homeDir),[]);
});

test('bad JSON and SQLite data cannot suppress healthy peers',async t=>{
  const options=await home(t);
  await put(path.join(options.homeDir,'.hermes','state.db'),'not a SQLite database '+MARKER);
  await put(path.join(options.homeDir,'.gemini','tmp','demo','chats','session-broken.json'),'{bad '+MARKER);
  await put(path.join(options.homeDir,'.workbuddy','projects','demo','bad.jsonl'),'{"user": broken}\n');
  const scan=await collectLocalYears(options);
  const r=localReport(scan,2026);
  assert.equal(r.sessions.userInputs,14);
  assert.equal(r.sources.length,13);
  assert.equal(r.commandInputs,14);
  assert.deepEqual(r.commandRanking,[{name:'继续',count:14}]);
  for(const id of ['hermes','gemini']) assert.ok(scan.coverage.find(c=>c.id===id).warnings>0,id);
  assert.ok(!JSON.stringify(scan.coverage).includes(MARKER));
  assert.ok(!JSON.stringify(scan.coverage).includes(options.homeDir));
});

test('stable message IDs deduplicate edited mirrors, repeated commands at new times still count',async t=>{
  const options=await home(t,false);
  const base=path.join(options.homeDir,'.workbuddy','projects','demo');
  const row={type:'message',role:'user',id:'one',sessionId:'fixture',timestamp:at(),content:prompt};
  await jsonl(path.join(base,'a.jsonl'),[row,{...row,id:'two',timestamp:at(2026,5,16)},
    {...row,id:'undated',timestamp:'invalid'},
    {...row,id:'long',timestamp:at(2026,5,17),content:'继续 '+MARKER+'x'.repeat(150)},
    {...row,id:'quoted',timestamp:at(2026,5,18),content:'`不要解释` 跑一下 跑一下'}]);
  await jsonl(path.join(base,'b.jsonl'),[{...row,content:'不要解释 '+MARKER}]);
  const scan=await collectLocalYears({...options,sources:'workbuddy'});
  const r=localReport(scan,2026);
  assert.equal(r.sessions.userInputs,4);
  assert.equal(r.commandInputs,4);
  assert.deepEqual(r.commandRanking,[{name:'继续',count:2},{name:'跑一下',count:1}]);
  assert.equal(scan.coverage[0].duplicates,1);
  assert.equal(scan.coverage[0].undated,1);
});

test('adapter-only CLI creates multi-tool copy from isolated home without a kernel archive or browser',async t=>{
  const options=await home(t);
  const out=path.join(options.homeDir,'out');
  const {stdout}=await cli(options,['--local','--sources','kimi,gemini,opencode','--year','2026',
    '--format','copy','--no-auto-icons','--out',out]);
  assert.ok(stdout.includes('3 种智能体'));
  const dirs=await fs.readdir(out);
  assert.equal(dirs.length,1);
  const files=await fs.readdir(path.join(out,dirs[0]));
  assert.deepEqual(files,['captions.txt']);
  const copy=await fs.readFile(path.join(out,dirs[0],'captions.txt'),'utf8');
  assert.ok(!copy.includes(MARKER));
  // Independently verify the statistics fed into the CLI copy, not just its prose.
  const scan=await collectLocalYears({...options,sources:'kimi,gemini,opencode'});
  assert.deepEqual(localReport(scan,2026).sessions,{n:3,userInputs:3});
});

test('README, prompt.txt and executable website default prompt stay identical',async()=>{
  const read=p=>fs.readFile(path.join(root,p),'utf8');
  const [readme,promptFile,js,shared]=await Promise.all(['README.md','site/prompt.txt','site/main.js','site/pages-prompt.js'].map(read));
  const first=readme.match(/```text\n([\s\S]*?)\n```/)[1];
  const code=js.slice(js.indexOf('function promptFor('),js.indexOf('function showText('));
  const sandbox={picked:['toybox'],song:{value:'starlight'},preferences:{read:()=>({})}};
  vm.runInNewContext(shared,sandbox);
  vm.runInNewContext(code+'\nresult=promptFor("all");',sandbox);
  assert.equal(sandbox.result,first);
  assert.equal(promptFile,first+'\n');
  for(const kind of ['images','copy','motion']) {
    vm.runInNewContext('result=promptFor('+JSON.stringify(kind)+',"paper");',sandbox);
    assert.ok(sandbox.result.includes('--theme paper --format '+kind));
    assert.ok(sandbox.result.includes('没有数据'));
  }
  for (const value of ['none','stroll','night','../outside']) {
    sandbox.song.value=value;
    vm.runInNewContext('result=promptFor("all");',sandbox);
    if (value==='../outside') assert.equal(sandbox.result,first);
    else assert.ok(sandbox.result.includes('--theme toybox --music '+value));
    if(value==='none')assert.ok(sandbox.result.includes('不加配乐'));
    vm.runInNewContext('result=promptFor("images");',sandbox);
    assert.ok(!sandbox.result.includes('--music'));
  }
});

test('preview and manual copy select every line from the top, even after scrolling',async()=>{
  const js=await fs.readFile(path.join(root,'site/main.js'),'utf8');
  const prompt=(await fs.readFile(path.join(root,'site/prompt.txt'),'utf8')).trim();
  const nodes={'#viewerTitle':{},'#original':{},'#download':{},'#copyText':{},'#help':{}};
  const viewer={open:false,showModal(){this.open=true;}};
  const textArea={
    focus(){assert.ok(viewer.open);},
    setSelectionRange(start,end,direction){
      this.selected=this.value.slice(start,end);
      this.direction=direction;
    },
  };
  const env={viewer,textArea,$:selector=>nodes[selector]};
  vm.runInNewContext(js.slice(js.indexOf('function showText('),js.indexOf('async function copy(')),env);
  for (const fallback of [false,true,false]) {
    textArea.scrollTop=229;
    textArea.selected='';
    env.showText(prompt,'生成提示词',fallback);
    assert.equal(textArea.scrollTop,0);
    assert.equal(textArea.selected,prompt);
    assert.equal(textArea.direction,'backward');
    assert.equal(Boolean(nodes['#help'].textContent),fallback);
    assert.equal(nodes['#copyText'].hidden,false);
  }
});

test('Mac quick start separates a one-time yearbook from persistent search',async()=>{
  const guide=await fs.readFile(path.join(root,'scripts/macos/guide.txt'),'utf8');
  const [steps,index]=guide.split('本次统计和长期搜索有什么区别？');
  assert.ok(steps.includes('扫描本机并生成年报') && steps.includes('无需开启长期原话索引'));
  assert.match(steps,/「加入编程语言榜」会默认勾选/);
  assert.ok(steps.includes('年度精选') && steps.includes('取消勾选'));
  assert.doesNotMatch(steps,/「数据源」|开启用户原话索引|重新扫描/);
  assert.ok(index.includes('持久搜索索引') && index.includes('允许本地索引用户原话'));
});

// A raw-block Zstandard frame avoids requiring a compressor on any platform.
function zstd(text) {
  const body=Buffer.from(text), header=Buffer.alloc(12);
  assert.ok(body.length<128*1024);
  header.writeUInt32LE(0xfd2fb528);
  header[4]=0xa0;
  header.writeUInt32LE(body.length,5);
  header.writeUIntLE((body.length<<3)|1,9,3);
  return Buffer.concat([header,body]);
}

test('compressed archive and plain twin count once, new-year inputs use local calendar',async t=>{
  const options=await home(t,false);
  const dir=path.join(options.homeDir,'.codex','archived_sessions');
  const rows=codexRows(path.join(options.homeDir,'projects','demo'),'compressed',[
    [at(2025,11,31),'跑一下 '+MARKER],[at(2026,0,1),prompt],
  ]);
  const text=rows.map(r=>JSON.stringify(r)).join('\n')+'\n';
  await fs.mkdir(dir,{recursive:true});
  await fs.writeFile(path.join(dir,'a.jsonl.zst'),zstd(text));
  const first=await collectLocalYears(options);
  assert.deepEqual(localReport(first,2025).sessions,{n:1,userInputs:1});
  assert.deepEqual(localReport(first,2026).sessions,{n:1,userInputs:1});
  assert.deepEqual(localReport(first,2025).commandRanking,[{name:'跑一下',count:1}]);
  assert.deepEqual(localReport(first,2024).sessions,{n:0,userInputs:0});
  await fs.writeFile(path.join(dir,'a.jsonl'),text);
  const twin=await collectLocalYears(options);
  assert.deepEqual([...twin.reports],[...first.reports]);
});

test('a damaged Codex archive must not discard valid siblings in the same archive directory',async t=>{
  const options=await home(t);
  await put(path.join(options.homeDir,'.codex','archived_sessions','broken.jsonl.zst'),'invalid zstd');
  const scan=await collectLocalYears(options);
  const codex=scan.coverage.find(c=>c.id==='codex');
  assert.ok(codex.warnings>0);
  assert.equal(localReport(scan,2026).sources.length,14);
  // Known implementation issue: fromKernel catches the entire root scan,
  // losing archive-only turns when one sibling cannot be decoded. Keep this
  // assertion: a warning should not erase the valid archive-only session.
  assert.equal(counts(localReport(scan,2026)).Codex,2,'valid archive-only session was discarded');
  assert.equal(localReport(scan,2026).sessions.userInputs,15);
});

test('Grok same-year undated fallback is estimated, cross-year undated input is excluded',async t=>{
  const options=await home(t,false);
  const dir=path.join(options.homeDir,'.grok','sessions');
  for(const [id,last] of [['same',at()],['cross',at(2027)]]) {
    await put(path.join(dir,id,'summary.json'),{info:{id},created_at:at(),last_active_at:last});
    await jsonl(path.join(dir,id,'chat_history.jsonl'),[{type:'user',id:'undated',content:prompt}]);
  }
  const scan=await collectLocalYears({...options,sources:'grok'});
  const r=localReport(scan,2026);
  assert.deepEqual(r.sessions,{n:1,userInputs:1});
  assert.equal(r.estimatedInputs,1);
  assert.equal(r.commandInputs,0);
  assert.equal(r.commandRanking,undefined);
  assert.equal(scan.coverage[0].undated,1);
  assert.equal(localReport(scan,2027).sessions.userInputs,0);
});

test('Antigravity prefers full transcript over index chunks and excludes nested or other-client summaries',async t=>{
  const options=await home(t);
  const dbPath=path.join(options.homeDir,'.gemini','antigravity','conversation_summaries.db');
  const db=new DatabaseSync(dbPath);
  try {
    db.exec(`ALTER TABLE conversation_summaries ADD COLUMN parent_conversation_id TEXT;
      ALTER TABLE conversation_summaries ADD COLUMN app_data_dir TEXT;
      ALTER TABLE conversation_summaries ADD COLUMN last_user_input_time TEXT;
      ALTER TABLE conversation_summaries ADD COLUMN last_user_input_step_index INTEGER;
      ALTER TABLE conversation_summaries ADD COLUMN preview TEXT;
      CREATE TABLE conversations_fts(conversation_id TEXT,user_body TEXT,chunk_index INTEGER,chunk_first_step INTEGER,last_step_created_at TEXT,user_step_byte_offsets BLOB);`);
    const insert=db.prepare('INSERT INTO conversation_summaries VALUES (?,?,?,?,?,?,?)');
    insert.run('fallback',null,null,null,at(),5,'不要解释');
    insert.run('nested',null,'parent',null,at(),1,'不要解释');
    insert.run('other-client',null,null,'antigravity-cli',at(),1,'不要解释');
    db.prepare('INSERT INTO conversations_fts VALUES (?,?,?,?,?,?)').run('shared-session','不要解释',0,1,at(),null);
    db.prepare('INSERT INTO conversations_fts VALUES (?,?,?,?,?,?)').run('fallback',prompt,0,5,at(),null);
  } finally {db.close();}
  const scan=await collectLocalYears({...options,sources:'agy-ide'});
  const r=localReport(scan,2026);
  assert.deepEqual(r.sessions,{n:2,userInputs:2});
  assert.equal(r.commandInputs,2);
  assert.deepEqual(r.commandRanking,[{name:'继续',count:2}]);
});

async function fingerprint(dir) {
  const rows=[];
  for(const entry of await fs.readdir(dir,{withFileTypes:true})) {
    const full=path.join(dir,entry.name);
    if(entry.isDirectory()) rows.push([entry.name,await fingerprint(full)]);
    else rows.push([entry.name,createHash('sha256').update(await fs.readFile(full)).digest('hex')]);
  }
  return rows.sort(([a],[b])=>a.localeCompare(b));
}

test('one-shot scan leaves all synthetic source bytes unchanged and writes no persistent home state',async t=>{
  const options=await home(t);
  const before=await fingerprint(options.homeDir);
  await collectLocalYears(options);
  assert.deepEqual(await fingerprint(options.homeDir),before);
});
