import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { npm } from './npm.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const { name, version } = JSON.parse(await fs.readFile(path.join(repo, 'package.json'), 'utf8'));
if (process.argv.length !== 3) throw new Error('Usage: node scripts/smoke-pack.mjs TARBALL_DIR');
const output = path.resolve(process.argv[2]);
const nativeName = name + '-' + process.platform + '-' + process.arch;
const app = await fs.mkdtemp(path.join(os.tmpdir(), 'contextstudio-consumer-'));
try {
  await fs.writeFile(path.join(app, 'package.json'), '{"name":"consumer","version":"1.0.0","private":true}\n');
  npm(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--cache', path.join(app, 'empty-cache'),
    path.join(output, name + '-' + version + '.tgz'), path.join(output, nativeName + '-' + version + '.tgz')], app);
  const node = args => execFileSync(process.execPath, args, { cwd: app, encoding: 'utf8' });
  const sdkReport = JSON.parse(node(['--input-type=module', '-e', 'import {version} from "contextstudio-kernel"; console.log(JSON.stringify(await version()));']));
  assert.equal(sdkReport.version, version);
  assert.equal(sdkReport.v, 1);
  assert.deepEqual(JSON.parse(npm(['exec', '--offline', '--yes=false', '--', name, 'version'], app)), sdkReport);

  const root = path.join(app, 'sessions');
  await fs.mkdir(root);
  const fixture = [ { type: 'session_meta', payload: { id: 'sdk-smoke' } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'synthetic question' }] } } ];
  await fs.writeFile(path.join(root, 'sample.jsonl'), fixture.map(item => JSON.stringify(item)).join('\n') + '\n');
  const input = JSON.stringify({ roots: [root], cacheDir: path.join(app, 'index'), reports: ['personal'] });
  const commonJs = JSON.parse(node(['-e', 'require("contextstudio-kernel").scan(JSON.parse(process.argv[1])).then(x => console.log(JSON.stringify(x)))', input]));
  assert.equal(commonJs.v, 1);
  assert.ok(JSON.stringify(commonJs).includes('synthetic question'));
  node(['-e', 'const a=require("contextstudio-kernel/botstudio"); if(typeof a.createHistoryReader!=="function") process.exit(1)']);

  const rejected = node(['-e', 'require("contextstudio-kernel").version({maxOutputBytes:1}).then(()=>process.exit(1), err=>console.log(err.message))']);
  assert.match(rejected, /maxOutputBytes/);
  node(['-e', 'require("contextstudio-kernel").version({signal:AbortSignal.abort()}).then(()=>process.exit(1), err=>{ if(err.name!=="AbortError") process.exit(1) })']);

  const executable = node(['-e', 'require("contextstudio-kernel").resolveBinary().then(x=>console.log(x))']).trim();
  await fs.appendFile(executable, Buffer.from([0]));
  const failure = node(['-e', 'require("contextstudio-kernel").version().then(()=>process.exit(1), err=>console.log(err.message))']);
  assert.match(failure, /SHA-256 mismatch/);
  console.log('PASS offline install, ESM, CJS scan, CLI, Bot Studio export, response cap, abort and executable integrity');
} finally {
  await fs.rm(app, { recursive: true, force: true });
}
