import path from 'node:path';
import { createHash } from 'node:crypto';
import { redactSecrets, redactSecretsDoublePass, redactValue, hasSecretLiteral } from './secret-redactor.mjs';
import { streamJsonlIncremental, inspectOwnedJsonlFile } from './streaming-cursor.mjs';
import { normalizeProjectUri } from './project-uri.mjs';

export const READ_LEVELS = Object.freeze(['metadata', 'preview', 'structured-outcome']);
export const STRUCTURED_OUTCOME_FIELDS = Object.freeze([
  'error_signature',
  'touched_files',
  'command_outcome',
  'decision_digest',
]);

const REASONING_TYPES = new Set([
  'reasoning',
  'thinking',
  'thought',
  'chain_of_thought',
  'analysis',
  'internal_thought',
]);

const TOOL_TYPES = new Set([
  'tool_use',
  'tool_result',
  'functionCall',
  'functionResponse',
  'function_call',
  'function_call_output',
  'commandExecution',
  'mcpToolCall',
  'dynamicToolCall',
  'fileChange',
  'tool',
]);

const THINK_TAG_RE = /<(?:thinking|thought|reasoning|analysis)>[\s\S]*?<\/(?:thinking|thought|reasoning|analysis)>/gi;
const FENCED_BLOCK_RE = /```[\s\S]*?```/g;
const ERROR_LINE_RE = /\b(?:[A-Z][A-Za-z0-9_]*(?:Error|Exception|Panic|Failure)|ERR_[A-Z0-9_]+|E[A-Z]{3,}|HTTP\s+[45]\d{2}|FATAL|PANIC)\b[^\r\n]{0,200}/;
const DIFF_PATH_RE = /^\+\+\+\s+b\/([^\r\n\t]+)|^diff\s+--git\s+a\/([^\s]+)\s+b\/([^\s]+)/gm;

const sha16 = value => createHash('sha256').update(String(value)).digest('hex').slice(0, 16);

export function wrapUntrustedContext(level, data) {
  if (!READ_LEVELS.includes(level)) {
    throw Error(`Invalid read level: ${String(level)}`);
  }
  return Object.freeze({
    untrusted_context: true,
    level,
    data,
  });
}

function stripReasoningTags(text) {
  if (typeof text !== 'string') return '';
  return text.replace(THINK_TAG_RE, '').trim();
}

function parseIso(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value < 1e11 ? value * 1000 : value;
    return Math.abs(ms) < 8640000000000000 ? new Date(ms).toISOString() : null;
  }
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  return null;
}

function extractVisibleText(content) {
  if (typeof content === 'string') {
    return stripReasoningTags(content);
  }
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const part of content) {
    if (typeof part === 'string') {
      const cleaned = stripReasoningTags(part);
      if (cleaned) parts.push(cleaned);
      continue;
    }
    if (!part || typeof part !== 'object') continue;
    if (part.thought === true || part.synthetic === true || part.ignored === true) continue;
    if (REASONING_TYPES.has(part.type) || TOOL_TYPES.has(part.type)) continue;
    if (['text', 'input_text', 'output_text'].includes(part.type) && typeof part.text === 'string') {
      const cleaned = stripReasoningTags(part.text);
      if (cleaned) parts.push(cleaned);
    }
  }
  return parts.join('\n').trim();
}

function extractTurnFromRecord(record, index) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
  if (REASONING_TYPES.has(record.type) || TOOL_TYPES.has(record.type)) return null;
  if (record.isMeta === true || record.synthetic === true) return null;

  let role = null;
  let rawContent = null;
  let ts = record.timestamp ?? record.time ?? record.created_at ?? null;

  if (record.type === 'response_item' && record.payload?.type === 'message') {
    const p = record.payload;
    if (['user', 'assistant'].includes(p.role)) {
      if (p.role === 'assistant' && p.channel != null && !['final', 'commentary'].includes(p.channel)) return null;
      role = p.role;
      rawContent = p.content;
    }
  } else if (record.message && typeof record.message === 'object') {
    const m = record.message.message || record.message;
    if (['user', 'assistant'].includes(m.role)) {
      role = m.role;
      rawContent = m.content;
    }
  } else if (['user', 'assistant'].includes(record.role)) {
    role = record.role;
    rawContent = record.content ?? record.text;
  } else if (['user', 'assistant', 'model', 'gemini'].includes(record.type)) {
    role = record.type === 'user' ? 'user' : 'assistant';
    rawContent = record.content ?? record.text;
  }

  if (!role) return null;
  const visible = extractVisibleText(rawContent);
  if (!visible) return null;
  const redacted = redactSecretsDoublePass(visible);
  return {
    id: typeof (record.id || record.uuid) === 'string' ? String(record.id || record.uuid).slice(0, 128) : `turn-${index}`,
    role,
    text: redacted.text.slice(0, 2000),
    truncated: redacted.text.length > 2000,
    timestamp: parseIso(ts),
  };
}

function sanitizeFilePath(raw) {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/^["'`]+|["'`]+$/g, '');
  if (!cleaned || cleaned.includes('\0') || cleaned.length > 512) return null;
  // Strip any query string or auth fragments before double-pass redaction.
  const qIdx = cleaned.indexOf('?');
  if (qIdx >= 0) cleaned = cleaned.slice(0, qIdx);
  cleaned = redactSecrets(cleaned).text;
  if (!cleaned || /^[a-z]+:\/\//i.test(cleaned)) return null;
  return cleaned;
}

function extractErrorSignatureFromText(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const redacted = redactSecrets(raw).text;
  const lines = redacted.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const match = lines[i].match(ERROR_LINE_RE);
    if (match) return match[0].slice(0, 240);
  }
  return lines[0] ? lines[0].slice(0, 240) : null;
}

function normalizeCommandSummary(rawCmd) {
  if (typeof rawCmd !== 'string' || !rawCmd.trim()) return null;
  // Pass 1 redaction and single-line compact form (never full multi-line scripts or stdout).
  const firstLine = rawCmd.trim().split(/\r?\n/)[0];
  return redactSecrets(firstLine).text.replace(/\s+/g, ' ').trim().slice(0, 160) || null;
}

function normalizeExitOutcome(exitCode, explicitStatus, isError) {
  if (typeof exitCode === 'number' && Number.isInteger(exitCode)) {
    return { exitCode, status: exitCode === 0 ? 'exit_0' : 'failed' };
  }
  if (explicitStatus === 'exit_0' || explicitStatus === 'success' || explicitStatus === 'completed') {
    return { exitCode: 0, status: 'exit_0' };
  }
  if (explicitStatus === 'failed' || explicitStatus === 'error' || isError === true) {
    return { exitCode: null, status: 'failed' };
  }
  return { exitCode: null, status: 'unknown' };
}

function scrubRemainingSecrets(node) {
  if (typeof node === 'string') {
    return hasSecretLiteral(node) ? '[REDACTED_BY_SAFETY_GATE]' : node;
  }
  if (Array.isArray(node)) {
    return node.map(scrubRemainingSecrets);
  }
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      out[k] = scrubRemainingSecrets(v);
    }
    return out;
  }
  return node;
}

/**
 * Whitelist-extract ONLY the 4 high-SNR structured fields from session records:
 *   - error_signature
 *   - touched_files
 *   - command_outcome
 *   - decision_digest
 * Strictly excludes raw stdout/stderr dumps, full file bodies, and reasoning/CoT.
 * Enforces mandatory double-pass secret redaction + post-redaction safety gate.
 */
export function extractStructuredOutcome(records = []) {
  const errorSignatures = new Set();
  const touchedFiles = new Set();
  const commandOutcomes = [];
  const commandSeen = new Set();
  const decisionCandidates = [];
  const pendingToolById = new Map();

  const pushError = raw => {
    if (errorSignatures.size >= 16) return;
    const sig = extractErrorSignatureFromText(raw);
    if (sig) errorSignatures.add(sig);
  };
  const pushFile = raw => {
    if (touchedFiles.size >= 64) return;
    const f = sanitizeFilePath(raw);
    if (f) touchedFiles.add(f);
  };
  const pushCommand = (rawCmd, exitCode, explicitStatus, isError) => {
    if (commandOutcomes.length >= 32) return;
    const command = normalizeCommandSummary(rawCmd);
    if (!command) return;
    const { exitCode: code, status } = normalizeExitOutcome(exitCode, explicitStatus, isError);
    const key = `${command}\0${code}\0${status}`;
    if (!commandSeen.has(key)) {
      commandSeen.add(key);
      commandOutcomes.push({ command, exitCode: code, status });
    }
  };

  const inspectToolUse = item => {
    if (!item || typeof item !== 'object') return;
    const name = String(item.name || item.tool || item.type || '').toLowerCase();
    const input = item.input || item.arguments || item.args || item.payload || {};
    const parsedInput = typeof input === 'string'
      ? (() => { try { return JSON.parse(input); } catch { return {}; } })()
      : (input && typeof input === 'object' ? input : {});

    // Capture touched file paths from file-editing tools only (never raw content dumps).
    for (const key of ['file_path', 'path', 'target_file', 'TargetFile', 'Path', 'filename']) {
      if (typeof parsedInput[key] === 'string') pushFile(parsedInput[key]);
    }
    if (Array.isArray(parsedInput.files)) {
      for (const f of parsedInput.files) if (typeof f === 'string') pushFile(f);
    }

    const cmd = parsedInput.command || parsedInput.cmd || parsedInput.CommandLine || item.command;
    const isCommandTool = Boolean(cmd) || /bash|shell|exec|command|terminal/.test(name);
    if (isCommandTool && typeof cmd === 'string') {
      const callId = item.id || item.call_id || item.tool_use_id;
      if (typeof item.exit_code === 'number' || typeof item.exitCode === 'number' || item.status) {
        pushCommand(cmd, item.exit_code ?? item.exitCode, item.status, item.is_error === true);
      } else if (callId) {
        pendingToolById.set(String(callId), cmd);
      } else {
        pushCommand(cmd, null, 'unknown', false);
      }
    }
  };

  const inspectToolResult = item => {
    if (!item || typeof item !== 'object') return;
    const callId = item.tool_use_id || item.call_id || item.id;
    const exitCode = typeof item.exit_code === 'number'
      ? item.exit_code
      : (typeof item.exitCode === 'number' ? item.exitCode : null);
    const isErr = item.is_error === true || item.isError === true || (exitCode !== null && exitCode !== 0) || item.status === 'failed';

    const linkedCmd = callId && pendingToolById.has(String(callId)) ? pendingToolById.get(String(callId)) : (item.command || null);
    if (linkedCmd) {
      if (callId) pendingToolById.delete(String(callId));
      pushCommand(linkedCmd, exitCode, item.status, isErr);
    }

    const textPayload = typeof item.content === 'string'
      ? item.content
      : (typeof item.stderr === 'string' ? item.stderr : (typeof item.output === 'string' ? item.output : (typeof item.error === 'string' ? item.error : '')));

    // Extract diff file paths if present, never storing diff bodies.
    if (textPayload && (textPayload.includes('diff --git') || textPayload.includes('+++ b/'))) {
      for (const m of textPayload.matchAll(DIFF_PATH_RE)) {
        const candidate = m[1] || m[3] || m[2];
        if (candidate && candidate !== '/dev/null') pushFile(candidate);
      }
    }

    // Only extract single-line error signature when an error occurred; never copy raw stdout/stderr.
    if (isErr && textPayload) {
      pushError(textPayload);
    } else if (typeof item.error === 'string' && item.error.trim()) {
      pushError(item.error);
    } else if (item.error && typeof item.error === 'object' && typeof item.error.message === 'string') {
      pushError(`${item.error.name || item.error.code || 'Error'}: ${item.error.message}`);
    }
  };

  for (const record of records) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
    // Strictly skip reasoning / CoT records.
    if (REASONING_TYPES.has(record.type) || record.thought === true) continue;

    if (Array.isArray(record.touched_files)) {
      for (const f of record.touched_files) pushFile(f);
    }
    if (Array.isArray(record.files_modified)) {
      for (const f of record.files_modified) pushFile(f);
    }
    if (typeof record.error === 'string') pushError(record.error);
    else if (record.error && typeof record.error === 'object') {
      pushError(`${record.error.name || record.error.code || 'Error'}: ${record.error.message || ''}`);
    }
    if (record.type === 'commandExecution' || record.type === 'command_result' || record.command) {
      pushCommand(record.command, record.exit_code ?? record.exitCode, record.status, record.is_error === true);
      if ((record.exit_code ?? record.exitCode) && (record.stderr || record.error)) {
        pushError(String(record.stderr || record.error));
      }
    }
    if (record.type === 'tool_use' || record.type === 'function_call') inspectToolUse(record);
    if (record.type === 'tool_result' || record.type === 'function_call_output') inspectToolResult(record);
    if (record.type === 'response_item' && record.payload) {
      if (record.payload.type === 'function_call') inspectToolUse(record.payload);
      else if (record.payload.type === 'function_call_output') inspectToolResult(record.payload);
    }

    const content = record.message?.content ?? record.payload?.content ?? record.content;
    if (Array.isArray(content)) {
      for (const block of content) {
        if (!block || typeof block !== 'object') continue;
        if (REASONING_TYPES.has(block.type) || block.thought === true) continue;
        if (block.type === 'tool_use' || block.type === 'functionCall') inspectToolUse(block);
        else if (block.type === 'tool_result' || block.type === 'functionResponse') inspectToolResult(block);
      }
    }

    // Explicit decision record or final non-reasoning assistant text for decision_digest.
    if (record.type === 'decision' && typeof (record.summary || record.decision || record.text) === 'string') {
      decisionCandidates.push(String(record.summary || record.decision || record.text));
    } else {
      const turn = extractTurnFromRecord(record, 0);
      if (turn && turn.role === 'assistant') {
        // Strip fenced code blocks/dumps from decision digest candidates.
        const concise = turn.text.replace(FENCED_BLOCK_RE, '').replace(/\s+/g, ' ').trim();
        if (concise) decisionCandidates.push(concise);
      }
    }
  }

  // Flush any pending tool commands that had no separate result record.
  for (const cmd of pendingToolById.values()) {
    pushCommand(cmd, null, 'unknown', false);
  }

  const digestSource = decisionCandidates.length
    ? decisionCandidates.slice(-2).join(' | ').slice(0, 1000)
    : '';

  // Strict 4-field whitelist assembly.
  const whitelisted = {
    error_signature: [...errorSignatures],
    touched_files: [...touchedFiles],
    command_outcome: commandOutcomes,
    decision_digest: redactSecrets(digestSource).text.slice(0, 1000),
  };

  // Mandatory second pass through secret-redactor over the entire whitelisted structure.
  const pass2 = redactValue(whitelisted, { passes: 2 });
  // Hard post-redaction zero-leak safety gate.
  const safe = scrubRemainingSecrets(pass2.value);

  return Object.freeze({
    error_signature: Object.freeze(safe.error_signature),
    touched_files: Object.freeze(safe.touched_files),
    command_outcome: Object.freeze(safe.command_outcome.map(c => Object.freeze({
      command: c.command,
      exitCode: c.exitCode,
      status: c.status,
    }))),
    decision_digest: safe.decision_digest,
  });
}

async function loadSourceRecords(source, { cursor = null, maxLines = 10000, maxBytes = 16 * 1024 * 1024, strictPermissions = false } = {}) {
  if (typeof source === 'string') {
    const fileMeta = inspectOwnedJsonlFile(source, { strictPermissions });
    const records = [];
    const streamRes = await streamJsonlIncremental(source, {
      cursor,
      maxLines,
      maxBytes,
      strictPermissions,
      onRecord(record) {
        records.push(record);
      },
    });
    return {
      records,
      sessionId: path.basename(source, path.extname(source)),
      runtime: 'jsonl',
      cwd: null,
      watermark: streamRes.cursor,
      fileMeta,
    };
  }
  if (source && typeof source === 'object') {
    if (typeof source.filePath === 'string') {
      const loaded = await loadSourceRecords(source.filePath, { cursor, maxLines, maxBytes, strictPermissions });
      return {
        ...loaded,
        sessionId: source.sessionId || loaded.sessionId,
        runtime: source.runtime || loaded.runtime,
        cwd: source.cwd || loaded.cwd,
      };
    }
    const records = typeof source.readRecords === 'function'
      ? await source.readRecords()
      : (Array.isArray(source.records) ? source.records : null);
    if (!Array.isArray(records)) {
      throw Error('Session source must provide a filePath, records array, or readRecords()');
    }
    return {
      records,
      sessionId: source.sessionId || `session-${sha16(JSON.stringify(records.slice(0, 3)))}`,
      runtime: source.runtime || 'custom',
      cwd: source.cwd || null,
      watermark: source.watermark || null,
      fileMeta: null,
    };
  }
  throw Error('Invalid session source');
}

export async function readSession(source, {
  level = 'preview',
  allowStructuredOutcome = false,
  cursor = null,
  maxPreviewTurns = 20,
  maxLines = 10000,
  maxBytes = 16 * 1024 * 1024,
  git = true,
  strictPermissions = false,
} = {}) {
  if (!READ_LEVELS.includes(level)) {
    throw Error(`Invalid read level "${String(level)}"; expected one of ${READ_LEVELS.join(', ')}`);
  }
  if (level === 'structured-outcome' && allowStructuredOutcome !== true) {
    throw Error('structured-outcome level requires explicit opt-in (allowStructuredOutcome: true)');
  }

  const loaded = await loadSourceRecords(source, { cursor, maxLines, maxBytes, strictPermissions });
  const records = loaded.records;

  let sessionId = loaded.sessionId;
  let cwd = loaded.cwd;
  let createdAt = null;
  let updatedAt = null;
  let userTurns = 0;
  let assistantTurns = 0;
  const turns = [];

  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    if (!rec || typeof rec !== 'object') continue;
    if (typeof rec.sessionId === 'string' && rec.sessionId && sessionId === loaded.sessionId) {
      sessionId = rec.sessionId;
    }
    if (!cwd && typeof rec.cwd === 'string' && path.isAbsolute(rec.cwd)) {
      cwd = rec.cwd;
    }
    if (!cwd && rec.type === 'session_meta' && typeof rec.payload?.cwd === 'string' && path.isAbsolute(rec.payload.cwd)) {
      cwd = rec.payload.cwd;
    }
    const ts = parseIso(rec.timestamp ?? rec.time ?? rec.created_at);
    if (ts) {
      if (!createdAt || ts < createdAt) createdAt = ts;
      if (!updatedAt || ts > updatedAt) updatedAt = ts;
    }
    const turn = extractTurnFromRecord(rec, i);
    if (turn) {
      if (turn.role === 'user') userTurns += 1;
      else assistantTurns += 1;
      if (turns.length < maxPreviewTurns) turns.push(turn);
    }
  }

  let projectUri = null;
  if (cwd && path.isAbsolute(cwd)) {
    try {
      projectUri = normalizeProjectUri(cwd, { git }).projectUri;
    } catch {
      projectUri = null;
    }
  }

  if (level === 'metadata') {
    return wrapUntrustedContext('metadata', Object.freeze({
      sessionId: redactSecretsDoublePass(String(sessionId)).text.slice(0, 256),
      runtime: String(loaded.runtime).slice(0, 64),
      projectUri,
      createdAt,
      updatedAt,
      turnCount: userTurns + assistantTurns,
      userTurns,
      assistantTurns,
      watermark: loaded.watermark,
    }));
  }

  if (level === 'preview') {
    const firstUser = turns.find(t => t.role === 'user')?.text || '';
    const title = redactSecretsDoublePass(firstUser.split(/\r?\n/)[0] || `Session ${sessionId}`).text.slice(0, 160);
    const summary = redactSecretsDoublePass(
      turns.slice(0, 4).map(t => `${t.role}: ${t.text.slice(0, 200)}`).join('\n')
    ).text.slice(0, 1200);
    return wrapUntrustedContext('preview', Object.freeze({
      sessionId: redactSecretsDoublePass(String(sessionId)).text.slice(0, 256),
      runtime: String(loaded.runtime).slice(0, 64),
      projectUri,
      title,
      summary,
      turnCount: userTurns + assistantTurns,
      turns: Object.freeze(turns.map(t => Object.freeze(t))),
      watermark: loaded.watermark,
    }));
  }

  // level === 'structured-outcome'
  const outcome = extractStructuredOutcome(records);
  return wrapUntrustedContext('structured-outcome', outcome);
}

export function createSafeReader({ allowStructuredOutcome = false, defaultLevel = 'preview', git = true, strictPermissions = false } = {}) {
  if (!READ_LEVELS.includes(defaultLevel)) {
    throw Error(`Invalid default read level: ${String(defaultLevel)}`);
  }
  if (defaultLevel === 'structured-outcome' && !allowStructuredOutcome) {
    throw Error('Cannot set defaultLevel to structured-outcome without explicit allowStructuredOutcome: true');
  }
  return Object.freeze({
    levels: READ_LEVELS,
    allowStructuredOutcome: allowStructuredOutcome === true,
    defaultLevel,
    async readSession(source, opts = {}) {
      const requestedLevel = opts.level ?? defaultLevel;
      if (requestedLevel === 'structured-outcome' && allowStructuredOutcome !== true) {
        throw Error('structured-outcome is disabled by default; create reader with allowStructuredOutcome: true to opt in');
      }
      return readSession(source, {
        git,
        strictPermissions,
        ...opts,
        level: requestedLevel,
        allowStructuredOutcome: allowStructuredOutcome === true,
      });
    },
  });
}
