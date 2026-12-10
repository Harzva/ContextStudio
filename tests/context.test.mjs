import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {Studio} from '../packages/cli/lib/studio.mjs';
import {botStudioBatch,createBotStudioProvider,settledTaskCandidate} from '../packages/cli/lib/botstudio.mjs';
import {createLocalEmbedder} from '../packages/cli/lib/embeddings.mjs';
import {identity} from '../packages/cli/lib/context-protocol.mjs';
import {createPlugin} from '../extensions/botstudio/index.js';
import {serve} from '../packages/cli/lib/server.mjs';
const tmp=async()=>{const dir=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'contextstudio-graph-'));return {dir,studio:new Studio({home:path.join(dir,'state')}),close:()=>fs.rm(dir,{recursive:true,force:true})};};
const id=(scope,kind,native)=>identity('botstudio',scope,{kind,id:native});
const r=(type,id,spaceId='space-a')=>({type,id,spaceId});
function batch(scope='space-a',revision=7,sequence=1,content=true){
 return botStudioBatch({scope,scopeRevision:revision,sequence,entities:[
  {type:'Project',id:'p',title:'Atlas migration'},
  {type:'Thread',id:'s',title:'Search architecture',projectId:'p'},
  {type:'BotInstanceRef',id:'a',title:'Reviewer'},
  {type:'WorkTask',id:'t',title:'Authentication repair',projectId:'p',status:'completed',...(content?{body:'Repaired request authentication. Synthetic secret marker: QUARTZ_PRIVATE.'}:{})},
  ...(content?[{type:'Evidence',id:'e',title:'Review notes',visibility:'content',projectId:'p',body:'中文检索 synthetic@example.invalid',locator:{messageId:'m-1'}}]:[])
 ],relations:[
  {predicate:'task_in_project',subjectRef:r('WorkTask','t',scope),objectRef:r('Project','p',scope)},
  {predicate:'task_uses_thread',subjectRef:r('WorkTask','t',scope),objectRef:r('Thread','s',scope)},
  {predicate:'bot_participates_thread',subjectRef:r('BotInstanceRef','a',scope),objectRef:r('Thread','s',scope)}
 ]});
}
const grant=(s,scope='space-a',content=true,scopeRevision=7)=>s.providerGrant({provider:'botstudio',scope,scopeRevision,content});
test('provider grant, strict schema, namespace, snapshot/delta continuity and revoke',async()=>{
 const f=await tmp(),s=f.studio;try{
  await s.providerList();await assert.rejects(s.providerImport(batch()),/not authorized/);
  await grant(s,'space-a',false);await assert.rejects(s.providerImport(batch()),/does not allow content/);
  const a=batch('space-a',7,1,false);assert.equal((await s.providerImport(a)).duplicate,false);assert.equal((await s.providerImport(a)).duplicate,true);
  await assert.rejects(s.providerImport({...a,nodes:a.nodes.map(n=>n.id==='t'?{...n,title:'Changed'}:n)}),/Sequence conflict/);
  await assert.rejects(s.providerImport({...a,scopeRevision:8}),/revision mismatch/);
  await assert.rejects(s.providerImport({...a,mode:'delta',sequence:3,nodes:[],edges:[]}),/Delta gap/);
  await assert.rejects(s.providerImport({...a,sequence:2,nodes:a.nodes.filter(n=>n.kind!=='Project')}),/outside snapshot|missing project/);
  assert.equal((await s.providerList())[0].lastSequence,1);
  await grant(s,'space-b',true);await s.providerImport(batch('space-b'));
  assert.notEqual(id('space-a','Task','t'),id('space-b','Task','t'));
  assert.equal((await s.contextSearch('QUARTZ_PRIVATE',{provider:'botstudio',scope:'space-b',includeText:false})).hits.length,0);
  assert.equal((await s.contextSearch('QUARTZ_PRIVATE',{provider:'botstudio',scope:'space-a',includeText:true})).hits.length,0);
  assert.equal((await s.contextSearch('QUARTZ_PRIVATE',{provider:'botstudio',scope:'space-b',includeText:true})).hits[0].node.id,id('space-b','Task','t'));
  await assert.rejects(s.contextRead(id('space-b','Evidence','e'),{provider:'botstudio',scope:'space-a',includeText:true}),/unauthorized/);
  await assert.rejects(s.contextRead(id('space-b','Evidence','e'),{provider:'botstudio',scope:'space-b'}),/unauthorized/);
  await s.providerRevoke('botstudio','space-b');assert.equal((await s.contextSearch('QUARTZ_PRIVATE',{includeText:true})).hits.length,0);
  assert.equal((await s.contextRead(id('space-a','Task','t'))).title,'Authentication repair');
 }finally{await f.close();}
});
test('typed graph, evidence locator, manual approval, stale evidence and revoke',async()=>{
 const f=await tmp(),s=f.studio;try{
  await grant(s);await s.providerImport(batch());const task=id('space-a','Task','t'),evidence=id('space-a','Evidence','e');
  const graph=await s.contextGraph(task,{provider:'botstudio',scope:'space-a',depth:2});assert.equal(graph.nodes.length,4);assert.ok(graph.edges.some(x=>x.relation==='task_uses_session'));
  assert.equal((await s.contextRead(evidence,{includeText:true})).locator.messageId,'m-1');
  const lexical=await s.contextSearch('中文检索',{includeText:true});assert.ok(lexical.hits.some(h=>h.node.id===evidence&&h.channels.includes('lexical')));
  const hits=await s.contextSearch('Authentication');assert.ok(hits.hits.some(h=>h.channels.includes('graph')));
  const suggestion=await s.contextSuggest(task);assert.equal(suggestion.state,'pending');assert.equal((await s.contextSuggest(task)).duplicate,true);
  const draft=await s.contextPropose({kind:'Skill',title:'Verify auth regression',body:'Reviewed lesson candidate',evidenceIds:[evidence,task]});
  assert.equal((await s.contextSearch('Verify auth regression',{includeText:true,kinds:['Skill']})).hits.length,0);
  await assert.rejects(s.contextReview({id:draft.id,expectedRevision:2,action:'approve',note:'checked'}),/revision conflict/);
  const ok=await s.contextReview({id:draft.id,expectedRevision:1,action:'approve',note:'Synthetic manual review'});
  assert.equal(ok.state,'approved');assert.equal((await s.contextRead(ok.nodeId,{includeText:true})).origin,'derived');
  assert.ok((await s.contextGraph(ok.nodeId,{includeText:true})).edges.some(e=>e.relation==='supported_by'));
  assert.equal((await s.contextSearch('Verify auth regression',{includeText:false,kinds:['Skill']})).hits.length,0);
  const delta={...batch(),mode:'delta',sequence:2,nodes:[{kind:'Evidence',id:'e',title:'Updated evidence',visibility:'content',projectId:'p',body:'Changed source'}],edges:[],removeNodes:[],removeEdges:[]};await s.providerImport(delta);
  assert.equal((await s.contextProposals({state:'stale'}))[0].id,draft.id);await assert.rejects(s.contextRead(ok.nodeId,{includeText:true}),/not found/);
  const reviewed=await s.contextReview({id:suggestion.id,expectedRevision:1,action:'approve',note:'Reviewed observed outcome'});await s.contextReview({id:suggestion.id,expectedRevision:2,action:'revoke',note:'Withdrawn'});await assert.rejects(s.contextRead(reviewed.nodeId,{includeText:true}),/not found/);
  await s.providerGrant({provider:'botstudio',scope:'space-a',scopeRevision:8,content:false});assert.equal((await s.contextProposals()).length,0);assert.equal((await s.contextSearch('Authentication')).hits.length,0);
 }finally{await f.close();}
});
test('hybrid index, local endpoint, metadata/content separation and digest invalidation',async()=>{
 const f=await tmp(),s=f.studio;let server;try{
  await grant(s);await s.providerImport(batch());const seen=[];
  server=http.createServer(async(req,res)=>{let data='';for await(const c of req)data+=c;const o=JSON.parse(data);seen.push(...o.input);const rows=o.input.map((t,index)=>({index,embedding:/authentication|credential|QUARTZ_PRIVATE/i.test(t)?[1,0,0]:[0,1,0]}));res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({data:rows}));});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const embedder=createLocalEmbedder({url:'http://127.0.0.1:'+server.address().port+'/v1/embeddings',model:'synthetic-test-embedding'});
  assert.throws(()=>createLocalEmbedder({url:'https://example.com/v1/embeddings',model:'x'}),/loopback/);
  let idx=await s.contextIndex(embedder,{provider:'botstudio',scope:'space-a'});assert.equal(idx.complete,true);assert.ok(!seen.some(t=>t.includes('QUARTZ_PRIVATE')||t.includes('中文检索')));
  const result=await s.contextSearch('credential',{provider:'botstudio',scope:'space-a',embedder});assert.equal(result.coverage.semantic.status,'used');assert.ok(result.hits[0].channels.includes('semantic'));assert.equal(result.hits[0].node.id,id('space-a','Task','t'));
  idx=await s.contextIndex(embedder,{includeText:true});assert.equal(idx.complete,true);assert.ok(seen.some(t=>t.includes('QUARTZ_PRIVATE')));
  const combined=await s.contextSearch('authentication',{includeText:true,embedder});assert.ok(combined.hits[0].channels.includes('lexical')&&combined.hits[0].channels.includes('semantic'));
  await s.providerImport({...batch(),mode:'delta',sequence:2,nodes:[{kind:'Task',id:'t',title:'Authentication repair',projectId:'p',status:'completed',body:'Changed'}],edges:[],removeNodes:[],removeEdges:[]});
  const partial=await s.contextSearch('credential',{embedder});assert.equal(partial.coverage.semantic.partial,true);
  const bundle=await s.contextBundle('中文检索',{includeText:true,maxBytes:5000});assert.ok(!JSON.stringify(bundle).includes('synthetic@example.invalid'));assert.ok(Buffer.byteLength(JSON.stringify(bundle))<=5000);
 }finally{if(server)await new Promise(r=>server.close(r));await f.close();}
});
test('host bridge is scope-pinned and fail-closed; settlement cannot invent scope',async()=>{
 const f=await tmp(),s=f.studio;try{
  await grant(s);await s.providerImport(batch());await grant(s,'space-b',true);await s.providerImport(batch('space-b'));
  const disabled=createPlugin();assert.equal((await disabled.health()).ok,false);await assert.rejects(disabled.invoke('search',{query:'Authentication'}),/trusted/);
  let current={scope:'space-a',revision:7,allowed:true,content:false};
  const host=createBotStudioProvider({studio:s,scope:'space-a',getGrant:async()=>current});const plugin=createPlugin({contextProvider:host});
  const found=await plugin.invoke('search',{query:'Authentication',scope:'space-b',includeText:true});assert.ok(found.hits.length>0);assert.ok(found.hits.every(h=>h.node.scope==='space-a'&&!Object.hasOwn(h.node,'body')));
  await assert.rejects(host.invoke('read',{id:id('space-b','Task','t')}),/unauthorized/);current={...current,revision:8};await assert.rejects(host.invoke('search',{query:'Authentication'}),/revision changed/);
  current={...current,revision:7};let calls=0;const racing=createBotStudioProvider({studio:s,scope:'space-a',getGrant:async()=>({...current,revision:++calls===1?7:8})});await assert.rejects(racing.invoke('search',{query:'Authentication'}),/authorization changed/);
  const event={schema:'openbot.task-settled/1',taskId:'t',revision:'a'.repeat(64),status:'completed',summary:'Observed summary',finishedAt:'2026-12-11T00:00:00Z'};
  assert.throws(()=>settledTaskCandidate(event,{scope:'space-a',scopeRevision:7,sequence:2}),/trusted host/);
  const next=settledTaskCandidate(event,{scope:'space-a',scopeRevision:7,sequence:2,authorizedTask:{id:'t',spaceId:'space-a',projectId:'p',title:'Authentication repair'},allowContent:true});await s.providerImport(next);assert.equal((await s.contextRead(id('space-a','Task','t'),{includeText:true})).body,'Observed summary');
 }finally{await f.close();}
});
test('new web APIs remain bearer protected and origin constrained',async()=>{
 const f=await tmp();let server;try{
  const r=await serve(f.studio);server=r.server;const u=new URL(r.url),headers={Authorization:'Bearer '+u.hash.slice(1),'Content-Type':'application/json'};
  const post=async(endpoint,body,h=headers)=>fetch(u.origin+'/api/'+endpoint,{method:'POST',headers:h,body:JSON.stringify(body)});
  assert.equal((await post('provider/grant',{provider:'botstudio',scope:'space-a',scopeRevision:7,content:true},{'Content-Type':'application/json'})).status,401);
  assert.equal((await post('provider/grant',{provider:'botstudio',scope:'space-a',scopeRevision:7,content:true})).status,200);
  assert.equal((await post('provider/import',batch())).status,200);
  assert.equal((await post('context/search',{q:'QUARTZ_PRIVATE',includeText:true},{...headers,Origin:'https://evil.invalid'})).status,403);
  const found=await (await post('context/search',{q:'Authentication'})).json();assert.ok(found.hits.length>0);assert.ok(found.hits.every(h=>!Object.hasOwn(h.node,'body')));
 }finally{if(server)await new Promise(r=>server.close(r));await f.close();}
});
