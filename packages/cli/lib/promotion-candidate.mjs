import { exact, scopeName, str, stamp, revision, sha, PROPOSAL_KINDS } from './context-protocol.mjs';
import { isProjectUri } from './project-uri.mjs';
import { hasSecretLiteral, redactSecretsDoublePass } from './secret-redactor.mjs';

export const PROMOTION_SCHEMA = 'promotion.candidate/1';
export const HANDOFF_MODES = Object.freeze([
  'manual-review',
  'proposal-draft',
  'shadow-eval',
  'read-only-bundle',
]);
export const WATERMARK_KINDS = Object.freeze([
  'jsonl-cursor',
  'spider-foldermap',
  'context-batch',
  'sqlite-snapshot',
]);
export const DELTA_OPERATIONS = Object.freeze([
  'add',
  'refine',
  'supersede',
  'deprecate',
]);

const HASH64_RE = /^[a-f0-9]{64}$/;
const CANDIDATE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{7,127}$/;
const DEV_INO_RE = /^\d+:\d+$/;

function fail(message) {
  throw Error(message);
}

function validateEvidenceRef(raw) {
  exact(raw, ['provider', 'scope', 'node_id', 'digest', 'project_uri', 'locator'], 'evidence_ref');
  const provider = scopeName(raw.provider, 'evidence_ref.provider');
  const scope = scopeName(raw.scope, 'evidence_ref.scope');
  const node_id = str(raw.node_id, 512, 'evidence_ref.node_id');
  if (typeof raw.digest !== 'string' || !HASH64_RE.test(raw.digest)) {
    fail('Invalid evidence_ref.digest (expected 64-hex SHA-256)');
  }
  const out = { provider, scope, node_id, digest: raw.digest };
  if (raw.project_uri !== undefined && raw.project_uri !== null) {
    if (!isProjectUri(raw.project_uri)) fail('Invalid evidence_ref.project_uri');
    out.project_uri = raw.project_uri;
  }
  if (raw.locator !== undefined && raw.locator !== null) {
    exact(raw.locator, ['messageId', 'offset', 'revision', 'sourceRef', 'watermark'], 'evidence_ref.locator');
    const loc = {};
    for (const k of ['messageId', 'sourceRef', 'revision', 'watermark']) {
      if (raw.locator[k] !== undefined) loc[k] = str(raw.locator[k], 512, `evidence_ref.locator.${k}`);
    }
    if (raw.locator.offset !== undefined) loc.offset = revision(raw.locator.offset, 'evidence_ref.locator.offset');
    out.locator = Object.freeze(loc);
  }
  return Object.freeze(out);
}

function validateSourceWatermark(raw) {
  exact(raw, ['kind', 'revision', 'dev_ino', 'byte_offset', 'captured_at'], 'source_watermark');
  if (!WATERMARK_KINDS.includes(raw.kind)) fail('Invalid source_watermark.kind');
  const rev = str(raw.revision, 512, 'source_watermark.revision');
  const out = { kind: raw.kind, revision: rev };
  if (raw.dev_ino !== undefined && raw.dev_ino !== null) {
    if (typeof raw.dev_ino !== 'string' || !DEV_INO_RE.test(raw.dev_ino)) {
      fail('Invalid source_watermark.dev_ino');
    }
    out.dev_ino = raw.dev_ino;
  }
  if (raw.byte_offset !== undefined && raw.byte_offset !== null) {
    out.byte_offset = revision(raw.byte_offset, 'source_watermark.byte_offset');
  }
  if (raw.captured_at !== undefined && raw.captured_at !== null) {
    out.captured_at = stamp(raw.captured_at);
  }
  return Object.freeze(out);
}

function validateCapabilityDelta(raw) {
  exact(raw, ['kind', 'operation', 'title', 'summary', 'supersedes_ids', 'target_project_uri'], 'capability_delta');
  if (!PROPOSAL_KINDS.includes(raw.kind)) fail('Invalid capability_delta.kind');
  if (!DELTA_OPERATIONS.includes(raw.operation)) fail('Invalid capability_delta.operation');
  const title = str(raw.title, 500, 'capability_delta.title');
  const summary = str(raw.summary, 8000, 'capability_delta.summary');
  const out = { kind: raw.kind, operation: raw.operation, title, summary };
  if (raw.supersedes_ids !== undefined) {
    if (!Array.isArray(raw.supersedes_ids) || raw.supersedes_ids.length > 64) {
      fail('Invalid capability_delta.supersedes_ids');
    }
    const ids = raw.supersedes_ids.map(x => str(x, 512, 'supersedes ID'));
    if (new Set(ids).size !== ids.length) fail('Duplicate capability_delta.supersedes_ids');
    out.supersedes_ids = Object.freeze(ids);
  }
  if (raw.target_project_uri !== undefined && raw.target_project_uri !== null) {
    if (!isProjectUri(raw.target_project_uri)) fail('Invalid capability_delta.target_project_uri');
    out.target_project_uri = raw.target_project_uri;
  }
  return Object.freeze(out);
}

export function validatePromotionCandidate(raw) {
  exact(raw, [
    'schema',
    'candidate_id',
    'evidence_ref',
    'source_watermark',
    'handoff_mode',
    'capability_delta',
    'untrusted_context',
  ], 'promotion.candidate/1');

  if (raw.schema !== PROMOTION_SCHEMA) fail(`Unsupported promotion candidate schema: ${String(raw.schema)}`);
  if (typeof raw.candidate_id !== 'string' || !CANDIDATE_ID_RE.test(raw.candidate_id)) {
    fail('Invalid candidate_id');
  }
  if (!HANDOFF_MODES.includes(raw.handoff_mode)) {
    fail(`Invalid handoff_mode: ${String(raw.handoff_mode)}`);
  }
  if (raw.untrusted_context !== undefined && raw.untrusted_context !== true) {
    fail('promotion.candidate/1 must preserve untrusted_context: true');
  }

  const evidence_ref = validateEvidenceRef(raw.evidence_ref);
  const source_watermark = validateSourceWatermark(raw.source_watermark);
  const capability_delta = validateCapabilityDelta(raw.capability_delta);

  const candidate = Object.freeze({
    schema: PROMOTION_SCHEMA,
    candidate_id: raw.candidate_id,
    evidence_ref,
    source_watermark,
    handoff_mode: raw.handoff_mode,
    capability_delta,
    untrusted_context: true,
  });

  if (hasSecretLiteral(candidate)) {
    throw Object.assign(new Error('Secret literal detected in promotion.candidate/1 payload'), {
      code: 'SECRET_LITERAL_DETECTED',
    });
  }

  return candidate;
}

export function createPromotionCandidate({
  candidate_id,
  evidence_ref,
  source_watermark,
  handoff_mode = 'manual-review',
  capability_delta,
  redact = true,
} = {}) {
  if (!capability_delta || typeof capability_delta !== 'object' || Array.isArray(capability_delta)) {
    fail('capability_delta object is required');
  }
  const sanitizedDelta = redact
    ? {
        ...capability_delta,
        title: typeof capability_delta.title === 'string'
          ? redactSecretsDoublePass(capability_delta.title).text
          : capability_delta.title,
        summary: typeof capability_delta.summary === 'string'
          ? redactSecretsDoublePass(capability_delta.summary).text
          : capability_delta.summary,
      }
    : capability_delta;

  const normalizedEvidence = validateEvidenceRef(evidence_ref);
  const normalizedWatermark = validateSourceWatermark(source_watermark);
  const normalizedDelta = validateCapabilityDelta(sanitizedDelta);

  const computedId = candidate_id ?? sha([
    PROMOTION_SCHEMA,
    normalizedEvidence,
    normalizedWatermark,
    handoff_mode,
    normalizedDelta,
  ]);

  return validatePromotionCandidate({
    schema: PROMOTION_SCHEMA,
    candidate_id: computedId,
    evidence_ref: normalizedEvidence,
    source_watermark: normalizedWatermark,
    handoff_mode,
    capability_delta: normalizedDelta,
    untrusted_context: true,
  });
}

export function proposalToPromotionCandidate(proposal, {
  sourceWatermark,
  handoffMode = 'manual-review',
  operation = 'add',
  supersedesIds,
  projectUri,
} = {}) {
  if (!proposal || typeof proposal !== 'object') fail('Proposal object is required');
  const firstEvidence = Array.isArray(proposal.evidence) ? proposal.evidence[0] : null;
  if (!firstEvidence || !firstEvidence.id || !firstEvidence.digest) {
    fail('Proposal must carry at least one evidence {id, digest} entry');
  }
  return createPromotionCandidate({
    evidence_ref: {
      provider: proposal.provider,
      scope: proposal.scope,
      node_id: firstEvidence.id,
      digest: firstEvidence.digest,
      ...(projectUri ? { project_uri: projectUri } : {}),
    },
    source_watermark: sourceWatermark || {
      kind: 'context-batch',
      revision: `proposal:${proposal.id}:rev:${proposal.revision ?? 1}`,
    },
    handoff_mode: handoffMode,
    capability_delta: {
      kind: proposal.kind,
      operation,
      title: proposal.title,
      summary: proposal.body,
      ...(supersedesIds !== undefined ? { supersedes_ids: supersedesIds } : {}),
      ...(projectUri ? { target_project_uri: projectUri } : {}),
    },
  });
}
