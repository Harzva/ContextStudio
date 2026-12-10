# Alpha.2 verification — 2026-12-11

Scope: ContextStudio only, isolated feature branch `feat/context-knowledge-20261211` from `591362d`. No live Bot Studio / DSH code edits, registry change, plugin install, build or database access.

Executed:
- `npm test`: 8 passing tests, 0 failures. Includes the 3 original regressions and 5 new provider/graph/evolution/semantic/bridge/API suites. Synthetic fixtures only.
- `npm run pack:check`: CLI 14 files, zero private paths; optional legacy staging 50 files, zero private paths; Kernel SDK 9 files, zero private paths.
- `npm run pack:cli`: `contextstudio-0.2.0-alpha.2.tgz`, 14 files, ~32.9 kB compressed, Kernel dependency remains 0.1.0.
- `node scripts/smoke-install.mjs .release fixtures`: PASS on Darwin arm64, Node v24.16.0. Installed from local tarballs into an empty HOME, offline, no scripts; tested cold and warm native scans, CJK and isolated project results, graph/evidence, evolution approval, external provider import/revoke, memory and pack redaction, bearer/origin gates and preserved original fixture logs. Warm native log read bytes: 0. The expected error after source revocation is `No index yet`.
- Package SHA-256 verified in `.release/SHA256SUMS.alpha.2` (separate from alpha.1 manifest).

Limitations: semantic fusion verified using a synthetic local embedding endpoint, not a real production embedding model or quality benchmark. Host bridge verified with injected synthetic authority, plus read-only inspection of a Bot Studio source baseline; live plugin runner wiring and real authorization propagation are not accepted. Browser UI source/API tested, not a visual browser QA. Alpha.2 native Windows/Linux runtime, public publication, legacy report parity and cross-provider identity reconciliation remain unverified. No background processes or automatic installation.
