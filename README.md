# ContextStudio

**续境（working Chinese name） · Local-first AI context workspace**

Recover, search and reuse authorized AI session context without uploading raw logs.

ContextStudio 0.2.0-alpha.3 is a portable CLI and loopback web workbench built on Rust ContextStudio Kernel 0.1.0, not yet a stable release. The old personal HTML portal and user data are excluded.

## Features

- Explicit Codex/Claude Code JSONL grants; metadata-only by default.
- Opt-in human-prompt text, SQLite FTS5, CJK lexical search and compound identifiers.
- Durable incremental scan projection, cache cursor recovery and review history.
- Source/project/month statistics; stable IDs distinguish same-name projects.
- Evidence-backed manually approved memories and bounded Context Packs.
- Scoped provider snapshots/deltas, typed Context Graph, opt-in local semantic retrieval and evidence-backed evolution review.
- Bot Studio adapter candidate; disabled without a trusted host authorization binding.
- Read-only stdio MCP; raw prompt access off by default.
- Browser workbench with loopback-only capability authentication.

## Install (offline alpha)

Requires Node.js 22.13+. Install the CLI, SDK and matching native tarball together from a verified release directory:

    npm install --offline --ignore-scripts --no-audit --no-fund ./contextstudio-0.2.0-alpha.3.tgz ./contextstudio-kernel-0.1.0.tgz ./contextstudio-kernel-darwin-arm64-0.1.0.tgz
    npx --offline --no-install contextstudio --help
    npx --offline --no-install contextstudio serve

Open the private localhost URL. Grant a specific log directory and select whether human prompts may be indexed. Nothing is scanned automatically.

See [Context protocol](docs/CONTEXT-PROTOCOL.md), [Bot Studio coordination](docs/BOTSTUDIO-HANDOFF.md), [CLI guide](packages/cli/README.md), [architecture](docs/ARCHITECTURE.md), [release gates](docs/RELEASE.md), [integration candidates](extensions/README.md) and [roadmap](docs/ROADMAP.md).

## 中文

ContextStudio 是本地优先的 AI 上下文工作区，将授权会话组织为可检索、可追溯、可撤销的上下文资产。初次使用先授权日志目录；元数据和原话权限分开。Context Pack 用于跨工具交接，导出前仍须人工检查。原生扫描当前仅覆盖 Codex/Claude JSONL；外部数据通过授权 Context 协议接入。新增混合检索、关系图与知识候选审核。Bot Studio 宿主联调仍待其并行升级完成。

## Development

Build Rust in crates/kernel; package SDK and matching native binary with its pack script. Install local tarballs into the workspace before npm test. Never add real logs or generated reports to Git. Synthetic fixtures only. MIT; Rust third-party notices are in crates/kernel.
