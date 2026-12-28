import { moviePlan, pictureLabel, movieModelRows, movieIconNames, matchMovieIcons } from './movie-plan.js';
// Shared by Studio and the standalone player. Imported HTML is treated as
// inert text. Never open a user file in a frame or execute its scripts.
export function movieSummary(text) {
  let json = text.replace(/^\uFEFF/, '').trim();
  if (json.startsWith('<')) {
    const match =
      /(?:globalThis\.WrappedExample|window\.CW_REPORTS)\s*=\s*([\[{][\s\S]+?)\s*;?\s*<\/script\s*>/i.exec(
        json,
      );
    if (!match) throw Error('没有找到年度汇总，请使用 Context Wrapped 的 JSON 或年报 HTML。');
    json = match[1];
  }
  const value = JSON.parse(json);
  const r = Array.isArray(value) && value.length === 1 ? value[0] : value;
  if (
    !Number.isSafeInteger(r?.year) ||
    r.year < 2000 ||
    r.year > 2099 ||
    !Number.isSafeInteger(r.total) ||
    !r.total ||
    !Number.isSafeInteger(r.sessions) ||
    !Array.isArray(r.daily) ||
    ![365, 366].includes(r.daily.length)
  )
    throw Error('请选择一份单年汇总。不能使用原始对话文件。');
  const i = r.insights ?? {},
    pf = r.portfolio ?? i.portfolio;
  const rows = (x) =>
    (Array.isArray(x) ? x : [])
      .slice(0, 100)
      .map((a) => ({ name: typeof a?.name === 'string' ? a.name.slice(0, 64) : '', count: a?.count }));
  const redacted = r.sharePrefs?.projects === false ||
    [r,r.portfolio,i.portfolio,r.archive?.portfolio].some(p=>p?.projectsRedacted || p?.publicProjects===false);
  const projects = redacted ? [] : pf?.projects ?? r.projects;
  const result = {
    year: r.year,
    total: r.total,
    sessions: r.sessions,
    days: r.days,
    longest: r.longest,
    daily: r.daily,
    weekdays: r.weekdays,
    months: r.months,
    hours: r.hours,
    depth: r.depth,
    tools: rows(r.tools),
    estimatedInputs: r.estimatedInputs,
    portfolio: {
      totalProjects: redacted ? 0 : pf?.totalProjects ?? i.projects,
      projects: (Array.isArray(projects) ? projects : []).slice(0, 100).map((p) => ({
        name: typeof p?.name === 'string' && [...p.name].length <= 48 ? p.name : '',
        inputs: p?.inputs,
        sessions: p?.sessions,
      })),
    },
    insights: {
      commandRanking: rows(i.commandRanking),
      wordCloud: rows(i.wordCloud),
      intents: rows(i.intents),
      topics: rows(i.topics),
      radar: rows(i.radar),
      modelFamilies: movieModelRows(rows(i.modelFamilies), r.sessions, i.modelSessions),
      tokens: i.tokens,
      tokenSessions: i.tokenSessions,
      modelSessions: i.modelSessions,
    },
  };
  for (const [key, size, total] of [
    ['daily', r.daily.length, r.total],
    ['months', 12, r.total],
    ['depth', 4, r.sessions],
    ['weekdays', 7, r.total],
    ['hours', 24, r.total],
  ]) {
    const seq = result[key];
    if (
      !Array.isArray(seq) ||
      seq.length !== size ||
      !seq.every((n) => Number.isSafeInteger(n) && n >= 0) ||
      seq.reduce((a, b) => a + b) !== total
    )
      throw Error('汇总的分布与总数不一致，请重新导出年度统计。');
  }
  return result;
}

// Decode only known raster formats. Resize on a clean canvas and re-encode
// as JPEG to drop filenames, original metadata and embedded location tags.
async function prepareMoviePicture(file, icon = false) {
  if (icon && file.size > 5 * 1024 * 1024) throw Error('单个图标请控制在 5 MB 以内。');
  if (!file.size || file.size > 20 * 1024 * 1024) throw Error('单张图片请控制在 20 MB 以内。');
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (
    !(
      (b[0] === 255 && b[1] === 216 && b[2] === 255) ||
      (b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71) ||
      (b[0] === 82 && b[1] === 73 && b[8] === 87 && b[9] === 69 && b[10] === 66 && b[11] === 80)
    )
  )
    throw Error('请选择 JPG、PNG 或 WebP 图片。');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    if (icon) {
      // Keep transparency, center without cropping and discard source metadata.
      canvas.width = canvas.height = 160;
      const k = 160 / Math.max(bitmap.width, bitmap.height);
      const w = bitmap.width * k,
        h = bitmap.height * k;
      canvas.getContext('2d').drawImage(bitmap, (160 - w) / 2, (160 - h) / 2, w, h);
      const url = canvas.toDataURL('image/png');
      if (url.startsWith('data:image/png;base64,') && url.length <= 140000) return url;
      throw Error('图标过大。');
    }
    const ratio = Math.min(1, 1480 / Math.max(bitmap.width, bitmap.height));
    for (const scale of [ratio, ratio * 0.78, ratio * 0.58]) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const c = canvas.getContext('2d');
      c.fillStyle = 'white';
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL('image/jpeg', 0.87);
      if (url.startsWith('data:image/jpeg;base64,') && url.length <= 700000) return url;
    }
  } catch {
    /* invalidate this entire selection */
  } finally {
    bitmap?.close();
  }
  throw Error('图片读取失败，请换一张试试。');
}

export function editMovie(data, current, { studio = false, savedIcons = {}, saveIcons, automaticNames = [] } = {}) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'film-editor';
    dialog.setAttribute('aria-label', '自定义短片');
    dialog.innerHTML =
      '<header><h2>自定义短片</h2><button class="fe-close" type="button" aria-label="取消更改">×</button></header>' +
      '<div class="fe-scroll"><p class="fe-source"></p>' +
      '<div class="fe-presets" role="group" aria-label="短片版本"></div>' +
      '<p class="fe-description"></p><div class="fe-scenes"></div>' +
      '<div class="fe-studio"><div class="fe-flags"></div><p class="fe-privacy"></p></div>' +
      '<div class="fe-upload"><strong>作品图片</strong><button type="button" class="fe-add">添加图片</button>' +
      '<input type="file" class="fe-picker" multiple accept="image/png,image/jpeg,image/webp" hidden></div>' +
      '<div class="fe-strip"></div><p class="fe-photos"></p>' +
      '<details class="fe-icons" hidden><summary>排行图标<span class="fe-icon-count"></span></summary>' +
      '<p class="fe-icon-note"></p>' +
      '<div class="fe-icon-upload"><button type="button" class="fe-batch">批量匹配</button>' +
      '<span>按产品名选图，如 Codex.png、Claude-Code.png</span></div>' +
      '<input type="file" class="fe-batch-files" multiple accept="image/png,image/jpeg,image/webp" hidden>' +
      '<p class="fe-batch-note" role="status"></p>' +
      '<div class="fe-icon-list"></div>' +
      '<div class="fe-studio fe-storage"><label><input type="checkbox" class="fe-remember">在本机记住本次排行图标</label>' +
      '<p>点「应用」后保存，之后自动使用。移除并再次勾选可忘记对应图标。</p></div>' +
      '<input type="file" class="fe-icon-file" accept="image/png,image/jpeg,image/webp" hidden></details>' +
      '<div class="fe-studio"><div class="fe-upload"><strong>其他智能体</strong><button type="button" class="fe-import">导入年报</button>' +
      '<input type="file" class="fe-stats" accept=".json,.html,application/json,text/html" hidden></div>' +
      '<p class="fe-help">可选用 Context Wrapped 单年统计 JSON 或年报 HTML。仅用于本次短片，不与当前索引相加。</p></div>' +
      '</div><p class="fe-error" role="alert"></p>' +
      '<footer><button type="button" class="fe-reset">恢复默认</button><button type="button" class="fe-apply">应用</button></footer>';
    const q = (name) => dialog.querySelector('.fe-' + name);
    let saving = false;
    const finish = (value) => {
      if (!dialog.isConnected || saving) return;
      dialog.close();
      dialog.remove();
      resolve(value);
    };
    dialog.oncancel = (e) => {
      e.preventDefault();
      finish(null);
    };
    q('close').onclick = () => finish(null);
    if (!studio) {
      if (data?.portfolio?.named) q('flags').parentNode.classList.remove('fe-studio');
      for (const x of dialog.querySelectorAll('.fe-studio')) x.remove();
    }
    if (studio && !saveIcons) q('storage').remove();
    const fresh = () => ({
      preset: 'highlights',
      scenes: [],
      images: [],
      icons: { ...savedIcons },
      hiddenIcons: [],
      labels: [],
      includeProjects: studio || Boolean(data?.portfolio?.named),
      includeInsights: false,
      includeCommands: false,
    });
    let state = {
        ...fresh(),
        ...current,
        images: [...(current.images || [])],
        icons: { ...(current.icons ?? savedIcons) },
        hiddenIcons: [...(current.hiddenIcons ?? [])],
        labels: [...(current.labels || [])],
      },
      loading = false,
      plan;
    const mark = (parent, txt, on, toggle) => {
      const label = document.createElement('label'),
        box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = on;
      box.onchange = () => toggle(box.checked);
      label.append(box, txt);
      parent.append(label);
    };
    const modes = {
      highlights: ['精选', '结合智能体、项目和每天的工作节奏，自动选取年度片段。'],
      full: ['完整', '使用所有有数据且已允许的场景。缺少数据的场景会自动略过。'],
      short: ['精简', '保留 32 秒六幕版，加入图片后会自动延长。'],
      custom: ['自选', '至少选一幕。开场和结尾会自动保留。'],
    };
    let iconName = '',
      visibleIcons = [];
    const iconButtons = new Map();
    function syncIcons() {
      const selected = (id) => plan?.chapters.some((ch) => ch.id === id);
      const r = state.wrapped;
      const names = (list) => (list ?? []).filter((x) => x?.count > 0).map((x) => x.name);
      const agents = r ? names(r.tools) : studio ? (data?.movieAgents ?? []) : names(data.agents);
      const models = r ? names(r.insights.modelFamilies) : names(data?.usage?.families);
      const next = movieIconNames(selected('agents') ? agents : [], selected('models') ? models : []);
      if (visibleIcons.join('|') !== next.join('|')) q('batch-note').textContent = '';
      visibleIcons = next;
      q('batch').disabled = loading;
      if (q('remember')) q('remember').disabled = loading;
      q('icons').hidden = !visibleIcons.length;
      const n = visibleIcons.filter((name) => state.icons[name]).length;
      const canMatch = (name) => automaticNames.includes(name) && !state.hiddenIcons.includes(name);
      const available = visibleIcons.filter((name) => !state.icons[name] && canMatch(name)).length;
      q('icon-count').textContent = n ? '已选 ' + n + ' / ' + visibleIcons.length
        : available ? available + ' 项可自动匹配' : '可选本机图片';
      q('icon-note').textContent =
        (available ? '生成时自动匹配，自选图片优先。' : '') +
        '请选择有权分享的 PNG、JPG 或 WebP，单张最多 5 MB。缺图只显示名称。' +
        (studio ? '选中的图标会写入本次视频和离线 HTML。' : '更改仅用于本次预览和视频，原 HTML 保持不变。');
      // Keep focus on existing controls while markers or other settings change.
      for (const [name, row] of iconButtons) {
        if (visibleIcons.includes(name)) continue;
        row.remove();
        iconButtons.delete(name);
      }
      for (const name of visibleIcons) {
        if (!iconButtons.has(name)) {
          const row = document.createElement('div');
          const label = document.createElement('span');
          const preview = document.createElement('span');
          const pick = document.createElement('button');
          const clear = document.createElement('button');
          preview.setAttribute('aria-hidden', 'true');
          label.textContent = name;
          pick.type = clear.type = 'button';
          pick.onclick = () => {
            iconName = name;
            q('icon-file').click();
          };
          clear.onclick = () => {
            q('batch-note').textContent = '';
            const suppress = state.icons[name] || canMatch(name);
            delete state.icons[name];
            state.hiddenIcons = state.hiddenIcons.filter((key) => key !== name);
            if (suppress && studio) state.hiddenIcons.push(name);
            q('error').textContent = '';
            syncIcons();
            pick.focus({ preventScroll: true });
          };
          row.append(preview, label, pick, clear);
          iconButtons.set(name, row);
          q('icon-list').append(row);
        }
        const [preview, label, pick, clear] = iconButtons.get(name).children;
        const src = state.icons[name];
        label.textContent = name;
        if (!src && automaticNames.includes(name)) {
          const status = document.createElement('small');
          status.textContent = canMatch(name) ? '生成时匹配' : '仅显示名称';
          label.append(status);
        }
        if (src) {
          const image = new Image();
          image.alt = '';
          image.src = src;
          preview.replaceChildren(image);
        } else preview.replaceChildren();
        pick.textContent = src ? '替换' : '选图';
        pick.setAttribute('aria-label', pick.textContent + ' ' + name + ' 图标');
        pick.disabled = clear.disabled = loading;
        clear.hidden = !src && !automaticNames.includes(name);
        clear.textContent = src ? '移除' : canMatch(name) ? '隐藏' : '恢复';
        clear.setAttribute('aria-label', clear.textContent + ' ' + name + ' 图标');
      }
    }
    function sync() {
      const r = state.wrapped,
        i = r?.insights;
      const total = r?.total ?? data?.sessions?.userInputs ?? data?.total;
      const hasWords = r ? i.commandRanking.length : data?.commandInputs;
      const canAnalyze = r
        ? i.wordCloud.length || i.intents.length || i.radar.length || i.modelFamilies.length || i.tokens
        : data?.commandInputs;
      const projects = r?.portfolio?.projects ?? data?.movieProjects ?? data?.projects ?? [];
      const count = r ? r.portfolio.totalProjects || projects.length : data?.projectCount || projects.length;
      const hint = studio
        ? {
            agents: r?.tools ?? data?.sources,
            portfolio: { count },
            depth: r?.depth ?? data?.depth,
            hours: r?.hours ?? data?.hours,
            ranking: state.includeCommands && hasWords ? [1] : [],
            usage: state.includeInsights && i ? { tokens: i.tokens, families: i.modelFamilies } : null,
            focus:
              state.includeInsights && canAnalyze
                ? {
                    words: i?.wordCloud ?? [1],
                    radar: i?.radar ?? [{ count: 1 }],
                    topics: i?.topics ?? [1],
                    intents: i?.intents ?? [1],
                  }
                : {},
          }
        : data;
      q('source').textContent = total
        ? (r ? '导入的年报 · ' : '') +
          (r?.year ?? data?.year) +
          ' 年 · ' +
          total.toLocaleString('zh-CN') +
          ' 次输入'
        : '尚无本机记录，可在下方导入年报。';
      if (!total && studio) state.preset = 'highlights';
      for (const button of q('presets').children) button.disabled = !total || loading;
      const fallback = moviePlan(hint, { ...state, preset: 'full' });
      try {
        plan = moviePlan(hint, state);
      } catch {
        plan = null;
      }
      q('apply').textContent =
        plan && total
          ? '应用 · ' + plan.chapters.length + ' 幕，约 ' + Math.round(plan.duration) + ' 秒'
          : '应用选择';
      q('apply').disabled = !plan || loading || !total;
      q('reset').disabled = loading;
      if (saving) q('apply').textContent = '正在保存图标…';
      syncIcons();
      q('description').textContent = modes[state.preset][1];
      for (const b of q('presets').children) b.setAttribute('aria-pressed', String(b.value === state.preset));
      const active = document.activeElement?.closest('.fe-scenes label')?.textContent;
      q('scenes').replaceChildren();
      if (state.preset === 'custom') {
        for (const c of fallback.choices.filter((c) => c.enabled && c.id !== 'album')) {
          mark(q('scenes'), c.name, state.scenes.includes(c.id), (yes) => {
            state.scenes = state.scenes.filter((id) => id !== c.id);
            if (yes) state.scenes.push(c.id);
            sync();
          });
          if (active === c.name) q('scenes').lastChild.firstChild.focus({ preventScroll: true });
        }
      }
      q('strip').replaceChildren();
      state.images.forEach((src, index) => {
        const button = document.createElement('button'),
          img = new Image();
        img.alt = '';
        img.src = src;
        button.type = 'button';
        button.setAttribute('aria-label', '移除第 ' + (index + 1) + ' 张图片');
        button.append(img);
        button.disabled = loading;
        button.onclick = () => {
          state.images.splice(index, 1);
          state.labels.splice(index, 1);
          sync();
          q('add').focus({ preventScroll: true });
        };
        const row = document.createElement('div'),
          name = document.createElement('input');
        name.type = 'text';
        name.placeholder = '作品标题（选填）';
        name.value = state.labels[index] || '';
        name.maxLength = 22;
        name.setAttribute('aria-label', '第 ' + (index + 1) + ' 张作品标题');
        name.oninput = () => {
          state.labels[index] = name.value;
          q('error').textContent = '';
        };
        row.append(button, name);
        if (state.images.length > 1) {
          const move = document.createElement('button');
          move.type = 'button';
          move.textContent = '↑';
          move.setAttribute('aria-label', '将第 ' + (index + 1) + ' 张前移');
          move.disabled = index === 0 || loading;
          move.onclick = () => {
            for (const items of [state.images, state.labels])
              [items[index], items[index - 1]] = [items[index - 1], items[index]];
            sync();
            q('strip').children[index - 1].querySelector('input').focus();
          };
          row.append(move);
        }
        q('strip').append(row);
      });
      q('add').disabled = loading || state.images.length >= 6;
      q('photos').textContent = loading
        ? '正在本机读取…'
        : state.images.length
          ? state.images.length + ' 张图片会组成相册。点缩略图移除，点箭头调整顺序。'
          : '最多 6 张 JPG、PNG 或 WebP。不选图片就只播放年度数据。';
      if (studio || data?.portfolio?.named) {
        const focus = document.activeElement?.closest('.fe-flags label')?.textContent;
        q('flags').replaceChildren();
        const flag = (key, name) => {
          mark(q('flags'), name, !!state[key], (yes) => {
            state[key] = yes;
            sync();
          });
          if (focus === name) q('flags').lastChild.firstChild.focus({ preventScroll: true });
        };
        const selected = plan?.chapters.some((ch) => ch.id === 'projects');
        if (selected && (projects.length || data?.portfolio?.named)) flag('includeProjects', '显示工程短名');
        if (!studio) {
          q('privacy').textContent = selected ? '此开关只影响预览和新导出的视频。原 HTML 已包含工程名。' : '';
          return;
        }
        if (hasWords) flag('includeCommands', '加入编程语言榜');
        if (canAnalyze)
          flag('includeInsights', r ? '加入主题、热词和已有的模型统计' : '从已授权输入统计主题和热词');
        const showNames = projects.length && state.includeProjects && selected;
        q('privacy').textContent = showNames
          ? '最多展示 6 个工程短名。请在分享前核对名称和图片，下载的 HTML 也会保留它们。'
          : '隐藏工程名和原话。所选图片会写入短片和下载的 HTML。';
        q('import').textContent = r ? '改用本机索引' : '导入年报';
        q('import').disabled = loading;
      }
    }
    for (const [id, [label]] of Object.entries(modes)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.value = id;
      b.textContent = label;
      b.onclick = () => {
        if (id === 'custom' && state.preset !== id)
          state.scenes = plan?.choices.filter((c) => c.selected).map((c) => c.id) ?? [];
        state.preset = id;
        sync();
      };
      q('presets').append(b);
    }
    q('add').onclick = () => q('picker').click();
    const load = async (task) => {
      loading = true;
      q('error').textContent = '';
      sync();
      try {
        await task();
      } catch (err) {
        q('error').textContent =
          err instanceof SyntaxError ? '年报格式不正确，请使用单年汇总。' : err.message;
      } finally {
        loading = false;
        if (dialog.isConnected) sync();
      }
    };
    q('batch').onclick = () => q('batch-files').click();
    q('batch-files').onchange = (e) => {
      const files = [...e.target.files];
      e.target.value = '';
      if (!files.length || loading) return;
      q('batch-note').textContent = '';
      load(async () => {
        const { matches, conflicts, skipped } = matchMovieIcons(files, visibleIcons);
        const info = conflicts.length ? '重名项已跳过，请单独选择 ' + conflicts.join('、') + '。' : '';
        if (!matches.size) throw Error(info || '没有匹配当前排行的文件。请按产品全名命名，或逐项选图。');
        const selected = {};
        for (const [name, file] of matches) {
          if (!dialog.isConnected) return;
          try {
            selected[name] = await prepareMoviePicture(file, true);
          } catch (e) {
            throw Error(name + ' 图标读取失败，本批未应用。' + e.message);
          }
        }
        Object.assign(state.icons, selected);
        q('batch-note').textContent =
          '匹配 ' + matches.size + ' 项' + (skipped ? '，跳过 ' + skipped + ' 个文件' : '') + '。' + info;
      });
    };
    q('icon-file').onchange = (e) => {
      const file = e.target.files[0],
        name = iconName;
      e.target.value = '';
      if (!file || !visibleIcons.includes(name) || loading) return;
      load(async () => {
        q('batch-note').textContent = '';
        state.icons[name] = await prepareMoviePicture(file, true);
      });
    };
    q('picker').onchange = (e) => {
      const files = [...e.target.files];
      e.target.value = '';
      if (!files.length) return;
      load(async () => {
        if (files.length + state.images.length > 6) throw Error('最多加入 6 张图片。');
        const selected = [];
        for (const file of files) selected.push(await prepareMoviePicture(file));
        state.images.push(...selected);
        state.labels.push(...selected.map(() => ''));
      });
    };
    if (studio) {
      q('import').onclick = () => {
        if (state.wrapped) {
          if (q('remember')) q('remember').checked = false;
          state = {
            ...fresh(),
            images: state.images,
            labels: state.labels,
            includeProjects: state.includeProjects,
          };
          sync();
        } else q('stats').click();
      };
      q('stats').onchange = (e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        load(async () => {
          if (file.size > 12 * 1024 * 1024) throw Error('文件过大，请使用年度统计 JSON。');
          state = {
            ...fresh(),
            images: state.images,
            labels: state.labels,
            includeProjects: state.includeProjects,
            wrapped: movieSummary(await file.text()),
          };
          if (q('remember')) q('remember').checked = false;
          q('scroll').scrollTop = 0;
        });
      };
    }
    q('reset').onclick = () => {
      if (q('remember')) q('remember').checked = false;
      q('batch-note').textContent = '';
      state = { ...fresh(), wrapped: state.wrapped, includeProjects: state.includeProjects };
      q('error').textContent = '';
      sync();
    };
    q('apply').onclick = async () => {
      const invalid = state.labels.findIndex((x) => x.trim() && !pictureLabel(x));
      if (invalid >= 0) {
        q('error').textContent = '请检查作品标题。限 22 个字，不要使用链接、路径或账号。';
        q('strip').children[invalid].querySelector('input').focus();
        return;
      }
      state.labels = state.labels.map(pictureLabel);
      state.icons = Object.fromEntries(
        visibleIcons.filter((name) => state.icons[name]).map((name) => [name, state.icons[name]]),
      );
      state.hiddenIcons = state.hiddenIcons.filter((name) => visibleIcons.includes(name) && !state.icons[name]);
      if (visibleIcons.length && saveIcons && q('remember')?.checked) {
        saving = true;
        dialog.inert = true;
        let saved = false;
        await load(async () => {
          await saveIcons(visibleIcons, state.icons);
          saved = true;
        });
        dialog.inert = false;
        saving = false;
        if (!saved) {
          sync();
          return;
        }
      }
      finish(state);
    };
    document.body.append(dialog);
    sync();
    dialog.showModal();
  });
}
