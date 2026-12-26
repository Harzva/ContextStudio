// Keep the video projection separate from the rich report. No projects,
// archives, arbitrary text, identifiers, prompt excerpts or absolute paths.
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { reportYear } from './annual-report.mjs';
import { buildWrappedReport } from './wrapped-bridge.mjs';

const read = (name, type = 'utf8') => readFileSync(new URL('./' + name, import.meta.url), type);
const motion = (file, type) => read('motion/' + file, type);
const sum = (values) => values.reduce((a, b) => a + b, 0);

export function buildMovieData(source, { year, name, includeCommands = false } = {}) {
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
      sources: [],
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

// All scripts and audio are bundled at install time. Only trusted local
// assets become executable code. Template tokens are substituted once.
export function renderMovieHtml(source, options = {}, nonce = randomBytes(18).toString('base64')) {
  const data = buildMovieData(source, options);
  if (!/^[A-Za-z0-9+/]{20,40}={0,2}$/.test(nonce)) throw Error('Invalid nonce');
  const sound = JSON.parse(motion('cues.json'));
  sound.calendar = calendarCues(data.active);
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
    ]
      .map((file) => read(file))
      .join('\n'),
    MASCOT: read('vendor/context-wrapped/docs/toybox-mascot.js'),
    MUX: motion('vendor/mp4-muxer.js') + '\n' + motion('vendor/webm-muxer.js'),
    DATA: safeJson(data),
    SOUND: safeJson(sound),
    METER: safeJson(JSON.parse(motion('meter.json'))),
    FILM: motion('scenes.js'),
    AUDIO: motion('sound.js'),
    PLAYER: motion('player.js'),
    EXPORT: motion('encode.js'),
    MUSIC: motion('music.mp3', 'base64'),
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
    },
  };
}
