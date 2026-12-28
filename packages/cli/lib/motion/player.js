(() => {
  const el = (s) => document.querySelector(s);
  const play = el('#play'),
    bar = el('#seek'),
    clock = el('#clock'),
    note = el('#note'),
    picker = el('#music'),
    tog = [el('#bg'), el('#fx')],
    menu = el('#chapters');
  const mm = matchMedia('(prefers-reduced-motion: reduce)');
  reduced = mm.matches;
  let ctx = null,
    channels = [],
    enabled = [cut.music !== 'none', true],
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
  const fmt = (s) => pad(Math.floor(s / 60)) + ':' + pad(Math.floor(s % 60));
  const hint = (idx) =>
    calendarIndex < 0
      ? '点击画面可播放或暂停。'
      : idx === calendarIndex
        ? '点一个日期，听听这一天。'
        : '可以点「听日历」，跳到有声音的日期。';
  let pictureReady = Promise.resolve();
  function getPicture(src) {
    const image = new Image();
    image.src = src;
    return image.decode().then(() => image);
  }
  // A missing or unreadable local image leaves just the product name.
  // Never apply incomplete async loads to a newer cut.
  let generation = 0;
  async function prepareMarks(settings) {
    const version = ++generation;
    const names = movieIconNames(
      D.agents.map((x) => x.name),
      (D.usage?.families ?? []).map((x) => x.name),
    );
    movieMarks.clear();
    await Promise.all(
      names.map(async (name) => {
        const url = settings.icons?.[name];
        if (!url) return;
        try {
          const image = await getPicture(url);
          if (generation === version) movieMarks.set(name, image);
        } catch {
          // Keep the product name visible without substituting an unrelated mark.
        }
      }),
    );
  }
  function gain(i) {
    return enabled[i] ? mixLevels[i] / 3 : 0;
  }
  async function ready() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)({
        latencyHint: 'interactive',
        sampleRate: 48000,
      });
      // The shaper receives the mix divided by three to leave headroom.
      // Apply exactly the export mix curve, including both calendar channels.
      const limiter = ctx.createWaveShaper();
      limiter.curve = Float32Array.from({length: 32769}, (_, i) => limitMix(3 * (i / 16384 - 1)));
      limiter.connect(ctx.destination);
      channels = enabled.map((_, i) => {
        let g = ctx.createGain();
        g.gain.value = gain(i);
        g.connect(limiter);
        return g;
      });
    }
    // Resume inside the user gesture, then wait for both assets before
    // caching the timing track, even on a direct calendar tap.
    await Promise.all([ctx.resume(), pictureReady]);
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
    bar.style.setProperty('--mark', (cursor / S.duration) * 100 + '%');
    bar.setAttribute('aria-valuetext', cursor.toFixed(1) + ' 秒，共 ' + S.duration + ' 秒');
    let idx = 0;
    while (idx + 1 < names.length && cursor >= starts[idx + 1]) idx++;
    if (idx !== scene) {
      for (const [i, item] of [...el('#pulse').children].entries())
        item.setAttribute('stroke', i === idx ? '#bd321d' : '#ced2d6');
      menu.value = idx;
      scene = idx;
      if (!manual) note.textContent = hint(idx);
    }
    const label = loading
      ? '准备中'
      : active
        ? '暂停'
        : cursor >= S.duration
          ? '重播'
          : cursor > 0
            ? '继续'
            : '播放';
    if (play.lastElementChild.textContent !== label) {
      play.lastElementChild.textContent = label;
      play
        .querySelector('path')
        .setAttribute('d', active ? 'M5 4h5v16H5zM14 4h5v16h-5z' : 'M6 4L20 12L6 20Z');
    }
  }
  function tick() {
    if (!active) return;
    cursor = clamp(Math.max(cursor, ctx.currentTime - anchor), 0, S.duration);
    filmFrame(cursor);
    if (cursor === S.duration) stop();
    else frame = requestAnimationFrame(tick);
    sync();
  }
  function pause() {
    if (active) cursor = clamp(Math.max(cursor, ctx.currentTime - anchor), 0, S.duration);
    stop();
    filmFrame(cursor, true);
    sync();
  }
  async function run(spot) {
    stop();
    let mine = key;
    manual = null;
    cursor = spot >= S.duration ? 0 : Math.max(0, spot);
    loading = true;
    sync();
    note.textContent = hint(scene);
    try {
      const audio = await ready();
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
      if (key !== mine) return;
      stop();
      sync();
      note.textContent = '音频未能启动，请用 Safari 或 Chrome 打开。';
    }
  }
  const toggle = () => (active || loading ? pause() : run(cursor));
  play.onclick = toggle;
  tog.forEach((b, i) => {
    b.setAttribute('aria-pressed', String(enabled[i]));
    b.onclick = () => {
      enabled[i] = !enabled[i];
      if (i === 0) {
        cut.music = enabled[0] ? scoreId : 'none';
        picker.value = cut.music;
        chapters();
      }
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
    };
  });
  bar.onpointerdown = () => {
    scrubWas = active || loading;
    drag = true;
    pause();
  };
  bar.oninput = () => {
    const next = Number(bar.value);
    if (!drag) {
      scrubWas ||= active || loading;
      pause();
    }
    manual = null;
    cursor = next;
    filmFrame(cursor, true);
    sync();
  };
  function release() {
    let resume = scrubWas;
    scrubWas = false;
    drag = false;
    if (resume && cursor < S.duration) run(cursor);
  }
  bar.onchange = release;
  bar.onpointerup = () => {
    if (drag) release();
  };
  bar.onpointercancel = release;
  const jump = (i) => run(starts[i] + (i ? 0.223 : 0));
  function chapters() {
    menu.replaceChildren();
    const activity = el('#pulse');
    activity.replaceChildren();
    names.forEach((name, i) => {
      menu.add(new Option(pad(i + 1) + ' · ' + name, i));
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      const width = (380 * (starts[i + 1] - starts[i])) / S.duration,
        bars = Math.max(2, Math.floor(width / 5));
      for (let j = 0; j < bars; j++) {
        const x = (380 * starts[i]) / S.duration + 2 + (j * (width - 4)) / bars;
        const sec = starts[i] + ((starts[i + 1] - starts[i]) * (j + 0.5)) / bars;
        const strength = strengthAt(sec);
        const r = 4 + 30 * strength;
        const line = document.createElementNS(g.namespaceURI, 'path');
        line.setAttribute('d', 'M' + x + ' ' + (40 - r) + 'V' + (40 + r));
        line.setAttribute('stroke-width', '3');
        g.append(line);
      }
      activity.append(g);
    });
    el('#calJump').hidden = calendarIndex < 0;
    el('#hero').textContent = calendarIndex < 0 || names.length > 6 ? '我的 AI 年度手账' : '会响的日历';
    el('#edition').textContent =
      (D.byline || '我') + '的 ' + D.days + ' 个活跃日 · ' + names.length + ' 幕 · ' + S.duration + ' 秒';
    el('#total').textContent = fmt(S.duration);
    bar.max = S.duration;
    scene = -1;
    sync();
  }
  menu.onchange = () => jump(Number(menu.value));
  el('#calJump').onclick = () => jump(calendarIndex);
  cv.onclick = async (e) => {
    const r = cv.getBoundingClientRect(),
      x = ((e.clientX - r.left) * W) / r.width,
      y = ((e.clientY - r.top) * H) / r.height;
    const hit =
      sc === calendarIndex && dayHits.find((h) => Math.abs(x - h.x) <= 39 && Math.abs(y - h.y) <= 36);
    if (!hit) return toggle();
    pause();
    manual = hit;
    if (hit.idx >= 0) cursor = calendarOffset + timeMarks[hit.idx] + 0.006;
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
      let pos = calendarOffset + timeMarks[hit.idx],
        dur = Math.min(0.245, (timeMarks[hit.idx + 1] ?? 17) + calendarOffset - pos - 0.001);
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
    if (encoding || e.target.closest('input,select,button,dialog') || e.metaKey || e.altKey || e.ctrlKey)
      return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) toggle();
    } else if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      let to = clamp(cursor + (e.key === 'ArrowLeft' ? -1 : 1), 0, S.duration);
      if (active && to < S.duration) run(to);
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
    for (const target of document.querySelectorAll('#customize,.music-choice,.transport,.timeline,.compact'))
      target.inert = true;
    if (channel)
      channel.onmessage = (e) => {
        if (e.data === 'cancel') end();
      };
    save.textContent = '取消生成';
    try {
      await document.fonts.ready;
      await pictureReady;
      const result = await encodeMovie({
        signal: encoding.signal,
        tracks: [...enabled],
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
      for (const target of document.querySelectorAll('#customize,.music-choice,.transport,.timeline,.compact'))
        target.inert = false;
      filmFrame(cursor || 3.42, true);
      sync();
      channel?.close();
    }
  }
  if (window === window.parent) {
    document.body.classList.add('standalone');
    for (const [id, item] of Object.entries(movieMusic))
      picker.add(new Option(item.title + ' · ' + item.instrument, id));
    picker.add(new Option('只保留音效', 'none'));
    picker.value = cut.music;
    el('.music-choice').hidden = false;
    picker.onchange = () => {
      if (encoding || !validMusic(picker.value)) return;
      if (picker.value === 'none') {
        if (enabled[0]) tog[0].click();
        return;
      }
      const resume = active || loading;
      pause();
      scoreId = picker.value;
      cut.music = scoreId;
      soundCache = null;
      // Changing the song is an explicit request to hear it. Leave FX alone.
      if (!enabled[0]) tog[0].click();
      chapters();
      if (resume) run(cursor);
      else {
        filmFrame(cursor || 3.42, true);
        note.textContent = '已选《' + movieMusic[scoreId].title + '》，点播放试听。';
      }
    };
    el('.actions').hidden = false;
    el('#customize').onclick = async () => {
      pause();
      const next = await editMovie(D, cut);
      if (!next) return;
      try {
        pictures = await Promise.all(next.images.map(getPicture));
      } catch {
        note.textContent = '图片读取失败，已保留原片。';
        return;
      }
      cut = { ...next, music: picker.value };
      pictureReady = prepareMarks(cut);
      await pictureReady;
      setMontage(cut);
      soundCache = null;
      cursor = 0;
      manual = null;
      chapters();
      filmFrame(3.42);
      note.textContent = names.length + ' 幕 · ' + S.duration + ' 秒。可直接导出本次选择。';
    };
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
  chapters();
  pictureReady = Promise.all([Promise.all(cut.images.map(getPicture)), prepareMarks(cut)]).then(
    ([images]) => {
      pictures = images;
      if (cursor && !active && !encoding) filmFrame(cursor, true);
    },
  );
  filmFrame(3.42);
  sync();
})();
