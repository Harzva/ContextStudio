import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, readFile, stat} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {promisify} from 'node:util';

const run = promisify(execFile);
const zipName = 'ContextStudio-v0.2.0-alpha.9-offline.zip';
const sha256 = '6a41ee74c963932e670a98b5a61f51e49e8e18f421f6d2e5580cb1dacec87ce6';

// Only the SDK and the matching executable from the pinned official archive.
// Verify before unpacking. No npm install, shell, package hooks or global changes.
export async function kernelFor(dir, offline) {
  const platform = process.platform + '-' + process.arch;
  if (!['darwin-arm64','darwin-x64','linux-arm64','linux-x64','win32-x64'].includes(platform))
    throw Error('Unsupported platform');
  const zip = offline ? resolve(offline) : fileURLToPath(new URL('./runtime/'+zipName,import.meta.url));
  const opts = {cwd:dir, timeout: 210000, windowsHide:true};
  const meta = await stat(zip);
  if (!meta.isFile() || meta.size > 12000000 ||
      createHash('sha256').update(await readFile(zip)).digest('hex') !== sha256)
    throw Error('Release checksum mismatch');

  const sdk = 'contextstudio-kernel';
  const names = [sdk, sdk+'-'+platform];
  const tgz = names.map(n=>n+'-0.1.1.tgz');
  // Git Bash can put GNU tar ahead of Windows' built-in bsdtar. GNU tar
  // cannot read this ZIP and may interpret a drive letter as a remote host.
  const windows = process.platform === 'win32';
  const tar = windows ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
  if (windows) await run(tar, ['-xf',zip,...tgz],opts);
  else {
    const args = ['-q',zip,...tgz];
    try { await run('unzip',args,opts); }
    catch (error) {
      // Some NAS distributions provide unzip only as a BusyBox applet.
      // An actual extraction error must still fail instead of changing tools.
      if (process.platform !== 'linux' || error.code !== 'ENOENT') throw error;
      await run('busybox',['unzip',...args],opts);
    }
  }
  for (const [i,name] of names.entries()) {
    const dest = join(dir, 'node_modules', name);
    await mkdir(dest,{recursive:true,mode:0o700});
    await run(tar, ['-xzf',tgz[i],'-C',dest,'--strip-components=1'],opts);
  }
  const kernel = await import(pathToFileURL(join(dir,'node_modules',sdk,'lib','index.mjs')).href);
  await kernel.resolveBinary();
  return kernel;
}
