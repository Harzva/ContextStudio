// Generated from Context Wrapped v2.4.0 local/insights.js (MIT, see ../LICENSE).
// Run scripts/sync-wrapped.mjs to regenerate.
const intents = [
  ['查资料', /查一?下|查找|调研|搜[索寻]|搜一?下|研究|看看|分析|了解|对比|比较|参考|为什么|怎么(?:样|做|用)|\b(?:search|research|compare|why|explain|investigate)\b/i],
  ['做功能', /开发|实现|增加|新[建增]|添加|接入|集成|搭建|加一?个|加上|做一?[个下]|做出|创建|重构|改造|\b(?:add|build|implement|create|refactor|integrate)\b/i],
  ['改细节', /优化|升级|完善|改进|调整|精修|打磨|改[一下成好小大]|再改|修改|润色|\b(?:improve|refine|polish|optimi[zs]e|adjust|tweak)\b/i],
  ['排故障', /修复|解决|排查|报错|出错|失败|崩溃|卡[住死]|闪退|异常|无法|打不开|不工作|没反应|\b(?:fix|debug|error|bug|crash|broken|fails?)\b/i],
  ['做验证', /验证|检查|验收|实测|测试|核[查对实]|审[查阅核]|复核|复现|自查|跑一?遍|\b(?:test|verify|check|audit|validate|review)\b/i],
  ['做内容', /生成|写[份篇个一下出作]|撰写|制作|整理|总结|翻译|记录|归纳|提炼|文案|画一?[个张]|\b(?:write|draft|generate|translate|summari[sz]e|draw)\b/i],
  ['发布部署', /上线|发布|部署|推送|提交|合并|打包|上传|上架|开源|\b(?:deploy|publish|merge|commit|release|ship|push)\b/i]
];
const topics = [
  ['界面设计', /界面|设计|交互|布局|配色|排版|页面|按钮|字体|颜色|图标|动效|\b(?:ui|ux|css|design|layout)\b/i],
  ['代码工程', /代码|编译|函数|脚本|前端|后端|数据库|仓库|接口|构建|依赖|源码|\b(?:code|api|sql|python|typescript|react|rust|git|github|cli)\b/i],
  ['模型与智能体', /模型|智能体|多代理|上下文|推理|提示词|\b(?:agents?|llms?|gpt|codex|claude|kimi|gemini|deepseek|tokens?|prompts?)\b/i],
  ['视频与图像', /视频|图像|图片|海报|镜头|插画|录屏|封面|剪辑|渲染|动画|音[乐频]|配音|\b(?:image|video|audio|animation|music|render)\b/i],
  ['自动化', /自动化|工作流|定时|批量|流水线|机器人|自动[运化执]|\b(?:automat\w+|bots?|workflow|cron|pipeline|rpa)\b/i],
  ['写作与研究', /论文|文献|实验|研究|学术|报告|文章|文档|投稿|数据集|\b(?:papers?|research|datasets?|experiment|documentation|article|report)\b/i],
  ['产品与运营', /产品|用户|体验|商业|营销|客户|需求|推广|运营|定价|\b(?:marketing|product|customer|pricing|onboarding)\b/i],
  ['环境与设备', /设备|手机|电脑|服务[器端]|桌面|机器|系统|网络|云端|安装|配置|真机|\b(?:macos|linux|ios|android|windows|server|docker|device)\b/i]
];

const tools = ['Codex','Claude Code','Kimi Code','ChatGPT','WorkBuddy','Bot Studio','ZCode','Pi','CodeBuddy',
  'OpenCode','Antigravity CLI','Antigravity IDE','Hermes','Grok','Cursor','Gemini CLI','Windsurf','Copilot'];
const models = [
  ['GPT', /^(?:openai\/)?(?:gpt[-.]?\d|chatgpt|o[134](?:[-.]|\b|$)|codex(?:-|\.|$))/i],
  ['Claude', /^(?:anthropic\/)?claude(?:-|\.|\d|$)/i],
  ['Kimi', /^(?:(?:moonshot(?:ai)?|kimi(?:-code)?)\/)?(?:kimi|moonshot)(?:-|\.|\d|$)/i],
  ['Gemini', /^(?:google\/)?gemini(?:-|\.|\d|$)/i],
  ['DeepSeek', /^(?:(?:deepseek(?:-ai)?|qwen-vip)\/)?deepseek(?:-|\.|\d|$)/i],
  ['Qwen', /^(?:(?:qwen|dashscope|alibaba|aliyun-token-plan)\/)?(?:qwen|qwq|qvq)(?:\d|-|\.|$)/i],
  ['GLM', /^(?:(?:zai(?:-org)?|zhipu(?:ai)?|bigmodel|thudm)\/)?(?:glm|chatglm|codegeex)(?:-|\.|\d|$)/i],
  ['Grok', /^(?:x-?ai\/)?grok(?:-|\.|\d|$)/i],
  ['Llama', /^(?:meta(?:-llama)?\/)?(?:llama|codellama)(?:\d|-|\.|$)/i],
  ['Hunyuan', /^(?:(?:hunyuan|tencent)\/)?(?:hy\d|hunyuan)(?:-|\.|\d|$)/i]
];

const domains = [
  ['智能体', /\b(?:multi-?agent|botstudio|openbot|codex|claude|kimi|gemini|opencode|zcode|hermes|workbuddy|codebuddy|mcp|acp|ag-?ui|a2ui|skill|skills|subagent|swarm|memory|context|agents?|bots?|prompts?|orchestrat\w*|chatgpt|gpt|deepseek)\b|智能体|多智能体|提示词|协同|协作|派单|回执|记忆|上下文|工作流|编排|路由|网关|沙盒/i],
  ['桌面系统', /\b(?:electron|tauri|swift|swiftui|macos|appkit|clash|proxy|launchagent|colorsync|tcc|signing|codesign|sqlite|wal|ipc|stdio|tray|menubar)\b|桌面|客户端|签名|权限|证书|系统|进程|内存|死锁|终端|命令行|本地/i],
  ['交互设计', /\b(?:ui|ux|css|html|svg|canvas|react|vue|svelte|vite|tailwind|figma|drawer|modal|sidebar|theme|dark\s*mode|responsive|animation|remotion|motion|shader)\b|界面|样式|布局|侧边栏|导航栏|弹窗|抽屉|按钮|图标|主题|深色|浅色|暗黑|视觉|交互|动画|动效|组件|页面|图表|热力图|雷达图|设计稿|配色|字体/i],
  ['后端云端', /\b(?:api|http|https|graphql|websocket|node|nodejs|express|fastify|python|rust|postgres|mysql|redis|sqlite|docker|nginx|ecs|aliyun|cloud|ssh|ssl|tls|dns|cors|oauth|jwt|server|backend|deploy)\b|服务端|后端|全栈|数据库|接口|服务器|云端|远程|容器|镜像|部署|发布|代理|域名|鉴权/i],
  ['移动设备', /\b(?:ios|iphone|ipad|xcode|xcarchive|testflight|ipa|watch|harmony|harmonyos|android|apk|adb|redmi|mobile|apps?)\b|真机|真机测试|移动端|安卓|苹果|鸿蒙|手机|手表|模拟器|打包|上架|设备/i],
  ['模型评测', /\b(?:llm|model|models|eval|evaluation|benchmark|colab|gpu|t4|l4|a100|h100|cuda|pytorch|vqa|yolo|ocr|vision|mujoco|finetune|rag|embedding|tokens)\b|模型|大模型|评测|基准|算力|微调|推理|幻觉|视觉|识别|数据集|实验|论文/i],
  ['影音创作', /\b(?:video|audio|tts|asr|voice|voiceover|ffmpeg|ffprobe|remotion|capcut|music|lyria|youtube|bilibili|xiaohongshu|wechat|wemedia|subtitle|render|mp4|prores)\b|视频|音频|配音|音色|字幕|双语字幕|剪辑|渲染|特效|封面|海报|文案|公众号|小红书|知乎|抖音|投稿|成片|音乐|录屏|动画|图像/i],
  ['自动化', /\b(?:test|tests|e2e|playwright|puppeteer|chrome|qa|lint|ci|cd|git|worktree|cli|plugin|automation|script|workflow|verify|audit|security|privacy|redact)\b|测试|单元测试|集成测试|回归测试|审查|评审|验收|覆盖率|脚本|自动化|插件|扩展|工具|脱敏|隐私|审计|排查|调试/i]
];

const lexicon = (
  '真机测试 单元测试 集成测试 回归测试 端到端测试 性能测试 自动化测试 代码审查 代码评审 架构设计 架构规划 需求分析 数据结构 接口文档 配置文件 环境变量 ' +
  '命令行 终端 数据库 浏览器 桌面端 移动端 客户端 服务端 前端 后端 全栈 微服务 中间件 状态机 事件流 正则表达式 ' +
  '文件系统 工作目录 根目录 临时目录 工作区 工作树 代码库 仓库 分支 主分支 提交 合并 冲突 回滚 重构 优化 ' +
  '修复 排查 调试 验证 验收 测试 覆盖率 发布 部署 构建 打包 安装 卸载 升级 迁移 备份 ' +
  '恢复 清理 初始化 脚本 依赖 端口号 本地 云端 远程 服务器 容器 镜像 网络 代理 网关 路由 ' +
  '并发 异步 同步 缓存 内存 性能 耗时 日志 报错 异常 超时 重试 降级 兜底 容错 兼容 ' +
  '适配 边界条件 空指针 死锁 沙盒 隔离 并发锁 侧边栏 导航栏 工具栏 状态栏 菜单栏 标题栏 标签页 选项卡 下拉框 ' +
  '输入框 搜索框 复选框 单选框 按钮 图标 头像 徽章 弹窗 抽屉 浮层 提示框 列表 表格 卡片 面板 ' +
  '图表 热力图 柱状图 折线图 饼图 进度条 时间轴 瀑布流 工作台 控制台 驾驶舱 总览页 详情页 设置页 首页 页面 ' +
  '布局 样式 主题 深色模式 浅色模式 暗黑模式 亮色模式 响应式 交互 动画 动效 字体 字号 行高 间距 留白 ' +
  '圆角 阴影 边框 配色 视觉 高保真 原型图 设计稿 无障碍 提示词 系统提示词 上下文 上下文窗口 智能体 多智能体 协同 ' +
  '协作 调度 派单 回执 记忆 偏好 规则 约束 工作流 自动化 插件 扩展 技能 模型 大模型 向量库 ' +
  '知识库 检索 微调 推理 幻觉 工具调用 函数调用 会话 对话 历史记录 原话 台账 画像 提炼 总结 归纳 ' +
  '报告 清单 方案 计划 规划 评审 复核 脱敏 隐私 权限 白名单 黑名单 防火墙 加密 解密 签名 ' +
  '证书 合规 审计 视频 音频 配音 字幕 双语字幕 剪辑 渲染 特效 转场 封面 封面图 截图 录屏 ' +
  '海报 文案 标题 简介 分镜 导出 导入 上传 下载 分享 公开 草稿 草稿箱 投稿 小红书 微信公众号 ' +
  '公众号 知乎 飞书 微信 腾讯会议 抖音 哔哩哔哩 真机 模拟器 虚拟机 用户输入 人工输入 委派输入 个人版 分享版 离线版 ' +
  '数据覆盖 高频输入 偏好记忆 硬性规则 工作流习惯 雷区 反偏好 长期关注 稳定记忆 一键复制 一键导出 快捷键 默认值 全局规则 局部修改 代码 ' +
  '设计 需求 功能 产品 客户 项目 体验 界面 文件 资料 数据 版本 操作 平台 应用 工具 ' +
  '任务 结果 分析 记录 检查 确认 研究 论文 实验 问题 方法 内容 文档 文章 生成 开发 ' +
  '学习 练习 阅读 课程 作业 考试 语法 数学 物理 历史 英语 中文 翻译 写作 故事 小说 ' +
  '旅行 旅游 行程 交通 城市 酒店 运动 健身 训练 生活 饮食 菜谱 预算 面试 工作 汇报 ' +
  '会议 邮件 沟通 思考 时间 目标 建议 修改 润色 搜索 灵感 音乐 电影 播客 图片 图像 ' +
  '绘画 摄影 插画 效果 色彩 视频剪辑 创作 场景 年报 词云 Agent Agents Bot Codex Claude Kimi ' +
  'Gemini Grok OpenBot OpenCode ZCode Hermes WorkBuddy CodeBuddy MCP Skill Skills Subagent Prompt Prompts ChatGPT DeepSeek ' +
  'GPT Qwen LLM UI UX CSS HTML SVG Canvas React Vue Tailwind Figma SwiftUI Test Tests ' +
  'Unit E2E QA Lint Git Commit Branch Worktree Build Deploy Release Review Audit Verify CI CD ' +
  'Node NodeJS TypeScript JavaScript Python Rust Swift Kotlin Golang SQLite SQL API JSON CLI SDK SSH ' +
  'Docker Nginx FFmpeg Remotion Electron Tauri Android iOS macOS Linux Server Client Database Web DOM GitHub ' +
  'Code Design Project Report Data Search Debug Error Model Video Audio Music Research Fix Create Write ' +
  'Translate Compare Explain Summarize Improve Plan Read Image Story Learn Travel Article Book Study Paper Meeting ' +
  'Recipe'
).split(' ');
const ids = new Map(lexicon.map((s,i)=>[s.toLowerCase(),i]));

// Movie captions allow 48 characters. The original report still uses 32.
const PROJECT_ALLOW_RE = /^[A-Za-z0-9\u4e00-\u9fff][A-Za-z0-9\u4e00-\u9fff._ -]{0,47}$/;
const PROJECT_SECRET_RE = /(?:^|[_ .-])(?:sk|pk|rk|wk|gh[pousr]|glpat|xox[baprs]|hf|npm|pypi)[_-][a-z0-9_-]{8,}|(?:^|[_ .-])(?:github_pat_[a-z0-9_]{8,}|AIza[0-9A-Za-z_-]{12,}|AKIA[0-9A-Z]{12,})|(?:^|[_ .-])(?:bearer|apikey|api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|private[_-]?key|secret[_-]?key|password|passwd|credential)|(?:密钥|秘钥|密码|令牌|口令|凭据|验证码)/i;
const PROJECT_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}(?:-[0-9a-f]{4}(?:-[0-9a-f]{12})?)?$/i;
const PROJECT_HEX_RE = /^[0-9a-f]{16,}$/i;
const PROJECT_NUM_DATE_RE = /^\d+(?:[-_.]\d+)*$/;
const PROJECT_SENSITIVE_EXT_RE = /\.(?:env|pem|key|p12|pfx|crt|cer|jks|kdbx|secret|jsonl|ndjson|json|log|sqlite|db)$/i;
const PROJECT_ROOT_HOME_OR_VOL_RE = /^(?:\/?[a-z]:)?\/(?:users|home|volumes|mnt|media)\/[^/]+$/i;
const PROJECT_ENCODED_PATH_RE = /^(?:proj[_-])?(?:[a-z][-_])?(?:users|home|volumes|mnt|media|private[-_]var|var[-_]folders|library[-_]caches|library[-_]application)[-_]/i;
const GENERIC_DIRS = new Set([
  'home', 'users', 'user', 'mac', 'root', 'admin', 'administrator',
  'desktop', 'downloads', 'download', 'tmp', 'temp', 'documents', 'document',
  'src', 'source', 'app', 'apps', 'applications', 'volumes',
  'var', 'etc', 'usr', 'opt', 'bin', 'lib', 'library', 'system', 'mnt', 'media',
  'workspace', 'workspaces', 'work', 'projects', 'project', 'repos', 'repo',
  'builds', 'build', 'dist', 'out', 'output', 'public', 'default', 'unknown',
  'none', 'null', 'undefined', 'untitled', 'new folder', 'unassigned', 'unattributed',
  '桌面', '下载', '文稿', '文档', '新建文件夹', '未归属工程', '未归属', '其他工程', '未命名', '未命名项目', '未命名工程'
]);
function sanitizeProject(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return '';
  if (/[\u0000-\u001f\u007f<>]/.test(trimmed) || trimmed.includes('://')) return '';
  const normalized = trimmed.replaceAll('\\', '/').replace(/\/+$/, '');
  if (!normalized || PROJECT_ROOT_HOME_OR_VOL_RE.test(normalized)) return '';
  const base = (normalized.includes('/') ? normalized.slice(normalized.lastIndexOf('/') + 1) : normalized).trim();
  if (!base || base.includes('..') || base.endsWith('.')) return '';
  if (!PROJECT_ALLOW_RE.test(base)) return '';
  if (GENERIC_DIRS.has(base.toLowerCase())) return '';
  if (PROJECT_ENCODED_PATH_RE.test(base)) return '';
  if (PROJECT_SENSITIVE_EXT_RE.test(base)) return '';
  if (PROJECT_UUID_RE.test(base) || PROJECT_HEX_RE.test(base) || PROJECT_NUM_DATE_RE.test(base)) return '';
  if (/\d{10,}/.test(base) || PROJECT_SECRET_RE.test(base)) return '';
  return base;
}

const keys = [...ids.keys()].sort((a,b)=>b.length-a.length);
const matcher = new RegExp(keys.filter(s=>/[^a-z0-9]/.test(s)).join('|') +
  '|\\b(?:'+keys.filter(s=>/^[a-z0-9]+$/.test(s)).join('|')+')\\b','gi');
function keywords(clean) {
  const matches = new Set();
  for (const word of clean.match(matcher) || []) matches.add(ids.get(word.toLowerCase()));
  return [...matches];
}

const mask = (list, text) => list.reduce((n, pair, i) => pair[1].test(text) ? n | (1 << i) : n, 0);

export { domains, intents, keywords, lexicon, mask, models, sanitizeProject, tools, topics };
