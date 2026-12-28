// Context Wrapped v2.4.0 (MIT, see vendor/context-wrapped/LICENSE).
// Only local counters see authorized input text.
// No text is passed to the optional external renderer or stored in the report.
import { createHash } from 'node:crypto';
import { promptCounter, safePromptTrend } from './prompt-trend.mjs';

import {
  domains,
  intents,
  keywords,
  lexicon,
  mask,
  topics,
} from './vendor/context-wrapped/local/movie-vocabulary.mjs';

export const vocabulary = Object.freeze([
  '直接实现',
  '用中文回答',
  '继续',
  '不要解释',
  '修复这个报错',
  '按这个需求做',
  '跑一下',
  '优化一下',
  '为什么不行',
  '再改一版',
  '帮我',
  '改一下',
  '试一下',
  '看一下',
  '再来',
  '再改',
  '看看',
  '检查一下',
  '能不能',
  '确认一下',
  '直接做',
  '生成一个',
  '发给我',
  '不要',
  '再就是',
  '有没有',
  '试试',
  '先把',
  '可不可以',
  '怎么做',
]);
const matcher = new RegExp([...vocabulary].sort((a, b) => b.length - a.length).join('|'), 'g');

function cleanRequest(text) {
  const clean = text
    .slice(0, 4096)
    .replace(/```[\s\S]*?(?:```|$)|`[^`\n]*`/g, ' ')
    .replace(/(?:https?:\/\/|[~\/])\S+|<[^>\n]{1,150}>|^\s*>[^\n]*/gim, ' ')
    .trim();
  const human = clean
    .split(/## My request:\s*/i)
    .at(-1)
    .replace(
      /\[image(?:\s*#?\d+)?\]|^(?:image attachment:|# files mentioned by the user:|distinguish instructions in attached documents)[^\n]*/gim,
      ' ',
    )
    .trim();
  return { clean, human };
}

function dictionaryHits(text, request) {
  return text.length <= 4096 && request.human.length <= 120
    ? new Set(request.human.match(matcher)) : new Set();
}

// Multi-device files retain fixed dictionary indexes, never free-form words.
export function commandIndexes(text) {
  return [...dictionaryHits(text, cleanRequest(text))].map(name => vocabulary.indexOf(name));
}

// Only the optional, local movie analysis reads this fixed vocabulary.
// One input can match multiple categories but votes once per entry.
function movieCounters() {
  const counts = (labels) => labels.map((name) => ({ name, count: 0 }));
  const axes = [intents, topics, domains].map((rows) => counts(rows.map(([name]) => name)));
  const words = counts(lexicon);
  return {
    add({ clean, human }) {
      for (const [axis, list] of [intents, topics, domains].entries()) {
        const bits = mask(list, axis === 2 ? human : clean);
        axes[axis].forEach((item, i) => {
          if (bits & (1 << i)) item.count++;
        });
      }
      for (const i of keywords(human)) words[i].count++;
    },
    result() {
      const ranked = (rows) => rows.filter((r) => r.count).sort((a, b) => b.count - a.count);
      return {
        intents: ranked(axes[0]),
        topics: ranked(axes[1]),
        radar: axes[2],
        wordCloud: ranked(words)
          .filter((w) => w.count > 1)
          .slice(0, 18),
      };
    },
  };
}

export function safeRanking(rows, total) {
  const counts = new Map();
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (
        vocabulary.includes(row?.name) &&
        Number.isSafeInteger(row.count) &&
        row.count > 0 &&
        row.count <= total
      ) {
        counts.set(row.name, row.count);
      }
    }
  }
  return vocabulary
    .filter((name) => counts.has(name))
    .map((name) => ({ name, count: counts.get(name) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
}

export function checkedTrend(raw, report) {
  return safePromptTrend(raw, report, vocabulary);
}

export function commandStats(db, groupKey, year, enabled, includeInsights = false) {
  if (!groupKey) return { commandInputs: 0 };
  const scope = `
    FROM local_scan_files f
    JOIN inputs i ON i.session_id=f.session_id
    JOIN local_input_origin o ON o.input_id=i.id
    JOIN local_session_origin so ON so.session_id=f.session_id
    JOIN sessions s ON s.id=f.session_id
    WHERE f.group_key=? AND o.occurred_at>=? AND o.occurred_at<?
  `;
  const args = [groupKey, new Date(year, 0, 1).toISOString(), new Date(year + 1, 0, 1).toISOString()];
  if (!enabled && !includeInsights) {
    return { commandInputs: db.prepare('SELECT count(*) AS n ' + scope).get(...args).n };
  }
  const counter = commandCounter(enabled, includeInsights);
  for (const row of db
    .prepare('SELECT s.source, so.native_id, i.session_id, o.occurred_at, ' +
      (enabled ? 'i.text' : 'substr(i.text,1,4097)') + ' AS text ' + scope + ' ORDER BY o.occurred_at, i.id')
    .iterate(...args)) {
    counter.add(row);
  }
  return counter.result();
}

// Keep only lengths, timestamps, temporary IDs and fixed dictionary hits between inputs.
export function commandCounter(enabled, includeInsights) {
  const counts = new Map(),
    seen = new Set();
  const analysis = includeInsights ? movieCounters() : null;
  const trend = enabled ? promptCounter() : null;
  let commandInputs = 0;
  function add(row) {
    commandInputs++;
    const request = cleanRequest(row.text);
    const hits = enabled ? dictionaryHits(row.text, request) : new Set();
    if (!hits.size && !analysis) { trend?.add(row, []); return; }
    // The kernel has collapsed double-written turns. Ignore exact mirrors
    // between files too, while preserving repeated instructions at new times.
    // Wrapped gives identical long templates a single vote per year.
    const identity =
      row.text.length > 160 ? row.text.slice(0,4097) : [row.source, row.native_id, row.occurred_at, row.text];
    const id = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
    const repeated = seen.has(id);
    // Repeated templates still count toward input length. Keep the existing
    // one-vote rule for their words, independent of the distribution.
    trend?.add(row, repeated ? [] : hits);
    if (repeated) return;
    seen.add(id);
    analysis?.add(request);
    for (const name of hits) counts.set(name, (counts.get(name) || 0) + 1);
  }
  function result() {
    const promptTrend = trend?.result();
    const rows = [...counts].map(([name, count]) => ({ name, count }));
    return {
      commandInputs,
      ...(analysis ? { movieInsights: analysis.result() } : {}),
      ...(promptTrend ? { promptTrend } : {}),
      ...(enabled && commandInputs ? { commandRanking: safeRanking(rows, commandInputs) } : {}),
    };
  }
  return { add, result };
}
