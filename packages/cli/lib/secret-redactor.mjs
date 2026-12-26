// Standalone greenfield double-pass secret redactor for ContextStudio.
// Defense-in-depth scrubbing across API tokens, auth headers, env assignments,
// URL credentials/query tokens, PEM private keys, and nested JSON objects.

const PLACEHOLDER = '[REDACTED]';
const REDACTED_RE = /^\[REDACTED(?:_[A-Z0-9]+)?\]$/;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SECRET_KEY_RE = /(?:^|[_-])(token|secret|password|passwd|pwd|api[_-]?key|apikey|access[_-]?key|private[_-]?key|client[_-]?secret|auth(?:orization)?|credential|cookie|session[_-]?(?:token|secret|cookie|key)|bearer)(?:$|[_-])/i;

const SAFE_PROSE_WORDS = new Set([
  'true', 'false', 'null', 'undefined', 'none', 'empty', 'missing', 'invalid',
  'expired', 'required', 'expected', 'unknown', 'disabled', 'enabled', 'redacted',
  'ok', 'failed', 'error', 'denied', 'unauthorized',
]);

const TOKEN_RULES = [
  // PEM private key blocks
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, () => '[REDACTED_PRIVATE_KEY]'],
  // OpenAI / Anthropic / OpenRouter / xAI / Stripe style secret prefixes
  [/(?<![A-Za-z0-9_-])sk-(?:proj-|ant-|or-|live-|test-)?[A-Za-z0-9_-]{12,}/g, () => PLACEHOLDER],
  [/(?<![A-Za-z0-9_-])xai-[A-Za-z0-9_-]{12,}/g, () => PLACEHOLDER],
  // Google API keys and OAuth tokens
  [/(?<![A-Za-z0-9_-])AIza[0-9A-Za-z_-]{20,}/g, () => PLACEHOLDER],
  [/(?<![A-Za-z0-9_-])ya29\.[0-9A-Za-z._-]{16,}/g, () => PLACEHOLDER],
  // GitHub PATs / OAuth / Fine-grained tokens
  [/(?<![A-Za-z0-9_-])gh[pousr]_[A-Za-z0-9_]{16,}/g, () => PLACEHOLDER],
  [/(?<![A-Za-z0-9_-])github_pat_[A-Za-z0-9_]{20,}/g, () => PLACEHOLDER],
  // Slack & HuggingFace tokens
  [/(?<![A-Za-z0-9_-])xox[baprs]-[A-Za-z0-9-]{10,}/g, () => PLACEHOLDER],
  [/(?<![A-Za-z0-9_-])hf_[A-Za-z0-9]{16,}/g, () => PLACEHOLDER],
  // AWS access key IDs
  [/(?<![A-Za-z0-9_-])(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9_-])/g, () => PLACEHOLDER],
  // JWTs
  [/(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?![A-Za-z0-9_-])/g, () => PLACEHOLDER],
  // Authorization headers (Bearer / Basic / Token with non-prose credential value)
  [/\b(Bearer|Basic)\s+(?!\[REDACTED(?:_[A-Z0-9]+)?\])[A-Za-z0-9._~+\/=-]{8,}/gi, (_m, scheme) => `${scheme} ${PLACEHOLDER}`],
  [/\b(Token)\s+(?!\[REDACTED(?:_[A-Z0-9]+)?\])(?=[A-Za-z0-9._~+\/=-]*[\d._~+\/=-])[A-Za-z0-9._~+\/=-]{8,}/gi, (_m, scheme) => `${scheme} ${PLACEHOLDER}`],
  // URL embedded credentials scheme://user:pass@host
  [/\b([A-Za-z][A-Za-z0-9+.-]{0,31}:\/\/)([^:\s/@"'<>]{1,64}):(?!\[REDACTED(?:_[A-Z0-9]+)?\])([^@\s"'<>]{2,256})@/g, (_m, scheme, user) => `${scheme}${user}:${PLACEHOLDER}@`],
  // URL query-string secrets (?token=..., &api_key=..., &access_token=..., &sig=...)
  [/([?&](?:api[_-]?key|apikey|token|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|session[_-]?token|client[_-]?secret|secret|password|passwd|auth|sig|signature|key)=)(?!\[REDACTED(?:_[A-Z0-9]+)?\])[^&\s"'<>#]+/gi, (_m, prefix) => `${prefix}${PLACEHOLDER}`],
  // Env vars / config assignments / JSON / YAML secret key-value pairs
  [/((?:export\s+)?["']?(?:[A-Z0-9_]*?(?:API_KEY|SECRET_ACCESS_KEY|SECRET_KEY|ACCESS_KEY|SESSION_TOKEN|AUTH_TOKEN|ACCESS_TOKEN|REFRESH_TOKEN|CLIENT_SECRET|PRIVATE_KEY|PASSWORD|PASSWD|TOKEN|SECRET)|x-api-key|x-goog-api-key|authorization|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?key|password|passwd|_authToken)["']?\s*([:=])\s*)(?:(?!["']?\[REDACTED(?:_[A-Z0-9]+)?\])(?:"((?:[^"\\\r\n]|\\.)+)"|'((?:[^'\\\r\n]|\\.)+)'|([^\s"',;}\])&]+)))/gi,
    (full, prefix, sep, dq, sq, uq) => {
      const val = dq ?? sq ?? uq ?? '';
      if (!val || REDACTED_RE.test(val) || /^(?:Bearer|Basic|Token)\s+\[REDACTED(?:_[A-Z0-9]+)?\]$/i.test(val)) return full;
      if (uq !== undefined && SAFE_PROSE_WORDS.has(uq.toLowerCase())) return full;
      if (sep === ':' && uq !== undefined && uq.length < 6 && !/^\S*[\d_/+=-]\S*$/.test(uq)) return full;
      if (dq !== undefined) return `${prefix}"${PLACEHOLDER}"`;
      if (sq !== undefined) return `${prefix}'${PLACEHOLDER}'`;
      return `${prefix}${PLACEHOLDER}`;
    }
  ],
];

function applySinglePass(input) {
  let text = input;
  let redactions = 0;
  for (const [pattern, replacer] of TOKEN_RULES) {
    const re = new RegExp(pattern.source, pattern.flags);
    text = text.replace(re, (...args) => {
      const match = args[0];
      const next = replacer(...args);
      if (next !== match) redactions += 1;
      return next;
    });
  }
  return { text, redactions };
}

export function redactSecrets(value) {
  if (value === null || value === undefined) return { text: '', redactions: 0 };
  const raw = String(value);
  if (!raw) return { text: '', redactions: 0 };
  return applySinglePass(raw);
}

export function redactSecretsDoublePass(value) {
  if (value === null || value === undefined) return { text: '', redactions: 0, passes: 2 };
  const raw = String(value);
  if (!raw) return { text: '', redactions: 0, passes: 2 };
  const pass1 = applySinglePass(raw);
  const pass2 = applySinglePass(pass1.text);
  return { text: pass2.text, redactions: pass1.redactions + pass2.redactions, passes: 2 };
}

export function hasSecretLiteral(value, { maxDepth = 24 } = {}) {
  const seen = new WeakSet();
  const inspect = (node, depth) => {
    if (depth > maxDepth || node === null || node === undefined) return false;
    if (typeof node === 'string') {
      if (!node || REDACTED_RE.test(node.trim())) return false;
      return applySinglePass(node).redactions > 0;
    }
    if (typeof node !== 'object') return false;
    if (seen.has(node)) return false;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) if (inspect(item, depth + 1)) return true;
      return false;
    }
    for (const [key, child] of Object.entries(node)) {
      if (SECRET_KEY_RE.test(key)) {
        if (typeof child === 'string' && child.trim() && !REDACTED_RE.test(child.trim())) return true;
        if (typeof child === 'number' || typeof child === 'boolean') return true;
      }
      if (inspect(child, depth + 1)) return true;
    }
    return false;
  };
  return inspect(value, 0);
}

export function redactValue(value, { passes = 2, maxDepth = 16, maxKeys = 256 } = {}) {
  const seen = new WeakSet();
  const runText = passes >= 2
    ? str => redactSecretsDoublePass(str)
    : str => redactSecrets(str);
  let totalRedactions = 0;

  const walk = (node, depth) => {
    if (depth > maxDepth) return '[DEPTH_LIMIT]';
    if (node === null || node === undefined) return node;
    if (typeof node === 'boolean') return node;
    if (typeof node === 'number') return Number.isFinite(node) ? node : null;
    if (typeof node === 'string') {
      const cleaned = runText(node);
      totalRedactions += cleaned.redactions;
      return cleaned.text;
    }
    if (typeof node !== 'object') {
      const cleaned = runText(String(node));
      totalRedactions += cleaned.redactions;
      return cleaned.text;
    }
    if (seen.has(node)) return '[CIRCULAR]';
    seen.add(node);
    try {
      if (Array.isArray(node)) {
        return node.map(item => walk(item, depth + 1));
      }
      const out = {};
      let count = 0;
      for (const [key, child] of Object.entries(node)) {
        if (UNSAFE_KEYS.has(key)) continue;
        if (count >= maxKeys) break;
        count += 1;
        if (SECRET_KEY_RE.test(key)) {
          if (child === null || child === undefined || child === '') {
            out[key] = child;
          } else {
            totalRedactions += 1;
            out[key] = PLACEHOLDER;
          }
        } else {
          out[key] = walk(child, depth + 1);
        }
      }
      return out;
    } finally {
      seen.delete(node);
    }
  };

  const valueOut = walk(value, 0);
  return { value: valueOut, redactions: totalRedactions, passes: passes >= 2 ? 2 : 1 };
}
