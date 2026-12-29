#!/usr/bin/env node
import cliPackage from '../package.json' with { type: 'json' };
import {parseArgs} from 'node:util';
import {homedir} from 'node:os';
import {basename,join,resolve} from 'node:path';
import {deviceYear} from '../lib/annual-devices.mjs';
import {DeviceError} from '../lib/device-files.mjs';
import fs from 'node:fs/promises';
import {Studio,candidateSources} from '../lib/studio.mjs';
import {collectLocalYears,listAnnualSources,localReport} from '../lib/local-annual.mjs';
import {serve} from '../lib/server.mjs';
import {runMcp} from '../lib/mcp.mjs';
import {createLocalEmbedder} from '../lib/embeddings.mjs';
import {spiderToBatch} from '../lib/spider-batch.mjs';
const { version } = cliPackage;
const help='ContextStudio '+version+'\n  xiaomoshu --help  Prepare a local WeChat yearbook export (no uploads)\n  report --devices DIR [--local [--device LABEL]] [--year YYYY] [--name NAME] [--theme ID] [--out DIR]\n  sources --local | report --local [--year YYYY] [--sources codex,kimi,opencode] [--metadata]\n  sources | status | source add ABSOLUTE_DIR [--content] | source remove EXACT_DIR\n  scan [--verify stat|digest] [--full] | search QUERY [--content] [--project PROJECT_ID] | report [--year YYYY]\n  pack QUERY [--content] [--max-bytes N] [--project PROJECT_ID]\n  memory list | memory add EVIDENCE_ID TEXT | memory remove ID\n  provider list | provider grant PROVIDER SCOPE REVISION [--content]\n  provider import JSON_FILE | provider revoke PROVIDER SCOPE\n  spider export FOLDERMAP_JSON [--provider spider] [--scope foldermap] [--scope-revision N] [--sequence N] [--no-git] [--stats]\n  spider import FOLDERMAP_JSON [--provider spider] [--scope foldermap] [--scope-revision N] [--sequence N] [--grant] [--no-git]\n  context search QUERY | context read ID | context graph ID [--depth N]\n  context bundle QUERY | context index [--embed-url URL --embed-model MODEL]\n  evolution list | evolution history PROPOSAL_ID | evolution edit JSON_FILE | evolution suggest EVIDENCE_ID | evolution propose JSON_FILE | evolution review ID REVISION approve|reject|revoke NOTE [--supersede TARGET_PROPOSAL_ID]\n  reflect run [--provider P --scope S] [--project ID] [--full] [--min-hits N]\n  reflect observations [--domain D] [--layer directive|experience] [--limit N]\n  reflect conflicts [--state open|resolved-supersede|resolved-keep|dismissed|all]\n  reflect resolve CONFLICT_ID supersede|keep-old|coexist NOTE [--revision N]\n  reflect directives [--domain D] [--content] | reflect models [--domain D] [--q QUERY] [--content]\n  reflect export OUT_DIR [--domain D]\n  Context filters: --provider PROVIDER --scope SCOPE --project PROJECT_ID --kind KIND --limit N --content\n  Semantic retrieval: --embed-url http://127.0.0.1:PORT/v1/embeddings --embed-model MODEL\n  purge | serve [--port N] [--no-auto-icons] | mcp [--allow-text] [--provider PROVIDER --scope SCOPE] [--trust-domains P:S,...] [--allowed-projects ID_OR_URI,...]\n  Global: --home ABSOLUTE_STATE_DIR. No logs are read until an authorized scan.';
async function jsonFile(file){const stat=await fs.stat(file);if(!stat.isFile()||stat.size>8*1024*1024)throw Error('JSON file must be a regular file <= 8 MiB');return JSON.parse(await fs.readFile(file,'utf8'));}
async function main(){
 // Export only reads the selected local files. No Studio state or scanner is needed.
 if(process.argv[2]==='xiaomoshu'){
   const {runXiaomoshu}=await import('../lib/xiaomoshu.mjs');
   return runXiaomoshu(process.argv.slice(3));
 }
 const {values:v,positionals:p}=parseArgs({allowPositionals:true,options:{devices:{type:'string'},device:{type:'string'},name:{type:'string'},theme:{type:'string'},out:{type:'string'},local:{type:'boolean'},sources:{type:'string'},metadata:{type:'boolean'},home:{type:'string'},year:{type:'string'},content:{type:'boolean'},project:{type:'string'},'max-bytes':{type:'string'},port:{type:'string'},'no-auto-icons':{type:'boolean'},'allow-text':{type:'boolean'},help:{type:'boolean'},version:{type:'boolean'},provider:{type:'string'},scope:{type:'string'},kind:{type:'string',multiple:true},limit:{type:'string'},depth:{type:'string'},'embed-url':{type:'string'},'embed-model':{type:'string'},state:{type:'string'},verify:{type:'string'},full:{type:'boolean'},'trust-domains':{type:'string',multiple:true},'allowed-projects':{type:'string',multiple:true},'scope-revision':{type:'string'},sequence:{type:'string'},grant:{type:'boolean'},'no-git':{type:'boolean'},stats:{type:'boolean'},'min-hits':{type:'string'},domain:{type:'string'},layer:{type:'string'},revision:{type:'string'},q:{type:'string'},supersede:{type:'string'}}});
 const studio=new Studio({home:v.home});let result;
 const arg=i=>{if(p[i]===undefined||p[i]==='')throw Error('Missing argument. See --help.');return p[i];};
 const num=k=>v[k]===undefined?undefined:Number(v[k]);
 const embedder=()=>{if((v['embed-url']===undefined)!==(v['embed-model']===undefined))throw Error('Both embedding URL and model required');return v['embed-url']?createLocalEmbedder({url:v['embed-url'],model:v['embed-model']}):undefined;};
 const opts=()=>({provider:v.provider,scope:v.scope,project:v.project,kinds:v.kind,limit:num('limit'),depth:num('depth'),includeText:v.content===true,maxBytes:num('max-bytes')});
 const scope={sources:v.sources,metadata:!!v.metadata};
 if((v.local && !['sources','report'].includes(p[0])) || (!v.local && (v.sources!==undefined||v.metadata)))throw Error('Use sources --local or report --local');
 if((v.devices!==undefined&&p[0]!=='report') || (v.devices===undefined&&['device','name','theme','out'].some(k=>v[k]!==undefined)))throw Error('Use report --devices DIR for multi-device options.');
 if(v.version||p[0]==='version')console.log(version);
 else if(v.help||!p.length)console.log(help);
 else if(p[0]==='report'&&v.devices!==undefined){
   if(p.length!==1||Object.keys(v).some(key=>!['devices','device','home','year','local','sources','out','name','theme'].includes(key)))throw Error('Use report --devices DIR [--local --device LABEL] [--year YYYY] [--out DIR]');
   const year=Number(v.year??new Date().getFullYear());
   const {ALLOWED_THEME_IDS}=await import('../lib/wrapped-bridge.mjs');
   if(v.out===''||!ALLOWED_THEME_IDS.includes(v.theme??'toybox'))throw Error('Check --out and --theme.');
   try{
     const {book,coverage,localId}=await deviceYear({directory:v.devices,year,local:!!v.local,device:v.device,sources:v.sources});
     const {renderDeviceBook}=await import('../lib/device-book.mjs');
     const pages=renderDeviceBook(book,{theme:v.theme,name:v.name});
     const parent=resolve(v.out??join(homedir(),'Downloads'));
     await fs.mkdir(parent,{recursive:true,mode:0o700});
     const output=await fs.mkdtemp(join(parent,'ContextStudio-'+year+'-'));
     const site=join(output,'site');
     await fs.mkdir(site,{mode:0o700});
     const save=(file,data)=>fs.writeFile(join(site,file),data,{flag:'wx',mode:0o600});
     for(const [file,data] of pages)await save(file,data);
     await save('.nojekyll','');
     result={year,timeZone:book.timeZone,devices:book.devices.length,sessions:book.combined.sessions,
       days:book.combined.daily.filter(Boolean).length,compare:book.compare,coverage,
       ...(localId?{snapshot:localId+'.csdevice'}:{}),output:join(basename(output),'site','index.html')};
   }catch(e){
     if(e instanceof DeviceError)throw e;
     throw Error('Unable to build the multi-device yearbook. Check input and output folders.');
   }
 }
 else if(p[0]==='sources')result=v.local?listAnnualSources(scope):await candidateSources();
 else if(p[0]==='report' && v.local){
   if(v.year!==undefined && !/^20\d{2}$/.test(v.year)) throw Error('Expected a year between 2000 and 2099');
   const scan=await collectLocalYears(scope).catch(()=>{throw Error('Could not scan local records. Check sources --local.');});
   result={...localReport(scan,v.year),coverage:scan.coverage};
 }
 else if(p[0]==='status')result=await studio.status();
 else if(p[0]==='source'&&p[1]==='add')result=await studio.add(arg(2),{content:v.content===true});
 else if(p[0]==='source'&&p[1]==='remove')result=await studio.remove(arg(2));
 else if(p[0]==='scan')result=await studio.scan({verify:v.verify,full:v.full===true});
 else if(p[0]==='search')result=await studio.query(arg(1),{includeText:v.content===true,project:v.project,limit:num('limit')});
 else if(p[0]==='report')result=await studio.report({year:v.year});
 else if(p[0]==='pack')result=await studio.pack(arg(1),{includeText:v.content===true,project:v.project,maxBytes:num('max-bytes')});
 else if(p[0]==='memory'&&p[1]==='list')result=await studio.memories();
 else if(p[0]==='memory'&&p[1]==='add')result=await studio.memoryAdd({evidence:arg(2),text:arg(3)});
 else if(p[0]==='memory'&&p[1]==='remove')result=await studio.memoryRemove(arg(2));
 else if(p[0]==='provider'&&p[1]==='list')result=await studio.providerList();
 else if(p[0]==='provider'&&p[1]==='grant')result=await studio.providerGrant({provider:arg(2),scope:arg(3),scopeRevision:Number(arg(4)),content:v.content===true});
 else if(p[0]==='provider'&&p[1]==='import')result=await studio.providerImport(await jsonFile(arg(2)));
 else if(p[0]==='provider'&&p[1]==='revoke')result=await studio.providerRevoke(arg(2),arg(3));
 else if(p[0]==='spider'&&p[1]==='export'){
  const exported=spiderToBatch(arg(2),{provider:v.provider||'spider',scope:v.scope||'foldermap',scopeRevision:num('scope-revision')??1,sequence:num('sequence')??1,git:v['no-git']!==true});
  result=v.stats===true?exported:exported.batch;
 }
 else if(p[0]==='spider'&&p[1]==='import'){
  const provider=v.provider||'spider',scope=v.scope||'foldermap',scopeRevision=num('scope-revision')??1,sequence=num('sequence')??1;
  const exported=spiderToBatch(arg(2),{provider,scope,scopeRevision,sequence,git:v['no-git']!==true});
  if(v.grant===true)await studio.providerGrant({provider,scope,scopeRevision,content:false});
  const imported=await studio.providerImport(exported.batch);
  result={...imported,stats:exported.stats};
 }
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
 else if(p[0]==='evolution'&&p[1]==='review')result=await studio.contextReview({id:arg(2),expectedRevision:Number(arg(3)),action:arg(4),note:arg(5),...(v.supersede!==undefined?{supersedesProposalId:v.supersede}:{})});
 else if(p[0]==='reflect'&&p[1]==='run')result=await studio.reflectConsolidate({provider:v.provider,scope:v.scope,project:v.project,full:v.full===true,...(v['min-hits']!==undefined?{minHits:num('min-hits')}:{})});
 else if(p[0]==='reflect'&&p[1]==='observations')result=await studio.reflectObservations({provider:v.provider,scope:v.scope,project:v.project,domain:v.domain,layer:v.layer,state:v.state,...(v['min-hits']!==undefined?{minHits:num('min-hits')}:{}),limit:num('limit')});
 else if(p[0]==='reflect'&&p[1]==='conflicts')result=await studio.reflectConflicts({provider:v.provider,scope:v.scope,project:v.project,state:v.state,limit:num('limit')});
 else if(p[0]==='reflect'&&p[1]==='resolve')result=await studio.reflectResolveConflict({id:arg(2),action:arg(3),note:arg(4),...(v.revision!==undefined?{expectedProposalRevision:num('revision')}:{})});
 else if(p[0]==='reflect'&&p[1]==='directives')result=await studio.reflectDirectives({provider:v.provider,scope:v.scope,project:v.project,domain:v.domain,limit:num('limit'),includeText:v.content===true});
 else if(p[0]==='reflect'&&p[1]==='models')result=await studio.reflectMentalModels({provider:v.provider,scope:v.scope,project:v.project,domain:v.domain,q:v.q,limit:num('limit'),includeText:v.content===true});
 else if(p[0]==='reflect'&&p[1]==='export')result=await studio.reflectExportDirectives(arg(2),{provider:v.provider,scope:v.scope,project:v.project,domain:v.domain,limit:num('limit')});
 else if(p[0]==='purge')result=await studio.purge();
 else if(p[0]==='serve'){const {url}=await serve(studio,{port:num('port'),embedder:embedder(),autoIcons:!v['no-auto-icons']});console.log(url);}
 else if(p[0]==='mcp')await runMcp(studio,{allowText:v['allow-text']===true,provider:v.provider,scope:v.scope,trustDomains:v['trust-domains'],allowedProjects:v['allowed-projects'],embedder:embedder()});
 else throw Error('Unknown command. See --help.');
 if(result!==undefined)console.log(JSON.stringify(result,null,p[0]==='pack'||p[1]==='bundle'?undefined:2));
}
try{await main();}catch(e){console.error(e.message);process.exitCode=1;}
