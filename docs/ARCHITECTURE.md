# Architecture and trust boundary

Host apps -> CLI / web / SDK / stdio MCP -> Studio private view SQLite -> versioned Rust scanner -> explicitly authorized JSONL directories.

The Kernel keeps a separate cache of parsed logs. Studio stores opaque path-derived identities, project labels, counts and (for sources opted into content) human inputs. FTS5 plus literal substring fallback supports CJK. Same-name projects are separated by a working-directory hash. Path hashes are pseudonymous, not anonymization.

State is private on Unix (0700); native Windows ACL behavior still needs acceptance. Separate state directories for separate users/trust domains. No multi-user daemon. Metadata may be sensitive. Exact project IDs are filters, not authorization tokens.

Operations serialize through a lock directory. A crash may leave .lock; remove only after verifying no process uses the workspace. Revocation/purge clear the derived DB, caches and memories without modifying native logs. Rebuild preserves evidence-linked memory only while evidence remains. Logical deletion is not forensic erasure; exports and other processes' copies are outside this scope.

Web binds only to 127.0.0.1, validates Host/Origin and requires a random bearer. Keep the private URL confidential. No CORS, external resources or model calls. MCP is stdio; text is opt-in at both startup and call. No MCP tool can grant sources, mutate memory, scan or delete state.

Context Pack v1: compact JSON, byte budget, opaque evidence IDs, source/project labels, optional best-effort redacted prompts. Historical evidence is untrusted data, not instructions. No embeddings or exact tokenizer budget in alpha. Review exports before sharing.

Kernel already has delta cursors; this alpha calls shared cache and rebuilds its SQLite view on scan. A fully delta-driven projection, assistant/tool evidence, cross-device identity and async indexing remain planned.
