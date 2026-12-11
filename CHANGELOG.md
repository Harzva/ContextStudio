# Changelog

## 0.2.0-alpha.3
- Persist Rust delta cursors with local projections; update changed sessions only and recover from stale cursors using full snapshots.
- Preserve unchanged input evidence, approved knowledge and embeddings during append-only refresh.
- Add persistent review history, pending draft edits, revocation watermarks, and stricter project isolation.
- Improve Chinese lexical retrieval and compound identifier search; add synthetic evaluation and delta benchmark scripts.
- Fix Windows file URL and path handling in tests; keep the Kernel and provider protocol ABI unchanged.

## 0.2.0-alpha.2
- Scoped external provider protocol with snapshot/delta, revision and revoke gates.
- Typed Context Graph, lexical/CJK + graph retrieval, optional loopback embeddings with rank fusion and coverage.
- Evidence-linked knowledge/Skill candidates, explicit review and stale invalidation.
- New CLI, browser workbench, SDK and pinned read-only MCP tools.
- Isolated Bot Studio integration candidate; no changes to active host or DSH.
- Kernel ABI remains 0.1.0; fixes canonical-path local revocation.

## 0.2.0-alpha.1
- Portable local workbench, CLI, read-only MCP and SDK over Kernel 0.1.0.
- Per-root metadata or prompt grants, private state, revoke and purge.
- SQLite FTS5/CJK, scoped project identities, evidence memory and Context Packs.
- Packaged cold-start smoke test; host adapter source candidates.
- No public registry release or legacy report parity claim.
