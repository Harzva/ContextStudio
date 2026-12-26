// Context Wrapped v2.4.0 (MIT, see vendor/context-wrapped/LICENSE).
// Only this local, fixed vocabulary ever gets to see authorized input text.
// No text is passed to the optional external renderer or stored in the report.
import { createHash } from 'node:crypto';

const vocabulary = [
  '直接实现','用中文回答','继续','不要解释','修复这个报错','按这个需求做','跑一下','优化一下','为什么不行','再改一版',
  '帮我','改一下','试一下','看一下','再来','再改','看看','检查一下','能不能','确认一下',
  '直接做','生成一个','发给我','不要','再就是','有没有','试试','先把','可不可以','怎么做',
];
const matcher = new RegExp([...vocabulary].sort((a,b)=>b.length-a.length).join('|'), 'g');

function commands(text) {
  if (text.length > 4096) return [];
  const clean = text.replace(/```[\s\S]*?(?:```|$)|`[^`\n]*`/g,' ')
    .replace(/(?:https?:\/\/|[~\/])\S+|<[^>\n]{1,150}>|^\s*>[^\n]*/gim,' ').trim();
  const human = clean.split(/## My request:\s*/i).at(-1)
    .replace(/\[image(?:\s*#?\d+)?\]|^(?:image attachment:|# files mentioned by the user:|distinguish instructions in attached documents)[^\n]*/gim,' ').trim();
  return human.length <= 120 ? new Set(human.match(matcher)) : [];
}

export function safeRanking(rows, total) {
  const counts = new Map();
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (vocabulary.includes(row?.name) && Number.isSafeInteger(row.count) && row.count>0 && row.count<=total) {
        counts.set(row.name, row.count);
      }
    }
  }
  return vocabulary.filter(name=>counts.has(name)).map(name=>({name,count:counts.get(name)}))
    .sort((a,b)=>b.count-a.count).slice(0,10);
}

export function commandStats(db, groupKey, year, enabled) {
  if (!groupKey) return { commandInputs:0 };
  const scope = `
    FROM local_scan_files f
    JOIN inputs i ON i.session_id=f.session_id
    JOIN local_input_origin o ON o.input_id=i.id
    JOIN local_session_origin so ON so.session_id=f.session_id
    JOIN sessions s ON s.id=f.session_id
    WHERE f.group_key=? AND o.occurred_at>=? AND o.occurred_at<?
  `;
  const args = [groupKey,new Date(year,0,1).toISOString(),new Date(year+1,0,1).toISOString()];
  if (!enabled) {
    return { commandInputs:db.prepare('SELECT count(*) AS n '+scope).get(...args).n };
  }
  const counts = new Map(), seen = new Set();
  let commandInputs = 0;
  for (const row of db.prepare('SELECT s.source, so.native_id, o.occurred_at, substr(i.text,1,4097) AS text '+scope).iterate(...args)) {
    commandInputs++;
    const hits = commands(row.text);
    if (!hits.size) continue;
    // The kernel has collapsed double-written turns. Ignore exact mirrors
    // between files too, while preserving repeated instructions at new times.
    // Wrapped gives identical long templates a single vote per year.
    const identity = row.text.length>160 ? row.text : [row.source,row.native_id,row.occurred_at,row.text];
    const id = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
    if (seen.has(id)) continue;
    seen.add(id);
    for (const name of hits) counts.set(name, (counts.get(name)||0)+1);
  }
  const rows = [...counts].map(([name,count])=>({name,count}));
  return { commandInputs, ...(commandInputs ? { commandRanking:safeRanking(rows, commandInputs) } : {}) };
}
