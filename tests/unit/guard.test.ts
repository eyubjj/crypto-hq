import { describe, expect, it } from 'vitest';
import { MT5_ORDER_CALL, listRepoFiles, scanFiles, scanText } from '../../scripts/lib/guard-core.ts';
import { REPO_ROOT } from '../../scripts/lib/validate.ts';

// Samples are assembled at runtime so this file never contains the strings it tests for.
const j = (...p: string[]) => p.join('');

describe('paper-only / secret guard', () => {
  it('the repository is clean', () => {
    const findings = scanFiles(REPO_ROOT, listRepoFiles(REPO_ROOT));
    expect(findings).toEqual([]);
  });

  it('the MT5 order-call identifier is banned everywhere, including docs and contract copies', () => {
    expect(MT5_ORDER_CALL).toHaveLength(10);
    for (const file of ['src/x.ts', 'README.md', 'docs/contract/SPEC.md', 'SPEC.md']) {
      expect(scanText(file, `mt5.${MT5_ORDER_CALL}(req)`).map((f) => f.rule)).toContain('mt5-order-call');
      expect(scanText(file, `// ${MT5_ORDER_CALL.toUpperCase()}`).length).toBeGreaterThan(0);
    }
  });

  it.each([
    ['create-order', j('client.create', '_order(', 'x)')],
    ['create-order', j('client.create', 'Order(x)')],
    ['order-endpoint', j('fetch("/api/v3/brokerage/', 'ord', 'ers', '")')],
    ['coinbase-brokerage-private', j('GET api/v3/brokerage/', 'accounts')],
    ['coinbase-api-host', j('https://api', '.coinbase', '.com/v2/user')],
    ['coinbase-auth-header', j('headers["CB', '-ACCESS-SIGN"]')],
    ['pem-private-key', j('-----BEGIN EC ', 'PRIVATE KEY-----')],
    ['jwt', j('eyJhbGciOiJFUzI1NiJ9', '.', 'eyJzdWIiOiJvcmdhbml6YXRpb25zIn0', '.', 'c2lnbmF0dXJlc2lnbmF0dXJl')],
    ['github-token', j('gh', 'p_', 'a'.repeat(36))],
    ['anthropic-key', j('sk-', 'ant-', 'b'.repeat(30))],
    ['oauth-token-assignment', j('CLAUDE_CODE_', 'OAUTH_TOKEN', '=', 'x'.repeat(20))],
    ['hardcoded-secret', j('const api', '_secret = "', 'Zm9vYmFyYmF6cXV4MTIzNDU2', '"')],
    ['hardcoded-secret', j('"api', '_key": "', 'organizations0123456789abcdef', '"')],
  ])('detects %s', (rule, sample) => {
    expect(scanText('src/sample.ts', sample).map((f) => f.rule)).toContain(rule);
  });

  it('contract copies may quote endpoint names, but nothing else may', () => {
    const line = j('- `create', '_order`');
    expect(scanText('docs/contract/RISK_POLICY.md', line)).toEqual([]);
    expect(scanText('README.md', line).length).toBeGreaterThan(0);
  });

  it('does not flag ordinary paper-desk words', () => {
    const benign = ['side: buy | sell (data field)', 'Trade log', 'sort order', 'kill_switch_reason', 'H1-spot-000001', 'passcode file'];
    for (const b of benign) expect(scanText('src/x.ts', b)).toEqual([]);
  });
});
