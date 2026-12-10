import {randomUUID} from 'node:crypto';
import {NODE_KINDS,PROPOSAL_KINDS,sha,identity,edgeIdentity,normalizeBatch,scopeName,revision,str,stamp,validRelation,exact} from './context-protocol.mjs';
import {vector,cosine} from './embeddings.mjs';

const LOCAL={provider:'local',scope:'personal'};
const MAX_CANDIDATES=1000;
const idFor=(p,s,k,id)=>identity(p,s,{kind:k,id});
const now=()=>new Date().toISOString();
const localStamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?stamp(v):null;
const limitOf=(n,d=20,max=100)=>{if(n===undefined)return d;if(!Number.isSafeInteger(n)||n<1||n>max)throw Error('Invalid limit');return n;};
const isHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function requireHash(v){if(!isHash(v))throw Error('Invalid context ID');return v;}
function transaction(db,fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}

export function initContext(db){
 db.exec(
 'CREATE TABLE IF NOT EXISTS ctx_grants(provider TEXT NOT NULL,scope TEXT NOT NULL,scope_revision INTEGER NOT NULL,content INTEGER NOT NULL,last_sequence INTEGER NOT NULL DEFAULT 0,batch_digest TEXT,PRIMARY KEY(provider,scope));'+
 'CREATE TABLE IF NOT EXISTS ctx_nodes(id TEXT PRIMARY KEY,provider TEXT NOT NULL,scope TEXT NOT NULL,kind TEXT NOT NULL,native_id TEXT NOT NULL,title TEXT NOT NULL,body TEXT,visibility TEXT NOT NULL,project_ref TEXT,occurred_at TEXT,status TEXT,locator TEXT NOT NULL,digest TEXT NOT NULL,origin TEXT NOT NULL,generation TEXT NOT NULL,input_id TEXT);'+
 'CREATE INDEX IF NOT EXISTS ctx_nodes_scope ON ctx_nodes(provider,scope,origin,generation); CREATE INDEX IF NOT EXISTS ctx_nodes_project ON ctx_nodes(project_ref,kind);'+
 'CREATE TABLE IF NOT EXISTS ctx_edges(id TEXT PRIMARY KEY,provider TEXT NOT NULL,scope TEXT NOT NULL,from_id TEXT NOT NULL REFERENCES ctx_nodes(id) ON DELETE CASCADE,to_id TEXT NOT NULL REFERENCES ctx_nodes(id) ON DELETE CASCADE,relation TEXT NOT NULL,evidence_id TEXT REFERENCES ctx_nodes(id) ON DELETE CASCADE,provenance TEXT NOT NULL,origin TEXT NOT NULL,generation TEXT NOT NULL);'+
 'CREATE INDEX IF NOT EXISTS ctx_edges_from ON ctx_edges(from_id);CREATE INDEX IF NOT EXISTS ctx_edges_to ON ctx_edges(to_id);'+
 'CREATE VIRTUAL TABLE IF NOT EXISTS ctx_fts USING fts5(id UNINDEXED,title,body,tokenize="trigram");'+
 'CREATE TABLE IF NOT EXISTS ctx_vectors(node_id TEXT NOT NULL REFERENCES ctx_nodes(id) ON DELETE CASCADE,model_key TEXT NOT NULL,channel TEXT NOT NULL,digest TEXT NOT NULL,vector TEXT NOT NULL,PRIMARY KEY(node_id,model_key,channel));'+
 'CREATE TABLE IF NOT EXISTS ctx_proposals(id TEXT PRIMARY KEY,provider TEXT NOT NULL,scope TEXT NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,project_ref TEXT,evidence TEXT NOT NULL,state TEXT NOT NULL,revision INTEGER NOT NULL,created_at TEXT NOT NULL,reviewed_at TEXT,review_note TEXT);'+
 'CREATE TABLE IF NOT EXISTS ctx_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);'+
 'CREATE TRIGGER IF NOT EXISTS ctx_node_delete AFTER DELETE ON ctx_nodes BEGIN DELETE FROM ctx_fts WHERE id=old.id; END;'
 );
}
function rawNode(db,id){return db.prepare('SELECT n.*,COALESCE(n.body,i.text) AS effective_body FROM ctx_nodes n LEFT JOIN inputs i ON n.input_id=i.id WHERE n.id=?').get(id);}
function putNode(db,p,s,n,generation,{origin='source',inputId=null,indexBody=n.body}={}){
 const id=idFor(p,s,n.kind,n.id),projectRef=n.projectId==null?null:idFor(p,s,'Project',n.projectId);
 const digest=sha([n,inputId,indexBody]);
 const prev=db.prepare('SELECT digest,origin FROM ctx_nodes WHERE id=?').get(id);
 if(prev&&prev.origin!==origin)throw Error('Entity origin collision');
 if(prev&&prev.digest===digest){db.prepare('UPDATE ctx_nodes SET generation=? WHERE id=?').run(generation,id);return id;}
 db.prepare('INSERT INTO ctx_nodes VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,body=excluded.body,visibility=excluded.visibility,project_ref=excluded.project_ref,occurred_at=excluded.occurred_at,status=excluded.status,locator=excluded.locator,digest=excluded.digest,generation=excluded.generation,input_id=excluded.input_id').run(id,p,s,n.kind,n.id,n.title,n.body??null,n.visibility,projectRef,n.occurredAt??null,n.status??null,JSON.stringify(n.locator||{}),digest,origin,generation,inputId);
 db.prepare('DELETE FROM ctx_fts WHERE id=?').run(id);db.prepare('INSERT INTO ctx_fts VALUES(?,?,?)').run(id,n.title,indexBody??'');
 db.prepare('DELETE FROM ctx_vectors WHERE node_id=?').run(id);
 return id;
}
function putEdge(db,p,s,e,generation,origin='source'){
 const from=identity(p,s,e.from),to=identity(p,s,e.to),ev=e.evidence?identity(p,s,e.evidence):null;
 if(!validRelation(e.relation,e.from.kind,e.to.kind)||from===to)throw Error('Invalid typed relationship');
 for(const id of [from,to,...(ev?[ev]:[])]){const row=rawNode(db,id);if(!row||row.provider!==p||row.scope!==s||(origin==='source'&&row.origin!=='source'))throw Error('Relationship references missing or unauthorized entity');}
 const id=edgeIdentity(p,s,e);
 db.prepare('INSERT INTO ctx_edges VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET evidence_id=excluded.evidence_id,provenance=excluded.provenance,generation=excluded.generation').run(id,p,s,from,to,e.relation,ev,e.provenance??'source-record',origin,generation);
}
function clearScope(db,p,s){
 db.prepare('DELETE FROM ctx_proposals WHERE provider=? AND scope=?').run(p,s);
 db.prepare('DELETE FROM ctx_nodes WHERE provider=? AND scope=?').run(p,s);
}
function evidenceValid(db,items){return items.every(item=>{const row=rawNode(db,item.id);return row&&row.digest===item.digest&&row.origin==='source';});}
function refreshProposals(db,p,s){
 const proposals=db.prepare("SELECT * FROM ctx_proposals WHERE provider=? AND scope=? AND state IN ('pending','approved')").all(p,s);
 for(const prop of proposals){
  if(evidenceValid(db,JSON.parse(prop.evidence)))continue;
  db.prepare("UPDATE ctx_proposals SET state='stale',revision=revision+1,reviewed_at=? WHERE id=?").run(now(),prop.id);
  db.prepare('DELETE FROM ctx_nodes WHERE id=?').run(idFor(p,s,prop.kind,'proposal:'+prop.id));
 }
}
function finishSourceGraph(db,p,s,generation,{snapshot=false}={}){
 if(snapshot){
  db.prepare("DELETE FROM ctx_edges WHERE provider=? AND scope=? AND origin='source' AND generation<>?").run(p,s,generation);
  db.prepare("DELETE FROM ctx_nodes WHERE provider=? AND scope=? AND origin='source' AND generation<>?").run(p,s,generation);
 }
 const broken=db.prepare("SELECT n.id FROM ctx_nodes n LEFT JOIN ctx_nodes p ON p.id=n.project_ref WHERE n.provider=? AND n.scope=? AND n.origin='source' AND n.project_ref IS NOT NULL AND (p.id IS NULL OR p.kind<>'Project' OR p.provider<>n.provider OR p.scope<>n.scope OR p.origin<>'source') LIMIT 1").get(p,s);
 if(broken)throw Error('Entity references missing project');
 refreshProposals(db,p,s);
}
export function assertScopeRevision(db,opts){
 if(opts.scopeRevision===undefined)return;
 if(opts.provider===undefined||opts.scope===undefined||opts.provider==='local')throw Error('External provider scope required for a revision check');
 const g=scopeGrant(db,scopeName(opts.provider,'provider'),scopeName(opts.scope));
 if(g.scope_revision!==revision(opts.scopeRevision))throw Error('Provider authorization revision changed');
 if(opts.includeText===true&&!g.content)throw Error('Provider content not authorized');
}
function scopeFilter(opts,alias='n'){
 const provider=opts.provider,scope=opts.scope;
 if((provider===undefined)!==(scope===undefined))throw Error('Provider and scope must be supplied together');
 if(provider===undefined)return {sql:'1=1',args:[]};
 return {sql:alias+'.provider=? AND '+alias+'.scope=?',args:[scopeName(provider,'provider'),scopeName(scope)]};
}
function visible(row,opts){return row&&(opts.includeText===true||row.visibility==='metadata')&&(opts.provider===undefined||(row.provider===opts.provider&&row.scope===opts.scope));}
function publicNode(row,{includeText=false}={}){
 const out={id:row.id,kind:row.kind,title:row.title,provider:row.provider,scope:row.scope,projectId:row.project_ref,occurredAt:row.occurred_at,status:row.status,origin:row.origin,...(includeText?{digest:row.digest}:{}),locator:{nativeId:row.native_id,...JSON.parse(row.locator)}};
 if(includeText&&row.effective_body!=null)out.body=row.effective_body.slice(0,8000);
 return out;
}
function scopeGrant(db,p,s){
 const g=db.prepare('SELECT * FROM ctx_grants WHERE provider=? AND scope=?').get(p,s);
 if(!g)throw Error('Provider scope not authorized');
 return g;
}
export function grants(db){return db.prepare('SELECT provider,scope,scope_revision AS scopeRevision,content,last_sequence AS lastSequence FROM ctx_grants ORDER BY provider,scope').all().map(g=>({...g,content:!!g.content}));}
export function grant(db,{provider,scope,scopeRevision,content=false}){
 provider=scopeName(provider,'provider');scope=scopeName(scope);revision(scopeRevision);
 if(provider==='local'||typeof content!=='boolean')throw Error('Invalid provider grant');
 return transaction(db,()=>{
  const old=db.prepare('SELECT * FROM ctx_grants WHERE provider=? AND scope=?').get(provider,scope);
  if(old&&scopeRevision<old.scope_revision)throw Error('Scope revision cannot go backwards');
  if(old&&scopeRevision===old.scope_revision&&old.content===Number(content))return {unchanged:true,...old};
  if(old)clearScope(db,provider,scope);
  db.prepare('INSERT OR REPLACE INTO ctx_grants(provider,scope,scope_revision,content,last_sequence,batch_digest) VALUES(?,?,?,?,0,NULL)').run(provider,scope,scopeRevision,Number(content));
  return {provider,scope,scopeRevision,content,reset:!!old};
 });
}
export function revoke(db,provider,scope){
 provider=scopeName(provider,'provider');scope=scopeName(scope);
 return transaction(db,()=>{scopeGrant(db,provider,scope);clearScope(db,provider,scope);db.prepare('DELETE FROM ctx_grants WHERE provider=? AND scope=?').run(provider,scope);return {revoked:true,provider,scope};});
}
export function ingest(db,raw){
 const b=normalizeBatch(raw),p=b.provider,s=b.scope,hash=sha(b);
 if(Buffer.byteLength(JSON.stringify(b))>8*1024*1024)throw Error('Batch exceeds 8 MiB');
 return transaction(db,()=>{
  const g=scopeGrant(db,p,s);
  if(g.scope_revision!==b.scopeRevision)throw Error('Scope revision mismatch; refresh authorization explicitly');
  if(!g.content&&b.nodes.some(n=>n.visibility==='content'||n.body!==null))throw Error('Provider grant does not allow content');
  if(b.sequence===g.last_sequence){if(hash!==g.batch_digest)throw Error('Sequence conflict');return {duplicate:true,sequence:b.sequence};}
  if(b.sequence<g.last_sequence)throw Error('Stale batch');
  if(b.mode==='delta'&&(!g.last_sequence||b.sequence!==g.last_sequence+1))throw Error('Delta gap; authoritative snapshot required');
  if(b.mode==='snapshot'){
   const included=new Set(b.nodes.map(n=>idFor(p,s,n.kind,n.id)));
   for(const e of b.edges)for(const r of [e.from,e.to,...(e.evidence?[e.evidence]:[])])if(!included.has(identity(p,s,r)))throw Error('Snapshot relationship references entity outside snapshot');
  }
  const gen='batch:'+b.sequence;
  for(const e of b.removeEdges)db.prepare("DELETE FROM ctx_edges WHERE id=? AND origin='source'").run(edgeIdentity(p,s,e));
  for(const n of b.removeNodes)db.prepare("DELETE FROM ctx_nodes WHERE id=? AND origin='source'").run(identity(p,s,n));
  for(const n of b.nodes)putNode(db,p,s,n,gen);
  for(const e of b.edges)putEdge(db,p,s,e,gen);
  finishSourceGraph(db,p,s,gen,{snapshot:b.mode==='snapshot'});
  db.prepare('UPDATE ctx_grants SET last_sequence=?,batch_digest=? WHERE provider=? AND scope=?').run(b.sequence,hash,p,s);
  return {provider:p,scope:s,sequence:b.sequence,nodes:b.nodes.length,edges:b.edges.length,mode:b.mode,duplicate:false};
 });
}
export function clearLocal(db){clearScope(db,LOCAL.provider,LOCAL.scope);db.prepare("DELETE FROM ctx_meta WHERE key='local-ready'").run();}
export function syncLocal(db,origins=new Map()){
 const p=LOCAL.provider,s=LOCAL.scope,generation=randomUUID(),projects=new Map();
 const rows=db.prepare('SELECT * FROM sessions ORDER BY id').all();
 const mk=(kind,id,title,projectId=null,extra={})=>({kind,id,title,projectId,body:null,visibility:'metadata',occurredAt:null,status:null,locator:{},...extra});
 for(const r of rows){
  if(!projects.has(r.project_id))projects.set(r.project_id,r.project);
  const o=origins.get(r.id)||{},locator=o.nativeId?{sourceRef:o.nativeId}:undefined;
  putNode(db,p,s,mk('Session',r.id,r.project+' · '+r.source,r.project_id,{occurredAt:localStamp(r.last_at),locator:locator||{}}),generation);
 }
 for(const [pid,title] of projects)putNode(db,p,s,mk('Project',pid,title),generation);
 for(const r of rows)putEdge(db,p,s,{from:{kind:'Project',id:r.project_id},to:{kind:'Session',id:r.id},relation:'project_has_session',provenance:'source-record'},generation);
 for(const i of db.prepare('SELECT i.id,i.session_id,i.text,s.project_id,s.last_at FROM inputs i JOIN sessions s ON s.id=i.session_id ORDER BY i.id').iterate()){
  const o=origins.get(i.session_id)||{},loc=o.inputs?.get(i.id);
  putNode(db,p,s,mk('Evidence',i.id,'User input',i.project_id,{visibility:'content',occurredAt:localStamp(i.last_at),locator:{...(o.nativeId?{sourceRef:o.nativeId}:{}),...(loc===undefined?{}:{offset:loc})}}),generation,{inputId:i.id,indexBody:i.text});
  putEdge(db,p,s,{from:{kind:'Session',id:i.session_id},to:{kind:'Evidence',id:i.id},relation:'session_has_evidence',provenance:'source-record'},generation);
 }
 finishSourceGraph(db,p,s,generation,{snapshot:true});
 db.prepare("INSERT OR REPLACE INTO ctx_meta VALUES('local-ready','1')").run();
}
export function ensureLocal(db){if(!db.prepare("SELECT value FROM ctx_meta WHERE key='local-ready'").get())transaction(db,()=>syncLocal(db));}
export function read(db,id,opts={}){
 assertScopeRevision(db,opts);scopeFilter(opts);
 const row=rawNode(db,requireHash(id));if(!visible(row,opts))throw Error('Context not found or unauthorized');
 return publicNode(row,opts);
}
function filter(opts,alias='n'){
 const s=scopeFilter(opts,alias),args=[...s.args];
 let sql=s.sql;
 if(opts.includeText!==true)sql+=' AND '+alias+".visibility='metadata'";
 if(opts.project!==undefined){requireHash(opts.project);sql+=' AND ('+alias+'.project_ref=? OR ('+alias+".kind='Project' AND ("+alias+'.id=? OR '+alias+'.native_id=?)) OR '+alias+'.project_ref IN (SELECT id FROM ctx_nodes WHERE kind=\'Project\' AND provider=\'local\' AND native_id=?))';args.push(opts.project,opts.project,opts.project,opts.project);}
 if(opts.kinds!==undefined){if(!Array.isArray(opts.kinds)||!opts.kinds.length||opts.kinds.some(k=>!NODE_KINDS.includes(k)))throw Error('Invalid node kinds');sql+=' AND '+alias+'.kind IN ('+opts.kinds.map(()=>'?').join(',')+')';args.push(...opts.kinds);}
 return {sql,args};
}
function lexTerms(q){return [...new Set(q.toLowerCase().match(/[\p{L}\p{N}_-]+/gu)||[])].slice(0,12);}
function ftsQuote(t){return '"'+t.replaceAll('"','""')+'"';}
function textFor(row,full){return full?row.title+'\n'+(row.effective_body||''):row.title;}
function lexical(db,q,opts,f){
 const terms=lexTerms(q),long=terms.filter(t=>Array.from(t).length>=3),short=terms.filter(t=>Array.from(t).length<3);
 const include=opts.includeText===true;
 const candidates=new Map();
 const select='SELECT n.*,COALESCE(n.body,i.text) AS effective_body FROM ctx_nodes n LEFT JOIN inputs i ON n.input_id=i.id ';
 if(!q.trim())return db.prepare(select+'WHERE '+f.sql+' ORDER BY n.occurred_at DESC,n.id LIMIT ?').all(...f.args,MAX_CANDIDATES);
 if(long.length){
  const match=(include?'':'title : ')+'('+long.map(ftsQuote).join(' OR ')+')';
  for(const row of db.prepare('SELECT n.*,COALESCE(n.body,i.text) AS effective_body FROM ctx_fts JOIN ctx_nodes n ON n.id=ctx_fts.id LEFT JOIN inputs i ON n.input_id=i.id WHERE ctx_fts MATCH ? AND '+f.sql+' ORDER BY bm25(ctx_fts,0,3,1),n.id LIMIT ?').all(match,...f.args,MAX_CANDIDATES))candidates.set(row.id,row);
 }
 const literals=[q.toLowerCase(),...short].filter(Boolean);
 for(const term of [...new Set(literals)]){
  const col=include?"lower(n.title || ' ' || COALESCE(n.body,i.text,''))":'lower(n.title)';
  for(const row of db.prepare(select+'WHERE '+f.sql+' AND instr('+col+',?)>0 ORDER BY n.occurred_at DESC,n.id LIMIT ?').all(...f.args,term,MAX_CANDIDATES))candidates.set(row.id,row);
 }
 const score=row=>{const title=row.title.toLowerCase(),body=include?(row.effective_body||'').toLowerCase():'';
  let result=title.includes(q.toLowerCase())?8:body.includes(q.toLowerCase())?5:0;
  for(const t of terms)result+=title.includes(t)?3:body.includes(t)?1:0;
  return result;
 };
 return [...candidates.values()].sort((a,b)=>score(b)-score(a)||String(b.occurred_at||'').localeCompare(String(a.occurred_at||''))||a.id.localeCompare(b.id)).slice(0,MAX_CANDIDATES);
}
function neighborRows(db,id,opts,max=100){
 const query="SELECT e.* FROM ctx_edges e JOIN ctx_nodes a ON a.id=e.from_id JOIN ctx_nodes b ON b.id=e.to_id LEFT JOIN ctx_nodes p ON p.id=e.evidence_id WHERE (e.from_id=? OR e.to_id=?)"+(opts.includeText===true?'':" AND a.visibility='metadata' AND b.visibility='metadata' AND (e.evidence_id IS NULL OR p.visibility='metadata')")+' ORDER BY e.id LIMIT ?';
 const rows=db.prepare(query).all(id,id,max+1),result=[];
 for(const e of rows){
  const a=rawNode(db,e.from_id),b=rawNode(db,e.to_id),proof=e.evidence_id?rawNode(db,e.evidence_id):null;
  if(!visible(a,opts)||!visible(b,opts)||(e.evidence_id&&!visible(proof,opts)))continue;
  result.push({edge:{id:e.id,from:e.from_id,to:e.to_id,relation:e.relation,provenance:e.provenance,evidenceId:e.evidence_id},node:e.from_id===id?b:a});
 }
 return {rows:result.slice(0,max),truncated:rows.length>max};
}
export function graph(db,id,opts={}){
 assertScopeRevision(db,opts);scopeFilter(opts);id=requireHash(id);
 const root=rawNode(db,id);if(!visible(root,opts))throw Error('Context not found or unauthorized');
 const depth=opts.depth===undefined?1:opts.depth;
 if(!Number.isSafeInteger(depth)||depth<0||depth>3)throw Error('Invalid graph depth');
 const max=limitOf(opts.limit,60,200),nodes=new Map([[id,root]]),edges=new Map(),queue=[[id,0]];let truncated=false;
 for(let i=0;i<queue.length;i++){
  const [current,d]=queue[i];if(d>=depth)continue;
  const near=neighborRows(db,current,opts,max);truncated||=near.truncated;
  for(const x of near.rows){if(!nodes.has(x.node.id)){if(nodes.size>=max){truncated=true;continue;}nodes.set(x.node.id,x.node);queue.push([x.node.id,d+1]);}if(edges.size>=max*3&&!edges.has(x.edge.id)){truncated=true;continue;}edges.set(x.edge.id,x.edge);}
 }
 return {root:id,nodes:[...nodes.values()].map(n=>publicNode(n,opts)),edges:[...edges.values()],truncated};
}
export async function indexEmbeddings(db,embedder,opts={}){
 if(!embedder||typeof embedder.embed!=='function'||!isHash(embedder.key))throw Error('Explicit embedding provider required');
 assertScopeRevision(db,opts);const f=filter(opts),channel=opts.includeText===true?'full':'metadata',limit=limitOf(opts.limit,500,5000);
 const count=db.prepare('SELECT COUNT(*) AS n FROM ctx_nodes n WHERE '+f.sql).get(...f.args).n;
 const rows=db.prepare('SELECT n.*,COALESCE(n.body,i.text) AS effective_body FROM ctx_nodes n LEFT JOIN inputs i ON n.input_id=i.id LEFT JOIN ctx_vectors v ON v.node_id=n.id AND v.model_key=? AND v.channel=? AND v.digest=n.digest WHERE '+f.sql+' AND v.node_id IS NULL ORDER BY n.id LIMIT ?').all(embedder.key,channel,...f.args,limit);
 const prior=db.prepare('SELECT vector FROM ctx_vectors WHERE model_key=? AND channel=? LIMIT 1').get(embedder.key,channel);
 let dimension=prior?JSON.parse(prior.vector).length:null,written=0;
 for(let i=0;i<rows.length;i+=16){
  const batch=rows.slice(i,i+16),vectors=await embedder.embed(batch.map(r=>textFor(r,opts.includeText===true).slice(0,16000)));
  if(!Array.isArray(vectors)||vectors.length!==batch.length)throw Error('Embedding count mismatch');
  const normalized=vectors.map(vector);dimension??=normalized[0].length;
  if(normalized.some(v=>v.length!==dimension))throw Error('Embedding dimensions changed; use a new model identity');
  transaction(db,()=>{for(let j=0;j<batch.length;j++){const n=batch[j];db.prepare('INSERT OR REPLACE INTO ctx_vectors VALUES(?,?,?,?,?)').run(n.id,embedder.key,channel,n.digest,JSON.stringify(normalized[j]));written++;}});
 }
 const indexed=db.prepare('SELECT COUNT(*) AS n FROM ctx_nodes n JOIN ctx_vectors v ON v.node_id=n.id AND v.digest=n.digest WHERE v.model_key=? AND v.channel=? AND '+f.sql).get(embedder.key,channel,...f.args).n;
 return {model:embedder.model,channel,eligible:count,indexed,written,complete:indexed===count};
}
export async function search(db,q,opts={}){
 assertScopeRevision(db,opts);q=str(q,1000,'query',{empty:true}).trim();
 const limit=limitOf(opts.limit),f=filter(opts),lex=lexical(db,q,opts,f),rank=new Map();
 const eligible=db.prepare('SELECT COUNT(*) AS n FROM ctx_nodes n WHERE '+f.sql).get(...f.args).n;
 function add(row,channel,position,weight=1){const r=rank.get(row.id)||{row,score:0,channels:[]};if(!r.channels.includes(channel)){r.channels.push(channel);r.score+=weight/(60+position+1);}rank.set(row.id,r);}
 lex.forEach((row,i)=>add(row,'lexical',i));
 let semantic={status:'disabled',eligible,indexed:0};
 if(opts.embedder&&q){
  const emb=opts.embedder;
  if(!isHash(emb.key)||typeof emb.embed!=='function')throw Error('Invalid embedding provider');
  const channel=opts.includeText===true?'full':'metadata';
  const base=' FROM ctx_nodes n JOIN ctx_vectors v ON v.node_id=n.id AND v.digest=n.digest LEFT JOIN inputs i ON n.input_id=i.id WHERE v.model_key=? AND v.channel=? AND '+f.sql;
  const indexed=db.prepare('SELECT COUNT(*) AS n'+base).get(emb.key,channel,...f.args).n;
  semantic={status:indexed?'used':'not-indexed',eligible,indexed,model:emb.model};
  if(indexed){
   try{
    const [qv]=await emb.embed([q]),v=vector(qv);
    const rows=db.prepare('SELECT n.*,COALESCE(n.body,i.text) AS effective_body,v.vector'+base+' ORDER BY n.id LIMIT 10000').all(emb.key,channel,...f.args);
    const scores=rows.map(row=>({row,similarity:cosine(v,JSON.parse(row.vector))})).filter(r=>r.similarity!==null&&r.similarity>0).sort((a,b)=>b.similarity-a.similarity||a.row.id.localeCompare(b.row.id));
    if(rows.some(row=>JSON.parse(row.vector).length!==v.length))throw Error('Embedding dimensions changed');
    scores.slice(0,MAX_CANDIDATES).forEach((r,i)=>add(r.row,'semantic',i));semantic.partial=indexed!==eligible||indexed>10000;
   }catch{semantic.status='unavailable';}
  }
 }
 const sorted=()=>[...rank.values()].sort((a,b)=>b.score-a.score||a.row.id.localeCompare(b.row.id));
 if(opts.expandGraph!==false&&q){const seed=sorted().slice(0,5);for(const [i,r] of seed.entries())for(const n of neighborRows(db,r.row.id,opts,30).rows){
   if(opts.kinds&&!opts.kinds.includes(n.node.kind))continue;
   if(opts.project&&!(n.node.project_ref===opts.project||n.node.id===opts.project||n.node.native_id===opts.project||rawNode(db,n.node.project_ref||'')?.native_id===opts.project))continue;
   add(n.node,'graph',i,0.35);
 }}
 return {query:q,hits:sorted().slice(0,limit).map(r=>({node:publicNode(r.row,opts),score:Number(r.score.toFixed(8)),channels:r.channels,relations:neighborRows(db,r.row.id,opts,8).rows.map(x=>x.edge)})),coverage:{eligible,lexicalCandidates:lex.length,lexicalPartial:lex.length>=MAX_CANDIDATES,semantic}};
}
function proposalView(p){return {...p,evidence:JSON.parse(p.evidence)};}
export function propose(db,raw){
 exact(raw,['kind','title','body','evidenceIds'],'proposal');
 if(!PROPOSAL_KINDS.includes(raw.kind))throw Error('Unsupported proposal kind');
 const title=str(raw.title,500,'proposal title'),body=str(raw.body,16000,'proposal body');
 if(!Array.isArray(raw.evidenceIds)||!raw.evidenceIds.length||raw.evidenceIds.length>20||new Set(raw.evidenceIds).size!==raw.evidenceIds.length)throw Error('Provide 1-20 distinct evidence IDs');
 return transaction(db,()=>{
  const rows=raw.evidenceIds.map(id=>rawNode(db,requireHash(id)));
  if(rows.some(r=>!r||r.origin!=='source'||!validRelation('supported_by',raw.kind,r.kind)))throw Error('Evidence must reference source records');
  const {provider,scope}=rows[0];
  if(rows.some(r=>r.provider!==provider||r.scope!==scope))throw Error('Cross-scope proposals are not allowed');
  if(provider!=='local'&&!scopeGrant(db,provider,scope).content)throw Error('Knowledge proposals require an explicit content grant');
  const projectIds=[...new Set(rows.map(r=>r.project_ref).filter(Boolean))];
  if(projectIds.length>1)throw Error('Cross-project proposal requires separate review; split proposal');
  const evidence=rows.map(r=>({id:r.id,digest:r.digest})).sort((a,b)=>a.id.localeCompare(b.id));
  const id=sha([provider,scope,raw.kind,title,body,evidence]);
  const old=db.prepare('SELECT * FROM ctx_proposals WHERE id=?').get(id);
  if(old)return {...proposalView(old),duplicate:true};
  db.prepare('INSERT INTO ctx_proposals VALUES(?,?,?,?,?,?,?,?,?,?,?, ?,?)').run(id,provider,scope,raw.kind,title,body,projectIds[0]??null,JSON.stringify(evidence),'pending',1,now(),null,null);
  return {id,state:'pending',revision:1,provider,scope,evidence};
 });
}
export function proposals(db,opts={}){
 const f=scopeFilter(opts,'p');
 const state=opts.state??null;if(state&&!['pending','approved','rejected','stale','revoked'].includes(state))throw Error('Invalid proposal state');
 return db.prepare('SELECT p.* FROM ctx_proposals p WHERE '+f.sql+' AND (? IS NULL OR p.state=?) ORDER BY p.created_at DESC,p.id LIMIT ?').all(...f.args,state,state,limitOf(opts.limit,50)).map(proposalView);
}
export function review(db,{id,expectedRevision,action,note}){
 requireHash(id);revision(expectedRevision,'proposal revision');
 if(!['approve','reject','revoke'].includes(action))throw Error('Invalid review action');
 note=str(note,2000,'review note');
 return transaction(db,()=>{
  const p=db.prepare('SELECT * FROM ctx_proposals WHERE id=?').get(id);
  if(!p||p.revision!==expectedRevision)throw Error('Proposal missing or revision conflict');
  if(action==='revoke'?p.state!=='approved':p.state!=='pending')throw Error('Invalid proposal transition');
  if(action==='approve'&&!evidenceValid(db,JSON.parse(p.evidence)))throw Error('Evidence has changed');
  const state={approve:'approved',reject:'rejected',revoke:'revoked'}[action];
  const {provider,scope}=p,nodeId=idFor(provider,scope,p.kind,'proposal:'+id);
  if(action==='approve'){
   const project=p.project_ref?rawNode(db,p.project_ref):null;
   putNode(db,provider,scope,{kind:p.kind,id:'proposal:'+id,title:p.title,body:p.body,visibility:'content',projectId:project?.native_id??null,occurredAt:now(),status:'approved',locator:{sourceRef:id}},'approved',{origin:'derived'});
   for(const proof of JSON.parse(p.evidence)){
    const e=rawNode(db,proof.id);
    putEdge(db,provider,scope,{from:{kind:p.kind,id:'proposal:'+id},to:{kind:e.kind,id:e.native_id},relation:'supported_by',provenance:'manual-attestation'},'approved','derived');
   }
  }else if(action==='revoke')db.prepare('DELETE FROM ctx_nodes WHERE id=?').run(nodeId);
  db.prepare('UPDATE ctx_proposals SET state=?,revision=revision+1,reviewed_at=?,review_note=? WHERE id=?').run(state,now(),note,id);
  return {id,state,revision:p.revision+1,nodeId:action==='approve'?nodeId:null};
 });
}

export function suggest(db,id){
 const n=rawNode(db,requireHash(id));
 if(!n||n.origin!=='source'||!['Task','Evidence','Session'].includes(n.kind)||!n.effective_body?.trim())throw Error('An authorized source with a recorded body is required');
 if(n.kind==='Task'&&!['completed','failed','canceled','interrupted'].includes(n.status))throw Error('Only settled tasks can be suggested');
 const kind=n.status==='failed'?'Problem':'Lesson';
 return propose(db,{kind,title:('Review: '+n.title).slice(0,500),body:'Unverified candidate from source record. Review the original evidence and verify applicability before approval.\nRecorded outcome: '+(n.status||'unknown')+'\nRecorded excerpt:\n'+n.effective_body.slice(0,12000),evidenceIds:[n.id]});
}
