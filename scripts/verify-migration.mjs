// Usage: node scripts/verify-migration.mjs [alpha.4 directory] [alpha.2 directory]
// Exercise installed packages, never a user's state. Only synthetic, private data
// created here is copied, upgraded, restored and removed.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {npm} from '../crates/kernel/scripts/npm.mjs';

const [candidate = '.release', previous = '.release'] = process.argv.slice(2);
const platform = process.platform + '-' + process.arch;
const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'contextstudio-migrate-'));
const state = path.join(base, 'state');
const backup = path.join(base, 'backup');
const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function directory(name) {
  const dir = path.join(base, name);
  fs.mkdirSync(dir, {mode: 0o700});
  return dir;
}
function install(folder, alpha) {
  const version = '0.2.0-' + alpha;
  const files = ['contextstudio-' + version + '.tgz', 'contextstudio-kernel-0.1.0.tgz',
    'contextstudio-kernel-' + platform + '-0.1.0.tgz'];
  const tarballs = files.map(file => path.resolve(folder, file));
  const hashes = Object.fromEntries(files.map((file, i) => [file, sha256(tarballs[i])]));
  const sums = ['SHA256SUMS.' + alpha, 'SHA256SUMS'].map(file => path.resolve(folder, file)).find(fs.existsSync);
  assert.ok(sums, 'Missing SHA256SUMS for ' + alpha);
  const lines = fs.readFileSync(sums, 'utf8').split(/\r?\n/);
  for (const [file, hash] of Object.entries(hashes)) {
    assert.ok(lines.includes(hash + '  ' + file), 'Invalid digest for ' + file);
  }

  const home = directory('home-' + alpha);
  const app = directory('app-' + alpha);
  for (const key of Object.keys(process.env)) {
    if (/^npm_config_/i.test(key)) delete process.env[key];
  }
  Object.assign(process.env, {
    HOME: home, USERPROFILE: home, XDG_DATA_HOME: path.join(home, 'data'),
    LOCALAPPDATA: path.join(home, 'local'), CODEX_HOME: path.join(home, '.codex'),
    NPM_CONFIG_CACHE: directory('cache-' + alpha), NPM_CONFIG_USERCONFIG: path.join(home, '.npmrc'),
    NPM_CONFIG_GLOBALCONFIG: path.join(home, 'global-npmrc')
  });
  fs.writeFileSync(path.join(app, 'package.json'), '{"private":true}\n');
  npm(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', ...tarballs], app);
  const env = {...process.env};
  const bin = path.join(app, 'node_modules', 'contextstudio', 'bin', 'contextstudio.mjs');
  const run = (...args) => execFileSync(process.execPath, [bin, '--home', state, ...args], {
    env, cwd: app, encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe']
  });
  assert.equal(run('--version').trim(), version);
  return {hashes, cli: (...args) => JSON.parse(run(...args))};
}

// All CLI calls are synchronous. No process holds the workspace while copying.
function snapshot(dir) {
  assert.ok(!fs.existsSync(path.join(dir, '.lock')), 'Cannot copy a locked workspace');
  const files = {};
  for (const name of fs.readdirSync(dir, {recursive: true})) {
    const file = path.join(dir, name);
    const stat = fs.lstatSync(file);
    assert.ok(stat.isDirectory() || stat.isFile());
    if (stat.isFile()) files[name] = sha256(file);
  }
  assert.ok(files['grants.json'] && files['view.sqlite']);
  assert.ok(Object.keys(files).some(name => name.startsWith('kernel' + path.sep)));
  return files;
}
function copyPrivate(from, to, expected) {
  // Recursive cp can create both the state and kernel folders with permissive modes.
  function copyDirectory(src, dest) {
    fs.mkdirSync(dest, {mode: 0o700});
    if (process.platform !== 'win32') assert.equal(fs.statSync(dest).mode & 0o777, 0o700);
    for (const entry of fs.readdirSync(src, {withFileTypes: true})) {
      const source = path.join(src, entry.name), target = path.join(dest, entry.name);
      if (entry.isDirectory()) copyDirectory(source, target);
      else {
        assert.ok(entry.isFile());
        fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
      }
    }
  }
  copyDirectory(from, to);
  assert.deepEqual(snapshot(to), expected);
}
function checkDatabase(migrated) {
  const db = new DatabaseSync(path.join(state, 'view.sqlite'), {readOnly: true});
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
    for (const table of ['ctx_review_events', 'local_scan_groups', 'ctx_search_rows']) {
      assert.equal(tables.includes(table), migrated, table);
    }
  } finally { db.close(); }
}

try {
  const old = install(previous, 'alpha.2');
  const next = install(candidate, 'alpha.4');
  const logs = directory('logs');
  const metadata = directory('metadata');
  const row = (id, second, content) => JSON.stringify({
    type: 'user', sessionId: id, cwd: '/synthetic/' + id, timestamp: '2026-01-01T00:00:0' + second + 'Z',
    message: {role: 'user', content}
  }) + '\n';
  const source = path.join(logs, 'session.jsonl');
  const restricted = path.join(metadata, 'restricted.jsonl');
  fs.writeFileSync(source, row('session', 1, 'Earlier evidence') + row('session', 2, 'Latest evidence'));
  fs.writeFileSync(restricted, row('metadata', 1, 'RestrictedMarker'));
  const sourceHashes = [sha256(source), sha256(restricted)];
  const batch = path.join(base, 'batch.json');
  fs.writeFileSync(batch, JSON.stringify({
    schema: 'context.batch/1', provider: 'fixture', scope: 'sample', scopeRevision: 7,
    sequence: 1, mode: 'snapshot', nodes: [{kind: 'Project', id: 'p', title: 'ExternalMarker'}], edges: []
  }));
  const a2 = old.cli, a3 = next.cli;
  a2('source', 'add', logs, '--content');
  a2('source', 'add', metadata);
  const cold = a2('scan');
  assert.equal(cold.sessions, 2);
  assert.equal(cold.inputs, 2);
  a2('provider', 'grant', 'fixture', 'sample', '7');
  assert.equal(a2('provider', 'import', batch).nodes, 1);
  const grants = a2('provider', 'list');
  assert.equal(grants[0].lastSequence, 1);
  const sources = a2('status').sources;
  const input = a2('search', 'Latest', '--content').inputs[0];
  a2('memory', 'add', input.id, 'Synthetic retained memory');
  const memories = a2('memory', 'list');
  assert.equal(memories.length, 1);
  const proposals = ['Earlier', 'Latest'].map(term => {
    const evidence = a2('context', 'search', term, '--kind', 'Evidence', '--content').hits[0].node;
    const draft = a2('evolution', 'suggest', evidence.id);
    const approved = a2('evolution', 'review', draft.id, '1', 'approve', 'Synthetic reviewer');
    assert.equal(approved.state, 'approved');
    return {evidence, approved};
  });

  function verifyCommon(cli) {
    assert.deepEqual(cli('status').sources, sources);
    assert.deepEqual(cli('memory', 'list'), memories);
    assert.deepEqual(cli('provider', 'list'), grants);
    assert.equal(cli('context', 'search', 'ExternalMarker', '--provider', 'fixture', '--scope', 'sample').hits.length, 1);
    assert.equal(cli('search', 'RestrictedMarker', '--content').inputs.length, 0);
    assert.equal(cli('context', 'search', 'RestrictedMarker', '--content').hits.length, 0);
    assert.equal(cli('search', 'Latest', '--content').inputs[0].id, input.id);
    assert.equal(cli('report').sessions.n, 2);
  }
  verifyCommon(a2);
  checkDatabase(false);
  const before = snapshot(state);
  copyPrivate(state, backup, before);

  const first = a3('scan');
  assert.equal(first.projection.mode, 'migration');
  assert.equal(first.sessions, 2);
  assert.equal(first.inputs, 2);
  verifyCommon(a3);
  const warm = a3('scan');
  assert.equal(warm.projection.mode, 'delta');
  assert.equal(warm.projection.changedSessions, 0);
  assert.equal(warm.stats.reduce((n, s) => n + s.bytesRead, 0), 0);
  checkDatabase(true);
  const reviews = proposals.map(({evidence, approved}) => {
    const node = a3('context', 'read', evidence.id, '--content');
    assert.equal(node.body, evidence.body);
    const changed = node.digest !== evidence.digest;
    const {proposal, events} = a3('evolution', 'history', approved.id);
    assert.equal(events[0].revision, approved.revision);
    assert.equal(events[0].state, 'approved');
    assert.equal(events[0].note, 'Synthetic reviewer');
    assert.deepEqual(events.map(e => e.action), changed ? ['legacy-checkpoint', 'evidence-changed'] : ['legacy-checkpoint']);
    assert.equal(proposal.state, changed ? 'stale' : 'approved');
    let replacement;
    if (changed) {
      assert.throws(() => a3('context', 'read', approved.nodeId, '--content'), /Context not found/);
      const draft = a3('evolution', 'suggest', node.id);
      assert.notEqual(draft.id, approved.id);
      assert.equal(draft.state, 'pending');
      replacement = a3('evolution', 'review', draft.id, String(draft.revision), 'approve', 'Rechecked synthetic input');
      assert.equal(a3('context', 'read', replacement.nodeId, '--content').status, 'approved');
      assert.deepEqual(a3('evolution', 'history', approved.id).events, events);
    } else assert.equal(a3('context', 'read', approved.nodeId, '--content').status, 'approved');
    return {timeBefore: evidence.occurredAt, timeAfter: node.occurredAt, bodyUnchanged: true,
      digestChanged: changed, state: proposal.state, actions: events.map(e => e.action),
      replacementAfterExplicitReview: replacement?.state};
  });
  assert.equal(reviews[1].state, 'approved');

  // Move upgraded state aside first. Never open it with the older binary.
  assert.deepEqual(snapshot(backup), before);
  fs.renameSync(state, path.join(base, 'upgraded'));
  copyPrivate(backup, state, before);
  checkDatabase(false);
  verifyCommon(a2);
  assert.equal(a2('scan').inputs, 2);
  for (const {approved} of proposals) assert.equal(a2('context', 'read', approved.nodeId, '--content').status, 'approved');
  checkDatabase(false);
  assert.deepEqual([sha256(source), sha256(restricted)], sourceHashes);

  console.log(JSON.stringify({
    at: new Date().toISOString(), platform, node: process.version, synthetic: true,
    previous: old.hashes, candidate: next.hashes, backupFiles: Object.keys(before).length,
    migration: first.projection.mode, sessions: first.sessions, inputs: first.inputs,
    metadataRestricted: true, memoryRetained: true, externalScopeRetained: true,
    warmChangedSessions: warm.projection.changedSessions, warmBytesRead: 0, reviews,
    rollback: {stateBytesRestored: true, oldSchemaRestored: true, approvedAfterRescan: 2},
    sourcesUnchanged: true, sqliteIntegrity: 'ok',
    requiresReview: reviews.some(r => r.state === 'stale')
  }, null, 2));
} finally {
  fs.rmSync(base, {recursive: true, force: true});
}
