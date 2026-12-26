import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { Transform } from 'node:stream';

const fail = (code, message) => Object.assign(new Error(message), { code });

export function inspectOwnedJsonlFile(filePath, { strictPermissions = false } = {}) {
  if (typeof filePath !== 'string' || !filePath || !path.isAbsolute(filePath) || filePath.includes('\0')) {
    throw fail('CURSOR_INVALID_PATH', 'Absolute file path is required');
  }
  let st;
  try {
    st = fs.lstatSync(filePath, { bigint: true });
  } catch (err) {
    if (err.code === 'ENOENT') throw fail('CURSOR_SOURCE_MISSING', 'JSONL source file not found');
    throw err;
  }
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1n) {
    throw fail('CURSOR_UNSAFE_SOURCE', 'JSONL source must be a regular, non-symlink file');
  }
  if (process.getuid && st.uid !== BigInt(process.getuid())) {
    throw fail('CURSOR_UNSAFE_SOURCE', 'JSONL source must be owned by the current user');
  }
  if (strictPermissions && (st.mode & 0o022n) !== 0n) {
    throw fail('CURSOR_UNSAFE_SOURCE', 'JSONL source permissions must not be group/world writable');
  }
  const dev = String(st.dev);
  const ino = String(st.ino);
  return Object.freeze({
    dev,
    ino,
    devIno: `${dev}:${ino}`,
    fileSize: Number(st.size),
    mtimeMs: Number(st.mtimeMs),
  });
}

export function normalizeCursor(cursor) {
  if (cursor === null || cursor === undefined) return null;
  if (typeof cursor !== 'object' || Array.isArray(cursor)) {
    throw fail('CURSOR_INVALID', 'Invalid cursor object');
  }
  const devIno = typeof cursor.devIno === 'string' && /^\d+:\d+$/.test(cursor.devIno)
    ? cursor.devIno
    : (cursor.dev !== undefined && cursor.ino !== undefined && /^\d+$/.test(String(cursor.dev)) && /^\d+$/.test(String(cursor.ino))
      ? `${cursor.dev}:${cursor.ino}`
      : null);
  if (!devIno) throw fail('CURSOR_INVALID', 'Cursor requires valid dev:ino watermark');
  const [dev, ino] = devIno.split(':');
  const byteOffset = cursor.byteOffset;
  if (!Number.isSafeInteger(byteOffset) || byteOffset < 0) {
    throw fail('CURSOR_INVALID', 'Cursor requires non-negative integer byteOffset');
  }
  return Object.freeze({
    dev,
    ino,
    devIno,
    byteOffset,
    fileSize: Number.isSafeInteger(cursor.fileSize) && cursor.fileSize >= 0 ? cursor.fileSize : null,
    mtimeMs: typeof cursor.mtimeMs === 'number' && Number.isFinite(cursor.mtimeMs) ? cursor.mtimeMs : null,
  });
}

function sameSourceIdentity(prevCursor, liveMeta, platform = process.platform) {
  if (!prevCursor || !liveMeta) return false;
  if (prevCursor.ino !== liveMeta.ino) return false;
  if (platform === 'darwin') return true;
  return prevCursor.dev === liveMeta.dev;
}

/**
 * Stream a JSONL file incrementally in constant memory using node:readline +
 * (dev:ino, byte_offset) watermark tracking.
 */
export async function streamJsonlIncremental(filePath, {
  cursor = null,
  onRecord = null,
  onMalformed = null,
  maxLines = Infinity,
  maxBytes = Infinity,
  highWaterMark = 64 * 1024,
  onReset = 'restart',
  strictPermissions = false,
  platform = process.platform,
} = {}) {
  if (!['restart', 'throw'].includes(onReset)) {
    throw fail('CURSOR_INVALID_ARGUMENT', 'onReset must be "restart" or "throw"');
  }
  if (maxLines !== Infinity && (!Number.isSafeInteger(maxLines) || maxLines < 1)) {
    throw fail('CURSOR_INVALID_ARGUMENT', 'maxLines must be a positive safe integer');
  }
  if (maxBytes !== Infinity && (!Number.isSafeInteger(maxBytes) || maxBytes < 1)) {
    throw fail('CURSOR_INVALID_ARGUMENT', 'maxBytes must be a positive safe integer');
  }

  const prev = normalizeCursor(cursor);
  const before = inspectOwnedJsonlFile(filePath, { strictPermissions });

  let startOffset = 0;
  let reset = false;
  let resetReason = null;

  if (prev) {
    if (!sameSourceIdentity(prev, before, platform)) {
      if (onReset === 'throw') throw fail('CURSOR_SOURCE_REPLACED', 'JSONL source inode changed since cursor watermark');
      startOffset = 0;
      reset = true;
      resetReason = 'inode-changed';
    } else if (prev.byteOffset > before.fileSize) {
      if (onReset === 'throw') throw fail('CURSOR_FILE_TRUNCATED', 'JSONL source was truncated below cursor byteOffset');
      startOffset = 0;
      reset = true;
      resetReason = 'file-truncated';
    } else {
      startOffset = prev.byteOffset;
    }
  }

  // Fast-path idempotent warm read: zero bytes read when already at EOF.
  if (startOffset === before.fileSize) {
    return {
      cursor: Object.freeze({
        dev: before.dev,
        ino: before.ino,
        devIno: before.devIno,
        byteOffset: startOffset,
        fileSize: before.fileSize,
        mtimeMs: before.mtimeMs,
      }),
      bytesRead: 0,
      linesRead: 0,
      parsedCount: 0,
      malformedCount: 0,
      incompleteTail: false,
      eof: true,
      reset,
      resetReason,
      unchanged: !reset,
    };
  }

  let currentOffset = startOffset;
  let bytesRead = 0;
  let linesRead = 0;
  let parsedCount = 0;
  let malformedCount = 0;
  let incompleteTail = false;
  let stoppedEarly = false;

  // Byte-accurate line length queue paired 1:1 with node:readline emissions.
  // Holding a single trailing 0x0d (\r) across chunks ensures lineMetaQueue is
  // always populated BEFORE readline receives the line terminator byte, even
  // when a chunk boundary falls right after \r (including 1-byte chunks).
  let pendingBytes = 0;
  let sawCR = false;
  const lineMetaQueue = [];
  const byteTracker = new Transform({
    highWaterMark,
    transform(chunk, _enc, cb) {
      if (!chunk.length) { cb(); return; }
      const outParts = [];
      let sliceStart = 0;
      if (sawCR) {
        sawCR = false;
        if (chunk[0] === 0x0a) {
          lineMetaQueue.push({ byteLength: pendingBytes + 1, hasNewline: true });
          pendingBytes = 0;
          outParts.push(Buffer.from([0x0d, 0x0a]));
          sliceStart = 1;
        } else {
          lineMetaQueue.push({ byteLength: pendingBytes, hasNewline: true });
          pendingBytes = 0;
          outParts.push(Buffer.from([0x0d]));
        }
      }
      for (let i = sliceStart; i < chunk.length; i += 1) {
        const b = chunk[i];
        if (sawCR) {
          sawCR = false;
          if (b === 0x0a) {
            lineMetaQueue.push({ byteLength: pendingBytes + 1, hasNewline: true });
            pendingBytes = 0;
            continue;
          }
          lineMetaQueue.push({ byteLength: pendingBytes, hasNewline: true });
          pendingBytes = 0;
        }
        if (b === 0x0a) {
          lineMetaQueue.push({ byteLength: pendingBytes + 1, hasNewline: true });
          pendingBytes = 0;
        } else if (b === 0x0d) {
          pendingBytes += 1;
          sawCR = true;
        } else {
          pendingBytes += 1;
        }
      }
      const sliceEnd = sawCR ? chunk.length - 1 : chunk.length;
      if (sliceEnd > sliceStart) outParts.push(chunk.subarray(sliceStart, sliceEnd));
      if (outParts.length === 1) cb(null, outParts[0]);
      else if (outParts.length > 1) cb(null, Buffer.concat(outParts));
      else cb();
    },
    flush(cb) {
      if (sawCR) {
        lineMetaQueue.push({ byteLength: pendingBytes, hasNewline: true });
        pendingBytes = 0;
        sawCR = false;
        cb(null, Buffer.from([0x0d]));
        return;
      }
      if (pendingBytes > 0) {
        lineMetaQueue.push({ byteLength: pendingBytes, hasNewline: false });
        pendingBytes = 0;
      }
      cb();
    },
  });

  const rawStream = fs.createReadStream(filePath, {
    start: startOffset,
    highWaterMark,
    flags: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW,
  });

  // Verify opened fd matches our stat (TOCTOU fence).
  await new Promise((resolve, reject) => {
    rawStream.once('open', fd => {
      try {
        const opened = fs.fstatSync(fd, { bigint: true });
        if (String(opened.dev) !== before.dev || String(opened.ino) !== before.ino) {
          rawStream.destroy();
          reject(fail('CURSOR_SOURCE_REPLACED', 'JSONL source changed during open'));
          return;
        }
        resolve();
      } catch (err) {
        rawStream.destroy();
        reject(err);
      }
    });
    rawStream.once('error', reject);
  });

  rawStream.pipe(byteTracker);
  const rl = readline.createInterface({ input: byteTracker, crlfDelay: Infinity });

  try {
    for await (const line of rl) {
      const meta = lineMetaQueue.shift();
      const lineByteLength = meta ? meta.byteLength : Buffer.byteLength(line, 'utf8');
      const hasNewline = meta ? meta.hasNewline : false;

      if (linesRead >= maxLines || (bytesRead > 0 && bytesRead + lineByteLength > maxBytes)) {
        stoppedEarly = true;
        break;
      }

      const lineOffset = currentOffset;
      const trimmed = line.trim();
      if (!trimmed) {
        currentOffset += lineByteLength;
        bytesRead += lineByteLength;
        linesRead += 1;
        continue;
      }

      let record;
      try {
        record = JSON.parse(trimmed);
      } catch (err) {
        // Hold cursor before an unterminated partial line at EOF so next incremental read succeeds once flushed.
        if (!hasNewline) {
          incompleteTail = true;
          break;
        }
        malformedCount += 1;
        currentOffset += lineByteLength;
        bytesRead += lineByteLength;
        linesRead += 1;
        if (typeof onMalformed === 'function') {
          await onMalformed({ line, offset: lineOffset, byteLength: lineByteLength, error: err });
        }
        continue;
      }

      currentOffset += lineByteLength;
      bytesRead += lineByteLength;
      linesRead += 1;
      parsedCount += 1;

      if (typeof onRecord === 'function') {
        const keepGoing = await onRecord(record, {
          offset: lineOffset,
          nextOffset: currentOffset,
          byteLength: lineByteLength,
          lineIndex: linesRead - 1,
        });
        if (keepGoing === false) {
          stoppedEarly = true;
          break;
        }
      }
    }
  } finally {
    rl.close();
    rawStream.unpipe(byteTracker);
    rawStream.destroy();
    byteTracker.destroy();
  }

  const after = inspectOwnedJsonlFile(filePath, { strictPermissions });
  if (after.dev !== before.dev || after.ino !== before.ino) {
    throw fail('CURSOR_SOURCE_REPLACED', 'JSONL source was replaced during streaming read');
  }

  return {
    cursor: Object.freeze({
      dev: before.dev,
      ino: before.ino,
      devIno: before.devIno,
      byteOffset: currentOffset,
      fileSize: after.fileSize,
      mtimeMs: after.mtimeMs,
    }),
    bytesRead,
    linesRead,
    parsedCount,
    malformedCount,
    incompleteTail,
    eof: !stoppedEarly && !incompleteTail && currentOffset >= before.fileSize,
    reset,
    resetReason,
    unchanged: false,
  };
}
