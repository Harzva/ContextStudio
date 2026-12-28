import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { devices } from '../scripts/device-case/devices.mjs';
import { checkBook } from '../scripts/device-case/reader.mjs';
import { validateGitHubYear } from '../scripts/github-page.mjs';

const site=new URL('../site/harzva/2026/', import.meta.url);
const read=name=>readFileSync(new URL(name+'.html',site),'utf8');
const expected=['mac-mini','win-lenovo','linux-4090','mac-studio','harzva'];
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
    assert.ok(html.includes('href="harzva.html"'));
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
    current:expected,overlap:140,removedInputs:0,removedSessions:0,removedDays:171,
  });
  assert.deepEqual([combined.total,combined.sessions,combined.days,combined.tools.length],[36483,7119,298,14]);
  assert.equal(sum(combined.insights.promptTrend.series[0].months.map(m=>m?.all.n||0)),34168);
  assert.equal(combined.estimatedInputs,26);
  for(const field of ['tokens','tokenSessions']){
    assert.equal(sum(expected.map(k=>data[k].report.insights.tokenUsage[field])),combined.insights.tokenUsage[field]);
  }
  assert.deepEqual(combined.insights.tokenUsage,{tokens:87842457423,tokenSessions:2116});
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
  for(const name of ['mac-mini','index','win-lenovo','harzva']){
    const r=data[name].report;
    text.length=0;
    env.WrappedChapters.create(canvas,r,false)(0);
    assert.ok(text.includes('共 '+r.tools.length+' 款工具'));
    assert.ok(text.includes(r.tools[0].name+' '+Math.round(r.tools[0].count*100/r.total)+'%'));
    if(r.tools.length>4)assert.ok(text.some(s=>s.startsWith('其他 ')));
  }
});

test('the two Windows reports stay distinct and the previous device anchor reaches the HONOR row',()=>{
  const overview=read('index');
  assert.deepEqual(Object.keys(devices),expected);
  assert.match(overview,/id="harzva" data-machine="harzva"[\s\S]*?href="harzva\.html"/);
  assert.doesNotMatch(overview,/待补记录|尚未取得会话记录|已统计 4 \/ 5 台/);
  assert.equal((overview.match(/data-machine="/g)||[]).length,5);
  const pc=data.harzva.report;
  assert.deepEqual([pc.total,pc.sessions,pc.days,pc.tools.length],[622,85,48,4]);
  assert.deepEqual(pc.tools.map(t=>[t.name,t.count]),[['Codex',395],['WorkBuddy',216],['Kimi Code',10],['Claude Code',1]]);
  assert.match(read('harzva'),/HONOR · HYM-WXX/);
  assert.match(read('harzva'),/Ryzen 7 5800H · GTX 1650/);
  assert.doesNotMatch(read('harzva'),/harzva · harzva/);
  assert.equal(data['win-lenovo'].report.total,514);
  const only=pc.daily.flatMap((n,i)=>n&&expected.every(k=>k==='harzva'||!data[k].report.daily[i])?[i]:[]);
  assert.deepEqual(only,[144]); // 25 May 2026
  assert.equal(devices['win-lenovo'].label,'win-联想');
  assert.match(devices['win-lenovo'].hardware,/RTX 3060/);
  assert.equal(devices['linux-4090'].label,'linux-4090');
  assert.throws(()=>checkBook({...data,winsu:data['win-lenovo']}));
  const landing=readFileSync(new URL('../../index.html',site),'utf8');
  for(const href of ['harzva.html','linux-4090.html','win-lenovo.html']){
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

test('the device guide and website agree with the published totals and day union',()=>{
  const doc=readFileSync(new URL('../docs/DEVICE-EDITION.md',import.meta.url),'utf8');
  const home=readFileSync(new URL('../site/index.html',import.meta.url),'utf8');
  const n=x=>x.toLocaleString('en-US');
  const {total,sessions,days}=combined;
  const before=sum(expected.map(key=>data[key].report.days));
  assert.ok(doc.includes('| **五机汇总** | | **'+n(total)+'** | **'+n(sessions)+'** | **'+days+'** |'));
  assert.ok(doc.includes(before+' 个分机活跃日合成 '+days+' 天'));
  assert.ok(home.includes(n(total)+' 条输入、'+n(sessions)+' 场对话。'+days+' 个活跃日'));
  assert.ok(home.includes('活跃日加起来是 '+before+' 天'));
  assert.ok(home.includes('合起来是 <strong>'+days+' 天</strong>'));
});
