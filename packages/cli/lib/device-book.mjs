// Offline device edition. Only the reconciler has the information needed to
// identify duplicates. Never derive the combined report by adding device totals.
import { createHash, randomBytes } from 'node:crypto';
import { reportYear } from './annual-report.mjs';
import { knownTool } from './source-label.mjs';
import {
  buildWrappedReport, DEFAULT_WRAPPED_DIR, renderWrappedShareHtml, sanitizeByline,
} from './wrapped-bridge.mjs';

const fmt = n => n.toLocaleString('zh-CN');
const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const validCount = n => Number.isSafeInteger(n) && n >= 0;
const months = Array.from({length: 12}, (_, i) => i + 1);

function project(source, {year, theme, name, includeUsage, includeTrends}) {
  if (source?.year !== year) throw Error('Device reports must cover the same calendar year');
  // Select fields before rendering. Disabling a chapter must also remove its
  // data from WrappedExample and the chapter player, including optional words.
  const input = {
    year, sessions: source.sessions, months: source.months, daily: source.daily,
    hours: source.hours, depth: source.depth, longest: source.longest,
    estimatedInputs: source.estimatedInputs, granularity: source.granularity,
    sources: (source.sources || []).map(row => ({
      source: knownTool(row.source) || '其他工具', userInputs: row.userInputs,
    })),
  };
  if (includeUsage === true) input.usage = source.usage;
  if (includeTrends === true && (source.promptTrend || source.commandRanking)) {
    input.commandInputs = source.commandInputs;
    input.commandRanking = source.commandRanking ?? [];
    input.promptTrend = source.promptTrend;
  }
  const r = buildWrappedReport(input, {year, theme, name, includeProjects: false});
  if (![r.total, r.days, r.sessions, ...r.daily, ...r.months].every(validCount)) {
    throw Error('Invalid annual counts');
  }
  return r;
}

function periods(report) {
  const days = Array(12).fill(0);
  // Daily offsets already use the chosen calendar. UTC arithmetic prevents a
  // second timezone conversion on the computer assembling or reading the book.
  report.daily.forEach((n, i) => {
    if (n) days[new Date(Date.UTC(report.year, 0, i + 1)).getUTCMonth()]++;
  });
  return [[report.total, ...report.months], [report.days, ...days]];
}

function icon(platform) {
  const drawing = !platform
    ? '<path d="M2 7 16 2l14 5-14 5zM2 12l14 5 14-5"/><path class="dv-accent" d="M2 17l14 5 14-5"/>'
    : '<rect x="3" y="2" width="26" height="17" rx="2"/><path d="M16 19v3m-6 0h12"/>' +
      (platform === 'Windows' ? '<path d="M11 7h10v7H11zm5 0v7m-5-3.5h10"/>' :
       platform === 'Linux' ? '<path d="m10 7 4 3.5-4 3.5"/><path class="dv-accent" d="M16 14h5"/>' :
       '<path d="M10 8v3m12-3v3m-9 2q3 3 6 0"/><path class="dv-accent" d="m16 6-1 5h2"/>');
  return `<svg class="device-ink" width="32" height="24" viewBox="0 0 32 24" fill="none" stroke="currentColor"
    stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${drawing}</svg>`;
}

// A public ID for the existing group-scoped page identity. Display names,
// device order, hardware details and usage counts may all change.
export function deviceReportId(year, pageId) {
  if (pageId === 'index') return 'all';
  if (!reportYear(year) || !/^[a-z0-9-]{1,64}$/.test(pageId)) throw Error('Invalid device page');
  const value = 'contextstudio:report:v1:' + year + ':' + pageId;
  return 'r-' + createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 24);
}

function navigation(current, pages) {
  const link = p => `<a href="${p.id}.html"${p === current ? ' aria-current="page"' : ''} data-report-id="${deviceReportId(p.report.year, p.id)}">${icon(p.platform)}<bdi>${esc(p.label)}</bdi></a>`;
  const brief = pages.length <= 6 && pages.reduce((n, p) => n + p.label.length, 0) <= 48;
  const shown = pages.filter(p => brief || p === current || p.id === 'index');
  const others = pages.filter(p => !shown.includes(p));
  return `<nav class="dv-nav page-width" aria-label="切换设备年报">${shown.map(link).join('')}
    ${others.length ? `<details><summary>${shown.length > 1 ? '其他设备' : '全部设备'}（${others.length}）</summary>
      <div>${others.map(link).join('')}</div></details>` : ''}</nav>`;
}

function intro(page, devices, compare, timeZone) {
  const {report: r, platform, label} = page;
  const index = page.id === 'index';
  const multi = index && devices.length > 1;
  const peak = Math.max(...r.months);
  const title = index ? `${devices.length} 台设备，<br><span>${r.days} 天。</span>` : esc(label);
  const line = !peak ? '这一年没有可统计的输入。' :
    multi && compare.overlapDays ? `有 ${fmt(compare.overlapDays)} 天，不止一台设备留下了记录。` :
    `${r.months.indexOf(peak) + 1} 月写得最多，共 ${fmt(peak)} 条输入。`;
  const figures = [[r.total, '条输入'], [r.sessions, '场对话'], index ? [r.tools.length, '种智能体'] : [r.days, '个活跃日']];
  const jump = devices.length > 1 ? '对比设备' : '查看月份';
  // With no language ranking the bundled trend script already puts its
  // jump link here. Otherwise it adds one below the ranking.
  const more = (r.insights.promptTrend && r.insights.commandRanking?.length ? '<a href="#prompts">提示词趋势 ↓</a>' : '') +
    (r.insights.tokenUsage ? '<a href="#usage">Token 用量 ↓</a>' : '');
  return `<div class="hero-copy">
    <div class="hero-kicker"><span class="sample-mark"><i aria-hidden="true"></i>${esc(r.byline)}</span>
      <span class="kicker-separator" aria-hidden="true">/</span><span>${r.year} 年报 · ${esc(platform || label)}</span></div>
    <h1 id="hero-title"${!index && label.length > 12 ? ' class="dv-long"' : ''}>${title}</h1>
    <p class="hero-deck">${line}</p>
    <dl class="dv-figures">${figures.map(([n, unit]) => `<div><dt>${unit}</dt><dd>${fmt(n)}</dd></div>`).join('')}</dl>
    <p class="dv-range">按 ${esc(timeZone)} 统计。${r.estimatedInputs ? `其中 ${fmt(r.estimatedInputs)} 条输入按对话开始时间计入。` : ''}</p>
    <div class="hero-actions">
      <a class="button-primary" href="${index ? '#devices' : '#report'}">${index ? jump : '读完整年报'} <span aria-hidden="true">↓</span></a>
      <a class="text-button browse-link" href="${index ? '#report' : 'index.html#devices'}">${index ? '读完整年报 ↓' : '回到汇总 ↗'}</a>
    </div>
    <div class="reader-links">${more}</div>
  </div>`;
}

function comparison(pages, compare, nonce) {
  const [all, ...devices] = pages;
  const {removedDays, removedInputs, removedSessions} = compare;
  const data = Object.fromEntries(pages.map(p => [p.id, periods(p.report)]));
  const sorted = devices.sort((a, b) => b.report.total - a.report.total);
  const max = Math.max(1, sorted[0].report.total);
  const multi = devices.length > 1;
  return `<section id="devices" class="page-width" aria-labelledby="dv-heading">
    <div class="dv-line"><h2 id="dv-heading">${multi ? '哪台设备用得最多？' : '每个月用了多少？'}</h2>
      <div class="dv-choice" role="group" aria-label="对比指标" data-enhance hidden>
        <button type="button" data-metric="0" aria-pressed="true">输入条数</button>
        <button type="button" data-metric="1" aria-pressed="false">活跃天数</button>
      </div>
    </div>
    <p class="dv-tip">点设备名，读这台设备的年报。</p>
    <div class="dv-time" role="group" aria-label="选择月份" data-enhance hidden>
      <button type="button" data-period="0" aria-pressed="true">全年</button>
      ${months.map(m => `<button type="button" data-period="${m}" aria-pressed="false"><i aria-hidden="true"></i>${m} 月</button>`).join('')}
    </div>
    <p class="dv-sum" aria-live="polite" aria-atomic="true" data-sum>全年共 ${fmt(all.report.total)} 条输入。</p>
    <ul class="dv-list" role="list">${sorted.map(({id, label, platform, report: r}) =>
      `<li id="${id}" data-machine="${id}" class="${r.total === max ? 'dv-first' : ''}">
        <a href="${id}.html">${icon(platform)}
          <span class="dv-sign"><bdi>${esc(label)}</bdi><small>${esc(platform)}</small></span>
          <span class="dv-progress" aria-hidden="true"><i style="transform:scaleX(${r.total / max})"></i></span>
          <span class="dv-amount"><b data-amount>${fmt(r.total)}</b> <span data-unit>条</span></span>
          <span class="dv-accent" aria-hidden="true">↗</span>
        </a></li>`).join('')}</ul>
    ${multi ? `<details class="dv-proof"><summary>多台设备上的记录怎么算？</summary>
      <p>各设备的活跃天数相加是 ${fmt(all.report.days + removedDays)} 天。同一天在多台设备上有输入，只算一天。合并后有 ${fmt(all.report.days)} 个活跃日。</p>
      <p>汇总时合并了 ${fmt(removedSessions)} 场重复对话，去掉了 ${fmt(removedInputs)} 条重复输入。每台设备的年报仍按各自的记录统计。</p>
      ${all.report.insights.tokenUsage ? '<p>同一场对话在多台设备上都有 Token 用量时，汇总只取其中较大的一份。</p>' : ''}
      <p>只统计能读取的记录。某天没有记录，也可能是数据不完整。</p>
    </details>` : ''}
    <script type="application/json" id="machine-periods" nonce="${nonce}">${JSON.stringify(data)}</script>
  </section>`;
}

// Inlined under Wrapped's script nonce, without interpolating user strings.
// The reader handles [data-month] globally, so use a distinct selector here.
function deviceControls() {
  const base = document.body.dataset.skin;
  const links = [...document.querySelectorAll('a[href^="index.html"], a[href^="device-"]')]
    .map(a => [a, a.getAttribute('href').split('#')]);
  document.addEventListener('wrapped-style', () => {
    const skin = document.body.dataset.skin;
    const query = skin === base ? '' : '?theme=' + encodeURIComponent(skin);
    for (const [a, [file, fragment]] of links) a.href = file + query + (fragment ? '#' + fragment : '');
  });

  const host = document.getElementById('devices');
  if (!host) return;
  const table = JSON.parse(document.getElementById('machine-periods').textContent);
  const periods = [...host.querySelectorAll('[data-period]')];
  const modes = [...host.querySelectorAll('[data-metric]')];
  const rows = [...host.querySelectorAll('[data-machine]')];
  const fmt = n => n.toLocaleString('zh-CN');
  let metric = 0, month = 0;
  function draw() {
    const counts = table.index[metric];
    const unit = metric ? '个活跃日' : '条输入';
    const high = Math.max(1, ...counts.slice(1));
    const count = row => table[row.dataset.machine][metric][month];
    const max = Math.max(1, ...rows.map(count));
    for (const row of [...rows].sort((a, b) => count(b) - count(a))) {
      const n = count(row);
      row.querySelector('[data-amount]').textContent = fmt(n);
      row.querySelector('[data-unit]').textContent = metric ? '天' : '条';
      row.querySelector('.dv-progress i').style.transform = 'scaleX(' + n / max + ')';
      row.classList.toggle('dv-first', n === max);
      row.parentElement.append(row);
    }
    periods.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(month === i));
      button.setAttribute('aria-label', (i ? i + ' 月' : '全年') + '，' + fmt(counts[i]) + ' ' + unit);
      if (i) button.querySelector('i').style.transform = 'scaleY(' + counts[i] / high + ')';
    });
    modes.forEach((button, i) => button.setAttribute('aria-pressed', String(metric === i)));
    const active = rows.filter(row => count(row)).length;
    host.querySelector('[data-sum]').textContent = (month ? month + ' 月' : '全年') +
      (rows.length > 1 ? '，' + active + ' 台有记录，合并后' : '') + '共 ' + fmt(counts[month]) + ' ' + unit + '。';
  }
  function bind(buttons, choose) {
    buttons.forEach((button, i) => {
      button.addEventListener('click', () => { choose(i); draw(); });
      button.addEventListener('keydown', e => {
        const n = buttons.length;
        const index = {ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1}[e.key];
        if (!Number.isInteger(index) || e.altKey || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        buttons[index].focus();
        buttons[index].click();
      });
    });
  }
  bind(periods, i => { month = i; });
  bind(modes, i => { metric = i; });
  draw();
  host.querySelectorAll('[data-enhance]').forEach(node => { node.hidden = false; });
}

const css = `
.dv-nav, .dv-nav details div {display:flex;align-items:center;gap:0 24px;flex-wrap:wrap}
.dv-nav, #devices {--dv-line:color-mix(in srgb,var(--heading) 15%,transparent)}
.dv-nav {color:var(--muted);font-size:14px;border-bottom:1px solid var(--dv-line)}
.dv-nav a {display:inline-flex;align-items:center;max-width:100%;gap:7px;min-height:48px;font-weight:540}
.dv-nav :is(details,bdi), .dv-sign bdi {min-width:0;overflow-wrap:anywhere}
.dv-nav details[open] {flex-basis:100%;padding-bottom:12px}
.dv-nav details div {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr))}
.dv-nav summary, .dv-proof summary {cursor:pointer;min-height:44px;padding-block:11px}
.dv-nav a[aria-current], #devices button[aria-pressed=true] {
  color:var(--violet);font-weight:650;text-decoration:underline 2px;text-underline-offset:7px
}
.dv-nav :is(a,summary):hover, .dv-list a:hover, #devices button:hover, .dv-accent {color:var(--violet)}
.dv-nav .device-ink {flex:none;width:26px;height:auto}
body.reader .dv-nav + .hero {min-height:0;padding-block:30px 42px;gap:clamp(20px,4vw,66px)}
body.reader .dv-nav + .hero .hero-copy {padding-block:10px}
body.reader .dv-nav + .hero .hero-kicker {font-size:14px;flex-wrap:wrap}
body.reader .dv-nav + .hero h1 {
  font-size:clamp(42px,5.6vw,80px);margin:20px 0;line-height:1.12;letter-spacing:-.05em;overflow-wrap:anywhere
}
body.reader .dv-nav + .hero h1.dv-long {font-size:clamp(32px,3.35vw,52px);letter-spacing:-.025em}
.dv-figures {display:flex;flex-wrap:wrap;gap:14px clamp(19px,2.7vw,44px);margin:22px 0 14px}
.dv-figures div {display:flex;flex-direction:column-reverse;gap:4px;min-width:0;overflow-wrap:anywhere}
.dv-figures dt, .dv-range, .dv-sign small {font-size:14px;color:var(--muted)}
.dv-figures dd {margin:0;line-height:1.14;font-size:clamp(26px,2.8vw,44px);font-weight:670;letter-spacing:-.04em;color:var(--heading)}
.dv-figures div:first-child dd, .dv-proof summary {color:var(--violet)}
.dv-range {margin:0;overflow-wrap:anywhere}
.dv-nav + .hero .hero-actions {margin-top:20px}
.dv-nav + .hero .reader-links {margin-top:8px}
.dv-nav + .hero .reader-links:empty {display:none}
.dv-nav + .hero :is(.browse-link,.reader-links a) {min-height:44px;display:inline-flex;align-items:center}
#devices, .dv-figures {font-variant-numeric:tabular-nums}
#devices {padding-block:38px 48px;border-top:1px solid var(--dv-line)}
.dv-line {display:flex;align-items:baseline;justify-content:space-between;gap:6px 20px;flex-wrap:wrap}
.dv-line h2 {font-size:clamp(25px,3.15vw,46px);line-height:1.25;color:var(--heading);margin:0;letter-spacing:-.04em}
.dv-choice {display:flex;gap:20px}
#devices button {background:none;border:0;padding:8px 0;border-radius:0;min-height:44px;color:var(--muted);touch-action:manipulation}
.dv-time {display:grid;grid-template-columns:repeat(13,minmax(0,1fr));gap:4px;margin:16px 0 12px}
.dv-time button {display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:6px;font-size:14px}
.dv-time button i {display:block;height:40px;width:min(20px,60%);background:currentColor;transform-origin:bottom}
.dv-time button:not(:hover,[aria-pressed=true]) i {opacity:.52}
.dv-tip, .dv-proof {color:var(--muted);margin:8px 0}
.dv-proof {max-width:54em;line-height:1.75}
.dv-proof p {margin:0 0 12px}
.dv-sum {font-weight:560;color:var(--heading);margin:14px 0 6px}
.dv-list {margin:0;padding:0;list-style:none}
.dv-list li {border-bottom:1px solid var(--dv-line)}
.dv-list a {
  display:grid;align-items:center;grid-template-columns:54px minmax(160px,22%) 1fr minmax(106px,auto) 22px;
  gap:clamp(14px,1.8vw,30px);padding-block:19px;color:var(--heading)
}
.dv-list .device-ink {width:100%;height:auto;stroke-width:1.15}
.dv-sign {display:grid;gap:3px;line-height:1.35}
.dv-sign bdi {font-weight:640;font-size:clamp(17px,1.7vw,24px)}
.dv-progress {height:6px;background:var(--soft)}
.dv-progress i {display:block;height:100%;background:currentColor;transform-origin:left}
.dv-amount {text-align:right;color:var(--muted);font-size:14px;overflow-wrap:anywhere}
.dv-amount b {color:var(--heading);font-size:clamp(21px,2.25vw,33px);font-weight:640;letter-spacing:-.03em}
.dv-first :is(.dv-amount b,.dv-progress) {color:var(--violet)}
.dv-list .dv-accent {font-size:19px;text-align:right}
@media(max-width:760px) {
  .dv-nav {gap:0 15px}
  .dv-nav a {min-height:44px;gap:5px}
  .dv-nav .device-ink {width:22px}
  body.reader .dv-nav + .hero {padding-block:22px 30px;gap:12px;grid-template-columns:minmax(0,1fr)}
  body.reader .dv-nav + .hero .hero-copy {padding:0}
  body.reader .dv-nav + .hero h1 {font-size:clamp(40px,12vw,64px);margin:16px 0}
  .dv-figures {margin:16px 0 12px}
  #devices {padding-block:28px 32px}
  .dv-time {grid-template-columns:repeat(6,minmax(0,1fr));gap:4px 0;margin:0}
  .dv-time button:first-child {grid-column:1/-1;align-items:flex-start;justify-content:center;min-width:48px;justify-self:start}
  .dv-time button i {height:24px;width:16px}
  .dv-list a {grid-template-columns:38px minmax(0,1fr) fit-content(43%) 16px;gap:10px 8px;padding-block:14px}
  .dv-progress {grid-row:2;grid-column:2/-1;height:5px}
  .dv-sign small {font-size:13px}
}
@media(max-width:390px) {
  .dv-nav {font-size:13px;gap:0 12px}
  .dv-nav .device-ink {width:18px}
  .dv-time button {font-size:13px}
  .dv-list a {grid-template-columns:30px minmax(0,1fr) fit-content(43%) 14px;column-gap:6px}
}
@media(prefers-reduced-motion:no-preference) {
  .dv-time i, .dv-progress i {transition:transform .2s ease}
}
@media(forced-colors:active) {
  .dv-progress i, .dv-time i {background:CanvasText;forced-color-adjust:none}
  .dv-nav a[aria-current], #devices button[aria-pressed=true] {color:LinkText}
}`;

function renderPage(page, pages, compare, timeZone) {
  const nonce = randomBytes(18).toString('base64');
  const {report, id, label} = page;
  const index = id === 'index';
  const title = esc(`${report.byline} · ${label} · ${report.year} 年报 | ContextStudio`);
  const attribution = report.estimatedInputs ? `其中 ${fmt(report.estimatedInputs)} 条按对话开始时间计入。` : '按发送时间归入对应的小时。';
  const meta = index ? `<meta name="contextstudio-devices" content="${report.year}">` : '';
  const footer = `</main>
    <footer class="site-footer page-width">
      <a href="index.html">ContextStudio · ${report.year}</a>
      <div class="footer-links"><a href="index.html#devices">设备列表</a><a href="#top">回到顶部 ↑</a></div>
    </footer>
    <script nonce="${nonce}">(${deviceControls})();</script>`;
  // Match the bundled reader's structural landmarks. Keep its cover, chapter
  // player, privacy projection, optional rankings, six skins and CSP intact.
  const html = renderWrappedShareHtml({report, nonce, wrappedDir: DEFAULT_WRAPPED_DIR})
    .replace('按设备的本地时间统计。<br>每一条输入都归入发送时的小时。',
      () => `统一按 ${esc(timeZone)} 统计。<br>${attribution}`)
    .replaceAll('按本机日期', () => `按 ${esc(timeZone)} 的日期`)
    .replace('读取示例月份中…', '选择月份查看明细。')
    .replace(/<span id="year-title">\d+<\/span>/, () => `<span id="year-title">${report.year}</span>`)
    .replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>${meta}`)
    .replace(/<meta property="og:title" content="[^"]*">/, () => `<meta property="og:title" content="${title}">`)
    .replace('</style>', () => css + '\n</style>')
    .replace('<body class="reader ', () => `<body data-skin="${report.theme}" class="reader `)
    .replace(/<a class="wordmark" href="[^"]*"/, '<a class="wordmark" href="index.html"')
    .replace(/<a [^<>]*>GitHub ↗<\/a>/, '')
    .replace(/<section class="page-width make-panel"[\s\S]*?<\/footer>/, () => footer)
    .replace('<p class="section-index">01　／　概览</p>', () => `<p class="section-index">01　／　${esc(label)}</p>`)
    .replace('<main>', () => '<main>' + navigation(page, pages))
    .replace(/<div class="hero-copy">[\s\S]*?(?=<figure class="art-figure">)/,
      () => intro(page, pages.slice(1), compare, timeZone))
    .replace('<section class="report page-width"', marker => (index ? comparison(pages, compare, nonce) : '') + marker);
  if (!html.includes('class="dv-nav ') || !html.includes('class="dv-figures"') ||
      html.includes('id="make"') || (index && !html.includes('id="machine-periods"'))) {
    throw Error('Unexpected device yearbook template');
  }
  return html;
}

export function renderDeviceBook(book, {
  theme = 'toybox', name = '我', includeUsage = true, includeTrends = true,
} = {}) {
  const {timeZone, devices, compare} = book;
  const year = reportYear(book.year);
  if (!year || !Array.isArray(devices) || devices.length < 1 || devices.length > 32 ||
      ![compare?.removedDays, compare?.removedInputs, compare?.removedSessions, compare?.overlapDays].every(validCount)) {
    throw Error('Invalid device yearbook');
  }
  if (typeof timeZone !== 'string' || !/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(timeZone)) throw Error('Invalid time zone');
  try { new Intl.DateTimeFormat('en', {timeZone}); } catch { throw Error('Invalid time zone'); }
  const options = {year, theme, name: sanitizeByline(name) || '我', includeUsage, includeTrends};
  const seen = new Set();
  const pages = [{id: 'index', label: devices.length > 1 ? '多机汇总' : '年度汇总', report: project(book.combined, options)}];
  for (const {id, label, platform, source} of devices) {
    if (typeof id !== 'string' || !/^device-[a-f0-9]{16}$/.test(id) || seen.has(id)) throw Error('Invalid device ID');
    if (!['macOS', 'Windows', 'Linux'].includes(platform)) throw Error('Invalid device platform');
    seen.add(id);
    // Retain normal display punctuation, but never echo a private path,
    // credential or address into the device picker or window title.
    const display = sanitizeByline(label) ? label.trim().replace(/[\u0000-\u001f\u007f]/g, ' ') : `${platform} ${seen.size}`;
    pages.push({id, label: display, platform, report: project(source, options)});
  }
  return new Map(pages.map(page => [page.id + '.html', renderPage(page, pages, compare, timeZone)]));
}
