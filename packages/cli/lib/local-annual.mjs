// The annual reader is intentionally independent of the persistent search index.
// Cache only the final statistics in the workbench, never the underlying records.
import {createHash} from 'node:crypto';
import {constants, createWriteStream} from 'node:fs';
import {lstat, mkdir, mkdtemp, open, readdir, realpath, rm} from 'node:fs/promises';
import {homedir, tmpdir} from 'node:os';
import path from 'node:path';
import {pipeline} from 'node:stream/promises';
import {annualSources} from './annual-sources.mjs';
import {reportYear, summarizeActivity} from './annual-report.mjs';
import {commandCounter} from './command-ranking.mjs';
import {usageCounter} from './annual-usage.mjs';
import {sanitizeProject} from './vendor/context-wrapped/local/movie-vocabulary.mjs';

export {listAnnualSources} from './annual-sources.mjs';
const hash = (...fields) => createHash('sha256').update(JSON.stringify(fields)).digest('hex');
const yearOf = value => value ? new Date(value).getFullYear() : NaN;
const CASE_INSENSITIVE_PII = process.platform === 'win32' || process.platform === 'darwin';
const normPii = value => {
  const resolved = path.resolve(value);
  return CASE_INSENSITIVE_PII ? resolved.toLowerCase() : resolved;
};

function projectInfo(cwd, blockedPaths) {
  if (typeof cwd !== 'string' || !cwd || !path.isAbsolute(cwd) ||
      cwd === path.parse(cwd).root) return {};
  const resolved = path.resolve(cwd);
  if (blockedPaths.has(normPii(resolved))) return {};
  const project = sanitizeProject(resolved);
  // Never carry a source path (or a machine account) into the workbench.
  if (!project || /(?:^|[. _-])(?:account|secret|token|password|credential|cookie|email|username|phone)(?:[. _-]|$)/i.test(project)) return {};
  const idPath = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  return {project,project_id:hash(idPath)};
}

function collector({blockedPaths,includeInsights,device}) {
  const years = new Map(), seen = new Set(), meter=usageCounter();
  function add(status, {source,sessionId,cwd,timestamp,text,messageKey,estimated=false,n=1}) {
    const year = yearOf(timestamp);
    if (!(year>=2000 && year<2100)) { status.undated+=n; return; }
    if (!n || !sessionId) return;
    const at = new Date(timestamp).toISOString();
    // Mirror records from Antigravity IDE and CLI share a namespace. Other
    // tools can use identical session IDs for unrelated work.
    const family = source.startsWith('Antigravity ') ? 'Antigravity' : source;
    const sid = String(sessionId);
    // Native message IDs distinguish genuine repeated requests sharing the
    // same second. Without IDs, the exact instant and text disambiguate copies.
    const key = messageKey ? hash(family,sid,'id',messageKey) : hash(family,sid,'at',at,text ?? n);
    if (seen.has(key)) { status.duplicates+=n; return; }
    seen.add(key);
    if (!years.has(year)) years.set(year,{rows:[],commands:commandCounter(true,includeInsights)});
    const {rows,commands} = years.get(year);
    const session_id = hash(source,sid);
    rows.push({session_id,at,n,source,estimated,...projectInfo(cwd,blockedPaths)});
    if (!estimated && text) commands.add({source,native_id:key,session_id,occurred_at:at,text});
    if (device?.year===year) device.input({source,key,session_id:family===source?session_id:hash(family,sid),at,n,estimated,text});
    status.inputs+=n;
  }
  function finish() {
    const availableYears = [...years.keys()].sort((a,b)=>b-a);
    const reports = new Map(), usageFor=meter.finish();
    for (const year of availableYears) {
      const {rows,commands}=years.get(year);
      rows.sort((a,b)=>a.at.localeCompare(b.at));
      const report=summarizeActivity(year,availableYears,rows);
      const usage=usageFor(year,rows,device?.year===year ? device.usage : undefined);
      reports.set(year,{...report,...commands.result(),...(usage?{usage}:{})});
    }
    return reports;
  }
  return {add,finish,meter};
}

// The kernel accepts directories only and deliberately fails atomically. Keep
// that behavior for persistent indexes; isolate files only in this one-shot
// reader after a failed root scan. Never follow links while recovering.
async function checkedSource(root, file) {
  const relative=path.relative(root,file);
  if (relative==='..' || relative.startsWith('..'+path.sep) || path.isAbsolute(relative)) {
    throw Error('Changed source');
  }
  const stat=await lstat(file);
  if (stat.isSymbolicLink()) throw Error('Changed source');
  if (await realpath(file)!==file) throw Error('Changed source');
  return stat;
}

async function* kernelFiles(root,status,signal,dir=root) {
  signal?.throwIfAborted();
  let entries;
  try {
    if (!(await checkedSource(root,dir)).isDirectory()) throw Error('Changed source');
    entries=await readdir(dir,{withFileTypes:true});
  } catch {
    signal?.throwIfAborted();
    status.warnings++;
    return;
  }
  const files=new Set(entries.filter(e=>e.isFile()).map(e=>e.name));
  for (const entry of entries) {
    signal?.throwIfAborted();
    const file=path.join(dir,entry.name);
    if (entry.isDirectory()) yield* kernelFiles(root,status,signal,file);
    else if (entry.isFile() && /\.jsonl(?:\.zst)?$/i.test(entry.name)) {
      // Match the kernel's exact, case-sensitive plain-twin preference.
      if (/\.zst$/i.test(entry.name) && files.has(entry.name.slice(0,-4))) continue;
      yield file;
    }
  }
}

async function* recoverKernel(root,kernel,tempRoot,reports,status,signal) {
  const openFlags=constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const pathId=value=>'path-'+createHash('sha256').update(value).digest('hex');
  try {
    if (await realpath(root)!==root) throw Error('Changed source');
  } catch {
    signal?.throwIfAborted();
    status.warnings++;
    return;
  }
  for await (const file of kernelFiles(root,status,signal)) {
    let recovered=false;
    for (let attempt=0; attempt<2 && !recovered; attempt++) {
      let recoverRoot;
      try {
        const before=await checkedSource(root,file);
        if (!before.isFile()) throw Error('Changed source');
        const input=await open(file,openFlags);
        let isolatedSrc, isolatedCache, copy;
        try {
          const opened=await input.stat();
          const current=await checkedSource(root,file);
          if (!opened.isFile() || opened.dev!==current.dev || opened.ino!==current.ino ||
              opened.dev!==before.dev || opened.ino!==before.ino) throw Error('Changed source');
          recoverRoot=await realpath(await mkdtemp(path.join(tempRoot,'recover-')));
          isolatedSrc=path.join(recoverRoot,'src');
          isolatedCache=path.join(recoverRoot,'cache');
          // Directory names such as "subagents" are meaningful to the kernel.
          const prefix=path.basename(root)==='subagents' ? 'subagents' : '';
          copy=path.join(isolatedSrc,prefix,path.relative(root,file));
          await mkdir(path.dirname(copy),{recursive:true,mode:0o700});
          await mkdir(isolatedCache,{recursive:true,mode:0o700});
          await pipeline(input.createReadStream({autoClose:false}),
            createWriteStream(copy,{flags:'wx',mode:0o600}),{signal});
          const after=await input.stat();
          const currentPath=await checkedSource(root,file);
          if (['dev','ino','size','mtimeMs','ctimeMs'].some(key=>
            opened[key]!==after[key] || after[key]!==currentPath[key])) {
            const err=Error('Transient source change');
            err.retryable=true;
            throw err;
          }
        } finally { await input.close(); }
        signal?.throwIfAborted();
        const result=await kernel.scan({roots:[isolatedSrc],cacheDir:isolatedCache,verify:'stat',reports},{signal});
        // Anonymous sessions use a native path hash. Keep their original identity
        // rather than deriving a new identity from the temporary copy each time.
        const realCopy=await realpath(copy).catch(()=>copy);
        for (const session of result.sessions) {
          const scannedPath=typeof session.path==='string' ? session.path : '';
          if ((scannedPath && session.id===pathId(scannedPath)) ||
              session.id===pathId(realCopy) || session.id===pathId(copy)) {
            const verbatim=scannedPath.startsWith('\\\\?\\') && !file.startsWith('\\\\?\\') ? '\\\\?\\' : '';
            session.id=pathId(verbatim+file);
          }
          session.path=file;
        }
        yield result;
        recovered=true;
      } catch (err) {
        signal?.throwIfAborted();
        if (err?.retryable && attempt===0) continue;
        status.warnings++;
        break;
      } finally {
        if (recoverRoot) {
          await rm(recoverRoot,{recursive:true,force:true,maxRetries:5,retryDelay:250}).catch(()=>{ status.warnings++; });
        }
      }
    }
  }
}

async function fromKernel(entry, getKernel, tempRoot, metadata, status, {add,meter}, signal) {
  const kernel = await getKernel();
  const reports=[metadata?'discovery':'personal'];
  const cacheDir=path.join(tempRoot,'cache');
  for (const root of entry.roots) {
    signal?.throwIfAborted();
    let results;
    try {
      if (await realpath(root)!==root) throw Error('Changed source');
      const result = await kernel.scan({
        roots:[root],cacheDir,verify:'stat',reports,
      },{signal});
      results=[result];
    } catch {
      signal?.throwIfAborted();
      status.warnings++;
      results=recoverKernel(root,kernel,tempRoot,reports,status,signal);
    }
    for await (const result of results) {
      signal?.throwIfAborted();
      status.warnings+=result.stats?.invalidLines || 0;
      for (const session of result.sessions ?? []) {
        if (!session.userCount) continue;
        if (session.source!==entry.id) { status.warnings++; continue; }
        const {id:sessionId,cwd,firstAt,lastAt}=session;
        const common={source:entry.name,sessionId,cwd};
        // Missing dates are only estimated for a session wholly within one
        // calendar year. Such rows must never vote in a text-based ranking.
        const firstYear=yearOf(firstAt);
        const singleYear = Number.isFinite(firstYear) && (!lastAt || firstYear===yearOf(lastAt));
        let undated=metadata ? session.userCount : 0;
        if (!metadata) for (const input of session.inputs ?? []) {
          if (!Number.isFinite(yearOf(input.timestamp))) { undated++; continue; }
          add(status,{...common,timestamp:input.timestamp,text:input.text});
        }
        if (undated && singleYear) add(status,{...common,timestamp:firstAt,estimated:true,n:undated});
        else status.undated+=undated;
        if (!metadata && sessionId) {
          try {
            await meter.read(hash(entry.name,String(sessionId)),session,file=>checkedSource(root,file),signal);
          } catch {
            signal?.throwIfAborted();
            // Usage is optional. A changing or unsupported archive must
            // never erase human inputs already verified by the kernel.
            status.warnings++;
          }
        }
      }
    }
  }
}

async function fromAdapter(entry,status,add,signal) {
  signal?.throwIfAborted();
  const result=await entry.collect({signal});
  signal?.throwIfAborted();
  const info=result.source ?? result.sources?.[0];
  if (!info || info.status!=='available') { status.warnings++; return; }
  status.warnings+=info.warnings?.length || 0;
  for (const record of result.records ?? []) {
    signal?.throwIfAborted();
    if (record.classification!=='human' || !record.text) continue;
    add(status,{source:entry.name,sessionId:record.sessionId,cwd:record.projectPath,
      timestamp:record.timestamp,text:record.text,messageKey:record.messageKey,estimated:!!record.estimated});
  }
}

// Reuse the bundled kernel for Codex and Claude archives. The other adapters
// run even on a machine with neither tool. Failed apps cannot suppress peers.
export async function collectLocalYears({
  homeDir, codexHome, sources, metadata=false, includeInsights=false, signal, tempDir,
  getKernel=()=>import('contextstudio-kernel'), onProgress=()=>{}, device,
}={}) {
  signal?.throwIfAborted();
  const entries=annualSources({homeDir,codexHome,sources,metadata}).filter(s=>s.available);
  const rawHome=path.resolve(homeDir ?? homedir());
  const realHome=await realpath(rawHome);
  const rawTmp=path.resolve(tmpdir());
  const realTmp=await realpath(rawTmp).catch(()=>rawTmp);
  const blockedPaths=new Set([
    normPii(rawHome), normPii(realHome),
    normPii(path.dirname(rawHome)), normPii(path.dirname(realHome)),
    normPii(rawTmp), normPii(realTmp),
  ]);
  const active=collector({blockedPaths,includeInsights,device});
  const coverage=[];
  const ownTemp=!tempDir;
  const temp=tempDir ? await realpath(tempDir) : await realpath(await mkdtemp(path.join(tmpdir(),'contextstudio-scan-')));
  try {
    for (const entry of entries) {
      signal?.throwIfAborted();
      const status={id:entry.id,name:entry.name,inputs:0,duplicates:0,undated:0,warnings:0};
      coverage.push(status);
      onProgress(entry.name);
      try {
        if (entry.roots) await fromKernel(entry,getKernel,temp,metadata,status,active,signal);
        else await fromAdapter(entry,status,active.add,signal);
      } catch {
        signal?.throwIfAborted();
        // Database error messages may contain paths, titles or excerpts.
        status.warnings++;
      }
    }
    signal?.throwIfAborted();
    return {reports:active.finish(),coverage};
  } finally {
    if (ownTemp) {
      await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:250}).catch(()=>{});
    }
  }
}

export function localReport(scan,year) {
  const availableYears=[...scan.reports.keys()];
  const currentYear=new Date().getFullYear();
  const preferred=availableYears.find(y=>y<=currentYear) ?? availableYears[0];
  const selected=reportYear(year) ?? preferred ?? currentYear;
  return scan.reports.get(selected) ?? {...summarizeActivity(selected,availableYears,[]),commandInputs:0};
}
