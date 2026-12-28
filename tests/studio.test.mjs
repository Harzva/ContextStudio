import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Studio} from '../packages/cli/lib/studio.mjs';
import {serve} from '../packages/cli/lib/server.mjs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const kernel=require('contextstudio-kernel');
async function setup(){
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'contextstudio-test-'));
  const a=path.join(tmp,'codex'),b=path.join(tmp,'claude');await fs.mkdir(a);await fs.mkdir(b);
  await fs.copyFile(new URL('../fixtures/synthetic-codex.jsonl',import.meta.url),path.join(a,'sample.jsonl'));
  await fs.copyFile(new URL('../fixtures/synthetic-claude.jsonl',import.meta.url),path.join(b,'sample.jsonl'));
  return {tmp,a,b,studio:new Studio({home:path.join(tmp,'state'),kernel}),close:()=>fs.rm(tmp,{recursive:true,force:true})};
}
test('explicit grants, metadata isolation, FTS, CJK, scoped project, pack, memory and revoke',async()=>{
 const f=await setup(),s=f.studio;
 try{
  assert.deepEqual((await s.status()).sources,[]);
  await assert.rejects(s.scan(),/No authorized/);
  await assert.rejects(s.add(f.tmp),/specific log/);
  await s.add(f.a);await s.add(f.b,{content:true});
  let r=await s.scan();assert.equal(r.sessions,2);assert.equal(r.inputs,1);
  assert.equal((await s.query('authentication',{includeText:true})).inputs.length,1);
  assert.equal((await s.query('authentication')).inputs.length,0);
  assert.equal((await s.query('中文检索',{includeText:true})).inputs.length,0);
  await s.add(f.a,{content:true});r=await s.scan();assert.equal(r.inputs,2);
  const all=await s.query('authentication',{includeText:true});assert.equal(all.inputs.length,2);
  assert.equal((await s.query('中文检索',{includeText:true})).inputs.length,1);
  const rep=await s.report();assert.equal(rep.projects.length,2);assert.notEqual(rep.projects[0].project_id,rep.projects[1].project_id);
  const scoped=await s.query('authentication',{includeText:true,project:rep.projects[0].project_id});assert.equal(scoped.inputs.length,1);
  const p=await s.pack('authentication',{includeText:true,maxBytes:4000});
  assert.ok(Buffer.byteLength(JSON.stringify(p))<=4000);assert.ok(!JSON.stringify(p).includes('synthetic@example.invalid'));assert.ok(JSON.stringify(p).includes('[REDACTED EMAIL]'));
  const m=await s.memoryAdd({evidence:all.inputs[0].id,text:'Reviewed synthetic evidence'});assert.equal((await s.memories()).length,1);await s.memoryRemove(m.id);assert.equal((await s.memories()).length,0);
  assert.equal((await s.scan()).stats.reduce((n,x)=>n+x.bytesRead,0),0);
  await s.remove(f.b);await assert.rejects(s.query('authentication',{includeText:true}),/No index/);
  await s.scan();assert.equal((await s.report()).sessions.n,1);
  assert.ok((await fs.readFile(path.join(f.b,'sample.jsonl'),'utf8')).includes('synthetic@example.invalid'));
 }finally{await f.close();}
});
test('loopback UI authentication and cross-origin rejection',async()=>{
 const f=await setup();let server;
 try{
  const r=await serve(f.studio);server=r.server;const u=new URL(r.url),token=u.hash.slice(1),base=u.origin;
  const response=await fetch(base+'/');
  assert.equal(response.status,200);
  const {version}=JSON.parse(await fs.readFile(new URL('../packages/cli/package.json',import.meta.url),'utf8'));
  const html=await response.text();
  assert.ok(html.includes('本地工作区 · v'+version+'<'));
  assert.ok(!html.includes('<!--studio-version-->'));
  assert.equal((await fetch(base+'/api/status')).status,401);
  const auth={Authorization:'Bearer '+token};
  assert.equal((await fetch(base+'/api/status',{headers:{...auth,Origin:'https://evil.invalid'}})).status,403);
  assert.equal((await fetch(base+'/api/status',{headers:auth})).status,200);
  assert.equal((await fetch(base+'/api/source/add',{method:'POST',headers:auth,body:'{}'})).status,415);
  assert.equal((await fetch(base+'/api/source/add',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({root:f.a,content:true})})).status,200);
  assert.equal((await fetch(base+'/api/scan',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:'{}'})).status,200);
 }finally{if(server)await new Promise(r=>server.close(r));await f.close();}
});
test('MCP read-only and opt-in',async()=>{
 const f=await setup();
 try{
  await f.studio.add(f.a,{content:true});await f.studio.scan();
  const reqs=[{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18'}},{jsonrpc:'2.0',id:2,method:'tools/list'},{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'context_search',arguments:{q:'authentication',includeText:true}}}];
  const input=reqs.map(x=>JSON.stringify(x)).join('\n')+'\n';
  const bin=new URL('../packages/cli/bin/contextstudio.mjs',import.meta.url);
  const run=allow=>execFileSync(process.execPath,[fileURLToPath(bin),'--home',f.studio.home,'mcp',...(allow?['--allow-text']:[])],{input,encoding:'utf8'}).trim().split('\n').map(JSON.parse);
  assert.equal(run(false)[1].result.tools.length,9);assert.match(run(false)[2].error.message,/without --allow-text/);assert.match(run(true)[2].result.content[0].text,/authentication/);
 }finally{await f.close();}
});
