// One-shot annual discovery only. No search grants, history exports or cloud
// APIs. The caller may list application names without opening a conversation.
import fs from 'node:fs';
import {homedir} from 'node:os';
import path from 'node:path';
import {getJsonlSourceSpecs} from './vendor/context-wrapped/local/collectors/sources/jsonl-agents.js';
import {collectSqliteAgents, getSqliteSourceSpecs} from './vendor/context-wrapped/local/collectors/sources/sqlite-agents.js';
import {collectBotStudioInputs, resolveOpenbotDir} from './vendor/context-wrapped/local/collectors/sources/bot-studio.js';
import {collectAntigravity} from './antigravity-annual.mjs';
import {parseSourceFilter} from './vendor/context-wrapped/local/collectors/sources/filter.js';

function directory(p) {
  try {
    const target = fs.realpathSync.native(p);
    return fs.statSync(target).isDirectory() ? target : null;
  } catch { return null; }
}

function codexRoots(home, custom) {
  const accounts = path.join(home,'.codex-managed-agent','accounts');
  const homes = [path.join(home,'.codex')];
  if (custom && path.isAbsolute(custom)) homes.push(custom);
  try {
    for (const item of fs.readdirSync(accounts,{withFileTypes:true})) {
      if (item.isDirectory() || item.isSymbolicLink()) homes.push(path.join(accounts,item.name));
    }
  } catch (err) {
    if (!['ENOENT','ENOTDIR','EACCES','EPERM','ELOOP'].includes(err.code)) throw Error('无法读取本机智能体目录。');
  }
  return homes.flatMap(root=>['sessions','archived_sessions'].map(d=>path.join(root,d)));
}

function file(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

// Only well-known, local layouts are considered. No IDs, absolute paths or
// account labels are returned by the public listing. An empty filter is invalid.
export function annualSources({homeDir,codexHome,sources,metadata=false}={}) {
  // Supplying an explicit home must never mix in the caller's real profile.
  if (homeDir===undefined) {
    homeDir=homedir();
    codexHome ??= process.env.CODEX_HOME;
  }
  const filter = parseSourceFilter(sources);
  const entries = [];
  const home = directory(homeDir);
  if (!home) throw Error('无法定位本机用户目录。');
  const selected = (id,runtime=id) => !filter || filter.includes(runtime) || filter.includes(id);
  const known = new Set(['codex','codex-default','claude','bot-studio','botstudio']);
  const taken = new Set();
  function kernelEntry(id,name,paths,aliases=[]) {
    if (!selected(id) && !aliases.some(a=>selected(a))) return;
    const roots = [];
    for (const p of paths) {
      const root = directory(p);
      if (!root || root===home || root===path.parse(root).root || taken.has(root)) continue;
      taken.add(root);
      roots.push(root);
    }
    entries.push({id,name,roots,available:roots.length>0});
  }
  if (selected('codex') || selected('codex-default')) kernelEntry('codex','Codex',codexRoots(home,codexHome),['codex-default']);
  kernelEntry('claude','Claude Code',[path.join(home,'.claude','projects')]);
  if (metadata && filter?.some(id=>!['codex','codex-default','claude'].includes(id))) {
    throw Error('--metadata 仅支持 codex、claude。');
  }
  if (!metadata) {
    for (const spec of getJsonlSourceSpecs(home)) {
      const {id,software:name,rootPath}=spec;
      known.add(id);
      if (id==='claude'||!selected(id)) continue;
      const subdir = ['workbuddy','codebuddy'].includes(id) ? 'projects' : id==='gemini' ? 'tmp' : 'sessions';
      const root = spec.sessionDirs ? spec.sessionDirs()[0]?.dir : directory(path.join(rootPath,subdir));
      entries.push({id,name,available:!!root && root!==home && root!==path.parse(root).root,
        collect:()=>spec.collector(spec,home)});
    }
    for (const {id,software:name,dbPath,runtime} of getSqliteSourceSpecs(home)) {
      known.add(runtime);
      known.add(id);
      if (!selected(id,runtime)) continue;
      if (runtime==='agy') {
        const brain=directory(path.join(path.dirname(dbPath),'brain'));
        entries.push({id,name,available:file(dbPath) || !!brain,collect:opts=>collectAntigravity({id,dbPath,signal:opts?.signal})});
      } else {
        entries.push({id,name,available:file(dbPath),collect:()=>collectSqliteAgents({homeDir:home,sources:[id]})});
      }
    }
    if (selected('bot-studio','botstudio')) {
      const dir = resolveOpenbotDir({homeDir:home});
      const available = ['bots.json','tasks.json','openbot.db','unified-workspace/workspace.db',
        'unified-workspace/transcripts/transcripts.json'].some(p=>file(path.join(dir,p)));
      entries.push({id:'bot-studio',name:'Bot Studio',available,
        collect:()=>collectBotStudioInputs({homeDir:home,openbotDir:dir})});
    }
  }
  if (filter?.some(id=>!known.has(id))) throw Error('请选择支持的智能体名称。');
  return entries;
}

export function listAnnualSources(options) {
  return annualSources(options).map(({id,name,available})=>({id,name,available}));
}
