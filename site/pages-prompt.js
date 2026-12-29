// Shared by the homepage and the template gallery. Preferences describe a
// possible future site, never consent to publish or a request to contact GitHub.
(() => {
  'use strict';
  const skins = new Set(['toybox', 'swiss', 'aurora', 'dusk', 'celadon', 'paper']);
  const tracks = new Set(['starlight', 'stroll', 'night', 'none']);
  const tasks = {
    all: '导出互动年报、四张分享图、三份配文和带配乐与日历音效的竖屏视频。',
    report: '只做互动年报 report.html，核对署名、年份和总数。',
    motion: '只做带配乐与日历音效的竖屏视频和可重剪的 motion.html，按实际记录展示智能体和短指令榜。',
    images: '导出海报、方图、横版封面和热力年历的 PNG 与 SVG。',
    copy: '用我的数据写三份配文，分别给朋友圈、短视频和私聊。'
  };
  const previews = { poster: '竖版海报', card: '方形卡片', banner: '横版封面', calendar: '年历' };

  function offer({ standalone, usage, trends, film }, kind) {
    const extra = kind === 'motion' ? [] : [usage && 'Token 用量与覆盖场次（--include-usage）',
      trends && '月度字数和固定短语榜（--include-trends）'].filter(Boolean);
    const scope = kind === 'motion' ? '先说明公开视频会保留画面、声音和元数据。' :
      (film ? '建议附上原片，说明视频会原样公开。' : '默认只公开脱敏网页，可选附上原片。只有视频就说明原片会公开，提供播放页。');
    return [
      '先给我看成品和保存位置。没有可分享的网页或视频就到此为止。',
      scope + '列出拟公开内容，只问一次「要把这份年报部署到你自己的 GitHub Pages 吗？」',
      ...(kind === 'motion' ? [] : [
        '有年报时，同一次让我选是否加入微信小程序「小模书」、展示哪几份、是否附上我指定的 MP4。只同意发网页，不代表同意收录或公开视频。'
      ]),
      '等我明确同意，再检查 GitHub 登录和仓库。拒绝或未回复就留在本机，不建仓、不上传。',
      '同意后才按 docs/PAGES.md 处理。普通网页用 scripts/pages.mjs 打包。沿用我的年报仓库和网址，没有才' +
        (standalone ? '新建 ai-2026，用 main 发布。' : '用自己的 ContextStudio Fork 和 gh-pages 分支。') +
        (extra.length ? '普通网页经我同意可附上' + extra.join('、') + '。' : ''),
      ...(kind === 'motion' ? [] : [
        '选择小模书或只发部分设备时，先核对支持的年份，按 docs/XIAOMOSHU.md 用 scripts/xiaomoshu.mjs（离线版 contextstudio xiaomoshu）导出。多机先按年报 ID 匹配，保留改名后的选择。仅同意收录才加 --listed，选定并同意公开原片才加 --video。'
      ]),
      '只发布我同意的文件，验证后给我仓库和网页链接。' +
        (kind === 'motion' ? '' : '若申请了收录，另外核实小模书里的展示状态。')
    ];
  }

  function message(options = {}) {
    const { kind = 'all', music, image } = options;
    const theme = skins.has(options.theme) ? options.theme : 'toybox';
    const devices = kind === 'devices';
    const format = Object.hasOwn(tasks, kind) ? kind : 'all';
    const video = !devices && (format === 'all' || format === 'motion');
    const track = video && tracks.has(music) ? music : 'starlight';
    const flag = (format === 'all' ? '' : ' --format ' + format) + (track === 'starlight' ? '' : ' --music ' + track);
    const output = (track === 'none' ? tasks[format].replace('带配乐与日历音效', '带日历音效、不加配乐') : tasks[format]) +
      (format === 'images' && Object.hasOwn(previews, image) ? '先给我看' + previews[image] + '。' : '');
    const lines = [
      '用我的真实记录做一份 2026 AI 年报。已有的接着做，只补缺项，保留原件。',
      '使用 ContextStudio 主分支 https://github.com/Harzva/ContextStudio',
      '在仓库根目录用 Node.js 22.13+ 先运行',
      'node scripts/resume.mjs --year 2026',
      '如果我指定了成品目录，用 --dir 查那里。核对年份和归属。' +
        (video ? '已有视频直接用，只有可信的 motion.html 就从它导出。' : '')
    ];
    if (devices) {
      lines.push(
        '合并我自己的几台电脑。按 docs/MULTI-DEVICE.md 操作，把下面的私人父目录换成我指定的目录，默认用主目录下的 ContextStudio-sync。',
        '只汇总已同步的设备包时用',
        'node scripts/recap.mjs --devices "<私人父目录>" --year 2026 --theme ' + theme,
        '加入或更新本机时才用',
        'node scripts/recap.mjs --local --devices "<私人父目录>" --year 2026 --theme ' + theme,
        '第一台建组。下一台先接收同一个文件夹 ContextStudio-private-2026，不单独建组。核对设备和去重结果，预览汇总与各机网页。'
      );
    } else {
      lines.push(
        output,
        '已有多机包按 docs/MULTI-DEVICE.md 汇总。' +
          (format === 'all' ? '只补缺项时，在下面命令后加 --format report、images、copy 或 motion。全新生成时直接运行' : '需要生成时运行'),
        'node scripts/recap.mjs --local --year 2026 --theme ' + theme + flag
      );
    }
    lines.push('没有数据就说明原因，不虚构，不套用示例。原话只在本机统计，不上传日志、密钥或私人设备包。');
    if (devices || video || format === 'report') {
      lines.push(...offer(options, kind));
    } else {
      lines.push('检查成品后告诉我保存位置，不代发。');
    }
    return lines.join('\n');
  }

  function picker(element, getPrompt, copy, view, { collapseActions = false } = {}) {
    element.innerHTML = `<details class="ph-prefs">
      <summary>发布偏好（可选）</summary>
      <fieldset class="ph-options"><legend>首次建站时使用</legend>
        <label><input type="radio" name="ph-repo" value="fork" checked>Fork 项目</label>
        <label><input type="radio" name="ph-repo" value="standalone">只建作品仓库</label>
      </fieldset>
      <div class="ph-address"></div>
      <label class="ph-usage"><input type="checkbox" value="film">网页附上视频原片</label>
      <label class="ph-usage"><input type="checkbox" value="usage">附上 Token 用量和覆盖场次</label>
      <label class="ph-usage"><input type="checkbox" value="trends">附上月度字数和固定短语榜</label>
    </details>
    <div class="ph-actions">
      <button type="button" class="primary" data-host-copy>复制年报提示词</button>
      <button type="button" class="ph-link" data-host-preview>查看提示词</button>
      <a class="ph-link" href="https://github.com/Harzva/ContextStudio/blob/main/docs/PAGES.md" target="_blank" rel="noopener">发布指南 ↗</a>
    </div>`;
    // The gallery already has a primary copy action next to the skin selector.
    if (collapseActions) {
      element.querySelector('details').append(element.querySelector('.ph-actions'));
      element.querySelector('[data-host-copy]').textContent = '按所选偏好复制';
    }
    const read = () => {
      const checked = key => element.querySelector('input[value=' + key + ']').checked;
      return { standalone: checked('standalone'), usage: checked('usage'), trends: checked('trends'), film: checked('film') };
    };
    function explain() {
      const {standalone, usage, trends, film} = read();
      const names = [standalone && '作品仓库', film && '视频', usage && 'Token', trends && '月度分布'].filter(Boolean);
      element.querySelector('summary').textContent = '发布偏好' + (names.length > 1 ? ' · 已选 ' + names.length + ' 项' : names.length ? ' · ' + names[0] : '（可选）');
      element.querySelector('.ph-address').textContent = '示例地址　your-name.github.io/' + (standalone ? 'ai-2026' : 'ContextStudio') + '/';
    }
    element.addEventListener('change', explain);
    element.querySelector('[data-host-copy]').onclick = () => copy(getPrompt());
    element.querySelector('[data-host-preview]').onclick = () => view(getPrompt(), '年报提示词');
    explain();
    return { read, reset() {
      for (const input of element.querySelectorAll('input')) input.checked = input.defaultChecked;
      element.querySelector('details').open = false;
      explain();
    }};
  }
  globalThis.ContextStudioPrompt = Object.freeze({ message, picker });
})();
