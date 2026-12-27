import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {serve} from '../packages/cli/lib/server.mjs';
import {Studio} from '../packages/cli/lib/studio.mjs';

async function setup(t) {
  const root=await mkdtemp(join(tmpdir(),'cs-one-shot-'));
  const home=join(root,'profile');
  const studio=new Studio({home:join(root,'workspace')});
  const {server,url}=await serve(studio,{annualHome:home,autoIcons:false});
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve));
    await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:250});
  });
  await mkdir(home);
  const {origin,hash}=new URL(url);
  const headers={authorization:'Bearer '+hash.slice(1),'content-type':'application/json'};
  const post=(route,data={},auth=true)=>fetch(origin+'/api/wrapped/'+route,{
    method:'POST',headers:auth?headers:{'content-type':'application/json'},body:JSON.stringify(data),
  });
  const success=async(route,data)=>{
    const result=await post(route,data);
    assert.equal(result.status,200,route);
    return result.json();
  };
  async function result(id) {
    for (let i=0;i<400;i++) {
      const data=await success('local-status',{localId:id});
      if (!data.pending) return data;
      assert.ok(data.agent===undefined || data.agent==='Pi');
      await delay(25);
    }
    assert.fail('annual worker did not finish');
  }
  return {home,studio,origin,headers,post,success,result};
}

test('workbench can scan, switch year, export, and forget without a search grant',async t=>{
  const {home,studio,origin,headers,post,success,result}=await setup(t);
  const folder=join(home,'.pi','agent','sessions');
  await mkdir(folder,{recursive:true});
  const old=new Date(2025,11,31,23,59,59).toISOString();
  const current=new Date(2026,0,1,0,0,0).toISOString();
  const rows=[
    {type:'session',id:'one-thread',timestamp:old,cwd:join(home,'projects','Mint')},
    ...[old,current,current].map((timestamp,i)=>({
      type:'message',timestamp,id:'input-'+i,parentId:i?'input-'+(i-1):null,
      message:{role:'user',content:i?'继续 MSG-KEEP-LOCAL':'LAST-YEAR-KEEP-LOCAL'},
    })),
  ];
  await writeFile(join(folder,'thread.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
  assert.equal((await post('local',{},false)).status,401);
  assert.equal((await fetch(origin+'/api/wrapped/local',{headers})).status,404);
  assert.equal((await post('local',{homeDir:home})).status,400);
  assert.equal((await post('local-status',{localId:'unknown'})).status,400);
  const {localId}=await success('local');
  const now=await result(localId);
  assert.equal(now.localId,localId);
  assert.deepEqual(now.availableYears,[2026,2025]);
  assert.deepEqual(now.sessions,{n:1,userInputs:2});
  assert.deepEqual(now.movieAgents,['Pi']);
  assert.equal(now.commandInputs,2);
  assert.ok(!('commandRanking' in now) && !('movieInsights' in now));
  const before=await success('local-status',{localId,year:2025});
  assert.deepEqual(before.sessions,{n:1,userInputs:1});
  const opts={year:2026,localId,theme:'paper',includeCommands:true};
  assert.equal((await post('movie',{...opts,wrapped:{}})).status,400);
  assert.equal((await post('export',{...opts,year:2024})).status,400);
  assert.equal((await post('export',{...opts,wrapped:{}})).status,400);
  const report=await success('export',opts);
  assert.equal(report.summary.total,2);
  assert.equal(report.summary.tools,1);
  assert.ok(report.html.includes('node scripts/recap.mjs --local --year 2026 --theme paper'));
  assert.ok(report.html.includes('支持 14 种智能体'));
  const movie=await success('movie',opts);
  const moviePreview=await fetch(origin+movie.previewUrl);
  assert.equal(moviePreview.status,200);
  const html=await moviePreview.text();
  assert.ok(html.includes('"Pi"'));
  const publicData=JSON.stringify([now,before,report.html,html]);
  for (const secret of [home,'one-thread','MSG-KEEP-LOCAL','LAST-YEAR-KEEP-LOCAL']) {
    assert.ok(!publicData.includes(secret));
  }
  assert.ok(!report.html.includes(localId) && !html.includes(localId));
  await assert.rejects(studio.report({year:2026}),/No index yet/i);
  await success('local-clear',{localId});
  assert.equal((await post('local-status',{localId})).status,400);
  for (const {previewUrl} of [report,movie]) {
    assert.equal((await fetch(origin+previewUrl)).status,404);
  }
});

test('empty scans can be cancelled and never substitute a demo',async t=>{
  const {post,success,result}=await setup(t);
  const first=await success('local');
  await success('local-clear',first);
  const second=await success('local');
  assert.notEqual(first.localId,second.localId);
  assert.equal((await post('local-status',first)).status,400);
  const empty=await result(second.localId);
  assert.deepEqual(empty.sessions,{n:0,userInputs:0});
  assert.deepEqual(empty.availableYears,[]);
  assert.deepEqual(empty.sources,[]);
  assert.equal((await post('export',{...second,year:2026})).status,400);
});
