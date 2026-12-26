# ContextStudio Kernel

本地会话扫描与关系计算内核。Node 和 Electron 可安装 npm 包，其他能启动子进程的应用可以直接调用同一个 Rust 可执行文件。离线扫描。调用方明确选择日志目录与私有缓存目录。

## 安装与第一遍扫描

本地发行包包含一个通用 SDK 压缩包和按操作系统、CPU 分发的二进制包。将当前平台的两份 tarball 放在一起安装，例如在 Apple Silicon 上执行：

```sh
npm install --offline --ignore-scripts --no-audit --no-fund ./contextstudio-kernel-0.1.1.tgz ./contextstudio-kernel-darwin-arm64-0.1.1.tgz
npx --no-install contextstudio-kernel version
```

```js
import { scan } from 'contextstudio-kernel';
import { resolve } from 'node:path';

const request = {
  roots: [resolve('selected-session-logs')],
  cacheDir: resolve('private-index'),
  reports: ['discovery']
};
const discovery = await scan(request);
console.log(discovery.sessions.length, discovery.stats);

const all = await scan({ ...request, reports: ['discovery', 'wrapped', 'personal', 'profile', 'roles'] });
console.log(all.stats);
```

同一用户、同一信任范围内的应用传入同一个绝对 cacheDir 即可复用索引。不同用户或不同授权区使用不同的私有目录。目录应位于本地磁盘，并放在输入树外。能读取该缓存的进程可读取其中的数据，切换回 discovery 不会擦除之前缓存的个人原话。撤销访问时由宿主管理缓存的保留或删除。内核既不联网，也不自行发现用户主目录。

## 扫描协议 v1

`contextstudio-kernel scan` 从标准输入读取一个 JSON 对象，成功时向标准输出写一个 JSON 对象，失败时向标准错误写错误并以非零状态退出。协议请求含 `v:1`，SDK 自动填入。ESM 与 CommonJS 提供相同的 `scan(request, options)`、`neighbors(request, options)`、`version(options)` 和 `resolveBinary(options)`。

| 字段 | 含义 |
| --- | --- |
| roots | 一个或多个已授权的绝对日志目录。重叠时按文件路径去重。 |
| cacheDir | 私有的本地 SQLite 索引目录。跨应用复用时传入同一路径。 |
| reports | 可传单个名称组成的数组或多选；默认 discovery。discovery、profile、roles 读取会话元数据与计数；wrapped、personal 额外请求可识别的直接用户输入。 |
| verify | 默认 stat，依赖文件系统元数据跳过未变文件。digest 重新读取内容校验摘要，适合归档核验或外部同步保留时间戳的场景。 |

内核 0.1.1 支持 Codex 和 Claude 的 `.jsonl` 与 `.jsonl.zst`。内置 Zstandard 流式解码，直接读取连续压缩帧，无需安装命令行工具或写出解压副本。单行超过 32 MiB 时仍提取会话所需字段。同目录存在同名未压缩文件时优先扫描未压缩文件。压缩流解码失败会中止本次扫描并回滚对应的缓存事务，修复后再扫描。

统计字段 `archivesSeen`、`archivesDecoded`、`shadowedArchives`、`oversizedRecords` 分别记录发现的归档数、本次解码的归档数、因同名普通日志跳过的归档数，以及本次解析的超长记录数。归档按实际读取的压缩字节计入 `bytesRead`，解析量和输入偏移按解压后的字节计算。默认校验可直接复用未变的归档，变更的归档从头解码。

结果 sessions 包含来源 source、会话 id、文件 path、工作目录 cwd、起止时间及角色计数。仅申请原话时才投影 inputs。SDK 支持 AbortSignal、maxOutputBytes 和自备可信二进制的绝对路径 binaryPath。请求上限 64 MiB，SDK 默认响应上限 128 MiB。

stats 中 filesSeen、filesRead、filesReused、filesAppended 和 bytesRead 区分目录遍历、磁盘读取和解析复用。深度升级可能重新读取已有文件以提取之前没有保存的内容；一次请求五类报告可以在首遍取得所需字段。增长的未压缩文件会校验旧前缀，再解析新内容。只要有一个文件发生改变，其他未变文件仍可命中缓存。真实日志存在多种生产者和版本，工具回传、转发与委派标记的识别以本版解析器支持的格式为准。统计、年报排版、脱敏分享以及角色解释由上层应用完成，历史报告有各自的时间范围与筛选口径。

### 只刷新变化的会话

第一次传 `delta: {}` 获取完整结果和 `result.delta.cursor`。保留本地视图的应用下一次传 `delta: { since: cursor }`。返回 `delta.mode === "delta"` 时，删除 `delta.removed` 中的路径，再按 `session.path` 覆盖本次返回的会话。返回 `"full"` 时应替换整张视图。处理结果成功后更新游标。首次接入且没有本地视图的应用始终从完整结果开始。

每个缓存最多记住 64 个查询范围的最新清单。游标绑定根目录、报告集合和解析器版本。旧游标、缓存重建、切换根或投影都可以安全回到完整结果。默认模式始终返回全部会话。增量模式同样会枚举目录，严格校验模式也会读取内容摘要。

已安装 SDK 的宿主可通过 `await resolveBinary()` 取得当前平台的可执行文件路径。纯 Python、Go、Swift 等应用也可直接从对应平台的 tarball 取出 `package/bin/contextstudio-kernel`（Windows 文件名带 `.exe`）并随应用分发。每次调用传入同样的版本化 JSON。例如下面的 Python 调用只使用标准库。

```python
import json
import subprocess

def scan(binary_path, log_dir, index_dir):
    request = dict(v=1, roots=[log_dir], cacheDir=index_dir, reports=["discovery"])
    run = subprocess.run([binary_path, "scan"], input=json.dumps(request),
                         capture_output=True, text=True, check=True)
    return json.loads(run.stdout)
```

## Bot Studio 与 Electron

`contextstudio-kernel/botstudio` 提供与 `LocalDiscoveryHost.agentHistoryReader` 对接的适配器。向主进程传入授权查询函数。它应当根据宿主账号、空间和当前用户授权返回可读的日志根与可发现的工程根，每次授权变化都必须更换 revision。用独立 cacheDir 隔离不共享权限的空间。

```js
const { createHistoryReader } = require('contextstudio-kernel/botstudio');
const agentHistoryReader = createHistoryReader({
  cacheDir: privateIndexDir,
  getGrants: async scope => currentGrantsForScope(scope)
});
// currentGrantsForScope(scope) 的返回值示例
// { revision: 12, sources: [{ id: 'local-codex', runtime: 'codex', root: logDir }],
//   projectRoots: [approvedProjectsDir] }
// 把 agentHistoryReader 传入宿主的 new LocalDiscoveryHost({ ..., agentHistoryReader })。
```

适配器响应显式工程发现，按工作目录合并已授权来源，并以运行时和会话 ID 去重，交付前复核授权版本。无权访问时，getGrants 返回 null。浏览器的 file:// 页面通过现有报告或宿主调用消费数据。Electron 打包时将 `**/contextstudio-kernel-*/bin/**` 放到 asarUnpack，平台分发按宿主签名流程签名并验证最终制品。若签名改变二进制字节，使用宿主自己签名并校验的独立资源，通过 binaryPath 传入其真实路径。应用应限制 IPC 可选择的日志根及缓存位置。

## 关系图计算

`neighbors({ roles, terms })` 接收各文档的归一化非负角色向量，以及按文档下标递增的 TF-IDF 倒排表。每个词是一组 `[文档下标, 归一化权重]`，调用方保持原词序和文档序。计算结果给出逐文档有向近邻 neighbors 和双向入选的 edges，文档下标从 0 开始。沿用角色研究报告的 76% 词相似度和 24% 角色相似度、每文档最多 12 个近邻；边权保留四位小数。输入向量的特征提取、词表和报告渲染由调用方提供。扫描请求不会自动启动关系计算。

```js
import { neighbors } from 'contextstudio-kernel';
const graph = await neighbors({
  roles: [[1, 0], [1, 0]],
  terms: [[[0, 1], [1, 1]]]
});
```

## 构建与分发

```sh
cargo test --locked
cargo build --release --locked
node scripts/pack.mjs --binary target/release/contextstudio-kernel --out ./dist
node scripts/smoke-pack.mjs ./dist
```

CI 配置了 macOS arm64/x64、Linux musl arm64/x64 与 Windows x64 的原生构建及安装冒烟。pack 校验二进制头、打包平台与 CPU，同平台打包时再运行版本探针。SDK 检查本机子包版本与二进制 SHA-256。该摘要用于检测内容损坏，发布者身份与包来源应由 registry、lockfile 完整性和宿主发布流程验证。包不使用安装脚本。构建工作流仅产出 tarball；公开发行前应确认包名所有权、项目许可、所有平台验收及发行签名，再先发布对应版本的各平台子包、最后发布 SDK。本仓库采用 MIT 许可证，并附第三方许可声明。
