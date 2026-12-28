// Optional developer test, run with local playwright, Chrome and ffprobe.
// No browser automation or external encoder is needed by the installed CLI.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { zstdCompressSync } from 'node:zlib';

const { chromium } = await import(process.env.MOVIE_PLAYWRIGHT || 'playwright');
const cli = resolve(process.argv[2] || 'packages/cli');
const { Studio } = await import(pathToFileURL(join(cli, 'lib/studio.mjs')));
const { serve } = await import(pathToFileURL(join(cli, 'lib/server.mjs')));
const root = await mkdtemp(join(tmpdir(), 'movie-test-'));
const dir = join(root, 'synthetic'),
  studio = new Studio({ home: join(root, 'index') });
const errors = [];
let browser, server, secret;
try {
  await mkdir(dir);
  const years = [2024, 2025];
  const marker = 'SyntheticPrivateMemo';
  const rows = years.flatMap((year, i) =>
    Array.from({ length: i ? 2 : 8 }, (_, j) => ({
      type: 'user',
      sessionId: 'synthetic',
      cwd: '/fiction/CalendarApp',
      timestamp: new Date(year, i ? 0 : 1, i ? 1 : 29, 13, j).toISOString(),
      message: { role: 'user', content: (i ? '看看' : '继续') + ' ' + marker },
    })),
  );
  await writeFile(
    join(dir, 'fixture.jsonl.zst'),
    zstdCompressSync(Buffer.from(rows.map((x) => JSON.stringify(x)).join('\n') + '\n')),
  );
  await writeFile(
    join(dir, 'second.jsonl'),
    JSON.stringify({ ...rows.at(-1), sessionId: 'another', cwd: '/fiction/ProjectNeverShared' }) + '\n',
  );
  await studio.add(dir, { content: true });
  await studio.scan();
  const app = await serve(studio);
  server = app.server;
  const url = new URL(app.url);
  secret = url.hash.slice(1);
  url.searchParams.set('page', 'report');
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 }, acceptDownloads: true });
  page.on('pageerror', (e) => errors.push(e.name));
  await page.goto(url.href);
  const ready = () => page.waitForSelector('#movieGenerate:enabled', { timeout: 6000 });
  const start = () => page.locator('#movieGenerate').click();
  const job = () =>
    page.waitForFunction(() => document.getElementById('movieProgress').value > 1, null, { timeout: 20000 });
  const idle = async () => {
    await ready();
    for (const sel of ['#movieDownload', '#movieHtml', '#movieFrame', '#movieCancel', '#movieProgress'])
      assert.ok(await page.locator(sel).isHidden());
  };
  await idle();
  assert.ok(await page.locator('#movieNames').isChecked());
  assert.ok(await page.locator('#movieAutoIcons').isChecked());
  await page.uncheck('#movieAutoIcons');
  assert.match(await page.locator('#movieIconNote').innerText(), /不联网/);
  assert.equal(await page.locator('#movieExamples').innerText(), 'CalendarApp · ProjectNeverShared');
  await page.uncheck('#movieNames');
  assert.doesNotMatch(await page.locator('#movieExamples').innerText(), /ProjectNeverShared/);
  await page.click('#movieEdit');
  await page.waitForSelector('dialog.film-editor');
  assert.equal(await page.locator('.fe-scenes input').count(), 0);
  assert.equal(await page.locator('.fe-presets [aria-pressed=true]').innerText(), '精选');
  assert.equal(await page.locator('.fe-flags input:checked').count(), 0);
  await page.click('.fe-presets button[value=custom]');
  assert.ok((await page.locator('.fe-scenes input:checked').count()) >= 4);
  await page.keyboard.press('Escape');
  assert.match(await page.locator('#movieHint').innerText(), /年度精选/);
  await start();
  await job();
  await page.locator('#movieCancel').click();
  await idle();
  await start();
  await job();
  await page.selectOption('#wrappedYear', '2024');
  await idle();
  assert.ok(!(await page.locator('#movieNames').isChecked()));
  await page.check('#movieNames');
  assert.equal(await page.locator('#movieExamples').innerText(), 'CalendarApp');
  await page.check('#wrappedCommands');
  await page.fill('#wrappedName', 'Demo');
  assert.equal(await page.inputValue('#movieMusic'), 'starlight');
  await page.selectOption('#movieMusic', 'night');
  const pending = page.waitForEvent('download', { timeout: 180000 });
  await start();
  const download = await pending;
  const filename = download.suggestedFilename();
  assert.match(filename, /^contextstudio-2024-motion\.(mp4|webm)$/);
  const movie = join(root, filename);
  await download.saveAs(movie);
  const { streams, format } = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', movie]),
  );
  assert.equal(streams.length, 2);
  const video = streams.find((s) => s.codec_type === 'video'),
    audio = streams.find((s) => s.codec_type === 'audio');
  assert.ok(video.width >= 720 && video.width * 16 === video.height * 9);
  assert.equal(audio.channels, 2);
  assert.ok(Number(format.duration) > 32);
  assert.deepEqual(
    [video.codec_name, audio.codec_name],
    filename.endsWith('mp4') ? ['h264', 'aac'] : ['vp8', 'opus'],
  );
  const copy = page.waitForEvent('download');
  await page.locator('#movieHtml').click();
  const file = join(root, 'standalone.html');
  await (await copy).saveAs(file);
  const html = await readFile(file, 'utf8');
  assert.ok(!html.includes(secret));
  assert.doesNotMatch(html, /SyntheticPrivateMemo|ProjectNeverShared/);
  const { year, byline, ranking, active, portfolio } = JSON.parse(html.match(/const D=(.*?),S=\{/)[1]);
  assert.ok(portfolio.named);
  assert.deepEqual(portfolio.rows, [{ name: 'CalendarApp', inputs: 8 }]);
  assert.deepEqual(portfolio.distribution, [0, 1, 0, 0]);
  assert.deepEqual(
    { year, byline, ranking, active },
    {
      year: 2024,
      byline: 'Demo',
      ranking: [{ name: '继续', count: 8 }],
      active: [{ date: '2024-02-29', day: 59, n: 8 }],
    },
  );
  const offline = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } });
  offline.on('pageerror', (e) => errors.push(e.name));
  offline.on('request', (r) => {
    if (/^https?:/i.test(r.url())) errors.push('network');
  });
  await offline.goto(pathToFileURL(file).href);
  await offline.waitForFunction(() => D.agents.length && montage.chapters.length > 0);
  assert.ok(
    await offline.evaluate(() => {
      filmFrame(montage.chapters.find((ch) => ch.id === 'agents').end - 0.6);
      return movieMarks.size === 0 && !Object.keys(cut.icons).length;
    }),
  );

  assert.deepEqual(
    await offline.evaluate(() => [0, 1, 30, 25000, 99970, 99999, 100000].map((n) => pct(n, 100000))),
    ['0%', '<0.01%', '0.03%', '25%', '99.97%', '>99.99%', '100%'],
  );
  const timing = await offline.evaluate(() => ({
    length: S.duration,
    count: names.length,
    time: starts[calendarIndex],
    hasTools: montage.chapters.some((x) => x.id === 'agents'),
    hasClock: montage.chapters.some((x) => x.id === 'clock'),
  }));
  assert.ok(timing.hasTools && timing.hasClock && timing.count > 6);
  assert.ok(Math.abs(Number(format.duration) - timing.length) < 0.08);
  assert.equal(await offline.inputValue('#music'), 'night');
  const wave = () => offline.locator('#pulse').innerHTML();
  const first = await wave();
  await offline.selectOption('#music', 'stroll');
  assert.notEqual(await wave(), first);
  await offline.click('#bg');
  assert.equal(await offline.inputValue('#music'), 'none');
  await offline.click('#calJump');
  await offline.waitForFunction(
    (time) => Number(document.getElementById('seek').value) > time + 1.1,
    timing.time,
    {
      timeout: 4500,
    },
  );
  await offline.click('#play');
  const rect = await offline.locator('#film').boundingBox();
  await offline.mouse.click(rect.x + (rect.width * 360) / 720, rect.y + (rect.height * 849) / 1280);
  assert.match(await offline.locator('#note').innerText(), /2 月 29 日.*8 条/);
  assert.equal(await offline.locator('#bg').getAttribute('aria-pressed'), 'false');
  // Only the custom preset expands the checklist. A saved standalone film
  // can be cut down, with pictures, without contacting Studio or a server.
  await offline.click('#customize');
  assert.equal(await offline.locator('.fe-studio').count(), 0);
  assert.ok(await offline.getByLabel('显示工程短名').isChecked());
  await offline.getByLabel('显示工程短名').uncheck();
  await offline.click('.fe-apply');
  await offline.waitForFunction(() => cut.includeProjects === false && projectRows().length === 0);
  await offline.click('#customize');
  assert.equal(await offline.locator('.fe-scenes input').count(), 0);
  await offline.click('.fe-presets [value=short]');
  assert.match(await offline.locator('.fe-apply').innerText(), /6 幕.*32 秒/);
  await offline.click('.fe-presets [value=custom]');
  const selected = offline.locator('.fe-scenes input:checked');
  for (let left = await selected.count(); left > 0; left--) {
    await selected.first().click();
    assert.equal(await selected.count(), left - 1);
  }
  assert.ok(await offline.locator('.fe-apply').isDisabled());
  await offline.getByLabel('智能体搭档', { exact: true }).click();
  const pixel = await offline.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 48;
    const g = cv.getContext('2d');
    g.fillStyle = '#b8311e';
    g.fillRect(0, 0, 48, 48);
    return cv.toDataURL().split(',')[1];
  });
  const picture = {
    name: 'private-filename.png',
    mimeType: 'image/png',
    buffer: Buffer.from(pixel, 'base64'),
  };
  // Replacement uses the same user gesture as the workbench. File names are never labels.
  await offline.click('.fe-icons summary');
  assert.equal(await offline.locator('.fe-icon-list canvas, .fe-remember').count(), 0);
  await offline.setInputFiles('.fe-batch-files', [
    { ...picture, name: 'CLAUDE-code.png' },
    { ...picture, name: 'Claude.png' },
  ]);
  await offline.waitForSelector('.fe-icon-list img');
  assert.match(await offline.locator('.fe-batch-note').innerText(), /匹配 1 项，跳过 1 个文件/);
  await offline.locator('.fe-icon-list button').nth(1).click();
  await offline.setInputFiles('.fe-batch-files', [
    { ...picture, name: 'CLAUDE-code.png' },
    { ...picture, name: 'Claude_Code.jpg' },
  ]);
  await offline.waitForSelector('.fe-error:not(:empty)');
  assert.match(await offline.locator('.fe-error').innerText(), /重名/);
  assert.equal(await offline.locator('.fe-icon-list img').count(), 0);
  const choose = async (file) => {
    const picker = offline.waitForEvent('filechooser');
    await offline.locator('.fe-icon-list button').first().click();
    await (await picker).setFiles(file);
  };
  await choose({ name: 'not-an-icon.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  await offline.waitForSelector('.fe-error:not(:empty)');
  assert.equal(await offline.locator('.fe-icon-list img').count(), 0);
  await choose(picture);
  await offline.waitForSelector('.fe-icon-list img');
  await offline.locator('.fe-icon-list button').nth(1).click();
  assert.equal(await offline.locator('.fe-icon-list img').count(), 0);
  await choose(picture);
  await offline.waitForSelector('.fe-icon-list img');
  await offline.setInputFiles('.fe-picker', Array(7).fill(picture));
  await offline.waitForSelector('.fe-error:not(:empty)');
  assert.equal(await offline.locator('.fe-strip img').count(), 0);
  await offline.setInputFiles('.fe-picker', picture);
  await offline.waitForSelector('.fe-strip img');
  await offline.fill('.fe-strip input', '~/private');
  await offline.click('.fe-apply');
  assert.match(await offline.locator('.fe-error').innerText(), /作品标题/);
  await offline.fill('.fe-strip input', '合成示例');
  await offline.click('.fe-apply');
  await offline.waitForFunction(() => names.length === 4 && calendarIndex < 0);
  assert.ok(
    await offline.evaluate(() => {
      const img = movieMarks.get(D.agents[0].name);
      return (
        img instanceof Image &&
        img.naturalWidth === 160 &&
        img.naturalHeight === 160 &&
        cut.icons[D.agents[0].name] === img.src &&
        !JSON.stringify(cut.icons).includes('private-filename')
      );
    }),
  );
  const custom = await offline.evaluate(() => ({
    chapters: montage.chapters.map((ch) => ch.id),
    duration: S.duration,
    labels: cut.labels,
    clean:
      cut.images[0].startsWith('data:image/jpeg;base64,') &&
      !JSON.stringify(cut).includes('private-filename'),
  }));
  assert.deepEqual(custom.chapters, ['intro', 'agents', 'album', 'outro']);
  assert.deepEqual(custom.labels, ['合成示例']);
  assert.ok(custom.clean && custom.duration < 32);
  assert.ok(await offline.locator('#calJump').isHidden());
  await offline.click('#customize');
  await offline.click('.fe-reset');
  assert.equal(await offline.locator('.fe-strip img').count(), 0);
  await offline.click('.fe-close');
  assert.equal(await offline.evaluate(() => pictures.length), 1);
  assert.equal(await offline.inputValue('#music'), 'none');
  assert.equal(await offline.locator('#bg').getAttribute('aria-pressed'), 'false');
  assert.equal(await offline.locator('#fx').getAttribute('aria-pressed'), 'true');
  const shorter = offline.waitForEvent('download', { timeout: 100000 });
  await offline.click('#save');
  const reedit = await shorter;
  const path = join(root, reedit.suggestedFilename());
  await reedit.saveAs(path);
  const proof = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path]),
  );
  assert.ok(Math.abs(Number(proof.format.duration) - custom.duration) < 0.08);
  assert.equal(proof.streams.length, 2);
  // A device with no audio encoder must still get a usable HTML report.
  // Center the touch target after layout settles to avoid a synthetic swipe.
  const narrow = await browser.newPage({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
    acceptDownloads: true,
  });
  narrow.on('pageerror', (e) => errors.push(e.name));
  await narrow.addInitScript(() => Object.defineProperty(window, 'AudioEncoder', { value: undefined }));
  await narrow.goto(url.href);
  const tap = async (selector) => {
    const button = narrow.locator(selector);
    await button.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await button.tap();
  };
  await narrow.waitForSelector('#movieGenerate:enabled');
  await tap('#movieNames');
  assert.ok(!(await narrow.locator('#movieNames').isChecked()));
  await tap('#movieGenerate');
  await narrow.waitForSelector('#movieMessage[data-error=true]');
  assert.ok(await narrow.locator('#movieDownload').isHidden());
  assert.equal(await narrow.evaluate(() => document.documentElement.scrollWidth), 320);
  const fallback = narrow.waitForEvent('download');
  await tap('#movieHtml');
  const archived = join(root, 'fallback.html');
  await (await fallback).saveAs(archived);
  const {
    year: chosen,
    ranking: empty,
    total,
  } = JSON.parse((await readFile(archived, 'utf8')).match(/const D=(.*?),S=\{/)[1]);
  assert.deepEqual([chosen, empty, total], [2025, [], 3]);
  assert.doesNotMatch(await readFile(archived, 'utf8'), /ProjectNeverShared|工程序号|CalendarApp/);
  await narrow.close();
  await studio.remove(dir);
  await page.click('#movieDownload');
  await page.waitForSelector('#movieMessage[data-error=true]');
  await idle();
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      result: 'PASS',
      format: filename.split('.').at(-1),
      width: video.width,
      height: video.height,
      seconds: Number(format.duration),
      audio: audio.codec_name,
    }),
  );
} catch (error) {
  // Keep the loopback URL and its temporary authorization out of failure logs.
  console.error(
    String(error.message)
      .replaceAll(secret || 'unused', '[redacted]')
      .slice(0, 320),
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
  server?.close();
  server?.closeAllConnections();
  await rm(root, { recursive: true, force: true });
}
