// Public product artwork, fetched by the local exporter only. The loader takes no
// report, user-supplied URLs, product names, or workbench credentials.
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

const origin = 'https://cdn.jsdelivr.net/npm/@lobehub/icons-static-png@2.13.0/light/';
// Exact product, pinned URL or Lobe Icons stem, byte count and SHA-256 of the upstream PNG.
// Keep similar names separate. See docs/MOVIE-ARTWORK.md before changing.
const catalog = [
  ['Codex', 'codex-color', 7578, 'fcea9ddbaafdca236a8380cef2ecd3342ecd9914a7b080873873cf45f415686d'],
  ['Claude Code', 'claudecode-color', 1467, '9ef1d98492f68c5c7766162af827dd4e0c9cb0d76b78fce22798985a792fca63'],
  ['WorkBuddy', 'workbuddy-color', 40370, '457e38549501909975f71430cfba26953e3eed1b4a0e8e44075b6262ccb61ce8'],
  ['Pi', 'pi', 1918, 'debf685b16716a4df4b212185c58416cf6a1eecfec7a8b69f4f9421e7e707b48'],
  ['CodeBuddy', 'codebuddy-color', 13336, 'ea1fc6c6d24e0519e17504b16444fb64484d33f23e2c501f9af15e41adc3aaad'],
  ['OpenCode', 'opencode', 1773, '8dd736cfa2628863a6e008a134d2094da69727d7359caca5bd05fe322ab13905'],
  ['Hermes', 'hermesagent', 17597, 'a4eacd7022af9551688a573cb2cccc5baa3ceb5fcb22728658ce444ef7449567'],
  ['Grok', 'grok', 6883, 'f10ec0b2322f9d65a973d3d48fcdc41270d8b123a5d36e2826dabf9dcefb0762'],
  ['Cursor', 'cursor', 4422, '783ac5ded2079c86a2741af24f1d168ea1b7d12846feea4bac54d79ffb061062'],
  ['Gemini CLI', 'geminicli-color', 10645, 'ef72d48ebab74c96296d34c8ad5d87685f90765d21f31d0884049bb45a8b62e5'],
  ['Windsurf', 'windsurf', 4936, '3041bfebe0558a3d1a22c99e12d05085ffda6d9b28aa70e2658f1a8e3fa9c770'],
  ['Kimi', 'kimi-color', 3551, '4e223a0e1f363d1caeddf21065e08d3f84f5a7acb199ec2463b6d8e45334f310'],
  ['Claude', 'claude-color', 9337, '97b53fb85b3bf401ffeb8ee7c5ebad734ce9f6edc3038f242021c53bcc18e23d'],
  ['Gemini', 'gemini-color', 19333, '10c628f55d22a9725b9f9fccce7cf062b9fb68da5f7736e87010e0594d7ba6db'],
  ['DeepSeek', 'deepseek-color', 6493, 'f98596fd7802ca0c5290c498fec578fa823988646332ee36c43b7920dc4936eb'],
  ['Qwen', 'qwen-color', 4809, '50f7672cff425da125586b4d737b41d13c758411a976937b00020168b63f5add'],
  ['Hunyuan', 'hunyuan-color', 9237, '0f2f9af09b698f4cfa3158d43b29e90a5f30297b09401c49133c9f195899556d'],
  [['Antigravity CLI', 'Antigravity IDE'], 'antigravity-color', 44733, 'ac20d11802a405491048957d68c84f7303ceaf682a95cf890263452ccdd97897'],
  ['Kimi Code', 'https://api.github.com/repos/MoonshotAI/kimi-code/git/blobs/fc15d9e5f6c6a5e584b7f89eeb04b67f3d9365db', 35231, 'cbe393b54eab267cec2a0b7bb663c4f93c77d375cab7784c342c62cc1135f278'],
  ['Bot Studio', 'https://api.github.com/repos/Harzva/bot-studio/git/blobs/a0420473cea2eb9525a4dee8ea16a952e3f44c16', 40290, 'ea811bf82ad8e9582e32f72c3c1d0899b851d8d1ccf436de0732fb6036885284'],
  ['ZCode', 'https://zcode.z.ai/favicon-192x192.png', 6479, '089bdfa74910eaed241eac46bf5d02bb5718f15d8d6b247a1ee61b3372c9c82c'],
  ['ChatGPT', 'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/79/d5/73/79d57389-3bdc-2667-60a5-bdbfe128f6a5/AppIcon-0-0-1x_U007epad-0-0-0-1-0-0-85-220.png/180x180bb.png', 34590, 'd2c46fe7f37314954f1510d7651b94636f70fa34539193698fb02462dcc19927'],
];
export const automaticIconNames = Object.freeze(catalog.flatMap(([name]) => name));

function cacheDirectory() {
  const home = homedir();
  const base =
    process.platform === 'darwin'
      ? join(home, 'Library', 'Caches')
      : process.platform === 'win32'
        ? process.env.LOCALAPPDATA || join(home, 'AppData', 'Local')
        : process.env.XDG_CACHE_HOME || join(home, '.cache');
  return isAbsolute(base) ? join(base, 'ContextStudio', 'movie-icons-v1') : null;
}

function matches(bytes, size, sha) {
  return bytes.length === size && createHash('sha256').update(bytes).digest('hex') === sha;
}

async function cached(path, size, sha) {
  const info = await lstat(path);
  if (!info.isFile() || info.nlink !== 1 || info.size !== size) return;
  const bytes = await readFile(path);
  if (matches(bytes, size, sha)) return bytes;
}

async function save(path, bytes) {
  const tmp = path + '.' + randomUUID() + '.tmp';
  await writeFile(tmp, bytes, { mode: 0o600, flag: 'wx' });
  try {
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

// Bound the decoded stream too, even for chunked or compressed responses.
async function download(request, stem, size, sha, signal) {
  const url = stem.startsWith('https://') ? stem : origin + stem + '.png';
  const github = url.startsWith('https://api.github.com/repos/');
  const response = await request(url, {
    signal, redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: { Accept: github ? 'application/vnd.github.raw+json' : 'image/png' },
  });
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (response.status !== 200 || response.redirected ||
      !(type === 'image/png' || (github && type === 'application/octet-stream'))) {
    await response.body?.cancel();
    return;
  }
  let offset = 0;
  const bytes = Buffer.alloc(size);
  for await (const chunk of response.body) {
    if (chunk.length > size - offset) return;
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  if (offset === size && matches(bytes, size, sha)) return bytes;
}

// Read and repair the same fixed set on every machine. Only cache state can
// change which files are requested. One deadline covers all network work.
export function createArtworkLoader({ directory, request = fetch, entries = catalog, timeout = 10000 } = {}) {
  let pending;
  async function load() {
    let dir;
    try {
      dir = directory === undefined ? cacheDirectory() : directory;
      if (dir) {
        await mkdir(dir, { recursive: true, mode: 0o700 });
        if (!(await lstat(dir)).isDirectory()) dir = null;
      }
    } catch {
      dir = null; // Read-only or unavailable profile. Export in memory.
    }
    const result = new Map();
    const signal = AbortSignal.timeout(timeout);
    const retry = [];
    async function worker(queue, first) {
      for (const entry of queue) {
        const [name, stem, size, sha] = entry;
        const path = dir && join(dir, sha + '.png');
        let bytes = path && await cached(path, size, sha).catch(() => null);
        if (!bytes && !signal.aborted) {
          // A single stalled host should not consume the whole cold start.
          const attempt = first ? AbortSignal.any([signal, AbortSignal.timeout(3500)]) : signal;
          try {
            bytes = await download(request, stem, size, sha, attempt);
          } catch {
            if (first && !signal.aborted) retry.push(entry);
          }
          if (bytes && path) await save(path, bytes).catch(() => {});
        }
        if (bytes) {
          const url = 'data:image/png;base64,' + bytes.toString('base64');
          for (const label of Array.isArray(name) ? name : [name]) result.set(label, url);
        }
      }
    }
    const run = (list, first) => {
      const queue = list.values();
      return Promise.all(Array.from({ length: Math.min(8, list.length) }, () => worker(queue, first)));
    };
    await run(entries, true);
    // Retry transport failures once on a partial load, never a mismatched
    // digest or an HTTP rejection. The original time budget still applies.
    if (retry.length && result.size && !signal.aborted) await run(retry, false);
    return result;
  }
  return () => pending ??= load().finally(() => { pending = undefined; });
}

export const loadMovieArtwork = createArtworkLoader();
