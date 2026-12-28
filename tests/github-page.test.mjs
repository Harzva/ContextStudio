import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderGitHubPage, validateGitHubYear } from '../scripts/github-page.mjs';
import { project } from '../scripts/github-year.mjs';

const cli=fileURLToPath(new URL('../scripts/github-page.mjs',import.meta.url));
const from='2024-01-01T00:00:00Z',to='2024-02-29T12:00:00Z';
const repo=name=>({nameWithOwner:name,isPrivate:false,visibility:'PUBLIC'});
function fixture(login='My-Page') {
  return project({
    login,year:2024,from,to,generatedAt:'2024-03-01T00:00:00Z',
    owned:[{
      repo:{...repo(login+'/hello.world'),isFork:false,createdAt:from,stargazerCount:7,
        primaryLanguage:{name:'C++'},licenseInfo:{spdxId:'MIT'},defaultBranchRef:{target:{oid:'main'}}},
      items:[{oid:'0'.repeat(40),committedDate:to,parents:{totalCount:1}}],
    }],
    requests:[{id:'pr-id',repository:repo('other/cli'),createdAt:'2024-02-28T09:30:00Z',mergedAt:to}],
    issues:[{id:'issue-id',repository:repo('other/cli'),createdAt:to}],
  });
}
const embedded=html=>html.match(/<script id="year-data" type="application\/json">([^<]*)<\/script>/)[1];
const digest=text=>createHash('sha256').update(text).digest('base64');

test('standalone page embeds the verified public snapshot with exact CSP hashes',()=>{
  const data=fixture(),html=renderGitHubPage(data);
  assert.equal(html===renderGitHubPage(data),true);
  assert.deepEqual(JSON.parse(embedded(html)),data);
  const policy=html.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)[1];
  for(const tag of ['style','script']){
    const body=html.split('<'+tag+'>')[1].split('</'+tag+'>')[0];
    assert.ok(policy.includes(tag+"-src 'sha256-"+digest(body)+"'"));
  }
  assert.ok(policy.includes("default-src 'none'") && policy.includes("connect-src 'none'"));
  assert.ok(!/unsafe-inline|unsafe-eval|\.innerHTML|\bfetch\(|\bsrc=|pr-id|issue-id/.test(html));
  assert.ok(html.includes('href="https://harzva.github.io/ContextStudio/"'));
  assert.ok(html.includes('href="https://github.com/My-Page/hello.world"'));
  assert.ok(html.includes('href="https://github.com/other/cli"'));
  assert.ok(html.includes('连续 2 天有记录') && html.includes('2024-02-29 12:00:00 UTC'));
  assert.ok(html.includes('采集于 2024-03-01 00:00:00 UTC'));
  assert.equal([...html.matchAll(/<button [^>]*data-metric=/g)].length,5);
  assert.equal([...html.matchAll(/<button [^>]*data-month=/g)].length,2);
  const sample=renderGitHubPage(fixture('Harzva'));
  assert.ok(sample.includes('>@harzva ↗') && sample.includes('href="https://github.com/Harzva"'));
});

test('zero events still produce a calendar and no empty repository controls',()=>{
  const data=project({login:'W'.repeat(39),year:2024,from,to:from,generatedAt:from,owned:[],requests:[],issues:[]});
  const html=renderGitHubPage(data);
  assert.ok(html.includes('没有查到公开活动') && html.includes('没有找到符合范围的公开仓库'));
  assert.ok(html.includes('data-month="0"'));
  assert.ok(!html.includes('id="search"') && !html.includes('data-run="'));
});

test('rejects executable content, unexpected fields, non-GitHub URLs and unverified owners',()=>{
  const replace=(d,name)=>Object.assign(d.repositories[0],{name,url:'https://github.com/'+name});
  for(const mutate of [
    d=>{d.login='"></title><script>alert(1)</script>';},
    d=>{d.repositories[0].language='</script><script>alert(1)</script>';},
    d=>{d.repositories[0].license='MIT\u202e';},
    d=>{d.repositories[0].url='javascript:alert(1)';},
    d=>{d.contributions[0].url='https://github.com.invalid/other/cli';},
    d=>replace(d,'My-Page/..'),d=>replace(d,'My-Page/cli?x'),d=>replace(d,'Somebody/cli'),
    d=>{d.contributions[0].name='other/cli#x';},
    d=>{d.repositories[0].source='extra-field';},d=>{d.unknown=[];},
    d=>{d.daily[0].extra='unexpected';},
  ]){
    const data=fixture();mutate(data);
    assert.throws(()=>renderGitHubPage(data),/Invalid GitHub year summary/);
  }
  const data=fixture();
  data.repositories[0].language='X&Y\u2028"';
  const raw=embedded(renderGitHubPage(data));
  assert.ok(!/[<>&\u2028\u2029]/.test(raw));
  assert.deepEqual(JSON.parse(raw),data);
});

test('rejects impossible dates and mismatches between daily, monthly, project and coverage totals',()=>{
  for(const mutate of [
    d=>{d.version++;},d=>{d.timezone='UTC+2';},d=>{d.asOf='2024-02-30T10:00:00Z';},
    d=>{d.generatedAt=from;},d=>{d.through='2024-02-28';},d=>{d.daily.pop();},
    d=>{d.daily[1].date=d.daily[0].date;},d=>{d.daily[0].issues=-1;},
    d=>{d.daily[0].mergedPullRequests=1;},d=>{d.months[1].activeDays--;},
    d=>{d.repositories[0].createdAt='2023-12-31';},d=>{d.repositories[0].stars++;},
    d=>{d.contributions[0].issues=0;},d=>{d.totals.activeDays++;},d=>{d.totals.stars='7';},
    d=>{d.coverage.matchedCommits++;},d=>{d.coverage.defaultBranches=2;},
  ]){
    const data=fixture();mutate(data);
    assert.throws(()=>validateGitHubYear(data),/Invalid GitHub year summary/);
  }
});

test('CLI reads one named file, rejects malformed data silently and never overwrites',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'contextstudio-page-'));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const run=(out)=>spawnSync(process.execPath,[cli,'--input','input.json','--out',out],{cwd:dir,encoding:'utf8'});
  const input=join(dir,'input.json'),data=fixture();
  await writeFile(input,'\ufeff'+JSON.stringify(data));
  assert.equal(run('my year.html').status,0);
  const original=await readFile(join(dir,'my year.html'),'utf8');
  assert.ok(original===renderGitHubPage(data));
  await writeFile(input,JSON.stringify(fixture('Other-1')));
  assert.equal(run('my year.html').status,1);
  assert.ok(original===await readFile(join(dir,'my year.html'),'utf8'));
  assert.equal(run('bad.js').status,1);
  await writeFile(input,'not_a_value_to_echo');
  const result=run('invalid.html');
  assert.equal(result.status,1);
  assert.ok(!/not_a_value_to_echo/.test(result.stdout+result.stderr));
  assert.deepEqual((await readdir(dir)).sort(),['input.json','my year.html']);
});
