import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {access, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {delimiter, join} from 'node:path';

// Use the same isolated player and export protocol as the workbench. Never
// attach to the user's browser, open a debugging port or reuse a login profile.
async function browserPath() {
  const win = process.platform === 'win32';
  const standard = process.platform === 'darwin' ? [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ] : win ? ['ProgramFiles','ProgramFiles(x86)','LOCALAPPDATA'].flatMap(k => process.env[k] ? [
    join(process.env[k], 'Google','Chrome','Application','chrome.exe'),
    join(process.env[k], 'Microsoft','Edge','Application','msedge.exe'),
  ] : []) : (process.env.PATH||'').split(delimiter).filter(d=>d.startsWith('/')).flatMap(d =>
    ['google-chrome','google-chrome-stable','microsoft-edge','chromium','chromium-browser'].map(n=>join(d,n)));
  for (const file of process.env.CONTEXTSTUDIO_CHROME ? [process.env.CONTEXTSTUDIO_CHROME] : standard) {
    try { await access(file); return file; } catch {}
  }
}

// Executed only by our temporary loopback document. No untrusted text is
// interpolated into code. All content (including SVG) comes from local URLs.
async function paint() {
  const send = async (name, blob) => {
    const result = await fetch(name, {method:'POST', body:blob});
    if (!result.ok) throw Error('Local save failed');
  };
  try {
    const {cards, video} = await (await fetch('plan')).json();
    for (const name of cards) {
      const image = new Image();
      const url = URL.createObjectURL(await (await fetch(name+'.svg')).blob());
      image.src = url;
      await image.decode();
      const c = document.createElement('canvas');
      c.width=image.naturalWidth; c.height=image.naturalHeight;
      c.getContext('2d',{alpha:false}).drawImage(image,0,0);
      URL.revokeObjectURL(url);
      await send(name+'.png',await new Promise(resolve=>c.toBlob(resolve)));
    }
    if (video) {
      const frame=document.createElement('iframe');
      frame.setAttribute('sandbox','allow-scripts');
      const ready=new Promise(resolve=>frame.onload=resolve);
      frame.src='player';
      document.body.append(frame);
      await ready;
      const {port1,port2}=new MessageChannel();
      const movie=await new Promise((resolve,reject)=>{
        port1.onmessage=({data})=>{
          if(data.type==='done') resolve(data);
          else if(data.type!=='progress') reject(Error('Browser encoder unavailable'));
        };
        frame.contentWindow.postMessage('contextstudio-export','*',[port2]);
      });
      port1.close();
      await send('annual.'+movie.ext,movie.blob);
    }
    await send('complete','');
  } catch {await send('incomplete','');}
}

export async function render({movie,cards,dir,out}) {
  const file=await browserPath();
  if(!file) return false;
  const prefix='/'+randomBytes(24).toString('hex')+'/';
  const nonce=randomBytes(16).toString('base64');
  const documents=new Map([
    ['', ['text/html','<!doctype html><meta charset=utf-8><body><script nonce="'+nonce+'">('+paint.toString()+')()</script>']],
    ['plan',['application/json',JSON.stringify({cards:Object.keys(cards),video:!!movie})]],
  ]);
  if(movie) documents.set('player',['text/html',movie]);
  const allow=new Set();
  for(const [name,svg] of Object.entries(cards)){
    documents.set(name+'.svg',['image/svg+xml',svg]);
    allow.add(name+'.png');
  }
  if(movie){allow.add('annual.mp4'); allow.add('annual.webm');}
  const pending=new Set(Object.keys(cards).map(n=>n+'.png'));
  if(movie)pending.add('video');
  let finish,origin,startup;
  const done=new Promise(r=>{finish=r;});
  const server=createServer(async(req,res)=>{
    const reject=()=>{res.writeHead(404);res.end();};
    if('http://'+req.headers.host!==origin || !req.url.startsWith(prefix))return reject();
    const key=req.url.slice(prefix.length);
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    if(req.method==='GET' && documents.has(key)) {
      if(key==='plan') clearTimeout(startup);
      if(!key)res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; connect-src 'self'; frame-src 'self'; img-src blob:; script-src 'nonce-"+nonce+"'");
      const [mime,body]=documents.get(key);
      res.setHeader('Content-Type',mime+';charset=utf-8');
      return res.end(body);
    }
    if(req.method!=='POST' || req.headers.origin!==origin)return reject();
    if(['complete','incomplete'].includes(key)){
      res.end();finish(key==='complete'&&pending.size===0);return;
    }
    if(!allow.delete(key))return reject();
    try{
      const parts=[];let size=0;
      for await(const part of req){
        if((size+=part.length)>200*1024*1024)throw Error('File too large');
        parts.push(part);
      }
      const bytes=Buffer.concat(parts);
      const png=key.endsWith('.png');
      if(bytes.length<1000 || !(png ? bytes.toString('hex',0,8)==='89504e470d0a1a0a'
        : key.endsWith('.mp4') ? bytes.toString('ascii',4,8)==='ftyp'
        : bytes.toString('hex',0,4)==='1a45dfa3'))throw Error('Invalid local file');
      await writeFile(join(out,key),bytes,{mode:0o600,flag:'wx'});
      pending.delete(png?key:'video');
      res.end();
    }catch{res.writeHead(400);res.end();finish(false);}
  });
  server.requestTimeout=600000;
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  origin='http://127.0.0.1:'+server.address().port;
  let browser,timer;
  try{
    browser=spawn(file,[
      '--headless=new','--no-first-run','--no-default-browser-check','--disable-extensions',
      '--disable-background-timer-throttling','--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows','--disable-dev-shm-usage',
      // This profile has no saved credentials. Avoid interactive keychain prompts.
      '--password-store=basic',...(process.platform==='darwin'?['--use-mock-keychain']:[]),
      '--disable-background-networking','--disable-sync','--disable-component-update',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--no-proxy-server',
      '--user-data-dir='+join(dir,'render-profile'),origin+prefix,
    ],{stdio:'ignore',windowsHide:true});
    browser.once('error',()=>finish(false));
    browser.once('exit',()=>finish(false));
    startup=setTimeout(()=>finish(false),45000);
    timer=setTimeout(()=>finish(false),15*60*1000);
    return await done;
  }finally{
    clearTimeout(startup);clearTimeout(timer);
    server.close();server.closeAllConnections();
    if(browser?.pid && browser.exitCode===null){
      const ended=once(browser,'exit').catch(()=>{});
      browser.kill();
      const kill=setTimeout(()=>browser.kill('SIGKILL'),3500);
      await ended;clearTimeout(kill);
    }
  }
}
