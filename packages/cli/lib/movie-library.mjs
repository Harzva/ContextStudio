// Only an explicit opt-in in the authenticated workbench writes this file.
// The library is independent of source grants. It never belongs in reports,
// external context, logs, or package assets.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { validateMovieIcons } from './annual-movie.mjs';
import { movieIconNames } from '../web/movie-plan.js';

const location = (studio) => path.join(studio.home, 'movie-icons.json');
export async function loadMovieLibrary(studio) {
  await studio.prepare();
  const file = location(studio);
  try {
    const stat = await fs.lstat(file);
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.size > 4 * 1024 * 1024 ||
      (process.platform !== 'win32' && stat.mode & 0o077)
    )
      throw Error('Invalid library');
    const data = JSON.parse(await fs.readFile(file, 'utf8'));
    if (data.v !== 1 || typeof data.revision !== 'string' || !data.revision) throw Error('Invalid library');
    return { revision: data.revision, icons: validateMovieIcons(data.icons) };
  } catch (e) {
    if (e.code === 'ENOENT') return { revision: '', icons: {} };
    throw Error('本机图标文件不可用，请检查工作区或本次手动选图。');
  }
}

export function updateMovieLibrary(studio, { revision, names, icons }) {
  return studio.withLock(async () => {
    const before = await loadMovieLibrary(studio);
    if (revision !== before.revision) throw Error('本机图标已变化，请刷新后重新选择。');
    if (
      !Array.isArray(names) ||
      !names.length ||
      names.length > 27 ||
      movieIconNames(names, []).length !== names.length
    )
      throw Error('图标名称无效。');
    const selected = validateMovieIcons(icons);
    if (Object.keys(selected).some((name) => !names.includes(name))) throw Error('图标超出所选范围。');
    // Leave all other products untouched, including hidden model rows.
    const updated = { ...before.icons };
    for (const name of names) delete updated[name];
    Object.assign(updated, selected);
    const dest = location(studio);
    if (!Object.keys(updated).length) {
      await fs.rm(dest, { force: true });
      return { revision: '', icons: {} };
    }
    const result = { revision: randomUUID(), icons: updated };
    const tmp = path.join(studio.home, 'movie-icons-' + randomUUID() + '.tmp');
    await fs.writeFile(tmp, JSON.stringify({ v: 1, ...result }), { flag: 'wx', mode: 0o600 });
    try {
      await fs.rename(tmp, dest);
    } finally {
      await fs.rm(tmp, { force: true });
    }
    return result;
  });
}
