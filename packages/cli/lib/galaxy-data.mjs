import {createHash} from 'node:crypto';
import {redactSecretsDoublePass,hasSecretLiteral} from './secret-redactor.mjs';

export const GALAXY_DEFAULT_LIMIT = 2400;
export const GALAXY_MAX_LIMIT = 5000;
export const GALAXY_HIGH_TURN_THRESHOLD = 24;
export const GALAXY_HIGH_USER_TURN_THRESHOLD = 10;

export const GALAXY_STATUSES = Object.freeze([
  Object.freeze({key:'adopted',index:0,label:'已采纳',enLabel:'Adopted'}),
  Object.freeze({key:'indexed',index:1,label:'已索引',enLabel:'Indexed'}),
  Object.freeze({key:'review',index:2,label:'待审核',enLabel:'Review'}),
  Object.freeze({key:'attention',index:3,label:'需关注',enLabel:'Attention'}),
]);

export const GALAXY_STATUS_INDEX = Object.freeze({
  adopted:0,
  indexed:1,
  review:2,
  attention:3,
});

export const GALAXY_DIMENSIONS = Object.freeze([
  Object.freeze({key:'all',label:'全部'}),
  Object.freeze({key:'source',label:'来源'}),
  Object.freeze({key:'project',label:'工程'}),
  Object.freeze({key:'month',label:'月份'}),
  Object.freeze({key:'status',label:'状态'}),
]);

const SOURCE_ALIASES = Object.freeze({
  codex:'codex',
  claude:'claude-code',
  'claude-code':'claude-code',
  botstudio:'botstudio',
  memory:'memory',
  local:'local',
  spider:'spider',
});

const SOURCE_LABELS = Object.freeze({
  codex:'Codex',
  'claude-code':'Claude Code',
  botstudio:'Bot Studio',
  memory:'已确认记忆',
  local:'本地演化',
  spider:'Spider',
  unknown:'未知来源',
});

const EXTERNAL_GALAXY_KINDS = Object.freeze([
  'Session','Task','Run','Experiment','Decision','Problem','Solution','Knowledge','Lesson','Skill',
]);

const sha = value => createHash('sha256').update(String(value)).digest('hex');

export function normalizeSource(raw){
  const s = String(raw ?? '').trim().toLowerCase();
  if(!s) return 'unknown';
  return Object.hasOwn(SOURCE_ALIASES, s) ? SOURCE_ALIASES[s] : s;
}

export function sourceLabel(source){
  const key = normalizeSource(source);
  if(Object.hasOwn(SOURCE_LABELS, key)) return SOURCE_LABELS[key];
  return key.replace(/[-_]+/g,' ').replace(/\b[a-z]/g, ch => ch.toUpperCase());
}

export function validateGalaxyOptions(opts = {}){
  if(!opts || typeof opts !== 'object' || Array.isArray(opts)) throw Error('Invalid galaxy options');
  let limit = GALAXY_DEFAULT_LIMIT;
  if(opts.limit !== undefined){
    if(!Number.isSafeInteger(opts.limit) || opts.limit < 1 || opts.limit > GALAXY_MAX_LIMIT){
      throw Error('Invalid limit');
    }
    limit = opts.limit;
  }
  let highTurnThreshold = GALAXY_HIGH_TURN_THRESHOLD;
  if(opts.highTurnThreshold !== undefined){
    if(!Number.isSafeInteger(opts.highTurnThreshold) || opts.highTurnThreshold < 1 || opts.highTurnThreshold > 100000){
      throw Error('Invalid highTurnThreshold');
    }
    highTurnThreshold = opts.highTurnThreshold;
  }
  let highUserTurnThreshold = GALAXY_HIGH_USER_TURN_THRESHOLD;
  if(opts.highUserTurnThreshold !== undefined){
    if(!Number.isSafeInteger(opts.highUserTurnThreshold) || opts.highUserTurnThreshold < 1 || opts.highUserTurnThreshold > 100000){
      throw Error('Invalid highUserTurnThreshold');
    }
    highUserTurnThreshold = opts.highUserTurnThreshold;
  }
  return {limit,highTurnThreshold,highUserTurnThreshold};
}

function sanitizeMetadataText(raw,{maxLen = 96,fallback = 'Untitled'} = {}){
  if(typeof raw !== 'string') return fallback;
  let text = redactSecretsDoublePass(raw).text;
  text = text
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,'[REDACTED EMAIL]')
    .replace(/(?:\/Users\/|\/home\/|\/Volumes\/|[A-Za-z]:\\Users\\)[^\s"'<>]+/g,'[LOCAL PATH]')
    .replace(/[\r\n\t]+/g,' ')
    .replace(/\s{2,}/g,' ')
    .trim();
  if(!text) return fallback;
  if(text.length > maxLen) return text.slice(0,maxLen - 1).trimEnd() + '…';
  return text;
}

function normalizeIsoTimestamp(raw){
  if(typeof raw !== 'string' || !raw.trim()) return null;
  const ms = Date.parse(raw);
  if(!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function monthOf(iso){
  if(typeof iso === 'string' && /^\d{4}-\d{2}/.test(iso)) return iso.slice(0,7);
  return 'unknown';
}

function emptySummary(totalAvailable = 0){
  return {
    totalNodes:0,
    totalAvailable,
    totalWeight:0,
    totalBytes:0,
    totalTurns:0,
    kindCounts:{session:0,memory:0,proposal:0},
    statusCounts:{adopted:0,indexed:0,review:0,attention:0},
    statusWeights:{adopted:0,indexed:0,review:0,attention:0},
  };
}

function emptyGroups(){
  return {all:[],source:[],project:[],month:[],status:[]};
}

export function buildEmptyGalaxy(opts = {}){
  const {limit} = validateGalaxyOptions(opts);
  return {
    v:1,
    kind:'context-galaxy',
    generatedAt:new Date().toISOString(),
    contentIncluded:false,
    truncated:false,
    totalAvailable:0,
    limit,
    statuses:GALAXY_STATUSES.map(s => ({...s})),
    dimensions:GALAXY_DIMENSIONS.map(d => ({...d})),
    summary:emptySummary(0),
    groups:emptyGroups(),
    nodes:[],
  };
}

function aggregateGalaxy(nodes,totalAvailable,limit){
  const summary = emptySummary(totalAvailable);
  summary.totalNodes = nodes.length;

  const sourceMap = new Map();
  const projectMap = new Map();
  const monthMap = new Map();
  const statusMap = new Map();

  const bump = (map,key,label,node) => {
    let g = map.get(key);
    if(!g){
      g = {key,label,count:0,weight:0,bytes:0};
      map.set(key,g);
    }
    g.count += 1;
    g.weight += node.weight;
    g.bytes += node.bytes;
    return g;
  };

  for(const node of nodes){
    summary.totalWeight += node.weight;
    summary.totalBytes += node.bytes;
    summary.totalTurns += node.turns;
    if(Object.hasOwn(summary.kindCounts,node.kind)) summary.kindCounts[node.kind] += 1;
    summary.statusCounts[node.status] += 1;
    summary.statusWeights[node.status] += node.weight;

    bump(sourceMap,node.source,sourceLabel(node.source),node);
    bump(projectMap,node.projectId,node.project,node);
    bump(monthMap,node.month,node.month === 'unknown' ? '时间未知' : node.month,node);
    const statusMeta = GALAXY_STATUSES[node.statusIndex];
    const sg = bump(statusMap,node.status,statusMeta.label,node);
    sg.statusIndex = statusMeta.index;
  }

  // Disambiguate project group labels only when multiple distinct projectIds share the same display name.
  const projectLabelCounts = new Map();
  for(const g of projectMap.values()){
    projectLabelCounts.set(g.label,(projectLabelCounts.get(g.label) || 0) + 1);
  }
  for(const g of projectMap.values()){
    if((projectLabelCounts.get(g.label) || 0) > 1){
      g.label = `${g.label} · #${g.key.slice(0,4)}`;
    }
  }

  const byWeightDesc = (a,b) => b.weight - a.weight || b.count - a.count || a.key.localeCompare(b.key);
  const byMonthAsc = (a,b) => {
    if(a.key === 'unknown' && b.key !== 'unknown') return 1;
    if(b.key === 'unknown' && a.key !== 'unknown') return -1;
    return a.key.localeCompare(b.key);
  };

  const groups = {
    all:nodes.length ? [{
      key:'all',
      label:'全部上下文',
      count:nodes.length,
      weight:summary.totalWeight,
      bytes:summary.totalBytes,
    }] : [],
    source:[...sourceMap.values()].sort(byWeightDesc),
    project:[...projectMap.values()].sort(byWeightDesc),
    month:[...monthMap.values()].sort(byMonthAsc),
    status:GALAXY_STATUSES.map(s => statusMap.get(s.key)).filter(Boolean),
  };

  return {
    v:1,
    kind:'context-galaxy',
    generatedAt:new Date().toISOString(),
    contentIncluded:false,
    truncated:totalAvailable > nodes.length,
    totalAvailable,
    limit,
    statuses:GALAXY_STATUSES.map(s => ({...s})),
    dimensions:GALAXY_DIMENSIONS.map(d => ({...d})),
    summary,
    groups,
    nodes,
  };
}

function parseEvidenceArray(raw){
  if(typeof raw !== 'string' || !raw.trim()) return [];
  try{
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  }catch{
    return [];
  }
}

export function buildGalaxyData(db,opts = {}){
  const valid = validateGalaxyOptions(opts);
  const {limit,highTurnThreshold,highUserTurnThreshold} = valid;

  // 1. Lookup maps for projects and local sessions
  const projectNodesById = new Map();
  for(const row of db.prepare(
    "SELECT id, provider, scope, native_id, title FROM ctx_nodes WHERE kind = 'Project' AND COALESCE(lifecycle_state,'') <> 'hard-revoke' AND COALESCE(status,'') <> 'hard-revoke'"
  ).all()){
    projectNodesById.set(row.id,{
      id:row.id,
      provider:row.provider,
      scope:row.scope,
      nativeId:row.native_id,
      title:row.title,
    });
  }

  const localSessions = db.prepare(
    'SELECT s.id, s.source, s.project, s.project_id, s.first_at, s.last_at, s.users, s.assistants, s.tools, ' +
    'COALESCE(ib.input_count, 0) AS input_count, COALESCE(ib.input_bytes, 0) AS input_bytes ' +
    'FROM sessions s ' +
    'LEFT JOIN (SELECT session_id, COUNT(*) AS input_count, COALESCE(SUM(LENGTH(CAST(text AS BLOB))), 0) AS input_bytes FROM inputs GROUP BY session_id) ib ' +
    'ON ib.session_id = s.id ' +
    'ORDER BY s.last_at DESC, s.id ASC'
  ).all();

  const localSessionById = new Map();
  for(const row of localSessions) localSessionById.set(row.id,row);

  // Stream inputs for boolean secret-redaction flags only — NEVER expose raw input text.
  const redactedSessionIds = new Set();
  for(const row of db.prepare('SELECT session_id, text FROM inputs').iterate()){
    if(redactedSessionIds.has(row.session_id)) continue;
    if(typeof row.text === 'string' && row.text.length >= 6 && hasSecretLiteral(row.text)){
      redactedSessionIds.add(row.session_id);
    }
  }

  // 2. Confirmed memories & backing session index
  const memoryRows = db.prepare(
    'SELECT m.id, m.evidence, m.text, m.created, i.session_id, ' +
    's.source AS session_source, s.project AS session_project, s.project_id AS session_project_id ' +
    'FROM memories m ' +
    'JOIN inputs i ON m.evidence = i.id ' +
    'LEFT JOIN sessions s ON i.session_id = s.id ' +
    'ORDER BY m.created DESC, m.id ASC'
  ).all();

  const memorySessionIds = new Set();
  for(const m of memoryRows){
    if(m.session_id) memorySessionIds.add(m.session_id);
  }

  // 3. Evolution proposals & evidence attribution
  const proposalRows = db.prepare(
    'SELECT id, provider, scope, kind, title, body, project_ref, evidence, state, revision, created_at, reviewed_at ' +
    'FROM ctx_proposals ' +
    'ORDER BY COALESCE(reviewed_at, created_at) DESC, id ASC'
  ).all();

  const getCtxNodeStmt = db.prepare('SELECT id, provider, scope, kind, native_id, input_id, project_ref FROM ctx_nodes WHERE id = ?');
  const getInputSessionStmt = db.prepare('SELECT session_id FROM inputs WHERE id = ?');

  const approvedLocalSessions = new Set();
  const pendingLocalSessions = new Set();
  const approvedExternalNodes = new Set();
  const pendingExternalNodes = new Set();
  const proposalMeta = new Map();

  for(const p of proposalRows){
    const evList = parseEvidenceArray(p.evidence);
    let backingSession = null;
    for(const item of evList){
      if(!item || typeof item.id !== 'string') continue;
      const evNode = getCtxNodeStmt.get(item.id);
      if(!evNode) continue;
      if(evNode.provider === 'local'){
        let sid = null;
        if(evNode.kind === 'Session'){
          sid = evNode.native_id;
        }else if(evNode.input_id){
          const inp = getInputSessionStmt.get(evNode.input_id);
          if(inp) sid = inp.session_id;
        }
        if(sid){
          if(!backingSession && localSessionById.has(sid)) backingSession = localSessionById.get(sid);
          if(p.state === 'approved') approvedLocalSessions.add(sid);
          else if(p.state === 'pending') pendingLocalSessions.add(sid);
        }
      }else{
        if(p.state === 'approved') approvedExternalNodes.add(evNode.id);
        else if(p.state === 'pending') pendingExternalNodes.add(evNode.id);
      }
    }
    proposalMeta.set(p.id,{backingSession,evidenceCount:evList.length});
  }

  // 4. External provider metadata records (Bot Studio, etc.)
  const kindPlaceholders = EXTERNAL_GALAXY_KINDS.map(() => '?').join(',');
  const externalNodeRows = db.prepare(
    `SELECT id, provider, scope, kind, native_id, title, body, visibility, project_ref, occurred_at, status, lifecycle_state, outcome ` +
    `FROM ctx_nodes ` +
    `WHERE provider <> 'local' AND origin = 'source' AND visibility = 'metadata' ` +
    `AND COALESCE(lifecycle_state,'') <> 'hard-revoke' AND COALESCE(status,'') <> 'hard-revoke' ` +
    `AND kind IN (${kindPlaceholders}) ` +
    `ORDER BY occurred_at DESC, id ASC`
  ).all(...EXTERNAL_GALAXY_KINDS);

  const externalEdgeCounts = new Map();
  if(externalNodeRows.length){
    for(const row of db.prepare(
      "SELECT node_id, COUNT(*) AS n FROM (" +
      "SELECT from_id AS node_id FROM ctx_edges WHERE provider <> 'local' " +
      "UNION ALL " +
      "SELECT to_id AS node_id FROM ctx_edges WHERE provider <> 'local'" +
      ") GROUP BY node_id"
    ).all()){
      externalEdgeCounts.set(row.node_id,Number(row.n) || 0);
    }
  }

  const allNodes = [];

  // Normalize local sessions
  for(const s of localSessions){
    const users = Math.max(0,Number(s.users) || 0);
    const assistants = Math.max(0,Number(s.assistants) || 0);
    const tools = Math.max(0,Number(s.tools) || 0);
    const turns = users + assistants + tools;
    const inputBytes = Math.max(0,Number(s.input_bytes) || 0);
    const bytes = inputBytes > 0
      ? inputBytes + users * 128 + assistants * 512 + tools * 256
      : (turns > 0 ? users * 384 + assistants * 768 + tools * 256 : 0);
    const weight = Math.max(10,Math.round(turns * 40 + bytes / 48));
    const updatedAt = normalizeIsoTimestamp(s.last_at) || normalizeIsoTimestamp(s.first_at);
    const project = sanitizeMetadataText(s.project,{maxLen:72,fallback:'Unknown'});
    const orphaned = !s.project || !s.project.trim() || s.project === 'Unknown' || !updatedAt || turns === 0 || (users > 0 && assistants === 0 && tools === 0);

    let status = 'indexed';
    let statusReason = 'normal';
    if(redactedSessionIds.has(s.id)){
      status = 'attention';
      statusReason = 'redaction-flagged';
    }else if(orphaned){
      status = 'attention';
      statusReason = 'orphaned';
    }else if(memorySessionIds.has(s.id)){
      status = 'adopted';
      statusReason = 'backed-memory';
    }else if(approvedLocalSessions.has(s.id)){
      status = 'adopted';
      statusReason = 'approved-proposal';
    }else if(pendingLocalSessions.has(s.id)){
      status = 'review';
      statusReason = 'pending-proposal';
    }else if(turns >= highTurnThreshold || users >= highUserTurnThreshold){
      status = 'review';
      statusReason = 'high-volume';
    }

    allNodes.push({
      id:'session:' + s.id,
      kind:'session',
      label:`${project} · #${s.id.slice(0,6)}`,
      source:normalizeSource(s.source),
      project,
      projectId:s.project_id,
      month:monthOf(updatedAt),
      status,
      statusIndex:GALAXY_STATUS_INDEX[status],
      statusReason,
      weight,
      turns,
      bytes,
      updatedAt,
    });
  }

  // Normalize external provider metadata nodes
  for(const n of externalNodeRows){
    const projRow = n.project_ref ? projectNodesById.get(n.project_ref) : null;
    const project = sanitizeMetadataText(projRow?.title || n.scope || 'Unknown',{maxLen:72,fallback:'Unknown'});
    const projectId = n.project_ref || sha('scope:' + n.provider + ':' + n.scope);
    const updatedAt = normalizeIsoTimestamp(n.occurred_at);
    const turns = Math.max(1,externalEdgeCounts.get(n.id) || 0);
    const bodyBytes = typeof n.body === 'string' ? Buffer.byteLength(n.body,'utf8') : 0;
    const bytes = Buffer.byteLength(n.title || '','utf8') + bodyBytes + turns * 256;
    const weight = Math.max(25,Math.round(turns * 60 + bytes / 32));
    const label = sanitizeMetadataText(n.title,{maxLen:96,fallback:`${n.kind} · #${n.id.slice(0,6)}`});

    const hasSecret = hasSecretLiteral(n.title) || (typeof n.body === 'string' && n.body.length >= 6 && hasSecretLiteral(n.body));
    const isLifecycleAttention = ['stale','soft-revoke'].includes(n.lifecycle_state) || ['stale','soft-revoke','revoked','rejected'].includes(n.status);
    const isFailed = ['failed','canceled','interrupted'].includes(n.outcome) || ['failed','canceled','interrupted'].includes(n.status);
    const isOrphaned = !n.project_ref && !n.scope;

    let status = 'indexed';
    let statusReason = 'normal';
    if(hasSecret){
      status = 'attention';
      statusReason = 'redaction-flagged';
    }else if(isLifecycleAttention){
      status = 'attention';
      statusReason = n.lifecycle_state || n.status;
    }else if(isFailed){
      status = 'attention';
      statusReason = 'failed';
    }else if(isOrphaned){
      status = 'attention';
      statusReason = 'orphaned';
    }else if(n.status === 'approved' || approvedExternalNodes.has(n.id)){
      status = 'adopted';
      statusReason = 'approved';
    }else if(n.status === 'pending' || pendingExternalNodes.has(n.id) || n.kind === 'Problem'){
      status = 'review';
      statusReason = 'pending-review';
    }

    allNodes.push({
      id:'node:' + n.id,
      kind:'session',
      label,
      source:normalizeSource(n.provider),
      project,
      projectId,
      month:monthOf(updatedAt),
      status,
      statusIndex:GALAXY_STATUS_INDEX[status],
      statusReason,
      weight,
      turns,
      bytes,
      updatedAt,
    });
  }

  // Normalize confirmed memories
  for(const m of memoryRows){
    const updatedAt = normalizeIsoTimestamp(m.created);
    const project = sanitizeMetadataText(m.session_project || 'Unknown',{maxLen:72,fallback:'Unknown'});
    const projectId = m.session_project_id || sha('memory-unassigned:' + m.id);
    const bytes = Buffer.byteLength(m.text || '','utf8');
    const weight = Math.max(120,Math.round(120 + bytes / 8));
    const label = sanitizeMetadataText(m.text,{maxLen:80,fallback:`Confirmed Memory · #${m.id.slice(0,6)}`});
    const flagged = typeof m.text === 'string' && m.text.length >= 6 && hasSecretLiteral(m.text);
    const status = flagged ? 'attention' : 'adopted';
    const statusReason = flagged ? 'redaction-flagged' : 'confirmed-memory';

    allNodes.push({
      id:'memory:' + m.id,
      kind:'memory',
      label,
      source:'memory',
      project,
      projectId,
      month:monthOf(updatedAt),
      status,
      statusIndex:GALAXY_STATUS_INDEX[status],
      statusReason,
      weight,
      turns:1,
      bytes,
      updatedAt,
    });
  }

  // Normalize knowledge evolution proposals (strictly metadata: NEVER expose p.body or review_note)
  for(const p of proposalRows){
    const meta = proposalMeta.get(p.id) || {backingSession:null,evidenceCount:0};
    const projRow = p.project_ref ? projectNodesById.get(p.project_ref) : null;
    let project;
    let projectId;
    if(projRow){
      project = sanitizeMetadataText(projRow.title,{maxLen:72,fallback:'Unknown'});
      projectId = (p.provider === 'local' && projRow.nativeId) ? projRow.nativeId : projRow.id;
    }else if(meta.backingSession){
      project = sanitizeMetadataText(meta.backingSession.project,{maxLen:72,fallback:'Unknown'});
      projectId = meta.backingSession.project_id;
    }else{
      project = sanitizeMetadataText(p.scope || 'Unassigned',{maxLen:72,fallback:'Unassigned'});
      projectId = sha('proposal-scope:' + p.provider + ':' + p.scope);
    }

    const source = p.provider !== 'local'
      ? normalizeSource(p.provider)
      : (meta.backingSession ? normalizeSource(meta.backingSession.source) : 'local');
    const updatedAt = normalizeIsoTimestamp(p.reviewed_at) || normalizeIsoTimestamp(p.created_at);
    const turns = Math.max(1,meta.evidenceCount);
    const bytes = Buffer.byteLength(p.title || '','utf8') + Buffer.byteLength(p.body || '','utf8');
    const weight = Math.max(100,Math.round(turns * 80 + bytes / 16));
    const label = sanitizeMetadataText(p.title,{maxLen:96,fallback:`${p.kind} · #${p.id.slice(0,6)}`});

    let status = 'attention';
    let statusReason = 'unknown-state';
    if(p.state === 'approved'){
      status = 'adopted';
      statusReason = 'approved-proposal';
    }else if(p.state === 'pending'){
      status = 'review';
      statusReason = 'pending-proposal';
    }else if(p.state === 'stale' || p.state === 'rejected' || p.state === 'revoked'){
      status = 'attention';
      statusReason = p.state;
    }

    allNodes.push({
      id:'proposal:' + p.id,
      kind:'proposal',
      label,
      source,
      project,
      projectId,
      month:monthOf(updatedAt),
      status,
      statusIndex:GALAXY_STATUS_INDEX[status],
      statusReason,
      weight,
      turns,
      bytes,
      updatedAt,
    });
  }

  // Deterministic recency + weight ordering before cap
  allNodes.sort((a,b) => {
    const ta = a.updatedAt || '';
    const tb = b.updatedAt || '';
    if(ta !== tb) return tb.localeCompare(ta);
    if(a.weight !== b.weight) return b.weight - a.weight;
    return a.id.localeCompare(b.id);
  });

  const totalAvailable = allNodes.length;
  const capped = allNodes.slice(0,limit);
  return aggregateGalaxy(capped,totalAvailable,limit);
}
