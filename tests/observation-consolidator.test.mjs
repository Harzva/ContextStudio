import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { identity, sha } from '../packages/cli/lib/context-protocol.mjs';
import * as contextStore from '../packages/cli/lib/context-store.mjs';
import {
  DOMAINS,
  CORRECTION_RULES,
  initObservationTables,
  clearObservationsForScope,
  classifyDomain,
  extractStandardsFromText,
  consolidateObservations,
  listObservations,
} from '../packages/cli/lib/observation-consolidator.mjs';

function createDb({ withContextTables = true, withInputsTable = true } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  if (withInputsTable) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        project TEXT NOT NULL,
        project_id TEXT NOT NULL,
        first_at TEXT,
        last_at TEXT,
        users INTEGER NOT NULL DEFAULT 0,
        assistants INTEGER NOT NULL DEFAULT 0,
        tools INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS inputs (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        text TEXT NOT NULL
      );
    `);
  }
  if (withContextTables) {
    contextStore.initContext(db);
  } else {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ctx_nodes (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        scope TEXT NOT NULL,
        kind TEXT NOT NULL,
        native_id TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT,
        visibility TEXT NOT NULL,
        project_ref TEXT,
        occurred_at TEXT,
        status TEXT,
        locator TEXT NOT NULL,
        digest TEXT NOT NULL,
        origin TEXT NOT NULL,
        generation TEXT NOT NULL,
        input_id TEXT,
        lifecycle_state TEXT,
        outcome TEXT,
        project_uri TEXT,
        supersedes_ids TEXT
      );
    `);
  }
  initObservationTables(db);
  return db;
}

function insertEvidenceNode(db, {
  provider = 'local',
  scope = 'personal',
  nativeId,
  title = 'User input',
  body = null,
  inputId = null,
  projectRef = null,
  occurredAt = '2026-12-14T10:00:00.000Z',
  lifecycleState = null,
  status = null,
  origin = 'source',
  kind = 'Evidence',
} = {}) {
  const id = identity(provider, scope, { kind, id: nativeId });
  const digest = sha([provider, scope, kind, nativeId, title, body, inputId, occurredAt]);
  db.prepare(`
    INSERT INTO ctx_nodes (
      id, provider, scope, kind, native_id, title, body, visibility, project_ref,
      occurred_at, status, locator, digest, origin, generation, input_id, lifecycle_state
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'content', ?, ?, ?, '{}', ?, ?, 'gen-1', ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      body = excluded.body,
      digest = excluded.digest,
      occurred_at = excluded.occurred_at,
      status = excluded.status,
      lifecycle_state = excluded.lifecycle_state,
      input_id = excluded.input_id
  `).run(id, provider, scope, kind, nativeId, title, body, projectRef, occurredAt, status, digest, origin, inputId, lifecycleState);
  return { id, digest };
}

test('initObservationTables is idempotent and exports expected shared vocabulary', () => {
  assert.deepEqual(DOMAINS, [
    'ui-web',
    'paper-figures',
    'media-video-tts',
    'infra-builds',
    'security',
    'testing',
    'workflow',
    'general',
  ]);
  assert.ok(Array.isArray(CORRECTION_RULES) && CORRECTION_RULES.length >= 8);

  const db = createDb({ withContextTables: false, withInputsTable: false });
  initObservationTables(db);
  initObservationTables(db);

  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('ctx_reflect_cursors','ctx_observations') ORDER BY name").all();
  assert.deepEqual(tables.map(t => t.name), ['ctx_observations', 'ctx_reflect_cursors']);

  const idx = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='ctx_observations_scope'").get();
  assert.equal(idx.name, 'ctx_observations_scope');
});

test('classifyDomain deterministically classifies CJK and EN texts across all domains', () => {
  assert.equal(classifyDomain('严禁在论文配图中使用糖果色背景和圆角卡片，使用 Booktabs 三线表'), 'paper-figures');
  assert.equal(classifyDomain('中文配音默认使用豆包 3.0，字幕用 faster-whisper 对齐'), 'media-video-tts');
  assert.equal(classifyDomain('不要在侧边栏和深色模式 UI 中使用硬编码颜色，用 CSS tokens'), 'ui-web');
  assert.equal(classifyDomain('Never hardcode API_KEY or JWT bearer tokens in repository files'), 'security');
  assert.equal(classifyDomain('Always run unit tests with node:test and verify coverage before commit'), 'testing');
  assert.equal(classifyDomain('构建产物一律放到 /Volumes/Example/Builds，不要放到 /tmp'), 'infra-builds');
  assert.equal(classifyDomain('提交代码前走 openspec 评审流程并派发 code review'), 'workflow');
  assert.equal(classifyDomain('Always keep answers concise and direct'), 'general');
});

test('extractStandardsFromText strips wrappers/code blocks and rejects noise, delegated prompts, and questions', () => {
  const noiseInputs = [
    '',
    '   \n  ',
    '<SYSTEM_MESSAGE>\nAlways run git status before editing.\n</SYSTEM_MESSAGE>',
    '[board] the latest message is #1: 严禁使用 /tmp',
    '# AGENTS.md instructions\nNever leak secrets',
    'Tool output: Never use eval()',
    'HEARTBEAT_OK',
    '[botstudio-dispatch]\n严禁修改 main 分支',
    'You have just started. Your assignment:\nDO NOT run git checkout',
    'You are a subagent working on X.\nAlways verify tests.',
    'TaskId: task-42\nDelegatedBy: coordinator\n始终保持简洁',
    'Role: Reviewer\nBrief: Always run tests before approval',
    '请按以下任务书独立执行：必须检查所有路径',
    '需不需要禁止使用 /tmp？',
    '要不要改用 pnpm',
    '是否需要默认开启深色模式',
    '默认端口是什么？',
    'Should we always run tests before commit?',
    'Do we need to switch to node:test',
    'Why not use jest instead of node:test',
    '严禁使用 /tmp 目录吗',
    '```js\n// Never use var in code\nconst API_KEY = "sk-proj-SYNTHETIC1234567890abcdef";\n```',
  ];

  for (const sample of noiseInputs) {
    assert.deepEqual(extractStandardsFromText(sample), [], `Expected empty extraction for: ${sample}`);
  }

  // Wrapper tags around valid user directives should be unwrapped and extracted
  const wrapped = `
    <environment_context>cwd=/tmp\nAlways ignore this wrapper</environment_context>
    <system-reminder>Never read this internal block</system-reminder>
    <user_query>不要再把构建产物放到 /tmp 目录！</user_query>
  `;
  const wrappedOut = extractStandardsFromText(wrapped);
  assert.equal(wrappedOut.length, 1);
  assert.equal(wrappedOut[0].layer, 'directive');
  assert.equal(wrappedOut[0].polarity, 'forbid');
  assert.equal(wrappedOut[0].domain, 'infra-builds');

  // Question followed by real rule: question rejected, real rule kept
  const mixed = '要不要改用 pnpm？以后都统一用 pnpm，不要用 npm。';
  const mixedOut = extractStandardsFromText(mixed);
  assert.equal(mixedOut.length, 1);
  assert.equal(mixedOut[0].polarity, 'require');
  assert.match(mixedOut[0].canonicalText, /pnpm/);

  // Code block stripped while surrounding directive is kept
  const withCode = '在代码里：\n```sh\nexport SECRET=abc\n// Never use bash\n```\n严禁把真实密钥写进仓库。';
  const withCodeOut = extractStandardsFromText(withCode);
  assert.equal(withCodeOut.length, 1);
  assert.equal(withCodeOut[0].domain, 'security');
  assert.equal(withCodeOut[0].polarity, 'forbid');
});

test('extractStandardsFromText extracts CJK+EN polarities/layers and redacts secrets', () => {
  const synthKey = 'sk-proj-SYNTHETIC1234567890abcdef';
  const synthGh = 'ghp_' + 'TEST'.repeat(9);
  const synthJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzeW50aGV0aWMifQ.SYNTHETIC_SIG_12345';

  const input = [
    `1. 严禁把 API_KEY=${synthKey} 或 ${synthGh} 提交到仓库。`,
    `2. Always strip Authorization: Bearer ${synthJwt} before logging.`,
    '3. 中文配音默认使用豆包 3.0。',
    '4. 不要用 jest，改用 node:test。',
    '5. Switch to SQLite WAL mode instead of JSON files.',
    '6. 必须对所有外部路径做真实路径校验。',
    '7. 踩坑：SQLite 嵌套 BEGIN IMMEDIATE 会直接报错。',
    '8. 不建议在暗色卡片上使用低对比度细灰字。',
  ].join('\n');

  const extracted = extractStandardsFromText(input);
  assert.equal(extracted.length, 8);

  const serialized = JSON.stringify(extracted);
  assert.equal(serialized.includes(synthKey), false);
  assert.equal(serialized.includes(synthGh), false);
  assert.equal(serialized.includes(synthJwt), false);
  assert.ok(serialized.includes('[REDACTED]'));

  assert.equal(extracted[0].polarity, 'forbid');
  assert.equal(extracted[0].layer, 'directive');
  assert.equal(extracted[0].strength, 3);
  assert.equal(extracted[0].domain, 'security');

  assert.equal(extracted[1].polarity, 'require');
  assert.equal(extracted[1].layer, 'directive');
  assert.equal(extracted[1].strength, 3);
  assert.equal(extracted[1].domain, 'security');

  assert.equal(extracted[2].polarity, 'prefer');
  assert.equal(extracted[2].layer, 'directive');
  assert.equal(extracted[2].domain, 'media-video-tts');

  assert.equal(extracted[3].polarity, 'replace');
  assert.equal(extracted[3].layer, 'directive');
  assert.equal(extracted[3].domain, 'testing');

  assert.equal(extracted[4].polarity, 'replace');
  assert.equal(extracted[4].layer, 'directive');

  assert.equal(extracted[5].polarity, 'require');
  assert.equal(extracted[5].layer, 'directive');

  assert.equal(extracted[6].layer, 'experience');
  assert.equal(extracted[6].category, 'experience');
  assert.equal(extracted[6].polarity, 'neutral');
  assert.equal(extracted[6].strength, 1);

  assert.equal(extracted[7].layer, 'experience');
  assert.equal(extracted[7].category, 'antipattern');
  assert.equal(extracted[7].polarity, 'forbid');
  assert.equal(extracted[7].domain, 'ui-web');
});

test('consolidateObservations handles incremental cursor skipping, inputs fallback, hard-revoke exclusion, and full reset', () => {
  const db = createDb();
  const projA = identity('local', 'personal', { kind: 'Project', id: 'proj-a' });

  db.prepare('INSERT INTO sessions (id, source, project, project_id) VALUES (?, ?, ?, ?)').run('sess-1', 'codex', 'demo', projA);
  db.prepare('INSERT INTO inputs (id, session_id, text) VALUES (?, ?, ?)').run('inp-1', 'sess-1', '必须使用 node:test 运行单元测试。');

  // Evidence 1 reads effective_body via LEFT JOIN inputs
  insertEvidenceNode(db, {
    nativeId: 'ev-1',
    body: null,
    inputId: 'inp-1',
    projectRef: projA,
    occurredAt: '2026-12-14T08:00:00.000Z',
  });
  // Hard-revoked evidence MUST be skipped
  insertEvidenceNode(db, {
    nativeId: 'ev-revoked-1',
    body: '严禁跳过安全扫描。',
    projectRef: projA,
    occurredAt: '2026-12-14T08:05:00.000Z',
    lifecycleState: 'hard-revoke',
  });
  insertEvidenceNode(db, {
    nativeId: 'ev-revoked-2',
    body: '严禁使用硬编码端口。',
    projectRef: projA,
    occurredAt: '2026-12-14T08:06:00.000Z',
    status: 'hard-revoke',
  });
  // Derived node MUST be ignored (origin !== 'source')
  insertEvidenceNode(db, {
    nativeId: 'ev-derived',
    body: '严禁忽略 derived 过滤。',
    projectRef: projA,
    occurredAt: '2026-12-14T08:07:00.000Z',
    origin: 'derived',
  });

  const run1 = consolidateObservations(db, { provider: 'local', scope: 'personal' });
  assert.equal(run1.mode, 'incremental');
  assert.equal(run1.scannedEvidence, 1);
  assert.equal(run1.newlyProcessed, 1);
  assert.equal(run1.extractedStatements, 1);
  assert.equal(run1.observationsCreated, 1);
  assert.equal(run1.observationsUpdated, 0);
  assert.ok(run1.cursorUpdatedAt);

  // Second incremental run skips ev-1
  const run2 = consolidateObservations(db, { provider: 'local', scope: 'personal' });
  assert.equal(run2.scannedEvidence, 1);
  assert.equal(run2.newlyProcessed, 0);
  assert.equal(run2.observationsCreated, 0);
  assert.equal(run2.observationsUpdated, 0);

  // Add a second evidence with similar rule -> processed incrementally, clusters with ev-1
  const ev2 = insertEvidenceNode(db, {
    nativeId: 'ev-2',
    body: '务必使用 node:test 运行单元测试。',
    projectRef: projA,
    occurredAt: '2026-12-14T09:00:00.000Z',
  });
  const run3 = consolidateObservations(db, { provider: 'local', scope: 'personal' });
  assert.equal(run3.scannedEvidence, 2);
  assert.equal(run3.newlyProcessed, 1);
  assert.equal(run3.observationsCreated, 0);
  assert.equal(run3.observationsUpdated, 1);

  const obs = listObservations(db, { provider: 'local', scope: 'personal' });
  assert.equal(obs.length, 1);
  assert.equal(obs[0].hitCount, 2);
  assert.equal(obs[0].latestEvidenceId, ev2.id);
  assert.equal(obs[0].confidence, 'medium');

  // full: true re-processes all evidence without duplicating hitCount
  const runFull = consolidateObservations(db, { provider: 'local', scope: 'personal', full: true });
  assert.equal(runFull.mode, 'full');
  assert.equal(runFull.scannedEvidence, 2);
  assert.equal(runFull.newlyProcessed, 2);
  const obsAfterFull = listObservations(db, { provider: 'local', scope: 'personal' });
  assert.equal(obsAfterFull.length, 1);
  assert.equal(obsAfterFull[0].hitCount, 2);

  // Digest change on ev-1 triggers incremental re-scan of only ev-1
  insertEvidenceNode(db, {
    nativeId: 'ev-1',
    body: '必须使用 node:test 运行全部单元测试，不要跳过。',
    inputId: null,
    projectRef: projA,
    occurredAt: '2026-12-14T08:00:00.000Z',
  });
  const run4 = consolidateObservations(db, { provider: 'local', scope: 'personal' });
  assert.equal(run4.newlyProcessed, 1);
});

test('clustering respects polarity compatibility and project boundaries', () => {
  const db = createDb({ withContextTables: false, withInputsTable: false });
  const projA = 'proj-alpha';
  const projB = 'proj-beta';

  // Same project, compatible positive polarities (require + prefer) -> merge
  insertEvidenceNode(db, {
    nativeId: 'e1',
    body: '默认使用豆包 3.0 作为中文配音引擎。',
    projectRef: projA,
    occurredAt: '2026-12-14T01:00:00.000Z',
  });
  insertEvidenceNode(db, {
    nativeId: 'e2',
    body: '必须使用豆包 3.0 作为中文配音引擎。',
    projectRef: projA,
    occurredAt: '2026-12-14T02:00:00.000Z',
  });
  // Opposite polarity (forbid) in same project -> MUST NOT merge with require/prefer
  insertEvidenceNode(db, {
    nativeId: 'e3',
    body: '不要使用豆包 3.0 作为中文配音引擎。',
    projectRef: projA,
    occurredAt: '2026-12-14T03:00:00.000Z',
  });
  // Same positive rule in different project -> MUST NOT merge across projects
  insertEvidenceNode(db, {
    nativeId: 'e4',
    body: '默认使用豆包 3.0 作为中文配音引擎。',
    projectRef: projB,
    occurredAt: '2026-12-14T04:00:00.000Z',
  });

  consolidateObservations(db);

  const projAObs = listObservations(db, { project: projA });
  assert.equal(projAObs.length, 2);
  const posObs = projAObs.find(o => o.polarity === 'prefer' || o.polarity === 'require');
  const negObs = projAObs.find(o => o.polarity === 'forbid');
  assert.equal(posObs.hitCount, 2);
  assert.equal(negObs.hitCount, 1);

  const projBObs = listObservations(db, { project: projB });
  assert.equal(projBObs.length, 1);
  assert.equal(projBObs[0].hitCount, 1);
});

test('proposal threshold creation, pending updates, high-strength auto-propose, and context-store integration', () => {
  const db = createDb();
  const proj = identity('local', 'personal', { kind: 'Project', id: 'ctx-studio' });
  insertEvidenceNode(db, {
    nativeId: 'proj-ctx',
    kind: 'Project',
    title: 'ContextStudio',
    body: null,
    projectRef: null,
  });

  const readyEvents = [];
  const proposeCalls = [];
  const updateCalls = [];
  const hooks = {
    proposeFn: (payload) => {
      proposeCalls.push(payload);
      return contextStore.propose(db, payload);
    },
    updatePendingProposalFn: (payload) => {
      updateCalls.push(payload);
      const current = db.prepare('SELECT revision, state FROM ctx_proposals WHERE id = ?').get(payload.id);
      return contextStore.editProposal(db, {
        id: payload.id,
        expectedRevision: current.revision,
        title: payload.title,
        body: payload.body,
        note: payload.note,
      });
    },
    onProposalReadyFn: (evt) => readyEvents.push(evt),
  };

  // Hit 1 (strength=2 < 3, hitCount=1 < minHits=2): no proposal yet
  insertEvidenceNode(db, {
    nativeId: 'ev-a',
    body: '默认将构建产物输出到 /Volumes/Example/Builds 目录。',
    projectRef: proj,
    occurredAt: '2026-12-14T10:00:00.000Z',
  });
  let res = consolidateObservations(db, { minHits: 2 }, hooks);
  assert.equal(res.proposalsCreated, 0);
  assert.equal(proposeCalls.length, 0);

  // Hit 2: reaches minHits=2 -> creates Decision proposal
  const evB = insertEvidenceNode(db, {
    nativeId: 'ev-b',
    body: '优先将构建产物输出到 /Volumes/Example/Builds 目录。',
    projectRef: proj,
    occurredAt: '2026-12-14T11:00:00.000Z',
  });
  res = consolidateObservations(db, { minHits: 2 }, hooks);
  assert.equal(res.proposalsCreated, 1);
  assert.equal(proposeCalls.length, 1);
  assert.equal(proposeCalls[0].kind, 'Decision');
  assert.match(proposeCalls[0].body, /^Domain: infra-builds/m);
  assert.match(proposeCalls[0].body, /^Layer: directive/m);
  assert.match(proposeCalls[0].body, /^Polarity: prefer/m);
  assert.match(proposeCalls[0].body, /^Hits: 2/m);
  assert.match(proposeCalls[0].body, new RegExp(`^Latest Evidence: ${evB.id}`, 'm'));
  assert.equal(readyEvents.length, 1);
  assert.equal(readyEvents[0].action, 'created');

  // Hit 3: existing pending proposal updated via updatePendingProposalFn, confidence becomes high
  const evC = insertEvidenceNode(db, {
    nativeId: 'ev-c',
    body: '构建产物必须输出到 /Volumes/Example/Builds 目录。',
    projectRef: proj,
    occurredAt: '2026-12-14T12:00:00.000Z',
  });
  res = consolidateObservations(db, { minHits: 2 }, hooks);
  assert.equal(res.proposalsCreated, 0);
  assert.equal(res.proposalsUpdated, 1);
  assert.equal(updateCalls.length, 1);
  assert.match(updateCalls[0].body, /^Hits: 3/m);
  assert.match(updateCalls[0].body, new RegExp(`^Latest Evidence: ${evC.id}`, 'm'));
  assert.equal(readyEvents.length, 2);
  assert.equal(readyEvents[1].action, 'updated');

  const obsAfter3 = listObservations(db, { minHits: 3 });
  assert.equal(obsAfter3.length, 1);
  assert.equal(obsAfter3[0].confidence, 'high');
  assert.ok(obsAfter3[0].proposalId);

  // Approve the proposal in contextStore; Hit 4 must NOT crash trying to edit non-pending proposal
  const propRow = db.prepare('SELECT id, revision FROM ctx_proposals WHERE id = ?').get(obsAfter3[0].proposalId);
  contextStore.review(db, { id: propRow.id, expectedRevision: propRow.revision, action: 'approve', note: 'Verified' });

  insertEvidenceNode(db, {
    nativeId: 'ev-d',
    body: '务必把构建产物输出到 /Volumes/Example/Builds 目录。',
    projectRef: proj,
    occurredAt: '2026-12-14T13:00:00.000Z',
  });
  res = consolidateObservations(db, { minHits: 2 }, hooks);
  assert.equal(res.proposalsUpdated, 0);
  assert.equal(updateCalls.length, 1);

  // High-strength single hit (strength=3) with autoProposeHighStrength=true proposes on hit 1
  insertEvidenceNode(db, {
    nativeId: 'ev-sec',
    body: '严禁把 sk-proj-SYNTHETIC1234567890abcdef 写入公开日志。',
    projectRef: proj,
    occurredAt: '2026-12-14T14:00:00.000Z',
  });
  res = consolidateObservations(db, { minHits: 2, autoProposeHighStrength: true }, hooks);
  assert.equal(res.proposalsCreated, 1);
  assert.equal(proposeCalls[1].kind, 'Decision');
  assert.equal(proposeCalls[1].body.includes('SYNTHETIC1234567890abcdef'), false);
  assert.ok(proposeCalls[1].body.includes('[REDACTED]'));

  // Experience layer creates Lesson proposal
  insertEvidenceNode(db, {
    nativeId: 'ev-exp-1',
    body: '踩坑：Puppeteer 截图在无头环境下经常丢失中文字体。',
    projectRef: proj,
    occurredAt: '2026-12-14T15:00:00.000Z',
  });
  insertEvidenceNode(db, {
    nativeId: 'ev-exp-2',
    body: '教训：Puppeteer 截图在无头环境下容易丢失中文字体。',
    projectRef: proj,
    occurredAt: '2026-12-14T16:00:00.000Z',
  });
  res = consolidateObservations(db, { minHits: 2 }, hooks);
  assert.equal(res.proposalsCreated, 1);
  assert.equal(proposeCalls[2].kind, 'Lesson');
});

test('autoProposeHighStrength=false defers strength=3 proposal until minHits and caps evidenceIds at 20', () => {
  const db = createDb({ withContextTables: false, withInputsTable: false });
  const createdPayloads = [];
  const updatedPayloads = [];
  const hooks = {
    proposeFn: (p) => {
      createdPayloads.push(p);
      return { id: 'mock-prop-1' };
    },
    updatePendingProposalFn: (p) => updatedPayloads.push(p),
  };

  insertEvidenceNode(db, {
    nativeId: 'high-1',
    body: '严禁在生产环境开启调试模式。',
    occurredAt: '2026-12-14T01:00:00.000Z',
  });
  let res = consolidateObservations(db, { minHits: 2, autoProposeHighStrength: false }, hooks);
  assert.equal(res.proposalsCreated, 0);

  // Add 21 more matching hits (total 22 distinct evidence IDs)
  for (let i = 2; i <= 22; i++) {
    insertEvidenceNode(db, {
      nativeId: `high-${i}`,
      body: '严禁在生产环境开启调试模式。',
      occurredAt: `2026-12-14T${String(Math.floor(i / 2)).padStart(2, '0')}:${String((i % 2) * 30).padStart(2, '0')}:00.000Z`,
    });
  }
  res = consolidateObservations(db, { minHits: 2, autoProposeHighStrength: false }, hooks);
  assert.equal(res.proposalsCreated, 1);
  assert.equal(createdPayloads[0].evidenceIds.length, 20);
  assert.equal(new Set(createdPayloads[0].evidenceIds).size, 20);
});

test('listObservations filters and clearObservationsForScope isolates scope cleanup', () => {
  const db = createDb({ withContextTables: false, withInputsTable: false });

  insertEvidenceNode(db, {
    provider: 'local',
    scope: 'personal',
    nativeId: 's1-e1',
    body: '严禁在 UI 界面使用糖果色。',
    occurredAt: '2026-12-14T10:00:00.000Z',
  });
  insertEvidenceNode(db, {
    provider: 'local',
    scope: 'personal',
    nativeId: 's1-e2',
    body: '踩坑：忘记设置字体回退导致中文渲染异常。',
    occurredAt: '2026-12-14T10:05:00.000Z',
  });
  insertEvidenceNode(db, {
    provider: 'botstudio',
    scope: 'space-a',
    nativeId: 's2-e1',
    body: 'Always run unit tests before merge.',
    occurredAt: '2026-12-14T10:10:00.000Z',
  });

  consolidateObservations(db, { provider: 'local', scope: 'personal' });
  consolidateObservations(db, { provider: 'botstudio', scope: 'space-a' });

  assert.equal(listObservations(db, { provider: 'local', scope: 'personal' }).length, 2);
  assert.equal(listObservations(db, { provider: 'local', scope: 'personal', layer: 'directive' }).length, 1);
  assert.equal(listObservations(db, { provider: 'local', scope: 'personal', layer: 'experience' }).length, 1);
  assert.equal(listObservations(db, { provider: 'local', scope: 'personal', domain: 'ui-web' }).length, 1);
  assert.equal(listObservations(db, { provider: 'local', scope: 'personal', limit: 1 }).length, 1);

  clearObservationsForScope(db, 'local', 'personal');

  assert.equal(listObservations(db, { provider: 'local', scope: 'personal' }).length, 0);
  const remainingCursors = db.prepare('SELECT provider, scope FROM ctx_reflect_cursors').all();
  assert.deepEqual(remainingCursors.map(r => `${r.provider}:${r.scope}`), ['botstudio:space-a']);
  assert.equal(listObservations(db, { provider: 'botstudio', scope: 'space-a' }).length, 1);
});

test('distinct tool/path targets and finalized proposals never swallow conflicting newer standards', () => {
  const db = createDb();
  const proj = identity('local', 'personal', { kind: 'Project', id: 'repo-1' });
  const hooks = {
    proposeFn: (payload) => contextStore.propose(db, payload),
    updatePendingProposalFn: (payload) => {
      const current = db.prepare('SELECT revision FROM ctx_proposals WHERE id = ?').get(payload.id);
      return contextStore.editProposal(db, {
        id: payload.id,
        expectedRevision: current.revision,
        title: payload.title,
        body: payload.body,
        note: payload.note,
      });
    },
  };

  // 1. Consolidate and approve initial standards: Jest & /opt/builds/alpha
  insertEvidenceNode(db, {
    nativeId: 'jest-1',
    body: 'Always use Jest for unit testing.',
    projectRef: proj,
    occurredAt: '2026-12-14T08:00:00.000Z',
  });
  insertEvidenceNode(db, {
    nativeId: 'alpha-1',
    body: '构建输出目录默认使用 /opt/builds/alpha 目录。',
    projectRef: proj,
    occurredAt: '2026-12-14T08:05:00.000Z',
  });
  insertEvidenceNode(db, {
    nativeId: 'alpha-2',
    body: '构建输出目录默认使用 /opt/builds/alpha 目录。',
    projectRef: proj,
    occurredAt: '2026-12-14T08:06:00.000Z',
  });

  const initial = consolidateObservations(db, { minHits: 2 }, hooks);
  assert.equal(initial.observationsCreated, 2);
  assert.equal(initial.proposalsCreated, 2);

  for (const prop of db.prepare("SELECT id, revision FROM ctx_proposals WHERE state = 'pending'").all()) {
    contextStore.review(db, {
      id: prop.id,
      expectedRevision: prop.revision,
      action: 'approve',
      note: 'Approved baseline',
    });
  }

  // 2. Import conflicting newer standards with high lexical overlap: Vitest & /opt/builds/beta
  insertEvidenceNode(db, {
    nativeId: 'vitest-1',
    body: 'Always use Vitest for unit testing.',
    projectRef: proj,
    occurredAt: '2026-12-14T09:00:00.000Z',
  });
  insertEvidenceNode(db, {
    nativeId: 'vitest-2',
    body: 'Always use Vitest for unit testing.',
    projectRef: proj,
    occurredAt: '2026-12-14T09:05:00.000Z',
  });
  insertEvidenceNode(db, {
    nativeId: 'beta-1',
    body: '构建输出目录默认设为 /opt/builds/beta 目录。',
    projectRef: proj,
    occurredAt: '2026-12-14T09:10:00.000Z',
  });
  insertEvidenceNode(db, {
    nativeId: 'beta-2',
    body: '构建输出目录默认设为 /opt/builds/beta 目录。',
    projectRef: proj,
    occurredAt: '2026-12-14T09:15:00.000Z',
  });

  const second = consolidateObservations(db, { minHits: 2 }, hooks);
  assert.equal(second.observationsCreated, 2);
  assert.equal(second.observationsUpdated, 0);
  assert.equal(second.proposalsCreated, 2);

  const allObs = listObservations(db, { provider: 'local', scope: 'personal' });
  assert.equal(allObs.length, 4);
  const pendingProps = contextStore.proposals(db, { provider: 'local', scope: 'personal', state: 'pending' });
  assert.equal(pendingProps.length, 2);
  assert.ok(pendingProps.some(p => p.title.includes('Vitest')));
  assert.ok(pendingProps.some(p => p.title.includes('/opt/builds/beta')));

  // 3. Rejected observation must not swallow subsequent evidence
  const vitestProp = pendingProps.find(p => p.title.includes('Vitest'));
  contextStore.review(db, {
    id: vitestProp.id,
    expectedRevision: vitestProp.revision,
    action: 'reject',
    note: 'Rejected briefly',
  });
  insertEvidenceNode(db, {
    nativeId: 'vitest-3',
    body: 'Always use Vitest for unit testing.',
    projectRef: proj,
    occurredAt: '2026-12-14T10:00:00.000Z',
  });
  const third = consolidateObservations(db, { minHits: 2 }, hooks);
  assert.equal(third.observationsCreated, 1);
  assert.equal(third.proposalsCreated, 1);
});
