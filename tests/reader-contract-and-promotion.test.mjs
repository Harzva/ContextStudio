import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { redactSecretsDoublePass, hasSecretLiteral } from '../packages/cli/lib/secret-redactor.mjs';
import { streamJsonlIncremental } from '../packages/cli/lib/streaming-cursor.mjs';
import { readSession, createSafeReader, STRUCTURED_OUTCOME_FIELDS } from '../packages/cli/lib/reader-contract.mjs';
import { createPromotionCandidate, validatePromotionCandidate, proposalToPromotionCandidate, PROMOTION_SCHEMA } from '../packages/cli/lib/promotion-candidate.mjs';

async function makeTempDir(prefix) {
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), prefix));
  return { dir, close: () => fs.rm(dir, { recursive: true, force: true }) };
}

test('dirty-log secret redaction stress test + 3-level safe reader contract + untrusted_context taint envelope', async () => {
  const tmp = await makeTempDir('ctx-dirty-log-');
  try {
    const SYNTHETIC_SECRETS = [
      'sk-proj-SYNTHETIC1234567890abcdef',
      'sk-ant-api03-SYNTHETIC9876543210fedcba',
      'AIzaSySYNTHETICKeyValue1234567890abcdef',
      'ghp_' + 'TEST'.repeat(9),
      'github_pat_11SYNTHETIC_1234567890abcdefABCDEF',
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzeW50aGV0aWMifQ.SYNTHETIC_SIG_12345',
      'SYNTHETIC_BEARER_SECRET_999999',
      'wJalrXUtnFEMI/K7MDENG/bPxRfiCYSYNTHETIC',
      'AKIA' + 'TEST'.repeat(4),
      'SYNTHETIC_QUERY_TOKEN_777',
      'SYNTHETIC_API_KEY_888',
      'SYNTHETIC_DB_PASS_42',
      'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC',
    ];

    const dirtyLogPath = path.join(tmp.dir, 'dirty-session.jsonl');
    const records = [
      {
        type: 'user',
        sessionId: 'sess-dirty-001',
        cwd: tmp.dir,
        timestamp: '2026-12-13T10:00:00Z',
        message: {
          role: 'user',
          content: `Debug deploy with OPENAI_API_KEY=${SYNTHETIC_SECRETS[0]} and https://api.example.invalid/v1?token=${SYNTHETIC_SECRETS[9]}&api_key=${SYNTHETIC_SECRETS[10]}`,
        },
      },
      {
        type: 'assistant',
        sessionId: 'sess-dirty-001',
        timestamp: '2026-12-13T10:00:05Z',
        message: {
          role: 'assistant',
          content: [
            { type: 'thinking', text: `PRIVATE_COT_MARKER using ${SYNTHETIC_SECRETS[1]} and postgres://svc:${SYNTHETIC_SECRETS[11]}@db.internal.invalid/app` },
            { type: 'text', text: `<thinking>HIDDEN_INLINE_COT ${SYNTHETIC_SECRETS[2]}</thinking>Investigating authentication middleware and verifying token rotation.` },
            {
              type: 'tool_use',
              id: 'call-1',
              name: 'bash',
              input: {
                command: `AWS_SECRET_ACCESS_KEY=${SYNTHETIC_SECRETS[7]} curl -H "Authorization: Bearer ${SYNTHETIC_SECRETS[6]}" "https://api.example.invalid/deploy?token=${SYNTHETIC_SECRETS[9]}"`,
              },
            },
          ],
        },
      },
      {
        type: 'tool_result',
        tool_use_id: 'call-1',
        exit_code: 1,
        is_error: true,
        content: [
          'RAW_STDOUT_DUMP_MARKER_LINE_1',
          `env AWS_ACCESS_KEY_ID=${SYNTHETIC_SECRETS[8]} GH_TOKEN=${SYNTHETIC_SECRETS[3]}`,
          `-----BEGIN ${'PRIVATE KEY'}-----\n${SYNTHETIC_SECRETS[12]}\n-----END PRIVATE KEY-----`,
          `TypeError: Auth failed for Bearer ${SYNTHETIC_SECRETS[5]} key=${SYNTHETIC_SECRETS[2]}`,
        ].join('\n'),
      },
      {
        type: 'tool_use',
        id: 'call-2',
        name: 'edit_file',
        input: {
          file_path: 'src/auth/token-guard.mjs',
          content: `FULL_FILE_DUMP_MARKER export const leaked = "${SYNTHETIC_SECRETS[4]}";`,
        },
      },
      {
        type: 'commandExecution',
        command: 'npm test -- tests/auth.test.mjs',
        exit_code: 0,
        stdout: 'RAW_TEST_STDOUT_DUMP_SHOULD_NOT_APPEAR',
      },
      {
        type: 'assistant',
        sessionId: 'sess-dirty-001',
        timestamp: '2026-12-13T10:01:00Z',
        message: {
          role: 'assistant',
          content: `Fixed token refresh guard in src/auth/token-guard.mjs; rotated ${SYNTHETIC_SECRETS[3]} and verified tests pass.`,
        },
      },
    ];
    await fs.writeFile(dirtyLogPath, records.map(r => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 });

    // Default safe reader MUST default to preview and block structured-outcome without explicit opt-in
    const defaultReader = createSafeReader();
    await assert.rejects(defaultReader.readSession(dirtyLogPath, { level: 'structured-outcome' }), /disabled by default/);

    // Level 1: metadata
    const metaEnv = await defaultReader.readSession(dirtyLogPath, { level: 'metadata' });
    assert.equal(metaEnv.untrusted_context, true);
    assert.equal(metaEnv.level, 'metadata');
    assert.equal(metaEnv.data.sessionId, 'sess-dirty-001');
    assert.equal(metaEnv.data.turnCount, 3);
    assert.match(metaEnv.data.watermark.devIno, /^\d+:\d+$/);
    assert.equal(Object.hasOwn(metaEnv.data, 'turns'), false);

    // Level 2: preview (default) — ZERO reasoning, ZERO tool payloads, ZERO raw secrets
    const previewEnv = await defaultReader.readSession(dirtyLogPath);
    assert.equal(previewEnv.untrusted_context, true);
    assert.equal(previewEnv.level, 'preview');
    const previewJson = JSON.stringify(previewEnv);
    assert.ok(!previewJson.includes('PRIVATE_COT_MARKER'));
    assert.ok(!previewJson.includes('HIDDEN_INLINE_COT'));
    assert.ok(!previewJson.includes('RAW_STDOUT_DUMP_MARKER'));
    assert.ok(!previewJson.includes('FULL_FILE_DUMP_MARKER'));
    assert.ok(!previewJson.includes('RAW_TEST_STDOUT_DUMP'));
    for (const secret of SYNTHETIC_SECRETS) {
      assert.equal(previewJson.includes(secret), false, `Preview leaked secret: ${secret.slice(0, 12)}`);
    }
    assert.equal(hasSecretLiteral(previewEnv), false);

    // Level 3: structured-outcome (explicit opt-in ONLY) — exact 4-field whitelist, double-pass redaction, ZERO secrets/stdout/CoT
    const optInReader = createSafeReader({ allowStructuredOutcome: true });
    const outcomeEnv = await optInReader.readSession(dirtyLogPath, { level: 'structured-outcome' });
    assert.equal(outcomeEnv.untrusted_context, true);
    assert.equal(outcomeEnv.level, 'structured-outcome');
    assert.deepEqual(Object.keys(outcomeEnv.data).sort(), [...STRUCTURED_OUTCOME_FIELDS].sort());

    assert.ok(outcomeEnv.data.error_signature.some(e => e.includes('TypeError: Auth failed')));
    assert.ok(outcomeEnv.data.touched_files.includes('src/auth/token-guard.mjs'));
    assert.ok(outcomeEnv.data.command_outcome.some(c => c.command.includes('npm test') && c.exitCode === 0 && c.status === 'exit_0'));
    assert.ok(outcomeEnv.data.command_outcome.some(c => c.exitCode === 1 && c.status === 'failed'));
    assert.ok(outcomeEnv.data.decision_digest.includes('Fixed token refresh guard'));

    const outcomeJson = JSON.stringify(outcomeEnv);
    assert.ok(!outcomeJson.includes('PRIVATE_COT_MARKER'));
    assert.ok(!outcomeJson.includes('HIDDEN_INLINE_COT'));
    assert.ok(!outcomeJson.includes('RAW_STDOUT_DUMP_MARKER'));
    assert.ok(!outcomeJson.includes('FULL_FILE_DUMP_MARKER'));
    assert.ok(!outcomeJson.includes('RAW_TEST_STDOUT_DUMP'));
    for (const secret of SYNTHETIC_SECRETS) {
      assert.equal(outcomeJson.includes(secret), false, `structured-outcome leaked secret: ${secret.slice(0, 12)}`);
    }
    assert.equal(hasSecretLiteral(outcomeEnv), false);

    // Direct readSession MUST fail closed on structured-outcome without explicit allowStructuredOutcome: true
    await assert.rejects(readSession(dirtyLogPath, { level: 'structured-outcome' }), /explicit opt-in/);
    await assert.rejects(readSession(dirtyLogPath, { level: 'structured-outcome', allowStructuredOutcome: false }), /explicit opt-in/);
    const directOptIn = await readSession(dirtyLogPath, { level: 'structured-outcome', allowStructuredOutcome: true });
    assert.equal(directOptIn.untrusted_context, true);
    assert.equal(directOptIn.level, 'structured-outcome');
    assert.equal(hasSecretLiteral(directOptIn), false);
    assert.equal(redactSecretsDoublePass('Invalid token: expired').text, 'Invalid token: expired');
  } finally {
    await tmp.close();
  }
});

test('streaming readline + (dev:ino, byte_offset) cursor handles UTF-8, CRLF, incremental appends, partial tails, rotation/truncation, symlinks, and large logs', async () => {
  const tmp = await makeTempDir('ctx-cursor-');
  try {
    const file = path.join(tmp.dir, 'stream.jsonl');
    const line1 = JSON.stringify({ seq: 1, text: '中文多字节内容 🚀' }) + '\r\n';
    const line2 = JSON.stringify({ seq: 2, text: 'second line' }) + '\n';
    const partialLine3A = '{"seq":3,"text":"split';
    const partialLine3B = ' across flushes"}\n';

    await fs.writeFile(file, line1 + line2 + partialLine3A, { mode: 0o600 });

    // Symlink rejection check
    const sym = path.join(tmp.dir, 'link.jsonl');
    // Junctions do not need the Windows Create Symbolic Links privilege.
    if (process.platform === 'win32') {
      const dirTarget = path.join(tmp.dir, 'link-target');
      await fs.mkdir(dirTarget);
      await fs.symlink(dirTarget, sym, 'junction');
    } else await fs.symlink(file, sym);
    await assert.rejects(streamJsonlIncremental(sym), err => err.code === 'CURSOR_UNSAFE_SOURCE');

    // Read 1: reads lines 1 & 2, holds cursor BEFORE incomplete partialLine3A
    const seen1 = [];
    const r1 = await streamJsonlIncremental(file, { onRecord: rec => { seen1.push(rec.seq); } });
    assert.deepEqual(seen1, [1, 2]);
    assert.equal(r1.incompleteTail, true);
    assert.equal(r1.cursor.byteOffset, Buffer.byteLength(line1 + line2, 'utf8'));

    // Complete line 3 and append line 4
    const line4 = JSON.stringify({ seq: 4, text: 'appended' }) + '\n';
    await fs.appendFile(file, partialLine3B + line4);

    const seen2 = [];
    const r2 = await streamJsonlIncremental(file, { cursor: r1.cursor, onRecord: rec => { seen2.push(rec.seq); } });
    assert.deepEqual(seen2, [3, 4]);
    assert.equal(r2.incompleteTail, false);
    assert.equal(r2.eof, true);
    assert.equal(r2.cursor.byteOffset, (await fs.stat(file)).size);

    // Warm idempotent re-read: 0 bytes read, 0 records emitted
    const seen3 = [];
    const r3 = await streamJsonlIncremental(file, { cursor: r2.cursor, onRecord: rec => { seen3.push(rec.seq); } });
    assert.deepEqual(seen3, []);
    assert.equal(r3.bytesRead, 0);
    assert.equal(r3.unchanged, true);
    assert.equal(r3.cursor.byteOffset, r2.cursor.byteOffset);

    // Truncation detection (restart vs throw)
    await fs.writeFile(file, line1, { mode: 0o600 });
    await assert.rejects(streamJsonlIncremental(file, { cursor: r2.cursor, onReset: 'throw' }), err => err.code === 'CURSOR_FILE_TRUNCATED');
    const seenTrunc = [];
    const rTrunc = await streamJsonlIncremental(file, { cursor: r2.cursor, onReset: 'restart', onRecord: rec => { seenTrunc.push(rec.seq); } });
    assert.equal(rTrunc.reset, true);
    assert.equal(rTrunc.resetReason, 'file-truncated');
    assert.deepEqual(seenTrunc, [1]);

    // Inode replacement detection via atomic rename
    const replacement = path.join(tmp.dir, 'stream-new.jsonl');
    await fs.writeFile(replacement, line4, { mode: 0o600 });
    await fs.rename(replacement, file);
    await assert.rejects(streamJsonlIncremental(file, { cursor: rTrunc.cursor, onReset: 'throw' }), err => err.code === 'CURSOR_SOURCE_REPLACED');
    const seenRot = [];
    const rRot = await streamJsonlIncremental(file, { cursor: rTrunc.cursor, onReset: 'restart', onRecord: rec => { seenRot.push(rec.seq); } });
    assert.equal(rRot.reset, true);
    assert.equal(rRot.resetReason, 'inode-changed');
    assert.deepEqual(seenRot, [4]);

    // Bare \r regression test (both single-chunk and chunk-split across \r boundary)
    const crFile = path.join(tmp.dir, 'bare-cr.jsonl');
    const crContent = 'malformed\rline\n{"ok":1}\n{"ok":2}\n';
    await fs.writeFile(crFile, crContent, { mode: 0o600 });
    const crSize = (await fs.stat(crFile)).size;
    assert.equal(crSize, 33);
    for (const hwm of [64 * 1024, 10, 4, 1]) {
      const crSeen = [];
      const cr1 = await streamJsonlIncremental(crFile, {
        highWaterMark: hwm,
        onRecord: rec => { crSeen.push(rec.ok); },
      });
      assert.deepEqual(crSeen, [1, 2]);
      assert.equal(cr1.malformedCount, 2);
      assert.equal(cr1.cursor.byteOffset, crSize);
      assert.equal(cr1.eof, true);
      // Warm re-read MUST NOT trigger false file-truncated reset
      const cr2 = await streamJsonlIncremental(crFile, {
        cursor: cr1.cursor,
        highWaterMark: hwm,
        onReset: 'throw',
      });
      assert.equal(cr2.unchanged, true);
      assert.equal(cr2.bytesRead, 0);
      assert.equal(cr2.cursor.byteOffset, crSize);
    }

    // Large JSONL streaming (10,000 lines, ~1.5 MB) with bounded pagination + constant memory
    const bigFile = path.join(tmp.dir, 'big.jsonl');
    const payload = 'x'.repeat(120);
    const lines = [];
    for (let i = 0; i < 10000; i += 1) lines.push(JSON.stringify({ i, p: payload }));
    await fs.writeFile(bigFile, lines.join('\n') + '\n', { mode: 0o600 });

    let cursor = null;
    let totalCount = 0;
    let batches = 0;
    while (true) {
      const res = await streamJsonlIncremental(bigFile, {
        cursor,
        maxLines: 2500,
        onRecord: () => { totalCount += 1; },
      });
      cursor = res.cursor;
      batches += 1;
      if (res.eof) break;
    }
    assert.equal(totalCount, 10000);
    assert.equal(batches, 4);
    assert.equal(cursor.byteOffset, (await fs.stat(bigFile)).size);
  } finally {
    await tmp.close();
  }
});

test('promotion.candidate/1 builder and validator enforce schema, determinism, safe handoff modes, and zero-secret gate', () => {
  const baseInput = {
    evidence_ref: {
      provider: 'codex',
      scope: 'work',
      node_id: 'a'.repeat(64),
      digest: 'b'.repeat(64),
      project_uri: 'proj:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      locator: { sourceRef: 'session-1', offset: 128 },
    },
    source_watermark: {
      kind: 'jsonl-cursor',
      revision: 'rev-42',
      dev_ino: '16777230:987654',
      byte_offset: 4096,
      captured_at: '2026-12-13T12:00:00Z',
    },
    handoff_mode: 'manual-review',
    capability_delta: {
      kind: 'Lesson',
      operation: 'supersede',
      title: 'Always verify git-common-dir for worktrees',
      summary: 'Normalizing worktrees avoids split project memories across agents.',
      supersedes_ids: ['old-lesson-1'],
      target_project_uri: 'proj:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    },
  };

  const c1 = createPromotionCandidate(baseInput);
  const c2 = createPromotionCandidate(baseInput);
  assert.equal(c1.schema, PROMOTION_SCHEMA);
  assert.equal(c1.candidate_id, c2.candidate_id);
  assert.equal(c1.untrusted_context, true);
  assert.equal(Object.isFrozen(c1), true);
  assert.equal(Object.isFrozen(c1.capability_delta), true);
  assert.deepEqual(validatePromotionCandidate(JSON.parse(JSON.stringify(c1))), c1);

  // Proposal helper conversion
  const fromProp = proposalToPromotionCandidate({
    id: 'c'.repeat(64),
    provider: 'codex',
    scope: 'work',
    kind: 'Skill',
    title: 'Guard MCP whitelist',
    body: 'Freeze trust domains at startup.',
    revision: 2,
    evidence: [{ id: 'a'.repeat(64), digest: 'b'.repeat(64) }],
  }, { projectUri: 'proj:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  assert.equal(fromProp.schema, PROMOTION_SCHEMA);
  assert.equal(fromProp.handoff_mode, 'manual-review');

  // Auto-redacts secrets when redact: true, rejects raw secrets on strict validate
  const redactedCand = createPromotionCandidate({
    ...baseInput,
    capability_delta: {
      ...baseInput.capability_delta,
      summary: 'Observed sk-proj-SYNTHETIC1234567890abcdef in build output',
    },
  });
  assert.equal(JSON.stringify(redactedCand).includes('sk-proj-SYNTHETIC'), false);
  assert.equal(hasSecretLiteral(redactedCand), false);

  assert.throws(() => validatePromotionCandidate({
    ...JSON.parse(JSON.stringify(c1)),
    capability_delta: {
      ...baseInput.capability_delta,
      summary: 'Leaked ' + 'ghp_' + 'TEST'.repeat(9),
    },
  }), err => err.code === 'SECRET_LITERAL_DETECTED');

  // Reject unsafe handoff modes, untrusted_context tampering, and unknown fields
  assert.throws(() => createPromotionCandidate({ ...baseInput, handoff_mode: 'auto-publish' }), /Invalid handoff_mode/);
  assert.throws(() => validatePromotionCandidate({ ...JSON.parse(JSON.stringify(c1)), untrusted_context: false }), /untrusted_context: true/);
  assert.throws(() => validatePromotionCandidate({ ...JSON.parse(JSON.stringify(c1)), extraField: 1 }), /Invalid promotion\.candidate\/1 fields/);
});
