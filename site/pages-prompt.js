// The copied instructions run in a reader's local assistant. The website
// neither contacts GitHub on their behalf nor receives local report data.
(() => {
  'use strict';
  const themes = new Set(['toybox','swiss','aurora','dusk','celadon','paper']);
  function multi(theme) {
    const skin=themes.has(theme)?theme:'toybox';
    return [
      "把我自己的几台电脑合成一份 2026 AI 年报。已有成品和私人目录请接着用。",
      "从 https://github.com/Harzva/ContextStudio 取最新 main，在根目录用 Node.js 22.13+，先运行 node scripts/resume.mjs --year 2026。",
      "按 docs/MULTI-DEVICE.md 操作。优先使用我指定的私人父目录，未指定时用我主目录下的 ContextStudio-sync。把占位符换成实际路径。",
      "如果只需合并已同步的设备包，运行下面这条，别再读取本机对话。",
      "node scripts/recap.mjs --devices \"<私人父目录>\" --year 2026 --theme toybox",
      "如果要加入或更新当前电脑，运行下面这条，会同时生成汇总。设备名默认自动取，也可加 --device \"昵称\"。",
      "node scripts/recap.mjs --local --devices \"<私人父目录>\" --year 2026 --theme toybox",
      "第一台会创建 ContextStudio-private-2026。后续电脑先接收同一个文件夹，再运行。不要在每台独立建组。",
      "核对设备清单、去重前后条数和活跃天数，打开 site/index.html 和每台独立网页，告诉我保存位置。",
      "保留已有视频。不要相加旧网页的数字，不上传私人目录、密钥、原话或日志，不代发。"
    ].join('\n').replaceAll('--theme toybox','--theme '+skin);
  }
  function message(theme, standalone, usage, trends = false, video = false) {
    const skin=themes.has(theme)?theme:'toybox';
    const repo=standalone?'ai-2026':'ContextStudio';
    const flags=' --alias "<公开署名>" --theme '+skin+(usage?' --include-usage':'')+(trends?' --include-trends':'');
    return [
      '把我自己的 2026 AI 年报接着做到 GitHub Pages。先核对我已有的成品和仓库。'+
        (standalone?'新建时用我的独立作品仓库 ai-2026。':'新建时只 Fork Harzva/ContextStudio 的默认分支到我的账号。'),
      '复用当前 GitHub 登录，用我指定的英文署名或我的个人 GitHub 登录名。不索要或回显令牌。',
      '从 https://github.com/Harzva/ContextStudio 获取最新 main，用 Node.js 22.13+ 在根目录按 docs/PAGES.md 操作。先运行 node scripts/resume.mjs --year 2026，也核对我提供的成品目录。',
      '优先复用我的 report.html、已汇总的设备包或成片。核对年份、归属、条数，不能用仓库里的 site/report.html 或他人样例。改署名、皮肤或关联仓库不重扫。只有 motion.html 就先用原片导出。',
      '按实际成品选择下列一条命令。替换路径和署名。单页用',
      'node scripts/pages.mjs --report "<我的报告路径>"'+flags,
      '有同一组已同步的私人目录且要多机站点时用',
      'node scripts/pages.mjs --devices "<私人父目录>" --year 2026'+flags,
      video?'有成片时在对应命令末尾加 --video "<已核对的视频路径>"。只有视频就按下一条命令生成播放页。':
        '不默认公开视频。只有视频时按下一条命令先在本机做播放页供我看，不要因此重扫。需要公开成片时只确认这一次。',
      'node scripts/pages.mjs --video "<我的成片路径>" --year 2026 --alias "<公开署名>"',
      '没有可用年报、私人包或视频，且我需要网页时，才运行 node scripts/recap.mjs --local --year 2026 --format report --hide-projects --theme '+skin+'。没有数据就停止。',
      (usage?'网页可附可核对的 Token 统计。':'网页不公开 Token。')+
        (trends?'附上字数分布与固定词表统计。':'不附字数和短语统计。')+'视频原样复制，需检查画面、声音和元数据。给我看预览和公开文件清单。',
      '先核对本人已有年报仓库和 Pages 地址。同一站点就在原发布分支增量更新，复用网址，不重复建仓。遇到多个候选、同名无关项目或归属不明时停下来问我，不强推。'+
        (standalone?'没有时建独立仓库 ai-2026，选择 main 分支根目录。':'没有时复用同源 Fork 或新建 Fork，首次才建独立无父提交的 gh-pages 分支，选择 gh-pages 分支根目录。不要改源码 main。'),
      '我确认公开范围后，普通单机网页只提交新目录里的 index.html、report.html 和 .nojekyll。多机用 index.html、device-*.html、.nojekyll。明确选了视频才带上生成的 year.mp4 或 year.webm 和相应播放页。只用这一份仓库。绝不提交私人目录、group.key、设备包、日志、原始 HTML 或配置。',
      '开启或复用 Pages。等构建完成，实际打开站点和各页面，检查手机布局及选定的视频，给我仓库和可访问的链接。单页常见地址 https://<登录名>.github.io/'+repo+'/report.html?theme='+skin+'，以实际地址为准。不向上游提 PR，不代发。'
    ].join('\n');
  }

  function picker(element, getSkin, copy, view) {
    const id = element.id;
    element.innerHTML = `<fieldset class="ph-options"><legend>选择个人站的仓库</legend>
      <label><input type="radio" name="${id}-repo" value="fork" checked>Fork 项目</label>
      <label><input type="radio" name="${id}-repo" value="standalone">只建作品仓库</label>
    </fieldset>
    <div class="ph-address"></div>
    <label class="ph-usage"><input type="checkbox" value="usage">附上 Token 用量和覆盖场次</label>
    <label class="ph-usage"><input type="checkbox" value="trends">附上月度字数和固定短语榜</label>
    <label class="ph-usage"><input type="checkbox" value="film">附上我已导出的视频</label>
    <div class="ph-actions">
      <button type="button" class="primary" data-host-copy>复制建站提示词</button>
      <button type="button" class="ph-link" data-host-preview>查看提示词</button>
      <a class="ph-link" href="https://github.com/Harzva/ContextStudio/blob/main/docs/PAGES.md" target="_blank" rel="noopener">建站指南 ↗</a>
    </div>`;
    const standalone = () => element.querySelector('input[value=standalone]').checked;
    const value = () => message(getSkin(),standalone(),element.querySelector('[value=usage]').checked,element.querySelector('[value=trends]').checked,element.querySelector('[value=film]').checked);
    function explain() {
      element.querySelector('.ph-address').textContent = '示例地址　your-name.github.io/'+(standalone()?'ai-2026':'ContextStudio')+'/';
    }
    element.onchange=explain;
    element.querySelector('[data-host-copy]').onclick=()=>copy(value());
    element.querySelector('[data-host-preview]').onclick=()=>view(value(),'发布到我的 GitHub Pages');
    explain();
  }
  globalThis.ContextStudioPages = Object.freeze({message,multi,picker});
})();
