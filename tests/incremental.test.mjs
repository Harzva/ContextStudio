import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createRequire} from 'node:module';
import {Studio} from '../packages/cli/lib/studio.mjs';
const kernel=createRequire(import.meta.url)('contextstudio-kernel');
const row=(id,text,timestamp='2026-01-01T00:00:00Z')=>JSON.stringify({type:'user',sessionId:id,cwd:'/synthetic/project-'+id,timestamp,message:{role:'user',content:text}})+'\n';
async function fixture(){
 const base=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'ctx-delta-'));
 const logs=path.join(base,'logs'),home=path.join(base,'state');await fs.mkdir(logs);
 await fs.writeFile(path.join(logs,'a.jsonl'),row('a','修复身份认证与登录失败'));
 await fs.writeFile(path.join(logs,'b.jsonl'),row('b','导出图谱与资源索引'));
 const s=new Studio({home,kernel});await s.add(logs,{content:true});
 return {base,logs,home,s,close:()=>fs.rm(base,{recursive:true,force:true})};
}
const options={includeText:true,kinds:['Evidence']};
test('consumer cursor: warm zero work; append retains evidence, knowledge and unchanged vectors; deletion removes derived results',async()=>{
 const f=await fixture(),s=f.s;try{
  const cold=await s.scan();assert.equal(cold.sessions,2);assert.equal(cold.inputs,2);
  const first=(await s.contextSearch('身份认证',options)).hits[0].node;
  const other=(await s.contextSearch('资源索引',options)).hits[0].node;
  const draft=await s.contextSuggest(first.id),approved=await s.contextReview({id:draft.id,expectedRevision:1,action:'approve',note:'synthetic verified review'});
  const embedder={key:'a'.repeat(64),model:'fixture',embed:async x=>x.map(()=>[1,0])};
  const indexed=await s.contextIndex(embedder,{includeText:true});assert.equal(indexed.complete,true);
  const warm=await s.scan();assert.equal(warm.projection.mode,'delta');assert.equal(warm.projection.changedSessions,0);assert.equal(warm.stats[0].returnedSessions,0);assert.equal(warm.stats[0].bytesRead,0);
  assert.equal((await s.contextIndex(embedder,{includeText:true})).written,0);
  await fs.appendFile(path.join(f.logs,'a.jsonl'),row('a','新的验证步骤','2026-01-02T00:00:00Z'));
  const append=await s.scan();assert.equal(append.projection.changedSessions,1);assert.equal(append.projection.inputsAdded,1);assert.equal(append.projection.inputsRemoved,0);assert.equal(append.inputs,3);
  assert.equal((await s.contextRead(first.id,options)).digest,first.digest);
  assert.equal((await s.contextRead(other.id,options)).digest,other.digest);
  assert.equal((await s.contextRead(approved.nodeId,{includeText:true})).status,'approved');
  assert.equal((await s.contextIndex(embedder,{includeText:true})).written,2);
  await fs.rm(path.join(f.logs,'a.jsonl'));
  const deleted=await s.scan();assert.equal(deleted.sessions,1);assert.equal(deleted.projection.removed,1);assert.equal(deleted.projection.inputsRemoved,2);
  await assert.rejects(s.contextRead(first.id,{includeText:true}),/not found/);
  await assert.rejects(s.contextRead(approved.nodeId,{includeText:true}),/not found/);
  assert.equal((await s.contextProposals({state:'stale'}))[0].id,draft.id);
 }finally{await f.close();}
});
test('consumer crash/stale cursor fallback, explicit digest and full refresh, persisted view parity',async()=>{
 const f=await fixture(),s=f.s;try{
  await s.scan();
  // Simulate the Rust cache committing ahead of the Studio projection.
  await fs.appendFile(path.join(f.logs,'b.jsonl'),row('b','额外索引记录','2026-01-02T00:00:00Z'));
  const db=new DatabaseSync(path.join(f.home,'view.sqlite'));const {cursor}=db.prepare('SELECT cursor FROM local_scan_groups').get();db.close();
  await kernel.scan({roots:[f.logs],cacheDir:path.join(f.home,'kernel'),reports:['personal'],delta:{since:cursor}});
  const recovered=await s.scan();assert.equal(recovered.stats[0].deltaMode,'full');assert.equal(recovered.inputs,3);
  const strict=await s.scan({verify:'digest'});assert.equal(strict.stats[0].bytesRead>0,true);assert.equal(strict.projection.changedSessions,0);
  const forced=await s.scan({full:true});assert.equal(forced.stats[0].deltaMode,'full');assert.equal(forced.inputs,3);
  const after=await s.scan();assert.equal(after.projection.changedSessions,0);
  await fs.rm(path.join(f.home,'kernel'),{recursive:true});const rebuild=await s.scan();assert.equal(rebuild.stats[0].deltaMode,'full');assert.equal(rebuild.inputs,3);
 }finally{await f.close();}
});
test('root membership and text grant transitions do not retain unauthorized content or remove external scopes',async()=>{
 const f=await fixture(),s=f.s;try{
  await s.scan();await s.providerGrant({provider:'fixture',scope:'work',scopeRevision:1,content:false});
  await s.providerImport({schema:'context.batch/1',provider:'fixture',scope:'work',scopeRevision:1,sequence:1,mode:'snapshot',nodes:[{kind:'Project',id:'p',title:'External project'}],edges:[]});
  const another=path.join(f.base,'new-logs');await fs.mkdir(another);await fs.writeFile(path.join(another,'c.jsonl'),row('c','private source marker'));
  await s.add(another,{content:false});assert.equal((await s.scan()).sessions,3);
  assert.equal((await s.contextSearch('private source marker',options)).hits.length,0);
  await s.add(f.logs,{content:false});await s.scan();assert.equal((await s.report()).sessions.n,3);
  assert.equal((await s.contextSearch('身份认证',options)).hits.length,0);
  assert.equal((await s.contextSearch('External',{provider:'fixture',scope:'work'})).hits.length,1);
  await s.remove(another);await s.scan();assert.equal((await s.report()).sessions.n,2);
  assert.equal((await s.contextSearch('External',{provider:'fixture',scope:'work'})).hits.length,1);
 }finally{await f.close();}
});
test('migration from alpha.2 cursorless view preserves external grants and reconciles local evidence',async()=>{
 const f=await fixture(),s=f.s;try{
  await s.scan();await s.providerGrant({provider:'fixture',scope:'work',scopeRevision:1,content:false});
  const db=new DatabaseSync(path.join(f.home,'view.sqlite'));db.exec("DELETE FROM local_scan_groups; DELETE FROM local_scan_files; DELETE FROM local_input_origin; DELETE FROM local_session_origin; DELETE FROM ctx_meta WHERE key IN ('local-projection-v2','ctx-fts-map-v2');");db.close();
  const migrated=await s.scan();assert.equal(migrated.projection.mode,'migration');assert.equal(migrated.inputs,2);assert.equal((await s.providerList()).length,1);
  assert.ok((await s.contextSearch('身份认证',options)).hits.length);
  assert.equal((await s.scan()).projection.changedSessions,0);
 }finally{await f.close();}
});
test('revocation watermark blocks replay and same-revision content upgrade',async()=>{
 const f=await fixture(),s=f.s;try{
  const grant={provider:'fixture',scope:'work',scopeRevision:7,content:false};await s.providerGrant(grant);
  await assert.rejects(s.providerGrant({...grant,content:true}),/newer scope revision/);
  await s.providerRevoke('fixture','work');
  await s.remove(f.logs); // local removal must not forget external revoke history
  await assert.rejects(s.providerGrant(grant),/newer authorization revision/);
  await s.providerGrant({...grant,scopeRevision:8,content:true});
  await assert.rejects(s.providerImport({schema:'context.batch/1',provider:'fixture',scope:'work',scopeRevision:7,sequence:1,mode:'snapshot',nodes:[],edges:[]}),/revision mismatch/);
 }finally{await f.close();}
});
test('approval audit: pending edits, optimistic revision, approval and source invalidation are recorded',async()=>{
 const f=await fixture(),s=f.s;try{
  await s.scan();const node=(await s.contextSearch('身份认证',options)).hits[0].node;
  const p=await s.contextSuggest(node.id);
  const edit={id:p.id,expectedRevision:1,title:'Authentication verified lesson',body:'Synthetic lesson revised by reviewer',note:'Clarify applicability'};
  assert.equal((await s.contextEditProposal(edit)).revision,2);
  await assert.rejects(s.contextReview({id:p.id,expectedRevision:1,action:'approve',note:'stale review'}),/revision conflict/);
  const approved=await s.contextReview({id:p.id,expectedRevision:2,action:'approve',note:'Checked original evidence'});
  await assert.rejects(s.contextEditProposal({...edit,expectedRevision:3}),/Only pending/);
  await fs.writeFile(path.join(f.logs,'a.jsonl'),row('a','新的源证据'));await s.scan({verify:'digest'});
  const history=await s.contextProposalHistory(p.id);
  assert.deepEqual(history.events.map(e=>[e.revision,e.action,e.state]),[[1,'propose','pending'],[2,'edit','pending'],[3,'approve','approved'],[4,'evidence-changed','stale']]);
  assert.notEqual(history.events[0].content_digest,history.events[1].content_digest);
  assert.equal(history.events[1].content_digest,history.events[2].content_digest);
  await assert.rejects(s.contextRead(approved.nodeId,{includeText:true}),/not found/);
 }finally{await f.close();}
});
test('FTS row mapping survives VACUUM, update and revoke',async()=>{
 const f=await fixture(),s=f.s;try{
  await s.scan();
  await fs.rm(path.join(f.logs,'a.jsonl'));await s.scan();
  const db=new DatabaseSync(path.join(f.home,'view.sqlite'));db.exec('VACUUM');db.close();
  assert.ok((await s.contextSearch('资源索引',options)).hits.length);
  await fs.writeFile(path.join(f.logs,'b.jsonl'),row('b','替换后的新证据'));await s.scan({verify:'digest'});
  assert.equal((await s.contextSearch('资源索引',options)).hits.length,0);
  assert.ok((await s.contextSearch('新证据',options)).hits.length);
 }finally{await f.close();}
});
