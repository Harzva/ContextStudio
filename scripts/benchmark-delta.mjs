import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {createRequire} from 'node:module';
import {Studio} from '../packages/cli/lib/studio.mjs';
import assert from 'node:assert/strict';
const kernel=createRequire(import.meta.url)('contextstudio-kernel');
const n=Number(process.argv[2]||500);if(!Number.isSafeInteger(n)||n<10||n>10000)throw Error('Use 10-10000 synthetic sessions');
const base=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'ctx-bench-'));
const logs=path.join(base,'logs'),home=path.join(base,'state');await fs.mkdir(logs);
const record=(i,msg,time='2026-01-01T00:00:00Z')=>JSON.stringify({type:'user',sessionId:'session-'+i,cwd:'/synthetic/project-'+i%20,timestamp:time,message:{role:'user',content:msg}})+'\n';
try{
 for(let i=0;i<n;i++)await fs.writeFile(path.join(logs,i+'.jsonl'),record(i,'Synthetic engineering context '+i+' authentication review'));
 const studio=new Studio({home,kernel});await studio.add(logs,{content:true});
 const run=async label=>{const t=performance.now(),r=await studio.scan();return {label,ms:Math.round(performance.now()-t),sessions:r.sessions,inputs:r.inputs,changedSessions:r.projection.changedSessions,returnedSessions:r.stats.reduce((a,s)=>a+s.returnedSessions,0),bytesRead:r.stats.reduce((a,s)=>a+s.bytesRead,0),mode:r.projection.mode};};
 const results=[await run('cold'),await run('warm')];
 await fs.appendFile(path.join(logs,'0.jsonl'),record(0,'New synthetic review','2026-01-02T00:00:00Z'));results.push(await run('append-one'));
 await fs.rm(path.join(logs,'1.jsonl'));results.push(await run('delete-one'));
 assert.equal(results[1].changedSessions,0);assert.equal(results[1].returnedSessions,0);assert.equal(results[1].bytesRead,0);assert.equal(results[2].changedSessions,1);assert.equal(results[3].changedSessions,1);
 console.log(JSON.stringify({fixtureSessions:n,platform:process.platform,arch:process.arch,node:process.version,results},null,2));
}finally{await fs.rm(base,{recursive:true,force:true});}
