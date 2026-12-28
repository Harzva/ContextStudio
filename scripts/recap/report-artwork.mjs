// Use the fixed, verified movie download, never artwork from an imported
// report. Personal Pages and gallery exports rebuild without these images.
import {readFileSync} from 'node:fs';
import {automaticIconNames} from '../../packages/cli/lib/movie-artwork.mjs';

export function withMarkNotices(html) {
  const notices=['lobe-icons','kimi-code','bot-studio'].map(id =>
    readFileSync(new URL('../../packages/cli/lib/motion/vendor/'+id+'.LICENSE',import.meta.url),'utf8')
  ).join('\n').replace(/--!?>/g,'-- >');
  return html.replace('</body>',()=> '<!-- Product artwork · brand marks belong to their respective owners.\n'+notices+'\n-->\n</body>');
}

export function withMovieMarks(html, report, verified) {
  if (!report.insights?.promptTrend || !verified?.size) return html;
  const marks=[];
  for(const {name} of report.insights.promptTrend.series.slice(1)){
    if(!automaticIconNames.includes(name)) continue;
    const url=verified.get(name);
    if(typeof url!=='string'||url.length>100000||!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(url)) continue;
    marks.push('<img data-name="'+name+'" src="'+url+'" alt="">');
  }
  if(!marks.length) return html;
  return withMarkNotices(html.replace('<template class="pt-art"></template>',()=>'<template class="pt-art">'+marks.join('')+'</template>'));
}
