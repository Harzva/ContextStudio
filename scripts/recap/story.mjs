import {renderWrappedShareHtml} from '../../packages/cli/lib/wrapped-bridge.mjs';

export function socialCopy(d) {
  const n=i=>i.toLocaleString('zh-CN');
  const top=d.ranking?.[0];
  const caption=top ? '我今年最常用的「编程语言」，居然是「'+top.name+'」。\n短语榜里，有 '+n(top.count)+' 条输入命中了这句话。' :
    '最长的一场对话，光我就发了 '+n(d.longest)+' 条。';
  const question=top ? '换成你，排第一的会是哪句话？' : '今年你和 AI 做过最想留下的作品是什么？';
  const summary='在 '+d.year+' 年的本机记录里，我和 AI 聊了 '+n(d.sessions)+' 场，留下 '+n(d.total)+' 条输入。';
  const sound='打开声音听听，日历上每响一声，就是一起干过活的一天。';
  const data=n(d.days)+' 个活跃日 · '+n(d.sessions)+' 场对话 · '+n(d.total)+' 条输入';
  return [
    '朋友圈', summary+'\n\n'+caption+'\n\n'+question,
    '短视频',caption+'\n\n'+sound+'\n'+data+'\n\n#AI年度报告 #Codex #ClaudeCode #ContextStudio',
    '发给朋友','我用 ContextStudio 做了自己的 AI 年报。\n'+data+'\n'+question+'\nhttps://github.com/Harzva/ContextStudio#readme',
  ].join('\n\n')+'\n';
}

// Keep the bundled reader's six skins and data model. Route its copy action
// back to this repository, with the actual skin the visitor has selected.
export function storyHtml(report, {publicCase=false}={}) {
  const repo='https://github.com/Harzva/ContextStudio';
  const gallery='https://harzva.github.io/ContextStudio/';
  const year=report.year;
  const start='请用我本机 Codex（含归档）和 Claude Code 的输入生成 '+year+' 年度报告。下载 '+repo+' 主分支，在仓库根目录用 Node.js 22.13+ 运行\n';
  const end='\n只在本机统计我的原话，不上传会话。交付互动年报、四张分享图、文案和带声音的竖屏视频，检查后告诉我保存位置。';
  let html=renderWrappedShareHtml({report,theme:report.theme});
  html=html.replace(/<section class="page-width privacy-manifesto"[^>]*>[\s\S]*?<\/section>/,
      '<section class="page-width privacy-manifesto" aria-label="关于这份年报"><h2>这份年报怎么算？</h2>'+
      '<p class="section-intro">按本机日历汇总有记录的日期。短语榜使用固定词表，每条输入中同一个词最多计一次。只读年报包含选择分享的统计与项目短名，不提供原始对话。</p></section>')
    .replace(/<div class="hero-tools" aria-label="支持的来源">[\s\S]*?<\/div>/,
      '<div class="hero-tools" aria-label="本机采集"><span>Codex</span><span>Claude Code</span></div>')
    .replace(' · Context Wrapped">',' · ContextStudio">')
    .replace(' · Context Wrapped</title>',' · ContextStudio</title>')
    .replace(/<p>复制下面这段话，发给有本地文件权限的智能体。[^<]*<\/p>/,
      '<p>把下面的话交给本机的 Codex 或 Claude Code。切换皮肤，命令会一起更新。</p>')
    .replace(/<blockquote id="agent-request">[\s\S]*?<\/blockquote>/,
      '<blockquote id="agent-request">'+start+'node scripts/recap.mjs --local --year '+year+' --theme '+report.theme+end+'</blockquote>')
    .replace(/request\.textContent=request\.dataset\.original\+[^;]+;/,
      "request.textContent=request.dataset.original.replace(/--theme [a-z]+/, '--theme '+theme.id);")
    .replaceAll('https://github.com/Harzva/context-wrapped/releases/latest/download/context-wrapped.html',repo+'/releases/tag/v0.2.0-alpha.10')
    .replaceAll('https://github.com/Harzva/context-wrapped#本机使用',repo+'#readme')
    .replaceAll('https://github.com/Harzva/context-wrapped"',repo+'"')
    .replaceAll('href="https://harzva.online/context-wrapped/"','href="'+(publicCase?'./':gallery)+'"')
    .replace('<span>Context Wrapped</span>','<span>ContextStudio</span>')
    .replace('aria-label="Context Wrapped 首页"','aria-label="ContextStudio 首页"')
    .replace('>Context Wrapped</a>','>ContextStudio · Context Wrapped</a>')
    .replace('查看本机命令','查看生成指南')
    .replace('下载离线工具','下载离线包');
  if(!html.includes('--theme '+report.theme) || !html.includes('request.dataset.original.replace('))
    throw Error('Unexpected yearbook reader version');
  return html.replace(/[ \t]+$/gm,'');
}
