#!/usr/bin/env node
// Local only. Preview, explicit staging and site compilation are separate
// operations. The caller decides whether to open a GitHub pull request.
import { lstat, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { parseArgs } from 'node:util';
import {
  entryName, entryText, fromReport, parseSubmission, publicPage, publicReport, saveSubmission, validateEntry,
} from './recap/gallery.mjs';

const root = fileURLToPath(new URL('../',import.meta.url));
const entries = join(root,'gallery/entries');
const site = join(root,'site');
const people = join(site,'people');
const help = [
  '从已有年报生成本机公开预览和一份投稿 JSON',
  '  node scripts/gallery.mjs --report <report.html> --alias <公开署名> [--theme toybox] [--out <文件夹>] [--video <公开网址>]',
  '只分享已公开的视频',
  '  node scripts/gallery.mjs --video <公开网址> --alias <公开署名> --year 2026',
  '检查并复制单个 JSON 到 gallery/entries，不提交、不上传',
  '  node scripts/gallery.mjs --stage <署名-年份.json>',
  '维护者检查投稿、构建页面、核对官网',
  '  node scripts/gallery.mjs --validate | --build | --check',
].join('\n');
const sum = a => a.reduce((s,n)=>s+n,0);
const fmt = v => v.toLocaleString('zh-CN');
const escape = text => text.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');

// A static, readable directory even when JavaScript is disabled. Author names
// and tool labels are validated separately before they get here.
function row(report, href, video) {
  const {byline,year,days,sessions,total,tools,months} = report;
  const author=escape(byline);
  const label=author+' 的 '+year+' 年';
  const links='<span class="book-links">'+
    (href ? '<a class="book-read" href="'+href+'" aria-label="读 '+label+'报">读年报<span aria-hidden="true"> ↗</span></a>' : '') +
    (video ? '<a class="book-video" href="'+escape(video)+'" aria-label="看 '+label+'视频"'+
      (video==='#video'?'':' target="_blank" rel="noopener noreferrer"')+'><span aria-hidden="true">▶ </span>看视频</a>' : '') +
    '</span>';
  const names=tools?.map(t=>t.name).join(' ')||'';
  const start='        <li data-tools="'+escape(names)+'"><span class="book-author"><b>'+author+'</b><small>'+year+' 年</small></span>';
  if (!href) return start+'<span class="book-only">年度短片 · '+new URL(video).hostname.replace(/^www\./,'')+'</span>'+links+'</li>';
  const peak=Math.max(...months);
  const path=months.map((v,i)=>'M'+(4+10*i)+' 38v-'+(v ? Math.max(2,Math.round(36*v/peak)) : 0)).join('');
  const caption=months.map((v,i)=>(i+1)+' 月 '+fmt(v)+' 条').join('，');
  const chart='<svg viewBox="0 0 118 40" width="118" height="40" role="img" aria-label="每月输入量，'+caption+'">' +
    '<title>'+caption+'</title><path d="M0 39H118" stroke="currentColor" opacity=".25"/>' +
    '<path d="'+path+'" stroke="currentColor" stroke-width="5" stroke-linecap="butt"/></svg>';
  const first=tools.reduce((a,b)=>a.count>=b.count?a:b);
  return start+'<span class="book-months">'+chart+'</span>' +
    '<span class="book-numbers"><span><b>'+fmt(days)+'</b> 个活跃日</span>' +
    '<span><b>'+fmt(sessions)+'</b> 场对话</span>' +
    '<span><b>'+fmt(total)+'</b> 条输入</span></span>' +
    '<span class="book-agent">'+tools.length+' 种智能体<small>最常用 '+escape(first.name)+'</small></span>' +
    links+'</li>';
}

async function regular(file, size) {
  const stat=await lstat(file);
  if (!stat.isFile() || stat.size > size) throw Error();
  return readFile(file,'utf8');
}
async function readEntry(file) {
  return parseSubmission(await regular(file,8192), basename(file));
}
async function list(dir) {
  try {
    if (!(await lstat(dir)).isDirectory()) throw Error();
    return (await readdir(dir)).sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}
async function output(file, previous, content, check) {
  if (previous === content) return;
  if (check) throw Error('Outdated site');
  await writeFile(file, content, {flag: previous === null ? 'wx' : 'w'});
}

async function build(check, validate) {
  const items = [];
  for (const file of await list(entries)) items.push(await readEntry(join(entries,file)));
  if (validate) {
    console.log('投稿格式检查通过，共 '+items.length+' 份。');
    return;
  }
  const existing=new Set(await list(people));
  if (items.length && !check) await mkdir(people,{recursive:true});
  // The original, already-published case retains its editorial captions.
  const main = await readFile(join(site,'report.html'),'utf8');
  const sample = JSON.parse(main.match(/globalThis\.WrappedExample = (.*?);<\/script>/)[1]);
  if (sample.byline !== 'harzva' || sample.year !== 2026 || sample.total !== 11350 ||
      sample.tools?.length !== 13 || sum(sample.months) !== sample.total) throw Error();
  const rows=[row(sample,'report.html?theme=toybox','#video')];
  for (const item of items.sort((a,b)=>b.year-a.year)) {
    if (!item.daily) {
      rows.push(row({byline:item.alias,year:item.year},null,item.video));
      continue;
    }
    const file=entryName(item)+'.html';
    const target=join(people,file);
    const old=existing.delete(file) ? await regular(target,4*1024*1024) : null;
    const nonce=old?.match(/<script nonce="([^"]+)"/)?.[1];
    await output(target,old,publicPage(item,nonce),check);
    rows.push(row(publicReport(item),'people/'+file+'?theme='+item.theme,item.video));
  }
  if (existing.size) throw Error('Unexpected or stale gallery pages');
  const file=join(site,'index.html');
  const home=await readFile(file,'utf8');
  const marker=/<!-- gallery:start -->[\s\S]*?<!-- gallery:end -->/g;
  if (home.match(marker)?.length !== 1) throw Error();
  const next=home.replace(marker,()=>['<!-- gallery:start -->',...rows,'        <!-- gallery:end -->'].join('\n'));
  await output(file,home,next,check);
  console.log('年报广场'+(check?'核对完成':'构建完成')+'，共 '+rows.length+' 份。');
}

let step='参数有误，请运行 node scripts/gallery.mjs --help';
async function run() {
  const {values:v}=parseArgs({options:{
    video:{type:'string'},year:{type:'string'},report:{type:'string'},alias:{type:'string'},theme:{type:'string'},out:{type:'string'},
    stage:{type:'string'},check:{type:'boolean'},build:{type:'boolean'},validate:{type:'boolean'},help:{type:'boolean'},
  }});
  if (v.help || !Object.keys(v).length) return console.log(help);
  const create=v.report!==undefined || v.video!==undefined;
  if ([create,v.stage,v.build,v.check,v.validate].filter(Boolean).length !== 1 ||
      Object.values(v).includes('') || (!create && (v.alias||v.theme||v.out||v.year)) ||
      (v.report && v.year) || (!v.report && v.theme)) throw Error();
  if (create) {
    step='请使用有逐日统计的单年报告、已支持的皮肤和公开英文署名。署名限 1 至 39 个字符，用英文字母、数字、连字符或单词间空格';
    const base=v.report ? await fromReport(v.report,v.alias,v.theme) : {version:1,alias:v.alias,year:Number(v.year)};
    if (v.video) step='请检查公开署名、年份与完整视频直链。去掉分享口令和跟踪参数，支持的平台见 gallery/README.md';
    const entry=validateEntry(v.video ? {...base,video:v.video} : base);
    step='无法创建预览文件夹';
    const parent=resolve(v.out||join(homedir(),'Downloads'));
    await mkdir(parent,{recursive:true,mode:0o700});
    const out=await mkdtemp(join(parent,'ContextStudio-share-'));
    const file=await saveSubmission(out,entry);
    console.log('已在本机生成 preview.html 和 '+file+'。没有上传文件。\n输出目录 '+out);
  } else if (v.stage) {
    step='请使用原样生成的投稿 JSON，不能包含项目、原话或其他字段';
    const entry=await readEntry(v.stage);
    const file=entryName(entry)+'.json';
    step='该署名和年份已存在，或投稿目录不可写。未覆盖旧稿';
    await list(entries);
    await mkdir(entries,{recursive:true});
    await writeFile(join(entries,file),entryText(entry),{flag:'wx'});
    console.log('已复制到 gallery/entries/'+file+'。尚未提交或上传。');
  } else {
    step='请检查投稿 JSON、同名页面和目录内容。维护者可以运行 node scripts/gallery.mjs --build 后再检查';
    await build(v.check,v.validate);
  }
}
run().catch(()=>{ console.error('未完成。'+step+'。'); process.exitCode=1; });
