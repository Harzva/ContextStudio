'use strict';
const $=q=>document.querySelector(q);
const $$=q=>[...document.querySelectorAll(q)];
const themes=[
  ['toybox','漫游手账','太空猫 · 白纸手绘','手帐 太空猫 星球 图画书 玩具盒 童趣 绘本 可爱 浅色 白色 手绘 插图'],
  ['aurora','极光年轮','渐变光环 · 深色','极光 星空 彩色 紫色 年轮 环形 波形 光谱 夜晚 暗色'],
  ['dusk','暮色云海','晚霞 · 云层','紫色 云朵 柔和 深色 黄昏 渐变 落日 暗色 夜空'],
  ['swiss','瑞士撞色','几何构图 · 鲜明色块','瑞士 国际主义 撞色 排版 海报 设计 简约 红色 蓝色 浅色'],
  ['celadon','东方青绿','水墨 · 东方留白','青绿 山水 国风 中式 传统 清雅 纸张 浅色 水墨 风景 绿色'],
  ['paper','纸艺 Bento','纸艺拼贴 · 分格','便当 拼贴 手工 卡片 网格 模块 纸质 浅色 纸张 白色 极简'],
];
const params=new URLSearchParams(location.search);
let picked=themes.find(t=>t[0]===params.get('theme'))||themes[0];
const grid=$('#swatches'), search=$('#query'), toast=$('#toast'), viewer=$('#viewer');
const textArea=$('#promptText');
let timer;
function feedback(message){
  clearTimeout(timer);toast.textContent=message;
  timer=setTimeout(()=>toast.textContent='',4300);
}
const song=$('#song'), sample=$('#sample'), listen=$('#listen');
const songIds=['starlight','stroll','night','none'];
// Browsing here never contacts a video platform. Only an explicit link
// navigates there. Submitted data is pre-rendered at build time.
const bookQuery=$('#bookQuery'), books=$$('.books li'), kinds=$$('[data-kind]');
const normal=s=>s.normalize('NFKC').toLowerCase().replace(/[. -]+/g,' ').trim();
const index=books.map(el=>({
  el, text:normal([el.querySelector('b').textContent,el.querySelector('small').textContent,el.dataset.tools].join(' ')),
  web:!!el.querySelector('.book-read'),video:!!el.querySelector('.book-video')
}));
const editions=$$('[data-edition]');
for(const el of editions)index.push({
  el,text:normal([el.querySelector('a').textContent,el.dataset.edition,
    ...[...el.querySelectorAll('[data-model]')].map(a=>a.textContent+' '+a.dataset.model)].join(' ')),
  web:true,video:false
});
function filterBooks(kind=$('[data-kind][aria-pressed=true]').dataset.kind){
  for(const button of kinds)button.setAttribute('aria-pressed',String(button.dataset.kind===kind));
  const words=normal(bookQuery.value).split(/\s+/);
  let count=0;
  for(const row of index){
    row.el.hidden=(kind!=='all'&&!row[kind])||!words.every(word=>row.text.includes(word));
    if(!row.el.hidden)count++;
  }
  $('#bookCount').textContent=count+' / '+index.length+' 份';
  $('#bookClear').hidden=!bookQuery.value;
  $('#bookEmpty').hidden=!!count;
  $('#editions').hidden=!editions.some(el=>!el.hidden);
  $('#galleryNote').hidden=$('.books').hidden=!books.some(el=>!el.hidden);
}
for(const button of kinds)button.onclick=()=>filterBooks(button.dataset.kind);
function clearBooks(all){
  bookQuery.value='';
  filterBooks(all?'all':undefined);
  bookQuery.focus();
}
$('#bookReset').onclick=()=>clearBooks(true);
$('#bookClear').onclick=()=>clearBooks(false);
bookQuery.oninput=()=>filterBooks();
bookQuery.onkeydown=event=>{
  if(event.isComposing)return;
  if(event.key==='Escape'){
    event.preventDefault();
    if(bookQuery.value)clearBooks(false);else bookFind.click();
  }
  if(event.key==='ArrowDown'||event.key==='Enter'){
    event.preventDefault();
    const special=$('[data-edition]:not([hidden])');
    const video=$('[data-kind=video]').getAttribute('aria-pressed')==='true';
    const first=$('.books li:not([hidden]) '+(video?'.book-video':'a'));
    const compact=s=>normal(s).replaceAll(' ','');
    const query=compact(bookQuery.value);
    const exact=query&&special&&[...special.querySelectorAll('a')].find(a=>
      [a.textContent,...(a.dataset.model||'').split('|')].some(name=>compact(name)===query));
    (exact||first||special?.querySelector('a'))?.focus();
  }
};
filterBooks();
const bookFind=$('#bookFind'), bookSearch=$('#bookSearch');
bookFind.hidden=$('.book-bar').hidden=false;
bookFind.onclick=()=>{
  const opening=bookSearch.hidden;
  bookSearch.hidden=!opening;
  bookFind.setAttribute('aria-expanded',String(opening));
  bookFind.textContent=opening?'收起搜索':'搜索作品';
  if(opening)bookQuery.focus();
  else {bookQuery.value='';filterBooks();bookFind.focus();}
};
const submitKind=$('#submitKind');
function submissionNote(){
  const mode=submitKind.value;
  $('#bookDisclosure').textContent=(mode==='video'?'':'网页版保留署名、逐日输入量、时段、对话和智能体统计，去掉原话和项目名。')+
    (mode==='web'?'':'视频只收公开链接，署名和年份一同展示。请先检查画面和声音。');
}
submitKind.onchange=submissionNote;
submissionNote();
function galleryPrompt(theme){
  const mode=submitKind.value;
  const video=mode!=='web', web=mode!=='video';
  const what=web?(video?'网页年报和视频':'网页年报'):'视频链接';
  const extra=video?' --video "<公开视频网址>"':'';
  return [
    '帮我向 ContextStudio 分享广场投稿我的 2026 '+what+'。从 https://github.com/Harzva/ContextStudio 获取最新 main，读 gallery/README.md，在仓库根目录用 Node.js 22.13+ 操作。',
    '用我指定的公开英文署名替换 <alias>，用双引号括起来。没给就问我，不要用电脑用户名。'+(video?'向我要我已公开的视频直链，去掉跟踪参数。':''),
    ...(web?[
      '已有年报就用 node scripts/gallery.mjs --report "<本机的 report.html>" --alias "<alias>" --theme '+theme+extra,
      '没有年报就运行 node scripts/recap.mjs --local --year 2026 --theme '+theme+' --format report --gallery "<alias>"。没有数据就停下说明，不套用示例。'+(video?'再用上一步命令把刚生成的 report.html 和视频链接一起做成投稿文件。':''),
      '只公开署名、年份、模板、每日输入量、时段、对话深度和智能体汇总'+(video?'及视频链接':'')+'。不要公开原话、项目名或路径。'
    ]:[
      '只运行 node scripts/gallery.mjs --alias "<alias>" --year 2026'+extra+'。不扫描会话、不上传视频文件。'
    ]),
    '先把 preview.html 和准备提交的 JSON 给我看，提醒我公开仓库会保留历史。等我确认投稿，再用 node scripts/gallery.mjs --stage "<刚生成的 JSON 文件路径>"和 node scripts/gallery.mjs --validate。',
    '从最新 main 新建分支，只提交 gallery/entries/ 下刚生成的那一个 JSON，核对差异后从我的 fork 向 Harzva/ContextStudio 的 main 提 PR，把链接发给我。不要提交 HTML、日志、密钥或其他文件，不代发到社交平台。'
  ].join('\n');
}
function promptFor(kind,theme=picked[0]){
  if(kind==='gallery')return galleryPrompt(theme);
  if(kind==='template')return [
    "帮我向 https://github.com/Harzva/ContextStudio 提交一款年报模板。",
    "读 main 上的 templates/README.md 和 templates/example.md。我想做一款「撕页日历」，让一页代表一个有输入的日子。",
    "先给我看一个月的预览。用明确标注的虚拟数据，包括空日期、闰日和只有一天的情况，不读我电脑上的对话。",
    "写明要做网页皮肤、视频分镜或图片版式，说明数据字段、交互或节奏、缺数据的表现、减弱动效方案、素材来源和授权。",
    "只准备 templates/proposals/paper-calendar/ 下的 README.md 和原创静态预览，链接用相对路径。",
    "先展示文件清单和预览。确认投稿后，从我的 fork 向上游 main 提 PR，把链接给我。"
  ].join('\n');
  return ContextStudioPrompt.message({kind,theme,music:song.value,...preferences.read()});
}
function showText(value,title,fallback=false){
  $('#viewerTitle').textContent=title;
  $('#original').hidden=$('#download').hidden=true;
  $('#copyText').hidden=textArea.hidden=false;
  textArea.value=value;
  $('#help').textContent=fallback?'请长按文字或使用系统复制快捷键。':'';
  if(!viewer.open)viewer.showModal();
  // Anchor the selection at its start so the opening line stays in view.
  textArea.focus({preventScroll:true});
  textArea.setSelectionRange(0, value.length, 'backward');
  textArea.scrollTop=0;
}
async function copy(value,caption=false){
  let ok=false;
  try{await navigator.clipboard.writeText(value);ok=true;}catch{
    showText(value,caption?'复制文案':'复制提示词',true);
    try{ok=document.execCommand('copy');}catch{}
  }
  if(ok){
    if(viewer.open)viewer.close();
    feedback(caption?'已复制文案':'已复制，粘贴给本机的 Codex 或 Claude Code 即可。');
  }
}
$$('[data-prompt]').forEach(btn=>btn.onclick=()=>copy(promptFor(btn.dataset.prompt)));
$$('[data-view]').forEach(btn=>btn.onclick=()=>showText(promptFor(btn.dataset.view),({devices:'多机年报提示词',gallery:'年报投稿提示词',template:'模板投稿提示词'})[btn.dataset.view]||'年报提示词'));
$$('[data-caption]').forEach(btn=>btn.onclick=()=>copy(btn.previousElementSibling.innerText,true));
$('#close').onclick=()=>viewer.close();
$('#copyText').onclick=()=>copy(textArea.value,$('#viewerTitle').innerText==='复制文案');
viewer.addEventListener('click',e=>{
  const rect=viewer.getBoundingClientRect();
  if(e.target===viewer&&(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom))viewer.close();
});
$$('[data-print]').forEach(link=>link.onclick=e=>{
  if(e.ctrlKey||e.shiftKey||e.metaKey||e.altKey)return;
  e.preventDefault();
  const name=link.querySelector('b').textContent;
  $('#viewerTitle').textContent=name+' · harzva';
  $('#original').src=link.href;$('#original').alt=link.querySelector('img').alt;
  $('#download').href=link.href;
  $('#help').textContent='';
  $('#copyText').hidden=textArea.hidden=true;
  $('#original').hidden=$('#download').hidden=false;
  viewer.showModal();
});
const agentClip=$('#agentClip'),agentSeek=$('#agentSeek'),agentPlay=$('#agentPlay'),agentSound=$('#agentSound');
function syncClip(){
  const playing=!agentClip.paused&&!agentClip.ended;
  agentPlay.classList.toggle('playing',playing);
  const action=playing?'暂停':agentClip.ended?'重播':'播放';
  agentPlay.setAttribute('aria-label',action+'智能体片段');
  agentClip.setAttribute('aria-label',action+' harzva 的 13 种智能体点亮与排行，11.6 秒');
  agentSound.textContent=agentClip.muted?'开声音':'静音';
  agentSeek.value=agentClip.currentTime;
  agentSeek.setAttribute('aria-valuetext',Number(agentSeek.value)+' 秒，共 11.6 秒');
}
function toggleClip(){
  if(agentClip.ended||agentClip.currentTime>=agentClip.duration){
    agentClip.currentTime=0;
    agentClip.play().catch(()=>syncClip());
  }else if(agentClip.paused)agentClip.play().catch(()=>syncClip());
  else agentClip.pause();
}
agentClip.controls=false;agentClip.tabIndex=0;
agentClip.onclick=agentPlay.onclick=toggleClip;
agentClip.onkeydown=e=>{
  if(['Enter',' '].includes(e.key)){e.preventDefault();toggleClip();}
};
agentSound.onclick=()=>{agentClip.muted=!agentClip.muted;};
agentSeek.oninput=()=>{agentClip.currentTime=Number(agentSeek.value);};
for(const event of ['ended','timeupdate','volumechange','pause','play','seeked'])agentClip.addEventListener(event,syncClip);
$('#agentTransport').hidden=false;syncClip();
const tabs=$$('[role=tab]');
function setTab(id,move=false){
  if(!tabs.some(tab=>tab.getAttribute('aria-controls')===id))return;
  if(id!=='motion')agentClip.pause();
  for(const tab of tabs){
    const panel=tab.getAttribute('aria-controls'),on=panel===id;
    tab.setAttribute('aria-selected',String(on));tab.tabIndex=on?0:-1;
    document.getElementById(panel).hidden=!on;
    if(on&&move)tab.focus();
  }
}
function replaceAddress(id){
  const u=new URL(location.href);
  if(id)u.hash=id;
  if(picked[0]==='toybox')u.searchParams.delete('theme');else u.searchParams.set('theme',picked[0]);
  try{history.replaceState(null,'',u);}catch{}
}
tabs.forEach((tab,i)=>{
  tab.onclick=()=>{
    const id=tab.getAttribute('aria-controls');
    setTab(id);replaceAddress(id);
  };
  tab.onkeydown=e=>{
    const j={ArrowRight:(i+1)%tabs.length,ArrowLeft:(i+tabs.length-1)%tabs.length,Home:0,End:tabs.length-1}[e.key];
    if(j===undefined)return;
    e.preventDefault();tabs[j].click();tabs[j].focus();
  };
});
function clearEditionsFilter(){
  bookQuery.value='';filterBooks('all');
}
$('.smallline a[href="#editions"]').addEventListener('click',clearEditionsFilter);
function followHash(){
  const target=location.hash.slice(1);
  if(target==='editions')clearEditionsFilter();
  if(['gallery','editions','xiaomoshu','skins','submit','share','pages','continue','propose'].includes(target)){
    $('#video video').pause();agentClip.pause();sample.pause();
  }else if(target==='agents'){
    setTab('motion');
    $('#agents').scrollIntoView({block:'center'});
  }else if(['images','copy','motion'].includes(target)){
    setTab(target);
    $('#share').scrollIntoView({block:'start'});
  }
}
window.addEventListener('hashchange',followHash);
// Insert only the curated names above. Searches never become HTML or prompts.
for(const [key,title,style] of themes) {
  const row=document.createElement('div');row.className='swatch';
  row.innerHTML='<a href="report.html?theme='+key+'" aria-label="预览'+title+'互动年报"><img loading="lazy" decoding="async" fetchpriority="low" src="skins/'+key+'.webp" alt="'+title+'的实际年报首页" width="960" height="466"></a>'+
    '<div><h3><a href="report.html?theme='+key+'">'+title+' ↗</a></h3><button data-pick="'+key+'" aria-label="选择'+title+'"></button></div><p>'+style+' · '+key+'</p>';
  const button=row.querySelector('button');
  button.onclick=()=>{
    picked=themes.find(t=>t[0]===key);
    refresh();replaceAddress('skins');
    feedback('已选「'+title+'」，提示词已同步更新。');
  };
  grid.append(row);
}
function refresh(){
  $$('[data-read]').forEach(a=>a.href='report.html?theme='+picked[0]);
  updateStudioLinks();
  $('#selected').textContent=picked[1];
  $('#useSkin').textContent='复制'+picked[1]+'提示词';
  $$('[data-pick]').forEach(b=>{
    const active=b.dataset.pick===picked[0];
    b.setAttribute('aria-pressed',String(active));
    b.textContent=active?'✓ 已选':'选用';
  });
}
function filterThemes(){
  const norm=s=>s.normalize('NFKC').trim().toLowerCase();
  const keys=norm(search.value).split(/\s+/);
  let n=0;
  themes.forEach((theme,i)=>{
    const match=keys.every(k=>norm(theme.join(' ')).includes(k));
    grid.children[i].hidden=!match;
    if(match)n++;
  });
  $('#clear').hidden=!search.value;
  $('#count').textContent='显示 '+n+' / '+themes.length+' 款';
  $('#empty').hidden=n!==0;grid.hidden=n===0;
}
function clearSearch(){search.value='';filterThemes();search.focus();}
$('#clear').onclick=$('#reset').onclick=clearSearch;
search.oninput=filterThemes;
search.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Escape'){e.preventDefault();clearSearch();}
  if(e.key==='ArrowDown'){e.preventDefault();grid.querySelector('.swatch:not([hidden]) a')?.focus();}
  if(e.key==='Enter'&&grid.querySelectorAll('.swatch:not([hidden])').length===1){
    e.preventDefault();grid.querySelector('.swatch:not([hidden]) button').click();
  }
};
grid.addEventListener('keydown',e=>{
  if(e.key==='Escape'||e.key==='ArrowUp'&&e.target===grid.querySelector('.swatch:not([hidden]) a')){
    e.preventDefault();search.focus();
  }
});
search.value=(params.get('q')||'').slice(0,48);
refresh();filterThemes();followHash();

// Keep the first view independent of the gallery. On a fast connection the
// next section can be ready when the reader scrolls down.
window.addEventListener('load',()=>{
  const link=navigator.connection;
  if(!window.requestIdleCallback || link?.saveData || (link?.effectiveType && link.effectiveType!=='4g'))return;
  window.requestIdleCallback(()=>{
    for(const img of $$('.swatch img[loading=lazy], .prints img[loading=lazy]')){
      if(!img.complete&&!img.closest('[hidden]'))img.loading='eager';
    }
  });
},{once:true});

const video=$('#video video'),seek=$('#seek'),audio=$('#audio'),toggle=$('#toggle');
const middle=$('.middle'), motion=matchMedia('(prefers-reduced-motion: reduce)');
let userPlayed=false,autoMuted=false,attempted=false,inView=false;
agentClip.addEventListener('play',()=>{userPlayed=true;video.pause();sample.pause();});
video.addEventListener('play',()=>{agentClip.pause();sample.pause();});
function syncSample(){
  const playing=!sample.paused&&!sample.ended;
  listen.textContent=playing?'停止试听':'试听 10 秒';
  listen.setAttribute('aria-pressed',String(playing));
}
$('#music').hidden=false;
song.onchange=()=>{
  updateStudioLinks();
  sample.pause();
  listen.hidden=song.value==='none';
  feedback('已更新年报和视频提示词。示例短片保留原配乐。');
};
listen.onclick=()=>{
  if(!sample.paused){sample.pause();return;}
  if(!songIds.includes(song.value)||song.value==='none')return;
  userPlayed=true;
  video.pause();agentClip.pause();
  sample.src='media/'+song.value+'.mp3';
  sample.play().catch(error=>{
    if(error.name!=='AbortError')feedback('试听没有播放，请再点一次或在离线短片里试听。');
    syncSample();
  });
};
['play','pause','ended','error'].forEach(type=>sample.addEventListener(type,syncSample));
function syncControls(){
  const playing=!video.paused&&!video.ended;
  toggle.classList.toggle('playing',playing);
  toggle.title=playing?'暂停视频':'播放视频';
  toggle.setAttribute('aria-label',toggle.title);
  middle.hidden=playing;
  middle.setAttribute('aria-label',video.ended?'重新播放':'播放视频');
  video.setAttribute('aria-label',(playing?'暂停':'播放')+' harzva 的年度短片');
  audio.setAttribute('aria-pressed',String(!video.muted));
  audio.querySelector('span').textContent=video.muted?'开声音':'静音';
}
function clock(t){return Math.floor(t/60).toString().padStart(2,'0')+':'+Math.floor(t%60).toString().padStart(2,'0');}
function syncTime(){
  if(Number.isFinite(video.duration))seek.max=video.duration;
  seek.value=video.currentTime;
  const now=clock(video.currentTime);$('#time').value=now;
  seek.setAttribute('aria-valuetext',now+' / '+clock(Math.round(video.duration||44.8)));
}
function play(){
  video.play().catch(()=>syncControls());
}
function playPause(){
  userPlayed=true;
  if(video.paused){
    if(autoMuted){video.muted=false;autoMuted=false;}
    if(video.ended)video.currentTime=0;
    play();
  }
  else video.pause();
}
function jump(second){
  userPlayed=true;autoMuted=false;
  video.muted=false;
  const start=()=>{video.currentTime=second;syncTime();play();};
  if(video.readyState>=1)start();else {video.addEventListener('loadedmetadata',start,{once:true});video.load();}
  const r=video.getBoundingClientRect();
  if(r.top<0||r.bottom>innerHeight)$('#video').scrollIntoView({block:'center'});
}
['ended','pause','play','volumechange'].forEach(name=>video.addEventListener(name,syncControls));
['loadedmetadata','timeupdate','seeked'].forEach(name=>video.addEventListener(name,syncTime));
$('#calendar').onclick=()=>jump(24.3);
for(const link of $$('.book-video[href="#video"]'))link.onclick=e=>{
  if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
  e.preventDefault();
  jump(0);
  video.focus({preventScroll:true});
};
$$('[data-seek]').forEach(b=>b.onclick=()=>jump(Number(b.dataset.seek)));
middle.onclick=playPause;
toggle.onclick=playPause;
audio.onclick=()=>{
  userPlayed=true;autoMuted=false;
  video.muted=!video.muted;
  if(!video.muted&&video.paused){if(video.ended)video.currentTime=0;play();}
  syncControls();
};
video.onclick=()=>{if(!video.controls)playPause();};
video.onkeydown=e=>{
  if(!video.controls&&[' ','Enter'].includes(e.key)){e.preventDefault();playPause();}
};
video.tabIndex=0;
seek.oninput=()=>{userPlayed=true;video.currentTime=Number(seek.value);};
const expand=$('#expand');
expand.hidden=!video.requestFullscreen&&!video.webkitEnterFullscreen;
expand.onclick=async()=>{
  try{
    if(video.requestFullscreen)await video.requestFullscreen();
    else video.webkitEnterFullscreen();
  }catch{feedback('当前浏览器不支持全屏，可下载短片观看。');}
};
document.addEventListener('fullscreenchange',()=>{video.controls=document.fullscreenElement===video;});
video.onwebkitendfullscreen=()=>video.controls=false;
video.controls=false;$('#video .transport').hidden=false;
syncControls();syncTime();
// Ask once, in view. Only fall back on a policy refusal. A late rejection
// must never undo a visitor's explicit play, mute, pause or track preview.
async function autoPlay(){
  if(attempted||userPlayed||motion.matches||document.hidden||!inView)return;
  if(location.hash&&!['#video','#start'].includes(location.hash))return;
  attempted=true;
  try{await video.play();}
  catch(error){
    if(error.name==='NotAllowedError'&&!userPlayed&&inView&&!document.hidden&&!motion.matches){
      autoMuted=video.muted=true;
      play();
    }
    syncControls();
  }
}
if('IntersectionObserver' in window){
  new IntersectionObserver(([entry])=>{
    inView=entry.intersectionRatio>=.4;
    if(inView)autoPlay();
    else if(!entry.isIntersecting&&!document.fullscreenElement)video.pause();
  },{threshold:[0,.4]}).observe(video);
}
motion.addEventListener?.('change',()=>{if(motion.matches)video.pause();});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){video.pause();agentClip.pause();sample.pause();}
  else autoPlay();
});
video.addEventListener('error',()=>{
  $('#video .transport').hidden=true;middle.hidden=true;video.controls=true;
  $('#calendar').hidden=true;$('#film-caption span').textContent='请下载后播放';
});

function updateStudioLinks(){
  for(const a of $$('[data-studio]'))a.href='templates.html?theme='+picked[0]+'&music='+(songIds.includes(song.value)?song.value:'starlight')+a.hash;
  for(const a of $$('[data-usage]'))a.href='report.html?theme='+picked[0]+'#usage';
}
updateStudioLinks();
const preferences=ContextStudioPrompt.picker($('#homePages'),()=>promptFor('all'),text=>copy(text),showText);
const cinema=$('#cinema'), film=$('#cinema video');
for(const a of $$('[data-film]'))a.addEventListener('click',e=>{
  if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||!cinema.showModal)return;
  e.preventDefault();userPlayed=true;
  video.pause();agentClip.pause();sample.pause();
  film.src=a.href;
  cinema.showModal();
  film.play().catch(()=>{});
});
$('#exitCinema').onclick=()=>cinema.close();
cinema.addEventListener('click',e=>{
  const r=cinema.getBoundingClientRect();
  if(e.target===cinema&&(e.clientX<r.left||e.clientY<r.top||e.clientX>r.right||e.clientY>r.bottom))cinema.close();
});
cinema.onclose=()=>{film.pause();film.removeAttribute('src');film.load();};
for(const b of $$('[data-cut]'))b.onclick=()=>{film.currentTime=Number(b.dataset.cut);film.play().catch(()=>{});};
document.addEventListener('visibilitychange',()=>{if(document.hidden)film.pause();});

// Keep the preview local. Only the selected link or player navigates away.
function miniPreview(){
  const root=$('#xiaomoshu');
  const screen=$('#mini-screen');
  const page=$('#mini-read');
  const views=$$('.mini-views [data-mini]');
  const devices=$$('.mini-choices [data-shot]');
  let selected=devices[0];
  function show(mode){
    for(const button of views)button.setAttribute('aria-pressed',String(button.dataset.mini===mode));
    for(const panel of $$('.mini-panel'))panel.hidden=panel.dataset.panel!==mode;
    for(const device of devices)device.setAttribute('aria-pressed',String(device===selected));
    const key=selected.dataset.shot;
    const shot=mode==='read'?key:mode==='pick'?'subset':'video';
    const alt=mode==='pick'?'只选中多机汇总、Mac mini 和 linux-4090':mode==='film'?
      '小模书正在播放 harzva 的年度编程语言榜':selected.querySelector('span').textContent+'，'+selected.querySelector('b').textContent+' 条输入';
    screen.alt=alt;
    screen.src='art/xiaomoshu/'+shot+'.png';
    screen.parentElement.href=screen.src;
    page.href='harzva/2026/'+(key==='all'?'index':key)+'.html';
  }
  for(const group of [views,devices]){
    group.forEach((button,i)=>{
      button.onclick=()=>{
        if(button.dataset.shot)selected=button;
        show(button.dataset.mini||'read');
      };
      button.onkeydown=event=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
        event.preventDefault();
        const n=event.key==='Home'?0:event.key==='End'?group.length-1:
          (i+group.length+(event.key==='ArrowLeft'?-1:1))%group.length;
        group[n].focus();
        group[n].click();
      };
    });
  }
  root.querySelector('.mini-views').hidden=false;
  root.querySelector('.mini-choices').hidden=false;
}
miniPreview();
