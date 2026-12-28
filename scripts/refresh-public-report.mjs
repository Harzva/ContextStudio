// Rebuild only the already-published snapshot. Never read a user's profile or
// a private export here. Editorial captions apply only to this example.
import {createHash} from 'node:crypto';
import {withMarkNotices} from './recap/report-artwork.mjs';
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
// This historical case includes one published illustration of the thirteen
// agent totals. It is never used by the local generator or gallery entries.
const strip=readFileSync(new URL('../site/art/harzva-prompt-counts.webp', import.meta.url));
const counts=[4254,1762,1490,1327,832,556,552,99,53,50,26,22,18];
const titles=['Codex','WorkBuddy','Antigravity IDE','Bot Studio','Antigravity CLI','Kimi Code',
  'ZCode','Pi','Claude Code','OpenCode','Grok','CodeBuddy','Hermes'];
const order=trends.series.slice(1).map(t=>({name:t.name,n:t.months.reduce((v,m)=>v+(m?.all.n||0),0)})).sort((a,b)=>b.n-a.n);
if (createHash('sha256').update(strip).digest('hex')!=='e39dcb84ae70b923d033ee27e6a21e6300e732ae8fb2cd7c624455a12e64c495' ||
    order.length!==counts.length || order.some(({name,n},i)=>n!==counts[i]||name!==titles[i]))
  throw Error('Rebuild the published illustration for the current list of agents and counts.');
const style=`
#prompts #prompt-tool button { display:grid; justify-content:center; justify-items:center; align-content:start; text-align:center; gap:6px }
#prompt-tool .pt-emblem:not(.pt-atlas) { display:block; width:86px; height:32px; border-radius:5px; background:white url(data:image/webp;base64,${strip.toString('base64')}) 0 0 / 1118px 32px no-repeat }
#prompt-tool button:not(:first-child) .pt-size { display:none }
#prompt-tool button:first-child .pt-emblem { width:86px; height:32px }
#prompt-tool button:first-child .pt-size { font-size:14px; font-weight:620; color:inherit }
#prompt-tool button:first-child .pt-facts { display:grid; justify-content:center; gap:2px }
#prompt-tool .pt-name { letter-spacing:-.04em; }
#prompt-tool { grid-template-columns:repeat(7,minmax(0,1fr)); gap:0 12px }
${counts.map((_,i)=>'#prompt-tool button:nth-child('+(i+2)+') .pt-emblem { background-position-x:-'+(86*i)+'px }').join('\n')}
@media(max-width:990px){#prompt-tool{grid-template-columns:repeat(5,minmax(0,1fr))}}
@media(max-width:700px){#prompt-tool{grid-template-columns:repeat(4,minmax(0,1fr));gap:0 7px}#prompt-tool .pt-name{font-size:13px}}
@media(max-width:520px){#prompt-tool{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:350px){#prompt-tool{gap:0 3px}#prompt-tool .pt-name{font-size:12px}#prompt-tool .pt-emblem:not(.pt-atlas){max-width:86px}}
`;
const usage=report.insights.tokenUsage;
if(usage?.tokens!==13641944790 || usage.tokenSessions!==1090 || usage.tokenBreakdown?.cacheRead!==13338630674)
  throw Error('Review the public example usage before rebuilding.');
const sourceNote='<p class="yu-explain">数据来自 harzva 12 月 26 日保存的多工具年报。</p>';
const output = withMarkNotices(renderWrappedShareHtml({report, theme:report.theme, publicCase:true, nonce, projectCaptions:captions})
  .replace('<details class="pt-method">',caption+'<details class="pt-method">')
  .replace(/(<p class="yu-explain">[^<]*<\/p>)/, '$1'+sourceNote)
  .replace('</style>',()=>style+'</style>'));
if (process.argv.includes('--check')) {
  if (html !== output) throw Error('Run node scripts/refresh-public-report.mjs');
} else {
  writeFileSync(file,output);
}
