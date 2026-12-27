import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import * as kernel from 'contextstudio-kernel';
import {collectLocalYears, localReport} from '../packages/cli/lib/local-annual.mjs';
import {at, codexRows, jsonl, put} from './annual-fixture.mjs';

const scratch=await fs.realpath(await fs.mkdtemp(path.join(tmpdir(),'annual-recovery-')));
const original=Object.fromEntries(['TMPDIR','TMP','TEMP'].map(k=>[k,process.env[k]]));
for (const k of Object.keys(original)) process.env[k]=scratch;
after(async()=>{
  for (const [k,v] of Object.entries(original)) v===undefined ? delete process.env[k] : process.env[k]=v;
  await fs.rm(scratch,{recursive:true,force:true,maxRetries:5,retryDelay:100});
});
async function fixture() {
  const homeDir=await fs.mkdtemp(path.join(scratch,'home-'));
  const root=path.join(homeDir,'.codex','archived_sessions');
  await fs.mkdir(root,{recursive:true});
  return {homeDir,root,sources:'codex'};
}
function zstd(text) {
  const body=Buffer.from(text), header=Buffer.alloc(12);
  assert.ok(body.length<128*1024);
  header.writeUInt32LE(0xfd2fb528);
  header[4]=0xa0;
  header.writeUInt32LE(body.length,5);
  header.writeUIntLE((body.length<<3)|1,9,3);
  return Buffer.concat([header,body]);
}
const text=rows=>rows.map(row=>JSON.stringify(row)).join('\n')+'\n';

test('healthy annual roots retain one native scan and original invalid-line counts',async()=>{
  const options=await fixture();
  for (const metadata of [false,true]) {
    const calls=[];
    const signal=new AbortController().signal;
    const scan=await collectLocalYears({...options,metadata,signal,getKernel:async()=>({
      scan:async(request,opts)=>{
        calls.push(request);
        assert.equal(opts.signal,signal);
        return {sessions:[],stats:{invalidLines:3}};
      },
    })});
    assert.equal(calls.length,1);
    assert.deepEqual(calls[0].roots,[options.root]);
    assert.deepEqual(calls[0].reports,[metadata?'discovery':'personal']);
    assert.equal(scan.coverage[0].warnings,3);
  }
});

test('recovery retains nested archives, plain preference, dates, metadata and warnings without following links',async()=>{
  const options=await fixture();
  const cwd=path.join(options.homeDir,'projects','demo');
  await jsonl(path.join(options.root,'plain.jsonl'),codexRows(cwd,'plain'));
  // A broken twin must be ignored in both the fast and recovery paths.
  await put(path.join(options.root,'plain.jsonl.zst'),'broken shadowed archive');
  const nested=path.join(options.root,'nested');
  const cross=codexRows(cwd,'cross',[[at(2025),'跑一下'],[at(),'继续']]);
  await fs.mkdir(nested);
  await fs.writeFile(path.join(nested,'cross.JSONL.ZST'),zstd(text(cross)));
  await put(path.join(nested,'invalid.jsonl'),text(codexRows(cwd,'invalid'))+'{bad\n');
  await jsonl(path.join(nested,'subagents','task.jsonl'),codexRows(cwd,'delegated'));
  const anonymous=codexRows(cwd);
  delete anonymous[0].payload.id;
  await jsonl(path.join(nested,'anonymous.jsonl'),anonymous);
  // A link named as a plain twin must not hide a valid compressed archive.
  const external=path.join(options.homeDir,'outside');
  await jsonl(path.join(external,'escape.jsonl'),codexRows(cwd,'escape'));
  await fs.writeFile(path.join(nested,'linked.jsonl.zst'),zstd(text(codexRows(cwd,'linked'))));
  await fs.symlink(external,path.join(options.root,'escape-directory'),process.platform==='win32'?'junction':'dir');
  if (process.platform!=='win32')
    await fs.symlink(path.join(external,'escape.jsonl'),path.join(nested,'linked.jsonl'),'file');
  const baseline=[];
  let baselineAnonymousId;
  for (const metadata of [false,true]) {
    const scan=await collectLocalYears({...options,metadata,getKernel:async()=>({
      scan:async(...args)=>{
        const result=await kernel.scan(...args);
        const anon=result.sessions.find(session=>typeof session.path==='string' && session.path.endsWith('anonymous.jsonl'));
        if (anon) baselineAnonymousId=anon.id;
        return result;
      },
    })});
    assert.equal(scan.coverage[0].warnings,1);
    assert.equal(localReport(scan,2026).sessions.userInputs,metadata?4:5);
    if (metadata) {
      assert.equal(localReport(scan,2026).estimatedInputs,4);
      assert.equal(scan.coverage[0].undated,2);
      assert.equal(localReport(scan,2026).commandInputs,0);
    } else assert.equal(localReport(scan,2025).sessions.userInputs,1);
    baseline.push(scan);
  }
  await put(path.join(options.root,'broken.jsonl.zst'),'broken archive private diagnostic');
  for (const metadata of [false,true]) {
    const nativeResults=[];
    const scan=await collectLocalYears({...options,metadata,getKernel:async()=>({
      scan:async(...args)=>{
        const result=await kernel.scan(...args);
        nativeResults.push(result);
        return result;
      },
    })});
    assert.deepEqual([...scan.reports],[...baseline[Number(metadata)].reports]);
    // Failed root + isolated corrupt file + original malformed JSON line.
    assert.equal(scan.coverage[0].warnings,3);
    assert.deepEqual({...scan.coverage[0],warnings:1},baseline[Number(metadata)].coverage[0]);
    assert.ok(!JSON.stringify(scan.coverage).includes(options.homeDir));
    assert.ok(!JSON.stringify(scan.coverage).includes('private diagnostic'));
    const anonymousFile=path.join(nested,'anonymous.jsonl');
    const recovered=nativeResults.flatMap(result=>result.sessions).find(session=>session.path===anonymousFile);
    assert.equal(recovered.id,baselineAnonymousId);
    if (process.platform!=='win32')
      assert.equal(recovered.id,'path-'+createHash('sha256').update(anonymousFile).digest('hex'));
  }
});

test('abort propagates immediately from both root scan and isolated recovery and removes scratch data',async()=>{
  const options=await fixture();
  await jsonl(path.join(options.root,'valid.jsonl'),codexRows(options.homeDir));
  for (const abortAt of [1,2]) {
    const before=(await fs.readdir(scratch)).sort();
    const controller=new AbortController();
    const reason=Error('synthetic cancellation');
    let calls=0;
    await assert.rejects(collectLocalYears({...options,signal:controller.signal,getKernel:async()=>({
      scan:async()=>{
        if (++calls===abortAt) controller.abort(reason);
        throw Error('synthetic scan failure');
      },
    })}),error=>error===reason);
    assert.equal(calls,abortAt);
    assert.deepEqual((await fs.readdir(scratch)).sort(),before);
  }
});
