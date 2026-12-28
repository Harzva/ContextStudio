// Studio exports aggregate counts, not a work classification or personality.
// Render stable HTML first. The two small controls work offline with the same
// nonce as the rest of the reader. Leave the pinned upstream assets untouched.
import {readFileSync} from 'node:fs';
import {safeUsage} from './report-usage.mjs';

const asset = name => readFileSync(new URL('../web/' + name, import.meta.url), 'utf8');
const count = n => Number.isSafeInteger(n) && n > 0 ? n : 0;
const fmt = n => n.toLocaleString('zh-CN');
const time = n => String(n).padStart(2, '0') + ':00';
const sum = arr => arr.reduce((s, n) => s + count(n), 0);
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const label = v => typeof v === 'string' ? v.trim() : '';
const share = (n, total) => n === total ? '100%' :
  n * 1000 < total ? '不足 0.1%' : n * 1000 > total * 999 ? '超过 99.9%' :
  (n * 100 / total).toFixed(1).replace(/\.0$/, '') + '%';

function spanOfDays(r) {
  if (!Array.isArray(r.daily) || !r.daily.some(count)) return null;
  let run = 0, longest = 0, last = 0;
  const months = Array(12).fill(0), totals = Array(12).fill(0);
  const date = day => new Date(Date.UTC(r.year, 0, day + 1));
  const dayText = day => (date(day).getUTCMonth() + 1) + ' 月 ' + date(day).getUTCDate() + ' 日';
  r.daily.forEach((n, i) => {
    if (!count(n)) { run = 0; return; }
    const m = date(i).getUTCMonth();
    months[m]++;
    totals[m] += n;
    if (++run > longest) { longest = run; last = i; }
  });
  const full = months.findIndex((n, i) => n === new Date(Date.UTC(r.year, i + 1, 0)).getUTCDate());
  if (full >= 0) {
    const mon = full + 1;
    return [mon + ' 月，一天也没落下。', '从 1 号到 ' + months[full] + ' 号，发了 ' + fmt(totals[full]) + ' 条。',
      mon + ' 月有记录的天数', months[full] + ' 天，共 ' + fmt(totals[full]) + ' 条输入。'];
  }
  if (longest > 1) return ['一连 ' + longest + ' 天。', dayText(last - longest + 1) + ' 到 ' + dayText(last) + '，每天都聊过。',
    '最长连续记录', longest + ' 天。一天至少有一条输入才算。'];
  const high = Math.max(...r.daily.map(count)), day = dayText(r.daily.indexOf(high));
  const days = r.daily.filter(count).length;
  const body = days === 1 ? '这份记录只覆盖这一天。' : '有输入的日子一共 ' + fmt(days) + ' 天。';
  return [day + '，写了 ' + fmt(high) + ' 条。', body,
    '单日最高', day + '，' + fmt(high) + ' 条输入。'];
}


function tokenLabel(value) {
  if (value < 1e4) return fmt(value);
  const [base, unit] = value >= 1e8 ? [1e8,' 亿'] : [1e4,' 万'];
  return (value / base).toLocaleString('zh-CN',{maximumFractionDigits:2}) + unit;
}

function tokenSection(r) {
  const usage = safeUsage(r.insights?.tokenUsage, r.sessions);
  if (!usage) return null;
  const {tokens,tokenSessions,tokenBreakdown:part} = usage;
  const coverage = fmt(r.sessions) + ' 场对话里，' + fmt(tokenSessions) + ' 场记下了用量';
  const missing = tokenSessions < r.sessions ? '，其余 ' + fmt(r.sessions-tokenSessions) + ' 场留空。' : '。';
  const views = [['all',tokens]];
  if (part?.cacheRead && part.cacheRead < tokens) views.push(['rest',tokens-part.cacheRead]);
  const amounts = [], details = [];
  for (const [key,n] of views) {
    const attrs = ' data-account="' + key + '"' + (key==='rest' ? ' hidden' : '');
    amounts.push('<div'+attrs+'><p class="yu-amount">' + tokenLabel(n) + '<small>Token</small></p>' +
      '<p class="yu-whole">' + (key === 'rest' ? '已扣除缓存读取' : '有记录的对话合计') +
      (n >= 1e4 ? ' ' + fmt(n) + ' Token' : '') + '</p></div>');
    if (!part) {
      details.push('<p class="yu-unknown">只有总量，没法把输入、输出和缓存分开看。</p>');
      continue;
    }
    const rows = [['cacheRead','缓存读取'],['input','新输入'],['output','模型输出'],['cacheWrite','缓存写入']]
      .filter(([k]) => !(k === 'cacheRead' && key === 'rest'))
      .map(([k,title]) => '<div><dt>' + title + '</dt><dd><b>' + fmt(part[k]) + '</b><span>' +
        (part[k] ? share(part[k],n) : '0%') + '</span></dd></div>').join('');
    details.push('<dl class="yu-breakdown"' + attrs + ' aria-label="各项 Token 数和占比">' + rows + '</dl>');
  }
  const toggle = views.length > 1 ? '<div class="yu-toggle" role="group" aria-label="Token 统计范围" hidden>' +
    '<button type="button" data-scope="all" aria-pressed="true">含缓存读取</button>' +
    '<button type="button" data-scope="rest" aria-pressed="false">扣除缓存读取</button></div>' : '';
  const explain = (part?.cacheRead ? '模型再次读取缓存中的上下文，也会记入用量。' : '') +
    '一条短消息也可能带上前面的对话和工具结果。这里的数字没法直接换算成字数或费用。';
  const summary = '<a class="yu-jump" href="#usage"><b>已记录 ' + tokenLabel(tokens) +
    ' Token ↓</b><span>' + fmt(tokenSessions) + ' / ' + fmt(r.sessions) + ' 场有用量记录' +
    (part?.cacheRead ? ' · 含缓存读取' : '') + '</span></a>';
  const body = '<section id="usage" class="page-width report-section" aria-labelledby="yu-title">' +
    '<h2 id="yu-title">这些对话用了多少 Token？</h2>' +
    '<p class="yu-cover">' + coverage + missing + '</p><div class="yu-spread"><div class="yu-numbers">' +
    '<div aria-live="polite" aria-atomic="true">' + amounts.join('') + '</div>' + toggle +
    '</div>' + details.join('') + '</div><p class="yu-explain">' + explain + '</p></section>';
  return {summary,body};
}

function notes(r) {
  const values = [], sessions = count(r.sessions), longest = count(r.longest);
  const single = count(r.depth?.[0]), total = count(r.total);
  if (single && single < sessions && sum(r.depth) === sessions && longest > 1) {
    values.push([fmt(single) + ' 场对话，我只发了一条。', '最长的那场，光我就写了 ' + fmt(longest) + ' 条。',
      '只发了一条的对话', fmt(single) + ' 场，占 ' + fmt(sessions) + ' 场的 ' + share(single, sessions) + '。只数我的输入。']);
  } else if (longest > 1 && sessions) {
    values.push(['有一次，聊了 ' + fmt(longest) + ' 轮。', '这一年，我和 AI 一共聊了 ' + fmt(sessions) + ' 场。',
      '最长的一场对话', '我发了 ' + fmt(longest) + ' 条，不含助手的回复。']);
  }
  const span = spanOfDays(r);
  if (span) values.push(span);
  const hours = Array.isArray(r.hours) ? r.hours.map(count) : [];
  const peak = Math.max(...hours), h = hours.indexOf(peak);
  if (hours.length === 24 && peak > 0 && hours.lastIndexOf(peak) === h) {
    const night = hours[23] + sum(hours.slice(0, 5));
    values.push([time(h) + ' 到 ' + time((h + 1) % 24) + '，写得最多。',
      '把每天的这一个小时加起来，我发了 ' + fmt(peak) + ' 条。', '输入最多的时段',
      time(h) + '–' + time((h + 1) % 24) + ' 共 ' + fmt(peak) + ' 条。' +
      (night ? '深夜从 23:00 算到次日 05:00，共 ' + fmt(night) + ' 条。' : '')]);
  }
  const ranking = r.metadataOnly ? [] : r.insights?.commandRanking || [];
  const top = ranking[0];
  const tied = top && ranking[1]?.count === top.count;
  if (top && count(top.count)) values.push(['「' + top.name + '」' + (tied ? '并列第一。' : '排在第一。'),
    '我在 ' + fmt(top.count) + ' 条短指令里用过它。',
    tied ? '短语榜并列第一' : '短语榜第一名', '「' + top.name + '」出现在 ' + fmt(top.count) + ' 条短指令里。同一条里写两遍也只算一次。']);
  if (!values.length && total) values.push(['这一年，我写了 ' + fmt(total) + ' 条。', sessions ? '分在 ' + fmt(sessions) + ' 场对话里。' : '',
    '输入总数', fmt(total) + ' 条，只统计这份年报里的记录。']);
  if (!values.length) return '';
  const rows = values.map(([title, body, key, detail], i) =>
    '<li><span class="yr-seq" aria-hidden="true">' + String(i + 1).padStart(2, '0') + '</span>' +
    '<div><h3>' + esc(title) + '</h3><p>' + esc(body) + '</p></div>' +
    '<div hidden><h3>' + esc(key) + '</h3><p>' + esc(detail) + '</p></div></li>'
  ).join('');
  return '<div class="yr-head"><div><p class="section-index">06　／　' + esc(r.year) + '</p>' +
    '<h2 id="advice-title">翻了翻聊天记录</h2></div>' +
    '<div class="yr-switch" role="group" aria-label="回顾方式" hidden>' +
    '<button type="button" aria-pressed="true" data-notes="story">随手记</button>' +
    '<button type="button" aria-pressed="false" data-notes="numbers">看数字</button></div></div>' +
    '<ol class="yr-notes">' + rows + '</ol>';
}

function projects(r) {
  const pf = r.portfolio || r.insights?.portfolio;
  if (!pf || r.sharePrefs?.projects === false || pf.projectsRedacted || pf.publicProjects === false) return '';
  const rows = (Array.isArray(pf.projects) ? pf.projects : []).map(p => ({
    name: label(p?.name), summary: label(p?.summary), sessions: count(p?.sessions), inputs: count(p?.inputs)
  })).filter(p => p.name && (p.sessions || p.inputs));
  if (!rows.length) return '';
  // Zero on a row with positive input is also how older snapshots encode an
  // unknown session count. Avoid a second sort key or denominator for it.
  const keys = ['inputs','sessions'].filter(k => rows.every(p => p[k]));
  const primary = keys[0];
  if (primary) rows.sort((a,b) => b[primary] - a[primary]);
  const buttons = keys.map((k,i) => '<button type="button" data-order="' + k +
    '" aria-pressed="' + (i === 0) + '">' + (k === 'inputs' ? '按输入' : '按对话') + '</button>').join('');
  const total = primary && sum(rows.map(p => p[primary]));
  const unit = k => k === 'inputs' ? ' 条输入' : ' 场对话';
  const list = rows.map((p,i) => {
    const number = primary || (p.inputs ? 'inputs' : 'sessions');
    return '<li><button type="button" data-inputs="' + p.inputs + '" data-sessions="' + p.sessions +
      '" class="yr-project" aria-pressed="' + (i === 0) + '" aria-controls="project-details">' +
      '<span class="yr-seq" aria-hidden="true">' + String(i+1).padStart(2,'0') + '</span>' +
      '<span class="yr-name" dir="auto">' + esc(p.name) + '</span>' +
      '<span class="yr-count">' + fmt(p[number]) + unit(number) + '</span>' +
      (p.summary ? '<span class="yr-caption">' + esc(p.summary) + '</span>' : '') +
      '</button></li>';
  }).join('');
  const intro = '这 ' + fmt(rows.length) + ' 个项目' +
    (primary ? '共有 ' + fmt(total) + unit(primary) : '各自留下的记录') + '。';
  return '<section id="portfolio-studio" class="page-width report-section yr-projects" aria-labelledby="portfolio-title">' +
    '<div class="yr-head"><div><p class="section-index">02　／　项目</p><h2 id="portfolio-title">这一年，我在忙什么？</h2>' +
    '<p id="yr-project-total" class="section-intro">' + intro + '</p></div>' +
    (keys.length > 1 ? '<div class="yr-switch" role="group" aria-label="项目排序" hidden>' + buttons + '</div>' : '') +
    '</div><div class="yr-spread" data-measure="' + (primary || '') + '">' +
    '<figure id="project-details" hidden><div class="yr-plot"></div><figcaption aria-live="polite" aria-atomic="true"></figcaption></figure>' +
    '<ol class="yr-list">' + list + '</ol></div></section>';
}

// Match structural landmarks, not user text or encoded report data. A vendor
// upgrade that changes one of these needs an explicit integration review.
function splice(source, start, end, content) {
  const i = source.indexOf(start), j = source.indexOf(end, i + start.length);
  if (i < 0 || j < 0) throw Error('Unexpected yearbook landmark: ' + start);
  return source.slice(0,i) + content + '\n    ' + source.slice(j);
}

export function studioPages(sections, assets, r) {
  const info = r.insights || {};
  if (!r.signature && !['phrases','intents','topics','hotwords'].some(k => info[k]?.length)) {
    sections = splice(sections, '<section class="words-section ', '<section class="page-width atlas"', '');
  }
  const usage = tokenSection(r);
  const hasTrend = !r.metadataOnly && info.promptTrend;
  if (usage || hasTrend) {
    // LanguageRace inserts its comparison after #report at mount time.
    // Place the distribution immediately below, including for empty rankings.
    const start = sections.indexOf('id="report"');
    const end = sections.indexOf('</section>', start);
    if (start < 0 || end < 0) throw Error('Unexpected report summary');
    const pos = end + '</section>'.length;
    sections = sections.slice(0,end) + (usage?.summary || '') + sections.slice(end,pos) +
      '\n' + (hasTrend ? asset('prompt-trend.html') : '') + (usage?.body || '') + sections.slice(pos);
    if (usage) {
      assets['style.css'] += '\n' + asset('report-usage.css');
      assets['reader.js'] += '\n' + asset('report-usage.js');
    }
  }
  const note = notes(r);
  sections = splice(sections, '<section class="report-section page-width advice-section"', '<div class="closing-row">',
    '<section class="report-section page-width yr-outro" aria-label="年末回顾"' + (note ? '' : ' hidden') + '>' + note);
  assets['persona.js'] = '';
  // Only plain count summaries go through the Studio list. Keep rich Wrapped
  // portfolios (real tools, artifacts, links and categories) in their explorer.
  const pf = r.portfolio || info.portfolio || r.archive?.portfolio;
  const detailed = pf?.directions?.some(d => d.name !== '代码工程') ||
    pf?.projects?.some(p => p.url || p.tools?.length || p.models?.length || p.artifacts?.length ||
      p.direction && p.direction !== '代码工程' || p.category && p.category !== 'software');
  if (!detailed && !r.archive?.portfolio) {
    sections = splice(sections, '<section class="page-width report-section portfolio-section"', '<section class="month-section ', projects(r));
    if (!info.wordTraces && !r.wordTraces && !r.archive?.wordTraces) assets['xray.js'] = '';
  }
  if (!r.daily?.some(count)) {
    // Keep the pinned reader's mount points, but leave charts that depend on
    // individual days out of view when a legacy report has only monthly totals.
    const sessions = r.sessionMonths?.some(count);
    const values = sessions ? r.sessionMonths : r.months;
    const heading = sessions ? '每个月聊了几场？' : '每个月写了多少条？';
    const list = values.map((n,i) => n ? '<li>' + (i+1) + ' 月　' + fmt(n) +
      (sessions ? ' 场' : ' 条') + '</li>' : '').join('');
    const monthly = list ? '<section class="page-width report-section"><h2>' + heading + '</h2>' +
      '<ul>' + list + '</ul></section>' : '';
    sections = sections.replace('<section class="month-section ',monthly + '<section hidden class="month-section ');
    const omitted = ['#artwork','.art-caption','#watch-year','#overview-lede','.rhythm-section'];
    for (const [id,n] of Object.entries({days:r.days,streak:r.streak,total:r.total,sessions:r.sessions,longest:r.longest})) {
      if (!n) omitted.push('.stat-item:has(#stat-'+id+')');
    }
    if (!r.depth?.some(count)) {
      omitted.push('.depth-block','#collab-intro');
      if (!r.tools.length) omitted.push('.collab-section');
      else sections = sections.replace('一问一答，还是深入讨论？','用过哪些工具？');
    }
    assets['style.css'] += '\n' + omitted.join(',') + '{display:none!important}' +
       '\n.overview-stats {grid-template-columns:repeat(auto-fit,minmax(120px,1fr))!important}' +
       '\n.art-figure {min-height:0!important}';
  }
  // The public edition intentionally leaves private chapters out. Omit
  // empty charts and their film scenes instead of showing a warning or an
  // invented example. Number the remaining sections in reading order.
  const hasProjects = sections.includes('id="portfolio-studio"') && r.sharePrefs?.projects !== false;
  const hasPhrases = !r.metadataOnly && (info.commandRanking ?? info.phrases)?.length;
  if (!hasPhrases) assets['language-race.js'] = '';
  const labels = ['概览', '月份', '作息', '智能体'];
  let chapter = 0;
  sections = sections.replace(/(?:01|03|04|05) <span>／<\/span> (?:YEAR IN REVIEW|MONTH BY MONTH|TIME &amp; RHYTHM|HOW YOU WORKED)/g,
    () => '0' + (chapter + 1 + (chapter > 0 && hasProjects ? 1 : 0)) + '　／　' + labels[chapter++])
    .replace('06　／　', hasProjects ? '06　／　' : '05　／　')
    .replace('<p class="section-index">HOW IT IS COUNTED</p>', '')
    .replace(/<details><summary>这些数字怎么算？<\/summary>[\s\S]*?<p id="archive-note">/,
      '<details><summary>这些数字怎么算？</summary><p>按本机日期统计。当天至少发过一条消息，就算一个活跃日。' +
      '每一轮只数我的输入。没有记录的日子也可能是缺了数据。</p>' +
      (hasPhrases ? '<p>短语榜按固定词表匹配，同一条短指令里重复出现的词只记一次。2018 年的榜单是趣味示意。</p>' : '') +
      '<p id="archive-note">');
  const skip = ['advice'];
  if (!hasProjects || !pf?.projects?.length) skip.push('projects');
  if (!r.signature && !info.nudges && !info.phrases?.length) skip.push('phrase');
  if (!r.depth?.some(count) && !r.longest) skip.push('depth');
  if (!r.daily?.some(count)) skip.push('calendar','rhythm','peak','year');
  const marker = 'const frames = scenes.length*FRAMES;';
  if (!assets['chapters.js'].includes(marker)) throw Error('Unexpected yearbook scenes');
  assets['chapters.js'] = assets['chapters.js'].replace(marker,
    'scenes = scenes.filter(k => !' + JSON.stringify(skip) + '.includes(k));\n    ' + marker);
  assets['chapters.js'] = assets['chapters.js']
    .replace(String.raw`/^[\p{L}\p{N}_-]{1,18}$/u`, String.raw`/^[\p{L}\p{N}_ .-]{1,39}$/u`)
    .replaceAll("'Context Wrapped'", "'ContextStudio'");
  for (const file of ['toybox-scenes.js','toybox-extra-scenes.js']) {
    if (!assets[file]) continue;
    // Keep each scene's geometry, timing and contrast, without the dotted
    // stock backdrops. The pinned dependency itself stays byte-for-byte intact.
    assets[file] = assets[file]
      .replaceAll("'Context Wrapped'", "'ContextStudio'")
      .replace('Context Wrapped $' + '{data.year}', 'ContextStudio $' + '{data.year}')
      .replace('s.length > 20','s.length > 39')
      .replace('_ .-]{1,20}', '_ .-]{1,39}')
      .replace(/(function paint(Cream|Indigo|Cobalt|Sky)Backdrop\([^)]*\) \{)[\s\S]*?\n  \}/g,
        (_, signature, type) => signature + '\n    ctx.save(); ctx.fillStyle="' +
          (type === 'Cream' ? '#fff' : '#1b1b1b') + '"; ctx.fillRect(0,0,w,h); ctx.restore();\n  }')
      .replaceAll('#2338a8','#b43120');
  }
  if (!info.median && !info.deepInputs) {
    const longest = count(r.longest);
    const body = longest ? '<p class="chart-insight">最长的一场对话，我写了 ' + fmt(longest) + ' 条。</p>' : '';
    sections = sections.replace(/<p class="chart-insight" id="depth-insight">.*?<\/p>/, body);
  }
  if (!info.toolTasks?.length) {
    sections = sections.replace('常见动作 · 输入数','输入数');
    assets['exhibit.js'] = assets['exhibit.js'].replace(/<span class="tool-action">[^<]*<\/span>/,'');
  }
  // Mount only inside the pinned reader. Reuse its clock, audio analyser
  // and day bars. No extra animation loop or dependency for other skins.
  const art = 'art.innerHTML = artSVG(report,true);';
  if (!assets['exhibit.js'].includes(art)) throw Error('Unexpected yearbook cover');
  assets['exhibit.js'] = asset('annual-cover.js') + '\n' + assets['exhibit.js'].replace(art,
    art + '\n      if (drawStudioCover(art, theme, report)) return;');
  assets['story.js'] = assets['story.js']
    .replace("'，一天聊了 ' + fmt(r.daily[peak]) + ' 次。'", "'，我发了 ' + fmt(r.daily[peak]) + ' 条。'")
    .replace('点选月份，查看活跃天数、最忙的一天和常用工具。', '点一个月，看看那个月的记录。')
    .replace('仅统计有有效输入的会话。若包含可匹配的 Codex 或 Claude 用量，会累加可核对的计数增量或去重后的消息用量。缺少记录时不推算。',
      '只统计有输入的对话。这份年报不包含对话原文。');
  assets['style.css'] += '\n' + asset('annual-reader.css');
  assets['reader.js'] += '\n' + asset('annual-reader.js');
  if (!r.metadataOnly && info.promptTrend) {
    assets['style.css'] += '\n' + asset('prompt-trend.css');
    assets['reader.js'] += '\n' + asset('prompt-trend.js');
  }
  return sections;
}
