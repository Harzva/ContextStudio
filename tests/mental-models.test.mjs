import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { identity, sha } from '../packages/cli/lib/context-protocol.mjs';
import { hasSecretLiteral } from '../packages/cli/lib/secret-redactor.mjs';
import {
  DOMAINS,
  initMentalModelTables,
  clearMentalModelsForScope,
  classifyLayerAndDomain,
  rebuildMentalModels,
  getDirectives,
  getMentalModels,
  renderDirectivesMarkdown,
  exportDirectivesToDir,
} from '../packages/cli/lib/mental-models.mjs';

async function makeTempDir(prefix = 'ctx-mental-') {
  const base = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), prefix));
  return {
    dir: base,
    close: () => fs.rm(base, { recursive: true, force: true }),
  };
}

function createFixtureDb({ withObservations = false } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE ctx_nodes(' +
      'id TEXT PRIMARY KEY, provider TEXT NOT NULL, scope TEXT NOT NULL, kind TEXT NOT NULL,' +
      'native_id TEXT NOT NULL, title TEXT NOT NULL, body TEXT, visibility TEXT NOT NULL,' +
      'project_ref TEXT, occurred_at TEXT, status TEXT, locator TEXT NOT NULL, digest TEXT NOT NULL,' +
      'origin TEXT NOT NULL, generation TEXT NOT NULL, input_id TEXT,' +
      'lifecycle_state TEXT, outcome TEXT, project_uri TEXT, supersedes_ids TEXT' +
    ');' +
    'CREATE TABLE ctx_proposals(' +
      'id TEXT PRIMARY KEY, provider TEXT NOT NULL, scope TEXT NOT NULL, kind TEXT NOT NULL,' +
      'title TEXT NOT NULL, body TEXT NOT NULL, project_ref TEXT, evidence TEXT NOT NULL,' +
      'state TEXT NOT NULL, revision INTEGER NOT NULL, created_at TEXT NOT NULL,' +
      'reviewed_at TEXT, review_note TEXT' +
    ');'
  );
  if (withObservations) {
    db.exec(
      'CREATE TABLE ctx_observations(' +
        'id TEXT PRIMARY KEY, proposal_id TEXT NOT NULL, domain TEXT, layer TEXT, polarity TEXT, hit_count INTEGER' +
      ');'
    );
  }
  return db;
}

function insertProjectNode(db, { provider = 'botstudio', scope = 'space-a', nativeId = 'proj-1', title = 'Project One', projectUri = 'proj://proj-1' } = {}) {
  const id = identity(provider, scope, { kind: 'Project', id: nativeId });
  db.prepare(
    'INSERT INTO ctx_nodes(id,provider,scope,kind,native_id,title,body,visibility,project_ref,occurred_at,status,locator,digest,origin,generation,input_id,lifecycle_state,outcome,project_uri,supersedes_ids) ' +
    'VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  ).run(id, provider, scope, 'Project', nativeId, title, null, 'metadata', null, null, null, '{}', sha(id), 'source', 'batch:1', null, 'active', null, projectUri, null);
  return id;
}

function insertProposal(db, {
  id,
  provider = 'botstudio',
  scope = 'space-a',
  kind = 'Lesson',
  title,
  body,
  projectRef = null,
  evidence = [{ id: 'ev-1', digest: 'a'.repeat(64) }],
  state = 'approved',
  revision = 1,
  createdAt = '2026-12-10T10:00:00.000Z',
  reviewedAt = '2026-12-10T11:00:00.000Z',
  createDerivedNode = true,
  nodeLifecycleState = 'active',
  nodeStatus = 'approved',
} = {}) {
  const propId = id || sha([provider, scope, kind, title, body]);
  db.prepare(
    'INSERT INTO ctx_proposals(id,provider,scope,kind,title,body,project_ref,evidence,state,revision,created_at,reviewed_at,review_note) ' +
    'VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)'
  ).run(propId, provider, scope, kind, title, body, projectRef, JSON.stringify(evidence), state, revision, createdAt, reviewedAt, 'reviewed');

  if (createDerivedNode && (state === 'approved' || nodeLifecycleState !== 'active')) {
    const nodeId = identity(provider, scope, { kind, id: `proposal:${propId}` });
    db.prepare(
      'INSERT INTO ctx_nodes(id,provider,scope,kind,native_id,title,body,visibility,project_ref,occurred_at,status,locator,digest,origin,generation,input_id,lifecycle_state,outcome,project_uri,supersedes_ids) ' +
      'VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
    ).run(nodeId, provider, scope, kind, `proposal:${propId}`, title, body, 'content', projectRef, reviewedAt, nodeStatus, '{}', sha(propId), 'derived', 'approved', null, nodeLifecycleState, null, null, null);
  }
  return propId;
}

test('initMentalModelTables is idempotent and clearMentalModelsForScope isolates scopes', () => {
  const db = createFixtureDb();
  try {
    initMentalModelTables(db);
    initMentalModelTables(db);

    const propA = insertProposal(db, {
      provider: 'botstudio',
      scope: 'space-a',
      kind: 'Skill',
      title: 'Always redact tokens',
      body: 'Never log raw credentials.',
    });
    const propB = insertProposal(db, {
      provider: 'botstudio',
      scope: 'space-b',
      kind: 'Skill',
      title: 'Always run unit tests',
      body: 'Must verify assertions before merge.',
    });
    assert.ok(propA && propB);

    rebuildMentalModels(db);
    assert.equal(getMentalModels(db, { provider: 'botstudio', scope: 'space-a' }).length, 1);
    assert.equal(getMentalModels(db, { provider: 'botstudio', scope: 'space-b' }).length, 1);

    const cleared = clearMentalModelsForScope(db, 'botstudio', 'space-a');
    assert.equal(cleared.deleted, 1);
    assert.equal(getMentalModels(db, { provider: 'botstudio', scope: 'space-a' }).length, 0);
    assert.equal(getMentalModels(db, { provider: 'botstudio', scope: 'space-b' }).length, 1);
  } finally {
    db.close();
  }
});

test('classifyLayerAndDomain prefers observationRow, then body markers, then deterministic keyword rules', () => {
  assert.deepEqual(DOMAINS, [
    'ui-web',
    'paper-figures',
    'media-video-tts',
    'infra-builds',
    'security',
    'testing',
    'workflow',
    'general',
  ]);

  // 1. observationRow wins over body markers and keywords
  const fromObs = classifyLayerAndDomain(
    { kind: 'Problem', title: 'CSS contrast bug', body: 'Domain: ui-web\nLayer: experience\nPolarity: negative\nAlways use tokens.' },
    { domain: 'security', layer: 'directive', polarity: 'positive' }
  );
  assert.deepEqual(fromObs, { domain: 'security', layer: 'directive', polarity: 'positive' });

  // 2. body markers win over keyword rules (including observation-consolidator polarities)
  const fromMarkers = classifyLayerAndDomain({
    kind: 'Lesson',
    title: 'Button alignment check',
    body: 'Domain: testing\nLayer: directive\nPolarity: forbid\nAvoid flaky CSS selectors.',
  });
  assert.deepEqual(fromMarkers, { domain: 'testing', layer: 'directive', polarity: 'forbid' });

  assert.deepEqual(
    classifyLayerAndDomain(
      { kind: 'Decision', title: 'Switch package manager', body: 'Use pnpm.' },
      { domain: 'infra-builds', layer: 'directive', polarity: 'replace' }
    ),
    { domain: 'infra-builds', layer: 'directive', polarity: 'replace' }
  );

  // 3. keyword fallback across domains and layers
  assert.deepEqual(
    classifyLayerAndDomain({ kind: 'Skill', title: 'Secret hygiene', body: 'Never store raw API keys or JWT bearer tokens.' }),
    { domain: 'security', layer: 'directive', polarity: 'negative' }
  );
  assert.deepEqual(
    classifyLayerAndDomain({ kind: 'Decision', title: 'Paper layout standard', body: 'Always use Booktabs tables in CVPR LaTeX figures.' }),
    { domain: 'paper-figures', layer: 'directive', polarity: 'positive' }
  );
  assert.deepEqual(
    classifyLayerAndDomain({ kind: 'Lesson', title: 'Voice pipeline note', body: 'Observed Doubao TTS 48kHz WAV render timing in Remotion.' }),
    { domain: 'media-video-tts', layer: 'experience', polarity: 'neutral' }
  );
  assert.deepEqual(
    classifyLayerAndDomain({ kind: 'Problem', title: 'Sidebar dark mode bug', body: 'Observed low CSS contrast in React UI sidebar.' }),
    { domain: 'ui-web', layer: 'experience', polarity: 'negative' }
  );
  assert.deepEqual(
    classifyLayerAndDomain({ kind: 'Lesson', title: 'Build cache path', body: 'Measured SQLite WAL checkpoint during Docker build.' }),
    { domain: 'infra-builds', layer: 'experience', polarity: 'neutral' }
  );
  assert.deepEqual(
    classifyLayerAndDomain({ kind: 'Lesson', title: 'Handoff policy', body: 'Always follow the swarm review checklist workflow.' }),
    { domain: 'workflow', layer: 'directive', polarity: 'positive' }
  );
  assert.deepEqual(
    classifyLayerAndDomain({ kind: 'Knowledge', title: 'Office note', body: 'Building lights turn off at midnight.' }),
    { domain: 'general', layer: 'experience', polarity: 'neutral' }
  );
});

test('rebuildMentalModels works without ctx_observations, strictly filters approved active records, and cleans stale domain rows', () => {
  const db = createFixtureDb({ withObservations: false });
  try {
    const projA = insertProjectNode(db, { nativeId: 'alpha', projectUri: 'proj://alpha' });

    const approvedDir = insertProposal(db, {
      id: 'p-approved-dir',
      kind: 'Skill',
      title: 'Always redact bearer secrets',
      body: 'Must run double-pass redaction before persistence.',
      projectRef: projA,
      evidence: [{ id: 'ev-1', digest: 'a'.repeat(64) }, { id: 'ev-2', digest: 'b'.repeat(64) }],
      state: 'approved',
    });
    const approvedExp = insertProposal(db, {
      id: 'p-approved-exp',
      kind: 'Lesson',
      title: 'Observed flaky timer in test suite',
      body: 'Observed occasional timeout in node:test harness; fixed by deterministic clock.',
      projectRef: projA,
      state: 'approved',
    });

    // Non-approved states MUST be strictly excluded
    for (const badState of ['pending', 'rejected', 'stale', 'revoked', 'archived']) {
      insertProposal(db, {
        id: `p-${badState}`,
        kind: 'Skill',
        title: `Must exclude ${badState}`,
        body: `Domain: security\nNever include ${badState} proposals.`,
        projectRef: projA,
        state: badState,
        createDerivedNode: false,
      });
    }

    // Approved proposal whose derived ctx_node is soft-revoke or hard-revoke MUST be excluded
    insertProposal(db, {
      id: 'p-soft-revoked-node',
      kind: 'Skill',
      title: 'Soft-revoked rule',
      body: 'Domain: workflow\nMust not appear when derived node is soft-revoke.',
      projectRef: projA,
      state: 'approved',
      nodeLifecycleState: 'soft-revoke',
    });
    insertProposal(db, {
      id: 'p-hard-revoked-node',
      kind: 'Skill',
      title: 'Hard-revoked rule',
      body: 'Domain: ui-web\nMust not appear when derived node is hard-revoke.',
      projectRef: projA,
      state: 'approved',
      nodeLifecycleState: 'hard-revoke',
    });

    const first = rebuildMentalModels(db);
    assert.equal(first.domainsUpdated, 2); // security + testing
    assert.equal(first.totalDirectives, 1);
    assert.equal(first.totalExperiences, 1);
    assert.equal(first.models.length, 2);

    const securityModel = first.models.find(m => m.domain === 'security');
    assert.ok(securityModel);
    assert.equal(securityModel.directiveCount, 1);
    assert.equal(securityModel.experienceCount, 0);

    // Deterministic digest across repeated rebuilds
    const second = rebuildMentalModels(db);
    assert.equal(second.models.find(m => m.domain === 'security').sourceDigest, securityModel.sourceDigest);

    // Revoke the security proposal & archive the testing proposal -> stale domain rows MUST be deleted
    db.prepare("UPDATE ctx_proposals SET state = 'revoked' WHERE id = ?").run(approvedDir);
    db.prepare("UPDATE ctx_proposals SET state = 'archived' WHERE id = ?").run(approvedExp);

    const third = rebuildMentalModels(db, { provider: 'botstudio', scope: 'space-a' });
    assert.equal(third.domainsUpdated, 0);
    assert.equal(third.totalDirectives, 0);
    assert.equal(third.totalExperiences, 0);
    assert.equal(third.models.length, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ctx_mental_models').get().n, 0);
  } finally {
    db.close();
  }
});

test('rebuildMentalModels uses ctx_observations when present and enforces metadata-only vs includeText privacy redaction', () => {
  const db = createFixtureDb({ withObservations: true });
  try {
    const projA = insertProjectNode(db, { nativeId: 'alpha', projectUri: 'proj://alpha' });
    const projB = insertProjectNode(db, { nativeId: 'beta', projectUri: 'proj://beta' });

    const SYNTH_OPENAI = 'sk-proj-SYNTHETIC1234567890abcdef';
    const SYNTH_GH = 'ghp_' + 'TEST'.repeat(9);
    const SYNTH_DB = 'postgres://svc:SYNTHETIC_DB_PASS_42@db.internal.invalid/app';

    const prop1 = insertProposal(db, {
      id: 'p-obs-1',
      kind: 'Lesson',
      title: `Rotate keys safely (not ${SYNTH_OPENAI})`,
      body: `Always use vault; never embed OPENAI_API_KEY=${SYNTH_OPENAI} or ${SYNTH_DB} or token=${SYNTH_GH}`,
      projectRef: projA,
      evidence: [{ id: 'ev-alpha-1', digest: 'c'.repeat(64) }],
      state: 'approved',
    });
    db.prepare('INSERT INTO ctx_observations(id, proposal_id, domain, layer, polarity, hit_count) VALUES(?,?,?,?,?,?)')
      .run('obs-1', prop1, 'security', 'directive', 'positive', 7);

    insertProposal(db, {
      id: 'p-obs-2',
      kind: 'Decision',
      title: 'Beta workflow rule',
      body: 'Domain: workflow\nLayer: directive\nPolarity: positive\nAlways verify handoff receipt.',
      projectRef: projB,
      evidence: [{ id: 'ev-beta-1', digest: 'd'.repeat(64) }],
      state: 'approved',
    });

    const rebuilt = rebuildMentalModels(db);
    assert.equal(rebuilt.totalDirectives, 2);

    // 1. Metadata-only getDirectives MUST omit body & evidence and redact title
    const metaDirectives = getDirectives(db, {
      trustDomains: [{ provider: 'botstudio', scope: 'space-a' }],
      allowedProjects: ['proj://alpha'],
    });
    assert.equal(metaDirectives.length, 1);
    const mdItem = metaDirectives[0];
    assert.equal(mdItem.proposalId, prop1);
    assert.equal(mdItem.domain, 'security');
    assert.equal(mdItem.polarity, 'positive');
    assert.equal(mdItem.hitCount, 7);
    assert.equal(mdItem.evidenceCount, 1);
    assert.equal(Object.hasOwn(mdItem, 'body'), false);
    assert.equal(Object.hasOwn(mdItem, 'evidence'), false);
    assert.equal(hasSecretLiteral(mdItem), false);
    assert.ok(!mdItem.title.includes(SYNTH_OPENAI));

    // 2. Metadata-only getMentalModels MUST omit summaryMd, body, evidence; q MUST NOT match hidden body
    const oracleAttempt = getMentalModels(db, {
      provider: 'botstudio',
      scope: 'space-a',
      q: 'db.internal.invalid',
      includeText: false,
    });
    assert.equal(oracleAttempt.length, 0);

    const metaModels = getMentalModels(db, {
      provider: 'botstudio',
      scope: 'space-a',
      project: 'alpha',
      includeText: false,
    });
    assert.equal(metaModels.length, 1);
    assert.equal(Object.hasOwn(metaModels[0], 'summaryMd'), false);
    assert.equal(Object.hasOwn(metaModels[0].directives[0], 'body'), false);
    assert.equal(Object.hasOwn(metaModels[0].directives[0], 'evidence'), false);
    assert.equal(hasSecretLiteral(metaModels), false);

    // 3. includeText: true returns redacted body, evidence, and summaryMd with zero raw secrets
    const fullDirectives = getDirectives(db, {
      provider: 'botstudio',
      scope: 'space-a',
      domain: 'security',
      includeText: true,
    });
    assert.equal(fullDirectives.length, 1);
    assert.ok(fullDirectives[0].body.includes('[REDACTED]'));
    assert.equal(hasSecretLiteral(fullDirectives[0]), false);

    const fullModels = getMentalModels(db, {
      provider: 'botstudio',
      scope: 'space-a',
      q: 'vault',
      includeText: true,
    });
    assert.equal(fullModels.length, 1);
    assert.ok(typeof fullModels[0].summaryMd === 'string' && fullModels[0].summaryMd.includes('[REDACTED]'));
    assert.equal(hasSecretLiteral(fullModels[0]), false);

    // 4. Scope/whitelist enforcement
    assert.throws(() => getDirectives(db, { provider: '*', scope: 'space-a' }), /Wildcard/);
    assert.throws(() => getDirectives(db, { provider: 'botstudio' }), /together/);
    assert.throws(() => getDirectives(db, { allowedProjects: ['alpha'], project: 'beta' }), /whitelist/);
    assert.throws(
      () => getMentalModels(db, { trustDomains: [{ provider: 'botstudio', scope: 'space-a' }], provider: 'botstudio', scope: 'space-b' }),
      /outside trust domains/
    );
  } finally {
    db.close();
  }
});

test('renderDirectivesMarkdown includes provenance warning, domain grouping, hit counts, evidence IDs, and redacts secrets', () => {
  const SYNTH_AI = 'AIzaSySYNTHETICKeyValue1234567890abcdef';
  const md = renderDirectivesMarkdown([
    {
      id: 'd1',
      proposalId: 'prop-sec-1',
      domain: 'security',
      title: 'Never embed Google keys',
      polarity: 'negative',
      hitCount: 4,
      evidenceCount: 2,
      evidence: [{ id: 'ev-101', digest: 'e'.repeat(64) }, { id: 'ev-102', digest: 'f'.repeat(64) }],
      body: `Reject commits containing ${SYNTH_AI}.`,
    },
    {
      id: 'd2',
      proposalId: 'prop-test-1',
      domain: 'testing',
      title: 'Verify edge cases',
      polarity: 'positive',
      hitCount: 2,
      evidenceCount: 1,
      evidence: [{ id: 'ev-201', digest: '1'.repeat(64) }],
      body: 'Run unit tests after every edit.',
    },
  ]);

  assert.match(md, /Provenance Warning/i);
  assert.match(md, /approved local evidence/i);
  assert.match(md, /## security/);
  assert.match(md, /## testing/);
  assert.match(md, /hits: 4/);
  assert.match(md, /ev-101, ev-102/);
  assert.match(md, /hits: 2/);
  assert.match(md, /ev-201/);
  assert.ok(!md.includes(SYNTH_AI));
  assert.ok(md.includes('[REDACTED]'));
  assert.equal(hasSecretLiteral(md), false);
});

test('exportDirectivesToDir performs atomic writes, cleans stale domain files, and enforces path/symlink guards', async () => {
  const tmp = await makeTempDir();
  const db = createFixtureDb({ withObservations: true });
  try {
    const proj = insertProjectNode(db, { nativeId: 'atlas' });
    const p1 = insertProposal(db, {
      id: 'p-exp-1',
      kind: 'Skill',
      title: 'Atomic file replacement',
      body: 'Domain: infra-builds\nLayer: directive\nPolarity: positive\nAlways write temp file then rename.',
      projectRef: proj,
      evidence: [{ id: 'ev-inf-1', digest: 'a'.repeat(64) }],
    });
    const p2 = insertProposal(db, {
      id: 'p-exp-2',
      kind: 'Skill',
      title: 'Redact Bearer headers',
      body: 'Domain: security\nLayer: directive\nPolarity: negative\nNever store Authorization: Bearer SYNTHETIC_SECRET_TOKEN_999',
      projectRef: proj,
      evidence: [{ id: 'ev-sec-1', digest: 'b'.repeat(64) }],
    });
    assert.ok(p1 && p2);
    rebuildMentalModels(db);

    const outDir = path.join(tmp.dir, 'exported', 'directives');
    const res = await exportDirectivesToDir(db, outDir, { generatedAt: '2026-12-14T12:00:00Z' });
    assert.equal(res.outDir, outDir);
    assert.equal(res.directiveCount, 2);
    if (process.platform !== 'win32') {
      for (const entry of ['','domains','DIRECTIVES.md','manifest.json','domains/security.md']) {
        assert.equal((await fs.stat(path.join(outDir,entry))).mode & 0o077,0);
      }
    }

    const mainMd = await fs.readFile(path.join(outDir, 'DIRECTIVES.md'), 'utf8');
    const secMd = await fs.readFile(path.join(outDir, 'domains', 'security.md'), 'utf8');
    const infMd = await fs.readFile(path.join(outDir, 'domains', 'infra-builds.md'), 'utf8');
    const manifest = JSON.parse(await fs.readFile(path.join(outDir, 'manifest.json'), 'utf8'));

    assert.equal(manifest.schema, 'contextstudio.directives/1');
    assert.match(manifest.digest, /^[a-f0-9]{64}$/);
    assert.deepEqual(manifest.domains, ['infra-builds', 'security']);
    assert.equal(manifest.counts.total, 2);
    assert.equal(manifest.counts.byDomain.security, 1);
    assert.equal(manifest.counts.byDomain['infra-builds'], 1);
    assert.equal(manifest.generatedAt, '2026-12-14T12:00:00.000Z');
    assert.equal(hasSecretLiteral(mainMd), false);
    assert.equal(hasSecretLiteral(secMd), false);
    assert.ok(infMd.includes('Atomic file replacement'));

    // Ensure no leftover .tmp files
    const topEntries = await fs.readdir(outDir);
    assert.ok(!topEntries.some(name => name.endsWith('.tmp')));

    // Revoke security proposal, rebuild, re-export -> stale domains/security.md should be removed
    db.prepare("UPDATE ctx_proposals SET state = 'revoked' WHERE id = ?").run(p2);
    rebuildMentalModels(db);
    await exportDirectivesToDir(db, outDir);
    const domainEntries = await fs.readdir(path.join(outDir, 'domains'));
    assert.deepEqual(domainEntries, ['infra-builds.md']);

    // Path guards: reject relative, root, home, file-as-dir, symlink target, symlink ancestor
    await assert.rejects(exportDirectivesToDir(db, 'relative/out'), /absolute/);
    await assert.rejects(exportDirectivesToDir(db, path.parse(tmp.dir).root), /root/);
    await assert.rejects(exportDirectivesToDir(db, os.homedir()), /home/);

    const regularFile = path.join(tmp.dir, 'not-a-dir');
    await fs.writeFile(regularFile, 'hello', 'utf8');
    await assert.rejects(exportDirectivesToDir(db, regularFile), /not a directory/);

    const realTarget = path.join(tmp.dir, 'real-target');
    await fs.mkdir(realTarget);
    const symTarget = path.join(tmp.dir, 'sym-target');
    await fs.symlink(realTarget, symTarget, process.platform==='win32' ? 'junction' : 'dir');
    await assert.rejects(exportDirectivesToDir(db, symTarget), /symlink/);
    await assert.rejects(exportDirectivesToDir(db, path.join(symTarget, 'nested')), /symlink/);
  } finally {
    db.close();
    await tmp.close();
  }
});
