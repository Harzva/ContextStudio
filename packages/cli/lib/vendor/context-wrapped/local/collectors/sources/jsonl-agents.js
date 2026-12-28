// Adapted from Context Wrapped v2.4.0 (MIT, see ../../../LICENSE).
// Locally maintained for ContextStudio; do not overwrite with scripts/sync-wrapped.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import {
  buildSessionMetric,
  classifyMessage,
  extractContentText,
  extractUsageTokens,
  makeInputRecord,
  normalizeTimestamp
} from '../classifier.js';
import { withReadOnlySqlite } from './sqlite-agents.js';
import {
  regularInside,
  isSymlinkPath,
  matchesSourceSpec,
  resolveFilterSet,
  safePathExists,
  safeRealpath,
  sanitizeSourcePath
} from './filter.js';

/**
 * Recursively finds files matching `predicate(fullPath, entryName)` up to `maxDepth`.
 * Safely follows a top-level symlinked `rootDir` (e.g. `~/.codex/sessions -> external drive`),
 * while skipping symlinks inside subdirectories to prevent symlink loops or directory escapes.
 */
export function walkMatchingFiles(rootDir, predicate, maxDepth = 6) {
  const results = [];
  if (!rootDir || !safePathExists(rootDir)) return results;

  let resolvedRoot;
  try {
    resolvedRoot = fs.realpathSync(rootDir);
  } catch {
    return results;
  }

  const visitedDirs = new Set([resolvedRoot]);

  function visit(dir, depth) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.DS_Store') continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth > 0) {
          const realSub = safeRealpath(fullPath);
          if (visitedDirs.has(realSub)) continue;
          visitedDirs.add(realSub);
          visit(fullPath, depth - 1);
        }
      } else if (entry.isFile()) {
        if (predicate(fullPath, entry.name)) results.push(fullPath);
      }
    }
  }

  visit(resolvedRoot, maxDepth);
  return results;
}

/**
 * Streams a JSONL file line-by-line with an optional fast substring pre-filter
 * before `JSON.parse`, keeping memory bounded even on multi-hundred-MB files.
 */
export async function streamJsonlLines(filePath, prefilter, onRecord) {
  const stream = fs.createReadStream(filePath, { encoding: 'utf8', highWaterMark: 256 * 1024 });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let lineNo = 0;
  try {
    for await (const line of rl) {
      const idx = lineNo++;
      if (!line || !line.trim()) continue;
      if (prefilter && !prefilter(line)) continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      if (parsed && typeof parsed === 'object') {
        await onRecord(parsed, idx);
      }
    }
  } finally {
    rl.close();
    stream.destroy();
  }
}

function createSourceStats(spec, homeDir) {
  return {
    id: spec.id,
    software: spec.software,
    runtime: spec.runtime,
    agent: spec.agent,
    path: sanitizeSourcePath(spec.rootPath, homeDir),
    status: 'missing',
    sessionsScanned: 0,
    humanInputs: 0,
    delegatedInputs: 0,
    noiseDropped: 0,
    warnings: []
  };
}

function createTokenAccumulator() {
  return {
    model: null,
    modelProvider: null,
    inputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    splitTokens: 0,
    hasTokens: false,
    hasSplit: false,
    byMessageId: new Map()
  };
}

function addUsageToAcc(acc, model, provider, usage, dedupKey = null, opts = {}) {
  if (typeof model === 'string') {
    const clean = model.trim();
    if (clean && clean !== '<synthetic>' && clean !== 'agent-loop') {
      acc.model = clean;
    }
  }
  if (typeof provider === 'string' && provider.trim()) {
    acc.modelProvider = provider.trim();
  }
  const tok = extractUsageTokens(usage, opts);
  if (tok.totalTokens === null || tok.totalTokens <= 0) return;

  if (dedupKey) {
    const prev = acc.byMessageId.get(dedupKey);
    if (prev) {
      const shouldReplace =
        tok.totalTokens > prev.totalTokens ||
        (tok.totalTokens === prev.totalTokens && tok.hasSplit && !prev.hasSplit);
      if (!shouldReplace) return;
      acc.totalTokens = Math.max(0, acc.totalTokens - prev.totalTokens);
      if (prev.hasSplit) {
        acc.splitTokens = Math.max(0, acc.splitTokens - prev.totalTokens);
        acc.inputTokens = Math.max(0, acc.inputTokens - (prev.inputTokens || 0));
        acc.cacheReadTokens = Math.max(0, acc.cacheReadTokens - (prev.cacheReadTokens || 0));
        acc.cacheWriteTokens = Math.max(0, acc.cacheWriteTokens - (prev.cacheWriteTokens || 0));
        acc.outputTokens = Math.max(0, acc.outputTokens - (prev.outputTokens || 0));
      }
    }
    acc.byMessageId.set(dedupKey, tok);
  }

  acc.hasTokens = true;
  acc.totalTokens += tok.totalTokens;
  if (tok.hasSplit) {
    acc.hasSplit = true;
    acc.splitTokens += tok.totalTokens;
    acc.inputTokens += tok.inputTokens || 0;
    acc.cacheReadTokens += tok.cacheReadTokens || 0;
    acc.cacheWriteTokens += tok.cacheWriteTokens || 0;
    acc.outputTokens += tok.outputTokens || 0;
  }
}

function accToMetricFields(acc) {
  if (!acc.hasTokens || acc.totalTokens <= 0) {
    return {
      totalTokens: null,
      inputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: null,
      outputTokens: null,
      hasSplit: false
    };
  }
  const fullSplit = Boolean(acc.hasSplit && acc.splitTokens > 0 && acc.splitTokens === acc.totalTokens);
  return {
    totalTokens: acc.totalTokens,
    inputTokens: fullSplit ? acc.inputTokens : null,
    cacheReadTokens: fullSplit ? acc.cacheReadTokens : null,
    cacheWriteTokens: fullSplit ? acc.cacheWriteTokens : null,
    outputTokens: fullSplit ? acc.outputTokens : null,
    hasSplit: fullSplit
  };
}

function pushClassified(bucket, spec, {
  rawText,
  meta,
  timestamp,
  sessionId,
  sessionTitle,
  cwd,
  homeDir,
  agent,
  messageKey,
  index
}) {
  const classified = classifyMessage(rawText, meta);
  if (classified.classification === 'system_noise') {
    bucket.source.noiseDropped += 1;
    return null;
  }
  const rec = makeInputRecord({
    classified,
    timestamp,
    software: spec.software,
    agent: agent || spec.agent,
    runtime: spec.runtime,
    sessionId,
    sessionTitle,
    cwd,
    homeDir,
    messageKey,
    index
  });
  bucket.secretsRedacted += rec.redactions;
  if (classified.classification === 'delegated') {
    bucket.source.delegatedInputs += 1;
    bucket.delegated.push(rec);
  } else {
    bucket.source.humanInputs += 1;
    bucket.records.push(rec);
  }
  return rec;
}

async function collectClaudeOrBuddy(spec, homeDir) {
  const bucket = {
    source: createSourceStats(spec, homeDir),
    records: [],
    delegated: [],
    sessionMetrics: [],
    secretsRedacted: 0
  };
  if (!safePathExists(spec.rootPath)) return bucket;

  const realRoot = safeRealpath(spec.rootPath);
  bucket.source.status = 'available';
  const projectsDir = path.join(realRoot, 'projects');
  if (!safePathExists(projectsDir)) return bucket;

  const dbSessions = new Map();
  if (spec.runtime === 'workbuddy') {
    const dbPath = path.join(realRoot, 'workbuddy.db');
    if (regularInside(realRoot, dbPath)) {
      try {
        withReadOnlySqlite(dbPath, (db) => {
          const rows = db.prepare(
            'SELECT id, cwd, title, custom_title, created_at, updated_at, deleted_at, model FROM sessions'
          ).all();
          for (const r of rows) dbSessions.set(r.id, r);
        });
      } catch (err) {
        bucket.source.warnings.push(`workbuddy.db: ${err?.message || err}`);
      }
    }
  }

  const files = walkMatchingFiles(projectsDir, (f) => f.endsWith('.jsonl'), 4);
  for (const file of files) {
    let st;
    try { st = fs.statSync(file); } catch { continue; }
    const fallbackSid = path.basename(file, '.jsonl');
    const dbRow = dbSessions.get(fallbackSid);
    if (dbRow?.deleted_at) continue;

    bucket.source.sessionsScanned += 1;
    let sessionId = fallbackSid;
    let cwd = dbRow?.cwd || null;
    let title = dbRow?.custom_title || dbRow?.title || null;
    const isSubagentFile = file.replaceAll('\\', '/').includes('/subagents/');
    const pendingUsers = [];
    const usageAcc = createTokenAccumulator();
    if (typeof dbRow?.model === 'string' && dbRow.model.trim()) {
      usageAcc.model = dbRow.model.trim();
    }

    try {
      await streamJsonlLines(
        file,
        (line) =>
          line.includes('"user"') ||
          line.includes('"custom-title"') ||
          line.includes('"ai-title"') ||
          line.includes('"session-meta"') ||
          (line.length < 131072 &&
            !line.includes('"function_call_output"') &&
            (line.includes('"cwd"') || line.includes('"usage"') || line.includes('"model"'))),
        (r, idx) => {
          if (!cwd && typeof r.cwd === 'string' && path.isAbsolute(r.cwd)) cwd = r.cwd;
          if (r.sessionId && typeof r.sessionId === 'string') sessionId = r.sessionId;
          if (r.type === 'custom-title' && typeof r.customTitle === 'string') title = r.customTitle;
          if (r.type === 'ai-title' && typeof r.aiTitle === 'string' && !title) title = r.aiTitle;

          const lineModel = r.message?.model || r.model || r.providerData?.model || null;
          const lineUsage = r.message?.usage || r.usage || r.providerData?.usage || null;
          if (lineModel || lineUsage) {
            const dedupKey = r.message?.id || r.id || null;
            addUsageToAcc(usageAcc, lineModel, null, lineUsage, dedupKey);
          }

          const isClaudeUser = spec.runtime === 'claude' && r.type === 'user';
          const isBuddyUser =
            spec.runtime !== 'claude' &&
            ((r.type === 'message' && r.role === 'user') || (r.type === 'user' && r.message?.role === 'user'));

          if (isClaudeUser || isBuddyUser) {
            if (r.isMeta === true || r.isCompactSummary === true || r.synthetic === true) {
              bucket.source.noiseDropped += 1;
              return;
            }
            const rawContent = r.message?.content ?? r.content;
            const rawText = extractContentText(rawContent);
            const ts = normalizeTimestamp(r.timestamp);
            pendingUsers.push({
              rawText,
              ts,
              idx,
              id: r.uuid || r.id || `line_${idx}`,
              isSidechain: r.isSidechain === true || isSubagentFile || r.origin === "agent" || Boolean(r.parentThreadId || r.parent_thread_id || r.parentTurnId || r.parent_turn_id)
            });
          }
        }
      );
    } catch (err) {
      bucket.source.warnings.push(`${path.basename(file)}: ${err?.message || err}`);
      continue;
    }

    let sessHuman = 0;
    let sessDelegated = 0;
    let sessLastTs = normalizeTimestamp(dbRow?.updated_at, st.mtimeMs);
    let resolvedTitle = title;

    for (const u of pendingUsers) {
      const rec = pushClassified(bucket, spec, {
        rawText: u.rawText,
        meta: {
          runtime: spec.runtime,
          delegationReason: u.isSidechain ? 'subagent_source' : null
        },
        timestamp: u.ts,
        sessionId,
        sessionTitle: resolvedTitle,
        cwd,
        homeDir,
        messageKey: u.id,
        index: u.idx
      });
      if (!rec) continue;
      if (!resolvedTitle) resolvedTitle = rec.sessionTitle;
      if (rec.timestamp && (!sessLastTs || rec.timestamp > sessLastTs)) sessLastTs = rec.timestamp;
      if (rec.classification === 'delegated') sessDelegated += 1;
      else sessHuman += 1;
    }

    bucket.sessionMetrics.push(
      buildSessionMetric({
        sessionId,
        software: spec.software,
        agent: spec.agent,
        runtime: spec.runtime,
        title: resolvedTitle,
        cwd,
        homeDir,
        model: usageAcc.model,
        modelProvider: usageAcc.modelProvider,
        ...accToMetricFields(usageAcc),
        humanInputs: sessHuman,
        delegatedInputs: sessDelegated,
        lastTimestamp: sessLastTs
      })
    );
  }

  return bucket;
}

function kimiSessionDirs(homeDir) {
  const home = safeRealpath(homeDir);
  const dirs = new Map();
  // Application and sessions roots may be linked to another disk. Resolve
  // once, walk only real descendants and display only the logical profile.
  const unsafe = dir => dir === home || dir === path.parse(dir).root || home.startsWith(dir + path.sep);
  for (const name of ['.kimi-code', '.kimi']) {
    const profile = path.join(home, name);
    try {
      const app = fs.realpathSync(profile);
      if (unsafe(app)) continue;
      const dir = fs.realpathSync(path.join(app, 'sessions'));
      if (unsafe(dir) || dir === app || dirs.has(dir) || !fs.statSync(dir).isDirectory()) continue;
      dirs.set(dir, { dir, profile });
    } catch {}
  }
  return [...dirs.values()];
}

function kimiInput(r, idx) {
  const appended = r.type === 'agent.message.appended';
  const prompt = r.type === 'turn.prompt';
  const m = r.message?.message;
  // Only top-level TurnBegin is a user action in the original Kimi CLI.
  // SubagentEvent payloads and context.append_message are never candidates.
  if (appended ? m?.role !== 'user' : !prompt && (r.type != null || r.message?.type !== 'TurnBegin')) return;
  const meta = r.message?.meta || r.meta || {};
  const payload = r.message?.payload;
  const input = appended ? m.content : prompt ? r.input : payload?.user_input;
  const fields = [r, meta, r.message, m, payload].filter(Boolean);
  if (fields.some(v => v.synthetic || v.syntheticReason || v.isMeta ||
    (v.role && v.role !== 'user') || ['system', 'assistant', 'tool', 'tool_result'].includes(v.source))) return;
  const delegated = fields.some(v => v.delegated || v.isSubagent || v.isSidechain ||
    v.origin === 'agent' || v.parentThreadId || v.parent_thread_id || v.parentTurnId ||
    v.parent_turn_id || v.turnAttribution?.parent_turn_id || v.agent_role || v.agentRole ||
    (v.agentId && v.agentId !== 'main') || (v.agent_id && v.agent_id !== 'main') ||
    ['agent','subagent','exec','delegated'].includes(v.source));
  if (Array.isArray(input) && input.some(part => /^(?:tool|function|subagent)/i.test(part?.type))) return;
  const rawText = extractContentText(input).trim();
  if (!rawText) return;
  const promptId = meta.promptId || r.promptId || payload?.prompt_id;
  const messageKey = promptId || (appended ? m.id : r.id);
  return {
    idx, rawText, promptId, messageKey,
    kind: appended ? 0 : prompt ? 1 : 2,
    timestamp: normalizeTimestamp(appended ? r.time || meta.createdAt : prompt ? r.time : r.timestamp),
    meta: { runtime: 'kimi', delegated, source: meta.source === 'input' ? null : meta.source || r.source || payload?.source }
  };
}

async function processKimiWire({ bucket, spec, wires, sid, title, cwd, homeDir, fallbackTs }) {
  bucket.source.sessionsScanned += 1;
  const usageAcc = createTokenAccumulator();
  let sessHuman = 0;
  let sessDelegated = 0;
  let sessLastTs = fallbackTs;
  let resolvedTitle = title;
  const candidates = [];
  for (const wireFile of wires) {
    try {
      sessLastTs ||= normalizeTimestamp(null, fs.statSync(wireFile).mtimeMs);
      let pending;
      await streamJsonlLines(
        wireFile,
        line => line.includes('"agent.message.appended"') || line.includes('"turn.prompt"') ||
          line.includes('"TurnBegin"') || line.includes('"usage.record"') ||
          line.includes('"profile.bind"') || line.includes('"llm.request"'),
        (r, idx) => {
          if (r.type === 'profile.bind' && typeof r.modelAlias === 'string') {
            addUsageToAcc(usageAcc, r.modelAlias, null, null);
            return;
          }
          if (r.type === 'llm.request' && typeof r.model === 'string') {
            pending = null;
            addUsageToAcc(usageAcc, r.model, null, null);
            return;
          }
          if (r.type === 'usage.record') {
            pending = null;
            const u = r.usage && typeof r.usage === 'object' ? r.usage : null;
            const dedupKey = r.id || r.requestId || (u && r.time != null
              ? `kimi:${r.time}:${u.inputOther ?? u.input_tokens ?? 0}:${u.output ?? u.output_tokens ?? 0}:${u.inputCacheRead ?? u.cache_read_input_tokens ?? 0}:${u.inputCacheCreation ?? u.cache_creation_input_tokens ?? 0}`
              : null);
            addUsageToAcc(usageAcc, r.model, null, u, dedupKey);
            return;
          }
          const event = kimiInput(r, idx);
          if (!event) return;
          // A transitional wire can write both events for one action just
          // milliseconds apart. Pair one prompt with the next user append,
          // allowing intervening context mirrors but no intervening request.
          if (pending && event.kind === 0 &&
              !(pending.promptId && event.promptId && pending.promptId !== event.promptId) &&
              pending.rawText === event.rawText &&
              Math.abs(Date.parse(event.timestamp) - Date.parse(pending.timestamp)) < 1000) {
            pending.mirror = true;
          }
          pending = event.kind === 1 ? event : null;
          candidates.push(event);
        }
      );
    } catch {
      bucket.source.warnings.push('Kimi wire could not be read');
    }
  }

  // Prefer current messages, then turn.prompt, then old TurnBegin. Keep
  // repeated text at different times and native IDs for simultaneous prompts.
  const ids = new Set(), stamps = new Map();
  for (const e of candidates.sort((a,b) => a.kind - b.kind)) {
    if (e.mirror || (e.messageKey && ids.has(e.messageKey))) continue;
    const stamp = e.timestamp && JSON.stringify([e.timestamp, e.rawText]);
    const prior = stamp && stamps.get(stamp);
    if (prior && (prior.kind !== e.kind || !e.messageKey || !prior.messageKey)) continue;
    if (stamp) stamps.set(stamp, e);
    if (e.messageKey) ids.add(e.messageKey);
    const rec = pushClassified(bucket, spec, {
      rawText: e.rawText, meta: e.meta, timestamp: e.timestamp,
      sessionId: sid, sessionTitle: resolvedTitle, cwd, homeDir,
      messageKey: e.messageKey || `line_${e.idx}`, index: e.idx
    });
    if (!rec) continue;
    if (!resolvedTitle) resolvedTitle = rec.sessionTitle;
    if (rec.timestamp && (!sessLastTs || rec.timestamp > sessLastTs)) sessLastTs = rec.timestamp;
    if (rec.classification === 'delegated') sessDelegated += 1;
    else sessHuman += 1;
  }
  bucket.sessionMetrics.push(
    buildSessionMetric({
      sessionId: sid,
      software: spec.software,
      agent: spec.agent,
      runtime: spec.runtime,
      title: resolvedTitle,
      cwd,
      homeDir,
      model: usageAcc.model,
      modelProvider: usageAcc.modelProvider,
      ...accToMetricFields(usageAcc),
      humanInputs: sessHuman,
      delegatedInputs: sessDelegated,
      lastTimestamp: sessLastTs
    })
  );
}

async function collectKimi(spec, homeDir) {
  const bucket = {
    source: createSourceStats(spec, homeDir),
    records: [],
    delegated: [],
    sessionMetrics: [],
    secretsRedacted: 0
  };
  const sessions = new Map();
  for (const { dir, profile } of spec.sessionDirs()) {
    if (bucket.source.status === 'missing') bucket.source.path = sanitizeSourcePath(profile, homeDir);
    bucket.source.status = 'available';
    for (const wireFile of walkMatchingFiles(dir, (_f, name) => name === 'wire.jsonl', 5)) {
      if (!regularInside(dir, wireFile)) continue;
      const parts = path.relative(dir, path.dirname(wireFile)).split(path.sep);
      if (parts.at(-2) === 'agents' && parts.at(-1) === 'main') parts.splice(-2);
      if (!parts.length || !parts[0] || parts.length > 3 ||
          parts.some(part => /^(?:agents|subagents|sub-agents|cache|tools)$/i.test(part))) continue;
      const sessionDir = path.join(dir, ...parts);
      const stateFile = path.join(sessionDir, 'state.json');
      let state;
      if (regularInside(sessionDir, stateFile)) {
        try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch {}
      }
      const sid = typeof state?.id === 'string' && state.id || path.basename(sessionDir);
      if (!sessions.has(sid)) sessions.set(sid, {
        sid, wires: [], title: state?.custom?.title || null, cwd: state?.cwd || null,
        fallbackTs: normalizeTimestamp(state?.updatedAt || state?.createdAt)
      });
      sessions.get(sid).wires.push(wireFile);
    }
  }
  for (const data of sessions.values()) await processKimiWire({ bucket, spec, homeDir, ...data });
  return bucket;
}

async function collectGemini(spec, homeDir) {
  const bucket = {
    source: createSourceStats(spec, homeDir),
    records: [],
    delegated: [],
    sessionMetrics: [],
    secretsRedacted: 0
  };
  if (!safePathExists(spec.rootPath)) return bucket;

  const realRoot = safeRealpath(spec.rootPath);
  bucket.source.status = 'available';

  const slugToRoot = new Map();
  const projectsJson = path.join(realRoot, 'projects.json');
  if (regularInside(realRoot, projectsJson)) {
    try {
      const pj = JSON.parse(fs.readFileSync(projectsJson, 'utf8'));
      if (pj && typeof pj.projects === 'object') {
        for (const [rootPath, slug] of Object.entries(pj.projects)) {
          if (typeof slug === 'string' && path.isAbsolute(rootPath)) slugToRoot.set(slug, rootPath);
        }
      }
    } catch {}
  }

  const tmpDir = path.join(realRoot, 'tmp');
  if (!safePathExists(tmpDir)) return bucket;

  const files = walkMatchingFiles(
    tmpDir,
    (f) => /\/chats\/session-[^/]+\.jsonl?$/.test(f.replaceAll('\\', '/')),
    4
  );
  for (const file of files) {
    let st;
    try { st = fs.statSync(file); } catch { continue; }
    const slugDir = path.dirname(path.dirname(file));
    const slug = path.basename(slugDir);
    let cwd = slugToRoot.get(slug) || null;
    const projectRootFile = path.join(slugDir, '.project_root');
    if (!cwd && regularInside(slugDir, projectRootFile)) {
      try {
        const val = fs.readFileSync(projectRootFile, 'utf8').trim();
        if (path.isAbsolute(val)) cwd = val;
      } catch {}
    }

    bucket.source.sessionsScanned += 1;
    const usageAcc = createTokenAccumulator();

    if (file.endsWith('.json')) {
      let doc;
      try {
        doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch (err) {
        bucket.source.warnings.push(`${path.basename(file)}: ${err?.message || err}`);
        continue;
      }
      const sid = doc?.sessionId || path.basename(file, '.json');
      let title = doc?.title || null;
      let sessLastTs = normalizeTimestamp(doc?.lastUpdated || doc?.startTime, st.mtimeMs);
      let sessHuman = 0;
      let sessDelegated = 0;
      const msgs = Array.isArray(doc?.messages) ? doc.messages : [];
      for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i];
        if (!m) continue;
        if (m.model || m.tokens || m.usage) {
          addUsageToAcc(usageAcc, m.model, null, m.tokens || m.usage, m.id || null);
        }
        if (m.type !== 'user') continue;
        const rec = pushClassified(bucket, spec, {
          rawText: extractContentText(m.content),
          meta: { runtime: 'gemini' },
          timestamp: normalizeTimestamp(m.timestamp || m.time),
          sessionId: sid,
          sessionTitle: title,
          cwd,
          homeDir,
          messageKey: m.id || `msg_${i}`,
          index: i
        });
        if (!rec) continue;
        if (!title) title = rec.sessionTitle;
        if (rec.timestamp && (!sessLastTs || rec.timestamp > sessLastTs)) sessLastTs = rec.timestamp;
        if (rec.classification === 'delegated') sessDelegated += 1;
        else sessHuman += 1;
      }
      bucket.sessionMetrics.push(
        buildSessionMetric({
          sessionId: sid,
          software: spec.software,
          agent: spec.agent,
          runtime: spec.runtime,
          title,
          cwd,
          homeDir,
          model: usageAcc.model,
          modelProvider: usageAcc.modelProvider,
          ...accToMetricFields(usageAcc),
          humanInputs: sessHuman,
          delegatedInputs: sessDelegated,
          lastTimestamp: sessLastTs
        })
      );
    } else {
      let sid = path.basename(file, '.jsonl');
      let fallbackTs = normalizeTimestamp(null, st.mtimeMs);
      const pending = [];
      try {
        await streamJsonlLines(
          file,
          (line) =>
            line.includes('"user"') ||
            line.includes('"sessionId"') ||
            line.includes('"$set"') ||
            line.includes('"model"') ||
            line.includes('"tokens"'),
          (r, idx) => {
            if (r.sessionId && typeof r.sessionId === 'string') sid = r.sessionId;
            if (r.startTime || r.lastUpdated) {
              fallbackTs = normalizeTimestamp(r.lastUpdated || r.startTime) || fallbackTs;
            }
            if (r.$set?.lastUpdated) {
              fallbackTs = normalizeTimestamp(r.$set.lastUpdated) || fallbackTs;
            }
            if (r.model || r.tokens || r.usage) {
              addUsageToAcc(usageAcc, r.model, null, r.tokens || r.usage, r.id || null);
            }
            if (r.type === 'user') {
              pending.push({
                rawText: extractContentText(r.content),
                ts: normalizeTimestamp(r.timestamp || r.time),
                id: r.id || `line_${idx}`,
                idx
              });
            }
          }
        );
      } catch (err) {
        bucket.source.warnings.push(`${path.basename(file)}: ${err?.message || err}`);
        continue;
      }
      let sessHuman = 0;
      let sessDelegated = 0;
      let sessLastTs = fallbackTs;
      let resolvedTitle = null;
      for (const u of pending) {
        const rec = pushClassified(bucket, spec, {
          rawText: u.rawText,
          meta: { runtime: 'gemini' },
          timestamp: u.ts,
          sessionId: sid,
          sessionTitle: resolvedTitle,
          cwd,
          homeDir,
          messageKey: u.id,
          index: u.idx
        });
        if (!rec) continue;
        if (!resolvedTitle) resolvedTitle = rec.sessionTitle;
        if (rec.timestamp && (!sessLastTs || rec.timestamp > sessLastTs)) sessLastTs = rec.timestamp;
        if (rec.classification === 'delegated') sessDelegated += 1;
        else sessHuman += 1;
      }
      bucket.sessionMetrics.push(
        buildSessionMetric({
          sessionId: sid,
          software: spec.software,
          agent: spec.agent,
          runtime: spec.runtime,
          title: resolvedTitle,
          cwd,
          homeDir,
          model: usageAcc.model,
          modelProvider: usageAcc.modelProvider,
          ...accToMetricFields(usageAcc),
          humanInputs: sessHuman,
          delegatedInputs: sessDelegated,
          lastTimestamp: sessLastTs
        })
      );
    }
  }

  return bucket;
}

async function collectPi(spec, homeDir) {
  const bucket = {
    source: createSourceStats(spec, homeDir),
    records: [],
    delegated: [],
    sessionMetrics: [],
    secretsRedacted: 0
  };
  if (!safePathExists(spec.rootPath)) return bucket;

  const realRoot = safeRealpath(spec.rootPath);
  bucket.source.status = 'available';

  const sessionsDir = path.join(realRoot, 'sessions');
  if (!safePathExists(sessionsDir)) return bucket;

  const files = walkMatchingFiles(sessionsDir, (f) => f.endsWith('.jsonl'), 4);
  for (const file of files) {
    let st;
    try { st = fs.statSync(file); } catch { continue; }
    bucket.source.sessionsScanned += 1;

    let sid = path.basename(file, '.jsonl');
    let cwd = null;
    let fallbackTs = normalizeTimestamp(null, st.mtimeMs);
    const items = [];
    const tree = new Map();
    const usageAcc = createTokenAccumulator();
    let tip = null;

    try {
      await streamJsonlLines(file, null, (r, idx) => {
        if (r.type === 'session') {
          if (r.id) sid = r.id;
          if (r.cwd) cwd = r.cwd;
          if (r.timestamp) fallbackTs = normalizeTimestamp(r.timestamp);
          return;
        }
        if (r.type === 'model_change') {
          addUsageToAcc(usageAcc, r.modelId, r.provider, null);
        }
        if (typeof r.id === 'string') {
          tree.set(r.id, r);
          tip = r.id;
        }
        if (r.type === 'message') {
          if (r.message?.role === 'assistant') {
            addUsageToAcc(usageAcc, r.message.model, r.message.provider, r.message.usage, r.id || null);
          } else if (r.message?.role === 'user') {
            items.push({ r, idx });
          }
        }
      });
    } catch (err) {
      bucket.source.warnings.push(`${path.basename(file)}: ${err?.message || err}`);
      continue;
    }

    let activeBranch = null;
    if (tip && tree.size > 0) {
      activeBranch = new Set();
      let cur = tip;
      let guard = 0;
      while (cur && guard++ < 50000) {
        if (activeBranch.has(cur)) break;
        activeBranch.add(cur);
        cur = tree.get(cur)?.parentId;
      }
    }

    let sessHuman = 0;
    let sessDelegated = 0;
    let sessLastTs = fallbackTs;
    let resolvedTitle = null;

    for (const { r, idx } of items) {
      if (activeBranch && typeof r.id === 'string' && !activeBranch.has(r.id)) continue;
      const rawText = extractContentText(r.message?.content);
      const ts = normalizeTimestamp(r.timestamp);
      const rec = pushClassified(bucket, spec, {
        rawText,
        meta: { runtime: 'pi' },
        timestamp: ts,
        sessionId: sid,
        sessionTitle: resolvedTitle,
        cwd,
        homeDir,
        messageKey: r.id || `line_${idx}`,
        index: idx
      });
      if (!rec) continue;
      if (!resolvedTitle) resolvedTitle = rec.sessionTitle;
      if (rec.timestamp && (!sessLastTs || rec.timestamp > sessLastTs)) sessLastTs = rec.timestamp;
      if (rec.classification === 'delegated') sessDelegated += 1;
      else sessHuman += 1;
    }

    bucket.sessionMetrics.push(
      buildSessionMetric({
        sessionId: sid,
        software: spec.software,
        agent: spec.agent,
        runtime: spec.runtime,
        title: resolvedTitle,
        cwd,
        homeDir,
        model: usageAcc.model,
        modelProvider: usageAcc.modelProvider,
        ...accToMetricFields(usageAcc),
        humanInputs: sessHuman,
        delegatedInputs: sessDelegated,
        lastTimestamp: sessLastTs
      })
    );
  }

  return bucket;
}

async function collectGrok(spec, homeDir) {
  const bucket = {
    source: createSourceStats(spec, homeDir),
    records: [],
    delegated: [],
    sessionMetrics: [],
    secretsRedacted: 0
  };
  if (!safePathExists(spec.rootPath)) return bucket;

  const realRoot = safeRealpath(spec.rootPath);
  bucket.source.status = 'available';

  const sessionsDir = path.join(realRoot, 'sessions');
  if (!safePathExists(sessionsDir)) return bucket;

  const summaryFiles = walkMatchingFiles(sessionsDir, (_f, name) => name === 'summary.json', 4);
  for (const summaryFile of summaryFiles) {
    let summary;
    try {
      summary = JSON.parse(fs.readFileSync(summaryFile, 'utf8'));
    } catch {
      continue;
    }
    const sessionDir = path.dirname(summaryFile);
    const sid = summary?.info?.id || path.basename(sessionDir);
    const cwd = summary?.info?.cwd || null;
    const title = summary?.generated_title || summary?.session_summary || null;
    const chatFile = path.join(sessionDir, 'chat_history.jsonl');
    if (!regularInside(sessionDir, chatFile)) continue;

    bucket.source.sessionsScanned += 1;
    let st;
    try { st = fs.statSync(chatFile); } catch { continue; }
    const created = normalizeTimestamp(summary?.created_at);
    const ended = normalizeTimestamp(summary?.last_active_at || summary?.updated_at);
    const fallbackTs = created && ended && created <= ended &&
      new Date(created).getFullYear() === new Date(ended).getFullYear() ? created : null;
    const usageAcc = createTokenAccumulator();
    addUsageToAcc(usageAcc, summary?.current_model_id || summary?.model_id || summary?.model, null, null);

    let sessHuman = 0;
    let sessDelegated = 0;
    let sessLastTs = fallbackTs;
    let resolvedTitle = title;

    try {
      await streamJsonlLines(
        chatFile,
        (line) => line.includes('"user"') || line.includes('"model') || line.includes('"usage"'),
        (r, idx) => {
          if (r.model_id || r.model || r.usage) {
            addUsageToAcc(usageAcc, r.model_id || r.model, null, r.usage, r.id || r.uuid || null);
          }
          if (r.type !== 'user') return;
          const rawText = extractContentText(r.content);
          const ts = normalizeTimestamp(r.timestamp || r.time || r.created_at);
          const rec = pushClassified(bucket, spec, {
            rawText,
            meta: {
              runtime: 'grok',
              isMeta: r.isMeta === true,
              synthetic: r.synthetic === true,
              syntheticReason: r.synthetic_reason || null
            },
            timestamp: ts || fallbackTs,
            sessionId: sid,
            sessionTitle: resolvedTitle,
            cwd,
            homeDir,
            messageKey: r.id || r.uuid || `line_${idx}`,
            index: idx
          });
          if (!rec) return;
          if (!ts && fallbackTs) {
            rec.estimated = true;
            // All estimates share the session timestamp, even if a user
            // legitimately typed the same instruction more than once.
            if (!rec.messageKey) rec.messageKey = 'estimated-' + idx;
          }
          if (!resolvedTitle) resolvedTitle = rec.sessionTitle;
          if (rec.timestamp && (!sessLastTs || rec.timestamp > sessLastTs)) sessLastTs = rec.timestamp;
          if (rec.classification === 'delegated') sessDelegated += 1;
          else sessHuman += 1;
        }
      );
    } catch (err) {
      bucket.source.warnings.push(`${path.basename(chatFile)}: ${err?.message || err}`);
    }

    bucket.sessionMetrics.push(
      buildSessionMetric({
        sessionId: sid,
        software: spec.software,
        agent: spec.agent,
        runtime: spec.runtime,
        title: resolvedTitle,
        cwd,
        homeDir,
        model: usageAcc.model,
        modelProvider: usageAcc.modelProvider,
        ...accToMetricFields(usageAcc),
        humanInputs: sessHuman,
        delegatedInputs: sessDelegated,
        lastTimestamp: sessLastTs
      })
    );
  }

  return bucket;
}

export function getJsonlSourceSpecs(homeDir = os.homedir()) {
  return [
    {
      id: 'claude',
      software: 'Claude Code',
      runtime: 'claude',
      agent: 'Claude Code',
      rootPath: path.join(homeDir, '.claude'),
      collector: collectClaudeOrBuddy
    },
    {
      id: 'kimi',
      software: 'Kimi Code',
      runtime: 'kimi',
      agent: 'Kimi Code',
      rootPath: path.join(homeDir, '.kimi-code'),
      sessionDirs: () => kimiSessionDirs(homeDir),
      collector: collectKimi
    },
    {
      id: 'gemini',
      software: 'Gemini CLI',
      runtime: 'gemini',
      agent: 'Gemini CLI',
      rootPath: path.join(homeDir, '.gemini'),
      collector: collectGemini
    },
    {
      id: 'workbuddy',
      software: 'WorkBuddy',
      runtime: 'workbuddy',
      agent: 'WorkBuddy',
      rootPath: path.join(homeDir, '.workbuddy'),
      collector: collectClaudeOrBuddy
    },
    {
      id: 'codebuddy',
      software: 'CodeBuddy',
      runtime: 'codebuddy',
      agent: 'CodeBuddy',
      rootPath: path.join(homeDir, '.codebuddy'),
      collector: collectClaudeOrBuddy
    },
    {
      id: 'pi',
      software: 'Pi',
      runtime: 'pi',
      agent: 'Pi',
      rootPath: path.join(homeDir, '.pi', 'agent'),
      collector: collectPi
    },
    {
      id: 'grok',
      software: 'Grok',
      runtime: 'grok',
      agent: 'Grok',
      rootPath: path.join(homeDir, '.grok'),
      collector: collectGrok
    }
  ];
}

export function listJsonlSources(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const filterSet = resolveFilterSet(options);
  return getJsonlSourceSpecs(homeDir)
    .filter(spec => matchesSourceSpec(spec, filterSet))
    .map(spec => {
      const dirs = spec.sessionDirs?.();
      const exists = dirs ? dirs.length > 0 : safePathExists(spec.rootPath);
      return {
        id: spec.id,
        name: spec.agent,
        software: spec.software,
        runtime: spec.runtime,
        agent: spec.agent,
        status: exists ? 'available' : 'missing',
        exists,
        symlink: isSymlinkPath(dirs?.[0]?.profile || spec.rootPath),
        path: sanitizeSourcePath(dirs?.[0]?.profile || spec.rootPath, homeDir)
      };
    });
}

export async function collectJsonlAgents(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const filterSet = resolveFilterSet(options);
  const specs = getJsonlSourceSpecs(homeDir).filter(spec => matchesSourceSpec(spec, filterSet));
  const sources = [];
  const records = [];
  const delegated = [];
  const sessionMetrics = [];
  let secretsRedacted = 0;

  for (const spec of specs) {
    const res = await spec.collector(spec, homeDir);
    sources.push(res.source);
    for (const record of res.records) records.push(record);
    for (const record of res.delegated) delegated.push(record);
    for (const record of res.sessionMetrics) sessionMetrics.push(record);
    secretsRedacted += res.secretsRedacted;
  }

  return { sources, records, delegated, sessionMetrics, secretsRedacted };
}
