import test from 'node:test';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, readdir, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {summarizeActivity} from '../packages/cli/lib/annual-report.mjs';
import {renderDeviceBook} from '../packages/cli/lib/device-book.mjs';
import {prepare,listReports} from '../scripts/xiaomoshu.mjs';

const site=fileURLToPath(new URL('../site/harzva/2026/',import.meta.url));
const report=fileURLToPath(new URL('../site/report.html',import.meta.url));
const read=f=>readFile(f,'utf8');
const options={repo:'River/AI-2026',listed:true,revision:17};
async function setup(t){
  const out=await mkdtemp(join(tmpdir(),'cs-xm-test-'));
  t.after(()=>rm(out,{recursive:true,force:true,maxRetries:4}));
  return async v=>{
    const {dir}=await prepare({...options,out,...v});
    const files=await readdir(dir);
    const text=files.includes('xiaomoshu.json')?await read(join(dir,'xiaomoshu.json')):'';
    assert.ok(Buffer.byteLength(text)<48*1024);
    const doc=text?JSON.parse(text):null;
    const pages=await Promise.all(files.filter(n=>n.endsWith('.html')).map(n=>read(join(dir,n))));
    return {dir,doc,files,text,pages};
  };
}
test('one opted-in repository, one aggregate, five named devices, original statistics',async t=>{
  const run=await setup(t);
  const {files,doc,text,dir}=await run({site,all:true});
  assert.equal(doc.schema,'xiaomoshu-yearbook/v2');
  assert.equal(doc.repository,'river/ai-2026');
  assert.equal(doc.shareTokens,false);
  assert.deepEqual(doc.editions.map(({label,summary:s})=>[label,s.total,s.sessions,s.days]),[
    ['多机汇总',36483,7119,298],['Mac mini',8050,1380,137],['win-联想',514,427,29],
    ['linux-4090',9914,655,142],['Mac Studio',17383,4572,113],['harzva',622,85,48]
  ]);
  assert(!/device-[a-f0-9]{16}|totalTokens|projects|signature|insights|estimatedInputs|private|webUrl/i.test(text));
  assert.equal(files.length,9);
  for(const e of doc.editions){
    assert.equal(e.summary.ownerLabel,'river');
    assert.equal(e.summary.daily.length,365);
    const file=e.key==='all'?'report.html':e.key+'.html';
    const html=await read(join(dir,file));
    const nav=html.match(/<nav aria-label="选择年报"[\s\S]*?<\/nav>/)[0];
    assert.equal([...nav.matchAll(/<a href=/g)].length,6);
    assert(nav.includes('href="'+file+'" aria-current="page"'));
    for(const a of nav.matchAll(/href="([^"]*)"/g))assert(files.includes(a[1]));
    const stats=JSON.parse(html.match(/globalThis\.WrappedExample\s*=\s*(\{[\s\S]*?\})\s*;?\s*<\/script>/)[1]);
    for(const key of ['total','days','sessions','daily','tools','months','hours','weekdays','depth'])
      assert.deepEqual(stats[key],e.summary[key]);
  }
});
test('deselection removes other machines from data, output files and navigation',async t=>{
  const run=await setup(t);
  const {doc,pages,files,text}=await run({site,show:['linux-4090','多机汇总','Mac mini']});
  assert.deepEqual(doc.editions.map(e=>e.label),['多机汇总','Mac mini','linux-4090']);
  assert.equal(doc.editions[0].summary.total,36483);
  assert(!/win-联想|Mac Studio|GTX 1650|NVIDIA|win-lenovo\.html|harzva\.html|mac-studio\.html/.test(pages.join('')+text));
  assert.equal(files.length,6);
  const sub=await run({site,show:['linux-4090']});
  assert.equal(sub.doc.editions.length,1);
  assert.equal(sub.doc.editions[0].key,doc.editions[2].key);
  assert.equal(sub.doc.editions[0].summary.total,9914);
  assert(!sub.files.includes('report.html'));
  assert(!sub.pages.join('').includes('多机汇总'));
});
test('a fresh device book accepts a safe nickname and does not publish the original identifiers',async t=>{
  const run=await setup(t);
  const root=await mkdtemp(join(tmpdir(),'cs-personal-xm-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:4}));
  const year=2026;
  const event=(n,id)=>({at:new Date(year,3,1,12).getTime(),source:'Codex',session_id:id,n});
  const one=event(2,'alpha'),two=event(3,'beta');
  const stats=rows=>summarizeActivity(year,[year],rows);
  const pages=renderDeviceBook({year,combined:stats([one,two]),timeZone:'Asia/Shanghai',devices:[
    {id:'device-fedcba9876543210',platform:'Windows',label:'Work PC',source:stats([one])},
    {id:'device-0123456789abcdef',platform:'macOS',label:'书桌 & 客厅',source:stats([two])},
  ],compare:{removedInputs:0,removedDays:1,removedSessions:0,overlapDays:1}});
  for(const [file,html] of pages)await writeFile(join(root,file),html);
  const [{id:all},{id:win},{id:mac}]=await listReports(root);
  assert.equal(all,'all');
  assert.match(mac,/^r-[a-f0-9]{24}$/);
  assert.notEqual(win,mac);
  const pack=await run({site:root,id:['all',win,mac+'=工作电脑']});
  assert.deepEqual(pack.doc.editions.map(e=>[e.label,e.summary.total]),
    [['多机汇总',5],['Work PC',2],['工作电脑',3]]);
  assert(!/书桌|客厅|device-0123456789abcdef|device-fedcba9876543210/.test(pack.text+pack.pages.join('')));
  const again=await run({site:pack.dir,id:[mac+'=客厅电脑']});
  assert.equal(again.doc.editions[0].key,mac);
  assert.equal(again.doc.editions[0].label,'客厅电脑');
  assert.equal(again.doc.editions[0].summary.total,3);
  assert(again.files.includes(mac+'.html'));
  const only=await run({site:again.dir,id:[mac]});
  assert.equal(only.doc.editions[0].key,mac);
  assert(!only.pages.join('').includes('工作电脑'));
  const stale='r-000000000000000000000000';
  for(const v of [{id:[stale+'=Work PC']},{id:[win,win+'=电脑B']},{id:[mac],all:true},
    {id:[mac+'=work pc'],show:['Work PC']},{id:[win],show:['Work PC']},
    {id:[mac+'=多机汇总']},{id:[mac+'=公司机 13800000000']},{id:[win+'=../bad']},
    {id:[mac+'=AKIA0000000000000000']},{id:[mac+'=公司-ghp_example']},{id:['all=工作电脑']}])
    await assert.rejects(run({site:root,...v}));
  for(const [file,html] of pages)await writeFile(join(root,file),
    html.replaceAll('书桌 &amp; 客厅','Work PC'));
  await assert.rejects(run({site:root,show:['Work PC']}));
  const renamed=await run({site:root,id:[mac+'=工作电脑']});
  assert.deepEqual(renamed.doc.editions,[pack.doc.editions[2]]);
  const old=pages.get('index.html');
  await writeFile(join(root,'index.html'),old.replace(mac,win));
  await assert.rejects(listReports(root));
});

test('renaming, reordering and hiding siblings never changes published file URLs',async t=>{
  const run=await setup(t);
  const list=await listReports(site);
  const mini=list.find(r=>r.label==='Mac mini');
  const win=list.find(r=>r.label==='win-联想');
  assert.equal(mini.id,'r-f9d1284891db38a64a74a32c');
  const a=await run({site,id:['all',win.id,mini.id]});
  const b=await run({site,id:[mini.id+'=客厅电脑'],alias:'小河'});
  assert.equal(b.doc.displayName,'小河');
  assert.equal(b.doc.repository,a.doc.repository);
  assert.equal(b.doc.editions[0].summary.ownerLabel,'river');
  assert(b.pages.some(s=>s.includes('<title>小河 · 客厅电脑')));
  const c=await run({site:b.dir,show:['客厅电脑']});
  for(const x of [a,b,c]){
    assert(x.files.includes(mini.id+'.html'));
    assert.equal(x.doc.editions.find(e=>e.key===mini.id).summary.total,8050);
  }
  assert(!/Mac mini|win-联想|mac-mini\.html/i.test(b.text+b.pages.join('')));
  await assert.rejects(run({site:b.dir,id:[win.id+'=客厅电脑']}));
});

test('original single-report schema stays compatible and an offline preview never opts in',async t=>{
  const run=await setup(t);
  const single=await run({report});
  assert.equal(single.doc.schema,'xiaomoshu-yearbook/v1');
  assert.equal(single.doc.summary.total,11350);
  assert.equal(single.doc.shareTokens,false);
  assert(!single.doc.editions);
  const local=await run({site,show:['多机汇总'],listed:false});
  assert(!local.doc);
  assert.deepEqual(local.files.sort(),['.nojekyll','index.html','report.html']);
  const off=await run({withdraw:true,listed:false,revision:20});
  assert.deepEqual(off.files,['xiaomoshu.json']);
  assert.deepEqual(off.doc,{schema:'xiaomoshu-yearbook/v1',repository:'river/ai-2026',year:2026,listed:false,revision:20});
});
test('invalid selection, inconsistent totals, duplicate markers and mismatched books fail closed',async t=>{
  const run=await setup(t);
  for(const v of [{site},{site,all:true,show:['Mac mini']},{site,show:['Unknown']},{site,show:['Mac mini','Mac mini']},
    {site,report,all:true},{report,all:true},{withdraw:true},{report:join(site,'index.html')},{report,repo:'river/../name'},
    {report,alias:'../../hidden'},{report,revision:0}])await assert.rejects(run(v));
  const dir=await mkdtemp(join(tmpdir(),'cs-bad-xm-'));
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}));
  const raw=await read(join(site,'index.html'));
  const file=join(dir,'index.html'),device=join(dir,'mac-mini.html');
  await writeFile(file,raw);
  await writeFile(device,await read(join(site,'linux-4090.html')));
  await assert.rejects(run({site:dir,show:['Mac mini']}));
  await writeFile(file,raw.replace('"total":36483','"total":36482'));
  await assert.rejects(run({site:dir,show:['多机汇总']}));
  await writeFile(file,raw+'<script>globalThis.WrappedExample={};</script>');
  await assert.rejects(run({site:dir,show:['多机汇总']}));
  await writeFile(file,raw.replace('href="mac-mini.html"','href="../mac-mini.html"'));
  await assert.rejects(run({site:dir,show:['Mac mini']}));
  await writeFile(file,raw+'<script>throw Error("PRIVATE-CONTENT")</script>');
  const cleaned=await run({site:dir,show:['多机汇总']});
  assert(!cleaned.pages.join('').includes('PRIVATE-CONTENT'));
});
test('an explicitly selected MP4 is reused without publishing the source name or path',async t=>{
  const run=await setup(t);
  const video=fileURLToPath(new URL('../site/media/harzva-2026.mp4',import.meta.url));
  const before=await readFile(video);
  const pack=await run({site,show:['多机汇总','Mac mini'],video});
  assert.equal(pack.doc.video,'year.mp4');
  assert.deepEqual(await readFile(join(pack.dir,'year.mp4')),before);
  assert(!/harzva-2026\.mp4|linux-4090|file:\/\/|videoUrl/.test(pack.text+pack.pages.join('')));
  assert.equal(pack.pages.filter(s=>s.includes('href="./film.html"')).length,2);
  const film=await read(join(pack.dir,'film.html'));
  assert(film.includes('src="./year.mp4"')&&film.includes('href="./report.html"'));
  const single=await run({report,video,listed:false});
  assert(!single.doc);
  assert((await read(join(single.dir,'report.html'))).includes('href="./film.html"'));
  const again=await run({site:pack.dir,all:true});
  assert(!Object.hasOwn(again.doc,'video'));
  assert(!again.files.includes('year.mp4')&&!again.files.includes('film.html'));
  assert(!again.pages.join('').includes('./film.html'));
  assert.deepEqual(await readFile(video),before);
});
test('listing or withdrawing never infers permission for movies or external links',async t=>{
  const run=await setup(t);
  const basic=await run({report});
  assert(!Object.hasOwn(basic.doc,'video'));
  const invalid=join(basic.dir,'private.mp4');
  await writeFile(invalid,Buffer.alloc(2048));
  for(const options of [{report,video:invalid},{report,video:''},{report,video:'https://example.invalid/a.mp4'},
    {report,video:report},{withdraw:true,listed:false,video:invalid}])
    await assert.rejects(run(options));
});

test('README and guide link to actual PNGs and label the WeChat build as a preview',async()=>{
  const root=new URL('../',import.meta.url);
  for(const rel of ['README.md','docs/XIAOMOSHU.md']){
    const doc=new URL(rel,root),body=await read(doc);
    assert.match(body,/微信开发者工具/);
    assert.match(body,/微信正式版/);
    assert.match(body,/看视频/);
    const paths=[...body.matchAll(/src="((?:docs\/)?xiaomoshu\/[a-z]+\.png)"/g)];
    assert.equal(paths.length,rel==='README.md'?3:4);
    for(const [,src] of paths){
      const image=await readFile(new URL(src,doc));
      assert.equal(image.subarray(1,4).toString(),'PNG');
      assert(image.readUInt32BE(16)>300 && image.readUInt32BE(20)>600);
    }
  }
});

test('the installed command and source entry point offer the same report choices',async t=>{
  const cwd=await mkdtemp(join(tmpdir(),'cs command '));
  t.after(()=>rm(cwd,{recursive:true,force:true,maxRetries:4}));
  for(const [entry,args] of [['scripts/xiaomoshu.mjs',[]],['packages/cli/bin/contextstudio.mjs',['xiaomoshu']]]){
    const bin=fileURLToPath(new URL('../'+entry,import.meta.url));
    const run=(...flags)=>execFileSync(process.execPath,[bin,...args,...flags],{cwd,encoding:'utf8'});
    const help=run('--help');
    assert.ok(help.includes(args.length?'contextstudio xiaomoshu':'node scripts/xiaomoshu.mjs'));
    assert.match(help,/--listed/);
    assert.match(help,/--video/);
    assert.deepEqual(JSON.parse(run('--site',site,'--list')),await listReports(site));
  }
  assert.deepEqual(await readdir(cwd),[]);
});

test('the website pairs one public WeChat code with six real reports and two trial screens',async()=>{
  const root=new URL('../site/',import.meta.url);
  const page=await read(new URL('index.html',root));
  const section=page.match(/<section [^>]*id="xiaomoshu"[\s\S]*?<\/section>/)[0];
  const asset='art/xiaomoshu/discover.jpg';
  assert.ok(section.includes('src="'+asset+'"')&&section.includes('href="'+asset+'"'));
  assert.ok((await read(new URL('../README.md',root))).includes('src="site/'+asset+'"'));
  assert.equal((await readFile(new URL(asset,root))).readUInt16BE(0),0xffd8);
  assert.match(section,/正式版[\s\S]*体验版/);
  const devices=[...section.matchAll(/data-shot="([^"]+)"[^>]*><span>([^<]+)<\/span><b>([\d,]+)<\/b>/g)];
  assert.deepEqual(devices.map(m=>m[2]),(await listReports(site)).map(m=>m.label));
  assert.deepEqual(devices.map(m=>Number(m[3].replaceAll(',',''))),[36483,8050,514,9914,17383,622]);
  const shots=devices.map(m=>m[1]);
  for(const name of shots)await readFile(join(site,(name==='all'?'index':name)+'.html'));
  const assets=await readdir(new URL('art/xiaomoshu/',root));
  assert.deepEqual(assets.sort(),['discover.jpg',...[...shots,'subset','video'].map(name=>name+'.png')].sort());
});
