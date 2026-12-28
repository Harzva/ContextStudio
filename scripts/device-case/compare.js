(() => {
  const host = document.getElementById('devices');
  if (!host) return;
  const table = JSON.parse(document.getElementById('machine-periods').textContent);
  const periods = [...host.querySelectorAll('[data-month]')];
  const modes = [...host.querySelectorAll('[data-metric]')];
  const rows = [...host.querySelectorAll('[data-machine]')];
  const format = n => n.toLocaleString('zh-CN');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let month = 0, metric = 0;

  function draw() {
    const before = rows.map(r => r.getBoundingClientRect().top);
    const count = row => table[row.dataset.machine][metric][month];
    const greatest = Math.max(1,...rows.map(count));
    const order = [...rows].sort((a,b) => count(b)-count(a));
    const unit = metric===0 ? '条输入' : '个活跃日';
    const date = month ? month+' 月' : '全年';
    for (const [i,row] of order.entries()) {
      const value = count(row);
      row.querySelector('[data-amount]').textContent = format(value);
      row.querySelector('[data-unit]').textContent = metric===0 ? '条' : '天';
      row.querySelector('.dv-progress i').style.transform = 'scaleX(' + value/greatest + ')';
      row.classList.toggle('dv-first',value===greatest);
      row.parentElement.append(row);
    }
    for (const [i,row] of rows.entries()) {
      const distance = before[i]-row.getBoundingClientRect().top;
      if (distance && !reduce.matches && row.animate) {
        row.animate([{transform:'translateY('+distance+'px)'},{transform:'none'}],
          {duration:320,easing:'cubic-bezier(.22,.75,.22,1)'});
      }
    }
    periods.forEach((b,i) => {
      b.setAttribute('aria-pressed',String(i===month));
      const n=table.index[metric][i];
      b.setAttribute('aria-label',(i ? i+' 月' : '全年')+'，'+format(n)+' '+unit);
      if(i) b.querySelector('i').style.transform='scaleY('+
        n/Math.max(1,...table.index[metric].slice(1))+')';
    });
    modes.forEach((b,i) => b.setAttribute('aria-pressed',String(i===metric)));
    const active=rows.filter(row=>count(row)>0).length;
    const total=table.index[metric][month];
    host.querySelector('[data-sum]').textContent =
      date+'，'+active+' 台有记录，合计 '+format(total)+' '+unit+'。'+
      (metric===1 ? '同一天用几台都只算一天。' : '');
  }
  function listen(list,select) {
    list.forEach((button,i) => {
      button.onclick=()=>{select(i);draw();};
      button.onkeydown=e=>{
        let next;
        if (e.key==='Home') next=0;
        else if(e.key==='End') next=list.length-1;
        else if(e.key==='ArrowRight') next=(i+1)%list.length;
        else if(e.key==='ArrowLeft') next=(i+list.length-1)%list.length;
        else return;
        e.preventDefault();list[next].focus();list[next].click();
      };
    });
  }
  listen(periods,i=>{month=i;});
  listen(modes,i=>{metric=i;});
  host.querySelectorAll('[data-enhance]').forEach(node=>node.hidden=false);
  draw();
})();
