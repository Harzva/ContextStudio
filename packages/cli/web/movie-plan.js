// The command line and both players use these same stable IDs. Join just
// before a downbeat and repeat eight bars when the film runs past 32 s.
export const movieMusic = Object.freeze({
  starlight: { title: '星光手账', instrument: '轻快节拍', bpm: 112, joinAt: 26.68 },
  stroll: { title: '晴天散步', instrument: '木吉他', bpm: 120, joinAt: 27.92 },
  night: { title: '夜班电台', instrument: '电钢琴', bpm: 90, joinAt: 26.59 },
});

export function validMusic(id) {
  return typeof id === 'string' && (id === 'none' || Object.hasOwn(movieMusic, id));
}

// Pure timeline shared by the workbench, CLI and isolated player. Times are
// calculated in tenths first. The final length is a whole number of both
// 1,024-sample AAC packets and 960-sample Opus packets at 48 kHz.
export function moviePlan(d, settings = {}) {
  const pictures = settings.images?.length || 0;
  const has = (key) => Boolean(d[key]?.length);
  const rich = d.focus || {};
  const middle = [
    ['agents', '智能体搭档', has('agents'), agentTiming(d.agents?.length ?? 0).units],
    ['projects', '项目足迹', d.portfolio?.count > 0, 55],
    ['album', '我的作品', pictures > 0, Math.max(40, 23 * pictures + 8)],
    ['heat', '全年足迹', true, 50],
    ['week', '星期节奏', true, 40, 3.8],
    ['clock', '一天的作息', has('hours'), 50],
    ['calendar', '会响的日历', true, 100, 7.8],
    ['depth', '最长对话', true, 39, 17.8],
    ['lengths', '对话分布', has('depth'), 46],
    ['topics', '意图和主题', rich.intents?.length && rich.topics?.length, 58],
    ['radar', '协作方向', rich.radar?.some((x) => x.count), 53],
    ['terms', '年度热词', rich.words?.length, 47],
    ['models', '模型与用量', d.usage?.families?.length || d.usage?.tokens, 52],
    ['months', '十二个月', true, 63, 21.7],
    ['race', '编程语言榜', has('ranking'), 63, 21.7],
  ];
  const preset = settings.preset ?? 'highlights';
  const core = ['week', 'calendar', 'depth', has('ranking') ? 'race' : 'months'];
  const sets = {
    short: core,
    highlights: [...core, 'agents', 'projects', 'clock', 'topics', 'radar', 'terms', 'models'],
    full: middle.map((row) => row[0]),
    custom: settings.scenes,
  };
  if (
    !Object.hasOwn(sets, preset) ||
    !Array.isArray(sets[preset]) ||
    sets[preset].some((id) => !middle.some((row) => row[0] === id))
  )
    throw Error('请选择有效的场景。');
  const chosen = new Set(sets[preset]);
  if (pictures) chosen.add('album');
  const choices = middle.map(([id, name, enabled]) => ({
    id,
    name,
    enabled: Boolean(enabled),
    selected: Boolean(enabled && chosen.has(id)),
  }));
  const rows = middle.filter(([id, , ok]) => ok && chosen.has(id));
  if (!rows.length) throw Error('至少选一个有数据的场景，或添加图片。');
  let units = 0;
  const chapters = [['intro', '序曲', true, 38, 0], ...rows, ['outro', '尾声', true, 40, 28]].map(
    ([id, name, , length, origin = 0]) => {
      const start = units / 10;
      units += length;
      return { id, name, origin, start, end: units / 10 };
    },
  );
  const duration = (Math.ceil(units / 16) * 16) / 10;
  chapters.at(-1).end = duration;
  return { preset, choices, chapters, duration };
}

export function showsMovieProjects(settings) {
  if (settings.preset === 'short') return false;
  return settings.preset !== 'custom' || !!settings.scenes?.includes('projects');
}

// Optional, explicitly authored titles. Never derive one from a filename.
export function pictureLabel(input) {
  if (typeof input !== 'string') return '';
  const s = input.trim();
  return /^[\p{L}\p{N} ·.，、。！_-]{1,22}$/u.test(s) &&
    !/sk[-_]|gh[pousr]_|github_pat_|(?:account|token|secret|password|bearer)[ _-]|\d{10,}|[a-f\d]{18}/i.test(
      s,
    )
    ? s
    : '';
}

// Both the selector and the export show at most seven recorded families.
// Stable ties follow the model vocabulary, regardless of the import order.
export function movieModelRows(rows, sessions, coverage) {
  if (!Number.isSafeInteger(coverage) || coverage < 1 || coverage > sessions) return [];
  const order = ['GPT', 'Claude', 'Kimi', 'Gemini', 'DeepSeek', 'Qwen', 'GLM', 'Grok', 'Llama', 'Hunyuan'];
  const totals = new Map();
  for (const row of (Array.isArray(rows) ? rows : []).slice(0, 100)) {
    if (
      order.includes(row?.name) &&
      Number.isSafeInteger(row.count) &&
      row.count > 0 &&
      row.count <= sessions
    ) {
      totals.set(row.name, row.count);
    }
  }
  return order
    .filter((name) => totals.has(name))
    .map((name) => ({ name, count: totals.get(name) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 7);
}

// One local clock for lights, landings, sound effects and the ranking hold.
// The 32-second short cut omits the entire chapter.
export function agentTiming(count) {
  const wall = count > 8 ? 4.8 : count > 3 ? 4 : 3.2;
  const step = (max, span) => Math.min(max, span / Math.max(count - 1, 1));
  const gap = step(0.42, 2.68);
  const lights = Array.from({ length: count }, (_, i) => 0.5 + i * gap);
  const landings = Array.from({ length: count }, (_, i) => wall + 0.38 + i * step(0.042, 0.24));
  const arrivals = Array.from({ length: count }, (_, i) => wall + 0.72 + i * step(0.15, 1.07));
  return { wall, lights, landings, arrivals, units: Math.round(wall * 10) + (count > 8 ? 68 : 51) };
}

// A name selects a row. Reports never supply the artwork itself.
export const movieAgentNames = Object.freeze([
  'Codex',
  'Claude Code',
  'Kimi Code',
  'ChatGPT',
  'WorkBuddy',
  'Bot Studio',
  'ZCode',
  'Pi',
  'CodeBuddy',
  'OpenCode',
  'Antigravity CLI',
  'Antigravity IDE',
  'Hermes',
  'Grok',
  'Cursor',
  'Gemini CLI',
  'Windsurf',
  'Copilot',
]);
const movieProducts = new Set([
  ...movieAgentNames,
  'GPT',
  'Claude',
  'Kimi',
  'Gemini',
  'DeepSeek',
  'Qwen',
  'GLM',
  'Llama',
  'Hunyuan',
]);

export function movieIconNames(agents, families) {
  return [...new Set([...agents, ...families].filter((name) => movieProducts.has(name)))];
}

// Never infer a product from its vendor, initials, extension, or selection order.
// Resolve all conflicts before opening the first file. Unmatched files stay unread.
export function matchMovieIcons(files, names) {
  const key = (s) =>
    s
      .normalize('NFKC')
      .trim()
      .replace(/[ _-]+/g, '')
      .toLowerCase();
  const terms = new Map(movieIconNames(names, []).map((name) => [key(name), name]));
  const matches = new Map();
  const conflicts = new Set();
  for (const file of files) {
    const stem = /^([^./\\]+)\.(?:png|jpe?g|webp)$/i.exec(file.name)?.[1];
    const name = stem && terms.get(key(stem));
    if (!name || conflicts.has(name)) continue;
    if (matches.has(name)) {
      conflicts.add(name);
      matches.delete(name);
    } else matches.set(name, file);
  }
  return { matches, conflicts: [...conflicts], skipped: files.length - matches.size };
}
