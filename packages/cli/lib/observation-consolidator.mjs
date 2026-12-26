import { createHash } from 'node:crypto';
import { sha, scopeName, str } from './context-protocol.mjs';
import { redactSecretsDoublePass } from './secret-redactor.mjs';

export const DOMAINS = Object.freeze([
  'ui-web',
  'paper-figures',
  'media-video-tts',
  'infra-builds',
  'security',
  'testing',
  'workflow',
  'general',
]);

export const LAYERS = Object.freeze(['directive', 'experience']);
export const POLARITIES = Object.freeze(['forbid', 'require', 'prefer', 'replace', 'neutral']);

const LAYER_SET = new Set(LAYERS);
const DOMAIN_SET = new Set(DOMAINS);

const POLARITY_PRIORITY = Object.freeze({
  replace: 5,
  forbid: 4,
  require: 3,
  prefer: 2,
  neutral: 1,
});

const COMPATIBLE_POLARITIES = Object.freeze({
  forbid: new Set(['forbid']),
  require: new Set(['require', 'prefer']),
  prefer: new Set(['prefer', 'require']),
  replace: new Set(['replace']),
  neutral: new Set(['neutral']),
});

export const CORRECTION_RULES = Object.freeze([
  Object.freeze({
    id: 'hard_forbid',
    pattern: '严禁/禁止/never',
    category: 'hard_rule',
    layer: 'directive',
    polarity: 'forbid',
    strength: 3,
    re: /(?:严禁|禁止|绝不允许|绝对不能|绝不能|切勿|严厉禁止|禁止使用|\b(?:never\s+(?:use|do|put|run|commit|modify|delete|leak|write|hardcode|store|allow|skip|bypass|ignore)|strictly\s+forbidden|must\s+not|do\s+not\s+ever|prohibited)\b)/i,
  }),
  Object.freeze({
    id: 'stop_repeating',
    pattern: '不要再/别再/stop',
    category: 'antipattern',
    layer: 'directive',
    polarity: 'forbid',
    strength: 3,
    re: /(?:不要再|别再|别老|别总是|不要总是|以后别|以后不要|\b(?:stop\s+(?:doing|using|putting|adding|creating|writing|hardcoding|running)|no\s+longer\s+use)\b)/i,
  }),
  Object.freeze({
    id: 'always_remember',
    pattern: '以后都/始终/记住/always',
    category: 'hard_rule',
    layer: 'directive',
    polarity: 'require',
    strength: 3,
    re: /(?:以后都|后续都|往后都|始终|一律|每次都|每次必须|全部统一|统一默认|记住|牢记|切记|记下来|写进规则|写入规则|(?:^|,\s*)always\s+[a-z]{2,}|\b(?:from\s+now\s+on|always\s+(?:use|run|check|verify|keep|prefer|put|write|include|strip|redact|validate|ensure|set|pass|test|build|avoid|make|return|handle|reject|require)|every\s+time|remember\s+(?:to|that)|keep\s+in\s+mind)\b)/i,
  }),
  Object.freeze({
    id: 'replace_switch',
    pattern: '改用/换成/switch_to/instead_of',
    category: 'workflow',
    layer: 'directive',
    polarity: 'replace',
    strength: 2,
    re: /(?:改用|换成|改为使用|替换为|统一改用|切换成|\b(?:switch\s+to|replace\s+.{1,32}\s+with|use\s+.{1,36}\s+instead(?:\s+of)?|instead\s+of\s+using)\b)/i,
  }),
  Object.freeze({
    id: 'avoid_forbid',
    pattern: '不要/别用/勿用/avoid',
    category: 'antipattern',
    layer: 'directive',
    polarity: 'forbid',
    strength: 2,
    re: /(?:(?<![需能要该会必])不要(?!紧|太|紧要)|别用|别写|别改|别删|别放|别加|别乱|勿用|避免使用|不要使用|\b(?:don't|do\s+not|avoid\s+(?:using|putting|running|creating|writing)|never)\b)/i,
  }),
  Object.freeze({
    id: 'must_require',
    pattern: '必须/务必/must',
    category: 'hard_rule',
    layer: 'directive',
    polarity: 'require',
    strength: 2,
    re: /(?:(?<![是不])必须|务必|一定要|只允许|只能用|确保每次|\b(?:must\s+(?:be|use|run|check|verify|have|keep|include|validate|ensure)|make\s+sure\s+to)\b)/i,
  }),
  Object.freeze({
    id: 'prefer_default',
    pattern: '默认/优先/prefer',
    category: 'preference',
    layer: 'directive',
    polarity: 'prefer',
    strength: 2,
    re: /(?:默认使用|默认放|默认走|默认用|默认开|默认关|设为默认|作为默认|(?<!系统)默认(?!值(?:是|为)|端口是)|优先使用|优先走|优先考虑|优先|首选|\b(?:by\s+default|default\s+to|prefer(?:\s+using|\s+to)?|preferably)\b)/i,
  }),
  Object.freeze({
    id: 'soft_antipattern',
    pattern: '不建议/慎用/discouraged',
    category: 'antipattern',
    layer: 'experience',
    polarity: 'forbid',
    strength: 1,
    re: /(?:不建议|最好别|尽量不要|尽量别|少用|慎用|\b(?:not\s+recommended|discouraged|better\s+not\s+to|try\s+not\s+to|bad\s+practice)\b)/i,
  }),
  Object.freeze({
    id: 'soft_workflow',
    pattern: '建议先/推荐用/best_practice',
    category: 'workflow',
    layer: 'experience',
    polarity: 'prefer',
    strength: 1,
    re: /(?:建议先|最好先|一般先|通常会|习惯用|推荐用|推荐先|\b(?:recommended\s+to|best\s+practice|usually\s+use|better\s+to\s+use|helpful\s+to)\b)/i,
  }),
  Object.freeze({
    id: 'soft_experience',
    pattern: '踩坑/教训/根因/gotcha',
    category: 'experience',
    layer: 'experience',
    polarity: 'neutral',
    strength: 1,
    re: /(?:踩坑|教训|根因|原因在于|实际上是|注意[：:]|小心|容易导致|会导致|很容易|切忌|经验是|实测发现|验证通过|经排查|\b(?:lesson\s+learned|root\s+cause|gotcha|caveat|pitfall|turns\s+out|watch\s+out|be\s+careful|learned\s+that|workaround)\b)/i,
  }),
]);

const STRIP_WRAPPER_TAGS = [
  /<environment_context\b[^>]*>[\s\S]*?<\/environment_context>/gi,
  /<user_info\b[^>]*>[\s\S]*?<\/user_info>/gi,
  /<skills_instructions\b[^>]*>[\s\S]*?<\/skills_instructions>/gi,
  /<permissions\s+instructions\b[^>]*>[\s\S]*?<\/permissions\s+instructions>/gi,
  /<INSTRUCTIONS\b[^>]*>[\s\S]*?<\/INSTRUCTIONS>/g,
  /<session_context\b[^>]*>[\s\S]*?<\/session_context>/gi,
  /<system-reminder\b[^>]*>[\s\S]*?<\/system-reminder>/gi,
  /<local-command-caveat\b[^>]*>[\s\S]*?<\/local-command-caveat>/gi,
  /<AGENTS\.md>[\s\S]*?<\/AGENTS\.md>/gi,
  /<skill\b[^>]*>[\s\S]*?<\/skill>/gi,
  /<external_codex_apps_open_page\b[^>]*>[\s\S]*?<\/external_codex_apps_open_page>/gi,
  /<in-app-browser-context\b[^>]*>[\s\S]*?<\/in-app-browser-context>/gi,
  /<git-context\b[^>]*>[\s\S]*?<\/git-context>/gi,
  /<openbot-developer-instructions\b[^>]*>[\s\S]*?<\/openbot-developer-instructions>/gi,
  /<openbot_saved_memories\b[^>]*>[\s\S]*?<\/openbot_saved_memories>/gi,
  /<user_rules\b[^>]*>[\s\S]*?<\/user_rules>/gi,
  /<RULE\[[^\]]*\]>[\s\S]*?<\/RULE\[[^\]]*\]>/gi,
];

const PURE_SYSTEM_NOISE_PATTERNS = [
  /^\s*(?:The following is a\s*)?<SYSTEM_MESSAGE>[\s\S]*$/i,
  /^\s*\[board\]\s+the latest message is\b/i,
  /^\s*#\s*AGENTS\.md instructions\b/i,
  /^\s*\[plan review\]/i,
  /\bBROWSER_HOST_FACTS\b/,
  /^\s*\[(?:heartbeat|cron|auto-retry|timer|scheduled[- ]task)\]/i,
  /^\s*(?:HEARTBEAT_OK|Read HEARTBEAT\.md)\b/i,
  /^\s*This turn was triggered automatically\b/i,
  /^\s*\[Request interrupted by user(?: for tool use)?\]\s*$/i,
  /^\s*(?:<tool_result>[\s\S]*<\/tool_result>|<function_response>[\s\S]*<\/function_response>)\s*$/i,
  /^\s*(?:Tool output|Function call output|\[Tool Result\]|\[Command output\])\s*:/i,
  /^\s*<codex_internal_context\b[^>]*>[\s\S]*<\/codex_internal_context>\s*$/i,
  /^\s*<task-notification\b[^>]*>[\s\S]*<\/task-notification>\s*$/i,
  /^\s*<subagent_notification\b[^>]*>[\s\S]*<\/subagent_notification>\s*$/i,
  /^\s*<conversation_history_summary\b[^>]*>[\s\S]*<\/conversation_history_summary>\s*$/i,
  /^\s*<cb_summary\b[^>]*>[\s\S]*<\/cb_summary>\s*$/i,
  /^\s*<turn_aborted\b[^>]*>[\s\S]*<\/turn_aborted>\s*$/i,
  /^\s*<notification\b[^>]*>[\s\S]*<\/notification>\s*$/i,
  /^\s*<heartbeat\b[^>]*>[\s\S]*<\/heartbeat>\s*$/i,
  /^\s*<teammate-message\b[^>]*>[\s\S]*<\/teammate-message>\s*$/i,
];

const DELEGATED_MARKER_PATTERNS = [
  /\[botstudio-dispatch\]/i,
  /\[(?:mailbox|bot-handoff|inter-bot|subagent-task)\]/i,
  /^\s*You are (?:a |an (?:autonomous )?)?subagent\b/im,
  /^\s*You have just started\.\s*Your assignment\b/i,
  /^\s*你是OpenBot已批准监督任务的独立执行者/,
  /^\s*只读咨询请求\s+OPENBOT-/i,
  /^\s*只执行以下任务书/,
  /^\s*请按以下任务书(?:独立)?执行/,
  /^\s*(?:TaskId|Task ID|ParentTaskId|ParentRunId|DelegatedBy)\s*:\s*\S+/im,
  /^\s*Role\s*:\s*[^\n]{2,}\n[\s\S]{0,400}^\s*Brief\s*:/im,
  /^\s*Brief\s*:\s*[^\n]{5,}/im,
];

const QUESTION_ONLY_RE = /[?？]\s*$/;
const INTERROGATIVE_FALSE_POS_RE = /(?:需不需要|要不要|是不是不要|是不是|是否需要|为什么不要|怎么不要|默认是什么|默认多少|能不能|可不可以|有没有|请问|[吗呢]\s*$)/;
const EN_INTERROGATIVE_RE = /^(?:should|can|could|would|will|do|does|did|is|are|was|were)\s+(?:i|we|you|they|it|this|that|there)\b|^(?:why\s+not|how\s+about|what\s+about)\b|^(?:what|why|how|which|where|when)\b.*\b(?:use|do|run|need|default|prefer|switch)\b/i;

const DOMAIN_RULES = Object.freeze([
  {
    domain: 'paper-figures',
    primary: /(?:论文配图|论文图|架构图|三线表|booktabs|teaser|latex|bibtex|cvpr|icml|neurips|siggraph|cvmj|arxiv|tikz|图注|糖果色|学术图|图文摘要|subcaption|\b(?:figure|fig\.?\s*\d+|caption|matplotlib|paper\s+figure)\b)/i,
    secondary: /(?:论文|期刊|审稿|投稿|diagram|plot|chart|pdf)/i,
  },
  {
    domain: 'media-video-tts',
    primary: /(?:配音|音色|双语字幕|字幕|宣传片|豆包|doubao|tts|faster-whisper|whisper|ffmpeg|remotion|capcut|wemedia|lyria|voiceover|prores|\b(?:video|audio|voice|subtitle|bgm|sfx|mp4|wav|youtube|bilibili)\b|b站|小红书|公众号)/i,
    secondary: /(?:视频|音频|剪辑|渲染|封面|海报|文案|sound|music|mv)/i,
  },
  {
    domain: 'security',
    primary: /(?:密钥|秘钥|凭据|凭证|令牌|私钥|公钥|脱敏|鉴权|白名单|黑名单|防火墙|secret|api[_-]?key|apikey|password|passwd|credential|oauth|jwt|bearer|private\s*key|pem|redact|redaction|xss|csrf|cors|ssh\s*key)/i,
    secondary: /(?:密码|权限|授权|加密|解密|签名|证书|隐私|安全|漏洞|入侵|token|auth|leak|sandbox)/i,
  },
  {
    domain: 'testing',
    primary: /(?:单元测试|集成测试|回归测试|真机测试|端到端测试|覆盖率|device-doctor|node:test|unit\s*test|e2e|pytest|vitest|jest|assertion|regression)/i,
    secondary: /(?:单测|测试|用例|断言|验收|复现|test|tests|qa|mock|fixture|coverage|verify|verification|benchmark)/i,
  },
  {
    domain: 'ui-web',
    primary: /(?:侧边栏|导航栏|深色模式|浅色模式|暗黑模式|亮色模式|ui-kb|shadcn|tailwind|figma|mastergo|stitch|dark\s*mode|light\s*mode|design\s*system|\b(?:css|scss|html|tsx|jsx|vue|svelte|react|dom|ui|ux)\b)/i,
    secondary: /(?:界面|页面|布局|样式|弹窗|抽屉|按钮|图标|字体|字号|配色|颜色|主题|暗色|亮色|卡片|对比度|响应式|圆角|阴影|边框|canvas|layout|sidebar|modal|drawer|component|frontend|contrast)/i,
  },
  {
    domain: 'infra-builds',
    primary: /(?:\/tmp|\/volumes\/sandisk|sandisk|闪迪|构建目录|构建产物|工作目录|根目录|环境变量|sqlite|node\s*22|docker|nginx|ci\/cd|systemd|launchd|worktree|colab|vram|cuda|\b(?:build|builds|compile|deploy|migration|schema|package\.json|npm|pnpm|yarn|brew|pip|uv)\b)/i,
    secondary: /(?:构建|编译|打包|部署|发布|服务器|容器|镜像|端口|网关|代理|路径|磁盘|依赖|数据库|分支|git|repo|branch|gpu|tpu|ssh)/i,
  },
  {
    domain: 'workflow',
    primary: /(?:openspec|botstudio|openbot|edgedeck|subagent|swarm|派单|回执|工作流|code\s*review|handoff|checklist|proposal|approval)/i,
    secondary: /(?:流程|规范|习惯|协作|汇报|计划|方案|拆解|评审|复核|提交|workflow|process|convention|guideline|review|commit|pr)/i,
  },
]);

const EN_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'while', 'where',
  'which', 'what', 'who', 'whom', 'whose', 'why', 'how', 'that', 'this', 'these', 'those',
  'i', 'me', 'my', 'we', 'our', 'you', 'your', 'he', 'him', 'his', 'she', 'her', 'it', 'its',
  'they', 'them', 'their', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'shall', 'should',
  'can', 'could', 'may', 'might', 'must', 'need', 'to', 'of', 'in', 'on', 'at', 'by',
  'for', 'with', 'about', 'against', 'between', 'into', 'through', 'during', 'before',
  'after', 'from', 'up', 'down', 'out', 'off', 'over', 'under', 'again', 'all', 'any',
  'both', 'each', 'more', 'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only',
  'own', 'same', 'so', 'than', 'too', 'very', 'just', 'also', 'now', 'still', 'yet',
  'even', 'ever', 'never', 'always', 'please', 'don', 'dont', 'avoid', 'prefer',
  'switch', 'instead', 'using', 'use', 'make', 'sure', 'keep', 'mind', 'remember',
  'strictly', 'forbidden', 'prohibited', 'stop', 'doing', 'longer', 'from', 'every',
  'time', 'default', 'recommended', 'practice', 'better', 'redacted', 'private', 'key',
]);

const ZH_CUE_AND_STOP_RE = /(?:请帮我|麻烦你|麻烦|请注意|注意|以后都|后续都|往后都|不要再|别再|以后别|以后不要|严禁|禁止|绝不允许|绝对不能|绝不能|切勿|严厉禁止|禁止使用|始终|一律|每次都|每次必须|全部统一|统一默认|记住|牢记|切记|记下来|写进规则|写入规则|不要使用|不要|别用|别写|别改|别删|别放|别加|别乱|勿用|避免使用|必须|务必|一定要|只允许|只能用|确保每次|改用|换成|改为使用|替换为|统一改用|切换成|默认使用|默认放|默认走|默认用|默认开|默认关|设为默认|作为默认|默认|优先使用|优先走|优先考虑|优先|首选|不建议|最好别|尽量不要|尽量别|少用|慎用|建议先|最好先|一般先|通常会|习惯用|推荐用|推荐先|踩坑|教训|根因|原因在于|实际上是|容易导致|会导致|很容易|切忌|经验是|实测发现|验证通过|经排查|使用|进行|应该|需要|可以|把|将|在|的|了|着|过|和|与|及|跟|或|并|对|为|以|拿|从|到|于|中|里|上|下)/g;

const ZH_EDGE_STOP = new Set([
  '的', '了', '着', '过', '和', '与', '及', '或', '并', '在', '把', '将', '从', '到',
  '于', '对', '为', '以', '用', '把', '被', '让', '给', '中', '里', '上', '下', '不',
  '别', '勿', '都', '也', '就', '再', '还', '很', '太', '更', '最', '要', '会', '能',
]);

const zhSegmenter = new Intl.Segmenter('zh', { granularity: 'word' });

function cleanAndCheckNoise(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return '';
  let text = rawText;

  const replyMatch = text.match(/^\s*<send_user_message_question_reply>\s*([\s\S]*?)\s*<\/send_user_message_question_reply>\s*$/);
  if (replyMatch) {
    try {
      const arr = JSON.parse(replyMatch[1]);
      if (Array.isArray(arr)) {
        const answers = arr
          .map(item => (typeof item?.answer === 'string' ? item.answer.trim() : ''))
          .filter(Boolean);
        text = answers.join('\n');
      }
    } catch {
      return '';
    }
  }

  for (const re of PURE_SYSTEM_NOISE_PATTERNS) {
    if (re.test(text)) return '';
  }

  for (const re of STRIP_WRAPPER_TAGS) {
    text = text.replace(re, ' ');
  }
  text = text.trim();
  if (!text) return '';

  const uqMatch = text.match(/^\s*<user_query>\r?\n?([\s\S]*?)\r?\n?<\/user_query>\s*$/);
  if (uqMatch) text = uqMatch[1].trim();

  if (
    text.startsWith('{') &&
    text.endsWith('}') &&
    /"type"\s*:\s*"(?:tool_result|function_response|system)"/.test(text)
  ) {
    return '';
  }

  for (const re of PURE_SYSTEM_NOISE_PATTERNS) {
    if (re.test(text)) return '';
  }

  for (const re of DELEGATED_MARKER_PATTERNS) {
    if (re.test(text)) return '';
  }

  // Strip fenced code blocks, stack traces, large JSON/base64 blobs, dense build logs
  text = text.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, ' ');
  text = text.replace(/Traceback \(most recent call last\):[\s\S]*?(?=\n\n|$)/g, ' ');
  text = text.replace(/(?:^|\n)(?:[^\n]*(?:Error|Exception):[^\n]*\n)?(?:\s+at\s+[^\n]+(?:\n|$)){3,}/g, '\n');
  text = text.replace(/(?:^|\n)\s*(?:\{[\s\S]{120,}?\}|\[[\s\S]{120,}?\])\s*(?=\n|$)/g, (m) => {
    const t = m.trim();
    try {
      JSON.parse(t);
      return '\n';
    } catch {
      return t.includes('":') && t.length >= 160 ? '\n' : m;
    }
  });
  text = text.replace(/data:[a-z0-9/+.-]+;base64,[A-Za-z0-9+/=]{32,}/gi, ' ');
  text = text.replace(/\b[A-Za-z0-9+/=_-]{80,}\b/g, ' ');

  const lines = text.split(/\r?\n/);
  const kept = [];
  let logRun = [];
  const isLogLine = (line) =>
    /^\s*(?:\[\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}|(?:npm|pnpm|yarn|cargo|pytest|vite|tsc)\s+(?:ERR!|WARN|error)|error\s+TS\d+:|(?:FAIL|PASS|DEBUG|TRACE|INFO|WARN|ERROR)\s+|\+\+\+\s|---\s|@@\s)/.test(line);
  const flushLogs = () => {
    if (logRun.length < 5) kept.push(...logRun);
    logRun = [];
  };
  for (const line of lines) {
    if (isLogLine(line)) logRun.push(line);
    else {
      flushLogs();
      kept.push(line);
    }
  }
  flushLogs();

  return redactSecretsDoublePass(kept.join('\n')).text.trim();
}

function splitCandidateClauses(text) {
  if (!text) return [];
  const clauses = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const strippedLine = rawLine
      .trim()
      .replace(/^(?:[-*•>]+|\d+[.)、])\s+/, '')
      .trim();
    if (!strippedLine) continue;

    // Split by sentence terminators while retaining the terminator to detect questions accurately
    const parts = strippedLine.split(/(?<=[。；;！!？?])|(?<=\.)(?=\s|$)/);
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.length >= 5) clauses.push(trimmed);
    }
  }
  return clauses;
}

function isInterrogative(clause) {
  if (QUESTION_ONLY_RE.test(clause)) return true;
  if (INTERROGATIVE_FALSE_POS_RE.test(clause)) return true;
  if (EN_INTERROGATIVE_RE.test(clause)) return true;
  return false;
}

function tokenizeRuleText(text) {
  const cleaned = redactSecretsDoublePass(text).text
    .replace(/\[REDACTED(?:_[A-Z0-9]+)?\]/g, ' ')
    .replace(/[`'"“”‘’()[\]{}<>]/g, ' ');

  const tokens = new Set();

  // Extract English / path / identifier tokens
  const enMatches = cleaned.toLowerCase().match(/[a-z0-9]+(?:[_.:/-][a-z0-9]+)*/g) || [];
  for (const rawTok of enMatches) {
    const tok = rawTok.replace(/^[._:/-]+|[._:/-]+$/g, '');
    if (tok.length < 2) continue;
    if (/^\d+$/.test(tok)) continue;
    if (EN_STOPWORDS.has(tok)) continue;
    tokens.add(tok);
    // Also add sub-segments for slash/colon identifiers like /tmp or node:test
    if (tok.includes('/') || tok.includes(':')) {
      for (const sub of tok.split(/[/:]+/)) {
        if (sub.length >= 2 && !/^\d+$/.test(sub) && !EN_STOPWORDS.has(sub)) {
          tokens.add(sub);
        }
      }
    }
  }

  // Extract CJK tokens & bigrams from non-cue chunks
  const cjkRuns = cleaned.match(/[\u4e00-\u9fff]+/g) || [];
  for (const run of cjkRuns) {
    const chunks = run.replace(ZH_CUE_AND_STOP_RE, ' ').split(/\s+/).filter(Boolean);
    for (const chunk of chunks) {
      if (chunk.length < 2) continue;
      for (const seg of zhSegmenter.segment(chunk)) {
        if (seg.isWordLike && seg.segment.length >= 2) {
          tokens.add(seg.segment);
        }
      }
      if (chunk.length <= 4 && !ZH_EDGE_STOP.has(chunk[0]) && !ZH_EDGE_STOP.has(chunk[chunk.length - 1])) {
        tokens.add(chunk);
      }
      for (let i = 0; i <= chunk.length - 2; i++) {
        const bi = chunk.slice(i, i + 2);
        if (!ZH_EDGE_STOP.has(bi[0]) && !ZH_EDGE_STOP.has(bi[1])) {
          tokens.add(bi);
        }
      }
    }
  }

  return Array.from(tokens).slice(0, 64);
}

function deriveSubject(canonicalText, tokens) {
  const stripped = canonicalText
    .replace(ZH_CUE_AND_STOP_RE, ' ')
    .replace(/\b(?:from\s+now\s+on|by\s+default|default\s+to|make\s+sure\s+to|keep\s+in\s+mind|remember\s+to|switch\s+to|instead\s+of|do\s+not\s+ever|must\s+not|strictly\s+forbidden|never|always|must|prefer|avoid|don't|do\s+not|stop\s+using|stop\s+doing|use|using)\b/gi, ' ')
    .replace(/\[REDACTED(?:_[A-Z0-9]+)?\]/g, ' ')
    .replace(/[^\p{L}\p{N}_.:/-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  if (stripped.length >= 2) {
    return stripped.slice(0, 80);
  }
  return tokens.slice(0, 6).join(' ').slice(0, 80) || 'general-rule';
}

function normalizeCanonicalClause(clause) {
  let out = clause
    .replace(/[。；;！!]+$/g, '')
    .replace(/^(?:请帮我|麻烦你|麻烦|请问|注意一下)[，,：:\s]*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  out = redactSecretsDoublePass(out).text;
  if (out.length > 240) out = out.slice(0, 239) + '…';
  return out;
}

function pickBestRule(clause) {
  let best = null;
  for (const rule of CORRECTION_RULES) {
    if (!rule.re.test(clause)) continue;
    if (!best) {
      best = rule;
      continue;
    }
    if (rule.strength !== best.strength) {
      if (rule.strength > best.strength) best = rule;
      continue;
    }
    if (rule.layer !== best.layer) {
      if (rule.layer === 'directive') best = rule;
      continue;
    }
    if ((POLARITY_PRIORITY[rule.polarity] || 0) > (POLARITY_PRIORITY[best.polarity] || 0)) {
      best = rule;
    }
  }
  return best;
}

export function classifyDomain(text) {
  if (typeof text !== 'string' || !text.trim()) return 'general';
  let bestDomain = 'general';
  let bestScore = 0;

  for (const entry of DOMAIN_RULES) {
    let score = 0;
    if (entry.primary.test(text)) score += 3;
    if (entry.secondary.test(text)) score += 1;
    // Prefer specific technical domains over generic workflow when tied on weak secondary cues
    if (score > bestScore) {
      bestScore = score;
      bestDomain = entry.domain;
    }
  }

  return bestDomain;
}

export function extractStandardsFromText(rawText) {
  const cleaned = cleanAndCheckNoise(rawText);
  if (!cleaned) return [];

  const clauses = splitCandidateClauses(cleaned);
  const results = [];
  const seenCanonical = new Set();

  for (const rawClause of clauses) {
    if (isInterrogative(rawClause)) continue;
    const canonicalText = normalizeCanonicalClause(rawClause);
    if (canonicalText.length < 5 || canonicalText.length > 350) continue;
    if (isInterrogative(canonicalText)) continue;

    const rule = pickBestRule(canonicalText);
    if (!rule) continue;

    const tokens = tokenizeRuleText(canonicalText);
    if (tokens.length === 0) continue;

    const dedupKey = `${rule.layer}:${rule.polarity}:${canonicalText.toLowerCase()}`;
    if (seenCanonical.has(dedupKey)) continue;
    seenCanonical.add(dedupKey);

    const excerptRaw = redactSecretsDoublePass(rawClause.replace(/\s+/g, ' ').trim()).text;
    const excerpt = excerptRaw.length > 280 ? excerptRaw.slice(0, 279) + '…' : excerptRaw;
    const domain = classifyDomain(canonicalText);
    const subject = deriveSubject(canonicalText, tokens);

    results.push({
      category: rule.category,
      layer: rule.layer,
      polarity: rule.polarity,
      strength: rule.strength,
      domain,
      subject,
      canonicalText,
      tokens,
      excerpt,
    });
  }

  return results;
}

export function initObservationTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ctx_reflect_cursors (
      scope_key TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      scope TEXT NOT NULL,
      last_occurred_at TEXT,
      processed_ids TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ctx_observations (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      scope TEXT NOT NULL,
      project_ref TEXT,
      domain TEXT NOT NULL,
      layer TEXT NOT NULL,
      category TEXT NOT NULL,
      polarity TEXT NOT NULL,
      subject TEXT NOT NULL,
      canonical_text TEXT NOT NULL,
      tokens_json TEXT NOT NULL,
      hit_count INTEGER NOT NULL DEFAULT 1,
      strength INTEGER NOT NULL DEFAULT 1,
      confidence TEXT NOT NULL,
      latest_evidence_id TEXT NOT NULL,
      evidence_refs_json TEXT NOT NULL,
      proposal_id TEXT,
      state TEXT NOT NULL DEFAULT 'active',
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ctx_observations_scope
      ON ctx_observations(provider, scope, project_ref, state);
  `);
}

export function clearObservationsForScope(db, provider, scope) {
  const p = scopeName(provider, 'provider');
  const s = scopeName(scope, 'scope');
  initObservationTables(db);
  const savepoint = 'obs_clear_' + createHash('sha256').update(`${p}\0${s}`).digest('hex').slice(0, 8);
  db.exec(`SAVEPOINT ${savepoint}`);
  try {
    db.prepare('DELETE FROM ctx_observations WHERE provider = ? AND scope = ?').run(p, s);
    db.prepare('DELETE FROM ctx_reflect_cursors WHERE provider = ? AND scope = ?').run(p, s);
    db.exec(`RELEASE ${savepoint}`);
  } catch (err) {
    db.exec(`ROLLBACK TO ${savepoint}`);
    db.exec(`RELEASE ${savepoint}`);
    throw err;
  }
}

function tableExists(db, tableName) {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?").get(tableName)
  );
}

function tokenOverlapScore(tokensA, tokensB) {
  const setA = tokensA instanceof Set ? tokensA : new Set(tokensA);
  const setB = tokensB instanceof Set ? tokensB : new Set(tokensB);
  if (setA.size === 0 || setB.size === 0) return { dice: 0, jaccard: 0, intersection: 0 };
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection += 1;
  }
  const dice = (2 * intersection) / (setA.size + setB.size);
  const union = setA.size + setB.size - intersection;
  const jaccard = union === 0 ? 0 : intersection / union;
  return { dice, jaccard, intersection };
}

function isPolarityCompatible(polA, polB) {
  const allowed = COMPATIBLE_POLARITIES[polA];
  return allowed ? allowed.has(polB) : polA === polB;
}

function computeConfidence(hitCount, strength) {
  if (hitCount >= 3 || strength >= 3) return 'high';
  if (hitCount >= 2) return 'medium';
  return 'low';
}

function parseProcessedPairs(rawJson) {
  const map = new Map();
  if (!rawJson) return map;
  try {
    const arr = JSON.parse(rawJson);
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (typeof item !== 'string') continue;
        const idx = item.lastIndexOf(':');
        if (idx > 0) {
          map.set(item.slice(0, idx), item.slice(idx + 1));
        }
      }
    }
  } catch {
    return new Map();
  }
  return map;
}

function serializeProcessedPairs(map) {
  const arr = [];
  for (const [id, digest] of map.entries()) {
    arr.push(`${id}:${digest}`);
  }
  return JSON.stringify(arr);
}

function formatObservationRow(row) {
  return {
    id: row.id,
    provider: row.provider,
    scope: row.scope,
    projectRef: row.project_ref ?? null,
    domain: row.domain,
    layer: row.layer,
    category: row.category,
    polarity: row.polarity,
    subject: row.subject,
    canonicalText: row.canonical_text,
    tokens: safeJsonParse(row.tokens_json, []),
    hitCount: row.hit_count,
    strength: row.strength,
    confidence: row.confidence,
    latestEvidenceId: row.latest_evidence_id,
    evidenceRefs: safeJsonParse(row.evidence_refs_json, []),
    proposalId: row.proposal_id ?? null,
    state: row.state,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
  };
}

function safeJsonParse(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function buildProposalPayload(obs) {
  const kind = obs.layer === 'directive' ? 'Decision' : 'Lesson';
  const cleanCanonical = redactSecretsDoublePass(obs.canonical_text).text;
  const rawTitle = `[${obs.domain}] ${cleanCanonical}`;
  const title = str(rawTitle.length > 140 ? rawTitle.slice(0, 139) + '…' : rawTitle, 500, 'proposal title');

  const refs = safeJsonParse(obs.evidence_refs_json, []);
  // Keep up to 20 distinct evidence IDs, prioritizing most recent + earliest anchor
  const distinctById = new Map();
  for (const ref of refs) {
    if (ref?.id) distinctById.set(ref.id, ref);
  }
  const allRefs = Array.from(distinctById.values());
  const boundedRefs = allRefs.length <= 20 ? allRefs : allRefs.slice(-20);
  const evidenceIds = boundedRefs.map(r => r.id);

  const excerptLines = boundedRefs.map((r) => {
    const cleanExcerpt = redactSecretsDoublePass(r.excerpt || '').text.slice(0, 260);
    return `- [${r.id}] (${r.occurredAt || 'unknown'}) ${cleanExcerpt}`;
  });

  const bodyLines = [
    `Domain: ${obs.domain}`,
    `Layer: ${obs.layer}`,
    `Polarity: ${obs.polarity}`,
    `Category: ${obs.category}`,
    `Hits: ${obs.hit_count}`,
    `Strength: ${obs.strength}`,
    `Confidence: ${obs.confidence}`,
    `Latest Evidence: ${obs.latest_evidence_id}`,
    `Rule: ${cleanCanonical}`,
    '',
    'Evidence Excerpts:',
    ...excerptLines,
  ];
  let body = redactSecretsDoublePass(bodyLines.join('\n')).text;
  if (body.length > 15500) body = body.slice(0, 15499) + '…';

  return { kind, title, body, evidenceIds };
}

const GENERIC_TARGET_NOUNS = new Set([
  'always', 'never', 'must', 'prefer', 'switch', 'avoid', 'stop', 'keep', 'remember',
  'make', 'sure', 'don', 'dont', 'do', 'use', 'using', 'default', 'strictly',
  'forbidden', 'prohibited', 'from', 'now', 'every', 'time', 'root', 'work',
  'workaround', 'lesson', 'learned', 'note', 'redacted', 'api', 'url', 'cli',
  'ui', 'ux', 'json', 'sql', 'unit', 'test', 'tests', 'testing', 'file', 'files',
  'dir', 'directory', 'folder', 'path', 'paths', 'code', 'mode', 'rule', 'rules',
  'tool', 'tools', 'local', 'built', 'custom', 'source', 'output', 'build', 'builds',
  'config', 'log', 'logs', 'env', 'the', 'this', 'that', 'all', 'any', 'new', 'old',
  '目录', '文件', '路径', '代码', '仓库', '日志', '引擎', '框架', '工具', '模式',
  '测试', '单元测试', '构建', '构建产物', '输出目录', '配置', '配置文件', '中文', '配音',
]);

function extractTargetAnchors(text) {
  const paths = new Set();
  const identifiers = new Set();
  if (typeof text !== 'string' || !text) return { paths, identifiers };

  const cleaned = redactSecretsDoublePass(text).text
    .replace(/\[REDACTED(?:_[A-Z0-9]+)?\]/g, ' ');

  // 1. Filesystem paths (e.g. /opt/builds/alpha, /Volumes/Example/Builds, /tmp)
  const pathRe = /(?:^|[\s"'`(\[=:,]|(?<=[\u4e00-\u9fff]))((?:~\/|\/)[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*)/g;
  let m;
  while ((m = pathRe.exec(cleaned)) !== null) {
    const p = m[1].replace(/\/+$/, '').toLowerCase();
    if (p.length >= 2) paths.add(p);
  }

  // Mask matched paths so path segments don't double as generic identifiers
  const withoutPaths = cleaned.replace(pathRe, ' ');

  // 2. Colon/dot/hyphen technical identifiers (e.g. node:test, context-store.mjs, ui-kb)
  const techRe = /\b[a-zA-Z][a-zA-Z0-9]*(?:[:._-][a-zA-Z0-9]+)+\b/g;
  while ((m = techRe.exec(withoutPaths)) !== null) {
    const tok = m[0].toLowerCase();
    if (!GENERIC_TARGET_NOUNS.has(tok)) identifiers.add(tok);
  }

  // 3. Capitalized tool/proper identifiers (e.g. Jest, Vitest, Puppeteer, SQLite, Docker)
  const capRe = /\b[A-Z][A-Za-z0-9]{1,}\b/g;
  while ((m = capRe.exec(withoutPaths)) !== null) {
    const tok = m[0].toLowerCase();
    if (!GENERIC_TARGET_NOUNS.has(tok) && !EN_STOPWORDS.has(tok)) {
      identifiers.add(tok);
    }
  }

  // 4. Explicit verb-introduced targets (handles lowercase English & CJK brand/tool names)
  const enObjRe = /\b(?:use|using|prefer|default\s+to|switch\s+to|instead\s+of|replace)\s+([a-z0-9][a-z0-9._:-]{1,30})\b/gi;
  while ((m = enObjRe.exec(withoutPaths)) !== null) {
    const tok = m[1].replace(/^[._:-]+|[._:-]+$/g, '').toLowerCase();
    if (tok.length >= 2 && !/^\d+(?:\.\d+)*$/.test(tok) && !GENERIC_TARGET_NOUNS.has(tok) && !EN_STOPWORDS.has(tok)) {
      identifiers.add(tok);
    }
  }

  const zhObjRe = /(?:使用|采用|改用|换成|设为|输出到|放到|写入|(?:都|只|别|勿|改|优先|默认|统一|一律|必须)用)\s*([a-zA-Z0-9._:-]{2,30}|[\u4e00-\u9fff]{2,6})/g;
  while ((m = zhObjRe.exec(withoutPaths)) !== null) {
    const tok = m[1].toLowerCase();
    if (tok.length >= 2 && !/^\d+(?:\.\d+)*$/.test(tok) && !GENERIC_TARGET_NOUNS.has(tok) && !EN_STOPWORDS.has(tok)) {
      identifiers.add(tok);
    }
  }

  return { paths, identifiers };
}

function hasDistinctTargetConflict(anchorsA, anchorsB) {
  if (anchorsA.paths.size > 0 && anchorsB.paths.size > 0) {
    let anyPathShared = false;
    for (const p of anchorsA.paths) {
      if (anchorsB.paths.has(p)) {
        anyPathShared = true;
        break;
      }
    }
    if (!anyPathShared) return true;
  }

  if (anchorsA.identifiers.size > 0 && anchorsB.identifiers.size > 0) {
    let aHasUnique = false;
    for (const id of anchorsA.identifiers) {
      if (!anchorsB.identifiers.has(id)) {
        aHasUnique = true;
        break;
      }
    }
    let bHasUnique = false;
    for (const id of anchorsB.identifiers) {
      if (!anchorsA.identifiers.has(id)) {
        bHasUnique = true;
        break;
      }
    }
    if (aHasUnique && bHasUnique) return true;
  }

  return false;
}

function normalizeRuleCompare(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[。；;！!.,，\s]+/g, ' ')
    .trim();
}

function getProposalState(db, proposalId) {
  if (!proposalId || !tableExists(db, 'ctx_proposals')) return null;
  const row = db.prepare('SELECT state FROM ctx_proposals WHERE id = ?').get(proposalId);
  return row?.state ?? null;
}

function isProposalEditable(db, proposalId) {
  const state = getProposalState(db, proposalId);
  if (state === null) return true;
  return state === 'pending';
}

export function consolidateObservations(db, opts = {}, hooks = {}) {
  const provider = scopeName(opts.provider ?? 'local', 'provider');
  const scope = scopeName(opts.scope ?? 'personal', 'scope');
  const project = opts.project ?? null;
  if (project !== null && (typeof project !== 'string' || !project.trim() || project.includes('\0'))) {
    throw Error('Invalid project filter');
  }
  const full = Boolean(opts.full);
  const minHits = opts.minHits ?? 2;
  if (!Number.isSafeInteger(minHits) || minHits < 1) {
    throw Error('Invalid minHits');
  }
  const autoProposeHighStrength = opts.autoProposeHighStrength !== false;
  const similarityThreshold = opts.similarityThreshold ?? 0.45;
  if (typeof similarityThreshold !== 'number' || !Number.isFinite(similarityThreshold) || similarityThreshold <= 0 || similarityThreshold > 1) {
    throw Error('Invalid similarityThreshold');
  }

  initObservationTables(db);

  const cursorKey = project ? `${provider}:${scope}:${project}` : `${provider}:${scope}`;
  const existingCursor = db.prepare('SELECT * FROM ctx_reflect_cursors WHERE scope_key = ?').get(cursorKey);
  const processedMap = full ? new Map() : parseProcessedPairs(existingCursor?.processed_ids);

  const hasInputsTable = tableExists(db, 'inputs');
  const baseSelect = hasInputsTable
    ? 'SELECT n.id, n.provider, n.scope, n.project_ref, n.occurred_at, n.digest, COALESCE(n.body, i.text) AS effective_body FROM ctx_nodes n LEFT JOIN inputs i ON n.input_id = i.id'
    : 'SELECT n.id, n.provider, n.scope, n.project_ref, n.occurred_at, n.digest, n.body AS effective_body FROM ctx_nodes n';

  const sqlArgs = [provider, scope];
  let whereSql = " WHERE n.provider = ? AND n.scope = ? AND n.origin = 'source' AND n.kind = 'Evidence' AND COALESCE(n.lifecycle_state,'') <> 'hard-revoke' AND COALESCE(n.status,'') <> 'hard-revoke'";
  if (project !== null) {
    whereSql += ' AND n.project_ref = ?';
    sqlArgs.push(project);
  }
  whereSql += " ORDER BY COALESCE(n.occurred_at, '') ASC, n.id ASC";

  const evidenceRows = db.prepare(baseSelect + whereSql).all(...sqlArgs);
  const scannedEvidence = evidenceRows.length;

  // Load active observations for this (provider, scope[, project]) into memory for clustering
  const obsSqlArgs = [provider, scope];
  let obsSql = "SELECT * FROM ctx_observations WHERE provider = ? AND scope = ? AND state = 'active'";
  if (project !== null) {
    obsSql += ' AND project_ref = ?';
    obsSqlArgs.push(project);
  }
  const activeObs = db.prepare(obsSql).all(...obsSqlArgs).map((row) => ({
    ...row,
    _tokens: new Set(safeJsonParse(row.tokens_json, [])),
    _refs: safeJsonParse(row.evidence_refs_json, []),
    _anchors: extractTargetAnchors(row.canonical_text),
    _proposalState: row.proposal_id ? getProposalState(db, row.proposal_id) : null,
    _newEvidenceForProposal: false,
    _needsProposalCheck: false,
  }));

  const nowIso = new Date().toISOString();
  let newlyProcessed = 0;
  let extractedStatements = 0;
  let observationsCreated = 0;
  let observationsUpdated = 0;
  let lastOccurredAt = full ? null : (existingCursor?.last_occurred_at ?? null);
  const touchedObservations = new Set();

  for (const ev of evidenceRows) {
    const prevDigest = processedMap.get(ev.id);
    if (!full && prevDigest === ev.digest) {
      continue;
    }

    newlyProcessed += 1;
    processedMap.set(ev.id, ev.digest);
    if (ev.occurred_at && (!lastOccurredAt || ev.occurred_at > lastOccurredAt)) {
      lastOccurredAt = ev.occurred_at;
    }

    const bodyText = typeof ev.effective_body === 'string' ? ev.effective_body : '';
    const statements = extractStandardsFromText(bodyText);
    extractedStatements += statements.length;

    const evProjectRef = ev.project_ref ?? null;
    const evSeenAt = ev.occurred_at || nowIso;

    for (const stmt of statements) {
      const stmtTokenSet = new Set(stmt.tokens);
      const stmtAnchors = extractTargetAnchors(stmt.canonicalText);
      let matched = null;
      let bestScore = -1;

      for (const candidate of activeObs) {
        if ((candidate.project_ref ?? null) !== evProjectRef) continue;
        if (candidate.layer !== stmt.layer) continue;
        if (!isPolarityCompatible(candidate.polarity, stmt.polarity)) continue;
        if (hasDistinctTargetConflict(candidate._anchors, stmtAnchors)) continue;

        const exactSubjectMatch =
          candidate.subject === stmt.subject &&
          candidate.domain === stmt.domain &&
          candidate.subject !== 'general-rule';

        const sameEvidenceAlreadyTracked = candidate._refs.some(r => r.id === ev.id);
        const propState = candidate._proposalState;
        if (!sameEvidenceAlreadyTracked && propState && propState !== 'pending') {
          if (propState !== 'approved') continue;
          const exactCanonicalMatch =
            normalizeRuleCompare(candidate.canonical_text) === normalizeRuleCompare(stmt.canonicalText);
          if (!exactSubjectMatch && !exactCanonicalMatch) continue;
        }

        const { dice, jaccard, intersection } = tokenOverlapScore(candidate._tokens, stmtTokenSet);
        const sim = Math.max(dice, jaccard);
        const tokenMatch = sim >= similarityThreshold && (intersection >= 2 || (candidate._tokens.size === 1 && stmtTokenSet.size === 1));

        if (!exactSubjectMatch && !tokenMatch) continue;

        const rankScore = exactSubjectMatch ? 1 + sim : sim;
        if (rankScore > bestScore) {
          bestScore = rankScore;
          matched = candidate;
        }
      }

      const evRef = {
        id: ev.id,
        digest: ev.digest,
        occurredAt: ev.occurred_at ?? null,
        excerpt: stmt.excerpt,
      };

      if (matched) {
        const existingIdx = matched._refs.findIndex(r => r.id === ev.id);
        let evidenceAddedOrChanged = false;
        if (existingIdx === -1) {
          matched._refs.push(evRef);
          evidenceAddedOrChanged = true;
        } else if (matched._refs[existingIdx].digest !== ev.digest || matched._refs[existingIdx].excerpt !== evRef.excerpt) {
          matched._refs[existingIdx] = evRef;
          evidenceAddedOrChanged = true;
        }

        const nextHitCount = matched._refs.length;
        const nextStrength = Math.max(matched.strength, stmt.strength);
        const nextConfidence = computeConfidence(nextHitCount, nextStrength);
        for (const t of stmt.tokens) {
          if (matched._tokens.size < 64) matched._tokens.add(t);
        }

        const nextTokensJson = JSON.stringify(Array.from(matched._tokens));
        const nextRefsJson = JSON.stringify(matched._refs);
        const nextLatestId = evidenceAddedOrChanged ? ev.id : matched.latest_evidence_id;
        const nextFirstSeen = evSeenAt < matched.first_seen_at ? evSeenAt : matched.first_seen_at;
        const nextLastSeen = evSeenAt > matched.last_seen_at ? evSeenAt : matched.last_seen_at;

        if (
          evidenceAddedOrChanged ||
          nextStrength !== matched.strength ||
          nextConfidence !== matched.confidence
        ) {
          matched.hit_count = nextHitCount;
          matched.strength = nextStrength;
          matched.confidence = nextConfidence;
          matched.latest_evidence_id = nextLatestId;
          matched.evidence_refs_json = nextRefsJson;
          matched.tokens_json = nextTokensJson;
          matched.first_seen_at = nextFirstSeen;
          matched.last_seen_at = nextLastSeen;
          if (evidenceAddedOrChanged) {
            matched._newEvidenceForProposal = true;
          }
          matched._needsProposalCheck = true;

          db.prepare(
            `UPDATE ctx_observations
             SET tokens_json = ?, hit_count = ?, strength = ?, confidence = ?,
                 latest_evidence_id = ?, evidence_refs_json = ?, first_seen_at = ?, last_seen_at = ?
             WHERE id = ?`
          ).run(
            matched.tokens_json,
            matched.hit_count,
            matched.strength,
            matched.confidence,
            matched.latest_evidence_id,
            matched.evidence_refs_json,
            matched.first_seen_at,
            matched.last_seen_at,
            matched.id
          );

          if (!touchedObservations.has(matched.id)) {
            touchedObservations.add(matched.id);
            observationsUpdated += 1;
          }
        }
      } else {
        let obsId = sha([
          'obs',
          provider,
          scope,
          evProjectRef ?? '',
          stmt.domain,
          stmt.layer,
          stmt.polarity,
          stmt.subject,
          stmt.canonicalText,
        ]);
        if (db.prepare('SELECT 1 FROM ctx_observations WHERE id = ?').get(obsId)) {
          obsId = sha([obsId, ev.id, ev.digest]);
        }
        const refs = [evRef];
        const hitCount = 1;
        const confidence = computeConfidence(hitCount, stmt.strength);
        const tokensJson = JSON.stringify(stmt.tokens);
        const refsJson = JSON.stringify(refs);

        const obsObj = {
          id: obsId,
          provider,
          scope,
          project_ref: evProjectRef,
          domain: stmt.domain,
          layer: stmt.layer,
          category: stmt.category,
          polarity: stmt.polarity,
          subject: stmt.subject,
          canonical_text: stmt.canonicalText,
          tokens_json: tokensJson,
          hit_count: hitCount,
          strength: stmt.strength,
          confidence,
          latest_evidence_id: ev.id,
          evidence_refs_json: refsJson,
          proposal_id: null,
          state: 'active',
          first_seen_at: evSeenAt,
          last_seen_at: evSeenAt,
          _tokens: new Set(stmt.tokens),
          _refs: refs,
          _anchors: stmtAnchors,
          _proposalState: null,
          _newEvidenceForProposal: true,
          _needsProposalCheck: true,
        };

        db.prepare(
          `INSERT INTO ctx_observations (
            id, provider, scope, project_ref, domain, layer, category, polarity, subject,
            canonical_text, tokens_json, hit_count, strength, confidence, latest_evidence_id,
            evidence_refs_json, proposal_id, state, first_seen_at, last_seen_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          obsObj.id,
          obsObj.provider,
          obsObj.scope,
          obsObj.project_ref,
          obsObj.domain,
          obsObj.layer,
          obsObj.category,
          obsObj.polarity,
          obsObj.subject,
          obsObj.canonical_text,
          obsObj.tokens_json,
          obsObj.hit_count,
          obsObj.strength,
          obsObj.confidence,
          obsObj.latest_evidence_id,
          obsObj.evidence_refs_json,
          obsObj.proposal_id,
          obsObj.state,
          obsObj.first_seen_at,
          obsObj.last_seen_at
        );

        activeObs.push(obsObj);
        touchedObservations.add(obsObj.id);
        observationsCreated += 1;
      }
    }
  }

  let proposalsCreated = 0;
  let proposalsUpdated = 0;

  for (const obs of activeObs) {
    if (!obs._needsProposalCheck) continue;
    const meetsThreshold = obs.hit_count >= minHits || (autoProposeHighStrength && obs.strength >= 3);
    if (!meetsThreshold) continue;

    if (!obs.proposal_id && typeof hooks.proposeFn === 'function') {
      const payload = buildProposalPayload(obs);
      const created = hooks.proposeFn(payload);
      const proposalId = typeof created === 'string' ? created : (created?.id ?? null);
      if (proposalId) {
        obs.proposal_id = proposalId;
        obs._proposalState = getProposalState(db, proposalId) ?? 'pending';
        db.prepare('UPDATE ctx_observations SET proposal_id = ? WHERE id = ?').run(proposalId, obs.id);
        proposalsCreated += 1;
        if (typeof hooks.onProposalReadyFn === 'function') {
          hooks.onProposalReadyFn({
            action: 'created',
            proposalId,
            ...payload,
            observation: formatObservationRow(obs),
          });
        }
      }
    } else if (
      obs.proposal_id &&
      obs._newEvidenceForProposal &&
      typeof hooks.updatePendingProposalFn === 'function' &&
      isProposalEditable(db, obs.proposal_id)
    ) {
      const payload = buildProposalPayload(obs);
      const note = `Updated with ${obs.hit_count} evidence hits (latest: ${obs.latest_evidence_id})`;
      hooks.updatePendingProposalFn({
        id: obs.proposal_id,
        title: payload.title,
        body: payload.body,
        evidenceIds: payload.evidenceIds,
        note,
      });
      proposalsUpdated += 1;
      if (typeof hooks.onProposalReadyFn === 'function') {
        hooks.onProposalReadyFn({
          action: 'updated',
          proposalId: obs.proposal_id,
          ...payload,
          note,
          observation: formatObservationRow(obs),
        });
      }
    }
  }

  const cursorUpdatedAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO ctx_reflect_cursors (scope_key, provider, scope, last_occurred_at, processed_ids, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(scope_key) DO UPDATE SET
       provider = excluded.provider,
       scope = excluded.scope,
       last_occurred_at = excluded.last_occurred_at,
       processed_ids = excluded.processed_ids,
       updated_at = excluded.updated_at`
  ).run(cursorKey, provider, scope, lastOccurredAt, serializeProcessedPairs(processedMap), cursorUpdatedAt);

  return {
    provider,
    scope,
    mode: full ? 'full' : 'incremental',
    scannedEvidence,
    newlyProcessed,
    extractedStatements,
    observationsCreated,
    observationsUpdated,
    proposalsCreated,
    proposalsUpdated,
    cursorUpdatedAt,
  };
}

export function listObservations(db, opts = {}) {
  if (!tableExists(db, 'ctx_observations')) return [];

  const clauses = [];
  const args = [];

  if (opts.provider !== undefined && opts.provider !== null) {
    clauses.push('provider = ?');
    args.push(scopeName(opts.provider, 'provider'));
  }
  if (opts.scope !== undefined && opts.scope !== null) {
    clauses.push('scope = ?');
    args.push(scopeName(opts.scope, 'scope'));
  }
  if (opts.project !== undefined && opts.project !== null) {
    clauses.push('project_ref = ?');
    args.push(String(opts.project));
  }
  if (opts.domain !== undefined && opts.domain !== null) {
    if (!DOMAIN_SET.has(opts.domain)) throw Error(`Invalid domain: ${String(opts.domain)}`);
    clauses.push('domain = ?');
    args.push(opts.domain);
  }
  if (opts.layer !== undefined && opts.layer !== null) {
    if (!LAYER_SET.has(opts.layer)) throw Error(`Invalid layer: ${String(opts.layer)}`);
    clauses.push('layer = ?');
    args.push(opts.layer);
  }
  if (opts.state !== undefined && opts.state !== null) {
    clauses.push('state = ?');
    args.push(String(opts.state));
  }
  if (opts.minHits !== undefined && opts.minHits !== null) {
    if (!Number.isSafeInteger(opts.minHits) || opts.minHits < 0) throw Error('Invalid minHits');
    clauses.push('hit_count >= ?');
    args.push(opts.minHits);
  }

  const limit = opts.limit ?? 50;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
    throw Error('Invalid limit');
  }

  const whereSql = clauses.length > 0 ? 'WHERE ' + clauses.join(' AND ') : '';
  const sql = `SELECT * FROM ctx_observations ${whereSql} ORDER BY hit_count DESC, strength DESC, last_seen_at DESC, id ASC LIMIT ?`;
  return db.prepare(sql).all(...args, limit).map(formatObservationRow);
}
