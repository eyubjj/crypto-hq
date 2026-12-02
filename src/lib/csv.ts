/**
 * Minimal CSV parsing + validation against the v1 column documents
 * (schemas/v1/equity.columns.json, schemas/v1/trades.columns.json).
 * Framework-free: used by the build, the tests and the browser.
 */

export interface ColumnSpec {
  name: string;
  type: 'date' | 'datetime' | 'enum' | 'number' | 'integer' | 'string';
  required: boolean;
  values?: string[];
  description?: string;
}

export interface ColumnsDoc {
  schema_version: string;
  format: 'csv';
  header: boolean;
  newline?: string;
  column_order_locked: boolean;
  columns: ColumnSpec[];
}

export interface CsvResult {
  ok: boolean;
  errors: string[];
  header: string[];
  rows: Record<string, string>[];
}

const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const DATETIME_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?Z$/;
const NUMBER_RE = /^-?[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?$/;

export function isIsoDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function isIsoTimestampZ(s: string): boolean {
  return DATETIME_RE.test(s) && !Number.isNaN(Date.parse(s)) && isIsoDate(s.slice(0, 10));
}

export function isCsvNumber(s: string): boolean {
  return NUMBER_RE.test(s) && Number.isFinite(Number(s));
}

/** RFC-4180-ish parser (quotes, escaped quotes). Expects LF newlines. */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); out.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length > 0) { row.push(cell); out.push(row); }
  return out;
}

export function validateCsv(text: string, doc: ColumnsDoc, maxErrors = 25): CsvResult {
  const errors: string[] = [];
  const push = (e: string) => { if (errors.length < maxErrors) errors.push(e); };
  if (text.charCodeAt(0) === 0xfeff) push('file starts with a BOM; expected plain UTF-8');
  if (text.includes('\r')) push('CR characters found; newline must be LF');
  const table = parseCsv(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  const header = table[0] ?? [];
  const expected = doc.columns.map((c) => c.name);
  if (header.length !== expected.length || header.some((h, i) => h !== expected[i])) {
    push(`header mismatch: expected "${expected.join(',')}", got "${header.join(',')}"`);
    return { ok: false, errors, header, rows: [] };
  }
  const rows: Record<string, string>[] = [];
  for (let r = 1; r < table.length; r++) {
    const cells = table[r] as string[];
    const line = r + 1;
    if (cells.length === 1 && cells[0] === '') { push(`line ${line}: blank line`); continue; }
    if (cells.length !== expected.length) { push(`line ${line}: expected ${expected.length} cells, got ${cells.length}`); continue; }
    const rec: Record<string, string> = {};
    doc.columns.forEach((col, i) => {
      const v = cells[i] as string;
      rec[col.name] = v;
      if (v === '') {
        if (col.required) push(`line ${line}: ${col.name} is required`);
        return;
      }
      switch (col.type) {
        case 'date': if (!isIsoDate(v)) push(`line ${line}: ${col.name} "${v}" is not YYYY-MM-DD`); break;
        case 'datetime': if (!isIsoTimestampZ(v)) push(`line ${line}: ${col.name} "${v}" is not ISO-8601 ending in Z`); break;
        case 'number': if (!isCsvNumber(v)) push(`line ${line}: ${col.name} "${v}" is not a plain number`); break;
        case 'integer': if (!/^-?[0-9]+$/.test(v)) push(`line ${line}: ${col.name} "${v}" is not an integer`); break;
        case 'enum': if (!(col.values ?? []).includes(v)) push(`line ${line}: ${col.name} "${v}" not in [${(col.values ?? []).join(', ')}]`); break;
        case 'string': break;
      }
    });
    rows.push(rec);
  }
  return { ok: errors.length === 0, errors, header, rows };
}

/** Type check one non-blank cell. Returns an error message (without the line prefix) or null. */
export function checkCell(col: ColumnSpec, v: string): string | null {
  switch (col.type) {
    case 'date': return isIsoDate(v) ? null : `${col.name} "${v}" is not YYYY-MM-DD`;
    case 'datetime': return isIsoTimestampZ(v) ? null : `${col.name} "${v}" is not ISO-8601 ending in Z`;
    case 'number': return isCsvNumber(v) ? null : `${col.name} "${v}" is not a plain number`;
    case 'integer': return /^-?[0-9]+$/.test(v) ? null : `${col.name} "${v}" is not an integer`;
    case 'enum': return (col.values ?? []).includes(v) ? null : `${col.name} "${v}" not in [${(col.values ?? []).join(', ')}]`;
    default: return null;
  }
}

/**
 * By-name validation (column order not locked): every required column must be in the header, optional columns may be
 * absent (their cells read as ""), unknown extra columns are ignored, duplicate header names fail. Lenient about
 * transport details the ordered validator rejects: a UTF-8 BOM and CRLF newlines are accepted.
 * Rows carry only the documented columns.
 */
export function validateCsvByName(text: string, doc: ColumnsDoc, maxErrors = 25): CsvResult {
  const errors: string[] = [];
  const push = (e: string) => { if (errors.length < maxErrors) errors.push(e); };
  const clean = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).replace(/\r\n?/g, '\n');
  const table = parseCsv(clean);
  const header = (table[0] ?? []).map((h) => h.trim());
  if (header.length === 0 || (header.length === 1 && header[0] === '')) {
    push('empty file: no header row');
    return { ok: false, errors, header, rows: [] };
  }
  const dup = header.filter((h, i) => header.indexOf(h) !== i);
  if (dup.length) push(`duplicate header column(s): ${[...new Set(dup)].join(', ')}`);
  const missing = doc.columns.filter((c) => c.required && !header.includes(c.name)).map((c) => c.name);
  if (missing.length) push(`missing required column(s): ${missing.join(', ')}`);
  if (errors.length) return { ok: false, errors, header, rows: [] };
  const idx = new Map(doc.columns.map((c) => [c.name, header.indexOf(c.name)]));
  const rows: Record<string, string>[] = [];
  for (let r = 1; r < table.length; r++) {
    const cells = table[r] as string[];
    const line = r + 1;
    if (cells.length === 1 && cells[0] === '') { push(`line ${line}: blank line`); continue; }
    if (cells.length !== header.length) { push(`line ${line}: expected ${header.length} cells, got ${cells.length}`); continue; }
    const rec: Record<string, string> = {};
    for (const col of doc.columns) {
      const i = idx.get(col.name) ?? -1;
      const v = i >= 0 ? (cells[i] as string).trim() : '';
      rec[col.name] = v;
      if (v === '') {
        if (col.required) push(`line ${line}: ${col.name} is required`);
        continue;
      }
      const bad = checkCell(col, v);
      if (bad) push(`line ${line}: ${bad}`);
    }
    rows.push(rec);
  }
  return { ok: errors.length === 0, errors, header, rows };
}

/** Extra equity.csv rules from contract §10.2 (unique date/series, ascending dates, venue/series agreement). */
export function validateEquitySemantics(rows: Record<string, string>[], maxErrors = 25): string[] {
  const errors: string[] = [];
  const last = new Map<string, string>();
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    if (errors.length >= maxErrors) return;
    const sid = r.series_id ?? '';
    const date = r.date ?? '';
    const venue = r.venue ?? '';
    const key = `${date}|${sid}`;
    if (seen.has(key)) errors.push(`row ${i + 2}: duplicate ${sid} on ${date}`);
    seen.add(key);
    const prev = last.get(sid);
    if (prev !== undefined && date <= prev) errors.push(`row ${i + 2}: ${sid} dates not ascending (${prev} then ${date})`);
    last.set(sid, date);
    const want = sid.startsWith('BH_') ? 'benchmark' : sid.endsWith('_spot') ? 'spot' : 'nano_perp';
    if (venue !== want) errors.push(`row ${i + 2}: ${sid} should have venue ${want}, got ${venue}`);
  });
  return errors;
}

/** Convert validated string records to typed rows (number columns become numbers). */
export function typeRows<T>(rows: Record<string, string>[], doc: ColumnsDoc): T[] {
  const numeric = doc.columns.filter((c) => c.type === 'number' || c.type === 'integer').map((c) => c.name);
  return rows.map((r) => {
    const o: Record<string, string | number> = { ...r };
    for (const k of numeric) o[k] = Number(r[k]);
    return o as unknown as T;
  });
}
