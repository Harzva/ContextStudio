(() => {
  const el = (s) => document.querySelector(s);
  const play = el('#play'),
    bar = el('#seek'),
    clock = el('#clock'),
    note = el('#note'),
    tog = [el('#bg'), el('#fx')],
    menu = el('#chapters');
  const mm = matchMedia('(prefers-reduced-motion: reduce)');
  reduced = mm.matches;
  let ctx = null,
    channels = [],
    enabled = [true, true],
    nodes = [],
    key = 0,
    frame = 0,
    cursor = 0,
    active = false,
    anchor = 0,
    scene = -1,
    loading = false,
    preview = null,
    drag = false,
    scrubWas = false;
  const fmt = (s) => '00:' + pad(Math.floor(s));
  function gain(i) {
    return enabled[i] ? [0.766, 1.149][i] : 0;
  }
  async function ready() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)({
        latencyHint: 'interactive',
        sampleRate: 48000,
      });
      channels = enabled.map((_, i) => {
        let g = ctx.createGain();
        g.gain.value = gain(i);
        g.connect(ctx.destination);
        return g;
      });
    }
    await ctx.resume();
    return audioStems();
  }
  function stop() {
    ++key;
    loading = false;
    cancelAnimationFrame(frame);
    for (let n of nodes) {
      try {
        n.stop();
      } catch {}
    }
    nodes = [];
    if (preview) {
      try {
        preview.stop();
      } catch {}
      preview = null;
    }
    active = false;
  }
  function sync() {
    clock.textContent = fmt(cursor);
    bar.value = cursor;
    bar.style.setProperty('--mark', (cursor / 32) * 100 + '%');
    bar.setAttribute('aria-valuetext', cursor.toFixed(1) + ' 秒，共 32 秒');
    let idx = 0;
    while (idx < 5 && cursor >= starts[idx + 1]) idx++;
    if (idx !== scene) {
      [...el('nav').children].forEach((item, i) => item.setAttribute('aria-current', String(i === idx)));
      menu.value = idx;
      scene = idx;
      if (!manual) note.textContent = idx === 2 ? '点日期暂停，听听这一天。' : '暂停后，点日历上的日期试试。';
    }
    const label = loading ? '准备中' : active ? '暂停' : cursor >= 32 ? '重播' : cursor > 0 ? '继续' : '播放';
    if (play.lastElementChild.textContent !== label) {
      play.lastElementChild.textContent = label;
      play
        .querySelector('path')
        .setAttribute('d', active ? 'M5 4h5v16H5zM14 4h5v16h-5z' : 'M6 4L20 12L6 20Z');
    }
  }
  function tick() {
    if (!active) return;
    cursor = clamp(Math.max(cursor, ctx.currentTime - anchor), 0, 32);
    filmFrame(cursor);
    if (cursor === 32) stop();
    else frame = requestAnimationFrame(tick);
    sync();
  }
  function pause() {
    if (active) cursor = clamp(Math.max(cursor, ctx.currentTime - anchor), 0, 32);
    stop();
    filmFrame(cursor);
    sync();
  }
  async function run(spot) {
    stop();
    let mine = key;
    manual = null;
    cursor = spot >= 32 ? 0 : Math.max(0, spot);
    loading = true;
    sync();
    note.textContent = scene === 2 ? '点日期暂停，听听这一天。' : '暂停后，点日历上的日期试试。';
    try {
      let audio = await ready();
      if (key !== mine) return;
      let when = ctx.currentTime + 0.034;
      anchor = when - cursor;
      nodes = audio.map((buf, i) => {
        let n = ctx.createBufferSource();
        n.buffer = buf;
        n.connect(channels[i]);
        n.start(when, cursor);
        return n;
      });
      active = true;
      loading = false;
      tick();
    } catch (err) {
      stop();
      sync();
      note.textContent = '音频未能启动，请用 Safari 或 Chrome 打开。';
    }
  }
  const toggle = () => (active || loading ? pause() : run(cursor));
  play.onclick = toggle;
  tog.forEach(
    (b, i) =>
      (b.onclick = () => {
        enabled[i] = !enabled[i];
        b.setAttribute('aria-pressed', String(enabled[i]));
        if (ctx) {
          const g = channels[i].gain;
          g.cancelScheduledValues(ctx.currentTime);
          g.setTargetAtTime(gain(i), ctx.currentTime, 0.009);
        }
        note.textContent =
          ['配乐', '音效'][i] +
          (enabled[i] ? '已开启' : '已关闭') +
          (enabled[0] || enabled[1] ? '' : ' · 当前静音');
      }),
  );
  bar.onpointerdown = () => {
    scrubWas = active;
    drag = true;
    pause();
  };
  bar.oninput = () => {
    const next = Number(bar.value);
    if (!drag) {
      scrubWas = active;
      pause();
    }
    manual = null;
    cursor = next;
    filmFrame(cursor);
    sync();
  };
  function release() {
    let resume = scrubWas;
    scrubWas = false;
    drag = false;
    if (resume && cursor < 32) run(cursor);
  }
  bar.onchange = release;
  bar.onpointerup = () => {
    if (drag) release();
  };
  bar.onpointercancel = release;
  const jump = (i) => run(starts[i] + (i ? 0.223 : 0));
  names.forEach((name, i) => {
    const b = document.createElement('button');
    b.innerHTML =
      '<span>' +
      pad(i + 1) +
      '</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6m6-12v18m6-15v12m6-8v4"/></svg>' +
      name +
      '<time>' +
      fmt(Math.round(starts[i])) +
      '</time>';
    b.onclick = () => jump(i);
    el('nav').appendChild(b);
    menu.add(new Option(name, i));
  });
  menu.onchange = () => jump(Number(menu.value));
  el('#calJump').onclick = () => jump(2);
  cv.onclick = async (e) => {
    const r = cv.getBoundingClientRect(),
      x = ((e.clientX - r.left) * W) / r.width,
      y = ((e.clientY - r.top) * H) / r.height;
    const hit = sc === 2 && dayHits.find((h) => Math.abs(x - h.x) <= 39 && Math.abs(y - h.y) <= 36);
    if (!hit) return toggle();
    pause();
    manual = hit;
    if (hit.idx >= 0) cursor = timeMarks[hit.idx] + 0.006;
    filmFrame(cursor);
    sync();
    const mine = key;
    note.textContent =
      hit.m +
      ' 月 ' +
      hit.d +
      ' 日 · ' +
      (hit.n ? hit.n + ' 条输入' + (enabled[1] ? '' : ' · 音效已关') : '没有输入记录');
    if (!hit.n || !enabled[1]) return;
    try {
      const audio = await ready();
      if (mine !== key) return;
      let pos = timeMarks[hit.idx],
        dur = Math.min(0.245, (timeMarks[hit.idx + 1] ?? 17) - pos - 0.001);
      let n = ctx.createBufferSource(),
        v = ctx.createGain(),
        a = ctx.currentTime + 0.012;
      v.connect(channels[1]);
      n.buffer = audio[1];
      n.connect(v);
      v.gain.setValueAtTime(0, a);
      v.gain.linearRampToValueAtTime(1, a + 0.002);
      v.gain.setValueAtTime(1, a + Math.max(0.003, dur - 0.012));
      v.gain.linearRampToValueAtTime(0, a + dur);
      n.start(a, pos, dur);
      preview = n;
    } catch {
      note.textContent = '当前浏览器无法试听音效。';
    }
  };
  document.addEventListener('keydown', (e) => {
    if (encoding || e.target.matches('input,select,button') || e.metaKey || e.altKey || e.ctrlKey) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) toggle();
    } else if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      let to = clamp(cursor + (e.key === 'ArrowLeft' ? -1 : 1), 0, 32);
      if (active && to < 32) run(to);
      else {
        stop();
        manual = null;
        cursor = to;
        filmFrame(to);
        sync();
      }
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && (active || loading)) pause();
  });
  mm.addEventListener?.('change', (ev) => {
    if (!encoding) {
      reduced = ev.matches;
      filmFrame(t);
    }
  });

  const save = el('#save');
  let encoding;
  async function exportMovie(channel) {
    if (encoding) return;
    if (!enabled.some(Boolean)) {
      note.textContent = '请至少打开配乐或音效中的一项。';
      return;
    }
    pause();
    encoding = new AbortController();
    const end = () => encoding?.abort();
    document.body.classList.add('busy');
    manual = null;
    for (const target of document.querySelectorAll('nav,.transport,.timeline,.compact')) target.inert = true;
    if (channel)
      channel.onmessage = (e) => {
        if (e.data === 'cancel') end();
      };
    save.textContent = '取消生成';
    try {
      await document.fonts.ready;
      const result = await encodeMovie({
        signal: encoding.signal,
        tracks: enabled,
        progress: (percent, ext) => {
          const message = '生成 ' + ext.toUpperCase() + ' · ' + percent + '%';
          if (note.textContent !== message) {
            note.textContent = message;
            channel?.postMessage({ type: 'progress', percent, ext });
          }
        },
      });
      if (channel) channel.postMessage({ type: 'done', ...result });
      else {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(result.blob);
        link.download = 'contextstudio-' + D.year + '.' + result.ext;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      }
      note.textContent =
        '已生成 ' +
        result.ext.toUpperCase() +
        ' · ' +
        result.width +
        ' × ' +
        result.height +
        ' · ' +
        result.fps +
        ' FPS';
    } catch (error) {
      const canceled = encoding.signal.aborted;
      note.textContent = canceled ? '已取消生成' : error.message || '编码失败，请使用桌面版 Chrome 重试。';
      channel?.postMessage({ type: canceled ? 'cancelled' : 'error', message: note.textContent });
    } finally {
      encoding = undefined;
      document.body.classList.remove('busy');
      save.textContent = '导出有声视频';
      for (const target of document.querySelectorAll('nav,.transport,.timeline,.compact'))
        target.inert = false;
      filmFrame(cursor || 3.42);
      sync();
      channel?.close();
    }
  }
  if (window === window.parent) {
    document.body.classList.add('standalone');
    save.hidden = false;
    save.onclick = () => (encoding ? encoding.abort() : exportMovie(null));
  } else {
    // The sandboxed preview accepts a private channel only from the workbench
    // that served this page. No window message ever contains a report or blob.
    window.addEventListener('message', (event) => {
      if (
        event.source !== parent ||
        location.protocol !== 'http:' ||
        event.origin !== new URL(location.href).origin ||
        event.data !== 'contextstudio-export' ||
        event.ports.length !== 1
      )
        return;
      exportMovie(event.ports[0]);
    });
  }
  filmFrame(3.42);
  sync();
})();
