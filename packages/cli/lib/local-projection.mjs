// The Rust scanner owns source parsing and its cache. This module owns only the
// durable consumer cursor and derived view. A cursor is committed atomically
// with the view it describes; a stale cursor must fall back to a full snapshot.
import path from 'node:path';
import {createHash} from 'node:crypto';
import * as context from './context-store.mjs';
import {fullTextAvailable} from './sqlite.mjs';

const hash=s=>createHash('sha256').update(s).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const groupKey=(roots,content)=>hash(JSON.stringify([1,roots,content]));
const ready=db=>!!db.prepare("SELECT value FROM ctx_meta WHERE key='local-projection-v2'").get();
export function initLocalProjection(db){
 db.exec('CREATE TABLE IF NOT EXISTS local_scan_groups(group_key TEXT PRIMARY KEY,cursor TEXT NOT NULL);'+
 'CREATE TABLE IF NOT EXISTS local_scan_files(path_key TEXT PRIMARY KEY,group_key TEXT NOT NULL,session_id TEXT UNIQUE NOT NULL REFERENCES sessions(id) ON DELETE CASCADE);'+
 'CREATE INDEX IF NOT EXISTS local_scan_group_idx ON local_scan_files(group_key);'+
 'CREATE TABLE IF NOT EXISTS local_input_origin(input_id TEXT PRIMARY KEY REFERENCES inputs(id) ON DELETE CASCADE,offset INTEGER NOT NULL,occurred_at TEXT);'+
 'CREATE TABLE IF NOT EXISTS local_session_origin(session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,native_id TEXT NOT NULL);'+
 'CREATE INDEX IF NOT EXISTS local_session_project ON sessions(project_id);CREATE INDEX IF NOT EXISTS local_inputs_session ON inputs(session_id);');
}
export function clearLocalProjection(db){
 db.exec("DELETE FROM local_scan_groups; DELETE FROM local_scan_files; DELETE FROM local_input_origin; DELETE FROM local_session_origin; DELETE FROM ctx_meta WHERE key='local-projection-v2'");
}
export function scanPlan(db,sources,{full=false}={}){
 const established=ready(db);
 const plans=[];
 for(const content of [false,true]){
  const roots=sources.filter(s=>s.content===content).map(s=>s.path).sort();
  if(!roots.length)continue;
  const key=groupKey(roots,content);
  const old=established&&!full?db.prepare('SELECT cursor FROM local_scan_groups WHERE group_key=?').get(key):null;
  plans.push({key,roots,content,since:old?.cursor});
 }
 return plans;
}
function validateBatch(plan,result){
 if(!result||result.v!==1||!Array.isArray(result.sessions)||!result.delta||!['full','delta'].includes(result.delta.mode)||!hex(result.delta.cursor)||!Array.isArray(result.delta.removed))throw Error('Invalid kernel delta response');
 if(result.delta.mode==='delta'&&!plan.since)throw Error('Kernel returned delta without an established cursor');
 if(result.delta.mode==='full'&&result.delta.removed.length)throw Error('Invalid full snapshot removal list');
 const inside=p=>typeof p==='string'&&path.isAbsolute(p)&&plan.roots.some(root=>{const rel=path.relative(path.toNamespacedPath(root),path.toNamespacedPath(p));return rel!==''&&!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep);});
 const seen=new Set();
 for(const s of result.sessions){
  if(!inside(s.path)||seen.has(s.path)||!['codex','claude'].includes(s.source)||typeof s.id!=='string'||!s.id)throw Error('Invalid or duplicate session in kernel result');
  seen.add(s.path);
  for(const k of ['userCount','assistantCount','toolCount'])if(!Number.isSafeInteger(s[k])||s[k]<0)throw Error('Invalid kernel count');
  if(plan.content?!Array.isArray(s.inputs):s.inputs!==undefined)throw Error('Kernel projection does not match content grant');
  const offsets=new Set();
  for(const i of s.inputs||[]){
   if(!Number.isSafeInteger(i.offset)||i.offset<0||typeof i.text!=='string'||offsets.has(i.offset))throw Error('Invalid or duplicate kernel evidence');
   offsets.add(i.offset);
  }
 }
 for(const p of result.delta.removed){if(!inside(p)||seen.has(p))throw Error('Invalid or duplicate kernel removal');seen.add(p);}
}
function time(v){return typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;}
export function applyScan(db,batches){
 // Validate all groups before mutating the projection.
 for(const {plan,result} of batches)validateBatch(plan,result);
 const indexed=fullTextAvailable(db);
 const migrating=!ready(db),changed=new Set(),projects=new Set(),desiredGroups=new Set(batches.map(b=>b.plan.key));
 let upserted=0,removed=0,inputsAdded=0,inputsRemoved=0;
 const removeSession=id=>{
  const old=db.prepare('SELECT project_id FROM sessions WHERE id=?').get(id);if(!old)return;
  projects.add(old.project_id);changed.add(id);
  const count=db.prepare('SELECT COUNT(*) AS n FROM inputs WHERE session_id=?').get(id).n;
  if(indexed)db.prepare('DELETE FROM fts WHERE id IN (SELECT id FROM inputs WHERE session_id=?)').run(id);
  db.prepare('DELETE FROM sessions WHERE id=?').run(id);removed++;inputsRemoved+=count;
 };
 if(migrating){
  // Alpha.1/2 have no durable file-to-cursor map. Rebuild exactly once from
  // authoritative full snapshots; existing memory/proposals are reconciled below.
  for(const row of db.prepare('SELECT id,project_id FROM sessions').all()){changed.add(row.id);projects.add(row.project_id);}
  if(indexed)db.exec('DELETE FROM fts');
  db.exec('DELETE FROM sessions');clearLocalProjection(db);
 }
 // Clear obsolete grants/groups before inserting any moved paths.
 for(const g of db.prepare('SELECT group_key FROM local_scan_groups').all())if(!desiredGroups.has(g.group_key)){
  for(const r of db.prepare('SELECT session_id FROM local_scan_files WHERE group_key=?').all(g.group_key))removeSession(r.session_id);
  db.prepare('DELETE FROM local_scan_groups WHERE group_key=?').run(g.group_key);
 }
 for(const {plan,result} of batches){
  const seen=new Set(result.sessions.map(s=>hash(s.path)));
  if(result.delta.mode==='full')for(const row of db.prepare('SELECT path_key,session_id FROM local_scan_files WHERE group_key=?').all(plan.key))if(!seen.has(row.path_key))removeSession(row.session_id);
  for(const file of result.delta.removed){
   const r=db.prepare('SELECT session_id FROM local_scan_files WHERE group_key=? AND path_key=?').get(plan.key,hash(file));if(r)removeSession(r.session_id);
  }
  for(const s of result.sessions){
   const fileKey=hash(s.path),id=hash(s.source+'\0'+s.path),prev=db.prepare('SELECT session_id,group_key FROM local_scan_files WHERE path_key=?').get(fileKey);
   if(prev&&(prev.session_id!==id||prev.group_key!==plan.key))removeSession(prev.session_id);
   const old=db.prepare('SELECT project_id FROM sessions WHERE id=?').get(id);if(old)projects.add(old.project_id);
   const project=s.cwd?path.basename(s.cwd):'Unknown',pid=hash(s.cwd||s.path);
   projects.add(pid);changed.add(id);upserted++;
   db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET source=excluded.source,project=excluded.project,project_id=excluded.project_id,first_at=excluded.first_at,last_at=excluded.last_at,users=excluded.users,assistants=excluded.assistants,tools=excluded.tools').run(id,s.source,project,pid,time(s.firstAt),time(s.lastAt),s.userCount,s.assistantCount,s.toolCount);
   db.prepare('INSERT OR REPLACE INTO local_scan_files VALUES(?,?,?)').run(fileKey,plan.key,id);
   db.prepare('INSERT OR REPLACE INTO local_session_origin VALUES(?,?)').run(id,s.id);
   const oldInputs=new Set(db.prepare('SELECT id FROM inputs WHERE session_id=?').all(id).map(r=>r.id));
   for(const i of s.inputs||[]){
    const eid=hash(id+'\0'+i.offset+'\0'+i.text);
    if(!oldInputs.delete(eid)){db.prepare('INSERT INTO inputs VALUES(?,?,?)').run(eid,id,i.text);if(indexed)db.prepare('INSERT INTO fts VALUES(?,?)').run(eid,i.text);inputsAdded++;}
    db.prepare('INSERT OR REPLACE INTO local_input_origin VALUES(?,?,?)').run(eid,i.offset,time(i.timestamp));
   }
   for(const eid of oldInputs){if(indexed)db.prepare('DELETE FROM fts WHERE id=?').run(eid);db.prepare('DELETE FROM inputs WHERE id=?').run(eid);inputsRemoved++;}
  }
  db.prepare('INSERT INTO local_scan_groups VALUES(?,?) ON CONFLICT(group_key) DO UPDATE SET cursor=excluded.cursor WHERE cursor<>excluded.cursor').run(plan.key,result.delta.cursor);
 }
 // First migration uses a full graph projection so legacy rows are reconciled.
 // Subsequent scans touch only changed sessions and their affected projects.
 if(migrating)context.syncLocal(db);
 else if(changed.size)context.syncLocalDelta(db,changed,projects);
 if(migrating||changed.size)db.exec('DELETE FROM memories WHERE evidence NOT IN (SELECT id FROM inputs)');
 if(migrating)db.prepare("INSERT OR REPLACE INTO ctx_meta VALUES('local-projection-v2','1')").run();
 const counts=db.prepare('SELECT (SELECT COUNT(*) FROM sessions) AS sessions,(SELECT COUNT(*) FROM inputs) AS inputs').get();
 return {...counts,projection:{mode:migrating?'migration':batches.some(b=>b.result.delta.mode==='full')?'full':'delta',upserted,removed,inputsAdded,inputsRemoved,changedSessions:changed.size},stats:batches.map(({plan,result})=>({content:plan.content,...result.stats,deltaMode:result.delta.mode,returnedSessions:result.sessions.length,removedSessions:result.delta.removed.length}))};
}
