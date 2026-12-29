import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ALLOWED_THEME_IDS, buildWrappedReport, renderWrappedShareHtml } from '../packages/cli/lib/wrapped-bridge.mjs';
const file=name=>new URL('../site/'+name,import.meta.url);
const read=name=>readFileSync(file(name),'utf8');
const media=name=>assert.ok(statSync(file(name)).size>0,name);
const catalog=runInNewContext(read('template-catalog.js')+'\n;({library,music,covers});',{});
const prompt=runInNewContext(read('pages-prompt.js')+'\n;ContextStudioPrompt;',{});

test('catalog identifies usable exports separately from film and cover examples',()=>{
  const {library,music,covers}=catalog;
  assert.equal(library.length,new Set(library.map(x=>x.id)).size);
  const ids=(group,ready=true)=>Array.from(library.filter(x=>x.group===group&&x.ready===ready),x=>x.id).sort();
  assert.deepEqual(ids('report'),[...ALLOWED_THEME_IDS].sort());
  assert.deepEqual(ids('motion'),['vibe']);
  assert.deepEqual(ids('motion',false),['continue','journal']);
  assert.deepEqual(ids('images'),['banner','calendar','card','poster']);
  assert.deepEqual(ids('images',false),['bili']);
  assert.deepEqual(ids('all'),['annual']);
  for (const entry of library) media(entry.src);
  for (const {id} of music) {
    if(id!=='none') media('media/'+id+'.mp3');
    media('media/vibe-'+id+'.mp4');
  }
  for(const [id] of covers)media('art/bili-'+id+'.jpg');
  for(const name of ['art/harzva-images.zip','media/continue.mp4','media/journal.mp4','report.html'])media(name);
  assert.equal(library.find(x=>x.id==='journal').excerpt,true);
  for(const page of ['index.html','templates.html']){
    assert.match(read(page),/src="pages-prompt\.js\?v=mini16"/);
    for(const [,href] of read(page).matchAll(/(?:src|href|poster)="([^"]+)"/g)){
      if(!/^(?:[a-z]+:|#|\.\/#|\.\/$)/i.test(href))media(href.split(/[?#]/)[0]);
    }
  }
});

const question='要把这份年报部署到你自己的 GitHub Pages 吗？';
function verifyOrder(text) {
  const steps=['scripts/resume.mjs --year 2026','scripts/recap.mjs','先给我看成品和保存位置',
    '列出拟公开内容',question,'等我明确同意','再检查 GitHub 登录和仓库','拒绝或未回复','同意后才按 docs/PAGES.md','scripts/pages.mjs','验证后给我仓库和网页链接'];
  let previous=-1;
  for (const step of steps) {
    const index=text.indexOf(step);
    assert.ok(index>previous,step);
    previous=index;
  }
  assert.equal(text.split(question).length,2);
  assert.doesNotMatch(text.slice(0,text.indexOf(question)),/git push|gh repo|scripts\/pages\.mjs|登录 GitHub/);
  assert.match(text,/不建仓、不上传/);
  assert.match(text,/不上传日志、密钥或私人设备包/);
  assert.match(text,/沿用我的年报仓库和网址/);
  assert.match(text,/只发布我同意的文件/);
}

test('the README, download and both website buttons use one annual prompt, including the final choice',()=>{
  const readme=read('../README.md');
  const guide=readme.slice(readme.indexOf('## 做一份自己的'),readme.indexOf('## 把年报或模板放上来'));
  const blocks=[...guide.matchAll(/```text\n([\s\S]+?)\n```/g)].map(x=>x[1]);
  assert.deepEqual(blocks,[read('prompt.txt').trim()]);
  assert.equal(prompt.message(),blocks[0]);
  verifyOrder(blocks[0]);
  assert.match(blocks[0],/已有视频直接用/);
  assert.match(blocks[0],/只有视频.*播放页/);
  assert.doesNotMatch(guide+read('../docs/PAGES.md')+read('index.html')+read('pages-prompt.js'),
    /复制建站提示词|个人建站提示词|建站和本地生成分开|帮我把自己的 2026 AI 年报接着做到/);
  assert.ok(read('../docs/PAGES.md').includes(question));
  assert.ok(read('pages-prompt.js').includes('<details class="ph-prefs">'));
  const template=read('templates.js');
  const fn=template.slice(template.indexOf('function promptFor('),template.indexOf('function card('));
  const result=runInNewContext(fn+'\npromptFor("all");',{
    state:{report:'toybox'},song:{id:'starlight'},selected:{group:'all'},ContextStudioPrompt:prompt,preferences:{read:()=>({})}
  });
  assert.equal(result,blocks[0]);
});

test('preferences change the proposed public scope, never opt a user into publishing',()=>{
  for(const theme of ALLOWED_THEME_IDS){
    for(const music of catalog.music.map(x=>x.id))for(let mask=0;mask<16;mask++){
      const [standalone,usage,trends,film]=[1,2,4,8].map(bit=>Boolean(mask&bit));
      const opts={theme,music,standalone,usage,trends,film};
      for(const kind of ['all','report','motion','devices']){
        const text=prompt.message({...opts,kind});
        verifyOrder(text);
        assert.ok(text.includes('--theme '+theme));
        assert.equal(text.includes('--music '),['all','motion'].includes(kind)&&music!=='starlight');
        assert.equal(text.includes('--include-usage'),kind!=='motion'&&usage);
        assert.equal(text.includes('--include-trends'),kind!=='motion'&&trends);
        assert.equal(text.includes('ai-2026'),standalone);
        assert.equal(text.includes('gh-pages'),!standalone);
        if(kind==='motion'){
          assert.match(text,/公开视频会保留画面/);
          assert.doesNotMatch(text,/小模书|--listed/);
        }
        else {
          assert.match(text,/小模书.*展示哪几份/);
          assert.match(text,/scripts\/xiaomoshu\.mjs.*contextstudio xiaomoshu.*年报 ID/);
          assert.match(text,/同意收录才加 --listed.*同意公开原片才加 --video/);
          assert.equal(text.includes('建议附上原片'),film);
          assert.equal(text.includes('默认只公开脱敏网页'),!film);
        }
        if(kind==='devices'){
          const cmds=text.split('\n').filter(l=>l.startsWith('node scripts/recap.mjs'));
          assert.deepEqual(cmds,['',' --local'].map(local=>
            'node scripts/recap.mjs'+local+' --devices "<私人父目录>" --year 2026 --theme '+theme));
          assert.match(text,/先接收同一个文件夹/);
        }
      }
    }
  }
  const outside='unsafe --source PRIVATE-DATA';
  assert.equal(prompt.message({theme:outside,music:outside,kind:outside}),prompt.message());
  for(const kind of ['images','copy']){
    const text=prompt.message({kind,music:outside,image:outside,usage:true,film:true});
    assert.match(text,new RegExp('--format '+kind));
    assert.doesNotMatch(text,/GitHub Pages|PRIVATE-DATA|--music|--include-usage|motion\.html/);
  }
});

test('the published examples and offline reader carry the same prompt for the chosen year and skin',()=>{
  execFileSync(process.execPath,[fileURLToPath(file('../scripts/sync-annual-prompt.mjs')),'--check']);
  for(const year of [2025,2026,2028]){
    const theme=year===2025?'dusk':year===2028?'paper':'toybox';
    const report=buildWrappedReport({year,daily:[1],sessions:{n:1,userInputs:1}},{year,theme});
    const html=renderWrappedShareHtml({report,theme});
    const actual=html.match(/<blockquote id="agent-request">([\s\S]*?)<\/blockquote>/)?.[1];
    assert.equal(actual, prompt.message({theme}).replaceAll('2026',String(year)));
    assert.match(html,/<details class="yearbook-prompt"><summary>查看提示词<\/summary>/);
    assert.equal(html.split('id="agent-request"').length,2);
  }
});
