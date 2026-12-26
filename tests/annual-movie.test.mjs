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
  const options = { preset: 'short', year: 2030, name: 'not-an-address@example.invalid' };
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

import { wrappedMovieSource } from '../packages/cli/lib/annual-movie.mjs';
import { moviePlan, pictureLabel } from '../packages/cli/web/movie-plan.js';
import { movieSummary } from '../packages/cli/web/movie-editor.js';

function multiAgentFixture() {
  const src = source(2024, [[2, 29, 8]]);
  const base = buildMovieData(src);
  const hours = Array(24).fill(0);
  hours[11] = 8;
  return {
    year: src.year,
    total: base.total,
    sessions: base.sessions,
    days: 1,
    longest: 8,
    daily: src.daily,
    weekdays: base.weekdays,
    months: base.months,
    hours,
    depth: base.depth,
    tools: [
      { name: 'Codex', count: 5 },
      { name: 'Kimi Code', count: 2 },
      { name: 'Bot Studio', count: 1 },
    ],
    portfolio: {
      totalProjects: 3,
      projects: [
        { name: 'Calendar', inputs: 5, sessions: 1 },
        { name: 'bad/path', inputs: 2, sessions: 1 },
        { name: 'private.sqlite', inputs: 1, sessions: 1 },
      ],
    },
    insights: {
      commandRanking: [
        { name: '继续', count: 3 },
        { name: 'DoNotShareCommand', count: 2 },
      ],
      radar: [{ name: '交互设计', count: 4 }],
      intents: [{ name: '做功能', count: 3 }],
      topics: [{ name: '界面设计', count: 4 }],
      modelSessions: 1,
      tokenSessions: 1,
      tokens: 245,
      modelFamilies: [
        { name: 'GPT', count: 1 },
        { name: 'DoNotShareModel', count: 1 },
      ],
      wordCloud: [
        { name: '回归测试', count: 2 },
        { name: 'DoNotSharePhrase', count: 5 },
      ],
      wordTraces: [{ text: 'DoNotShareTrace' }],
    },
    byline: 'DoNotShareName',
    privateMemo: 'DoNotShareMemo',
  };
}

test('one click picks highlights, full uses available scenes, custom has aligned frame and audio budgets', () => {
  const src = wrappedMovieSource(multiAgentFixture());
  const d = buildMovieData(src);
  assert.deepEqual(
    d.agents.map((x) => x.name),
    ['Codex', 'Kimi Code', 'Bot Studio'],
  );
  assert.equal(d.portfolio.count, 3);
  assert.equal(d.portfolio.named, false);
  assert.ok(d.portfolio.rows.every((x) => !x.name));
  assert.ok(!d.focus && !d.usage && !d.ranking.length);
  const plan = moviePlan(d);
  assert.equal(plan.duration, 48);
  assert.deepEqual(
    plan.chapters.map((x) => x.id),
    ['intro', 'agents', 'projects', 'week', 'clock', 'calendar', 'depth', 'months', 'outro'],
  );
  assert.equal(moviePlan(d, { preset: 'short' }).duration, 32);
  assert.throws(() => moviePlan(d, { preset: 'custom', scenes: [] }));
  assert.throws(() => moviePlan(d, { preset: 'custom', scenes: ['models'] }));
  assert.throws(() => moviePlan(d, { preset: 'custom', scenes: ['private'] }));
  assert.throws(() => moviePlan(d, { preset: '__proto__' }));
  for (const preset of ['short', 'highlights', 'full', 'custom'])
    for (let n = 0; n <= 6; n++) {
      const p = moviePlan(d, { preset, scenes: ['heat', 'heat', 'clock'], images: Array(n).fill('test') });
      assert.equal(
        p.chapters.some((x) => x.id === 'album'),
        n > 0,
      );
      assert.equal(p.chapters[0].start, 0);
      assert.equal(p.chapters.at(-1).end, p.duration);
      assert.equal(new Set(p.chapters.map((x) => x.id)).size, p.chapters.length);
      assert.ok(p.chapters.every((x, i) => x.start < x.end && (!i || p.chapters[i - 1].end === x.start)));
      for (const unit of [60, 48000 / 960, 48000 / 1024])
        assert.ok(Math.abs(p.duration * unit - Math.round(p.duration * unit)) < 1e-6);
    }
});

test('single-year import accepts inert HTML and JSON, rejects ambiguous years and mismatched dates', () => {
  const report = multiAgentFixture();
  const json = JSON.stringify(report);
  const parsed = movieSummary(json);
  assert.doesNotMatch(JSON.stringify(parsed), /DoNotShareMemo|DoNotShareTrace|DoNotShareName/);
  for (const script of ['globalThis.WrappedExample = ' + json + ';', 'window.CW_REPORTS=[' + json + ']']) {
    const html = '<html><script>throw new Error("inert")</script><script>' + script + '</script>';
    assert.deepEqual(movieSummary(html), parsed);
  }
  assert.throws(() => movieSummary('[' + json + ',' + json + ']'));
  assert.throws(() => movieSummary('<script>window.CW_REPORTS=alert(1)</script>'));
  assert.throws(() => movieSummary(JSON.stringify({ ...report, total: 9 })));
  assert.throws(() => wrappedMovieSource({ ...parsed, year: 2025 }));
  assert.throws(() => wrappedMovieSource({ ...parsed, months: [...parsed.months].reverse() }));
  assert.throws(() => wrappedMovieSource({ ...parsed, hours: [] }));
  assert.throws(() =>
    buildMovieData({
      ...wrappedMovieSource(parsed),
      tools: [
        { name: 'Codex', count: 8 },
        { name: 'Kimi Code', count: 2 },
      ],
    }),
  );
});

test('full film has only permitted vocabulary and selected names, removing scenes prunes the offline payload', () => {
  const src = wrappedMovieSource(movieSummary(JSON.stringify(multiAgentFixture())));
  const options = { preset: 'full', includeInsights: true, includeProjects: true, includeCommands: true };
  const { html, summary } = renderMovieHtml(src, options);
  const d = embedded(html);
  assert.equal(summary.chapters.length, 16);
  assert.equal(d.portfolio.named, true);
  assert.deepEqual(d.portfolio.rows, [{ name: 'Calendar', inputs: 5 }]);
  assert.deepEqual(d.focus.words, [{ name: '回归测试', count: 2 }]);
  assert.deepEqual(d.usage.families, [{ name: 'GPT', count: 1 }]);
  assert.deepEqual(d.ranking, [{ name: '继续', count: 3 }]);
  assert.doesNotMatch(html, /DoNotShare|private\.sqlite|bad\/path/);
  const selected = renderMovieHtml(src, { ...options, preset: 'custom', scenes: ['heat'] });
  assert.deepEqual(
    selected.summary.chapters.map((c) => c.id),
    ['intro', 'heat', 'outro'],
  );
  const cut = embedded(selected.html);
  assert.ok(!cut.usage && !cut.focus.words.length && !cut.ranking.length && !cut.portfolio.named);
  assert.doesNotMatch(JSON.stringify(cut), /Calendar|回归测试|GPT|继续/);
});

test('artwork titles, formats, counts and privacy options are bounded', () => {
  const s = source(2026, [[1, 1, 2]]);
  for (const title of [
    'mailto:me',
    'foo@example.invalid',
    '/root/path',
    'secret_0000',
    'a'.repeat(25),
    '<>',
    '1234567890123',
  ])
    assert.equal(pictureLabel(title), '');
  assert.equal(pictureLabel('  猫咪 · 三月  '), '猫咪 · 三月');
  const url = 'data:image/jpeg;base64,/9j/2Q==';
  for (const data of [
    { images: ['data:image/svg+xml;base64,AAAA'] },
    { images: ['https://example.invalid'] },
    { images: Array(7).fill(url) },
    { labels: ['extra'] },
    { images: [url], labels: ['no/path'] },
    { includeProjects: 'true' },
    { includeInsights: 1 },
    { images: [url + 'A'.repeat(700000)] },
  ])
    assert.throws(() => renderMovieHtml(s, data));
  const { html, summary } = renderMovieHtml(s, { images: [url], labels: ['海报'], scenes: ['DoNotShare'] });
  assert.equal(summary.images, 1);
  assert.deepEqual(JSON.parse(html.match(/let cut=(.*);/)[1]).labels, ['海报']);
  assert.ok(!html.includes('DoNotShare'));
});

test('separately imported snapshots do not query the local report, labels survive the API round trip', async (t) => {
  const { server, url } = await serve({
    async report() {
      throw Error('must not blend snapshots');
    },
    async previewStamp() {
      return 'synthetic';
    },
  });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const { origin, hash } = new URL(url);
  const post = (payload) =>
    fetch(origin + '/api/wrapped/movie', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + hash.slice(1) },
      body: JSON.stringify(payload),
    });
  const wrapped = multiAgentFixture();
  assert.equal((await post({ year: 2025, wrapped })).status, 400);
  assert.equal((await post({ year: 2024, wrapped, includeInsights: 'yes' })).status, 400);
  const data = {
    year: 2024,
    wrapped,
    preset: 'full',
    images: ['data:image/jpeg;base64,/9j/2Q=='],
    labels: ['作品集'],
    includeInsights: true,
    includeCommands: true,
  };
  const res = await post(data);
  assert.equal(res.status, 200);
  const { previewUrl, summary } = await res.json();
  assert.equal(summary.chapters.length, 17);
  const html = await (await fetch(origin + previewUrl)).text();
  assert.deepEqual(JSON.parse(html.match(/let cut=(.*);/)[1]).labels, data.labels);
  assert.equal(embedded(html).portfolio.named, false);
  assert.ok(!html.includes(hash.slice(1)));
  assert.doesNotMatch(html, /DoNotShare/);
});
