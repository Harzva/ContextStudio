# 把我的年报放进分享广场

[看大家的年报](https://harzva.github.io/ContextStudio/#gallery) · [按网页、视频或两者生成投稿提示词](https://harzva.github.io/ContextStudio/#submit) · [提交一款模板](../templates/README.md)

想让朋友在手机上翻你的年报，选网页。片子已经发过，选视频。两样都选，名字旁边会同时出现「读年报」和「看视频」。网页由本站托管。视频留在原平台，点击才会跳转。

想用自己账号下的 `github.io` 地址，可[从已有年报打包个人站](../docs/PAGES.md)。建站无需投稿。分享广场的汇总 JSON 不包含个人站可选的 Token 和输入习惯。

## 交给自己的智能体

把下面这段发给能在你电脑上运行命令的 Codex 或 Claude Code。先把「River Song」改成你愿意公开的名字。

~~~text
帮我把 2026 年报投到 ContextStudio 分享广场，公开署名用 River Song。
从 https://github.com/Harzva/ContextStudio 获取 main，用 Node.js 22.13 或更新版，按 gallery/README.md 操作。
先做网页。如果我提供了已发布的视频直链，把两者放在同一份投稿里。如果我说只发视频，不读本机记录。
优先用我指定的 report.html。没有现成的，就用 --local --year 2026 --theme toybox --format report --gallery "River Song" 在本机生成。没数据时说明原因，不用示例。
先让我看 preview.html 和准备公开的 JSON。说明逐日统计、公开链接和 Git 历史里会留下什么。
确认公开后，从最新 main 建分支，用 --stage 复制单个 JSON，再用 --validate 检查。
只提交本次 gallery/entries/ 里的一个 JSON，从我的 fork 向原仓库 main 发起 PR，给我链接。
不要提交本地报告、项目名、图片、视频文件、日志或密钥。不要代发到其他平台。
~~~

## 自己跑

在[仓库](https://github.com/Harzva/ContextStudio)根目录使用 Node.js 22.13 或更高版本。下面四种方式选一种。将示例文件、署名和视频地址换成自己的。

**从本机记录生成网页**

~~~sh
node scripts/recap.mjs --local --year 2026 --theme toybox --format report --gallery "River Song"
~~~

**已有完整单年报告**

~~~sh
node scripts/gallery.mjs --report "report.html" --alias "River Song" --theme toybox
~~~

**只分享视频**

~~~sh
node scripts/gallery.mjs --alias "River Song" --year 2026 --video "<已公开的视频直链>"
~~~

**网页和视频一起**

~~~sh
node scripts/gallery.mjs --report "report.html" --alias "River Song" --theme toybox --video "<已公开的视频直链>"
~~~

输入文件可以使用完整路径。运行结束看终端里的输出目录。先打开里面的 `preview.html`，再读一遍同目录的 `river-song-2026.json`。预览和校验都不上传文件。

| 项目 | 公开内容 |
| --- | --- |
| 网页 | 英文署名、年份、皮肤、逐日输入条数、24 小时分布、对话轮数分布、最长对话、估算条数、各智能体输入总量 |
| 仅视频 | 英文署名、年份、原平台公开视频链接 |
| 同时分享 | 上述两项放在同一个 JSON 中 |

普通投稿排除原话、项目、目录、会话标识、短语榜和逐月字数。harzva 的首页示例另行选编。**逐日统计仍可能透露工作和休息习惯。** 发视频前，请自己看一遍画面和声音，确认封面、照片、署名和项目名都适合公开。

- 署名为 1 到 39 个英文字符，至少有一个英文字母。可用数字、单词间的空格或连字符，支持 `Mr. Cool` 这样的缩写。文件名统一小写。相同署名和年份只收一份。系统保留部分名字。
- 用完整的哔哩哔哩视频页、知乎视频页、抖音视频页、小红书笔记页或 YouTube 观看页、Shorts、youtu.be 链接。去掉分享口令、短链跳转和跟踪参数。YouTube 观看页保留 `?v=视频编号`。请在退出登录的浏览器里确认能打开。
- 网页需要一份有完整逐日、时段、会话和智能体汇总的单年报告。只有月份的旧文件无法补出哪一天聊了什么。可重新生成，或只投视频。

## 提交一个文件

1. Fork 仓库，以最新的 `main` 新建分支。确认你愿意把这份数据放进公开仓库。公开 PR 在合并前就能被看到。
2. 运行下面两行。第一行的路径指向刚生成的 JSON。文件名、键顺序、数字和换行请保持原样。

~~~sh
node scripts/gallery.mjs --stage "<投稿文件夹>/river-song-2026.json"
node scripts/gallery.mjs --validate
~~~

3. `--stage` 只复制文件。核对 Git 差异，只把 `gallery/entries/river-song-2026.json` 提交到自己的分支。向原仓库 `main` 发起 [Pull Request](https://github.com/Harzva/ContextStudio/compare)，按[投稿清单](../.github/PULL_REQUEST_TEMPLATE/gallery.md)填写。无需提交 HTML、MP4 或截图。

## 审核、更新与撤回

维护者先检查只有一份数据文件、作者有权公开、数字一致、链接能直接访问。用可信的主分支工具读取投稿，检查手机预览、页面标题和署名再更新网站。

~~~sh
node scripts/gallery.mjs --validate
node scripts/gallery.mjs --build
node scripts/gallery.mjs --check
node --test tests/gallery.test.mjs
~~~

网页收录后在 `site/people/<署名>-<年份>.html` 生成页面。仅视频投稿只占一个目录位置。更新时从原账号提交替换同一文件的 PR，说明改了什么。`--stage` 遇到重名会停下，不会覆盖旧稿。

撤回或改名请从原投稿账号提交 PR 或 [联系维护者](https://github.com/Harzva/ContextStudio/issues/new)，提供署名、年份和原 PR 链接即可。维护者移除对应旧 JSON 和旧网页，再构建并核对目录。撤下后，旧提交、别人下载的副本和缓存可能仍会保留。
