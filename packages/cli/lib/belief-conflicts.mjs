import { sha, identity, scopeName, str, revision, PROPOSAL_KINDS } from './context-protocol.mjs';
import { redactSecretsDoublePass } from './secret-redactor.mjs';
import { proposalToPromotionCandidate } from './promotion-candidate.mjs';

export const CONFLICT_TYPES = Object.freeze(['polarity-flip', 'replacement', 'default-override']);
export const CONFLICT_STATES = Object.freeze(['open', 'resolved-supersede', 'resolved-keep', 'dismissed']);

const VALID_ACTIONS = new Set(['supersede', 'keep-old', 'coexist']);
const VALID_DOMAINS = new Set([
  'ui-web',
  'paper-figures',
  'media-video-tts',
  'infra-builds',
  'security',
  'testing',
  'workflow',
  'general',
]);
const VALID_POLARITIES = new Set(['forbid', 'require', 'prefer', 'replace', 'neutral']);

const GENERIC_CATEGORY_NOUNS = new Set([
  'tts', 'css', 'js', 'ts', 'api', 'cli', 'db', 'ui', 'ux', 'test', 'tests',
  'code', 'file', 'files', 'app', 'tool', 'tools', 'model', 'models', 'dir',
  'directory', 'path', 'framework', 'database', 'canvas', 'voice', 'engine',
  'project', 'system', 'rule', 'rules', 'default', 'defaults', 'package',
  'redacted', 'redacted_private_key', 'category', 'strength', 'confidence',
  'hits', 'domain', 'layer', 'polarity', 'canonical',
  ...VALID_DOMAINS,
]);

const EN_STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'for', 'with', 'that', 'this', 'from', 'into',
  'never', 'always', 'must', 'not', 'dont', 'don', 'should', 'prefer', 'preferred',
  'default', 'defaults', 'instead', 'rather', 'than', 'use', 'using', 'used',
  'avoid', 'forbid', 'forbidden', 'prohibit', 'prohibited', 'ban', 'banned',
  'require', 'required', 'mandatory', 'enforce', 'enforced', 'strictly', 'only',
  'disallow', 'disallowed', 'recommend', 'recommended', 'favor', 'switch',
  'migrate', 'replace', 'is', 'are', 'be', 'to', 'of', 'in', 'on', 'as', 'by',
  'at', 'it', 'its', 'all', 'any', 'our', 'your', 'when', 'where', 'please',
  'can', 'will', 'would', 'could', 'may', 'might', 'no', 'longer', 'stop',
]);

const CJK_STOPWORDS = [
  '严禁', '禁止', '不得', '切勿', '绝不', '决不', '不要再', '不要', '别再用', '别用',
  '禁用', '不可', '杜绝', '避免使用', '勿用', '必须', '务必', '一律', '强制',
  '始终', '永远', '只能', '仅允许', '严格要求', '默认使用', '默认采用', '默认为',
  '默认是', '默认', '优先使用', '优先', '推荐使用', '推荐', '建议', '倾向', '首选',
  '偏好', '改用', '换用', '换成', '替换为', '替代', '取代', '代替', '切到', '切换到',
  '迁移到', '升级为', '淘汰', '使用', '采用', '进行', '可以', '应该', '需要', '我们',
  '所有', '以及', '或者', '如果', '但是', '因为', '所以', '作为', '统一',
];

const SLOT_CANONICAL_PATTERNS = [
  [/^(?:构建目录|编译目录|输出目录|build\s+dir(?:ectory)?|output\s+dir(?:ectory)?)$/i, 'build-dir'],
  [/^(?:根目录|工作根目录|root\s+dir(?:ectory)?)$/i, 'root-dir'],
  [/^(?:配音(?:引擎|音色)?|语音(?:引擎)?|tts(?:\s+engine|\s+voice)?|voice(?:\s+engine)?)$/i, 'tts'],
  [/^(?:(?:默认)?模型|llm|model)$/i, 'model'],
  [/^(?:数据库|database|db)$/i, 'database'],
  [/^(?:测试(?:框架|工具|运行器)|test\s+(?:framework|runner))$/i, 'test-framework'],
  [/^(?:(?:前端|后端|ui)?框架|framework)$/i, 'framework'],
  [/^(?:包管理器|package\s+manager)$/i, 'package-manager'],
  [/^(?:画布|背景|canvas)$/i, 'canvas'],
  [/^(?:浏览器|browser)$/i, 'browser'],
  [/^(?:端口|port)$/i, 'port'],
  [/^(?:主题|theme)$/i, 'theme'],
  [/^(?:字体|font)$/i, 'font'],
  [/^(?:存储(?:路径|目录|引擎)?|storage(?:\s+engine|\s+path)?)$/i, 'storage'],
  [/^(?:缓存|cache)$/i, 'cache'],
  [/^(?:语言|language)$/i, 'language'],
  [/^(?:部署(?:方式|平台)?|deploy(?:ment)?)$/i, 'deployment'],
  [/^(?:渲染器|renderer)$/i, 'renderer'],
  [/^(?:协议|protocol)$/i, 'protocol'],
];

const KNOWN_SLOT_SRC =
  '构建目录|编译目录|输出目录|工作根目录|根目录|配音引擎|配音音色|配音|语音引擎|语音|TTS|模型|数据库|测试框架|测试运行器|前端框架|后端框架|框架|包管理器|画布|浏览器|端口|主题|字体|存储路径|存储目录|存储引擎|存储|缓存|语言|部署方式|部署平台|部署|渲染器|协议|' +
  'build\\s+dir(?:ectory)?|output\\s+dir(?:ectory)?|root\\s+dir(?:ectory)?|tts(?:\\s+engine|\\s+voice)?|voice(?:\\s+engine)?|model|database|db|test\\s+(?:framework|runner)|framework|package\\s+manager|canvas|browser|port|theme|font|storage(?:\\s+engine|\\s+path)?|cache|language|deploy(?:ment)?|renderer|protocol';

const FORBID_RE = /(?:严禁|禁止|不得|切勿|绝不|决不|不要再?|别再?用|禁用|不可|杜绝|避免使用|勿用|\b(?:never|forbid(?:den)?|prohibit(?:ed)?|ban(?:ned)?|do\s+not|don't|must\s+not|mustn't|avoid|disallow(?:ed)?|no\s+longer\s+use)\b)/i;
const REQUIRE_RE = /(?:必须|务必|一律|强制|始终|永远|只能|仅允许|严格要求|\b(?:must|always|require[sd]?|mandatory|enforce[sd]?|strictly|only\s+use)\b)/i;
const PREFER_RE = /(?:默认|优先|推荐|建议|倾向|首选|偏好|\b(?:prefer(?:red)?|default(?:\s+to)?|recommend(?:ed)?|should\s+use|favor)\b|^(?:请)?(?:使用|采用|用)\s|\buse\s+)/i;

function nowIso() {
  return new Date().toISOString();
}

function redactText(value) {
  if (value === null || value === undefined) return '';
  return redactSecretsDoublePass(String(value)).text;
}

function cleanEntity(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let s = redactText(raw)
    .replace(/^[`"'「」『』【】(\s]+/, '')
    .replace(/[`"'「」『』【】)。，,;；:：!！?？\s]+$/, '')
    .trim();
  // Trim trailing purpose clauses such as "for workspace packages" or "进行..."
  s = s.replace(/\s+(?:for\s+(?:all|our|the|this|workspace|project|projects|testing|unit\s+tests?)\b.*|in\s+(?:the|this|all)\b.*|when\s+\S.*)$/i, '').trim();
  s = s.replace(/(?:进行(?:单元测试|测试|开发|构建|渲染|配音)|作为默认.*)$/u, '').trim();
  s = s.replace(/^(?:the|a|an)\s+/i, '').trim();
  s = s.replace(/^(?:使用|用|采用)\s*/u, '').trim();
  if (!s || s.length > 120) return null;
  return s;
}

function normalizeCmp(value) {
  if (!value || typeof value !== 'string') return '';
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

function canonicalizeSlot(rawSlot) {
  const cleaned = String(rawSlot || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;
  for (const [re, canonical] of SLOT_CANONICAL_PATTERNS) {
    if (re.test(cleaned)) return canonical;
  }
  const lower = cleaned.toLowerCase();
  if (['to', 'the', 'be', 'a', 'an', 'it', 'this', 'that', 'is', 'as', 'for', 'always', 'never'].includes(lower)) {
    return null;
  }
  return lower;
}

function classifyDomainText(text) {
  const s = String(text || '').toLowerCase();
  if (/(?:secret|token|password|passwd|credential|oauth|jwt|apikey|api[_-]?key|redac|cve|xss|csrf|密钥|令牌|凭据|密码|脱敏|鉴权|漏洞|隐私)/.test(s)) {
    return 'security';
  }
  if (/(?:figure|teaser|diagram|latex|booktabs|matplotlib|cvpr|icml|neurips|siggraph|论文|配图|架构图|三线表|图注|插图)/.test(s)) {
    return 'paper-figures';
  }
  if (/(?:tts|voice|audio|video|remotion|ffmpeg|subtitle|whisper|doubao|豆包|配音|音色|视频|剪辑|字幕|音频|成片)/.test(s)) {
    return 'media-video-tts';
  }
  if (/(?:\bui\b|\bux\b|css|html|react|vue|svelte|tailwind|shadcn|canvas|dark\s*mode|layout|frontend|前端|界面|布局|样式|暗色模式|画布|组件|网页)/.test(s)) {
    return 'ui-web';
  }
  if (/(?:vitest|jest|playwright|assert|coverage|mock|e2e|unit\s*test|单元测试|集成测试|测试|断言|验收|回归)/.test(s)) {
    return 'testing';
  }
  if (/(?:build|compile|docker|sqlite|postgres|postgresql|mysql|redis|database|\bdb\b|npm|pnpm|yarn|node|cargo|rust|cmake|directory|port|\bcli\b|构建目录|编译|打包|数据库|构建|目录|路径|包管理|端口|部署)/.test(s)) {
    return 'infra-builds';
  }
  if (/(?:git|commit|branch|\bpr\b|review|merge|\bci\b|\bcd\b|lint|workflow|swarm|提交|分支|合并|工作流|评审|发布|规范)/.test(s)) {
    return 'workflow';
  }
  return 'general';
}

function stripMetadataAndExcerpts(cleanBody) {
  const lines = String(cleanBody || '').split(/\r?\n/);
  const kept = [];
  let metaDomain = null;
  let metaLayer = null;
  let metaPolarity = null;
  let canonicalRule = null;
  let inExcerpts = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^Evidence Excerpts\s*:/i.test(trimmed)) {
      inExcerpts = true;
      continue;
    }
    if (inExcerpts) continue;

    const dMatch = trimmed.match(/^Domain\s*:\s*([A-Za-z0-9_-]+)\s*$/i);
    if (dMatch) {
      const candidate = dMatch[1].toLowerCase();
      if (VALID_DOMAINS.has(candidate)) metaDomain = candidate;
      continue;
    }
    const lMatch = trimmed.match(/^Layer\s*:\s*(directive|experience)\s*$/i);
    if (lMatch) {
      metaLayer = lMatch[1].toLowerCase();
      continue;
    }
    const pMatch = trimmed.match(/^Polarity\s*:\s*(forbid|require|prefer|replace|neutral)\s*$/i);
    if (pMatch) {
      metaPolarity = pMatch[1].toLowerCase();
      continue;
    }
    if (/^(?:Category|Hits|Strength|Confidence|Latest Evidence)\s*:/i.test(trimmed)) {
      continue;
    }
    const cMatch = trimmed.match(/^(?:Canonical\s+Rule|Rule)\s*:\s*(.+)$/i);
    if (cMatch) {
      canonicalRule = cMatch[1].trim();
      kept.push(canonicalRule);
      continue;
    }
    if (trimmed) kept.push(trimmed);
  }

  return {
    metaDomain,
    metaLayer,
    metaPolarity,
    canonicalRule,
    bodyRuleText: kept.join('\n'),
  };
}

function extractReplacement(clauses) {
  const patterns = [
    // CJK: 改用 B 替代 A
    {
      re: /(?:改用|换用|使用|用|以|推荐用|切换到|优先用)\s*([^\n，,。；;]{1,80}?)\s*(?:替代|取代|代替|替换)\s*([^\n，,。；;]{1,80})/u,
      fromIdx: 2,
      toIdx: 1,
    },
    // CJK: 不要用 A，改用 B
    {
      re: /(?:不要再用?|别再用?|禁用|禁止使用|弃用|放弃)\s*([^\n，,。；;]{1,80}?)\s*[，,；;]?\s*(?:改用|换成|改为|替换为|统一用|使用)\s*([^\n，,。；;]{1,80})/u,
      fromIdx: 1,
      toIdx: 2,
    },
    // CJK: 把/将 A 换成/替换为 B
    {
      re: /(?:把|将)\s*([^\n，,。；;]{1,80}?)\s*(?:换成|替换为|改为|改用|升级为)\s*([^\n，,。；;]{1,80})/u,
      fromIdx: 1,
      toIdx: 2,
    },
    // CJK: 从 A 切到/迁移到 B
    {
      re: /(?:从|由)\s*([^\n，,。；;]{1,80}?)\s*(?:切到|切换到|迁移到|改为|换成|升级到)\s*([^\n，,。；;]{1,80})/u,
      fromIdx: 1,
      toIdx: 2,
    },
    // EN: use/prefer B instead of / rather than / over A
    {
      re: /\b(?:use|prefer|adopt|switch\s+to|choose)\s+([^\n,.;]{1,80}?)\s+(?:instead\s+of|rather\s+than|over)\s+([^\n,.;]{1,80})/i,
      fromIdx: 2,
      toIdx: 1,
    },
    // EN: replace A with B
    {
      re: /\b(?:replace|swap|substitute)\s+([^\n,.;]{1,80}?)\s+(?:with|by|for)\s+([^\n,.;]{1,80})/i,
      fromIdx: 1,
      toIdx: 2,
    },
    // EN: switch/migrate from A to B
    {
      re: /\b(?:switch|migrate|move|transition)\s+from\s+([^\n,.;]{1,80}?)\s+to\s+([^\n,.;]{1,80})/i,
      fromIdx: 1,
      toIdx: 2,
    },
    // EN: stop using / avoid A, use B
    {
      re: /\b(?:stop\s+using|do\s+not\s+use|don't\s+use|avoid|drop|deprecate)\s+([^\n,.;]{1,80}?)\s*[,;]?\s*(?:and\s+)?(?:use|prefer|switch\s+to)\s+([^\n,.;]{1,80})/i,
      fromIdx: 1,
      toIdx: 2,
    },
  ];

  for (const clause of clauses) {
    for (const { re, fromIdx, toIdx } of patterns) {
      const m = clause.match(re);
      if (m) {
        const replaceFrom = cleanEntity(m[fromIdx]);
        const replaceTo = cleanEntity(m[toIdx]);
        if (replaceFrom || replaceTo) {
          return { replaceFrom, replaceTo };
        }
      }
    }
  }

  // Partial replacement without explicit "from": 换成 B / 改用 B / switch to B
  const partialPatterns = [
    /(?:改用|换成|替换为|切到|切换到)\s*([^\n，,。；;]{1,80})/u,
    /\b(?:switch\s+to|migrate\s+to)\s+([^\n,.;]{1,80})/i,
  ];
  for (const clause of clauses) {
    for (const re of partialPatterns) {
      const m = clause.match(re);
      if (m) {
        const replaceTo = cleanEntity(m[1]);
        if (replaceTo) return { replaceFrom: null, replaceTo };
      }
    }
  }

  return { replaceFrom: null, replaceTo: null };
}

function extractSlotDefault(clauses) {
  const knownSlotLeftRe = new RegExp(
    `(${KNOWN_SLOT_SRC})\\s*(?:默认|缺省)(?:使用|采用|改用|改为|换成|为|是|设为|配置为|指向|选)?\\s*[:：=]?\\s*([^\\n，,。；;]{1,120})`,
    'iu'
  );
  const knownSlotRightRe = new RegExp(
    `(?:默认|缺省)(?:的)?\\s*(${KNOWN_SLOT_SRC})\\s*(?:使用|采用|改用|改为|换成|为|是|设为|配置为|指向)?\\s*[:：=]?\\s*([^\\n，,。；;]{1,120})`,
    'iu'
  );
  const knownSlotOverrideRe = new RegExp(
    `(${KNOWN_SLOT_SRC})\\s*(?:改用|改为|换成|设为|统一为)\\s*[:：=]?\\s*([^\\n，,。；;]{1,120})`,
    'iu'
  );
  const genericCjkLeftRe = /([\u4e00-\u9fa5A-Za-z0-9_-]{2,16})\s*默认(?:使用|采用|改用|改为|换成|为|是|设为|配置为|指向)?\s*[:：=]?\s*([^\n，,。；;]{1,120})/u;
  const genericCjkRightRe = /默认([\u4e00-\u9fa5]{2,10}?)(?:使用|采用|为|是|设为|配置为|[:：=])\s*([^\n，,。；;]{1,120})/u;
  const enDefaultLeftRe = /\bdefault\s+([a-z][a-z0-9 _-]{1,32}?)\s*(?:is|to|should\s+be|uses?|=|:)\s*([^\n,.;]{1,120})/i;
  const enDefaultsToRe = /\b([a-z][a-z0-9 _-]{1,32}?)\s+defaults?\s+to\s+([^\n,.;]{1,120})/i;
  const enAsDefaultRe = /\buse\s+([^\n,.;]{1,120}?)\s+as\s+(?:the\s+)?default\s+([a-z][a-z0-9 _-]{1,32})/i;

  for (const clause of clauses) {
    for (const re of [knownSlotLeftRe, knownSlotRightRe, knownSlotOverrideRe]) {
      const m = clause.match(re);
      if (m) {
        const slot = canonicalizeSlot(m[1]);
        const val = cleanEntity(m[2]);
        if (slot && val) return { defaultSlot: slot, defaultValue: val };
      }
    }
    for (const re of [enDefaultLeftRe, enDefaultsToRe]) {
      const m = clause.match(re);
      if (m) {
        const slot = canonicalizeSlot(m[1]);
        const val = cleanEntity(m[2]);
        if (slot && val) return { defaultSlot: slot, defaultValue: val };
      }
    }
    const asDef = clause.match(enAsDefaultRe);
    if (asDef) {
      const slot = canonicalizeSlot(asDef[2]);
      const val = cleanEntity(asDef[1]);
      if (slot && val) return { defaultSlot: slot, defaultValue: val };
    }
    for (const re of [genericCjkLeftRe, genericCjkRightRe]) {
      const m = clause.match(re);
      if (m) {
        const slot = canonicalizeSlot(m[1]);
        const val = cleanEntity(m[2]);
        if (slot && val) return { defaultSlot: slot, defaultValue: val };
      }
    }
  }

  return { defaultSlot: null, defaultValue: null };
}

function stripAnalysisNoise(text) {
  return String(text || '')
    .replace(/\[REDACTED(?:_[A-Z0-9]+)?\]/g, ' ')
    .replace(/^\s*\[(?:ui-web|paper-figures|media-video-tts|infra-builds|security|testing|workflow|general)\]\s*/gim, '');
}

function extractTargets(ruleText, { replaceFrom, replaceTo, defaultValue }) {
  const cleanedRuleText = stripAnalysisNoise(ruleText);
  const seen = new Set();
  const out = [];
  const addTarget = (raw) => {
    const cleaned = cleanEntity(raw);
    if (!cleaned) return;
    const norm = normalizeCmp(cleaned);
    if (!norm || norm.length < 2 || GENERIC_CATEGORY_NOUNS.has(norm) || EN_STOPWORDS.has(norm)) return;
    if (!seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  };

  if (replaceFrom) addTarget(replaceFrom);
  if (replaceTo) addTarget(replaceTo);
  if (defaultValue) addTarget(defaultValue);

  const actionPatterns = [
    /(?:(?:严禁|禁止|不要再?|别再?|避免|必须|始终|默认|优先|推荐)?(?:使用|采用|用)|严禁|禁止|禁用)\s*([A-Za-z0-9_./:-]+(?:\s+[A-Za-z0-9_./:-]+){0,2}|[\u4e00-\u9fa5A-Za-z0-9_.-]{2,20})/gu,
    /(?:严禁|禁止|不要|必须|始终|默认)[^\n，,。；;]{0,20}?(?:使用|用|运行|执行)\s*([A-Za-z0-9_./:-]+(?:\s+[A-Za-z0-9_./:-]+){0,2}|[\u4e00-\u9fa5A-Za-z0-9_.-]{2,20})/gu,
    /\b(?:use|using|prefer|avoid|ban|forbid|require|enable|disable)\s+(?:the\s+)?([A-Za-z0-9_./:-]+(?:\s+[A-Za-z0-9_.-]+)?)/gi,
  ];
  for (const re of actionPatterns) {
    for (const m of cleanedRuleText.matchAll(re)) {
      const candidate = m[1];
      if (!/(?:使用|采用|进行|全局)$/.test(candidate)) {
        addTarget(candidate);
      }
    }
  }

  // ASCII technical terms embedded in CJK text (e.g. "全局 npm 安装", "使用 eval 解析")
  for (const m of cleanedRuleText.matchAll(/(?:[\u4e00-\u9fa5]\s*)([a-z][a-z0-9_.-]{1,30})(?=\s*[\u4e00-\u9fa5]|$|[，,。；;])/gi)) {
    const tok = m[1];
    if (!EN_STOPWORDS.has(tok.toLowerCase())) addTarget(tok);
  }

  // Backticked spans and file paths
  for (const m of cleanedRuleText.matchAll(/`([^`]{2,80})`/g)) {
    addTarget(m[1]);
  }
  for (const m of cleanedRuleText.matchAll(/(?:^|\s)(\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*)/g)) {
    addTarget(m[1]);
  }
  // Technical capitalized or mixed-case identifiers (e.g. Tailwind, Vitest, SQLite, PostgreSQL, TypeScript)
  for (const m of cleanedRuleText.matchAll(/\b([A-Z][A-Za-z0-9_.-]{1,39}|[a-z]+-[a-z0-9-]+)\b/g)) {
    const tok = m[1];
    if (!EN_STOPWORDS.has(tok.toLowerCase())) addTarget(tok);
  }

  return out;
}

function tokenizeSubject(text) {
  const lower = stripAnalysisNoise(text).toLowerCase();
  const seen = new Set();
  const tokens = [];
  const push = (t) => {
    if (!t || t.length < 2 || GENERIC_CATEGORY_NOUNS.has(t) || seen.has(t)) return;
    seen.add(t);
    tokens.push(t);
  };

  for (const m of lower.matchAll(/[a-z0-9_./:-]{2,}/g)) {
    const w = m[0].replace(/^[./:-]+|[./:-]+$/g, '');
    if (w.length >= 2 && !EN_STOPWORDS.has(w)) push(w);
  }

  // Strip CJK polarity/directive filler words before extracting CJK bigrams
  let cjkText = lower;
  for (const sw of CJK_STOPWORDS) {
    cjkText = cjkText.split(sw).join(' ');
  }
  for (const m of cjkText.matchAll(/[\u4e00-\u9fa5]{2,}/g)) {
    const run = m[0];
    if (run.length <= 4) push(run);
    for (let i = 0; i <= run.length - 2; i += 1) {
      push(run.slice(i, i + 2));
    }
  }

  return tokens;
}

function diceSimilarity(tokensA, tokensB) {
  if (!tokensA.length || !tokensB.length) return { score: 0, shared: 0 };
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let shared = 0;
  for (const t of setA) {
    if (setB.has(t)) shared += 1;
  }
  return { score: (2 * shared) / (setA.size + setB.size), shared };
}

function targetsOverlap(targetsA, targetsB) {
  if (!targetsA.length || !targetsB.length) return false;
  const setB = new Set(targetsB);
  for (const a of targetsA) {
    if (setB.has(a)) return true;
    for (const b of targetsB) {
      if (a.length >= 3 && b.length >= 3 && (a.includes(b) || b.includes(a))) return true;
    }
  }
  return false;
}

function targetMatchesValue(targetList, candidateValue, fullText) {
  const needle = normalizeCmp(candidateValue);
  if (!needle) return false;
  for (const t of targetList) {
    if (t === needle) return true;
    if (needle.length >= 3 && t.length >= 3 && (t.includes(needle) || needle.includes(t))) return true;
  }
  const haystack = normalizeCmp(fullText);
  if (!haystack) return false;
  if (/^[a-z0-9_.-]+$/i.test(needle)) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![a-z0-9_-])${escaped}(?![a-z0-9_-])`, 'i').test(haystack);
  }
  return haystack.includes(needle);
}

export function initConflictTables(db) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS ctx_conflicts (' +
      'id TEXT PRIMARY KEY, ' +
      'provider TEXT NOT NULL, ' +
      'scope TEXT NOT NULL, ' +
      'project_ref TEXT, ' +
      'proposal_id TEXT NOT NULL, ' +
      'target_proposal_id TEXT NOT NULL, ' +
      'target_node_id TEXT NOT NULL, ' +
      'conflict_type TEXT NOT NULL, ' +
      'confidence REAL NOT NULL, ' +
      'reason TEXT NOT NULL, ' +
      'old_title TEXT NOT NULL, ' +
      'old_body TEXT NOT NULL, ' +
      'new_title TEXT NOT NULL, ' +
      'new_body TEXT NOT NULL, ' +
      'diff_json TEXT NOT NULL, ' +
      "state TEXT NOT NULL DEFAULT 'open', " +
      'created_at TEXT NOT NULL, ' +
      'resolved_at TEXT, ' +
      'resolution_note TEXT' +
    ');' +
    'CREATE INDEX IF NOT EXISTS ctx_conflicts_scope ON ctx_conflicts(provider, scope, state);' +
    'CREATE INDEX IF NOT EXISTS ctx_conflicts_proposal ON ctx_conflicts(proposal_id, state);'
  );
}

export function clearConflictsForScope(db, provider, scope) {
  const p = scopeName(provider, 'provider');
  const s = scopeName(scope, 'scope');
  initConflictTables(db);
  const res = db.prepare('DELETE FROM ctx_conflicts WHERE provider = ? AND scope = ?').run(p, s);
  return { deleted: Number(res?.changes ?? 0) };
}

export function analyzeStatement(title, body = '') {
  const cleanTitle = redactText(title ?? '').trim();
  const cleanBody = redactText(body ?? '').trim();
  const { metaDomain, metaLayer, metaPolarity, bodyRuleText } = stripMetadataAndExcerpts(cleanBody);

  const combinedText = [cleanTitle, bodyRuleText].filter(Boolean).join('\n');
  const clauses = combinedText
    .split(/[\r\n。；;]+/)
    .map(c => c.trim())
    .filter(Boolean);

  const { replaceFrom, replaceTo } = extractReplacement(clauses);
  const { defaultSlot, defaultValue } = extractSlotDefault(clauses);

  const domain = metaDomain || classifyDomainText(combinedText);

  let polarity = metaPolarity;
  if (!polarity || !VALID_POLARITIES.has(polarity)) {
    if (replaceFrom && replaceTo) {
      polarity = 'replace';
    } else if (FORBID_RE.test(combinedText)) {
      polarity = 'forbid';
    } else if (replaceTo) {
      polarity = 'replace';
    } else if (REQUIRE_RE.test(combinedText)) {
      polarity = 'require';
    } else if (PREFER_RE.test(combinedText) || defaultSlot) {
      polarity = 'prefer';
    } else {
      polarity = 'neutral';
    }
  }

  const layer = metaLayer || (
    polarity !== 'neutral' || defaultSlot || replaceFrom || replaceTo ? 'directive' : 'experience'
  );

  const targets = extractTargets(combinedText, { replaceFrom, replaceTo, defaultValue });
  const subjectTokens = tokenizeSubject(combinedText);

  return {
    domain,
    layer,
    polarity,
    subjectTokens,
    targets,
    replaceFrom,
    replaceTo,
    defaultSlot,
    defaultValue,
  };
}

function lcsLineDiff(oldLines, newLines) {
  const m = oldLines.length;
  const n = newLines.length;
  if (m === 0 && n === 0) return [];
  if (m * n > 160000) {
    // Bounded fallback for very large inputs to keep diff deterministic and fast
    let prefix = 0;
    while (prefix < m && prefix < n && oldLines[prefix] === newLines[prefix]) prefix += 1;
    let suffix = 0;
    while (suffix < m - prefix && suffix < n - prefix && oldLines[m - 1 - suffix] === newLines[n - 1 - suffix]) {
      suffix += 1;
    }
    const lines = [];
    for (let i = 0; i < prefix; i += 1) lines.push({ type: 'context', text: oldLines[i] });
    for (let i = prefix; i < m - suffix; i += 1) lines.push({ type: 'remove', text: oldLines[i] });
    for (let j = prefix; j < n - suffix; j += 1) lines.push({ type: 'add', text: newLines[j] });
    for (let k = m - suffix; k < m; k += 1) lines.push({ type: 'context', text: oldLines[k] });
    return lines;
  }

  const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const out = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      out.push({ type: 'context', text: oldLines[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: 'remove', text: oldLines[i] });
      i += 1;
    } else {
      out.push({ type: 'add', text: newLines[j] });
      j += 1;
    }
  }
  while (i < m) {
    out.push({ type: 'remove', text: oldLines[i] });
    i += 1;
  }
  while (j < n) {
    out.push({ type: 'add', text: newLines[j] });
    j += 1;
  }
  return out;
}

export function computeStructuredDiff(oldRecord, newRecord) {
  const oldTitle = redactText(oldRecord?.title ?? '');
  const newTitle = redactText(newRecord?.title ?? '');
  const oldBody = redactText(oldRecord?.body ?? '');
  const newBody = redactText(newRecord?.body ?? '');

  const oldAnalysis = analyzeStatement(oldTitle, oldBody);
  const newAnalysis = analyzeStatement(newTitle, newBody);

  const polarityChange = oldAnalysis.polarity !== newAnalysis.polarity
    ? { from: oldAnalysis.polarity, to: newAnalysis.polarity }
    : null;

  let targetChange = null;
  if (newAnalysis.replaceFrom || newAnalysis.replaceTo) {
    const fromVal = redactText(newAnalysis.replaceFrom || oldAnalysis.targets[0] || '') || null;
    const toVal = redactText(newAnalysis.replaceTo || newAnalysis.targets[0] || '') || null;
    if (normalizeCmp(fromVal) !== normalizeCmp(toVal)) {
      targetChange = { from: fromVal, to: toVal };
    }
  } else if (
    oldAnalysis.defaultSlot &&
    newAnalysis.defaultSlot &&
    oldAnalysis.defaultSlot === newAnalysis.defaultSlot &&
    normalizeCmp(oldAnalysis.defaultValue) !== normalizeCmp(newAnalysis.defaultValue)
  ) {
    targetChange = {
      from: redactText(oldAnalysis.defaultValue),
      to: redactText(newAnalysis.defaultValue),
      slot: oldAnalysis.defaultSlot,
    };
  } else if (
    oldAnalysis.targets[0] &&
    newAnalysis.targets[0] &&
    !targetsOverlap(oldAnalysis.targets, newAnalysis.targets)
  ) {
    targetChange = {
      from: redactText(oldAnalysis.targets[0]),
      to: redactText(newAnalysis.targets[0]),
    };
  }

  const splitLines = (t, b) => {
    const parts = [];
    if (t) parts.push(t);
    if (b) {
      for (const line of b.split(/\r?\n/)) {
        parts.push(line);
      }
    }
    return parts;
  };

  const lines = lcsLineDiff(splitLines(oldTitle, oldBody), splitLines(newTitle, newBody)).map(entry => ({
    type: entry.type,
    text: redactText(entry.text),
  }));

  return {
    titleChanged: oldTitle !== newTitle,
    oldTitle,
    newTitle,
    polarityChange,
    targetChange,
    lines,
  };
}

function isPositivePolarity(polarity) {
  return polarity === 'require' || polarity === 'prefer';
}

export function detectConflictBetween(candidate, approved) {
  if (!candidate || !approved) return null;
  if (candidate.id && approved.id && candidate.id === approved.id) return null;

  const candTitle = redactText(candidate.title ?? '');
  const candBody = redactText(candidate.body ?? '');
  const apprTitle = redactText(approved.title ?? '');
  const apprBody = redactText(approved.body ?? '');

  const candA = analyzeStatement(candTitle, candBody);
  const apprA = analyzeStatement(apprTitle, apprBody);

  const apprFullText = `${apprTitle}\n${apprBody}`;
  const candFullText = `${candTitle}\n${candBody}`;

  // 1. Default-override: same normalized defaultSlot with different defaultValue
  // (when candidate explicitly overrides a default or isn't purely a replace-X-with-Y rule)
  const candExplicitDefault = /(?:默认|缺省|\bdefault\b)/i.test(candFullText) || (!candA.replaceFrom && !candA.replaceTo);
  if (
    candExplicitDefault &&
    candA.defaultSlot &&
    apprA.defaultSlot &&
    candA.defaultSlot === apprA.defaultSlot &&
    candA.defaultValue &&
    apprA.defaultValue &&
    normalizeCmp(candA.defaultValue) !== normalizeCmp(apprA.defaultValue)
  ) {
    return {
      conflictType: 'default-override',
      confidence: 0.92,
      reason: redactText(
        `Default value for "${candA.defaultSlot}" overridden from "${apprA.defaultValue}" to "${candA.defaultValue}"`
      ),
      diff: computeStructuredDiff(approved, candidate),
    };
  }

  // 2. Replacement: candidate replaces a target referenced/used by approved (or vice versa)
  if (candA.replaceFrom && candA.replaceTo) {
    const fromNorm = normalizeCmp(candA.replaceFrom);
    const toNorm = normalizeCmp(candA.replaceTo);
    const sameReplacement =
      apprA.replaceFrom &&
      apprA.replaceTo &&
      normalizeCmp(apprA.replaceFrom) === fromNorm &&
      normalizeCmp(apprA.replaceTo) === toNorm;

    if (!sameReplacement && fromNorm !== toNorm) {
      const apprMentionsOldTarget = targetMatchesValue(apprA.targets, candA.replaceFrom, apprFullText) ||
        normalizeCmp(apprA.defaultValue) === fromNorm ||
        normalizeCmp(apprA.replaceTo) === fromNorm;
      const apprConflictReplacement = apprA.replaceFrom &&
        normalizeCmp(apprA.replaceFrom) === fromNorm &&
        normalizeCmp(apprA.replaceTo) !== toNorm;

      if (apprConflictReplacement || (apprMentionsOldTarget && apprA.polarity !== 'forbid')) {
        return {
          conflictType: 'replacement',
          confidence: apprConflictReplacement ? 0.9 : 0.88,
          reason: redactText(
            `Replacement rule switches from "${candA.replaceFrom}" to "${candA.replaceTo}", conflicting with approved rule "${apprTitle || apprA.targets[0] || candA.replaceFrom}"`
          ),
          diff: computeStructuredDiff(approved, candidate),
        };
      }
    }
  } else if (candA.replaceTo && !candA.replaceFrom) {
    // Partial replacement e.g. "换成 Vitest" vs approved "默认使用 Jest"
    const toNorm = normalizeCmp(candA.replaceTo);
    const sim = diceSimilarity(candA.subjectTokens, apprA.subjectTokens);
    const sameNonGeneralDomain = candA.domain !== 'general' && candA.domain === apprA.domain;
    const differentTarget = apprA.targets.some(t => t !== toNorm);
    if (differentTarget && apprA.polarity !== 'forbid' && (sim.score >= 0.25 || (sameNonGeneralDomain && sim.shared >= 1))) {
      return {
        conflictType: 'replacement',
        confidence: 0.8,
        reason: redactText(
          `Replacement target "${candA.replaceTo}" supersedes existing target "${apprA.targets[0] || ''}" in ${candA.domain}`
        ),
        diff: computeStructuredDiff(approved, candidate),
      };
    }
  }

  // Reverse replacement: approved already replaced A -> B, candidate requires/prefers A
  if (apprA.replaceFrom && isPositivePolarity(candA.polarity)) {
    if (targetMatchesValue(candA.targets, apprA.replaceFrom, candFullText)) {
      return {
        conflictType: 'replacement',
        confidence: 0.84,
        reason: redactText(
          `Candidate promotes "${apprA.replaceFrom}", which was previously replaced by "${apprA.replaceTo || 'another option'}"`
        ),
        diff: computeStructuredDiff(approved, candidate),
      };
    }
  }

  // 3. Polarity-flip: forbid vs require/prefer (or forbid vs replaceTo) on matching target/subject
  const oppositePolarity =
    (candA.polarity === 'forbid' && isPositivePolarity(apprA.polarity)) ||
    (isPositivePolarity(candA.polarity) && apprA.polarity === 'forbid') ||
    (candA.polarity === 'forbid' && apprA.replaceTo && targetMatchesValue(candA.targets, apprA.replaceTo, candFullText)) ||
    (apprA.polarity === 'forbid' && candA.replaceTo && targetMatchesValue(apprA.targets, candA.replaceTo, apprFullText));

  if (oppositePolarity) {
    const sharedTarget = targetsOverlap(candA.targets, apprA.targets);
    const sim = diceSimilarity(candA.subjectTokens, apprA.subjectTokens);

    // If both rules explicitly name distinct targets that do not overlap, they are about different subjects
    const bothHaveDisjointTargets = candA.targets.length > 0 && apprA.targets.length > 0 && !sharedTarget;
    const subjectMatches = !bothHaveDisjointTargets && (sharedTarget || (sim.score >= 0.45 && sim.shared >= 2));

    if (subjectMatches) {
      const confidence = Number(
        Math.min(0.98, Math.max(0.75, 0.72 + 0.24 * Math.max(sharedTarget ? 0.85 : 0, sim.score))).toFixed(3)
      );
      return {
        conflictType: 'polarity-flip',
        confidence,
        reason: redactText(
          `Polarity flip (${apprA.polarity} -> ${candA.polarity}) on matching subject`
        ),
        diff: computeStructuredDiff(approved, candidate),
      };
    }
  }

  return null;
}

function hydrateConflictRow(row) {
  if (!row) return null;
  let diff = null;
  try {
    diff = JSON.parse(row.diff_json);
  } catch {
    diff = null;
  }
  return {
    id: row.id,
    provider: row.provider,
    scope: row.scope,
    project_ref: row.project_ref ?? null,
    proposal_id: row.proposal_id,
    target_proposal_id: row.target_proposal_id,
    target_node_id: row.target_node_id,
    conflict_type: row.conflict_type,
    confidence: row.confidence,
    reason: row.reason,
    old_title: row.old_title,
    old_body: row.old_body,
    new_title: row.new_title,
    new_body: row.new_body,
    diff,
    state: row.state,
    created_at: row.created_at,
    resolved_at: row.resolved_at ?? null,
    resolution_note: row.resolution_note ?? null,
  };
}

export function scanProposalConflicts(db, proposal, opts = {}) {
  initConflictTables(db);
  const cand = typeof proposal === 'string'
    ? db.prepare('SELECT * FROM ctx_proposals WHERE id = ?').get(str(proposal, 512, 'proposal id'))
    : proposal;
  if (!cand || typeof cand !== 'object') {
    throw Error('Proposal not found');
  }
  if (cand.state !== undefined && cand.state !== 'pending') {
    return [];
  }

  const provider = scopeName(cand.provider, 'provider');
  const scope = scopeName(cand.scope, 'scope');
  const proposalId = str(cand.id, 512, 'proposal id');
  const projectRef = cand.project_ref ?? null;

  const approvedRows = db.prepare(
    "SELECT * FROM ctx_proposals WHERE provider = ? AND scope = ? AND state = 'approved' AND id <> ? AND (project_ref = ? OR project_ref IS NULL) ORDER BY created_at DESC, id ASC"
  ).all(provider, scope, proposalId, projectRef);

  const upsertStmt = db.prepare(
    'INSERT INTO ctx_conflicts (' +
      'id, provider, scope, project_ref, proposal_id, target_proposal_id, target_node_id, ' +
      'conflict_type, confidence, reason, old_title, old_body, new_title, new_body, diff_json, ' +
      'state, created_at, resolved_at, resolution_note' +
    ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, NULL, NULL) " +
    'ON CONFLICT(id) DO UPDATE SET ' +
      'project_ref = excluded.project_ref, ' +
      'target_node_id = excluded.target_node_id, ' +
      'confidence = excluded.confidence, ' +
      'reason = excluded.reason, ' +
      'old_title = excluded.old_title, ' +
      'old_body = excluded.old_body, ' +
      'new_title = excluded.new_title, ' +
      'new_body = excluded.new_body, ' +
      'diff_json = excluded.diff_json ' +
    "WHERE ctx_conflicts.state = 'open'"
  );
  const getByIdStmt = db.prepare('SELECT * FROM ctx_conflicts WHERE id = ?');

  const detectedOpen = [];
  const stampedAt = opts.now || nowIso();

  for (const target of approvedRows) {
    const match = detectConflictBetween(cand, target);
    if (!match) continue;

    const targetNodeId = identity(provider, scope, {
      kind: target.kind,
      id: 'proposal:' + target.id,
    });
    const conflictId = sha([provider, scope, proposalId, target.id, match.conflictType]);

    upsertStmt.run(
      conflictId,
      provider,
      scope,
      projectRef ?? target.project_ref ?? null,
      proposalId,
      target.id,
      targetNodeId,
      match.conflictType,
      match.confidence,
      redactText(match.reason),
      redactText(target.title ?? ''),
      redactText(target.body ?? ''),
      redactText(cand.title ?? ''),
      redactText(cand.body ?? ''),
      JSON.stringify(match.diff),
      stampedAt
    );

    const row = getByIdStmt.get(conflictId);
    if (row && row.state === 'open') {
      detectedOpen.push(hydrateConflictRow(row));
    }
  }

  return detectedOpen;
}

export function listConflicts(db, opts = {}) {
  initConflictTables(db);
  const where = [];
  const args = [];

  if (opts.provider !== undefined && opts.provider !== null) {
    where.push('provider = ?');
    args.push(scopeName(opts.provider, 'provider'));
  }
  if (opts.scope !== undefined && opts.scope !== null) {
    where.push('scope = ?');
    args.push(scopeName(opts.scope, 'scope'));
  }
  if (opts.proposalId !== undefined && opts.proposalId !== null) {
    where.push('proposal_id = ?');
    args.push(str(opts.proposalId, 512, 'proposalId'));
  }

  const state = opts.state === undefined ? 'open' : opts.state;
  if (state !== 'all') {
    if (!CONFLICT_STATES.includes(state)) {
      throw Error(`Invalid conflict state: ${String(state)}`);
    }
    where.push('state = ?');
    args.push(state);
  }

  const limit = opts.limit === undefined ? 50 : opts.limit;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
    throw Error('Invalid conflict list limit');
  }

  const sql =
    'SELECT * FROM ctx_conflicts' +
    (where.length ? ' WHERE ' + where.join(' AND ') : '') +
    ' ORDER BY confidence DESC, created_at DESC, id ASC LIMIT ?';
  args.push(limit);

  return db.prepare(sql).all(...args).map(hydrateConflictRow);
}

function normalizeProposalForCandidate(proposal) {
  if (!proposal || typeof proposal !== 'object') {
    throw Error('Proposal object is required');
  }
  let evidence = proposal.evidence;
  if (typeof evidence === 'string') {
    evidence = JSON.parse(evidence);
  }
  return {
    ...proposal,
    evidence,
  };
}

function hasValidProposalForCandidate(proposal) {
  if (!proposal || typeof proposal !== 'object') return false;
  if (!PROPOSAL_KINDS.includes(proposal.kind)) return false;
  if (typeof proposal.provider !== 'string' || typeof proposal.scope !== 'string') return false;
  if (typeof proposal.title !== 'string' || !proposal.title.trim()) return false;
  if (typeof proposal.body !== 'string' || !proposal.body.trim()) return false;
  let evidence = proposal.evidence;
  if (typeof evidence === 'string') {
    try {
      evidence = JSON.parse(evidence);
    } catch {
      return false;
    }
  }
  const first = Array.isArray(evidence) ? evidence[0] : null;
  return Boolean(first && typeof first.id === 'string' && first.id && typeof first.digest === 'string' && /^[a-f0-9]{64}$/.test(first.digest));
}

export function buildSupersedePromotionCandidate(conflict, proposal, opts = {}) {
  if (!conflict || typeof conflict !== 'object') {
    throw Error('Conflict object is required');
  }
  const targetNodeId = str(conflict.target_node_id, 512, 'target_node_id');
  const normalizedProposal = normalizeProposalForCandidate(proposal);
  return proposalToPromotionCandidate(normalizedProposal, {
    ...opts,
    operation: 'supersede',
    supersedesIds: [targetNodeId],
  });
}

function safeGetProposal(db, proposalId) {
  try {
    return db.prepare('SELECT * FROM ctx_proposals WHERE id = ?').get(proposalId) || null;
  } catch {
    return null;
  }
}

export function resolveConflict(db, { id, action, note, expectedProposalRevision } = {}, hooks = {}) {
  initConflictTables(db);
  const conflictId = str(id, 512, 'conflict id');
  if (!VALID_ACTIONS.has(action)) {
    throw Error(`Invalid conflict resolution action: ${String(action)}`);
  }
  const cleanNote = str(note, 2000, 'resolution note');
  if (expectedProposalRevision !== undefined && expectedProposalRevision !== null) {
    revision(expectedProposalRevision, 'expectedProposalRevision');
  }

  const conflict = db.prepare('SELECT * FROM ctx_conflicts WHERE id = ?').get(conflictId);
  if (!conflict) {
    throw Error(`Conflict not found: ${conflictId}`);
  }
  if (conflict.state !== 'open') {
    throw Error(`Conflict ${conflictId} is already ${conflict.state}`);
  }

  const proposalRow = safeGetProposal(db, conflict.proposal_id);
  const expectedRevision = expectedProposalRevision ?? proposalRow?.revision ?? 1;

  if (action === 'supersede') {
    if (!hooks || typeof hooks.approveWithSupersede !== 'function') {
      throw Error('hooks.approveWithSupersede is required for supersede action');
    }
    const approved = hooks.approveWithSupersede({
      proposalId: conflict.proposal_id,
      expectedRevision,
      targetProposalId: conflict.target_proposal_id,
      targetNodeId: conflict.target_node_id,
      note: cleanNote,
    });
    const resolvedAt = nowIso();
    const res = db.prepare(
      "UPDATE ctx_conflicts SET state = 'resolved-supersede', resolved_at = ?, resolution_note = ? WHERE id = ? AND state = 'open'"
    ).run(resolvedAt, redactText(cleanNote), conflictId);
    if (!res?.changes) {
      throw Error(`Conflict ${conflictId} state changed concurrently`);
    }

    const candidateSource = proposalRow || approved?.proposal || null;
    const promotionCandidate = hasValidProposalForCandidate(candidateSource)
      ? buildSupersedePromotionCandidate(conflict, candidateSource)
      : null;

    return {
      conflictId,
      action,
      approved,
      archivedProposalId: conflict.target_proposal_id,
      archivedNodeId: conflict.target_node_id,
      promotionCandidate,
    };
  }

  if (action === 'keep-old') {
    if (!hooks || typeof hooks.rejectProposal !== 'function') {
      throw Error('hooks.rejectProposal is required for keep-old action');
    }
    const rejected = hooks.rejectProposal({
      proposalId: conflict.proposal_id,
      expectedRevision,
      note: cleanNote,
    });
    const resolvedAt = nowIso();
    const res = db.prepare(
      "UPDATE ctx_conflicts SET state = 'resolved-keep', resolved_at = ?, resolution_note = ? WHERE id = ? AND state = 'open'"
    ).run(resolvedAt, redactText(cleanNote), conflictId);
    if (!res?.changes) {
      throw Error(`Conflict ${conflictId} state changed concurrently`);
    }
    return {
      conflictId,
      action,
      rejected,
      state: 'resolved-keep',
    };
  }

  // action === 'coexist'
  if (!hooks || typeof hooks.approveProposal !== 'function') {
    throw Error('hooks.approveProposal is required for coexist action');
  }
  const approved = hooks.approveProposal({
    proposalId: conflict.proposal_id,
    expectedRevision,
    note: cleanNote,
  });
  const resolvedAt = nowIso();
  const res = db.prepare(
    "UPDATE ctx_conflicts SET state = 'dismissed', resolved_at = ?, resolution_note = ? WHERE id = ? AND state = 'open'"
  ).run(resolvedAt, redactText(cleanNote), conflictId);
  if (!res?.changes) {
    throw Error(`Conflict ${conflictId} state changed concurrently`);
  }
  return {
    conflictId,
    action,
    approved,
    state: 'dismissed',
  };
}
