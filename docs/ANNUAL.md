# 用自己的记录做 AI 年报

**用一条提示词从生成做到分享。** 有互动年报时，还能在同一次回复里选[是否加入小模书、展示哪些设备和视频](XIAOMOSHU.md)。 助手在本机检查成品和保存位置，再问一次要不要公开。拒绝或没有答复就停在本机。直接在终端操作时，先运行 `node scripts/resume.mjs --year 2026`。已有网页或成片可[接着做个人站](PAGES.md)，不用为关联仓库重扫对话。多台电脑请看[多机采集、同步和汇总](MULTI-DEVICE.md)。普通的 `--local` 只读本机，不会扫描其他电脑，也不会自动推送。

[看 harzva 的有声短片](https://harzva.github.io/ContextStudio/#video) · [换皮肤](https://harzva.github.io/ContextStudio/#skins) · [复制提示词](../README.md#做一份自己的)

在有本机文件访问能力的 Codex 或 Claude Code 中发送首页提示词，请它代你执行。它们是助手，采集来源不限于这两种。也可以下载或克隆完整的主分支，解压后在仓库根目录执行这条命令。

```sh
node scripts/recap.mjs --local --year 2026 --theme toybox
```

需要 Node.js 22.13+。macOS 和 Linux 使用 `tar` 和 `unzip`。精简 Linux 和 NAS 也可以使用 BusyBox 提供的 `unzip`。Windows x64 自动使用系统自带的 `tar.exe`。支持 Apple 芯片和 Intel Mac、Linux arm64 和 x64、Windows x64。年报命令不需要先运行 npm install，也不用单独下载 Release。

已在 Node.js 22.13.0 和 24.16.0 上测试。建议使用 24.16.0 或更新版本，便于统计压缩归档里的 Token。普通年报和接续成片无需全文索引。缺少 SQLite FTS5 的运行环境创建新索引时使用普通文本匹配，搜索可能较慢。已建过全文索引的工作区请继续用支持 FTS5 的 Node.js 打开，保留原数据库。

默认无需导入。本机自动检测的 14 种来源是：Codex（含归档）、Claude Code、Kimi Code、Gemini CLI、WorkBuddy、CodeBuddy、Pi、Grok、Antigravity IDE、Antigravity CLI、OpenCode、ZCode、Hermes 和 Bot Studio。

主分支的 Kimi Code 读取器会检查当前配置和旧版 Kimi CLI 的会话目录，支持把工具或 sessions 目录放在外接盘。只读主会话里的输入，跳过子智能体和上下文镜像。同一动作可能被记录为两种事件，优先按编号和时间核对。旧版提示与新版追加事件紧邻、文字一致、相隔不到一秒且没有冲突编号时，按同一次提交处理。这条兼容规则可能合并间隔极短的同文输入。

[harzva 的多机年报](DEVICE-EDITION.md)展示了多台设备的统计口径。[GitHub 公开年报](GITHUB-YEAR.md)可以单独生成，和本机的对话记录分开看。

[Context Wrapped](https://github.com/Harzva/context-wrapped) 是独立 MIT 项目。Studio 内置其 v2.4.0 阅读器、六款皮肤、分析和经适配的多来源采集器，不用另外安装。

可先运行 `node scripts/recap.mjs --list-sources`，仅查看工具名和记录位置是否存在，不读正文。`--sources codex,kimi,opencode` 可搭配 `--local` 或 `--list-sources` 筛选；Antigravity 可用 `agy` 同选 IDE/CLI，或分别用 `agy-ide`、`agy-cli`。

在工作台的「统计与工程」点「扫描本机并生成年报」，再选年份、下载年报或点「一键生成视频」。**本次汇总无需开启长期原话索引。** 有可统计的输入时，「加入编程语言榜」会默认勾选。年报和年度精选短片共用这个选项，没有短语命中时不显示个人榜。

如果改用只含元数据的持久搜索索引，要统计个人短语才需要在「数据源」允许索引用户原话并重新扫描。

## 在哪里看成品

默认在下载目录里创建独立的 `ContextStudio-2026-…` 文件夹。重跑不会覆盖上一次的内容。打开 `report.html` 就能离线阅读年报。

| 选择 | 成品 | 用法 |
| --- | --- | --- |
| `--format report` | `report.html` | 离线阅读和切换皮肤 |
| `--format images` | 9∶16 海报、1∶1 方图、16∶9 封面、4∶5 年历，SVG 和 PNG 各一套 | 挑几张放进剪辑软件 |
| `--format copy` | `captions.txt` | 朋友圈、短视频和私聊三版文案 |
| `--format motion` | `motion.html` 和 `annual.mp4` 或 `annual.webm` | 离线重剪或直接分享视频 |

不加 `--format` 会全部生成。要输出 PNG 和视频，使用近期桌面版 Chrome 或 Edge。生成器使用独立临时配置，不连接日常浏览器。找不到浏览器时可以设置 `CONTEXTSTUDIO_CHROME` 指向浏览器的可执行文件，或用桌面浏览器打开已保存的 `motion.html` 后点「导出有声视频」。编码能力取决于浏览器和设备。浏览器只能导出 WebM 时，生成器会保留 WebM，并尝试用系统搜索路径中的 FFmpeg 额外生成 H.264 与 AAC 双声道的 MP4。FFmpeg 需支持 libx264 和 AAC，缺少它也能保存浏览器原片。

### Linux 与 NAS

普通 Linux 电脑就能运行，无需 NAS。使用无桌面的 Linux 时，可将 `CONTEXTSTUDIO_CHROME` 设为可执行的 Chrome 或 Chromium 路径。需要正常的浏览器沙箱、中文字体和图形运行库。用普通账户运行。运行环境只提供 Node.js 和解压工具时，先生成互动年报、文案、SVG 和 `motion.html`，再用桌面浏览器打开短片导出。浏览器未能自动导出时，命令会提示并返回退出码 3。

在另一台电脑或 NAS 上运行时，`--local` 只检查当前设备的记录。需要使用已复制的记录时改用 `--source` 指定会话目录。

## 换一款皮肤

在[皮肤广场](https://harzva.github.io/ContextStudio/#skins)搜索「水墨」「夜空」或英文名，点击缩略图可以预览真实年报。点「选用」再复制，命令会带上选中的皮肤。六款皮肤用于互动年报，分享图和短片保持白底红字。

| 皮肤 | 命令参数 | 皮肤 | 命令参数 |
| --- | --- | --- | --- |
| [漫游手账](https://harzva.github.io/ContextStudio/report.html?theme=toybox) | `--theme toybox` | [东方青绿](https://harzva.github.io/ContextStudio/report.html?theme=celadon) | `--theme celadon` |
| [极光年轮](https://harzva.github.io/ContextStudio/report.html?theme=aurora) | `--theme aurora` | [暮色云海](https://harzva.github.io/ContextStudio/report.html?theme=dusk) | `--theme dusk` |
| [瑞士撞色](https://harzva.github.io/ContextStudio/report.html?theme=swiss) | `--theme swiss` | [纸艺 Bento](https://harzva.github.io/ContextStudio/report.html?theme=paper) | `--theme paper` |

## 提示词越来越短了吗？

打开[每月输入习惯](https://harzva.github.io/ContextStudio/report.html?theme=toybox#prompts)，先看「长度分布」，再切到「中位数和区间」。选同一个智能体，把「每场首条」与「后续输入」分开看。开始一个新任务常要交代背景，后面可能只用两个字。

- 卡片里的输入总数包含元数据可确认的记录。长度图只用能读到时间、会话和有效文字的输入。找不到原文、只有附件或只有代码的记录可能不入图。没有数据的月份留空。自动比较只取样本量各至少 30 条的首尾两月。
- 按本机日历分月，跨月的对话只在该年最早有可计输入时记一次首条。按来源区分同名会话。尽量跳过自动标记、附件说明、链接、本机路径、围栏代码和空白，按 Unicode 码点计数，保留标点。
- 分组为 1–5、6–20、21–80、81–200 和 201 字以上。偶数条时取中间两条的平均值。第 25、75、90 百分位从小到大取对应排名，向上取整。
- 「短语占比」用命中某个固定短语的短指令条数，除以同月同一筛选下所有可计输入条数。重复命中同一个词只算一次。2018 年一栏沿用趣味示意。文字长度覆盖未上榜的输入和长文。
- 任务、工具、粘贴的上下文及月份覆盖范围都会影响结果。要判断模型升级的效果，还得比较同类任务、相同环境和具体模型版本。

默认在本机统计。导出的网页可包含各工具的月度汇总，保留它就能离线切换。仅元数据模式和分享广场的普通投稿都不带这份分析。

## Token 用量

[看 harzva 的分项](https://harzva.github.io/ContextStudio/report.html?theme=toybox#usage)。只有实际读到用量，年报才显示合计和有记录的对话数。比如 1,090 / 2,917 场，说明其余对话没有计入这个合计。有记录的场次内也可能只有部分请求可用。输入次数和字数不用于估算 Token。

- `--local` 会从 Codex、Claude Code 会话的用量事件中按年汇总。其他来源仍参与年报的输入、对话等统计。`--metadata` 和显式目录 `--source` 跳过这项。读取压缩记录中的用量需要 Node.js 提供原生 Zstandard 解压支持。
- Codex 的累计计数按增量取值。命中缓存的输入只计一次。Claude Code 同一条回复的多个内容块不重复相加。输出已包含的推理用量不会再加一次。跨年时仅归入能确定属于该年的用量。
- 当普通输入、输出、缓存读取和写入能与合计核对，才会展示分类和「不含缓存读取」。这项只减去缓存读取，仍含输出和写入。记录的用量包含会话上下文等内容，不能拿来当成个人输入字数或收费账单。
- 已有完整报告换署名和皮肤无需重扫。个人站的 `--include-usage` 只带出原报告中能核验的汇总。没有数字时略过，旧报告不会凭空补出用量。

## 托管作品或投稿模板

[发布到自己的 GitHub Pages](PAGES.md)可以复用 `report.html`。默认只发脱敏网页。选了原片才会连同视频一起公开。另见[模板广场](https://harzva.github.io/ContextStudio/templates.html)与[模板规划](TEMPLATES.md)。

[年报投稿说明](../gallery/README.md)提供现有年报、重新采集、纯视频和两者一起四种入口。在根目录运行 `node scripts/recap.mjs --local --year 2026 --theme toybox --format report --gallery "River Song"`，替换公开英文署名。先看 `preview.html`。`report.html` 用于自己留存，投稿只需另一个 JSON。对于新皮肤、视频分镜或图片版式，请按[模板规范](../templates/README.md)附上说明和示例。

## Motion

[试听三首配乐](https://harzva.github.io/ContextStudio/#music)。默认「星光手账」，在命令末尾加 `--music stroll` 换木吉他，`--music night` 换电钢琴，`--music none` 只留音效。打开成品目录的 `motion.html` 还能换曲、加照片、调整分镜。

下面这段可以直接发给 Codex 或 Claude Code。没有选图时会自动安排场景。

```text
用本机自动检测到的智能体记录，剪一支 2026 年度竖屏短片，无需导入。没有数据就说明原因，绝不虚构。
从 https://github.com/Harzva/ContextStudio 获取主分支，用 Node.js 22.13+ 在根目录运行
node scripts/recap.mjs --local --year 2026 --format motion
用现成的 Vibe Motion 组件，保留智能体、工程、逐日音效和有数据的短语榜。
给我有声音的视频和可重剪的 motion.html，核对时长、画面和音轨，告诉我保存位置。
全程在本机统计，不上传对话或代发。
```

也可在[工作台](../packages/cli/README.md#一键生成年度短片)选择统计年份，直接点「一键生成视频」。需要自选片段时才展开场景列表。

| 想改的地方 | 组件 |
| --- | --- |
| 智能体、工程、日历和短语榜的数据 | [年报数据](../packages/cli/lib/annual-movie.mjs) · [场景选择](../packages/cli/web/movie-plan.js) |
| 画面、动效与时间轴 | [场景](../packages/cli/lib/motion/scenes.js) · [章节](../packages/cli/lib/motion/chapters.js) |
| 日历音效、配乐和播放控制 | [声音](../packages/cli/lib/motion/sound.js) · [播放器](../packages/cli/lib/motion/player.js) |
| 导出有声视频和静态图片 | [编码器](../packages/cli/lib/motion/encode.js) · [本机导出](../scripts/recap/render.mjs) · [四款分享图](../scripts/recap/cards.mjs) |
| 互动年报与三种配文 | [年报和配文](../scripts/recap/story.mjs) |

## 会跳的智能体图标

运行首页命令或在工作台点「一键生成视频」。有智能体输入统计时，先看用过的工具依次点亮，再看它们按输入次数排好。总数随图标一起更新。没有图标的工具照样点亮并计数。点击[播放 harzva 的 11.6 秒片段](https://harzva.github.io/ContextStudio/#agents)。

生成带排行的年度短片时，默认自动匹配图标。首次需要图标时，程序向四个公开来源请求固定的一组图片，在本机校验和缓存。来源可能看到网络地址，不会收到年报、使用名单或工作台令牌。自选图片优先。HTML 和视频可离线播放，断网不影响生成。同时生成网页和视频时，月度输入筛选器会复用视频匹配的图标。只做年报、分享图或文案时，不请求图标。没有可用图标时，按智能体名称切换。

完全离线可在工作台取消「自动匹配图标」，或执行下面的命令。

```sh
node scripts/recap.mjs --local --year 2026 --theme toybox --no-auto-icons
```

还可用 `contextstudio serve --no-auto-icons` 或设置 `CONTEXTSTUDIO_NO_AUTO_ICONS=1`。详见[图标覆盖与来源](MOVIE-ARTWORK.md)。

## 记录范围和署名

- `--local` 只在本次运行中处理上述 14 种来源的本机可用记录。临时索引用完清理。只访问演示页不会读取电脑记录。系统和智能体本身的文件权限仍然有效。
- 显式 `--source "记录目录"` 代替自动检测，只读指定的 Codex 或 Claude Code 目录，可重复，支持 `.jsonl` 和 `.jsonl.zst`；不与 `--sources` 或 `--list-sources` 混用。`--metadata` 仅支持 Codex、Claude Code，跳过原话和短语榜；指定其他来源会报错。跨年且缺少逐条时间的输入无法分配到年份。
- 可用 `--name "昵称"` 指定署名，不填不会使用系统用户名。`--hide-projects` 隐藏工程短名。`--out "目录"` 指定输出文件夹的上级目录。查看全部选项可运行 `node scripts/recap.mjs --help`。
- 年报按本机时区划分自然年。短语榜按短指令命中的输入条数排名，同一条里的同一短语只计一次。没有记录时会提示检查年份或目录，不会套用演示数据。
- harzva 的 13 种工具案例是历史合并示例，保留原数据口径，包含额外 11 种工具的单年汇总。原片有三张自选作品和自行选入的图标，新版演示用同一份年报自动匹配了 13 种智能体。当时原生采集覆盖 Codex 与 Claude Code；当前年报已自动检测 14 种来源。旧汇总 JSON 或年报 HTML 的导入仅为兼容，不与当前采集叠加。短片可识别的 18 个工具槽位（其中 17 种支持自动匹配图标）不等于 18 个采集源。详见[图标说明](MOVIE-ARTWORK.md)。个人展示素材与第三方标志仅用于展示该案例。

## 离线包来源

主分支的 [年报入口](../scripts/recap.mjs) 用当前源码制作短片。读取 Codex 或 Claude Code 记录时，程序从仓库随附的 [v0.2.0-alpha.9 官方离线包](https://github.com/Harzva/ContextStudio/releases/tag/v0.2.0-alpha.9) 中加载内核。该文件用作 SDK 和原生内核 0.1.1 的固定来源，未运行其中的旧版工作台。文件 SHA-256 为 `6a41ee74c963932e670a98b5a61f51e49e8e18f421f6d2e5580cb1dacec87ce6`。[加载器](../scripts/recap/kernel.mjs) 先验证完整文件，再解出 SDK 和当前平台的内核。不执行安装脚本。可用 `--offline "离线包.zip"` 指定这份校验值相同的原始文件，同时关闭自动图标。日常使用无需另外下载。

旧版独立 Release 中的工作台可以生成互动年报和短片。以上一条命令生成全套素材的入口随主分支提供。

## 维护年报提示词

官网、模板广场和报告里的「我也做一份」沿用同一份默认文案。维护者修改 `site/pages-prompt.js` 后，运行 `node scripts/sync-annual-prompt.mjs --write` 更新 README、下载文本、离线阅读器和公开示例的复制区。`--check` 只核对，不写文件。更新提示词无需重新采集会话。
