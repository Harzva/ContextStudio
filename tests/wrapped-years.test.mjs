import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Studio } from '../packages/cli/lib/studio.mjs';
import { serve } from '../packages/cli/lib/server.mjs';

// One project spans both years. Session counts and input counts differ on purpose.
async function indexedStudio(t) {
  const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'wrapped-years-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const logs = path.join(root, 'logs');
  await fs.mkdir(logs);
  for (const [id, date, project, inputs, source] of [
    ['a', '2025-03-11', 'orchid-old', 1, 'claude'],
    ['b', '2025-12-19', 'orchid-old', 2, 'claude'],
    ['c', '2025-12-31', 'orchid-shared', 1, 'claude'],
    ['d', '2026-01-01', 'orchid-new', 2, 'codex'],
    ['e', '2026-03-11', 'orchid-shared', 3, 'codex']
  ]) {
    const cwd = '/synthetic/' + project;
    const localTime = second => new Date(date + 'T10:00:0' + second).toISOString();
    const rows = [];
    if (source === 'codex') {
      rows.push({ type: 'session_meta', timestamp: localTime(0), payload: { id, cwd } });
    }
    for (let i = 1; i <= inputs; i++) {
      const timestamp = localTime(i);
      const content = 'PrivateYearPrompt ' + id + ' ' + i;
      rows.push(source === 'claude'
        ? { type: 'user', sessionId: id, timestamp, cwd, message: { role: 'user', content } }
        : { type: 'event_msg', timestamp, payload: { type: 'user_message', message: content } });
    }
    await fs.writeFile(path.join(logs, id + '.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  }
  const studio = new Studio({ home: path.join(root, 'state') });
  await studio.add(logs, { content: true });
  await studio.scan();
  // Prove prompts were indexed so a missing text grant cannot mask an export leak.
  assert.equal((await studio.query('PrivateYearPrompt', { includeText: true })).inputs.length, 9);
  return studio;
}

function counts(rows, key) {
  return rows.map(row => [row[key], row.sessions, row.userInputs]).sort();
}

test('year-scoped reports isolate sessions, inputs, sources, projects and calendar months', async t => {
  const studio = await indexedStudio(t);
  const current = await studio.report({ year: 2026 });
  assert.deepEqual({ ...current.sessions }, { n: 2, userInputs: 5 });
  assert.deepEqual(counts(current.sources, 'source'), [['codex', 2, 5]]);
  assert.deepEqual(current.projectDistribution,[0,2,0,0]);
  assert.deepEqual(counts(current.projects, 'project'), [['orchid-new', 1, 2], ['orchid-shared', 1, 3]]);
  assert.deepEqual(current.months.map(m => [m.month, m.sessions]), [['2026-01', 1], ['2026-03', 1]]);

  const previous = await studio.report({ year: 2025 });
  assert.deepEqual({ ...previous.sessions }, { n: 3, userInputs: 4 });
  assert.deepEqual(counts(previous.sources, 'source'), [['claude', 3, 4]]);
  assert.deepEqual(previous.projectDistribution,[1,1,0,0]);
  assert.deepEqual(counts(previous.projects, 'project'), [['orchid-old', 2, 3], ['orchid-shared', 1, 1]]);
  assert.deepEqual(previous.months.map(m => [m.month, m.sessions]), [['2025-03', 1], ['2025-12', 2]]);
  assert.deepEqual({ ...(await studio.report()).sessions }, { n: 5, userInputs: 9 });
});

test('a year absent from the index returns zeros and no breakdowns', async t => {
  const studio = await indexedStudio(t);
  const empty = await studio.report({ year: 2024 });
  assert.deepEqual({ ...empty.sessions }, { n: 0, userInputs: 0 });
  for (const field of ['sources', 'projects', 'months']) assert.deepEqual(empty[field], []);
});

test('Wrapped HTTP export contains only the requested year and never includes indexed prompt text', async t => {
  const studio = await indexedStudio(t);
  const { server, url } = await serve(studio);
  const { origin, hash } = new URL(url);
  try {
    for (const [request, year, sessions, total, included, excluded] of [
      [{ year: 2026 }, 2026, 2, 5, 'orchid-new', 'orchid-old'],
      [{ year: 2025 }, 2025, 3, 4, 'orchid-old', 'orchid-new'],
      [{}, 2026, 2, 5, 'orchid-new', 'orchid-old']
    ]) {
      const res = await fetch(origin + '/api/wrapped/export', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + hash.slice(1), 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...request, theme: 'toybox' })
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.summary.year, year);
      assert.equal(data.summary.sessions, sessions);
      assert.equal(data.summary.total, total);
      assert.equal(data.summary.tools, 1);
      assert.equal(data.summary.projects, 2);
      assert.equal(data.summary.metadataOnly, true);
      const embedded = data.html.match(/globalThis\.WrappedExample\s*=\s*(\{[^<]*\});<\/script>/);
      assert.ok(embedded, 'missing annual report payload in the read-only HTML');
      const report = JSON.parse(embedded[1]);
      assert.deepEqual([report.year, report.sessions, report.total], [year, sessions, total]);
      assert.deepEqual(report.tools, [{ name: year === 2026 ? 'Codex' : 'Claude Code', count: total }]);
      assert.ok(data.html.includes(included), 'the selected project is missing from the export');
      assert.ok(!data.html.includes(excluded), 'another year’s project was included in the export');
      assert.ok(!JSON.stringify(data).includes('PrivateYearPrompt'), 'raw prompt leaked into the response');
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('metadata-only sessions crossing New Year are not guessed and leap day uses local time', async t => {
  const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'annual-dates-'));
  t.after(() => fs.rm(root, {recursive:true,force:true}));
  const dir = path.join(root,'logs');
  await fs.mkdir(dir);
  for (const [id,dates] of [
    ['cross',['2023-12-31T23:59:00','2024-01-01T00:00:00']],
    ['leap',['2024-02-29T23:59:00','2024-03-01T00:00:00']],
  ]) {
    const rows = dates.map(date=>({type:'user',sessionId:id,timestamp:new Date(date).toISOString(),
      message:{role:'user',content:'temporary fixture'}}));
    await fs.writeFile(path.join(dir,id+'.jsonl'),rows.map(row=>JSON.stringify(row)).join('\n')+'\n');
  }
  const studio = new Studio({home:path.join(root,'state')});
  await studio.add(dir);
  await studio.scan();
  const meta = await studio.report({year:2024});
  assert.deepEqual([meta.sessions.n,meta.sessions.userInputs,meta.estimatedInputs,meta.daily[59]],[1,2,2,2]);
  assert.equal((await studio.report({year:2023})).sessions.n,0);
  await studio.add(dir,{content:true});
  await studio.scan();
  const exact = await studio.report({year:2024});
  assert.deepEqual([exact.daily.length,exact.daily[0],exact.daily[59],exact.daily[60]],[366,1,1,1]);
  assert.equal(exact.estimatedInputs,0);
  assert.deepEqual(exact.months.map(m=>[m.sessions,m.userInputs]),[[1,1],[1,1],[0,1]]);
  await assert.rejects(studio.report({year:2030.5}),/year/);
});
