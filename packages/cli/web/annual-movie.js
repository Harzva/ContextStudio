import { editMovie } from './movie-editor.js';
import { showsMovieProjects, movieMusic } from './movie-plan.js';
// An opaque, script-only preview sends its finished Blob over a dedicated
// channel. The workbench retains the capability token and owns all downloads.
export function moviePanel(api, options, report, setCommands) {
  const $ = (id) => document.getElementById('movie' + id);
  const frame = $('Frame'),
    progress = $('Progress'),
    message = $('Message');
  const music = $('Music');
  for (const [id, item] of Object.entries(movieMusic))
    music.add(new Option(item.title + ' · ' + item.instrument, id));
  music.add(new Option('只保留音效', 'none'));
  music.onchange = () => reset(available);
  let library = { icons: {}, revision: '' };
  let automaticNames = [];
  const preference = 'contextstudio.autoIcons';
  let automatic = true;
  try {
    automatic = localStorage.getItem(preference) !== 'off';
  } catch { /* Private browsing can disable storage. */ }
  function libraryForReport(saved, names = []) {
    library = saved;
    automaticNames = names;
  }
  function activeIcons() {
    if (settings.icons) return settings.icons;
    const agents = report()?.movieAgents ?? [];
    return Object.fromEntries(
      agents.filter((name) => library?.icons[name]).map((name) => [name, library.icons[name]]),
    );
  }
  async function saveIcons(names, icons) {
    library = await api('wrapped/movie-icons', { names, icons, revision: library.revision });
  }
  let useNames = true;
  let settings = { includeProjects: useNames },
    current,
    available = false;

  function say(text, error = false) {
    message.textContent = text;
    message.hidden = !text;
    message.dataset.error = String(error);
  }

  function busy(on) {
    $('Generate').disabled = !available || on;
    $('Names').disabled = on;
    music.disabled = on;
    $('AutoIcons').disabled = on || !automaticNames.length;
    $('Edit').hidden = $('Generate').hidden = on;
    $('Cancel').hidden = progress.hidden = !on;
  }

  function reset(enabled, clear = false) {
    if (clear) settings = { includeProjects: useNames };
    const job = current;
    current = undefined;
    if (job) {
      clearTimeout(job.timer);
      job.port?.postMessage('cancel');
      job.port?.close();
    }
    frame.onload = null;
    frame.hidden = true;
    frame.removeAttribute('src');
    available = enabled || Boolean(settings.wrapped);
    $('Download').hidden = $('Html').hidden = true;
    document.getElementById('wrappedPreviewShell').hidden = !!settings.wrapped && !report()?.sessions?.n;
    const mode = { highlights: '年度精选', short: '精简版', full: '完整版', custom: '自选场景' }[
      settings.preset ?? 'highlights'
    ];
    const prefix = settings.wrapped ? '导入的 ' + settings.wrapped.year + ' 年报 · ' : '';
    const images = settings.images?.length ? ' · ' + settings.images.length + ' 张图片' : '';
    const showRank = settings.wrapped ? settings.includeCommands : options().includeCommands;
    const choices = settings.wrapped?.portfolio.projects ?? report()?.movieProjects ?? [];
    const relevant = available && showsMovieProjects(settings);
    const names = relevant && settings.includeProjects && choices.length > 0;
    $('Projects').hidden = !relevant || !choices.length;
    $('Names').checked = settings.includeProjects;
    const hasRanking = settings.preset !== 'short' && (settings.preset !== 'custom' ||
      settings.scenes?.some((id) => id === 'agents' || id === 'models'));
    $('Artwork').hidden = !available || !hasRanking;
    $('AutoIcons').checked = automatic && automaticNames.length > 0;
    $('IconNote').textContent = !automaticNames.length
      ? '已从命令行关闭自动匹配。仍可使用自选图标。'
      : $('AutoIcons').checked
        ? '首次生成时获取固定图集，在本机匹配。自选图标优先。'
        : '仅使用自选图标，不联网获取。';
    $('Examples').textContent = $('Projects').hidden
      ? ''
      : names
        ? settings.wrapped
          ? '将显示导入年报中最多六个有效短名。'
          : choices.map((p) => p.name).join(' · ')
        : '仅展示统计，成片和下载的 HTML 均不含工程名。';
    $('Hint').textContent =
      prefix +
      mode +
      images +
      (!library ? ' · 本机图标未载入' : Object.keys(activeIcons()).length ? ' · 含自选图标' : '') +
      (music.value === 'none' ? ' · 竖屏，仅保留音效' : ' · 竖屏配乐与日历音效') +
      (names ? ' · 请在分享前核对工程名' : '') +
      (showRank ? ' · 含固定短语统计' : '') +
      (settings.includeInsights ? ' · 含主题分析' : '');
    busy(false);
    say('');
  }

  function expire(job, text) {
    if (current !== job) return;
    reset(available);
    say(text || '授权或索引已变化。请刷新统计后重新生成。', true);
  }

  async function check(job, method = 'HEAD') {
    if (!job?.url || current !== job) return null;
    try {
      const res = await fetch(job.url, { method, cache: 'no-store' });
      if (res.ok && current === job) return res;
    } catch {
      /* never offer a previous export when validation fails */
    }
    expire(job);
    return null;
  }

  function download(job, blob, ext) {
    if (current !== job || !blob?.size) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'contextstudio-' + job.year + '-motion.' + ext;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }

  function watch(job) {
    clearTimeout(job.timer);
    job.timer = setTimeout(() => expire(job, '生成没有响应，请使用桌面版 Chrome 或 Edge 重试。'), 90000);
  }

  async function receive(job, data) {
    if (current !== job) return;
    if (data.type === 'progress') {
      watch(job);
      progress.value = data.percent;
      if (data.percent % 5 === 0)
        say('正在本机生成 ' + data.ext.toUpperCase() + ' · ' + data.percent + '%，请保持页面打开。');
      return;
    }
    clearTimeout(job.timer);
    job.port.close();
    if (!(await check(job))) return;
    busy(false);
    $('Html').hidden = false;
    if (
      data.type !== 'done' ||
      !['mp4', 'webm'].includes(data.ext) ||
      !(data.blob instanceof Blob) ||
      data.blob.type !== 'video/' + data.ext ||
      !data.blob.size
    ) {
      say(data.message || '视频生成失败，仍可下载离线动效 HTML。', true);
      return;
    }
    job.video = data.blob;
    job.ext = data.ext;
    const format = data.ext.toUpperCase();
    $('Download').textContent = '下载 ' + format;
    $('Download').hidden = false;
    const note = job.noMatch ? '已采用月份统计。' : '';
    const fallback = data.ext === 'webm' ? '浏览器未提供 MP4 编码，已使用 WebM。' : '';
    say(
      note +
        fallback +
        '已生成 ' +
        format +
        ' · ' +
        job.count +
        ' 幕 · ' +
        job.length +
        ' 秒 · ' +
        data.width +
        ' × ' +
        data.height +
        ' · ' +
        data.fps +
        ' 帧/秒。' +
        (job.artwork?.automatic ? '自动匹配 ' + job.artwork.automatic + ' 枚图标。' : '') +
        (job.artwork?.missing ? job.artwork.missing + ' 枚图标暂不可用，已保留名称和数据。' : '') +
        '下方可试听，分享前请核对署名。',
    );
    download(job, job.video, job.ext);
  }

  $('AutoIcons').onchange = () => {
    automatic = $('AutoIcons').checked;
    try {
      localStorage.setItem(preference, automatic ? 'on' : 'off');
    } catch { /* The choice still applies to this workbench session. */ }
    reset(available);
  };
  $('Names').onchange = () => {
    useNames = $('Names').checked;
    settings.includeProjects = useNames;
    reset(available);
  };
  $('Edit').onclick = async () => {
    const initial = report();
    const next = await editMovie(
      initial,
      { ...settings, ...(!settings.wrapped ? { includeCommands: options().includeCommands } : {}) },
      {
        studio: true, savedIcons: library?.icons, saveIcons: library ? saveIcons : undefined,
        automaticNames: automatic ? automaticNames : [],
      },
    );
    if (!next || initial !== report()) return;
    settings = next;
    useNames = next.includeProjects;
    if (!settings.wrapped) setCommands(next.includeCommands);
    reset(Boolean(initial?.sessions.n));
  };

  $('Generate').onclick = async () => {
    if (!available || $('Generate').disabled) return;
    reset(true);
    const params = {
      ...settings,
      ...options(),
      icons: activeIcons(),
      music: music.value,
      autoIcons: $('AutoIcons').checked,
      includeProjects: settings.includeProjects && showsMovieProjects(settings),
    };
    if (settings.wrapped) {
      delete params.localId;
      params.year = settings.wrapped.year;
      params.includeCommands = settings.includeCommands;
      const { insights, portfolio } = settings.wrapped;
      // Do not send excluded text-derived data or project names even to localhost.
      params.wrapped = {
        ...settings.wrapped,
        portfolio: {
          ...portfolio,
          projects: portfolio.projects.map((p) => ({ ...p, name: params.includeProjects ? p.name : '' })),
        },
        insights: {
          ...(settings.includeInsights ? insights : {}),
          commandRanking: settings.includeCommands ? insights.commandRanking : [],
        },
      };
    }
    const job = { year: params.year };
    current = job;
    busy(true);
    progress.value = 0;
    say(params.autoIcons && !$('Artwork').hidden ? '正在匹配排行图标并准备配乐…' : '正在读取本年统计并准备配乐…');
    watch(job);
    try {
      const { summary, previewUrl } = await api('wrapped/movie', params);
      if (current !== job) return;
      if (summary.year !== params.year || !/^\/api\/wrapped\/preview\/[a-f0-9]{32}$/.test(previewUrl)) {
        throw Error('年报信息已变化，请刷新后重试。');
      }
      job.url = previewUrl;
      job.artwork = summary.artwork;
      job.noMatch =
        params.includeCommands && !summary.commands && summary.chapters.some((c) => c.id === 'months');
      job.length = summary.seconds;
      job.count = summary.chapters.length;
      frame.onload = async () => {
        if (!(await check(job)) || job.port) return;
        const { port1, port2 } = new MessageChannel();
        job.port = port1;
        port1.onmessage = (event) => receive(job, event.data);
        frame.contentWindow.postMessage('contextstudio-export', '*', [port2]);
      };
      frame.hidden = false;
      frame.src = job.url;
    } catch (err) {
      expire(job, err.message);
    }
  };
  $('Cancel').onclick = () => {
    reset(available);
    say('已取消生成。');
  };
  $('Download').onclick = async () => {
    const job = current;
    if (await check(job)) download(job, job.video, job.ext);
  };
  $('Html').onclick = async () => {
    const job = current,
      res = await check(job, 'GET');
    if (res) download(job, await res.blob(), 'html');
  };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && current?.url) check(current);
  });
  return { reset, libraryForReport };
}
