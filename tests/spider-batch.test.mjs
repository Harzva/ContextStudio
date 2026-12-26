import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Studio } from '../packages/cli/lib/studio.mjs';
import { spiderToBatch, VERIFIED_ANCHOR_ROLES } from '../packages/cli/lib/spider-batch.mjs';

const BIN = fileURLToPath(new URL('../packages/cli/bin/contextstudio.mjs', import.meta.url));

async function makeTempDir(prefix) {
  const dir = await fsp.mkdtemp(path.join(await fsp.realpath(os.tmpdir()), prefix));
  return { dir, close: () => fsp.rm(dir, { recursive: true, force: true }) };
}

function runGit(cwd, args) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test Author',
      GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'Test Author',
      GIT_COMMITTER_EMAIL: 'test@example.invalid',
      GIT_TERMINAL_PROMPT: '0',
    },
  });
}

test('spider-to-batch filters ~90% unclassified noise, emits deterministic root:/proj: URIs + watermark, collapses git worktrees, and imports idempotently with 0 duplicate nodes', async () => {
  const tmp = await makeTempDir('ctx-spider-');
  try {
    const areaDir = path.join(tmp.dir, 'workspace-area');
    const repoMain = path.join(areaDir, 'alpha-repo');
    const repoWt = path.join(areaDir, 'alpha-repo-wt');
    const docsDir = path.join(repoMain, 'docs');
    const kbDir = path.join(repoMain, 'kb-notes');
    const plainProj = path.join(areaDir, 'standalone-proj');
    await fsp.mkdir(repoMain, { recursive: true });
    await fsp.mkdir(docsDir, { recursive: true });
    await fsp.mkdir(kbDir, { recursive: true });
    await fsp.mkdir(plainProj, { recursive: true });

    runGit(repoMain, ['init']);
    await fsp.writeFile(path.join(repoMain, 'README.md'), '# alpha\n');
    runGit(repoMain, ['add', 'README.md']);
    runGit(repoMain, ['commit', '-m', 'init']);
    runGit(repoMain, ['worktree', 'add', '-b', 'wt-branch', repoWt]);

    // Build realistic foldermap.json with 90 unclassified + 5 other noise + 6 verified anchors (including 2 worktrees of same repo).
    const dirs = {
      area1: { id: 'area1', folder: 'workspace-area', path: areaDir, parent_id: null, area: 'Main Workspace', role: 'area' },
      projMain: { id: 'projMain', folder: 'alpha-repo', path: repoMain, parent_id: 'area1', area: 'Main Workspace', role: 'project' },
      projWt: { id: 'projWt', folder: 'alpha-repo-wt', path: repoWt, parent_id: 'area1', area: 'Main Workspace', role: 'project_or_workspace_candidate' },
      projPlain: { id: 'projPlain', folder: 'standalone-proj', path: plainProj, parent_id: 'area1', area: 'Main Workspace', role: 'project_or_workspace_candidate' },
      docs1: { id: 'docs1', folder: 'docs', path: docsDir, parent_id: 'projMain', area: 'Main Workspace', role: 'documentation' },
      kb1: { id: 'kb1', folder: 'kb-notes', path: kbDir, parent_id: 'projMain', area: 'Main Workspace', role: 'knowledge_candidate' },
      noiseSrc: { id: 'noiseSrc', folder: 'src', path: path.join(repoMain, 'src'), parent_id: 'projMain', role: 'source_code' },
      noiseTests: { id: 'noiseTests', folder: 'tests', path: path.join(repoMain, 'tests'), parent_id: 'projMain', role: 'tests' },
      noiseAssets: { id: 'noiseAssets', folder: 'assets', path: path.join(repoMain, 'assets'), parent_id: 'projMain', role: 'assets' },
    };
    for (let i = 0; i < 90; i += 1) {
      dirs[`uncl_${i}`] = {
        id: `uncl_${i}`,
        folder: `random-folder-${i}`,
        path: path.join(areaDir, `random-folder-${i}`),
        parent_id: 'area1',
        role: 'unclassified',
      };
    }

    const foldermapPath = path.join(tmp.dir, 'foldermap.json');
    await fsp.writeFile(foldermapPath, JSON.stringify({
      schema: 'spider-folder-discovery-v0',
      dirs,
      edges: {},
      runs: [{ id: '2026-12-13T12:40:32+00:00:42', mode: 'guarded-folder-expansion' }],
    }), { mode: 0o600 });

    // Symlink rejection check
    const symlinkPath = path.join(tmp.dir, 'foldermap-link.json');
    // Junctions do not need the Windows Create Symbolic Links privilege.
    if (process.platform === 'win32') {
      const dirTarget = path.join(tmp.dir, 'link-target');
      await fsp.mkdir(dirTarget);
      await fsp.symlink(dirTarget, symlinkPath, 'junction');
    } else await fsp.symlink(foldermapPath, symlinkPath);
    assert.throws(() => spiderToBatch(symlinkPath), /regular, non-symlink/);

    const exported1 = spiderToBatch(foldermapPath, { provider: 'spider', scope: 'local-map', scopeRevision: 1, sequence: 1 });
    const exported2 = spiderToBatch(foldermapPath, { provider: 'spider', scope: 'local-map', scopeRevision: 1, sequence: 1 });

    // Determinism check (exact identical JSON output)
    assert.equal(JSON.stringify(exported1.batch), JSON.stringify(exported2.batch));

    // Noise filtering check: 90 unclassified + 3 non-anchor roles filtered out; 6 anchors kept; 2 worktrees collapsed into 1 Project!
    assert.equal(exported1.stats.totalDirs, 99);
    assert.equal(exported1.stats.filteredUnclassified, 90);
    assert.equal(exported1.stats.filteredOther, 3);
    assert.equal(exported1.stats.keptAnchors, 6);
    assert.ok(exported1.stats.noiseRatio > 0.9);
    assert.equal(exported1.batch.nodes.length, 5); // 1 Root (area) + 2 Projects (repoMain+wt collapsed + plainProj) + 2 Knowledge (docs + kb)

    for (const node of exported1.batch.nodes) {
      if (node.kind === 'Project') assert.match(node.id, /^proj:[a-f0-9]{32}$/);
      else assert.match(node.id, /^root:[a-f0-9]{32}$/);
      assert.equal(node.locator.watermark, exported1.stats.watermark);
      assert.equal(node.visibility, 'metadata');
      assert.ok(!node.title.includes('random-folder-'));
    }

    // Idempotent import into Studio (re-import = 0 duplicate nodes)
    const home = path.join(tmp.dir, 'state');
    const studio = new Studio({ home });
    await studio.providerGrant({ provider: 'spider', scope: 'local-map', scopeRevision: 1, content: false });

    const imp1 = await studio.providerImport(exported1.batch);
    assert.equal(imp1.duplicate, false);
    assert.equal(imp1.nodes, 5);

    const imp2 = await studio.providerImport(exported2.batch);
    assert.equal(imp2.duplicate, true);

    // Subsequent snapshot (sequence: 2) on unchanged foldermap also creates 0 duplicate nodes
    const exportedSeq2 = spiderToBatch(foldermapPath, { provider: 'spider', scope: 'local-map', scopeRevision: 1, sequence: 2 });
    const imp3 = await studio.providerImport(exportedSeq2.batch);
    assert.equal(imp3.duplicate, false);

    const db = new DatabaseSync(path.join(home, 'view.sqlite'));
    try {
      const totalRows = db.prepare("SELECT COUNT(*) AS n FROM ctx_nodes WHERE provider='spider' AND scope='local-map'").get().n;
      assert.equal(totalRows, 5);
    } finally {
      db.close();
    }

    // CLI hook smoke test: spider export & spider import --grant
    const cliHome = path.join(tmp.dir, 'cli-state');
    const cliExport = JSON.parse(execFileSync(process.execPath, [BIN, '--home', cliHome, 'spider', 'export', foldermapPath, '--stats'], { encoding: 'utf8' }));
    assert.equal(cliExport.stats.filteredUnclassified, 90);
    const cliImp = JSON.parse(execFileSync(process.execPath, [BIN, '--home', cliHome, 'spider', 'import', foldermapPath, '--grant'], { encoding: 'utf8' }));
    assert.equal(cliImp.duplicate, false);
    assert.equal(cliImp.nodes, 5);
    const cliReimp = JSON.parse(execFileSync(process.execPath, [BIN, '--home', cliHome, 'spider', 'import', foldermapPath], { encoding: 'utf8' }));
    assert.equal(cliReimp.duplicate, true);
  } finally {
    await tmp.close();
  }
});

test('large synthetic Spider maps are read-only and include all verified roles', async t => {
  const tmp = await makeTempDir('ctx-spider-large-');
  t.after(tmp.close);
  const dirs = {};
  for (let i=0; i<1200; i++) {
    const id = 'node-'+i;
    dirs[id] = {id, folder:id, path:path.join(tmp.dir,id), role:VERIFIED_ANCHOR_ROLES[i] || 'unclassified'};
  }
  const file = path.join(tmp.dir,'foldermap.json');
  const input = JSON.stringify({schema:'spider-folder-discovery-v0',dirs,edges:{},runs:[]});
  await fsp.writeFile(file,input);
  const before = fs.statSync(file);
  const res = spiderToBatch(file, { git:false });
  assert.equal(fs.statSync(file).mtimeMs,before.mtimeMs);
  assert.equal(await fsp.readFile(file,'utf8'),input);
  assert.equal(res.stats.totalDirs,1200);
  assert.equal(res.stats.filteredUnclassified,1200-VERIFIED_ANCHOR_ROLES.length);
  assert.equal(res.batch.schema,'context.batch/1');
  assert.deepEqual(Object.keys(res.stats.byRole).sort(),[...VERIFIED_ANCHOR_ROLES].sort());
});
