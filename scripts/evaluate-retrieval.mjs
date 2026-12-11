import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {performance} from 'node:perf_hooks';
import {Studio} from '../packages/cli/lib/studio.mjs';
import {createLocalEmbedder} from '../packages/cli/lib/embeddings.mjs';

const {values:v}=parseArgs({options:{baseline:{type:'string'},'embed-url':{type:'string'},'embed-model':{type:'string'},fixture:{type:'string'}}});
if((v['embed-url']===undefined)!==(v['embed-model']===undefined))throw Error('Both embedding URL and model required');
const corpus=JSON.parse(await fs.readFile(v.fixture||fileURLToPath(new URL('../fixtures/retrieval-corpus.json',import.meta.url)),'utf8'));
if(corpus.schema!=='context.eval/1')throw Error('Unsupported evaluation fixture');
const base=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'ctx-eval-'));
const avg=x=>x.reduce((a,b)=>a+b,0)/x.length;
const round=x=>Number(x.toFixed(4));
function metrics(ids,rel){
 const keys=Object.keys(rel),grades=ids.map(x=>rel[x]||0);
 const dcg=g=>g.reduce((n,x,i)=>n+(Math.pow(2,x)-1)/Math.log2(i+2),0);
 const rank=grades.findIndex(x=>x>0);
 return {recall5:ids.slice(0,5).filter(x=>rel[x]>0).length/keys.length,mrr10:rank<0?0:1/(rank+1),ndcg10:dcg(grades)/dcg(Object.values(rel).sort((a,b)=>b-a).slice(0,10)),hit1:grades[0]>0?1:0};
}
async function run(label,Class,embedder){
 const s=new Class({home:path.join(base,label)});
 await s.providerGrant({provider:'fixture',scope:'evaluation',scopeRevision:1,content:true});
 await s.providerImport({schema:'context.batch/1',provider:'fixture',scope:'evaluation',scopeRevision:1,sequence:1,mode:'snapshot',nodes:corpus.documents.map(d=>({kind:'Knowledge',id:d.id,title:d.title,body:d.body,visibility:'content'})),edges:[]});
 if(embedder)await s.contextIndex(embedder,{provider:'fixture',scope:'evaluation',includeText:true,limit:5000});
 const rows=[];
 for(const q of corpus.queries){
  const t=performance.now(),r=await s.contextSearch(q.q,{provider:'fixture',scope:'evaluation',includeText:true,kinds:['Knowledge'],limit:10,expandGraph:false,embedder});
  const ids=r.hits.map(h=>h.node.locator.nativeId),m=metrics(ids,q.relevant);
  rows.push({query:q.q,top3:ids.slice(0,3),...m,ms:round(performance.now()-t),semantic:r.coverage.semantic.status});
 }
 return {label,queries:rows.length,documents:corpus.documents.length,recallAt5:round(avg(rows.map(r=>r.recall5))),mrrAt10:round(avg(rows.map(r=>r.mrr10))),ndcgAt10:round(avg(rows.map(r=>r.ndcg10))),hitAt1:round(avg(rows.map(r=>r.hit1))),zeroResults:rows.filter(r=>!r.top3.length).length,medianMs:round(rows.map(r=>r.ms).sort((a,b)=>a-b)[Math.floor(rows.length/2)]),rows};
}
try{
 const results=[];
 if(v.baseline){const {Studio:Old}=await import(pathToFileURL(path.resolve(v.baseline,'studio.mjs')).href);results.push(await run('alpha2-baseline',Old));}
 results.push(await run('alpha3-lexical',Studio));
 if(v['embed-url'])results.push(await run('alpha3-hybrid',Studio,createLocalEmbedder({url:v['embed-url'],model:v['embed-model']})));
 console.log(JSON.stringify({schema:'context.eval.result/1',fixture:'hand-authored synthetic engineering queries; not an independent generalization benchmark',results},null,2));
}finally{await fs.rm(base,{recursive:true,force:true});}
