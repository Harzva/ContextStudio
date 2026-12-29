// Local, explicit opt-in export. No credentials, GitHub API or network I/O.
// Only rebuild pages selected by the author. Never copy the original site.
import {lstat, mkdir, mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {homedir} from 'node:os';
import {parseArgs} from 'node:util';
import {randomBytes} from 'node:crypto';
import {deviceReportId} from './device-book.mjs';
import {readFilm,filmPage} from './pages-film.mjs';
import {projectEntry, publicReport, validAlias} from './public-yearbook.mjs';
import {DEFAULT_WRAPPED_DIR, renderWrappedShareHtml} from './wrapped-bridge.mjs';

const help = command => [
  command+' --report report.html --repo 作者/仓库名',
  command+' --site ./site --list',
  command+' --site ./site --all --repo 作者/仓库名 [--listed] [--video 短片.mp4]',
  '在本机准备小模书和 GitHub Pages 共用的 2026 年报。不会上传。',
  '  --report 报告.html    单份年报',
  '  --site 年报目录       ContextStudio 多机年报目录。另选 --all 或用 --id、--show 逐份选择',
  '  --show 多机汇总       只展示已选报告。按原名选取，汇总不从分机重算',
  '  --id 年报ID=工作电脑  按稳定 ID 选择，等号后可改公开简称。只传 ID 可保留原名',
  '  --list               仅在本机查看 --site 中的年报 ID 和显示名，不生成或上传文件',
  '  --repo 作者/仓库名    用自己的公开仓库。署名默认取作者名',
  '  --alias 署名          可选的网页和广场公开署名，改名不改年报 ID',
  '  --video 已选短片.mp4  可选。原样复制一部 MP4 和元数据（最多 90 MiB）。不会自动挑选视频',
  '  --listed             仅在作者明确同意公开后使用，才会生成收录声明',
  '  --withdraw           生成不含统计的撤回声明，不改原站点',
  '  --out 输出父目录      在这里创建新文件夹。默认在下载目录',
].join('\n');
const check=(ok,message='请核对年报的来源和统计')=>{if(!ok)throw new Error(message);};
const fields=['year','total','days','sessions','createdSessions','streak','longest','months','hours','weekdays','depth','daily','tools'];
const safeLabel=name=>typeof name==='string'&&name===name.trim()&&
  /^[A-Za-z0-9\u3400-\u9fff][A-Za-z0-9\u3400-\u9fff _+·()（）-]{0,23}$/.test(name)&&
  !/^(?:多机汇总|年度汇总|汇总)$|(?:^|[^a-z0-9])(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AIza|device-[a-f0-9]{16})|(?:AKIA|ASIA)[A-Z0-9]{16}|\d{11}|^[a-f0-9]{20,}$/i.test(name);
async function file(path){
  const stat=await lstat(path);
  check(stat.isFile()&&stat.size<=16*1024*1024);
  return readFile(path,'utf8');
}
function source(html){
  const markers=[...html.matchAll(/<script\b[^<>]*>\s*(?:globalThis\.WrappedExample|window\.CW_REPORTS)\s*=/gi)];
  check(markers.length===1);
  const body=html.slice(markers[0].index+markers[0][0].length);
  const end=body.search(/<\/script\s*>/i);
  check(end>0 && end<=1024*1024);
  const value=JSON.parse(body.slice(0,end).trim().replace(/;$/,''));
  const raw=Array.isArray(value)&&value.length===1?value[0]:value;
  check(raw?.year===2026&&!raw.demo&&raw.sessionsKnown!==false);
  return raw;
}
const reportId=/^r-[a-f0-9]{24}$/;
function navigation(html){
  const navs=[...html.matchAll(/<nav\b[^>]*\bclass="(dv|xm)-nav(?: [^"]*)?"[^>]*>([\s\S]*?)<\/nav>/gi)];
  check(navs.length===1);
  const [,kind,nav]=navs[0];
  const pages=[];
  // Resume an original device book or a selective export. Only read known
  // local filenames, never an arbitrary link destination.
  const anchor=/<a href="([a-z0-9-]{1,64})\.html"( aria-current="page")?(?: data-report-id="(all|r-[0-9a-f]{24})")?>([\s\S]*?)<\/a>/g;
  for(const [,id,current,declared,body] of nav.matchAll(anchor)){
    const match=body.match(/<(bdi|span)>([^<]{1,160})<\/\1>\s*$/i);
    check(match);
    const label=match[2].replaceAll('&amp;','&').trim();
    const key=kind==='dv'?deviceReportId(2026,id):id==='report'?'all':id;
    check((key==='all'||reportId.test(key)) && (!declared||declared===key));
    check(key!=='all'||/^(多机汇总|年度汇总)$/.test(label));
    pages.push({id,key,current:!!current,label:key==='all'?'多机汇总':label});
  }
  check(pages.length>0&&pages.length<=33&&new Set(pages.map(p=>p.key)).size===pages.length);
  check(pages.length===(nav.match(/<a href="/g)||[]).length);
  check((kind==='xm'||pages.some(p=>p.id==='index'))&&pages.filter(p=>p.current).length===1);
  const signature=JSON.stringify(pages.map(p=>[p.id,p.key,p.label]).sort((a,b)=>a[0].localeCompare(b[0])));
  return {pages,current:pages.find(p=>p.current).id,signature};
}

async function openBook(dir){
  let html=await file(join(dir,'index.html'));
  const landing=html.match(/<a href="\.\/(report|r-[a-f0-9]{24})\.html">打开年报<\/a>/);
  const first=landing?landing[1]:'index';
  if(landing)html=await file(join(dir,first+'.html'));
  const nav=navigation(html);
  check(nav.current===first);
  const master=source(html);
  check(typeof master.byline==='string'&&master.byline.trim());
  return {...nav,master};
}

export async function listReports(dir){
  const {pages}=await openBook(dir);
  return pages.map(({key,label})=>({id:key,label:key==='all'||safeLabel(label)?label:'请改用公开简称'}));
}

async function selected(v){
  if(v.report){
    const html=await file(v.report);
    check(!/<nav\b[^>]*\bclass="(?:dv|xm)-nav/.test(html),'多机页面请传 --site 并选择要公开的报告');
    return [{key:'single',label:'',raw:source(html)}];
  }
  const {master,pages,current,signature}=await openBook(v.site);
  const requested=new Map();
  // An explicit ID must match exactly, including after a name change.
  // A name-only request must identify a single page.
  for(const spec of v.id||[]){
    const match=/^(all|r-[a-f0-9]{24})(?:=(.+))?$/.exec(spec);
    check(match&&(!match[2]||match[1]!=='all'&&safeLabel(match[2])));
    check(!requested.has(match[1])&&pages.some(p=>p.key===match[1]));
    requested.set(match[1],match[2]);
  }
  for(const name of v.show||[]){
    const matches=pages.filter(p=>p.label===name);
    check(matches.length===1&&!requested.has(matches[0].key));
    requested.set(matches[0].key,undefined);
  }
  const picked=pages.filter(p=>v.all||requested.has(p.key))
    .map(p=>({...p,label:requested.get(p.key)??p.label}));
  check(picked.length>0&&picked.length<=12&&(v.all||picked.length===requested.size));
  check(new Set(picked.map(p=>p.label.toLowerCase())).size===picked.length);
  const out=[];
  for(const {id,key,label} of picked){
    check(key==='all'||safeLabel(label),'请使用简短且不含私密信息的设备名称');
    let raw=master;
    if(id!==current){
      const html=await file(join(v.site,id+'.html'));
      const nav=navigation(html);
      check(nav.current===id&&nav.signature===signature);
      raw=source(html);
      check(raw.byline===master.byline);
    }
    out.push({key,label,raw});
  }
  return out.sort((a,b)=>Number(b.key==='all')-Number(a.key==='all'));
}

function render(page,pages,film){
  const {report,label}=page;
  const nonce=randomBytes(18).toString('base64');
  let view=renderWrappedShareHtml({report,nonce,publicCase:true,wrappedDir:DEFAULT_WRAPPED_DIR})
    .replaceAll('href="./#gallery"','href="https://harzva.github.io/ContextStudio/#gallery"')
    .replaceAll('href="./"','href="https://harzva.github.io/ContextStudio/"');
  if(!label&&!film)return view;
  // Only fixed filenames and validated public labels are interpolated.
  const links=label?pages.map(p=>'<a href="'+p.file+'"'+(p===page?' aria-current="page"':'')+' data-report-id="'+p.key+'"><bdi>'+p.label+'</bdi></a>').join(''):'';
  const watch=film?'<a class="xm-watch" href="./film.html">▶ 看视频</a>':'';
  const nav=label?'<nav aria-label="选择年报" class="xm-nav page-width">'+links+watch+'</nav>':
    '<div class="xm-nav page-width">'+watch+'</div>';
  const style='.xm-nav{display:flex;flex-wrap:wrap;gap:0 1.4rem;border-bottom:1px solid currentColor}'+
    '.xm-nav a{display:flex;min-height:48px;align-items:center;overflow-wrap:anywhere;font-size:15px;color:var(--muted);text-decoration:none}'+
    '.xm-nav .xm-watch{color:var(--violet);font-weight:650;}'+
    '.xm-nav a[aria-current]{color:var(--heading);font-weight:700;box-shadow:inset 0 -3px currentColor}';
  view=view.replace('<main>','<main>'+nav).replace('</style>',style+'</style>');
  if(label)view=view.replace(/<title>[^<]*<\/title>/,'<title>'+report.byline+' · '+label+' · 2026 AI 年报</title>');
  check(view.includes(nav)&&view.includes(style));
  return view;
}
const landing=href=>'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'+
  '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">'+
  '<meta http-equiv="refresh" content="0; url=./'+href+'"><title>2026 AI 年报</title></head>'+
  '<body><a href="./'+href+'">打开年报</a></body></html>\n';

export async function prepare(v) {
  const repository=String(v.repo??'').toLowerCase();
  check(/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[a-z0-9_-][a-z0-9._-]{0,99}$/.test(repository)&&!repository.endsWith('.git'));
  const [owner]=repository.split('/');
  const alias=v.alias??owner;
  const revision=Number(v.revision??Date.now());
  check(Number.isSafeInteger(revision)&&revision>0);
  const manifest={schema:'xiaomoshu-yearbook/v1',repository,year:2026,listed:!!v.listed,revision};
  const files=new Map();
  if(v.withdraw){
    check(!v.listed&&!v.site&&!v.report&&!v.all&&!v.show&&!v.id&&v.video===undefined);
  }else{
    check(typeof alias==='string'&&!/\d{11}/.test(alias));
    check(validAlias(alias)||(owner==='harzva'&&/^harzva$/i.test(alias))||
      (safeLabel(alias)&&/[\u3400-\u9fff]/.test(alias)));
    if(v.listed&&alias!==owner)manifest.displayName=alias;
    const filtering=!!(v.show?.length||v.id?.length);
    check(!!v.site!==!!v.report && (v.site ? !!v.all!==filtering : !v.all&&!v.show&&!v.id));
    const rows=await selected(v);
    const pages=rows.map(({key,label,raw})=>{
      const report=publicReport(projectEntry(raw,'Reader'));
      check(report.streak===raw.streak);
      report.byline=alias;
      const summary={schema:'wrapped-summary/v1',ownerLabel:owner};
      for(const k of fields)summary[k]=report[k];
      const name=key==='single'||key==='all'?'report.html':key+'.html';
      return {key,label,summary,report,file:name};
    });
    // Never discover a video automatically, even when reopening a previous
    // export. Selecting web pages is independent from sharing a film.
    const film=v.video===undefined?null:await readFilm(v.video);
    if(film){
      check(film.name==='year.mp4');
      files.set(film.name,film.bytes);
      files.set('film.html',filmPage({alias,year:2026,file:film.name,link:'./'+pages[0].file})+'\n');
      if(v.listed)manifest.video=film.name;
    }
    for(const p of pages)files.set(p.file,render(p,pages,film));
    files.set('index.html',landing(pages[0].file));
    files.set('.nojekyll','');
    if(v.listed) {
      manifest.shareTokens=false;
      if(v.site){
        manifest.schema='xiaomoshu-yearbook/v2';
        manifest.editions=pages.map(({key,label,summary})=>({key,label,summary}));
      }else manifest.summary=pages[0].summary;
    }
  }
  if(v.listed||v.withdraw) {
    const text=JSON.stringify(manifest)+'\n';
    check(Buffer.byteLength(text)<=48*1024);
    files.set('xiaomoshu.json',text);
  }
  const parent=resolve(v.out??join(homedir(),'Downloads'));
  await mkdir(parent,{recursive:true,mode:0o700});
  const dir=await mkdtemp(join(parent,'ContextStudio-XMS-2026-'));
  for(const [name,text] of files)await writeFile(join(dir,name),text,{flag:'wx',mode:0o600});
  return {dir,files:files.size,listed:!!v.listed};
}
export async function runXiaomoshu(args,command='contextstudio xiaomoshu'){
  try {
    const {values:v}=parseArgs({args,options:{show:{type:'string',multiple:true},id:{type:'string',multiple:true},
      ...Object.fromEntries(['site','report','repo','out','alias','revision','video'].map(k=>[k,{type:'string'}])),
      ...Object.fromEntries(['all','list','listed','withdraw','help'].map(k=>[k,{type:'boolean'}]))}});
    if(v.help||!args.length)console.log(help(command));
    else if(v.list){
      check(v.site&&Object.keys(v).length===2);
      console.log(JSON.stringify(await listReports(v.site),null,2));
    }else{
      const result=await prepare(v);
      console.log('只在本机生成了 '+result.files+' 个文件，尚未上传。');
      if(v.video)console.log('已包含所选 MP4 原件和元数据。请检查画面、声音和文件信息，尤其是未选分机的数据。');
      console.log('输出目录 '+result.dir);
    }
  }catch{
    console.error('未完成。请核对署名、年报 ID、来源和统计。视频需要本机 MP4 文件。查看 '+command+' --help。');
    process.exitCode=1;
  }
}
