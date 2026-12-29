import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {zstdCompressSync} from 'node:zlib';
const release=path.resolve(process.argv[2]||'.release');
const fixtures=path.resolve(process.argv[3]||'fixtures');
const mode=process.argv[4] || 'offline';
assert.ok(['offline','loopback','public'].includes(mode));
const registry=mode==='public'?'https://registry.npmjs.org':process.argv[5];
if(mode==='loopback')assert.match(registry,/^http:\/\/127\.0\.0\.1:\d+$/);
const base=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'contextstudio-clean-'));
const dirs={home:path.join(base,'home'),cache:path.join(base,'cache'),state:path.join(base,'state'),logs:path.join(base,'logs'),app:path.join(base,'app')};
for(const d of Object.values(dirs))await fs.mkdir(d,{mode:0o700});
for(const n of ['synthetic-codex.jsonl','synthetic-claude.jsonl'])await fs.copyFile(path.join(fixtures,n),path.join(dirs.logs,n));
const cleanEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^npm_|^NODE_AUTH_TOKEN$|^NODE_PATH$|^HOME$|^USERPROFILE$|^APPDATA$|^LOCALAPPDATA$|^XDG_CONFIG_HOME$|^XDG_DATA_HOME$|^CODEX_HOME$|^OPENBOT_DIR$|^OPENBOT_HOME$/i.test(k)));
const env={...cleanEnv,NPM_CONFIG_UPDATE_NOTIFIER:'false',CONTEXT_WRAPPED_DIR:'',APPDATA:path.join(dirs.home,'roaming'),HOME:dirs.home,USERPROFILE:dirs.home,XDG_CONFIG_HOME:path.join(dirs.home,'.config'),XDG_DATA_HOME:path.join(dirs.home,'data'),LOCALAPPDATA:path.join(dirs.home,'local'),CODEX_HOME:path.join(dirs.home,'.codex'),NPM_CONFIG_CACHE:dirs.cache,NPM_CONFIG_USERCONFIG:path.join(dirs.home,'.npmrc'),NPM_CONFIG_GLOBALCONFIG:path.join(dirs.home,'global-npmrc')};
const node=process.execPath;
const npm=process.platform==='win32'?'npm.cmd':'npm';
const run=(command,args,options={})=>execFileSync(command,args,{cwd:dirs.app,env,encoding:'utf8',timeout:60000,...options});
let server;
try{
 await fs.writeFile(path.join(dirs.app,'package.json'),'{"name":"clean-room-consumer","version":"1.0.0","private":true}\n');
 const packs=['contextstudio-0.2.0-alpha.16.tgz','contextstudio-kernel-0.1.1.tgz','contextstudio-kernel-'+process.platform+'-'+process.arch+'-0.1.1.tgz'].map(n=>path.join(release,n));
 const npmArgs=mode==='offline'?['install','--offline','--ignore-scripts','--no-audit','--no-fund',...packs]
  :['install','--registry='+registry,'--include=optional','contextstudio@0.2.0-alpha.16'];
 if(mode==='loopback')env.NPM_CONFIG_AUDIT='false';
 for(const empty of [dirs.home,dirs.cache])assert.deepEqual(await fs.readdir(empty),[]);
 if(process.platform==='win32'){const cli=path.join(path.dirname(node),'node_modules','npm','bin','npm-cli.js');run(node,[cli,...npmArgs]);}else run(npm,npmArgs);
 const modules=path.join(dirs.app,'node_modules');
 const native='contextstudio-kernel-'+process.platform+'-'+process.arch;
 assert.deepEqual((await fs.readdir(modules)).filter(n=>!n.startsWith('.')).sort(),['contextstudio','contextstudio-kernel',native]);
 if(mode!=='offline'){
  const lock=JSON.parse(await fs.readFile(path.join(dirs.app,'package-lock.json'),'utf8'));
  const manifest=JSON.parse(await fs.readFile(path.join(release,'manifest.json'),'utf8'));
  for(const [name,p] of Object.entries(manifest.packages)){
   const dep=lock.packages['node_modules/'+name];
   assert.equal(dep?.integrity,p.integrity,name+' registry integrity');
   assert.equal(new URL(dep.resolved).origin,registry);
   if(name.startsWith('contextstudio-kernel-'))assert.equal(dep.optional,true);
  }
 }
 const bin=path.join(dirs.app,'node_modules','contextstudio','bin','contextstudio.mjs');
 const c=(...args)=>JSON.parse(run(node,[bin,'--home',dirs.state,...args]));
 assert.equal(run(node,[bin,'--version']).trim(),'0.2.0-alpha.16');
 assert.deepEqual(c('sources'),[]);assert.deepEqual(c('status').sources,[]);
 // Exercise the installed adapters with an isolated profile on every target.
 const agents=c('sources','--local');
 assert.equal(agents.length,14);
 assert.ok(agents.every(r=>!r.available));
 const pi=path.join(dirs.home,'.pi','agent','sessions');
 await fs.mkdir(pi,{recursive:true});
 await fs.writeFile(path.join(pi,'package-test.jsonl'),JSON.stringify({
   type:'message',id:'p1',timestamp:'2026-06-15T12:00:00Z',message:{role:'user',content:'继续 PACKAGE-PRIVATE'},
 })+'\n');
 const localAnnual=c('report','--local','--year','2026');
 assert.deepEqual(localAnnual.sources,[{source:'Pi',sessions:1,userInputs:1}]);
 assert.ok(!JSON.stringify(localAnnual).includes('PACKAGE-PRIVATE'));
 // Exercise the shipped device reader and a true merge-only pass on every OS.
 const devices=path.join(base,'private');
 const flags=['report','--year','2026','--devices',devices,'--out',dirs.app];
 const first=c(...flags,'--local','--device','Desk');
 const merged=c(...flags);
 assert.deepEqual(first.sessions,{n:1,userInputs:1});
 assert.deepEqual(merged.sessions,first.sessions);
 assert.equal(merged.coverage.length,0);
 assert.equal(merged.devices,1);
 const page=await fs.readFile(path.join(dirs.app,merged.output),'utf8');
 assert.ok(page.includes('contextstudio-devices')&&page.includes('Desk')&&!page.includes('PACKAGE-PRIVATE'));
 // Run the actual installed command, with no checkout paths or network access.
 const site=path.dirname(path.join(dirs.app,merged.output));
 const xms=(...args)=>run(node,[bin,'xiaomoshu',...args]);
 assert.match(xms('--help'),/--listed/);
 const editions=JSON.parse(xms('--site',site,'--list'));
 assert.equal(editions.length,2);
 const desk=editions.find(p=>p.label==='Desk');
 assert.match(desk.id,/^r-[0-9a-f]{24}$/);
 const exported=path.join(base,'mini program');
 const exportFlags=['--site',site,'--repo','example/ai-2026','--out',exported];
 xms(...exportFlags,'--all');
 const [preview]=await fs.readdir(exported);
 assert.deepEqual((await fs.readdir(path.join(exported,preview))).sort(),
   ['.nojekyll','index.html',desk.id+'.html','report.html'].sort());
 xms(...exportFlags,'--id',desk.id+'=Work','--listed');
 const [listed]=(await fs.readdir(exported)).filter(name=>name!==preview);
 const text=await fs.readFile(path.join(exported,listed,'xiaomoshu.json'),'utf8');
 assert.doesNotMatch(text,/PACKAGE-PRIVATE|\.csdevice|year\.mp4|Desk/);
 const entry=JSON.parse(text);
 assert.equal(entry.schema,'xiaomoshu-yearbook/v2');
 assert.deepEqual(entry.editions.map(e=>[e.key,e.label,e.summary.total]),[[desk.id,'Work',1]]);
 assert.equal(entry.video,undefined);
 assert.equal(entry.shareTokens,false);
 assert.deepEqual(c('status').sources,[]);
 const kernel=JSON.parse(run(node,['--input-type=module','-e','import {version} from "contextstudio-kernel";console.log(JSON.stringify(await version()))']));
 assert.equal(kernel.version,'0.1.1');
 c('source','add',dirs.logs,'--content');const cold=c('scan');assert.equal(cold.sessions,2);assert.equal(cold.inputs,2);
 const search=c('search','authentication','--content');assert.equal(search.inputs.length,2);assert.equal(c('search','中文检索','--content').inputs.length,1);
 assert.equal(c('report').projects.length,2);
 const pack=c('pack','authentication','--content','--max-bytes','4000');assert.ok(!JSON.stringify(pack).includes('synthetic@example.invalid'));assert.ok(Buffer.byteLength(JSON.stringify(pack))<=4000);
 const hits=c('context','search','authentication','--content');assert.ok(hits.hits.some(h=>h.node.kind==='Evidence'));
 const source=hits.hits.find(h=>h.node.kind==='Evidence').node;
 const graph=c('context','graph',source.id,'--depth','2','--content');assert.ok(graph.edges.some(e=>e.relation==='session_has_evidence'));
 const proposal=c('evolution','suggest',source.id);assert.equal(proposal.state,'pending');
 const reviewed=c('evolution','review',proposal.id,String(proposal.revision),'approve','Synthetic package smoke review');assert.equal(reviewed.state,'approved');
 assert.equal(c('context','read',reviewed.nodeId,'--content').origin,'derived');
 const external=path.join(base,'synthetic-provider.json');await fs.writeFile(external,JSON.stringify({schema:'context.batch/1',provider:'botstudio',scope:'smoke',scopeRevision:1,sequence:1,mode:'snapshot',nodes:[{kind:'Project',id:'p',title:'Synthetic external project'}],edges:[]}));
 c('provider','grant','botstudio','smoke','1');assert.equal(c('provider','import',external).nodes,1);assert.equal(c('context','search','external','--provider','botstudio','--scope','smoke').hits.length,1);c('provider','revoke','botstudio','smoke');
 const warm=c('scan');assert.equal(warm.stats.reduce((n,x)=>n+x.bytesRead,0),0);assert.equal(warm.projection.changedSessions,0);assert.equal(warm.stats.reduce((n,x)=>n+x.returnedSessions,0),0);assert.equal(c('evolution','history',proposal.id).events.length,2);
 const memory=c('memory','add',search.inputs[0].id,'Synthetic reviewed memory');assert.equal(c('memory','list').length,1);c('memory','remove',memory.id);
 server=spawn(node,[bin,'--home',dirs.state,'serve'],{cwd:dirs.app,env,stdio:['ignore','pipe','pipe']});
 const url=await new Promise((resolve,reject)=>{let b='';const t=setTimeout(()=>reject(Error('server startup timed out')),10000);server.on('error',e=>{clearTimeout(t);reject(e);});server.stdout.on('data',x=>{b+=x;const i=b.indexOf('\n');if(i>=0){clearTimeout(t);resolve(new URL(b.slice(0,i).trim()));}});server.once('exit',code=>{clearTimeout(t);reject(Error('server exited '+code));});});
 assert.equal((await fetch(url.origin+'/api/status')).status,401);const headers={Authorization:'Bearer '+url.hash.slice(1)};
 assert.equal((await fetch(url.origin+'/api/status',{headers:{...headers,Origin:'https://evil.invalid'}})).status,403);
 const report=await fetch(url.origin+'/api/report',{headers});assert.equal(report.status,200);assert.equal((await report.json()).sessions.n,2);
 assert.match(await (await fetch(url.origin+'/')).text(),/ContextStudio/);
 // Test the installed renderer, independent of a developer's external checkout.
 const wrapped=await fetch(url.origin+'/api/wrapped/export',{method:'POST',
   headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({year:2026,includeCommands:true})});
 assert.equal(wrapped.status,200);
 const annual=await wrapped.json();
 assert.equal(annual.summary.year,2026);
 // The two indexed fixtures have measurable text, but no dictionary hits.
 // Check both paths with the installed package, including the isolated Pi profile.
 const payload=page=>JSON.parse(page.match(/globalThis[.]WrappedExample = (.*?);<\/script>/)[1]);
 const stats=payload(annual.html).insights;
 assert.deepEqual(stats.commandRanking,[]);
 assert.equal(stats.promptTrend.series[0].months.reduce((n,m)=>n+(m?.all.n??0),0),annual.summary.total);
 assert.ok(annual.html.includes('id="prompts"'));
 assert.ok(!annual.html.includes('globalThis.WrappedLanguages='));
 assert.doesNotMatch(annual.html,/synthetic@example[.]invalid|Refactor authentication/);
 const post=async (action,data)=>{
  const response=await fetch(url.origin+'/api/wrapped/'+action,{method:'POST',
   headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(data)});
  assert.equal(response.status,200,action);
  return response.json();
 };
 const {localId}=await post('local',{});
 assert.ok(localId);
 const until=Date.now()+30000;
 while((await post('local-status',{localId,year:2026})).pending){
  assert.ok(Date.now()<until,'local annual scan timed out');
  await new Promise(resolve=>setTimeout(resolve,50));
 }
 const ranked=await post('export',{localId,year:2026,includeCommands:true});
 const positive=payload(ranked.html).insights;
 assert.deepEqual(positive.commandRanking,[{name:'继续',count:1}]);
 assert.deepEqual(positive.promptTrend.series[0].months[5].all.words,positive.commandRanking);
 assert.ok(ranked.html.includes('globalThis.WrappedLanguages='));
 assert.ok(ranked.html.includes('id="prompts"'));
 assert.ok(!ranked.html.includes('PACKAGE-PRIVATE'));
 await post('local-clear',{localId});
 const movie=await fetch(url.origin+'/api/wrapped/movie',{method:'POST',
   headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({year:2026,includeCommands:true})});
 assert.equal(movie.status,200);
 const clip=await movie.json();
 assert.equal(clip.summary.total,annual.summary.total);
 assert.ok(clip.summary.seconds>=32);
 assert.ok(clip.summary.chapters.some(x=>x.id==="calendar"));
 const motion=await fetch(url.origin+clip.previewUrl);
 assert.equal(motion.status,200);
 const standalone=await motion.text();
 assert.match(standalone,/function encodeMovie/);
 assert.match(standalone,/会响的日历/);
 assert.doesNotMatch(standalone,/synthetic@example[.]invalid|Refactor authentication|@@[A-Z]+@@/);
 server.kill();await once(server,'exit');server=undefined;
 const append={type:'event_msg',timestamp:'2026-01-01T00:00:03Z',payload:{type:'user_message',message:'Incremental orchard checkpoint'}};
 await fs.appendFile(path.join(dirs.logs,'synthetic-codex.jsonl'),'\n'+JSON.stringify(append)+'\n');
 const delta=c('scan');assert.equal(delta.projection.changedSessions,1);
 assert.equal(c('search','orchard','--content').inputs.length,1);
 // Generate a real compressed frame in the release test, with no external compressor.
 // Put the fields needed for indexing after the oversized, irrelevant payload.
 const archived=path.join(dirs.logs,'history.jsonl.zst');
 const record=(id,text)=>JSON.stringify({type:'user',sessionId:id,timestamp:'2026-03-10T10:00:00Z',
  message:{role:'user',content:text}})+'\n';
 const large=Buffer.concat([Buffer.from('{"padding":"'),Buffer.alloc(33*1024*1024,0x78),
  Buffer.from('",'+record('archive','ZstdHistoryMarker').slice(1))]);
 await fs.writeFile(archived,zstdCompressSync(large));
 const indexed=c('scan');
 assert.equal(indexed.sessions,3);
 assert.equal(indexed.stats[0].archivesDecoded,1);
 assert.equal(indexed.stats[0].oversizedRecords,1);
 assert.equal(c('search','ZstdHistoryMarker','--content').inputs.length,1);
 const cached=c('scan');
 assert.equal(cached.stats[0].archivesSeen,1);
 assert.equal(cached.stats[0].archivesDecoded,0);
 assert.equal(cached.stats[0].bytesRead,0);
 assert.equal(cached.projection.changedSessions,0);
 const repaired=zstdCompressSync(record('archive','RepairedArchiveMarker'));
 await fs.writeFile(archived,repaired.subarray(0,-2));
 assert.throws(()=>run(node,[bin,'--home',dirs.state,'scan'],{stdio:'pipe'}),err=>err.status===1);
 assert.equal(c('search','ZstdHistoryMarker','--content').inputs.length,1);
 assert.equal(c('search','RepairedArchiveMarker','--content').inputs.length,0);
 await fs.writeFile(archived,repaired);
 assert.equal(c('scan','--verify','digest').projection.changedSessions,1);
 assert.equal(c('search','RepairedArchiveMarker','--content').inputs.length,1);
 assert.equal(c('search','ZstdHistoryMarker','--content').inputs.length,0);
 c('source','remove',dirs.logs);
 const revoked=c('search','authentication','--content');assert.equal(revoked.sessions.length,0);assert.equal(revoked.inputs.length,0);assert.equal(c('context','search','authentication','--content').hits.length,0);
 assert.match(await fs.readFile(path.join(dirs.logs,'synthetic-codex.jsonl'),'utf8'),/Refactor authentication/);
 console.log(JSON.stringify({status:'PASS',mode,native,appendChanged:delta.projection.changedSessions,platform:process.platform,arch:process.arch,node:process.version,kernel:kernel.version,cli:'0.2.0-alpha.16',emptyHome:true,sourcesBefore:0,coldSessions:cold.sessions,searchMatches:search.inputs.length,distinctProjects:2,warmBytesRead:0,memory:true,packRedaction:true,xiaomoshu:true,httpAuthentication:true,contextGraph:true,evolutionReview:true,externalProvider:true,incrementalProjection:true,zstd:true,oversizedRecord:true,archiveRollback:true,reviewHistory:true,revocation:true,sourcePreserved:true}));
}finally{if(server){server.kill();if(server.exitCode===null)await once(server,'exit').catch(()=>{});}await fs.rm(base,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
