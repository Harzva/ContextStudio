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
把我的 2026 AI 年报发布到我自己的 GitHub Pages，走 Fork 方式。复用 GitHub 现有登录，用我的公开署名，没指定就用我的个人 GitHub 登录名。
从 https://github.com/Harzva/ContextStudio 获取最新 main，用 Node.js 22.13+ 在仓库根目录按 docs/PAGES.md 操作。
优先用我已经生成的 2026 单年 report.html，核对署名、年份和条数。不能用仓库的 site/report.html 或别人的样例。换署名和换皮肤不要重扫。
只有我没有成品时才运行 node scripts/recap.mjs --local --year 2026 --theme toybox --format report --hide-projects。没数据就说明原因并停止。
把参数换成我的真实文件和署名，运行
node scripts/pages.mjs --report "<我的报告路径>" --alias "<公开署名>" --theme toybox
打开新目录的 index.html，检查署名、统计和手机排版，先给我看将公开的内容。日历与时段统计能看出作息，公开提交会保留历史。
我确认公开后，只 Fork 默认分支到我自己的账号，已有同源 Fork 就复用。在自己的 Fork 新建独立的无父提交 gh-pages 分支，只放新目录里的 index.html、report.html 和 .nojekyll。遇到已有站点先核对归属，别覆盖或强推。
开启 GitHub Pages，从 gh-pages 分支的根目录发布。等部署成功，实际检查首页和 report.html?theme=toybox，给我最终链接。
不改上游、不提 PR、不上传原年报、日志、项目、原话、配置或凭据。不代发。
~~~

想把成品单独放在 `ai-2026`，改用[独立作品仓库提示词](https://harzva.github.io/ContextStudio/#pages)。已经有完整年报时，不要把系统自带的示例当作输入。

## 手动打包

用 Node.js 22.13 或更新版本，在主分支根目录运行。下面的名字和文件路径都换成自己的。

~~~sh
node scripts/pages.mjs --report "./my-recap/report.html" --alias "River Song" --theme toybox
~~~

没有现成年报时，先用 `node scripts/recap.mjs --local --year 2026 --theme toybox --format report --hide-projects` 生成自己的，再选终端里刚给出的文件。当前只支持逐日、时段、会话、智能体汇总完整的单年报告。旧报告缺少用量时不会自动补扫。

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
3. 用一个全新的空目录作为个人发布工作区。仅复制刚生成的 `index.html`、`report.html` 和隐藏文件 `.nojekyll`。只在这个目录初始化发布分支，在首次推送前检查目标仓库和待提交清单。如果是个人 Fork 的首次发布，可参考下方命令。已有同名分支时不要强推。

~~~sh
git init -b gh-pages
git remote add origin https://github.com/your-name/ContextStudio.git
git add -- .nojekyll index.html report.html
git diff --cached --name-only
git remote get-url origin
~~~

核对 `your-name` 已替换为自己的账号，确认公开这三份文件后再执行下列命令。使用独立空仓库时将上、下两段的 `gh-pages` 改为 `main`，并换成自己的作品仓库地址。

~~~sh
git commit -m "Publish my AI yearbook"
git push -u origin gh-pages
~~~

在自己的仓库中进入 **Settings → Pages → Build and deployment → Deploy from a branch**。选择上面推送的分支和 `/(root)`。保存，等待发布完成。参见 [GitHub 发布来源说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) 和 [Fork 指南](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/working-with-forks/fork-a-repo)。

## 验收、更新与撤下

- 用未登录窗口打开 GitHub 提供的地址。首页应跳到 **同一项目子目录** 的 `report.html?theme=toybox` 或你选定的皮肤。核对署名和总数。换一种皮肤，复制链接，再打开一次。
- 看到 harzva 样例、仓库说明或 404 时，检查发布分支、根目录、仓库名大小写和构建状态。不要靠重新跑会话统计解决发布路径问题。
- 更新时从已核实的个人发布分支取最新版本，先比较内容，再替换这三份文件并正常提交。撤下时可在 Pages 设置取消发布。撤下页面不会自动清除 Git 历史、缓存或已下载的副本。
