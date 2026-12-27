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
    '短视频',caption+'\n\n'+sound+'\n'+data+'\n\n#AI年度报告 #智能体 #ContextStudio',
    '发给朋友','我用 ContextStudio 做了自己的 AI 年报。\n'+data+'\n'+question+'\nhttps://github.com/Harzva/ContextStudio#readme',
  ].join('\n\n')+'\n';
}

export function storyHtml(report, {publicCase=false}={}) {
  const html=renderWrappedShareHtml({report,theme:report.theme,publicCase});
  if(!html.includes('--theme '+report.theme) || !html.includes('request.dataset.original.replace('))
    throw Error('Unexpected yearbook reader version');
  return html;
}
