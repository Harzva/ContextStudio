import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { Studio } from '../packages/cli/lib/studio.mjs';
import { identity } from '../packages/cli/lib/context-protocol.mjs';
import { normalizeProjectUri, normalizeRootUri } from '../packages/cli/lib/project-uri.mjs';

const require = createRequire(import.meta.url);
const kernel = require('contextstudio-kernel');
const BIN = fileURLToPath(new URL('../packages/cli/bin/contextstudio.mjs', import.meta.url));

async function makeTempDir(prefix) {
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), prefix));
  return { dir, close: () => fs.rm(dir, { recursive: true, force: true }) };
}

function runMcpCli(home, extraArgs, requests) {
  const input = requests.map(r => JSON.stringify(r)).join('\n') + '\n';
  const raw = execFileSync(process.execPath, [BIN, '--home', home, 'mcp', ...extraArgs], {
    input,
    encoding: 'utf8',
  });
  return raw.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
}

async function createSyntheticSpiderFixture(rootDir) {
  const areaDir = path.join(rootDir, 'CoreWorkspace');
  const botStudioDir = path.join(areaDir, 'BotStudio');
  const botDocsDir = path.join(botStudioDir, 'docs');
  const ctxStudioDir = path.join(areaDir, 'ContextStudio');
  const ctxResearchDir = path.join(ctxStudioDir, 'research');
  await fs.mkdir(botDocsDir, { recursive: true });
  await fs.mkdir(ctxResearchDir, { recursive: true });

  const dirs = {
    area1: { id: 'area1', folder: 'CoreWorkspace', path: areaDir, parent_id: null, area: 'Core Workspace', role: 'area' },
    projBot: { id: 'projBot', folder: 'BotStudio', path: botStudioDir, parent_id: 'area1', area: 'Core Workspace', role: 'project' },
    docsBot: { id: 'docsBot', folder: 'docs', path: botDocsDir, parent_id: 'projBot', area: 'Core Workspace', role: 'documentation' },
    projCtx: { id: 'projCtx', folder: 'ContextStudio', path: ctxStudioDir, parent_id: 'area1', area: 'Core Workspace', role: 'project_or_workspace_candidate' },
    kbCtx: { id: 'kbCtx', folder: 'research', path: ctxResearchDir, parent_id: 'projCtx', area: 'Core Workspace', role: 'knowledge_candidate' },
  };
  for (let i = 0; i < 40; i += 1) {
    dirs[`noise_${i}`] = {
      id: `noise_${i}`,
      folder: `unclassified-noise-${i}`,
      path: path.join(areaDir, `unclassified-noise-${i}`),
      parent_id: 'area1',
      role: 'unclassified',
    };
  }

  const foldermapPath = path.join(rootDir, 'foldermap.json');
  await fs.writeFile(foldermapPath, JSON.stringify({
    schema: 'spider-folder-discovery-v0',
    dirs,
    edges: {},
    runs: [{ id: '2026-12-13T12:40:32+00:00:2171', mode: 'guarded-folder-expansion' }],
  }), { mode: 0o600 });

  return { areaDir, botStudioDir, botDocsDir, ctxStudioDir, ctxResearchDir, foldermapPath };
}

test('Unified stdio MCP (--trust-domains spider:foldermap,local:personal) returns joint L1+L2 recall, traverses Spider edges, narrows providers, and fails closed on adversarial probes', async () => {
  const tmp = await makeTempDir('ctx-mcp-spider-unified-');
  try {
    const fx = await createSyntheticSpiderFixture(tmp.dir);
    const home = path.join(tmp.dir, 'state');

    // 1. Import Spider foldermap via CLI twice to verify idempotency and 0700 home creation
    const imp1 = JSON.parse(execFileSync(
      process.execPath,
      [BIN, '--home', home, 'spider', 'import', fx.foldermapPath, '--grant', '--no-git'],
      { encoding: 'utf8' }
    ));
    assert.equal(imp1.duplicate, false);
    assert.equal(imp1.nodes, 5);
    assert.equal(imp1.edges, 4);
    assert.equal(imp1.stats.filteredUnclassified, 40);

    const imp2 = JSON.parse(execFileSync(
      process.execPath,
      [BIN, '--home', home, 'spider', 'import', fx.foldermapPath, '--grant', '--no-git'],
      { encoding: 'utf8' }
    ));
    assert.equal(imp2.duplicate, true);

    const homeStat = await fs.lstat(home);
    assert.ok(homeStat.isDirectory() && !homeStat.isSymbolicLink());
    // Windows access control is checked by the two-account ACL workflow.
    if (process.platform !== 'win32') assert.equal(homeStat.mode & 0o077, 0);

    // 2. Add a real local:personal session for BotStudio + an unauthorized secretbox:private provider
    const logsDir = path.join(tmp.dir, 'codex-logs');
    await fs.mkdir(logsDir, { recursive: true });
    await fs.writeFile(path.join(logsDir, 'botstudio-session.jsonl'), [
      JSON.stringify({ type: 'session_meta', timestamp: '2026-12-13T13:00:00Z', payload: { id: 'sess-bot-1', cwd: fx.botStudioDir } }),
      JSON.stringify({ type: 'event_msg', timestamp: '2026-12-13T13:00:01Z', payload: { type: 'user_message', message: 'BotStudio local evidence SECRET_BODY_TEXT' } }),
      JSON.stringify({ type: 'response_item', timestamp: '2026-12-13T13:00:02Z', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }] } }),
    ].join('\n') + '\n');

    const studio = new Studio({ home, kernel });
    await studio.add(logsDir, { content: true });
    await studio.scan();

    await studio.providerGrant({ provider: 'secretbox', scope: 'private', scopeRevision: 1, content: false });
    await studio.providerImport({
      schema: 'context.batch/1',
      provider: 'secretbox',
      scope: 'private',
      scopeRevision: 1,
      sequence: 1,
      mode: 'snapshot',
      nodes: [
        { kind: 'Project', id: 'sec-bot', title: 'BotStudio SECRETBOX_LEAK' },
      ],
      edges: [],
    });

    const botProjUri = normalizeProjectUri(fx.botStudioDir, { git: false }).projectUri;
    const areaRootUri = normalizeRootUri(fx.areaDir);
    const botDocsUri = normalizeRootUri(fx.botDocsDir);
    const spiderBotProjectId = identity('spider', 'foldermap', { kind: 'Project', id: botProjUri });
    const spiderAreaRootId = identity('spider', 'foldermap', { kind: 'Root', id: areaRootUri });
    const spiderBotDocsId = identity('spider', 'foldermap', { kind: 'Knowledge', id: botDocsUri });
    const secretboxNodeId = identity('secretbox', 'private', { kind: 'Project', id: 'sec-bot' });

    // 3. Drive live stdio JSON-RPC against ONE unified MCP server (metadata-only, no --allow-text)
    const responses = runMcpCli(
      home,
      ['--trust-domains', 'spider:foldermap,local:personal'],
      [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'context_search', arguments: { q: 'BotStudio' } } },
        { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'context_search', arguments: { q: 'BotStudio', providers: ['spider'] } } },
        { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'context_search', arguments: { q: 'BotStudio', providers: ['local'] } } },
        { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'context_search', arguments: { q: 'BotStudio', kinds: ['Project'] } } },
        { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'context_graph', arguments: { id: spiderBotProjectId, depth: 2 } } },
        { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'context_read', arguments: { id: spiderBotProjectId } } },
        { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'context_bundle', arguments: { q: 'BotStudio', maxBytes: 8000 } } },
        // Adversarial fail-closed probes
        { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'context_search', arguments: { q: 'BotStudio', provider: '*' } } },
        { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'context_search', arguments: { q: 'BotStudio', providers: ['*'] } } },
        { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'context_search', arguments: { q: 'BotStudio', scope: 'private' } } },
        { jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'context_search', arguments: { q: 'BotStudio', providers: ['secretbox'] } } },
        { jsonrpc: '2.0', id: 14, method: 'tools/call', params: { name: 'context_search', arguments: { q: 'BotStudio', includeText: true } } },
        { jsonrpc: '2.0', id: 15, method: 'tools/call', params: { name: 'context_read', arguments: { id: secretboxNodeId } } },
        { jsonrpc: '2.0', id: 16, method: 'tools/call', params: { name: 'context_graph', arguments: { id: secretboxNodeId, depth: 1 } } },
      ]
    );

    // #1 initialize
    assert.equal(responses[0].result.serverInfo.name, 'contextstudio');

    // #2 tools/list exposes unified context_search + context_query + context_read + context_graph + context_bundle + context_directives + context_mental_model
    const toolNames = responses[1].result.tools.map(t => t.name).sort();
    assert.deepEqual(toolNames, ['context_bundle', 'context_directives', 'context_graph', 'context_mental_model', 'context_query', 'context_read', 'context_search']);

    // #3 Unified context_search returns BOTH spider:foldermap AND local:personal in ONE call
    const joint = JSON.parse(responses[2].result.content[0].text);
    const jointProviders = new Set(joint.hits.map(h => h.node.provider));
    assert.deepEqual([...jointProviders].sort(), ['local', 'spider']);
    const jointKinds = new Set(joint.hits.map(h => h.node.kind));
    assert.ok(jointKinds.has('Project'));
    assert.ok(jointKinds.has('Session'));
    assert.ok(jointKinds.has('Knowledge'));
    assert.ok(!JSON.stringify(joint).includes('SECRETBOX_LEAK'));
    assert.ok(!JSON.stringify(joint).includes('SECRET_BODY_TEXT'));
    assert.ok(!JSON.stringify(joint).includes('unclassified-noise-'));

    // #4 Narrowing providers: ['spider'] returns ONLY Spider anchors
    const spiderOnly = JSON.parse(responses[3].result.content[0].text);
    assert.ok(spiderOnly.hits.length >= 2);
    assert.ok(spiderOnly.hits.every(h => h.node.provider === 'spider' && h.node.scope === 'foldermap'));

    // #5 Narrowing providers: ['local'] returns ONLY local:personal nodes
    const localOnly = JSON.parse(responses[4].result.content[0].text);
    assert.ok(localOnly.hits.length >= 2);
    assert.ok(localOnly.hits.every(h => h.node.provider === 'local' && h.node.scope === 'personal'));

    // #6 kinds filter works cleanly
    const projectsOnly = JSON.parse(responses[5].result.content[0].text);
    assert.ok(projectsOnly.hits.length >= 2);
    assert.ok(projectsOnly.hits.every(h => h.node.kind === 'Project'));

    // #7 context_graph traverses Spider physical parent/child anchor edges cleanly
    const graph = JSON.parse(responses[6].result.content[0].text);
    const graphNodeIds = new Set(graph.nodes.map(n => n.id));
    assert.ok(graphNodeIds.has(spiderBotProjectId));
    assert.ok(graphNodeIds.has(spiderAreaRootId));
    assert.ok(graphNodeIds.has(spiderBotDocsId));
    const rels = new Set(graph.edges.map(e => e.relation));
    assert.ok(rels.has('project_binds_root'));
    assert.ok(rels.has('knowledge_about_project'));

    // #8 context_read resolves verified Spider anchor metadata
    const readNode = JSON.parse(responses[7].result.content[0].text);
    assert.equal(readNode.id, spiderBotProjectId);
    assert.equal(readNode.provider, 'spider');
    assert.equal(readNode.projectUri, botProjUri);

    // #9 context_bundle succeeds without leaking unauthorized scope
    const bundle = JSON.parse(responses[8].result.content[0].text);
    assert.ok(bundle.evidence.length > 0);
    assert.ok(!JSON.stringify(bundle).includes('SECRETBOX_LEAK'));

    // #10-#16 Adversarial probes MUST all fail closed
    assert.match(responses[9].error.message, /Wildcard provider=\* or scope=\* is forbidden/);
    assert.match(responses[10].error.message, /Wildcard provider=\* is forbidden/);
    assert.match(responses[11].error.message, /Scope override via provider\/scope argument is forbidden/);
    assert.match(responses[12].error.message, /outside startup-bound trust domains/);
    assert.match(responses[13].error.message, /without --allow-text/);
    assert.match(responses[14].error.message, /not found|unauthorized/);
    assert.match(responses[15].error.message, /not found|unauthorized/);
  } finally {
    await tmp.close();
  }
});

test('Unified stdio MCP with --allowed-projects pins Spider + external context recall to a single repo and blocks cross-project probes', async () => {
  const tmp = await makeTempDir('ctx-mcp-spider-pinned-');
  try {
    const fx = await createSyntheticSpiderFixture(tmp.dir);
    const home = path.join(tmp.dir, 'state');

    execFileSync(
      process.execPath,
      [BIN, '--home', home, 'spider', 'import', fx.foldermapPath, '--grant', '--no-git'],
      { encoding: 'utf8' }
    );

    const botProjUri = normalizeProjectUri(fx.botStudioDir, { git: false }).projectUri;
    const ctxProjUri = normalizeProjectUri(fx.ctxStudioDir, { git: false }).projectUri;
    const spiderBotProjectId = identity('spider', 'foldermap', { kind: 'Project', id: botProjUri });
    const spiderCtxProjectId = identity('spider', 'foldermap', { kind: 'Project', id: ctxProjUri });

    const studio = new Studio({ home });
    await studio.providerGrant({ provider: 'codex', scope: 'work', scopeRevision: 1, content: false });
    await studio.providerImport({
      schema: 'context.batch/1',
      provider: 'codex',
      scope: 'work',
      scopeRevision: 1,
      sequence: 1,
      mode: 'snapshot',
      nodes: [
        { kind: 'Project', id: 'bot-p', title: 'BotStudio', project_uri: botProjUri },
        { kind: 'Task', id: 'bot-t', title: 'BotStudio docs sync task', projectId: 'bot-p', project_uri: botProjUri, outcome: 'exit_0' },
        { kind: 'Project', id: 'ctx-p', title: 'ContextStudio', project_uri: ctxProjUri },
        { kind: 'Task', id: 'ctx-t', title: 'ContextStudio docs sync task LEAK_OTHER_PROJECT', projectId: 'ctx-p', project_uri: ctxProjUri },
      ],
      edges: [
        { from: { kind: 'Task', id: 'bot-t' }, to: { kind: 'Project', id: 'bot-p' }, relation: 'task_in_project', provenance: 'source-record' },
      ],
    });

    const responses = runMcpCli(
      home,
      ['--trust-domains', 'spider:foldermap,codex:work', '--allowed-projects', botProjUri],
      [
        { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'context_search', arguments: { q: 'docs' } } },
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'context_graph', arguments: { id: spiderBotProjectId, depth: 2 } } },
        { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'context_search', arguments: { q: 'ContextStudio', project: ctxProjUri } } },
        { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'context_read', arguments: { id: spiderCtxProjectId } } },
      ]
    );

    // #1 Unified recall returns BOTH spider:foldermap AND codex:work ONLY for BotStudio
    const pinnedSearch = JSON.parse(responses[0].result.content[0].text);
    const pinnedProviders = new Set(pinnedSearch.hits.map(h => h.node.provider));
    assert.deepEqual([...pinnedProviders].sort(), ['codex', 'spider']);
    assert.ok(pinnedSearch.hits.every(h => h.node.projectUri === botProjUri));
    assert.ok(!JSON.stringify(pinnedSearch).includes('LEAK_OTHER_PROJECT'));

    // #2 Graph traversal stays strictly inside BotStudio (no sibling ContextStudio leak through Root)
    const pinnedGraph = JSON.parse(responses[1].result.content[0].text);
    assert.ok(pinnedGraph.nodes.some(n => n.id === spiderBotProjectId));
    assert.ok(pinnedGraph.nodes.some(n => n.kind === 'Knowledge' && n.title.includes('BotStudio/docs')));
    assert.ok(!pinnedGraph.nodes.some(n => n.id === spiderCtxProjectId));

    // #3 Cross-project URI probe fails closed
    assert.match(responses[2].error.message, /outside allowed projects/);

    // #4 Cross-project direct node ID read fails closed
    assert.match(responses[3].error.message, /not found|unauthorized/);
  } finally {
    await tmp.close();
  }
});
