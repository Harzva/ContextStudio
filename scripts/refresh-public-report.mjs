// Rebuild only the already-published snapshot. Never read a user's profile or
// a private export here. Editorial captions apply only to this example.
import {readFileSync, writeFileSync} from 'node:fs';
import {renderWrappedShareHtml} from '../packages/cli/lib/wrapped-bridge.mjs';

const file = new URL('../site/report.html', import.meta.url);
const html = readFileSync(file, 'utf8');
const report = JSON.parse(html.match(/globalThis\.WrappedExample = (.*?);<\/script>/)[1]);
const nonce = html.match(/<script nonce="([^"]+)"/)[1];
if (report.byline !== 'harzva' || report.year !== 2026 || report.total !== 11350)
  throw Error('Review the new public snapshot and its project captions before rebuilding.');
const captions = new Map([
  ['WeMediaBot', '给公众号排版，给小红书的笔记排期。'],
  ['OpenBot 多平台', '把任务交给电脑上的助手，随时查看进度、接手操作。'],
  ['Bot Studio 资产中心', '把演示片、封面、配乐和音效放在一起。'],
  ['ContextStudio', '把各个智能体的记录做成你正在看的这份年报。'],
  ['WeChatBot', '整理微信里的资料，起草回复。'],
  ['WatchPaw', '出门以后，看看家里的猫在做什么。'],
]);
if (report.projects.length!==captions.size || report.projects.some(p=>!captions.has(p.name)))
  throw Error('Review the example project list.');
const trends=report.insights.promptTrend;
if (trends?.series?.[0].months.reduce((n,m)=>n+(m?.all.n??0),0)!==11041)
  throw Error('Review the public example coverage before rebuilding.');
const caption='<p class="pt-note" id="case-coverage">截至 12 月 26 日。原年报有 11,350 条，复核时找回了 11,333 条，其中 11,041 条能计字数。12 月缺 17 条。上方短语榜保留原统计。</p>';
const output = renderWrappedShareHtml({report, theme:report.theme, publicCase:true, nonce, projectCaptions:captions})
  .replace('<details class="pt-method">',caption+'<details class="pt-method">');
if (process.argv.includes('--check')) {
  if (html !== output) throw Error('Run node scripts/refresh-public-report.mjs');
} else {
  writeFileSync(file,output);
}
