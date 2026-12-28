#!/usr/bin/env node
// Inventory only. Never execute a candidate's HTML or pass its text to a shell.
import { constants } from 'node:fs';
import { lstat, open, opendir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join, parse, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { shareCards } from './recap/cards.mjs';
import { projectEntry } from './recap/gallery.mjs';

const help = [
  'node scripts/resume.mjs --year 2026 [--dir "成品目录或输出父目录"]',
  '默认只查下载目录内同年的 ContextStudio-年份-* 文件夹。',
  '同时列出标准分享图和配文候选，只核对文件名与大小，不读取图文内容。',
  '--dir 只查指定目录本身和它下一层的同年标准目录，另可识别改名的 MP4、WebM、MOV、M4V。',
  '只读盘点，不读取会话、不打开网页、不修改文件、不访问 GitHub。',
  '结果仅供本人核对，不能证明文件归属、视频内容或已有的发布状态。',
].join('\n');

const MiB = 1024 * 1024;
const cardFiles = Object.values(shareCards).flatMap(({ slug }) => [slug + '.png', slug + '.svg']);
const knownFiles = new Set(['report.html', 'motion.html', 'site', 'index.html', 'captions.txt', ...cardFiles]);
const example = fileURLToPath(new URL('../site', import.meta.url));
let bytesLeft = 128 * MiB, entriesLeft = 20000, videosLeft = 64;
let incomplete = false;
let candidates = 0, reports = 0, sites = 0, shareableVideos = 0;
const skip = () => { incomplete = true; };

// Check each component before descending. Darwin's system temp directories
// also have fixed aliases. Use their physical paths without trusting a link.
async function locate(input) {
  if (!input.trim() || /^(?:\\\\|\/\/)/.test(input)) throw Error();
  let path = resolve(input);
  if (process.platform === 'darwin' && /^\/(?:tmp|var)(?:\/|$)/.test(path)) path = '/private' + path;
  let current = parse(path).root;
  if (path === current || /^\\\\/.test(current)) throw Error();
  for (const part of path.slice(current.length).split(sep)) {
    if (part.startsWith('.') || (process.platform === 'win32' && part.includes(':'))) throw Error();
    current = join(current, part);
    if (!(await lstat(current)).isDirectory()) throw Error();
  }
  return path;
}

async function regular(file, max) {
  const info = await lstat(file);
  if (!info.isFile() || info.nlink !== 1 || !info.size || info.size > max) throw Error();
  return info;
}

async function read(file, max, header = false) {
  const info = await regular(file, max);
  const size = header ? Math.min(512, info.size) : info.size;
  if (size > bytesLeft) { skip(); throw Error(); }
  if (header && info.size < 1000) throw Error();
  bytesLeft -= size;
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.dev !== info.dev || stat.ino !== info.ino || stat.size !== info.size) throw Error();
    const buf = Buffer.alloc(size);
    for (let at = 0; at < size;) {
      const { bytesRead } = await handle.read(buf, at, size - at, at);
      if (!bytesRead) throw Error();
      at += bytesRead;
    }
    return header ? buf : buf.toString('utf8');
  } finally {
    await handle.close();
  }
}

// Accept the same two inert assignments as pages.mjs and validate the same
// statistics. Nothing from the original byline, HTML or filename is printed.
function reportData(html) {
  const matches = html.matchAll(/<script\b[^<>]*>\s*(?:globalThis\.WrappedExample|window\.CW_REPORTS)\s*=/gi);
  const first = matches.next().value;
  if (!first || !matches.next().done) throw Error();
  const tail = html.slice(first.index + first[0].length);
  const end = tail.search(/<\/script\s*>/i);
  if (end < 0 || end > 2 * MiB) throw Error();
  const data = JSON.parse(tail.slice(0, end).trim().replace(/;$/, ''));
  const report = Array.isArray(data) && data.length === 1 ? data[0] : data;
  if (!Array.isArray(report?.tools) || report.tools.length > 64) throw Error();
  projectEntry(report, 'Reader');
  return report;
}

// The standalone player embeds one JSON object before the sound cues.
function motionData(html) {
  const starts = html.matchAll(/<script\b[^<>]*>\s*'use strict';\s*const D=/g);
  const first = starts.next().value;
  if (!first || !starts.next().done) throw Error();
  const start = first.index + first[0].length;
  const end = html.indexOf('\n', start);
  if (end < 0 || end - start > 2 * MiB || !html.includes('</script>', end)) throw Error();
  const line = html.slice(start, end).replace(/\r$/, '');
  // A project name can contain the separators. Only inspect the fixed
  // declarations after the last D/S boundary, never run the player.
  const boundary = line.lastIndexOf('},S={');
  if (boundary < 0 || !line.endsWith(';')) throw Error();
  const tail = line.slice(boundary + 4, -1);
  const meterAt = tail.lastIndexOf('},E=');
  const cues = JSON.parse(meterAt < 0 ? tail : tail.slice(0, meterAt + 1));
  if (!cues || typeof cues !== 'object' || Array.isArray(cues)) throw Error();
  // The alpha.6–12 player also stored a byte-valued audio meter.
  if (meterAt >= 0) {
    const meter = JSON.parse(tail.slice(meterAt + 4));
    if (!Array.isArray(meter) || meter.length !== 1920 ||
        !meter.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) throw Error();
  }
  const data = JSON.parse(line.slice(0, boundary + 1));
  const { year, total, sessions, active, days } = data;
  if (!Number.isInteger(year) || year < 2000 || year > 2099 ||
      !Number.isSafeInteger(total) || !Number.isSafeInteger(sessions) || sessions < 1 || sessions > total ||
      !Array.isArray(active) || !active.length || active.length !== days || days > 366) throw Error();
  let last = -1, sum = 0;
  for (const { day, date, n } of active) {
    if (!Number.isInteger(day) || day <= last || day > 365 || !Number.isSafeInteger(n) || n <= 0 ||
        date !== new Date(Date.UTC(year, 0, day + 1)).toISOString().slice(0, 10) || !date.startsWith(year + '-')) throw Error();
    last = day;
    sum += n;
  }
  if (sum !== total) throw Error();
  return data;
}

async function videoFormat(folder, name) {
  const bytes = await read(join(folder, name), 1024 * MiB, true);
  const format = name.split('.').at(-1).toUpperCase();
  if (format === 'WEBM') {
    if (bytes.readUInt32BE(0) !== 0x1a45dfa3 || !bytes.includes('webm')) throw Error();
    return 'WebM';
  }
  if (bytes.readUInt32BE(0) < 16 || bytes.readUInt32BE(0) > bytes.length ||
      bytes.toString('latin1', 4, 8) !== 'ftyp' ||
      !/^(?:isom|iso[2-9]|mp4[12]|avc1|M4V |qt  |MSNV|dash)$/.test(bytes.toString('latin1', 8, 12))) throw Error();
  return format;
}

async function deviceSite(folder, year) {
  if (!(await lstat(folder)).isDirectory()) throw Error();
  const html = await read(join(folder, 'index.html'), 16 * MiB);
  const markers = html.matchAll(/<meta name="contextstudio-devices" content="(20\d\d)">/g);
  const marker = markers.next().value;
  if (!marker || Number(marker[1]) !== year || !markers.next().done) return 0;
  const links = new Set();
  for (const tag of html.matchAll(/<a\b[^<>]{1,1024}>/gi)) {
    const file = tag[0].match(/\shref=["'](?:\.\/)?(device-[0-9a-f]{16}\.html)(?:[?#][^"']*)?["']/)?.[1];
    if (file) links.add(file);
    if (links.size > 128) throw Error();
  }
  for (const file of links) await regular(join(folder, file), 16 * MiB);
  return links.size;
}

async function list(folder, year, { children = false, explicit = false } = {}) {
  const dirs = [], videos = [], names = new Set();
  for await (const entry of await opendir(folder)) {
    if (--entriesLeft < 0) { skip(); break; }
    const name = entry.name;
    if (name.startsWith('.')) continue;
    if (children && name.startsWith('ContextStudio-' + year + '-')) {
      if (entry.isSymbolicLink() || dirs.length >= 32) skip();
      else if (entry.isDirectory()) dirs.push(name);
    }
    if (children && !explicit) continue;
    if (knownFiles.has(name)) names.add(name);
    if (/\.(mp4|webm|mov|m4v)$/i.test(name)) videos.push(name);
  }
  // A parent such as Downloads can contain unrelated movies. Only inspect
  // arbitrary names in an explicitly selected output folder.
  const custom = explicit && (!dirs.length || names.has('report.html') || names.has('motion.html'));
  const standard = new RegExp('^(annual|contextstudio-' + year + '(-motion)?)\\.(mp4|webm)$', 'i');
  return { dirs: dirs.sort(), videos: custom ? videos : videos.filter(name => standard.test(name)), names };
}

async function inspect(folder, { names, videos }, year, label) {
  const lines = [];
  let report, motion;
  const site = basename(folder) === 'site' && names.has('index.html') ? folder :
    names.has('site') ? join(folder, 'site') : null;
  if (site && site !== example) {
    try {
      const count = await deviceSite(site, year);
      if (count) {
        sites++;
        lines.push('发现待核对的多机站点，入口 index.html 链接了 ' + count + ' 个设备页。');
      }
    } catch { skip(); }
  }
  for (const file of ['report.html', 'motion.html']) {
    if (!names.has(file)) continue;
    try {
      const html = await read(join(folder, file), file === 'report.html' ? 16 * MiB : 32 * MiB);
      if (file === 'report.html' && /<button class="yr-link"/.test(html)) {
        lines.push('report.html 是公开版或示例，请另核对原始年报。');
        continue;
      }
      const data = file === 'report.html' ? reportData(html) : motionData(html);
      if (data.year !== year) {
        lines.push(file + ' 的年份不符，已跳过。');
        continue;
      }
      lines.push(file + ' 候选，' + year + ' 年，' + data.sessions + ' 场对话，' + data.total + ' 条输入。');
      if (file === 'report.html') report = data;
      else motion = data;
    } catch { lines.push(file + ' 无法核对，可能格式不完整、文件超限或不是普通文件。'); }
  }
  // The first run may have produced only captions or images. Report metadata
  // for exact export names without reading the text or parsing untrusted SVG.
  const assets = [];
  for (const name of ['captions.txt', ...cardFiles]) {
    if (!names.has(name)) continue;
    try {
      await regular(join(folder, name), name === 'captions.txt' ? MiB : 32 * MiB);
      assets.push(name);
    } catch { skip(); }
  }
  if (assets.length) {
    lines.push('图文候选 ' + assets.join('、') + '。只核对了文件名与大小，内容和年份待核对。');
  }
  const formats = new Map();
  let rejected = 0, count = 0;
  for (const name of videos) {
    if (--videosLeft < 0) { skip(); break; }
    try {
      const type = await videoFormat(folder, name);
      formats.set(type, (formats.get(type) ?? 0) + 1);
      count++;
    } catch { rejected++; }
  }
  if (count) {
    const detail = [...formats].sort().map(([key, n]) => key + ' × ' + n).join('、');
    lines.push('视频候选 ' + count + ' 个（' + detail + '），只检查了文件头，年份和内容待核对。');
    shareableVideos += (formats.get('MP4') ?? 0) + (formats.get('WebM') ?? 0);
    if (formats.has('MOV') || formats.has('M4V')) lines.push('视频页只接受 MP4 或 WebM。');
    if (count > 1) lines.push('有多个视频，请本人选择要使用的版本。');
  }
  if (rejected) lines.push('另有 ' + rejected + ' 个视频文件无法核对，已跳过。');
  if (!lines.length) return;
  if (!names.has('report.html')) lines.push('缺少 report.html。');
  if (report && motion && (report.total !== motion.total || report.sessions !== motion.sessions ||
      report.days !== motion.days || motion.active.some(({ day, n }) => report.daily[day] !== n)))
    lines.push('年报与短片统计不一致，请分别核对来源。');
  if (!count && (report || motion)) {
    lines.push('未找到可识别的视频。若已改名或另存，请用 --dir 指定视频所在目录。');
    if (motion) lines.push('确认短片来源可信后，也可从 motion.html 重新导出。');
  }
  console.log(label + '\n  ' + lines.join('\n  '));
  candidates++;
  if (report) reports++;
}

async function main() {
  const { values: v } = parseArgs({ options: {
    year: { type: 'string', multiple: true }, dir: { type: 'string', multiple: true },
    help: { type: 'boolean', short: 'h' },
  } });
  if (v.help) return console.log(help);
  if (v.year?.length !== 1 || !/^20\d{2}$/.test(v.year[0]) || v.dir?.length > 1) throw Error();
  const year = Number(v.year[0]);
  console.log('ContextStudio · ' + year + ' 年本机成品盘点。只读，未扫描会话，未上传。');
  let root;
  try {
    root = await locate(v.dir?.[0] ?? join(homedir(), 'Downloads'));
  } catch (err) {
    if (v.dir || err.code !== 'ENOENT') throw Error();
  }
  if (root) {
    if (root === example) throw Error();
    const explicit = !!v.dir;
    const found = await list(root, year, { children: true, explicit });
    if (explicit) await inspect(root, found, year, '指定目录');
    for (const name of found.dirs) {
      try {
        const dir = join(root, name);
        if (!(await lstat(dir)).isDirectory()) throw Error();
        const files = await list(dir, year, { explicit });
        const label = /^ContextStudio-20\d\d-[a-zA-Z0-9]{6}$/.test(name) ? name : '同年目录 ' + (candidates + 1);
        await inspect(dir, files, year, label);
      } catch { skip(); }
    }
  }
  if (incomplete) console.log('部分内容不可访问、为链接或超过检查上限，盘点不完整。请用 --dir 缩小范围。');
  if (!candidates) console.log('本次检查范围内未发现年报、短片页面、视频、多机站点、分享图或配文。若已另存，请用 --dir 指定原成品目录。');
  if (candidates > 1) console.log('有多个候选目录，未自动选择或拼接。请用 --dir 指定要接续的一份。');
  if (sites) console.log('请核对多机站点各设备的归属和可公开页面，勿上传整个成品目录。');
  console.log('文件名、署名和统计都不能证明归属。不用为建仓库重扫。先给本人看成品和拟公开范围，得到明确同意后再发布。');
  if (candidates && !reports && !sites) console.log('未找到单份年报候选。若已另存，请用 --dir 指定原成品目录。视频无法还原年报的逐日统计。');
  if (reports) console.log('请本人核对年报来源、年份和条数。');
  if (shareableVideos) console.log('请本人先看完选定的 MP4 或 WebM，核对成片年份、画面和声音是否适合公开。');
  if (reports || shareableVideos || !sites) {
    console.log('以下命令仅供在本机生成 GitHub Pages 文件，不会上传。请替换路径和公开昵称。');
    if (reports) console.log('  node scripts/pages.mjs --report "成品目录/report.html" --alias "公开昵称"');
    if (reports && shareableVideos) console.log('  若年报与成片属于同一份记录，可在 --report 命令末尾加 --video "视频文件"。');
    if (shareableVideos) console.log('  node scripts/pages.mjs --video "视频文件" --year ' + year + ' --alias "公开昵称"');
    if (!sites) {
      console.log('若另有各设备的私有汇总包，可用下列命令。盘点没有读取这些包。');
      console.log('  node scripts/pages.mjs --devices "私人父目录" --year ' + year + ' --alias "公开昵称"');
    }
  }
}

main().catch(() => {
  console.error('无法盘点。请检查 --year 和 --dir，使用可读的非隐藏本机目录，避开示例目录和符号链接。用 --help 查看用法。');
  process.exitCode = 1;
});
