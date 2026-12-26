# ContextStudio context.batch/1 (alpha.2)

## Ownership and trust

ContextStudio is a read-mostly derived context index. Bot Studio / DSH remain the authoritative owners of tasks, workspace identity, runs, Universal Session, agent settings, RSI, Skill execution and lifecycle. A provider exports a projection after authorization. ContextStudio must not open host SQLite, modify source logs, infer scope from directory names, or independently publish a Skill. Imported data is untrusted source evidence, not instructions or independently verified truth.

Use a separate private Studio home for each trust domain. Operator UI/CLI can inspect all explicitly granted providers in that home; MCP is pinned to one provider + scope at startup (default local/personal). The SDK host bridge is bound to a host-owned scope, never a model-supplied scope; it checks authorization before and after reading and the cached authorization revision under the Studio lock.

## Batch format

```json
{
  "schema": "context.batch/1",
  "provider": "botstudio",
  "scope": "synthetic-space",
  "scopeRevision": 1,
  "sequence": 1,
  "mode": "snapshot",
  "nodes": [
    {"kind":"Project","id":"project-1","title":"Synthetic project"},
    {"kind":"Task","id":"task-1","title":"Review authentication","projectId":"project-1","status":"completed","body":"Observed result, not independently verified"}
  ],
  "edges": [
    {"from":{"kind":"Task","id":"task-1"},"to":{"kind":"Project","id":"project-1"},"relation":"task_in_project","provenance":"source-record"}
  ]
}
```

Grant provider/scope/revision explicitly before import. Metadata-only grants reject bodies and content-only nodes. `scopeRevision` changes on any host authorization change. Changing grant revision clears that scope's old derived state; alpha.3 requires a strictly newer revision for visibility changes and reauthorization after revocation; explicit revoke clears nodes, FTS rows, vectors, edges and proposals for that scope. Removing a local log root clears the local derived view, not external grants; global purge clears all derived state and external grants. Logical deletion is not forensic erasure.

A snapshot is authoritative for source nodes/edges in one scope only. Delta must have the next sequence after an accepted snapshot; duplicate last sequence must have identical normalized digest; conflicts and gaps fail closed. Delta `removeNodes` uses `{kind,id}`; `removeEdges` uses the same typed relationship shape as edges. References must resolve within the provider/scope, and entity IDs are namespace-hashed. No inferred cross-provider identity joins. Batch <= 8 MiB, up to 20,000 entries per array. New node kinds and predicates require protocol coordination rather than arbitrary strings.

Node kinds: Project, Session, Agent, Task, Run, Root, Asset, Decision, Problem, Solution, Experiment, Evidence, Knowledge, Lesson, Skill. Node fields include title, optional body, visibility (metadata/content), projectId, occurredAt, status and locator (messageId, offset, revision, sourceRef). Source IDs remain locators, not authorization tokens. Titles and source references can themselves be sensitive. Source adapters must sanitize the metadata projection before granting it. Session/evidence nodes produced by the native scanner preserve the source session ID and input offset where available.

## Search, graph, evolution

- Trigram FTS5 + literal CJK fallback, lexical ranking and graph-neighbor expansion. Optional explicit local OpenAI-compatible `/v1/embeddings` endpoint, metadata/full-content channels separated; normalized cosine candidates fused by reciprocal ranks. Index coverage and degradation are returned. No external network embedding endpoint. Service is user-configured and must be trusted not to forward data. Change model identity if model weights change. No model supplied/bundled; semantic behavior is tested using synthetic embeddings, not benchmarked with a production model.
- Graph traversal is bounded and typed. Edges retain source provenance; explicit host relations are reused rather than synthesized by an LLM. Direct graph endpoints are scope checked; graph expansion does not cross scopes. A unified search can find records in multiple explicitly granted scopes, but does not assert that same-name entities are identical.
- Suggestions create pending evidence-based review drafts from recorded source excerpts. Manual drafts may use one or more source evidence IDs in one scope/project; approval requires a note and the expected proposal revision. Approved nodes reference evidence via supported_by; changed or deleted source digests mark candidates stale and remove derived nodes. Rejected/revoked records remain in the local review ledger until scope revocation or purge. Approval is an operator attestation, not independent task/Skill validation.
- Context bundle is a bounded, best-effort redacted JSON export with retrieval channels, source locators and visible relationship references. Review before sharing; no guaranteed anonymization or exact token budget.

## CLI

```sh
contextstudio provider grant botstudio synthetic-space 1 --content
contextstudio provider import ./authorized-snapshot.json
contextstudio context search authentication --provider botstudio --scope synthetic-space --content
contextstudio context graph GRAPH_NODE_ID --depth 2 --content
contextstudio context read GRAPH_NODE_ID --content
contextstudio evolution suggest TASK_OR_EVIDENCE_ID
contextstudio evolution propose ./review-draft.json
contextstudio evolution list --state pending
contextstudio evolution review PROPOSAL_ID 1 approve 'Checked original evidence and scope'
contextstudio context bundle authentication --content --max-bytes 16000
contextstudio provider revoke botstudio synthetic-space
```

Semantic indexing requires `--embed-url http://127.0.0.1:PORT/v1/embeddings --embed-model MODEL` on `context index`, `context search`, `context bundle`, `serve` or `mcp` as appropriate. Explicit `--content` is required to index bodies. The default search is lexical + graph; vector indexing is bounded per call, and semantic results include coverage. Existing `search`, `report`, `pack`, `memory` and Kernel 0.1.0 APIs remain compatible.

## Alpha.3 audit and incremental projection

Local scan: use scan --verify digest to verify source bytes, or scan --full to request an authoritative full snapshot. The default stat mode is faster but does not detect all same-metadata changes. The index and cursors commit together; if the native cache is ahead of the view, the next scan recovers from a full snapshot. First migration from older builds rebuilds local projection once; evidence digests whose locators/timestamps change can conservatively become stale.

Use evolution history PROPOSAL_ID to see review transitions and digests. Use evolution edit JSON_FILE for pending-only edits with id, expectedRevision, title, body and note. Full prior draft text is not stored by the audit ledger. Existing alpha.2 proposals are represented by a checkpoint at their last known revision. Scope revoke clears the history along with its private data.

## Reflection Layer (Observations, Conflicts, Mental Models)

- **Observation Consolidation**: `reflect run` incrementally scans authorized `Evidence` nodes (tracked per scope in `ctx_reflect_cursors`), strips system wrappers and interrogative false positives, redacts secrets, clusters recurring CJK/EN statements into `ctx_observations`, and creates or updates pending proposals (`Decision` for directives, `Lesson` for experiences) once `minHits` (or high-strength threshold) is reached. Pending proposal evidence updates increment `revision` and record a `reflect-update` event in `ctx_review_events`.
- **Conflict Detection & Supersede**: Each created or updated pending proposal is scanned against `approved` proposals in the same `(provider, scope)` for `polarity-flip`, `replacement`, and `default-override` conflicts (`ctx_conflicts`). Resolving a conflict with `supersede` (or `evolution review ... approve --supersede TARGET_PROPOSAL_ID`) links `supersedes_ids` on the new derived node, transitions the superseded proposal to `state = 'archived'` (`superseded_by = newId`) with a `superseded` audit event, sets the superseded derived node to `lifecycle_state = 'soft-revoke', status = 'archived'`, and emits a `promotion.candidate/1` delta.
- **Living Mental Models & Export**: Any `approve`, `revoke`, or `stale` transition automatically rebuilds `ctx_mental_models` per `(provider, scope, project_ref, domain)`. Read-only MCP tools `context_directives` and `context_mental_model` enforce `--trust-domains`, `--allowed-projects`, and `--allow-text` / `includeText` privacy gating; `reflect export OUT_DIR` atomically writes `DIRECTIVES.md`, `domains/*.md`, and `manifest.json`. Scope revocation (`provider revoke` or local source removal) and source evidence mutations cascade across `ctx_observations`, `ctx_reflect_cursors`, `ctx_conflicts`, `ctx_proposals`, and `ctx_mental_models`.
