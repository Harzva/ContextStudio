#!/usr/bin/env node
// Offline renderer for github-year.mjs v1. No account, external assets or npm install.
import { createHash } from 'node:crypto';
import { lstat, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const DAY=86400000;
function ensure(value) {
  if (!value) throw Error('Invalid GitHub year summary');
}
function fields(obj, keys) {
  ensure(obj && typeof obj==='object' && !Array.isArray(obj));
  ensure(Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k)));
}
function count(n) { ensure(Number.isSafeInteger(n) && n>=0 && n<=1e9); }
function timestamp(value) {
  ensure(typeof value==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value));
  const ms=Date.parse(value);
  ensure(Number.isFinite(ms) && new Date(ms).toISOString().replace('.000Z','Z')===value);
  return ms;
}
function handle(s) {
  return typeof s==='string' && s.length<=39 && /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(s);
}
function amount(d) {return d.commits+d.pullRequests+d.issues+d.newRepositories;}
const action=['commits','pullRequests','mergedPullRequests','issues','newRepositories'];
const sum=(list,key)=>list.reduce((total,item)=>total+item[key],0);

// Reject unrecognised fields, altered sources, cross-origin links, invalid dates
// and inconsistent aggregates before building either markup or embedded data.
export function validateGitHubYear(data) {
  fields(data,['version','login','year','through','generatedAt','asOf','timezone','totals',
    'daily','months','repositories','contributions','coverage']);
  const {year,login,asOf,through,totals,daily,months,repositories,contributions,coverage}=data;
  ensure(data.version===1 && data.timezone==='UTC' && handle(login));
  ensure(Number.isInteger(year) && year>=2008 && year<=2099);
  ensure(timestamp(asOf)<=timestamp(data.generatedAt) && through===asOf.slice(0,10) && asOf.startsWith(year+'-'));
  const start=Date.UTC(year,0,1);
  ensure(Array.isArray(daily) && daily.length===1+Math.floor((timestamp(asOf)-start)/DAY));
  ensure(Array.isArray(months) && months.length===Number(through.slice(5,7)));
  fields(totals,[...action,'activeDays','stars','repositories','starredRepositories']);
  fields(coverage,['defaultBranches','matchedCommits','excludedMergeCommits','duplicateCommits']);
  Object.values(totals).forEach(count);
  Object.values(coverage).forEach(count);
  ensure(coverage.matchedCommits===totals.commits+coverage.excludedMergeCommits+coverage.duplicateCommits);
  ensure(coverage.defaultBranches<=totals.repositories);
  for (const [i,day] of daily.entries()) {
    fields(day,['date',...action]);
    ensure(day.date===new Date(start+i*DAY).toISOString().slice(0,10));
    action.forEach(k=>count(day[k]));
    ensure(day.mergedPullRequests<=day.pullRequests);
  }
  for (const [i,m] of months.entries()) {
    fields(m,['month',...action,'activeDays']);
    ensure(m.month===year+'-'+String(i+1).padStart(2,'0'));
    const dates=daily.filter(d=>d.date.startsWith(m.month));
    ensure(dates.filter(amount).length===m.activeDays);
    action.forEach(k=>ensure(m[k]===sum(dates,k)));
  }
  for (const k of [...action,'activeDays']) ensure(totals[k]===sum(months,k));
  ensure(Array.isArray(repositories) && repositories.length===totals.repositories && Array.isArray(contributions));
  const names=new Set(),created=new Map();
  const base=['name','url','pullRequests','mergedPullRequests','issues'];
  for (const list of [repositories,contributions]) {
    const own=list===repositories;
    for (const row of list) {
      fields(row,own?[...base,'commits','stars','createdAt','language','license']:base);
      ensure(typeof row.name==='string' && row.url==='https://github.com/'+row.name);
      const [owner,name,...rest]=row.name.split('/');
      ensure(handle(owner) && !rest.length && name && /^[\w.-]{1,100}$/.test(name) && !['.','..'].includes(name));
      const id=row.name.toLowerCase();
      ensure(!names.has(id));
      names.add(id);
      count(row.pullRequests); count(row.mergedPullRequests); count(row.issues);
      ensure(row.mergedPullRequests<=row.pullRequests);
      if (own) {
        ensure(owner===login && typeof row.createdAt==='string' && row.createdAt<=through);
        timestamp(row.createdAt+'T00:00:00Z');
        count(row.commits); count(row.stars);
        for (const label of [row.language,row.license]) {
          ensure(label===null || (typeof label==='string' && label.length>0 && label.length<=80 &&
            !/[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(label)));
        }
        created.set(row.createdAt,(created.get(row.createdAt)||0)+1);
      }
    }
  }
  for (const day of daily) ensure((created.get(day.date)||0)===day.newRepositories);
  for (const k of ['pullRequests','mergedPullRequests','issues'])
    ensure(totals[k]===sum(repositories,k)+sum(contributions,k));
  ensure(totals.commits===sum(repositories,'commits') && totals.stars===sum(repositories,'stars'));
  ensure(totals.starredRepositories===repositories.filter(r=>r.stars>0).length);
  return data;
}

const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');
const safeJSON=value=>JSON.stringify(value).replace(/[<>&\u2028\u2029]/g,
  c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const hash=text=>"'sha256-"+createHash('sha256').update(text).digest('base64')+"'";
const fmt=n=>n.toLocaleString('zh-CN');
const dateText=s=>Number(s.slice(5,7))+' 月 '+Number(s.slice(8,10))+' 日';
const urlAttr=' target="_blank" rel="noopener noreferrer"';
const symbol='<svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">'+
  '<circle cx="13" cy="20" r="9" fill="#c63520"/><circle cx="30" cy="20" r="5" fill="#17191c"/></svg>';
const icons={
  calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18M8 14h2m3 0h3m-8 3h2',
  commits:'M2 12h5m10 0h5M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0Z',
  pullRequests:'M7 8v8m11 0v-5a5 5 0 0 0-5-5h-1m2.5-3-3 3 3 3M5 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0Zm0 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0Zm11 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z',
  newRepositories:'M4 19V6a3 3 0 0 1 3-3h12v14H7a2 2 0 0 0 0 4h3m4 0h5v-4M8 7v5',
  issues:'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0ZM11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0Z',
  search:'M17 17l4.5 4.5M3 10.5a7.5 7.5 0 1 0 15 0 7.5 7.5 0 1 0-15 0Z',
  star:'m12 2 3 6.5 7 1-5.1 5 1.1 7-6-3.4-6 3.4 1.1-7L2 9.5l7-1Z',
  back:'m15 5-7 7 7 7',next:'m9 5 7 7-7 7',
};
const icon=(key)=>'<svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><path d="'+icons[key]+'"/></svg>';

// A small, original 5×7 display face. This is a year label, separate from the data grid.
function yearLogo(year) {
  const digits=[
    [14,17,17,17,17,17,14],[4,12,4,4,4,4,14],[14,17,1,2,4,8,31],[30,1,1,14,1,1,30],
    [2,6,10,18,31,2,2],[31,16,16,30,1,1,30],[14,16,16,30,17,17,14],
    [31,1,2,4,8,8,8],[14,17,17,14,17,17,14],[14,17,17,15,1,1,14],
  ];
  const ink=[];
  [...String(year)].forEach((digit,i)=>digits[digit].forEach((bits,row)=>{
    for(let col=0;col<5;col++)if(bits&(16>>col))ink.push(
      '<rect x="'+(i*61+col*10)+'" y="'+row*10+'" width="8.6" height="8.6" rx="1.45"/>');
  }));
  return '<svg class="year-mark" aria-hidden="true" viewBox="0 0 232 69">'+ink.join('')+'</svg>';
}
function streak(days) {
  let best=0,run=0,end=0;
  for(const [i,d] of days.entries()){
    run=amount(d)?run+1:0;
    if(run>best){best=run;end=i;}
  }
  return {best,first:best ? end-best+1 : 0,end};
}
const metrics=[
  ['activeDays','活跃日','calendar'],['commits','提交','commits'],['pullRequests','PR','pullRequests'],
  ['newRepositories','新仓库','newRepositories'],['issues','Issue','issues'],
];

function makeBody(data) {
  const {login,year,through,totals:t,coverage:c,repositories,contributions,daily,months}=data;
  const who=login.toLowerCase()==='harzva'?'harzva':login;
  const {best,first,end}=streak(daily);
  const run=best>1 ? dateText(daily[first].date)+' 到 '+dateText(daily[end].date)+'，连续 '+best+' 天有记录。' :
    best===1 ? '第一次留下记录，是 '+dateText(daily[first].date)+'。' : '这段时间没有查到公开活动。';
  const names=contributions.filter(r=>r.name.split('/')[0].toLowerCase()!==login.toLowerCase());
  const stats=metrics.map(([key,label,glyph])=>`
    <button type="button" data-metric="${key}" aria-pressed="${key==='activeDays'}">
      <span>${icon(glyph)}${label}</span><b>${fmt(t[key])}</b>
    </button>`).join('');
  const bars=months.map((row,i)=>`<button type="button" data-month="${i}">
    <strong>${row.activeDays}</strong><svg viewBox="0 0 60 42" preserveAspectRatio="none" aria-hidden="true">
      <rect x="1" width="58" y="${42-row.activeDays}" height="${row.activeDays}"/></svg><span>${i+1} 月</span>
    </button>`).join('');
  const link=r=>'<a href="'+esc(r.url)+'"'+urlAttr+'>'+esc(r.name)+' ↗</a>';
  const other=contributions.length?`
    <details class="elsewhere">
      <summary>另外 ${contributions.length} 个仓库里的 PR 和 Issue</summary>
      <p>这里列出收到我提交的 PR 或 Issue、没有出现在上表里的项目，也包括我的 Fork。${names.length?
        '其中 '+names.length+' 个属于其他人或组织，我发起了 '+fmt(sum(names,'pullRequests'))+' 个 PR，提出了 '+fmt(sum(names,'issues'))+' 个 Issue。':''}</p>
      <ul>${contributions.map(r=>'<li>'+link(r)+'<small>'+
        [r.pullRequests?'发起 '+fmt(r.pullRequests)+' 个 PR，合入 '+fmt(r.mergedPullRequests)+' 个':'',
         r.issues?fmt(r.issues)+' 个 Issue':''].filter(Boolean).join(' · ')+'</small></li>').join('')}</ul>
    </details>`:'';
  const covered=fmt(c.matchedCommits)+' 条署名历史，去掉 '+fmt(c.excludedMergeCommits)+' 条多父合并记录和 '+
    fmt(c.duplicateCommits)+' 条跨仓库重复记录，剩下 '+fmt(t.commits)+' 次提交。';
  return `
  <a class="skip" href="#calendar">跳到活动日历</a>
  <header class="bar">
    <a class="brand" href="https://harzva.github.io/ContextStudio/">${symbol}ContextStudio</a>
    <nav aria-label="年报目录"><a href="#calendar">日历</a><a href="#projects">仓库</a><a href="#method">口径</a><!-- contextstudio-nav --></nav>
  </header>
  <main>
    <section class="hero" aria-labelledby="headline">
      <p class="signature"><a href="https://github.com/${login}"${urlAttr}>@${who} ↗</a><small>截至 ${dateText(through)} · UTC</small></p>
      <h1 id="headline">我的 GitHub 年报<span class="sr"> · ${year}</span></h1>
      <p class="lead">${best?'<button type="button" data-run="'+first+'" data-end="'+end+'">'+run+'<span aria-hidden="true"> ↘</span></button>':run}</p>
      <div class="date-mark">${yearLogo(year)}
        <p>${year} 年 1 月 1 日 — ${dateText(through)} · UTC</p>
      </div>
    </section>
    <section id="calendar" aria-labelledby="calendar-label">
      <h2 id="calendar-label" class="sr">活动日历</h2>
      <div class="totals${metrics.some(([k])=>t[k]>9999)?' wide':''}" role="group" aria-label="按指标查看活动日历">${stats}</div>
      <div class="caption">
        <h3 id="plot-title">每月的活跃天数</h3>
        <button type="button" id="view">单月日历 ↗</button>
      </div>
      <div class="months" aria-label="选择月份" role="group">${bars}</div>
      <div class="detail-head">
        <h3 id="month-title">每日记录</h3>
        <span class="legend" aria-label="绿色由浅到深代表当日记录越来越多">
          少<i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i>多
        </span>
      </div>
      <div id="plot" role="group" aria-label="选择具体日期，支持方向键"></div>
      <div class="day-row">
        <div class="day-text" role="status" aria-atomic="true"><b id="day"></b><span id="facts"></span></div>
        <div class="arrows">
          <button type="button" id="prev" aria-label="前一天">${icon('back')}</button>
          <button type="button" id="next" aria-label="后一天">${icon('next')}</button>
        </div>
      </div>
      <p id="day-note">按 UTC 计日，合入的 PR 归在发起日。</p>
      <p class="merge-copy">${t.pullRequests?'这一年发起了 '+fmt(t.pullRequests)+' 个 PR，已有 '+fmt(t.mergedPullRequests)+' 个合入。':''}</p>
    </section>

    <section id="projects" aria-labelledby="projects-label">
      <div class="section-head">
        <div>
          <h2 id="projects-label">我的公开仓库 <small>${fmt(t.repositories)}</small></h2>
          <p>${t.repositories?
            (t.starredRepositories?fmt(t.starredRepositories)+' 个仓库收到了 '+fmt(t.stars)+' 颗星。':'采集时还没有收到星标。'):
            '这次没有找到符合范围的公开仓库。'}</p>
        </div>
        ${t.repositories?`<label class="find">${icon('search')}<input id="search" type="search" autocomplete="off" aria-label="按仓库名或语言查找" placeholder="搜仓库名或语言"></label>`:''}
      </div>
      ${t.repositories?`<div class="repo-options">
        <div class="sort" role="group" aria-label="仓库排序">
          <button type="button" data-sort="stars" aria-pressed="true">${icon('star')}星数</button>
          <button type="button" data-sort="commits">提交</button>
          <button type="button" data-sort="pullRequests">PR</button>
          <button type="button" data-sort="createdAt">新建</button>
        </div>
        <button id="reset" type="button" hidden>清除筛选</button>
      </div>
      <ol id="ranks" aria-label="仓库排行"></ol>
      <div class="pagination">
        <p id="range" role="status"></p>
        <div class="arrows"><button type="button" id="earlier" aria-label="上一页">${icon('back')}</button>
        <button type="button" id="later" aria-label="下一页">${icon('next')}</button></div>
      </div>
      <p class="note">这里不含 Fork。星数取采集时的存量，提交和 PR 按 ${year} 年统计。</p>
      <noscript><ul>${repositories.map(row=>'<li>'+link(row)+' · '+fmt(row.stars)+' 星 · '+fmt(row.commits)+' 次提交</li>').join('')}</ul></noscript>`:''}
${other}
    </section>
    <section id="method" aria-labelledby="method-label">
      <h2 id="method-label">这些数字怎么算</h2>
      <p class="stamp">统计截至 ${data.asOf.slice(0,10)} ${data.asOf.slice(11,19)} UTC。${data.generatedAt===data.asOf?'':'采集于 '+data.generatedAt.slice(0,10)+' '+data.generatedAt.slice(11,19)+' UTC。'}</p>
      <dl>
        <div><dt>活跃日</dt><dd>提交代码、发起 PR、新建 Issue 或创建仓库，任一项有记录就算一天。同一天只算一次。活跃日视图把当天四项条数相加，绿色按记录量用对数分成四档。这里不含私有活动、评论和评审，数字可能和 GitHub 个人主页不同。</dd></div>
        <div><dt>代码提交</dt><dd>只看本人公开、非 Fork 仓库里的 ${fmt(c.defaultBranches)} 个默认分支，按 GitHub 作者匹配和提交时间统计。${covered}同一对象归在完整仓库名按 ASCII 排序靠前的仓库。</dd></div>
        <div><dt>PR 和 Issue</dt><dd>按我在公开仓库发起的日期统计。已合入的 PR 属于已发起的 PR，计算活跃日时不重复累加。合入状态截至上方统计时间。</dd></div>
        <div><dt>仓库和星数</dt><dd>仓库按创建日记录。只包含采集时仍归本人所有、公开且在截止前已创建的非 Fork 项目。星数取这些仓库的采集时点总数，无法据此得出全年新增。仓库的可见性、主分支历史和星数都可能变化。</dd></div>
      </dl>
    </section>
  </main>
  <footer><span>${who} · ${year} GitHub 年报</span><a href="#top">回到顶部 ↑</a></footer>`;
}

function interact() {
  'use strict';
  const $=id=>document.getElementById(id);
  const data=JSON.parse($('year-data').textContent);
  const {daily,months,repositories}=data;
  const fmt=n=>n.toLocaleString('zh-CN');
  const element=(tag,className,text)=>{
    const e=document.createElement(tag);
    if(className)e.className=className;
    if(text!==undefined)e.textContent=text;
    return e;
  };
  const dimensions=Array.from(document.querySelectorAll('[data-metric]'));
  const buttons=Array.from(document.querySelectorAll('[data-month]'));
  const keys={activeDays:'活跃',commits:'提交',pullRequests:'发起 PR',newRepositories:'新建仓库',issues:'提出 Issue'};
  const units={activeDays:'天',commits:'次',pullRequests:'个',newRepositories:'个',issues:'个'};
  const short=matchMedia('(max-width: 900px)');
  const daysOfWeek=['一','二','三','四','五','六','日'];
  const monthOf=i=>Number(daily[i].date.slice(5,7))-1;
  const weekday=i=>(new Date(daily[i].date+'T00:00:00Z').getUTCDay()+6)%7;
  const number=i=>Number(daily[i].date.slice(8,10));
  const title=i=>(monthOf(i)+1)+' 月 '+number(i)+' 日 · 周'+daysOfWeek[weekday(i)];
  const describe=row=>[
    row.commits && fmt(row.commits)+' 次提交',
    row.pullRequests && fmt(row.pullRequests)+' 个 PR',
    row.newRepositories && fmt(row.newRepositories)+' 个新仓库',
    row.issues && fmt(row.issues)+' 个 Issue',
  ].filter(Boolean).join('，')||'这一天没有公开记录。';
  let metric='activeDays',selected=0,zoom=false,run=null;
  const monthly=()=>short.matches||zoom;
  const tally=d=>metric==='activeDays' ? d.commits+d.pullRequests+d.issues+d.newRepositories : d[metric];
  const peak=m=>{
    let best=-1;
    for(let i=0;i<daily.length;i++)if((m===undefined || monthOf(i)===m) && (best<0||tally(daily[i])>tally(daily[best])))best=i;
    return best;
  };
  const bars=buttons.map(button=>button.querySelector('rect'));
  function updateMonths(){
    for(const button of dimensions)button.setAttribute('aria-pressed',String(metric===button.dataset.metric));
    const max=Math.max(1,...months.map(m=>m[metric]));
    buttons.forEach((button,i)=>{
      const n=months[i][metric];
      button.firstElementChild.textContent=fmt(n);
      button.setAttribute('aria-label',(i+1)+' 月，'+keys[metric]+' '+fmt(n)+' '+units[metric]);
      const h=n?Math.max(2,42*n/max):0;
      bars[i].setAttribute('height',h);
      bars[i].setAttribute('y',42-h);
    });
  }
  function focusDay(i,keyboard=false) {
    const next=Math.min(daily.length-1,Math.max(0,i));
    const rerender=monthly() && monthOf(next)!==monthOf(selected);
    selected=next;
    if(rerender)draw();
    const m=monthOf(next);
    buttons.forEach((button,j)=>button.setAttribute('aria-pressed',String(j===m)));
    for(const day of $('plot').querySelectorAll('button[data-i]')){
      const current=Number(day.dataset.i)===next;
      day.tabIndex=current?0:-1;
      day.setAttribute('aria-pressed',String(current));
    }
    const n=months[m][metric];
    const label={activeDays:'活跃日',commits:'提交',pullRequests:'PR',newRepositories:'新仓库',issues:'Issue'}[metric];
    $('plot-title').textContent=(m+1)+' 月 · '+fmt(n)+' '+(metric==='activeDays'?'个活跃日':units[metric]+(metric==='commits'?'':' ')+label);
    const base=monthly()?(m+1)+' 月':'全年';
    $('month-title').textContent=base+' · 每日'+(metric==='activeDays'?'记录':label);
    $('day').textContent=title(next);
    $('facts').textContent=describe(daily[next]);
    $('prev').disabled=next===0;
    $('next').disabled=next===daily.length-1;
    if(keyboard)$('plot').querySelector('[data-i="'+next+'"]').focus();
  }
  function draw() {
    const current=monthly(),m=monthOf(selected);
    const frag=document.createDocumentFragment();
    const start=current?daily.findIndex((d,i)=>monthOf(i)===m):0;
    const peakValue=Math.max(1,...daily.map(tally));
    const max=Math.log1p(peakValue);
    const plot=$('plot');
    plot.className=current?'month-grid':'year-grid';
    $('view').textContent=current?'全年日历 ↗':'单月日历 ↗';
    $('view').hidden=short.matches;
    $('day-note').textContent=(run?'黑点标出最长的一段，连续 '+(run.end-run.start+1)+' 天。':
      '绿色越深，当天的'+({activeDays:'记录',commits:'提交',pullRequests:'PR',newRepositories:'新仓库',issues:'Issue'})[metric]+'越多。')+
      (current?'点日期看当天记录。':'点月份或用方向键查看具体日期。');
    for(const label of daysOfWeek)frag.append(element('span','week',''+label));
    for(let k=0;k<weekday(start);k++)frag.append(element('span','pad'));
    for(let i=start;i<daily.length;i++){
      if(current && monthOf(i)!==m)break;
      const value=tally(daily[i]);
      const level=value?Math.max(1,Math.ceil(Math.log1p(value)*4/max)):0;
      const day=element('button','l'+level,current?number(i):undefined);
      day.type='button';day.dataset.i=i;
      const marked=run && i>=run.start && i<=run.end;
      if(marked)day.classList.add('marked');
      const label=title(i)+'，'+(marked?'连续活跃第 '+(i-run.start+1)+' 天，':'')+describe(daily[i]);
      day.title=label;
      day.setAttribute('aria-label',label);
      day.tabIndex=i===selected?0:-1;
      day.setAttribute('aria-pressed',String(i===selected));
      frag.append(day);
    }
    // Keep one week per column even for a report created in early January.
    if(!current){
      const size=new Date(Date.UTC(data.year,1,29)).getUTCDate()===29?366:365;
      for(let i=daily.length;i<size;i++)frag.append(element('span','pad'));
    }
    plot.replaceChildren(frag);
  }
  function choose(key){
    metric=key;run=null;selected=peak();
    updateMonths();draw();focusDay(selected);
  }
  dimensions.forEach(button=>button.addEventListener('click',()=>choose(button.dataset.metric)));
  buttons.forEach((button,i)=>button.addEventListener('click',()=>focusDay(peak(i))));
  const refresh=()=>{draw();focusDay(selected);};
  $('view').addEventListener('click',()=>{zoom=!zoom;refresh();});
  short.addEventListener('change',refresh);
  $('plot').addEventListener('click',e=>{
    const b=e.target.closest('button[data-i]');
    if(b)focusDay(Number(b.dataset.i));
  });
  $('plot').addEventListener('keydown',e=>{
    const d=monthly()?1:7;
    const steps={ArrowRight:d,ArrowLeft:-d,ArrowUp:-7/d,ArrowDown:7/d,Home:-selected,End:daily.length-1-selected};
    if(!Object.hasOwn(steps,e.key))return;
    e.preventDefault();focusDay(selected+steps[e.key],true);
  });
  $('prev').addEventListener('click',()=>focusDay(selected-1));
  $('next').addEventListener('click',()=>focusDay(selected+1));
  document.querySelector('[data-run]')?.addEventListener('click',e=>{
    choose('activeDays');
    zoom=true;selected=Number(e.currentTarget.dataset.run);
    run={start:selected,end:Number(e.currentTarget.dataset.end)};
    refresh();
    $('calendar').scrollIntoView({block:'start'});
  });
  choose('activeDays');

  if(!repositories.length)return;
  const sorts=Array.from(document.querySelectorAll('[data-sort]'));
  let key='stars',page=0;
  const per=6;
  const byName=(a,b)=>a.name.localeCompare(b.name,'en');
  function rank(){
    const q=$('search').value.trim().toLowerCase();
    const rows=repositories.filter(r=>[r.name,r.language||''].some(v=>v.toLowerCase().includes(q)));
    rows.sort((a,b)=>key==='createdAt'?b.createdAt.localeCompare(a.createdAt)||byName(a,b):
      b[key]-a[key]||b.commits-a.commits||byName(a,b));
    const frag=document.createDocumentFragment();
    const start=page*per;
    const end=Math.min(rows.length,start+per);
    const peak=rows[0]?.[key]||1;
    for(let i=start;i<end;i++){
      const r=rows[i],line=element('li');
      const rank=element('span','position',String(i+1).padStart(2,'0'));
      const info=element('div','project');
      const a=element('a','',r.name.split('/')[1]);
      a.href=r.url;a.target='_blank';a.rel='noopener noreferrer';a.append(element('span','open',' ↗'));
      const details=element('small','',[r.language,r.license,key==='createdAt'?null:r.createdAt].filter(Boolean).join(' · '));
      info.append(a,details);
      const meter=element('div','meter');
      if(key!=='createdAt'){
        const trail=element('span','length');
        trail.style.width=(100*r[key]/peak)+'%';meter.append(trail);
      }
      const n=element('b','measure',key==='createdAt'?r.createdAt:fmt(r[key]));
      if(key!=='createdAt')n.append(element('span','unit',{stars:' ★',commits:' 次',pullRequests:' PR'}[key]));
      line.append(rank,info,meter,n);frag.append(line);
    }
    $('ranks').replaceChildren(frag);
    $('ranks').start=start+1;
    $('range').textContent=rows.length?(q?'筛选结果 · ':'')+fmt(start+1)+'–'+fmt(end)+' / '+fmt(rows.length)+' 个仓库':'没有找到匹配的仓库。';
    $('reset').hidden=!q;
    $('earlier').disabled=page===0;
    $('later').disabled=end>=rows.length;
    sorts.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.sort===key)));
  }
  for (const b of sorts)b.addEventListener('click',()=>{key=b.dataset.sort;page=0;rank();});
  $('search').addEventListener('input',()=>{page=0;rank();});
  $('reset').addEventListener('click',()=>{$('search').value='';page=0;rank();$('search').focus();});
  $('earlier').addEventListener('click',()=>{if(page){page--;rank();}});
  $('later').addEventListener('click',()=>{page++;rank();});
  rank();
}

const css=`
*{box-sizing:border-box}
:root{--ink:#17191c;--soft:#555c63;--line:#dfe4e7;--paper:white;--green:#0db75a;--hint:#eef1f2;color:var(--ink);background:var(--paper);font:16px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",Arial,sans-serif;font-variant-numeric:tabular-nums;scroll-padding-top:18px}
body{max-width:1160px;width:90%;margin:0 auto;overflow-wrap:anywhere}
h1,h2,h3,p,dl,dd,ol,ul{margin:0;padding:0}
button,input,a{color:inherit;font:inherit;letter-spacing:inherit}
a{text-decoration:none;text-underline-offset:4px}
input,button{border:0;padding:0;min-width:0;background:none;border-radius:0}
button{cursor:pointer;min-height:44px;touch-action:manipulation}
button:disabled{opacity:.36;cursor:default}
[hidden]{display:none!important}
:focus-visible{outline:2px solid var(--ink);outline-offset:4px}
svg{display:block}
.icon{height:21px;width:21px;stroke:currentColor;stroke-width:1.85;stroke-linecap:round;stroke-linejoin:round;fill:none;flex:none}
.sr,.skip:not(:focus){position:absolute;clip-path:inset(50%);overflow:hidden;width:1px;height:1px;white-space:nowrap}
.skip:focus{position:fixed;top:10px;left:12px;z-index:9;padding:10px;background:var(--paper)}
.bar,.brand,nav,footer,.day-row,.section-head,.caption,.detail-head,.legend,.arrows,.day-text,.totals span,.find,.repo-options,.pagination,.sort,.sort button,.elsewhere li{display:flex;align-items:center}
.bar,footer,.day-row,.section-head,.caption,.detail-head,.repo-options,.pagination,.elsewhere li{justify-content:space-between}
.bar{min-height:74px;border-bottom:1px solid var(--ink);gap:12px}
.brand{flex:none;font-size:22px;font-weight:760;letter-spacing:-.04em;gap:5px;margin-left:-4px;min-height:44px}
.brand svg{width:35px}
nav{gap:clamp(12px,3vw,42px);font-size:15px;flex-wrap:wrap}
nav a,footer a{min-height:44px;display:flex;align-items:center;justify-content:center}
.hero{display:grid;grid-template-columns:minmax(0,1fr) minmax(220px,32%);grid-template-rows:auto auto auto;column-gap:26px;padding:clamp(28px,3vw,44px) 0 26px;align-items:center}
.signature{font-size:18px;font-weight:620}
.signature small{display:none}
.signature a{display:inline-block;max-width:100%;padding-block:6px}
.hero h1{font-size:clamp(42px,4.9vw,72px);font-weight:750;letter-spacing:-.055em;line-height:1.22;margin:3px 0 8px}
.lead,.lead button{color:var(--soft);text-align:left;font-size:clamp(16px,1.32vw,20px)}
.lead span{color:var(--ink);font-weight:700}
h2 small{vertical-align:top;color:var(--soft);font-size:.5em;letter-spacing:-.03em;font-weight:600}
.date-mark{grid-column:2;grid-row:1/4;align-self:center}
.year-mark{width:100%;fill:var(--green)}
.date-mark p{font-size:14px;color:var(--soft);text-align:right;margin-top:16px;white-space:nowrap}
.totals{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));border-block:1px solid var(--ink)}
.totals button,.sort button{position:relative;text-align:left}
.totals button{padding:19px 0 17px}
.totals button:after,.sort button:after{content:"";height:4px;background:var(--green);position:absolute;bottom:-1px;left:0;right:0;transform:scaleX(0);transform-origin:0 50%}
.totals button[aria-pressed=true]:after,.sort button[aria-pressed=true]:after{transform:scaleX(1)}
.totals span{font-size:15px;font-weight:550;gap:8px;color:var(--soft);margin-bottom:5px}
.totals [aria-pressed=true] span{color:var(--ink);font-weight:670}
.totals [aria-pressed=true] svg,.sort [aria-pressed=true] svg{color:var(--green)}
.totals b{display:block;font-size:clamp(33px,3.1vw,45px);letter-spacing:-.05em;line-height:1.13;font-weight:660}
.caption{margin:19px 0 9px;gap:12px}
h3,.day-text b{font-size:18px;font-weight:650;letter-spacing:-.025em}
#view,#reset{font-size:14px;color:var(--soft)}
.months{display:grid;gap:clamp(8px,1vw,16px);grid-template-columns:repeat(12,minmax(0,1fr))}
.months button{position:relative;display:grid;grid-template-rows:auto 42px auto;align-items:end;gap:4px;line-height:1.4}
.months strong{color:var(--soft);font-size:15px;font-weight:550}
.months svg{width:100%;height:100%;fill:#bac5c5;border-bottom:1px solid var(--line)}
.months span{color:var(--soft);font-size:14px;white-space:nowrap}
.months [aria-pressed=true] :is(strong,span){color:var(--ink);font-weight:740}
.months [aria-pressed=true] svg{fill:var(--green)}
.detail-head{margin:26px 0 12px;gap:6px}
.legend{font-size:13px;gap:4px;color:var(--soft);flex:none}
.l0{--tone:var(--hint)}.l1{--tone:#bcf2cc}.l2{--tone:#7de8a1}.l3{--tone:#36d478}.l4{--tone:#0bac53}
.legend i{height:13px;width:13px;border-radius:2px;background:var(--tone)}
#plot{display:grid;gap:clamp(3px,.31vw,5px);align-items:center;text-align:center}
.week{font-size:12px;line-height:1;color:var(--soft)}
.year-grid{grid-template-rows:repeat(7,minmax(0,1fr));grid-auto-columns:minmax(0,1fr);grid-auto-flow:column}
.year-grid button{display:block;width:100%;min-height:0;aspect-ratio:1;background:var(--tone);border-radius:19%}
.year-grid :is(.week,.pad){display:grid;place-items:center;aspect-ratio:1}
.year-grid button{position:relative}
.year-grid button[aria-pressed=true]:before{content:"";position:absolute;inset:26%;background:var(--ink);border-radius:50%}
.year-grid .marked{border-radius:50%}
.year-grid button.marked:not([aria-pressed=true]):before{content:"";position:absolute;inset:39%;background:var(--ink);border-radius:50%}
.month-grid button[aria-pressed=true]{font-weight:800;background:var(--hint);color:var(--ink);text-decoration:underline;text-underline-offset:3px}
#plot button:focus-visible{outline:3px double var(--ink);outline-offset:2px}
.month-grid{grid-template-columns:repeat(7,minmax(0,1fr));max-width:790px;margin:auto}
.month-grid .week{padding:5px 0 9px;font-size:14px}
.month-grid button{position:relative;display:grid;place-items:center;line-height:1.4;min-height:47px;font-size:16px;padding:5px 0 11px}
.month-grid button.marked:before{content:"";width:5px;height:5px;border-radius:50%;position:absolute;top:5px;right:12%;background:var(--ink)}
.month-grid button:after{content:"";background:var(--tone);width:60%;height:6px;position:absolute;bottom:6px;left:20%;border-radius:1px}
.day-row{border-top:1px solid var(--line);padding-top:6px;margin-top:20px;gap:10px}
.day-text{gap:20px}
.day-text span,.section-head p,.note,.pagination,.elsewhere p,.stamp,.elsewhere small,dd,footer,#day-note{color:var(--soft)}
.arrows{flex:none;gap:1px}
.arrows button{width:44px;display:grid;place-items:center}
#day-note,.note{font-size:14px}
.merge-copy:not(:empty){margin-top:16px;font-weight:560}
#projects,#method{border-top:1px solid var(--ink);margin-top:40px;padding-top:30px}
h2{font-size:clamp(30px,3.4vw,45px);font-weight:710;letter-spacing:-.045em;line-height:1.2}
.section-head{align-items:flex-end;gap:16px}
.section-head p,.stamp{margin-top:12px}
.find{gap:9px;max-width:265px;width:32%;min-height:46px;border-bottom:1px solid var(--soft)}
.find input{outline:none;flex:1;height:44px}
.find:focus-within{border-bottom:2px solid var(--ink)}
.repo-options{margin:22px 0 0;border-bottom:1px solid var(--ink);gap:10px}
.sort{gap:clamp(18px,3vw,46px)}
.sort button{gap:5px;font-weight:510;color:var(--soft);font-size:16px;min-height:49px}
.sort button[aria-pressed=true]{font-weight:700;color:var(--ink)}
.sort button:after{height:3px}
.sort .icon{width:18px}
ol,ul{list-style:none}
#ranks li{display:grid;align-items:center;column-gap:19px;grid-template-columns:34px minmax(0,1.3fr) minmax(0,1fr) 102px;min-height:82px;border-bottom:1px solid var(--line);padding:12px 0}
.position{color:var(--soft);font-size:14px}
.project a{display:inline-block;font-size:19px;line-height:1.35;font-weight:650;letter-spacing:-.024em}
.open{font-weight:400;font-size:15px;color:var(--soft)}
.project small{display:block;color:var(--soft);margin-top:3px;font-size:14px}
.meter{background:var(--hint)}
.length{display:block;height:5px;background:var(--green)}
.measure{text-align:right;font-size:17px;white-space:nowrap;font-weight:650}
.unit{font-size:14px;font-weight:550;color:var(--soft)}
.pagination{margin:7px 0 0;font-size:15px;gap:12px}
.elsewhere{margin-top:24px}
.elsewhere summary{font-weight:680;list-style:none;cursor:pointer;padding:11px 0;min-height:44px}
.elsewhere summary::-webkit-details-marker{display:none}
.elsewhere summary:before{content:"＋";margin-right:8px}
.elsewhere[open] summary:before{content:"−"}
.elsewhere ul{margin-top:15px}
.elsewhere li{min-height:56px;gap:22px;border-top:1px solid var(--line)}
.elsewhere a{font-weight:610}
.elsewhere small{font-size:14px}
.stamp{font-size:15px}
dl{margin:25px 0 32px}
dl>div{display:grid;grid-template-columns:minmax(130px,19%) minmax(0,1fr);gap:25px;border-top:1px solid var(--line);padding:16px 0}
dt{font-weight:650}
footer{font-size:14px;padding:20px 0 30px;border-top:1px solid var(--ink);gap:12px}
footer a{flex:none}
@media(hover:hover) and (pointer:fine){
 a:hover,.lead button:hover,#view:hover,#reset:hover,.elsewhere summary:hover{text-decoration:underline;text-underline-offset:4px}
 .totals button:hover span,.sort button:hover{color:var(--ink)}
 .months button:hover svg{fill:var(--green)}
 #plot button:hover{outline:1px solid var(--ink);outline-offset:1px}
 .arrows button:enabled:hover{background:var(--hint)}
}
@media(prefers-reduced-motion:no-preference){
 .totals button:after,.sort button:after{transition:transform 210ms cubic-bezier(.23,1,.32,1)}
 .months svg{transition:fill .17s ease}
 #plot button,.arrows button{transition:transform .16s ease}
 #plot button:active,.arrows button:active{transform:scale(.96)}
}
@media(min-width:661px){
 #ranks li{display:flex;align-items:center}
 .position{width:34px}.project{flex:1.3;min-width:0}.meter{flex:1}.measure{width:102px}
}
@media(max-width:900px){
 body{width:92%}.bar{min-height:65px}.hero{grid-template-columns:minmax(0,1fr) minmax(205px,31%);column-gap:20px}
 .totals span,.lead button{font-size:15px}.totals span{gap:5px}.signature{font-size:16px}
 .caption{margin:21px 0 15px}.detail-head{margin:28px 0 16px}
 .date-mark p{font-size:13px}.section-head p{font-size:15px}
 .day-text{gap:10px;align-items:flex-start;flex-direction:column}.day-row{align-items:flex-start;padding-top:15px}
 .day-text span{font-size:15px}#day-note{margin-top:8px}
 #ranks li{grid-template-columns:26px minmax(0,1.55fr) minmax(0,.8fr) 95px;column-gap:12px}
}
@media(max-width:660px){
 body{width:calc(100% - 38px)}
 .brand{font-size:17px;gap:3px}.brand svg{width:28px}.bar{min-height:60px}
 nav{font-size:13px;gap:15px}.hero{grid-template-columns:minmax(0,1fr) 39%;gap:3px 14px;padding:23px 0 16px}
 .hero h1{grid-column:1/-1;font-size:clamp(34px,8.8vw,48px);margin:12px 0 0}
 .signature{font-size:16px}.signature small{display:block;font-size:12px;color:var(--soft);font-weight:450;line-height:1.35}.signature a{padding:0 0 4px}.date-mark{grid-row:1;grid-column:2}.date-mark p{display:none}
 .lead{grid-column:1/-1}.lead,.lead button{font-size:14px}.lead button{padding-block:6px}
 .totals{display:flex;justify-content:space-between;gap:5px}.totals button{padding:13px 0 14px;min-width:44px}
 .totals.wide{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}.totals.wide>button{padding:9px 0}
 .totals span{font-size:13px;gap:3px}.totals .icon{display:none}
 .totals b{font-size:clamp(22px,5.95vw,32px);letter-spacing:-.04em;overflow-wrap:anywhere}
 .caption{margin:18px 0 10px}h3,.day-text b{font-size:16px}
 .months{grid-template-columns:repeat(6,minmax(0,1fr));gap:13px 8px}
 .months button{grid-template-rows:auto 22px auto;gap:3px}
 .months span{font-size:13px}.months strong{font-size:14px}
 .detail-head{margin:24px 0 11px}.legend{font-size:12px}.legend i{height:11px;width:11px}
 .month-grid button{font-size:15px;min-height:44px}
 .day-row{margin-top:15px;padding-top:8px;flex-wrap:wrap}
 .day-text{display:contents}.day-text b{order:0}.day-text span{order:2;width:100%;font-size:15px}
 .arrows{order:1}.day-row{row-gap:1px}
 .merge-copy:not(:empty){margin-top:12px;font-size:15px}
 #projects,#method{margin-top:28px;padding-top:24px}
 .section-head{display:block}
 .section-head p,.stamp{margin-top:10px;font-size:15px}
 .find{margin-top:16px;width:100%;max-width:none}
 .repo-options{margin-top:8px}
 .sort{gap:clamp(12px,4vw,26px)}.sort button{font-size:15px;min-height:46px;min-width:44px;justify-content:center}
 #ranks li{grid-template-columns:23px minmax(0,1fr) auto;gap:7px 8px;padding:14px 0}
 .project a{font-size:17px}.project small{font-size:13px}.position{font-size:13px}
 .meter{grid-row:2;grid-column:2/-1}.meter:empty{display:none}.length{height:3px}
 .measure{font-size:15px;white-space:normal;max-width:100px}.unit{font-size:13px}
 .pagination{margin:4px 0;font-size:14px}
 .elsewhere{margin-top:18px}.elsewhere summary{font-size:15px}
 .elsewhere li{align-items:stretch;flex-direction:column;gap:4px;padding:12px 0}
 .elsewhere p,.elsewhere a,dd{font-size:15px}
 .stamp{font-size:14px}dl{margin:20px 0}
 dl>div{display:block;padding:15px 0}dd{margin-top:5px}
 footer{font-size:13px}
}
@media(max-width:359px){
 body{width:calc(100% - 30px)}
 .brand{font-size:16px}.bar{gap:5px}.brand svg{width:25px}nav{gap:11px}
 .hero h1{font-size:32px}.lead button{font-size:13px}.totals b{font-size:21px}
 #plot.month-grid{margin-inline:-10px;gap:0}
 .sort{gap:9px}.sort button{font-size:14px}#reset{font-size:13px}.sort .icon{display:none}
 .months{gap:11px 5px}.legend{gap:3px}
}
@media(max-width:375px){
 .bar:has(nav a:nth-child(4)){align-items:start;flex-direction:column;gap:0;padding-top:9px}
 .bar:has(nav a:nth-child(4)) nav{width:100%;justify-content:space-between}
}
@media(prefers-color-scheme:dark){
 :root{--paper:#111315;--ink:#fafafa;--soft:#bdc4c9;--line:#393d42;--hint:#2b3034;--green:#42de85;color-scheme:dark}
 .brand circle:last-child{fill:var(--ink)}
 .l1{--tone:#bbeecd}.l2{--tone:#75e6a2}.l3{--tone:#45d982}.l4{--tone:#13c65c}
}
@media(forced-colors:active){
 .year-mark{fill:CanvasText}.totals [aria-pressed=true],.sort [aria-pressed=true],.months [aria-pressed=true]{text-decoration:underline}
 #plot .l0{opacity:.35}#plot button{outline:1px solid ButtonText}.year-grid button:not(.l0){background:Highlight}
}
`;

export function renderGitHubPage(input) {
  const data=validateGitHubYear(input);
  const js=('('+interact.toString()+')();').replaceAll('\r\n','\n');
  const styles=css.replaceAll('\r\n','\n');
  const policy="default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; img-src data:; style-src "+
    hash(styles)+'; script-src '+hash(js);
  const user=data.login.toLowerCase()==='harzva'?'harzva':data.login;
  return `<!doctype html>
<html id="top" lang="zh-CN"><head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="${policy}">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <link rel="icon" href="data:image/svg+xml,${encodeURIComponent(symbol)}">
  <title>${user} 的 ${data.year} GitHub 年报 · ContextStudio</title>
  <style>${styles}</style>
</head><body>${makeBody(data)}
  <script id="year-data" type="application/json">${safeJSON(data)}</script>
  <script>${js}</script>
</body></html>
`;
}

async function run() {
  const {values:v}=parseArgs({options:{
    input:{type:'string'},out:{type:'string'},help:{type:'boolean',short:'h'},
  }});
  if (v.help||!Object.keys(v).length)return console.log([
    '把公开 GitHub 年报 JSON 渲染成一份独立网页，离线运行。',
    'node scripts/github-page.mjs --input my-year.json --out my-year.html',
    '只读取指定 JSON，不扫描本机记录，不登录、上传或覆盖旧文件。',
  ].join('\n'));
  ensure(v.input && v.out && /\.html?$/i.test(v.out));
  const file=await lstat(v.input);
  ensure(file.isFile() && file.size<=16*1024*1024);
  const data=JSON.parse((await readFile(v.input,'utf8')).replace(/^\uFEFF/,''));
  const page=renderGitHubPage(data);
  await writeFile(v.out,page,{flag:'wx',mode:0o600});
  console.log('已生成单文件 GitHub 年报，可直接用浏览器打开。没有上传文件。');
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href)run().catch(e=>{
  console.error(e.code==='EEXIST'?'目标文件已存在，请选择新的输出文件。':
    '未生成网页。请检查文件位置和参数，使用 github-year.mjs 导出的完整单年 JSON。');
  process.exitCode=1;
});
