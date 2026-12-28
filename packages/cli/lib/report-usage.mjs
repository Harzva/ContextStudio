// Share aggregate counters only. Cache reads and reasoning are often already
// included in provider totals, so only accept a disjoint, reconciled split.
export function safeUsage(value, sessions) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const {tokens, tokenSessions, tokenBreakdown: split} = value;
  if (![tokens, tokenSessions, sessions].every(n => Number.isSafeInteger(n) && n > 0)
    || tokenSessions > sessions || tokens < tokenSessions) return null;
  const out = {tokens, tokenSessions};
  if (!split || typeof split !== 'object' || Array.isArray(split)) return out;
  const {input, output, cacheRead, cacheWrite, total} = split;
  if ([input, output, cacheRead, cacheWrite].every(n => Number.isSafeInteger(n) && n >= 0)
    && total === tokens && input + output + cacheRead + cacheWrite === total) {
    out.tokenBreakdown = {input, output, cacheRead, cacheWrite, total};
  }
  return out;
}
