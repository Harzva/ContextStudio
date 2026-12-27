import {execFile} from 'node:child_process';
import {constants} from 'node:fs';
import {access, copyFile, open} from 'node:fs/promises';
import {delimiter, isAbsolute, join} from 'node:path';
import {promisify} from 'node:util';

const run = promisify(execFile);

// Some desktop browsers, especially on Linux, offer VP8/Opus only. Keep that
// original intact. Offer a second, shareable file when a local encoder exists.
export async function addMp4(out, temp) {
  const webm = join(out, 'annual.webm');
  try { await access(webm); } catch { return 'native'; }
  const executable = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const paths = (process.env.PATH || '').split(delimiter)
    .filter(p => isAbsolute(p)).map(p => join(p, executable));
  const target = join(temp, 'share.mp4');
  for (const command of paths) {
    try { await access(command, constants.X_OK); } catch { continue; }
    try {
      await run(command, [
        '-nostdin', '-hide_banner', '-v', 'error', '-n',
        '-protocol_whitelist', 'file', '-f', 'webm', '-i', webm,
        '-map', '0:v:0', '-map', '0:a:0', '-map_metadata', '-1',
        '-vf', 'scale=out_color_matrix=bt709,format=yuv420p',
        '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
        '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-threads', '4',
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
        '-movflags', '+faststart', target,
      ], {cwd:temp, windowsHide:true, timeout:15*60*1000, killSignal:'SIGKILL'});
      const file = await open(target, 'r');
      try {
        const {buffer} = await file.read(Buffer.alloc(12), 0, 12, 0);
        if (buffer.toString('ascii', 4, 8) !== 'ftyp' || (await file.stat()).size < 1000)
          return 'webm';
      } finally { await file.close(); }
      await copyFile(target, join(out, 'annual.mp4'), constants.COPYFILE_EXCL);
      return 'converted';
    } catch { return 'webm'; }
  }
  return 'webm';
}
