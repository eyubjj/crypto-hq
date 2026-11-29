import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURE_DIR, JSON_FILES, SCHEMA_DIR, readJson, schemaValidator, validateDir } from '../../scripts/lib/validate.ts';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

describe('v1 JSON Schemas (draft 2020-12, verbatim files)', () => {
  it('schema files are draft 2020-12 and version 1.0.0', () => {
    for (const schema of Object.values(JSON_FILES)) {
      const s = readJson<Record<string, unknown>>(join(SCHEMA_DIR, schema));
      expect(s.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(String(s.title)).toContain('v1.0.0');
    }
  });

  for (const [file, schema] of Object.entries(JSON_FILES)) {
    it(`fixture ${file} validates against schemas/v1/${schema}`, () => {
      const fn = schemaValidator(schema);
      const ok = fn(readJson(join(FIXTURE_DIR, file)));
      expect(fn.errors ?? []).toEqual([]);
      expect(ok).toBe(true);
    });
  }

  it('rejects an unknown kill_switch value and extra keys in status.json', () => {
    const fn = schemaValidator('status.schema.json');
    const s = clone(readJson<Record<string, Record<string, unknown>>>(join(FIXTURE_DIR, 'status.json')));
    (s.paper as Record<string, unknown>).kill_switch = 'tripped';
    expect(fn(s)).toBe(false);
    const s2 = clone(readJson<Record<string, unknown>>(join(FIXTURE_DIR, 'status.json')));
    s2.order_ticket = true;
    expect(fn(s2)).toBe(false);
  });

  it('rejects a hypotheses.json without exactly four hypotheses', () => {
    const fn = schemaValidator('hypotheses.schema.json');
    const h = clone(readJson<{ hypotheses: unknown[] }>(join(FIXTURE_DIR, 'hypotheses.json')));
    h.hypotheses.pop();
    expect(fn(h)).toBe(false);
  });

  it('rejects a timestamp without Z and a gate outside 1-5', () => {
    const fn = schemaValidator('qa_gate.schema.json');
    const q = clone(readJson<Record<string, unknown>>(join(FIXTURE_DIR, 'qa_gate.json')));
    q.generated_at = '2026-11-29T06:00:00+00:00';
    expect(fn(q)).toBe(false);
    const q2 = clone(readJson<Record<string, unknown>>(join(FIXTURE_DIR, 'qa_gate.json')));
    q2.current_gate = 6;
    expect(fn(q2)).toBe(false);
  });

  it('rejects a positions.json with an asset outside the universe', () => {
    const fn = schemaValidator('positions.schema.json');
    const p = clone(readJson<{ positions: Array<Record<string, unknown>> }>(join(FIXTURE_DIR, 'positions.json')));
    expect(p.positions.length).toBeGreaterThan(0);
    (p.positions[0] as Record<string, unknown>).asset = 'DOGE';
    expect(fn(p)).toBe(false);
  });

  it('the whole fixture directory passes all six contracts', () => {
    const r = validateDir(FIXTURE_DIR);
    expect(r.files.filter((f) => !f.ok)).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('fixture data is internally consistent with the locked book', () => {
    const status = readJson<{ paper: { starting_equity_usd: number }; sprint: { start_date: string; end_date: string; mode: string } }>(join(FIXTURE_DIR, 'status.json'));
    expect(status.paper.starting_equity_usd).toBe(2134);
    expect(status.sprint).toMatchObject({ start_date: '2026-11-29', end_date: '2027-02-28', mode: 'paper_only' });
    const qa = readJson<{ current_gate: number; gates: Record<string, { status: string }> }>(join(FIXTURE_DIR, 'qa_gate.json'));
    expect(qa.gates['1']?.status).toBe('pass');
    expect(qa.current_gate).toBe(2);
    const csv = readFileSync(join(FIXTURE_DIR, 'equity.csv'), 'utf8').split('\n');
    const firstDay = csv.filter((l) => l.startsWith('2025-01-01,'));
    expect(firstDay).toHaveLength(10); // all ten series on day one
  });
});
