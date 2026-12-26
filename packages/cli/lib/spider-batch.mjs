import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { normalizeBatch, scopeName, revision } from './context-protocol.mjs';
import { normalizeProjectUri, normalizeRootUri, canonicalizePath } from './project-uri.mjs';
import { redactSecretsDoublePass } from './secret-redactor.mjs';

export const VERIFIED_ANCHOR_ROLES = Object.freeze([
  'area',
  'project',
  'project_or_workspace_candidate',
  'knowledge_candidate',
  'documentation',
]);

const ANCHOR_ROLE_SET = new Set(VERIFIED_ANCHOR_ROLES);
const PROJECT_ROLES = new Set(['project', 'project_or_workspace_candidate']);
const KNOWLEDGE_ROLES = new Set(['knowledge_candidate', 'documentation']);
const MAX_FOLDERMAP_BYTES = 256 * 1024 * 1024;
const MAX_BATCH_NODES = 19000;

const sha256 = value => createHash('sha256').update(value).digest('hex');

function assertOwnedRegularFile(filePath) {
  if (typeof filePath !== 'string' || !filePath || !path.isAbsolute(filePath) || filePath.includes('\0')) {
    throw Error('Absolute path to Spider foldermap.json is required');
  }
  let st;
  try {
    st = fs.lstatSync(filePath);
  } catch (err) {
    throw Error(`Cannot read Spider foldermap: ${err.code || err.message}`);
  }
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1) {
    throw Error('Spider foldermap must be a regular, non-symlink file');
  }
  if (process.getuid && st.uid !== process.getuid()) {
    throw Error('Spider foldermap must be owned by the current user');
  }
  if (st.size <= 0 || st.size > MAX_FOLDERMAP_BYTES) {
    throw Error('Spider foldermap size out of bounds');
  }
  return st;
}

function parseRunTimestamp(runId) {
  if (typeof runId !== 'string' || !runId) return null;
  const match = runId.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))/);
  if (!match) return null;
  const ms = Date.parse(match[1]);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function cleanLabel(raw, fallback) {
  const base = typeof raw === 'string' && raw.trim() ? raw.trim() : fallback;
  const redacted = redactSecretsDoublePass(base).text;
  return (redacted.replace(/[\r\n\0]+/g, ' ').trim() || fallback).slice(0, 400);
}

function normalizeDirsMap(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw Error('Invalid Spider foldermap JSON object');
  }
  const dirById = new Map();
  if (Array.isArray(raw.dirs)) {
    for (const item of raw.dirs) {
      if (item && typeof item === 'object' && typeof item.id === 'string' && item.id) {
        dirById.set(item.id, item);
      }
    }
  } else if (raw.dirs && typeof raw.dirs === 'object') {
    for (const [key, item] of Object.entries(raw.dirs)) {
      if (item && typeof item === 'object') {
        const id = typeof item.id === 'string' && item.id ? item.id : key;
        dirById.set(id, { ...item, id });
      }
    }
  } else {
    throw Error('Spider foldermap missing dirs map');
  }
  return dirById;
}

export function spiderDocumentToBatch(raw, {
  contentHash = null,
  provider = 'spider',
  scope = 'foldermap',
  scopeRevision = 1,
  sequence = 1,
  git = true,
  execGit,
} = {}) {
  const cleanProvider = scopeName(provider, 'provider');
  const cleanScope = scopeName(scope, 'scope');
  const cleanScopeRevision = revision(scopeRevision, 'scopeRevision');
  const cleanSequence = revision(sequence, 'sequence');
  if (cleanSequence < 1) throw Error('Invalid sequence');

  const dirById = normalizeDirsMap(raw);
  const runs = Array.isArray(raw.runs) ? raw.runs : [];
  const latestRun = runs.length ? runs[runs.length - 1] : null;
  const latestRunId = typeof latestRun?.id === 'string' && latestRun.id ? latestRun.id : 'static';
  const occurredAt = parseRunTimestamp(latestRunId);
  const digest16 = (typeof contentHash === 'string' && /^[a-f0-9]{16,64}$/.test(contentHash)
    ? contentHash
    : sha256(JSON.stringify({ schema: raw.schema ?? null, latestRunId, total: dirById.size }))
  ).slice(0, 16);
  const watermark = `spider:${latestRunId}:${digest16}`.slice(0, 512);

  let totalDirs = 0;
  let keptAnchors = 0;
  let filteredUnclassified = 0;
  let filteredOther = 0;
  const byRole = {
    area: 0,
    project: 0,
    project_or_workspace_candidate: 0,
    knowledge_candidate: 0,
    documentation: 0,
  };

  // Pass 1: filter verified anchors and precompute deterministic URIs.
  const keptDirs = [];
  const areaUriByDirId = new Map();
  const projectUriByDirId = new Map();
  const projectFolderByDirId = new Map();

  for (const dir of dirById.values()) {
    totalDirs += 1;
    const role = typeof dir.role === 'string' ? dir.role : 'unclassified';
    if (!ANCHOR_ROLE_SET.has(role)) {
      if (role === 'unclassified') filteredUnclassified += 1;
      else filteredOther += 1;
      continue;
    }
    if (typeof dir.path !== 'string' || !path.isAbsolute(dir.path) || dir.path.includes('\0')) {
      filteredOther += 1;
      continue;
    }
    keptAnchors += 1;
    byRole[role] += 1;
    keptDirs.push(dir);
  }

  // Canonicalize area and project URIs first so child anchors resolve parent URIs deterministically.
  const nodeMap = new Map();
  const edgeMap = new Map();
  const addNode = (n, priority = 0) => {
    const key = `${n.kind}\0${n.id}`;
    const existing = nodeMap.get(key);
    if (!existing) {
      nodeMap.set(key, { node: n, priority });
      return;
    }
    if (priority > existing.priority || (priority === existing.priority && n.title.localeCompare(existing.node.title) < 0)) {
      nodeMap.set(key, { node: n, priority });
    }
  };
  const addEdge = (from, to, relation) => {
    if (from.kind === to.kind && from.id === to.id) return;
    const key = `${relation}\0${from.kind}\0${from.id}\0${to.kind}\0${to.id}`;
    if (!edgeMap.has(key)) {
      edgeMap.set(key, { from, to, relation, provenance: 'source-record' });
    }
  };

  const findAncestor = (dir, predicate) => {
    const visited = new Set([dir.id]);
    let curId = dir.parent_id;
    while (typeof curId === 'string' && curId && !visited.has(curId)) {
      visited.add(curId);
      const parent = dirById.get(curId);
      if (!parent) break;
      if (predicate(parent)) return parent;
      curId = parent.parent_id;
    }
    return null;
  };

  for (const dir of keptDirs) {
    if (dir.role !== 'area') continue;
    const rootUri = normalizeRootUri(dir.path);
    areaUriByDirId.set(dir.id, rootUri);
    const label = cleanLabel(dir.area || dir.folder || path.basename(canonicalizePath(dir.path)), 'Area');
    addNode({
      kind: 'Root',
      id: rootUri,
      title: `[area] ${label}`,
      visibility: 'metadata',
      occurredAt,
      status: 'active',
      state: 'active',
      locator: { sourceRef: rootUri, revision: watermark, watermark },
    }, 2);
  }

  for (const dir of keptDirs) {
    if (!PROJECT_ROLES.has(dir.role)) continue;
    const norm = normalizeProjectUri(dir.path, { git, execGit });
    projectUriByDirId.set(dir.id, norm.projectUri);
    projectFolderByDirId.set(dir.id, dir.folder || path.basename(norm.canonicalPath));
    const folderLabel = cleanLabel(dir.folder || path.basename(norm.canonicalPath), 'Project');
    const isVerifiedProject = dir.role === 'project';
    addNode({
      kind: 'Project',
      id: norm.projectUri,
      title: isVerifiedProject ? folderLabel : `${folderLabel} (workspace candidate)`,
      visibility: 'metadata',
      project_uri: norm.projectUri,
      occurredAt,
      status: isVerifiedProject ? 'active' : 'pending',
      state: 'active',
      locator: { sourceRef: norm.rootUri, revision: watermark, watermark },
    }, isVerifiedProject ? 2 : 1);

    const areaAnc = findAncestor(dir, d => d.role === 'area');
    if (areaAnc && areaUriByDirId.has(areaAnc.id)) {
      addEdge(
        { kind: 'Project', id: norm.projectUri },
        { kind: 'Root', id: areaUriByDirId.get(areaAnc.id) },
        'project_binds_root'
      );
    }
  }

  for (const dir of keptDirs) {
    if (!KNOWLEDGE_ROLES.has(dir.role)) continue;
    const rootUri = normalizeRootUri(dir.path);
    const projAnc = findAncestor(dir, d => PROJECT_ROLES.has(d.role) && projectUriByDirId.has(d.id));
    const ancProjUri = projAnc ? projectUriByDirId.get(projAnc.id) : null;
    const ancFolder = projAnc ? projectFolderByDirId.get(projAnc.id) : null;
    const selfFolder = dir.folder || path.basename(canonicalizePath(dir.path));
    const baseLabel = ancFolder ? `${ancFolder}/${selfFolder}` : selfFolder;
    const title = cleanLabel(`${baseLabel} [${dir.role}]`, dir.role);
    const isDocs = dir.role === 'documentation';
    const nodeObj = {
      kind: 'Knowledge',
      id: rootUri,
      title,
      visibility: 'metadata',
      projectId: ancProjUri,
      occurredAt,
      status: isDocs ? 'active' : 'pending',
      state: 'active',
      locator: { sourceRef: rootUri, revision: watermark, watermark },
    };
    if (ancProjUri) nodeObj.project_uri = ancProjUri;
    addNode(nodeObj, isDocs ? 2 : 1);

    if (ancProjUri) {
      addEdge(
        { kind: 'Knowledge', id: rootUri },
        { kind: 'Project', id: ancProjUri },
        'knowledge_about_project'
      );
    }
  }

  const nodes = [...nodeMap.values()]
    .map(x => x.node)
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));

  if (nodes.length > MAX_BATCH_NODES) {
    throw Error(`Spider anchor export exceeds batch node ceiling (${nodes.length} > ${MAX_BATCH_NODES})`);
  }

  const nodeKeys = new Set(nodes.map(n => `${n.kind}\0${n.id}`));
  const edges = [...edgeMap.values()]
    .filter(e => nodeKeys.has(`${e.from.kind}\0${e.from.id}`) && nodeKeys.has(`${e.to.kind}\0${e.to.id}`))
    .sort((a, b) =>
      a.relation.localeCompare(b.relation) ||
      a.from.kind.localeCompare(b.from.kind) ||
      a.from.id.localeCompare(b.from.id) ||
      a.to.kind.localeCompare(b.to.kind) ||
      a.to.id.localeCompare(b.to.id)
    );

  const batch = normalizeBatch({
    schema: 'context.batch/1',
    provider: cleanProvider,
    scope: cleanScope,
    scopeRevision: cleanScopeRevision,
    sequence: cleanSequence,
    mode: 'snapshot',
    nodes,
    edges,
  });

  return {
    batch,
    stats: {
      schema: typeof raw.schema === 'string' ? raw.schema : 'unknown',
      watermark,
      latestRunId,
      totalDirs,
      keptAnchors,
      filteredUnclassified,
      filteredOther,
      noiseRatio: totalDirs > 0 ? Number(((totalDirs - keptAnchors) / totalDirs).toFixed(4)) : 0,
      nodes: batch.nodes.length,
      edges: batch.edges.length,
      byRole,
    },
  };
}

export function spiderToBatch(foldermapPath, options = {}) {
  assertOwnedRegularFile(foldermapPath);
  const rawBytes = fs.readFileSync(foldermapPath);
  const contentHash = sha256(rawBytes);
  let doc;
  try {
    doc = JSON.parse(rawBytes.toString('utf8'));
  } catch {
    throw Error('Invalid Spider foldermap JSON');
  }
  return spiderDocumentToBatch(doc, { ...options, contentHash });
}
