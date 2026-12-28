import test from 'node:test';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { crc32, deflateSync } from 'node:zlib';
import { tools, models } from '../packages/cli/lib/vendor/context-wrapped/local/movie-vocabulary.mjs';
import { buildMovieData, calendarCues, generateMovie, renderMovieHtml } from '../packages/cli/lib/annual-movie.mjs';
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
  for (const music of ['starlight', 'stroll', 'night', 'none']) {
    const choice = renderMovieHtml(fixture, { ...options, music });
    assert.equal(choice.summary.music, music);
    assert.ok(choice.html.includes('"music":"' + music + '"'));
  }
  const scores = JSON.parse(html.match(/const scores=(.*);/)[1]);
  assert.deepEqual(Object.keys(scores), ['starlight', 'stroll', 'night']);
  const tracks = Object.values(scores);
  assert.equal(new Set(tracks.map((t) => t.audio)).size, 3);
  for (const { audio, meter } of tracks) {
    assert.ok(Buffer.from(audio, 'base64').length > 30000);
    assert.ok(meter.length >= 32 * 60 && meter.every((v) => Number.isInteger(v) && v >= 0 && v <= 255));
  }
  assert.ok(Buffer.from(html.match(/const effectAudio='([^']+)'/)[1], 'base64').length > 30000);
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
import {
  moviePlan,
  movieAgentNames,
  agentTiming,
  pictureLabel,
  movieModelRows,
  movieIconNames,
  matchMovieIcons,
} from '../packages/cli/web/movie-plan.js';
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

test('agent lighting, bounces and ranking hold follow exactly the active rows', () => {
  assert.deepEqual(movieAgentNames, tools);
  for (let count = 1; count <= tools.length; count++) {
    const { lights, landings, arrivals, wall, units } = agentTiming(count);
    assert.equal(lights.length, count);
    assert.equal(arrivals.length, count);
    assert.ok(landings.at(-1) < arrivals[0]);
    assert.ok(lights[0] > 0.25 && lights.at(-1) + 0.7 < wall);
    assert.ok(arrivals[0] >= wall && arrivals.at(-1) + 3 < units / 10);
    for (let i = 1; i < count; i++) {
      assert.ok(lights[i] - lights[i - 1] > 0.14);
      assert.ok(arrivals[i] - arrivals[i - 1] > 1 / 30);
    }
    const agents = tools.slice(0, count).map((name) => ({ name, count: 1 }));
    const plan = moviePlan({ agents }, { preset: 'custom', scenes: ['agents'] });
    assert.equal(Math.round((plan.chapters[1].end - plan.chapters[1].start) * 10), units);
  }
  assert.equal(moviePlan({ agents: [] }).chapters.some((ch) => ch.id === 'agents'), false);
});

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
  assert.equal(plan.duration, 51.2);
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

test('opt-in project labels retain correct counts, skip placeholders, paths and duplicate labels', () => {
  const src = source(2026, [[2, 14, 180]]);
  src.projects = [
    { project: 'PersonalTool', userInputs: 2 },
    { project: 'Desktop', userInputs: 10 },
    { project: '工程 01', userInputs: 9 },
    { project: '2026-12-26', userInputs: 8 },
    { project: 'project-003', userInputs: 7 },
    { project: 'Documents/hidden', userInputs: 6 },
    { project: 'cookie-123', userInputs: 50 },
    { project: 'Workspace', userInputs: 36 },
    { project: 'personaltool', userInputs: 12 },
    { project: '月历工坊', userInputs: 40 },
  ];
  const named = embedded(renderMovieHtml(src, { includeProjects: true }).html);
  assert.deepEqual(named.portfolio.rows, [
    { name: '月历工坊', inputs: 40 },
    { name: 'personaltool', inputs: 12 },
  ]);
  assert.equal(named.portfolio.count, 10);
  const masked = renderMovieHtml(src, { includeProjects: false });
  assert.deepEqual(embedded(masked.html).portfolio, {
    count: 10,
    rows: [],
    named: false,
    distribution: [0, 5, 4, 1],
  });
  assert.doesNotMatch(masked.html, /PersonalTool|personaltool|月历工坊|cookie-123|工程序号/);
});

test('a partial portfolio never implies a distribution for all project groups', () => {
  const report = multiAgentFixture();
  report.portfolio.totalProjects = 6;
  const partial = wrappedMovieSource(report);
  const p = buildMovieData(partial, { includeProjects: false }).portfolio;
  assert.deepEqual(p, { count: 6, rows: [], named: false });
  const hidden = buildMovieData(
    { ...partial, projectDistribution: [1, 3, 1, 1] },
    { includeProjects: false },
  );
  assert.deepEqual(hidden.portfolio.distribution, [1, 3, 1, 1]);
  const short = embedded(renderMovieHtml(partial, { includeProjects: true, preset: 'short' }).html);
  assert.deepEqual(short.portfolio.rows, []);
  assert.equal(short.portfolio.named, false);
});

test('movie captions retain long project names and their own counts without exposing identifiers', () => {
  const src = source(2026, [[3, 21, 516]]);
  const medium = 'summer-garden-calendar-preview-r3';
  const long = 'weather-storybook-autumn-edition-2026-test-scene';
  assert.equal(medium.length, 33);
  assert.equal(long.length, 48);
  const bad = [
    long + 's',
    'maple-phone.project',
    'a'.repeat(33),
    'archive-0123456789abcdef-project-2026',
    'spring-flowers-calendar-workshop.dB',
    'spring-flowers-calendar-workshop.token',
    'spring-flowers-calendar-workshop/album',
    'summer-garden-calendar-preview-r3@work',
  ];
  src.projects = [medium, ...bad, long].map((project, i) => ({ project, userInputs: i + 1 }));
  const movie = renderMovieHtml(src, { includeProjects: true });
  assert.deepEqual(embedded(movie.html).portfolio.rows, [
    { name: long, inputs: 10 },
    { name: medium, inputs: 1 },
  ]);
  const hidden = renderMovieHtml(src);
  assert.ok(!hidden.html.includes(medium) && !hidden.html.includes(long));
});

function squareIcon(width = 160) {
  const chunk = (name, bytes) => {
    const data = Buffer.concat([Buffer.from(name), bytes]);
    const out = Buffer.alloc(8 + data.length);
    out.writeUInt32BE(bytes.length);
    data.copy(out, 4);
    out.writeUInt32BE(crc32(data), data.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(160, 4);
  header[8] = 8;
  header[9] = 6;
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc(160 * (1 + 4 * width)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return 'data:image/png;base64,' + png.toString('base64');
}
const readIcons = (html) => JSON.parse(html.match(/let cut=(.*);/)[1]).icons;

test('product names cover every agent and model with no invented marks or bundled artwork', () => {
  const families = models.map(([name]) => name);
  assert.equal(tools.length, 18);
  assert.equal(families.length, 10);
  assert.deepEqual(movieIconNames([...tools, 'DoNotShare'], families), [...new Set([...tools, ...families])]);
  const r = multiAgentFixture();
  r.tools[0].logo = 'https://example.invalid/DoNotShare';
  r.icons = { Codex: squareIcon() };
  r.insights.modelFamilies[0].icon = '<svg>DoNotShare</svg>';
  const { html } = renderMovieHtml(wrappedMovieSource(r), { preset: 'full', includeInsights: true });
  assert.deepEqual(readIcons(html), {});
  assert.doesNotMatch(
    html,
    /DoNotShare|example\.invalid|brand-marks\.json|icon-codex-light|brandFiles=|movieTab\(|movieTabs\b/,
  );
  assert.ok(!html.includes(r.icons.Codex));
});

test('one click uses exact products, keeps manual choices and prunes other automatic artwork', async () => {
  const r = multiAgentFixture();
  r.tools = [{ name: 'Codex', count: 5 }, { name: 'Claude Code', count: 2 }, { name: 'Copilot', count: 1 }];
  r.insights.modelFamilies = [{ name: 'Claude', count: 1 }];
  r.tools[0].icon = 'https://example.invalid/DoNotShare';
  const src = wrappedMovieSource(r);
  const manual = squareIcon();
  const community = squareIcon(640);
  const load = async (...args) => {
    assert.deepEqual(args, []);
    return new Map([['Codex', community], ['Claude Code', community], ['Claude', community], ['Kimi', community]]);
  };
  const render = (opts) => generateMovie(src, { icons: { Codex: manual }, includeInsights: true, ...opts }, load);
  const { html, summary } = await render();
  assert.deepEqual(summary.artwork, { automatic: 2, manual: 1, missing: 0 });
  assert.deepEqual(readIcons(html), { Codex: manual, 'Claude Code': community, Claude: community });
  assert.match(html, /Copyright \(c\) 2023 LobeHub/);
  assert.doesNotMatch(html, /cdn\.jsdelivr|DoNotShare|example\.invalid/);
  assert.ok(html.includes("connect-src 'none'"));
  const models = await render({ preset: 'custom', scenes: ['models'] });
  assert.deepEqual(readIcons(models.html), { Claude: community });
  const hidden = await render({ hiddenIcons: ['Claude Code'] });
  assert.deepEqual(readIcons(hidden.html), { Codex: manual, Claude: community });
  const offline = await generateMovie(src, {}, async () => { throw Error('No network'); });
  assert.deepEqual(readIcons(offline.html), {});
  assert.equal(offline.summary.artwork.missing, 2);
  assert.doesNotMatch(offline.html, /2023 LobeHub/);
  assert.deepEqual(embedded(offline.html).agents, embedded(html).agents);
});

test('excluded, overridden, invalid, suppressed and disabled rows cause no lookup', async () => {
  const r = multiAgentFixture();
  r.tools = [{ name: 'Codex', count: 8 }];
  const src = wrappedMovieSource(r);
  let calls = 0;
  const load = async () => { calls++; return new Map(); };
  for (const options of [
    { preset: 'short' }, { autoIcons: false }, { hiddenIcons: ['Codex'] },
    { preset: 'custom', scenes: ['week'] }, { icons: { Codex: squareIcon() } },
  ]) {
    const { html } = await generateMovie(src, options, load);
    assert.deepEqual(readIcons(html), options.icons ?? {});
  }
  for (const options of [
    { music: 'constructor' }, { music: '../night.mp3' }, { music: 1 }, { music: ['stroll'] }, { music: null },
    { hiddenIcons: '__proto__' }, { hiddenIcons: ['https://example.invalid'] },
    { icons: { Codex: squareIcon(640) } }, { autoIcons: 'true' }, { icons: null }, { preset: 'none' },
  ]) await assert.rejects(generateMovie(src, options, load));
  assert.equal(calls, 0);
});

test('only selected editor artwork follows its ranking into the offline film', () => {
  const source = wrappedMovieSource(multiAgentFixture());
  const icon = squareIcon();
  const icons = { Codex: icon, GPT: icon, 'Claude Code': icon };
  const render = (opts) => readIcons(renderMovieHtml(source, { icons, ...opts }).html);
  assert.deepEqual(render({}), { Codex: icon });
  assert.deepEqual(render({ includeInsights: true, preset: 'full' }), { Codex: icon, GPT: icon });
  assert.deepEqual(render({ preset: 'custom', scenes: ['models'], includeInsights: true }), { GPT: icon });
  assert.deepEqual(render({ preset: 'short' }), {});
  assert.deepEqual(render({ preset: 'custom', scenes: ['week'] }), {});
});

test('reject external icons, unrecognized labels, active content, oversized and non-square images', () => {
  const s = wrappedMovieSource(multiAgentFixture());
  for (const icons of [
    null,
    [],
    'x',
    { Unknown: squareIcon() },
    { constructor: squareIcon() },
    { Codex: squareIcon(180) },
    { Codex: 'https://example.invalid/icon.png' },
    { Codex: 'data:image/svg+xml;base64,PHN2Zz4=' },
    { Codex: 'data:image/png;base64,iVBORw0KGgoAAAA' },
    { Codex: squareIcon() + 'A'.repeat(140000) },
    { Codex: 'file:///example' },
    { Codex: '</script><script>alert(1)</script>' },
  ])
    assert.throws(() => renderMovieHtml(s, { icons }), /图标/);
});

test('icon choices match the exported model ranking including ties and missing coverage', () => {
  const families = models.map(([name]) => name);
  const rows = families.map((name) => ({ name, count: 1 })).reverse();
  assert.deepEqual(movieModelRows(rows, 1, 0), []);
  assert.deepEqual(movieModelRows(rows, 1, 2), []);
  assert.deepEqual(
    movieModelRows(rows, 1, 1).map((row) => row.name),
    families.slice(0, 7),
  );
  for (const { name } of rows)
    assert.deepEqual(movieModelRows([{ name, count: 1 }], 1, 1), [{ name, count: 1 }]);
  const report = multiAgentFixture();
  report.insights.modelFamilies = rows;
  const src = movieSummary(JSON.stringify(report));
  const video = buildMovieData(wrappedMovieSource(src), { includeInsights: true });
  assert.deepEqual(src.insights.modelFamilies, video.usage.families);
  assert.equal(video.usage.families.length, 7);
});

test('exact product filenames never assign a different model or an arbitrary duplicate', () => {
  const files = [
    'Codex.png',
    'Claude_Code.JPEG',
    'Claude.jpg',
    ' KIMI - CODE.webp',
    'Gemini CLI.png',
    'Gemini-CLI.JPG',
    'GPT.svg',
    'unrelated.png',
    'Codex-other.png',
    '../GPT.png',
    'OpenAI.png',
    'Kimi.png',
    'ChatGPT.png',
    'Codex.png.jpg',
  ].map((name) => ({ name }));
  const names = ['Codex', 'Claude', 'Claude Code', 'Kimi Code', 'Gemini CLI', 'Gemini', 'GPT'];
  const { matches, conflicts, skipped } = matchMovieIcons(files, names);
  assert.deepEqual([...matches.keys()], ['Codex', 'Claude Code', 'Claude', 'Kimi Code']);
  assert.equal(matches.get('Claude Code'), files[1]);
  assert.equal(matches.get('Claude'), files[2]);
  assert.deepEqual(conflicts, ['Gemini CLI']);
  assert.equal(skipped, 10);
  assert.equal(matchMovieIcons(files, []).matches.size, 0);
  assert.equal(matchMovieIcons([{ name: 'Gemini.png' }], ['Gemini CLI']).matches.size, 0);
  assert.equal(matchMovieIcons([{ name: 'Claude-Code.png' }], ['Claude']).matches.size, 0);
});

import { mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Studio } from '../packages/cli/lib/studio.mjs';
import { loadMovieLibrary, updateMovieLibrary } from '../packages/cli/lib/movie-library.mjs';

async function libraryTemp(t) {
  const parent = await mkdtemp(join(tmpdir(), 'studio-art-'));
  t.after(() => rm(parent, { force: true, recursive: true }));
  const home = join(parent, 'workspace');
  const studio = new Studio({ home });
  const path = join(home, 'movie-icons.json');
  return { home, path, studio, parent };
}

test('remembered icons survive restart, explicit removal affects only selected products, purge clears all', async (t) => {
  const { home, path, studio } = await libraryTemp(t);
  assert.deepEqual(await loadMovieLibrary(studio), { revision: '', icons: {} });
  await assert.rejects(stat(path), { code: 'ENOENT' });
  const icon = squareIcon(),
    icons = { Codex: icon, GPT: icon };
  const one = await updateMovieLibrary(studio, { revision: '', names: ['Codex', 'GPT'], icons });
  if (process.platform !== 'win32') assert.equal((await stat(path)).mode & 0o777, 0o600);
  const restarted = new Studio({ home });
  assert.deepEqual(await loadMovieLibrary(restarted), one);
  assert.deepEqual(one.icons, icons);
  assert(!JSON.stringify(await restarted.status()).includes('base64'));
  await assert.rejects(updateMovieLibrary(studio, { revision: '', names: ['Codex'], icons: {} }), /刷新/);
  const two = await updateMovieLibrary(restarted, { revision: one.revision, names: ['Codex'], icons: {} });
  assert.deepEqual(two.icons, { GPT: icon });
  const blank = await updateMovieLibrary(restarted, { revision: two.revision, names: ['GPT'], icons: {} });
  assert.deepEqual(blank, { revision: '', icons: {} });
  await assert.rejects(stat(path), { code: 'ENOENT' });
  await updateMovieLibrary(studio, { revision: '', names: Object.keys(icons), icons });
  await restarted.purge();
  assert.deepEqual(await loadMovieLibrary(studio), blank);
});

test('the local artwork store rejects mismatched or invalid data and refuses links', async (t) => {
  const { studio, parent, path } = await libraryTemp(t);
  for (const [names, icons] of [
    [['Codex'], { Codex: 'https://example.invalid/icon.png' }],
    [['Codex'], { Claude: squareIcon() }],
    [['Codex'], { Codex: squareIcon(42) }],
    [['Codex', 'Codex'], {}],
    [['../file'], {}],
    [['Unknown'], {}],
    [['Codex'], []],
    [[], {}],
  ])
    await assert.rejects(updateMovieLibrary(studio, { revision: '', names, icons }), /图标/);
  await assert.rejects(stat(path), { code: 'ENOENT' });
  if (process.platform !== 'win32') {
    const other = join(parent, 'unrelated.json');
    await writeFile(other, 'unrelated');
    await symlink(other, path);
    await assert.rejects(loadMovieLibrary(studio), /不可用/);
    await assert.rejects(updateMovieLibrary(studio, { revision: '', names: ['Codex'], icons: {} }), /不可用/);
    assert.equal(await readFile(other, 'utf8'), 'unrelated');
  }
});

test('remembering artwork requires the authenticated workbench and is independent of report data', async (t) => {
  const { studio } = await libraryTemp(t);
  const { server, url } = await serve(studio);
  t.after(() => server.close());
  const { origin, hash } = new URL(url);
  const endpoint = origin + '/api/wrapped/movie-icons';
  const headers = { authorization: 'Bearer ' + hash.slice(1), 'content-type': 'application/json' };
  assert.equal((await fetch(endpoint)).status, 401);
  assert.deepEqual(await (await fetch(endpoint, { headers })).json(), { revision: '', icons: {} });
  const icons = { Codex: squareIcon() };
  const options = {
    method: 'POST',
    headers,
    body: JSON.stringify({ names: ['Codex'], icons, revision: '' }),
  };
  const saved = await fetch(endpoint, options);
  assert.equal(saved.status, 200);
  assert.deepEqual((await saved.json()).icons, icons);
  assert.notEqual((await fetch(endpoint, options)).status, 200);
  assert.deepEqual((await (await fetch(endpoint, { headers })).json()).icons, icons);
});
