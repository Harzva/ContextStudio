import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const sha256 = value => createHash('sha256').update(value).digest('hex');

const GIT_ENV_STRIP = new Set([
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_COMMON_DIR',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_PREFIX',
  'GIT_SUPER_PREFIX',
]);

function cleanGitEnv() {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!GIT_ENV_STRIP.has(key) && value !== undefined) env[key] = value;
  }
  env.GIT_TERMINAL_PROMPT = '0';
  env.GIT_CONFIG_NOSYSTEM = '1';
  return env;
}

export function canonicalizePath(inputPath) {
  if (typeof inputPath !== 'string' || !inputPath.trim() || inputPath.includes('\0') || !inputPath.isWellFormed()) {
    throw Error('Invalid filesystem path');
  }
  if (!path.isAbsolute(inputPath)) {
    throw Error('Absolute path required for URI normalization');
  }
  const resolved = path.resolve(inputPath);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

export function normalizeRootUri(inputPath) {
  const canonicalPath = canonicalizePath(inputPath);
  return 'root:' + sha256('root:' + canonicalPath).slice(0, 32);
}

function defaultExecGit(targetDir) {
  const out = execFileSync('git', ['-C', targetDir, 'rev-parse', '--git-common-dir'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 2000,
    env: cleanGitEnv(),
  });
  return out.trim();
}

export function resolveGitCommonDir(canonicalPath, { execGit = defaultExecGit } = {}) {
  let targetDir = canonicalPath;
  try {
    const st = fs.statSync(canonicalPath);
    if (st.isFile()) targetDir = path.dirname(canonicalPath);
    else if (!st.isDirectory()) return null;
  } catch {
    return null;
  }
  let raw;
  try {
    raw = execGit(targetDir);
  } catch {
    return null;
  }
  if (typeof raw !== 'string' || !raw.trim() || raw.includes('\0')) return null;
  const resolved = path.isAbsolute(raw.trim()) ? path.resolve(raw.trim()) : path.resolve(targetDir, raw.trim());
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

export function normalizeProjectUri(inputPath, { git = true, execGit } = {}) {
  const canonicalPath = canonicalizePath(inputPath);
  const rootUri = 'root:' + sha256('root:' + canonicalPath).slice(0, 32);
  let gitCommonDir = null;
  let repoRoot = null;
  if (git !== false) {
    gitCommonDir = resolveGitCommonDir(canonicalPath, execGit ? { execGit } : {});
    if (gitCommonDir) {
      repoRoot = path.basename(gitCommonDir) === '.git' ? path.dirname(gitCommonDir) : gitCommonDir;
    }
  }
  const basisKey = gitCommonDir ? 'git-common-dir:' + gitCommonDir : 'canonical-path:' + canonicalPath;
  const projectUri = 'proj:' + sha256(basisKey).slice(0, 32);
  return Object.freeze({
    projectUri,
    rootUri,
    canonicalPath,
    gitCommonDir,
    repoRoot,
    basis: gitCommonDir ? 'git-common-dir' : 'canonical-path',
  });
}

export function isProjectUri(value) {
  return typeof value === 'string' && /^proj:[a-f0-9]{16,64}$/.test(value);
}

export function isRootUri(value) {
  return typeof value === 'string' && /^root:[a-f0-9]{16,64}$/.test(value);
}
