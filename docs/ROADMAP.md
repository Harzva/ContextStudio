# Roadmap

## 0.2.0-alpha.1 — implemented
Portable CLI, explicit grants, local web, text opt-in, project/source/month report, FTS5/CJK, evidence memory, pack, MCP and fresh-home smoke tests. Core source tree separated from private reports. Legacy archive npm whitelist fixed.

## 0.2.0-alpha.2 — implemented candidate
Scoped context.batch/1, typed graph, lexical/optional local vector fusion, evidence-backed review with stale/revoke handling, UI/CLI/SDK/MCP and isolated Bot Studio bridge. No live host installation.

## 0.2.0-alpha.3 — candidate
Cursor-driven local projections, review audit trail, monotonic revoke guard, CJK lexical improvement, cross-platform repair and reproducible retrieval/delta evaluation. [All five targets downloaded and tested the same seven-package candidate](ALPHA3-VERIFICATION.md). Windows default-profile isolation and a synthetic macOS arm64 upgrade and rollback passed. Publisher signatures and npm authority remain unresolved. [Public release gates](RELEASE.md) remain open.

### Reflection Layer (alpha.3+ / integrated)
- **Incremental Observation Consolidation** (`observation-consolidator.mjs`): Cursor-driven (`ctx_reflect_cursors`) CJK+EN extraction of `directive` and `experience` statements from `Evidence` nodes, noise/interrogative filtering, double-pass secret redaction, hit-count clustering (`ctx_observations`), and threshold-gated pending proposal creation & incremental evidence updates.
- **Belief Conflict Detection & Supersede** (`belief-conflicts.mjs`): Detects `polarity-flip`, `replacement`, and `default-override` conflicts (`ctx_conflicts`) against approved rules with structured redacted diffs; supports `supersede` (archiving superseded proposals to `state='archived'`, `lifecycle_state='soft-revoke'`, `status='archived'`, and linking `supersedes_ids`), `keep-old`, and `coexist`, plus `promotion.candidate/1` emission.
- **Living Domain Mental Models & Directives Export** (`mental-models.mjs`): Auto-refreshed `ctx_mental_models` grouped by domain, exposed via read-only `context_directives` / `context_mental_model` MCP tools (strictly obeying `--allow-text`, `--trust-domains`, `--allowed-projects`), HTTP `/api/reflect/*`, CLI `reflect *`, and deterministic `DIRECTIVES.md` + `domains/*.md` + `manifest.json` export.

## 0.2.0-alpha.4 — private preview

Annual reports, Context Galaxy and the reflection tools are bundled with the workbench. Year filtering uses local input dates. The command ranking requires a content grant and an explicit opt-in for the report. The persistent index supports local Codex and Claude Code JSONL.

## 0.2.0-alpha.11

One-time annual reports now recognize 14 local profiles without a manual import. The worker and GitHub command share the same [collection rules](ANNUAL.md). The persistent index remains a separate opt-in flow.

## 0.2 beta
Keep all five native CI jobs passing. Extend default-profile Windows coverage to custom paths and managed desktops. Extend macOS browser and test-container coverage to real desktop deployments, including Windows and Linux. Cursor-driven view update, cancellation, recovery, accessibility and onboarding polish. Report parity tests.

## 0.3
Normalized events including assistant/tool/token provenance; migrate legacy archive and ContextPress source adapters. Preserve source semantics and report projections for discovery, wrapped, personal, profile and roles.

## 0.4
Production embedding model evaluation, cross-provider identity reconciliation, memory conflict resolution, token-aware ranking and verified export adapters.

## 0.5
Host-certified EdgeDeck/Bot Studio, Roundtable MCP, ContextPress parity, portable assets, signed releases and rollback.

## 1.0
Stable release after independent security, privacy, platform, migration and user acceptance. Desktop shell, website and documentation. Never publish old personal portal or historical reports.
