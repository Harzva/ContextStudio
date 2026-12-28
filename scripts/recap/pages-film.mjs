// Optionally include an existing, explicitly selected film. The video bytes,
// including any embedded metadata, are copied without transcode or removal.
import {constants} from 'node:fs';
import {lstat,open} from 'node:fs/promises';
import {extname} from 'node:path';

function mp4(bytes){
  let offset=0, data=false, movie=false;
  while(offset<bytes.length){
    if(offset+8>bytes.length)return false;
    let length=bytes.readUInt32BE(offset);
    const type=bytes.toString('latin1',offset+4,offset+8);
    if(offset===0&&(type!=='ftyp'||length<16))return false;
    let header=8;
    if(length===1){
      header=16;
      if(offset+header>bytes.length)return false;
      length=Number(bytes.readBigUInt64BE(offset+8));
    }else if(!length)length=bytes.length-offset;
    if(length<header||length>bytes.length-offset)return false;
    if(type==='moov'&&length>header)movie=true;
    if(type==='mdat'&&length>header)data=true;
    offset+=length;
  }
  return data&&movie;
}
function webm(bytes){
  return bytes.readUInt32BE(0)===0x1a45dfa3 && bytes.subarray(0,256).includes('webm') &&
    bytes.subarray(0,512).includes(Buffer.from([0x18,0x53,0x80,0x67])) &&
    bytes.includes(Buffer.from([0x1f,0x43,0xb6,0x75]));
}
export async function readFilm(file){
  const ext=extname(file).toLowerCase();
  const info=await lstat(file);
  if(!['.mp4','.webm'].includes(ext)||!info.isFile()||info.nlink!==1||info.size<1000||info.size>90*1024*1024)throw Error();
  const fd=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  try{
    const check=async()=>{
      const seen=await fd.stat();
      if(!seen.isFile()||['dev','ino','nlink','size','mtimeMs','ctimeMs'].some(k=>seen[k]!==info[k]))throw Error();
    };
    await check();
    const bytes=Buffer.alloc(info.size);
    for(let offset=0;offset<bytes.length;){
      const {bytesRead}=await fd.read(bytes,offset,bytes.length-offset,offset);
      if(!bytesRead)throw Error();
      offset+=bytesRead;
    }
    await check();
    if(!(ext==='.mp4'?mp4(bytes):webm(bytes)))throw Error();
    return {name:'year'+ext,bytes};
  }finally{await fd.close();}
}

export function filmPage({alias,year,file,link}){
  const title=alias+' 的 '+year+' · AI 年度短片';
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; media-src 'self' file:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>${title}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#fff;color:#1b1a1d;font:16px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
main{width:min(1080px,90%);margin:0 auto 32px}header,footer{display:flex;align-items:center;justify-content:space-between;gap:1em;padding:20px 0;font-size:14px;font-weight:600}
header{border-bottom:1px solid #ccc}header span:before{display:inline-block;content:"";width:10px;height:10px;border-radius:50%;background:#c1321d;margin-right:8px}
article{display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:5vw;padding:36px 0}
h1{font-size:clamp(35px,6vw,84px);letter-spacing:-.05em;line-height:1.12;margin:16px 0 32px;overflow-wrap:anywhere}
b{color:#ba321e;font-size:1.25em;letter-spacing:-.06em}
video{display:block;width:auto;max-width:100%;height:auto;max-height:73vh;margin:auto;background:#fff}
a{display:inline-block;color:inherit;font-weight:600;text-underline-offset:6px;padding:10px 0}
:focus-visible,video:focus,video:focus-within{outline:3px solid #b12b17;outline-offset:4px}
a:hover,a:focus-visible{color:#b12b17}footer{border-top:1px solid #ccc;color:#544f4c}
@media(max-width:740px){article{grid-template-columns:1fr;gap:10px;padding:14px 0 20px}header,footer{padding:12px 0;font-size:13px}
h1{font-size:clamp(27px,7.3vw,43px);margin:0 0 6px}h1 br{display:none}video{max-height:65vh}}
</style></head>
<body><main><header><span>ContextStudio</span><time>${year}</time></header>
<article><div><h1>${alias} 的<br> <b>${year}</b></h1>
${link?'<a href="'+link+'">读互动年报 ↗</a>':''}</div>
<video id="film" controls playsinline preload="metadata" src="./${file}" aria-label="${title}">请下载短片，在本机播放。</video></article>
<footer><span>AI 年度短片</span><a href="./${file}" download>下载短片 ↓</a></footer></main></body></html>`;
}
