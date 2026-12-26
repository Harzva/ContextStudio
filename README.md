# ContextStudio

**续境（working Chinese name） · Local-first AI context workspace**

Recover, search and reuse authorized AI session context without uploading raw logs.

ContextStudio 0.2.0-alpha.8 is a portable CLI and loopback web workbench built on Rust ContextStudio Kernel 0.1.1. This is a private prerelease. The old personal HTML portal and user data are excluded.

## Features

- Separate directory grants for Codex, Codex archives and Claude Code. Scans start with metadata only.
- Native streaming reads for `.jsonl` and `.jsonl.zst`, including records larger than 32 MiB. The kernel includes the Zstandard decoder.
- Opt-in human-prompt text, SQLite FTS5, CJK lexical search and compound identifiers.
- Durable incremental scan projection, cache cursor recovery and review history.
- Source/project/month statistics; stable IDs distinguish same-name projects.
- Local-calendar annual reports with six bundled Context Wrapped themes, offline HTML export and an optional personal command chart. See the [annual report guide](packages/cli/README.md#年报和编程语言榜).
- One-click portrait movies with per-day sounds and music. Start with automatic highlights, use the 32-second cut, or choose your own scenes and up to six pictures. Review the standalone HTML offline and export MP4 or WebM in the browser.
- Evidence-backed manually approved memories and bounded Context Packs.
- Scoped provider snapshots/deltas, typed Context Graph, opt-in local semantic retrieval and evidence-backed evolution review.
- Bot Studio adapter candidate; disabled without a trusted host authorization binding.
- Read-only stdio MCP; raw prompt access off by default.
- Browser workbench with loopback-only capability authentication.

## Install (offline alpha)

Requires Node.js 22.13+. [Back up existing state before upgrading](docs/RELEASE.md#upgrade-and-rollback). Install the CLI, SDK and matching native tarball together from a verified release directory. This example uses Apple Silicon.

    npm install --offline --ignore-scripts --no-audit --no-fund ./contextstudio-0.2.0-alpha.8.tgz ./contextstudio-kernel-0.1.1.tgz ./contextstudio-kernel-darwin-arm64-0.1.1.tgz
    npx --offline --no-install contextstudio --help
    npx --offline --no-install contextstudio serve

Rankings use original letter tabs. The [artwork inventory](docs/MOVIE-ARTWORK.md) explains why third-party product logos are excluded and how to use your own images.

Open the private localhost URL. Grant a specific log directory and select whether human prompts may be indexed. Nothing is scanned automatically.

See [Context protocol](docs/CONTEXT-PROTOCOL.md), [Bot Studio coordination](docs/BOTSTUDIO-HANDOFF.md), [CLI guide](packages/cli/README.md), [architecture](docs/ARCHITECTURE.md), [release gates](docs/RELEASE.md), [integration candidates](extensions/README.md) and [roadmap](docs/ROADMAP.md).

## 中文

ContextStudio 是本地优先的 AI 上下文工作区，将授权会话组织为可检索、可追溯、可撤销的上下文资产。初次使用先授权日志目录；元数据和原话权限分开。Context Pack 用于跨工具交接，导出前仍须人工检查。扫描支持 Codex 和 Claude 的 `.jsonl` 与 `.jsonl.zst`，无需手动解压。要统计已归档的 Codex 会话，请单独授权归档目录并扫描。外部数据通过授权 Context 协议接入。新增混合检索、关系图与知识候选审核。Bot Studio 宿主联调仍待其并行升级完成。

### 生成自己的年度视频

打开「统计与工程」，选择年份，点「一键生成视频」。默认的年度精选会把智能体搭档、代表工程、活跃时段和会响的日历剪成带配乐的竖屏短片。可以不选图片和场景。

打开「自定义短片」可切换完整或精简版。选择「自选」才会展开场景列表。可选 1–6 张作品图、改标题和顺序，也可单独允许短语榜或主题分析。智能体和模型排行默认用本机绘制的字母标识。要换成有权使用和分享的图片，展开「自定义短片」中的「排行图标」，在对应名称旁点「替换」。工作台预先显示最多六个工程短名。关闭「显示工程短名」后只显示工程分布，生成的 HTML 和视频都不含工程名。互动 HTML 也能离线调整剪辑。详见[生成指南](packages/cli/README.md#一键生成年度短片)。

[图标使用与分发说明](docs/MOVIE-ARTWORK.md)列出了本次核对的 24 枚图形。发行包和演示不含这些图形。

原生采集支持 Codex 和 Claude Code。需要更多智能体时，可从「自定义短片」导入 Context Wrapped 单年汇总 JSON 或年报 HTML，使用其中已有的统计。每部短片只使用一份汇总，避免重复计数。分享前请检查署名、作品、逐日活动和主动选择的分析。

## Development

The Studio reader embeds a pinned, MIT-licensed Context Wrapped release. Regenerate the allowlisted reader files with `node scripts/sync-wrapped.mjs PATH_TO_CONTEXT_WRAPPED` from a checkout containing the pinned commit. Review the dictionary and classification tests when changing the pinned revision. Do not vendor examples, personal exports or source logs.

Build Rust in crates/kernel; package SDK and matching native binary with its pack script. Install local tarballs into the workspace before npm test. Never add real logs or generated reports to Git. Synthetic fixtures only. MIT; Rust third-party notices are in crates/kernel.
