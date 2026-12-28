import http from 'node:http';
import cliPackage from '../package.json' with { type: 'json' };
import {randomBytes} from 'node:crypto';
import fs from 'node:fs/promises';
import {loadMovieLibrary,updateMovieLibrary} from './movie-library.mjs';
import {candidateSources} from './studio.mjs';
import {automaticIconNames} from './movie-artwork.mjs';
import {generateMovie,wrappedMovieSource,movieProjectRows} from './annual-movie.mjs';
import {annualScan} from './workbench-annual.mjs';
import {reportYear} from './annual-report.mjs';
import {getWrappedMeta,buildWrappedReport,renderWrappedShareHtml,mapSourceToTool} from './wrapped-bridge.mjs';
const files=Object.freeze({'/':['index.html','text/html; charset=utf-8'],'/movie-editor.js':['movie-editor.js','text/javascript; charset=utf-8'],'/movie-plan.js':['movie-plan.js','text/javascript; charset=utf-8'],'/movie-editor.css':['movie-editor.css','text/css; charset=utf-8'],'/annual-movie.js':['annual-movie.js','text/javascript; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/galaxy-engine.js':['galaxy-engine.js','text/javascript; charset=utf-8'],'/galaxy-view.js':['galaxy-view.js','text/javascript; charset=utf-8']});
export const STATIC_FILES=files;
export async function serve(studio,{port=0,embedder,wrappedDir,autoIcons=true,annualHome}={}){
  if(!Number.isSafeInteger(port)||port<0||port>65535)throw Error('Invalid port');
  const token=randomBytes(32).toString('hex');
  const wrappedPreviews=new Map();
  const local=annualScan(annualHome);
  const decorate=result=>({...result,
    movieProjects:movieProjectRows(result.projects,result.sessions?.userInputs),
    movieAgents:(result.sources??[]).map(row=>mapSourceToTool(row.source))
  });
  const purgeLocalPreviews=()=>{
    for(const [pid,item] of wrappedPreviews) if(item.localId) wrappedPreviews.delete(pid);
  };
  const allowArtwork=autoIcons && process.env.CONTEXTSTUDIO_NO_AUTO_ICONS!=='1';
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
    const addr=server.address();
    if(!addr||typeof addr==='string'){send(503,{error:'Server unavailable'});return;}
    const host='127.0.0.1:'+addr.port;
    if(req.headers.host!==host||(req.headers.origin&&req.headers.origin!=='http://'+host)){send(403,{error:'Invalid origin'});return;}
    let url;
    try{
      if(typeof req.url!=='string'||!req.url.startsWith('/')||req.url.startsWith('//')){send(400,{error:'Invalid URL'});return;}
      url=new URL(req.url,'http://'+host);
    }catch{send(400,{error:'Invalid URL'});return;}
    try{
      if(req.method==='GET'&&url.pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}
      if(['GET','HEAD'].includes(req.method)&&url.pathname.startsWith('/api/wrapped/preview/')){
        const pid=url.pathname.slice('/api/wrapped/preview/'.length);
        const item=/^[a-f0-9]{32}$/.test(pid)?wrappedPreviews.get(pid):null;
        if(!item||item.stamp!==await studio.previewStamp()||(item.localId&&!local.valid(item.localId,item.stamp))){
          wrappedPreviews.delete(pid);
          send(404,{error:'Not found'});return;
        }
        res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'nonce-"+item.nonce+"'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'none'");
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(req.method==='HEAD'?undefined:item.html);return;
      }
      if(req.method==='GET'&&Object.hasOwn(files,url.pathname)){
        const [f,type]=files[url.pathname];
        try{
          const data=await fs.readFile(new URL('../web/'+f,import.meta.url));
          const body=f==='index.html'
            ? data.toString('utf8').replace('<!--studio-version-->', 'v'+encodeURIComponent(cliPackage.version))
            : data;
          res.writeHead(200,{'Content-Type':type});res.end(body);
        }
        catch(e){if(e&&e.code==='ENOENT'){send(404,{error:'Not found'});return;}throw e;}
        return;
      }
      if(!url.pathname.startsWith('/api/')){send(404,{error:'Not found'});return;}
      if(req.headers.authorization!=='Bearer '+token){send(401,{error:'Open the private workbench URL printed by contextstudio serve'});return;}
      let data={};
      if(req.method==='POST'){
        if(!String(req.headers['content-type']).startsWith('application/json')){send(415,{error:'JSON required'});return;}
        const chunks=[];let n=0;
        for await(const c of req){n+=c.length;if(n>(url.pathname==='/api/provider/import'?8*1024*1024:url.pathname==='/api/wrapped/movie'?8*1024*1024:url.pathname==='/api/wrapped/movie-icons'?4*1024*1024:65536)){send(413,{error:'Request too large'});return;}chunks.push(c);}
        data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Expected JSON object');
      }
      let result;
      switch(req.method+' '+url.pathname){
        case 'GET /api/status':result=await studio.status();break;
        case 'GET /api/candidates':result=await candidateSources();break;
        case 'GET /api/report':{
          const annual=url.searchParams.get('annual')==='1';
          result=await studio.report({year:url.searchParams.get('year')??undefined,annual});
          if(annual) result=decorate(result);
          break;
        }
        case 'POST /api/wrapped/local':{
          if (!data || Array.isArray(data) || typeof data!=='object' || Object.keys(data).length) throw Error('自动汇总只读取本机默认位置。');
          purgeLocalPreviews();
          result=local.start(await studio.previewStamp());
          break;
        }
        case 'POST /api/wrapped/local-status':{
          result=local.status(data.localId,await studio.previewStamp(),reportYear(data.year));
          if (!result.pending) result=decorate(result);
          break;
        }
        case 'POST /api/wrapped/local-clear':{
          local.stop(data.localId,await studio.previewStamp());
          purgeLocalPreviews();
          result={ok:true};
          break;
        }
        case 'GET /api/wrapped/meta':result={...getWrappedMeta({wrappedDir}),automaticIcons:allowArtwork?automaticIconNames:[]};break;
        case 'GET /api/wrapped/movie-icons':result=await loadMovieLibrary(studio);break;
        case 'POST /api/wrapped/movie-icons':result=await updateMovieLibrary(studio,data);break;
        case 'POST /api/wrapped/movie':{
          const year=reportYear(data.year);
          const {name,includeCommands=false,includeInsights=false,includeProjects=false,music,preset,scenes,images,labels,icons,wrapped}=data;
          if(typeof includeInsights!=='boolean'||typeof includeProjects!=='boolean')throw Error('请选择有效的分析和工程范围。');
          if(!year || typeof includeCommands!=='boolean') throw Error('请选择报告年份和榜单范围。');
          const stamp=await studio.previewStamp();
          if (wrapped!==undefined && data.localId!==undefined) throw Error('一次只能使用一份年报。');
          const source=data.localId!==undefined ? local.report(data.localId,stamp,year,{includeCommands,includeInsights})
            : wrapped!==undefined ? wrappedMovieSource(wrapped)
            : await studio.report({year,annual:true,includeCommands,...(includeInsights?{includeInsights:true}:{})});
          // Older clients that do not send the switch retain offline behaviour.
          const {html,nonce,summary}=await generateMovie(source,{
            year,name,includeCommands,includeProjects,includeInsights,music,preset,scenes,images,labels,icons,
            autoIcons:allowArtwork && data.autoIcons===true,hiddenIcons:data.hiddenIcons
          });
          if((data.localId!==undefined && !local.valid(data.localId,stamp))||stamp!==await studio.previewStamp())throw Error('授权或索引已变化，请重新生成视频。');
          const id=randomBytes(16).toString('hex');
          if(wrappedPreviews.size>=8)wrappedPreviews.delete(wrappedPreviews.keys().next().value);
          wrappedPreviews.set(id,{html,nonce,stamp,localId:data.localId});
          result={ok:true,summary,previewUrl:'/api/wrapped/preview/'+id};
          break;
        }
        case 'POST /api/wrapped/export':{
          const meta=getWrappedMeta({wrappedDir});
          if(!meta.available){send(503,{ok:false,available:false,error:'Context Wrapped 渲染引擎目录不可用，无法生成年度视觉报告。'});return;}
          const year=reportYear(data.year);
          if(data.includeCommands!==undefined&&typeof data.includeCommands!=='boolean')throw Error('Invalid command ranking option');
          if(data.includeCommands&&!meta.languageRace)throw Error('当前年报引擎不支持编程语言榜，请使用 2.4.0 或更新版本。');
          const stamp=await studio.previewStamp();
          let studioReport;
          if(data.localId!==undefined && (!year || data.wrapped!==undefined))throw Error('请选择一次本机汇总和年份。');
          if(data.localId!==undefined)studioReport=local.report(data.localId,stamp,year,{includeCommands:data.includeCommands});
          else try{studioReport=await studio.report({year,annual:true,includeCommands:data.includeCommands});}
          catch(e){if(e&&/No index yet/i.test(e.message))studioReport={sessions:{n:0,userInputs:0},sources:[],projects:[],months:[]};else throw e;}
          if(data.includeCommands&&!studioReport.commandInputs)throw Error('所选年份没有可统计的已授权输入。请检查原话授权并重新扫描。');
          const nonce=randomBytes(18).toString('base64');
          const report=buildWrappedReport(studioReport,{theme:data.theme,year:data.year,name:data.name});
          const html=renderWrappedShareHtml({report,theme:report.theme,year:report.year,name:report.byline,wrappedDir,nonce});
          if((data.localId!==undefined && !local.valid(data.localId,stamp))||stamp!==await studio.previewStamp())throw Error('授权或索引已变化，请重新生成年报。');
          const previewId=randomBytes(16).toString('hex');
          if(wrappedPreviews.size>=8)wrappedPreviews.delete(wrappedPreviews.keys().next().value);
          wrappedPreviews.set(previewId,{html,nonce,stamp,localId:data.localId});
          result={ok:true,available:true,theme:report.theme,year:report.year,summary:{year:report.year,sessions:report.sessions,total:report.total,days:report.days,projects:report.projects.length,tools:report.tools.length,granularity:report.granularity,metadataOnly:report.metadataOnly,commands:report.insights.commandRanking?.length??0},disclaimer:report.metadataOnly?meta.disclaimer:'仅在本机统计已授权输入，榜单只保留固定词条和命中次数。',previewUrl:'/api/wrapped/preview/'+previewId,html};
          break;
        }
        case 'GET /api/galaxy':{const lp=url.searchParams.get('limit');result=await studio.galaxy(lp===null?{}:{limit:Number(lp)});break;}
        case 'GET /api/memories':result=await studio.memories();break;
        case 'GET /api/providers':result=await studio.providerList();break;
        case 'POST /api/provider/grant':result=await studio.providerGrant(data);break;
        case 'POST /api/provider/import':result=await studio.providerImport(data);break;
        case 'POST /api/provider/revoke':result=await studio.providerRevoke(data.provider,data.scope);break;
        case 'POST /api/context/search':result=await studio.contextSearch(data.q,{...data,includeText:data.includeText===true,embedder:data.semantic===true?embedder:undefined});break;
        case 'POST /api/context/read':result=await studio.contextRead(data.id,{...data,includeText:data.includeText===true});break;
        case 'POST /api/context/graph':result=await studio.contextGraph(data.id,{...data,includeText:data.includeText===true});break;
        case 'POST /api/context/bundle':result=await studio.contextBundle(data.q,{...data,includeText:data.includeText===true,embedder:data.semantic===true?embedder:undefined});break;
        case 'POST /api/context/index':result=await studio.contextIndex(embedder,{...data,includeText:data.includeText===true});break;
        case 'POST /api/evolution/list':result=await studio.contextProposals(data);break;
        case 'POST /api/evolution/history':result=await studio.contextProposalHistory(data.id);break;
        case 'POST /api/evolution/edit':result=await studio.contextEditProposal(data);break;
        case 'POST /api/evolution/suggest':result=await studio.contextSuggest(data.id);break;
        case 'POST /api/evolution/propose':result=await studio.contextPropose(data);break;
        case 'POST /api/evolution/review':result=await studio.contextReview(data);break;
        case 'POST /api/reflect/run':result=await studio.reflectConsolidate(data);break;
        case 'POST /api/reflect/observations':result=await studio.reflectObservations(data);break;
        case 'POST /api/reflect/conflicts':result=await studio.reflectConflicts(data);break;
        case 'POST /api/reflect/resolve':result=await studio.reflectResolveConflict(data);break;
        case 'POST /api/reflect/directives':result=await studio.reflectDirectives({...data,includeText:data.includeText===true});break;
        case 'POST /api/reflect/models':result=await studio.reflectMentalModels({...data,includeText:data.includeText===true});break;
        case 'POST /api/reflect/rebuild':result=await studio.reflectRebuildModels(data);break;
        case 'POST /api/source/add':result=await studio.add(data.root,{content:data.content===true});break;
        case 'POST /api/source/remove':result=await studio.remove(data.root);break;
        case 'POST /api/scan':result=await studio.scan({verify:data.verify,full:data.full===true});break;
        case 'POST /api/search':result=await studio.query(data.q,{project:data.project,includeText:data.includeText===true});break;
        case 'POST /api/pack':result=await studio.pack(data.q,{project:data.project,includeText:data.includeText===true,maxBytes:data.maxBytes});break;
        case 'POST /api/memory/add':result=await studio.memoryAdd(data);break;
        case 'POST /api/memory/remove':result=await studio.memoryRemove(data.id);break;
        case 'POST /api/purge':result=await studio.purge();break;
        default:send(404,{error:'Not found'});return;
      }
      if(['POST /api/source/add','POST /api/source/remove','POST /api/scan','POST /api/purge'].includes(req.method+' '+url.pathname)){wrappedPreviews.clear();local.clear();}
      send(200,result);
    }catch(e){send(400,{error:e.message});}
  });
  server.once('close',local.clear);
  server.requestTimeout=30000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  return {server,url:'http://127.0.0.1:'+server.address().port+'/#'+token};
}
