// Antigravity writes complete, dated user turns under brain/. Its SQLite
// index may also contain other clients' summaries and multi-turn search chunks.
// Prefer one full transcript per conversation; never append summaries to it.
import fs from 'node:fs';
import path from 'node:path';
import {classifyMessage, normalizeTimestamp} from './vendor/context-wrapped/local/collectors/classifier.js';
import {regularInside} from './vendor/context-wrapped/local/collectors/sources/filter.js';
import {streamJsonlLines} from './vendor/context-wrapped/local/collectors/sources/jsonl-agents.js';
import {decodeWorkspaceUris, withReadOnlySqlite} from './vendor/context-wrapped/local/collectors/sources/sqlite-agents.js';

function columns(db,name) {
  return new Set(db.prepare('PRAGMA table_info('+name+')').all().map(row=>row.name));
}

function summaries(db,id) {
  const cols=columns(db,'conversation_summaries');
  if (!cols.has('conversation_id')) throw Error('Missing summary table');
  const fields=['conversation_id','workspace_uris','parent_conversation_id','spawner_conversation_id',
    'nesting_depth','non_top_level','app_data_dir','source','last_user_input_time','last_user_input_step_index','preview'];
  const statement=db.prepare('SELECT '+fields.filter(f=>cols.has(f)).join(',')+' FROM conversation_summaries');
  const map=new Map();
  for (const row of statement.iterate()) {
    const owner=path.posix.basename(String(row.app_data_dir||'').replaceAll('\\','/')).toLowerCase();
    const other=id==='agy-ide' ? owner==='antigravity-cli' || row.source==='CORTEX_TRAJECTORY_SOURCE_CLI'
      : owner==='antigravity' || row.source==='CORTEX_TRAJECTORY_SOURCE_IDE';
    const excluded=other || row.parent_conversation_id || row.spawner_conversation_id ||
      Number(row.nesting_depth)>0 || Number(row.non_top_level)>0;
    map.set(String(row.conversation_id),excluded ? null : {
      cwd:decodeWorkspaceUris(row.workspace_uris), preview:row.preview,
      last:normalizeTimestamp(row.last_user_input_time),step:row.last_user_input_step_index,
    });
  }
  return map;
}

function readChunks(db,remaining,emit) {
  const cols=columns(db,'conversations_fts');
  if (!cols.has('user_body') || !cols.has('conversation_id')) return;
  const fields=['user_body','conversation_id','chunk_index','chunk_first_step','last_step_created_at','user_step_byte_offsets'];
  const q=db.prepare('SELECT '+fields.filter(f=>cols.has(f)).join(',')+' FROM conversations_fts'+
    (cols.has('chunk_index')?' WHERE chunk_index>=0':''));
  // A search chunk is NOT necessarily one prompt. Never assign every message
  // in a long-running conversation to the last time the app was opened.
  for (const row of q.iterate()) {
    const sid=String(row.conversation_id);
    const meta=remaining.get(sid);
    if (!meta || !row.user_body?.trim()) continue;
    meta.found=true;
    let offsets;
    if (row.user_step_byte_offsets) {
      try { offsets=JSON.parse(Buffer.from(row.user_step_byte_offsets).toString('utf8')); } catch {}
    }
    const bytes=Buffer.from(row.user_body);
    const validOffsets=Array.isArray(offsets) && offsets.length>0 && offsets.every((item,idx)=>{
      if (!Array.isArray(item) || !Number.isSafeInteger(item[1]) || item[1]<0 || item[1]>=bytes.length) return false;
      return idx===0 || item[1]>offsets[idx-1][1];
    });
    if (validOffsets) {
      for (let i=0;i<offsets.length;i++) {
        const [step,first]=offsets[i];
        const end=offsets[i+1]?.[1]??bytes.length;
        if (first>=end || end>bytes.length) continue;
        const at=step!=null && step===meta.step && meta.last ? meta.last :
          offsets.length===1 ? normalizeTimestamp(row.last_step_created_at) : null;
        emit(sid,bytes.subarray(first,end).toString(),at,step);
      }
    } else if (!row.user_step_byte_offsets) {
      const step=row.chunk_first_step;
      const at=normalizeTimestamp(row.last_step_created_at) || (step!=null && step===meta.step ? meta.last : null);
      emit(sid,row.user_body,at,step ?? row.chunk_index);
    }
  }
}

export async function collectAntigravity({id,dbPath,signal}) {
  signal?.throwIfAborted();
  const records=[], source={status:'available',warnings:[]};
  const parent=path.dirname(dbPath);
  let index=new Map();
  let summariesOk=false;
  if (fs.existsSync(dbPath)) {
    try {
      withReadOnlySqlite(dbPath,db=>{index=summaries(db,id);});
      summariesOk=true;
    } catch { source.warnings.push('summaries'); }
  }
  const remaining=summariesOk ? new Map(index) : new Map();
  function emit(sid,content,timestamp,step) {
    if (typeof content!=='string') return;
    const trimmed=content.trim();
    const user=/^<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>$/i.exec(trimmed)
      || /<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i.exec(content);
    const message=classifyMessage(user ? user[1] : content,{runtime:'agy'});
    if (message.classification!=='human') return;
    records.push({classification:'human',text:message.cleanText,sessionId:sid,timestamp,
      messageKey:step==null?'':'step-'+step,projectPath:index.get(sid)?.cwd});
  }
  const brain=path.join(parent,'brain');
  let brainRoot=null, folders=[];
  try {
    brainRoot=fs.realpathSync(brain);
    folders=fs.readdirSync(brainRoot,{withFileTypes:true});
  } catch (err) { if (err.code!=='ENOENT') source.warnings.push('transcripts'); }
  for (const dir of folders) {
    signal?.throwIfAborted();
    if (!dir.isDirectory() || index.get(dir.name)===null) continue;
    const folder=path.join(brainRoot,dir.name,'.system_generated','logs');
    for (const name of ['transcript_full.jsonl','transcript.jsonl']) {
      const file=path.join(folder,name);
      if (!regularInside(brainRoot,file)) continue;
      let hasInput=false;
      try {
        await streamJsonlLines(file,line=>line.includes('"USER_INPUT"'),r=>{
          if (r.type!=='USER_INPUT') return;
          hasInput=true;
          if (r.source!=='USER_EXPLICIT' || r.synthetic ||
              r.parent_conversation_id || r.delegated || r.isSidechain) return;
          emit(dir.name,r.content,normalizeTimestamp(r.created_at),r.step_index);
        });
      } catch { source.warnings.push('unreadable'); }
      // Never resurrect delegated-only turns from a search summary.
      if (hasInput) { remaining.delete(dir.name); break; }
    }
  }
  if (summariesOk && [...remaining.values()].some(Boolean)) {
    signal?.throwIfAborted();
    try { withReadOnlySqlite(dbPath,db=>readChunks(db,remaining,emit)); }
    catch { source.warnings.push('search'); }
    for (const [sid,meta] of remaining) {
      if (meta && !meta.found && meta.last && meta.preview) emit(sid,meta.preview,meta.last,meta.step);
    }
  }
  return {source,records};
}
