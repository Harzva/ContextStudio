# 年度短片中的图标

2026 年 12 月 27 日 · ContextStudio 0.2.0-alpha.10

[看 harzva 的点亮动画](https://harzva.github.io/ContextStudio/#agents) · [查看固定来源、文件长度和 SHA-256](../packages/cli/lib/movie-artwork.mjs)

## 点亮和排名

工作台的「一键生成视频」和仓库的年报命令默认自动匹配。无需安装额外工具，也不需要先在电脑上找到各个应用。只点亮所选年份有输入的智能体，按输入次数进入排行榜。每次点亮和落地都有对应的音效。灰色位置表示该年在这份汇总中没有输入记录。分母 18 代表当前汇总格式能识别的智能体种类。即使没有图片，输入次数和排名也不受影响。模型排行按模型会话次数统计。

| 支持范围 | 自动匹配的名称 |
| --- | --- |
| 智能体，17 / 18 | Codex、Claude Code、Kimi Code、ChatGPT、WorkBuddy、Bot Studio、ZCode、Pi、CodeBuddy、OpenCode、Antigravity CLI、Antigravity IDE、Hermes、Grok、Cursor、Gemini CLI、Windsurf |
| 模型系列，7 / 10 | Claude、Gemini、DeepSeek、Grok、Kimi、Qwen、Hunyuan |
| 只显示名称与统计，可自选图标 | Copilot、GPT、GLM、Llama |

Grok 在两类榜单共用同一条记录。[Antigravity CLI](https://antigravity.google/docs/getting-started/?tab=cli) 与 [Antigravity IDE](https://antigravity.google/docs/overview/) 共用品牌图形，名称和次数各自独立。由此得到 23 个不同名称、22 个图片文件。仅写 Copilot 的条目没有区分厂商和产品，GPT、GLM、Llama 暂无已核对的对应图形。不会把模型当成聊天应用，也不会用公司标志或自制缩写填空。

## 获取、缓存和关闭

仅在准备生成带有待匹配排行的短片时，导出器会按固定图集补齐缓存。首次从四个公开来源读取约 318 KiB 的 PNG，按文件大小和 SHA-256 校验。目录和请求顺序不依赖使用了哪些工具。缓存命中时直接校验本机文件。请求不携带使用名单、统计、对话、图片文件名、Cookie 或工作台令牌。来源服务仍可看到常规网络信息，例如 IP 地址。导入的年报不能指定下载地址。

| 来源 | 图片和用途 |
| --- | --- |
| cdn.jsdelivr.net | 18 张来自 [Lobe Icons 2.13.0 社区图集](https://www.npmjs.com/package/@lobehub/icons-static-png/v/2.13.0)的图片，包括 Codex 的蓝色终端和 Claude Code 的像素图案。[许可](https://github.com/lobehub/lobe-icons/blob/141ca93e765a089fe445164614751e507d9b27b2/LICENSE) |
| api.github.com | [Kimi Code](https://github.com/MoonshotAI/kimi-code/blob/314062eb07d231196a7e93e3d96548b28b53c732/apps/desktop/build/icon.png) 与 [Bot Studio](https://github.com/Harzva/bot-studio/blob/f286b8b04d206f15bb30645b3037a55e53548d89/build/icon.png) 的公开仓库图标，各自固定到一个 Git 对象。 |
| zcode.z.ai | [ZCode](https://zcode.z.ai/) 的站点图标。 |
| is1-ssl.mzstatic.com | [ChatGPT 在 App Store 上的应用图标](https://apps.apple.com/us/app/chatgpt/id6448311069)。 |

缓存位于系统用户缓存目录下的 `ContextStudio/movie-icons-v1`。macOS 使用 `~/Library/Caches`，Windows 使用 `%LOCALAPPDATA%` 或用户目录下的 `AppData/Local`，Linux 使用 `$XDG_CACHE_HOME` 或 `~/.cache`。缓存只含按摘要命名的公共图片，不保存使用记录。缓存不可写时在内存处理。网络超时、断网或校验失败时，仍会完成短片，保留对应的名称与统计。

取消工作台的「自动匹配图标」，或运行 `contextstudio serve --no-auto-icons`、`node scripts/recap.mjs --local --year 2026 --no-auto-icons`。设置 `CONTEXTSTUDIO_NO_AUTO_ICONS=1` 也会禁用自动获取和自动缓存读取。命令行指定 `--offline ZIP` 时同样关闭。直接使用导出 API 需要显式传入 `autoIcons: true`。已导出的 HTML 不会联网，重新剪辑时只使用已嵌入和新选的图片。

## 公开分享与自选图片

安装包和源码不附带这组 PNG。公开成片使用图形指明统计对象，图集含社区作品，不能代表各厂商的官方认可。自动匹配后保存的个人 HTML 会包含出场图标的图片数据和[相关许可文本](../packages/cli/lib/motion/vendor/)，接收方可以提取其中图片。软件许可与品牌使用条件需分别核对。商标归各权利人所有。分享前请按用途核对来源和品牌规则，尤其注意商业宣传及允许他人再次编辑和分发的情况。

自选图标优先。打开「自定义短片 → 排行图标」可以单独隐藏或恢复自动匹配、换成有权分享的图片。移除某个排行后，重新生成的影片不再附上该排行独有的图标。已下载的原 HTML 保留生成时的内容。

选择「批量匹配」，按产品全名多选本机图片。例如 Gemini-CLI.png 与 Gemini.png 分属不同条目。扩展名可用 PNG、JPG、JPEG 或 WebP，单个文件最多 5 MB。文件名匹配只忽略大小写、空格、连字符与下划线。无法匹配、同名冲突和不在当前场景中的文件不会自动填入。请在应用前核对缩略图。文件名不能证明图片的来源或授权。

自选图标只有在勾选记住并应用后才会保存到本机，之后按产品名自动使用。点「移除」后再勾选并应用，可从本机记录中移除该图标。每次只更新当前榜单。离线 HTML 的自选图片只用于这次预览和导出。

## 旧版预览中的 24 枚图形

下表记录 2026 年 12 月 26 日对旧版预览所用原始文件的核对。核对范围是直接装入开源软件、离线包和可编辑示例，允许继续分发。这批文件与上面的公开下载清单不同。「未确认」表示没有从这些材料确认上述整套再分发范围。表中的使用限制只说明相关条款的要点，不能代替权利人许可或个案法律意见。

| 序号 | 预览中的图形 | 核对依据与决定 |
| ---: | --- | --- |
| 1 | Codex | [OpenAI 品牌规范](https://openai.com/brand/)要求使用获准的原版资产并保留留白。未确认桌面应用的单独图标可提取、转换后随工具再分发。 |
| 2 | ChatGPT | [OpenAI 产品标志规范](https://openai.com/brand/)同样约束 ChatGPT。未确认应用内图标的再分发许可。 |
| 3 | GPT 对应的 OpenAI Blossom | [OpenAI 使用条款](https://openai.com/brand/#terms)限制使用目的及改动。未确认网站图形可以作为模型标志打包供下游复用。 |
| 4 | Claude Code、Claude | [Anthropic 商标指南](https://www.anthropic.com/legal/trademark-guidelines)要求具体授权及事先批准材料。未取得该批准。 |
| 5 | Kimi Code、Kimi | [Kimi 标志使用条款](https://www.kimi.com/zh-cn/policies/logo-usage-terms)列明媒体报道、新闻宣传和非商业展示，未确认允许下游不限用途再分发。 |
| 6 | WorkBuddy | [WorkBuddy 服务协议](https://www.workbuddy.cn/document/term)和[腾讯云软件协议第 9 节](https://www.codebuddy.cn/agreement/)涉及知识产权保留。未取得单独应用图标的书面许可。 |
| 7 | CodeBuddy | [腾讯云代码助手协议第 9 节](https://www.codebuddy.cn/agreement/)对商业和非商业利用均有书面同意条件。未取得书面许可。 |
| 8 | 混元 Hunyuan | [混元官网](https://hunyuan.tencent.com/)及[腾讯知识产权声明](https://www.tencent.com/legal/html/zh-cn/property.html)未确认可把网站标志放入第三方软件供复用。 |
| 9 | Bot Studio | 核对了桌面应用 1.0.43 的应用图标来源。未获得独立的图标转授权或可随本项目分发的许可文本。 |
| 10 | ZCode | [ZCode 用户协议](https://zcode.z.ai/en/terms)限制未经授权获取、使用和修改产品内容。未确认网站图标的再分发许可。 |
| 11 | GLM 对应的 ChatGLM | [智谱清言协议](https://chatglm.cn/legal/agreement)及[智谱开放平台协议](https://docs.bigmodel.cn/cn/terms/user-agreement)未确认图标再分发权。平台协议另对品牌标识设有书面同意条件。 |
| 12 | Pi | [Pi 官网](https://pi.dev/)与[项目 MIT 许可](https://github.com/earendil-works/pi/blob/main/LICENSE)可核对代码来源。未确认官网图形及对应品牌权利适用相同授权。 |
| 13 | OpenCode | [品牌指南](https://opencode.ai/brand)提供素材和展示规范，保留商标及限制背书。未确认允许下游将文件用作通用图标包。 |
| 14 | Antigravity CLI、Antigravity IDE | [Google 产品图标指南](https://partnermarketinghub.withgoogle.com/brands/google/branding-guidelines/how-to-show-googles-brand/)列出申请渠道。未获得覆盖这两项的批准。 |
| 15 | Gemini CLI | [Google 产品图标指南](https://partnermarketinghub.withgoogle.com/brands/google/branding-guidelines/how-to-show-googles-brand/)与[产品网站](https://geminicli.com/)未确认网站图标可随工具再分发。 |
| 16 | Gemini | [Google 产品图标指南](https://partnermarketinghub.withgoogle.com/brands/google/branding-guidelines/how-to-show-googles-brand/)未确认桌面应用图标可提取和再打包。 |
| 17 | Hermes | [Hermes 文档](https://hermesagent.com/docs/)和[代码许可](https://github.com/NousResearch/hermes-agent/blob/main/LICENSE)未确认文档站触控图标及品牌权利适用相同授权。 |
| 18 | Grok | [Grok 品牌指南](https://x.ai/legal/brand-guidelines)允许特定的准确指称，保留给他人授权的权利。未确认应用商店图形可随项目转授。 |
| 19 | Cursor | [Cursor 品牌页](https://cursor.com/brand)提供标准资产及展示方案，未确认可从桌面应用提取图标作下游再分发。 |
| 20 | Windsurf | [Windsurf 品牌页](https://windsurf.com/brand)列出标志和展示说明，未确认离线安装包及后续再分发的许可。 |
| 21 | GitHub Copilot | [Octicons 的 MIT 许可](https://github.com/primer/octicons/blob/main/LICENSE)允许按条件复制和分发文件。[Copilot 品牌指南](https://brand.github.com/brand-identity/copilot)已停用单独的旧产品标志，本版不把旧图形用作现行官方标志。 |
| 22 | DeepSeek | [用户协议第 6.2 条](https://cdn.deepseek.com/policies/zh-CN/deepseek-terms-of-use.html)明确涉及商标和公司徽标。未取得相关许可。 |
| 23 | Qwen | [Qwen 条款](https://qwen.ai/termsservice)保留图标和标志权利，限制未经授权的复制、修改、使用和发布。 |
| 24 | Llama | [Meta Llama 官方组织](https://github.com/meta-llama)头像与[模型许可](https://github.com/meta-llama/llama-models/blob/main/models/llama3_1/LICENSE)是不同对象。未确认组织头像的再分发权。 |

## 新增图形的发布检查

- 对照原始文件、版本、权利人、许可文本及用途，分别检查软件再分发、商标、转换、署名和允许用户导出分享的范围。保留对应批准记录。
- 复核代码树、实际 npm 压缩包、离线包、示例 HTML 和视频。测试使用合成记录。公开示例只使用已获准的 harzva 汇总和展示素材。检查个人目录、原始记录、密钥和未用图标均未进入发布文件。
- 在禁用外部网络的浏览器里核对缺图时的纯文字排行、批量匹配及自选图标、撤销、取消编辑、未选场景、离线重剪和最终成片。
