'use strict';

const { realpath, stat } = require('node:fs/promises');
const path = require('node:path');
const { scan } = require('contextstudio-kernel');

function inside(parent, child) {
  const rel = path.relative(path.toNamespacedPath(parent), path.toNamespacedPath(child));
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
}

function absolute(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value)) {
    throw new TypeError('An absolute grant path is required');
  }
  return value;
}

// The host owns consent. Its revision must change when any source or project grant changes.
function createHistoryReader({ getGrants, cacheDir, binaryPath }) {
  if (typeof getGrants !== 'function') throw new TypeError('getGrants is required');
  absolute(cacheDir);
  return async function agentHistoryReader({ scope, explicitHistory, signal }) {
    if (!explicitHistory || !scope || signal?.aborted) return [];
    const grants = await getGrants(scope);
    if (!grants || grants.revision == null || !grants.sources?.length || !grants.projectRoots?.length) return [];
    const revision = grants.revision;
    const sources = await Promise.all(grants.sources.map(async ({ id, root, runtime }) => {
      if (!id || !['codex', 'claude'].includes(runtime)) throw new TypeError('Invalid session source grant');
      return { id, runtime, root: await realpath(absolute(root)) };
    }));
    // Prefer a narrower source grant when the user selected overlapping log roots.
    sources.sort((a, b) => b.root.length - a.root.length);
    const projectRoots = await Promise.all(grants.projectRoots.map(dir => realpath(absolute(dir))));
    const result = await scan({
      roots: [...new Set(sources.map(source => source.root))],
      cacheDir, reports: ['discovery']
    }, { signal, binaryPath });
    const rows = new Map();
    const resolved = new Map();
    for (const session of result.sessions) {
      if (signal?.aborted) return [];
      if (!session.cwd || !path.isAbsolute(session.cwd)) continue;
      const source = sources.find(s => s.runtime === session.source && inside(s.root, session.path));
      if (!source || !projectRoots.some(root => inside(root, path.resolve(session.cwd)))) continue;
      if (!resolved.has(session.cwd)) {
        let dir = null;
        try {
          const canonical = await realpath(session.cwd);
          if (projectRoots.some(root => inside(root, canonical)) && (await stat(canonical)).isDirectory()) dir = canonical;
        } catch (error) {
          if (!['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'ELOOP'].includes(error.code)) throw error;
        }
        resolved.set(session.cwd, dir);
      }
      const dir = resolved.get(session.cwd);
      if (!dir) continue;
      // LocalDiscoveryHost accepts the first row for each directory. Aggregate all
      // authorized runtimes here so a second agent's sessions are counted too.
      const row = rows.get(dir) || { canonicalPath: dir, name: path.basename(dir), sourceIds: new Set(),
        runtimes: new Set(), ids: new Set(), lastActiveAt: 0 };
      row.sourceIds.add(source.id);
      row.runtimes.add(source.runtime);
      row.ids.add(JSON.stringify([source.runtime, session.id]));
      row.lastActiveAt = Math.max(row.lastActiveAt, Date.parse(session.lastAt) || 0);
      rows.set(dir, row);
    }
    if (signal?.aborted || (await getGrants(scope))?.revision !== revision) return [];
    return [...rows.values()].map(({ ids, sourceIds, runtimes, ...row }) => {
      const sources = [...sourceIds].sort();
      return { ...row, sourceId: sources[0], sourceIds: sources, runtime: [...runtimes].sort().join('+'),
        sessionCount: ids.size, threadCount: ids.size };
    })
      .sort((a, b) => b.lastActiveAt - a.lastActiveAt || a.canonicalPath.localeCompare(b.canonicalPath));
  };
}

module.exports = { createHistoryReader };
