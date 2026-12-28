// Inline, offline interactions for the Studio-specific parts of the reader.
(() => {
  'use strict';
  const link = document.querySelector('.yr-link');
  if (link && ['http:','https:'].includes(location.protocol)) {
    link.hidden = false;
    link.addEventListener('click', async () => {
      const url = new URL(location.pathname,location.origin);
      url.searchParams.set('theme', globalThis.WrappedExample.theme);
      try {
        await navigator.clipboard.writeText(url.href);
        window.toast('已复制这份年报的链接。');
      } catch {
        window.prompt('复制年报链接',url.href);
      }
    });
  }
  const notes = document.querySelector('.yr-notes');
  const projects = document.querySelector('.yr-spread');
  for (const group of document.querySelectorAll('.yr-switch')) group.hidden = false;
  const press = (buttons, active) => {
    for (const button of buttons) button.setAttribute('aria-pressed', String(button === active));
  };
  const modes = document.querySelectorAll('[data-notes]');
  for (const button of modes) button.addEventListener('click', () => {
    press(modes, button);
    const detail = button.dataset.notes === 'numbers';
    for (const row of notes.children) {
      row.children[1].hidden = detail;
      row.children[2].hidden = !detail;
    }
  });
  if (!projects) return;

  const list = projects.querySelector('ol');
  const figure = projects.querySelector('figure');
  const plot = figure.querySelector('.yr-plot');
  const caption = figure.querySelector('figcaption');
  const order = document.querySelectorAll('.yr-projects [data-order]');
  const buttons = [...list.querySelectorAll('button')];
  const fmt = n => n.toLocaleString('zh-CN');
  const unit = key => key === 'sessions' ? ' 场对话' : ' 条输入';
  const value = (row, key) => Number(row.dataset[key]);
  const name = row => row.querySelector('.yr-name').textContent;
  let selected = buttons[0], key = projects.dataset.measure;
  const totals = {};
  for (const field of ['inputs', 'sessions']) {
    if (buttons.every(b => value(b, field))) totals[field] = buttons.reduce((a, b) => a + value(b, field), 0);
  }
  const text = (element, tag, message) => {
    const child = document.createElement(tag);
    child.textContent = message;
    element.append(child);
    return child;
  };
  // The ring and list share one scale. The arc subtends the exact fraction,
  // including very small entries. Each arc also has a full-size list button.
  let disc, label, segments = new Map();
  const svg = (parent, tag, attrs) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) element.setAttribute(k, String(v));
    parent.append(element);
    return element;
  };
  function draw(rows) {
    if (!key) return;
    plot.replaceChildren();
    segments.clear();
    disc = svg(plot, 'svg', {viewBox:'0 0 320 320', 'aria-hidden':'true'});
    for (let i = 0; i < 60; i++) {
      svg(disc, 'path', {d:'M160 8v' + (i % 5 === 0 ? 10 : 4),
        transform:'rotate(' + (i * 6) + ' 160 160)', class:'yr-tick'});
    }
    let angle = 0;
    for (const b of rows) {
      const part = value(b,key) / totals[key] * 100;
      const arc = svg(disc, 'circle', {cx:160, cy:160, r:118, pathLength:100,
        transform:'rotate(' + (angle - 90) + ' 160 160)', class:'yr-arc',
        'stroke-dasharray':part + ' ' + (100 - part)});
      arc.addEventListener('click', () => select(b));
      svg(arc, 'title', {}).textContent = name(b) + ' · ' + fmt(value(b,key)) + unit(key);
      segments.set(b, arc);
      if (rows.length > 1 && part >= 1) svg(disc, 'path', {d:'M160 18v48',
        transform:'rotate(' + angle + ' 160 160)', class:'yr-cut'});
      angle += part * 3.6;
    }
    label = text(plot, 'div', '');
    label.className = 'yr-center';
    label.setAttribute('aria-hidden', 'true');
  }
  function select(b) {
    selected = b;
    press(buttons, b);
    caption.replaceChildren();
    text(caption,'strong', name(b));
    const amounts = ['inputs','sessions'].filter(k => value(b,k)).map(k => fmt(value(b,k)) + unit(k));
    if (key) {
      const other = key === 'inputs' ? 'sessions' : 'inputs';
      text(caption,'span',fmt(value(b,key)) + ' / ' + fmt(totals[key]) + unit(key));
      if (value(b,other)) text(caption,'span',fmt(value(b,other)) + unit(other));
    } else text(caption,'span',amounts.join(' · '));
    if (key) {
      for (const [node, arc] of segments) arc.classList.toggle('is-picked',node === b);
      const proportion = value(b,key) / totals[key];
      const pct = proportion === 1 ? '100%' : proportion < .001 ? '<0.1%' :
        proportion > .999 ? '>99.9%' : (proportion*100).toFixed(1).replace(/\.0$/,'') + '%';
      const metric = key === 'inputs' ? '输入' : '对话';
      label.replaceChildren();
      text(label, 'b', pct);
      text(label, 'span', metric + '占比');
      text(caption,'span','占所列项目' + metric + '的 ' + pct).className = 'sr-only';
      list.querySelector('.yr-share')?.remove();
      text(b, 'span', '占这 ' + buttons.length + ' 个项目' + metric + '的 ' + pct).className = 'yr-share';
    }
  }
  function arrange(field) {
    key = field;
    const rows = buttons.slice();
    if (key) rows.sort((a,b) => value(b,key) - value(a,key));
    rows.forEach((b, i) => {
      b.querySelector('.yr-seq').textContent = String(i+1).padStart(2, '0');
      if (key) {
        b.querySelector('.yr-count').textContent = fmt(value(b,key)) + unit(key);
      }
      list.append(b.parentElement);
    });
    if (key) document.getElementById('yr-project-total').textContent =
      '这 ' + fmt(rows.length) + ' 个项目共有 ' + fmt(totals[key]) + unit(key) + '。';
    draw(rows);
    select(selected);
  }
  for (const button of order) button.addEventListener('click', () => {
    if (key === button.dataset.order) return;
    press(order,button);
    arrange(button.dataset.order);
  });
  for (const b of buttons) b.addEventListener('click', () => select(b));
  arrange(key);
  figure.hidden = false;
  projects.classList.add('is-ready');
})();
