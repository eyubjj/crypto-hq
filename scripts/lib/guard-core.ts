/**
 * Secret / paper-only scanner. Patterns are assembled from fragments so this file
 * never contains the literal strings it hunts for.
 */
import { readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative, sep } from 'node:path';

export interface Rule { id: string; re: RegExp; exemptPrefixes?: string[] }
export interface Finding { file: string; line: number; rule: string }

const j = (...p: string[]) => p.join('');

/** The concatenated MT5 order-call identifier. Banned everywhere, no exemptions. */
export const MT5_ORDER_CALL = j('order', '_', 'send');

/** Verbatim contract copies quote endpoint names inside their own guard rules. */
const CONTRACT_COPIES = ['docs/contract/'];

export const RULES: Rule[] = [
  { id: 'mt5-order-call', re: new RegExp(MT5_ORDER_CALL, 'i') },
  { id: 'create-order', re: new RegExp(j('create', '_?', 'order'), 'i'), exemptPrefixes: CONTRACT_COPIES },
  { id: 'coinbase-order-create', re: new RegExp(j('coinbase', '_', 'ord', 'ers', '_', 'create'), 'i'), exemptPrefixes: CONTRACT_COPIES },
  { id: 'order-endpoint', re: new RegExp(j('[\'"`/]', 'ord', 'ers', '(?:/|[\'"`?]|\\b)'), 'i'), exemptPrefixes: CONTRACT_COPIES },
  { id: 'coinbase-brokerage-private', re: new RegExp(j('api/v3/brokerage/', '(?:ord' + 'ers|accounts|portfolios|convert|payment_methods|key_permissions)'), 'i') },
  { id: 'coinbase-api-host', re: new RegExp(j('api', '\\.', 'coinbase', '\\.', 'com'), 'i'), exemptPrefixes: CONTRACT_COPIES },
  { id: 'coinbase-auth-header', re: new RegExp(j('CB', '-ACCESS-', '(?:KEY|SIGN|PASSPHRASE|TIMESTAMP)'), 'i') },
  { id: 'pem-private-key', re: new RegExp(j('-----BEGIN ', '[A-Z ]*', 'PRIVATE KEY-----')) },
  { id: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { id: 'github-token', re: new RegExp(j('\\b(?:gh', '[pousr]_[A-Za-z0-9]{30,}|github', '_pat_[A-Za-z0-9_]{30,})')) },
  { id: 'aws-key', re: new RegExp(j('\\bAK', 'IA[0-9A-Z]{16}\\b')) },
  { id: 'anthropic-key', re: new RegExp(j('\\bsk-', 'ant-[A-Za-z0-9_-]{20,}')) },
  { id: 'openai-style-key', re: new RegExp(j('\\bsk-', '(?:proj-)?[A-Za-z0-9]{32,}')) },
  { id: 'oauth-token-assignment', re: new RegExp(j('CLAUDE_CODE_', 'OAUTH_TOKEN', '\\s*[=:]\\s*[\'"]?[A-Za-z0-9_-]{12,}')) },
  {
    id: 'hardcoded-secret',
    re: new RegExp(j('(?:api[_-]?key|api[_-]?secret|secret[_-]?key|private[_-]?key|access[_-]?token|client[_-]?secret|passphrase)', '["\']?\\s*[:=]\\s*["\'][A-Za-z0-9/+_=\\-]{16,}["\']'), 'i'),
  },
];

/** Files the scanner should look at: tracked + untracked-but-not-ignored, plus optional extra dirs. */
export function listRepoFiles(root: string): string[] {
  const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' });
  return out.split('\0').filter(Boolean);
}

const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|pdf|zip)$/i;

export function scanText(rel: string, text: string, rules: Rule[] = RULES, extra: RegExp[] = []): Finding[] {
  const findings: Finding[] = [];
  const lines = text.split('\n');
  const posix = rel.split(sep).join('/');
  lines.forEach((ln, i) => {
    for (const r of rules) {
      if (r.exemptPrefixes?.some((p) => posix.startsWith(p))) continue;
      if (r.re.test(ln)) findings.push({ file: posix, line: i + 1, rule: r.id });
    }
    for (const re of extra) if (re.test(ln)) findings.push({ file: posix, line: i + 1, rule: 'production-passcode' });
  });
  return findings;
}

export function scanFiles(root: string, files: string[], extra: RegExp[] = []): Finding[] {
  const findings: Finding[] = [];
  for (const f of files) {
    if (BINARY_EXT.test(f)) continue;
    const abs = join(root, f);
    let st;
    try { st = statSync(abs); } catch { continue; }
    if (!st.isFile() || st.size > 5_000_000) continue;
    findings.push(...scanText(relative(root, abs), readFileSync(abs, 'utf8'), RULES, extra));
  }
  return findings;
}

/** Escape a literal for use inside a RegExp. */
export function literalRe(s: string): RegExp {
  return new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}
