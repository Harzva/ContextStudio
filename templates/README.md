# 提交一款年报模板

[打开模板广场](https://harzva.github.io/ContextStudio/templates.html) · [阅读模板规划](../docs/TEMPLATES.md) · [看一份写好的提案](example.md) · [把个人年报放进广场](../gallery/README.md)

给大家换一套排版，投**网页皮肤**。想让某个数字换一种出场方式，投**视频分镜**。为年历、海报和平台封面设计新构图，投**图片版式**，附上比例和安全裁切范围。只想晒自己的作品，走[分享广场](../gallery/README.md)。

## 最小的一次投稿

1. 在自己的 fork 里从最新 `main` 建一个分支。给设计取一个简短的英文编号，可用小写字母、数字和连字符，例如 `paper-calendar`。
2. 新建 `templates/proposals/paper-calendar/README.md`。复制[示例](example.md)，换成你的构思。写清楚读哪个数字、如何呈现、缺数据怎么办。最好附一张原创预览，使用同目录的相对链接。没有图也能先讨论。
3. 使用虚拟数据测试，图里标明「演示数据」。列出图标、字体、照片及声音的来源和可用范围。没有分发许可的素材请留在自己电脑上。
4. 查看 `git diff --cached --stat`，确保只有这个目录。向 [Harzva/ContextStudio 的 main](https://github.com/Harzva/ContextStudio/compare) 发 PR，按[模板清单](../.github/PULL_REQUEST_TEMPLATE/template.md)说明。

首轮只收设计说明和静态预览。审核过的设计会进入提案目录。维护者完成代码集成、离线检查和浏览器测试后，才能在官网选择。仓库不会运行提案目录里的脚本。

## 复制给 Codex 或 Claude Code

~~~text
帮我向 https://github.com/Harzva/ContextStudio 提交一款年报模板。
读 main 上的 templates/README.md 和 templates/example.md。我想做一款「撕页日历」，让一页代表一个有输入的日子。
先给我看一个月的预览。用明确标注的虚拟数据，包括空日期、闰日和只有一天的情况，不读我电脑上的对话。
写明要做网页皮肤、视频分镜或图片版式，说明数据字段、交互或节奏、缺数据的表现、减弱动效方案、素材来源和授权。
只准备 templates/proposals/paper-calendar/ 下的 README.md 和原创静态预览，链接用相对路径。
先展示文件清单和预览。确认投稿后，从我的 fork 向上游 main 提 PR，把链接给我。
~~~

## 维护者如何验收

| 交付 | 接入位置 | 检查 |
| --- | --- | --- |
| 网页皮肤 | [阅读器适配](../packages/cli/lib/wrapped-bridge.mjs)、[样式](../packages/cli/web/annual-reader.css)、[首页](../site/main.js) 和 `site/skins/` | 对照同一数据，切换样式不改变统计。测 320px 手机、宽屏、键盘、减少动画和断网打开。 |
| 视频分镜 | [片段计划](../packages/cli/web/movie-plan.js)、[场景](../packages/cli/lib/motion/scenes.js)、[声音](../packages/cli/lib/motion/sound.js) | 检查第一帧和结尾，试听配乐与只留音效，核对导出时长、字幕和缺数据时的跳过逻辑。 |
| 图片版式 | [导出版式](../scripts/recap/cards.mjs) | 核对 PNG 与 SVG、长署名、缺数据和平台裁切。B 站需看 4∶3 与 16∶9 两种效果。 |

改代码时在单独的分支集成，保持上游固定版本可复现。新增皮肤要同步注册可选 ID、CLI、预览图、名称和搜索词。验证模板切换、现有导出和分享广场都能使用。

~~~sh
node --test tests/recap.test.mjs tests/gallery.test.mjs tests/annual-movie.test.mjs tests/wrapped-bridge.test.mjs
node scripts/refresh-public-report.mjs --check
node scripts/gallery.mjs --check
~~~

视频导出实测还需要 Chrome、Playwright、FFmpeg 和可用的本机内核。准备好开发环境后运行 `node scripts/smoke-movie.mjs`。
