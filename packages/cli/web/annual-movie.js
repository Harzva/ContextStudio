// An opaque, script-only preview sends its finished Blob over a dedicated
// channel. The workbench retains the capability token and owns all downloads.
export function moviePanel(api, options) {
  const $ = (id) => document.getElementById('movie' + id);
  const frame = $('Frame'),
    progress = $('Progress'),
    message = $('Message');
  let current,
    available = false;

  function say(text, error = false) {
    message.textContent = text;
    message.hidden = !text;
    message.dataset.error = String(error);
  }

  function busy(on) {
    $('Generate').disabled = !available || on;
    $('Generate').hidden = on;
    $('Cancel').hidden = progress.hidden = !on;
  }

  function reset(enabled) {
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
    available = enabled;
    $('Download').hidden = $('Html').hidden = true;
    $('Hint').textContent =
      '32 秒 · 竖屏配乐与日历音效 · ' +
      (options().includeCommands ? '仅带入榜单词条和次数，隐藏工程名和原话' : '隐藏工程名和原话');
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
    const note = job.noMatch ? '没有命中短语，已改用月份统计。' : '';
    const fallback = data.ext === 'webm' ? '浏览器未提供 MP4 编码，已使用 WebM。' : '';
    say(
      note +
        fallback +
        '已生成 ' +
        format +
        ' · ' +
        data.width +
        ' × ' +
        data.height +
        ' · ' +
        data.fps +
        ' 帧/秒。下方可试听，分享前请核对署名。',
    );
    download(job, job.video, job.ext);
  }

  $('Generate').onclick = async () => {
    if (!available || $('Generate').disabled) return;
    reset(true);
    const params = options();
    const job = { year: params.year };
    current = job;
    busy(true);
    progress.value = 0;
    say('正在读取本年统计并准备配乐…');
    watch(job);
    try {
      const { summary, previewUrl } = await api('wrapped/movie', params);
      if (current !== job) return;
      if (summary.year !== params.year || !/^\/api\/wrapped\/preview\/[a-f0-9]{32}$/.test(previewUrl)) {
        throw Error('年报信息已变化，请刷新后重试。');
      }
      job.url = previewUrl;
      job.noMatch = params.includeCommands && !summary.commands;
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
  return { reset };
}
