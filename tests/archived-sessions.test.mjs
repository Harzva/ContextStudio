import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { serve } from '../packages/cli/lib/server.mjs';
import { Studio } from '../packages/cli/lib/studio.mjs';
import { DEFAULT_WRAPPED_DIR } from '../packages/cli/lib/wrapped-bridge.mjs';

const cli = fileURLToPath(new URL('../packages/cli/bin/contextstudio.mjs', import.meta.url));
const marker = 'ArchivePromptSentinel';

// One single-segment Zstandard frame with a raw final block. This exercises
// the native decoder even on Node 22.13, without a compressor or shell tool.
function zstd(text) {
  const body = Buffer.from(text);
  assert.ok(body.length < 128 * 1024);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0xfd2fb528);
  header[4] = 0xa0; // four-byte content size, no dictionary or checksum
  header.writeUInt32LE(body.length, 5);
  header.writeUIntLE((body.length << 3) | 1, 9, 3);
  return Buffer.concat([header, body]);
}

function session(last = '继续') {
  const iso = value => new Date(value).toISOString();
  const rows = [
    { type: 'session_meta', timestamp: iso('2025-12-31T23:59:57'), payload: { id: 'archive-fixture', cwd: '/synthetic/demo' } },
    ...[
      ['2025-12-31T23:59:59', '跑一下'],
      ['2026-01-01T00:00:00', '继续'],
      ['2026-01-03T10:02:00', last],
    ].map(([at, command]) => ({
      type: 'event_msg', timestamp: iso(at),
      payload: { type: 'user_message', message: command + ' ' + marker }
    }))
  ];
  return rows.map(row => JSON.stringify(row)).join('\n') + '\n';
}

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'studio-archive-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const codex = path.join(root, '.codex');
  const archive = path.join(codex, 'archived_sessions');
  await fs.mkdir(archive, { recursive: true });
  const plain = path.join(archive, 'rollout-a.jsonl');
  const compressed = plain + '.zst';
  await fs.writeFile(compressed, zstd(session()));
  const studio = new Studio({ home: path.join(root, 'state') });
  return { root, codex, archive, plain, compressed, studio };
}

test('CLI lists active and archived Codex folders independently without granting access', async t => {
  const { root, codex, archive, studio } = await fixture(t);
  const active = path.join(codex, 'sessions');
  const claude = path.join(root, '.claude', 'projects');
  await fs.mkdir(active);
  await fs.mkdir(claude, { recursive: true });
  async function candidates(customHome = '') {
    const { stdout } = await promisify(execFile)(process.execPath, [cli, '--home', studio.home, 'sources'], {
      env: { ...process.env, HOME: root, USERPROFILE: root, CODEX_HOME: customHome }
    });
    return JSON.parse(stdout);
  }
  assert.deepEqual(await candidates(), [
    { label: 'Codex', path: active },
    { label: 'Codex Archive', path: archive },
    { label: 'Claude Code', path: claude }
  ]);
  const custom = path.join(root, 'custom');
  const archivedOnly = path.join(custom, 'archived_sessions');
  await fs.mkdir(archivedOnly, { recursive: true });
  assert.deepEqual((await candidates(custom)).map(row => row.path), [archivedOnly, claude]);
  await fs.symlink(archivedOnly, path.join(custom, 'sessions'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.deepEqual((await candidates(custom)).map(row => row.path), [archivedOnly, claude]);
  await assert.rejects(fs.stat(studio.home), { code: 'ENOENT' });
  assert.deepEqual((await studio.status()).sources, []);
});

test('native archive scan → annual report → offline HTML preserves calendar and text grants', async t => {
  const { archive, studio } = await fixture(t);
  await studio.add(archive);
  const metadata = await studio.scan();
  assert.equal(metadata.sessions, 1);
  assert.equal(metadata.inputs, 0);
  assert.equal((await studio.report({ year: 2026, includeCommands: true })).commandInputs, 0);
  await studio.add(archive, { content: true });
  const indexed = await studio.scan();
  assert.deepEqual([indexed.sessions, indexed.inputs], [1, 3]);
  const { server, url } = await serve(studio, { wrappedDir: DEFAULT_WRAPPED_DIR });
  const { origin, hash } = new URL(url);
  try {
    for (const [year, name, count] of [[2025, '跑一下', 1], [2026, '继续', 2]]) {
      const ranking = [{ name, count }];
      const options = { year, includeCommands: true };
      const report = await studio.report(options);
      assert.deepEqual(report.sessions, { n: 1, userInputs: count });
      assert.equal(report.commandInputs, count);
      assert.deepEqual(report.commandRanking, ranking);
      const res = await fetch(origin + '/api/wrapped/export', {
        method: 'POST', headers: { Authorization: 'Bearer ' + hash.slice(1), 'Content-Type': 'application/json' },
        body: JSON.stringify(options)
      });
      assert.equal(res.status, 200);
      const { html } = await res.json();
      assert.ok(!html.includes(marker), 'raw archive text leaked into the report');
      const payload = html.match(/globalThis\.WrappedExample\s*=\s*(\{[^<]*\});<\/script>/);
      assert.ok(payload);
      const data = JSON.parse(payload[1]);
      assert.deepEqual([data.year, data.sessions, data.total, data.days], [year, 1, count, count]);
      assert.deepEqual(data.insights.commandRanking, ranking);
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
  assert.deepEqual(await fs.readdir(archive), ['rollout-a.jsonl.zst']);
});

test('plain and compressed twins count once, prefer plain and reconcile delta on either switch', async t => {
  const { studio, archive, plain, compressed } = await fixture(t);
  await studio.add(archive, { content: true });
  const annual = () => studio.report({ year: 2026, includeCommands: true });
  const first = await studio.scan();
  assert.deepEqual([first.sessions, first.inputs], [1, 3]);
  const baseline = await annual();
  const warm = await studio.scan();
  assert.equal(warm.projection.changedSessions, 0);
  assert.equal(warm.stats[0].bytesRead, 0);

  await fs.writeFile(plain, session());
  const switched = await studio.scan();
  assert.equal(switched.projection.mode, 'delta');
  assert.deepEqual([switched.sessions, switched.inputs], [1, 3]);
  assert.deepEqual(await annual(), baseline);
  await fs.writeFile(compressed, zstd(session('不要解释')));
  await studio.scan();
  assert.deepEqual(await annual(), baseline);

  await fs.unlink(plain);
  const restored = await studio.scan();
  assert.equal(restored.projection.mode, 'delta');
  assert.deepEqual([restored.sessions, restored.inputs], [1, 3]);
  const updated = await annual();
  assert.deepEqual(updated.commandRanking, [{ name: '继续', count: 1 }, { name: '不要解释', count: 1 }]);
  assert.equal((await studio.query(marker, { includeText: true })).inputs.length, 3);
  await studio.scan({ full: true });
  assert.deepEqual(await annual(), updated);
});

test('truncated Zstandard data leaves the previous snapshot and search results intact and can be repaired', async t => {
  const { studio, archive, compressed } = await fixture(t);
  await studio.add(archive, { content: true });
  const scan = () => studio.scan({ verify: 'digest' });
  const snapshot = async () => ({
    report: await studio.report({ year: 2026, includeCommands: true }),
    hits: (await studio.query(marker, { includeText: true })).inputs.map(i => i.id)
  });
  await scan();
  const before = await snapshot();
  assert.equal(before.hits.length, 3);
  const next = zstd(session('不要解释'));
  await fs.writeFile(compressed, next.subarray(0, -5));
  await assert.rejects(scan(), /Zstandard/i);
  assert.deepEqual(await snapshot(), before);

  await fs.writeFile(compressed, next);
  const repaired = await scan();
  assert.deepEqual([repaired.sessions, repaired.inputs], [1, 3]);
  const after = await snapshot();
  assert.notDeepEqual(after.report.commandRanking, before.report.commandRanking);
  assert.equal(after.hits.length, 3);
});
