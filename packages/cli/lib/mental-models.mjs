import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { identity, scopeName, sha, str } from './context-protocol.mjs';
import { redactSecretsDoublePass, redactValue } from './secret-redactor.mjs';

export const DOMAINS = Object.freeze([
  'ui-web',
  'paper-figures',
  'media-video-tts',
  'infra-builds',
  'security',
  'testing',
  'workflow',
  'general',
]);

const DOMAIN_SET = new Set(DOMAINS);
const LAYER_SET = new Set(['directive', 'experience']);
const POLARITY_SET = new Set(['forbid', 'require', 'prefer', 'replace', 'positive', 'negative', 'neutral']);

const DOMAIN_RULES = [
  ['security', /\b(?:secret|secrets|redaction|redact|token|tokens|credential|credentials|auth(?:entication|orization)?|oauth|jwt|pem|apikey|api[_-]?key|xss|csrf|ssrf|symlink|traversal|sandbox|permission|allowlist|whitelist|privacy|cve|vulnerability|encrypt|password)\b/i],
  ['paper-figures', /\b(?:paper|figure|figures|fig\.?|teaser|arxiv|latex|tikz|matplotlib|booktabs|cvpr|icml|neurips|siggraph|cvmj|citation|manuscript|ablation|caption|camera-ready)\b/i],
  ['media-video-tts', /\b(?:tts|doubao|voice|audio|video|remotion|ffmpeg|whisper|subtitle|subtitles|caption|sfx|youtube|bilibili|wemedia|render|mp4|wav|prores|chladni|lip-?sync)\b/i],
  ['ui-web', /\b(?:ui|ux|css|html|svg|canvas|tailwind|react|vue|svelte|shadcn|dark\s*mode|layout|viewport|responsive|aria|wcag|a11y|accessibility|frontend|dom|browser|playwright|button|modal|sidebar|font|typography|contrast)\b/i],
  ['testing', /\b(?:test|tests|unit\s*test|integration\s*test|e2e|assert|assertion|assertions|fixture|mock|stub|coverage|regression|flake|flaky|tdd|spec|node:test|jest|vitest|pytest)\b/i],
  ['infra-builds', /\b(?:build|builds|infra|docker|kubernetes|k8s|ci\/cd|github\s*actions|deploy|deployment|sqlite|database|migration|port|server|daemon|ssh|colab|gpu|cuda|nas|disk|sandisk|device-doctor|npm|cargo|rust|compile|wal)\b/i],
  ['workflow', /\b(?:workflow|process|sop|pipeline|checklist|handoff|protocol|review|approve|approval|triage|routing|orchestrat|swarm|subagent|policy|convention|rule|directive|guideline)\b/i],
];

const DIRECTIVE_RE = /\b(?:must|must\s+not|never|always|shall|shall\s+not|require[sd]?|enforce[sd]?|forbid|prohibit|mandatory|rule|policy|invariant|guardrail|do\s+not|don't|make\s+sure|prefer\s+.+\s+over|reject\s+if|block\s+when)\b/i;
const EXPERIENCE_RE = /\b(?:observed|encountered|happened|incident|root\s+cause|postmortem|symptom|discovered|workaround|debugged|resolved\s+by|fixed\s+by|experiment|measured|benchmark|reproduced|lesson\s+learned|tried)\b/i;
const NEGATIVE_POLARITY_RE = /\b(?:never|must\s+not|shall\s+not|do\s+not|don't|forbid|prohibit|avoid|ban|reject|block|fail(?:ed|ure)?|anti-pattern|broken|regression|vulnerable|leak|unsafe)\b/i;
const POSITIVE_POLARITY_RE = /\b(?:always|must|shall|prefer|enforce|require|recommend|verify|validate|ensure|succeed(?:ed)?|success|fixed|resolved|pass(?:ed)?|safe|use)\b/i;

const HASH64_RE = /^[a-f0-9]{64}$/;
const DIRECTIVES_SCHEMA = 'contextstudio.directives/1';

function tableExists(db, tableName) {
  const row = db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name=?").get(tableName);
  return Boolean(row?.ok);
}

function tableColumns(db, tableName) {
  if (!tableExists(db, tableName)) return new Set();
  return new Set(db.prepare(`PRAGMA table_info(${tableName})`).all().map(c => c.name));
}

function runInTransaction(db, fn) {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

function limitOf(value, fallback = 100, max = 1000) {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw Error('Invalid limit');
  }
  return value;
}

function normalizeTrustDomains(opts = {}) {
  if (opts.provider === '*' || opts.scope === '*') {
    throw Error('Wildcard provider or scope is not allowed');
  }
  if (opts.trustDomains === undefined) {
    const { provider, scope } = opts;
    if ((provider === undefined) !== (scope === undefined)) {
      throw Error('Provider and scope must be supplied together');
    }
    if (provider === undefined) return null;
    return [{ provider: scopeName(provider, 'provider'), scope: scopeName(scope) }];
  }
  if (!Array.isArray(opts.trustDomains) || opts.trustDomains.length === 0 || opts.trustDomains.length > 64) {
    throw Error('trustDomains must be a non-empty list');
  }
  const seen = new Set();
  const domains = [];
  for (const d of opts.trustDomains) {
    if (!d || typeof d !== 'object' || d.provider === '*' || d.scope === '*') {
      throw Error('Invalid trust domain');
    }
    const provider = scopeName(d.provider, 'provider');
    const scope = scopeName(d.scope);
    const key = `${provider}\0${scope}`;
    if (!seen.has(key)) {
      seen.add(key);
      domains.push({ provider, scope });
    }
  }
  if (opts.provider !== undefined || opts.scope !== undefined) {
    if ((opts.provider === undefined) !== (opts.scope === undefined)) {
      throw Error('Provider and scope must be supplied together');
    }
    const provider = scopeName(opts.provider, 'provider');
    const scope = scopeName(opts.scope);
    const matched = domains.filter(d => d.provider === provider && d.scope === scope);
    if (!matched.length) throw Error('Requested scope is outside trust domains');
    return matched;
  }
  return domains;
}

function scopeWhere(domains, alias = 'm') {
  if (!domains) return { sql: '1=1', args: [] };
  if (domains.length === 1) {
    return {
      sql: `${alias}.provider = ? AND ${alias}.scope = ?`,
      args: [domains[0].provider, domains[0].scope],
    };
  }
  return {
    sql: `(${domains.map(() => `(${alias}.provider = ? AND ${alias}.scope = ?)`).join(' OR ')})`,
    args: domains.flatMap(d => [d.provider, d.scope]),
  };
}

function resolveProjectIds(db, selectors, domains) {
  const ids = new Set();
  const hasNodes = tableExists(db, 'ctx_nodes');
  const scopeSql = scopeWhere(domains, 'n');
  for (const raw of selectors) {
    const sel = str(raw, 512, 'project identifier');
    ids.add(sel);
    if (hasNodes) {
      const matched = db.prepare(
        `SELECT n.id, n.native_id, n.project_uri FROM ctx_nodes n
         WHERE n.kind = 'Project'
           AND (n.id = ? OR n.native_id = ? OR n.project_uri = ?)
           AND COALESCE(n.lifecycle_state, '') NOT IN ('hard-revoke', 'soft-revoke')
           AND COALESCE(n.status, '') NOT IN ('hard-revoke', 'soft-revoke')
           AND ${scopeSql.sql}`
      ).all(sel, sel, sel, ...scopeSql.args);
      for (const m of matched) {
        ids.add(m.id);
        if (m.native_id) ids.add(m.native_id);
        if (m.project_uri) ids.add(m.project_uri);
      }
    }
  }
  return ids;
}

function resolveProjectFilter(db, opts = {}, domains = null) {
  if (opts._projectFilter) {
    return new Set([...(opts._projectFilter.ids || []), ...(opts._projectFilter.uris || [])]);
  }
  if (opts.projectFilter !== undefined && opts.projectFilter !== null) {
    if (typeof opts.projectFilter === 'string') {
      return resolveProjectIds(db, [opts.projectFilter], domains);
    }
    if (Array.isArray(opts.projectFilter)) {
      if (opts.projectFilter.length === 0) throw Error('projectFilter must be non-empty');
      return resolveProjectIds(db, opts.projectFilter, domains);
    }
    if (typeof opts.projectFilter === 'object') {
      return new Set([...(opts.projectFilter.ids || []), ...(opts.projectFilter.uris || [])]);
    }
  }
  const hasAllowed = opts.allowedProjects !== undefined && opts.allowedProjects !== null;
  const hasSingle = opts.project !== undefined && opts.project !== null;
  if (!hasAllowed && !hasSingle) return null;

  let allowedSet = null;
  if (hasAllowed) {
    if (!Array.isArray(opts.allowedProjects) || opts.allowedProjects.length === 0 || opts.allowedProjects.length > 256) {
      throw Error('allowedProjects must be a non-empty list');
    }
    allowedSet = resolveProjectIds(db, opts.allowedProjects, domains);
  }
  if (hasSingle) {
    const singleSet = resolveProjectIds(db, [opts.project], domains);
    if (allowedSet) {
      const intersection = new Set([...singleSet].filter(id => allowedSet.has(id)));
      if (intersection.size === 0) {
        throw Error('Requested project is outside allowed projects whitelist');
      }
      return intersection;
    }
    return singleSet;
  }
  return allowedSet;
}

function parseBodyMarker(body, name) {
  if (typeof body !== 'string' || !body) return null;
  const re = new RegExp(`(?:^|\\r?\\n)\\s*${name}\\s*:\\s*([A-Za-z0-9_-]+)\\b`, 'i');
  const match = re.exec(body);
  return match ? match[1].trim().toLowerCase() : null;
}

function normalizeDomain(value) {
  if (typeof value !== 'string') return null;
  const norm = value.trim().toLowerCase();
  return DOMAIN_SET.has(norm) ? norm : null;
}

function normalizeLayer(value) {
  if (typeof value !== 'string') return null;
  const norm = value.trim().toLowerCase();
  return LAYER_SET.has(norm) ? norm : null;
}

function normalizePolarity(value) {
  if (typeof value !== 'string') return null;
  const norm = value.trim().toLowerCase();
  if (POLARITY_SET.has(norm)) return norm;
  if (['avoid', 'forbid', 'prohibit', 'dont', 'do_not', 'anti-pattern', 'warning', 'negative'].includes(norm)) return 'negative';
  if (['do', 'prefer', 'enforce', 'recommended', 'allow', 'positive'].includes(norm)) return 'positive';
  return null;
}

export function initMentalModelTables(db) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS ctx_mental_models(' +
      'id TEXT PRIMARY KEY,' +
      'provider TEXT NOT NULL,' +
      'scope TEXT NOT NULL,' +
      'project_ref TEXT,' +
      'domain TEXT NOT NULL,' +
      'directives_json TEXT NOT NULL,' +
      'experiences_json TEXT NOT NULL,' +
      'summary_md TEXT NOT NULL,' +
      'directive_count INTEGER NOT NULL DEFAULT 0,' +
      'experience_count INTEGER NOT NULL DEFAULT 0,' +
      'source_digest TEXT NOT NULL,' +
      'updated_at TEXT NOT NULL' +
    ');' +
    'CREATE INDEX IF NOT EXISTS ctx_mental_models_scope ON ctx_mental_models(provider, scope, domain);'
  );
}

export function clearMentalModelsForScope(db, provider, scope) {
  const p = scopeName(provider, 'provider');
  const s = scopeName(scope);
  initMentalModelTables(db);
  const info = db.prepare('DELETE FROM ctx_mental_models WHERE provider = ? AND scope = ?').run(p, s);
  return { deleted: Number(info?.changes ?? 0), provider: p, scope: s };
}

export function classifyLayerAndDomain(proposalRow, observationRow = null) {
  const p = proposalRow && typeof proposalRow === 'object' ? proposalRow : {};
  const obs = observationRow && typeof observationRow === 'object' ? observationRow : null;
  const title = typeof p.title === 'string' ? p.title : '';
  const body = typeof p.body === 'string' ? p.body : '';
  const kind = typeof p.kind === 'string' ? p.kind : '';
  const combined = `${title}\n${body}`;

  let domain =
    normalizeDomain(obs?.domain) ??
    normalizeDomain(parseBodyMarker(body, 'Domain')) ??
    normalizeDomain(p.domain);

  if (!domain) {
    for (const [candidate, re] of DOMAIN_RULES) {
      if (re.test(combined)) {
        domain = candidate;
        break;
      }
    }
    domain ??= 'general';
  }

  let layer =
    normalizeLayer(obs?.layer) ??
    normalizeLayer(parseBodyMarker(body, 'Layer')) ??
    normalizeLayer(p.layer);

  if (!layer) {
    const hasDirective = DIRECTIVE_RE.test(combined);
    const hasExperience = EXPERIENCE_RE.test(combined);
    if (kind === 'Skill') {
      layer = 'directive';
    } else if (kind === 'Decision') {
      layer = hasExperience && !hasDirective ? 'experience' : 'directive';
    } else if (kind === 'Problem') {
      layer = hasDirective && !hasExperience ? 'directive' : 'experience';
    } else {
      layer = hasDirective ? 'directive' : 'experience';
    }
  }

  let polarity =
    normalizePolarity(obs?.polarity) ??
    normalizePolarity(parseBodyMarker(body, 'Polarity')) ??
    normalizePolarity(p.polarity);

  if (!polarity) {
    if (NEGATIVE_POLARITY_RE.test(combined) || kind === 'Problem') {
      polarity = 'negative';
    } else if (POSITIVE_POLARITY_RE.test(combined) || ['Solution', 'Skill', 'Decision'].includes(kind)) {
      polarity = 'positive';
    } else {
      polarity = 'neutral';
    }
  }

  return { domain, layer, polarity };
}

function parseEvidenceList(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function extractEvidenceIds(evidenceList) {
  const ids = [];
  for (const item of evidenceList) {
    if (typeof item === 'string' && item.trim()) ids.push(item.trim());
    else if (item && typeof item === 'object' && typeof item.id === 'string' && item.id.trim()) ids.push(item.id.trim());
  }
  return ids;
}

function buildGroupSummaryMarkdown({ provider, scope, projectRef, domain, directives, experiences }) {
  const lines = [
    `## ${domain} (${provider}/${scope}${projectRef ? ` · project:${projectRef}` : ''})`,
    '',
    `> Provenance: derived from approved local proposals and verified evidence. Directives=${directives.length}, Experiences=${experiences.length}.`,
    '',
  ];
  if (directives.length) {
    lines.push('### Directives');
    for (const d of directives) {
      const evIds = extractEvidenceIds(d.evidence);
      lines.push(`- [${d.polarity}] ${d.title} (hits: ${d.hitCount}; proposal: ${d.proposalId}${evIds.length ? `; evidence: ${evIds.join(', ')}` : ''})`);
      if (d.body) lines.push(`  ${d.body}`);
    }
    lines.push('');
  }
  if (experiences.length) {
    lines.push('### Experiences');
    for (const e of experiences) {
      const evIds = extractEvidenceIds(e.evidence);
      lines.push(`- [${e.polarity}] ${e.title} (hits: ${e.hitCount}; proposal: ${e.proposalId}${evIds.length ? `; evidence: ${evIds.join(', ')}` : ''})`);
      if (e.body) lines.push(`  ${e.body}`);
    }
    lines.push('');
  }
  return redactSecretsDoublePass(lines.join('\n').trimEnd()).text;
}

function sortItemsDeterministic(items) {
  return [...items].sort(
    (a, b) =>
      b.hitCount - a.hitCount ||
      String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) ||
      String(a.proposalId || '').localeCompare(String(b.proposalId || '')) ||
      String(a.id || '').localeCompare(String(b.id || ''))
  );
}

function sanitizeItem(item, includeText) {
  const base = {
    id: item.id,
    proposalId: item.proposalId,
    nodeId: item.nodeId ?? null,
    provider: item.provider,
    scope: item.scope,
    projectId: item.projectId ?? null,
    domain: item.domain,
    title: redactSecretsDoublePass(item.title ?? '').text,
    polarity: item.polarity,
    hitCount: item.hitCount,
    updatedAt: item.updatedAt,
    evidenceCount: item.evidenceCount,
  };
  if (includeText) {
    base.body = redactSecretsDoublePass(item.body ?? '').text;
    base.evidence = redactValue(Array.isArray(item.evidence) ? item.evidence : []).value;
  }
  return base;
}

function sanitizeModelItem(item, includeText) {
  const out = {
    id: item.id,
    proposalId: item.proposalId,
    nodeId: item.nodeId ?? null,
    title: redactSecretsDoublePass(item.title ?? '').text,
    polarity: item.polarity,
    hitCount: item.hitCount,
    evidenceCount: item.evidenceCount,
  };
  if (includeText) {
    out.updatedAt = item.updatedAt;
    out.body = redactSecretsDoublePass(item.body ?? '').text;
    out.evidence = redactValue(Array.isArray(item.evidence) ? item.evidence : []).value;
  }
  return out;
}

function collectGroupedModels(db, scopeClause, rebuildStamp = new Date().toISOString()) {
  if (!tableExists(db, 'ctx_proposals')) {
    return { orderedGroups: [], totalDirectives: 0, totalExperiences: 0 };
  }

  const proposals = db.prepare(
    `SELECT p.* FROM ctx_proposals p WHERE p.state = 'approved' AND ${scopeClause.sql} ORDER BY p.provider, p.scope, p.id`
  ).all(...scopeClause.args);

  const hasNodes = tableExists(db, 'ctx_nodes');
  const nodeStmt = hasNodes ? db.prepare('SELECT * FROM ctx_nodes WHERE id = ?') : null;

  const obsCols = tableColumns(db, 'ctx_observations');
  const obsStmt = obsCols.has('proposal_id')
    ? db.prepare('SELECT * FROM ctx_observations WHERE proposal_id = ? ORDER BY rowid DESC')
    : null;

  const groups = new Map();
  let totalDirectives = 0;
  let totalExperiences = 0;

  for (const p of proposals) {
    const derivedNodeId = identity(p.provider, p.scope, { kind: p.kind, id: `proposal:${p.id}` });
    const nodeRow = nodeStmt ? nodeStmt.get(derivedNodeId) : null;
    if (nodeRow) {
      const ls = nodeRow.lifecycle_state ?? '';
      const st = nodeRow.status ?? '';
      if (ls === 'hard-revoke' || ls === 'soft-revoke' || st === 'hard-revoke' || st === 'soft-revoke') {
        continue;
      }
    }

    const obsRows = obsStmt ? obsStmt.all(p.id) : [];
    const observationRow = obsRows.length ? obsRows[0] : null;
    const { domain, layer, polarity } = classifyLayerAndDomain(p, observationRow);

    const rawEvidence = parseEvidenceList(p.evidence);
    const redactedEvidence = redactValue(rawEvidence).value;
    const evidenceCount = redactedEvidence.length;
    let hitCount = Math.max(1, evidenceCount);
    if (obsRows.length === 1 && Number.isSafeInteger(observationRow?.hit_count) && observationRow.hit_count >= 0) {
      hitCount = observationRow.hit_count;
    } else if (obsRows.length > 1) {
      const summed = obsRows.reduce(
        (acc, r) => acc + (Number.isSafeInteger(r?.hit_count) && r.hit_count >= 0 ? r.hit_count : 1),
        0
      );
      hitCount = Math.max(hitCount, summed);
    }

    const projectRef = p.project_ref ?? nodeRow?.project_ref ?? null;
    const updatedAt = p.reviewed_at || p.created_at || rebuildStamp;
    const item = {
      id: sha(['mental-item', p.provider, p.scope, layer, p.id]),
      proposalId: p.id,
      nodeId: nodeRow ? nodeRow.id : null,
      provider: p.provider,
      scope: p.scope,
      projectId: projectRef,
      domain,
      layer,
      title: redactSecretsDoublePass(p.title ?? '').text,
      body: redactSecretsDoublePass(p.body ?? '').text,
      polarity,
      hitCount,
      updatedAt,
      evidenceCount,
      evidence: redactedEvidence,
    };

    const groupKey = `${p.provider}\0${p.scope}\0${projectRef ?? ''}\0${domain}`;
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        id: sha(['mental-model', p.provider, p.scope, projectRef ?? '', domain]),
        provider: p.provider,
        scope: p.scope,
        projectRef,
        domain,
        directives: [],
        experiences: [],
      };
      groups.set(groupKey, group);
    }
    if (layer === 'directive') {
      group.directives.push(item);
      totalDirectives += 1;
    } else {
      group.experiences.push(item);
      totalExperiences += 1;
    }
  }

  const orderedGroups = [...groups.values()].sort(
    (a, b) =>
      a.provider.localeCompare(b.provider) ||
      a.scope.localeCompare(b.scope) ||
      String(a.projectRef || '').localeCompare(String(b.projectRef || '')) ||
      a.domain.localeCompare(b.domain)
  );

  return { orderedGroups, totalDirectives, totalExperiences };
}

function materializeGroup(g, rebuildStamp) {
  const directives = sortItemsDeterministic(g.directives);
  const experiences = sortItemsDeterministic(g.experiences);
  const summaryMd = buildGroupSummaryMarkdown({
    provider: g.provider,
    scope: g.scope,
    projectRef: g.projectRef,
    domain: g.domain,
    directives,
    experiences,
  });
  const sourceDigest = sha({
    provider: g.provider,
    scope: g.scope,
    projectRef: g.projectRef,
    domain: g.domain,
    directives,
    experiences,
  });
  const latestItemAt = [...directives, ...experiences]
    .map(x => x.updatedAt)
    .filter(Boolean)
    .sort()
    .at(-1) || rebuildStamp;

  return {
    id: g.id,
    provider: g.provider,
    scope: g.scope,
    project_ref: g.projectRef,
    domain: g.domain,
    directives_json: JSON.stringify(directives),
    experiences_json: JSON.stringify(experiences),
    summary_md: summaryMd,
    directive_count: directives.length,
    experience_count: experiences.length,
    source_digest: sourceDigest,
    updated_at: latestItemAt,
  };
}

export function rebuildMentalModels(db, opts = {}) {
  initMentalModelTables(db);

  let domains = null;
  let rebuildWhere = { sql: '1=1', args: [] };
  if (opts.trustDomains !== undefined || (opts.provider !== undefined && opts.scope !== undefined)) {
    domains = normalizeTrustDomains(opts);
    rebuildWhere = scopeWhere(domains, 'p');
  } else if (opts.provider !== undefined) {
    if (opts.provider === '*') throw Error('Wildcard provider or scope is not allowed');
    const p = scopeName(opts.provider, 'provider');
    rebuildWhere = { sql: 'p.provider = ?', args: [p] };
  } else if (opts.scope !== undefined) {
    if (opts.scope === '*') throw Error('Wildcard provider or scope is not allowed');
    const s = scopeName(opts.scope);
    rebuildWhere = { sql: 'p.scope = ?', args: [s] };
  }

  if (!tableExists(db, 'ctx_proposals')) {
    return { domainsUpdated: 0, totalDirectives: 0, totalExperiences: 0, models: [] };
  }

  const rebuildStamp = new Date().toISOString();
  const { orderedGroups, totalDirectives, totalExperiences } = collectGroupedModels(db, rebuildWhere, rebuildStamp);

  const activeIds = [];
  const models = [];

  runInTransaction(db, () => {
    const upsertStmt = db.prepare(
      `INSERT INTO ctx_mental_models(
         id, provider, scope, project_ref, domain,
         directives_json, experiences_json, summary_md,
         directive_count, experience_count, source_digest, updated_at
       ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         provider = excluded.provider,
         scope = excluded.scope,
         project_ref = excluded.project_ref,
         domain = excluded.domain,
         directives_json = excluded.directives_json,
         experiences_json = excluded.experiences_json,
         summary_md = excluded.summary_md,
         directive_count = excluded.directive_count,
         experience_count = excluded.experience_count,
         source_digest = excluded.source_digest,
         updated_at = excluded.updated_at`
    );

    for (const g of orderedGroups) {
      const row = materializeGroup(g, rebuildStamp);
      upsertStmt.run(
        row.id,
        row.provider,
        row.scope,
        row.project_ref,
        row.domain,
        row.directives_json,
        row.experiences_json,
        row.summary_md,
        row.directive_count,
        row.experience_count,
        row.source_digest,
        row.updated_at
      );

      activeIds.push(row.id);
      models.push({
        id: row.id,
        provider: row.provider,
        scope: row.scope,
        projectId: row.project_ref,
        domain: row.domain,
        directiveCount: row.directive_count,
        experienceCount: row.experience_count,
        sourceDigest: row.source_digest,
        updatedAt: row.updated_at,
      });
    }

    const delScope = rebuildWhere.sql.replace(/\bp\./g, 'ctx_mental_models.');
    if (activeIds.length === 0) {
      db.prepare(`DELETE FROM ctx_mental_models WHERE ${delScope}`).run(...rebuildWhere.args);
    } else {
      const placeholders = activeIds.map(() => '?').join(',');
      db.prepare(`DELETE FROM ctx_mental_models WHERE ${delScope} AND id NOT IN (${placeholders})`).run(
        ...rebuildWhere.args,
        ...activeIds
      );
    }
  });

  return {
    domainsUpdated: new Set(models.map(m => m.domain)).size,
    totalDirectives,
    totalExperiences,
    models,
  };
}

function queryMentalModelRows(db, opts = {}) {
  const domains = normalizeTrustDomains(opts);
  const projectIds = resolveProjectFilter(db, opts, domains);
  let domainFilter = null;
  if (opts.domain !== undefined && opts.domain !== null) {
    const normalized = normalizeDomain(opts.domain);
    if (!normalized) throw Error(`Invalid domain: ${String(opts.domain)}`);
    domainFilter = normalized;
  }

  let rows;
  if (!tableExists(db, 'ctx_mental_models')) {
    const pScope = scopeWhere(domains, 'p');
    const { orderedGroups } = collectGroupedModels(db, pScope);
    rows = orderedGroups
      .filter(g => !domainFilter || g.domain === domainFilter)
      .map(g => materializeGroup(g, new Date().toISOString()));
  } else {
    const s = scopeWhere(domains, 'm');
    const args = [...s.args];
    let sql = `SELECT m.* FROM ctx_mental_models m WHERE ${s.sql}`;
    if (domainFilter) {
      sql += ' AND m.domain = ?';
      args.push(domainFilter);
    }
    sql += ' ORDER BY m.provider, m.scope, m.domain, m.id';
    rows = db.prepare(sql).all(...args);
  }

  if (projectIds) {
    rows = rows.filter(r => r.project_ref && projectIds.has(r.project_ref));
  }
  return { rows, projectIds, domainFilter };
}

function parseStoredItems(jsonStr) {
  try {
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getDirectives(db, opts = {}) {
  const includeText = opts.includeText === true;
  const limit = limitOf(opts.limit, 100, 1000);
  const { rows } = queryMentalModelRows(db, opts);

  const out = [];
  for (const row of rows) {
    const directives = parseStoredItems(row.directives_json);
    for (const item of directives) {
      out.push(sanitizeItem({
        ...item,
        provider: row.provider,
        scope: row.scope,
        projectId: row.project_ref ?? item.projectId ?? null,
        domain: row.domain,
      }, includeText));
    }
  }

  return sortItemsDeterministic(out).slice(0, limit);
}

export function getMentalModels(db, opts = {}) {
  const includeText = opts.includeText === true;
  const limit = limitOf(opts.limit, 50, 500);
  const q = typeof opts.q === 'string' && opts.q.trim() ? opts.q.trim().toLowerCase() : null;
  const { rows } = queryMentalModelRows(db, opts);

  const models = [];
  for (const row of rows) {
    const rawDirectives = parseStoredItems(row.directives_json);
    const rawExperiences = parseStoredItems(row.experiences_json);

    if (q) {
      const metadataHaystack = [
        row.domain,
        row.project_ref ?? '',
        ...rawDirectives.map(d => redactSecretsDoublePass(d.title ?? '').text),
        ...rawExperiences.map(e => redactSecretsDoublePass(e.title ?? '').text),
      ].join('\n').toLowerCase();

      const fullHaystack = includeText
        ? [
            metadataHaystack,
            redactSecretsDoublePass(row.summary_md ?? '').text,
            ...rawDirectives.map(d => redactSecretsDoublePass(d.body ?? '').text),
            ...rawExperiences.map(e => redactSecretsDoublePass(e.body ?? '').text),
          ].join('\n').toLowerCase()
        : metadataHaystack;

      if (!fullHaystack.includes(q)) continue;
    }

    const model = {
      id: row.id,
      provider: row.provider,
      scope: row.scope,
      projectId: row.project_ref ?? null,
      domain: row.domain,
      directiveCount: row.directive_count,
      experienceCount: row.experience_count,
      directives: rawDirectives.map(d => sanitizeModelItem(d, includeText)),
      experiences: rawExperiences.map(e => sanitizeModelItem(e, includeText)),
      sourceDigest: row.source_digest,
      updatedAt: row.updated_at,
    };
    if (includeText) {
      model.summaryMd = redactSecretsDoublePass(row.summary_md ?? '').text;
    }
    models.push(model);
  }

  return models
    .sort(
      (a, b) =>
        (b.directiveCount + b.experienceCount) - (a.directiveCount + a.experienceCount) ||
        String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) ||
        a.domain.localeCompare(b.domain) ||
        a.id.localeCompare(b.id)
    )
    .slice(0, limit);
}

export function renderDirectivesMarkdown(directives, opts = {}) {
  const list = Array.isArray(directives) ? directives : [];
  const heading = opts.title ? redactSecretsDoublePass(String(opts.title)).text : 'ContextStudio Directives';
  const grouped = new Map();

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const dom = normalizeDomain(item.domain) || (typeof item.domain === 'string' && item.domain.trim() ? item.domain.trim() : 'general');
    if (!grouped.has(dom)) grouped.set(dom, []);
    grouped.get(dom).push(item);
  }

  const orderedDomains = [
    ...DOMAINS.filter(d => grouped.has(d)),
    ...[...grouped.keys()].filter(d => !DOMAIN_SET.has(d)).sort(),
  ];

  const lines = [
    `# ${heading}`,
    '',
    '> **Provenance Warning:** Items below are derived from approved local evidence (`ctx_proposals` with `state = \'approved\'`) and verified source records. Review applicability before enforcing; sensitive credentials are automatically redacted.',
    '',
  ];

  if (orderedDomains.length === 0) {
    lines.push('_No active approved directives._');
    return redactSecretsDoublePass(lines.join('\n')).text + '\n';
  }

  for (const domain of orderedDomains) {
    lines.push(`## ${domain}`);
    lines.push('');
    const items = [...grouped.get(domain)].sort(
      (a, b) =>
        (Number(b.hitCount) || 0) - (Number(a.hitCount) || 0) ||
        String(a.title || '').localeCompare(String(b.title || '')) ||
        String(a.proposalId || a.id || '').localeCompare(String(b.proposalId || b.id || ''))
    );

    for (const d of items) {
      const title = redactSecretsDoublePass(String(d.title ?? 'Untitled directive')).text;
      const polarity = normalizePolarity(d.polarity) || 'neutral';
      const hits = Number.isSafeInteger(d.hitCount) ? d.hitCount : Number(d.hitCount || 1);
      const evidenceIds = [
        ...(Array.isArray(d.evidenceIds) ? d.evidenceIds : []),
        ...extractEvidenceIds(Array.isArray(d.evidence) ? d.evidence : []),
      ];
      const uniqueEvidence = [...new Set(evidenceIds)];
      const evLabel = uniqueEvidence.length
        ? `evidence: ${uniqueEvidence.join(', ')}`
        : `evidenceCount: ${Number.isSafeInteger(d.evidenceCount) ? d.evidenceCount : 0}`;
      const proposalLabel = d.proposalId ? `; proposal: ${d.proposalId}` : '';

      lines.push(`- **[${polarity}] ${title}** (hits: ${hits}; ${evLabel}${proposalLabel})`);
      if (typeof d.body === 'string' && d.body.trim()) {
        const cleanBody = redactSecretsDoublePass(d.body.trim()).text;
        for (const bodyLine of cleanBody.split(/\r?\n/)) {
          lines.push(`  ${bodyLine}`);
        }
      }
    }
    lines.push('');
  }

  return redactSecretsDoublePass(lines.join('\n').trimEnd()).text + '\n';
}

function isInside(parentDir, targetPath) {
  const rel = path.relative(parentDir, targetPath);
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`));
}

function homeDirectories() {
  const homes = new Set();
  for (const envVar of [process.env.HOME, process.env.USERPROFILE]) {
    if (typeof envVar === 'string' && envVar.trim() && path.isAbsolute(envVar)) {
      homes.add(path.resolve(envVar));
    }
  }
  return homes;
}

async function assertSafeOutDir(outDir) {
  const raw = str(outDir, 4096, 'outDir');
  if (!path.isAbsolute(raw)) {
    throw Error('Export directory must be an explicit absolute path');
  }
  const resolved = path.resolve(raw);
  const parsed = path.parse(resolved);
  if (resolved === parsed.root) {
    throw Error('Export directory cannot be filesystem root');
  }

  const homes = homeDirectories();
  for (const home of homes) {
    if (resolved === home) {
      throw Error('Export directory cannot be user home directory');
    }
    try {
      const realHome = await fs.realpath(home);
      if (resolved === realHome) {
        throw Error('Export directory cannot be user home directory');
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }

  // Walk every existing segment from root down via lstat to reject symlinks and non-directories.
  const segments = resolved.slice(parsed.root.length).split(path.sep).filter(Boolean);
  let cur = parsed.root;
  for (const seg of segments) {
    cur = path.join(cur, seg);
    let st;
    try {
      st = await fs.lstat(cur);
    } catch (err) {
      if (err.code === 'ENOENT') break;
      throw err;
    }
    if (st.isSymbolicLink()) {
      throw Error(`Export directory must not contain symlinks: ${cur}`);
    }
    if (!st.isDirectory()) {
      throw Error(`Export path segment is not a directory: ${cur}`);
    }
  }

  await fs.mkdir(resolved, { recursive: true, mode: 0o700 });
  const finalStat = await fs.lstat(resolved);
  if (finalStat.isSymbolicLink() || !finalStat.isDirectory()) {
    throw Error('Export directory is not a regular directory');
  }
  const realOut = await fs.realpath(resolved);
  if (realOut !== resolved) {
    throw Error('Export directory resolved outside expected path');
  }

  return resolved;
}

async function atomicWriteFile(outDir, destPath, content) {
  if (!isInside(outDir, destPath) || destPath === outDir) {
    throw Error(`Refusing to write outside export directory: ${destPath}`);
  }
  try {
    const existing = await fs.lstat(destPath);
    if (existing.isSymbolicLink() || existing.isDirectory()) {
      throw Error(`Refusing to overwrite symlink or directory: ${destPath}`);
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  const dir = path.dirname(destPath);
  if (!isInside(outDir, dir)) {
    throw Error(`Refusing to write outside export directory: ${dir}`);
  }
  const tmpPath = path.join(dir, `.${path.basename(destPath)}.${randomUUID()}.tmp`);
  await fs.writeFile(tmpPath, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  try {
    await fs.rename(tmpPath, destPath);
  } finally {
    await fs.rm(tmpPath, { force: true });
  }
}

export async function exportDirectivesToDir(db, outDir, opts = {}) {
  const resolvedOut = await assertSafeOutDir(outDir);
  const domainsDir = path.join(resolvedOut, 'domains');
  if (!isInside(resolvedOut, domainsDir)) {
    throw Error('Invalid domains directory path');
  }

  try {
    const st = await fs.lstat(domainsDir);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw Error('domains path must be a non-symlink directory');
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    await fs.mkdir(domainsDir, { recursive: true, mode: 0o700 });
  }

  const includeText = opts.includeText !== false;
  const directives = getDirectives(db, { ...opts, includeText, limit: opts.limit ?? 1000 });

  const directivesByDomain = new Map();
  for (const d of directives) {
    const dom = normalizeDomain(d.domain) || 'general';
    if (!directivesByDomain.has(dom)) directivesByDomain.set(dom, []);
    directivesByDomain.get(dom).push(d);
  }

  const activeDomains = [
    ...DOMAINS.filter(d => directivesByDomain.has(d)),
    ...[...directivesByDomain.keys()].filter(d => !DOMAIN_SET.has(d)).sort(),
  ];

  const mainMd = renderDirectivesMarkdown(directives, { title: opts.title || 'ContextStudio Directives' });
  const mainDest = path.join(resolvedOut, 'DIRECTIVES.md');
  await atomicWriteFile(resolvedOut, mainDest, mainMd);

  const writtenDomainFiles = [];
  const domainDigests = {};
  const byDomainCounts = {};

  for (const dom of activeDomains) {
    const list = directivesByDomain.get(dom);
    byDomainCounts[dom] = list.length;
    const domMd = renderDirectivesMarkdown(list, { title: `ContextStudio Directives · ${dom}` });
    const relPath = path.join('domains', `${dom}.md`);
    const dest = path.join(resolvedOut, relPath);
    await atomicWriteFile(resolvedOut, dest, domMd);
    writtenDomainFiles.push(relPath);
    domainDigests[dom] = sha(domMd);
  }

  // Clean up stale domain markdown files no longer present in activeDomains
  const activeSet = new Set(activeDomains.map(d => `${d}.md`));
  for (const entry of await fs.readdir(domainsDir, { withFileTypes: true })) {
    if (entry.name.endsWith('.md') && !activeSet.has(entry.name)) {
      const stalePath = path.join(domainsDir, entry.name);
      if (isInside(resolvedOut, stalePath) && !entry.isSymbolicLink() && entry.isFile()) {
        await fs.rm(stalePath, { force: true });
      }
    }
  }

  const counts = {
    total: directives.length,
    directives: directives.length,
    domains: activeDomains.length,
    byDomain: byDomainCounts,
  };

  const digest = sha({
    schema: DIRECTIVES_SCHEMA,
    main: sha(mainMd),
    domains: activeDomains,
    domainDigests,
    counts,
  });

  const generatedAt = typeof opts.generatedAt === 'string' && Number.isFinite(Date.parse(opts.generatedAt))
    ? new Date(opts.generatedAt).toISOString()
    : new Date().toISOString();

  const manifest = {
    schema: DIRECTIVES_SCHEMA,
    digest,
    domains: activeDomains,
    counts,
    generatedAt,
  };

  const manifestDest = path.join(resolvedOut, 'manifest.json');
  await atomicWriteFile(resolvedOut, manifestDest, JSON.stringify(manifest, null, 2) + '\n');

  return {
    outDir: resolvedOut,
    files: ['DIRECTIVES.md', ...writtenDomainFiles, 'manifest.json'],
    manifest,
    directiveCount: directives.length,
  };
}
