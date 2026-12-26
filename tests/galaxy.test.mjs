import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {Studio} from '../packages/cli/lib/studio.mjs';
import {serve,STATIC_FILES} from '../packages/cli/lib/server.mjs';
import {botStudioBatch} from '../packages/cli/lib/botstudio.mjs';
import {identity} from '../packages/cli/lib/context-protocol.mjs';

const require = createRequire(import.meta.url);
const kernel = require('contextstudio-kernel');

async function makeWorkspace(){
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'contextstudio-galaxy-'));
  const codexDir = path.join(dir,'codex');
  const claudeDir = path.join(dir,'claude');
  await fs.mkdir(codexDir);
  await fs.mkdir(claudeDir);
  return {
    dir,
    codexDir,
    claudeDir,
    studio:new Studio({home:path.join(dir,'state'),kernel}),
    close:() => fs.rm(dir,{recursive:true,force:true}),
  };
}

function makeHighVolumeCodexJsonl({sessionId,cwd,baseIso,pairs}){
  const lines = [
    JSON.stringify({type:'session_meta',timestamp:baseIso,payload:{id:sessionId,cwd}}),
  ];
  const baseMs = Date.parse(baseIso);
  for(let i = 0; i < pairs; i++){
    const tUser = new Date(baseMs + (i * 2 + 1) * 1000).toISOString();
    const tAsst = new Date(baseMs + (i * 2 + 2) * 1000).toISOString();
    lines.push(JSON.stringify({
      type:'event_msg',
      timestamp:tUser,
      payload:{type:'user_message',message:`HIGH_TURN_RAW_PROMPT_${i} detailed debug trace.`},
    }));
    lines.push(JSON.stringify({
      type:'response_item',
      timestamp:tAsst,
      payload:{type:'message',role:'assistant',content:[{type:'output_text',text:`Assistant step ${i}`}]},
    }));
  }
  return lines.join('\n') + '\n';
}

function assertGalaxyInvariants(g){
  assert.equal(g.v,1);
  assert.equal(g.kind,'context-galaxy');
  assert.equal(g.contentIncluded,false);
  assert.equal(typeof g.generatedAt,'string');
  assert.equal(typeof g.truncated,'boolean');
  assert.ok(Number.isSafeInteger(g.totalAvailable) && g.totalAvailable >= g.nodes.length);
  assert.equal(g.summary.totalNodes,g.nodes.length);
  assert.equal(g.summary.totalAvailable,g.totalAvailable);

  const validKinds = new Set(['session','memory','proposal']);
  const statusMap = {adopted:0,indexed:1,review:2,attention:3};
  const seenIds = new Set();

  let sumWeight = 0;
  let sumBytes = 0;
  let sumTurns = 0;
  const counts = {adopted:0,indexed:0,review:0,attention:0};
  const weights = {adopted:0,indexed:0,review:0,attention:0};

  for(const n of g.nodes){
    assert.equal(typeof n.id,'string');
    assert.ok(n.id.length > 0);
    assert.ok(!seenIds.has(n.id),`Duplicate node id: ${n.id}`);
    seenIds.add(n.id);
    assert.ok(validKinds.has(n.kind),`Invalid kind: ${n.kind}`);
    assert.equal(typeof n.label,'string');
    assert.ok(n.label.length > 0);
    assert.equal(typeof n.source,'string');
    assert.equal(typeof n.project,'string');
    assert.equal(typeof n.projectId,'string');
    assert.equal(typeof n.month,'string');
    assert.ok(Object.hasOwn(statusMap,n.status),`Invalid status: ${n.status}`);
    assert.equal(n.statusIndex,statusMap[n.status]);
    assert.ok(Number.isSafeInteger(n.weight) && n.weight >= 10);
    assert.ok(Number.isSafeInteger(n.turns) && n.turns >= 0);
    assert.ok(Number.isSafeInteger(n.bytes) && n.bytes >= 0);
    assert.ok(n.updatedAt === null || typeof n.updatedAt === 'string');

    sumWeight += n.weight;
    sumBytes += n.bytes;
    sumTurns += n.turns;
    counts[n.status] += 1;
    weights[n.status] += n.weight;
  }

  assert.equal(g.summary.totalWeight,sumWeight);
  assert.equal(g.summary.totalBytes,sumBytes);
  assert.equal(g.summary.totalTurns,sumTurns);
  assert.deepEqual(g.summary.statusCounts,counts);
  assert.deepEqual(g.summary.statusWeights,weights);

  for(const dim of ['all','source','project','month','status']){
    assert.ok(Array.isArray(g.groups[dim]),`Missing group dimension ${dim}`);
    let dimCount = 0;
    let dimWeight = 0;
    let dimBytes = 0;
    for(const entry of g.groups[dim]){
      assert.equal(typeof entry.key,'string');
      assert.equal(typeof entry.label,'string');
      assert.ok(Number.isSafeInteger(entry.count) && entry.count > 0);
      assert.ok(Number.isSafeInteger(entry.weight) && entry.weight > 0);
      assert.ok(Number.isSafeInteger(entry.bytes) && entry.bytes >= 0);
      dimCount += entry.count;
      dimWeight += entry.weight;
      dimBytes += entry.bytes;
    }
    assert.equal(dimCount,g.nodes.length,`Group ${dim} count mismatch`);
    assert.equal(dimWeight,g.summary.totalWeight,`Group ${dim} weight mismatch`);
    assert.equal(dimBytes,g.summary.totalBytes,`Group ${dim} bytes mismatch`);
  }
}

test('empty workspace returns clean 0-node galaxy payload without creating index',async () => {
  const ws = await makeWorkspace();
  try{
    const g = await ws.studio.galaxy();
    assertGalaxyInvariants(g);
    assert.equal(g.nodes.length,0);
    assert.equal(g.totalAvailable,0);
    assert.equal(g.truncated,false);
    assert.deepEqual(g.groups,{all:[],source:[],project:[],month:[],status:[]});
    assert.deepEqual(g.summary.statusCounts,{adopted:0,indexed:0,review:0,attention:0});
    assert.equal((await ws.studio.status()).indexed,false);

    await assert.rejects(ws.studio.galaxy({limit:0}),/Invalid limit/);
    await assert.rejects(ws.studio.galaxy({limit:-5}),/Invalid limit/);
    await assert.rejects(ws.studio.galaxy({limit:99999}),/Invalid limit/);
    await assert.rejects(ws.studio.galaxy({limit:1.5}),/Invalid limit/);
  }finally{
    await ws.close();
  }
});

test('scanned synthetic workspace returns accurate nodes, 5-dimension groups, deterministic statuses, and ZERO raw prompt leakage',async () => {
  const ws = await makeWorkspace();
  const s = ws.studio;
  try{
    // 1. Seed local Codex & Claude fixtures covering all 4 governance statuses
    await fs.copyFile(new URL('../fixtures/synthetic-codex.jsonl',import.meta.url),path.join(ws.codexDir,'a-normal.jsonl'));
    await fs.copyFile(new URL('../fixtures/synthetic-claude.jsonl',import.meta.url),path.join(ws.claudeDir,'b-normal.jsonl'));

    // High-turn session -> review (high-volume)
    await fs.writeFile(
      path.join(ws.codexDir,'c-high-turns.jsonl'),
      makeHighVolumeCodexJsonl({sessionId:'codex-high-turns',cwd:'/work/project-beta',baseIso:'2026-03-05T10:00:00Z',pairs:14}),
      'utf8'
    );

    // Orphaned session (no cwd -> Unknown project) -> attention (orphaned)
    await fs.writeFile(
      path.join(ws.codexDir,'d-orphan.jsonl'),
      [
        JSON.stringify({type:'session_meta',timestamp:'2026-03-08T10:00:00Z',payload:{id:'codex-orphan'}}),
        JSON.stringify({type:'event_msg',timestamp:'2026-03-08T10:00:01Z',payload:{type:'user_message',message:'ORPHAN_SECRET_PROMPT_MARKER'}}),
        JSON.stringify({type:'response_item',timestamp:'2026-03-08T10:00:02Z',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Reply'}]}}),
      ].join('\n') + '\n',
      'utf8'
    );

    // Secret-bearing Claude session -> attention (redaction-flagged)
    const fakeSecret = 'sk-live-SUPERSECRETTOKEN1234567890';
    await fs.writeFile(
      path.join(ws.claudeDir,'e-secret.jsonl'),
      [
        JSON.stringify({type:'user',sessionId:'claude-secret',cwd:'/work/project-gamma',timestamp:'2026-03-10T12:00:00Z',message:{role:'user',content:`Please rotate ${fakeSecret} immediately.`}}),
        JSON.stringify({type:'assistant',sessionId:'claude-secret',timestamp:'2026-03-10T12:00:01Z',message:{role:'assistant',content:[{type:'text',text:'Done.'}]}}),
      ].join('\n') + '\n',
      'utf8'
    );

    await s.add(ws.codexDir,{content:true});
    await s.add(ws.claudeDir,{content:true});
    await s.scan();

    // 2. Add a confirmed memory linked to synthetic-codex.jsonl input -> memory=adopted + backing session=adopted
    const codexInput = (await s.query('中文检索',{includeText:true})).inputs[0];
    assert.ok(codexInput,'Expected indexed codex input');
    await s.memoryAdd({evidence:codexInput.id,text:'Verified authentication architecture note'});

    // 3. Import external Bot Studio provider batch with normal, failed, soft-revoke, hard-revoke, and content Evidence
    await s.providerGrant({provider:'botstudio',scope:'space-alpha',scopeRevision:1,content:true});
    const batch = botStudioBatch({
      scope:'space-alpha',
      scopeRevision:1,
      sequence:1,
      entities:[
        {type:'Project',id:'proj-ext',title:'Atlas Gateway'},
        {type:'Thread',id:'thr-1',title:'Routing design',projectId:'proj-ext',occurredAt:'2026-04-01T08:00:00Z'},
        {type:'WorkTask',id:'task-ok',title:'Auth hardening',projectId:'proj-ext',status:'completed',occurredAt:'2026-04-02T09:00:00Z',body:'INTERNAL_BODY_CANARY_999'},
        {type:'WorkTask',id:'task-fail',title:'Broken migration',projectId:'proj-ext',status:'failed',occurredAt:'2026-04-03T09:00:00Z'},
        {type:'WorkTask',id:'task-soft',title:'Superseded rollout',projectId:'proj-ext',status:'soft-revoke',occurredAt:'2026-04-04T09:00:00Z'},
        {type:'WorkTask',id:'task-hard',title:'HARD_REVOKED_MUST_NOT_APPEAR',projectId:'proj-ext',status:'hard-revoke',occurredAt:'2026-04-05T09:00:00Z'},
        {type:'Evidence',id:'ev-1',title:'PRIVATE_EVIDENCE_TITLE',visibility:'content',projectId:'proj-ext',occurredAt:'2026-04-02T09:01:00Z',body:'PRIVATE_EVIDENCE_BODY_666'},
      ],
      relations:[
        {predicate:'task_in_project',subjectRef:{type:'WorkTask',id:'task-ok',spaceId:'space-alpha'},objectRef:{type:'Project',id:'proj-ext',spaceId:'space-alpha'}},
        {predicate:'task_uses_thread',subjectRef:{type:'WorkTask',id:'task-ok',spaceId:'space-alpha'},objectRef:{type:'Thread',id:'thr-1',spaceId:'space-alpha'}},
      ],
    });
    await s.providerImport(batch);

    // 4. Create approved, pending, and rejected evolution proposals
    const taskOkId = identity('botstudio','space-alpha',{kind:'Task',id:'task-ok'});
    const pApproved = await s.contextPropose({
      kind:'Lesson',
      title:'Always pin auth header',
      body:'PROPOSAL_BODY_CANARY_777 approved body text',
      evidenceIds:[taskOkId],
    });
    await s.contextReview({id:pApproved.id,expectedRevision:1,action:'approve',note:'REVIEW_NOTE_CANARY_888'});

    await s.contextPropose({
      kind:'Skill',
      title:'Check token expiry before retry',
      body:'PROPOSAL_BODY_CANARY_777 pending body text',
      evidenceIds:[taskOkId],
    });

    const pRejected = await s.contextPropose({
      kind:'Decision',
      title:'Skip TLS locally',
      body:'PROPOSAL_BODY_CANARY_777 rejected body text',
      evidenceIds:[taskOkId],
    });
    await s.contextReview({id:pRejected.id,expectedRevision:1,action:'reject',note:'REVIEW_NOTE_CANARY_888'});

    // 5. Fetch Galaxy payload twice and verify determinism + invariants
    const g1 = await s.galaxy();
    const g2 = await s.galaxy({includeText:false});
    assertGalaxyInvariants(g1);
    assertGalaxyInvariants(g2);
    assert.deepEqual(g1.nodes,g2.nodes);
    assert.deepEqual(g1.summary,g2.summary);
    assert.deepEqual(g1.groups,g2.groups);

    // Verify all 4 governance statuses and all 3 node kinds are present
    assert.ok(g1.summary.statusCounts.adopted >= 3,'Expected adopted nodes (memory + backing session + approved proposal)');
    assert.ok(g1.summary.statusCounts.indexed >= 2,'Expected indexed nodes (normal claude + botstudio thread)');
    assert.ok(g1.summary.statusCounts.review >= 2,'Expected review nodes (high-turn session + pending proposal)');
    assert.ok(g1.summary.statusCounts.attention >= 5,'Expected attention nodes (secret session + orphan + failed + soft-revoke + rejected proposal)');
    assert.ok(g1.summary.kindCounts.session >= 8);
    assert.equal(g1.summary.kindCounts.memory,1);
    assert.equal(g1.summary.kindCounts.proposal,3);

    // Verify expected sources exist across codex, claude-code, botstudio, memory
    const sourceKeys = new Set(g1.groups.source.map(x => x.key));
    for(const expectedSource of ['codex','claude-code','botstudio','memory']){
      assert.ok(sourceKeys.has(expectedSource),`Expected source ${expectedSource} in groups.source`);
    }

    // Verify duplicate project display names (project-alpha from codex vs claude) are disambiguated
    const alphaGroups = g1.groups.project.filter(p => p.label.startsWith('project-alpha'));
    assert.equal(alphaGroups.length,2);
    assert.notEqual(alphaGroups[0].label,alphaGroups[1].label);

    // Verify month grouping covers multiple months chronologically
    const monthKeys = g1.groups.month.map(m => m.key);
    assert.ok(monthKeys.includes('2026-01'));
    assert.ok(monthKeys.includes('2026-02'));
    assert.ok(monthKeys.includes('2026-03'));
    assert.ok(monthKeys.includes('2026-04'));

    // Verify specific status classifications
    const highTurnNode = g1.nodes.find(n => n.project === 'project-beta' && n.kind === 'session');
    assert.equal(highTurnNode?.status,'review');
    const secretNode = g1.nodes.find(n => n.project === 'project-gamma' && n.kind === 'session');
    assert.equal(secretNode?.status,'attention');
    assert.equal(secretNode?.statusReason,'redaction-flagged');
    const memoryNode = g1.nodes.find(n => n.kind === 'memory');
    assert.equal(memoryNode?.status,'adopted');
    assert.equal(memoryNode?.source,'memory');

    // STRICT PRIVACY BOUNDARY: ZERO raw prompt / body / review_note / secret / hard-revoke leakage!
    const serialized = JSON.stringify(g1);
    for(const forbidden of [
      'Refactor authentication',
      '中文检索测试',
      'Review authentication and deployment',
      'synthetic@example.invalid',
      'HIGH_TURN_RAW_PROMPT_0',
      'ORPHAN_SECRET_PROMPT_MARKER',
      fakeSecret,
      'INTERNAL_BODY_CANARY_999',
      'PRIVATE_EVIDENCE_BODY_666',
      'PRIVATE_EVIDENCE_TITLE',
      'HARD_REVOKED_MUST_NOT_APPEAR',
      'PROPOSAL_BODY_CANARY_777',
      'REVIEW_NOTE_CANARY_888',
    ]){
      assert.ok(!serialized.includes(forbidden),`Privacy violation: leaked "${forbidden}" in galaxy payload`);
    }

    // Verify limit & truncation invariants
    const capped = await s.galaxy({limit:4});
    assertGalaxyInvariants(capped);
    assert.equal(capped.nodes.length,4);
    assert.equal(capped.truncated,true);
    assert.equal(capped.totalAvailable,g1.totalAvailable);

    // Verify local proposal aligns projectId with local session & studio.pack() accepts node.projectId
    const claudeEvidence = (await s.contextSearch('Review authentication',{provider:'local',scope:'personal',includeText:true,kinds:['Evidence']})).hits[0]?.node;
    assert.ok(claudeEvidence,'Expected local claude evidence node');
    const localProp = await s.contextPropose({
      kind:'Lesson',
      title:'Local session lesson',
      body:'LOCAL_PROPOSAL_BODY_CANARY_555',
      evidenceIds:[claudeEvidence.id],
    });
    const gLocalProp = await s.galaxy();
    assertGalaxyInvariants(gLocalProp);
    assert.ok(!JSON.stringify(gLocalProp).includes('LOCAL_PROPOSAL_BODY_CANARY_555'));
    const propNode = gLocalProp.nodes.find(n => n.id === 'proposal:' + localProp.id);
    const claudeSessNode = gLocalProp.nodes.find(n => n.kind === 'session' && n.source === 'claude-code' && n.project === 'project-alpha');
    assert.ok(propNode && claudeSessNode);
    assert.equal(propNode.status,'review');
    assert.equal(propNode.source,'claude-code');
    assert.equal(propNode.projectId,claudeSessNode.projectId);
    assert.equal(claudeSessNode.status,'review');
    // Confirm cross-workbench pack action works directly with node.projectId
    const packed = await s.pack('',{project:propNode.projectId});
    assert.equal(packed.kind,'context-pack');
    assert.ok(packed.evidence.length >= 1);
  }finally{
    await ws.close();
  }
});

test('metadata-only grant (content=false) yields clean galaxy nodes without raw inputs',async () => {
  const ws = await makeWorkspace();
  try{
    await fs.copyFile(new URL('../fixtures/synthetic-codex.jsonl',import.meta.url),path.join(ws.codexDir,'meta.jsonl'));
    await ws.studio.add(ws.codexDir,{content:false});
    await ws.studio.scan();
    const g = await ws.studio.galaxy();
    assertGalaxyInvariants(g);
    assert.equal(g.nodes.length,1);
    assert.equal(g.nodes[0].source,'codex');
    assert.equal(g.nodes[0].status,'indexed');
    assert.ok(g.nodes[0].bytes > 0);
    assert.ok(g.nodes[0].weight >= 10);
    assert.ok(!JSON.stringify(g).includes('Refactor authentication'));
  }finally{
    await ws.close();
  }
});

test('GET /api/galaxy enforces Bearer auth, origin checks, CSP, and static routes /galaxy-engine.js & /galaxy-view.js work cleanly',async () => {
  const ws = await makeWorkspace();
  let server;
  try{
    await fs.copyFile(new URL('../fixtures/synthetic-codex.jsonl',import.meta.url),path.join(ws.codexDir,'sample.jsonl'));
    await fs.copyFile(new URL('../fixtures/synthetic-claude.jsonl',import.meta.url),path.join(ws.claudeDir,'sample.jsonl'));

    const started = await serve(ws.studio);
    server = started.server;
    const u = new URL(started.url);
    const token = u.hash.slice(1);
    const base = u.origin;
    const auth = {Authorization:'Bearer ' + token};

    // 1. Auth & Origin gates on GET /api/galaxy
    assert.equal((await fetch(base + '/api/galaxy')).status,401);
    assert.equal((await fetch(base + '/api/galaxy',{headers:{...auth,Origin:'https://evil.invalid'}})).status,403);

    // 2. Empty workspace returns 200 with valid 0-node galaxy payload and strict CSP
    const emptyRes = await fetch(base + '/api/galaxy',{headers:auth});
    assert.equal(emptyRes.status,200);
    assert.equal(emptyRes.headers.get('cache-control'),'no-store');
    assert.equal(emptyRes.headers.get('x-content-type-options'),'nosniff');
    assert.match(emptyRes.headers.get('content-security-policy') || '',/default-src 'none'; script-src 'self'; style-src 'self'/);
    const emptyBody = await emptyRes.json();
    assertGalaxyInvariants(emptyBody);
    assert.equal(emptyBody.nodes.length,0);

    // 3. Scan sources and verify populated GET /api/galaxy stays privacy-safe even with query params
    await ws.studio.add(ws.codexDir,{content:true});
    await ws.studio.add(ws.claudeDir,{content:true});
    await ws.studio.scan();

    const fullRes = await fetch(base + '/api/galaxy?includeText=true',{headers:auth});
    assert.equal(fullRes.status,200);
    const fullBody = await fullRes.json();
    assertGalaxyInvariants(fullBody);
    assert.equal(fullBody.nodes.length,2);
    assert.equal(fullBody.contentIncluded,false);
    const fullStr = JSON.stringify(fullBody);
    assert.ok(!fullStr.includes('Refactor authentication'));
    assert.ok(!fullStr.includes('synthetic@example.invalid'));

    // 4. Limit query parameter validation
    const limRes = await fetch(base + '/api/galaxy?limit=1',{headers:auth});
    assert.equal(limRes.status,200);
    const limBody = await limRes.json();
    assertGalaxyInvariants(limBody);
    assert.equal(limBody.nodes.length,1);
    assert.equal(limBody.truncated,true);
    assert.equal(limBody.totalAvailable,2);

    assert.equal((await fetch(base + '/api/galaxy?limit=0',{headers:auth})).status,400);
    assert.equal((await fetch(base + '/api/galaxy?limit=notanumber',{headers:auth})).status,400);

    // 5. Static route registration and serving for /galaxy-engine.js, /galaxy-view.js & /favicon.ico
    assert.equal((await fetch(base + '/favicon.ico')).status,204);
    assert.deepEqual(STATIC_FILES['/galaxy-engine.js'],['galaxy-engine.js','text/javascript; charset=utf-8']);
    assert.deepEqual(STATIC_FILES['/galaxy-view.js'],['galaxy-view.js','text/javascript; charset=utf-8']);

    for(const route of ['/galaxy-engine.js','/galaxy-view.js']){
      const filename = STATIC_FILES[route][0];
      const fileUrl = new URL('../packages/cli/web/' + filename,import.meta.url);
      let present = false;
      try{await fs.access(fileUrl);present = true;}catch{present = false;}

      const res = await fetch(base + route);
      assert.match(res.headers.get('content-security-policy') || '',/default-src 'none'; script-src 'self'; style-src 'self'/);
      assert.equal(res.headers.get('cache-control'),'no-store');
      if(present){
        assert.equal(res.status,200);
        assert.equal(res.headers.get('content-type'),'text/javascript; charset=utf-8');
        const body = await res.text();
        assert.ok(body.length > 0,`Expected non-empty JS asset for ${route}`);
      }else{
        // Before frontend lands, missing asset fails cleanly with 404 (no path leak)
        assert.equal(res.status,404);
        const body = await res.json();
        assert.deepEqual(body,{error:'Not found'});
      }
    }
  }finally{
    if(server) await new Promise(r => server.close(r));
    await ws.close();
  }
});
