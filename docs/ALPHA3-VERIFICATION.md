# Alpha.3 verification — 2026-12-11

## Scope

ContextStudio feature branch `feat/context-knowledge-20261211`, based on alpha.2 commit `2f05178`. Kernel SDK/native ABI remains 0.1.0. Bot Studio, DSH, their active branches, plugin registries, installed apps and private data were not modified. No public npm publish or stable release.

## Executed checks

- `npm test`: 15 passed, 0 failed (8 existing + 7 incremental, migration, grant replay, audit and FTS mapping tests).
- `npm run pack:check`: ContextStudio CLI 15 files, Kernel SDK 9 files, optional local legacy staging 50 files; no private report paths.
- `npm run pack:cli`: `contextstudio-0.2.0-alpha.3.tgz`, approximately 37.3 kB compressed.
- Seven release files verified using `.release/SHA256SUMS.alpha.3`. Previous alpha packages and checksums remain separate.
- Actual offline package installation and smoke test passed on two distinct Apple Silicon Macs, including Mac mini, using Node v24.16.0, fresh HOME/npm cache and synthetic logs only. Tests include graph, evidence review, review history, external provider import/revoke, query isolation, unchanged incremental projection, and source preservation. Revocation can leave an empty local projection because external revocation watermarks must survive. Test asserts no visible records rather than requiring missing database.

## Performance (one local run; synthetic, not a production benchmark)

`node scripts/benchmark-delta.mjs 500`:

| Case | ms | Changed sessions | Returned sessions | Source bytes read |
| --- | ---: | ---: | ---: | ---: |
| Initial | 472 | 500 | 500 | 100030 |
| Unchanged | 32 | 0 | 0 | 0 |
| Append one | 41 | 1 | 1 | 359 |
| Delete one | 40 | 1 | 0 | 0 |

## Retrieval evaluation

`node scripts/evaluate-retrieval.mjs --baseline PATH_TO_ALPHA2_LIB` against the actual alpha.2 source (20 synthetic documents / 17 hand-authored queries):

| Metric | Alpha.2 | Alpha.3 lexical |
| --- | ---: | ---: |
| Recall@5 | 0.4706 | 0.9706 |
| MRR@10 | 0.4706 | 1.0000 |
| nDCG@10 | 0.4680 | 0.9849 |
| Empty results | 9 | 0 |

This is a development regression fixture, not independently sampled production data. No real embedding model quality evaluation was run; no external model received logs. Evaluation supports an explicitly configured local embedding endpoint for subsequent measurement.

## Portability and residual risks

Prior alpha.1 CI passed both Linux native targets, failed macOS at canonical-source revocation, and failed Windows at the same boundary and file URL conversion. Alpha.2/3 fix those identified errors, but the full alpha.3 CI matrix still requires execution and evidence before stable release. The migration test exercises an alpha.2-shaped cursorless view; real legacy report parity and production state migration remain outstanding. Back up private state before updating; do not allow old and new versions to write the same database. FTS mappings use stable explicit integer keys. Review history preserves action/revision/time/reason/digests, not full historical draft bodies. Live Bot Studio host authorization binding, DSH integration, visual browser QA, Windows ACL verification, real model retrieval/agent outcome evaluation and public registry authentication remain pending.

Local evidence files: `.release/qa/local-alpha3-install.json`, `.release/qa/macmini-alpha3-install.txt`, `.release/qa/delta-alpha3.json`, `.release/qa/retrieval-alpha3.json`.
