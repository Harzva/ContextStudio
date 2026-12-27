import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { automaticIconNames, createArtworkLoader } from '../packages/cli/lib/movie-artwork.mjs';
import { movieIconNames } from '../packages/cli/web/movie-plan.js';

// Only synthetic bytes are served by these tests. They never use the network.
const bytes = Buffer.from('synthetic raster bytes');
const digest = createHash('sha256').update(bytes).digest('hex');
const type = { headers: { 'content-type': 'image/png' } };
const entries = [['Codex', 'synthetic', bytes.length, digest]];
const dataURL = 'data:image/png;base64,' + bytes.toString('base64');
async function scratch(t) {
  const directory = await mkdtemp(join(tmpdir(), 'artwork-'));
  t.after(() => rm(directory, { force: true, recursive: true, maxRetries: 3 }));
  return directory;
}

test('fixed icon requests are independent of supplied arguments, anonymous and versioned', async () => {
  const calls = [];
  const loader = createArtworkLoader({
    directory: null,
    request: async (url, options) => {
      calls.push([url, options]);
      throw Error('simulated offline');
    },
  });
  const [a, b] = await Promise.all([loader('Untrusted'), loader('https://example.invalid/')]);
  assert.equal(a.size, 0);
  assert.equal(b.size, 0);
  assert.equal(automaticIconNames.length, 23);
  assert.deepEqual(movieIconNames(automaticIconNames, []), automaticIconNames);
  assert.equal(calls.length, 22);
  assert.equal(new Set(calls.map(([url]) => url)).size, 22);
  for (const [url, opts] of calls) {
    const parsed = new URL(url);
    assert.equal(parsed.protocol, 'https:');
    assert.equal(parsed.search + parsed.hash + parsed.username + parsed.password, '');
    assert.ok(['cdn.jsdelivr.net', 'api.github.com', 'zcode.z.ai', 'is1-ssl.mzstatic.com'].includes(parsed.host));
    if (parsed.host === 'cdn.jsdelivr.net')
      assert.match(parsed.pathname, /^\/npm\/@lobehub\/icons-static-png@2\.13\.0\/light\/[a-z-]+\.png$/);
    const github = parsed.host === 'api.github.com';
    if (github) assert.match(parsed.pathname, /^\/repos\/(MoonshotAI\/kimi-code|Harzva\/bot-studio)\/git\/blobs\/[0-9a-f]{40}$/);
    assert.deepEqual(opts.headers, { Accept: github ? 'application/vnd.github.raw+json' : 'image/png' });
    assert.equal(opts.body, undefined);
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.referrerPolicy, 'no-referrer');
  }
  for (const [name, stem] of [['Codex', 'codex-color'], ['Claude Code', 'claudecode-color'],
    ['Claude', 'claude-color'], ['Gemini CLI', 'geminicli-color'], ['Gemini', 'gemini-color']])
    assert.ok(calls[automaticIconNames.indexOf(name)][0].endsWith('/' + stem + '.png'));
  for (const name of ['GPT', 'Copilot', 'GLM', 'Llama'])
    assert.ok(!automaticIconNames.includes(name));
});

test('the shared cache contains public bytes only, verified even after a restart', async (t) => {
  const directory = await scratch(t);
  const path = join(directory, digest + '.png');
  let calls = 0;
  const request = async () => { calls++; return new Response(bytes, type); };
  const load = () => createArtworkLoader({ directory, request, entries })();
  assert.equal((await load()).get('Codex'), dataURL);
  assert.deepEqual(await readdir(directory), [digest + '.png']);
  assert.deepEqual(await readFile(path), bytes);
  assert.equal((await load()).get('Codex'), dataURL);
  assert.equal(calls, 1);
  await writeFile(path, Buffer.alloc(bytes.length));
  assert.equal((await load()).get('Codex'), dataURL);
  assert.equal(calls, 2);
  assert.deepEqual(await readFile(path), bytes);
  const unavailable = createArtworkLoader({ directory: path, request, entries });
  assert.equal((await unavailable()).get('Codex'), dataURL);
  assert.deepEqual(await readFile(path), bytes);
});

test('redirects, bad status or MIME, wrong digest, truncated and overlong data never reach disk', async (t) => {
  const directory = await scratch(t);
  const responses = [
    new Response(bytes, { ...type, status: 403 }),
    new Response(bytes, { headers: { 'content-type': 'image/svg+xml' } }),
    Object.defineProperty(new Response(bytes, type), 'redirected', { value: true }),
    new Response(Buffer.alloc(bytes.length), type),
    new Response(bytes.subarray(0, bytes.length - 1), type),
    new Response(new ReadableStream({ start(c) { c.enqueue(bytes); c.enqueue(bytes); c.close(); } }), type),
  ];
  for (const response of responses) {
    const load = createArtworkLoader({ directory, entries, request: async () => response });
    assert.equal((await load()).size, 0);
  }
  assert.deepEqual(await readdir(directory), []);
});

test('a temporary transport failure is retried once without retrying invalid data', async () => {
  const calls = new Map();
  const mixed = ['available', 'delayed', 'wrong', 'denied'].map((name) => [name, name, bytes.length, digest]);
  const request = async (url) => {
    const stem = url.split('/').pop().split('.')[0];
    calls.set(stem, 1 + (calls.get(stem) || 0));
    if (stem === 'delayed' && calls.get(stem) === 1) throw Error('transport unavailable');
    if (stem === 'wrong') return new Response(Buffer.alloc(bytes.length), type);
    if (stem === 'denied') return new Response('no', { status: 403 });
    return new Response(bytes, type);
  };
  const result = await createArtworkLoader({ directory: null, entries: mixed, request })();
  assert.deepEqual(Object.fromEntries(calls), { available: 1, delayed: 2, wrong: 1, denied: 1 });
  assert.deepEqual([...result.keys()].sort(), ['available', 'delayed']);
});

test('one time budget for the complete set, with partial success on a slow connection', async () => {
  const mixed = [...entries, ...Array.from({ length: 20 }, (_, i) => ['Slow' + i, 'slow', bytes.length, digest])];
  const signals = new Set();
  const request = async (url, { signal }) => {
    signals.add(signal);
    if (url.endsWith('/synthetic.png')) return new Response(bytes, type);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('timeout was ignored')), 1200);
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
    });
  };
  const load = createArtworkLoader({ directory: null, timeout: 50, entries: mixed, request });
  assert.deepEqual([...(await load())], [['Codex', dataURL]]);
  assert.ok(signals.size > 0 && signals.size <= 9);
  assert.ok([...signals].every((signal) => signal.aborted));
});
