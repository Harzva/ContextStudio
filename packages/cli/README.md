# ContextStudio / 续境（Alpha）

A local-first workspace for authorized AI session metadata and human-prompt evidence. No background scans, cloud uploads or automatic model calls. Annual discovery runs only when requested. Local semantic embeddings are explicitly opt-in.

Requires Node.js 22.13+ with built-in SQLite and ContextStudio Kernel 0.1.1 (SDK and native package). On SQLite builds without FTS5, new databases use literal text search. Open an existing FTS5 database with an FTS5-capable build such as Node.js 24.16.0. Public npm publication is pending. For a verified offline release, install the CLI tarball, kernel SDK and native package together into a new private project.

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

- The persistent search kernel supports Codex and Claude Code JSONL and compressed archives. Annual reports use a separate one-shot collector for 14 local sources.
- State lives under the operating system's local user data directory; override it with --home ABSOLUTE_STATE_DIR. Use a distinct private state directory for each trust domain.
- source remove clears local derived index and memories; external grants are preserved. Global purge clears all derived data and external grants. Source logs are not modified. A shared external cache is not managed by this CLI.
- Metadata can itself contain sensitive project names. Text search and Context Pack require explicit content consent. CLI/MCP output can contain private information.
- serve binds to 127.0.0.1 only, on an ephemeral port by default. Keep its random URL private. No remote web service, CORS or background scanner.
- File deletion is logical deletion, not a guarantee of forensic erasure from backups or SSDs.

## MCP (read-only)

    contextstudio mcp

Exposes legacy context_report, context_search, context_pack and new context_query, context_read, context_graph, context_bundle over stdio. MCP defaults to local/personal. Pin an external provider with --provider NAME --scope ID; legacy local-only tools are then omitted. To allow original prompt text, explicitly start the process with --allow-text and set includeText: true in each tool call. Text access is disabled by default. Only use a trusted client with the required workspace scope. Host/SDK integration and optional app plugins are separate.

## Archived sessions

For the persistent search index, grant each log directory separately. To include Codex archives, add the selected `archived_sessions` directory and run `contextstudio scan`. The kernel reads `.jsonl` and `.jsonl.zst` in place, including records larger than 32 MiB. When both `name.jsonl` and `name.jsonl.zst` exist together, the plain file takes precedence.

Inspect `archivesSeen`, `archivesDecoded`, `shadowedArchives` and `oversizedRecords` in the scan statistics. An unchanged archive can be reused without decompression. Run `contextstudio scan --verify digest` after restoring files with preserved timestamps. If an archive fails to decode, the scan stops and the previous view stays available. Repair the source and scan again.

## 中文

持久搜索索引的普通日志和归档日志都支持直接读取，单行超过 32 MiB 也能处理。Codex 的归档目录需单独授权。若压缩归档损坏，工作台保留上次成功的结果，修复归档后重新扫描。

持久搜索索引需先选择数据源，明确授权并手动扫描，才能在工作台全文检索、查看证据记忆和上下文包。只做年报可在「统计与工程」点「扫描本机并生成年报」，无需先建索引或导入。年报可在「统计与工程」中选择年份、主题、署名并下载离线 HTML。默认使用最近有记录的年份。下载的报告可能包含工程名，分享前请预览。

### 导出小模书年报

在安装目录运行。使用已有的 2026 年报，不会重新扫描对话或上传文件。把示例仓库名和文件路径换成自己的。

    npx --offline --no-install contextstudio xiaomoshu --help
    npx --offline --no-install contextstudio xiaomoshu --report ./report.html --repo river/ai-2026
    npx --offline --no-install contextstudio xiaomoshu --site ./site --list
    npx --offline --no-install contextstudio xiaomoshu --site ./site --id all --repo river/ai-2026

打开输出目录中的 `index.html` 预览。用 `--all` 选全部，或按 `--list` 给出的 ID 逐一选取。`--listed` 另存小模书收录声明。视频默认不附带，仅在同意公开原片时用 `--video "./annual.mp4"` 指定一部本机 MP4。发布前检查视频内容、声音和元数据。命令不负责部署、上传或收录。详见[操作指南](https://github.com/Harzva/ContextStudio/blob/main/docs/XIAOMOSHU.md)。

### 用几台电脑做一份年报

在第一台电脑运行第一条命令。把生成的 `ContextStudio-private-2026` 整个文件夹私下同步到下一台电脑的同一父目录，再在下一台运行第一条命令，换个昵称。第二条命令只合并现有包，无需重读本机记录。设备名可省略，默认按系统取名。

    contextstudio report --devices "$HOME/ContextStudio-sync" --local --device "Desk" --year 2026
    contextstudio report --devices "$HOME/ContextStudio-sync" --year 2026 --name River

打开输出父目录（默认下载目录）中 JSON 的 `output` 所指网页。设备名和日期会显示在年报上。按首台电脑时区去重，跨机重叠的日期只算一天。私人目录含密钥和设备统计包，不要发布或提交到仓库。只有使用 `--local` 才采集本机。单独的网页或视频不含逐条标识，不能直接加总。桌面工作台仍用于本机年报。

[如何同步、导出合计视频和精简的 Pages 站点](https://github.com/Harzva/ContextStudio/blob/main/docs/MULTI-DEVICE.md)

### 年报和编程语言榜

默认年报自动检测本机 14 种来源：Codex（含归档）、Claude Code、Kimi Code、Gemini CLI、WorkBuddy、CodeBuddy、Pi、Grok、Antigravity IDE、Antigravity CLI、OpenCode、ZCode、Hermes 和 Bot Studio。Codex 或 Claude Code 也可以作为代你执行首页提示词的助手，这与采集范围不同。

`node scripts/recap.mjs --local --year 2026 --theme toybox` 在完整主分支根目录运行，默认输出互动年报、四张分享图、三份配文和有声竖屏视频。`--list-sources` 只列工具名和位置是否存在，不读正文；`--sources codex,kimi,opencode` 筛选本次采集。`--metadata` 只支持 Codex 与 Claude Code 元数据；显式 `--source "记录目录"` 仅处理指定的这两类会话目录，替代自动检测，不与 `--sources` 或 `--list-sources` 混用。无记录会提示检查年份和目录，绝不虚构。

[Context Wrapped](https://github.com/Harzva/context-wrapped) 是独立 MIT 项目。Studio 内置其 v2.4.0 阅读器、六款皮肤、分析和经适配的多来源采集器，无需另外安装或手工导入。本次采集只保留最终统计；持久搜索和原话索引另行授权。

以下元数据与原话授权说明适用于持久索引年报：

- 年报按本机日历统计。跨年会话在有输入的各年各计一场，输入按实际日期拆分。每年内的场次计入该年首次活跃的月份。默认只授权元数据时，仅有会话起止时间。需要逐条时间时，在「数据源」对相应目录勾选「允许本地索引用户原话」，重新授权并扫描。只有会话级时间时，同年输入按会话开始时间归入，并标明数量。跨年且缺少逐条时间的输入不归入任何一年。
- 默认仅使用元数据。要看个人榜，在「数据源」允许索引用户原话并扫描，再勾选「加入编程语言榜和提示词长度分布」。榜单只处理已授权且有逐条时间的输入。左栏为 2018 年示意榜，右栏按所选年份固定词表的命中条数排序，最多显示十项。没有命中时不补示例数据。
- 仅在本机处理，导出的榜单只含固定词条和次数。取消授权会使本地服务的旧预览链接失效，已另存的文件仍由持有人管理。
- CLI 的 `report` 保留全部年份汇总，`report --year 2026` 只统计指定年份。两种命令都不输出原话。
- 内置 Context Wrapped v2.4.0 阅读器和六套主题。可用 `CONTEXT_WRAPPED_DIR` 指定可信源码目录覆盖内置阅读器。旧引擎缺少榜单模块时仍可查看普通年报。

年报下方可以按工具、首条或后续输入切换，查看每月提示词的长度分布、中位数、百分位和短语命中比例。只计有文本和逐条时间的输入，支持没有短语命中的长输入。仅凭字数不能推断模型能力。详见[统计方法](https://github.com/Harzva/ContextStudio/blob/main/docs/ANNUAL.md)。

在完整源码根目录加上 `--format report --gallery "River Song"` 可以额外生成投稿预览和一份公开 JSON。请换成自己的英文署名。提交前阅读[分享广场说明](https://github.com/Harzva/ContextStudio/tree/main/gallery)。

### 一键生成年度短片

1. 打开「统计与工程」，点「扫描本机并生成年报」，选择年份并填写可选署名。也可使用另行授权并扫描的持久索引。
2. 可在「视频配乐」选曲或只留音效。直接点「一键生成视频」即可下载年度精选。短片自动选取有数据的片段，包含智能体、代表工程、每周和每天的工作节奏、日历、最长对话等。无需选择图片或逐项勾选。
3. 想自己剪辑时，打开「自定义短片」。可选完整、精简或自选。完整会加入全年热力图、对话长度分布和其他已授权的分析。精简保留原来的 32 秒六幕。仅选「自选」才展开可用场景。添加图片后，时长会相应增加。
4. 最多选择 6 张 JPG、PNG 或 WebP，每张不超过 20 MB。可填写作品标题、前移或移除图片。浏览器在本机缩放、重新编码，不带入原始文件名和定位元数据。图片中的文字和人脸仍会可见。
5. 「下载动效 HTML」保存可离线播放和重新剪辑的文件。可跳到任一章节、暂停后点日期、单独开关配乐与音效。离线页只能使用文件已经包含的分析。改选年份或撤销授权会清除当前预览，已下载的文件需自行保管。

[试听三首配乐](https://harzva.github.io/ContextStudio/#music)。默认「星光手账」，在命令末尾加 `--music stroll` 换木吉他，`--music night` 换电钢琴，`--music none` 只留音效。打开成品目录的 `motion.html` 还能换曲、加照片、调整分镜。

年报默认自动检测上述 14 种来源。旧汇总导入仅为兼容：可在「自定义短片」点「导入年报」，选择 Context Wrapped 的单年统计 JSON 或含嵌入汇总的年报 HTML。harzva 的 13 种工具案例是历史合并示例，保留原数据口径。也可在本机未建索引时导入。导入只替换这一次短片的数据，不与当前索引相加。文件在浏览器内按文本解析，选用的汇总字段和图片只交给本机工作台。模型和 Token 只使用原报告已经记录的部分，缺失的分析会跳过。

**点亮智能体**　有输入的工具跟着声音逐个点亮、弹跳，按输入次数落到排行榜。用过多少种、各自多少次、合计多少次都会显示。未使用的工具保留灰色位置，不参与排名。

**自动匹配图标**　默认开启。首次生成需要图标的短片时，工作台向 cdn.jsdelivr.net、api.github.com、zcode.z.ai 和 is1-ssl.mzstatic.com 获取一组固定的 22 张 PNG。在本机按长度和 SHA-256 校验，优先复用校验通过的缓存。来源看不到年报、使用名单或令牌。自动图标覆盖 17 / 18 种工具（18 个槽位不等于 18 个采集源）和 7 / 10 个模型系列（共 23 个精确名称），找不到图片时保留名称与数据。浏览器预览、已下载的动效 HTML 以及视频均无需联网。要避免图片请求，取消勾选，或用 `contextstudio serve --no-auto-icons` 启动。直接调用 API 需显式传入 `autoIcons: true`。

**替换或隐藏**　自选图标优先。「排行图标」中能单独隐藏或恢复自动匹配。离线 HTML 含本次所用的图片，分享前请检查内容和使用范围。[查看来源和授权说明](https://github.com/Harzva/ContextStudio/blob/main/docs/MOVIE-ARTWORK.md)

**为排行选图标**　展开「自定义短片 → 排行图标」，点「批量匹配」，多选有权使用和分享的 PNG、JPG 或 WebP，每张最多 5 MB。文件名用产品全名。大小写、空格、连字符和下划线不影响匹配。Claude-Code.png 对应 Claude Code，Claude.png 对应 Claude。不会把模型图标套到同名系列的其他产品上。只读取当前榜单中唯一匹配的图片，重名项跳过。文件名不一致时，可以在对应行点「选图」。未提供图标时仅显示产品名称和数据。

**记住自选图标**　自选图片默认只用于本次短片。勾选「在本机记住本次排行图标」并点「应用」，所选图片将转成 160 像素正方形 PNG，保留比例和透明区域，写入当前私有工作区的 movie-icons.json。之后一键生成会自动使用对应图标。想忘记一项，点「移除」后再次勾选并应用。取消编辑不会保存更改。清除全部索引和记忆也会清除已记图标。导出的 HTML 仅包含本次出场的图标，离线编辑不会改写原文件或本机设置。

生成前请检查「显示工程短名」旁的预览。工作台默认显示最多 6 个有效短名，每个最多 48 个字符。长名称自动换行，通用目录、纯日期、路径和疑似敏感标识会被过滤。同名条目只选输入较多的一项，不把同名目录的次数相加。工作台关掉此选项后，新生成的 HTML 和视频不会嵌入工程名。此时按输入次数展示工程记录分布。如果导入的统计不完整，只展示总数。已经保存的有名版 HTML 可在「自定义短片」里隐藏名字后重新导出视频，原 HTML 本身仍然包含名字。直接调用导出 API 时，需显式传入 `includeProjects: true` 才会写入工程名。

点击「扫描本机并生成年报」后，如果当年有可统计的输入，工作台默认勾选「加入编程语言榜和提示词长度分布」。取消勾选会隐藏年报中的提示词月度分布，以及年报和年度精选短片中的双榜。主题分析需单独开启。如果改用只有元数据的持久索引，统计短语前需要先允许索引用户原话并重新扫描。开启「加入编程语言榜和提示词长度分布」且有命中时，左侧显示 2018 经典语言示意，右侧显示所选年份的固定短语命中数。主题、热词与协作方向按固定词表汇总。短片不嵌入原话、源文件路径或费用。分享前请核对署名、日期、所选统计、工程名、作品图片和标题。HTML 也会包含逐日输入数及选用的图文。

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
