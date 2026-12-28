#!/usr/bin/env node
// The picker owns the wording. Sync only the known prompt slots, never rebuild
// statistics or read a contributor's conversations to refresh these examples.
import {readFileSync, writeFileSync} from 'node:fs';
import {withAnnualPrompt} from '../packages/cli/lib/annual-prompt.mjs';
import '../site/pages-prompt.js';

const write = process.argv[2] === '--write';
if (process.argv.length > 3 || (process.argv[2] && !write && process.argv[2] !== '--check')) {
  throw Error('node scripts/sync-annual-prompt.mjs [--check | --write]');
}
const root = new URL('../', import.meta.url);
const message = globalThis.ContextStudioPrompt.message();
const files = new Map();
const read = path => readFileSync(new URL(path, root), 'utf8');
const fence = '```text\n';
const readme = read('README.md');
const start = readme.indexOf(fence, readme.indexOf('## 做一份自己的\n'));
const end = readme.indexOf('\n```', start);
if (start < 0 || end <= start || end > readme.indexOf('### 多台电脑怎么合并')) throw Error('Missing README prompt');
files.set('README.md', readme.slice(0, start + fence.length) + message + readme.slice(end));
files.set('site/prompt.txt', message + '\n');
files.set('packages/cli/lib/annual-prompt.txt', message + '\n');
for (const path of ['site/report.html', 'site/people/otis-2026.html', 'site/people/mr-cool-2026.html',
  ...['index', 'mac-studio', 'mac-mini', 'harzva', 'win-lenovo', 'linux-4090'].map(id => 'site/harzva/2026/' + id + '.html')]) {
  const page = read(path);
  const matches = [...page.matchAll(/<blockquote id="agent-request">[\s\S]*?--year (20\d\d) --theme ([a-z]+)[\s\S]*?<\/blockquote>/g)];
  if (matches.length !== 1) throw Error('Expected one embedded prompt in ' + path);
  const [, year, theme] = matches[0];
  const result = withAnnualPrompt(page, year, theme, message);
  if (!result.includes('<details class="yearbook-prompt">') ||
      !result.includes('<blockquote id="agent-request">' + globalThis.ContextStudioPrompt.message({theme}).replaceAll('2026', year) + '</blockquote>')) {
    throw Error('Unrecognized prompt panel in ' + path);
  }
  files.set(path, result);
}
const changed = [];
for (const [path, next] of files) {
  let previous;
  try { previous = read(path); }
  catch (e) { if (e.code !== 'ENOENT' || !path.endsWith('.txt')) throw e; }
  if (next === previous) continue;
  changed.push(path);
  if (write) writeFileSync(new URL(path, root), next);
}
if (!write && changed.length) throw Error('Run node scripts/sync-annual-prompt.mjs --write for ' + changed.join(', '));
console.log('Annual prompt:', files.size, 'copies checked,', changed.length, 'updated');
