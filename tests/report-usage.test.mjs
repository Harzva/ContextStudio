import test from 'node:test';
import assert from 'node:assert/strict';
import { safeUsage } from '../packages/cli/lib/report-usage.mjs';
import { buildWrappedReport, renderWrappedShareHtml } from '../packages/cli/lib/wrapped-bridge.mjs';

const usage={
  tokens:20267, tokenSessions:1,
  tokenBreakdown:{input:250,output:16,cacheRead:20000,cacheWrite:1,total:20267},
};
const source={
  year:2026, sessions:3, total:4, depth:[2,1,0,0], longest:2, byline:'TestPilot',
  daily:[4,...Array(364).fill(0)], hours:[4,...Array(23).fill(0)], tools:[{name:'Codex',count:4}],
};

test('missing, ambiguous and out-of-range usage does not produce fake zeroes or estimates',()=>{
  for(const sample of [null,undefined,'20267',[],{}, {tokens:20267,tokenSessions:4},
    {tokens:1,tokenSessions:2},{tokens:0,tokenSessions:1},{tokens:-10,tokenSessions:1},{tokens:2.5,tokenSessions:1},
    {tokens:Number.MAX_SAFE_INTEGER+1,tokenSessions:1},{tokens:'1',tokenSessions:1},
    {tokens:1,tokenSessions:0},{tokens:1,tokenSessions:0.5},{tokens:20267,sessions:1}]) {
    assert.equal(safeUsage(sample,3),null);
  }
  assert.equal(safeUsage(usage,undefined),null);
  const report=buildWrappedReport({...source,tokens:1000,tokenSessions:1});
  assert.equal(report.insights.tokenUsage,undefined);
  assert.doesNotMatch(renderWrappedShareHtml({report}),/id="usage"|href="#usage"/);
  const across=buildWrappedReport({months:[{month:'2025-12',userInputs:4,sessions:1},
    {month:'2026-01',userInputs:3,sessions:1}],usage},{year:2026});
  assert.equal(across.insights.tokenUsage,undefined);
});

test('valid totals survive a missing or inconsistent breakdown with no invented attribution',()=>{
  const clean={tokens:usage.tokens,tokenSessions:usage.tokenSessions};
  for(const split of [null,[],{...usage.tokenBreakdown,cacheRead:0},
    {...usage.tokenBreakdown,cacheWrite:-1,output:18},{...usage.tokenBreakdown,total:100},
    {...usage.tokenBreakdown,input:250.5,output:15.5},{...usage.tokenBreakdown,cacheWrite:undefined}]){
    const result=safeUsage({...usage,tokenBreakdown:split},3);
    assert.deepEqual(result,clean);
  }
  const report=buildWrappedReport({...source,usage:clean});
  const html=renderWrappedShareHtml({report});
  assert.match(html,/只有总量/);
  assert.doesNotMatch(html,/data-scope="rest"/);
});

test('reader carries only reconciled counters, shows coverage and removes cache hits exactly once',()=>{
  const raw={...usage,private:'PRIVATE-SOURCE',tokenBreakdown:{...usage.tokenBreakdown,
    workspace:'PRIVATE-PATH',reasoning:5,sourceId:'PRIVATE-ID'}};
  const report=buildWrappedReport({...source,usage:raw});
  assert.deepEqual(report.insights.tokenUsage,usage);
  report.insights.tokenUsage=raw;
  const page=renderWrappedShareHtml({report});
  assert.doesNotMatch(page,/PRIVATE-/);
  assert.match(page,/3 场对话里，1 场记下了用量，其余 2 场留空/);
  assert.match(page,/20,267 Token/);
  assert.match(page,/data-account="rest" hidden><p class="yu-amount">267<small>Token/);
  assert.equal(page.match(/<dt>缓存读取<\/dt>/g).length,1);
  assert.throws(()=>renderWrappedShareHtml({report,year:2025}),/year/);
  report.insights.tokenUsage={tokens:100,tokenSessions:5};
  assert.doesNotMatch(renderWrappedShareHtml({report}),/id="usage"/);
});
