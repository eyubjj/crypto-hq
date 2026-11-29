/** Number formatting. Signed money always carries + or a real minus (U+2212). */

export const MINUS = '−';

const usd2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const num = (d: number) => new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

function signOf(n: number, signed: boolean): string {
  if (n < 0) return MINUS;
  if (signed && n > 0) return '+';
  return '';
}

/** Treat values that round to zero as zero so we never print "−0.00". */
function clean(n: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f === 0 ? 0 : n;
}

export function fmtUsd(n: number, opts: { signed?: boolean; cents?: boolean } = {}): string {
  const cents = opts.cents ?? true;
  const v = clean(n, cents ? 2 : 0);
  const body = (cents ? usd2 : usd0).format(Math.abs(v));
  return `${signOf(v, opts.signed ?? false)}$${body}`;
}

export function fmtPct(n: number, opts: { signed?: boolean; digits?: number } = {}): string {
  const d = opts.digits ?? 2;
  const v = clean(n, d);
  return `${signOf(v, opts.signed ?? false)}${num(d).format(Math.abs(v))}%`;
}

/** Percentage-point difference (e.g. excess vs benchmark). */
export function fmtPp(n: number, digits = 1): string {
  const v = clean(n, digits);
  return `${signOf(v, true)}${num(digits).format(Math.abs(v))} pp`;
}

export function fmtNum(n: number, digits = 2): string {
  const v = clean(n, digits);
  return `${signOf(v, false)}${num(digits).format(Math.abs(v))}`;
}

export function fmtQty(n: number, unit: 'coin' | 'contract'): string {
  if (unit === 'contract') return `${fmtNum(n, 0)} ct`;
  const abs = Math.abs(n);
  const d = abs >= 100 ? 2 : abs >= 1 ? 4 : 6;
  return fmtNum(n, d);
}

export function fmtPrice(n: number): string {
  const d = Math.abs(n) >= 100 ? 2 : Math.abs(n) >= 1 ? 3 : 4;
  return `$${num(d).format(n)}`;
}

/** Sign class for colouring signed money: gain | loss | flat. */
export function signClass(n: number, digits = 2): 'gain' | 'loss' | 'flat' {
  const v = clean(n, digits);
  return v > 0 ? 'gain' : v < 0 ? 'loss' : 'flat';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "28 Nov 2026" from YYYY-MM-DD (UTC, no timezone drift). */
export function fmtDate(iso: string, withYear = true): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number) as [number, number, number];
  return withYear ? `${d} ${MONTHS[m - 1]} ${y}` : `${d} ${MONTHS[m - 1]}`;
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
}
