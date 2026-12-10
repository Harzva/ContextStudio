'use strict';

const { spawn } = require('node:child_process');
const { resolveBinary } = require('./resolve.cjs');

const REQUEST_LIMIT = 64 * 1024 * 1024;
const STDOUT_LIMIT = 128 * 1024 * 1024;
const STDERR_LIMIT = 64 * 1024;

async function invoke(command, request, options = {}) {
  options.signal?.throwIfAborted();
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    throw new TypeError('Pass a JSON object to ' + command);
  }
  if (request.v !== undefined && request.v !== 1) throw new Error('Expected protocol v: 1');
  const input = Buffer.from(JSON.stringify({ ...request, v: 1 }));
  if (input.length > REQUEST_LIMIT) throw new RangeError('Kernel request exceeds 64 MiB');
  const limit = options.maxOutputBytes ?? STDOUT_LIMIT;
  if (!Number.isSafeInteger(limit) || limit <= 0) throw new RangeError('maxOutputBytes must be a positive safe integer');
  const executable = await resolveBinary(options);
  options.signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [command], { signal: options.signal, windowsHide: true, stdio: 'pipe' });
    const output = [];
    const diagnostic = [];
    let outputSize = 0;
    let diagnosticSize = 0;
    let streamError;
    child.on('error', reject);
    child.stdout.on('data', chunk => {
      outputSize += chunk.length;
      if (outputSize <= limit) {
        output.push(chunk);
      } else if (!streamError) {
        streamError = new RangeError('Kernel result exceeds maxOutputBytes (' + limit + ')');
        child.kill();
      }
    });
    child.stderr.on('data', chunk => {
      const remaining = STDERR_LIMIT - diagnosticSize;
      if (remaining > 0) {
        const prefix = chunk.subarray(0, remaining);
        diagnostic.push(prefix);
        diagnosticSize += prefix.length;
      }
    });
    // EPIPE is normal if the executable rejects a request before reading to EOF.
    child.stdin.on('error', error => { if (error.code !== 'EPIPE') streamError ??= error; });
    child.once('close', (code, signal) => {
      if (streamError) return reject(streamError);
      if (code !== 0) {
        let message = Buffer.concat(diagnostic).toString('utf8').trim();
        try { message = JSON.parse(message).error || message; } catch { /* raw OS diagnostic */ }
        return reject(new Error(message || 'Kernel exited with ' + (signal || code)));
      }
      try {
        const response = JSON.parse(Buffer.concat(output).toString('utf8'));
        if (response?.v !== 1) throw new Error('Unsupported kernel response protocol');
        resolve(response);
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(command === 'version' ? undefined : input);
  });
}

module.exports = {
  scan: (request, options) => invoke('scan', request, options),
  neighbors: (request, options) => invoke('neighbors', request, options),
  version: options => invoke('version', {}, options),
  resolveBinary
};
