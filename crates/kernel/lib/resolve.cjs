'use strict';

const { createHash } = require('node:crypto');
const { constants, createReadStream, promises: fs } = require('node:fs');
const path = require('node:path');
const { version, optionalDependencies } = require('../package.json');

// Electron can read the manifest from an ASAR archive. The OS loader needs a real path.
function unpacked(executable) {
  if (!process.versions.electron) return executable;
  const parts = executable.split(path.sep);
  const archive = parts.findIndex(part => part.endsWith('.asar'));
  if (archive !== -1) parts[archive] += '.unpacked';
  return parts.join(path.sep);
}

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function resolveBinary(options = {}) {
  if (options.binaryPath !== undefined) {
    if (typeof options.binaryPath !== 'string' || !path.isAbsolute(options.binaryPath)) {
      throw new TypeError('binaryPath must be an absolute path to a trusted executable');
    }
    const executable = options.binaryPath;
    await fs.access(executable, constants.X_OK);
    if (!(await fs.stat(executable)).isFile()) throw new Error('binaryPath must be a file');
    return executable;
  }

  const name = 'contextstudio-kernel-' + process.platform + '-' + process.arch;
  if (!Object.hasOwn(optionalDependencies, name)) {
    throw new Error('No prebuilt ContextStudio kernel for ' + process.platform + '/' + process.arch + '. Use binaryPath with a compatible build.');
  }
  let metadataFile;
  try {
    metadataFile = require.resolve(name + '/package.json');
  } catch (error) {
    throw new Error('Install ' + name + '@' + version + ' with optional dependencies enabled.', { cause: error });
  }

  const metadata = JSON.parse(await fs.readFile(metadataFile, 'utf8'));
  const binaryName = process.platform === 'win32' ? 'contextstudio-kernel.exe' : 'contextstudio-kernel';
  if (metadata.name !== name || metadata.version !== version || !/^[a-f0-9]{64}$/.test(metadata.kernelSha256 || '')) {
    throw new Error('Invalid native package identity, version or SHA-256 manifest for ' + name);
  }
  const executable = unpacked(path.join(path.dirname(metadataFile), 'bin', binaryName));
  if (await sha256(executable) !== metadata.kernelSha256) throw new Error('SHA-256 mismatch for ' + name);
  await fs.access(executable, constants.X_OK);
  return executable;
}

module.exports = { resolveBinary };
