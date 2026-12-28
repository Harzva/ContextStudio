import test from 'node:test';
import assert from 'node:assert/strict';
import {commandCounter, checkedTrend} from '../packages/cli/lib/command-ranking.mjs';
import {promptCounter, promptLength} from '../packages/cli/lib/prompt-trend.mjs';
import {buildWrappedReport, renderWrappedShareHtml} from '../packages/cli/lib/wrapped-bridge.mjs';

const event=(text,time,source='codex',id='PRIVATE-ID')=>({
  text,source,session_id:id,native_id:id,occurred_at:time,
});
const jan=new Date(2024,0,1,0,0,0).getTime();
const feb=new Date(2024,1,29,23,59,59).getTime();
const mar=feb+1000;
const daily=Array(366).fill(0);
daily[0]=1;daily[59]=1;daily[60]=2;
const report={year:2024,total:4,days:3,sessions:3,daily,
  tools:[{name:'Codex',count:3},{name:'Antigravity IDE',count:1}],
  months:[1,1,2,...Array(9).fill(0)]};
function counter(){
  const c=commandCounter(true,false);
  c.add(event('继续继续',mar,'codex-default'));
  c.add(event('继续',mar,'agy-ide'));
  c.add(event('PRIVATE-SECRET'.repeat(500),jan));
  c.add(event('没有词表命中',feb,'codex','PRIVATE-ANOTHER'));
  return c.result();
}

test('length excludes surrounding records, attachments and fenced code but retains the full human text',()=>{
  for(const text of [null,9,'','\u200b \n\t','<environment_context>继续','<tool_result>\n## My request:\n继续',
    '## My request:\n<task-notification>继续','<image name="photo"/>','https://example.org/path',
    'file:///tmp/demo.png','~~~js\nreturn 1','<send_user_message_question_reply>invalid</send_user_message_question_reply>'])
    assert.equal(promptLength(text),0);
  assert.equal(promptLength('&#x20; A\n 中　😀！'),4);
  assert.equal(promptLength('<user_query>跑一次</user_query>'),3);
  assert.equal(promptLength('<image name="a">foo</image>继续<image name="b">bar</image>'),2);
  assert.equal(promptLength('附件\n## My request:\n /tmp/test.txt 看看 https://example.org，行吗？'),6);
  assert.equal(promptLength('先看\n~~~js\nalert(1)\n~~~\n好'),3);
  assert.equal(promptLength('动'.repeat(12000)),12000);
  assert.equal(promptLength('<send_user_message_question_reply>[{"question":"PRIVATE","answer":"继续"},{"answer":"好的"}]</send_user_message_question_reply>'),4);
});

test('same session across month boundaries has a single chronological first, scoped by source and local year',()=>{
  const result=counter();
  const raw=result.promptTrend;
  assert.deepEqual(result.commandRanking,[{name:'继续',count:2}]);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|没有词表/);
  assert.equal(raw.year,2024);
  const all=raw.series[0].months;
  assert.equal(all.length,12);
  assert.equal(all[0].first.median,7000);
  assert.equal(all[1].first.n,1);
  assert.equal(all[2].first.median,2);
  assert.equal(all[2].follow.median,4);
  assert.equal(all[2].all.median,3);
  assert.equal(all[2].all.words[0].count,2);
  assert.equal(all[3],null);
  assert.deepEqual(raw.series.find(r=>r.name==='Codex').months[2].first,null);
  assert.equal(raw.series.find(r=>r.name==='Antigravity IDE').months[2].first.n,1);
  assert.deepEqual(checkedTrend(raw,report),raw);
  const c=promptCounter();
  for(const row of [event('看看','invalid'),event('看看',jan,'codex','  '),event('   ',jan)])
    c.add(row,[]);
  assert.equal(c.result(),undefined);
  c.add(event('a',jan),[]);
  assert.throws(()=>c.add(event('b',jan-1),[]),/Mixed years/);
});

test('inclusive length bands, nearest ranks, even median, no hit required',()=>{
  const c=commandCounter(true,false);
  for(const [i,n] of [1,5,6,20,21,80,81,200,201,1001].entries())c.add(event('字'.repeat(n),jan+i));
  const result=c.result(),{all:s}=result.promptTrend.series[0].months[0];
  assert.deepEqual([s.p25,s.median,s.p75,s.p90],[6,50.5,200,201]);
  assert.deepEqual(s.bins,[2,2,2,2,2]);
  assert.deepEqual(result.commandRanking,[]);
  assert.deepEqual(s.words,[]);
  const built=buildWrappedReport({...result,year:2024,sessions:1,total:10,months:[10],tools:[{name:'Codex',count:10}]});
  assert.match(renderWrappedShareHtml({report:built}),/id="prompts"/);
});

test('round-trip retains only aggregate statistics and rejects mismatched counts, unknown terms and mixed years',()=>{
  const raw=counter().promptTrend;
  const dirty=structuredClone(raw);
  dirty.debug='PRIVATE-TAG';
  dirty.series[0].months[0].all.path='PRIVATE-PATH';
  dirty.series[0].months[2].all.words[0].original='PRIVATE-TEXT';
  assert.deepEqual(checkedTrend(dirty,report),raw);
  for(const change of [
    r=>r.year++,r=>r.series.push(r.series[0]),r=>r.series[1].name='PRIVATE-ALIAS',
    r=>r.series[0].months.pop(),r=>r.series[0].months[1].first=null,
    r=>r.series[0].months[0].all.median=1,r=>r.series[0].months[2].all.bins[0]++,
    r=>r.series[0].months[2].follow.words[0].name='PRIVATE-TERM',
    r=>r.series[0].months[2].all.words[0].count--,r=>r.series[0].months[0].first.chars++,
    r=>r.series[1].months[0].all.p90=Infinity,r=>delete r.series[1].months[2].all.bins[4],
  ]){
    const other=structuredClone(raw);change(other);
    assert.throws(()=>checkedTrend(other,report),/Invalid prompt distribution/);
  }
  const built=buildWrappedReport({...report,...counter(),promptTrend:dirty});
  assert.deepEqual(built.insights.promptTrend,raw);
  const html=renderWrappedShareHtml({report:built});
  assert.match(html,/id="prompts"/);
  assert.doesNotMatch(html,/PRIVATE-/);
  const stats=JSON.parse(html.match(/globalThis\.WrappedExample = (.*?);<\/script>/)[1]);
  assert.deepEqual(stats.insights.promptTrend,raw);
});

test('disabling the ranking omits the optional text analysis, also for prebuilt reports',()=>{
  const c=commandCounter(false,true);c.add(event('继续',jan));
  assert.equal(c.result().promptTrend,undefined);
  const r=buildWrappedReport({...report,...counter()},{includeCommands:false});
  for(const obj of [r,{...r,insights:{...r.insights,...counter()}}]){
    assert.equal(obj.metadataOnly,true);
    assert.doesNotMatch(renderWrappedShareHtml({report:obj}),/id="prompts"|"promptTrend":/);
  }
});
