import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { devices } from '../scripts/device-case/devices.mjs';
import { checkBook } from '../scripts/device-case/reader.mjs';
import { validateGitHubYear } from '../scripts/github-page.mjs';

const site=new URL('../site/harzva/2026/', import.meta.url);
const read=name=>readFileSync(new URL(name+'.html',site),'utf8');
const expected=['mac-mini','win-lenovo','linux-4090','mac-studio'];
const pages=['index',...expected];
const data=Object.fromEntries(pages.map(key=>{
  const value=read(key).match(/globalThis\.WrappedExample = (.*?);<\/script>/)[1];
  return [key,{report:JSON.parse(value)}];
}));
const combined=data.index.report;
const sum=values=>values.reduce((a,b)=>a+b,0);

test('device pages expose aggregate figures only, with author, model and distinct share links',()=>{
  assert.deepEqual(readdirSync(site).filter(n=>!n.startsWith('.')).sort(),[...pages,'github','winsu','hzh4090'].map(k=>k+'.html').sort());
  for(const key of pages){
    const html=read(key),r=data[key].report;
    assert.equal(r.byline,'harzva');
    assert.ok(html.includes('href="'+key+'.html" aria-current="page"'));
    assert.ok(html.includes('https://harzva.github.io/ContextStudio/harzva/2026/'+key+'.html'));
    assert.ok(html.includes('href="index.html#harzva"'));
    assert.doesNotMatch(html,/winharzva|winsu|hzh4090/i);
    if(key!=='index'){
      const m=devices[key];
      for(const label of [m.label,m.model,m.family,m.code])if(label)assert.ok(html.includes(label));
    }
    for(const name of [...pages,'github'])assert.ok(html.includes('href="'+name+'.html"'));
    assert.deepEqual(r.sharePrefs,{projects:false,pricing:false,traces:false});
    assert.deepEqual(r.projects,[]);
    assert.equal(r.insights.projects,0);
    assert.deepEqual(r.insights.commandRanking,[]);
    assert.equal(sum(r.tools.map(t=>t.count)),r.total);
    assert.equal(sum(r.hours),r.total);
    assert.equal(sum(r.depth),r.sessions);
    assert.ok(r.insights.tokenUsage.tokenSessions<=r.sessions);
    assert.doesNotMatch(JSON.stringify(r),/[/\\@]|[0-9a-f]{32}|session_id|message_id|rawText|projectPath/);
    for(const s of r.insights.promptTrend.series)for(const month of s.months){
      if(!month)continue;
      assert.equal(month.all.n,(month.first?.n||0)+(month.follow?.n||0));
      for(const b of [month.all,month.first,month.follow].filter(Boolean)){
        assert.equal(b.n,sum(b.bins));
        assert.deepEqual(b.words,[]);
      }
    }
  }
});

test('reconcile the daily union, each selectable month, measured inputs and token totals',()=>{
  assert.deepEqual(checkBook(data),{
    current:expected,overlap:118,removedInputs:0,removedSessions:0,removedDays:124,
  });
  assert.deepEqual([combined.total,combined.sessions,combined.days,combined.tools.length],[35861,7034,297,14]);
  assert.equal(sum(combined.insights.promptTrend.series[0].months.map(m=>m?.all.n||0)),33562);
  assert.equal(combined.estimatedInputs,26);
  for(const field of ['tokens','tokenSessions']){
    assert.equal(sum(expected.map(k=>data[k].report.insights.tokenUsage[field])),combined.insights.tokenUsage[field]);
  }
  assert.deepEqual(combined.insights.tokenUsage,{tokens:87372036547,tokenSessions:2062});
  const periods=JSON.parse(read('index').match(/<script [^>]*id="machine-periods"[^>]*>([^<]*)<\/script>/)[1]);
  assert.deepEqual(Object.keys(periods).sort(),[...pages].sort());
  for(const k of pages){
    const r=data[k].report;
    const active=Array(12).fill(0);
    r.daily.forEach((n,i)=>{if(n)active[new Date(Date.UTC(2026,0,i+1)).getUTCMonth()]++;});
    assert.deepEqual(periods[k],[[r.total,...r.months],[r.days,...active]]);
  }
  const invalid=structuredClone(data);
  invalid.index.report.days++;
  assert.throws(()=>checkBook(invalid));
  const leaked=structuredClone(data);
  leaked['win-lenovo'].report.projects.push({name:'private'});
  assert.throws(()=>checkBook(leaked));
});

test('the separate public GitHub yearbook validates and links back to this edition',()=>{
  const html=read('github');
  const report=validateGitHubYear(JSON.parse(html.match(/<script id="year-data" type="application\/json">([^<]*)<\/script>/)[1]));
  assert.equal(report.login.toLowerCase(),'harzva');
  assert.equal(report.year,2026);
  assert.equal(report.totals.commits,1332);
  assert.ok(html.includes('href="index.html"'));
});

test('a five-bar ranking does not truncate tool totals, percentages or the remaining slice on the cover',()=>{
  const env={
    WrappedThemes:{get:()=>({id:'toybox'})},ringTraces:()=>()=>{},
    matchMedia:()=>({matches:true}),
  };
  for(const asset of ['toybox-scenes','chapters']){
    const file=new URL('../packages/cli/lib/vendor/context-wrapped/docs/'+asset+'.js',import.meta.url);
    runInNewContext(readFileSync(file,'utf8'),env);
  }
  const text=[];
  const ctx=new Proxy({
    fillText:s=>text.push(String(s)),measureText:s=>({width:s.length*8}),
    createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),
  },{get:(o,k)=>k in o?o[k]:()=>{}});
  const canvas={width:720,height:1280,getContext:()=>ctx};
  for(const name of ['mac-mini','index','win-lenovo']){
    const r=data[name].report;
    text.length=0;
    env.WrappedChapters.create(canvas,r,false)(0);
    assert.ok(text.includes('共 '+r.tools.length+' 款工具'));
    assert.ok(text.includes(r.tools[0].name+' '+Math.round(r.tools[0].count*100/r.total)+'%'));
    if(r.tools.length>4)assert.ok(text.some(s=>s.startsWith('其他 ')));
  }
});

test('the Windows computer awaiting records is visible without a zero or a statistical row',()=>{
  const overview=read('index');
  assert.deepEqual(Object.keys(devices).filter(k=>!data[k]),['harzva']);
  assert.match(overview,/已统计 4 \/ 5 台/);
  assert.match(overview,/id="harzva"[^>]*>[\s\S]*?Windows 11 · Ryzen 7 5800H · GTX 1650[\s\S]*?待补记录/);
  assert.doesNotMatch(overview,/data-machine="harzva"|href="harzva\.html"/);
  assert.equal((overview.match(/data-machine="/g)||[]).length,4);
  assert.equal(devices['win-lenovo'].label,'win-联想');
  assert.match(devices['win-lenovo'].hardware,/RTX 3060/);
  assert.equal(devices['linux-4090'].label,'linux-4090');
  assert.throws(()=>checkBook({...data,winsu:data['win-lenovo']}));
  const landing=readFileSync(new URL('../../index.html',site),'utf8');
  for(const href of ['index.html#harzva','linux-4090.html','win-lenovo.html']){
    assert.ok(landing.includes('href="harzva/2026/'+href+'"'));
  }
  assert.doesNotMatch(landing,/winharzva|winsu|hzh4090/i);
});

test('old report links keep the chosen theme and chapter on fixed local targets',()=>{
  for(const [from,to] of [['winsu','win-lenovo'],['hzh4090','linux-4090']]){
    const html=read(from);
    assert.ok(html.includes('href="'+to+'.html"'));
    assert.doesNotMatch(html,/WrappedExample/);
    const script=html.match(/<script>([^<]+)<\/script>/)[1];
    let dest;
    runInNewContext(script,{location:{search:'?theme=celadon',hash:'#usage',replace:value=>{dest=value;}}});
    assert.equal(dest,to+'.html?theme=celadon#usage');
  }
});
