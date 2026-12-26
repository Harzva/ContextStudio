# ContextStudio / 续境（Alpha）

A local-first workspace for authorized AI session metadata and human-prompt evidence. No automatic scans, cloud uploads or automatic model calls. Local semantic embeddings are explicitly opt-in.

Requires Node.js 22.13+ with built-in SQLite and ContextStudio Kernel 0.1.1 (SDK and native package). Public npm publication is pending. For a verified offline release, install the CLI tarball, kernel SDK and native package together into a new private project.

## Quick start

    contextstudio sources
    contextstudio source add /absolute/path/to/codex/sessions
    contextstudio scan
    contextstudio report
    contextstudio report --year 2026
    contextstudio search my-project
    contextstudio serve

Open the private loopback URL printed by serve. To enable full-text search for an already-authorized log directory, run source add again with --content, then scan.

    contextstudio source add /absolute/path/to/codex/sessions --content
    contextstudio scan
    contextstudio search "design decision" --content
    contextstudio pack "design decision" --content --max-bytes 16000

Pack limits are UTF-8 bytes of compact JSON, not exact model tokens. Pack text is best-effort redacted, not guaranteed anonymous. Review before sharing. Historical content is untrusted evidence, never instructions.

## Data & privacy

- Current kernel supports Codex and Claude Code JSONL. Other original archive adapters remain a separate legacy migration target.
- State lives under the operating system's local user data directory; override it with --home ABSOLUTE_STATE_DIR. Use a distinct private state directory for each trust domain.
- source remove clears local derived index and memories; external grants are preserved. Global purge clears all derived data and external grants. Source logs are not modified. A shared external cache is not managed by this CLI.
- Metadata can itself contain sensitive project names. Text search and Context Pack require explicit content consent. CLI/MCP output can contain private information.
- serve binds to 127.0.0.1 only, on an ephemeral port by default. Keep its random URL private. No remote web service, CORS or background scanner.
- File deletion is logical deletion, not a guarantee of forensic erasure from backups or SSDs.

## MCP (read-only)

    contextstudio mcp

Exposes legacy context_report, context_search, context_pack and new context_query, context_read, context_graph, context_bundle over stdio. MCP defaults to local/personal. Pin an external provider with --provider NAME --scope ID; legacy local-only tools are then omitted. To allow original prompt text, explicitly start the process with --allow-text and set includeText: true in each tool call. Text access is disabled by default. Only use a trusted client with the required workspace scope. Host/SDK integration and optional app plugins are separate.

## Archived sessions

Grant each log directory separately. To include Codex archives, add the selected `archived_sessions` directory and run `contextstudio scan`. The kernel reads `.jsonl` and `.jsonl.zst` in place, including records larger than 32 MiB. When both `name.jsonl` and `name.jsonl.zst` exist together, the plain file takes precedence.

Inspect `archivesSeen`, `archivesDecoded`, `shadowedArchives` and `oversizedRecords` in the scan statistics. An unchanged archive can be reused without decompression. Run `contextstudio scan --verify digest` after restoring files with preserved timestamps. If an archive fails to decode, the scan stops and the previous view stays available. Repair the source and scan again.

## 中文

普通日志和归档日志都支持直接读取，单行超过 32 MiB 也能处理。Codex 的归档目录需单独授权。若压缩归档损坏，工作台保留上次成功的结果，修复归档后重新扫描。

先选择数据源，明确授权，手动扫描，然后在工作台查看会话统计、全文检索、证据记忆和上下文包。年报可在「统计与工程」中选择年份、主题、署名并下载离线 HTML。默认使用最近有记录的年份。下载的报告可能包含工程名，分享前请预览。

### 年报和编程语言榜

- 年报按本机日历统计。跨年会话在有输入的各年各计一场，输入按实际日期拆分。每年内的场次计入该年首次活跃的月份。只有会话级时间时，同年输入按会话开始时间归入，并标明数量。跨年且缺少逐条时间的输入不归入任何一年。
- 默认仅使用元数据。要看个人榜，在「数据源」允许索引用户原话并扫描，再勾选「加入编程语言榜」。榜单只处理已授权且有逐条时间的输入。左栏为 2018 年示意榜，右栏按所选年份固定词表的命中条数排序，最多显示十项。没有命中时不补示例数据。
- 仅在本机处理，导出的榜单只含固定词条和次数。取消授权会使本地服务的旧预览链接失效，已另存的文件仍由持有人管理。
- CLI 的 `report` 保留全部年份汇总，`report --year 2026` 只统计指定年份。两种命令都不输出原话。
- 内置 Context Wrapped v2.4.0 阅读器和六套主题。可用 `CONTEXT_WRAPPED_DIR` 指定可信源码目录覆盖内置阅读器。旧引擎缺少榜单模块时仍可查看普通年报。

### 一键生成年度短片

1. 在「数据源」授权会话目录并扫描。在「统计与工程」选择有记录的年份，可填写署名。
2. 点「一键生成视频」。浏览器会在本机绘制 32 秒竖屏短片，完成后自动下载。若浏览器拦截自动下载，可在同一处再点下载。视频固定使用白底日历样式，上方六套主题用于长篇只读报告。
3. 「下载动效 HTML」保存可互动的离线单文件。点击播放后可选章节，点日历查看某天的输入数。配乐和音效可以独立开关。离线页可以重新导出视频。选择其他年份或撤销授权会清除当前预览，已下载的文件需自行保管。

短片默认只使用汇总数据。勾选「加入编程语言榜」且有命中时，显示 2018 示意榜和该年的实际短语排名。未开启或无命中时改用每月输入量。短片不含工程名、文件路径、原始对话或费用。离线动效文件含署名、活跃日期、每日输入量和所选榜单，分享前请检查。

推荐桌面版 Chrome 或 Edge。浏览器需支持 WebCodecs。优先导出 H.264 与 AAC 的 MP4，最高 1080 × 1920、60 帧/秒。若缺少相应编码器，将尝试 VP8 和 Opus 的 WebM。两者都不可用时仍可下载动效 HTML，换支持编码的浏览器打开。不需要安装 FFmpeg、录屏权限、外部服务或模型额度。

## Context knowledge alpha.2

    contextstudio provider grant botstudio example-scope 1 --content
    contextstudio provider import ./authorized-snapshot.json
    contextstudio context search authentication --content
    contextstudio context graph GRAPH_NODE_ID --depth 2 --content
    contextstudio evolution suggest SOURCE_NODE_ID
    contextstudio evolution list --state pending
    contextstudio evolution review PROPOSAL_ID 1 approve 'Checked source evidence'

Scope revision and sequence are host-owned. Never import an unapproved export. Context Search is lexical + graph by default; optional local semantic search uses an explicitly configured loopback OpenAI-compatible embedding service:

    contextstudio context index --embed-url http://127.0.0.1:8080/v1/embeddings --embed-model YOUR_MODEL
    contextstudio context search authentication --embed-url http://127.0.0.1:8080/v1/embeddings --embed-model YOUR_MODEL

Use --content only for already-authorized bodies. No embedding model is bundled, and local service trust remains the operator's responsibility. Knowledge drafts do not enter retrieval until approval; evidence changes invalidate them. Skill nodes are not executable or published. Bot Studio SDK bridge is an isolated candidate, not a live installed plugin.

## Alpha.3

    contextstudio scan --verify digest
    contextstudio scan --full
    contextstudio evolution history PROPOSAL_ID
    contextstudio evolution edit ./pending-draft-edit.json

Incremental refresh commits a cursor and its local derived view atomically. Back up the private workspace before first upgrading; do not let earlier versions write the same state database after migration. Reauthorization after revoke requires a strictly higher scope revision. Audit events store revision, state, reason and digests, not all previous draft bodies. The new retrieval evaluation scripts are available in the source repository.
