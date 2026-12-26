// Pure timeline shared by the workbench, CLI and isolated player. Times are
// calculated in tenths first. The final length is a whole number of both
// 1,024-sample AAC packets and 960-sample Opus packets at 48 kHz.
export function moviePlan(d, settings = {}) {
  const pictures = settings.images?.length || 0;
  const has = (key) => Boolean(d[key]?.length);
  const rich = d.focus || {};
  const middle = [
    ['agents', '智能体搭档', has('agents'), d.agents?.length > 8 ? 68 : 51],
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

// These are ContextStudio's index tabs, not third-party artwork. Use the
// same abbreviations in the editor and the film. Each one stays legible
// in monochrome as well as at phone size in the two-column ranking.
const movieTabs = new Map([
  ['Codex', ['CX', 0]],
  ['Claude Code', ['CC', 1]],
  ['Kimi Code', ['KC', 2]],
  ['ChatGPT', ['CH', 3]],
  ['WorkBuddy', ['WB', 4]],
  ['Bot Studio', ['BS', 5]],
  ['ZCode', ['ZC', 1]],
  ['Pi', ['PI', 2]],
  ['CodeBuddy', ['CB', 3]],
  ['OpenCode', ['OC', 5]],
  ['Antigravity CLI', ['AC', 1]],
  ['Antigravity IDE', ['AI', 4]],
  ['Hermes', ['HE', 4]],
  ['Grok', ['GR', 5]],
  ['Cursor', ['CU', 2]],
  ['Gemini CLI', ['GC', 0]],
  ['Windsurf', ['WS', 3]],
  ['Copilot', ['CP', 4]],
  ['GPT', ['GP', 0]],
  ['Claude', ['CL', 1]],
  ['Kimi', ['KM', 2]],
  ['Gemini', ['GM', 4]],
  ['DeepSeek', ['DS', 3]],
  ['Qwen', ['QW', 2]],
  ['GLM', ['GL', 4]],
  ['Llama', ['LL', 3]],
  ['Hunyuan', ['HY', 1]],
]);

export function movieIconNames(agents, families) {
  return [...new Set([...agents, ...families].filter((name) => movieTabs.has(name)))];
}

// Generated in memory with the local system font, without network or disk.
export function movieTab(name) {
  const [text, tint] = movieTabs.get(name);
  const tile = document.createElement('canvas');
  tile.width = tile.height = 160;
  const pen = tile.getContext('2d');
  pen.fillStyle = ['#5541a1', '#b3331e', '#25272e', '#7f3865', '#24617b', '#88501e'][tint];
  pen.beginPath();
  pen.roundRect(5, 8, 150, 144, 26);
  pen.fill();
  pen.fillStyle = '#fff';
  for (let x = 40; x <= 120; x += 40) {
    pen.beginPath();
    pen.roundRect(x - 7, 24, 14, 10, 5);
    pen.fill();
  }
  pen.textAlign = 'center';
  pen.font = '900 78px Arial, sans-serif';
  pen.fillText(text, 80, 121, 131);
  return tile;
}
