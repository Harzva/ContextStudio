# 把我的 AI 年报放到自己的 GitHub Pages

[选择仓库和公开内容，复制提示词](https://harzva.github.io/ContextStudio/#pages) · [先挑皮肤](https://harzva.github.io/ContextStudio/templates.html#report) · [改投分享广场](../gallery/README.md)

已经生成过 `report.html` 就直接用。可以改署名、换皮肤，不需要重新读取会话。脚本在本机生成一份适合公开的网页。建仓库、推送和开启 Pages 由你或你授权的助手完成。

| 想做什么 | 仓库 | 发布来源 | 常见地址 |
| --- | --- | --- | --- |
| 留一个 Fork，今后可以同步上游 | 你的 `ContextStudio` | 自己的 `gh-pages` 分支根目录 | `https://your-name.github.io/ContextStudio/` |
| 只放自己的成品 | 另建 `ai-2026` | `main` 分支根目录 | `https://your-name.github.io/ai-2026/` |
| 在 ContextStudio 官网展示作品 | [分享广场](../gallery/README.md) | 投稿一份汇总 JSON | 合并后统一托管 |

前两种都不用给上游发 PR。如果已有个人主页，项目站照样放在仓库名对应的子目录。以 GitHub Pages 实际显示的地址为准。

## 复制给本机的 Codex 或 Claude Code

~~~text
帮我把自己的 2026 AI 年报接着做到 GitHub Pages。先查已有成品和本人的年报仓库，不要推倒重做。
从 https://github.com/Harzva/ContextStudio 获取最新 main，按 docs/PAGES.md 操作。用 Node.js 22.13+ 在根目录先运行 node scripts/resume.mjs --year 2026，也核对我提供的目录。
已有 report.html 就直接换署名和皮肤。已有多机包就用 --devices 导出。不需要为建仓库重扫对话。
已有视频请保留。只有视频也可以先在本机做播放页。只有 motion.html 就先从它导出。不要从视频猜统计。
只在没有可用成品、需要年报时用 --local --format report 补做网页。不要用仓库样例。
核对当前 GitHub 登录，用我指定的昵称或我的登录名。先预览并列出要公开的文件，视频只在我选定后公开。
已有自己的年报站点，沿用原仓库、发布分支和地址。没有才 Fork 默认分支到本人账号，已有同源 Fork 就复用。首次从独立 gh-pages 分支根目录发布。
多台电脑共用一个仓库。只提交本次公开目录里的文件。不要强推，不改上游，不上传日志、私有设备包、密钥、原始年报或工作目录。
等 Pages 构建成功，实测首页、各设备链接和选定的成片，再告诉我仓库及公开地址。
~~~

## 接着已有的作品做

先运行 `node scripts/resume.mjs --year 2026`。它只查看下载目录中符合命名规则的成品。放在别处就加 `--dir "成品目录或输出父目录"`。不会登录 GitHub、扫描原话或改动原件。请核对年份、署名、总数及成片，多个候选不要自动拼接。文件名不能证明归属。

1. 已有网页，只换署名、换皮肤或关联仓库，直接用 `--report`。
2. 已有 MP4 或 WebM，可以只做视频页，也能和互动年报一起分享。只有 `motion.html` 时可在桌面版 Chrome 或 Edge 中用原有分镜导出视频。alpha.6 到 alpha.12 的旧版短片也可以接着导出。盘点时只读数据，不运行文件里的脚本。确认来源后再打开自己的原文件。网页与视频的统计范围由发布者核对。不能从视频反推对话记录。
3. 已经同步[多机私人文件夹](MULTI-DEVICE.md)，用 `--devices` 合并已有包。网页只有合计数时，也可以单发一份合计年报。只有多机站点时，先逐页核对归属与公开范围，不要把未知网页直接当作可发布的模板。
4. 已有自己的年报仓库或网址，先看远端指向、仓库所有者、Pages 来源和已有内容。只要是同一个站点，沿用原地址。不要因为本地文件还没关联仓库就重做统计或建立第二个仓库。多个候选时先分清楚。不要复制仓库里的演示文件冒充自己的成品。

## 手动打包

用 Node.js 22.13 或更新版本，在主分支根目录运行。下面的名字和文件路径都换成自己的。

~~~sh
node scripts/pages.mjs --report "./my-recap/report.html" --alias "River Song" --theme toybox
~~~

已有成片、没有网页，可以直接做视频播放页，或把下面任一条命令中的 `--video` 加到网页命令。多机的 `--devices` 指向包含 `ContextStudio-private-2026` 的父目录。

~~~sh
node scripts/pages.mjs --year 2026 --video "./annual.mp4" --alias River
node scripts/pages.mjs --report "./report.html" --video "./annual.mp4" --alias River
node scripts/pages.mjs --devices "$HOME/ContextStudio-sync" --year 2026 --alias River
~~~

**视频按原文件复制**，目前支持单个不超过 90 MiB 的 MP4 或 WebM。网页的隐私选项不会遮住视频里的工程名、字幕、照片，也不会移除声音或文件元数据。请先实际播放确认。若不想分享视频，只导出网页即可。

| 选项 | 仅发布本次新目录里的这些文件 |
| --- | --- |
| 单机网页 | `index.html`、`report.html`、`.nojekyll` |
| 仅视频 | `index.html`、`year.mp4` 或 `year.webm`、`.nojekyll` |
| 多机网页 | `index.html`、对应设备的 `device-*.html`、`.nojekyll` |
| 网页加视频 | 在网页文件的基础上加 `year.mp4` 或 `year.webm`，多机再加 `film.html` |

多机站点会公开你选的设备昵称和系统类别。**不需要每台电脑建仓库**。一份汇总与所有分机页使用相对链接，放在同一个目录即可。不要发布 `ContextStudio-private-年份`、`group.key`、`*.csdevice`、个人配置、原始视频文件夹或日志。

手头没有可用成品且需要年报时，才用 `node scripts/recap.mjs --local --year 2026 --theme toybox --format report --hide-projects` 生成自己的，再选终端里刚给出的文件。单机网页导入只支持逐日、时段、会话、智能体汇总完整的单年报告。旧报告缺少用量时不会自动补扫。

| 项目 | 默认公开 | 可以选加 |
| --- | --- | --- |
| 网站 | 署名、年份、默认皮肤、其余五款皮肤的切换 | `--theme celadon` 等可换默认皮肤 |
| 活动 | 逐日输入、24 小时分布、对话轮数、最长对话、按工具汇总与估算条数 | 无 |
| 模型用量 | 关闭 | `--include-usage` 公开已有总数、有记录的场次，分项能核对时也显示缓存和输入输出 |
| 输入习惯 | 关闭 | `--include-trends` 公开每月字数分布、固定词表的命中条数和短语榜，有数据才展示 |

这两个开关互相独立，可以同时加。只会输出白名单汇总。不会把旧 HTML 的脚本、项目、智能体标识图、对话原文、会话编号、工作目录或日志带到新页面。公开昵称建议用 1 到 39 位英文和数字，至少一个英文字母，词间可有空格或连字符。敏感格式和部分系统名称不能使用。不要把令牌当署名。

## 发布前三步

1. 运行结果在一个新建的 `ContextStudio-pages-年份-随机串` 文件夹。打开里面的 `index.html`，检查署名、统计和切换皮肤的效果。有现成成品不会改写原文件。
2. 准备自己的仓库。选 [Fork](https://github.com/Harzva/ContextStudio/fork) 时只复制默认分支，保留 `main` 用于同步源码。**不要直接以 Fork 的 `main`、`site/` 或上游 `gh-pages` 作为个人站点**，里面是项目和作者的样例。
3. 用一个全新的空目录作为个人发布工作区。按上表仅复制生成的公开文件。下例以单机网页为例，视频或多机站点请换成自己核对过的文件清单。只在这个目录初始化发布分支，在首次推送前检查目标仓库和待提交清单。如果是个人 Fork 的首次发布，可参考下方命令。已有同名分支时不要强推。

~~~sh
git init -b gh-pages
git remote add origin https://github.com/your-name/ContextStudio.git
git add -- .nojekyll index.html report.html
git diff --cached --name-only
git remote get-url origin
~~~

核对 `your-name` 已替换为自己的账号，确认公开文件清单后再执行下列命令。使用独立空仓库时将上、下两段的 `gh-pages` 改为 `main`，并换成自己的作品仓库地址。

~~~sh
git commit -m "Publish my AI yearbook"
git push -u origin gh-pages
~~~

在自己的仓库中进入 **Settings → Pages → Build and deployment → Deploy from a branch**。选择上面推送的分支和 `/(root)`。保存，等待发布完成。参见 [GitHub 发布来源说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) 和 [Fork 指南](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/working-with-forks/fork-a-repo)。

## 验收、更新与撤下

- 用未登录窗口打开 GitHub 提供的地址。单机无视频时，首页应跳到 **同一项目子目录** 的 `report.html?theme=toybox` 或你选定的皮肤。核对署名和总数。换一种皮肤，复制链接，再打开一次。
- 看到 harzva 样例、仓库说明或 404 时，检查发布分支、根目录、仓库名大小写和构建状态。不要靠重新跑会话统计解决发布路径问题。
- 视频版实测播放与下载，网页加视频时检查两边的跳转，多机版点每个设备名返回汇总，核对月份和去重天数。
- 更新时从已核实的个人发布分支取最新版本，先比较内容，只替换已核对的本次公开文件并正常提交。撤下时可在 Pages 设置取消发布。撤下页面不会自动清除 Git 历史、缓存或已下载的副本。
