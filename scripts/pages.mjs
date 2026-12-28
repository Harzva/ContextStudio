#!/usr/bin/env node
// Local export only. This command has no GitHub client, uploader, or log reader.
import { lstat, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import {
  ALLOWED_THEME_IDS, DEFAULT_WRAPPED_DIR, renderWrappedShareHtml,
} from '../packages/cli/lib/wrapped-bridge.mjs';
import { checkedTrend, safeRanking } from '../packages/cli/lib/command-ranking.mjs';
import { safeUsage } from '../packages/cli/lib/report-usage.mjs';
import {deviceYear} from '../packages/cli/lib/annual-devices.mjs';
import {DeviceError} from '../packages/cli/lib/device-files.mjs';
import {renderDeviceBook} from '../packages/cli/lib/device-book.mjs';
import {readFilm,filmPage} from './recap/pages-film.mjs';
import { projectEntry, publicReport, validAlias } from './recap/gallery.mjs';

const help = [
  '把已有单年年报打包为个人 GitHub Pages 网站。只在本机生成文件。',
  '  node scripts/pages.mjs --report "report.html" --alias "River Song" [--theme toybox] [--out DIR] [--include-usage] [--include-trends]',
  '  node scripts/pages.mjs --devices "私人父目录" --year 2026 --alias River',
  '  node scripts/pages.mjs --video "已有成片.mp4" --year 2026 --alias River',
  '  --devices        只合并已同步的多机统计包，另存精简站点。不读取会话。',
  '  --video          可单独使用，或给单机、多机网页附上现成 MP4 / WebM（最多 90 MiB，原样复制含元数据）。',
  '  --year           多机或仅视频时指定四位年份。',
  '  --report         含逐日统计的单年 HTML。直接读取汇总，不重新扫描会话。',
  '  --alias          公开署名，支持英文字母、数字、连字符和单词间的空格。',
  '  --theme          默认皮肤，可选 ' + ALLOWED_THEME_IDS.join('、') + '。',
  '  --out            在指定目录下创建独立文件夹，默认在下载目录。',
  '  --include-trends  另附经校验的月度字数与固定短语统计。默认不公开这些数据。',
  '  --include-usage  另附可验证的 Token 合计、会话覆盖范围和可用的分类。默认不公开用量。',
].join('\n');

// Read one inert JSON assignment. Never execute or re-host imported scripts,
// markup, styles or templates. Reject ambiguous files with two reports.
function summary(html) {
  const matches = html.matchAll(/<script\b[^<>]*>\s*(?:globalThis\.WrappedExample|window\.CW_REPORTS)\s*=/gi);
  const first = matches.next().value;
  if (!first || !matches.next().done) throw Error();
  const tail = html.slice(first.index + first[0].length);
  const end = tail.search(/<\/script\s*>/i);
  if (end < 0) throw Error();
  const value = JSON.parse(tail.slice(0, end).trim().replace(/;$/, ''));
  return Array.isArray(value) && value.length === 1 ? value[0] : value;
}

function landing(report) {
  const href = './report.html?theme=' + report.theme;
  return [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="referrer" content="no-referrer">',
    '<meta http-equiv="refresh" content="0; url=' + href + '">',
    '<title>' + report.byline + ' 和 AI 的 ' + report.year + ' · ContextStudio</title></head>',
    '<body><main><a href="' + href + '">打开 ' + report.byline + ' 的 ' + report.year + ' 年报</a></main></body></html>',
    '',
  ].join('\n');
}

let step = '请检查参数，用 node scripts/pages.mjs --help 查看用法';
async function run() {
  const { values: v } = parseArgs({options: {
    devices:{type:'string'}, video:{type:'string'}, year:{type:'string'},
    report: {type: 'string'}, alias: {type: 'string'}, theme: {type: 'string', default: 'toybox'},
    out: {type: 'string'}, 'include-trends': {type: 'boolean'}, 'include-usage': {type: 'boolean'}, help: {type: 'boolean', short: 'h'},
  }});
  if (v.help || process.argv.length === 2) return console.log(help);
  if ((!v.report&&!v.devices&&!v.video) || (v.report&&v.devices) ||
      ['report','devices','video','out'].some(k=>v[k]==='') || !ALLOWED_THEME_IDS.includes(v.theme)) throw Error();
  if ((!v.report||v.year!==undefined)&&!/^20\d{2}$/.test(v.year??'')) throw Error();
  if (!v.report&&!v.devices&&(v['include-trends']||v['include-usage'])) throw Error();
  step = '请提供 1 至 39 个字符的公开英文署名，至少含一个英文字母。可用数字、连字符或单词间空格';
  // The host's byline is reserved in the shared directory only. A personal
  // site never contributes to that directory or uses the alias as a path.
  if (!validAlias(v.alias) && !/^harzva$/i.test(v.alias ?? '')) throw Error();
  step = '请选择已检查过的 MP4 或 WebM 成片，文件需完整且不超过 90 MiB';
  const film=v.video?await readFilm(v.video):null;
  const pages=new Map();
  let year=Number(v.year),report,usage;
  if(v.devices){
    step='请检查私人多机目录、年份和设备包';
    const {book}=await deviceYear({directory:v.devices,year});
    const files=renderDeviceBook(book,{name:v.alias,theme:v.theme,
      includeUsage:!!v['include-usage'],includeTrends:!!v['include-trends']});
    for(const [key,value] of files)pages.set(key,value);
    console.log('已核对 '+book.devices.length+' 台设备，'+book.combined.sessions.userInputs+' 条输入。请确认每台的展示名都可以公开。');
  }
  if(v.report){
    step = '请选择包含完整逐日、时段、会话及智能体汇总的单年 HTML 文件';
    const stat = await lstat(v.report);
    if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw Error();
    const source = summary(await readFile(v.report, 'utf8'));
    report = publicReport(projectEntry(source, 'Reader', v.theme));
    if(v.year!==undefined && year!==report.year)throw Error();
    year=report.year;
    report.byline = v.alias;
    usage = v['include-usage'] ? safeUsage(source.insights?.tokenUsage, report.sessions) : null;
    if (usage) report.insights.tokenUsage = usage;
    // The two optional public views are independent. Reproject both stats
    // through the fixed vocabulary, never copy markup or raw words.
    if (v['include-trends'] && source.metadataOnly === false) {
      step = '原报告的月度统计无法与年报核对，请检查原文件或不带 --include-trends 重试';
      const ranking = safeRanking(source.insights?.commandRanking, report.total);
      const trend = checkedTrend(source.insights?.promptTrend, report);
      if (ranking.length || trend) {
        report.metadataOnly = false;
        report.insights.commandRanking = ranking;
        if (trend) report.insights.promptTrend = trend;
      }
    }

    step = '请检查仓库中的年报模板文件';
    const page = renderWrappedShareHtml({report, publicCase: true, wrappedDir: DEFAULT_WRAPPED_DIR})
      .replaceAll('href="./#gallery"', 'href="https://harzva.github.io/ContextStudio/#gallery"')
      .replaceAll('href="./"', 'href="https://harzva.github.io/ContextStudio/"');
    if (!isDeepStrictEqual(summary(page), report)) throw Error();
    pages.set('report.html',page);
    pages.set('index.html',landing(report));
  }
  if(film){
    const filmFile=v.devices?'film.html':'index.html';
    const back=v.devices?'./index.html':v.report?'./report.html?theme='+v.theme:null;
    pages.set(filmFile,filmPage({year,alias:v.alias,file:film.name,link:back}));
    pages.set(film.name,film.bytes);
    if(back){
      const name=v.devices?'index.html':'report.html';
      const page=pages.get(name);
      if(!page.includes('<main>'))throw Error();
      pages.set(name,page.replace('<main>', '<main><a style="display:inline-block;padding:16px 0;font-weight:700;color:inherit" href="./'+filmFile+'#film">播放年度短片 ↗</a>'));
    }
    console.log('已选择原始成片。发布前请检查画面、声音、工程名和文件元数据，网页隐私开关不会修改视频。');
  }
  step = '无法创建新的静态网站文件夹，请检查输出目录';
  const parent = resolve(v.out ?? join(homedir(), 'Downloads'));
  await mkdir(parent, {recursive: true, mode: 0o700});
  const out = await mkdtemp(join(parent, 'ContextStudio-pages-' + year + '-'));
  const save = (name, text) => writeFile(join(out, name), text, {flag: 'wx', mode: 0o600});
  await save('.nojekyll','');
  for(const [file,body] of pages)await save(file,body);
  console.log('已在本机生成 '+[...pages.keys()].sort().join('、')+'、.nojekyll，尚未上传。');
  if(v.report||v.devices)console.log('发布前请检查署名、逐日统计、各时段分布和智能体名称。');
  if (report&&v['include-usage']) console.log(usage
    ? '已包含 Token 汇总，用量记录覆盖 ' + usage.tokenSessions + ' / ' + report.sessions + ' 场对话。'
    : '原报告没有可核验的 Token 汇总，已略过用量。');
  if (report&&v['include-trends']) console.log('月度字数' + (report.insights.promptTrend ? '已包含' : '已略过') +
    '，固定短语榜' + (report.insights.commandRanking?.length ? '已包含。' : '已略过。'));
  console.log('输出目录 ' + out);
}

run().catch(error => {
  if(error instanceof DeviceError){console.error(error.message);process.exitCode=1;return;}
  // Errors from imported JSON and the filesystem can expose private content.
  console.error('未完成。' + step + '。');
  process.exitCode = 1;
});
