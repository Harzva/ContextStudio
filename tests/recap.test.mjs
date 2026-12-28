import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {shareCards,shareCardSvg} from '../scripts/recap/cards.mjs';
import {socialCopy} from '../scripts/recap/story.mjs';
import {kernelFor} from '../scripts/recap/kernel.mjs';
import {WRAPPED_THEMES} from '../packages/cli/lib/wrapped-bridge.mjs';

const cwd=fileURLToPath(new URL('..',import.meta.url));
const text=file=>readFile(join(cwd,file),'utf8');
const run=(...args)=>spawnSync(process.execPath,['--no-warnings','scripts/recap.mjs',...args],
  {cwd,encoding:'utf8',timeout:60000,windowsHide:true});
async function scratch(t){
  const folder=await mkdtemp(join(tmpdir(),'cs-recap-'));
  t.after(()=>rm(folder,{recursive:true,force:true,maxRetries:5}));
  return folder;
}

test('GitHub prompt, theme choices and local command remain in sync',async()=>{
  const readme=await text('README.md');
  const prompt=(await text('site/prompt.txt')).trim();
  assert.equal(readme.split('```text\n')[1].split('\n```')[0],prompt);
  // A line break before <source> closes the link in GitHub's README renderer.
  assert.match(readme,/<a href="https:\/\/harzva\.github\.io\/ContextStudio\/#video"><picture><source [^\n]*<img [^\n]*tour\.webp[^\n]*<\/picture><\/a>/);
  const gallery=await text('site/main.js');
  const home=await text('site/index.html');
  assert.ok(readme.includes('https://harzva.github.io/ContextStudio/#agents'));
  assert.ok(gallery.includes("target==='agents'"));
  assert.match(home,/<video id="agentClip"[^>]+preload="none"[^>]+poster="media\/agents\.jpg"[^>]+src="media\/agents\.mp4"/);
  const preview=await readFile(join(cwd,'site/media/agents.mp4'));
  assert.equal(preview.toString('ascii',4,8),'ftyp');
  assert.ok(preview.includes('avc1') && preview.includes('mp4a'));
  assert.ok((await readFile(join(cwd,'site/media/agents.jpg'))).length>5000);
  for(const {id,name} of WRAPPED_THEMES){
    assert.ok(gallery.includes("['"+id+"','"+name+"'"));
    assert.ok((await readFile(join(cwd,'site/skins',id+'.webp'))).length>5000);
  }
  const result=run();
  assert.equal(result.status,0);
  const commands=prompt.split('\n').filter(s=>s.startsWith('node '));
  assert.equal(commands.length,2);
  assert.ok(commands[0].startsWith('node scripts/resume.mjs'));
  assert.ok(commands[1].startsWith('node scripts/recap.mjs --local'));
  for(const command of commands)assert.ok(result.stdout.includes(command));
  assert.equal(run('--local','--theme','unknown').status,1);
  assert.equal(run('--local','--music','../other').status,1);
  assert.equal(run('--local','--gallery','private/name').status,1);
  assert.equal(run('--local','--gallery','someone','--format','copy').status,1);
});

test('GitHub previews the video, linked artwork, copyable captions and each themed report',async()=>{
  const readme=(await text('README.md')).replaceAll('\r\n','\n');
  // GitHub expands a standalone attachment URL into its own native player.
  const intro=readme.split('\n## ')[0];
  assert.match(intro,/\n\nhttps:\/\/github\.com\/user-attachments\/assets\/[a-f0-9-]{36}\n\n/);
  assert.doesNotMatch(readme,/private-user-images\.githubusercontent\.com|[?&](?:jwt|x-amz-signature)=/i);
  const site='https://harzva.github.io/ContextStudio/';
  const raw='https://raw.githubusercontent.com/Harzva/ContextStudio/main/site/';
  function preview(href,file){
    assert.ok(readme.includes('<a href="'+site+href+'"><img src="'+raw+file+'"'),file);
  }
  for(const {slug} of Object.values(shareCards)){
    const file='art/'+slug+'.png';
    preview(file,file);
    assert.ok((await readFile(join(cwd,'site',file))).length>0);
  }
  for(const {id} of WRAPPED_THEMES) preview('report.html?theme='+id,'skins/'+id+'.webp');
  const captions=readme.split('## 三段分享文案\n')[1].split('\n## ')[0];
  const blocks=[...captions.matchAll(/^\*\*([^*]+)\*\*\n\n```text\n([\s\S]+?)\n```$/gm)];
  assert.deepEqual(blocks.map(b=>b[1]),['发朋友圈','配短视频','发给朋友']);
  assert.ok(blocks.every(b=>b[2].trim().length>0));
});

test('check release integrity before unpacking anything',async t=>{
  const dir=await scratch(t);
  const bogus=join(dir,'wrong.zip');
  await writeFile(bogus,'invalid');
  await assert.rejects(kernelFor(dir,bogus),/checksum/);
  assert.deepEqual(await readdir(dir),['wrong.zip']);
});

test('cards escape bylines and include aggregates only, captions have a metadata fallback',()=>{
  const data={year:2026,sessions:2,days:1,total:4,streak:1,longest:3,
    byline:'<script> & "x"',active:[{day:0,date:'2026-01-01',n:4}],
    months:[4,...Array(11).fill(0)],ranking:[{name:'继续',count:3}],
    projects:[{name:'PRIVATE-FIXTURE'}]};
  assert.equal(Object.keys(shareCards).length,4);
  for(const [id,size] of Object.entries(shareCards)){
    const svg=shareCardSvg(data,id);
    assert.ok(svg.includes('width="'+size.width+'" height="'+size.height+'"'));
    assert.doesNotMatch(svg,/<script>|PRIVATE-FIXTURE|继续|NaN|undefined|Infinity/);
    assert.match(svg,/&lt;script&gt;/);
  }
  assert.match(socialCopy(data),/3 条输入命中/);
  assert.match(socialCopy({...data,ranking:[]}),/最长的一场对话/);
  assert.throws(()=>shareCardSvg(data,'constructor'));
});

test('standalone command uses the pinned local kernel, respects year and hidden projects',async t=>{
  // Surface the unpacking step in CI without changing privacy-safe CLI errors.
  const dir=await scratch(t),input=join(dir,'in'),out=join(dir,'out');
  await kernelFor(dir);
  await mkdir(input);
  const events=[{type:'session_meta',timestamp:'2025-07-01T08:00:00Z',payload:{
    id:'test-recap',cwd:join(dir,'PRIVATE-FIXTURE')}}];
  for(const date of ['2025-07-01','2026-04-03','2026-07-03']){
    events.push({type:'event_msg',timestamp:date+'T08:30:00Z',payload:{
      type:'user_message',message:'继续 继续 XQ-NEVER-TO-REPORT'}});
  }
  await writeFile(join(input,'annual.jsonl'),events.map(e=>JSON.stringify(e)).join('\n')+'\n');
  const cmd=['--source',input,'--out',out,'--name','tester','--theme','paper','--hide-projects'];
  const copy=run(...cmd,'--year','2026','--format','copy');
  assert.equal(copy.status,0,copy.stderr);
  const [first]=await readdir(out);
  const captions=await readFile(join(out,first,'captions.txt'),'utf8');
  assert.match(captions,/2 条输入命中/);
  assert.doesNotMatch(captions,/XQ-NEVER-TO-REPORT|PRIVATE-FIXTURE/);
  const report=run(...cmd,'--year','2026','--format','report');
  assert.equal(report.status,0,report.stderr);
  const second=(await readdir(out)).find(f=>f!==first);
  const html=await readFile(join(out,second,'report.html'),'utf8');
  assert.ok(html.includes('tester')&&html.includes('--year 2026 --theme paper'));
  assert.ok(!/XQ-NEVER-TO-REPORT|PRIVATE-FIXTURE/.test(html));
  assert.equal(run(...cmd,'--year','2024','--format','copy').status,2);
  assert.equal((await readdir(out)).length,2);
  assert.deepEqual(await readdir(join(out,second)),['report.html']);
  const publicRun=run(...cmd,'--year','2026','--format','report','--gallery','my-name');
  assert.equal(publicRun.status,0,publicRun.stderr);
  const third=(await readdir(out)).find(f=>f!==first&&f!==second);
  const folder=join(out,third);
  assert.deepEqual((await readdir(folder)).sort(),['my-name-2026.json','preview.html','report.html']);
  const raw=await readFile(join(folder,'my-name-2026.json'),'utf8');
  const entry=JSON.parse(raw);
  assert.equal(entry.theme,'paper');
  assert.equal(entry.alias,'my-name');
  assert.equal(entry.daily.reduce((a,b)=>a+b),2);
  const preview=await readFile(join(folder,'preview.html'),'utf8');
  assert.doesNotMatch(raw+preview,/XQ-NEVER-TO-REPORT|PRIVATE-FIXTURE|"byline":"tester"|class="yr-link"/);
  assert.match(preview,/my-name/);
  assert.match(preview,/https:\/\/harzva\.github\.io\/ContextStudio\/#gallery/);
});
test('MP4 fallback leaves browser output intact when no encoder is installed', async t=>{
  const root=await scratch(t);
  const output=join(root,'output');
  await mkdir(output);
  const {addMp4}=await import('../scripts/recap/mp4.mjs');
  await writeFile(join(output,'annual.mp4'),'existing');
  assert.equal(await addMp4(output,root),'native');
  await writeFile(join(output,'annual.webm'),'browser original');
  const script=[
    "import {addMp4} from './scripts/recap/mp4.mjs';",
    "console.log(await addMp4(process.argv[1],process.argv[2]));",
  ].join('\n');
  const proc=spawnSync(process.execPath,['--input-type=module','-e',script,output,root],
    {cwd,encoding:'utf8',env:{...process.env,PATH:root},timeout:15000,windowsHide:true});
  assert.equal(proc.status,0,proc.stderr);
  assert.equal(proc.stdout.trim(),'webm');
  assert.equal(await readFile(join(output,'annual.webm'),'utf8'),'browser original');
  assert.equal(await readFile(join(output,'annual.mp4'),'utf8'),'existing');
});
