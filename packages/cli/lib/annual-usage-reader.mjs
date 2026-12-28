// The installed kernel already filters human sessions, but does not expose
// usage events. Inspect only its selected files, never discover a second set.
import {constants} from 'node:fs';
import {open} from 'node:fs/promises';
import {finished} from 'node:stream/promises';
import zlib from 'node:zlib';

const BLOCK = 256 * 1024;
const FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const same = (a,b) => ['dev','ino','size','mtimeMs','ctimeMs'].every(key=>a[key]===b[key]);

// Long tool outputs or embedded images can occur *before* a usage object.
// For oversized JSONL rows drop long string bodies without turning quoted
// JSON into real fields. The retained structure still has to pass JSON.parse.
// Even if the structure alone exceeds the cap, resume at the next LF.
function largeRow() {
  const buf=Buffer.allocUnsafe(2*BLOCK);
  let n=0, start=-1, escape=false, tooLong=false, skip=false;
  function push(bytes) {
    if (skip) return;
    for (let i=0;i<bytes.length;i++) {
      const b=bytes[i];
      if (n===buf.length) { skip=true; return; }
      if (start<0) {
        buf[n++]=b;
        if (b===34) start=n;
      } else if (b===34 && !escape) {
        if (tooLong) n=start;
        buf[n++]=b;
        start=-1;
        tooLong=false;
      } else {
        escape=!escape && b===92;
        if (n-start>=8192) tooLong=true;
        else buf[n++]=b;
      }
    }
  }
  return {push, value:()=>skip ? null : buf.subarray(0,n)};
}

function lines(source,onRecord,signal) {
  const match=Buffer.from(source==='codex' ? '"token_count"' : '"usage"');
  const meta=Buffer.from('"session_meta"');
  let parts=[], size=0, large;
  function add(part) {
    size+=part.length;
    if (size>BLOCK && !large) {
      large=largeRow();
      for (const p of parts) large.push(p);
      parts=[];
    }
    if (large) large.push(part);
    else parts.push(part);
  }
  function emit() {
    const row=large ? large.value() : parts.length===1 ? parts[0] : Buffer.concat(parts,size);
    parts=[]; size=0; large=null;
    if (!row || (!row.includes(match) && !(source==='codex' && row.includes(meta)))) return;
    let data;
    try { data=JSON.parse(row.toString('utf8')); } catch { return; }
    if (data && typeof data==='object') onRecord(data);
  }
  function write(buffer) {
    let start=0;
    while (!signal?.aborted) {
      const lf=buffer.indexOf(10,start);
      if (lf<0) break;
      add(buffer.subarray(start,lf));
      emit();
      start=lf+1;
    }
    if (start<buffer.length) add(buffer.subarray(start));
  }
  return {write,finish(){if (size) emit();}};
}

// Some versions of Node stop at the first Zstd frame in a write. Re-feed
// any unconsumed bytes to a fresh decoder. A frame can end mid-JSON record.
async function decode(stream,sink,signal) {
  let decoder;
  try {
    for await (let chunk of stream) {
      while (chunk.length) {
        signal?.throwIfAborted();
        decoder ??= zlib.createZstdDecompress({
          chunkSize:BLOCK,params:{[zlib.constants.ZSTD_d_windowLogMax]:27},
        }).on('data',sink.write);
        const start=decoder.bytesWritten;
        // Stop even when one compressed chunk expands to many output blocks.
        await new Promise((resolve,reject)=>{
          const cancel=()=>{decoder.destroy(); reject(signal.reason);};
          const failed=err=>{signal?.removeEventListener('abort',cancel); reject(err);};
          signal?.addEventListener('abort',cancel,{once:true});
          decoder.once('error',failed);
          decoder.write(chunk,error=>{
            signal?.removeEventListener('abort',cancel);
            if (error) { reject(error); return; }
            decoder.off('error',failed);
            resolve();
          });
        });
        const used=decoder.bytesWritten-start;
        if (used<=0 || used>chunk.length) throw Error('Invalid archive');
        if (used===chunk.length) break;
        decoder.destroy();
        decoder=null;
        chunk=chunk.subarray(used);
      }
    }
    if (decoder) await finished(decoder.end());
  } finally { decoder?.destroy(); }
}

export async function readUsageRows(session,check,signal,onRecord) {
  let file=session.path;
  if (typeof file!=='string' || !/\.jsonl(?:\.zst)?$/i.test(file)) return;
  // Early Node 22 releases do not expose a Zstd decoder. The native
  // session scan still supplies the archive's human inputs in that case.
  if (/\.zst$/i.test(file) && !zlib.createZstdDecompress) return;
  if (process.platform==='win32') file=file.replace(/^\\\\\?\\UNC\\/i,'\\\\').replace(/^\\\\\?\\([a-z]:\\)/i,'$1');
  signal?.throwIfAborted();
  const before=await check(file);
  if (!before.isFile() || !before.size) return;
  const input=await open(file,FLAGS);
  try {
    const stamp=await input.stat();
    if (!stamp.isFile() || !same(stamp,before) || !same(stamp,await check(file))) throw Error('Changed source');
    const stream=input.createReadStream({autoClose:false,highWaterMark:BLOCK,end:stamp.size-1,signal});
    const sink=lines(session.source,onRecord,signal);
    if (/\.zst$/i.test(file)) await decode(stream,sink,signal);
    else for await (const chunk of stream) sink.write(chunk);
    sink.finish();
    signal?.throwIfAborted();
    if (!same(stamp,await input.stat()) || !same(stamp,await check(file))) throw Error('Changed source');
  } finally { await input.close(); }
}
