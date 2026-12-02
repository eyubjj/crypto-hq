/**
 * Safe-text rule for short status strings from a feed (e.g. swing status.health.reason): plain text only, one line,
 * capped at `max` characters. Anything that mentions a key, token, secret, auth or password (case-insensitive) is
 * never shown: returns null and the caller keeps only its badge.
 */
const UNSAFE_RE = /key|token|secret|auth|password/i;

export function safeText(raw: unknown, max = 140): string | null {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const flat = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!flat || UNSAFE_RE.test(flat)) return null;
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}
