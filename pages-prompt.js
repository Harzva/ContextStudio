// The copied instructions run in a reader's local assistant. The website
// neither contacts GitHub on their behalf nor receives local report data.
(() => {
  'use strict';
  const themes = new Set(['toybox','swiss','aurora','dusk','celadon','paper']);
  function message(theme, standalone, usage, trends = false) {
    const skin = themes.has(theme) ? theme : 'toybox';
    const repo = standalone ? 'ai-2026' : 'ContextStudio';
    return [
      '把我自己的 2026 AI 年报发布到我的 GitHub Pages。'+
        (standalone ? '用我的独立作品仓库 ai-2026。' : 'Fork Harzva/ContextStudio 到我的账号，从我的 Fork 发布。'),
      '确认当前 GitHub 登录账号。用我指定的公开英文署名，未指定时用我的个人 GitHub 登录名。复用现有 GitHub 登录，不要求我粘贴令牌，不显示凭据。署名不符合工具规则时再问我。',
      '从 https://github.com/Harzva/ContextStudio 获取最新 main，用 Node.js 22.13 或更新版本，在仓库根目录按 docs/PAGES.md 操作。',
      '优先复用我已生成的 2026 单年 report.html。核对署名、年份和总数，不能用仓库里的 site/report.html 或他人样例。仅改署名、皮肤不重扫。'+
        '只有我没有成品时才运行 node scripts/recap.mjs --local --year 2026 --format report --hide-projects --theme '+skin+'。没有真实记录就停下说明原因。',
      '用真实路径、署名替换下列占位符，把公开版写进新目录。',
      'node scripts/pages.mjs --report "<我的报告路径>" --alias "<公开署名>" --theme '+skin+(usage?' --include-usage':'')+(trends?' --include-trends':''),
      usage ? '允许显示已有 Token 汇总、覆盖场次和可核对的分类。缺失用量不估算，不因缺少 Token 重新扫描。' :
        '公开版不带 Token 统计。完整报告留在本机。',
      trends ? '公开可核对的月度输入字数分布和固定词表短语统计，不放原话。没有就略过。' : '不附月度字数分布和短语统计。',
      '打开新目录的 index.html，核对署名、数据和手机排版，给我看预览和将公开的内容。逐日和分时统计会反映作息，公开提交有历史记录。',
      '我确认公开后，'+(standalone ?
        '在我的账号下新建公开仓库 ai-2026，用 main 根目录发布。' :
        '只 Fork 默认分支，已有同源 Fork 就复用。在自己的 Fork 上新建独立的无父提交 gh-pages 分支。不要改 main，不向上游提 PR。')+
        '如已用同名仓库、发布分支或站点，先核实归属和现有内容，不覆盖别人的文件，不强推。',
      '只提交新目录里的 index.html、report.html 和 .nojekyll。不要复制原报告，不上传日志、对话、项目、目录、配置、凭据、视频或其他文件。',
      '在我自己的仓库开启 GitHub Pages，选择 '+(standalone?'main':'gh-pages')+' 分支根目录。等构建成功，实际打开首页和报告，确认显示我的名字、数据及皮肤。',
      '给我验证过的公开链接（通常是 https://<登录名>.github.io/'+repo+'/report.html?theme='+skin+'，以 Pages 实际地址为准）。不投分享广场，不代发。'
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
    <div class="ph-actions">
      <button type="button" class="primary" data-host-copy>复制建站提示词</button>
      <button type="button" class="ph-link" data-host-preview>查看提示词</button>
      <a class="ph-link" href="https://github.com/Harzva/ContextStudio/blob/main/docs/PAGES.md" target="_blank" rel="noopener">建站指南 ↗</a>
    </div>`;
    const standalone = () => element.querySelector('input[value=standalone]').checked;
    const value = () => message(getSkin(),standalone(),element.querySelector('[value=usage]').checked,element.querySelector('[value=trends]').checked);
    function explain() {
      element.querySelector('.ph-address').textContent = '示例地址　your-name.github.io/'+(standalone()?'ai-2026':'ContextStudio')+'/';
    }
    element.onchange=explain;
    element.querySelector('[data-host-copy]').onclick=()=>copy(value());
    element.querySelector('[data-host-preview]').onclick=()=>view(value(),'发布到我的 GitHub Pages');
    explain();
  }
  globalThis.ContextStudioPages = Object.freeze({message,picker});
})();
