import {readFileSync} from 'node:fs';
import {reportYear} from './annual-report.mjs';

// A packaged or offline reader must not need a website request to copy the prompt.
// The text is generated alongside README.md by scripts/sync-annual-prompt.mjs.
export function annualPromptText() {
  return readFileSync(new URL('./annual-prompt.txt', import.meta.url), 'utf8').trimEnd();
}

export function withAnnualPrompt(html, year, theme, text = annualPromptText()) {
  if (!reportYear(year) || !/^[a-z]+$/.test(theme)) throw Error('Invalid yearbook settings');
  const message = text.replaceAll('2026', String(year)).replace('--theme toybox', '--theme ' + theme)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const section = '<p>把年报提示词交给本机的 Codex 或 Claude Code。已有的接着做，看完成品再决定要不要公开。</p>\n' +
    '      <details class="yearbook-prompt"><summary>查看提示词</summary>\n' +
    '        <blockquote id="agent-request">' + message + '</blockquote>\n' +
    '      </details>';
  const source = /(<h2 id="make-title">[^<]*<\/h2>\s*)<p>[^<]*<\/p>\s*(?:<details class="yearbook-prompt"><summary>[^<]*<\/summary>\s*)?<blockquote id="agent-request">[\s\S]*?<\/blockquote>(?:\s*<\/details>)?/;
  const style = '.yearbook-prompt summary {cursor:pointer;min-height:44px;padding:10px 0;font-weight:600;}\n' +
    '.yearbook-prompt blockquote {white-space:pre-wrap;}\n';
  if (!html.includes(style)) html = html.replace('.make-panel {', style + '.make-panel {');
  return html.replace(source, (_, title) => title + section);
}
