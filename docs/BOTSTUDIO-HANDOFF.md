# Bot Studio / DSH coordination handoff

## Isolation decision (2026-12-11)

Bot Studio pluginization and DSH upgrades are in progress. This change is implemented solely in ContextStudio `feat/context-knowledge-20261211`. Do not edit or replace Bot Studio's active host, plugin registry, DSH runtime, Universal Session, RSI/Reflection, Skill pipeline, database, manifests, installed plugins or build artifacts. No installation into the running host is part of this alpha. The ContextStudio Kernel ABI and native package remain 0.1.0. The prior ContextStudio CLI remains a separately installable alpha.1 artifact.

## Read-only compatibility inspection

Inspected source baseline `/Volumes/SanDisk/OpenBot/wave2-unified-cas-substrate-20261206/bot-studio`, commit `5cf8be1` (not a claim about the live app binary). `src/unified-workspace-store.js` defines 13 typed relation predicates; `src/plugin-slot-bus.js` exposes `openbot.task-settled/1`; `src/desktop-plugin-bridge-gate.js` passes plugin ID, method, slot, caller tier and timestamp, not a reliable workspace authorization revision. `src/desktop-plugin-generic-host.js` supports injected dependencies and scope-aware broker context. Host API/runner wiring remains the responsibility of the concurrent upgrade.

## Proposed minimal host seam

1. Host resolves and explicitly authorizes one workspace/scope and allowed fields, with monotonically increasing revision. Export its existing entity/relationship projection; never expose private paths or all sessions by default. `contextstudio/botstudio` exports `botStudioBatch`, mapping Project, Thread, BotInstanceRef, WorkTask, Run, RootBinding, FileRef and all 13 existing predicates into the versioned protocol. Other knowledge entities require explicit source projection. Host stores/supplies a sequence per authorized scope and a snapshot after gaps. ContextStudio's SDK/CLI accepts the batch only after a matching grant.
2. For settled tasks, `settledTaskCandidate` converts `openbot.task-settled/1` to a delta **only** with a trusted host-owned `authorizedTask` mapping (id + spaceId, optional projectId/title), current scope revision, and sequence. That event alone has no scope. Do not infer spaceId from botId, workspaceBound or task name. Completion status is observational, not successful validation. The host should feed the source receipt into its existing RSI/reflection pipeline where appropriate.
3. In the trusted host process instantiate `createBotStudioProvider({studio,scope,getGrant})`. `getGrant(scope)` returns current `{scope,revision,allowed,content}` or denial; the caller cannot choose scope through tool arguments. Scope revision is checked in the index transaction and again against current host authorization before returning. On revocation, call providerRevoke; on changed revision, explicitly regrant and import a new snapshot. Never share one Studio home across distinct user/trust domains.
4. The optional desktop plugin candidate in `extensions/botstudio` exposes report/search/pack/graph/read (app-visible, metadata-only). It **fails closed** unless the trusted host injects `contextProvider`. The current generic runner does not yet supply this binding; do not activate until host owners complete a scoped integration test. No duplicated DSH executor, agent history import, RSI, Skill publication, automatic startup or background subscription.
5. For knowledge reuse, ContextStudio supplies reviewed context bundles with evidence IDs/revisions to existing Bot Studio/DSH consumers. A Skill node is only a knowledge candidate; host's existing RSI/Skill validation, publication and execution remain authoritative. No automatic writeback. Host may pass a reviewed draft to ContextStudio for approval; ContextStudio does not approve on behalf of the host or trigger tasks.

## Required integration acceptance after host upgrade

- Confirm actual current runner and scope identity, grants/revoke propagation, 13-predicate mapping, snapshot/delta recovery, settled task ownership, and replay idempotency.
- Verify separate users/workspaces, metadata/body boundaries, project authorization, in-flight revision change, host plugin method/permission gates, no automatic session scan, and no cross-account data leak.
- Verify Bot Studio remains functional when ContextStudio is unavailable/disabled. Test on an isolated build and synthetic fixtures before any live integration. Keep ContextStudio feature branch separate until the host owner explicitly accepts the seam.
