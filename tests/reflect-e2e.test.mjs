import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { Studio } from '../packages/cli/lib/studio.mjs';
import { serve } from '../packages/cli/lib/server.mjs';
import { identity } from '../packages/cli/lib/context-protocol.mjs';
import { normalizeProjectUri } from '../packages/cli/lib/project-uri.mjs';

const require = createRequire(import.meta.url);
const kernel = require('contextstudio-kernel');
const BIN = fileURLToPath(new URL('../packages/cli/bin/contextstudio.mjs', import.meta.url));

async function makeTempDir(prefix) {
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), prefix));
  return { dir, close: () => fs.rm(dir, { recursive: true, force: true }) };
}

function runCli(home, args) {
  const out = execFileSync(process.execPath, [BIN, '--home', home, ...args], {
    encoding: 'utf8',
  });
  return JSON.parse(out);
}

function runMcpCli(home, extraArgs, requests) {
  const input = requests.map(r => JSON.stringify(r)).join('\n') + '\n';
  const raw = execFileSync(process.execPath, [BIN, '--home', home, 'mcp', ...extraArgs], {
    input,
    encoding: 'utf8',
  });
  return raw.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
}

function codexLines(sessionId, cwd, messages) {
  const lines = [
    JSON.stringify({ type: 'session_meta', timestamp: '2026-12-14T10:00:00Z', payload: { id: sessionId, cwd } }),
  ];
  let sec = 1;
  for (const msg of messages) {
    const ts = `2026-12-14T10:00:${String(sec).padStart(2, '0')}Z`;
    sec += 1;
    lines.push(JSON.stringify({ type: 'event_msg', timestamp: ts, payload: { type: 'user_message', message: msg } }));
    lines.push(JSON.stringify({ type: 'response_item', timestamp: ts, payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Noted.' }] } }));
  }
  return lines.join('\n') + '\n';
}

test('E2E reflection pipeline: incremental consolidation, clustering, pending update, conflict detection, supersede, mental models, export, and CLI', async () => {
  const tmp = await makeTempDir('ctx-reflect-e2e-');
  try {
    const logsDir = path.join(tmp.dir, 'codex-logs');
    const projDir = path.join(tmp.dir, 'workspace', 'alpha');
    const home = path.join(tmp.dir, 'state');
    await fs.mkdir(logsDir, { recursive: true });
    await fs.mkdir(projDir, { recursive: true });

    // Session 1: noise, interrogative false positives, 1-hit build rule, and high-strength secret rule
    await fs.writeFile(
      path.join(logsDir, 'sess-1.jsonl'),
      codexLines('sess-1', projDir, [
        '<SYSTEM_MESSAGE>Must never leak internal heartbeat</SYSTEM_MESSAGE>',
        '要不要默认使用 /tmp 作为构建目录？',
        'Should we always use Jest for tests?',
        '构建目录默认使用 /Volumes/Example/Builds 目录。',
        '严禁将 sk-proj-SYNTHETIC1234567890abcdef 密钥写入公开日志。',
      ])
    );

    const studio = new Studio({ home, kernel });
    await studio.add(logsDir, { content: true });
    await studio.scan();

    // Step 1: Consolidate (minHits=2, autoProposeHighStrength=true)
    const run1 = await studio.reflectConsolidate({ minHits: 2 });
    assert.equal(run1.mode, 'incremental');
    assert.equal(run1.scannedEvidence, 5);
    assert.equal(run1.newlyProcessed, 5);
    assert.equal(run1.observationsCreated, 2);
    assert.equal(run1.proposalsCreated, 1); // Only high-strength security rule proposed

    const obs1 = await studio.reflectObservations();
    assert.equal(obs1.length, 2);
    const serializedObs1 = JSON.stringify(obs1);
    assert.ok(!serializedObs1.includes('SYNTHETIC1234567890abcdef'));
    assert.ok(serializedObs1.includes('[REDACTED]'));
    assert.ok(!serializedObs1.includes('Jest'));
    assert.ok(!serializedObs1.includes('/tmp'));

    const buildObs1 = obs1.find(o => o.domain === 'infra-builds');
    const secObs1 = obs1.find(o => o.domain === 'security');
    assert.equal(buildObs1.hitCount, 1);
    assert.equal(buildObs1.proposalId, null);
    assert.equal(secObs1.hitCount, 1);
    assert.ok(secObs1.proposalId);

    // Step 2: Append hit 2 for infra-builds -> incremental cursor skips old 5, creates Decision proposal
    await fs.writeFile(
      path.join(logsDir, 'sess-2.jsonl'),
      codexLines('sess-2', projDir, [
        '构建目录优先使用 /Volumes/Example/Builds 目录。',
      ])
    );
    await studio.scan();
    const run2 = await studio.reflectConsolidate({ minHits: 2 });
    assert.equal(run2.scannedEvidence, 6);
    assert.equal(run2.newlyProcessed, 1);
    assert.equal(run2.observationsUpdated, 1);
    assert.equal(run2.proposalsCreated, 1);

    const obs2 = await studio.reflectObservations({ domain: 'infra-builds', layer: 'directive' });
    assert.equal(obs2.length, 1);
    assert.equal(obs2[0].hitCount, 2);
    const buildPropId = obs2[0].proposalId;
    assert.ok(buildPropId);

    // Step 3: Append hit 3 for infra-builds -> pending proposal updated with reflect-update & revision=2
    await fs.writeFile(
      path.join(logsDir, 'sess-3.jsonl'),
      codexLines('sess-3', projDir, [
        '构建目录必须使用 /Volumes/Example/Builds 目录。',
      ])
    );
    await studio.scan();
    const run3 = await studio.reflectConsolidate({ minHits: 2 });
    assert.equal(run3.newlyProcessed, 1);
    assert.equal(run3.proposalsUpdated, 1);

    const hist = await studio.contextProposalHistory(buildPropId);
    assert.equal(hist.proposal.revision, 2);
    assert.equal(hist.proposal.evidence.length, 3);
    assert.deepEqual(hist.events.map(e => e.action), ['propose', 'reflect-update']);

    // Step 4: Approve both security and infra-builds proposals -> mental models auto-refresh
    const secProp = (await studio.contextProposals({ state: 'pending' })).find(p => p.id === secObs1.proposalId);
    await studio.contextReview({ id: secProp.id, expectedRevision: secProp.revision, action: 'approve', note: 'Approved security invariant' });
    await studio.contextReview({ id: buildPropId, expectedRevision: 2, action: 'approve', note: 'Approved build directory default' });

    const modelsAfterApprove = await studio.reflectMentalModels({ includeText: true });
    assert.equal(modelsAfterApprove.length, 2);
    assert.ok(modelsAfterApprove.some(m => m.domain === 'infra-builds' && m.directiveCount === 1));
    assert.ok(modelsAfterApprove.some(m => m.domain === 'security' && m.directiveCount === 1));

    // Step 5: Introduce conflicting default-override, polarity-flip, and replacement proposals
    await fs.writeFile(
      path.join(logsDir, 'sess-4.jsonl'),
      codexLines('sess-4', projDir, [
        '构建目录默认设为 /opt/dist-artifacts/v2/cache/output/mac。',
        '构建目录默认采用 /opt/dist-artifacts/v2/cache/output/mac。',
        'Always use Vitest for unit testing.',
        'Always use Vitest for unit testing.',
      ])
    );
    await studio.scan();
    const run4 = await studio.reflectConsolidate({ minHits: 2 });
    assert.equal(run4.proposalsCreated, 2);

    // Check default-override conflict against approved Builds rule
    const openConflicts = await studio.reflectConflicts({ state: 'open' });
    const defaultConflict = openConflicts.find(c => c.conflict_type === 'default-override');
    assert.ok(defaultConflict, 'Expected default-override conflict');
    assert.equal(defaultConflict.target_proposal_id, buildPropId);
    assert.equal(defaultConflict.diff.targetChange.slot, 'build-dir');
    assert.ok(defaultConflict.diff.lines.some(l => l.type === 'remove') && defaultConflict.diff.lines.some(l => l.type === 'add'));

    // Approve Vitest rule so we can test polarity-flip & replacement
    const vitestProp = (await studio.contextProposals({ state: 'pending' })).find(p => p.title.includes('Vitest'));
    await studio.contextReview({ id: vitestProp.id, expectedRevision: vitestProp.revision, action: 'approve', note: 'Approved Vitest' });

    await fs.writeFile(
      path.join(logsDir, 'sess-5.jsonl'),
      codexLines('sess-5', projDir, [
        'Never use Vitest for unit testing.',
        '以后都改用 BunTest 替代 Vitest 进行测试。',
      ])
    );
    await studio.scan();
    const run5 = await studio.reflectConsolidate({ minHits: 2 });
    assert.ok(run5.conflictsDetected >= 2);
    const allOpen = await studio.reflectConflicts({ state: 'open' });
    assert.ok(allOpen.some(c => c.conflict_type === 'polarity-flip'));
    assert.ok(allOpen.some(c => c.conflict_type === 'replacement'));

    // Step 6: Resolve default-override via supersede using CLI `reflect resolve`
    const resolveRes = runCli(home, [
      'reflect', 'resolve', defaultConflict.id, 'supersede', 'Migrate build output to Dist',
    ]);
    assert.equal(resolveRes.action, 'supersede');
    assert.equal(resolveRes.archivedProposalId, buildPropId);
    assert.equal(resolveRes.promotionCandidate.schema, 'promotion.candidate/1');
    assert.equal(resolveRes.promotionCandidate.capability_delta.operation, 'supersede');
    assert.deepEqual(resolveRes.promotionCandidate.capability_delta.supersedes_ids, [resolveRes.archivedNodeId]);

    // Verify archived proposal, superseded audit event, derived node soft-revoke, and new node supersedes_ids
    const archivedProps = await studio.contextProposals({ state: 'archived' });
    assert.equal(archivedProps.length, 1);
    assert.equal(archivedProps[0].id, buildPropId);
    assert.equal(archivedProps[0].superseded_by, defaultConflict.proposal_id);

    const oldHist = await studio.contextProposalHistory(buildPropId);
    assert.equal(oldHist.events.at(-1).action, 'superseded');

    const newNode = await studio.contextRead(resolveRes.approved.nodeId, { includeText: true });
    assert.deepEqual(newNode.supersedes_ids, [resolveRes.archivedNodeId]);

    // Check target node in sqlite directly for lifecycle_state='soft-revoke' and status='archived'
    const dbCheck = new DatabaseSync(path.join(home, 'view.sqlite'), { readOnly: true });
    try {
      const oldNodeRow = dbCheck.prepare('SELECT lifecycle_state, status FROM ctx_nodes WHERE id = ?').get(resolveRes.archivedNodeId);
      assert.equal(oldNodeRow.lifecycle_state, 'soft-revoke');
      assert.equal(oldNodeRow.status, 'archived');
    } finally {
      dbCheck.close();
    }

    // Mental models refreshed automatically: infra-builds now has ONLY the dist-artifacts rule
    const infraDirs = await studio.reflectDirectives({ domain: 'infra-builds', includeText: true });
    assert.equal(infraDirs.length, 1);
    assert.ok(infraDirs[0].title.includes('dist-artifacts'));

    // Resolve polarity-flip with keep-old and replacement via CLI `evolution review --supersede`
    const polConflict = allOpen.find(c => c.conflict_type === 'polarity-flip');
    const keepOldRes = runCli(home, ['reflect', 'resolve', polConflict.id, 'keep-old', 'Keep Vitest']);
    assert.equal(keepOldRes.state, 'resolved-keep');

    const repConflict = allOpen.find(c => c.conflict_type === 'replacement');
    const repProp = (await studio.contextProposals({ state: 'pending' })).find(p => p.id === repConflict.proposal_id);
    const cliSupersede = runCli(home, [
      'evolution', 'review', repProp.id, String(repProp.revision), 'approve', 'Switch to BunTest via CLI', '--supersede', vitestProp.id,
    ]);
    assert.equal(cliSupersede.state, 'approved');
    assert.equal(cliSupersede.supersededProposalId, vitestProp.id);

    // Step 7: Deterministic export via CLI `reflect export`
    const exportDir = path.join(tmp.dir, 'exported-directives');
    const exportRes = runCli(home, ['reflect', 'export', exportDir]);
    assert.ok(exportRes.files.includes('DIRECTIVES.md'));
    assert.ok(exportRes.files.includes('manifest.json'));
    const mainMd = await fs.readFile(path.join(exportDir, 'DIRECTIVES.md'), 'utf8');
    assert.ok(mainMd.includes('Provenance Warning'));
    assert.ok(mainMd.includes('/opt/dist-artifacts'));
    assert.ok(!mainMd.includes('/Volumes/Example/Builds'));
    assert.ok(!mainMd.includes('SYNTHETIC1234567890abcdef'));
    assert.ok(mainMd.includes('[REDACTED]'));
    const manifest1 = JSON.parse(await fs.readFile(path.join(exportDir, 'manifest.json'), 'utf8'));

    // Re-export yields identical content digest
    const exportRes2 = runCli(home, ['reflect', 'export', exportDir]);
    assert.equal(exportRes2.manifest.digest, manifest1.digest);

    // Verify CLI read commands work cleanly
    assert.ok(runCli(home, ['reflect', 'observations', '--domain', 'infra-builds']).length >= 1);
    assert.ok(runCli(home, ['reflect', 'conflicts', '--state', 'all']).length >= 2);
    assert.ok(runCli(home, ['reflect', 'directives', '--domain', 'infra-builds', '--content']).length === 1);
    assert.ok(runCli(home, ['reflect', 'models', '--q', 'dist-artifacts', '--content']).length === 1);

    // Step 8: Verify `coexist` resolution via studio.reflectResolveConflict
    await fs.writeFile(
      path.join(logsDir, 'sess-6.jsonl'),
      codexLines('sess-6', projDir, [
        'Always use Prettier for code formatting.',
        'Never use Prettier for legacy SQL files.',
      ])
    );
    await studio.scan();
    await studio.reflectConsolidate({ minHits: 1 });
    const prettierProp = (await studio.contextProposals({ state: 'pending' })).find(p => p.title.includes('Always use Prettier'));
    await studio.contextReview({ id: prettierProp.id, expectedRevision: prettierProp.revision, action: 'approve', note: 'Approve Prettier' });
    await studio.reflectConsolidate({ minHits: 1 });
    const prettierNeg = (await studio.contextProposals({ state: 'pending' })).find(p => p.title.includes('Never use Prettier'));
    const allOpenAfter = await studio.reflectConflicts({ state: 'open' });
    const coexistTarget = allOpenAfter.find(
      c => c.proposal_id === prettierNeg.id && c.target_proposal_id === prettierProp.id && c.conflict_type === 'polarity-flip'
    );
    assert.ok(coexistTarget, 'Expected polarity-flip conflict for Prettier against approved Prettier rule');
    const coexistRes = await studio.reflectResolveConflict({ id: coexistTarget.id, action: 'coexist', note: 'Scoped to different file types' });
    assert.equal(coexistRes.state, 'dismissed');
    const prettierApproved = await studio.contextProposals({ state: 'approved' });
    assert.ok(prettierApproved.some(p => p.id === prettierProp.id));
    assert.ok(prettierApproved.some(p => p.id === prettierNeg.id));
  } finally {
    await tmp.close();
  }
});

test('E2E MCP context_directives & context_mental_model privacy/project/domain enforcement and HTTP /api/reflect/* auth', async () => {
  const tmp = await makeTempDir('ctx-reflect-sec-');
  let server;
  try {
    const home = path.join(tmp.dir, 'state');
    const projADir = path.join(tmp.dir, 'repos', 'proj-a');
    const projBDir = path.join(tmp.dir, 'repos', 'proj-b');
    await fs.mkdir(projADir, { recursive: true });
    await fs.mkdir(projBDir, { recursive: true });

    const projAUri = normalizeProjectUri(projADir, { git: false }).projectUri;
    const projBUri = normalizeProjectUri(projBDir, { git: false }).projectUri;

    const studio = new Studio({ home, kernel });
    await studio.providerGrant({ provider: 'botstudio', scope: 'team', scopeRevision: 1, content: true });
    await studio.providerGrant({ provider: 'secretbox', scope: 'private', scopeRevision: 1, content: true });

    await studio.providerImport({
      schema: 'context.batch/1',
      provider: 'botstudio',
      scope: 'team',
      scopeRevision: 1,
      sequence: 1,
      mode: 'snapshot',
      nodes: [
        { kind: 'Project', id: 'pa', title: 'Project A', project_uri: projAUri },
        { kind: 'Project', id: 'pb', title: 'Project B', project_uri: projBUri },
        { kind: 'Evidence', id: 'ev-a1', title: 'Input A1', projectId: 'pa', project_uri: projAUri, visibility: 'content', body: 'Always verify dark mode contrast in UI.', occurredAt: '2026-12-14T10:00:00Z' },
        { kind: 'Evidence', id: 'ev-b1', title: 'Input B1', projectId: 'pb', project_uri: projBUri, visibility: 'content', body: 'PROJ_B_SECRET_RULE: Always run cargo clippy.', occurredAt: '2026-12-14T10:01:00Z' },
      ],
      edges: [],
    });

    await studio.providerImport({
      schema: 'context.batch/1',
      provider: 'secretbox',
      scope: 'private',
      scopeRevision: 1,
      sequence: 1,
      mode: 'snapshot',
      nodes: [
        { kind: 'Evidence', id: 'ev-s1', title: 'Secretbox input', visibility: 'content', body: 'SECRETBOX_DIRECTIVE: Never commit gh_token_1234567890abcdef.', occurredAt: '2026-12-14T10:02:00Z' },
      ],
      edges: [],
    });

    // Consolidate and approve all pending proposals across both providers
    await studio.reflectConsolidate({ provider: 'botstudio', scope: 'team', minHits: 1 });
    await studio.reflectConsolidate({ provider: 'secretbox', scope: 'private', minHits: 1 });
    for (const prop of await studio.contextProposals({ state: 'pending' })) {
      await studio.contextReview({ id: prop.id, expectedRevision: prop.revision, action: 'approve', note: 'Approve for isolation test' });
    }

    // MCP without --allow-text, pinned to botstudio:team and projAUri
    const metaResponses = runMcpCli(
      home,
      ['--trust-domains', 'botstudio:team', '--allowed-projects', projAUri],
      [
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'context_directives', arguments: { includeText: true } } },
        { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'context_directives', arguments: {} } },
        { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'context_mental_model', arguments: { domain: 'ui-web' } } },
        { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'context_directives', arguments: { providers: ['secretbox'] } } },
        { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'context_directives', arguments: { providers: ['*'] } } },
        { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'context_mental_model', arguments: { project: projBUri } } },
      ]
    );

    const listedNames = metaResponses[0].result.tools.map(t => t.name);
    assert.ok(listedNames.includes('context_directives'));
    assert.ok(listedNames.includes('context_mental_model'));

    assert.match(metaResponses[1].error.message, /without --allow-text/);

    const dirsMeta = JSON.parse(metaResponses[2].result.content[0].text);
    assert.equal(dirsMeta.length, 1);
    assert.equal(dirsMeta[0].domain, 'ui-web');
    assert.equal(Object.hasOwn(dirsMeta[0], 'body'), false);
    assert.equal(Object.hasOwn(dirsMeta[0], 'evidence'), false);
    assert.ok(!JSON.stringify(dirsMeta).includes('PROJ_B_SECRET_RULE'));
    assert.ok(!JSON.stringify(dirsMeta).includes('SECRETBOX_DIRECTIVE'));

    const modelMeta = JSON.parse(metaResponses[3].result.content[0].text);
    assert.equal(modelMeta.length, 1);
    assert.equal(Object.hasOwn(modelMeta[0], 'summaryMd'), false);
    assert.equal(Object.hasOwn(modelMeta[0].directives[0], 'body'), false);

    assert.match(metaResponses[4].error.message, /outside startup-bound trust domains/);
    assert.match(metaResponses[5].error.message, /Wildcard provider=\* is forbidden/);
    assert.match(metaResponses[6].error.message, /outside allowed projects/);

    // MCP WITH --allow-text
    const textResponses = runMcpCli(
      home,
      ['--allow-text', '--trust-domains', 'botstudio:team', '--allowed-projects', projAUri],
      [
        { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'context_directives', arguments: { includeText: true } } },
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'context_mental_model', arguments: { q: 'contrast', includeText: true } } },
      ]
    );
    const dirsText = JSON.parse(textResponses[0].result.content[0].text);
    assert.ok(dirsText[0].body.includes('dark mode contrast'));
    const modelText = JSON.parse(textResponses[1].result.content[0].text);
    assert.equal(modelText.length, 1);
    assert.ok(modelText[0].summaryMd.includes('ui-web'));

    // HTTP /api/reflect/* Bearer + Origin checks
    const srv = await serve(studio);
    server = srv.server;
    const u = new URL(srv.url);
    const headers = { Authorization: 'Bearer ' + u.hash.slice(1), 'Content-Type': 'application/json' };
    const post = (ep, body, h = headers) => fetch(`${u.origin}/api/reflect/${ep}`, { method: 'POST', headers: h, body: JSON.stringify(body) });

    assert.equal((await post('observations', {}, { 'Content-Type': 'application/json' })).status, 401);
    assert.equal((await post('directives', {}, { ...headers, Origin: 'https://evil.invalid' })).status, 403);
    assert.equal((await post('run', { provider: 'botstudio', scope: 'team' })).status, 200);
    assert.equal((await post('observations', { provider: 'botstudio', scope: 'team' })).status, 200);
    assert.equal((await post('conflicts', { provider: 'botstudio', scope: 'team' })).status, 200);
    assert.equal((await post('rebuild', { provider: 'botstudio', scope: 'team' })).status, 200);
    const httpDirs = await (await post('directives', { provider: 'botstudio', scope: 'team' })).json();
    assert.equal(httpDirs.length, 2);
    assert.ok(httpDirs.every(d => !Object.hasOwn(d, 'body')));
    const httpModels = await (await post('models', { provider: 'botstudio', scope: 'team', includeText: true })).json();
    assert.ok(httpModels.length >= 1 && httpModels.every(m => typeof m.summaryMd === 'string'));
  } finally {
    if (server) await new Promise(r => server.close(r));
    await tmp.close();
  }
});

test('E2E cascade: source evidence mutation marks proposals stale + dismisses conflicts + refreshes models, and scope revoke clears all reflection tables', async () => {
  const tmp = await makeTempDir('ctx-reflect-cascade-');
  try {
    const home = path.join(tmp.dir, 'state');
    const studio = new Studio({ home, kernel });

    await studio.providerGrant({ provider: 'botstudio', scope: 'cascade', scopeRevision: 1, content: true });
    await studio.providerGrant({ provider: 'botstudio', scope: 'keep', scopeRevision: 1, content: true });

    await studio.providerImport({
      schema: 'context.batch/1',
      provider: 'botstudio',
      scope: 'cascade',
      scopeRevision: 1,
      sequence: 1,
      mode: 'snapshot',
      nodes: [
        { kind: 'Evidence', id: 'ev-1', title: 'Rule 1', visibility: 'content', body: 'Always use Node 22 for builds.', occurredAt: '2026-12-14T10:00:00Z' },
      ],
      edges: [],
    });
    await studio.providerImport({
      schema: 'context.batch/1',
      provider: 'botstudio',
      scope: 'keep',
      scopeRevision: 1,
      sequence: 1,
      mode: 'snapshot',
      nodes: [
        { kind: 'Evidence', id: 'ev-k1', title: 'Keep rule', visibility: 'content', body: 'Always run unit tests before commit.', occurredAt: '2026-12-14T10:00:00Z' },
      ],
      edges: [],
    });

    await studio.reflectConsolidate({ provider: 'botstudio', scope: 'cascade', minHits: 1 });
    await studio.reflectConsolidate({ provider: 'botstudio', scope: 'keep', minHits: 1 });

    const cascadeProp = (await studio.contextProposals({ provider: 'botstudio', scope: 'cascade', state: 'pending' }))[0];
    const keepProp = (await studio.contextProposals({ provider: 'botstudio', scope: 'keep', state: 'pending' }))[0];
    await studio.contextReview({ id: cascadeProp.id, expectedRevision: cascadeProp.revision, action: 'approve', note: 'Approved cascade rule' });
    await studio.contextReview({ id: keepProp.id, expectedRevision: keepProp.revision, action: 'approve', note: 'Approved keep rule' });

    assert.equal((await studio.reflectDirectives({ provider: 'botstudio', scope: 'cascade' })).length, 1);

    // Add conflicting candidate in cascade scope
    await studio.providerImport({
      schema: 'context.batch/1',
      provider: 'botstudio',
      scope: 'cascade',
      scopeRevision: 1,
      sequence: 2,
      mode: 'delta',
      nodes: [
        { kind: 'Evidence', id: 'ev-2', title: 'Rule 2', visibility: 'content', body: 'Never use Node 22 for builds.', occurredAt: '2026-12-14T11:00:00Z' },
      ],
      edges: [],
      removeNodes: [],
      removeEdges: [],
    });
    const runConflict = await studio.reflectConsolidate({ provider: 'botstudio', scope: 'cascade', minHits: 1 });
    assert.equal(runConflict.conflictsDetected, 1);

    // Mutate ev-1 source body via delta seq 3 -> approved proposal becomes stale, conflict dismissed, mental model cleared
    await studio.providerImport({
      schema: 'context.batch/1',
      provider: 'botstudio',
      scope: 'cascade',
      scopeRevision: 1,
      sequence: 3,
      mode: 'delta',
      nodes: [
        { kind: 'Evidence', id: 'ev-1', title: 'Rule 1 mutated', visibility: 'content', body: 'Mutated text.', occurredAt: '2026-12-14T12:00:00Z' },
      ],
      edges: [],
      removeNodes: [],
      removeEdges: [],
    });

    const staleProps = await studio.contextProposals({ provider: 'botstudio', scope: 'cascade', state: 'stale' });
    assert.equal(staleProps.length, 1);
    assert.equal(staleProps[0].id, cascadeProp.id);
    assert.equal((await studio.reflectConflicts({ provider: 'botstudio', scope: 'cascade', state: 'open' })).length, 0);
    assert.equal((await studio.reflectDirectives({ provider: 'botstudio', scope: 'cascade' })).length, 0);

    // Revoke cascade scope -> wipes observations, cursors, conflicts, proposals, mental models for cascade only
    await studio.providerRevoke('botstudio', 'cascade');

    const db = new DatabaseSync(path.join(home, 'view.sqlite'), { readOnly: true });
    try {
      for (const tbl of ['ctx_observations', 'ctx_reflect_cursors', 'ctx_conflicts', 'ctx_proposals', 'ctx_mental_models']) {
        const cnt = db.prepare(`SELECT COUNT(*) AS n FROM ${tbl} WHERE provider = 'botstudio' AND scope = 'cascade'`).get().n;
        assert.equal(cnt, 0, `${tbl} must be empty after revoke`);
      }
      // Sibling scope 'keep' remains intact
      const keepModels = db.prepare("SELECT COUNT(*) AS n FROM ctx_mental_models WHERE provider = 'botstudio' AND scope = 'keep'").get().n;
      assert.equal(keepModels, 1);
    } finally {
      db.close();
    }
  } finally {
    await tmp.close();
  }
});
