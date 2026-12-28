# 生成自己的 GitHub 公开年报

[看 harzva 的 2026 GitHub 年报](https://harzva.github.io/ContextStudio/harzva/2026/github.html) · [对比多台电脑上的 AI 使用记录](https://harzva.github.io/ContextStudio/harzva/2026/)

这份工具按 UTC 日期整理本人公开活动，先生成一份公开统计 JSON，再把它排成一个能独立打开的互动网页。它和智能体对话年报各用各的数据，两个「活跃天数」口径不同。

## 给 Codex 或 Claude Code 的提示词

```text
请在我本机做一份 2026 GitHub 公开年报。使用 https://github.com/Harzva/ContextStudio 的主分支。
先用 gh api user --jq .login 核对当前登录的本人用户名。在仓库根目录用 Node.js 22.13 或更新版本，
运行 node scripts/github-year.mjs --login <本人用户名> --year 2026 --out my-year.json
再运行 node scripts/github-page.mjs --input my-year.json --out my-year.html
如果已有我确认过的 JSON，可直接渲染。用新文件名保留旧版，遇到账号不对或采集失败就说明原因。
只统计公开活动。核对覆盖日期、去重提交和已合入 PR，星数按采集时累计值标注。
检查网页在电脑和手机上能切换月份，再把 HTML 文件位置告诉我。无需发布或上传任何文件。
```

## 使用已有 GitHub 登录

需要 Node.js 22.13 或更新版，以及已经登录的 GitHub CLI。在仓库根目录运行下面的命令，把 `your-login` 换成自己的用户名。

```sh
gh api user --jq .login
node scripts/github-year.mjs --login your-login --year 2026 --out my-year.json
```

脚本先检查 GitHub 当前登录名。只支持 `github.com` 上的个人账号。命令只读，不会替你创建仓库、修改 Pages 设置或上传文件。输出文件必须是新文件。换账号、重新采集或更新年份时，请先核对账号和保存文件名。

默认统计到当年最后一秒或本次采集开始时，两者取较早的时间。要指定截止时刻可以加 `--as-of 2026-12-01T00:00:00Z`，包含该秒。历史提交、仓库归属、可见性、许可证和星数都来自今天能访问的状态。固定截止日无法还原已删除、转私有或改写的历史。

## 离线生成互动网页

已有这份工具导出的 JSON 时，直接从这一步开始。只需 Node.js 22.13 或更新版，渲染时不用登录 GitHub，电脑断网也能完成。

```sh
node scripts/github-page.mjs --input my-year.json --out my-year.html
```

用浏览器打开 `my-year.html` 就能看。点「提交」或「PR」切换指标，点月份或日期查看明细。选中日历后，方向键可以逐日或逐周浏览。点击开头的连续活跃天数，可跳到那段日历。仓库榜可以按星数、提交、PR 或创建时间排序，也能搜名字和语言。点击用户名或仓库名可以打开相应的 GitHub 页面。

只要分享 HTML 就够了。文字、样式、图表、脚本和统计数据都在这个文件里。页面没有分析追踪，也不会自动请求外部资源。需要托管时，可以把检查过的 HTML 作为静态页面放到自己的 GitHub Pages。无需把 JSON、命令行配置或其他工作文件放到网站上。

渲染器只接受 `github-year.mjs` 的 v1 单年 JSON，输入须为普通文件，最大 16 MiB。它会核对日期是否连续、各项统计能否对上、链接是否匹配仓库名。输出文件须以 `.html` 或 `.htm` 结尾，已有同名文件不会被覆盖。这些检查无法代替本人核对真实来源。开发者可以在仓库根目录运行离线测试。

```sh
node --test tests/github-year.test.mjs tests/github-page.test.mjs
```

## 哪些记录算进去

| 字段 | 统计规则 |
| --- | --- |
| `repositories` | 当前归本人所有、公开、非 Fork、且在截止时刻前已创建的仓库。归档仓库也在范围内。 |
| `totals.newRepositories` | 上述仓库中，创建时间落在统计区间内的数量。创建日期可能早于公开日期。 |
| `totals.stars` | 上述各仓库采集时的 Star 数相加。一个人可以给多个仓库点星，无法从这个快照得出年度新增或独立人数。 |
| `totals.starredRepositories` | 上述仓库中至少收到一颗星的仓库数。 |
| `totals.commits` | 只查看上述仓库当前默认分支可达的提交，按 GitHub 的作者 ID 过滤和 `committedDate` 计日，排除多父合并提交，再跨仓库按提交对象去重。相同对象只给按完整仓库名 ASCII 升序排在前面的仓库记一次。压缩合并或变基生成的新对象可能计入。提交时间可能早于仓库创建日期。 |
| `totals.pullRequests` 和 `totals.issues` | 本人在任意公开仓库发起的 PR 和新建的 Issue，按创建日期统计。仓库列表以外的目标单列于 `contributions`，可能包括本人 Fork。 |
| `totals.mergedPullRequests` | 上述 PR 中在截止时刻前已合入的数量。按发起日归属，和发起数有包含关系。 |
| `totals.activeDays` | 当天有提交、发起 PR、开 Issue 或创建仓库任一记录，就计一天。未计入单纯的合并动作、评论、评审、点星或推送。 |

`daily` 从当年元旦排到 `through` 当天，保留中间的零记录日。`months` 按月汇总，截止日之后留空。`coverage` 列出有默认分支的仓库数、署名提交条目数、剔除的多父合并条目数及跨仓重复条目数。后两项依次扣除。`language` 只表示仓库主要语言。未获取到可识别的许可证编号时 `license` 为 `null`，公开可读的项目未必允许再分发。

## 如何复核

- [仓库所属与可见性](https://docs.github.com/en/graphql/reference/users)由 `ownerAffiliations: [OWNER]`、`privacy: PUBLIC` 和 `isFork: false` 限定。另用公开搜索复核仓库数、本年建仓数、获星仓库数。
- [提交历史](https://docs.github.com/en/graphql/reference/commits)逐仓核对返回条数与 `totalCount`。分页期间默认分支变化、条数不一致或丢页都会中止导出。
- [公开 PR 与 Issue](https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests)使用 `is:public`、`author:用户名` 和 `created:起始时刻..截止时刻`，另加 `is:pr` 或 `is:issue`。已合入数量另用 `is:merged` 及合入截止条件复核。
- [搜索最多返回 1,000 条](https://docs.github.com/en/graphql/reference/search)。超过时先按月份拆分，仍过多就按时间递归细分。遇到同一秒超限、[被限流](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api)或索引暂时不一致时，不会把缺了一部分的数据写成完整报告。等服务恢复后重跑即可。

## 分享前

示例数据只用来展示格式。生成自己的报告时请使用本次命令输出的文件。脚本不查私有贡献日历，不读取代码、提交说明、账号邮箱、PR 和 Issue 正文。去重和翻页所需的标识只在本机内存使用。输出包含公开用户名、仓库名、链接、逐日汇总和项目统计，仍能反映作息及合作关系。先检查成品，再决定是否发布。
