#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {homedir,tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {mkdir,mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import {deviceYear} from '../packages/cli/lib/annual-devices.mjs';
import {DeviceError} from '../packages/cli/lib/device-files.mjs';
import {Studio} from '../packages/cli/lib/studio.mjs';
import {collectLocalYears,listAnnualSources,localReport} from '../packages/cli/lib/local-annual.mjs';
import {movieMusic,validMusic} from '../packages/cli/web/movie-plan.js';
import {buildMovieData,generateMovie} from '../packages/cli/lib/annual-movie.mjs';
import {buildWrappedReport,ALLOWED_THEME_IDS} from '../packages/cli/lib/wrapped-bridge.mjs';
import {projectEntry,saveSubmission,validAlias} from './recap/gallery.mjs';
import {shareCards,shareCardSvg} from './recap/cards.mjs';
import {kernelFor} from './recap/kernel.mjs';
import {render} from './recap/render.mjs';
import {addMp4} from './recap/mp4.mjs';
import {loadMovieArtwork} from '../packages/cli/lib/movie-artwork.mjs';
import {withMovieMarks} from './recap/report-artwork.mjs';
import {socialCopy,storyHtml} from './recap/story.mjs';

const help = [
  'ContextStudio · 我的 AI 年报',
  '已有成品先盘点：node scripts/resume.mjs --year 2026',
  '多机只汇总：node scripts/recap.mjs --devices "<私人父目录>" --year 2026',
  'node scripts/recap.mjs --local --year 2026 --theme toybox',
  '  --local        自动汇总本机可用的智能体记录，按输入时间分年。无需导入。',
  '  --devices DIR  私人多机目录。加 --local 采集本机并汇总，不加只合并已同步的设备包。默认生成网页。',
  '  --device NAME  多机采集的设备昵称，默认按操作系统命名。不会读取计算机名。',
  '  --list-sources  仅查看支持的工具和记录位置是否存在，不读会话正文。',
  '  --sources IDS  搭配 --local 或 --list-sources，例如 --sources codex,kimi,opencode。',
  '  --source DIR   只处理指定的 Codex 或 Claude Code 记录目录。可重复，替代自动发现。',
  '  --metadata     仅 Codex 与 Claude Code 的元数据。跨年缺少逐条时间的输入会跳过，不统计短语。',
  '  --theme ID     HTML 皮肤 '+ALLOWED_THEME_IDS.join(', '),
  '  --music ID     '+Object.entries(movieMusic).map(([id,x])=>id+'（'+x.title+'）').join('、')+'、none（只保留音效）',
  '  --format MODE  all（默认）、images、copy、motion、report',
  '  --gallery ID   为分享广场另存本机预览和汇总 JSON。用公开英文署名，搭配 report 或 all，不上传。',
  '  --name NAME    自选署名，默认不使用系统用户名。',
  '  --hide-projects  隐藏年报和短片中的工程名。',
  '  --no-auto-icons  不获取或使用自动匹配图标。默认生成视频时从公开来源获取固定图集并在本机匹配。',
  '  --out DIR      在此目录中新建独立输出文件夹，默认为下载目录。',
  '  --offline ZIP  使用与仓库内置文件校验值相同的内核来源包，并关闭自动图标。',
].join('\n');

let stage='检查参数';
async function main(){
  const {values:v}=parseArgs({options:{
    devices:{type:'string'},device:{type:'string'},
    local:{type:'boolean'},'list-sources':{type:'boolean'},sources:{type:'string'},source:{type:'string',multiple:true},offline:{type:'string'},
    year:{type:'string'},theme:{type:'string',default:'toybox'},music:{type:'string',default:'starlight'},format:{type:'string'},
    gallery:{type:'string'},name:{type:'string'},'hide-projects':{type:'boolean'},metadata:{type:'boolean'},
    'no-auto-icons':{type:'boolean'},out:{type:'string'},help:{type:'boolean',short:'h'}
  }});
  if(v.help){console.log(help);return;}
  const multi=v.devices!==undefined;
  v.format??=multi?'report':'all';
  if(multi){
    if(v.source||v.metadata||v['list-sources']||!v.local&&(v.device!==undefined||v.sources!==undefined))
      throw new DeviceError('--devices 只能搭配本机采集或单独汇总。筛选来源或命名设备时请加 --local。');
  }else if(v.device!==undefined)throw new DeviceError('--device 请与 --local --devices 私人目录 一起使用。');
  if(v.source && (v.local || v.sources!==undefined || v['list-sources'])) throw Error('Incompatible sources');
  if(v.gallery!==undefined){
    stage='检查 --gallery，需填写公开英文署名，搭配 --format report 或 all';
    if(!validAlias(v.gallery)||v['list-sources']||!['report','all'].includes(v.format))throw Error('Invalid gallery option');
    stage='检查参数';
  }
  const scope={sources:v.sources,metadata:!!v.metadata};
  if(v['list-sources']){
    for(const row of listAnnualSources(scope)) console.log(row.id+' · '+row.name+' · '+(row.available?'发现记录位置':'未发现记录位置'));
    return;
  }
  if(!multi && !v.local && !v.source?.length){
    if(v.sources!==undefined)throw Error('Expected --local');
    console.log(help);return;
  }
  const year=Number(v.year||new Date().getFullYear());
  if(!Number.isInteger(year)||year<2000||year>2099 || !ALLOWED_THEME_IDS.includes(v.theme) || !validMusic(v.music) ||
    !['images','motion','copy','report','all'].includes(v.format)) throw Error('Invalid options');
  const want=key=>v.format==='all'||v.format===key;
  const content=!v.metadata;
  const includeProjects=!multi&&!v['hide-projects'];
  stage='检查记录范围，请用 --list-sources 查看可用名称';
  const roots=v.source ? [...new Set(await Promise.all(v.source.map(p=>realpath(resolve(p)))))] : null;
  const temp=await mkdtemp(join(tmpdir(),'contextstudio-annual-'));
  try {
    let source,book;
    if(multi){
      stage='核对各机统计';
      let kernel;
      const result=await deviceYear({directory:v.devices,year,local:!!v.local,device:v.device,sources:v.sources,
        getKernel:()=>kernel??=kernelFor(temp,v.offline),onProgress:name=>console.log('正在本机统计 '+name+'…')});
      book=result.book;
      source=book.combined;
      const {removedInputs,removedSessions,removedDays}=book.compare;
      for(const row of result.coverage){
        if(row.warnings)console.warn(row.name+' 部分记录读取异常。');
        if(row.undated)console.warn(row.name+' 跳过 '+row.undated+' 条未定年输入。');
      }
      if(result.localId)console.log('已写入本机设备包 '+result.localId+'.csdevice。只在自己的设备间同步整个 ContextStudio-private-'+year+' 文件夹，切勿公开。');
      console.log(year+' 年 · '+book.timeZone+' · '+book.devices.length+' 台设备 · '+source.sessions.userInputs+' 条输入 · '+source.sessions.n+' 场对话 · '+source.daily.filter(Boolean).length+' 个活跃日');
      console.log('合并重复输入 '+removedInputs+' 条、会话 '+removedSessions+' 场、活跃日 '+removedDays+' 天。');
    }else if(roots){
      // Explicit directories are a hard boundary. Do not auto-discover any
      // other account, application or database when --source is present.
      stage='载入本机采集器';
      const home=join(temp,'index');
      const studio=new Studio({home,kernel:await kernelFor(temp,v.offline)});
      stage='读取指定目录';
      for(const root of roots) await studio.add(root,{content});
      await studio.scan();
      source=await studio.report({year,annual:true,includeCommands:content});
      await rm(home,{recursive:true,force:true,maxRetries:4});
    }else{
      const found=listAnnualSources(scope).filter(r=>r.available);
      if(!found.length){
        console.error('未找到可读取的记录位置。运行 --list-sources 查看支持的工具。');
        process.exitCode=2;return;
      }
      const needsKernel=found.some(row=>row.id==='codex'||row.id==='claude');
      stage='载入核验过的本机采集器，请检查平台和离线包';
      const kernel=needsKernel || v.offline ? await kernelFor(temp,v.offline) : undefined;
      stage='统计本机记录';
      const scan=await collectLocalYears({...scope,getKernel:()=>kernel,
        onProgress:name=>console.log('正在本机统计 '+name+'…')});
      source=localReport(scan,year);
      for(const row of scan.coverage){
        if(row.warnings) console.warn(row.name+' 部分记录未能读取，请检查本机文件权限或版本。');
        if(row.undated) console.warn(row.name+' 有 '+row.undated+' 条输入无法确定年份，已跳过。');
      }
      if(source.sources.length) console.log(year+' 年 · '+source.sources.length+' 种智能体 · '+
        source.sources.map(row=>row.source+' '+row.userInputs).join('，'));
    }
    if(!source.sessions?.userInputs){
      console.error(year+' 年没有可统计的输入。请检查年份和目录，未使用示例数据。');
      process.exitCode=2;return;
    }
    const options={year,theme:v.theme,name:v.name,includeProjects,
      includeCommands:content && source.commandInputs>0,preset:'highlights'};
    const stem='ContextStudio-'+year+'-';
    const parent=resolve(v.out||join(homedir(),'Downloads'));
    stage='创建本机输出目录';
    await mkdir(parent,{recursive:true,mode:0o700});
    const out=await mkdtemp(join(parent,stem));
    const save=(file,body)=>writeFile(join(out,file),body,{flag:'wx',mode:0o600});
    const autoIcons=!v['no-auto-icons'] && !v.offline && process.env.CONTEXTSTUDIO_NO_AUTO_ICONS!=='1';
    let marks;
    const artwork=()=>marks??=loadMovieArtwork().catch(()=>new Map());
    if(want('motion')&&autoIcons) console.log('正在匹配排行图标。缺少缓存时从公开来源获取固定图集，统计留在本机。');
    stage='生成年报';
    if(want('report')){
      if(book){
        const {renderDeviceBook}=await import('../packages/cli/lib/device-book.mjs');
        const site=join(out,'site');
        await mkdir(site,{mode:0o700});
        for(const [file,html] of renderDeviceBook(book,options)){
          await save(join('site',file),html);
        }
        await save(join('site','.nojekyll'),'');
        console.log('打开 site/index.html 对比各机。report.html 是单页汇总。发布前可用 scripts/pages.mjs 另存精简公开版。');
      }
      const report=buildWrappedReport(includeProjects?source:{...source,projects:[]},options);
      const page=storyHtml(report);
      const showMarks=want('motion')&&autoIcons&&report.insights?.promptTrend?.series?.length>1;
      await save('report.html',showMarks?withMovieMarks(page,report,await artwork()):page);
      const usage=report.insights?.tokenUsage;
      if(usage)console.log('已记录 '+usage.tokens.toLocaleString('zh-CN')+' Token，覆盖 '+usage.tokenSessions+' / '+report.sessions+' 场对话。');
      if(v.gallery){
        stage='检查逐日统计并生成广场预览';
        const json=await saveSubmission(out,projectEntry(report,v.gallery,v.theme));
        console.log('本机预览 preview.html。投稿只需 '+json+'，尚未上传。');
      }
    }
    let movie=null;
    const cards={};
    if(!['report'].includes(v.format)){
      stage='整理分享素材';
      const data=buildMovieData(source,options);
      if(want('copy'))await save('captions.txt',socialCopy(data));
      if(want('images')){
        for(const [id,card] of Object.entries(shareCards)){
          cards[card.slug]=shareCardSvg(data,id);
          await save(card.slug+'.svg',cards[card.slug]);
        }
      }
      if(want('motion')){
        stage='准备年度短片';
        const result=await generateMovie(source,{...options,autoIcons,music:v.music},artwork);
        console.log(v.music==='none'?'只保留音效':'配乐《'+movieMusic[v.music].title+'》 · 打开 motion.html 可以换曲。');
        movie=result.html;
        const {automatic,missing}=result.summary.artwork;
        if(automatic) console.log('已自动匹配 '+automatic+' 枚图标。');
        if(missing) console.log(missing+' 枚图标暂不可用，已保留名称和数据。');
        await save('motion.html',movie);
      }
    }
    if(movie||Object.keys(cards).length){
      stage='本机浏览器导出';
      console.log('正在本机导出，请保持终端打开。');
      const ok=await render({movie,cards,dir:temp,out}).catch(()=>false);
      if(ok && movie){
        stage='检查有声视频';
        const exported=await addMp4(out,temp);
        if(exported==='converted') console.log('已用本机 FFmpeg 另存有声 MP4，并保留原始 WebM。');
        if(exported==='webm') console.log('已生成有声 WebM。若需 MP4，可用支持 H.264 和 AAC 的浏览器或带 libx264 和 AAC 的 FFmpeg。');
      }
      if(!ok) {
        console.warn('浏览器导出未完成。'+(movie?'用桌面 Chrome 或 Edge 打开 motion.html 并点「导出有声视频」。':'')+
          (Object.keys(cards).length?'已保留 SVG 图片。':'')+'也可设置 CONTEXTSTUDIO_CHROME 后重试。');
        process.exitCode=3;
      }
    }
    console.log('输出目录 '+out);
  }finally{
    await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:250});
  }
}
main().catch(error=>{
  if(error instanceof DeviceError){console.error(error.message);process.exitCode=1;return;}
  // Native diagnostics and error objects may contain paths or conversation text.
  console.error('未完成。当前步骤「'+stage+'」。可运行 node scripts/recap.mjs --help 查看用法。');
  process.exitCode=1;
});
