import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { npm } from './npm.mjs';

const { values } = parseArgs({ options: {
  'native-only': { type: 'boolean' },
  binary: { type: 'string' }, out: { type: 'string' },
  platform: { type: 'string', default: process.platform }, arch: { type: 'string', default: process.arch }
} });
if (!values.binary || !values.out) throw new Error('Usage: node scripts/pack.mjs --binary PATH --out DIR [--platform PLATFORM --arch ARCH] [--native-only]');
const root = fileURLToPath(new URL('../', import.meta.url));
const executable = await fs.realpath(values.binary);
const output = path.resolve(values.out);
const { platform, arch } = values;
const sdk = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
const nativeName = sdk.name + '-' + platform + '-' + arch;
if (sdk.optionalDependencies[nativeName] !== sdk.version) throw new Error('Unsupported release platform or package version mismatch');
const binaryName = 'contextstudio-kernel' + (platform === 'win32' ? '.exe' : '');
const assembled = await fs.readFile(executable);

// Catch swapped release artifacts even when the build host cannot execute them.
function headerMatches(bytes) {
  if (bytes.length < 64) return false;
  if (platform === 'darwin') {
    return bytes.readUInt32LE(0) === 0xfeedfacf && bytes.readUInt32LE(4) === (arch === 'x64' ? 0x01000007 : 0x0100000c)
      && bytes.readUInt32LE(12) === 2;
  }
  if (platform === 'linux') {
    return bytes.toString('hex', 0, 6) === '7f454c460201' && [2, 3].includes(bytes.readUInt16LE(16))
      && bytes.readUInt16LE(18) === (arch === 'x64' ? 62 : 183);
  }
  const pe = bytes.readUInt32LE(0x3c);
  return bytes.toString('ascii', 0, 2) === 'MZ' && pe <= bytes.length - 24
    && bytes.readUInt32LE(pe) === 0x4550 && bytes.readUInt16LE(pe + 4) === 0x8664;
}
if (!headerMatches(assembled)) throw new Error('Executable header does not match target ' + platform + '/' + arch);
const hostSmoke = platform === process.platform && arch === process.arch;
if (hostSmoke) {
  const reported = JSON.parse(execFileSync(executable, ['version'], { encoding: 'utf8', timeout: 10000 }));
  const rustOs = { darwin: 'macos', linux: 'linux', win32: 'windows' }[platform];
  const rustArch = arch === 'x64' ? 'x86_64' : 'aarch64';
  if (reported.v !== 1 || reported.version !== sdk.version || reported.arch !== rustArch || reported.os !== rustOs) {
    throw new Error('Kernel startup probe reported unexpected protocol, version, OS or architecture');
  }
}
const digest = createHash('sha256').update(assembled).digest('hex');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'contextstudio-pack-'));
try {
  await fs.mkdir(output, { recursive: true });
  const native = path.join(temp, 'native');
  const portable = path.join(temp, 'sdk');
  await fs.mkdir(path.join(native, 'bin'), { recursive: true });
  const target = path.join(native, 'bin', binaryName);
  await fs.writeFile(target, assembled, { mode: 0o755 });
  await fs.copyFile(path.join(root, 'LICENSE'), path.join(native, 'LICENSE'));
  await fs.copyFile(path.join(root, 'THIRD_PARTY_NOTICES.txt'), path.join(native, 'THIRD_PARTY_NOTICES.txt'));
  await fs.writeFile(path.join(native, 'package.json'), JSON.stringify({
    name: nativeName, version: sdk.version, description: sdk.description + ' (' + platform + '/' + arch + ')',
    license: sdk.license,
    os: [platform], cpu: [arch], files: ['bin', 'LICENSE', 'THIRD_PARTY_NOTICES.txt'], kernelSha256: digest
  }, null, 2) + '\n');
  const sdkFiles = ['package.json', 'README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.txt', 'lib/index.mjs', 'lib/index.cjs',
    'lib/resolve.cjs', 'bin/contextstudio-kernel.cjs', 'adapters/botstudio.cjs'];
  for (const file of values['native-only'] ? [] : sdkFiles) {
    await fs.mkdir(path.dirname(path.join(portable, file)), { recursive: true });
    await fs.copyFile(path.join(root, file), path.join(portable, file));
  }

  const tarballs = [];
  for (const directory of values['native-only'] ? [native] : [portable, native]) {
    const [packed] = JSON.parse(npm(['pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', output], directory));
    tarballs.push({ path: path.join(output, packed.filename), integrity: packed.integrity });
  }
  console.log(JSON.stringify({ platform, arch, hostSmoke, kernelSha256: digest, tarballs }, null, 2));
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
