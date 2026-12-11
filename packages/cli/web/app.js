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
function clearEvidence(){ $('results').replaceChildren(); $('memories').replaceChildren(); $('summary').replaceChildren(); $('packOutput').textContent=''; packText=''; $('download').disabled=true; for(const id of ['contextHits','contextDetail','contextGraph','proposals'])$(id).replaceChildren();$('coverage').textContent=''; }
function empty(root,message){root.replaceChildren(el('p',message,'muted'));}
async function refresh(){
  if(page==='sources'){
    const [s,c]=await Promise.all([api('status'),api('candidates')]);
    $('candidates').replaceChildren();$('grants').replaceChildren();
    for(const x of c)row($('candidates'),el('span',x.label+' · '+x.path,'muted'),btn('选择',async()=>{$('root').value=x.path;}));
    if(!s.sources.length)empty($('grants'),'尚未授权任何数据源');
    for(const x of s.sources)row($('grants'),el('strong',x.path),el('span',x.content?'元数据及用户原话':'仅元数据','muted'),btn('撤销授权',async()=>{if(confirm('撤销会清除本机会话索引及其派生知识，需要重新扫描其他本地数据源；已授权外部范围保留。')){await api('source/remove',{root:x.path});clearEvidence();await refresh();}}));
  }
  if(page==='providers')await refreshProviders();
  if(page==='knowledge')await refreshScopes();
  if(page==='evolution')await refreshProposals();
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
$('scan').onclick=()=>action(async()=>{const r=await api('scan',{});await navigate('report');$('heading').textContent='统计与工程 · '+r.sessions+' 个会话';if(r.projection)$('summary').prepend(el('p','本轮更新 '+r.projection.changedSessions+' 个会话 · '+r.projection.mode+' · 原始日志读取 '+r.stats.reduce((n,x)=>n+x.bytesRead,0)+' 字节','muted'));});
$('purge').onclick=()=>action(async()=>{if(confirm('清除本应用全部索引、外部范围授权及派生知识？源日志不会被修改。')){await api('purge',{});clearEvidence();await refresh();}});
$('search').onsubmit=e=>{e.preventDefault();action(async()=>{const r=await api('search',{q:$('q').value,includeText:$('searchText').checked}),d=$('results');d.replaceChildren(el('h2','会话 · '+r.sessions.length));for(const x of r.sessions)row(d,el('strong',x.project+' · '+x.source),el('span',(x.last_at||'时间未知')+' · '+x.users+' 次输入','muted'));d.append(el('h2','原话证据 · '+r.inputs.length));for(const x of r.inputs)row(d,el('strong',x.project+' · '+x.source),el('p',x.text),el('code',x.id),btn('确认并保存记忆',async()=>{const t=prompt('根据这条原话记录可复用经验');if(t)await api('memory/add',{evidence:x.id,text:t});}));});};
$('packForm').onsubmit=e=>{e.preventDefault();action(async()=>{const r=await api('pack',{q:$('packQuery').value,project:$('project').value||undefined,includeText:$('packText').checked,maxBytes:Number($('budget').value)});packText=JSON.stringify(r);$('packOutput').textContent=JSON.stringify(r,null,2);$('download').disabled=false;});};
$('download').onclick=()=>{if(!confirm('确认已经检查上下文包中的敏感信息？'))return;const url=URL.createObjectURL(new Blob([packText],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='context-pack.json';a.click();URL.revokeObjectURL(url);};
async function refreshScopes(){
 const list=await api('providers'),sel=$('contextScope'),old=sel.value;sel.replaceChildren(new Option('全部已授权范围（本地工作台）',''),new Option('本机会话','local/personal'));
 for(const p of list)sel.add(new Option(p.provider+' / '+p.scope,p.provider+'/'+p.scope));if([...sel.options].some(o=>o.value===old))sel.value=old;
}
function contextOpts(){const val=$('contextScope').value,parts=val.split('/');return {...(val?{provider:parts[0],scope:parts[1]}:{}),includeText:$('contextText').checked,semantic:$('semantic').checked};}
async function refreshProviders(){const list=await api('providers'),d=$('providerRows');d.replaceChildren();if(!list.length)empty(d,'尚未授权外部范围');for(const p of list)row(d,el('strong',p.provider+' / '+p.scope),el('span','授权版本 '+p.scopeRevision+' · '+(p.content?'允许正文':'仅元数据')+' · 序号 '+p.lastSequence,'muted'),btn('撤销此范围',async()=>{if(confirm('撤销此范围及其派生知识？')){await api('provider/revoke',{provider:p.provider,scope:p.scope});clearEvidence();await refreshProviders();}}));}
$('providerGrant').onsubmit=e=>{e.preventDefault();action(async()=>{if(!confirm('确认授权此外部范围？必须来自可信宿主的授权导出。'))return;await api('provider/grant',{provider:$('providerName').value,scope:$('providerScope').value,scopeRevision:Number($('providerRevision').value),content:$('providerContent').checked});clearEvidence();await refreshProviders();});};
$('providerImport').onsubmit=e=>{e.preventDefault();action(async()=>{const file=$('batchFile').files[0];if(!file||file.size>8*1024*1024)throw Error('选择不超过 8 MiB 的 JSON');const batch=JSON.parse(await file.text());if(!confirm('导入 '+String(batch.provider)+' / '+String(batch.scope)+' 序号 '+String(batch.sequence)+' 的授权数据？'))return;await api('provider/import',batch);$('batchFile').value='';clearEvidence();await refreshProviders();});};
function showNode(d,n){row(d,el('strong',n.kind+' · '+n.title),el('span',n.provider+' / '+n.scope+' · '+(n.status||n.origin),'muted'),...(n.body?[el('p',n.body)]:[]),el('code',n.id),el('p','来源：'+JSON.stringify(n.locator),'muted'));}
async function showGraph(id){const g=await api('context/graph',{id,depth:2,limit:40,...contextOpts()}),d=$('contextGraph');d.replaceChildren(el('h3','关系图 · '+g.nodes.length+' 个节点 · '+g.edges.length+' 条边'+(g.truncated?'（已截断）':'')));
 const names=new Map(g.nodes.map(n=>[n.id,n.kind+' · '+n.title]));
 if(g.nodes.length<=24){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 760 440');svg.setAttribute('role','img');svg.setAttribute('aria-label','上下文关系图；完整关系在下方列表');const positions=new Map();g.nodes.forEach((n,i)=>{const angle=2*Math.PI*(i-1)/Math.max(1,g.nodes.length-1);positions.set(n.id,i===0?[380,220]:[380+300*Math.cos(angle),220+160*Math.sin(angle)]);});
 for(const e of g.edges){const a=positions.get(e.from),b=positions.get(e.to);if(!a||!b)continue;const l=document.createElementNS(ns,'line');for(const [k,v] of Object.entries({x1:a[0],y1:a[1],x2:b[0],y2:b[1]}))l.setAttribute(k,String(v));l.setAttribute('class','graph-line');svg.append(l);}
 for(const n of g.nodes){const [x,y]=positions.get(n.id),group=document.createElementNS(ns,'g'),c=document.createElementNS(ns,'circle'),t=document.createElementNS(ns,'text');c.setAttribute('cx',x);c.setAttribute('cy',y);c.setAttribute('r',n.id===g.root?10:6);c.setAttribute('class',n.id===g.root?'graph-root':'graph-node');t.setAttribute('x',x);t.setAttribute('y',y-13);t.setAttribute('text-anchor','middle');t.setAttribute('class','graph-label');t.textContent=n.kind+' '+n.title.slice(0,14);group.append(c,t);svg.append(group);}d.append(svg);}
 for(const edge of g.edges)row(d,el('span',(names.get(edge.from)||edge.from)+' → '+edge.relation+' → '+(names.get(edge.to)||edge.to)),el('span',edge.provenance,'muted'));
 for(const n of g.nodes)row(d,el('strong',names.get(n.id)),btn('查看证据',async()=>{const v=await api('context/read',{id:n.id,...contextOpts()});$('contextDetail').replaceChildren();showNode($('contextDetail'),v);}),btn('以此为中心',()=>showGraph(n.id)));
}
$('contextSearch').onsubmit=e=>{e.preventDefault();action(async()=>{const result=await api('context/search',{q:$('contextQ').value,...contextOpts()}),d=$('contextHits');d.replaceChildren();$('contextGraph').replaceChildren();$('contextDetail').replaceChildren();const c=result.coverage;$('coverage').textContent='可检索节点 '+c.eligible+' · 全文候选 '+c.lexicalCandidates+' · 语义 '+c.semantic.status+' ('+c.semantic.indexed+'/'+c.semantic.eligible+')'+(c.semantic.partial?' · 索引未完整':'');if(!result.hits.length)empty(d,'未找到已授权的上下文');for(const h of result.hits){const n=h.node,entry=el('div','','entry');showNode(entry,n);entry.append(el('span','命中方式：'+h.channels.join(' / '),'muted'),btn('关系图',()=>showGraph(n.id)));if($('contextText').checked&&n.origin==='source'&&['Evidence','Task','Session'].includes(n.kind)){entry.append(btn('生成审核候选',async()=>{if(confirm('根据此来源创建未验证的知识候选？')){await api('evolution/suggest',{id:n.id});await navigate('evolution');}}),btn('编写知识',async()=>{$('proposalEvidence').value=n.id;await navigate('evolution');}));}d.append(entry);}});};
$('indexEmbeddings').onclick=()=>action(async()=>{const o=contextOpts();if(!confirm('向启动时配置的本地 embedding 服务发送'+(o.includeText?'已授权正文':'元数据标题')+'建立索引？'))return;const r=await api('context/index',o);$('coverage').textContent='已索引 '+r.indexed+'/'+r.eligible+' · '+r.model+(r.complete?' · 完成':' · 可继续建立索引');});
async function refreshProposals(){const list=await api('evolution/list',{}),d=$('proposals');d.replaceChildren();if(!list.length)empty(d,'暂无知识候选');for(const p of list){const entry=el('div','','entry');entry.append(el('strong',p.kind+' · '+p.title),el('span',p.provider+' / '+p.scope+' · '+p.state+' · revision '+p.revision,'muted'),el('p',p.body),el('code',p.evidence.map(e=>e.id).join('\n')),el('p',p.review_note||'尚未审核','muted'));const doReview=actionName=>async()=>{const note=prompt('审核依据 / 撤回原因');if(note&&note.trim()){await api('evolution/review',{id:p.id,expectedRevision:p.revision,action:actionName,note});await refreshProposals();}};entry.append(btn('审核历史',async()=>{const h=await api('evolution/history',{id:p.id});entry.querySelector('.review-history')?.remove();const pre=el('pre',h.events.map(e=>'v'+e.revision+' · '+e.action+' → '+e.state+' · '+e.at+(e.note?'\\n'+e.note:'')).join('\\n\\n'),'review-history');entry.append(pre);}));if(p.state==='pending')entry.append(btn('编辑候选',async()=>{const title=prompt('标题',p.title);if(title===null)return;const body=prompt('知识草稿',p.body);if(body===null)return;const note=prompt('修订理由');if(!note?.trim())return;await api('evolution/edit',{id:p.id,expectedRevision:p.revision,title,body,note});await refreshProposals();}),btn('批准',doReview('approve')),btn('拒绝',doReview('reject')));if(p.state==='approved')entry.append(btn('撤回',doReview('revoke')));d.append(entry);}}
$('proposalForm').onsubmit=e=>{e.preventDefault();action(async()=>{await api('evolution/propose',{kind:$('proposalKind').value,title:$('proposalTitle').value,body:$('proposalBody').value,evidenceIds:$('proposalEvidence').value.split(/\s+/).filter(Boolean)});$('proposalForm').reset();await refreshProposals();});};
action(()=>navigate('sources'));
