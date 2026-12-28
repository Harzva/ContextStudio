'use strict';
const $=q=>document.querySelector(q);
const $$=q=>[...document.querySelectorAll(q)];
const themes=[
  ['toybox','漫游手账','太空猫 · 纸面插画','手帐 太空猫 星球 温暖 图画书 玩具盒 童趣 绘本 可爱 浅色 米白 手绘 星夜 插图'],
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
function promptFor(kind,theme=picked[0]){
  const task={
    all:'导出互动年报、四张分享图、三份配文和带配乐与日历音效的竖屏视频。',
    images:'导出海报、方图、横版封面和热力年历的 PNG 与 SVG，供我剪视频。',
    copy:'交付朋友圈、短视频和私聊三种配文，用我自己的数据，不照搬示例数字。',
    motion:'用仓库的 Vibe Motion 组件生成有声竖屏 MP4 和可重剪的 motion.html。保留智能体、工程、会响的日历和有数据的口头禅榜。'
  }[kind];
  const flag=kind==='all'?'':' --format '+kind;
  return [
    "用我本机自动检测到的智能体记录做一份 2026 AI 年报，无需手工导入。",
    '从 https://github.com/Harzva/ContextStudio 获取主分支，',
    '在仓库根目录用 Node.js 22.13 或更高版本运行',
    'node scripts/recap.mjs --local --year 2026 --theme '+theme+flag,
    task,
    "没有数据就说明原因，绝不虚构或套用示例。原话只在本机统计。",
    "不要上传日志或代发，检查成品后告诉我保存位置。"
  ].join('\n');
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
$$('[data-view]').forEach(btn=>btn.onclick=()=>showText(promptFor(btn.dataset.view),'生成提示词'));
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
function followHash(){
  const target=location.hash.slice(1);
  if(target==='agents'){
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
  row.innerHTML='<a href="report.html?theme='+key+'" aria-label="预览'+title+'互动年报"><img src="skins/'+key+'.webp" alt="'+title+'的实际年报首页" width="960" height="466"></a>'+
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

const video=$('#video video'),seek=$('#seek'),audio=$('#audio'),toggle=$('#toggle');
const middle=$('.middle'), motion=matchMedia('(prefers-reduced-motion: reduce)');
let userPlayed=false;
agentClip.addEventListener('play',()=>{userPlayed=true;video.pause();});
video.addEventListener('play',()=>agentClip.pause());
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
  if(video.paused){if(video.ended)video.currentTime=0;play();}
  else video.pause();
}
function jump(second){
  userPlayed=true;
  video.muted=false;
  const start=()=>{video.currentTime=second;syncTime();play();};
  if(video.readyState>=1)start();else {video.addEventListener('loadedmetadata',start,{once:true});video.load();}
  const r=video.getBoundingClientRect();
  if(r.top<0||r.bottom>innerHeight)$('#video').scrollIntoView({block:'center'});
}
['ended','pause','play','volumechange'].forEach(name=>video.addEventListener(name,syncControls));
['loadedmetadata','timeupdate','seeked'].forEach(name=>video.addEventListener(name,syncTime));
$('#calendar').onclick=()=>jump(24.3);
$$('[data-seek]').forEach(b=>b.onclick=()=>jump(Number(b.dataset.seek)));
middle.onclick=()=>{if(video.currentTime===0)video.muted=false;playPause();};
toggle.onclick=playPause;
audio.onclick=()=>{
  const listen=video.muted;video.muted=!listen;
  if(listen){userPlayed=true;if(video.paused)play();}
  syncControls();
};
video.onclick=()=>{if(!video.controls)playPause();};
video.onkeydown=e=>{
  if(!video.controls&&[' ','Enter'].includes(e.key)){e.preventDefault();playPause();}
};
video.tabIndex=0;
seek.oninput=()=>{video.currentTime=Number(seek.value);};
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
function autoPlay(){
  if(!motion.matches&&!userPlayed&&video.muted)play();
}
if('IntersectionObserver' in window){
  new IntersectionObserver(([entry])=>{
    if(entry.intersectionRatio>=0.4)autoPlay();
    else if(!entry.isIntersecting&&!document.fullscreenElement)video.pause();
  },{threshold:[0,.4]}).observe(video);
}
motion.addEventListener?.('change',()=>{if(motion.matches)video.pause();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){video.pause();agentClip.pause();}});
video.addEventListener('error',()=>{
  $('#video .transport').hidden=true;middle.hidden=true;video.controls=true;
  $('#calendar').hidden=true;$('#film-caption span').textContent='请下载后播放';
});
