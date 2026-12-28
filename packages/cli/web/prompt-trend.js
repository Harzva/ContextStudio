// A static annual report is its own data source. No user text, network,
// persistent storage or third-party chart library is needed here.
(() => {
  'use strict';
  const root = document.getElementById('prompts');
  const report = globalThis.WrappedExample;
  const trend = report?.insights?.promptTrend;
  if (!root || !trend?.series?.length) return;
  const get = selector => root.querySelector(selector);
  const fmt = n => n.toLocaleString('zh-CN', {maximumFractionDigits:1});
  const pct = (n,d) => n && n * 1000 < d ? '<0.1%' :
    n < d && n * 1000 > 999 * d ? '>99.9%' : (n * 100 / d).toFixed(1).replace(/\.0$/, '') + '%';
  const short = s => s.bins[0] + s.bins[1];
  const sum = values => values.reduce((a,b) => a + b, 0);
  const total = series => sum(series.months.map(v => v?.all.n || 0));
  const labels = ['1–5 字', '6–20 字', '21–80 字', '81–200 字', '201 字以上'];
  const make = (tag,cls,text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  };
  const target = get('#prompt-tool'), scopeBar = get('#prompt-scope'), phrases = get('#prompt-word');
  const tools = [...trend.series.slice(1)].sort((a,b) => total(b) - total(a));
  const series = [trend.series[0], ...tools];
  let active=0, scope='all', word='';
  const pressed=(host,value)=>{
    for(const item of host.querySelectorAll('button')){
      const on=item.dataset.value===String(value);
      item.setAttribute('aria-checked',String(on));item.tabIndex=on?0:-1;
    }
  };
  function option(host,value,name,callback){
    const b=make('button','',name);b.type='button';b.setAttribute('role','radio');
    b.dataset.value=String(value);
    b.onclick=e=>{
      if(b.getAttribute('aria-checked')==='true')return;
      pressed(host,value);
      if(e.detail && !matchMedia('(prefers-reduced-motion: reduce)').matches)
        b.querySelector('.pt-emblem')?.animate?.(
          [{transform:'translateY(0)'},{transform:'translateY(-5px) rotate(-5deg)'},{transform:'translateY(1px) rotate(1deg)'},{transform:'none'}],
          {duration:256,easing:'cubic-bezier(.22,.7,.36,1)'});
      callback(value);
    };
    host.append(b);
    return b;
  }
  for(const host of [target,scopeBar,phrases]){
    host.onkeydown=e=>{
      if(!['ArrowRight','ArrowDown','ArrowLeft','ArrowUp','Home','End'].includes(e.key))return;
      const items=[...host.querySelectorAll('button')],i=items.indexOf(e.target);
      if(i<0)return;
      e.preventDefault();
      const row=host===target && ['ArrowUp','ArrowDown'].includes(e.key);
      const stride=row?getComputedStyle(target).gridTemplateColumns.split(' ').length:1;
      const step=['ArrowRight','ArrowDown'].includes(e.key)?stride:-stride;
      const next=items[e.key==='Home'?0:e.key==='End'?items.length-1:(i+step%items.length+items.length)%items.length];
      next.click();next.focus();
    };
  }
  const marks = get('template.pt-art')?.content;
  for (const [i,item] of series.entries()) {
    const title=i ? item.name : '全部智能体';
    const b=option(target,i,null,value=>{active=value;update();});
    const label=make('span','pt-name',title);
    const emblem=make('span','pt-emblem');
    emblem.setAttribute('aria-hidden','true');
    const picture=marks && [...marks.children].find(x=>x.dataset.name===title);
    if (picture) emblem.append(picture.cloneNode());
    else if(!i) emblem.classList.add('pt-atlas');
    else emblem.classList.add('pt-no-mark');
    const box=make('span','pt-facts');
    box.append(label,make('span','pt-size',fmt(total(item))+' 条'));
    b.append(emblem,box);
    b.setAttribute('aria-label',title+'，'+fmt(total(item))+' 条可计字输入');
  }
  target.hidden=!tools.length;
  for(const [key,name] of [['all','全部输入'],['first','每场首条'],['follow','后续追问']])
    option(scopeBar,key,name,value=>{scope=value;update();});
  pressed(target,0);
  pressed(scopeBar,scope);
  const modes = [...root.querySelectorAll('[data-trend]')];
  let selected = -1, mode = 'bins', data = [], monthButtons = [];
  const legend = get('.pt-key');
  for (const [i,label] of labels.entries()) {
    const item = make('span','',label);
    item.prepend(make('i','pt-b'+i));
    legend.append(item);
  }
  function measure(s) {
    if (mode === 'words') return s.words.find(w=>w.name===word)?.count || 0;
    return short(s);
  }
  function details(index) {
    const el = get('.pt-detail'), s = data[index];
    el.replaceChildren();
    el.hidden = !s;
    if (!s) return;
    selected = index;
    for (const btn of monthButtons) btn.setAttribute('aria-pressed',String(+btn.dataset.month===index));
    const left = make('div'), right = make('div');
    left.append(make('h3','', (index+1)+' 月 · '+fmt(s.n)+' 条'));
    const spread = make('p');
    spread.append('中位数 ',make('strong','',fmt(s.median)+' 字'),'，平均 '+fmt(s.chars/s.n)+' 字。');
    left.append(spread,make('p','', '中间一半落在 '+fmt(s.p25)+'–'+fmt(s.p75)+' 字，90% 不超过 '+fmt(s.p90)+' 字。'));
    if (s.n<30) left.append(make('p','pt-low','样本少于 30 条，未用于首尾比较。'));
    const common = s.words.slice(0,3);
    if (common.length) left.append(make('p','pt-phrases','短指令里常见 '+common.map(w=>'「'+w.name+'」'+fmt(w.count)+' 条').join('、')+'。'));
    const dl = make('dl');
    for (const [i,n] of s.bins.entries()) {
      const dt=make('dt','',labels[i]), dd=make('dd');
      dt.prepend(make('i','pt-b'+i));
      dd.append(make('span','',fmt(n)+' 条'),make('b','',pct(n,s.n)));
      dl.append(dt,dd);
    }
    right.append(dl);
    el.append(left,right);
  }
  function compare() {
    const strong = data.flatMap((s,i)=>s?.n>=30 ? [{s,month:i+1}] : []);
    const a = strong[0], b = strong.at(-1);
    const text = get('#prompt-summary');
    if (strong.length<2) {
      text.textContent = data.some(Boolean) ? '还没有两个月各满 30 条。可以逐月看分布，暂不比较首尾。' :
        '这个范围里没有可分析的文字输入。换个智能体或切回全部输入。';
      return;
    }
    const other = data.some(d=>d?.n>0 && d.n<30);
    text.textContent = (other?'在至少有 30 条的月份里，':'')+a.month+' 月的中位数是 '+fmt(a.s.median)+' 字，'+b.month+' 月是 '+
      fmt(b.s.median)+' 字。20 字以内的输入分别占 '+pct(short(a.s),a.s.n)+' 和 '+pct(short(b.s),b.s.n)+'。';
  }
  function chart() {
    const host = get('.pt-months');
    const head = get('.pt-header');
    const first = data.findIndex(Boolean), last = data.findLastIndex(Boolean);
    const has = first >= 0;
    host.hidden = head.hidden = get('.pt-views').hidden = !has;
    host.replaceChildren();
    monthButtons = [];
    legend.hidden = !has || mode !== 'bins';
    phrases.hidden = !has || mode !== 'words';
    for (const button of modes) button.setAttribute('aria-pressed',String(button.dataset.trend===mode));
    if (!has) { details(-1);return; }
    const peak = Math.max(1,...data.map(s=>s?.p75||0));
    const names = {bins:'各档占比',spread:'中间 50% 和中位数',words:'「'+word+'」命中占比'};
    head.replaceChildren(...['月份',names[mode],mode==='words'?'命中':'中位数',mode==='words'?'占比':'≤20 字','样本'].map(v=>make('span','',v)));
    const bar=(parent,cls,left,width)=>{
      const part=make('i',cls);
      part.style.left=left+'%';part.style.width=width+'%';parent.append(part);
    };
    for (let i=first;i<=last;i++) {
      const s=data[i], label=(i+1)+' 月';
      if (!s) {
        const gap=make('div','pt-row pt-gap');
        gap.append(make('span','',label), make('span','','无可统计输入'));
        host.append(gap);
        continue;
      }
      const btn=make('button','pt-row');
      btn.type='button';btn.dataset.month=String(i);
      const mark=make('span','pt-track');
      mark.setAttribute('aria-hidden','true');
      if (mode==='bins') {
        let left=0;
        s.bins.forEach((n,j)=>{
          if(n)bar(mark,'pt-b'+j,left*100/s.n,n*100/s.n);
          left+=n;
        });
      } else if(mode==='spread') {
        bar(mark,'pt-interval',s.p25*100/peak,(s.p75-s.p25)*100/peak);
        bar(mark,'pt-tick',s.median*100/peak,0);
      } else {
        bar(mark,'pt-b0',0,measure(s)*100/s.n);
      }
      const wordsMode=mode==='words';
      const value=wordsMode?fmt(measure(s))+' 条':fmt(s.median)+' 字';
      const percent=pct(measure(s),s.n);
      btn.append(make('b','',label),mark,make('span','',value),make('span','',percent),make('span','pt-n',fmt(s.n)));
      btn.setAttribute('aria-label',label+'，'+fmt(s.n)+' 条。'+(wordsMode?'「'+word+'」命中 '+value+'，占 '+percent:
        '中位数 '+value+'，20 字以内占 '+percent)+'。查看当月详情');
      btn.setAttribute('aria-controls','prompt-detail');
      btn.onclick=()=>details(i);
      btn.onkeydown=e=>{
        const k=monthButtons.indexOf(btn);
        const target=monthButtons[({ArrowUp:k-1,ArrowDown:k+1,Home:0,End:monthButtons.length-1})[e.key]];
        if(target){e.preventDefault();target.focus();target.click();}
      };
      monthButtons.push(btn);host.append(btn);
    }
    details(data[selected]?selected:last);
  }
  function update(){
    const picked=series[active];
    data=picked.months.map(month=>month?.[scope]||null);
    const current=word;
    const counts=new Map();
    let n=0;
    for(const row of data)if(row){
      n+=row.n;
      for(const w of row.words) counts.set(w.name,(counts.get(w.name)||0)+w.count);
    }
    const keys=[...counts].sort((a,b)=>b[1]-a[1]);
    phrases.replaceChildren();
    word=counts.has(current) ? current : keys[0]?.[0] || '';
    for(const [term] of keys)option(phrases,term,term,name=>{word=name;chart();});
    pressed(phrases,word);
    get('[data-trend="words"]').hidden=!keys.length;
    if(!keys.length && mode==='words')mode='bins';
    const base=active?report.tools.find(t=>t.name===picked.name)?.count:report.total;
    get('.pt-count').textContent=scope==='all'
      ? fmt(base)+' 条里，'+fmt(n)+' 条可计字数'
      : '本次选中 '+fmt(n)+' 条，共 '+fmt(total(picked))+' 条可计字数';
    compare();chart();
  }
  for(const button of modes)button.onclick=()=>{mode=button.dataset.trend;chart();};
  update();
  root.hidden=false;
  const link=make('a','pt-jump','每月提示词长度 ↓');
  link.href='#prompts';
  const ranking=document.querySelector('#languages');
  if(ranking)ranking.append(link);
  else document.querySelector('.reader-links')?.prepend(link);
})();
