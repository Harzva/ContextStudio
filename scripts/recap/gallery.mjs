// The public exchange format contains numbers, a public handle and fixed
// identifiers, plus an optional canonical video link. Never pass an imported object straight into a renderer.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ALLOWED_THEME_IDS, buildWrappedReport, renderWrappedShareHtml } from '../../packages/cli/lib/wrapped-bridge.mjs';
import { tools } from '../../packages/cli/lib/vendor/context-wrapped/local/movie-vocabulary.mjs';
import { movieSummary } from '../../packages/cli/web/movie-editor.js';

const sum = rows => rows.reduce((a, b) => a + b, 0);
const number = n => Number.isSafeInteger(n) && n >= 0 && n <= 1e9;
const numeric = (rows, n) => Array.isArray(rows) && rows.length === n && rows.every(number);
const schema = ['version','alias','year','theme','daily','hours','depth','longest','estimatedInputs','tools'];

function exactKeys(row, keys) {
  return !!row && typeof row === 'object' && !Array.isArray(row) &&
    Object.keys(row).length === keys.length && keys.every(key => Object.hasOwn(row,key));
}

// Keep punctuation and capitalization in the byline, but use stable, portable
// ASCII filenames. Never derive a public identity from the computer's name.
const slug = alias => alias.toLowerCase().replace(/\.? /g,'-');

export function validAlias(value) {
  return typeof value === 'string' && value.length <= 39 && /^[a-z0-9]+(?:(?:-|\.? )[a-z0-9]+)*$/i.test(value) &&
    /[a-z]/i.test(value) && !/^(?:harzva|contextstudio|admin|github|support|(?:sk|gh[pousr]|glpat|xox[baprs]|github-pat)-.+|(?:akia|asia)[0-9a-z]{16}|[a-f0-9]{24,})$/.test(slug(value));
}

// Never embed third-party HTML or follow the link at build time. Reject
// shorteners, credentials, tracking parameters, private share keys and paths.
export function validVideo(url) {
  return typeof url === 'string' && url.length <= 120 && [
    /^https:\/\/www\.bilibili\.com\/video\/BV[a-zA-Z0-9]{10}\/?$/,
    /^https:\/\/www\.zhihu\.com\/zvideo\/\d{10,24}\/?$/,
    /^https:\/\/www\.douyin\.com\/video\/\d{10,24}\/?$/,
    /^https:\/\/www\.xiaohongshu\.com\/explore\/[a-fA-F0-9]{24}\/?$/,
    /^https:\/\/(?:www\.youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)[\w-]{11}$/,
  ].some(pattern => pattern.test(url));
}

export function validateEntry(entry) {
  if (!entry || entry.version !== 1 || !validAlias(entry.alias) ||
      !Number.isInteger(entry.year) || entry.year < 2000 || entry.year > 2099)
    throw Error('Invalid public identity');
  const hasVideo = Object.hasOwn(entry,'video');
  if (hasVideo && !validVideo(entry.video)) throw Error('Expected a canonical public video link');
  if (exactKeys(entry,['version','alias','year','video'])) return entry;
  if (!exactKeys(entry,hasVideo ? [...schema,'video'] : schema) ||
      !ALLOWED_THEME_IDS.includes(entry.theme)) throw Error('Invalid public report schema');
  const { year, daily, hours, depth, longest, estimatedInputs, tools: sources } = entry;
  const days = (Date.UTC(year+1,0,1)-Date.UTC(year,0,1))/86400000;
  if (!numeric(daily,days) || !numeric(hours,24) || !numeric(depth,4) ||
      !number(longest) || !number(estimatedInputs) || !Array.isArray(sources) ||
      !sources.length || sources.length > tools.length) throw Error('Incomplete yearly summary');
  const seen = new Set();
  for (const row of sources) {
    if (!exactKeys(row,['name','count']) || !tools.includes(row.name) || seen.has(row.name) ||
        !number(row.count) || !row.count) throw Error('Invalid tool tally');
    seen.add(row.name);
  }
  const total = sum(daily), sessions = sum(depth);
  const bounds = [[1,1],[2,5],[6,20],[21,Infinity]];
  const last = depth.findLastIndex(n => n > 0);
  if (!total || !number(total) || !sessions || longest < bounds[last][0] || longest > bounds[last][1] ||
      total < sum(depth.map((n,i)=>n*bounds[i][0])) + longest - bounds[last][0] ||
      total > sum(depth.map((n,i)=>n*Math.min(longest,bounds[i][1]))) ||
      sum(hours) !== total || estimatedInputs > total ||
      sum(sources.map(row=>row.count)) !== total) throw Error('Inconsistent annual totals');
  return entry;
}

export const entryName = entry => slug(entry.alias) + '-' + entry.year;
export const entryText = entry => JSON.stringify(validateEntry(entry)) + '\n';

// Reject extra data, duplicate keys, unknown fields and hand-appended material.
// Contributions are the exact, small files produced by the local command.
export function parseSubmission(text, file) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 8192) throw Error('Invalid submission size');
  const value = validateEntry(JSON.parse(text));
  if (entryName(value)+'.json' !== file || text.replace(/\r\n/g,'\n') !== entryText(value))
    throw Error('Expected an unmodified gallery JSON file');
  return value;
}

export function projectEntry(source, alias, theme = 'toybox') {
  const {year, daily, hours, depth, longest, estimatedInputs = 0} = source;
  const entry = validateEntry({
    version:1, alias, year, theme, daily:[...daily], hours:[...hours], depth:[...depth],
    longest, estimatedInputs, tools:source.tools.map(({name,count})=>({name,count})),
  });
  const rebuilt=publicReport(entry);
  const same=(a,b)=>Array.isArray(a) && a.length===b.length && b.every((n,i)=>a[i]===n);
  if (rebuilt.total !== source.total || rebuilt.sessions !== source.sessions || rebuilt.days !== source.days ||
      !same(source.months,rebuilt.months) || !same(source.weekdays,rebuilt.weekdays))
    throw Error('Source totals do not match');
  return entry;
}

export function publicReport(entry) {
  validateEntry(entry);
  if (!entry.daily) throw Error('Video only');
  const {alias,year,theme,daily,hours,depth,longest,estimatedInputs,tools} = entry;
  const report = buildWrappedReport({
    year, daily, hours, depth, longest, estimatedInputs, tools,
    sessions:{n:sum(depth),userInputs:sum(daily)},
  }, {year,theme});
  report.byline = alias;
  report.sharePrefs.projects = false;
  return report;
}

export function publicPage(entry, nonce) {
  validateEntry(entry);
  if (!entry.daily) return '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
    '<meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>视频投稿预览 · ContextStudio</title><main><h1>' + entry.alias + ' 的 ' + entry.year + ' 年报</h1>' +
    '<p>本次只分享视频。打开链接核对作者和内容。</p><p><a rel="noreferrer noopener" href="' +
    entry.video + '">' + entry.video + '</a></p></main></html>';
  const report=publicReport(entry);
  return renderWrappedShareHtml({report,theme:entry.theme,publicCase:true,nonce})
    .replaceAll('href="./"', 'href="../#gallery"')
    .replaceAll('href="./#gallery"', 'href="../#gallery"')
    .replace('aria-label="ContextStudio 首页"', 'aria-label="返回分享广场"')
    .replace('<span>ContextStudio</span>','<span>分享广场</span>')
    .replace('<a href="../#gallery">分享广场 ↗</a>',entry.video ?
      '<a href="'+entry.video+'" target="_blank" rel="noopener noreferrer">看视频 ↗</a>' : '')
    .replace('由 ContextStudio 在本机生成，不含原始对话。','只分享汇总统计，已去掉原话和项目名。');
}

export async function saveSubmission(out, entry) {
  const page = publicPage(entry).replace('<button class="yr-link" type="button" hidden>复制年报链接</button>', '');
  const name = entryName(entry);
  const options = {flag:'wx',mode:0o600};
  await writeFile(join(out,'preview.html'), page.replaceAll('href="../#gallery"', 'href="https://harzva.github.io/ContextStudio/#gallery"'),options);
  await writeFile(join(out,name+'.json'),entryText(entry),options);
  return name+'.json';
}

export async function fromReport(file, alias, theme) {
  // movieSummary extracts the embedded JSON as inert text. No browser, eval,
  // user-supplied components, raw conversations or file paths are needed.
  const source = movieSummary(await readFile(file,'utf8'));
  return projectEntry(source,alias,theme);
}
