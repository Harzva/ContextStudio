#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {Studio,candidateSources} from '../lib/studio.mjs';
import {serve} from '../lib/server.mjs';
import {runMcp} from '../lib/mcp.mjs';
const help='ContextStudio 0.2.0-alpha.1\n  sources | status | source add ABSOLUTE_DIR [--content] | source remove EXACT_DIR\n  scan | search QUERY [--content] [--project PROJECT_ID] | report\n  pack QUERY [--content] [--max-bytes N] [--project PROJECT_ID]\n  memory list | memory add EVIDENCE_ID TEXT | memory remove ID\n  purge | serve [--port N] | mcp [--allow-text]\n  Global: --home ABSOLUTE_STATE_DIR. No logs are read until an authorized scan.';
try{
  const {values:v,positionals:p}=parseArgs({allowPositionals:true,options:{home:{type:'string'},content:{type:'boolean'},project:{type:'string'},'max-bytes':{type:'string'},port:{type:'string'},'allow-text':{type:'boolean'},help:{type:'boolean'},version:{type:'boolean'}}});
  const studio=new Studio({home:v.home});let result;
  const requireArg=(i)=>{if(!p[i])throw Error('Missing argument. See --help.');return p[i];};
  if(v.version||p[0]==='version'){console.log('0.2.0-alpha.1');}
  else if(v.help||!p.length){console.log(help);}
  else if(p[0]==='sources')result=await candidateSources();
  else if(p[0]==='status')result=await studio.status();
  else if(p[0]==='source'&&p[1]==='add')result=await studio.add(requireArg(2),{content:v.content===true});
  else if(p[0]==='source'&&p[1]==='remove')result=await studio.remove(requireArg(2));
  else if(p[0]==='scan')result=await studio.scan();
  else if(p[0]==='search')result=await studio.query(requireArg(1),{includeText:v.content===true,project:v.project});
  else if(p[0]==='report')result=await studio.report();
  else if(p[0]==='pack')result=await studio.pack(requireArg(1),{includeText:v.content===true,project:v.project,maxBytes:v['max-bytes']===undefined?undefined:Number(v['max-bytes'])});
  else if(p[0]==='memory'&&p[1]==='list')result=await studio.memories();
  else if(p[0]==='memory'&&p[1]==='add')result=await studio.memoryAdd({evidence:requireArg(2),text:requireArg(3)});
  else if(p[0]==='memory'&&p[1]==='remove')result=await studio.memoryRemove(requireArg(2));
  else if(p[0]==='purge')result=await studio.purge();
  else if(p[0]==='serve'){const {url}=await serve(studio,{port:v.port===undefined?0:Number(v.port)});console.log(url);}
  else if(p[0]==='mcp')await runMcp(studio,{allowText:v['allow-text']===true});
  else throw Error('Unknown command. See --help.');
  if(result!==undefined)console.log(JSON.stringify(result,null,p[0]==='pack'?undefined:2));
}catch(e){console.error(e.message);process.exitCode=1;}
