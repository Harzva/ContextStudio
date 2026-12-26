import test from 'node:test';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { buildMovieData, calendarCues, renderMovieHtml } from '../packages/cli/lib/annual-movie.mjs';
import { serve } from '../packages/cli/lib/server.mjs';

function source(year, rows) {
  const daily = Array((Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000).fill(0);
  for (const [month, day, n] of rows)
    daily[(Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86400000] = n;
  const n = daily.reduce((a, b) => a + b);
  return {
    year,
    daily,
    granularity: 'day',
    depth: [0, 0, 0, 0].map((_, i) => Number(i === (n === 1 ? 0 : n <= 5 ? 1 : n <= 20 ? 2 : 3))),
    sessions: { n: 1, userInputs: n },
    longest: n,
    projects: [{ project: 'DoNotShareProject', project_id: 'DoNotShareID', sessions: 1, userInputs: n }],
    sources: [{ source: 'DoNotShareProvider', userInputs: n }],
    privateMemo: 'DoNotShareMemo',
    commandInputs: n,
    commandRanking: [
      { name: 'DoNotShareWord', count: n },
      { name: '继续', count: 1 },
    ],
  };
}
const embedded = (html) => JSON.parse(html.match(/const D=(.*?),S=\{/)[1]);

test('movie dates, peaks and payload are derived only from the selected year', () => {
  const fixture = source(2024, [
    [2, 29, 11],
    [6, 4, 2],
    [12, 31, 8],
  ]);
  const data = buildMovieData(fixture, { year: 2024, name: '小猫', includeCommands: true });
  assert.equal(data.byline, '小猫');
  assert.equal(data.sessions, 1);
  assert.equal(data.total, 21);
  assert.equal(data.days, 3);
  assert.equal(data.longest, 21);
  assert.deepEqual(data.ranking, [{ name: '继续', count: 1 }]);
  assert.deepEqual(
    data.active.map((d) => d.date),
    ['2024-02-29', '2024-06-04', '2024-12-31'],
  );
  assert.deepEqual(data.weekdays, [0, 10, 0, 11, 0, 0, 0]);
  assert.deepEqual(data.months, [0, 11, 0, 0, 0, 2, 0, 0, 0, 0, 0, 8]);
  assert.doesNotMatch(
    JSON.stringify(data),
    /DoNotShare|projects|insights|traces|sources|archive|paths|pricing/,
  );
  assert.deepEqual(buildMovieData(fixture).ranking, []);
  assert.throws(() => buildMovieData(fixture, { year: 2025 }));
  assert.throws(() => buildMovieData(fixture, { includeCommands: 'false' }));
  assert.throws(() => buildMovieData({ ...fixture, commandInputs: 0 }, { includeCommands: true }));
  assert.throws(() => buildMovieData({ ...fixture, sessions: { n: 1, userInputs: 23 } }));
  assert.throws(() => buildMovieData({ ...fixture, daily: [], granularity: 'month' }));
  assert.throws(() => buildMovieData(source(2024, [])));
  assert.deepEqual(buildMovieData({ ...fixture, commandRanking: [] }, { includeCommands: true }).ranking, []);
});

test('calendar cues have one distinct 60 Hz frame per active day and no time drift', () => {
  for (const year of [2000, 2021, 2024, 2099]) {
    const all = source(year, []);
    const active = all.daily.map((_, i) => ({
      day: i,
      n: i === 170 ? 4 : 1,
      date: new Date(Date.UTC(year, 0, 1 + i)).toISOString().slice(0, 10),
    }));
    for (const step of [1, 2, 3, 11, 120, 364, 500]) {
      const selected = active.filter((row) => row.day % step === 0);
      const cues = calendarCues(selected);
      assert.equal(cues.length, selected.length);
      assert.equal(cues[0], 8.5);
      assert.equal(cues.at(-1), selected.length === 1 ? 8.5 : 16.65);
      assert.equal(new Set(cues.map((t) => Math.ceil(t * 60))).size, selected.length);
      for (let i = 1; i < cues.length; i++) {
        if (selected[i - 1].date.slice(0, 7) !== selected[i].date.slice(0, 7))
          assert.ok(cues[i] - cues[i - 1] > 0.105);
      }
    }
  }
});

test('standalone movie is self-contained, executable and strips unsafe bylines and prompts', () => {
  const fixture = source(2030, [[12, 30, 1]]);
  const options = { year: 2030, name: 'not-an-address@example.invalid' };
  const { html, nonce, summary } = renderMovieHtml(fixture, options);
  assert.equal(summary.seconds, 32);
  assert.equal(embedded(html).byline, '');
  assert.deepEqual(embedded(html).ranking, []);
  assert.doesNotMatch(html, /DoNotShare|example\.invalid|@@[A-Z]+@@|<script[^>]+src=|<link[^>]+href=/i);
  assert.ok(html.includes("script-src 'nonce-" + nonce + "'"));
  const tags = [...html.matchAll(/<script nonce="([^"]+)">([\s\S]+?)<\/script>/g)];
  assert.equal(tags.length, 3);
  for (const [, n, code] of tags) {
    assert.equal(n, nonce);
    new Script(code);
  }
  const media = html.match(/const stems=\['([^']+)','([^']+)'\]/);
  assert.ok(media);
  for (const file of media.slice(1)) assert.ok(Buffer.from(file, 'base64').length > 30000);
  assert.notEqual(renderMovieHtml(fixture).nonce, nonce);
  assert.throws(() => renderMovieHtml(fixture, options, '"><script>'));
  assert.equal(buildMovieData(fixture, { name: 'folder/private' }).byline, '');
  assert.equal(buildMovieData(fixture, { name: '开发者'.repeat(20) }).byline.length, 18);
});

test('movie endpoint uses the authenticated annual projection and rechecks grants even on download', async (t) => {
  let stamp = 'a',
    change = false;
  const calls = [];
  const studio = {
    async report(opts) {
      calls.push(opts);
      if (change) stamp += 'x';
      return source(opts.year, [[1, 1, 2]]);
    },
    async previewStamp() {
      return stamp;
    },
  };
  const { server, url } = await serve(studio);
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const { origin, hash } = new URL(url);
  const post = (payload, auth = true) =>
    fetch(origin + '/api/wrapped/movie', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(auth ? { Authorization: 'Bearer ' + hash.slice(1) } : {}),
      },
      body: JSON.stringify(payload),
    });
  assert.equal((await post({ year: 2024 }, false)).status, 401);
  assert.equal((await post({ year: 2024, includeCommands: '1' })).status, 400);
  assert.equal((await post({})).status, 400);
  assert.equal(calls.length, 0);
  const off = await (await post({ year: 2024 })).json();
  assert.deepEqual(calls[0], { year: 2024, annual: true, includeCommands: false });
  assert.equal(off.summary.commands, 0);
  const on = await (await post({ year: 2024, includeCommands: true })).json();
  assert.equal(on.summary.commands, 1);
  assert.match(on.previewUrl, /^\/api\/wrapped\/preview\/[a-f0-9]{32}$/);
  const preview = origin + on.previewUrl;
  const res = await fetch(preview);
  assert.match(res.headers.get('content-security-policy'), /connect-src 'none'/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.text();
  assert.doesNotMatch(body, /DoNotShare/);
  assert.ok(!body.includes(hash.slice(1)));
  assert.deepEqual(embedded(body).ranking, [{ name: '继续', count: 1 }]);
  assert.equal((await fetch(preview, { method: 'HEAD' })).status, 200);
  stamp = 'b';
  assert.equal((await fetch(preview, { method: 'HEAD' })).status, 404);
  assert.equal((await fetch(preview)).status, 404);
  change = true;
  assert.equal((await post({ year: 2024 })).status, 400);
});
