#!/usr/bin/env node
'use strict';

const { spawn } = require('node:child_process');
const { resolveBinary } = require('../lib/resolve.cjs');

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
    console.log('Usage: contextstudio-kernel <version|scan|neighbors>\nPass one v:1 JSON object on stdin for scan and neighbors.');
    return;
  }
  if (args.length !== 1 || !['version', '--version', 'scan', 'neighbors'].includes(args[0])) {
    throw new Error('Expected one command: version, scan or neighbors');
  }
  const binary = await resolveBinary();
  const child = spawn(binary, args, { stdio: 'inherit', windowsHide: true });
  const forward = signal => () => child.kill(signal);
  const interrupt = forward('SIGINT');
  const terminate = forward('SIGTERM');
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  try {
    process.exitCode = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve(code ?? (signal === 'SIGINT' ? 130 : 143)));
    });
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
  }
}

main().catch(error => {
  console.error(JSON.stringify({ v: 1, error: error.message }));
  process.exitCode = 1;
});
