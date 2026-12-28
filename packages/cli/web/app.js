import { moviePanel } from '/annual-movie.js';
import { createGalaxyView } from '/galaxy-view.js';

const $ = (id) => document.getElementById(id);

const VALID_PAGES = new Set([
  'galaxy',
  'sources',
  'explore',
  'knowledge',
  'evolution',
  'providers',
  'report',
  'memory',
  'pack',
]);

// Parse auth token and optional deep-link page/theme cleanly before scrubbing secret hash
const searchParams = new URLSearchParams(location.search);
const rawHash = location.hash.slice(1);
let hashPage = '';
let token = '';

if (rawHash) {
  if (VALID_PAGES.has(rawHash)) {
    hashPage = rawHash;
    token = sessionStorage.getItem('contextstudio-token') || '';
  } else {
    const ampIdx = rawHash.indexOf('&');
    if (ampIdx >= 0) {
      token = rawHash.slice(0, ampIdx);
      const hashParams = new URLSearchParams(rawHash.slice(ampIdx + 1));
      const p = hashParams.get('page') || '';
      if (VALID_PAGES.has(p)) hashPage = p;
    } else {
      token = rawHash;
    }
    if (token) {
      sessionStorage.setItem('contextstudio-token', token);
      history.replaceState(null, '', location.pathname + location.search);
    }
  }
} else {
  token = sessionStorage.getItem('contextstudio-token') || '';
}

const queryPage = searchParams.get('page') || '';
const initialPage = VALID_PAGES.has(queryPage)
  ? queryPage
  : VALID_PAGES.has(hashPage)
    ? hashPage
    : 'galaxy';

// Theme management (Codex Gray Light / High-Contrast Dark, persisted in localStorage)
const THEME_KEY = 'contextstudio-theme';
const themeToggle = $('themeToggle');

function resolveInitialTheme() {
  const queryTheme = searchParams.get('theme');
  if (queryTheme === 'light' || queryTheme === 'dark') return queryTheme;
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {}
  if (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

function applyTheme(theme, persist = false) {
  const next = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {}
  }
  if (themeToggle) {
    const isDark = next === 'dark';
    themeToggle.textContent = isDark ? '浅色模式' : '深色模式';
    themeToggle.setAttribute('aria-pressed', String(isDark));
    themeToggle.setAttribute('aria-label', isDark ? '切换到浅色模式' : '切换到深色模式');
  }
  galaxyView?.syncTheme();
}

let page = initialPage;
let packText = '';
let wrappedPreviewUrl = '';
let wrappedFilename = 'context-wrapped-share.html';


function status(message, error = false) {
  $('status').textContent = message;
  $('status').className = error ? 'error' : '';
}

async function api(endpoint, data) {
  const opts = { headers: { Authorization: 'Bearer ' + token } };
  if (data !== undefined) {
    opts.method = 'POST';
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(data);
  }
  const res = await fetch('/api/' + endpoint, opts);
  const v = await res.json();
  if (!res.ok) throw Error(v.error);
  return v;
}

async function action(fn) {
  try {
    status('处理中…');
    await fn();
    status('已更新');
  } catch (e) {
    status(e.message, true);
  }
}

function el(tag, text, cls) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

function btn(label, fn) {
  const b = el('button', label);
  b.type = 'button';
  b.onclick = () => action(fn);
  return b;
}

function row(root, ...nodes) {
  const d = el('div', '', 'entry');
  d.append(...nodes);
  root.append(d);
}

function empty(root, message) {
  root.replaceChildren(el('p', message, 'muted'));
}

async function runExploreSearch(query) {
  const r = await api('search', { q: query, includeText: $('searchText').checked });
  const d = $('results');
  d.replaceChildren(el('h2', '会话 · ' + r.sessions.length));
  for (const x of r.sessions) {
    row(d, el('strong', x.project + ' · ' + x.source), el('span', (x.last_at || '时间未知') + ' · ' + x.users + ' 次输入', 'muted'));
  }
  d.append(el('h2', '原话证据 · ' + r.inputs.length));
  for (const x of r.inputs) {
    row(
      d,
      el('strong', x.project + ' · ' + x.source),
      el('p', x.text),
      el('code', x.id),
      btn('确认并保存记忆', async () => {
        const t = prompt('根据这条原话记录可复用经验');
        if (t) {
          await api('memory/add', { evidence: x.id, text: t });
          galaxyView.invalidate();
        }
      })
    );
  }
}

const galaxyView = createGalaxyView({
  onExplore(node) {
    const hasProject = node.project && !/^(unknown|unassigned)$/i.test(node.project.trim());
    const preferred = hasProject ? node.project : (node.label || node.source || '');
    action(async () => {
      await navigate('explore');
      $('q').value = preferred;
      await runExploreSearch(preferred);
    });
  },
  onPack(node) {
    const hasProject = node.project && !/^(unknown|unassigned)$/i.test(node.project.trim());
    const query = hasProject ? node.project : (node.label || node.source || 'context');
    action(async () => {
      await navigate('pack');
      $('project').value = node.projectId || '';
      $('packQuery').value = query;
    });
  },
  onConnectSources() {
    action(() => navigate('sources'));
  },
});

applyTheme(resolveInitialTheme(), false);

if (themeToggle) {
  themeToggle.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next, true);
  });
}

let annualData, engine, localId, scanning;
const annualNote = $('annualNote').textContent;
const movie = moviePanel(api, () => ({
  year: annualData?.year,
  localId: annualData?.localId,
  name: $('wrappedName').value.trim(),
  includeCommands: $('wrappedCommands').checked && !$('wrappedCommands').disabled,
 }), () => annualData, enabled => {
  const box=$('wrappedCommands');
  if (box.checked!==enabled) {
    box.checked=enabled;
    resetWrappedForm();
  }
});
let reportRevision = 0;
let previewRevision = 0;

function wrappedState(title, note, error = false) {
  $('wrappedEmpty').hidden = false;
  $('wrappedEmpty').dataset.error = String(error);
  $('wrappedStateTitle').textContent = title;
  $('wrappedStateNote').textContent = note;
}

function clearWrappedPreview() {
  ++previewRevision;
  wrappedPreviewUrl = '';
  $('wrappedDownload').disabled = true;
  $('wrappedFrame').hidden = true;
  $('wrappedFrame').removeAttribute('src');
  $('wrappedPreviewShell').removeAttribute('aria-busy');
}

function resetWrappedForm() {
  movie.reset(Boolean(annualData?.sessions.n));
  clearWrappedPreview();
  const checkbox = $('wrappedCommands');
  const enabled = checkbox.checked && !checkbox.disabled;
  $('wrappedScopeTag').textContent = annualData?.localId ? '本次汇总 · '+annualData.sources.length+' 种智能体' : enabled ? '含指令统计 · 本机统计' : '仅元数据 · 本机统计';
  $('wrappedGenerate').disabled = !engine?.available || !annualData?.sessions.n;
  if (!engine?.available) {
    wrappedState('年报引擎不可用', '请检查本机的 Context Wrapped 资源目录。', true);
  } else if (!annualData?.sessions.n) {
    wrappedState('还没有可用的年度记录', '点击「扫描本机并生成年报」，或在「数据源」连接长期搜索索引。');
  } else {
    const year = annualData.year;
    wrappedState(enabled ? '2018 年的代码，'+year+' 年的对话' : year+' 年的记录已就绪',
      enabled ? '左侧是经典编程语言示意榜，右侧按当年短指令的命中条数排名。' : '年报包含工程名称，分享前请先预览。');
  }
}

function scanControls() {
  const busy = Boolean(scanning);
  $('annualScan').disabled = busy;
  $('annualScan').textContent = busy ? '正在扫描…' : localId ? '重新扫描' : '扫描本机并生成年报';
  $('annualScan').classList.toggle('primary-cta', !annualData?.sessions.n);
  $('annualClear').hidden = !busy && !localId;
  $('annualClear').textContent = busy ? '取消扫描' : '清除本次汇总';
  if (!localId && !busy) $('annualNote').textContent = annualNote;
}

async function stopLocal() {
  const id = scanning?.id || localId;
  scanning = localId = undefined;
  ++reportRevision;
  $('wrappedCommands').checked = false;
  $('wrappedYear').replaceChildren();
  scanControls();
  if (id) await api('wrapped/local-clear',{localId:id}).catch(()=>{});
}

$('annualClear').onclick = () => action(async()=>{
  await stopLocal();
  await loadAnnualReport();
});

$('annualScan').onclick = () => action(async()=>{
  if (scanning) return;
  const job = scanning = {};
  ++reportRevision;
  annualData = localId = undefined;
  clearWrappedPreview();
  movie.reset(false,true);
  scanControls();
  $('summary').replaceChildren();
  $('wrappedYear').disabled = $('wrappedCommands').disabled = $('wrappedGenerate').disabled = true;
  $('wrappedScopeTag').textContent = '本次汇总';
  $('wrappedDisclaimer').textContent = '正在查找本机记录';
  $('wrappedCommandNote').textContent = '';
  $('annualNote').textContent = '只读本机记录，数据量较大时可能需要几分钟。';
  wrappedState('正在汇总智能体输入…','按本机日历分年，跳过重复记录。');
  try {
    const started = await api('wrapped/local',{});
    job.id = started.localId;
    if (job!==scanning) {
      await api('wrapped/local-clear',{localId:job.id}).catch(()=>{});
      return;
    }
    while (job===scanning) {
      const result = await api('wrapped/local-status',{localId:job.id});
      if (job!==scanning) return;
      if (!result.pending) {
        localId = job.id;
        scanning = undefined;
        await loadAnnualReport(result);
        if (page==='report' && annualData?.localId===job.id && !$('wrappedGenerate').disabled) {
          $('wrappedForm').requestSubmit();
        }
        return;
      }
      if (result.agent) $('annualNote').textContent = '正在处理 '+result.agent+' 的本机记录…';
      await new Promise(resolve=>setTimeout(resolve,750));
    }
  } catch (error) {
    if (job!==scanning && localId!==job.id) return;
    await stopLocal();
    await loadAnnualReport();
    $('annualNote').textContent=error.message;
    throw error;
  }
});

async function loadAnnualReport(fresh) {
  if (scanning) return;
  const revision = ++reportRevision;
  const select = $('wrappedYear'), checkbox = $('wrappedCommands');
  const requested = select.value;
  clearWrappedPreview();
  annualData = null;
  movie.reset(false,true);
  $('wrappedGenerate').disabled = checkbox.disabled = true;
  $('summary').replaceChildren();
  $('wrappedDisclaimer').textContent = '按本机日历统计';
  $('wrappedCommandNote').textContent = '';
  wrappedState('正在读取年份…', localId ? '读取本次汇总。' : '只查询本机索引。');
  try {
    const meta = await api('wrapped/meta');
    const icons = await api('wrapped/movie-icons').catch(() => null);
    let data;
    if (localId) {
      data = fresh || await api('wrapped/local-status',{localId,year:requested || undefined});
    } else try {
      data = await api('report?annual=1'+(requested ? '&year='+requested : ''));
      if (requested && data.availableYears.length && !data.availableYears.includes(Number(requested))) {
        data = await api('report?annual=1');
      }
    } catch (err) {
      if (!/No index yet/i.test(err.message)) throw err;
    }
    if (revision !== reportRevision) return;
    engine = meta;
    movie.libraryForReport(icons, meta.automaticIcons);
    annualData = data;
    scanControls();
    if (data?.localId) {
      const skipped = data.coverage.filter(item=>item.warnings || item.undated).map(item=>item.name);
      const notes = data.sessions.n
        ? [data.movieAgents.join('、'), '汇总在本机内存中保留一小时。']
        : ['没有找到带日期的用户输入，请检查本机记录和文件权限。'];
      if (skipped.length) notes.push(skipped.join('、')+' 部分记录未能读取或缺少日期。');
      $('annualNote').textContent=notes.join(' · ');
    }
    const theme = $('wrappedTheme');
    const prev = theme.value;
    theme.replaceChildren(...meta.themes.map(t=>new Option(t.name,t.id)));
    theme.value = meta.themes.some(t=>t.id===prev) ? prev : meta.defaultTheme;
    select.replaceChildren(...(data?.availableYears || []).map(y=>new Option(y+' 年',y)));
    select.disabled = !select.options.length;
    if (select.disabled) select.add(new Option('暂无',''));
    else select.value = String(data.year);
    checkbox.disabled = !meta.languageRace || !data?.commandInputs;
    if (checkbox.disabled) checkbox.checked = false;
    else if (fresh) checkbox.checked = true;
    $('wrappedCommandNote').textContent = !meta.languageRace
      ? '需要 Context Wrapped 2.4.0 或更新版本。'
      : !data?.commandInputs
        ? (localId ? '本年没有可分析的文字输入。' : '扫描本机或在「数据源」开启原话索引后可统计短语和长度。')
        : '在本机分析 '+data.commandInputs.toLocaleString('zh-CN')+' 条已授权输入。只导出固定词条次数和按月汇总的字数分布。';
    resetWrappedForm();
    if (!data?.sessions.n) return;
    const estimate = data.estimatedInputs ? ' · 其中 '+data.estimatedInputs+' 条按会话开始时间归入' : '';
    $('wrappedDisclaimer').textContent = data.year+' 年 · '+data.sessions.n+' 场会话 · '+data.sessions.userInputs+' 次输入'+estimate;
    showAnnualSummary(data);
  } catch (err) {
    if (revision !== reportRevision) return;
    wrappedState('读取年度统计失败',err.message,true);
    throw err;
  }
}

$('wrappedYear').onchange = () => action(loadAnnualReport);
$('wrappedTheme').onchange = $('wrappedCommands').onchange = $('wrappedName').oninput = () => {
  if (annualData) resetWrappedForm();
  else movie.reset(false);
};

function clearEvidence() {
  ++reportRevision;
  scanning = localId = undefined;
  scanControls();
  annualData = null;
  movie.reset(false,true);
  $('wrappedYear').replaceChildren();
  $('wrappedCommands').checked = false;
  $('results').replaceChildren();
  $('memories').replaceChildren();
  $('summary').replaceChildren();
  clearWrappedPreview();
  $('packOutput').textContent = '';
  packText = '';
  $('download').disabled = true;
  for (const id of ['contextHits', 'contextDetail', 'contextGraph', 'proposals']) {
    $(id).replaceChildren();
  }
  $('coverage').textContent = '';
  galaxyView.clear();
}

async function refresh() {
  if (page === 'galaxy') {
    const g = await api('galaxy');
    galaxyView.setData(g);
    galaxyView.setActive(true);
    return;
  }
  if (page === 'sources') {
    const [s, c] = await Promise.all([api('status'), api('candidates')]);
    $('candidates').replaceChildren();
    $('grants').replaceChildren();
    for (const x of c) {
      row($('candidates'), el('span', x.label + ' · ' + x.path, 'muted'), btn('选择', async () => { $('root').value = x.path; }));
    }
    if (!s.sources.length) empty($('grants'), '尚未授权任何数据源');
    for (const x of s.sources) {
      row(
        $('grants'),
        el('strong', x.path),
        el('span', x.content ? '元数据及用户原话' : '仅元数据', 'muted'),
        btn('撤销授权', async () => {
          if (confirm('撤销会清除本机会话索引及其派生知识，需要重新扫描其他本地数据源；已授权外部范围保留。')) {
            await api('source/remove', { root: x.path });
            clearEvidence();
            await refresh();
          }
        })
      );
    }
  }
  if (page === 'providers') await refreshProviders();
  if (page === 'knowledge') await refreshScopes();
  if (page === 'evolution') await refreshProposals();
  if (page === 'report') await loadAnnualReport();
  if (page === 'memory') {
    const r = await api('memories');
    const d = $('memories');
    d.replaceChildren();
    if (!r.length) empty(d, '尚无经过确认的记忆');
    for (const x of r) {
      row(
        d,
        el('p', x.text),
        el('code', x.evidence),
        btn('删除', async () => {
          await api('memory/remove', { id: x.id });
          galaxyView.invalidate();
          await refresh();
        })
      );
    }
  }
}

function showAnnualSummary(r) {
  const d = $('summary');
  d.replaceChildren(el('h2', r.year + ' 年 · ' + r.sessions.n + ' 个会话 · ' + r.sessions.userInputs + ' 次用户输入'));
  d.append(el('h2', '按数据源'));
  for (const x of r.sources) row(d, el('strong', x.source), el('span', x.sessions + ' 场会话 · ' + x.userInputs.toLocaleString('zh-CN') + ' 条输入', 'muted'));
  d.append(el('h2', '工程'));
  for (const x of r.projects) {
    if (r.localId) {
      row(d,el('strong',x.project),el('span',x.sessions+' 场会话 · '+x.userInputs+' 条输入','muted'));
      continue;
    }
    row(
      d,
      el('strong', x.project),
      el('span', x.sessions + ' 场会话', 'muted'),
      el('code', x.project_id),
      btn('生成上下文包', async () => {
        $('project').value = x.project_id;
        await navigate('pack');
      })
    );
  }
  d.append(el('h2', '月份'));
  for (const x of r.months) row(d, el('span', x.month + ' · ' + x.sessions + ' 场会话 · ' + x.userInputs + ' 次输入'));
}

async function navigate(next) {
  const prev = page;
  if (prev === 'report' && next !== prev) movie.reset(false);
  page = VALID_PAGES.has(next) ? next : 'galaxy';
  document.body.dataset.activePage = page;

  if (prev === 'galaxy' && page !== 'galaxy') {
    galaxyView.setActive(false);
  }

  for (const b of document.querySelectorAll('nav button')) {
    if (b.dataset.page === page) {
      b.setAttribute('aria-current', 'page');
      $('heading').textContent = b.textContent;
    } else {
      b.removeAttribute('aria-current');
    }
  }
  for (const s of document.querySelectorAll('main section')) {
    s.hidden = s.id !== page;
  }

  if (page === 'galaxy' && galaxyView.isLoaded()) {
    galaxyView.setActive(true);
    return;
  }
  await refresh();
}

for (const b of document.querySelectorAll('nav button')) {
  b.onclick = () => action(() => navigate(b.dataset.page));
}

$('refresh').onclick = () => action(refresh);

$('grant').onsubmit = (e) => {
  e.preventDefault();
  action(async () => {
    if (!confirm('授权 ContextStudio 读取选中的日志目录？')) return;
    await api('source/add', { root: $('root').value, content: $('grantText').checked });
    clearEvidence();
    $('root').value = '';
    $('grantText').checked = false;
    await refresh();
  });
};

$('scan').onclick = () => action(async () => {
  const r = await api('scan', {});
  galaxyView.invalidate();
  clearEvidence();
  await navigate('report');
  if (r.projection) {
    $('summary').prepend(
      el(
        'p',
        '本轮更新 ' + r.projection.changedSessions + ' 个会话 · ' + r.projection.mode + ' · 原始日志读取 ' + r.stats.reduce((n, x) => n + x.bytesRead, 0) + ' 字节',
        'muted'
      )
    );
  }
});

$('purge').onclick = () => action(async () => {
  if (confirm('清除本应用全部索引、已记图标、外部范围授权及派生知识？源日志不会被修改。')) {
    await api('purge', {});
    clearEvidence();
    await refresh();
  }
});

$('search').onsubmit = (e) => {
  e.preventDefault();
  action(() => runExploreSearch($('q').value));
};

$('packForm').onsubmit = (e) => {
  e.preventDefault();
  action(async () => {
    const r = await api('pack', {
      q: $('packQuery').value,
      project: $('project').value || undefined,
      includeText: $('packText').checked,
      maxBytes: Number($('budget').value),
    });
    packText = JSON.stringify(r);
    $('packOutput').textContent = JSON.stringify(r, null, 2);
    $('download').disabled = false;
  });
};

$('download').onclick = () => {
  if (!confirm('确认已经检查上下文包中的敏感信息？')) return;
  const url = URL.createObjectURL(new Blob([packText], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'context-pack.json';
  a.click();
  URL.revokeObjectURL(url);
};

$('wrappedForm').onsubmit = (e) => {
  e.preventDefault();
  if ($('wrappedGenerate').disabled || !annualData) return;
  action(async () => {
    clearWrappedPreview();
    const revision = previewRevision;
    const year = annualData.year;
    const includeCommands = $('wrappedCommands').checked && !$('wrappedCommands').disabled;
    $('wrappedGenerate').disabled = true;
    $('wrappedPreviewShell').setAttribute('aria-busy','true');
    wrappedState('正在生成 '+year+' 年报告…', includeCommands ? '正在本机统计已授权的短指令。' : '正在汇总会话元数据。');
    try {
      const res = await api('wrapped/export', {
        year, localId:annualData.localId, includeCommands, theme:$('wrappedTheme').value, name:$('wrappedName').value.trim(),
      });
      if (revision !== previewRevision) return;
      if (res.year !== year || !res.html || !res.previewUrl) throw Error('请刷新年度统计后重试。');
      wrappedPreviewUrl = res.previewUrl;
      wrappedFilename = 'context-wrapped-'+res.year+'-'+res.theme+'-share.html';
      $('wrappedDownload').disabled = false;
      $('wrappedEmpty').hidden = true;
      $('wrappedFrame').src = res.previewUrl;
      $('wrappedFrame').hidden = false;
      if (includeCommands && !res.summary.commands) {
        $('wrappedCommandNote').textContent = '当年没有匹配固定词表的短指令，年报已保留其他统计。';
      }
    } catch (err) {
      if (revision !== previewRevision) return;
      wrappedState('未能生成年度视觉报告',err.message,true);
      throw err;
    } finally {
      if (revision === previewRevision) {
        $('wrappedPreviewShell').removeAttribute('aria-busy');
        $('wrappedGenerate').disabled = false;
      }
    }
  });
};

$('wrappedDownload').onclick = () => action(async () => {
  if (!wrappedPreviewUrl) return;
  const revision = previewRevision;
  const res = await fetch(wrappedPreviewUrl);
  const blob = res.ok ? await res.blob() : null;
  if (revision !== previewRevision) return;
  if (!blob) {
    clearWrappedPreview();
    wrappedState('此预览已过期', '请刷新年度统计并重新生成报告。', true);
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = wrappedFilename;
  a.click();
  URL.revokeObjectURL(url);
});

async function refreshScopes() {
  const list = await api('providers');
  const sel = $('contextScope');
  const old = sel.value;
  sel.replaceChildren(new Option('全部已授权范围（本地工作台）', ''), new Option('本机会话', 'local/personal'));
  for (const p of list) sel.add(new Option(p.provider + ' / ' + p.scope, p.provider + '/' + p.scope));
  if ([...sel.options].some((o) => o.value === old)) sel.value = old;
}

function contextOpts() {
  const val = $('contextScope').value;
  const parts = val.split('/');
  return {
    ...(val ? { provider: parts[0], scope: parts[1] } : {}),
    includeText: $('contextText').checked,
    semantic: $('semantic').checked,
  };
}

async function refreshProviders() {
  const list = await api('providers');
  const d = $('providerRows');
  d.replaceChildren();
  if (!list.length) empty(d, '尚未授权外部范围');
  for (const p of list) {
    row(
      d,
      el('strong', p.provider + ' / ' + p.scope),
      el('span', '授权版本 ' + p.scopeRevision + ' · ' + (p.content ? '允许正文' : '仅元数据') + ' · 序号 ' + p.lastSequence, 'muted'),
      btn('撤销此范围', async () => {
        if (confirm('撤销此范围及其派生知识？')) {
          await api('provider/revoke', { provider: p.provider, scope: p.scope });
          clearEvidence();
          await refreshProviders();
        }
      })
    );
  }
}

$('providerGrant').onsubmit = (e) => {
  e.preventDefault();
  action(async () => {
    if (!confirm('确认授权此外部范围？必须来自可信宿主的授权导出。')) return;
    await api('provider/grant', {
      provider: $('providerName').value,
      scope: $('providerScope').value,
      scopeRevision: Number($('providerRevision').value),
      content: $('providerContent').checked,
    });
    clearEvidence();
    await refreshProviders();
  });
};

$('providerImport').onsubmit = (e) => {
  e.preventDefault();
  action(async () => {
    const file = $('batchFile').files[0];
    if (!file || file.size > 8 * 1024 * 1024) throw Error('选择不超过 8 MiB 的 JSON');
    const batch = JSON.parse(await file.text());
    if (!confirm('导入 ' + String(batch.provider) + ' / ' + String(batch.scope) + ' 序号 ' + String(batch.sequence) + ' 的授权数据？')) return;
    await api('provider/import', batch);
    $('batchFile').value = '';
    clearEvidence();
    await refreshProviders();
  });
};

function showNode(d, n) {
  row(
    d,
    el('strong', n.kind + ' · ' + n.title),
    el('span', n.provider + ' / ' + n.scope + ' · ' + (n.status || n.origin), 'muted'),
    ...(n.body ? [el('p', n.body)] : []),
    el('code', n.id),
    el('p', '来源：' + JSON.stringify(n.locator), 'muted')
  );
}

async function showGraph(id) {
  const g = await api('context/graph', { id, depth: 2, limit: 40, ...contextOpts() });
  const d = $('contextGraph');
  d.replaceChildren(el('h3', '关系图 · ' + g.nodes.length + ' 个节点 · ' + g.edges.length + ' 条边' + (g.truncated ? '（已截断）' : '')));
  const names = new Map(g.nodes.map((n) => [n.id, n.kind + ' · ' + n.title]));
  if (g.nodes.length <= 24) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 760 440');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', '上下文关系图；完整关系在下方列表');
    const positions = new Map();
    g.nodes.forEach((n, i) => {
      const angle = (2 * Math.PI * (i - 1)) / Math.max(1, g.nodes.length - 1);
      positions.set(n.id, i === 0 ? [380, 220] : [380 + 300 * Math.cos(angle), 220 + 160 * Math.sin(angle)]);
    });
    for (const e of g.edges) {
      const a = positions.get(e.from);
      const b = positions.get(e.to);
      if (!a || !b) continue;
      const l = document.createElementNS(ns, 'line');
      for (const [k, v] of Object.entries({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] })) l.setAttribute(k, String(v));
      l.setAttribute('class', 'graph-line');
      svg.append(l);
    }
    for (const n of g.nodes) {
      const [x, y] = positions.get(n.id);
      const groupEl = document.createElementNS(ns, 'g');
      const c = document.createElementNS(ns, 'circle');
      const t = document.createElementNS(ns, 'text');
      c.setAttribute('cx', x);
      c.setAttribute('cy', y);
      c.setAttribute('r', n.id === g.root ? 10 : 6);
      c.setAttribute('class', n.id === g.root ? 'graph-root' : 'graph-node');
      t.setAttribute('x', x);
      t.setAttribute('y', y - 13);
      t.setAttribute('text-anchor', 'middle');
      t.setAttribute('class', 'graph-label');
      t.textContent = n.kind + ' ' + n.title.slice(0, 14);
      groupEl.append(c, t);
      svg.append(groupEl);
    }
    d.append(svg);
  }
  for (const edge of g.edges) {
    row(d, el('span', (names.get(edge.from) || edge.from) + ' → ' + edge.relation + ' → ' + (names.get(edge.to) || edge.to)), el('span', edge.provenance, 'muted'));
  }
  for (const n of g.nodes) {
    row(
      d,
      el('strong', names.get(n.id)),
      btn('查看证据', async () => {
        const v = await api('context/read', { id: n.id, ...contextOpts() });
        $('contextDetail').replaceChildren();
        showNode($('contextDetail'), v);
      }),
      btn('以此为中心', () => showGraph(n.id))
    );
  }
}

$('contextSearch').onsubmit = (e) => {
  e.preventDefault();
  action(async () => {
    const result = await api('context/search', { q: $('contextQ').value, ...contextOpts() });
    const d = $('contextHits');
    d.replaceChildren();
    $('contextGraph').replaceChildren();
    $('contextDetail').replaceChildren();
    const c = result.coverage;
    $('coverage').textContent =
      '可检索节点 ' + c.eligible + ' · 全文候选 ' + c.lexicalCandidates + ' · 语义 ' + c.semantic.status +
      ' (' + c.semantic.indexed + '/' + c.semantic.eligible + ')' + (c.semantic.partial ? ' · 索引未完整' : '');
    if (!result.hits.length) empty(d, '未找到已授权的上下文');
    for (const h of result.hits) {
      const n = h.node;
      const entry = el('div', '', 'entry');
      showNode(entry, n);
      entry.append(el('span', '命中方式：' + h.channels.join(' / '), 'muted'), btn('关系图', () => showGraph(n.id)));
      if ($('contextText').checked && n.origin === 'source' && ['Evidence', 'Task', 'Session'].includes(n.kind)) {
        entry.append(
          btn('生成审核候选', async () => {
            if (confirm('根据此来源创建未验证的知识候选？')) {
              await api('evolution/suggest', { id: n.id });
              galaxyView.invalidate();
              await navigate('evolution');
            }
          }),
          btn('编写知识', async () => {
            $('proposalEvidence').value = n.id;
            await navigate('evolution');
          })
        );
      }
      d.append(entry);
    }
  });
};

$('indexEmbeddings').onclick = () => action(async () => {
  const o = contextOpts();
  if (!confirm('向启动时配置的本地 embedding 服务发送' + (o.includeText ? '已授权正文' : '元数据标题') + '建立索引？')) return;
  const r = await api('context/index', o);
  $('coverage').textContent = '已索引 ' + r.indexed + '/' + r.eligible + ' · ' + r.model + (r.complete ? ' · 完成' : ' · 可继续建立索引');
});

async function refreshProposals() {
  const list = await api('evolution/list', {});
  const d = $('proposals');
  d.replaceChildren();
  if (!list.length) empty(d, '暂无知识候选');
  for (const p of list) {
    const entry = el('div', '', 'entry');
    entry.append(
      el('strong', p.kind + ' · ' + p.title),
      el('span', p.provider + ' / ' + p.scope + ' · ' + p.state + ' · revision ' + p.revision, 'muted'),
      el('p', p.body),
      el('code', p.evidence.map((e) => e.id).join('\n')),
      el('p', p.review_note || '尚未审核', 'muted')
    );
    const doReview = (actionName) => async () => {
      const note = prompt('审核依据 / 撤回原因');
      if (note && note.trim()) {
        await api('evolution/review', { id: p.id, expectedRevision: p.revision, action: actionName, note });
        galaxyView.invalidate();
        await refreshProposals();
      }
    };
    entry.append(
      btn('审核历史', async () => {
        const h = await api('evolution/history', { id: p.id });
        entry.querySelector('.review-history')?.remove();
        const pre = el(
          'pre',
          h.events.map((e) => 'v' + e.revision + ' · ' + e.action + ' → ' + e.state + ' · ' + e.at + (e.note ? '\n' + e.note : '')).join('\n\n'),
          'review-history'
        );
        entry.append(pre);
      })
    );
    if (p.state === 'pending') {
      entry.append(
        btn('编辑候选', async () => {
          const title = prompt('标题', p.title);
          if (title === null) return;
          const body = prompt('知识草稿', p.body);
          if (body === null) return;
          const note = prompt('修订理由');
          if (!note?.trim()) return;
          await api('evolution/edit', { id: p.id, expectedRevision: p.revision, title, body, note });
          galaxyView.invalidate();
          await refreshProposals();
        }),
        btn('批准', doReview('approve')),
        btn('拒绝', doReview('reject'))
      );
    }
    if (p.state === 'approved') {
      entry.append(btn('撤回', doReview('revoke')));
    }
    d.append(entry);
  }
}

$('proposalForm').onsubmit = (e) => {
  e.preventDefault();
  action(async () => {
    await api('evolution/propose', {
      kind: $('proposalKind').value,
      title: $('proposalTitle').value,
      body: $('proposalBody').value,
      evidenceIds: $('proposalEvidence').value.split(/\s+/).filter(Boolean),
    });
    $('proposalForm').reset();
    galaxyView.invalidate();
    await refreshProposals();
  });
};

action(() => navigate(initialPage));
