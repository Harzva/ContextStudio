import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALLOWED_THEME_IDS } from '../packages/cli/lib/wrapped-bridge.mjs';
import { publicReport, projectEntry } from '../scripts/recap/gallery.mjs';

const cli = fileURLToPath(new URL('../scripts/pages.mjs',import.meta.url));
const read = file => readFile(file,'utf8');
const usage = {
  tokens: 1001, tokenSessions: 1,
  tokenBreakdown: {input:500,output:400,cacheRead:100,cacheWrite:1,total:1001},
};
function sample() {
  const daily = Array(366).fill(0), hours = Array(24).fill(0);
  daily[59]=4; daily[60]=2; hours[10]=6;
  return {
    year:2024, daily, hours, days:2, total:6, sessions:2, depth:[1,1,0,0], longest:5,
    months:[0,4,2,...Array(9).fill(0)], weekdays:[0,0,0,4,2,0,0],
    byline:'PRIVATE-AUTHOR', tools:[{name:'Codex',count:6,path:'PRIVATE-PATH'}],
    projects:[{name:'PRIVATE-PROJECT',inputs:6}], sharePrefs:{projects:true},
    insights:{
      tokenUsage:{...usage, note:'PRIVATE-LOG', tokenBreakdown:{...usage.tokenBreakdown, id:'PRIVATE-ID'}},
      commandRanking:[{name:'PRIVATE-QUOTE',count:5}], promptTrend:{note:'PRIVATE-TREND'},
    },
  };
}
const html = data => '<script>throw Error("PRIVATE-CODE")</script><script nonce="PRIVATE-NONCE">' +
  'globalThis.WrappedExample = ' + JSON.stringify(data) + ';</script>';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(),'contextstudio-pages-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}));
  const file = join(dir,'PRIVATE-REPORT.html');
  const run = (...args)=>spawnSync(process.execPath,[cli,'--report',file,'--out',dir,...args],{
    cwd:dir, encoding:'utf8', timeout:20000,
    // A personal site must always be rendered by the bundled reader.
    env:{...process.env, CONTEXT_WRAPPED_DIR:join(dir,'PRIVATE-UNTRUSTED-TEMPLATE')},
  });
  async function site(...args) {
    const {status,stdout,stderr} = run(...args);
    assert.equal(status,0,stderr);
    const out = stdout.trim().match(/输出目录 (.+)$/m)[1];
    assert.deepEqual((await readdir(out)).sort(),['.nojekyll','index.html','report.html']);
    assert.equal(await read(join(out,'.nojekyll')),'');
    const index = await read(join(out,'index.html'));
    const page = await read(join(out,'report.html'));
    assert.doesNotMatch(index + page, /PRIVATE-|<script[^>]+src=|href="\.\/(?:#gallery)?"/i);
    const data = JSON.parse(page.match(/globalThis\.WrappedExample = (.*?);<\/script>/)[1]);
    return {out,index,page,data,stdout};
  }
  return {dir,file,run,site};
}

test('a Pages site is a fresh, project-relative static export of the same safe yearly counts', async t=>{
  const {site,file} = await fixture(t);
  await writeFile(file,html(sample()));
  const {index,page,data,out} = await site('--alias','River Song','--theme','celadon');
  assert.deepEqual(data,publicReport(projectEntry(sample(),'River Song','celadon')));
  assert.equal(data.insights.tokenUsage,undefined);
  assert.match(index, /content="0; url=\.\/report\.html\?theme=celadon"/);
  assert.match(index, /href="\.\/report\.html\?theme=celadon"/);
  assert.match(index, /River Song 和 AI 的 2024/);
  assert.match(page, /<title>River Song 和 AI 的 2024/);
  assert.match(page, /href="https:\/\/harzva\.github\.io\/ContextStudio\/#gallery"/);
  assert.match(page, /connect-src 'none'/);
  assert.match(page, /复制年报链接/);
  assert.match(page, /--theme celadon/);
  for (const id of ALLOWED_THEME_IDS) assert.ok(page.includes(id));
  const next = await site('--alias','dev-2026');
  assert.notEqual(next.out,out);
  assert.equal(next.data.byline,'dev-2026');
  assert.equal(next.data.theme,'toybox');
  assert.equal(await read(join(out,'report.html')),page);
  assert.equal(await read(file),html(sample()));
});

test('usage is opt-in, reconstructed from one validated summary and excluded if unverifiable', async t=>{
  const {site,file} = await fixture(t);
  const original = sample();
  await writeFile(file,html(original));
  const publish = ()=>site('--alias','harzva','--include-usage');
  const {data,stdout}=await publish();
  assert.equal(data.byline,'harzva');
  assert.deepEqual(data.insights.tokenUsage,usage);
  assert.match(stdout,/1 \/ 2 场对话/);

  original.insights.tokenUsage.tokenBreakdown.cacheRead++;
  await writeFile(file,html(original));
  assert.deepEqual((await publish()).data.insights.tokenUsage,{tokens:1001,tokenSessions:1});

  original.insights.tokenUsage.tokenSessions=3;
  await writeFile(file,html(original));
  const invalid=await publish();
  assert.equal(invalid.data.insights.tokenUsage,undefined);
  assert.match(invalid.stdout,/已略过用量/);

  delete original.insights.tokenUsage;
  original.insights.tokens=999;
  original.insights.tokenSessions=1;
  await writeFile(file,'<script>window.CW_REPORTS = '+JSON.stringify([original])+';</script>');
  assert.equal((await publish()).data.insights.tokenUsage,undefined);
});

test('bad options, incomplete, conflicting or ambiguous inputs never publish or echo source data', async t=>{
  const {dir,file,run} = await fixture(t);
  const fail = (...args)=>{
    const {status,stdout,stderr}=run(...args);
    assert.equal(status,1);
    assert.doesNotMatch(stdout+stderr,/PRIVATE-|WrappedExample/);
  };
  await writeFile(file,html(sample()));
  for (const alias of ['../PRIVATE-ALIAS','<script>','PRIVATE-MAIL@example.com','sk-PRIVATE-ALIAS'])
    fail('--alias',alias);
  fail('--alias','river','--theme','../PRIVATE-THEME');
  fail('--alias','river','--local');
  for (const text of [
    '<script>globalThis.WrappedExample = PRIVATE-BAD-JSON;</script>',
    html({...sample(),total:7}),html({...sample(),daily:[]}),
    html(sample())+html(sample()),html([sample(),sample()]),
  ]) {
    await writeFile(file,text);
    fail('--alias','river','--include-usage');
  }
  assert.deepEqual(await readdir(dir),['PRIVATE-REPORT.html']);
});

test('prompt lengths and words are a separate opt-in, projected with no free-form fields', async t=>{
  const {site,file,run}=await fixture(t);
  const source=sample();
  source.metadataOnly=false;
  source.insights.commandRanking.push({name:'继续',count:1,note:'PRIVATE-TEXT'});
  const stat={n:1,bins:[1,0,0,0,0],median:2,p25:2,p75:2,p90:2,chars:2,words:[{name:'继续',count:1,raw:'PRIVATE-TEXT'}]};
  const months=Array(12).fill(null);
  months[1]={all:stat,first:stat,follow:null,extra:'PRIVATE-MONTH'};
  source.insights.promptTrend={version:1,year:2024,series:[{name:'all',months},{name:'Codex',months}]};
  await writeFile(file,html(source));
  const publish=(...flags)=>site('--alias','River Song',...flags);
  for (const flags of [[],['--include-usage']]) {
    const {data}=await publish(...flags);
    assert.equal(data.insights.promptTrend,undefined);
    assert.deepEqual(data.insights.commandRanking??[],[]);
  }
  for (const flags of [[],['--include-usage']]) {
    const {data,stdout}=await publish('--include-trends',...flags);
    assert.equal(data.metadataOnly,false);
    assert.deepEqual(data.insights.tokenUsage,flags.length?usage:undefined);
    assert.deepEqual(data.insights.commandRanking,[{name:'继续',count:1}]);
    assert.equal(data.insights.promptTrend.series.length,2);
    assert.deepEqual(data.insights.promptTrend.series[1].months[1].first.words,[{name:'继续',count:1}]);
    assert.match(stdout,/月度字数已包含/);
  }
  stat.words[0].name='PRIVATE-TEXT';
  await writeFile(file,html(source));
  const bad=run('--alias','River Song','--include-trends');
  assert.equal(bad.status,1);
  assert.doesNotMatch(bad.stderr+bad.stdout,/PRIVATE-/);
  assert.equal((await publish()).data.insights.promptTrend,undefined);
  source.metadataOnly=true;
  await writeFile(file,html(source));
  const hidden=await publish('--include-trends');
  assert.equal(hidden.data.insights.promptTrend,undefined);
  assert.match(hidden.stdout,/月度字数已略过/);
});

function filmFixture(ext) {
  const bytes=Buffer.alloc(2048);
  if(ext==='mp4'){
    bytes.writeUInt32BE(24,0);
    bytes.write('ftypisom',4);
    bytes.writeUInt32BE(16,24);
    bytes.write('moov',28);
    bytes.writeUInt32BE(bytes.length-40,40);
    bytes.write('mdat',44);
  }else{
    bytes.writeUInt32BE(0x1a45dfa3,0);
    bytes.write('webm',10);
    bytes.writeUInt32BE(0x18538067,24);
    bytes.writeUInt32BE(0x1f43b675,40);
  }
  return bytes;
}

test('continue from an existing film alone or with a report using original bytes and relative links',async t=>{
  const {dir,file,run}=await fixture(t);
  const only=(...args)=>spawnSync(process.execPath,[cli,'--out',dir,'--alias','River',...args],
    {cwd:dir,encoding:'utf8',timeout:20000});
  await writeFile(file,html(sample()));
  for(const ext of ['mp4','webm']){
    const movie=join(dir,'PRIVATE-clip.'+ext.toUpperCase());
    const bytes=filmFixture(ext);
    await writeFile(movie,bytes);
    for(const single of [true,false]){
      const {status,stdout,stderr}=single?only('--video',movie,'--year','2024'):
        run('--alias','River','--theme','paper','--video',movie);
      assert.equal(status,0,stderr);
      assert.match(stdout,/元数据/);
      const out=stdout.trim().match(/输出目录 (.+)$/m)[1];
      const filename='year.'+ext;
      assert.deepEqual((await readdir(out)).sort(),['.nojekyll','index.html',...(single?[]:['report.html']),filename]);
      assert.deepEqual(await readFile(join(out,filename)),bytes);
      assert.deepEqual(await readFile(movie),bytes);
      const page=await read(join(out,'index.html'));
      assert.ok(page.includes('src="./'+filename+'"'));
      assert.ok(page.includes('href="./'+filename+'" download'));
      assert.match(page,/River 的 2024/);
      assert.ok(page.includes('video:focus-within{outline:'));
      assert.doesNotMatch(page,/PRIVATE-|<script|WrappedExample|autoplay|https?:/);
      if(single)assert.doesNotMatch(page,/report\.html/);
      else{
        assert.ok(page.includes('href="./report.html?theme=paper"'));
        const report=await read(join(out,'report.html'));
        assert.doesNotMatch(report,/PRIVATE-/);
        assert.ok(report.includes('href="./index.html#film"'));
        assert.deepEqual(JSON.parse(report.match(/globalThis\.WrappedExample = (.*?);<\/script>/)[1]),
          publicReport(projectEntry(sample(),'River','paper')));
      }
    }
  }
  assert.equal(await read(file),html(sample()));
});

test('reject malformed media, conflicting years, invalid flags and unsafe input without creating an output',async t=>{
  const {dir,file,run}=await fixture(t);
  await writeFile(file,html(sample()));
  const movie=join(dir,'PRIVATE-movie.mp4');
  const bad=(...args)=>{
    const {status,stdout,stderr}=spawnSync(process.execPath,[cli,'--video',movie,'--out',dir,'--alias','River',...args],
      {cwd:dir,encoding:'utf8',timeout:20000});
    assert.equal(status,1);
    assert.doesNotMatch(stdout+stderr,/PRIVATE-|WrappedExample|输出目录/);
  };
  for(const fake of [Buffer.alloc(0),Buffer.alloc(2048),filmFixture('webm'),filmFixture('mp4').subarray(0,1800)]){
    await writeFile(movie,fake);
    bad('--year','2026');
  }
  await writeFile(movie,filmFixture('mp4'));
  bad();bad('--year','2026','--include-usage');bad('--year','2026','--include-trends');
  bad('--year','2026','--report',file);
  assert.equal(run('--alias','River','--video',file).status,1);
  assert.deepEqual((await readdir(dir)).sort(),['PRIVATE-REPORT.html','PRIVATE-movie.mp4']);
});
