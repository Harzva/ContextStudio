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
      cwd: '/fiction/ProjectNeverShared',
      timestamp: new Date(year, i ? 0 : 1, i ? 1 : 29, 13, j).toISOString(),
      message: { role: 'user', content: (i ? '看看' : '继续') + ' ' + marker },
    })),
  );
  await writeFile(
    join(dir, 'fixture.jsonl.zst'),
    zstdCompressSync(Buffer.from(rows.map((x) => JSON.stringify(x)).join('\n') + '\n')),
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
  await start();
  await job();
  await page.locator('#movieCancel').click();
  await idle();
  await start();
  await job();
  await page.selectOption('#wrappedYear', '2024');
  await idle();
  await page.check('#wrappedCommands');
  await page.fill('#wrappedName', 'Demo');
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
  assert.ok(Math.abs(Number(format.duration) - 32) < 0.08);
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
  const { year, byline, ranking, active } = JSON.parse(html.match(/const D=(.*?),S=\{/)[1]);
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
  await offline.click('#bg');
  await offline.click('#calJump');
  await offline.waitForFunction(() => document.getElementById('clock').textContent === '00:09', null, {
    timeout: 4500,
  });
  await offline.click('#play');
  const rect = await offline.locator('#film').boundingBox();
  await offline.mouse.click(rect.x + (rect.width * 360) / 720, rect.y + (rect.height * 849) / 1280);
  assert.match(await offline.locator('#note').innerText(), /2 月 29 日.*8 条/);
  assert.equal(await offline.locator('#bg').getAttribute('aria-pressed'), 'false');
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
  assert.deepEqual([chosen, empty, total], [2025, [], 2]);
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
