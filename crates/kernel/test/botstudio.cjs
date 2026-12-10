'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

// Pass two independently installed client directories and a Bot Studio source checkout.
async function check(appA, appB, botStudio) {
  const hostRequire = createRequire(path.resolve(appB, 'package.json'));
  const { LocalDiscoveryHost } = require(path.resolve(botStudio, 'src/local-discovery-host.js'));
  const { createHistoryReader } = hostRequire('contextstudio-kernel/botstudio');
  const first = createRequire(path.resolve(appA, 'package.json'))('contextstudio-kernel');
  const second = hostRequire('contextstudio-kernel');
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'kernel-consumers-'));
  try {
    const logs = path.join(base, 'logs');
    const project = path.join(base, 'projects', 'reference-app');
    const cache = path.join(base, 'cache');
    await fs.mkdir(logs);
    await fs.mkdir(project, { recursive: true });
    await fs.writeFile(path.join(project, 'package.json'), JSON.stringify({ name: 'kernel-discovery-example' }));
    const record = (type, payload) => JSON.stringify({ type, payload, timestamp: '2026-01-01T12:00:00Z' });
    const lines = [
      record('session_meta', { id: 'sample-codex', cwd: project }),
      record('event_msg', { type: 'user_message', message: 'synthetic human utterance' })
    ];
    await fs.writeFile(path.join(logs, 'sample.jsonl'), lines.join('\n') + '\n');
    await fs.writeFile(path.join(logs, 'second.jsonl'), JSON.stringify({ type: 'user', sessionId: 'sample-claude',
      cwd: project, message: { role: 'user', content: 'second synthetic utterance' } }) + '\n');
    const req = { roots: [logs], cacheDir: cache };
    const all = await first.scan({ ...req, reports: ['discovery', 'personal', 'wrapped', 'profile', 'roles'] });
    assert.equal(all.sessions[0].inputs[0].text, 'synthetic human utterance');
    const again = await second.scan(req);
    assert.equal(again.stats.filesReused, 2);
    assert.equal(again.stats.bytesRead, 0);
    assert.equal(again.snapshot, all.snapshot);
    assert.equal(again.sessions[0].inputs, undefined);
    const stateDir = path.join(base, 'bot-state');
    const scope = { spaceId: 'personal', scopeRevision: 1 };
    const grants = { revision: 1, sources: [{ id: 'sample-source', root: logs, runtime: 'codex' },
      { id: 'second-source', root: logs, runtime: 'claude' }],
      projectRoots: [path.dirname(project)] };
    const getGrants = async requested => requested?.spaceId === scope.spaceId ? grants : null;
    const reader = createHistoryReader({ cacheDir: cache, getGrants });
    assert.deepEqual(await reader({ scope, explicitHistory: false }), []);
    assert.deepEqual(await reader({ scope: { spaceId: 'other' }, explicitHistory: true }), []);
    const directories = await reader({ scope, explicitHistory: true });
    assert.equal(directories.length, 1);
    assert.equal(directories[0].canonicalPath, await fs.realpath(project));
    assert.equal(directories[0].threadCount, 2);
    assert.equal(directories[0].sourceIds.length, 2);
    let revision = 0;
    const revoked = createHistoryReader({ cacheDir: cache, getGrants: () => ({ ...grants, revision: ++revision }) });
    assert.deepEqual(await revoked({ scope, explicitHistory: true }), []);
    const host = new LocalDiscoveryHost({ dir: stateDir, homedir: base, sharedPoolDir: path.join(base, 'empty-pool'),
      discoverBotSources: false, agentHomes: [], metadataSources: [], authorize: s => s.spaceId === scope.spaceId,
      getBots: () => [], agentHistoryReader: reader });
    try {
      const workspace = { selection: () => ({ bots: [] }), repository: { listEntities: () => [], queryRelations: () => [] } };
      const result = await host.discoverHistory(scope, workspace);
      assert.ok(result.inventory.projects.some(p => p.name === 'kernel-discovery-example'));
      assert.equal(result.inventory.historySummary.sessionCount, 2);
      assert.equal(result.overviewReport.available, true);
      const html = await fs.readFile(result.overviewReport.path, 'utf8');
      assert.ok(html.includes('kernel-discovery-example'));
      assert.ok(!html.includes('synthetic human utterance'));
      console.log(JSON.stringify({ scope: 'synthetic fixture / original LocalDiscoveryHost discoverHistory',
        found: result.inventory.projects.length, sessions: result.inventory.historySummary.sessionCount,
        renderedBytes: Buffer.byteLength(html), sharedSnapshot: again.snapshot === all.snapshot,
        warmReadBytes: again.stats.bytesRead, privateTextInDiscovery: false }, null, 2));
    } finally {
      if (typeof host.dispose === 'function') host.dispose();
    }
  } finally {
    await fs.rm(base, { recursive: true, force: true });
  }
}

if (process.argv.length !== 5) throw new Error('Usage: node test/botstudio.cjs INSTALLED_APP_A INSTALLED_APP_B BOT_STUDIO_SOURCE');
check(...process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
