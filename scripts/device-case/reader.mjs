// The public 2026 device edition. This renderer receives reconciled, projected
// numbers only. Never attempt to deduplicate conversations from public HTML.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {renderWrappedShareHtml} from '../../packages/cli/lib/wrapped-bridge.mjs';
import {safeUsage} from '../../packages/cli/lib/report-usage.mjs';
import {withMarkNotices} from '../recap/report-artwork.mjs';
import {devices, icon} from './devices.mjs';

const css=readFileSync(new URL('reader.css',import.meta.url),'utf8').trim();
const js=readFileSync(new URL('compare.js',import.meta.url),'utf8').trim();
const fmt=n=>n.toLocaleString('zh-CN');
const sum=ns=>ns.reduce((a,b)=>a+b,0);
const label=k=>k==='index'?'多机汇总':devices[k].label;
const ids=Object.keys(devices);
const months=Array.from({length:12},(_,i)=>i+1);
const num=n=>Number.isSafeInteger(n)&&n>=0;
const date=i=>{
  const d=new Date(Date.UTC(2026,0,1+i));
  return (d.getUTCMonth()+1)+' 月 '+d.getUTCDate()+' 日';
};
const page=k=>k+'.html';
const deviceTags={
  'mac-mini':'Mac mini M4', 'mac-studio':'Mac Studio M1 Max',
  'win-lenovo':'win-联想 82JQ', 'harzva':'GTX 1650', 'linux-4090':'linux-4090',
};
const ordinal=['零','一','二','三','四','五'];
const lookup=(r)=>[r.daily.findIndex(Boolean),r.daily.findLastIndex(Boolean)].map(date).join(' 至 ');
const countDays=r=>months.map(m=>r.daily.filter((v,i)=>v&&m===1+new Date(Date.UTC(2026,0,i+1)).getUTCMonth()).length);
const span=(k,r)=> k==='linux-4090' ? '备份日期为 12 月 15 日。<br>有记录的日期为 '+lookup(r)+'。' :
  '有记录的日期为 '+lookup(r)+'。';
const pendingId=k=>'index.html#'+k;
const pendingLinks=keys=>keys.map(k=>`<a href="${pendingId(k)}">${label(k)}（${devices[k].hardware}）</a>`).join('、');

// Assert the figures repeated in captions, charts and the device picker. All
// device pages and the combined page are snapshots from the same local run.
export function checkBook(book) {
  const current=ids.filter(k=>book[k]);
  const combined=book.index.report;
  const list=current.map(k=>book[k].report);
  assert(current.length>=2);
  // Reject a stale device key instead of silently leaving a computer out.
  for(const key of Object.keys(book))assert(['index','compare',...ids].includes(key));
  for (const key of ['index',...current]){
    const {report:r,detail}=book[key];
    assert(r.byline==='harzva'&&r.year===2026&&r.total>0&&r.sessions>0&&r.theme==='toybox');
    assert(!r.projects.length&&!r.portfolio&&!r.insights.portfolio&&!r.sharePrefs.projects&&!r.sharePrefs.traces);
    assert(!r.insights.commandRanking.length);
    assert(r.insights.promptTrend.series.every(s=>s.months.every(m=>!m||
      ['all','first','follow'].every(mode=>!m[mode]?.words.length))));
    assert(!r.archive&&!r.models);
    assert(r.daily.length===365&&r.months.length===12&&r.daily.every(num)&&r.months.every(num));
    assert.equal(r.total,sum(r.daily));assert.equal(r.total,sum(r.months));
    assert.equal(r.days,r.daily.filter(Boolean).length);
    const usage=r.insights.tokenUsage;
    if (detail){
      assert.deepEqual(detail,safeUsage(detail,r.sessions));
      assert(detail.tokenBreakdown&&usage&&detail.tokenSessions<=usage.tokenSessions&&detail.tokens<=usage.tokens);
      if (usage.tokenBreakdown) assert.deepEqual(usage,detail);
    }
  }
  const used=combined.daily.map((n,i)=>{
    const values=list.map(src=>src.daily[i]);
    assert(Math.max(...values)<=n&&n<=sum(values));
    return values.filter(Boolean).length;
  });
  const overlap=used.filter(n=>n>=2).length;
  const removedSessions=sum(list.map(t=>t.sessions))-combined.sessions;
  const removedInputs=sum(list.map(t=>t.total))-combined.total;
  const removedDays=sum(list.map(t=>t.days))-combined.days;
  assert([removedInputs,removedSessions,removedDays].every(num));
  return {current,overlap,removedInputs,removedSessions,removedDays};
}

function nav(key,current){
  const items=['index',...current];
  const pending=ids.filter(k=>!current.includes(k));
  return `<nav aria-label="harzva 的 2026 年报" class="dv-nav page-width">${items.map(k=>
    `<a href="${page(k)}"${k===key?' aria-current="page"':''}>${icon(k)}<span>${label(k)}</span></a>`).join('')}
    ${pending.map(k=>`<a class="dv-pending-link" href="${pendingId(k)}">${icon(k)}<span>${label(k)} · 待补</span></a>`).join('')}
    <a class="dv-git" href="github.html">GitHub 年报 <span aria-hidden="true">↗</span></a></nav>`;
}

function intro(key,book,summary) {
  const {current,overlap}=summary;
  const r=book[key].report;
  const total=key==='index';
  const n=current.length;
  const device=devices[key];
  const missing=ids.filter(k=>!current.includes(k));
  const title=total?ordinal[n]+'台电脑，<br><span>'+r.days+' 天。</span>':device.label;
  const model=total?'':`<div class="dv-hardware">${icon(key)}<div><strong>${device.family}${device.code?' · '+device.code:''}</strong><span>${device.model}</span></div></div>`;
  const peak=Math.max(...r.daily);
  const peakMonth=Math.max(...r.months);
  const lead=total?'有 '+overlap+' 天，我用过不止一台电脑。':
    key==='mac-mini'?'光是 6 月，我就在这台 Mac 上发了 '+fmt(r.months[5])+' 条。':
    key==='linux-4090'?'输入最多的是 '+(r.months.indexOf(peakMonth)+1)+' 月，留下了 '+fmt(peakMonth)+' 条输入。':
    key==='harzva'?fmt(r.days)+' 天里，有 '+fmt(r.daily.filter((n,i)=>n&&current.some(k=>k!==key&&book[k].report.daily[i])).length)+' 天我也用过别的电脑。':
    key==='win-lenovo'?r.tools[0].name+' 排第一，记下了 '+fmt(r.tools[0].count)+' 条。':
    date(r.daily.indexOf(peak))+' 最忙，一天就有 '+fmt(peak)+' 条输入。';
  const interval=total?'统计至 12 月 28 日 14:18（北京时间）。':span(key,r);
  const headline=total?(missing.length?'已统计 '+n+' / '+ids.length+' 台':'多机汇总'):device.platform;
  return `<div class="hero-copy">
    <div class="hero-kicker"><span class="sample-mark"><i aria-hidden="true"></i>harzva</span><span class="kicker-separator" aria-hidden="true">/</span><span>2026 年报 · ${headline}</span></div>
    <h1 id="hero-title">${title}</h1>
    ${model}
    <p class="hero-deck">${lead}</p>
    <dl class="dv-figures"><div><dt>条输入</dt><dd>${fmt(r.total)}</dd></div><div><dt>场对话</dt><dd>${fmt(r.sessions)}</dd></div><div><dt>${total?'种智能体':'个活跃日'}</dt><dd>${total?r.tools.length:r.days}</dd></div></dl>
    <p class="dv-range">${interval}${total&&missing.length?'<br>'+pendingLinks(missing)+' 暂未计入。':''}</p>
    <div class="hero-actions">
      <a class="button-primary" href="${total?'#devices':'#report'}">${total?'对比设备':'读完整年报'} <span aria-hidden="true">↓</span></a>
      <a class="text-button browse-link" href="${total?'#report':'index.html#devices'}">${total?'读完整年报 ↓':'看多机汇总 ↗'}</a>
    </div>
    <div class="reader-links"><a href="#usage">Token 用量 ↓</a><button class="yr-link" type="button" hidden>复制年报链接</button><a class="dv-make" href="#make">我也做一份</a></div>
  </div>`;
}

function comparison(book,summary,nonce){
  const {current,removedInputs,removedSessions,removedDays}=summary;
  const ranked=[...current].sort((a,b)=>book[b].report.total-book[a].report.total);
  const metrics={};
  const missing=ids.filter(k=>!current.includes(k));
  for(const k of ['index',...current]){
    const r=book[k].report;
    metrics[k]=[[r.total,...r.months],[r.days,...countDays(r)]];
  }
  const all=book.index.report;
  const rows=ranked.map((k,i)=>{
    const r=book[k].report;
    return `<li id="${k}" data-machine="${k}" class="${i?'':'dv-first'}">
      <a href="${page(k)}">
        ${icon(k)}
        <span class="dv-sign"><strong>${label(k)}</strong><span>${devices[k].hardware}</span></span>
        <span class="dv-progress" aria-hidden="true"><i style="transform:scaleX(${r.total/book[ranked[0]].report.total})"></i></span>
        <span class="dv-amount"><b data-amount>${fmt(r.total)}</b><span data-unit>条</span></span><span class="dv-arrow" aria-hidden="true">↗</span>
      </a></li>`;
  }).join('');
  return `<section id="devices" class="page-width" aria-labelledby="dv-heading">
    <div class="dv-line"><h2 id="dv-heading">哪台电脑用得最多？</h2><div class="dv-choice" role="group" aria-label="对比指标" data-enhance hidden>
      <button type="button" data-metric="0" aria-pressed="true">输入条数</button>
      <button type="button" data-metric="1" aria-pressed="false">活跃天数</button>
    </div></div>
    <p class="dv-tips">选月份看变化，点设备名读单机年报。</p>
    <div class="dv-time" role="group" aria-label="选择月份" data-enhance hidden>
      <button type="button" data-month="0" aria-pressed="true">全年</button>
      ${months.map(m=>`<button type="button" data-month="${m}" aria-pressed="false"><i aria-hidden="true"></i><span>${m}<small> 月</small></span></button>`).join('')}
    </div>
    <ul class="dv-list" role="list">${rows}</ul>
    ${missing.map(k=>`<div class="dv-pending" id="${k}" tabindex="-1">
      ${icon(k)}
      <span class="dv-sign"><strong>${label(k)}</strong><span>${devices[k].platform} · ${devices[k].model}</span></span>
      <span class="dv-state">待补记录</span>
      <p>尚未取得会话记录，暂未计入。</p>
    </div>`).join('')}
    <p class="dv-sum" aria-live="polite" aria-atomic="true" data-sum>合计 ${fmt(all.total)} 条输入。</p>
    <details class="dv-proof"><summary>多机怎么去重？</summary>
      <p>分机加起来是 ${fmt(removedDays+all.days)} 个活跃日。同一天在多处用过，只算一天，合起来是 ${all.days} 天。</p>
      <p>先在各设备或备份所在的电脑上识别会话和输入，再用临时标识比对。优先按工具、会话与消息编号识别同一条输入。缺少消息编号时，核对会话、原始时间与输入内容的指纹。${removedSessions||removedInputs?'跨设备合并了 '+fmt(removedSessions)+' 场重复会话，去掉 '+fmt(removedInputs)+' 条重复输入。':'这次没有发现跨设备重复的会话或输入。'}不同会话或不同消息编号的记录分别计算，哪怕说了同一句话。分支复制历史后重写编号，也可能留下副本。</p>
      <p>按北京时间统计 2026 年内的输入。同一会话在多台设备都有用量时，保留较大的年度计数。${all.estimatedInputs?fmt(all.estimatedInputs)+' 条缺少单独时间的输入按会话开始时间归日。':''}每台设备的记录只覆盖可读取的部分，空白日期不代表没用过。</p>
      <p>linux-4090 使用 12 月 15 日的智能体备份，最后一条可见输入是 ${date(book['linux-4090'].report.daily.findLastIndex(Boolean))}。其余已计入的电脑统计到 12 月 28 日 14:18。12 月 26 日的<a href="https://harzva.github.io/ContextStudio/report.html?theme=toybox">早期样片</a>沿用当时的数据，本版从设备重新采集，两版不相加。</p>
      <p>Cursor 的存档缺少可核对的逐条发送时间。Qwen Code、OpenClaw 等其他格式未计入。<a href="https://github.com/Harzva/ContextStudio/blob/main/docs/DEVICE-EDITION.md" rel="noreferrer">查看统计范围 ↗</a></p>
    </details>
    <script type="application/json" id="machine-periods" nonce="${nonce}">${JSON.stringify(metrics)}</script>
    <script nonce="${nonce}">${js}</script>
  </section>`;
}

function sourceNote(key,r) {
  const d=devices[key];
  const ref=d.reference?' <a href="'+d.reference+'" rel="noreferrer">核对机型 ↗</a>':'';
  const extra=key==='linux-4090'?'从 12 月 15 日保存的 9 份智能体归档读取，逐份核对了校验值。':'统计至 12 月 28 日 14:18（北京时间）。';
  const estimated=r.estimatedInputs?'其中 '+fmt(r.estimatedInputs)+' 条按会话开始时间归日。':'';
  return `<p class="dv-source">${d.label} · ${d.family}${d.code?' · '+d.code:''}。${extra}${estimated}空白日期只表示没有可读记录。${ref}</p>`;
}

function breakdown(r,detail){
  const usage=r.insights.tokenUsage;
  if(!detail || usage?.tokenBreakdown) return '';
  const split=detail.tokenBreakdown;
  const items=[['输入（不含缓存）',split.input],['输出',split.output],['读缓存',split.cacheRead],['写缓存',split.cacheWrite],
    ['仅有总量',usage.tokens-detail.tokens]];
  assert.equal(sum(items.map(x=>x[1])),usage.tokens);
  return `<div class="dv-split"><dl class="yu-breakdown">${items.map(([key,n])=>`<div><dt>${key}</dt><dd><b>${fmt(n)}</b><span>${n>0&&n/usage.tokens<.001?'&lt;0.1':(n*100/usage.tokens).toFixed(1)}%</span></dd></div>`).join('')}</dl><p>${fmt(detail.tokenSessions)} 场可拆分，另有 ${fmt(usage.tokenSessions-detail.tokenSessions)} 场只记了总量。占比按全部已记录 Token 计算。</p></div>`;
}

export function renderDevice({book,key,illustration,nonce}) {
  const summary=checkBook(book);
  assert(key==='index'||summary.current.includes(key));
  const {report,detail}=book[key];
  const {url,counts}=illustration;
  assert(/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(url)&&url.length<160000);
  const v=report.insights.promptTrend.series.slice(1).map(t=>[t.name,sum(t.months.map(m=>m?.all.n||0))]).sort((a,b)=>b[1]-a[1]);
  assert.deepEqual(v,counts);
  const n=summary.current.length;
  const all=key==='index';
  const title='harzva · '+(all?ordinal[n]+'机汇总 · 2026':(key==='harzva'?devices[key].platform:label(key))+' · '+devices[key].hardware+' · 2026')+' | ContextStudio';
  const screenName='harzva · '+(all?ordinal[n]+'机汇总':deviceTags[key]);
  const urlForCopies='https://harzva.github.io/ContextStudio/harzva/2026/'+page(key);
  const description='harzva 的 '+(all?ordinal[n]+'机汇总':(key==='harzva'?devices[key].hardware:label(key))+' 年报')+'，'+fmt(report.total)+' 条输入、'+fmt(report.sessions)+' 场对话、'+report.days+' 个活跃日。'+span(key,report).replace('<br>','');
  assert(/^[a-zA-Z0-9+/]{24}$/.test(nonce));
  const style=css+'\n#prompt-tool .pt-emblem:not(.pt-atlas){background-image:url('+url+');background-size:'+(90*counts.length)+'px 32px}\n'+
    counts.map((_,i)=>'#prompt-tool button:nth-child('+(i+2)+') .pt-emblem{background-position-x:-'+(90*i)+'px}').join('\n');
  let html=renderWrappedShareHtml({report,theme:'toybox',publicCase:true,nonce})
    .replace(/<title>[^<]*<\/title>/, '<title>'+title+'</title>')
    .replace(/(<meta property="og:title" content=")[^"]*"/,'$1'+title+'"')
    .replace(/(<meta (?:property="og:description"|name="description") content=")[^"]*"/g,'$1'+description+'"')
    .replace('按设备的本地时间统计。<br>每一条输入都归入发送时的小时。',
      '统一按北京时间统计。<br>'+(report.estimatedInputs?'有 '+fmt(report.estimatedInputs)+' 条按会话开始时间计入。':'按发送时间归入对应的小时。'))
    .replace('<a href="#report">年报</a>','<a href="https://harzva.github.io/ContextStudio/#gallery">分享广场</a>')
    .replace('>GitHub ↗</a>', '>源码 ↗</a>')
    .replaceAll('href="./"','href="https://harzva.github.io/ContextStudio/"')
    .replace('<main>','<main>'+nav(key,summary.current))
    .replace(/<div class="hero-copy">[\s\S]*?(?=<figure class="art-figure">)/,()=>intro(key,book,summary)+'\n      ')
    .replace('<section class="report page-width"',()=>(all?comparison(book,summary,nonce):'')+'\n    <section class="report page-width"')
    .replace('<p class="section-index">01　／　概览</p>',()=>'<p class="section-index">01　／　harzva · '+(key==='harzva'?devices[key].hardware:label(key))+'</p>')
    .replace('</style>',()=>style+'\n</style>')
    .replace(/(<p class="yu-explain">[^<]*<\/p>)/,(_,note)=>note+(all?'':sourceNote(key,report)));
  const piece=breakdown(report,detail);
  if(piece)html=html.replace(/<p class="yu-unknown">[^<]*<\/p>/,()=>piece);
  // Chapter and copy links on nested URLs must retain the actual file name.
  html=html.replace(/document\.body\.classList\.contains\('landing'\)\s*\?\s*'\.\/share\/harzva\/'\s*:\s*'\.\/'/g,'location.pathname');
  // The local download of this approved public edition points only to
  // its canonical page. Never put a file path on the clipboard.
  html=html.replaceAll('https://harzva.online/context-wrapped/share/harzva/',urlForCopies)
    .replace("if (link && ['http:','https:'].includes(location.protocol)) {","if (link && ['http:','https:','file:'].includes(location.protocol)) {")
    .replace('new URL(location.pathname,location.origin)',"location.protocol==='file:' ? new URL('"+urlForCopies+"') : new URL(location.pathname,location.origin)")
    .replace(/drawPillTag\(ctx, rightLabel \|\| `[^`]+`, W - 52, 50, /g,
      "drawPillTag(ctx, '"+screenName+" · 2026', W - 52, 50, ")
    .replace('const tag = view.byline;', 'const tag = '+JSON.stringify(screenName)+';')
    .replace("r.byline + ' 的记录'",JSON.stringify(screenName+' · 北京时间'))
    .replace('称号基于本机实算 · 不含虚构排行','按有记录的日期统计')
    .replace('称号基于本机记录实算 · 不含虚构排行','按有记录的日期统计');
  assert(html.includes("drawPillTag(ctx, '"+screenName+" · 2026'") && html.includes("new URL('"+urlForCopies+"')"));
  assert(html.includes('class="dv-nav ')&&html.includes('class="dv-figures"'));
  assert(!html.includes('href="./"')&&!html.includes('href="./#')&&!html.includes('href="#portfolio-studio"'));
  assert(!piece||html.includes(piece));
  return withMarkNotices(html).replace(/[ \t]+$/gm,'');
}
