# 多台电脑，合成一份年报

[复制带多机参数的年报提示词](https://harzva.github.io/ContextStudio/#devices) · [看五台电脑的对比](https://harzva.github.io/ContextStudio/harzva/2026/index.html#devices) · [把成品放到自己的 GitHub Pages](PAGES.md)

一台电脑先建组，其他电脑拿到**同一份私人文件夹**后再加入。每次加入都会生成一份新的汇总和独立设备页。比如上午用 Mac 写代码，晚上换 Windows 继续，同一天只算一个活跃日。

助手每次先展示本地汇总，做完再问要不要发布到你自己的 GitHub Pages。设备还没收齐时直接回答「不发布」。最后一次汇总好，再答「要」。不必为每台电脑单独建仓库。

## 我已经做了一半

| 手头有什么 | 现在做什么 |
| --- | --- |
| 一个或多个成品目录 | 先用 `node scripts/resume.mjs --year 2026` 盘点下载目录。成品放在别处就加 `--dir "成品目录"` |
| 一份 `report.html` 或现成视频 | [直接打包为个人站点](PAGES.md)，不必为换署名、换皮肤、关联仓库而重扫 |
| 各机同步过的私人文件夹 | 跳到[只做汇总](#只做汇总) |
| 只有几份网页、链接或 MP4，想精确去重 | 这些成品没有逐条比对标识。各台首次加入多机组时要重新读一次该机的原始记录，保留已有网页和视频 |

## 第一步，在第一台电脑上

用最新 [ContextStudio](https://github.com/Harzva/ContextStudio) 的完整源码，在仓库根目录打开终端，需要 Node.js 22.13 或更高版本。下面的 `"$HOME/ContextStudio-sync"` 适用于 macOS、Linux 和 Windows PowerShell。路径可换成自己的私人目录，请放在代码仓库和公开网站之外。

```sh
node scripts/recap.mjs --local --devices "$HOME/ContextStudio-sync" --year 2026 --device "书房 Mac"
```

第一次会在父目录里新建 **`ContextStudio-private-2026`**，其中的 `group.key` 决定本组年份、统计时区和比对密钥。`device-*.csdevice` 是各机的统计包。把**整个子文件夹**带到自己的下一台电脑，保留文件名和目录层级。可以用自己的 U 盘或非公开同步目录，ContextStudio 不会代你联网找电脑。

## 第二步，在下一台电脑上

先等文件夹同步完成，确认父目录下有 `ContextStudio-private-2026/group.key`。不要打开、粘贴或分享这个文件。其他电脑也准备好相同版本的源码和 Node.js，再运行同一条命令，换一个显示名。

```sh
node scripts/recap.mjs --local --devices "$HOME/ContextStudio-sync" --year 2026 --device "客厅 Windows"
```

两台电脑的父目录路径可以不同。命令的 `--devices` 推荐指向**父目录**。直接选中 `ContextStudio-private-2026` 也会沿用这一组，不会多建一层。第三台起重复这一步。顺序操作，每次先同步再写入，避免两台电脑同时离线初始化或产生冲突副本。

用 `--local` 才会读取当前电脑的 14 类受支持记录，可加 `--sources codex,kimi` 限定来源。多机不接收 `--source` 或 `--metadata`。设备名可省略，默认使用 Mac、Windows 或 Linux，重名自动加序号。可把型号写进 `--device`。工具不会把系统用户名、主机名、硬件序列号当成展示名。

同一系统用户再次采集会更新自己的设备包，保持页面文件名。电脑的随机本地标记保存在当前用户目录下 `.contextstudio-devices/local.key`，**不要把它同步给另一台电脑**。换用户、重装系统或删除标记后，可能被识别为新设备。请先核对原设备和旧包，再决定是否把旧包移到安全备份目录。

## 只做汇总

在拿到全套设备包的任意一台电脑上，去掉 `--local`。没有安装过这些智能体也能汇总，不会补读本机历史。

```sh
node scripts/recap.mjs --devices "$HOME/ContextStudio-sync" --year 2026 --name River --theme toybox
```

默认只生成网页。打开新成品目录的 `site/index.html`，点月份和「活跃天数」对比，也可以点设备名看它的独立页面。`report.html` 是便于单独带走的合计年报。

需要**合计数据的视频、四张图和三份文案**，在汇总命令末尾加 `--format all`。仅视频用 `--format motion`。电脑需有近期 Chrome 或 Edge，完全离线时加 `--no-auto-icons`。已经有想保留的视频就不用重做。单机原来的 `--local` 仍默认生成完整一套。

### 用已安装的离线 CLI

离线套件中的 `contextstudio report` 也支持同一目录和设备包，不依赖源码里的脚本。下列两条分别演示采集并汇总、仅汇总。在 CLI 所在项目目录运行，`--out` 指定成品父目录，默认是下载目录。结果 JSON 里的 `output` 是相对父目录的网页入口。离线工具也能用 `contextstudio xiaomoshu` 选择单机、汇总或全部，生成可选附片的[小模书公开目录](XIAOMOSHU.md)。图片、文案、短片制作和完整的个人站导出使用上面的源码命令。

```sh
contextstudio report --local --devices "$HOME/ContextStudio-sync" --year 2026 --device "书房 Mac"
contextstudio report --devices "$HOME/ContextStudio-sync" --year 2026 --name River
```

## 一个站点就够了

```sh
node scripts/pages.mjs --devices "$HOME/ContextStudio-sync" --year 2026 --alias River
```

这一步只读私人包，不扫对话。在新建的公开目录中，`index.html` 是汇总，`device-*.html` 是独立页面。只发布这组文件和 `.nojekyll`。设备显示名、系统类型和作息会随网页公开。Token、字数与短语榜默认不公开，按需加 `--include-usage`、`--include-trends`。已有视频另加 `--video "成片.mp4"`，先查看原片和元数据。网站只要一个仓库，同一份已核实的个人站点可以原地更新。见[发布步骤](PAGES.md)。

## 怎么去重

- 年份与日期按本组第一台电脑的时区计算，跨时区汇总也沿用这个日历。先按智能体与会话识别，再按原生消息编号识别输入。读取器没有提供消息编号时，比较同一会话中的时间和内容指纹。不同会话说了相同的话会分别统计，缺少原始稳定编号的副本可能无法匹配。
- 同一会话在两台设备上只有一部分重合时，合并两边不同的输入，再计算对话数、逐日活跃、首条和追问的长度分布。去重前各机输入之和减去重复条数，应等于汇总输入。日期取并集，单机活跃日不能直接相加。
- 同一会话重复记录的年 Token 取较大的有效读数，不把两份快照相加。只记可核验的用量。若各副本只有不同片段，这个数可能偏低。示例里的 GitHub 活动另算，不会加入对话。
- 多机包保留时间、计数、字数、固定词表命中、会话与输入的组内标识、用量。原话、路径、项目名不进入包。包和密钥放在一起，能拿到整个目录的人就能读取这些统计。不要发到 GitHub、聊天群或公开网盘。

## 有问题时

| 现象 | 检查方法 |
| --- | --- |
| 汇总只显示一台 | 核对年份和父目录，检查其他电脑的包是否已同步。单机报告无法补出缺少的记录 |
| 密钥不匹配或文件损坏 | 从同一份可信备份恢复整个文件夹。各自建过组时，保留原件，挑一份主目录，其他电脑在这份目录下重新采集 |
| 本次扫描缺少旧记录 | 先恢复账号、来源或归档。工具保留旧包。确实想缩小范围时，把对应旧包移到私有备份目录再采集 |
| 同一台电脑显示两次 | 核对本机标记与设备名。重新安装前后的设备包可能是两个来源。确认后把不再使用的包移出本组 |
| 有写入锁 | 等另一台完成并同步。只有确定所有采集都已退出且没有写入时，才处理异常退出留下的 `.writing` 文件 |
| 文件太大 | 每组最多 32 台，每台统计包不超过 64 MiB，合计不超过 256 MiB。可先在独立私人目录里用 `--sources` 分组排查 |
