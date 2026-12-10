import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';

// Invoke npm-cli.js with Node on every OS. This avoids Windows .cmd shell quoting.
export function npm(args, cwd) {
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    ...(process.env.PATH || '').split(path.delimiter).map(dir => path.join(dir, 'npm'))
  ];
  for (const candidate of candidates) {
    if (!candidate || !existsSync(candidate)) continue;
    const cli = realpathSync(candidate);
    if (path.basename(cli) !== 'npm-cli.js') continue;
    return execFileSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  }
  throw new Error('npm-cli.js was not found alongside Node or on PATH.');
}
