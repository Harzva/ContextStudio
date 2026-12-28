'use strict';
(() => {
const $ = s => document.querySelector(s);
const grid=$('#grid'), inspect=$('#inspect'), nav=$('#nav'), query=$('#query');
const modal=$('#popup'), inside=$('#inside'), sample=$('#sample');
const byId=id=>library.find(t=>t.id===id);
const icon=`<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H3V15H5"/></svg>`;
const play=`<span class="play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 3 21 12 5 21Z"/></svg></span>`;
const state={...initial};
const params=new URLSearchParams(location.search);
if(themes.some(t=>t.id===params.get('theme')))state.report=params.get('theme');
let song=music.find(t=>t.id===params.get('music'))||music[0];
let group='all', selected=suite, toastClock, currentText='', listening=false;
const host=()=>'<a class="line" href="#host">发布到自己的 GitHub Pages ↓</a>';
const reportLink=(id,label,cls='line')=>`<a class="${cls}" href="report.html?theme=${id}" target="_blank" rel="noopener">${label}</a>`;
const btn=(action,caption,cls='line',id='')=>`<button type="button" class="${cls}" data-act="${action}" data-id="${id}">${caption}</button>`;
function tell(text){
  clearTimeout(toastClock);
  $('#notice').textContent=text;
  toastClock=setTimeout(()=>$('#notice').textContent='',text.length>10?3400:1650);
}
function stop(){
  sample.pause();listening=false;
  const el=$('[data-act="listen"]');
  if(el){el.textContent=song.id==='none'?'预览时听音效':'试听 10 秒';el.setAttribute('aria-pressed','false');}
}
sample.onended=stop;
function sound(){
  if(listening){stop();return;}
  if(song.id==='none')return;
  const b=$('[data-act="listen"]');
  sample.src='media/'+song.id+'.mp3';
  listening=true;
  b.textContent='停止试听';b.setAttribute('aria-pressed','true');
  sample.play().catch(e=>{if(e.name!=='AbortError'){stop();tell('暂时无法试听，可以直接看短片。');}});
}
function promptFor(kind){
  const task={
    all:'导出互动年报、四张分享图、三份配文和有声竖屏短片。',
    report:'导出互动年报 report.html，核对署名、年份和总数。',
    motion:'导出有声竖屏视频和可重剪的 motion.html。按本机记录呈现智能体、日历和有数据的短指令榜。',
    images:'一次导出海报、方图、年历和横版封面的 PNG 与 SVG。优先给我看'+(selected.group==='images'&&selected.ready?selected.name:'竖版海报')+'。',
    copy:'输出朋友圈、短视频、发给朋友三份文案，全部用我的真实数据。'
  }[kind];
  const video=kind==='all'||kind==='motion';
  const flags=(kind==='all'||kind==='report'?' --theme '+state.report:'')+
    (kind!=='all'?' --format '+kind:'')+(video?' --music '+song.id:'');
  return [
    '用我的真实记录做一份 2026 AI 年报。优先复用已有作品。',
    '从 https://github.com/Harzva/ContextStudio 获取最新 main，用 Node.js 22.13+ 在根目录先运行 node scripts/resume.mjs --year 2026。',
    '也核对我提过的成品目录。只补缺少或这次明确要换的部分，保留原件。只有 motion.html 也能接着导出。已有多机包按 docs/MULTI-DEVICE.md 汇总。缺统计才读取本机记录。',
    'node scripts/recap.mjs --local --year 2026'+flags,
    task+(video?(song.id==='none'?'保留小组件音效，不加背景音乐。':'视频配乐选《'+song.name+'》，保留日历音效。'):''),
    ...(kind==='all'||kind==='report'?['网页里只展示有记录的 Token 用量，标明覆盖的对话数。缺失用量不估算。']:[]),
    '没有数据就说明原因，绝不虚构或套用示例。原话只在本机统计。',
    '不上传日志，不代发。检查成品后告诉我保存位置。'
  ].join('\n');
}
function card(t){
  const chosen=t===selected, film=t.group==='motion';
  return `<article class="card${chosen?' chosen':''}" data-entry="${t.id}">
    <button type="button" class="shot cover-${t.group}" data-act="preview" data-id="${t.id}" aria-label="预览${t.name}${t.group==='report'?'（新窗口）':''}">
      <img src="${t.src}" alt="">${film?play+'<span class="length">'+t.length+'</span>':''}
      ${t.ready?'':'<span class="reference">'+t.status+'</span>'}
    </button>
    <div class="cap"><div><b>${t.name}</b><span class="detail">${t.detail}</span></div>
    <button class="choose" data-act="choose" data-id="${t.id}" aria-pressed="${chosen}" aria-label="${t.ready?'选用':'查看'}${t.name}">${chosen?'已选':t.ready?'选用':'介绍'}</button></div></article>`;
}
function spread(){
  const skin=byId(state.report);
  return `<div class="spread"><div class="book">
    <div class="smallcap"><b>互动网页</b><span>${skin.name} ↗</span></div>
    ${reportLink(skin.id,'<img alt="预览'+skin.name+'年报（新窗口）" src="'+skin.src+'">','lens')}
    <div class="prints"><div class="smallcap"><b>四张分享图</b><span>点开看原图</span></div>
      <div class="printrow">${prints.slice(0,4).map(t=>btn('picture','<img src="'+t.src+'" alt="放大'+t.name+'">','',t.id)).join('')}</div>
    </div>
    <div class="copyStrip"><span>三份配文</span>${btn('captions','看看文案 ↗')}</div>
  </div>
  <div class="reel">
    <div class="smallcap"><b>竖屏短片</b><span>54 秒</span></div>
    ${btn('watch','<img src="media/partners.jpg" alt="播放会响的日历">'+play,'lens','vibe')}
    ${btn('watch','预览短片 ↗','line','vibe')}
  </div></div>`;
}
function skins(){
  return `<div class="picks"><h3>网页皮肤</h3><div class="skins">${themes.map(t=>`<button data-act="skin" data-id="${t.id}" aria-pressed="${state.report===t.id}">${t.name}</button>`).join('')}</div></div>`;
}
function scores(){
  return `<div class="picks"><div class="audiohead"><h3>视频配乐</h3><button data-act="listen" aria-pressed="false" ${song.id==='none'?'disabled':''}>${song.id==='none'?'预览时听音效':'试听 10 秒'}</button></div>
    <div class="songs">${music.map(t=>`<button data-act="music" data-id="${t.id}" aria-pressed="${song===t}">${t.name}</button>`).join('')}</div></div>`;
}
function panel(){
  const t=selected,k=t.group;
  const intro={all:'一份互动网页、一支竖屏短片、四张分享图和三份配文。直接复制就能用，也可以先换皮肤、听配乐。',report:t.detail+'。六套配色和排版，使用同一份年度统计。发布后朋友也能换皮肤。',
    images:t.ready?'这张适合'+({poster:'发给朋友或放在故事开头',calendar:'看一年里有哪些天在用 AI',card:'发朋友圈或用作方形配图',banner:'放在横屏视频开头或文章里'}[t.id])+'。生成时一起导出四张 PNG 和四份 SVG，优先展示这一张。':'同一颗回车键，按首页推荐和个人空间分别构图。双比例同步时，通用版居中使用最小缩放即可。',
    motion:t.body};
  const note={all:'皮肤只改变网页。图片保留原版排版，短片使用《会响的日历》。',report:'本机年报会显示可核对的 Token 和覆盖场次。没有用量记录时略过。',motion:'选择配乐后，点预览可听完整效果。',images:'图片中的年度数字取自自己的记录。'};
  const mainAction = (k==='all'||k==='report')?'复制年报提示词':k==='motion'?'复制视频提示词':'复制做图提示词';
  inspect.innerHTML=`<div class="choice"><div class="flag ${t.ready?'yes':'no'}">${t.ready?'可用自己的数据生成':t.status+' · 仅供预览'}</div>${btn('back','返回列表 ↑','plain')}</div>
    <h2 id="selectedTitle" tabindex="-1">${t.name}</h2><p class="desc">${intro[k]}</p>
    ${k==='all'?skins():''}${k==='all'||t.id==='vibe'?scores():''}
    ${!t.ready?'<p class="note">这款还没有一键生成命令。</p><div class="actions">'+btn('preview',k==='images'?'查看三版封面':'播放样片','primary',t.id)+'</div>'+btn('switch',k==='images'?'用自己的数据生成四张图 →':'用自己的数据做《会响的日历》 →','line',k==='images'?'banner':'vibe'):
      '<div class="actions">'+btn('copy',icon+mainAction,'primary',k)+btn('view','查看全文','plain',k)+'</div><p class="note">'+note[k]+'</p>'+
      (k==='all'?host():k==='report'?reportLink(t.id,'打开完整年报 ↗')+host():k==='motion'?btn('watch','看《会响的日历》 ↗','line',t.id):btn('picture','放大这张图 ↗','line',t.id))}`;
}
function normalized(s){return s.normalize('NFKC').toLowerCase().replace(/[\s·∶:××/-]/g,'');}
function results(){
  const q=query.value.trim();
  if(!q)return library.filter(t=>t.group===group);
  const parts=q.split(/\s+/).map(normalized);
  return library.filter(t=>{
    const tokens=normalized([t.id,t.name,t.detail,modes[t.group],t.tags,t.status,t.body,t.group==='report'?'皮肤 github pages token':t.group==='motion'?'影片 动画':''].join(' '));
    return parts.every(p=>tokens.includes(p));
  });
}
function draw(){
  const q=query.value.trim(), visible=results();
  const blank=!visible.length;
  $('#empty').hidden=!blank;$('#main').hidden=blank;
  $('#match').textContent=q?'找到 '+visible.length+' 个结果 · 搜索范围包括四类成品。':'';
  nav.querySelectorAll('[role=tab]').forEach(b=>{
    const on=b.dataset.group===group;
    b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1;
  });
  $('#main').setAttribute('aria-labelledby','tab-'+group);
  if(blank){grid.replaceChildren();inspect.replaceChildren();return;}
  if(!visible.includes(selected))selected=visible[0];
  grid.className=q?'search':group;
  grid.innerHTML=!q&&group==='all'?spread():visible.map(card).join('');
  panel();
}
function fragment(key){
  try{
    const url=new URL(location.href);
    // Keep shared template links in step with both the picture and the soundtrack.
    for(const [field,value,defaultId] of [['theme',state.report,initial.report],['music',song.id,music[0].id]]){
      if(value===defaultId)url.searchParams.delete(field);
      else url.searchParams.set(field,value);
    }
    url.hash=key;
    history.replaceState(null,'',url);
  }catch{}
}
function switchTo(t){
  stop();query.value='';group=t.group;state[group]=t.id;selected=t;
  fragment(t.group==='all'?'all':t.id);draw();
}
function jumpToPanel(){
  if(matchMedia('(max-width:800px)').matches){
    inspect.scrollIntoView({block:'start'});$('#selectedTitle').focus({preventScroll:true});
  }
}
function choose(t){
  stop();selected=t;
  state[t.group]=t.id;
  if(!query.value.trim())fragment(t.id);
  for(const card of grid.querySelectorAll('[data-entry]')){
    const on=card.dataset.entry===t.id;
    card.classList.toggle('chosen',on);
    const b=card.querySelector('.choose');
    b.setAttribute('aria-pressed',String(on));
    b.textContent=on?'已选':byId(card.dataset.entry).ready?'选用':'介绍';
  }
  panel();
}
function openModal(title,html){
  stop();
  inside.querySelector('video')?.pause();
  $('#dialogtitle').textContent=title;
  inside.innerHTML=html;
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;
}
function showText(value,title='生成提示词',manual=false){
  currentText=value;
  openModal(title,'<textarea aria-label="提示词内容" readonly spellcheck="false"></textarea><div class="actions">'+btn('copytext','复制提示词','primary')+btn('close','关闭','plain')+'</div><p id="guidance" class="note"></p>');
  const field=inside.querySelector('textarea');field.value=value;
  field.focus({preventScroll:true});field.setSelectionRange(0,value.length,'backward');field.scrollTop=0;
  if(manual)$('#guidance').textContent='浏览器限制了自动复制。文字已选中，可按 ⌘C、Ctrl+C 或长按复制。';
}
async function copy(value){
  try{await navigator.clipboard.writeText(value);}
  catch{
    showText(value,'复制提示词',true);
    try{if(!document.execCommand('copy'))return;}catch{return;}
  }
  if(modal.open)modal.close();
  tell('提示词已复制');
}
function watch(id){
  const t=byId(id);
  if(id==='continue')fragment('watch-continue');
  const src=id==='vibe'?'media/vibe-'+song.id+'.mp4':'media/'+id+'.mp4';
  const chapters=id==='vibe'?[[3.8,'智能体'],[15.4,'项目'],[29.9,'日历'],[43.8,'短语榜']]:
    id==='continue'?[[14,'智能体'],[26,'日历'],[37,'猜第一'],[46,'看答案']]:[];
  const cuts=chapters.map(([time,title])=>btn('seek',title,'',time)).join('');
  const note=id==='journal'?t.body:id==='continue'?'harzva 的 2026 · 15 个镜头 · 58 秒 · 有声':'harzva 的 2026 · 54.4 秒 · '+(song.id==='none'?'只保留音效':'配乐《'+song.name+'》');
  openModal('《'+t.name+'》'+(id==='journal'?' · '+(t.excerpt?'旧版节选':'往期无声版'):''),
    `<video controls playsinline preload="metadata" src="${src}" poster="${t.src}" aria-label="${t.name}"></video>
    ${cuts?'<div class="cutrow">'+cuts+'</div>':''}<p class="note">${note}</p>
    <div class="download"><a href="${src}" download="harzva-2026-${src.slice(6)}">下载${t.excerpt?'片段':'短片'} ↓</a></div>`);
  const v=inside.querySelector('video');v.play().catch(()=>{});
}
function picture(id,variant='sync'){
  const t=byId(id),sliced=id==='bili';
  const src=sliced?'art/bili-'+variant+'.jpg':t.src;
  const menu=sliced?'<div class="slices">'+covers.map(([code,label])=>`<button data-act="slice" data-id="${code}" aria-pressed="${code===variant}">${label}</button>`).join('')+'</div>':'';
  const caption=sliced?covers.find(c=>c[0]===variant).slice(1).join(' · '):t.detail;
  openModal(t.name+' · harzva',menu+`<img class="photo" src="${src}" alt="${t.name} ${caption}"><div class="download"><a href="${src}" download="harzva-2026-${src.slice(4)}">${caption} · 下载原图 ↓</a></div>`+
    (!sliced?'<div class="download"><a href="art/harzva-images.zip" download>下载四张 PNG ↓</a></div>':''));
}
function captions(){
  openModal('三份配文 · harzva',`<h3>朋友圈</h3><p class="sample-copy">跟 AI 聊了 2,917 场。我一直以为我最常说的是「帮我」，结果它连前三都没进。</p>
    <h3>短视频</h3><p class="sample-copy">今年最常用的编程语言，只有两个字。开声音看日历，11 月居然响满了 30 天。</p>
    <h3>发给朋友</h3><p class="sample-copy">你也跑一份呗。别发聊天记录，回我一个第一名就行。看看咱俩谁更爱说「继续」。</p>
    <div class="actions">${btn('copy','复制我的配文生成提示词','primary','copy')}${btn('view','先看看','plain','copy')}</div>`);
}
function contribute(){
  openModal('想分享哪一种？',`<h3>一份作品</h3><p class="desc">用自己的记录生成，想让别人读到或看到。可交汇总版网页、已发布的视频链接，或两者一起。</p>
    <a class="line" href="./#submit" target="_blank" rel="noopener">选择投稿类型 ↗</a>
    <h3 class="prln">一款模板</h3><p class="desc">别人可以换上自己的数据继续用。先用标明为示意的数据做预览，说明小屏、缺少数据和减弱动效时如何显示。</p>
    <a class="line" href="./#propose" target="_blank" rel="noopener">复制模板投稿提示词 ↗</a>
    <a class="line" href="https://github.com/Harzva/ContextStudio/tree/main/templates" target="_blank" rel="noopener">查看模板规范 ↗</a>
    <h3 class="prln">只发到自己的账号</h3>${btn('host','选 GitHub Pages 建站方式 ↓')}`);
}
function openRoute(){
  const hash=location.hash.slice(1);
  if(modal.open&&hash!=='watch-continue')modal.close();
  if(hash==='host'||hash==='join'){
    if(!grid.childElementCount)draw();
    document.getElementById(hash)?.scrollIntoView();return;
  }
  if(hash==='watch-continue'){
    switchTo(byId('continue'));watch('continue');return;
  }
  const t=byId(hash)||byId(Object.hasOwn(state,hash)?state[hash]:'annual');
  switchTo(t);
}
nav.innerHTML=options.map(([key,name])=>`<button id="tab-${key}" role="tab" aria-controls="main" data-act="switchGroup" data-group="${key}">${name}${key==='all'?'':'<sup>'+library.filter(t=>t.group===key).length+'</sup>'}</button>`).join('');
nav.onkeydown=e=>{
  const k=e.key;
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(k))return;
  e.preventDefault();
  const i=options.findIndex(o=>o[0]===group);
  const j=k==='Home'?0:k==='End'?options.length-1:(i+(k==='ArrowRight'?1:-1)+options.length)%options.length;
  const el=nav.children[j];el.click();el.focus();
};
query.oninput=()=>{
  stop();
  const items=results();
  if(query.value.trim()&&items.length)selected=items[0];
  else if(!query.value.trim())selected=byId(state[group]);
  draw();
};
query.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Escape'){e.preventDefault();query.value='';query.oninput();}
  else if(e.key==='Enter'||e.key==='ArrowDown')grid.querySelector('.shot')?.focus();
};
modal.addEventListener('close',()=>{
  const v=inside.querySelector('video');
  if(v){v.pause();v.removeAttribute('src');v.load();}
  if(location.hash==='#watch-continue')fragment('continue');
  inside.replaceChildren();
});
modal.addEventListener('click',e=>{
  const r=modal.getBoundingClientRect();
  if(e.target===modal&&(e.clientX<r.left||e.clientY<r.top||e.clientX>r.right||e.clientY>r.bottom))modal.close();
});
document.addEventListener('click',ev=>{
  if(ev.target.closest('a[href="#all"]')){
    ev.preventDefault();switchTo(suite);window.scrollTo({top:0,behavior:'instant'});return;
  }
  const b=ev.target.closest('button[data-act]');
  if(!b||b.disabled)return;
  const {act,id}=b.dataset;
  const t=byId(id);
  const focusAgain=()=>{if(!ev.detail)inspect.querySelector('[data-act="'+act+'"][data-id="'+id+'"]')?.focus({preventScroll:true});};
  switch(act){
    case 'reset':Object.assign(state,initial);song=music[0];switchTo(suite);$('#tab-all').focus();break;
    case 'switchGroup':switchTo(byId(state[b.dataset.group]));break;
    case 'switch':switchTo(t);jumpToPanel();break;
    case 'choose':choose(t);jumpToPanel();break;
    case 'skin':state.report=t.id;fragment('all');stop();draw();focusAgain();break;
    case 'music':stop();song=music.find(m=>m.id===id);fragment(selected.id);panel();focusAgain();break;
    case 'listen':sound();break;
    case 'view':showText(promptFor(id));break;
    case 'copy':copy(promptFor(id));break;
    case 'copytext':copy(currentText);break;
    case 'close':modal.close();break;
    case 'back':grid.querySelector('.chosen .shot,.lens')?.focus();break;
    case 'preview':
      if(t===suite){switchTo(t);break;}
      choose(t);
      if(t.group==='report')window.open('report.html?theme='+id,'_blank','noopener');
      else if(t.group==='motion')watch(id);
      else picture(id);
      break;
    case 'watch':watch(id);break;
    case 'picture':picture(id);break;
    case 'slice':picture('bili',id);inside.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});break;
    case 'seek':{
      const v=inside.querySelector('video');
      v.currentTime=Number(id);v.play().catch(()=>{});break;
    }
    case 'contribute':contribute();break;
    case 'captions':captions();break;
    case 'host':modal.close();location.hash='host';$('#host').scrollIntoView();break;
  }
});
ContextStudioPages.picker($('#hostChoice'),()=>state.report,copy,showText);
window.addEventListener('hashchange',openRoute);
function pauseMedia(){
  stop();
  inside.querySelector('video')?.pause();
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pauseMedia();});
window.addEventListener('pagehide',pauseMedia);
openRoute();
})();
