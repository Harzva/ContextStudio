# 在微信里看 AI 年报

[在官网切换六份年报、看实测图](https://harzva.github.io/ContextStudio/#xiaomoshu) · [打开正式版小程序码](../site/art/xiaomoshu/discover.jpg)

微信搜 **小模书**，或扫码打开微信正式版的「发现」页。多机切换、视频播放和新版制作入口目前仅在 **1.5.0 体验版** 开放。体验成员从「发现」进「年度报告分享广场」，找到 harzva，点「开始阅读」或「看视频」。下图来自微信开发者工具。

[看 harzva 的五机网页版](https://harzva.github.io/ContextStudio/harzva/2026/) · [复制年报提示词](../README.md#做一份自己的) · [返回首页](../README.md)

## 做自己的年报

把首页的提示词发给电脑上的 Codex 或 Claude Code。做过的接着用，缺什么补什么。预览满意后，回复时说清想在小模书展示哪几份、是否带上选定的短片。只想自己看，回答「不发布」就行。

**有五台电脑，就有六份可以选。** 想分享整体情况，只勾「多机汇总」就够了。想对比两台电脑，也可以只挑这两台。在同一幕点设备名，就能来回对比。在同一组里改署名或设备简称，原先的链接还能打开同一份年报。

<p align="center"><a href="xiaomoshu/create.png"><img width="42%" src="xiaomoshu/create.png" alt="复制提示词，或打开已有年报"></a> <a href="xiaomoshu/choose.png"><img width="42%" src="xiaomoshu/choose.png" alt="勾选多机汇总和五份分机，预览展示范围"></a></p>

「多机汇总」保留全部设备去重后的统计。取消一台分机的勾选，会隐藏这台的独立页面，它对汇总的贡献仍在。要完全排除一台电脑，先用剩下的设备包重新汇总。

## 点「开始阅读」还是「看视频」？

想查某个月，选「开始阅读」。harzva 在 Linux 上输入最多的是 4 月，在联想电脑上却是 12 月。读到月度图时换台电脑，就能看出差别。

想看日历一天天亮起来，选「看视频」。小模书直接播放作者放在 GitHub Pages 上的 MP4。点「打开声音」听配乐和音效，点「读互动年报」回去看数字。

<p align="center"><a href="xiaomoshu/month.png"><img width="42%" src="xiaomoshu/month.png" alt="互动年报按月查看 linux-4090，4 月 3,575 条输入"></a> <a href="xiaomoshu/calendar.png"><img width="42%" src="xiaomoshu/calendar.png" alt="微信原生播放器中暂停在第 30 秒，日历逐日点亮"></a></p>

这里演示了两份不同日期的成品。左图来自 12 月 28 日五机年报，右图来自 12 月 26 日短片。改了年报里的简称或隐藏了某台电脑，**视频里的内容不会跟着变**。分享前看一遍成片，确认画面、声音和文件信息都可以公开。

## 发给朋友时，选哪一版

| 你想分享的内容 | 适合的形式 |
| --- | --- |
| 朋友想知道哪台电脑用得最多 | 小模书里选一台转发。对方从这台打开，还能切到你公开的其他设备 |
| 想仔细看每个月的变化 | [互动网页](https://harzva.github.io/ContextStudio/harzva/2026/index.html#devices)，可以按月对比 |
| 想发朋友圈或群聊 | [四张分享图](../README.md#四张分享图)，挑一张直接发 |
| 想听日历动起来的声音 | [竖屏短片](https://harzva.github.io/ContextStudio/#video)，打开声音看 |

## 用离线包导出

使用 [GitHub Release 的离线包](https://github.com/Harzva/ContextStudio/releases/tag/v0.2.0-alpha.16) 时，按 [安装说明](../README.md#install-offline-alpha) 安装。进入安装目录，运行下面的命令。需要 Node.js 22.13 或更新版本。已有仓库源码也可以把开头的 `npx --offline --no-install contextstudio xiaomoshu` 换成 `node scripts/xiaomoshu.mjs`，其余参数相同。

```sh
# 查看用法。只读本机文件，不用登录
npx --offline --no-install contextstudio xiaomoshu --help

# 已有 2026 多机年报，先看有哪些设备。传生成的 site 目录
npx --offline --no-install contextstudio xiaomoshu --site ./my-2026/site --list

# 只做汇总预览。把 river/ai-2026 换成自己的 GitHub 用户名和仓库名
npx --offline --no-install contextstudio xiaomoshu --site ./my-2026/site --id all --repo river/ai-2026

# 单机年报也能独立预览
npx --offline --no-install contextstudio xiaomoshu --report ./my-2026/report.html --repo river/ai-2026
```

命令会显示新目录的位置。打开其中的 `index.html` 检查署名和数字。要展示全部可把 `--id all` 换成 `--all`。只有明确选择加入小模书时才加 `--listed`，才会生成 `xiaomoshu.json`。如要同时公开选定的原片，再加 `--video "./annual.mp4"`。工具只准备文件，发布和核验收录是后续步骤。以前公开过的内容不会自动撤回。

## 给制作工具的操作说明

<details>
<summary>展开本地打包、验证和收录流程</summary>

这里是 ContextStudio 的本地导出工具。小程序及其服务端独立发布。生成文件不代表微信端已收录，多机声明需要支持第 2 版格式的小模书服务。不要把本机验证写成线上成功。

1. 先按 [README](../README.md#做一份自己的) 盘点已有年报。核对年份、作者、设备和统计。只从 [ContextStudio 多机年报](MULTI-DEVICE.md) 的同一次导出取汇总和分机。只有视频时沿用[视频页流程](PAGES.md)，不从画面推算统计。
2. 给作者看本机预览。一次列清是否发布到本人的 GitHub Pages、是否加入小模书广场、展示哪些年报、是否同时公开一部指定的 MP4。未确认就停在本机。只选网页时不生成公开声明。不要让作者手填仓库参数、主题或 JSON。
3. 同意后，核对本人账号和已有年报站点。所有设备共用一个项目仓库。优先沿用原网址，首次建站按 [Pages 指南](PAGES.md) 处理。下列仓库和目录由助手换成作者本人的实际路径。不要把源码仓库的示例目录当作作者的年报。只在加入小模书时加 `--listed`。

```sh
# 让助手核对年报 ID 和显示名，作者不需要手填
node scripts/xiaomoshu.mjs --site ./my-2026/site --list

# 只有原名时可以按名称选择。这里展示汇总和两台电脑
node scripts/xiaomoshu.mjs --repo river/ai-2026 --site ./my-2026/site --show 多机汇总 --show "Mac mini" --show linux-4090 --listed

# 作者选择了全部
node scripts/xiaomoshu.mjs --repo river/ai-2026 --site ./my-2026/site --all --listed

# 只有一份普通的 2026 年报
node scripts/xiaomoshu.mjs --repo river/ai-2026 --report ./my-2026/report.html --listed

# 作者同意同时公开选定的成片，已有视频直接复用
node scripts/xiaomoshu.mjs --repo river/ai-2026 --site ./my-2026/site --all --video "./my-2026/annual.mp4" --listed
```

**视频由作者选。** 只有明确指定 `--video` 才会复制本机 MP4（最多 90 MiB，原样保留元数据），生成 `film.html` 和 `year.mp4`。仅指定 `--listed` 不会附上视频。再次更新也要明确选择。未选择时不要把旧视频复制进新目录。若以前已发布，须单独核对旧链接和仓库历史。只有视频、没有统计时可以按 [Pages 指南](PAGES.md) 发布独立播放页，不推算年报数字。

**改名时保留原 ID。** 小模书复制的范围带有年报 ID 和显示名。助手先用 `--list` 核对同一份年报，再用 `--id all --id "年报ID=工作电脑"` 选择汇总和分机，换成实际 ID。只传 `--id 年报ID` 会沿用已有简称。新简称只改变展示文字。同一公开仓库和发布目录里，对应的页面文件名和分享参数保持不变。作者想改公开署名时用 `--alias "小河"`，仓库归属仍以 GitHub 为准。

ID 取自这组年报的年份和原有页面标识，不取电脑名称、硬件序列号、输入量或列表顺序。旧版多机网页可从导航里的原页面标识恢复 ID。只有名称时用 `--show` 精确匹配唯一原名。重名、ID 不符或无法确认来源时停止，不按相似名称猜测。重建私人分组或丢失本机标识可能会生成新的 ID。汇总始终在同一仓库和年份内识别。

4. 每次创建全新目录。逐个打开输出页，核对署名、分机、输入、对话和活跃日。脚本只读取内嵌统计，不执行原 HTML，也不复制原站。未选分机不会写入新目录。汇总始终来自原多机年报。当前一次可选 1 至 12 份。只选分机时没有总成绩。声明包含公开署名、所选名称、日期分布、工具和会话计数，默认不含原话、路径、工程名、Token 或视频。
5. 只把核对过的新目录发布到本人同意的 Pages 来源。不要上传整棵原目录、私有设备包、旧站里的未选页面或历史日志。更新已有站点时先核对旧文件，说明旧链接和历史版本是否还会公开。不要覆盖无关内容。若旧声明在默认分支根目录，该文件优先于 Pages 根目录，更新时需保持一致。
6. 作者选择加入广场时，在该仓库的既有主题中补上 `contextstudio-yearbook`，保留其他主题。核对公开网页、`xiaomoshu.json` 和真实收录状态。作者无需另建仓库。主题检索有延迟，未确认收录时只回报已验证的部分。

### 小模书从哪里取数据

作者选择加入广场后，助手才准备 `xiaomoshu.json`。小模书服务端优先读已核验仓库默认分支根目录的声明，必要时尝试该项目的 Pages 根目录。它核对仓库、年份、版本和统计，向小程序提供汇总。图表由小程序根据数字绘制。harzva 的六份示例来自事先提取的公开统计，随 1.5.0 体验版提供。

视频另外处理。作者同意附片时，声明里只有固定文件名 `"video":"year.mp4"`。点播放时才从对应项目的 GitHub Pages 读取视频，不接受自填的第三方播放地址。官方示例直接使用本站已公开的样片。开发者工具验证不等同于真机或正式版审核结果。

更新时用同一仓库和更高版本号，默认采用当前毫秒时间。撤回时执行 `node scripts/xiaomoshu.mjs --repo river/ai-2026 --withdraw`，只替换之前的声明文件，再核验收录状态。撤回不删除 Pages 里的网页、Git 历史或已经转发的内容。

</details>
