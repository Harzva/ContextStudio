const $=id=>document.getElementById(id);
let token=location.hash.slice(1);
if(token){sessionStorage.setItem('contextstudio-token',token);history.replaceState(null,'',location.pathname);}
else token=sessionStorage.getItem('contextstudio-token')||'';
let page='sources',packText='';
function status(message,error=false){$('status').textContent=message;$('status').className=error?'error':'';}
async function api(endpoint,data){const opts={headers:{Authorization:'Bearer '+token}};if(data!==undefined){opts.method='POST';opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(data);}const res=await fetch('/api/'+endpoint,opts),v=await res.json();if(!res.ok)throw Error(v.error);return v;}
async function action(fn){try{status('处理中…');await fn();status('已更新');}catch(e){status(e.message,true);}}
function el(tag,text,cls){const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node;}
function btn(label,fn){const b=el('button',label);b.type='button';b.onclick=()=>action(fn);return b;}
function row(root,...nodes){const d=el('div','','entry');d.append(...nodes);root.append(d);}
function clearEvidence(){ $('results').replaceChildren(); $('memories').replaceChildren(); $('summary').replaceChildren(); $('packOutput').textContent=''; packText=''; $('download').disabled=true; }
function empty(root,message){root.replaceChildren(el('p',message,'muted'));}
async function refresh(){
  if(page==='sources'){
    const [s,c]=await Promise.all([api('status'),api('candidates')]);
    $('candidates').replaceChildren();$('grants').replaceChildren();
    for(const x of c)row($('candidates'),el('span',x.label+' · '+x.path,'muted'),btn('选择',async()=>{$('root').value=x.path;}));
    if(!s.sources.length)empty($('grants'),'尚未授权任何数据源');
    for(const x of s.sources)row($('grants'),el('strong',x.path),el('span',x.content?'元数据及用户原话':'仅元数据','muted'),btn('撤销授权',async()=>{if(confirm('撤销将清除全部派生索引和记忆，需要重新扫描其他数据源。')){await api('source/remove',{root:x.path});clearEvidence();await refresh();}}));
  }
  if(page==='report'){
    const r=await api('report'),d=$('summary');d.replaceChildren(el('h2',r.sessions.n+' 个会话 · '+r.sessions.userInputs+' 次用户输入'));
    d.append(el('h2','按数据源'));for(const x of r.sources)row(d,el('strong',x.source),el('span',x.sessions+' 场会话','muted'));
    d.append(el('h2','工程'));for(const x of r.projects)row(d,el('strong',x.project),el('span',x.sessions+' 场会话','muted'),el('code',x.project_id),btn('生成上下文包',async()=>{$('project').value=x.project_id;await navigate('pack');}));
    d.append(el('h2','月份'));for(const x of r.months)row(d,el('span',x.month+' · '+x.sessions));
  }
  if(page==='memory'){
    const r=await api('memories'),d=$('memories');d.replaceChildren();
    if(!r.length)empty(d,'尚无经过确认的记忆');
    for(const x of r)row(d,el('p',x.text),el('code',x.evidence),btn('删除',async()=>{await api('memory/remove',{id:x.id});await refresh();}));
  }
}
async function navigate(next){page=next;for(const b of document.querySelectorAll('nav button')){if(b.dataset.page===page){b.setAttribute('aria-current','page');$('heading').textContent=b.textContent;}else b.removeAttribute('aria-current');}for(const s of document.querySelectorAll('main section'))s.hidden=s.id!==page;await refresh();}
for(const b of document.querySelectorAll('nav button'))b.onclick=()=>action(()=>navigate(b.dataset.page));
$('refresh').onclick=()=>action(refresh);
$('grant').onsubmit=e=>{e.preventDefault();action(async()=>{if(!confirm('授权 ContextStudio 读取选中的日志目录？'))return;await api('source/add',{root:$('root').value,content:$('grantText').checked});clearEvidence();$('root').value='';$('grantText').checked=false;await refresh();});};
$('scan').onclick=()=>action(async()=>{const r=await api('scan',{});await navigate('report');$('heading').textContent='统计与工程 · '+r.sessions+' 个会话';});
$('purge').onclick=()=>action(async()=>{if(confirm('清除本应用派生索引和记忆？源日志不会被修改。')){await api('purge',{});clearEvidence();await refresh();}});
$('search').onsubmit=e=>{e.preventDefault();action(async()=>{const r=await api('search',{q:$('q').value,includeText:$('searchText').checked}),d=$('results');d.replaceChildren(el('h2','会话 · '+r.sessions.length));for(const x of r.sessions)row(d,el('strong',x.project+' · '+x.source),el('span',(x.last_at||'时间未知')+' · '+x.users+' 次输入','muted'));d.append(el('h2','原话证据 · '+r.inputs.length));for(const x of r.inputs)row(d,el('strong',x.project+' · '+x.source),el('p',x.text),el('code',x.id),btn('确认并保存记忆',async()=>{const t=prompt('根据这条原话记录可复用经验');if(t)await api('memory/add',{evidence:x.id,text:t});}));});};
$('packForm').onsubmit=e=>{e.preventDefault();action(async()=>{const r=await api('pack',{q:$('packQuery').value,project:$('project').value||undefined,includeText:$('packText').checked,maxBytes:Number($('budget').value)});packText=JSON.stringify(r);$('packOutput').textContent=JSON.stringify(r,null,2);$('download').disabled=false;});};
$('download').onclick=()=>{if(!confirm('确认已经检查上下文包中的敏感信息？'))return;const url=URL.createObjectURL(new Blob([packText],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='context-pack.json';a.click();URL.revokeObjectURL(url);};
action(()=>navigate('sources'));
