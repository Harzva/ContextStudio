// A small, explicit data projection. Text, credentials, internal IDs,
// personal paths and trace archives are never embedded in the movie.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { randomBytes } from 'node:crypto';
import { automaticIconNames, loadMovieArtwork } from './movie-artwork.mjs';
import { reportYear } from './annual-report.mjs';
import { buildWrappedReport } from './wrapped-bridge.mjs';

const read = (name, type = 'utf8') => readFileSync(new URL('./' + name, import.meta.url), type);
const motion = (file, type) => read('motion/' + file, type);
const sum = (values) => values.reduce((a, b) => a + b, 0);

import { moviePlan, movieMusic, validMusic, pictureLabel, movieModelRows, movieIconNames } from '../web/movie-plan.js';
import {
  domains,
  intents,
  topics,
  lexicon,
  tools,
  sanitizeProject,
} from './vendor/context-wrapped/local/movie-vocabulary.mjs';

const positive = (n) => Number.isSafeInteger(n) && n > 0;
const list = (v) => (Array.isArray(v) ? v : []);
const cleanProject = (raw) =>
  typeof raw === 'string' &&
  !/[\\/@:]|(?:^|[_. -])(?:account|secret|token|password|key|bearer|credential|cookie|apikey|email|login|username|passwd|phone)(?:[_. -]|$)/i.test(
    raw,
  )
    ? sanitizeProject(raw)
    : '';
const vocab = (rows) => rows.map(([name]) => name);
function counts(rows, allowed, limit, ceiling, keepZeros = false) {
  const map = new Map();
  for (const { name, count } of list(rows).slice(0, 100).filter(Boolean))
    if (allowed.includes(name) && positive(count) && count <= ceiling) map.set(name, count);
  const safe = allowed.map((name) => ({ name, count: map.get(name) || 0 }));
  return keepZeros
    ? safe
    : safe
        .filter((r) => r.count)
        .sort((a, b) => b.count - a.count)
        .slice(0, limit);
}

// Never use a machine's login name or a generated workspace id as a project title.
const unusableLabel =
  /^(?:unknown|project|workspace|home|工程|项目|任务|untitled|unassigned|新建文件夹|会话|codex|claude|session|thread|sandbox|temp|tmp)[_\- .\d]*$/i;
export function movieProjectRows(projects, total) {
  const user = basename(homedir()).toLowerCase();
  const seen = new Set();
  return list(projects)
    .slice(0, 100)
    .filter((r) => r && positive(r.userInputs ?? r.inputs) && (r.userInputs ?? r.inputs) <= total)
    .map((r) => ({ name: cleanProject(r.project ?? r.name), inputs: r.userInputs ?? r.inputs }))
    .sort((a, b) => b.inputs - a.inputs)
    .filter(({ name }) => {
      const key = name.toLowerCase();
      if (!name || key === user || unusableLabel.test(name) || seen.has(key)) return false;
      if (/^[0-9a-f]{7,}$|[0-9a-f]{16,}|[a-z0-9]{30,}/i.test(name)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 6);
}

// A separately selected, single-year Context Wrapped summary replaces the
// native report for this film. Never concatenate overlapping histories.
export function wrappedMovieSource(r) {
  const year = reportYear(r?.year);
  const days = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000;
  const valid = (values, length, n) =>
    Array.isArray(values) &&
    values.length === length &&
    values.every((v) => Number.isSafeInteger(v) && v >= 0) &&
    sum(values) === n;
  if (
    !year ||
    !positive(r.total) ||
    !positive(r.sessions) ||
    !valid(r.daily, days, r.total) ||
    !valid(r.depth, 4, r.sessions) ||
    !valid(r.months, 12, r.total) ||
    !valid(r.hours, 24, r.total) ||
    !valid(r.weekdays, 7, r.total) ||
    !positive(r.longest) ||
    r.longest > r.total
  )
    throw Error('需要完整的单年 Context Wrapped 汇总，请检查逐日、时段与会话数据。');
  const months = Array(12).fill(0),
    weekdays = Array(7).fill(0);
  r.daily.forEach((n, i) => {
    const day = new Date(Date.UTC(year, 0, 1 + i));
    months[day.getUTCMonth()] += n;
    weekdays[(day.getUTCDay() + 6) % 7] += n;
  });
  if (months.some((n, i) => n !== r.months[i]) || weekdays.some((n, i) => n !== r.weekdays[i]))
    throw Error('所选汇总的月份或星期与逐日记录不符。');
  const i = r.insights || {};
  const portfolio = r.portfolio ?? i.portfolio;
  const redacted = r.sharePrefs?.projects === false ||
    [r, r.portfolio, i.portfolio, r.archive?.portfolio].some(p => p?.projectsRedacted || p?.publicProjects === false);
  const projects = redacted ? [] : list(portfolio?.projects ?? r.projects);
  return {
    year,
    granularity: 'day',
    sessions: { n: r.sessions, userInputs: r.total },
    daily: r.daily,
    hours: r.hours,
    longest: r.longest,
    depth: r.depth,
    months: r.months,
    estimatedInputs: r.estimatedInputs,
    tools: r.tools,
    commandRanking: i.commandRanking,
    commandInputs: list(i.commandRanking).length ? r.total : 0,
    projectCount: redacted ? 0 : portfolio?.totalProjects ?? i.projects ?? projects.length,
    projects,
    movieInsights: i,
  };
}

function extraStats(source, report, { includeProjects = false, includeInsights = false }) {
  const { total, sessions } = report;
  const agents = counts(report.tools, tools, tools.length, total);
  if (sum(agents.map((x) => x.count)) > total) throw Error('智能体输入量超过全年总数，请检查汇总。');
  const all = list(source.projects)
    .slice(0, 100)
    .filter((r) => r && positive(r.userInputs ?? r.inputs) && (r.userInputs ?? r.inputs) <= total);
  const rows = includeProjects ? movieProjectRows(all, total) : [];
  const count =
    positive(source.projectCount) && source.projectCount <= total ? source.projectCount : all.length;
  // Keep a histogram, not an unlabelled ranking. An imported sample may
  // contain only representative rows, so never infer a complete distribution.
  const bins = [0, 0, 0, 0];
  const coverage = all.reduce((n, r) => n + (r.userInputs ?? r.inputs), 0);
  if (all.length === count && coverage === total) {
    for (const r of all) {
      const n = r.userInputs ?? r.inputs;
      bins[n === 1 ? 0 : n < 10 ? 1 : n < 50 ? 2 : 3]++;
    }
  }
  const distribution = source.projectDistribution ?? bins;
  const complete =
    Array.isArray(distribution) &&
    distribution.length === 4 &&
    distribution.every((n) => Number.isSafeInteger(n) && n >= 0) &&
    sum(distribution) === count;
  const i = includeInsights ? source.movieInsights : null;
  const usage = i && {
    families: movieModelRows(i.modelFamilies, sessions, i.modelSessions),
    modelSessions: positive(i.modelSessions) && i.modelSessions <= sessions ? i.modelSessions : 0,
    tokens: positive(i.tokens) && positive(i.tokenSessions) && i.tokenSessions <= sessions ? i.tokens : 0,
    tokenSessions: positive(i.tokenSessions) && i.tokenSessions <= sessions ? i.tokenSessions : 0,
  };
  return {
    agents,
    hours: sum(report.hours) === total ? report.hours : [],
    portfolio: { count, rows, named: rows.length > 0, ...(complete ? { distribution } : {}) },
    ...(i
      ? {
          focus: {
            intents: counts(i.intents, vocab(intents), 5, total),
            topics: counts(i.topics, vocab(topics), 5, total),
            radar: counts(i.radar, vocab(domains), 8, total, true),
            words: counts(i.wordCloud, lexicon, 14, total),
          },
        }
      : {}),
    ...(usage && (usage.families.length || usage.tokens) ? { usage } : {}),
  };
}

function movieSettings({ preset = 'highlights', scenes = [], images = [], labels = [], music = 'starlight' }) {
  if (!validMusic(music)) throw Error('请选择内置配乐，或只保留音效。');
  if (
    !Array.isArray(scenes) ||
    scenes.length > 20 ||
    scenes.some((id) => typeof id !== 'string' || id.length > 20)
  )
    throw Error('场景选择无效。');
  if (
    !Array.isArray(images) ||
    images.length > 6 ||
    images.some(
      (x) =>
        typeof x !== 'string' ||
        x.length > 700000 ||
        !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(x),
    )
  )
    throw Error('最多选择六张由本机转换的图片。');
  if (
    !Array.isArray(labels) ||
    labels.length > images.length ||
    labels.some((label) => label !== pictureLabel(label))
  )
    throw Error('请检查作品标题，限 22 个字，不要使用链接、路径或账号。');
  return {
    preset,
    music,
    scenes: preset === 'custom' ? scenes : [],
    images,
    labels: images.map((_, i) => labels[i] || ''),
  };
}

export function buildMovieData(source, options = {}) {
  const { year, name, includeCommands = false, includeProjects = false, includeInsights = false } = options;
  if (typeof includeProjects !== 'boolean' || typeof includeInsights !== 'boolean')
    throw Error('Invalid movie privacy options');
  if (typeof includeCommands !== 'boolean') throw Error('Invalid command ranking option');
  if (includeCommands && !source.commandInputs) {
    throw Error('所选年份没有可统计的已授权输入。请关闭编程语言榜或重新授权并扫描。');
  }
  const target = reportYear(year ?? source.year);
  if (!target || source.year !== target) throw Error('请先选择有记录的报告年份。');
  const unsafe = /[\\/@:]|[\u202a-\u202e\u2066-\u2069]/u;
  const report = buildWrappedReport(
    {
      ...source,
      projects: [],
      sources: list(source.sources).filter(Boolean),
      tools: list(source.tools).filter(Boolean),
      commandInputs: includeCommands ? source.commandInputs : 0,
      commandRanking: includeCommands ? source.commandRanking : undefined,
    },
    { year: target, name: typeof name === 'string' && !unsafe.test(name) ? name : '' },
  );
  const { byline, total, sessions, days, longest, streak, daily, weekdays, months, depth, estimatedInputs } =
    report;
  if (!sessions || !total || !days || report.granularity !== 'day') {
    throw Error('该年没有可用的逐日记录。请在「数据源」授权并重新扫描。');
  }
  if (
    ![total, sessions, longest, days, streak, ...daily, ...depth].every(Number.isSafeInteger) ||
    sum(daily) !== total ||
    sum(weekdays) !== total ||
    sum(months) !== total ||
    sum(depth) !== sessions ||
    !longest ||
    sessions > total ||
    longest > total
  ) {
    throw Error('年报汇总与逐日记录不一致，请重新扫描。');
  }
  const active = [];
  daily.forEach((n, day) => {
    if (n) active.push({ date: new Date(Date.UTC(target, 0, day + 1)).toISOString().slice(0, 10), n, day });
  });
  return {
    year: target,
    byline,
    total,
    sessions,
    days,
    longest,
    streak,
    estimatedInputs,
    weekdays,
    months,
    depth,
    active,
    ranking: report.insights.commandRanking ?? [],
    ...extraStats(source, report, { includeProjects, includeInsights }),
  };
}

// Keep each active date on screen for at least a frame at 60 Hz, even on
// leap years. Reserve extra room for page turns and the first maximum.
export function calendarCues(active) {
  if (!active.length) throw Error('A movie needs at least one active day');
  const highest = Math.max(...active.map((x) => x.n));
  const peak = active.findIndex((d) => d.n === highest);
  const gaps = active.slice(1).map(({ date, day }, i) => {
    const change = date.slice(0, 7) !== active[i].date.slice(0, 7);
    return {
      base: 1 / 60 + (change ? 0.115 : 0) + (i === peak || i + 1 === peak ? 0.125 : 0),
      weight: 1 + Math.sqrt(Math.min(20, day - active[i].day - 1)) + (change ? 1 : 0),
    };
  });
  const calendar = [8.5];
  const scale = (8.15 - sum(gaps.map((g) => g.base))) / (sum(gaps.map((g) => g.weight)) || 1);
  for (const { base, weight } of gaps) calendar.push(calendar.at(-1) + base + scale * weight);
  return calendar.map((t) => Math.round(t * 1e6) / 1e6);
}

const safeJson = (value) =>
  JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'),
  );

// Neither source metadata nor imported reports can provide artwork or URLs.
function rankingNames(data, ids) {
  const agents = data.agents.map((v) => v.name);
  const families = (data.usage?.families ?? []).map((v) => v.name);
  return movieIconNames(ids.has('agents') ? agents : [], ids.has('models') ? families : []);
}

export function validateMovieIcons(icons) {
  const fail = () => {
    throw Error('图标无效。请在自定义短片中重新选择本机图片。');
  };
  if (!icons || typeof icons !== 'object' || Array.isArray(icons)) fail();
  const result = {};
  const keys = Object.keys(icons);
  if (keys.length > 27) fail();
  for (const name of keys) {
    if (!movieIconNames([name], []).length) fail();
    const url = icons[name];
    if (
      typeof url !== 'string' ||
      url.length > 140000 ||
      !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(url)
    )
      fail();
    const raw = Buffer.from(url.slice(22), 'base64');
    if (
      raw.length < 57 ||
      raw.readUInt32BE(8) !== 13 ||
      raw.toString('latin1', 12, 16) !== 'IHDR' ||
      raw.readUInt32BE(16) !== 160 ||
      raw.readUInt32BE(20) !== 160 ||
      raw.toString('latin1', raw.length - 8, raw.length - 4) !== 'IEND'
    )
      fail();
    result[name] = url;
  }
  return result;
}

function prepareMovie(source, options) {
  const data = buildMovieData(source, options);
  const settings = movieSettings(options);
  const plan = moviePlan(data, settings);
  // Selecting fewer scenes also removes optional sensitive labels and
  // analysis from the downloadable source, not just the rendered pixels.
  const ids = new Set(plan.chapters.map((x) => x.id));
  if (!ids.has('projects')) {
    data.portfolio.named = false;
    data.portfolio.rows = [];
  }
  if (!ids.has('race')) data.ranking = [];
  if (data.focus && !ids.has('topics')) {
    data.focus.topics = [];
    data.focus.intents = [];
  }
  if (data.focus && !ids.has('terms')) data.focus.words = [];
  if (data.focus && !ids.has('radar')) data.focus.radar = [];
  const names = rankingNames(data, ids);
  const custom = validateMovieIcons(options.icons === undefined ? {} : options.icons);
  settings.icons = Object.fromEntries(names.filter((name) => custom[name]).map((name) => [name, custom[name]]));
  if (!ids.has('models')) delete data.usage;
  return { data, settings, plan, names };
}

// Keep the synchronous renderer network-free for offline tools and samples.
export function renderMovieHtml(source, options = {}, nonce) {
  return renderPrepared(prepareMovie(source, options), nonce);
}

// Only the two user-initiated exporters call this path. Validate the cut and
// manual artwork first. Never pass a selection to the fixed-set downloader.
export async function generateMovie(source, options = {}, load = loadMovieArtwork) {
  const { autoIcons = true, hiddenIcons = [] } = options;
  if (typeof autoIcons !== 'boolean' || !Array.isArray(hiddenIcons) || hiddenIcons.length > 27 ||
      movieIconNames(hiddenIcons, []).length !== hiddenIcons.length)
    throw Error('图标选择无效。');
  const movie = prepareMovie(source, options);
  const icons = movie.settings.icons;
  const wanted = autoIcons && process.env.CONTEXTSTUDIO_NO_AUTO_ICONS !== '1'
    ? movie.names.filter((name) => !icons[name] && !hiddenIcons.includes(name) && automaticIconNames.includes(name))
    : [];
  const artwork = { automatic: 0, manual: Object.keys(icons).length, missing: 0 };
  if (wanted.length) {
    const verified = await load().catch(() => new Map());
    for (const name of wanted) {
      if (verified.has(name)) {
        icons[name] = verified.get(name);
        artwork.automatic++;
      } else artwork.missing++;
    }
  }
  const result = renderPrepared(movie, undefined, artwork.automatic > 0);
  result.summary.artwork = artwork;
  return result;
}

// All scripts and audio are bundled at install time. Only trusted local
// assets become executable code. Template tokens are substituted once.
function renderPrepared({ data, settings, plan }, nonce = randomBytes(18).toString('base64'), automatic = false) {
  if (!/^[A-Za-z0-9+/]{20,40}={0,2}$/.test(nonce)) throw Error('Invalid nonce');
  const sound = JSON.parse(motion('cues.json'));
  sound.calendar = calendarCues(data.active);
  sound.duration = plan.duration;
  const client = (file) =>
    read('../web/' + file)
      .replace(/^import [^\n]+\n/, '')
      .replace(/^export /gm, '');
  const assets = {
    NONCE: nonce,
    YEAR: String(data.year),
    TITLE: data.byline || '我',
    TOTAL: data.total.toLocaleString('zh-CN'),
    DAYS: data.days,
    SESSIONS: data.sessions,
    STREAK: data.streak,
    LONGEST: data.longest,
    LICENSE: [
      'vendor/context-wrapped/LICENSE',
      'motion/vendor/mp4-muxer.LICENSE',
      'motion/vendor/webm-muxer.LICENSE',
      ...(automatic ? [
        'motion/vendor/lobe-icons.LICENSE',
        'motion/vendor/kimi-code.LICENSE',
        'motion/vendor/bot-studio.LICENSE',
      ] : []),
    ]
      .map((file) => read(file))
      .join('\n'),
    MASCOT: read('vendor/context-wrapped/docs/toybox-mascot.js'),
    MUX: motion('vendor/mp4-muxer.js') + '\n' + motion('vendor/webm-muxer.js'),
    DATA: safeJson(data),
    SOUND: safeJson(sound),
    // No file paths come from the request. Offline HTML includes every choice
    // but only the selected recording is decoded for playback and export.
    SCORES: safeJson(Object.fromEntries(Object.keys(movieMusic).map((id) => [id, {
      audio: motion(id === 'starlight' ? 'music.mp3' : id + '.mp3', 'base64'),
      meter: JSON.parse(motion(id === 'starlight' ? 'meter.json' : id + '.json')),
    }]))),
    SETUP: safeJson(settings),
    OPTIONS: client('movie-plan.js') + '\n' + client('movie-editor.js'),
    CONTROLS: read('../web/movie-editor.css'),
    FILM: motion('scenes.js') + '\n' + motion('chapters.js'),
    AUDIO: motion('sound.js'),
    PLAYER: motion('player.js'),
    EXPORT: motion('encode.js'),
    FX: motion('ui.mp3', 'base64'),
  };
  const html = motion('player.html').replace(/@@([A-Z]+)@@/g, (_, key) => {
    if (!Object.hasOwn(assets, key)) throw Error('Unknown movie template field');
    return String(assets[key]);
  });
  return {
    html,
    nonce,
    summary: {
      year: data.year,
      total: data.total,
      sessions: data.sessions,
      days: data.days,
      commands: data.ranking.length,
      estimatedInputs: data.estimatedInputs,
      seconds: sound.duration,
      music: settings.music,
      agents: data.agents.length,
      projectCount: data.portfolio.count,
      chapters: plan.chapters.map(({ id, start, end }) => ({ id, start, end })),
      images: settings.images.length,
    },
  };
}
