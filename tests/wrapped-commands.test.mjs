import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Studio } from '../packages/cli/lib/studio.mjs';
import { serve } from '../packages/cli/lib/server.mjs';
import { DEFAULT_WRAPPED_DIR } from '../packages/cli/lib/wrapped-bridge.mjs';

const previous = [{ name: '跑一下', count: 2 }];
const current = [
  { name: '继续', count: 2 },
  { name: '不要解释', count: 1 },
  { name: '再改一版', count: 1 }
];
const marker = 'PrivatePromptSentinel';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'wrapped-commands-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const codex = path.join(root, 'codex');
  const claude = path.join(root, 'claude');
  const timestamp = local => new Date(local).toISOString();
  async function write(dir, rows) {
    await fs.mkdir(dir);
    await fs.writeFile(path.join(dir, 'session.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  }
  // A single authorized conversation spans local midnight on New Year's Day.
  await write(codex, [
    { type: 'session_meta', timestamp: timestamp('2025-12-31T23:59:00'), payload: { id: 'spanning' } },
    ...[
      ['2025-12-31T23:59:01', '跑一下'],
      ['2025-12-31T23:59:59', '跑一下'],
      ['2026-01-01T00:00:00', '继续，继续！不要解释'],
      ['2026-01-01T00:01:00', '继续，再改一版'],
      ['2026-01-02T10:00:00', '看看' + '长'.repeat(120)],
      ['2026-01-03T10:00:00', '> 直接实现\n`为什么不行`'],
      ['2027-02-01T12:00:00', 'Unmatched fixture']
    ].map(([at, text]) => ({
      type: 'event_msg', timestamp: timestamp(at),
      payload: { type: 'user_message', message: text + ' ' + marker }
    }))
  ]);
  // Three extra inputs contribute to overall totals but must never win the chart.
  await write(claude, [1, 2, 3].map(i => ({
    type: 'user', sessionId: 'metadata', timestamp: timestamp('2026-04-01T12:00:0' + i),
    message: { role: 'user', content: '修复这个报错 ' + marker }
  })));
  const studio = new Studio({ home: path.join(root, 'index') });
  await studio.add(codex, { content: true });
  await studio.add(claude);
  await studio.scan();
  return { studio, codex, claude };
}

async function loopback(studio) {
  const { server, url } = await serve(studio, { wrappedDir: DEFAULT_WRAPPED_DIR });
  const { origin, hash } = new URL(url);
  return {
    close: () => new Promise(resolve => server.close(resolve)),
    preview: ref => fetch(new URL(ref, origin)),
    async post(endpoint, body, expected = 200) {
      const res = await fetch(origin + '/api/' + endpoint, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + hash.slice(1), 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      assert.equal(res.status, expected, data.error);
      assert.ok(!JSON.stringify(data).includes(marker), 'a prompt escaped through the API');
      return data;
    }
  };
}

function embedded(html) {
  const m = html.match(/globalThis\.WrappedExample\s*=\s*(\{[^<]*\});<\/script>/);
  assert.ok(m, 'the standalone viewer needs an embedded report');
  return JSON.parse(m[1]);
}

test('annual rankings use only opted-in, authorized, short inputs at their own local timestamps', async t => {
  const { studio } = await fixture(t);
  const off = await studio.report({ year: 2026 });
  assert.equal(off.commandRanking, undefined);
  assert.equal(off.commandInputs, 4);
  assert.ok(!JSON.stringify(off).includes(marker));
  await assert.rejects(studio.report({ year: 2026, includeCommands: 'true' }), /Invalid command/);

  const year = y => studio.report({ year: y, includeCommands: true });
  const a = await year(2025), b = await year(2026), c = await year(2027);
  assert.deepEqual(a.sessions, { n: 1, userInputs: 2 });
  assert.deepEqual(b.sessions, { n: 2, userInputs: 7 });
  assert.deepEqual([a.commandInputs, b.commandInputs, c.commandInputs], [2, 4, 1]);
  assert.deepEqual(a.commandRanking, previous);
  assert.deepEqual(b.commandRanking, current);
  assert.deepEqual(c.commandRanking, []);
  assert.ok(!JSON.stringify([a,b,c]).includes(marker));
});

test('HTTP export embeds only computed counts and distinguishes no matches from missing grants', async t => {
  const { studio } = await fixture(t);
  const api = await loopback(studio);
  try {
    const forged = [{ name: '直接实现', count: 3 }];
    const off = await api.post('wrapped/export', { year: 2026, commandRanking: forged });
    assert.equal(off.summary.metadataOnly, true);
    assert.equal(off.summary.commands, 0);
    assert.equal(embedded(off.html).insights.commandRanking, undefined);
    await api.post('wrapped/export', { year: 2026, includeCommands: 'true' }, 400);
    await api.post('wrapped/export', { year: 2024, includeCommands: true }, 400);
    for (const [year, expected] of [[2025, previous], [2026, current], [2027, []]]) {
      const result = await api.post('wrapped/export', { year, includeCommands: true, commandRanking: forged });
      assert.equal(result.summary.metadataOnly, false);
      assert.equal(result.summary.commands, expected.length);
      const payload = embedded(result.html);
      assert.equal(payload.year, year);
      assert.equal(payload.metadataOnly, false);
      assert.deepEqual(payload.insights.commandRanking, expected);
      assert.ok(result.html.includes('WrappedLanguages'), 'language renderer missing');
      const preview = await api.preview(result.previewUrl);
      assert.equal(preview.status, 200);
      const html = await preview.text();
      assert.ok(!html.includes(marker));
      assert.deepEqual(embedded(html).insights.commandRanking, expected);
    }
  } finally { await api.close(); }
});

test('revoking text access invalidates cached previews and a metadata scan cannot restore the chart', async t => {
  const { studio, codex } = await fixture(t);
  const api = await loopback(studio);
  const request = { year: 2026, includeCommands: true };
  try {
    const result = await api.post('wrapped/export', request);
    assert.deepEqual(embedded(result.html).insights.commandRanking, current);
    await api.post('source/remove', { root: codex });
    const revoked = await api.preview(result.previewUrl);
    assert.equal(revoked.status, 404);
    await revoked.text();
    await api.post('wrapped/export', request, 400);
    await api.post('scan', {});
    const metadata = await studio.report(request);
    assert.deepEqual(metadata.sessions, { n: 1, userInputs: 3 });
    assert.equal(metadata.commandInputs, 0);
    assert.equal(metadata.commandRanking, undefined);
    await api.post('wrapped/export', request, 400);
    const off = await api.post('wrapped/export', { year: 2026 });
    assert.equal(off.summary.metadataOnly, true);
    assert.equal(embedded(off.html).insights.commandRanking, undefined);
  } finally { await api.close(); }
});

test('revocation by a separate CLI process invalidates the running server’s command preview', async t => {
  const { studio, codex } = await fixture(t);
  const api = await loopback(studio);
  try {
    const result = await api.post('wrapped/export', { year: 2026, includeCommands: true });
    assert.deepEqual(embedded(result.html).insights.commandRanking, current);
    const cli = fileURLToPath(new URL('../packages/cli/bin/contextstudio.mjs', import.meta.url));
    await promisify(execFile)(process.execPath, [cli, '--home', studio.home, 'source', 'remove', codex]);
    const revoked = await api.preview(result.previewUrl);
    await revoked.text();
    assert.equal(revoked.status, 404);
  } finally { await api.close(); }
});

test('Wrapped counts a repeated long template once but distinct short turns separately', async t => {
  const { studio, codex } = await fixture(t);
  // Wrapped v2.4.0 de-duplicates long templates before stripping the fenced block.
  const template = '继续\n```\n' + 'x'.repeat(162) + '\n```';
  const rows = [
    { type: 'session_meta', timestamp: '2028-02-01T12:00:00Z', payload: { id: 'templates' } },
    ...[template, template, '跑一下', '跑一下'].map((message, i) => ({
      type: 'event_msg', timestamp: '2028-02-01T12:00:0' + (i + 1) + 'Z',
      payload: { type: 'user_message', message }
    }))
  ];
  await fs.writeFile(path.join(codex, 'templates.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  await studio.scan();
  const report = await studio.report({ year: 2028, includeCommands: true });
  assert.equal(report.sessions.userInputs, 4);
  assert.deepEqual(report.commandRanking, [{ name: '跑一下', count: 2 }, { name: '继续', count: 1 }]);
});
