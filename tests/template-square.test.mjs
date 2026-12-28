import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { ALLOWED_THEME_IDS } from '../packages/cli/lib/wrapped-bridge.mjs';
const file=name=>new URL('../site/'+name,import.meta.url);
const read=name=>readFileSync(file(name),'utf8');
const media=name=>assert.ok(statSync(file(name)).size>0,name);
const catalog=runInNewContext(read('template-catalog.js')+'\n;({library,music,covers});',{});
const pages=runInNewContext(read('pages-prompt.js')+'\n;ContextStudioPages;',{});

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
    assert.match(read(page),/src="pages-prompt\.js\?v=annual13"/);
    for(const [,href] of read(page).matchAll(/(?:src|href|poster)="([^"]+)"/g)){
      if(!/^(?:[a-z]+:|#|\.\/#|\.\/$)/i.test(href))media(href.split(/[?#]/)[0]);
    }
  }
});

test('both publishing prompts reuse an existing report and expose only the selected optional summaries',()=>{
  for(const theme of ALLOWED_THEME_IDS){
    for(const standalone of [true,false])for(const usage of [true,false])for(const trends of [true,false]){
      const text=pages.message(theme,standalone,usage,trends);
      const command=text.split('\n').find(line=>line.startsWith('node scripts/pages.mjs '));
      assert.equal(command,'node scripts/pages.mjs --report "<我的报告路径>" --alias "<公开署名>" --theme '+theme+
        (usage?' --include-usage':'')+(trends?' --include-trends':''));
      assert.ok(text.includes(standalone?'ai-2026/report.html':'ContextStudio/report.html'));
      assert.ok(text.includes(standalone?'选择 main 分支根目录':'选择 gh-pages 分支根目录'));
      assert.match(text,/优先复用/);
      assert.match(text,/不能用仓库里的 site\/report.html/);
      assert.match(text,/只提交新目录里的 index.html、report.html 和 .nojekyll/);
      assert.match(text,/不强推/);
    }
  }
  const fallback=pages.message('unsafe --source PRIVATE-DATA');
  assert.doesNotMatch(fallback,/PRIVATE-DATA|--include-usage|--include-trends/);
  assert.match(fallback,/--theme toybox/);
});

test('the README, download and website agree on resuming, private aggregation and opt-in film publication',()=>{
  const readme=read('../README.md');
  const blocks=[...readme.matchAll(/```text\n([\s\S]+?)\n```/g)].map(x=>x[1]);
  assert.equal(blocks[0],read('prompt.txt').trim());
  assert.equal(blocks[1],pages.multi('toybox'));
  assert.match(blocks[2],/scripts\/resume\.mjs --year 2026/);
  assert.match(blocks[2],/只有视频/);
  assert.match(blocks[2],/沿用原仓库/);
  for(const theme of ALLOWED_THEME_IDS){
    const multi=pages.multi(theme);
    const cmds=multi.split('\n').filter(l=>l.startsWith('node scripts/recap.mjs'));
    assert.deepEqual(cmds,['',' --local'].map(local=>
      'node scripts/recap.mjs'+local+' --devices "<私人父目录>" --year 2026 --theme '+theme));
    assert.match(multi,/先接收同一个文件夹/);
    for(const film of [false,true]){
      const text=pages.message(theme,false,true,false,film);
      assert.ok(text.indexOf('scripts/resume.mjs')<text.indexOf('scripts/pages.mjs'));
      assert.ok(text.includes('node scripts/pages.mjs --devices "<私人父目录>" --year 2026 --alias "<公开署名>" --theme '+theme+' --include-usage'));
      assert.ok(text.includes('node scripts/pages.mjs --video "<我的成片路径>" --year 2026'));
      assert.equal(text.includes('有成片时'),film);
      assert.equal(text.includes('不默认公开视频'),!film);
      assert.match(text,/不重复建仓/);
      assert.match(text,/绝不提交私人目录/);
    }
  }
  assert.equal(pages.multi('unknown'),pages.multi('toybox'));
});
