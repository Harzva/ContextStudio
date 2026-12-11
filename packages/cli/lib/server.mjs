import http from 'node:http';
import {randomBytes} from 'node:crypto';
import fs from 'node:fs/promises';
import {candidateSources} from './studio.mjs';
const files={'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8']};
export async function serve(studio,{port=0,embedder}={}){
  if(!Number.isSafeInteger(port)||port<0||port>65535)throw Error('Invalid port');
  const token=randomBytes(32).toString('hex');
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
    const host='127.0.0.1:'+server.address().port;
    if(req.headers.host!==host||(req.headers.origin&&req.headers.origin!=='http://'+host)){send(403,{error:'Invalid origin'});return;}
    const url=new URL(req.url,'http://'+host);
    try{
      if(req.method==='GET'&&Object.hasOwn(files,url.pathname)){
        const [f,type]=files[url.pathname];const data=await fs.readFile(new URL('../web/'+f,import.meta.url));res.writeHead(200,{'Content-Type':type});res.end(data);return;
      }
      if(!url.pathname.startsWith('/api/')){send(404,{error:'Not found'});return;}
      if(req.headers.authorization!=='Bearer '+token){send(401,{error:'Open the private workbench URL printed by contextstudio serve'});return;}
      let data={};
      if(req.method==='POST'){
        if(!String(req.headers['content-type']).startsWith('application/json')){send(415,{error:'JSON required'});return;}
        const chunks=[];let n=0;
        for await(const c of req){n+=c.length;if(n>(url.pathname==='/api/provider/import'?8*1024*1024:65536)){send(413,{error:'Request too large'});return;}chunks.push(c);}
        data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Expected JSON object');
      }
      let result;
      switch(req.method+' '+url.pathname){
        case 'GET /api/status':result=await studio.status();break;
        case 'GET /api/candidates':result=await candidateSources();break;
        case 'GET /api/report':result=await studio.report();break;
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
      send(200,result);
    }catch(e){send(400,{error:e.message});}
  });
  server.requestTimeout=30000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  return {server,url:'http://127.0.0.1:'+server.address().port+'/#'+token};
}
