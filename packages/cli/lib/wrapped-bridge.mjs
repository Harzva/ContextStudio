import cliPackage from '../package.json' with { type: 'json' };
import { safeUsage } from './report-usage.mjs';
import {knownTool} from './source-label.mjs';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { reportYear } from './annual-report.mjs';
import { studioPages } from './annual-reader.mjs';
import { checkedTrend, safeRanking } from './command-ranking.mjs';
import { randomBytes } from 'node:crypto';

export const DEFAULT_WRAPPED_DIR = fileURLToPath(new URL('./vendor/context-wrapped/', import.meta.url));
export const DEFAULT_THEME = 'toybox';
export const WRAPPED_DISCLAIMER = 'ContextStudio 按本机日历统计，年报不含原始对话。';

export const WRAPPED_THEMES = Object.freeze([
  Object.freeze({ id: 'aurora', name: '极光年轮', alias: null }),
  Object.freeze({ id: 'dusk', name: '暮色云海', alias: 'k' }),
  Object.freeze({ id: 'swiss', name: '瑞士撞色', alias: 'l' }),
  Object.freeze({ id: 'celadon', name: '东方青绿', alias: 'm' }),
  Object.freeze({ id: 'paper', name: '纸艺 Bento', alias: 'n' }),
  Object.freeze({ id: 'toybox', name: '漫游手账', alias: 'o' }),
]);

export const ALLOWED_THEME_IDS = Object.freeze(WRAPPED_THEMES.map((t) => t.id));

const DOCS_COMMON = Object.freeze([
  'pricing.js',
  'persona.js',
  'themes.js',
  'badges.js',
  'toybox-mascot.js',
  'toybox-scenes.js',
  'chapters.js',
  'xray.js',
  'story.js',
  'exhibit.js',
  'score.js',
  'player.js',
  'viewer.js',
  'style.css',
]);

export const OPTIONAL_DOCS_PRE_CHAPTERS = Object.freeze([
  'toybox-extra-scenes.js',
  'language-race.js',
]);

export const REQUIRED_ASSETS = Object.freeze([
  'local/index.html',
  'local/share.js',
  ...DOCS_COMMON.map((f) => 'docs/' + f),
  'docs/reader.js',
]);

const SECRET_RE = /\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._~-]{10,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[A-Za-z0-9_-]{20,})\b/gi;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PRIVATE_ROOT_RE = /^(?:Users|Volumes|home|private|var|tmp|etc)$/i;

function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function cleanInt(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return 0;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

export function resolveWrappedDir(options = {}) {
  const explicit = typeof options === 'string'
    ? options
    : (options && typeof options === 'object' ? options.wrappedDir : '');
  const chosen = (typeof explicit === 'string' && explicit.trim())
    || (typeof process.env.CONTEXT_WRAPPED_DIR === 'string' && process.env.CONTEXT_WRAPPED_DIR.trim())
    || DEFAULT_WRAPPED_DIR;
  return path.resolve(chosen);
}

export function normalizeTheme(theme, themes = WRAPPED_THEMES) {
  if (typeof theme !== 'string') return DEFAULT_THEME;
  const key = theme.trim();
  if (!key) return DEFAULT_THEME;
  const lower = key.toLowerCase();
  const list = Array.isArray(themes) && themes.length ? themes : WRAPPED_THEMES;
  const hit = list.find(
    (t) => t.id === lower || (t.alias && t.alias.toLowerCase() === lower) || t.name === key
  );
  return hit && ALLOWED_THEME_IDS.includes(hit.id) ? hit.id : DEFAULT_THEME;
}

function loadThemesFromSource(themesFile) {
  try {
    const code = fs.readFileSync(themesFile, 'utf8');
    const sandbox = Object.create(null);
    sandbox.globalThis = sandbox;
    vm.runInNewContext(code, sandbox, { timeout: 1000 });
    const list = sandbox.WrappedThemes?.list;
    if (!Array.isArray(list) || list.length < 6) return WRAPPED_THEMES;
    return Object.freeze(
      Array.from(list, (t) =>
        Object.freeze({
          id: String(t.id),
          name: String(t.name),
          alias: typeof t.alias === 'string' && t.alias ? String(t.alias) : null,
        })
      )
    );
  } catch {
    return WRAPPED_THEMES;
  }
}

export function getWrappedMeta(options = {}) {
  const dir = resolveWrappedDir(options);
  const missingAssets = [];
  for (const rel of REQUIRED_ASSETS) {
    try {
      const st = fs.statSync(path.join(dir, rel));
      if (!st.isFile() || st.size <= 0) missingAssets.push(rel);
    } catch {
      missingAssets.push(rel);
    }
  }
  const available = missingAssets.length === 0;
  const themes = available
    ? loadThemesFromSource(path.join(dir, 'docs', 'themes.js'))
    : WRAPPED_THEMES;
  const hasAsset = file => {
    try {
      const st = fs.statSync(path.join(dir,'docs',file));
      return st.isFile() && st.size > 0;
    } catch { return false; }
  };
  const languageRace = available && hasAsset('language-race.js');
  const extraScenes = hasAsset('toybox-extra-scenes.js');

  return {
    available,
    extraScenes,
    languageRace,
    themes,
    defaultTheme: DEFAULT_THEME,
    scope: 'metadata-only',
    disclaimer: WRAPPED_DISCLAIMER,
    ...(available ? {} : { missingAssets }),
  };
}

function sanitizeLabel(raw, maxLen = 48) {
  if (typeof raw !== 'string') return '';
  let text = raw
    .replace(/[\u0000-\u001f\u007f<>'"`]+/g, ' ')
    .replace(SECRET_RE, '')
    .replace(EMAIL_RE, '')
    .replace(/https?:\/\/\S+/gi, '')
    .trim();
  if (!text) return '';
  if (text.includes('/') || text.includes('\\')) {
    const parts = text.split(/[/\\]+/).filter(Boolean);
    const tail = parts.at(-1) || '';
    if (!tail || PRIVATE_ROOT_RE.test(tail)) return '';
    text = tail;
  }
  text = text.replace(/^~+/, '').replace(/\s+/g, ' ').trim();
  if (!text || PRIVATE_ROOT_RE.test(text)) return '';
  return [...text].slice(0, maxLen).join('');
}

export function sanitizeByline(raw) {
  if (typeof raw !== 'string') return '';
  // Reject sensitive identifiers before stripping characters like @ and /.
  if (/[\\/@:]|[\u202a-\u202e\u2066-\u2069]/u.test(raw) ||
      raw.replace(SECRET_RE,'') !== raw || /(?:^|[^a-z0-9])sk-[\w-]{12,}/i.test(raw)) return '';
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f<>'"`/~\\@]+/g, '')
    .replace(SECRET_RE, '')
    .replace(EMAIL_RE, '')
    .replace(/https?:/gi, '')
    .replace(/[^\p{L}\p{N}_ -]/gu, '')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return '';
  const sliced = [...cleaned].slice(0, 18).join('');
  return /^[\p{L}\p{N}_-]{1,18}$/u.test(sliced) ? sliced : '';
}

export function mapSourceToTool(rawSource) {
  if (typeof rawSource !== 'string') return '';
  const trimmed = rawSource.trim();
  if (!trimmed) return '';
  const direct = knownTool(trimmed);
  if (direct) return direct;
  return sanitizeLabel(trimmed, 32);
}

function extractAvailableYears(rawMonths) {
  const years = new Set();
  if (Array.isArray(rawMonths)) {
    for (const row of rawMonths) {
      if (!row || typeof row !== 'object') continue;
      const m = /^(\d{4})-(\d{2})$/.exec(String(row.month || '').trim());
      if (!m) continue;
      const y = Number(m[1]);
      const mm = Number(m[2]);
      if (y >= 2000 && y <= 2099 && mm >= 1 && mm <= 12) years.add(y);
    }
  }
  return [...years].sort((a, b) => b - a);
}

function resolveTargetYear(explicitYear, reportYear, availableYears) {
  for (const candidate of [explicitYear, reportYear]) {
    if (candidate !== null && candidate !== undefined && candidate !== '' && typeof candidate !== 'boolean') {
      const y = Math.trunc(Number(candidate));
      if (Number.isFinite(y) && y >= 2000 && y <= 2099) return y;
    }
  }
  if (availableYears.length > 0) return availableYears[0];
  const nowYear = new Date().getFullYear();
  return nowYear >= 2000 && nowYear <= 2099 ? nowYear : 2026;
}

export function buildWrappedReport(studioReport = {}, options = {}) {
  let src = studioReport && typeof studioReport === 'object' ? studioReport : {};
  const opts = options && typeof options === 'object' ? options : {};

  const availableYears = extractAvailableYears(src.months);
  const year = resolveTargetYear(reportYear(opts.year), src.year, availableYears);
  // Old callers may pass an all-time report. Its global project/source
  // breakdowns cannot be attributed to any single year, even if it exists.
  if (src.year != null && Number(src.year) !== year) {
    src = {};
  } else if (availableYears.length > 1 || (availableYears.length && !availableYears.includes(year))) {
    const months = src.months.filter(row => String(row?.month || '').startsWith(year+'-') && /^20\d{2}-(0[1-9]|1[0-2])$/.test(row.month));
    const n = months.reduce((sum,m) => sum+cleanInt(m.sessions),0);
    const userInputs = months.reduce((sum,m) => sum+cleanInt(m.userInputs ?? m.inputs ?? m.count),0);
    src = { months, sessions:{n,userInputs} };
  }
  const daysInYear = isLeapYear(year) ? 366 : 365;
  const theme = normalizeTheme(opts.theme ?? src.theme ?? DEFAULT_THEME);
  const byline = sanitizeByline(opts.name ?? opts.byline ?? src.byline ?? '');

  // Monthly distribution: populate exact real counts for the selected year
  const months = new Array(12).fill(0);
  // A legacy session-only month series is still useful. Preserve its unit
  // through the JS API, never add it to input totals or input charts.
  const sessionMonths = Array.isArray(src.months) && !(Array.isArray(src.daily) && src.daily.some(cleanInt)) &&
    src.months.some(r=>r && cleanInt(r.sessions)) &&
    src.months.every(r=>r?.userInputs==null && r?.inputs==null && r?.count==null);
  if (Array.isArray(src.months)) {
    const hasObjects = src.months.some((item) => item && typeof item === 'object');
    if (hasObjects) {
      for (const row of src.months) {
        if (!row || typeof row !== 'object') continue;
        const m = /^(\d{4})-(\d{2})$/.exec(String(row.month || '').trim());
        if (!m || Number(m[1]) !== year) continue;
        const idx = Number(m[2]) - 1;
        if (idx >= 0 && idx < 12) {
          months[idx] += cleanInt(sessionMonths ? row.sessions : row.userInputs ?? row.inputs ?? row.count);
        }
      }
    } else {
      for (let i = 0; i < Math.min(12, src.months.length); i++) {
        months[i] = cleanInt(src.months[i]);
      }
    }
  }

  // Honest granularity: never synthesize fake daily timestamps, fake peak days, or fake streaks!
  const hasRealDaily =
    Array.isArray(src.daily) &&
    src.daily.length > 0 &&
    (src.granularity === 'day' || src.daily.some((v) => cleanInt(v) > 0));

  const daily = new Array(daysInYear).fill(0);
  let days = 0;
  let streak = 0;
  let peakDay = null;

  if (hasRealDaily) {
    let run = 0;
    let bestVal = 0;
    let bestIdx = -1;
    for (let i = 0; i < Math.min(daysInYear, src.daily.length); i++) {
      const val = cleanInt(src.daily[i]);
      daily[i] = val;
      if (val > 0) {
        days += 1;
        run += 1;
        if (run > streak) streak = run;
        if (val > bestVal) {
          bestVal = val;
          bestIdx = i;
        }
      } else {
        run = 0;
      }
    }
    if (bestIdx >= 0) peakDay = bestIdx;
    if (months.every((n) => n === 0)) {
      for (let i = 0; i < daysInYear; i++) {
        if (daily[i] > 0) {
          const mIdx = new Date(Date.UTC(year, 0, i + 1)).getUTCMonth();
          months[mIdx] += daily[i];
        }
      }
    }
  } else {
    days = cleanInt(src.days);
    streak = cleanInt(src.streak);
  }

  const granularity = hasRealDaily ? 'day' : 'month';

  const hours = Array.from({ length: 24 }, (_, i) =>
    hasRealDaily && Array.isArray(src.hours) ? cleanInt(src.hours[i]) : 0
  );

  const weekdays = new Array(7).fill(0);
  if (hasRealDaily) {
    for (let i = 0; i < daysInYear; i++) {
      if (daily[i] > 0) {
        const utcDay = new Date(Date.UTC(year, 0, i + 1)).getUTCDay();
        weekdays[(utcDay + 6) % 7] += daily[i];
      }
    }
  } else if (Array.isArray(src.weekdays) && src.weekdays.length === 7) {
    for (let i = 0; i < 7; i++) weekdays[i] = cleanInt(src.weekdays[i]);
  }

  const depth = Array.from({ length: 4 }, (_, i) =>
    Array.isArray(src.depth) ? cleanInt(src.depth[i]) : 0
  );
  const longest = cleanInt(src.longest);

  // Tools mapped cleanly from ContextStudio sources (or pre-built tools array)
  const toolTotals = new Map();
  const rawTools = Array.isArray(src.sources) && src.sources.length > 0
    ? src.sources
    : (Array.isArray(src.tools) ? src.tools : []);
  for (const item of rawTools) {
    if (!item || typeof item !== 'object') continue;
    const name = mapSourceToTool([item.source,item.name,item.tool].find(v=>typeof v==='string'&&v.trim()));
    if (!name) continue;
    const inputs = cleanInt(item.userInputs ?? item.inputs ?? item.count);
    const sess = cleanInt(item.sessions);
    const count = inputs;
    if (count <= 0) continue;
    const prev = toolTotals.get(name) || { name, count: 0, sessions: 0 };
    prev.count += count;
    prev.sessions += sess;
    toolTotals.set(name, prev);
  }
  const tools = [...toolTotals.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .map(({ name, count }) => ({ name, count }));

  // Projects mapped cleanly with strict label sanitization (zero path/secret/prompt leakage)
  const projects = [];
  const canShareProjects = opts.includeProjects !== false && src.sharePrefs?.projects !== false &&
    ![src,src.portfolio,src.insights?.portfolio,src.archive?.portfolio]
      .some(p=>p?.projectsRedacted || p?.publicProjects === false);
  if (canShareProjects && Array.isArray(src.projects)) {
    for (const row of src.projects.slice(0, 100)) {
      if (!row || typeof row !== 'object') continue;
      const name = sanitizeLabel(row.project ?? row.name ?? '', 48);
      if (!name) continue;
      const projSessions = cleanInt(row.sessions);
      const projInputs = cleanInt(row.userInputs ?? row.inputs ?? row.count);
      if (projSessions <= 0 && projInputs <= 0) continue;
      projects.push({
        id: 'proj-' + (projects.length + 1),
        name,
        sessions: projSessions,
        inputs: projInputs,
      });
    }
  }

  const rawSessions = typeof src.sessions === 'object' && src.sessions !== null
    ? cleanInt(src.sessions.n ?? src.sessions.count)
    : cleanInt(src.sessions);
  const rawUserInputs = typeof src.sessions === 'object' && src.sessions !== null
    ? cleanInt(src.sessions.userInputs ?? src.sessions.inputs)
    : cleanInt(src.total ?? src.userInputs);

  const monthsSum = months.reduce((acc, n) => acc + n, 0);
  const sessions = rawSessions;
  const tokenUsage = safeUsage(src.usage, sessions);
  const total = rawUserInputs || (sessionMonths ? 0 : monthsSum);
  const hasCommands = opts.includeCommands !== false && Array.isArray(src.commandRanking) && cleanInt(src.commandInputs) > 0;
  const ranking = hasCommands ? safeRanking(src.commandRanking, Math.min(src.commandInputs, total)) : [];

  // Optional statistics from future readers are omitted, never passed
  // through. A malformed v1 summary is still a data error.
  const promptTrend = hasCommands && src.promptTrend?.version === 1
    ? checkedTrend(src.promptTrend, {year,total,months,tools}) : undefined;

  // A directory and its counts say nothing about its product category.
  // Do not turn a session count into an input count, or guess deliverables.
  const portfolio = projects.length
    ? { totalProjects: Math.max(projects.length,cleanInt(src.projectCount),src.projects.length), publicProjects: true, projects }
    : null;

  return {
    year,
    total,
    days,
    sessions,
    createdSessions: sessions,
    longest,
    streak,
    months,
    ...(sessionMonths ? {monthUnit:'sessions'} : {}),
    hours,
    weekdays,
    depth,
    tools,
    projects,
    daily,
    byline,
    theme,
    granularity,
    estimatedInputs: cleanInt(src.estimatedInputs),
    metadataOnly: !hasCommands,
    pricingHidden: true,
    sharePrefs: {
      projects: canShareProjects,
      pricing: false,
      traces: false,
    },
    availableYears: [year],
    insights: {
      projects: projects.length,
      ...(hasCommands ? {commandRanking:ranking} : {}),
      ...(promptTrend ? {promptTrend} : {}),
      ...(tokenUsage ? {tokenUsage} : {}),
      peakDay,
      ...(portfolio ? { portfolio } : {}),
    },
    ...(portfolio ? { portfolio } : {}),
  };
}

function isBuiltWrappedReport(candidate) {
  return Boolean(
    candidate &&
    typeof candidate === 'object' &&
    typeof candidate.sessions === 'number' &&
    Array.isArray(candidate.months) &&
    candidate.months.length === 12 &&
    Array.isArray(candidate.daily) &&
    (candidate.daily.length === 365 || candidate.daily.length === 366)
  );
}

function extractReaderMarkup(localIndexHtml) {
  const iconMatch = localIndexHtml.match(/<link rel="icon".*?>/);
  const brandMatch = localIndexHtml.match(/<a class="wordmark".*?<\/a>/s);
  const musicMatch = localIndexHtml.match(/<button [^>]*id="music-toggle".*?<\/button>/s);
  const artMatch = localIndexHtml.match(/<figure class="art-figure".*?<\/figure>/s);
  const reportStart = localIndexHtml.indexOf('<section class="report page-width"');
  const mainEnd = localIndexHtml.indexOf('</main>');

  if (!iconMatch || !brandMatch || !musicMatch || !artMatch || reportStart < 0 || mainEnd < reportStart) {
    throw new Error('Invalid Context Wrapped local/index.html template structure');
  }

  const art = artMatch[0].replace('以便在本机生成年报', '以便查看这份年报');
  const sections = localIndexHtml
    .slice(reportStart, mainEnd)
    .replace(/<div class="(?:report-tools|export-row|share-prefs|closing-actions)".*?<\/div>/gs, '')
    .replace(/<div id="quote-control".*?<\/div>/s, '')
    .replace('导入本地记录后，数字与图形会换成你的年度轨迹。', '按记录覆盖的日期统计。')
    .replace('作者真实年报，仅展示汇总统计。', '仅统计作者选择公开的范围。')
    .replace(/[ \t]+$/gm, '')
    .trimEnd();

  return {
    icon: iconMatch[0],
    brand: brandMatch[0],
    music: musicMatch[0],
    art,
    sections,
  };
}

export function renderWrappedShareHtml({
  report,
  studioReport,
  theme,
  year,
  name,
  wrappedDir,
  nonce,
  publicCase = false,
  projectCaptions,
} = {}) {
  const dir = resolveWrappedDir({ wrappedDir });
  const meta = getWrappedMeta({ wrappedDir: dir });
  if (!meta.available) {
    const err = new Error('Context Wrapped rendering engine assets are unavailable');
    err.code = 'WRAPPED_UNAVAILABLE';
    err.missingAssets = meta.missingAssets;
    throw err;
  }

  const safeTheme = normalizeTheme(theme ?? report?.theme ?? studioReport?.theme ?? DEFAULT_THEME, meta.themes);
  let finalReport;
  if (isBuiltWrappedReport(report)) {
    // Reproject instead of cloning arbitrary fields into a public <script>.
    // Older exports still work without the optional text analysis or tools.
    if (!Number.isSafeInteger(report.year) || !reportYear(report.year) ||
        report.daily.length !== (isLeapYear(report.year) ? 366 : 365)) {
      throw Error('Expected a single calendar year with matching day counts');
    }
    if (year !== undefined && reportYear(year) !== report.year) {
      throw Error('Cannot relabel a report from another year');
    }
    const pf=report.portfolio ?? report.insights?.portfolio;
    const input = {
      year:report.year, byline:report.byline, usage:report.insights?.tokenUsage,
      sessions:report.sessions, total:report.total, longest:report.longest,
      days:report.days, streak:report.streak, daily:report.daily, depth:report.depth,
      months:report.monthUnit==='sessions' ? [] : report.months, hours:report.hours, weekdays:report.weekdays, tools:report.tools,
      granularity:report.granularity, estimatedInputs:report.estimatedInputs,
      sharePrefs:report.sharePrefs, projectsRedacted:report.projectsRedacted,
      publicProjects:report.publicProjects, portfolio:pf, insights:report.insights, archive:report.archive,
      projects:pf?.projects ?? report.projects, projectCount:pf?.totalProjects,
    };
    if (report.metadataOnly === false && Array.isArray(report.insights?.commandRanking)) {
      input.commandInputs=report.total;
      input.commandRanking=report.insights.commandRanking;
      input.promptTrend=report.insights.promptTrend;
    }
    finalReport=buildWrappedReport(input,{theme:safeTheme,year,name});
    // Public aliases may include a period and a space ("Mr. Cool").
    // Personal exports retain the existing compact display-name policy.
    const alias=report.byline;
    if (publicCase && name===undefined && typeof alias==='string' && alias.length<=39 &&
        /^[a-z0-9]+(?:(?:-|\.? )[a-z0-9]+)*$/i.test(alias) && sanitizeByline(alias)) {
      finalReport.byline=alias;
    }
  } else {
    finalReport = buildWrappedReport(report || studioReport || {}, {
      theme: safeTheme, year, name,
    });
  }
  const sessionValues = finalReport.monthUnit==='sessions' ? finalReport.months :
    report?.monthUnit==='sessions' ? report.months :
    (!finalReport.months.some(Boolean) ? report?.sessionMonths : null);
  if (Array.isArray(sessionValues) && sessionValues.length===12 && !finalReport.daily.some(Boolean)) {
    finalReport.sessionMonths=Array.from(sessionValues,cleanInt);
    finalReport.months=Array(12).fill(0);
    delete finalReport.monthUnit;
  }
  // Captions are a publishing decision, not a field accepted from imported data.
  if (publicCase && projectCaptions instanceof Map && finalReport.portfolio) {
    const items = finalReport.portfolio.projects.map(p => {
      const caption=projectCaptions.get(p.name);
      return typeof caption==='string' ? {...p,summary:caption} : p;
    });
    finalReport.portfolio.projects=items;
  }

  const localIndexHtml = fs.readFileSync(path.join(dir, 'local', 'index.html'), 'utf8');
  const shareCode = fs.readFileSync(path.join(dir, 'local', 'share.js'), 'utf8');
  const markup = extractReaderMarkup(localIndexHtml);

  const docsAssets = Object.fromEntries(
    [...DOCS_COMMON, 'reader.js'].map((file) => [
      file,
      fs.readFileSync(path.join(dir, 'docs', file), 'utf8'),
    ])
  );
  for (const optFile of OPTIONAL_DOCS_PRE_CHAPTERS) {
    try {
      const p = path.join(dir, 'docs', optFile);
      const st = fs.statSync(p);
      docsAssets[optFile] = st.isFile() && st.size > 0 ? fs.readFileSync(p, 'utf8') : '';
    } catch {
      docsAssets[optFile] = '';
    }
  }

  // The reader uses a sticky header while sound is on. Keep the title and
  // replay button below it in the iframe and in the downloaded file.
  docsAssets['style.css'] += `
    .music-on .lang-section { scroll-margin-top: 0; }
    @media (max-width: 540px) { .pf-filter { min-width:44px; } }
    @media (max-width: 370px) { .month-plot { column-gap:2px; } }
    @media (max-width: 319px) { .month-plot { grid-template-columns:repeat(4,1fr); } }
  `;

  if (path.resolve(dir) === path.resolve(DEFAULT_WRAPPED_DIR)) {
    markup.sections = studioPages(markup.sections, docsAssets, finalReport);
  }

  const sandbox = Object.create(null);
  sandbox.globalThis = sandbox;
  vm.runInNewContext(shareCode, sandbox, { timeout: 1000 });
  if (typeof sandbox.WrappedShare?.reader !== 'function') {
    throw new Error('Context Wrapped local/share.js did not expose WrappedShare.reader');
  }

  const safeNonce =
    typeof nonce === 'string' && /^[A-Za-z0-9+/=_-]{16,64}$/.test(nonce)
      ? nonce
      : randomBytes(18).toString('base64');

  let html = sandbox.WrappedShare.reader(
    { ...markup, ...docsAssets },
    finalReport,
    false,
    safeNonce
  );

  const attribution = finalReport.estimatedInputs
    ? '其中 '+cleanInt(finalReport.estimatedInputs)+' 条输入按会话开始时间统计。' : '';
  html = html.replace('由本机智能体离线生成 · 本页仅为公开托管的只读报告，不含原始对话日志。',
    '由 ContextStudio 在本机生成，不含原始对话。'+attribution);

  // Defensive guard: ensure toybox modules (including optional toybox-extra-scenes.js when present) precede chapters.js.
  const inlineTag = (src) =>
    '<script nonce="' + safeNonce + '">' + src.replace(/<\/script/gi, '<\\/script') + '</script>';
  const chaptersTag = inlineTag(docsAssets['chapters.js']);
  const preChapterFiles = [
    'badges.js',
    'toybox-mascot.js',
    'toybox-scenes.js',
    ...OPTIONAL_DOCS_PRE_CHAPTERS.filter((f) => Boolean(docsAssets[f])),
  ];
  const extraModules = preChapterFiles
    .filter((f) => docsAssets[f] && !html.includes(docsAssets[f].slice(0, 120)))
    .map((f) => inlineTag(docsAssets[f]));
  if (extraModules.length > 0 && html.includes(chaptersTag)) {
    html = html.replace(chaptersTag, () => extraModules.join('\n') + '\n' + chaptersTag);
  }

  let licenseText = '';
  for (const candidate of [path.join(dir, 'LICENSE'), path.join(DEFAULT_WRAPPED_DIR, 'LICENSE')]) {
    try {
      const text = fs.readFileSync(candidate, 'utf8').trim();
      if (text) { licenseText = text.replace(/--!?>/g, '-- >'); break; }
    } catch {}
  }
  if (licenseText && html.includes('</body>')) {
    const notice = '<!-- Context Wrapped v2.4.0 (https://github.com/Harzva/context-wrapped)\n' + licenseText + '\n-->\n';
    html = html.replace('</body>', () => notice + '</body>');
  }

  return path.resolve(dir) === path.resolve(DEFAULT_WRAPPED_DIR)
    ? studioReader(html, finalReport, publicCase)
    : html;
}

// Keep the bundled reader's six skins and data model. Route its copy action
// back to this repository, with the actual skin the visitor has selected.
function studioReader(html, report, publicCase) {
  const repo='https://github.com/Harzva/ContextStudio';
  const gallery='https://harzva.github.io/ContextStudio/';
  const year=reportYear(report.year);
  const start='自动汇总本机各智能体的真实输入，无需手动导入，生成 '+year+' 年度报告。下载 '+repo+' 主分支，在根目录用 Node.js 22.13+ 先运行 node scripts/resume.mjs --year '+year+'，优先复用已核对的网页和视频。已有私人多机目录按 docs/MULTI-DEVICE.md 汇总。缺少统计时才运行\n';
  const end='\n只在本机统计我的原话，不上传会话。交付互动年报、四张分享图、文案和带声音的竖屏视频，检查后告诉我保存位置。';
  if (!report.daily.some(cleanInt)) {
    const detail = [
      report.sessions && cleanInt(report.sessions).toLocaleString('zh-CN')+' 场对话',
      report.total && cleanInt(report.total).toLocaleString('zh-CN')+' 条输入',
    ].filter(Boolean).join('，');
    html = html.replace(/<p class="hero-deck">[^<]*<\/p>/, '<p class="hero-deck">' +
      (detail ? '这份记录里有 '+detail+'。' : '') + '没有逐日数据。</p>');
  }
  html=html.replace(/<section class="page-width privacy-manifesto"[^>]*>[\s\S]*?<\/section>/,
      '')
    .replace('CONTEXT WRAPPED <span>／</span> LOCAL','ContextStudio')
    .replace('你的年报，交给自己的智能体。','我也做一份')
    .replace('<a href="#make">怎么生成？</a>', '<a href="#make">怎么生成？</a>'+
      (publicCase ? '<button class="yr-link" type="button" hidden>复制年报链接</button><a href="./#gallery">分享广场 ↗</a>' : ''))
    .replace(/<div class="hero-tools" aria-label="支持的来源">[\s\S]*?<\/div>/,
      '<div class="hero-tools" aria-label="本机采集"><span>支持 14 种智能体</span><span>自动识别本机记录</span></div>')
    .replace(' · Context Wrapped">',' · ContextStudio">')
    .replace(' · Context Wrapped</title>',' · ContextStudio</title>')
    .replace(/<p>复制下面这段话，发给有本地文件权限的智能体。[^<]*<\/p>/,
      '<p>把下面的话交给本机的 Codex 或 Claude Code。切换皮肤，命令会一起更新。</p>')
    .replace(/<blockquote id="agent-request">[\s\S]*?<\/blockquote>/,
      '<blockquote id="agent-request">'+start+'node scripts/recap.mjs --local --year '+year+' --theme '+report.theme+end+'</blockquote>')
    .replace(/request\.textContent=request\.dataset\.original\+[^;]+;/,
      "request.textContent=request.dataset.original.replace(/--theme [a-z]+/, '--theme '+theme.id);")
    .replaceAll('https://github.com/Harzva/context-wrapped/releases/latest/download/context-wrapped.html',repo+'/releases/tag/v'+cliPackage.version)
    .replaceAll('https://github.com/Harzva/context-wrapped#本机使用',repo+'#readme')
    .replaceAll('https://github.com/Harzva/context-wrapped"',repo+'"')
    .replaceAll('href="https://harzva.online/context-wrapped/"','href="'+(publicCase?'./':gallery)+'"')
    .replace('<span>Context Wrapped</span>','<span>ContextStudio</span>')
    .replace('aria-label="Context Wrapped 首页"','aria-label="ContextStudio 首页"')
    .replace('>Context Wrapped</a>','>ContextStudio · Context Wrapped</a>')
    .replace('<a href="#portfolio-studio">工程版图 ↓</a>',html.includes('id="portfolio-studio"') ?
      '<a href="#portfolio-studio">做过的项目 ↓</a>' : '')
    .replace(/<a [^<>]*>GitHub 源码 ↗<\/a>/,'')
    .replace('查看本机命令','查看生成指南')
    .replace('下载离线工具','下载离线包');
  return html.replace(/[ \t]+$/gm,'');
}
