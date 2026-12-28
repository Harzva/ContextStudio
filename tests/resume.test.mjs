import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildWrappedReport, DEFAULT_WRAPPED_DIR, renderWrappedShareHtml } from '../packages/cli/lib/wrapped-bridge.mjs';
import { buildMovieData } from '../packages/cli/lib/annual-movie.mjs';

const cli = fileURLToPath(new URL('../scripts/resume.mjs', import.meta.url));
const standard = 'ContextStudio-2026-A1b2C3';

async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'contextstudio-resume-PRIVATE-'));
  t.after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
  const downloads = join(home, 'Downloads');
  const put = async (file, value) => {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, value);
  };
  const run = (args, status = 0) => {
    const { status: actual, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], {
      cwd: home, encoding: 'utf8', timeout: 15000,
      env: { HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot, PATH: join(home, 'no-tools') },
    });
    const text = stdout + stderr;
    assert.equal(actual, status, text);
    assert.ok(!text.includes(home));
    assert.doesNotMatch(text, /PRIVATE-|[\x00-\x09\x1b]|WrappedExample|CW_REPORTS|\$\(.*\)/);
    return text;
  };
  const inventory = (dir, status) => run(['--year', '2026', ...(dir ? ['--dir', dir] : [])], status);
  return { home, downloads, put, run, inventory };
}

function source(year = 2026, offset = 0) {
  const daily = Array(year === 2024 ? 366 : 365).fill(0);
  daily[offset] = 5;
  return {
    year, daily, hours: [5, ...Array(23).fill(0)], depth: [0, 1, 0, 0], longest: 5,
    sessions: { n: 1, userInputs: 5 }, tools: [{ name: 'Codex', count: 5 }],
  };
}
const report = (year = 2026) => buildWrappedReport(source(year), { year, name: 'PRIVATE-AUTHOR' });
const page = (data = report()) => '<script>process.exit(77)</script><script nonce="PRIVATE-NONCE">' +
  'globalThis.WrappedExample = ' + JSON.stringify(data) + ';</script>';
const motion = (offset = 0) => '<script nonce="PRIVATE-MOTION">\n\'use strict\';\nconst D=' +
  JSON.stringify(buildMovieData(source(2026, offset), { year: 2026, name: 'PRIVATE-AUTHOR' })) +
  ',S={};\nprocess.exit(88);</script>';
const mp4 = Buffer.concat([Buffer.from('000000186674797069736f6d', 'hex'), Buffer.alloc(1024)]);
const webm = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.from('webm'), Buffer.alloc(1024)]);

test('default search is bounded to matching direct children of Downloads and missing output is normal', async t => {
  const { home, downloads, inventory, put } = await fixture(t);
  assert.match(inventory(), /未发现.*年报/);
  for (const dir of [home, downloads, join(home, '.codex', standard), join(downloads, 'ContextStudio-2025-123456'),
    join(downloads, 'ContextStudio-pages-2026-abc123'), join(downloads, standard, 'private', standard)]) {
    await put(join(dir, 'report.html'), page());
  }
  await put(join(downloads, standard, 'PRIVATE-unrelated.mp4'), mp4);
  const result = inventory();
  assert.match(result, /未发现.*年报/);
  assert.doesNotMatch(result, /report\.html 候选|视频候选|多个候选|--report |--video /);
  assert.match(result, /若另有.*私有汇总包.*没有读取/);
  assert.match(result, /node scripts\/pages\.mjs --devices "私人父目录" --year 2026 --alias "公开昵称"/);
});

test('images and captions are inventory candidates without reading or disclosing their contents', async t => {
  const { downloads, inventory, put } = await fixture(t);
  const dir=join(downloads,standard);
  const files=['captions.txt','poster-9x16.png','card-1x1.svg','calendar-4x5.png','banner-16x9.svg'];
  for(const name of [...files,'PRIVATE-note.svg'])await put(join(dir,name),'PRIVATE-CONTENT');
  await put(join(dir,'banner-16x9.png'),'');
  await put(join(downloads,'captions.txt'),'PRIVATE-DOWNLOAD');
  await put(join(downloads,'ContextStudio-2025-123456','card-1x1.png'),'PRIVATE-OTHER-YEAR');
  const result=inventory();
  for(const name of files)assert.ok(result.includes(name));
  assert.match(result,/图文候选.*只核对了文件名与大小/);
  assert.match(result,/盘点不完整/);
  assert.match(result,/明确同意后再发布/);
  assert.doesNotMatch(result,/banner-16x9\.png|card-1x1\.png|未发现年报|多个候选目录|已上传/);
  assert.equal(await readFile(join(dir,'captions.txt'),'utf8'),'PRIVATE-CONTENT');
});

test('real local export structure, year, matching motion and both video types are inventoried without mutation', async t => {
  const { downloads, inventory, put } = await fixture(t);
  const dir = join(downloads, standard);
  const html = renderWrappedShareHtml({ report: report(), wrappedDir: DEFAULT_WRAPPED_DIR });
  const files = { 'report.html': html, 'motion.html': motion(), 'annual.mp4': mp4, 'annual.webm': webm,
    'PRIVATE-pack.json': 'PRIVATE-CONTENT', '.PRIVATE-HIDDEN.mp4': mp4 };
  for (const [name, bytes] of Object.entries(files)) await put(join(dir, name), bytes);
  const result = inventory();
  assert.match(result, /ContextStudio-2026-A1b2C3/);
  assert.match(result, /report\.html 候选，2026 年，1 场对话，5 条输入/);
  assert.match(result, /motion\.html 候选/);
  assert.match(result, /视频候选 2 个（MP4 × 1、WebM × 1）.*只检查了文件头/);
  assert.match(result, /多个视频.*本人选择/);
  assert.match(result, /不能证明归属/);
  assert.match(result, /scripts\/pages\.mjs --report /);
  assert.match(result, /--report 命令末尾加 --video "视频文件"/);
  assert.match(result, /核对成片年份、画面和声音/);
  assert.doesNotMatch(result, /统计不一致|未发现|缺少|已上传/);
  assert.deepEqual((await readdir(dir)).sort(), Object.keys(files).sort());
  for (const [name, bytes] of Object.entries(files)) assert.deepEqual(await readFile(join(dir, name)), Buffer.from(bytes));
});

test('explicit output folder accepts renamed videos, reports missing exports and never echoes untrusted names', async t => {
  const { home, inventory, put } = await fixture(t);
  const dir = join(home, 'PRIVATE-$(echo never)');
  await put(join(dir, 'PRIVATE-$(echo never).MP4'), mp4);
  await put(join(dir, 'PRIVATE-竖版.MOV'), mp4);
  await put(join(dir, 'PRIVATE-text.mp4'), Buffer.alloc(1200));
  await put(join(dir, 'PRIVATE-empty.webm'), '');
  await put(join(dir, '.PRIVATE-hidden.webm'), webm);
  const result = inventory(dir);
  assert.match(result, /缺少 report\.html/);
  assert.match(result, /视频候选 2 个（MOV × 1、MP4 × 1）/);
  assert.match(result, /另有 2 个视频文件无法核对/);
  assert.match(result, /视频无法还原年报的逐日统计/);
  assert.match(result, /node scripts\/pages\.mjs --video "视频文件" --year 2026 --alias "公开昵称"/);
  assert.doesNotMatch(result, /--report |WebM ×/);
});

test('explicit parent never joins outputs across candidates, recurses or reads unrelated videos', async t => {
  const { home, inventory, put } = await fixture(t);
  const parent = join(home, 'PRIVATE-output');
  await put(join(parent, 'PRIVATE-other.mp4'), mp4);
  await put(join(parent, standard, 'report.html'), '<script>window.CW_REPORTS = ' + JSON.stringify([report()]) + ';</script>');
  await put(join(parent, 'ContextStudio-2026-PRIVATE-$(echo no)', 'motion.html'), motion());
  await put(join(parent, 'ContextStudio-2026-empty', 'nested', 'annual.mp4'), mp4);
  const result = inventory(parent);
  assert.match(result, /report\.html 候选/);
  assert.match(result, /多个候选目录，未自动选择或拼接/);
  assert.match(result, /缺少 report\.html/);
  assert.match(result, /motion\.html 重新导出/);
  assert.doesNotMatch(result, /视频候选|ContextStudio-2026-empty/);
  assert.doesNotMatch(inventory(join(parent, standard)), /多个候选目录|motion\.html 候选/);
});

test('pages input validation rejects ambiguous, broken, oversized, different-year and public examples', async t => {
  const { home, inventory, put } = await fixture(t);
  const file = join(home, 'report.html');
  for (const html of [page(report(2024)), page() + page(), page([report(), report()]),
    page({ ...report(), total: 7 }), page({ ...report(), daily: [] }), '<script>globalThis.WrappedExample=PRIVATE-BAD;</script>',
    renderWrappedShareHtml({ report: report(), publicCase: true, wrappedDir: DEFAULT_WRAPPED_DIR })]) {
    await put(file, html);
    const result = inventory(home);
    assert.match(result, /年份不符|无法核对|公开版或示例/);
    assert.doesNotMatch(result, /report\.html 候选|--report |--video /);
  }
  await truncate(file, 16 * 1024 * 1024 + 1);
  assert.match(inventory(home), /无法核对/);
});

test('movie data requires the standalone player format and conflicting daily statistics trigger review', async t => {
  const { home, inventory, put } = await fixture(t);
  await put(join(home, 'report.html'), page());
  const file = join(home, 'motion.html');
  await put(file, motion(3));
  assert.match(inventory(home), /统计不一致/);
  for (const bad of [page(), motion() + motion(), motion().split(',S=')[0] + ',S={', motion().replace('"total":5', '"total":3')]) {
    await put(file, bad);
    assert.match(inventory(home), /motion\.html 无法核对/);
  }
});

test('the alpha.6–12 movie meter is inert data, including when it is the only surviving export', async t => {
  const { home, inventory, put } = await fixture(t);
  const file = join(home, 'motion.html');
  const saved = motion().replace('PRIVATE-AUTHOR', 'PRIVATE-},S={fake},E=[2]')
    .replace(',S={};', ',S={"calendar":[8.5]},E=' + JSON.stringify(Array(1920).fill(17)) + ';');
  await put(file, saved.replaceAll('\n', '\r\n'));
  const hits = inventory(home);
  assert.match(hits, /motion\.html 候选，2026 年，1 场对话，5 条输入/);
  assert.match(hits, /motion\.html 重新导出/);
  assert.doesNotMatch(hits, /无法核对/);
  await put(join(home, 'report.html'), page());
  assert.doesNotMatch(inventory(home), /统计不一致/);
  for (const bad of [saved.replace('17,17', '17,256'), saved.replace('17,17', '17'),
    saved.replace('17,17', 'process.exit(42),17'), saved.replace('8.5', 'process.exit(42)'),
    saved.replace('];\n', '];alert(1);\n')]) {
    await put(file, bad);
    assert.match(inventory(home), /motion\.html 无法核对/);
  }
});

test('a multi-device site requires the matching annual marker and linked local device files', async t => {
  const { downloads, inventory, put } = await fixture(t);
  const dir = join(downloads, standard, 'site');
  const first = 'device-0123456789abcdef.html', second = 'device-fedcba9876543210.html';
  const marker = '<meta name="contextstudio-devices" content="2026">';
  const links = '<a href="./' + first + '?theme=toybox#year">PRIVATE-A</a><a href="' + second + '">PRIVATE-B</a>';
  const index = join(dir, 'index.html');
  await put(index, marker + links);
  await put(join(dir, first), '<html>PRIVATE-A</html>');
  assert.doesNotMatch(inventory(), /发现待核对的多机站点/);
  await put(join(dir, second), '<html>PRIVATE-B</html>');
  for (const html of [links, marker, marker + marker + links, marker.replace('2026', '2025') + links, marker + '<a href="../' + first + '">PRIVATE</a>']) {
    await put(index, html);
    assert.doesNotMatch(inventory(), /发现待核对的多机站点/);
  }
  await put(index, marker + links);
  assert.match(inventory(), /待核对的多机站点.*2 个设备页/);
  assert.doesNotMatch(inventory(), /--devices |--report |--video /);
  assert.match(inventory(dir), /待核对的多机站点.*2 个设备页/);
});

test('symbolic links cannot lead to a root, output, file or device outside the selected directory',
  { skip: process.platform === 'win32' && 'file symlinks require developer mode' }, async t => {
    const { downloads, home, inventory, put } = await fixture(t);
    const outside = join(home, 'PRIVATE-outside'), output = join(downloads, standard);
    await put(join(outside, 'report.html'), page());
    await put(join(outside, 'annual.mp4'), mp4);
    await mkdir(join(output, 'site'), { recursive: true });
    await symlink(outside, join(downloads, 'ContextStudio-2026-linked'), 'dir');
    await symlink(join(outside, 'report.html'), join(output, 'report.html'));
    await symlink(join(outside, 'annual.mp4'), join(output, 'annual.mp4'));
    const device = 'device-0123456789abcdef.html';
    await put(join(output, 'site', 'index.html'), '<meta name="contextstudio-devices" content="2026"><a href="' + device + '">A</a>');
    await symlink(join(outside, 'report.html'), join(output, 'site', device));
    const text = inventory();
    assert.doesNotMatch(text, /report\.html 候选|视频候选|待核对的多机站点|--report |--video /);
    assert.match(text, /盘点不完整/);
    await symlink(downloads, join(home, 'PRIVATE-link'), 'dir');
    inventory(join(home, 'PRIVATE-link', standard), 1);
    inventory(join(home, 'PRIVATE-link'), 1);
  });

test('Darwin temp alias reaches the same standard output but never follows a nested symlink',
  { skip: process.platform !== 'darwin' }, async t => {
    const { put, inventory } = await fixture(t);
    const dir = await mkdtemp('/private/tmp/contextstudio-resume-PRIVATE-');
    t.after(() => rm(dir, { recursive: true, force: true }));
    const alias = dir.slice('/private'.length);
    await put(join(dir, standard, 'report.html'), page());
    assert.match(inventory(alias), /report\.html 候选/);
    assert.equal(inventory(join(alias, standard)), inventory(join(dir, standard)));
    await symlink(join(dir, standard), join(dir, 'PRIVATE-link'), 'dir');
    inventory(join(alias, 'PRIVATE-link'), 1);
  });

test('bad parameters, inaccessible and hidden roots fail privately', async t => {
  const { home, run, inventory, put } = await fixture(t);
  await put(join(home, '.ssh', 'PRIVATE-folder', 'report.html'), page());
  inventory(join(home, '.ssh', 'PRIVATE-folder'), 1);
  inventory(join(home, 'PRIVATE-missing'), 1);
  for (const args of [[], ['--year', 'PRIVATE-2026'], ['--year', '2026', '--year', '2025'],
    ['--year', '2026', '--dir', home, '--dir', home], ['--year', '2026', '--local']]) run(args, 1);
  assert.match(run(['--help']), /--dir.*成品目录/);
});
