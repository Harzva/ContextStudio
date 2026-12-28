import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext, Script} from 'node:vm';
import {summarizeActivity} from '../packages/cli/lib/annual-report.mjs';
import {commandCounter} from '../packages/cli/lib/command-ranking.mjs';
import {renderDeviceBook} from '../packages/cli/lib/device-book.mjs';

const a = 'device-0123456789abcdef', b = 'device-fedcba9876543210';
const embedded = html => JSON.parse(html.match(/globalThis\.WrappedExample = (.*?);<\/script>/)[1]);
const monthly = html => html.match(/id="machine-periods"[^>]*>([^<]*)<\/script>/)[1];

function fixture() {
  const year = 2024;
  const event = (month, day, n, key) => ({
    session_id: 'PRIVATE-ID-' + key, source: 'Codex', n, at: new Date(year, month - 1, day, 12).getTime(),
  });
  const jan = event(1, 1, 2, 'j'), feb = event(2, 28, 6, 'f'), shared = event(2, 29, 1, 's');
  const leap = event(2, 29, 1, 'l'), dec = event(12, 31, 1, 'd');
  function source(rows) {
    const counter = commandCounter(true, false);
    counter.add({...shared, occurred_at: shared.at, text: '继续 PRIVATE-REQUEST'});
    return {
      ...summarizeActivity(year, [year], rows), ...counter.result(),
      usage: {tokens: 93471591, tokenSessions: 1, extra: 'PRIVATE-METER'},
      projects: [{project: 'PRIVATE-PROJECT', userInputs: 1}],
      machine: 'PRIVATE-HOST', rawText: 'PRIVATE-TEXT', byline: 'PRIVATE-OWNER',
    };
  }
  return {
    year, timeZone: 'America/New_York', combined: source([jan, feb, shared, leap, dec]),
    devices: [
      {id: a, platform: 'macOS', label: '书桌 & 客厅', source: source([jan, shared, leap])},
      {id: b, platform: 'Windows', label: 'Work PC', source: source([feb, shared, dec])},
    ],
    compare: {removedInputs: 1, removedDays: 1, removedSessions: 1, overlapDays: 1},
  };
}

test('offline pages link both ways and keep their own report, privacy projection and nonce', () => {
  const book = fixture(), before = structuredClone(book);
  const pages = renderDeviceBook(book, {theme: 'swiss', name: '小周'});
  assert.deepEqual(book, before);
  assert.deepEqual([...pages.keys()], ['index.html', a + '.html', b + '.html']);
  const nonces = new Set();
  for (const [key, html] of pages) {
    const r = embedded(html);
    assert.equal(r.year, book.year);
    assert.equal(r.byline, '小周');
    assert.equal(r.theme, 'swiss');
    assert.equal(r.total, key === 'index.html' ? 11 : key === a + '.html' ? 4 : 8);
    assert.deepEqual(r.sharePrefs, {projects: false, pricing: false, traces: false});
    assert.deepEqual(r.projects, []);
    assert.equal(r.insights.tokenUsage.tokens, 93471591);
    assert.equal(r.insights.promptTrend.series[0].months[1].all.n, 1);
    assert.deepEqual(r.insights.commandRanking, [{name: '继续', count: 1}]);
    assert.ok(!html.includes('PRIVATE-'));
    assert.ok(html.includes('id="skin-choices"') && html.includes('id="watch-year"'));
    assert.ok(html.includes('id="prompts"') && html.includes('id="usage"'));
    assert.ok(html.includes('经典语言 · 示意热度') && html.includes('梗图示意'));
    assert.ok(html.includes('<span id="year-title">2024</span>'));
    assert.ok(html.includes('统一按 America/New_York 统计。'));
    assert.ok(!html.includes('按本机日期') && !html.includes('按设备的本地时间'));
    assert.ok(html.includes('href="' + key + '" aria-current="page"'));
    assert.ok(html.includes('书桌 &amp; 客厅'));
    assert.ok(!html.includes('id="agent-request"') && !html.includes('id="make"'));
    const nonce = html.match(/script-src 'nonce-([a-zA-Z0-9+/]+)'/)[1];
    nonces.add(nonce);
    assert.ok(html.includes("connect-src 'none'"));
    for (const [, attrs, code] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
      assert.ok(attrs.includes('nonce="' + nonce + '"') && !attrs.includes('src='));
      if (!attrs.includes('application/json')) new Script(code);
    }
    const body = html.replace(/<script[^>]*>[\s\S]*?<\/script>/g, '');
    for (const name of pages.keys()) assert.ok(body.includes('href="' + name + '"'));
    for (const [, href] of body.matchAll(/<a [^>]*href="([^"]+)"/g)) {
      const [file, fragment] = href.split('#'), target = pages.get(file || key);
      assert.ok(target, 'missing internal page ' + href);
      if (fragment) assert.ok(target.includes('id="' + fragment + '"'), 'missing anchor ' + href);
    }
    assert.equal(html.includes('id="machine-periods"'), key === 'index.html');
    assert.equal(html.includes('<meta name="contextstudio-devices" content="2024">'), key === 'index.html');
  }
  assert.equal(nonces.size, pages.size);
  const index = pages.get('index.html'), metrics = JSON.parse(monthly(index));
  assert.deepEqual(Object.keys(metrics), ['index', a, b]);
  assert.deepEqual(metrics.index[0], [11, 2, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(metrics.index[1], [4, 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.equal(metrics[a][1][2], 1);
  assert.equal(metrics[b][1][2], 2);
  assert.ok(index.includes('合并了 1 场重复对话，去掉了 1 条重复输入'));
  assert.equal((index.match(/data-period="/g) || []).length, 13);
});

test('usage and trends are independent opt-outs in every HTML page, including its scripts', () => {
  for (const [includeUsage, includeTrends] of [[false, true], [true, false], [false, false]]) {
    const pages = renderDeviceBook(fixture(), {includeUsage, includeTrends});
    for (const html of pages.values()) {
      const report = embedded(html);
      assert.equal('tokenUsage' in report.insights, includeUsage);
      assert.equal('commandRanking' in report.insights, includeTrends);
      assert.equal('promptTrend' in report.insights, includeTrends);
      assert.equal(html.includes('93471591'), includeUsage);
      assert.equal(html.includes('id="usage"'), includeUsage);
      assert.equal(html.includes('href="#usage"'), includeUsage);
      assert.equal(html.includes('id="prompts"'), includeTrends);
      assert.equal(html.includes('href="#prompts"'), includeTrends);
      assert.equal(html.includes('经典语言 · 示意热度'), includeTrends);
      assert.equal(html.includes('「继续」排在第一'), includeTrends);
      if (!includeTrends) assert.ok(!/"(?:commandRanking|promptTrend|words|chars)":/.test(html));
    }
  }
});

test('single-device and empty books need no optional chapters or online assets', () => {
  for (const n of [0, 3]) {
    const year = 2023;
    const source = summarizeActivity(year, [year], n ? [{
      source: 'Codex', at: new Date(year, 2, 1), session_id: 'test', n,
    }] : []);
    const pages = renderDeviceBook({
      year, timeZone: 'UTC', combined: source, devices: [{id: a, source, platform: 'Linux', label: '书房'}],
      compare: {removedInputs: 0, removedDays: 0, removedSessions: 0, overlapDays: 0},
    });
    assert.equal(pages.size, 2);
    const html = pages.get('index.html'), report = embedded(html);
    assert.equal(report.daily.length, 365);
    assert.equal(report.byline, '我');
    assert.equal(report.theme, 'toybox');
    assert.equal(JSON.parse(monthly(html))[a][1][3], n ? 1 : 0);
    assert.equal(html.includes('这一年没有可统计的输入'), !n);
    assert.ok(!/id="(?:usage|prompts|make)"|多机汇总|经典语言 · 示意热度|scaleX\(NaN/.test(html));
    assert.ok(pages.get(a + '.html').includes('href="index.html#devices"'));
  }
});

test('device IDs are safe unique filenames, and display names cannot inject markup or private paths', () => {
  const book = fixture();
  for (const id of ['../index', b, a.toUpperCase(), a + '.html', a + '"', '__proto__', [a]]) {
    book.devices[0].id = id;
    assert.throws(() => renderDeviceBook(book), /Invalid device ID/);
  }
  assert.throws(() => renderDeviceBook({...book, timeZone: 'UTC"><script>'}), /Invalid time zone/);
  assert.throws(() => renderDeviceBook({...book, timeZone: 'Unknown/Zone'}), /Invalid time zone/);
  assert.throws(() => renderDeviceBook({...book, compare: {...book.compare, removedDays: '<img>'}}), /Invalid device yearbook/);
  assert.throws(() => renderDeviceBook({...book, year: 2025}), /same calendar year/);
  assert.throws(() => renderDeviceBook({...book, devices: []}), /Invalid device yearbook/);
  assert.throws(() => renderDeviceBook({...book, devices: Array(33).fill(book.devices[0])}), /Invalid device yearbook/);
  book.devices[0].id = a;
  book.devices[0].platform = 'Linux"><img>';
  assert.throws(() => renderDeviceBook(book), /Invalid device platform/);
  book.devices[0].platform = 'Linux';
  book.devices[0].label = 'A <img src=x onerror="boom"> & $&';
  book.devices[1].label = '/home/PRIVATE-PATH';
  book.combined.sources.push({source: 'PRIVATE-HOST', userInputs: 1});
  const pages = renderDeviceBook(book, {name: 'PRIVATE-NAME@invalid.test', theme: '"><script>boom'});
  for (const html of pages.values()) {
    assert.ok(!html.includes('PRIVATE-') && !html.includes('<img src=x') && !html.includes('<script>boom'));
    assert.ok(html.includes('A &lt;img src=x onerror=&quot;boom&quot;&gt; &amp; $&amp;'));
    assert.equal(embedded(html).theme, 'toybox');
    assert.equal(embedded(html).byline, '我');
  }
});

test('a larger roster stays reachable when text is measurable but no fixed phrase matches', () => {
  const book = fixture();
  const source = book.devices[0].source;
  const counter = commandCounter(true, false);
  counter.add({source: 'Codex', session_id: 'synthetic', occurred_at: new Date(book.year, 0, 1).getTime(), text: '摘要'});
  Object.assign(source, counter.result());
  const devices = Array.from({length: 6}, (_, i) => ({
    id: 'device-' + String(i).padStart(16, '0'), platform: 'Linux', label: '设备 ' + (i + 1), source,
  }));
  const pages = renderDeviceBook({
    ...book, combined: source, devices,
    compare: {removedInputs: 20, removedSessions: 15, removedDays: 10, overlapDays: 2},
  });
  for (const [file, html] of pages) {
    const nav = html.match(/<nav class="dv-nav [\s\S]*?<\/nav>/)[0];
    assert.ok(nav.includes('href="' + file + '" aria-current="page"') && nav.includes('<details>'));
    for (const key of pages.keys()) assert.ok(nav.includes('href="' + key + '"'));
    assert.ok(html.includes('id="prompts"'));
    assert.ok(!html.includes('经典语言 · 示意热度'));
    // The bundled prompt script inserts the link in this case.
    assert.ok(!html.includes('<a href="#prompts">提示词趋势'));
  }
});

test('month and metric controls sort by device counts but read the deduplicated totals', () => {
  const html = renderDeviceBook(fixture()).get('index.html');
  const script = html.match(/<script [^>]*>(\(function deviceControls\(\)[\s\S]*?)<\/script>/)[1];
  // Exercise the actual inline script with the DOM methods it uses. No
  // browser or external test dependency is required for CLI unit tests.
  function element() {
    const children = {}, events = {};
    return {
      style: {}, hidden: true, classList: {toggle() {}},
      addEventListener(name, action) { events[name] = action; },
      setAttribute(name, value) { this[name] = value; },
      querySelector(sel) { return children[sel] ??= element(); },
      focus() { this.focused = true; },
      click() { events.click(); },
      keydown(key) { events.keydown({key, preventDefault() {}}); },
    };
  }
  const months = Array.from({length: 13}, element), modes = [element(), element()];
  const order = [], groups = [element(), element()], sum = {};
  const rows = [b, a].map(machine => ({
    ...element(), dataset: {machine}, parentElement: {append: row => order.push(row.dataset.machine)},
  }));
  const host = {
    querySelector: sel => sel === '[data-sum]' ? sum : null,
    querySelectorAll: sel => ({
      '[data-period]': months, '[data-metric]': modes, '[data-machine]': rows, '[data-enhance]': groups,
    })[sel],
  };
  const link = {getAttribute: () => 'index.html#devices'};
  let switchSkin;
  const document = {
    body: {dataset: {skin: 'toybox'}},
    querySelectorAll: () => [link],
    addEventListener: (name, fn) => { if (name === 'wrapped-style') switchSkin = fn; },
    getElementById: id => id === 'devices' ? host : {textContent: monthly(html)},
  };
  runInNewContext(script, {document});
  assert.ok(groups.every(g => !g.hidden));
  assert.match(sum.textContent, /共 11 条输入/);
  months[1].click();
  assert.deepEqual(order.slice(-2), [a, b]);
  assert.equal(rows[0].querySelector('[data-amount]').textContent, '0');
  months[1].keydown('ArrowRight');
  assert.ok(months[2].focused);
  assert.equal(months[2]['aria-pressed'], 'true');
  assert.deepEqual(order.slice(-2), [b, a]);
  assert.match(sum.textContent, /2 月，2 台有记录，合并后共 8 条输入/);
  modes[1].click();
  assert.match(sum.textContent, /共 2 个活跃日/);
  assert.equal(rows[1].querySelector('.dv-progress i').style.transform, 'scaleX(0.5)');
  assert.equal(rows[1].querySelector('[data-unit]').textContent, '天');
  months[3].click();
  assert.match(sum.textContent, /0 台有记录，合并后共 0 个活跃日/);
  assert.equal(rows[1].querySelector('.dv-progress i').style.transform, 'scaleX(0)');
  months[3].keydown('Home');
  assert.equal(months[0]['aria-pressed'], 'true');
  assert.match(sum.textContent, /全年，2 台有记录，合并后共 4 个活跃日/);
  document.body.dataset.skin = 'paper';
  switchSkin();
  assert.equal(link.href, 'index.html?theme=paper#devices');
  document.body.dataset.skin = 'toybox';
  switchSkin();
  assert.equal(link.href, 'index.html#devices');
});
