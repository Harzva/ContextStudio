import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import {rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';
import {collectLocalYears,localReport} from './local-annual.mjs';

// SQLite reads and JSON decoding can take minutes. Keep the local HTTP server
// responsive and transfer only finished aggregates, never messages or paths.
if (!isMainThread && workerData?.task==='contextstudio-annual') {
  const controller=new AbortController();
  parentPort.once('message',()=>controller.abort());
  try {
    const scan=await collectLocalYears({
      homeDir:workerData.homeDir,
      tempDir:workerData.tempDir,
      onProgress:agent=>parentPort.postMessage({agent}),
      signal:controller.signal,includeInsights:true,
    });
    parentPort.postMessage({scan});
  } catch {
    parentPort.postMessage({failed:true});
  } finally { parentPort.close(); }
}

// At most one in-memory set per workbench. The random reference is local to
// this browser page and is never put in a URL. No scan on startup or GET.
export function annualScan(homeDir) {
  let current;
  function cleanupTemp(tempDir) {
    if (!tempDir) return;
    rm(tempDir,{recursive:true,force:true,maxRetries:5,retryDelay:250}).catch(()=>{});
  }
  function clear() {
    const job=current;
    current=undefined;
    if (!job) return;
    clearTimeout(job.expiry);
    const worker=job.worker;
    job.worker=null;
    if (worker) {
      try { worker.postMessage('stop'); } catch {}
      job.killTimer=setTimeout(()=>{ worker.terminate().catch(()=>{}); },500);
      job.killTimer.unref();
    } else {
      cleanupTemp(job.tempDir);
    }
  }
  function start(stamp) {
    if (current?.worker) throw Error('正在汇总本机记录，请稍后再试。');
    clear();
    const tempDir=fs.realpathSync.native(fs.mkdtempSync(path.join(tmpdir(),'contextstudio-scan-')));
    const worker=new Worker(new URL(import.meta.url),{
      workerData:{task:'contextstudio-annual',homeDir,tempDir},execArgv:[],
    });
    const job={worker,tempDir,id:randomBytes(16).toString('hex'),stamp};
    current=job;
    function finish(scan) {
      if (current!==job || !job.worker) return;
      job.worker=null;
      job.scan=scan;
      job.expiry=setTimeout(clear,60*60*1000);
      job.expiry.unref();
    }
    worker.on('message',message=>{
      if (message.agent) job.agent=message.agent;
      else finish(message.scan);
    });
    worker.once('error',()=>finish());
    worker.once('exit',()=>{
      clearTimeout(job.killTimer);
      finish();
      cleanupTemp(job.tempDir);
    });
    return {localId:job.id};
  }
  function valid(id,stamp) {
    return typeof id==='string' && current?.id===id && current.stamp===stamp;
  }
  function get(id,stamp) {
    if(!valid(id,stamp)) throw Error('本次汇总已失效，请重新扫描本机。');
    return current;
  }
  function report(id,stamp,year,{includeCommands=false,includeInsights=false,allowEmptyYear=false}={}) {
    const job=get(id,stamp);
    if (!job.scan) throw Error('本机汇总尚未完成。');
    const {commandRanking,promptTrend,movieInsights,...base}=localReport(job.scan,year);
    if (year!=null && !allowEmptyYear && !base.sessions.n) throw Error('所选年份没有可用记录。');
    return {...base,...(includeCommands?{commandRanking,promptTrend}:{}),...(includeInsights?{movieInsights}:{})};
  }
  function status(id,stamp,year) {
    const job=get(id,stamp);
    if (job.worker) return {pending:true,agent:job.agent};
    if (!job.scan) throw Error('读取本机记录失败，请检查目录权限或使用命令行重试。');
    const result=report(id,stamp,year,{allowEmptyYear:true});
    return {...result,localId:id,coverage:job.scan.coverage};
  }
  return {start,report,status,valid,clear,stop(id,stamp){get(id,stamp);clear();}};
}
