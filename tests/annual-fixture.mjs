// Synthetic records only. Call with a fresh, absolute temporary home directory.
import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {resolveOpenbotDir} from '../packages/cli/lib/vendor/context-wrapped/local/collectors/sources/bot-studio.js';

export const SOURCE_NAMES = {
  codex:'Codex', claude:'Claude Code', kimi:'Kimi Code', gemini:'Gemini CLI',
  workbuddy:'WorkBuddy', codebuddy:'CodeBuddy', pi:'Pi', grok:'Grok',
  'agy-ide':'Antigravity IDE', 'agy-cli':'Antigravity CLI',
  opencode:'OpenCode', zcode:'ZCode', hermes:'Hermes', 'bot-studio':'Bot Studio',
};
export const MARKER = 'SyntheticAnnualPrivateSentinel';
// Local noon avoids host timezone assumptions, including New Year boundaries.
export const at = (year=2026, month=5, day=15) => new Date(year,month,day,12).toISOString();
export const prompt = '继续 继续 ' + MARKER;
export async function put(file, value) {
  await mkdir(path.dirname(file), {recursive:true});
  await writeFile(file, typeof value==='string' ? value : JSON.stringify(value));
}
export async function jsonl(file, rows) {
  await put(file, rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
}
async function database(file, create) {
  await mkdir(path.dirname(file), {recursive:true});
  const db = new DatabaseSync(file);
  try { create(db); } finally { db.close(); }
}
export function codexRows(cwd, id='shared-session', turns=[[at(),prompt]]) {
  return [
    {type:'session_meta',timestamp:turns[0][0],payload:{id,cwd}},
    ...turns.map(([timestamp,message])=>({type:'event_msg',timestamp,payload:{type:'user_message',message}})),
  ];
}

/** Build 14 tools, 15 inputs in 2026 and one in 2025; no real records required.
 * Codex's archive mirrors its active session and adds an archive-only session.
 * The same session ID in different tools deliberately represents unrelated work.
 * Returns expectations as well as paths for UI acceptance callers.
 */
export async function seedAnnualHome(homeDir) {
  if (!path.isAbsolute(homeDir)) throw Error('Synthetic home must be absolute');
  await mkdir(homeDir, {recursive:true});
  const cwd = path.join(homeDir,'projects','annual-demo');
  const file = (...parts)=>path.join(homeDir,...parts);
  const active = codexRows(cwd, 'shared-session', [[at(2025,11,31),prompt],[at(),prompt]]);
  await jsonl(file('.codex','sessions','active.jsonl'),active);
  await jsonl(file('.codex','archived_sessions','mirror.jsonl'),active);
  await jsonl(file('.codex','archived_sessions','archive.jsonl'),codexRows(cwd,'archive-only'));
  await jsonl(file('.claude','projects','demo','claude.jsonl'),[
    {type:'user',uuid:'human',sessionId:'shared-session',cwd,timestamp:at(),message:{role:'user',content:prompt}},
    {type:'assistant',timestamp:at(),message:{role:'assistant',content:'不要解释'}},
  ]);
  await put(file('.kimi-code','sessions','demo','state.json'),{id:'shared-session',cwd,createdAt:at()});
  await jsonl(file('.kimi-code','sessions','demo','agents','main','wire.jsonl'),[
    {type:'agent.message.appended',time:at(),message:{message:{role:'user',id:'human',content:prompt},meta:{source:'input'}}},
  ]);
  await put(file('.gemini','projects.json'),{projects:{[cwd]:'demo'}});
  await put(file('.gemini','tmp','demo','chats','session-demo.json'),{
    sessionId:'shared-session',messages:[{id:'human',type:'user',timestamp:at(),content:prompt},
      {id:'assistant',type:'gemini',timestamp:at(),content:'不要解释'}],
  });
  for (const tool of ['workbuddy','codebuddy']) {
    await jsonl(file('.'+tool,'projects','demo','session.jsonl'),[
      {type:'message',role:'user',id:'human',sessionId:'shared-session',cwd,timestamp:at(),content:prompt},
      {type:'message',role:'assistant',id:'assistant',timestamp:at(),content:'不要解释'},
      {type:'message',role:'user',id:'delegated',origin:'agent',timestamp:at(),content:'不要解释'},
    ]);
  }
  await jsonl(file('.pi','agent','sessions','demo.jsonl'),[
    {type:'session',id:'shared-session',cwd,timestamp:at()},
    {type:'message',id:'abandoned',message:{role:'user',content:'不要解释'},timestamp:at()},
    {type:'message',id:'human',message:{role:'user',content:prompt},timestamp:at()},
    {type:'message',id:'assistant',parentId:'human',message:{role:'assistant',content:'不要解释'},timestamp:at()},
  ]);
  await put(file('.grok','sessions','demo','summary.json'),{info:{id:'shared-session',cwd},created_at:at(),last_active_at:at()});
  await jsonl(file('.grok','sessions','demo','chat_history.jsonl'),[
    {type:'user',id:'human',content:prompt,timestamp:at()},
    {type:'user',id:'noise',isMeta:true,content:'不要解释',timestamp:at()},
  ]);
  for (const tool of ['antigravity','antigravity-cli']) {
    await jsonl(file('.gemini',tool,'brain','shared-session','.system_generated','logs','transcript_full.jsonl'),[
      {type:'USER_INPUT',source:'USER_EXPLICIT',content:prompt,created_at:at(),step_index:1},
      {type:'USER_INPUT',source:'USER_EXPLICIT',content:'不要解释',created_at:at(),step_index:2,delegated:true},
    ]);
    // CLI has a distinct turn and a mirror of IDE; the mirror must count once.
    if (tool==='antigravity-cli') await jsonl(file('.gemini',tool,'brain','cli-only','.system_generated','logs','transcript_full.jsonl'),[
      {type:'USER_INPUT',source:'USER_EXPLICIT',content:prompt,created_at:at(),step_index:1},
    ]);
    await database(file('.gemini',tool,'conversation_summaries.db'),db=>{
      db.exec('CREATE TABLE conversation_summaries(conversation_id TEXT, workspace_uris TEXT)');
      db.prepare('INSERT INTO conversation_summaries VALUES (?,?)').run('shared-session',JSON.stringify([cwd]));
    });
  }
  for (const parts of [['.local','share','opencode','opencode.db'],['.zcode','cli','db','db.sqlite']]) {
    await database(file(...parts),db=>{
      db.exec(`CREATE TABLE session(id TEXT,parent_id TEXT,directory TEXT,title TEXT,time_created INTEGER,time_updated INTEGER);
        CREATE TABLE session_message(id TEXT,session_id TEXT,type TEXT,data TEXT,time_created INTEGER);`);
      db.prepare('INSERT INTO session VALUES (?,?,?,?,?,?)').run('shared-session',null,cwd,'Synthetic title',Date.parse(at()),Date.parse(at()));
      const insert=db.prepare('INSERT INTO session_message VALUES (?,?,?,?,?)');
      insert.run('human','shared-session','user',JSON.stringify({text:prompt}),Date.parse(at()));
      insert.run('noise','shared-session','synthetic',JSON.stringify({text:'不要解释'}),Date.parse(at()));
      insert.run('broken','shared-session','user','{bad',Date.parse(at()));
    });
  }
  await database(file('.hermes','state.db'),db=>{
    db.exec(`CREATE TABLE sessions(id TEXT,source TEXT,model TEXT,parent_session_id TEXT,started_at TEXT,cwd TEXT,title TEXT);
      CREATE TABLE messages(id INTEGER,session_id TEXT,role TEXT,content TEXT,timestamp TEXT);`);
    db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?,?,?)').run('shared-session','cli',null,null,at(),cwd,'Synthetic title');
    db.prepare('INSERT INTO messages VALUES (?,?,?,?,?)').run(1,'shared-session','user',prompt,at());
    db.prepare('INSERT INTO messages VALUES (?,?,?,?,?)').run(2,'shared-session','assistant','不要解释',at());
  });
  const openbotDir=resolveOpenbotDir({homeDir});
  await put(path.join(openbotDir,'bots.json'),{bots:[{id:'demo',name:'Synthetic bot',cwd,messages:[
    {id:'human',role:'owner',text:prompt,ts:at()},
    {id:'assistant',role:'assistant',text:'不要解释',ts:at()},
    {id:'delegated',role:'user',delegated:true,text:'不要解释',ts:at()},
  ]}]});
  return {homeDir,cwd,openbotDir,year:2026,total:15,previousTotal:1,sources:SOURCE_NAMES};
}
