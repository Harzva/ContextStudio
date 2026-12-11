#!/usr/bin/env node
import {parseArgs} from 'node:util';
import fs from 'node:fs/promises';
import {Studio,candidateSources} from '../lib/studio.mjs';
import {serve} from '../lib/server.mjs';
import {runMcp} from '../lib/mcp.mjs';
import {createLocalEmbedder} from '../lib/embeddings.mjs';
const version='0.2.0-alpha.3';
const help='ContextStudio '+version+'\n  sources | status | source add ABSOLUTE_DIR [--content] | source remove EXACT_DIR\n  scan [--verify stat|digest] [--full] | search QUERY [--content] [--project PROJECT_ID] | report\n  pack QUERY [--content] [--max-bytes N] [--project PROJECT_ID]\n  memory list | memory add EVIDENCE_ID TEXT | memory remove ID\n  provider list | provider grant PROVIDER SCOPE REVISION [--content]\n  provider import JSON_FILE | provider revoke PROVIDER SCOPE\n  context search QUERY | context read ID | context graph ID [--depth N]\n  context bundle QUERY | context index [--embed-url URL --embed-model MODEL]\n  evolution list | evolution history PROPOSAL_ID | evolution edit JSON_FILE | evolution suggest EVIDENCE_ID | evolution propose JSON_FILE | evolution review ID REVISION approve|reject|revoke NOTE\n  Context filters: --provider PROVIDER --scope SCOPE --project PROJECT_ID --kind KIND --limit N --content\n  Semantic retrieval: --embed-url http://127.0.0.1:PORT/v1/embeddings --embed-model MODEL\n  purge | serve [--port N] | mcp [--allow-text] [--provider PROVIDER --scope SCOPE]\n  Global: --home ABSOLUTE_STATE_DIR. No logs are read until an authorized scan.';
async function jsonFile(file){const stat=await fs.stat(file);if(!stat.isFile()||stat.size>8*1024*1024)throw Error('JSON file must be a regular file <= 8 MiB');return JSON.parse(await fs.readFile(file,'utf8'));}
try{
 const {values:v,positionals:p}=parseArgs({allowPositionals:true,options:{home:{type:'string'},content:{type:'boolean'},project:{type:'string'},'max-bytes':{type:'string'},port:{type:'string'},'allow-text':{type:'boolean'},help:{type:'boolean'},version:{type:'boolean'},provider:{type:'string'},scope:{type:'string'},kind:{type:'string',multiple:true},limit:{type:'string'},depth:{type:'string'},'embed-url':{type:'string'},'embed-model':{type:'string'},state:{type:'string'},verify:{type:'string'},full:{type:'boolean'}}});
 const studio=new Studio({home:v.home});let result;
 const arg=i=>{if(p[i]===undefined||p[i]==='')throw Error('Missing argument. See --help.');return p[i];};
 const num=k=>v[k]===undefined?undefined:Number(v[k]);
 const embedder=()=>{if((v['embed-url']===undefined)!==(v['embed-model']===undefined))throw Error('Both embedding URL and model required');return v['embed-url']?createLocalEmbedder({url:v['embed-url'],model:v['embed-model']}):undefined;};
 const opts=()=>({provider:v.provider,scope:v.scope,project:v.project,kinds:v.kind,limit:num('limit'),depth:num('depth'),includeText:v.content===true,maxBytes:num('max-bytes')});
 if(v.version||p[0]==='version')console.log(version);
 else if(v.help||!p.length)console.log(help);
 else if(p[0]==='sources')result=await candidateSources();
 else if(p[0]==='status')result=await studio.status();
 else if(p[0]==='source'&&p[1]==='add')result=await studio.add(arg(2),{content:v.content===true});
 else if(p[0]==='source'&&p[1]==='remove')result=await studio.remove(arg(2));
 else if(p[0]==='scan')result=await studio.scan({verify:v.verify,full:v.full===true});
 else if(p[0]==='search')result=await studio.query(arg(1),{includeText:v.content===true,project:v.project,limit:num('limit')});
 else if(p[0]==='report')result=await studio.report();
 else if(p[0]==='pack')result=await studio.pack(arg(1),{includeText:v.content===true,project:v.project,maxBytes:num('max-bytes')});
 else if(p[0]==='memory'&&p[1]==='list')result=await studio.memories();
 else if(p[0]==='memory'&&p[1]==='add')result=await studio.memoryAdd({evidence:arg(2),text:arg(3)});
 else if(p[0]==='memory'&&p[1]==='remove')result=await studio.memoryRemove(arg(2));
 else if(p[0]==='provider'&&p[1]==='list')result=await studio.providerList();
 else if(p[0]==='provider'&&p[1]==='grant')result=await studio.providerGrant({provider:arg(2),scope:arg(3),scopeRevision:Number(arg(4)),content:v.content===true});
 else if(p[0]==='provider'&&p[1]==='import')result=await studio.providerImport(await jsonFile(arg(2)));
 else if(p[0]==='provider'&&p[1]==='revoke')result=await studio.providerRevoke(arg(2),arg(3));
 else if(p[0]==='context'&&p[1]==='search')result=await studio.contextSearch(arg(2),{...opts(),embedder:embedder()});
 else if(p[0]==='context'&&p[1]==='read')result=await studio.contextRead(arg(2),opts());
 else if(p[0]==='context'&&p[1]==='graph')result=await studio.contextGraph(arg(2),opts());
 else if(p[0]==='context'&&p[1]==='bundle')result=await studio.contextBundle(arg(2),{...opts(),embedder:embedder()});
 else if(p[0]==='context'&&p[1]==='index')result=await studio.contextIndex(embedder(),opts());
 else if(p[0]==='evolution'&&p[1]==='list')result=await studio.contextProposals({...opts(),state:v.state});
 else if(p[0]==='evolution'&&p[1]==='history')result=await studio.contextProposalHistory(arg(2));
 else if(p[0]==='evolution'&&p[1]==='edit')result=await studio.contextEditProposal(await jsonFile(arg(2)));
 else if(p[0]==='evolution'&&p[1]==='suggest')result=await studio.contextSuggest(arg(2));
 else if(p[0]==='evolution'&&p[1]==='propose')result=await studio.contextPropose(await jsonFile(arg(2)));
 else if(p[0]==='evolution'&&p[1]==='review')result=await studio.contextReview({id:arg(2),expectedRevision:Number(arg(3)),action:arg(4),note:arg(5)});
 else if(p[0]==='purge')result=await studio.purge();
 else if(p[0]==='serve'){const {url}=await serve(studio,{port:num('port'),embedder:embedder()});console.log(url);}
 else if(p[0]==='mcp')await runMcp(studio,{allowText:v['allow-text']===true,provider:v.provider,scope:v.scope,embedder:embedder()});
 else throw Error('Unknown command. See --help.');
 if(result!==undefined)console.log(JSON.stringify(result,null,p[0]==='pack'||p[1]==='bundle'?undefined:2));
}catch(e){console.error(e.message);process.exitCode=1;}
