import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { identity, sha } from '../packages/cli/lib/context-protocol.mjs';
import { hasSecretLiteral } from '../packages/cli/lib/secret-redactor.mjs';
import { validatePromotionCandidate, PROMOTION_SCHEMA } from '../packages/cli/lib/promotion-candidate.mjs';
import {
  CONFLICT_TYPES,
  CONFLICT_STATES,
  initConflictTables,
  clearConflictsForScope,
  analyzeStatement,
  computeStructuredDiff,
  detectConflictBetween,
  scanProposalConflicts,
  listConflicts,
  buildSupersedePromotionCandidate,
  resolveConflict,
} from '../packages/cli/lib/belief-conflicts.mjs';

function createFixtureDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE ctx_proposals (' +
      'id TEXT PRIMARY KEY, ' +
      'provider TEXT NOT NULL, ' +
      'scope TEXT NOT NULL, ' +
      'kind TEXT NOT NULL, ' +
      'title TEXT NOT NULL, ' +
      'body TEXT NOT NULL, ' +
      'project_ref TEXT, ' +
      'evidence TEXT NOT NULL, ' +
      'state TEXT NOT NULL, ' +
      'revision INTEGER NOT NULL, ' +
      'created_at TEXT NOT NULL, ' +
      'reviewed_at TEXT, ' +
      'review_note TEXT' +
    ');'
  );
  initConflictTables(db);
  return db;
}

function insertProposal(db, {
  id,
  provider = 'local',
  scope = 'personal',
  kind = 'Decision',
  title,
  body = '',
  project_ref = null,
  evidence,
  state = 'approved',
  revision = 1,
  created_at = '2026-12-14T10:00:00.000Z',
} = {}) {
  const evList = evidence ?? [{ id: sha(['ev', id]), digest: sha(['digest', id]) }];
  db.prepare(
    'INSERT INTO ctx_proposals (id, provider, scope, kind, title, body, project_ref, evidence, state, revision, created_at, reviewed_at, review_note) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)'
  ).run(id, provider, scope, kind, title, body, project_ref, JSON.stringify(evList), state, revision, created_at);
  return db.prepare('SELECT * FROM ctx_proposals WHERE id = ?').get(id);
}

test('constants, idempotent initConflictTables, and clearConflictsForScope', () => {
  assert.deepEqual(CONFLICT_TYPES, ['polarity-flip', 'replacement', 'default-override']);
  assert.deepEqual(CONFLICT_STATES, ['open', 'resolved-supersede', 'resolved-keep', 'dismissed']);

  const db = createFixtureDb();
  initConflictTables(db); // second call must be idempotent

  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ctx_conflicts'").all();
  assert.equal(tables.length, 1);

  const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='ctx_conflicts'").all().map(r => r.name);
  assert.ok(indexes.includes('ctx_conflicts_scope'));
  assert.ok(indexes.includes('ctx_conflicts_proposal'));

  const pOld = insertProposal(db, { id: 'p-old-1', title: '严禁使用 Tailwind CSS', state: 'approved' });
  const pNew = insertProposal(db, { id: 'p-new-1', title: '必须使用 Tailwind CSS', state: 'pending' });
  const pOther = insertProposal(db, { id: 'p-other-1', provider: 'botstudio', scope: 'team-a', title: '严禁使用 Tailwind CSS', state: 'approved' });
  const pOtherCand = insertProposal(db, { id: 'p-other-2', provider: 'botstudio', scope: 'team-a', title: '必须使用 Tailwind CSS', state: 'pending' });

  scanProposalConflicts(db, pNew);
  scanProposalConflicts(db, pOtherCand);
  assert.equal(listConflicts(db, { provider: 'local', scope: 'personal' }).length, 1);
  assert.equal(listConflicts(db, { provider: 'botstudio', scope: 'team-a' }).length, 1);

  const cleared = clearConflictsForScope(db, 'local', 'personal');
  assert.equal(cleared.deleted, 1);
  assert.equal(listConflicts(db, { provider: 'local', scope: 'personal' }).length, 0);
  assert.equal(listConflicts(db, { provider: 'botstudio', scope: 'team-a' }).length, 1);
  assert.ok(pOld && pOther);
});

test('analyzeStatement parses metadata tags and CJK+EN polarity, replacement, and default-slot cues', () => {
  const meta = analyzeStatement(
    '严禁使用全局 npm 安装',
    'Domain: infra-builds\nLayer: directive\nPolarity: forbid\nHits: 4\nCanonical Rule: 严禁使用全局 npm 安装依赖\nEvidence Excerpts:\n- 不要再用 npm install -g'
  );
  assert.equal(meta.domain, 'infra-builds');
  assert.equal(meta.layer, 'directive');
  assert.equal(meta.polarity, 'forbid');
  assert.ok(meta.targets.includes('npm'));
  assert.ok(meta.subjectTokens.includes('npm'));

  const repCjk1 = analyzeStatement('改用 Vitest 替代 Jest', '');
  assert.equal(repCjk1.polarity, 'replace');
  assert.equal(repCjk1.replaceFrom, 'Jest');
  assert.equal(repCjk1.replaceTo, 'Vitest');

  const repCjk2 = analyzeStatement('从 Webpack 切到 Vite', '');
  assert.equal(repCjk2.replaceFrom, 'Webpack');
  assert.equal(repCjk2.replaceTo, 'Vite');

  const repCjk3 = analyzeStatement('测试框架换成 Playwright', '');
  assert.equal(repCjk3.replaceTo, 'Playwright');

  const repEn = analyzeStatement('Use pnpm instead of npm for workspace packages', '');
  assert.equal(repEn.polarity, 'replace');
  assert.equal(repEn.replaceFrom, 'npm');
  assert.equal(repEn.replaceTo, 'pnpm');

  const slot1 = analyzeStatement('构建目录默认为 /Volumes/Example/Builds', '');
  assert.equal(slot1.defaultSlot, 'build-dir');
  assert.equal(slot1.defaultValue, '/Volumes/Example/Builds');

  const slot2 = analyzeStatement('配音默认使用 豆包 3.0', '');
  assert.equal(slot2.defaultSlot, 'tts');
  assert.equal(slot2.defaultValue, '豆包 3.0');

  const slot3 = analyzeStatement('Default database is SQLite', '');
  assert.equal(slot3.defaultSlot, 'database');
  assert.equal(slot3.defaultValue, 'SQLite');

  const slot4 = analyzeStatement('画布默认纯白背景', '');
  assert.equal(slot4.defaultSlot, 'canvas');
  assert.equal(slot4.defaultValue, '纯白背景');
});

test('detectConflictBetween identifies polarity-flip, replacement, default-override, and returns null for unrelated rules', () => {
  // 1. Polarity-flip (CJK)
  const pfCjk = detectConflictBetween(
    { title: '必须使用 Tailwind CSS', body: 'Domain: ui-web\nLayer: directive\nPolarity: require\n统一使用 Tailwind CSS 编写样式' },
    { title: '严禁使用 Tailwind CSS', body: 'Domain: ui-web\nLayer: directive\nPolarity: forbid\n禁止在项目中使用 Tailwind CSS' }
  );
  assert.ok(pfCjk);
  assert.equal(pfCjk.conflictType, 'polarity-flip');
  assert.equal(pfCjk.diff.polarityChange.from, 'forbid');
  assert.equal(pfCjk.diff.polarityChange.to, 'require');

  // 2. Polarity-flip (EN without explicit metadata)
  const pfEn = detectConflictBetween(
    { title: 'Always commit directly to main', body: 'Commit directly to main during quick fixes.' },
    { title: 'Never commit directly to main', body: 'Never commit directly to main branch.' }
  );
  assert.ok(pfEn);
  assert.equal(pfEn.conflictType, 'polarity-flip');

  // 3. Replacement (CJK: 改用 B 替代 A & 从 A 切到 B)
  const repCjk = detectConflictBetween(
    { title: '改用 Vitest 替代 Jest', body: '单元测试改用 Vitest 替代 Jest' },
    { title: '默认使用 Jest 运行单元测试', body: '所有包使用 Jest 测试' }
  );
  assert.ok(repCjk);
  assert.equal(repCjk.conflictType, 'replacement');
  assert.equal(repCjk.diff.targetChange.from, 'Jest');
  assert.equal(repCjk.diff.targetChange.to, 'Vitest');

  const repSwitch = detectConflictBetween(
    { title: '从 Edge TTS 切到 豆包 3.0', body: '' },
    { title: '默认配音使用 Edge TTS', body: '' }
  );
  assert.ok(repSwitch);
  assert.equal(repSwitch.conflictType, 'replacement');

  // 4. Replacement (EN: use B instead of A)
  const repEn = detectConflictBetween(
    { title: 'Use pnpm instead of npm', body: 'Use pnpm instead of npm for all installs.' },
    { title: 'Prefer npm for package installs', body: 'Always use npm in CI.' }
  );
  assert.ok(repEn);
  assert.equal(repEn.conflictType, 'replacement');
  assert.equal(repEn.diff.targetChange.from, 'npm');
  assert.equal(repEn.diff.targetChange.to, 'pnpm');

  // 5. Default-override (CJK & bilingual slots)
  const defOverride = detectConflictBetween(
    { title: '构建目录默认为 /tmp/Builds', body: '默认构建目录设为 /tmp/Builds' },
    { title: '构建目录默认为 /Volumes/Example/Builds', body: '构建根目录默认 /Volumes/Example/Builds' }
  );
  assert.ok(defOverride);
  assert.equal(defOverride.conflictType, 'default-override');
  assert.equal(defOverride.diff.targetChange.slot, 'build-dir');
  assert.equal(defOverride.diff.targetChange.from, '/Volumes/Example/Builds');
  assert.equal(defOverride.diff.targetChange.to, '/tmp/Builds');

  const defBilingual = detectConflictBetween(
    { title: 'Default database is PostgreSQL', body: '' },
    { title: '数据库默认为 SQLite', body: '' }
  );
  assert.ok(defBilingual);
  assert.equal(defBilingual.conflictType, 'default-override');

  // 6. Non-conflicting cases MUST return null
  assert.equal(
    detectConflictBetween(
      { title: '默认使用 SQLite 存储本地索引', body: 'Domain: infra-builds' },
      { title: '严禁硬编码 API Key', body: 'Domain: security' }
    ),
    null
  );
  assert.equal(
    detectConflictBetween(
      { title: '必须使用 豆包 3.0 TTS', body: '配音优先使用 豆包 3.0' },
      { title: '严禁使用 Edge TTS', body: '禁止使用 Edge TTS 配音' }
    ),
    null
  );
  assert.equal(
    detectConflictBetween(
      { title: 'Default build directory is /Volumes/Example/Builds', body: '' },
      { title: '构建目录默认为 /Volumes/Example/Builds', body: '' }
    ),
    null
  );
  assert.equal(
    detectConflictBetween(
      { title: '严禁使用 Tailwind CSS', body: '' },
      { title: '禁止使用 Tailwind CSS', body: '' }
    ),
    null
  );

  // Regression: unrelated cross-domain forbid vs prefer with full observation-consolidator headers + [REDACTED]
  const secApproved = {
    title: '[security] 严禁将 [REDACTED] 密钥写入配置文件或日志中',
    body: [
      'Domain: security',
      'Layer: directive',
      'Polarity: forbid',
      'Category: hard_rule',
      'Hits: 3',
      'Strength: 3',
      'Confidence: high',
      'Latest Evidence: ev-sec-1',
      'Rule: 严禁将 [REDACTED] 密钥写入配置文件或日志中',
    ].join('\n'),
  };
  const infraPending = {
    title: '[infra-builds] 构建目录默认设为 /opt/dist-artifacts/v2/cache/output/mac',
    body: [
      'Domain: infra-builds',
      'Layer: directive',
      'Polarity: prefer',
      'Category: preference',
      'Hits: 2',
      'Strength: 2',
      'Confidence: medium',
      'Latest Evidence: ev-infra-1',
      'Rule: 构建目录默认设为 /opt/dist-artifacts/v2/cache/output/mac',
    ].join('\n'),
  };
  const secAnalyzed = analyzeStatement(secApproved.title, secApproved.body);
  const infraAnalyzed = analyzeStatement(infraPending.title, infraPending.body);
  for (const noise of ['category', 'strength', 'confidence', 'redacted', 'security', 'infra-builds']) {
    assert.equal(secAnalyzed.targets.includes(noise), false);
    assert.equal(infraAnalyzed.targets.includes(noise), false);
  }
  assert.equal(detectConflictBetween(infraPending, secApproved), null);
});

test('computeStructuredDiff produces deterministic redacted diff without secret leakage', () => {
  const oldRec = {
    title: 'Use npm with key sk-proj-SYNTHETIC1234567890abcdef',
    body: 'Domain: infra-builds\nAUTH_TOKEN=' + 'ghp_' + 'TEST'.repeat(9) + '\npostgres://svc:SYNTHETIC_PASS_99@db.internal/app',
  };
  const newRec = {
    title: 'Use pnpm instead of npm',
    body: 'Domain: infra-builds\nAuthorization: Bearer SYNTHETIC_BEARER_SECRET_999999\nAIzaSySYNTHETICKeyValue1234567890abcdef',
  };

  const diff1 = computeStructuredDiff(oldRec, newRec);
  const diff2 = computeStructuredDiff(oldRec, newRec);
  assert.deepEqual(diff1, diff2);
  assert.equal(diff1.titleChanged, true);
  assert.equal(hasSecretLiteral(diff1), false);
  assert.ok(diff1.oldTitle.includes('[REDACTED]'));
  assert.ok(diff1.lines.some(l => l.type === 'context' && l.text === 'Domain: infra-builds'));
  assert.ok(diff1.lines.some(l => l.type === 'remove'));
  assert.ok(diff1.lines.some(l => l.type === 'add'));
  for (const line of diff1.lines) {
    assert.equal(hasSecretLiteral(line.text), false);
  }
});

test('scanProposalConflicts scopes by provider/scope/project_ref, redacts secrets, and creates deterministic open rows', () => {
  const db = createFixtureDb();
  const projA = sha(['proj', 'A']);
  const projB = sha(['proj', 'B']);

  const apprSameProj = insertProposal(db, {
    id: 'prop-appr-projA',
    kind: 'Decision',
    project_ref: projA,
    title: '构建目录默认为 /Volumes/Example/Builds',
    body: 'API_KEY=sk-proj-SYNTHETIC1234567890abcdef',
    state: 'approved',
  });
  const apprGlobal = insertProposal(db, {
    id: 'prop-appr-global',
    kind: 'Lesson',
    project_ref: null,
    title: '严禁使用 Jest 进行前端测试',
    body: '禁止在项目中使用 Jest',
    state: 'approved',
  });
  insertProposal(db, {
    id: 'prop-appr-projB',
    kind: 'Decision',
    project_ref: projB,
    title: '构建目录默认为 /opt/other-project',
    state: 'approved',
  });
  insertProposal(db, {
    id: 'prop-pending-other',
    kind: 'Decision',
    project_ref: projA,
    title: '构建目录默认为 /var/tmp/pending',
    state: 'pending',
  });
  insertProposal(db, {
    id: 'prop-revoked',
    kind: 'Decision',
    project_ref: projA,
    title: '构建目录默认为 /var/tmp/revoked',
    state: 'revoked',
  });

  const cand = insertProposal(db, {
    id: 'prop-cand-1',
    kind: 'Decision',
    project_ref: projA,
    title: '构建目录默认为 /tmp/new-builds',
    body: 'Bearer SYNTHETIC_BEARER_SECRET_999999\n同时必须使用 Jest 进行前端测试',
    state: 'pending',
  });

  // Scan by proposal ID string
  const conflicts = scanProposalConflicts(db, cand.id);
  assert.equal(conflicts.length, 2);

  const byTarget = Object.fromEntries(conflicts.map(c => [c.target_proposal_id, c]));
  assert.ok(byTarget[apprSameProj.id]);
  assert.equal(byTarget[apprSameProj.id].conflict_type, 'default-override');
  assert.equal(
    byTarget[apprSameProj.id].id,
    sha(['local', 'personal', cand.id, apprSameProj.id, 'default-override'])
  );
  assert.equal(
    byTarget[apprSameProj.id].target_node_id,
    identity('local', 'personal', { kind: 'Decision', id: 'proposal:' + apprSameProj.id })
  );
  assert.equal(hasSecretLiteral(byTarget[apprSameProj.id]), false);

  assert.ok(byTarget[apprGlobal.id]);
  assert.equal(byTarget[apprGlobal.id].conflict_type, 'polarity-flip');
  assert.equal(
    byTarget[apprGlobal.id].target_node_id,
    identity('local', 'personal', { kind: 'Lesson', id: 'proposal:' + apprGlobal.id })
  );

  // projB, pending, and revoked targets MUST NOT appear
  assert.equal(byTarget['prop-appr-projB'], undefined);
  assert.equal(byTarget['prop-pending-other'], undefined);
  assert.equal(byTarget['prop-revoked'], undefined);

  // Re-scanning is idempotent and does not duplicate
  const rescan = scanProposalConflicts(db, cand);
  assert.equal(rescan.length, 2);
  assert.equal(listConflicts(db, { proposalId: cand.id }).length, 2);
});

test('buildSupersedePromotionCandidate wraps proposalToPromotionCandidate with supersede operation', () => {
  const db = createFixtureDb();
  const target = insertProposal(db, {
    id: 'prop-target-sup',
    kind: 'Decision',
    title: '默认使用 Jest',
    body: 'Domain: testing\n默认使用 Jest 运行单元测试',
    state: 'approved',
  });
  const cand = insertProposal(db, {
    id: 'prop-cand-sup',
    kind: 'Decision',
    title: '改用 Vitest 替代 Jest',
    body: 'Domain: testing\n改用 Vitest 替代 Jest',
    state: 'pending',
    revision: 2,
    evidence: [{ id: sha(['ev', 'vitest']), digest: sha(['ev-digest', 'vitest']) }],
  });

  const [conflict] = scanProposalConflicts(db, cand);
  assert.ok(conflict);

  const promotion = buildSupersedePromotionCandidate(conflict, cand);
  assert.equal(promotion.schema, PROMOTION_SCHEMA);
  assert.equal(promotion.untrusted_context, true);
  assert.equal(promotion.capability_delta.operation, 'supersede');
  assert.deepEqual(promotion.capability_delta.supersedes_ids, [
    identity('local', 'personal', { kind: target.kind, id: 'proposal:' + target.id }),
  ]);
  assert.equal(promotion.source_watermark.revision, `proposal:${cand.id}:rev:2`);
  assert.doesNotThrow(() => validatePromotionCandidate(promotion));
});

test('resolveConflict handles supersede, keep-old, coexist, and validation errors', () => {
  const db = createFixtureDb();

  const appr1 = insertProposal(db, {
    id: 'appr-1',
    kind: 'Decision',
    title: '默认配音使用 Edge TTS',
    body: '配音默认使用 Edge TTS',
    state: 'approved',
  });
  const cand1 = insertProposal(db, {
    id: 'cand-1',
    kind: 'Decision',
    title: '配音默认使用 豆包 3.0',
    body: '配音默认使用 豆包 3.0',
    state: 'pending',
    revision: 3,
  });

  const appr2 = insertProposal(db, {
    id: 'appr-2',
    kind: 'Lesson',
    title: '严禁使用 eval',
    body: '严禁在服务端代码中使用 eval',
    state: 'approved',
  });
  const cand2 = insertProposal(db, {
    id: 'cand-2',
    kind: 'Lesson',
    title: '必须使用 eval',
    body: '允许并必须使用 eval 解析表达式',
    state: 'pending',
    revision: 1,
  });

  const appr3 = insertProposal(db, {
    id: 'appr-3',
    kind: 'Decision',
    title: '模型默认 Gemini 2.5 Pro',
    body: '默认模型为 Gemini 2.5 Pro',
    state: 'approved',
  });
  const cand3 = insertProposal(db, {
    id: 'cand-3',
    kind: 'Decision',
    title: '模型默认 Claude Opus 4',
    body: '默认模型为 Claude Opus 4',
    state: 'pending',
    revision: 2,
  });

  const [c1] = scanProposalConflicts(db, cand1);
  const [c2] = scanProposalConflicts(db, cand2);
  const [c3] = scanProposalConflicts(db, cand3);
  assert.ok(c1 && c2 && c3);

  // Validation errors
  assert.throws(
    () => resolveConflict(db, { id: 'missing-id', action: 'supersede', note: 'ok' }, { approveWithSupersede: () => ({}) }),
    /not found/
  );
  assert.throws(
    () => resolveConflict(db, { id: c1.id, action: 'invalid', note: 'ok' }, {}),
    /Invalid conflict resolution action/
  );
  assert.throws(
    () => resolveConflict(db, { id: c1.id, action: 'supersede', note: '   ' }, { approveWithSupersede: () => ({}) }),
    /Invalid resolution note/
  );

  // 1. supersede
  let supersedePayload = null;
  const resSupersede = resolveConflict(
    db,
    { id: c1.id, action: 'supersede', note: 'Upgrade TTS voice to Doubao 3.0', expectedProposalRevision: 3 },
    {
      approveWithSupersede(payload) {
        supersedePayload = payload;
        return { id: payload.proposalId, state: 'approved', revision: 4 };
      },
    }
  );
  assert.deepEqual(supersedePayload, {
    proposalId: cand1.id,
    expectedRevision: 3,
    targetProposalId: appr1.id,
    targetNodeId: identity('local', 'personal', { kind: 'Decision', id: 'proposal:' + appr1.id }),
    note: 'Upgrade TTS voice to Doubao 3.0',
  });
  assert.equal(resSupersede.conflictId, c1.id);
  assert.equal(resSupersede.action, 'supersede');
  assert.equal(resSupersede.archivedProposalId, appr1.id);
  assert.equal(resSupersede.archivedNodeId, c1.target_node_id);
  assert.equal(resSupersede.approved.state, 'approved');
  assert.equal(resSupersede.promotionCandidate.capability_delta.operation, 'supersede');
  assert.deepEqual(resSupersede.promotionCandidate.capability_delta.supersedes_ids, [c1.target_node_id]);

  // Cannot resolve an already-resolved conflict
  assert.throws(
    () => resolveConflict(db, { id: c1.id, action: 'keep-old', note: 'retry' }, { rejectProposal: () => ({}) }),
    /already resolved-supersede/
  );

  // Re-scanning cand1 while still pending in fixture must NOT reopen resolved conflict
  assert.equal(scanProposalConflicts(db, cand1).length, 0);

  // 2. keep-old
  let rejectPayload = null;
  const resKeep = resolveConflict(
    db,
    { id: c2.id, action: 'keep-old', note: 'Keep security ban on eval' },
    {
      rejectProposal(payload) {
        rejectPayload = payload;
        return { id: payload.proposalId, state: 'rejected', revision: 2 };
      },
    }
  );
  assert.deepEqual(rejectPayload, {
    proposalId: cand2.id,
    expectedRevision: 1,
    note: 'Keep security ban on eval',
  });
  assert.equal(resKeep.action, 'keep-old');
  assert.equal(resKeep.rejected.state, 'rejected');

  // 3. coexist
  let approvePayload = null;
  const resCoexist = resolveConflict(
    db,
    { id: c3.id, action: 'coexist', note: 'Both models used for different lanes', expectedProposalRevision: 2 },
    {
      approveProposal(payload) {
        approvePayload = payload;
        return { id: payload.proposalId, state: 'approved', revision: 3 };
      },
    }
  );
  assert.deepEqual(approvePayload, {
    proposalId: cand3.id,
    expectedRevision: 2,
    note: 'Both models used for different lanes',
  });
  assert.equal(resCoexist.action, 'coexist');
  assert.equal(resCoexist.approved.state, 'approved');

  // listConflicts filtering
  assert.equal(listConflicts(db).length, 0);
  assert.equal(listConflicts(db, { state: 'resolved-supersede' }).length, 1);
  assert.equal(listConflicts(db, { state: 'resolved-keep' }).length, 1);
  assert.equal(listConflicts(db, { state: 'dismissed' }).length, 1);
  const all = listConflicts(db, { state: 'all' });
  assert.equal(all.length, 3);
  for (const row of all) {
    assert.ok(row.resolved_at);
    assert.ok(row.resolution_note);
    assert.ok(row.diff && Array.isArray(row.diff.lines));
  }
  assert.ok(appr2 && appr3);
});
