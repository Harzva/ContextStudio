# harzva 的 2026 多机年报

[打开汇总](https://harzva.github.io/ContextStudio/harzva/2026/) · [按月对比](https://harzva.github.io/ContextStudio/harzva/2026/index.html#devices) · [看提示词长度](https://harzva.github.io/ContextStudio/harzva/2026/index.html#prompts) · [查 Token 口径](https://harzva.github.io/ContextStudio/harzva/2026/index.html#usage)

| 设备 | 机型或配置 | 输入 | 对话 | 活跃日 |
| --- | --- | ---: | ---: | ---: |
| [Mac mini](https://harzva.github.io/ContextStudio/harzva/2026/mac-mini.html) | M4 | 8,050 | 1,380 | 137 |
| [win-联想](https://harzva.github.io/ContextStudio/harzva/2026/win-lenovo.html) | Lenovo 82JQ | 514 | 427 | 29 |
| [linux-4090](https://harzva.github.io/ContextStudio/harzva/2026/linux-4090.html) | RTX 4090 | 9,914 | 655 | 142 |
| [Mac Studio](https://harzva.github.io/ContextStudio/harzva/2026/mac-studio.html) | M1 Max | 17,383 | 4,572 | 113 |
| [harzva](https://harzva.github.io/ContextStudio/harzva/2026/harzva.html) | HONOR HYM-WXX · GTX 1650 | 622 | 85 | 48 |
| **五机汇总** | | **36,483** | **7,119** | **298** |

两台 Windows 电脑都用 Ryzen 7 5800H。win-联想 配备 RTX 3060 Laptop，名为 harzva 的荣耀笔记本配备 GTX 1650。后者的 48 个活跃日中，47 天也用过别的设备。只有 5 月 25 日是它单独补上的。

可在制造商页面核对 [Mac mini](https://support.apple.com/zh-cn/102852)、[Mac Studio](https://support.apple.com/zh-cn/102231) 与 [Lenovo 82JQ](https://pcsupport.lenovo.com/us/en/products/laptops-and-netbooks/legion-series/legion-5-pro-16ach6h/82jq) 的机型。linux-4090 的记录来自 Linux 服务器，已从设备清单核对显卡型号。公开署名统一为 harzva。

## 哪些日期有记录

按北京时间统计。12 月 28 日 14:18 截止。linux-4090 的智能体备份完成于 12 月 15 日，9 份归档都与校验清单相符。备份日期和最后一次发消息的日期可能不同。单机页在设备型号下标明首末输入日期，空白日期只表示没有可读记录。

12 月 26 日的[互动年报](https://harzva.github.io/ContextStudio/report.html?theme=toybox)与短片是早期快照。本次从头重读可用的设备记录，不把旧版汇总再加进去。GitHub 公开活动采用 UTC，见[单独的年报](https://harzva.github.io/ContextStudio/harzva/2026/github.html)。

## 可以把几台电脑的网页加起来吗？

只凭网页无法识别在不同电脑上同步的对话。这个案例在生成公开页面前，先比对同一批设备上的记录。

1. 在各设备或归档盘所在电脑上处理记录。保留原始时间，用同一套临时密钥为会话和输入产生仅本次可比的标识。只在私有工作区做比对。
2. 按智能体、会话和原生消息编号识别同一条。缺少编号时，比较会话、原始发送时间和正文指纹。补读旧格式时，551 条已出现过的 Kimi Code 记录只计一次。GTX 1650 上的 WorkBuddy 在本机先去掉了 12 条重复记录，保留 216 条。不同会话或不同消息编号的记录分别保留。Mac Studio 上有 68 组、共 183 条记录的时间与正文相同，但会话或编号不同。这些可能包括复用历史的分支。统计单位是输入记录，不能还原按下发送键的次数。
3. 本批跨设备发现 0 场重复会话、0 条重复输入。按日取并集后，469 个分机活跃日合成 298 天，有 140 天用过多台设备。
4. 26 条输入缺少单独时间，按本年度内会话的开始时间归日。34,168 条可以计算正文长度。长度图不收空输入及无法计字的记录，也无法单独证明模型能力变化。
5. 有 2,116 场对话记录模型用量，其中 2,042 场能把输入、输出和缓存分开。相同会话重复出现时取较大的已记录年用量。缺少用量记录的会话不估算，不推算金额。

只统计本版支持且能识别的用户输入。归档中另有 Cursor 对话，缺乏可核实的逐条发送时间。Qwen Code、OpenClaw 等其他格式不在本次原生采集范围内。这些都没计入合计。

## 每台电脑都要单独建仓库吗？

不用。这五台电脑共用 ContextStudio 一个仓库。2026 年的公开文件都放在 `site/harzva/2026/` 下，`index.html` 是汇总页，`github.html` 单列 GitHub 活动。已有数据的设备各占一个 HTML 文件，例如 win-联想 用 `win-lenovo.html`，linux-4090 用 `linux-4090.html`。名为 harzva 的 Windows 电脑对应 `harzva.html`。

给朋友分享某一台，发对应的网页链接就够了。准备自建站点时，可以按「公开昵称 / 年份 / 设备」整理文件。只发布核对过的页面，不要把各机采集目录放进仓库。

## 分享一份

打开某台电脑的年报，点「复制年报链接」，链接会保留机型与当前皮肤。汇总、每台电脑和 GitHub 的网页也都能单独保存为 HTML，离线打开。公开页面只带统计和图表，不含原话、项目路径、用户目录、序列号或临时比对标识。

现在可以用[通用的多机采集和汇总命令](MULTI-DEVICE.md)做自己的版本。上表是较早独立核对过的实测快照。通用版本使用自己的原始记录和设备组，直接导入这几张网页无法复原私有比对信息。准备发布时参考[个人 GitHub Pages 指南](PAGES.md)。
