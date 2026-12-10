# Architecture and trust boundary

Host apps -> CLI / web / SDK / stdio MCP -> Studio private view SQLite -> versioned Rust scanner -> explicitly authorized JSONL directories.

The Kernel keeps a separate cache of parsed logs. Studio stores opaque path-derived identities, project labels, counts and (for sources opted into content) human inputs. FTS5 plus literal substring fallback supports CJK. Same-name projects are separated by a working-directory hash. Path hashes are pseudonymous, not anonymization.

State is private on Unix (0700); native Windows ACL behavior still needs acceptance. Separate state directories for separate users/trust domains. No multi-user daemon. Metadata may be sensitive. Exact project IDs are filters, not authorization tokens.

Operations serialize through a lock directory. A crash may leave .lock; remove only after verifying no process uses the workspace. Local root revocation clears local derived state; external scope revocation clears only that scope; global purge clears all derived data and external grants without modifying native logs. Rebuild preserves evidence-linked memory only while evidence remains. Logical deletion is not forensic erasure; exports and other processes' copies are outside this scope.

Web binds only to 127.0.0.1, validates Host/Origin and requires a random bearer. Keep the private URL confidential. No CORS or external resources. Optional local embedding service is configured explicitly at startup. MCP is stdio; text is opt-in at both startup and call. No MCP tool can grant sources, mutate memory, scan or delete state.

Context Pack v1: compact JSON, byte budget, opaque evidence IDs, source/project labels, optional best-effort redacted prompts. Historical evidence is untrusted data, not instructions. No exact tokenizer budget in alpha; alpha.2 adds optional local embeddings and typed context bundles. Review exports before sharing.

Kernel already has delta cursors; this alpha calls shared cache and rebuilds its SQLite view on scan. A fully delta-driven projection, assistant/tool evidence, cross-device identity and async indexing remain planned.

Alpha.2 adds a namespaced graph, scoped snapshot/delta provider protocol, and evidence-backed evolution ledger in the private SQLite view. See [CONTEXT-PROTOCOL.md](CONTEXT-PROTOCOL.md) and [BOTSTUDIO-HANDOFF.md](BOTSTUDIO-HANDOFF.md). Host remains authoritative; no automatic writeback or host data access.
