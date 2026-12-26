# ContextStudio

**续境（working Chinese name） · Local-first AI context workspace**

Recover, search and reuse authorized AI session context without uploading raw logs.

ContextStudio 0.2.0-alpha.6 is a portable CLI and loopback web workbench built on Rust ContextStudio Kernel 0.1.1. This is a private prerelease. The old personal HTML portal and user data are excluded.

## Features

- Separate directory grants for Codex, Codex archives and Claude Code. Scans start with metadata only.
- Native streaming reads for `.jsonl` and `.jsonl.zst`, including records larger than 32 MiB. The kernel includes the Zstandard decoder.
- Opt-in human-prompt text, SQLite FTS5, CJK lexical search and compound identifiers.
- Durable incremental scan projection, cache cursor recovery and review history.
- Source/project/month statistics; stable IDs distinguish same-name projects.
- Local-calendar annual reports with six bundled Context Wrapped themes, offline HTML export and an optional personal command chart. See the [annual report guide](packages/cli/README.md#年报和编程语言榜).
- One-click 32-second portrait video with music, date-specific feedback and a standalone interactive HTML player. The browser exports MP4 or WebM locally. No microphone, uploads or external encoder required.
- Evidence-backed manually approved memories and bounded Context Packs.
- Scoped provider snapshots/deltas, typed Context Graph, opt-in local semantic retrieval and evidence-backed evolution review.
- Bot Studio adapter candidate; disabled without a trusted host authorization binding.
- Read-only stdio MCP; raw prompt access off by default.
- Browser workbench with loopback-only capability authentication.

## Install (offline alpha)

Requires Node.js 22.13+. [Back up existing state before upgrading](docs/RELEASE.md#upgrade-and-rollback). Install the CLI, SDK and matching native tarball together from a verified release directory. This example uses Apple Silicon.

    npm install --offline --ignore-scripts --no-audit --no-fund ./contextstudio-0.2.0-alpha.6.tgz ./contextstudio-kernel-0.1.1.tgz ./contextstudio-kernel-darwin-arm64-0.1.1.tgz
    npx --offline --no-install contextstudio --help
    npx --offline --no-install contextstudio serve

Open the private localhost URL. Grant a specific log directory and select whether human prompts may be indexed. Nothing is scanned automatically.

See [Context protocol](docs/CONTEXT-PROTOCOL.md), [Bot Studio coordination](docs/BOTSTUDIO-HANDOFF.md), [CLI guide](packages/cli/README.md), [architecture](docs/ARCHITECTURE.md), [release gates](docs/RELEASE.md), [integration candidates](extensions/README.md) and [roadmap](docs/ROADMAP.md).

## 中文

ContextStudio 是本地优先的 AI 上下文工作区，将授权会话组织为可检索、可追溯、可撤销的上下文资产。初次使用先授权日志目录；元数据和原话权限分开。Context Pack 用于跨工具交接，导出前仍须人工检查。扫描支持 Codex 和 Claude 的 `.jsonl` 与 `.jsonl.zst`，无需手动解压。要统计已归档的 Codex 会话，请单独授权归档目录并扫描。外部数据通过授权 Context 协议接入。新增混合检索、关系图与知识候选审核。Bot Studio 宿主联调仍待其并行升级完成。

### 生成自己的年度视频

授权并扫描后，打开「统计与工程」，选择年份和可选署名，点「一键生成视频」。浏览器在本机生成有声竖屏短片。默认只用统计，开启编程语言榜后只带入固定词条和命中次数。可单独下载会响的日历 HTML。详见 [生成指南](packages/cli/README.md#一键生成年度短片)。

## Development

The Studio reader embeds a pinned, MIT-licensed Context Wrapped release. Regenerate the allowlisted reader files with `node scripts/sync-wrapped.mjs PATH_TO_CONTEXT_WRAPPED` from a checkout containing the pinned commit. Review the dictionary and classification tests when changing the pinned revision. Do not vendor examples, personal exports or source logs.

Build Rust in crates/kernel; package SDK and matching native binary with its pack script. Install local tarballs into the workspace before npm test. Never add real logs or generated reports to Git. Synthetic fixtures only. MIT; Rust third-party notices are in crates/kernel.
