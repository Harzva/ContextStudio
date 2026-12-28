import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm, readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {
  entryName, entryText, parseSubmission, projectEntry, publicPage, publicReport,
  saveSubmission, fromReport, validAlias, validVideo, validateEntry,
} from '../scripts/recap/gallery.mjs';
const embedded=html=>JSON.parse(html.match(/globalThis\.WrappedExample = (.*?);<\/script>/)[1]);

const root=fileURLToPath(new URL('../',import.meta.url));
const read=path=>readFile(join(root,path),'utf8');
function source(){
  const daily=Array(366).fill(0), hours=Array(24).fill(0);
  daily[59]=4;
  daily[60]=2;
  hours[10]=6;
  return {
    year:2024, daily, hours, days:2, total:6, sessions:2, depth:[1,1,0,0], longest:5,
    months:[0,4,2,...Array(9).fill(0)],weekdays:[0,0,0,4,2,0,0],
    byline:'PRIVATE-SOURCE', tools:[{name:'Codex',count:6,secret:'PRIVATE-MARKER'}],
    archive:{note:'PRIVATE-NOTES'}, insights:{commandRanking:[{name:'继续',count:5}]},
    projects:[{name:'PRIVATE-FOLDER',inputs:6}], sharePrefs:{projects:true},
  };
}
const example=()=>projectEntry(source(),'Sample Guest','toybox');
const video='https://www.bilibili.com/video/BV0000000000';
const run=(...args)=>spawnSync(process.execPath,['scripts/gallery.mjs',...args],{cwd:root,encoding:'utf8',timeout:20000});
async function temp(t){
  const folder=await mkdtemp(join(tmpdir(),'contextstudio-submission-'));
  t.after(()=>rm(folder,{recursive:true,force:true,maxRetries:4}));
  return folder;
}

test('the public projection exports counts only, including leap day, and rebuilds from the trusted template',async t=>{
  const folder=await temp(t);
  const f=join(folder,'reading.html');
  await writeFile(f,'<script>throw Error("PRIVATE-CODE")</script><script>globalThis.WrappedExample = '+JSON.stringify(source())+';</script>');
  const entry=await fromReport(f,'Sample Guest');
  assert.deepEqual(entry,example());
  const json=entryText(entry);
  const report=publicReport(entry);
  assert.equal(entryName(entry),'sample-guest-2024');
  assert.deepEqual(report.months.slice(0,4),[0,4,2,0]);
  assert.deepEqual([report.days,report.streak,report.total,report.metadataOnly],[2,2,6,true]);
  assert.equal(report.sharePrefs.projects,false);
  assert.equal(report.portfolio,undefined);
  assert.equal(report.insights.commandRanking,undefined);
  assert.deepEqual(report.projects,[]);
  const page=publicPage(entry);
  assert.doesNotMatch(page+json,/PRIVATE-|<script[^>]+src=|id="portfolio-studio"|id="languages"/i);
  assert.match(page,/connect-src 'none'/);
  assert.match(page,/href="\.\.\/#gallery"/);
  assert.match(page,/<title>Sample Guest /);
  assert.deepEqual(embedded(page),report);
  const filename=await saveSubmission(folder,entry);
  assert.equal(filename,'sample-guest-2024.json');
  assert.equal(await readFile(join(folder,filename),'utf8'),json);
  await assert.rejects(saveSubmission(folder,entry),{code:'EEXIST'});
});

test('reject malformed years, hidden fields, totals, sparse or unknown metrics and file tricks',()=>{
  const entry=example(), raw=entryText(entry), file=entryName(entry)+'.json';
  assert.deepEqual(parseSubmission(raw.replace(/\n/g,'\r\n'),file),entry);
  for(const other of [raw.repeat(12),raw+raw,raw.replace('"year":','"year":2026,"year":'),
    raw.replace('2024','2024.00'),raw.replace('"daily":','"__proto__":{},"daily":'),
    raw.replace(/\[/,'[1,"<script>",'),raw+' PRIVATE-TRAILER'])
    assert.throws(()=>parseSubmission(other,file));
  for(const name of ['../'+file,'other.json','sample-guest-2026.json',file+'.html'])
    assert.throws(()=>parseSubmission(raw,name));
  for(const patch of [
    {version:2},{year:2025},{year:'2024'},{theme:'prototype'},{alias:'a@b.org'},
    {daily:[]},{depth:[1,0,0,1]},{depth:[0,0,0,0]},{longest:2},{longest:6},{estimatedInputs:7},
    {hours:Array(24).fill(1)},{hours:[6]},{tools:[]},{tools:[{name:'Codex',count:5}]},
    {tools:[{name:'Codex',count:6,raw:'PRIVATE'}]},{tools:[{name:'cmd',count:6}]},
    {tools:[{name:'Codex',count:3},{name:'Codex',count:3}]},
    {tools:[{name:'Codex',count:6.4}]},{estimatedInputs:-1},
    {byline:'also me'},{projects:[]},{quotes:'PRIVATE'},{path:'PRIVATE'},{video:'file:///movie'},
  ])assert.throws(()=>validateEntry({...entry,...patch}));
  for(const patch of [{total:10},{days:3},{sessions:1},{weekdays:[6,0,0,0,0,0,0]},{months:[6,...Array(11).fill(0)]}])
    assert.throws(()=>projectEntry({...source(),...patch},'alice'));
});

test('portable aliases preserve display names without allowing paths, contact addresses or markup',()=>{
  for(const alias of ['someone','friend-5','OTIS','Mr. Cool','Some Name'])
    assert.ok(validAlias(alias));
  for(const alias of ['a--b','a..','--a','a..b','a.','a/thing','x%2Fy','harzva','Admin','ContextStudio','a@b.org',
    'a\nb','A  B','</script>','1234567','b'.repeat(40),'sk-zzzzz','glpat-not-a-name','xoxb-not-a-name','abcdef'.repeat(5),null,{}])
    assert.ok(!validAlias(alias));
  assert.equal(entryName({...example(),alias:'Mr. Cool'}),'mr-cool-2024');
});

test('public video links are canonical, opt-in and never turned into embedded media', async t=>{
  for(const url of [video,video+'/','https://www.youtube.com/watch?v=00000000000',
    'https://www.youtube.com/shorts/00000000000','https://youtu.be/00000000000',
    'https://www.zhihu.com/zvideo/0000000000000000000','https://www.douyin.com/video/0000000000000000000',
    'https://www.xiaohongshu.com/explore/'+'0'.repeat(24)]) assert.ok(validVideo(url));
  for(const url of [video+'?key=secret',video+'#foo',video+'%00',video+'/x',video+'"><script>',
    video.replace('www.','person@'),video.replace('.com/','.com.invalid/'),video.replace('https:','http:'),
    'javascript:alert(1)','file:///movie.mp4','https://example.invalid/clip.mp4',
    'https://www.youtube.com/watch?v=00000000000&list=other',null,[]]) assert.ok(!validVideo(url));
  const entry={version:1,alias:'demo',year:2026,video};
  const alone=publicPage(entry);
  assert.match(alone,/demo 的 2026/);
  assert.doesNotMatch(alone,/script|iframe|<video|条输入|<img/i);
  assert.throws(()=>publicReport(entry));
  assert.throws(()=>validateEntry({...entry,tools:[]}));
  const both=publicPage({...example(),video});
  assert.equal(both.split(video).length,2);
  assert.ok(both.includes('href="'+video+'" target="_blank" rel="noopener noreferrer"'));
  const dir=await temp(t);
  const result=run('--alias','demo','--video',video,'--year','2026','--out',dir);
  assert.equal(result.status,0,result.stderr);
  const [folder]=await readdir(dir);
  const file='demo-2026.json';
  assert.deepEqual(parseSubmission(await readFile(join(dir,folder,file),'utf8'),file),entry);
  assert.equal(run('--alias','demo','--video',video+'?s=private','--year','2026','--out',dir).status,1);
  assert.deepEqual(await readdir(dir),[folder]);
});

test('the checked-in directory has usable static links, checked public summaries and no copied private report',async()=>{
  assert.equal(run('--validate').status,0);
  const html=await read('site/index.html');
  assert.ok(html.indexOf('id="gallery"')<html.indexOf('id="skins"'));
  assert.ok(html.indexOf('id="skins"')<html.indexOf('id="share"'));
  assert.ok(html.includes('data-prompt="gallery"')&&html.includes('data-view="gallery"'));
  assert.ok(html.includes('class="book-video" href="#video"'));
  // A JSON-only contribution must pass validation before a maintainer builds
  // its page. Validate each published page without requiring pending ones.
  for(const match of html.matchAll(/class="book-read" href="people\/([a-z0-9-]+)\.html\?theme=([a-z]+)"/g)){
    const [,id,theme]=match, name=id+'.json';
    const entry=parseSubmission(await read('gallery/entries/'+name),name);
    const file=await read('site/people/'+id+'.html');
    assert.equal(entry.theme,theme);
    const data=embedded(file);
    assert.deepEqual(data,publicReport(entry));
    assert.equal(data.byline,entry.alias);
    assert.deepEqual(data.projects,[]);
    assert.equal(data.metadataOnly,true);
    assert.equal(file,publicPage(entry,file.match(/<script nonce="([^"]+)"/)[1]));
  }
});
