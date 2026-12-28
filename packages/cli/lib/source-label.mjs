// Use identical names in monthly input statistics and the agent ranking.
const SOURCE_TO_TOOL = Object.freeze({
  codex: 'Codex',
  'codex-default':'Codex',
  claude: 'Claude Code',
  'claude-code': 'Claude Code',
  claudecode: 'Claude Code',
  kimi: 'Kimi Code',
  'kimi-code': 'Kimi Code',
  kimicode: 'Kimi Code',
  chatgpt: 'ChatGPT',
  botstudio: 'Bot Studio',
  'bot-studio': 'Bot Studio',
  openbot: 'Bot Studio',
  workbuddy: 'WorkBuddy',
  codebuddy: 'CodeBuddy',
  zcode: 'ZCode',
  pi: 'Pi',
  opencode: 'OpenCode',
  antigravity: 'Antigravity IDE',
  'antigravity-ide': 'Antigravity IDE',
  'antigravity-cli': 'Antigravity CLI',
  agy: 'Antigravity CLI',
  'agy-ide': 'Antigravity IDE',
  'agy-cli': 'Antigravity CLI',
  gemini: 'Gemini CLI',
  'gemini-cli': 'Gemini CLI',
  hermes: 'Hermes',
  grok: 'Grok',
  cursor: 'Cursor',
  windsurf: 'Windsurf',
  copilot: 'Copilot',
});

export function knownTool(value) {
  if (typeof value!=='string') return;
  const key=value.trim().toLowerCase().replace(/[ _]+/g,'-');
  if (Object.hasOwn(SOURCE_TO_TOOL,key)) return SOURCE_TO_TOOL[key];
}
