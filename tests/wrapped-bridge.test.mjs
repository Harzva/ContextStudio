import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';

import { Studio } from '../packages/cli/lib/studio.mjs';
import { serve } from '../packages/cli/lib/server.mjs';
import {
  DEFAULT_WRAPPED_DIR,
  getWrappedMeta,
  buildWrappedReport,
  renderWrappedShareHtml,
  normalizeTheme
} from '../packages/cli/lib/wrapped-bridge.mjs';

const require = createRequire(import.meta.url);
const kernel = require('contextstudio-kernel');

const FAKE_PERCENTILE_RE = /前\s*\d|超越了|打败了|超过\s*\d+\s*%|全站排名/;
const FAKE_HTML_PERCENTILE_RE = /前\s*\d+(?:\.\d+)?\s*%|超越了|打败了|超过\s*\d+(?:\.\d+)?\s*%|全站排名/;
const WRAPPED_DIR = DEFAULT_WRAPPED_DIR;

function stripHonestDisclaimer(str) {
  return String(str).replace(/不含(?:正文读取与)?虚构全站排名/g, '');
}

async function setupSyntheticStudio() {
  const tmp = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'contextstudio-wrapped-test-'));
  const codexDir = path.join(tmp, 'codex');
  const claudeDir = path.join(tmp, 'claude');
  await fs.mkdir(codexDir);
  await fs.mkdir(claudeDir);
  await fs.copyFile(
    new URL('../fixtures/synthetic-codex.jsonl', import.meta.url),
    path.join(codexDir, 'sample.jsonl')
  );
  await fs.copyFile(
    new URL('../fixtures/synthetic-claude.jsonl', import.meta.url),
    path.join(claudeDir, 'sample.jsonl')
  );
  const studio = new Studio({ home: path.join(tmp, 'state'), kernel });
  await studio.add(codexDir, { content: true });
  await studio.add(claudeDir, { content: true });
  await studio.scan();
  return {
    tmp,
    studio,
    close: () => fs.rm(tmp, { recursive: true, force: true })
  };
}

test('getWrappedMeta returns available:true, defaultTheme:toybox, 6 themes including toybox, and scope:metadata-only', () => {
  const meta = getWrappedMeta({ wrappedDir: WRAPPED_DIR });
  assert.equal(meta.available, true);
  assert.equal(meta.extraScenes, true);
  assert.equal(meta.defaultTheme, 'toybox');
  assert.equal(meta.scope, 'metadata-only');
  assert.ok(typeof meta.disclaimer === 'string' && meta.disclaimer.includes('ContextStudio'));
  assert.doesNotMatch(stripHonestDisclaimer(meta.disclaimer), FAKE_PERCENTILE_RE);

  assert.equal(Array.isArray(meta.themes), true);
  assert.equal(meta.themes.length, 6);
  assert.deepEqual(
    meta.themes.map(t => t.id),
    ['aurora', 'dusk', 'swiss', 'celadon', 'paper', 'toybox']
  );
  const toybox = meta.themes.find(t => t.id === 'toybox');
  assert.ok(toybox);
  assert.equal(toybox.name, '漫游手账');
  assert.equal(toybox.alias, 'o');
});

test('getWrappedMeta({ wrappedDir: "/nonexistent" }) returns available:false cleanly without throwing', () => {
  const meta = getWrappedMeta({ wrappedDir: '/nonexistent' });
  assert.ok(meta && typeof meta === 'object');
  assert.equal(meta.available, false);
  assert.equal(meta.defaultTheme, 'toybox');
  assert.equal(meta.scope, 'metadata-only');
  assert.equal(Array.isArray(meta.missingAssets) && meta.missingAssets.length > 0, true);
});

test('buildWrappedReport accurately maps synthetic studio.report() fixture with zero prompt leakage and zero fake percentiles', async () => {
  const env = await setupSyntheticStudio();
  try {
    const studioReport = await env.studio.report();
    assert.equal(studioReport.sessions.n, 2);
    assert.equal(studioReport.projects.length, 2);

    const mapped = buildWrappedReport(studioReport, { year: 2026, name: 'TestPilot' });
    assert.ok(mapped && typeof mapped === 'object');
    assert.equal(mapped.year, 2026);
    assert.equal(mapped.sessions, 2);
    assert.equal(mapped.total, Number(studioReport.sessions.userInputs));
    assert.equal(mapped.metadataOnly, true);
    assert.equal(mapped.granularity, 'month');
    assert.equal(mapped.byline, 'TestPilot');
    assert.equal(mapped.theme, 'toybox');
    assert.equal(mapped.days, 0, 'monthly-only metadata must not fabricate active day counts');
    assert.equal(mapped.streak, 0, 'monthly-only metadata must not fabricate streaks');
    assert.equal(mapped.insights.peakDay, null, 'monthly-only metadata must not fabricate peakDay');
    assert.equal(Array.isArray(mapped.months) && mapped.months.length === 12, true);
    assert.equal(Array.isArray(mapped.daily) && mapped.daily.length === 365, true);
    assert.equal(mapped.daily.every(v => v === 0), true);
    assert.equal(Array.isArray(mapped.hours) && mapped.hours.length === 24, true);
    assert.equal(Array.isArray(mapped.tools) && mapped.tools.length === 2, true);
    assert.equal(Array.isArray(mapped.projects) && mapped.projects.length === 2, true);

    // January (2026-01) and February (2026-02) reflect the 2 synthetic fixture sessions
    assert.equal(mapped.months[0], 1);
    assert.equal(mapped.months[1], 1);

    const serialized = JSON.stringify(mapped);
    // Zero raw prompt or email leakage from synthetic fixtures
    assert.doesNotMatch(
      serialized,
      /Refactor authentication|中文检索测试|Review authentication|synthetic@example\.invalid|Synthetic assistant reply/
    );
    // Zero fake global percentiles
    assert.doesNotMatch(stripHonestDisclaimer(serialized), FAKE_PERCENTILE_RE);

    // Rich synthetic fixture with sensitive paths, emails, tokens, and multiple months
    const richFixture = {
      sessions: { n: 145, userInputs: 980 },
      sources: [
        { source: 'codex', sessions: 90, userInputs: 620 },
        { source: 'claude', sessions: 55, userInputs: 360 }
      ],
      projects: Array.from({ length: 12 }, (_, i) => ({
        project: `/Users/secret-owner/work/app-${i + 1}`,
        project_id: String(i + 1).padStart(64, 'a'),
        sessions: 10,
        userInputs: 80
      })),
      months: [
        { month: '2026-01', sessions: 20 },
        { month: '2026-04', sessions: 75 },
        { month: '2026-10', sessions: 50 }
      ]
    };
    const richMapped = buildWrappedReport(richFixture, {
      year: 2026,
      name: 'alice@example.com sk-1234567890abcdef /Users/secret-owner'
    });
    assert.equal(richMapped.sessions, 145);
    assert.equal(richMapped.total, 980);
    assert.equal(richMapped.projects.length, 12);
    assert.equal(richMapped.projects[0].name, 'app-1');
    assert.equal(richMapped.months[0], 20);
    assert.equal(richMapped.months[3], 75);
    assert.equal(richMapped.months[9], 50);

    const richJson = JSON.stringify(richMapped);
    assert.doesNotMatch(richJson, /\/Users\/secret-owner|alice@example\.com|sk-1234567890abcdef/);
    assert.doesNotMatch(stripHonestDisclaimer(richJson), FAKE_PERCENTILE_RE);
  } finally {
    await env.close();
  }
});

test('renderWrappedShareHtml outputs self-contained read-only HTML with connect-src none and toybox assets, and falls back on invalid themes', async () => {
  const env = await setupSyntheticStudio();
  try {
    const studioReport = await env.studio.report();
    const report = buildWrappedReport(studioReport, { year: 2026, name: 'StudioUser' });

    const html = renderWrappedShareHtml({
      report,
      theme: 'toybox',
      year: 2026,
      name: 'StudioUser',
      wrappedDir: WRAPPED_DIR
    });

    assert.equal(typeof html, 'string');
    assert.match(html, /<!doctype html>/i);
    assert.match(html, /connect-src 'none'/);
    assert.match(html, /WrappedToyboxMascot/);
    assert.match(html, /WrappedBadges/);
    assert.match(html, /WrappedToyboxScenes/);
    assert.match(html, /WrappedToyboxExtraScenes/);
    assert.match(html, /"theme":"toybox"/);

    // Verify toybox scripts are inlined BEFORE chapters.js in exact definition order
    const badgesPos = html.indexOf('globalThis.WrappedBadges = Object.freeze');
    const mascotPos = html.indexOf('globalThis.WrappedToyboxMascot = Object.freeze');
    const scenesPos = html.indexOf('globalThis.WrappedToyboxScenes = Object.freeze');
    const extraScenesPos = html.indexOf('globalThis.WrappedToyboxExtraScenes = Object.freeze');
    const chaptersPos = html.indexOf('globalThis.WrappedChapters = Object.freeze');
    assert.ok(badgesPos > 0 && badgesPos < chaptersPos, 'WrappedBadges inlined before WrappedChapters');
    assert.ok(mascotPos > 0 && mascotPos < chaptersPos, 'WrappedToyboxMascot inlined before WrappedChapters');
    assert.ok(scenesPos > 0 && scenesPos < chaptersPos, 'WrappedToyboxScenes inlined before WrappedChapters');
    assert.ok(extraScenesPos > scenesPos && extraScenesPos < chaptersPos, 'WrappedToyboxExtraScenes inlined after WrappedToyboxScenes and before WrappedChapters');

    // 100% self-contained (zero external script src) and zero raw prompt leakage
    assert.doesNotMatch(html, /<script\b[^>]*\bsrc=/i);
    assert.doesNotMatch(
      html,
      /Refactor authentication|中文检索测试|synthetic@example\.invalid/
    );
    assert.doesNotMatch(stripHonestDisclaimer(html), FAKE_HTML_PERCENTILE_RE);

    // Invalid / hostile theme names fall back gracefully to 'toybox' without script injection
    assert.equal(normalizeTheme('nonexistent-theme'), 'toybox');
    assert.equal(normalizeTheme('"><script>alert(1)</script>'), 'toybox');
    assert.equal(normalizeTheme('o'), 'toybox');
    assert.equal(normalizeTheme('m'), 'celadon');

    const fallbackHtml = renderWrappedShareHtml({
      report,
      theme: '"><script>alert(1)</script>',
      year: 2026,
      wrappedDir: WRAPPED_DIR
    });
    assert.doesNotMatch(fallbackHtml, /<script>alert\(1\)<\/script>/);
    assert.match(fallbackHtml, /"theme":"toybox"/);

    // Missing wrappedDir throws clean WRAPPED_UNAVAILABLE error
    assert.throws(
      () => renderWrappedShareHtml({ report, wrappedDir: '/nonexistent' }),
      err => err && err.code === 'WRAPPED_UNAVAILABLE'
    );

    // Loopback HTTP endpoints /api/wrapped/meta, /api/wrapped/export, and /api/wrapped/preview/:id
    const srv = await serve(env.studio);
    try {
      const u = new URL(srv.url);
      const token = u.hash.slice(1);
      const base = u.origin;
      const auth = { Authorization: 'Bearer ' + token };

      assert.equal((await fetch(base + '/api/wrapped/meta')).status, 401);

      const metaRes = await fetch(base + '/api/wrapped/meta', { headers: auth });
      assert.equal(metaRes.status, 200);
      const metaJson = await metaRes.json();
      assert.equal(metaJson.available, true);
      assert.equal(metaJson.defaultTheme, 'toybox');
      assert.equal(metaJson.scope, 'metadata-only');
      assert.equal(metaJson.themes.length, 6);

      const expRes = await fetch(base + '/api/wrapped/export', {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme: 'invalid-theme-xyz', year: 2026, name: 'StudioUser' })
      });
      assert.equal(expRes.status, 200);
      const expJson = await expRes.json();
      assert.equal(expJson.ok, true);
      assert.equal(expJson.available, true);
      assert.equal(expJson.theme, 'toybox');
      assert.match(expJson.html, /connect-src 'none'/);
      assert.match(expJson.html, /WrappedToyboxMascot/);
      assert.doesNotMatch(expJson.html, /Refactor authentication|synthetic@example\.invalid/);

      if (expJson.previewUrl) {
        const prevRes = await fetch(base + expJson.previewUrl);
        assert.equal(prevRes.status, 200);
        assert.match(String(prevRes.headers.get('content-security-policy')), /connect-src 'none'/);
        const prevHtml = await prevRes.text();
        assert.match(prevHtml, /WrappedToyboxScenes/);
      }
    } finally {
      await new Promise(resolve => srv.server.close(resolve));
    }
  } finally {
    await env.close();
  }
});

test('a legacy all-time rollup can only contribute its scoped monthly numbers', () => {
  const many = {
    sessions: { n:5, userInputs:60 },
    months:[{month:'2025-12',sessions:3,userInputs:55},{month:'2026-02',sessions:2,userInputs:5}],
    projects:[{project:'global-project',sessions:5,userInputs:60}],
    sources:[{source:'claude',sessions:5,userInputs:60}],
    daily:[60], hours:[60], depth:[5], longest:60,
    commandInputs:60,commandRanking:[{name:'继续', count:3}],
  };
  const scoped = buildWrappedReport(many);
  assert.deepEqual([scoped.year,scoped.sessions,scoped.total,scoped.months[1]],[2026,2,5,5]);
  assert.deepEqual([scoped.projects,scoped.tools,scoped.days,scoped.longest],[[],[],0,0]);
  assert.equal(scoped.insights.commandRanking, undefined);
  assert.throws(()=>renderWrappedShareHtml({report:scoped,year:2025}),/another year/);
  assert.throws(()=>buildWrappedReport(many,{year:'2025.2'}),/year/);
  const empty = buildWrappedReport(many,{year:2024});
  assert.deepEqual([empty.sessions,empty.total,empty.daily.length],[0,0,366]);
});

test('bundled reader works offline and falls back to a chart-free older engine', async t => {
  assert.equal(getWrappedMeta({ wrappedDir:WRAPPED_DIR }).languageRace, true);
  const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'studio-reader-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  await fs.cp(WRAPPED_DIR,root,{recursive:true,filter:src=>path.basename(src)!=='language-race.js'});
  const meta = getWrappedMeta({wrappedDir:root});
  assert.equal(meta.available,true);
  assert.equal(meta.languageRace,false);
  const html = renderWrappedShareHtml({wrappedDir:root,studioReport:{year:2026}});
  assert.match(html,/WrappedChapters/);
  assert.doesNotMatch(html,/globalThis\.WrappedLanguages\s*=|<script\b[^>]*\bsrc=/i);
});
