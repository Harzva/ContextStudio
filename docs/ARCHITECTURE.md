# Architecture and trust boundary

Host apps -> CLI / web / SDK / stdio MCP -> Studio private view SQLite -> versioned Rust scanner -> explicitly authorized JSONL directories.

The Kernel keeps a separate cache of parsed logs. Studio stores opaque path-derived identities, project labels, counts and (for sources opted into content) human inputs. FTS5 plus literal substring fallback supports CJK. Same-name projects are separated by a working-directory hash. Path hashes are pseudonymous, not anonymization.

## One-time yearbooks

The [local yearbook](ANNUAL.md) runs separately from the persistent SQLite search index. A local CLI command or an authenticated workbench action starts discovery of 14 supported profiles. Simply visiting a page or listing names does not read messages. The kernel scans Codex and Claude Code using a private temporary cache. The other tools use adapted JSON, JSONL or read-only SQLite readers from [Context Wrapped v2.4.0](https://github.com/Harzva/context-wrapped/tree/9ed44f5073af8590d1208999ba0fce3861a0e1fd). Temporary snapshots and scan caches are removed after use. Process interruption can leave temporary files behind.

Per-message local dates drive the year, day and hour. Native message IDs, or a fingerprint of the time and text within a session, collapse duplicates. Explicit Antigravity user turns take priority over fallback search summaries. Only single-year estimates are used for undated Codex, Claude Code or Grok inputs. Estimates are counted separately and do not vote in the command ranking. Per-tool errors are summarized without disclosing source paths.

The workbench scans in a worker. Only aggregated counters, fixed-vocabulary analysis and eligible project labels return to the server. The in-memory results expire after one hour and can be discarded earlier. A new scan, grant change or purge invalidates associated previews. This flow never grants persistent search, memory or MCP access. A legacy import supplies the entire movie on its own.

## Persistent workspace

Unix state directories require 0700. On Windows the application relies on inherited ACLs. [Two standard accounts on Windows Server 2022](ALPHA3-VERIFICATION.md#signing-isolation-and-recovery) passed bidirectional isolation at their default profile paths. Verify custom paths and managed ACL policies separately. Separate state directories for separate users/trust domains. No multi-user daemon. Metadata may be sensitive. Exact project IDs are filters, not authorization tokens.

Operations serialize through a lock directory. A crash may leave .lock; remove only after verifying no process uses the workspace. Local root revocation clears local derived state; external scope revocation clears only that scope; global purge clears all derived data and external grants without modifying native logs. Rebuild preserves evidence-linked memory only while evidence remains. Logical deletion is not forensic erasure; exports and other processes' copies are outside this scope.

Web binds only to 127.0.0.1, validates Host/Origin and requires a random bearer. Keep the private URL confidential. No CORS or external resources. Optional local embedding service is configured explicitly at startup. MCP is stdio; text is opt-in at both startup and call. No MCP tool can grant sources, mutate memory, scan or delete state.

Context Pack v1: compact JSON, byte budget, opaque evidence IDs, source/project labels, optional best-effort redacted prompts. Historical evidence is untrusted data, not instructions. No exact tokenizer budget in alpha; alpha.2 adds optional local embeddings and typed context bundles. Review exports before sharing.

Alpha.3 persists the Kernel cursor per authorized root group in the same SQLite transaction as the derived view. Stale cursor, missing cache or changed group membership falls back to a full snapshot. Warm refresh does not rebuild unchanged nodes; appending content preserves unchanged prompt digests. Assistant/tool evidence, cross-device identity and asynchronous indexing remain planned.

Alpha.2 adds a namespaced graph, scoped snapshot/delta provider protocol, and evidence-backed evolution ledger in the private SQLite view. See [CONTEXT-PROTOCOL.md](CONTEXT-PROTOCOL.md) and [BOTSTUDIO-HANDOFF.md](BOTSTUDIO-HANDOFF.md). Host remains authoritative; no automatic writeback or host data access.

Alpha.3 also records proposal transitions and edits with revision, timestamp, review note and content/evidence digests. Older proposals receive a legacy checkpoint, not fabricated historical actions. The ledger is removed on scope revocation/purge. External grant changes require a strictly higher revision; a revoke watermark rejects replay until a newer grant or explicit global purge.
