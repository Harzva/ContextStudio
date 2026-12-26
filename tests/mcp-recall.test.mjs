import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Studio } from '../packages/cli/lib/studio.mjs';
import { identity, normalizeBatch } from '../packages/cli/lib/context-protocol.mjs';
import { normalizeProjectUri, isProjectUri } from '../packages/cli/lib/project-uri.mjs';
import { createMcpPolicy, resolveCallScope } from '../packages/cli/lib/mcp.mjs';

const BIN = fileURLToPath(new URL('../packages/cli/bin/contextstudio.mjs', import.meta.url));

async function makeTempDir(prefix) {
  const base = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), prefix));
  return { dir: base, close: () => fs.rm(base, { recursive: true, force: true }) };
}

function runGit(cwd, args) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test Author',
      GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'Test Author',
      GIT_COMMITTER_EMAIL: 'test@example.invalid',
      GIT_TERMINAL_PROMPT: '0',
    },
  });
}

function runMcpCli(home, extraArgs, requests) {
  const input = requests.map(r => JSON.stringify(r)).join('\n') + '\n';
  const raw = execFileSync(process.execPath, [BIN, '--home', home, 'mcp', ...extraArgs], {
    input,
    encoding: 'utf8',
  });
  return raw.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
}

test('project_uri collapses git main repo, linked worktree, and nested subdir via --git-common-dir; falls back to canonical path', async () => {
  const tmp = await makeTempDir('ctx-projuri-');
  try {
    const repo = path.join(tmp.dir, 'repo-main');
    const wt = path.join(tmp.dir, 'repo-wt-feature');
    const nested = path.join(wt, 'packages', 'sub');
    const nonGit = path.join(tmp.dir, 'plain-dir');
    const symDir = path.join(tmp.dir, 'plain-link');
    await fs.mkdir(repo);
    await fs.mkdir(nonGit);
    await fs.symlink(nonGit, symDir, process.platform==='win32' ? 'junction' : 'dir');

    runGit(repo, ['init']);
    await fs.writeFile(path.join(repo, 'README.md'), '# test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'init']);
    runGit(repo, ['worktree', 'add', '-b', 'feat-wt', wt]);
    await fs.mkdir(nested, { recursive: true });

    const uMain = normalizeProjectUri(repo);
    const uWt = normalizeProjectUri(wt);
    const uNested = normalizeProjectUri(nested);
    const uPlain = normalizeProjectUri(nonGit);
    const uSym = normalizeProjectUri(symDir);

    assert.equal(uMain.basis, 'git-common-dir');
    assert.equal(uWt.basis, 'git-common-dir');
    assert.equal(uNested.basis, 'git-common-dir');
    assert.ok(isProjectUri(uMain.projectUri));
    assert.equal(uMain.projectUri, uWt.projectUri);
    assert.equal(uMain.projectUri, uNested.projectUri);
    assert.notEqual(uMain.rootUri, uWt.rootUri);

    assert.equal(uPlain.basis, 'canonical-path');
    assert.equal(uSym.basis, 'canonical-path');
    assert.equal(uPlain.projectUri, uSym.projectUri);
    assert.notEqual(uPlain.projectUri, uMain.projectUri);
  } finally {
    await tmp.close();
  }
});

test('context.batch/1 preserves optional supersedes_ids slot without breaking legacy digest invariance', async () => {
  const tmp = await makeTempDir('ctx-supersedes-');
  try {
    const studio = new Studio({ home: path.join(tmp.dir, 'state') });
    await studio.providerGrant({ provider: 'codex', scope: 'work', scopeRevision: 1, content: true });

    const legacy = normalizeBatch({
      schema: 'context.batch/1',
      provider: 'codex',
      scope: 'work',
      scopeRevision: 1,
      sequence: 1,
      mode: 'snapshot',
      nodes: [
        { kind: 'Project', id: 'p1', title: 'Alpha' },
        { kind: 'Decision', id: 'd1', title: 'Initial decision', projectId: 'p1', body: 'Use v1' },
      ],
      edges: [],
    });
    assert.equal(Object.hasOwn(legacy.nodes[1], 'supersedes_ids'), false);

    assert.throws(() => normalizeBatch({
      ...legacy,
      nodes: [{ kind: 'Decision', id: 'd2', title: 'Dup', supersedes_ids: ['d1', 'd1'] }],
    }), /Duplicate supersedes_ids/);

    const withSupersedes = {
      schema: 'context.batch/1',
      provider: 'codex',
      scope: 'work',
      scopeRevision: 1,
      sequence: 1,
      mode: 'snapshot',
      nodes: [
        { kind: 'Project', id: 'p1', title: 'Alpha', project_uri: 'proj:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
        { kind: 'Decision', id: 'd1', title: 'Initial auth decision', projectId: 'p1', state: 'stale', body: 'Use v1' },
        { kind: 'Decision', id: 'd2', title: 'Revised auth decision', projectId: 'p1', state: 'active', outcome: 'success', supersedes_ids: ['d1'], body: 'Use v2' },
      ],
      edges: [],
    };
    await studio.providerImport(withSupersedes);
    const d2Id = identity('codex', 'work', { kind: 'Decision', id: 'd2' });
    const loaded = await studio.contextRead(d2Id, { provider: 'codex', scope: 'work', includeText: true });
    assert.deepEqual(loaded.supersedes_ids, ['d1']);
    assert.equal(loaded.state, 'active');
    assert.equal(loaded.outcome, 'success');
  } finally {
    await tmp.close();
  }
});

test('Phase A deterministic reranking and unconditional hard-revoke exclusion', async () => {
  const tmp = await makeTempDir('ctx-phase-a-');
  try {
    const studio = new Studio({ home: path.join(tmp.dir, 'state') });
    await studio.providerGrant({ provider: 'codex', scope: 'work', scopeRevision: 1, content: true });

    const nowIso = '2026-12-13T12:00:00.000Z';
    const agedIso = '2026-09-01T12:00:00.000Z';
    const projUri = 'proj:11111111111111111111111111111111';

    await studio.providerImport({
      schema: 'context.batch/1',
      provider: 'codex',
      scope: 'work',
      scopeRevision: 1,
      sequence: 1,
      mode: 'snapshot',
      nodes: [
        { kind: 'Project', id: 'p', title: 'Core Service', project_uri: projUri },
        { kind: 'Task', id: 't-active-ok', title: 'Cache invalidation fix', projectId: 'p', state: 'active', outcome: 'exit_0', occurredAt: nowIso, body: 'Cache invalidation verified cleanly' },
        { kind: 'Task', id: 't-active-fail', title: 'Cache invalidation fix', projectId: 'p', state: 'active', outcome: 'failed', occurredAt: nowIso, body: 'Cache invalidation failed run' },
        { kind: 'Task', id: 't-stale-ok', title: 'Cache invalidation fix', projectId: 'p', state: 'stale', outcome: 'success', occurredAt: nowIso, body: 'Cache invalidation stale note' },
        { kind: 'Task', id: 't-soft-rev', title: 'Cache invalidation fix', projectId: 'p', state: 'soft-revoke', outcome: 'success', occurredAt: nowIso, body: 'Cache invalidation soft revoked' },
        { kind: 'Task', id: 't-aged-ok', title: 'Cache invalidation fix', projectId: 'p', state: 'active', outcome: 'exit_0', occurredAt: agedIso, body: 'Cache invalidation old run' },
        { kind: 'Task', id: 't-hard-rev', title: 'Cache invalidation fix', projectId: 'p', state: 'hard-revoke', outcome: 'exit_0', occurredAt: nowIso, body: 'Cache invalidation SECRET_HARD_REVOKED' },
      ],
      edges: [
        { from: { kind: 'Task', id: 't-hard-rev' }, to: { kind: 'Project', id: 'p' }, relation: 'task_in_project', provenance: 'source-record' },
        { from: { kind: 'Task', id: 't-active-ok' }, to: { kind: 'Project', id: 'p' }, relation: 'task_in_project', provenance: 'source-record' },
      ],
    });

    const res = await studio.contextSearch('Cache invalidation', {
      provider: 'codex',
      scope: 'work',
      kinds: ['Task'],
      includeText: true,
      expandGraph: false,
      now: nowIso,
      lambda: 0.015,
    });

    const nativeIds = res.hits.map(h => h.node.locator.nativeId);
    // hard-revoke MUST be completely excluded!
    assert.equal(nativeIds.includes('t-hard-rev'), false);
    assert.equal(nativeIds.length, 5);

    // Exact Phase A ordering:
    // active+exit_0 (1.0*1.25*1.0 = 1.25) > active+failed (0.75) > stale+success (0.45*1.25 = 0.5625)
    // > aged active+exit_0 (exp(-0.015*103)*1.25 ≈ 0.2665) > soft-revoke+success (0.15*1.25 = 0.1875)
    assert.deepEqual(nativeIds, ['t-active-ok', 't-active-fail', 't-stale-ok', 't-aged-ok', 't-soft-rev']);

    // Verify exact ranking weights reported
    assert.equal(res.hits[0].ranking.stateWeight, 1.0);
    assert.equal(res.hits[0].ranking.outcomeWeight, 1.25);
    assert.equal(res.hits[1].ranking.outcomeWeight, 0.75);
    assert.equal(res.hits[2].ranking.stateWeight, 0.45);
    assert.equal(res.hits[4].ranking.stateWeight, 0.15);

    // hard-revoke MUST also be rejected on direct read, graph traversal, and propose!
    const hardId = identity('codex', 'work', { kind: 'Task', id: 't-hard-rev' });
    const projId = identity('codex', 'work', { kind: 'Project', id: 'p' });
    await assert.rejects(studio.contextRead(hardId, { provider: 'codex', scope: 'work', includeText: true }), /not found|unauthorized/);
    const g = await studio.contextGraph(projId, { provider: 'codex', scope: 'work', includeText: true, depth: 2 });
    assert.equal(g.nodes.some(n => n.id === hardId), false);
    await assert.rejects(studio.contextPropose({ kind: 'Lesson', title: 'Bad', body: 'Should fail', evidenceIds: [hardId] }), /source records/);

    // Regression: 60 hard-revoke neighbors MUST NOT starve active neighbor under tight SQL LIMIT
    const floodNodes = [{ kind: 'Project', id: 'p-flood', title: 'Flood Project', project_uri: projUri }];
    const floodEdges = [];
    for (let i = 0; i < 60; i += 1) {
      const tid = `t-rev-${String(i).padStart(3, '0')}`;
      floodNodes.push({ kind: 'Task', id: tid, title: 'Revoked task', projectId: 'p-flood', state: 'hard-revoke' });
      floodEdges.push({ from: { kind: 'Task', id: tid }, to: { kind: 'Project', id: 'p-flood' }, relation: 'task_in_project', provenance: 'source-record' });
    }
    floodNodes.push({ kind: 'Task', id: 'z-active-survivor', title: 'Active survivor task', projectId: 'p-flood', state: 'active' });
    floodEdges.push({ from: { kind: 'Task', id: 'z-active-survivor' }, to: { kind: 'Project', id: 'p-flood' }, relation: 'task_in_project', provenance: 'source-record' });

    await studio.providerImport({
      schema: 'context.batch/1',
      provider: 'codex',
      scope: 'work',
      scopeRevision: 1,
      sequence: 2,
      mode: 'snapshot',
      nodes: floodNodes,
      edges: floodEdges,
    });
    const floodProjId = identity('codex', 'work', { kind: 'Project', id: 'p-flood' });
    const survivorId = identity('codex', 'work', { kind: 'Task', id: 'z-active-survivor' });
    const floodGraph = await studio.contextGraph(floodProjId, { provider: 'codex', scope: 'work', depth: 1, limit: 5 });
    assert.equal(floodGraph.truncated, false);
    assert.equal(floodGraph.nodes.length, 2);
    assert.ok(floodGraph.nodes.some(n => n.id === survivorId));
  } finally {
    await tmp.close();
  }
});

test('MCP startup-bound immutable whitelist (--allowed-projects + --trust-domains) enforces cross-project isolation and blocks provider=*', async () => {
  // Policy immutability & wildcard rejection unit checks
  const policy = createMcpPolicy({
    allowText: true,
    trustDomains: ['codex:work', 'claude:work'],
    allowedProjects: ['proj:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'],
  });
  assert.equal(Object.isFrozen(policy), true);
  assert.equal(Object.isFrozen(policy.trustDomains), true);
  assert.equal(Object.isFrozen(policy.trustDomains[0]), true);
  assert.equal(Object.isFrozen(policy.allowedProviders), true);
  assert.equal(Object.isFrozen(policy.allowedProjects), true);

  assert.throws(() => createMcpPolicy({ provider: '*', scope: 'work' }), /forbidden/);
  assert.throws(() => createMcpPolicy({ trustDomains: ['*:work'] }), /forbidden/);
  assert.throws(() => createMcpPolicy({ trustDomains: ['codex:*'] }), /forbidden/);
  assert.throws(() => createMcpPolicy({ allowedProjects: ['*'] }), /wildcard/i);
  assert.throws(() => resolveCallScope(policy, { providers: ['*'] }), /forbidden/);
  assert.throws(() => resolveCallScope(policy, { providers: ['spider'] }), /outside startup-bound/);
  assert.throws(() => resolveCallScope(policy, { project: 'proj:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' }), /outside allowed projects/);

  // End-to-end stdio JSON-RPC isolation test across 3 providers & 2 projects
  const tmp = await makeTempDir('ctx-mcp-iso-');
  try {
    const home = path.join(tmp.dir, 'state');
    const studio = new Studio({ home });
    const projA = 'proj:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const projB = 'proj:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

    await studio.providerGrant({ provider: 'codex', scope: 'work', scopeRevision: 1, content: true });
    await studio.providerGrant({ provider: 'claude', scope: 'work', scopeRevision: 1, content: true });
    await studio.providerGrant({ provider: 'secretbox', scope: 'private', scopeRevision: 1, content: true });

    await studio.providerImport({
      schema: 'context.batch/1',
      provider: 'codex',
      scope: 'work',
      scopeRevision: 1,
      sequence: 1,
      mode: 'snapshot',
      nodes: [
        { kind: 'Project', id: 'pa', title: 'Project Alpha', project_uri: projA },
        { kind: 'Project', id: 'pb', title: 'Project Beta', project_uri: projB },
        { kind: 'Task', id: 'ta', title: 'Deploy pipeline hardening', projectId: 'pa', body: 'Codex alpha deploy marker ALPHA_CODEX' },
        { kind: 'Task', id: 'tb', title: 'Deploy pipeline hardening', projectId: 'pb', body: 'Codex beta secret marker BETA_LEAK' },
      ],
      edges: [],
    });

    await studio.providerImport({
      schema: 'context.batch/1',
      provider: 'claude',
      scope: 'work',
      scopeRevision: 1,
      sequence: 1,
      mode: 'snapshot',
      nodes: [
        { kind: 'Project', id: 'pa', title: 'Project Alpha', project_uri: projA },
        { kind: 'Task', id: 'ca', title: 'Deploy pipeline hardening', projectId: 'pa', body: 'Claude alpha deploy marker ALPHA_CLAUDE' },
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
        { kind: 'Project', id: 'pa', title: 'Project Alpha', project_uri: projA },
        { kind: 'Task', id: 'sa', title: 'Deploy pipeline hardening', projectId: 'pa', body: 'Unauthorized provider marker SECRETBOX_LEAK' },
      ],
      edges: [],
    });

    const betaProjectId = identity('codex', 'work', { kind: 'Project', id: 'pb' });
    const secretboxProjAId = identity('secretbox', 'private', { kind: 'Project', id: 'pa' });
    const betaTaskId = identity('codex', 'work', { kind: 'Task', id: 'tb' });
    const secretboxTaskId = identity('secretbox', 'private', { kind: 'Task', id: 'sa' });
    const alphaCodexId = identity('codex', 'work', { kind: 'Task', id: 'ta' });

    const responses = runMcpCli(
      home,
      ['--allow-text', '--trust-domains', 'codex:work,claude:work', '--allowed-projects', projA],
      [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'context_query', arguments: { q: 'Deploy pipeline', includeText: true } } },
        { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'context_query', arguments: { q: 'Deploy pipeline', providers: ['claude'], includeText: true } } },
        { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'context_query', arguments: { q: 'Deploy pipeline', project: projB, includeText: true } } },
        { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'context_query', arguments: { q: 'Deploy pipeline', providers: ['secretbox'], includeText: true } } },
        { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'context_query', arguments: { q: 'Deploy pipeline', providers: ['*'], includeText: true } } },
        { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'context_read', arguments: { id: betaTaskId, includeText: true } } },
        { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'context_read', arguments: { id: secretboxTaskId, includeText: true } } },
        { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'context_read', arguments: { id: alphaCodexId, includeText: true } } },
        { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'context_query', arguments: { q: 'Deploy pipeline', project: betaProjectId, includeText: true } } },
        { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'context_bundle', arguments: { q: 'Deploy pipeline', includeText: true, maxBytes: 8000 } } },
        { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'context_query', arguments: { q: 'Deploy pipeline', project: secretboxProjAId, includeText: true } } },
      ]
    );

    // #2: unified recall across codex + claude ONLY inside projA (zero Beta, zero secretbox)
    const qAll = JSON.parse(responses[1].result.content[0].text);
    const providersFound = new Set(qAll.hits.map(h => h.node.provider));
    assert.deepEqual([...providersFound].sort(), ['claude', 'codex']);
    assert.ok(!JSON.stringify(qAll).includes('BETA_LEAK'));
    assert.ok(!JSON.stringify(qAll).includes('SECRETBOX_LEAK'));
    assert.ok(JSON.stringify(qAll).includes('ALPHA_CODEX'));
    assert.ok(JSON.stringify(qAll).includes('ALPHA_CLAUDE'));

    // #3: narrowing providers subset to ['claude'] only returns claude
    const qClaude = JSON.parse(responses[2].result.content[0].text);
    assert.ok(qClaude.hits.length > 0);
    assert.ok(qClaude.hits.every(h => h.node.provider === 'claude'));

    // #4: cross-project query attempt (proj URI) MUST be rejected
    assert.match(responses[3].error.message, /outside allowed projects/);

    // #5: widening provider outside trust-domains MUST be rejected
    assert.match(responses[4].error.message, /outside startup-bound/);

    // #6: provider=* MUST be rejected
    assert.match(responses[5].error.message, /Wildcard provider=\* is forbidden/);

    // #7 & #8: direct ID probes for projB and secretbox MUST be rejected
    assert.match(responses[6].error.message, /not found|unauthorized/);
    assert.match(responses[7].error.message, /not found|unauthorized/);

    // #9: valid ID inside allowed project + trust domain succeeds
    const readOk = JSON.parse(responses[8].result.content[0].text);
    assert.equal(readOk.id, alphaCodexId);

    // #10: cross-project query attempt via 64-hex Project B ID MUST also be rejected
    assert.match(responses[9].error.message, /outside allowed projects/);

    // #11: context_bundle respects both trust-domains and allowed-projects
    const bundle = JSON.parse(responses[10].result.content[0].text);
    assert.ok(bundle.evidence.length > 0);
    assert.ok(!JSON.stringify(bundle).includes('BETA_LEAK'));
    assert.ok(!JSON.stringify(bundle).includes('SECRETBOX_LEAK'));

    // #12: cross-provider project existence oracle blocked (secretbox:private Project ID with project_uri===projA MUST reject identically to projB)
    assert.match(responses[11].error.message, /outside allowed projects/);
  } finally {
    await tmp.close();
  }
});
