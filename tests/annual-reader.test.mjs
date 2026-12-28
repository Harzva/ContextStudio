import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWrappedReport, renderWrappedShareHtml} from '../packages/cli/lib/wrapped-bridge.mjs';

const embedded=html=>JSON.parse(html.match(/globalThis\.WrappedExample = (.*?);<\/script>/)[1]);
const render=report=>renderWrappedShareHtml({report});
const old={year:2026,sessions:3,months:[{month:'2026-04',sessions:2},{month:'2026-09',sessions:1}]};

test('legacy monthly sessions keep their units on direct render, projection and re-export',()=>{
  const projected=buildWrappedReport(old);
  assert.equal(projected.monthUnit,'sessions');
  assert.equal(projected.months[3],2);
  for(const r of [old,projected,embedded(render(projected))]){
    const html=render(r),data=embedded(html);
    assert.equal(data.total,0);
    assert.equal(data.sessionMonths[3],2);
    assert.equal(data.sessionMonths[8],1);
    assert.deepEqual(data.months,Array(12).fill(0));
    assert.match(html,/4 月　2 场/);
    assert.match(html,/3 场对话。没有逐日数据。/);
    assert.doesNotMatch(html,/在 0 个活跃日里/);
    assert.match(html,/9 月　1 场/);
    assert.match(html,/<section hidden class="month-section /);
  }
  const mixed=embedded(render({...old,months:[...old.months,{month:'2026-10',userInputs:50,sessions:2}]}));
  assert.equal(mixed.total,50);
  assert.equal(mixed.months[3],0);
  assert.equal(mixed.months[9],50);
});

test('the shared reader attributes real projects without inferred categories, summaries or invented zeroes',()=>{
  const source={...old,projects:[{name:'North',inputs:10},{name:'South',inputs:7}]};
  const page=render(source);
  assert.match(page,/这 2 个项目共有 17 条输入/);
  assert.match(page,/>North<\/span>/);
  assert.doesNotMatch(page,/0 场对话<\/span>|data-order="sessions"|代码工程方向代表工程|土豆炮毒舌/);
  assert.match(page,/4 月　2 场/);
  const both=render({...old,projects:[{name:'North',sessions:1,inputs:2},{name:'South',sessions:2,inputs:8}]});
  assert.match(both,/data-order="sessions"/);
});

test('prebuilt data is reprojected before export, and a nested project opt-out wins',()=>{
  const p=buildWrappedReport({...old,projects:[{name:'PRIVATE-REPO',inputs:12}]});
  p.archive={portfolio:{publicProjects:false,projects:[{name:'OTHER-SECRET',inputs:1}]}};
  p.debug='PRIVATE-MARKER';
  p.portfolio.projects[0].summary='PRIVATE-DESCRIPTION';
  p.insights.signature='PRIVATE-FLAG';
  const page=render(p),report=embedded(page);
  assert.doesNotMatch(page,/PRIVATE-|OTHER-SECRET|id="portfolio-studio"/);
  assert.equal(report.sharePrefs.projects,false);
  assert.deepEqual(report.projects,[]);
  assert.throws(()=>renderWrappedShareHtml({report:p,year:2025}),/another year/);
  assert.throws(()=>render({...p,year:2024}),/single calendar year/);
});

test('approved captions never carry over into a new reader export',()=>{
  const report=buildWrappedReport({...old,projects:[{name:'North',inputs:3}]});
  const caption='EDITORIAL-CAPTION';
  const projectCaptions=new Map([['North',caption]]);
  const official=renderWrappedShareHtml({report,projectCaptions,publicCase:true});
  assert.ok(official.includes(caption));
  assert.ok(!renderWrappedShareHtml({report,projectCaptions}).includes(caption));
  assert.ok(!render(embedded(official)).includes(caption));
});
