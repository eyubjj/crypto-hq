import { describe, expect, it } from 'vitest';
import { mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultSelection, KILL_LABEL } from '../../src/lib/view.ts';
import { MINUS, fmtPct, fmtPp, fmtUsd, signClass, fmtDate } from '../../src/lib/format.ts';
import { seriesIdFor } from '../../src/lib/contract.ts';
import { decideSource } from '../../scripts/lib/source.ts';
import { FIXTURE_DIR } from '../../scripts/lib/validate.ts';

describe('default series selection', () => {
  it('null active hypothesis -> H1 spot', () => {
    expect(defaultSelection({ active_hypothesis: null, venue_mode: 'side_by_side' })).toEqual({ hypothesis: 'H1', venue: 'spot' });
    expect(defaultSelection({ active_hypothesis: null, venue_mode: 'nano_perp' })).toEqual({ hypothesis: 'H1', venue: 'spot' });
  });
  it('active hypothesis uses venue_mode (spot when side by side)', () => {
    expect(defaultSelection({ active_hypothesis: 'H3', venue_mode: 'nano_perp' })).toEqual({ hypothesis: 'H3', venue: 'nano_perp' });
    expect(defaultSelection({ active_hypothesis: 'H2', venue_mode: 'side_by_side' })).toEqual({ hypothesis: 'H2', venue: 'spot' });
  });
  it('series ids follow the contract', () => {
    expect(seriesIdFor('H4', 'nano_perp')).toBe('H4_nano');
    expect(seriesIdFor('H1', 'spot')).toBe('H1_spot');
  });
  it('kill-switch words are human, and active is not a danger state', () => {
    expect(KILL_LABEL.active.word).toBe('Armed');
    expect(KILL_LABEL.active.tone).toBe('neutral');
    expect(KILL_LABEL.paused.word).toBe('Tripped');
    expect(KILL_LABEL.halted.word).toBe('Halted');
  });
});

describe('formatting: signed money always carries + or U+2212', () => {
  it('money', () => {
    expect(fmtUsd(2134)).toBe('$2,134.00');
    expect(fmtUsd(-29.83, { signed: true })).toBe(`${MINUS}$29.83`);
    expect(fmtUsd(46.03, { signed: true })).toBe('+$46.03');
    expect(fmtUsd(-0.001, { signed: true })).toBe('$0.00');
    expect(fmtUsd(1234.5, { cents: false })).toBe('$1,235');
  });
  it('percent and pp', () => {
    expect(fmtPct(-1.398, { signed: true })).toBe(`${MINUS}1.40%`);
    expect(fmtPct(9.35, { signed: true })).toBe('+9.35%');
    expect(fmtPct(-15, { digits: 0 })).toBe(`${MINUS}15%`);
    expect(fmtPp(47.89)).toBe('+47.9 pp');
    expect(fmtPp(-3.21)).toBe(`${MINUS}3.2 pp`);
    expect(fmtUsd(-5)).not.toContain('-');
  });
  it('sign class and dates', () => {
    expect(signClass(1)).toBe('gain');
    expect(signClass(-1)).toBe('loss');
    expect(signClass(0.001)).toBe('flat');
    expect(fmtDate('2026-11-28')).toBe('28 Nov 2026');
  });
});

describe('data source policy', () => {
  it('falls back to fixtures when the candidate is missing files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'chq-src-'));
    cpSync(join(FIXTURE_DIR, 'equity.csv'), join(dir, 'equity.csv'));
    const d = decideSource({ CRYPTO_HQ_DATA_DIR: dir });
    expect(d.kind).toBe('fixture');
    expect(d.reports[0]?.complete).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });
  it('falls back to fixtures when a file is invalid', () => {
    const dir = mkdtempSync(join(tmpdir(), 'chq-src-'));
    cpSync(FIXTURE_DIR, dir, { recursive: true });
    writeFileSync(join(dir, 'status.json'), '{"schema_version":"1.0.0"}');
    expect(decideSource({ CRYPTO_HQ_DATA_DIR: dir }).kind).toBe('fixture');
    rmSync(dir, { recursive: true, force: true });
  });
  it('uses the candidate as live when all six files validate', () => {
    const dir = mkdtempSync(join(tmpdir(), 'chq-src-'));
    cpSync(FIXTURE_DIR, dir, { recursive: true });
    const d = decideSource({ CRYPTO_HQ_DATA_DIR: dir });
    expect(d.kind).toBe('live');
    expect(d.dir).toBe(dir);
    rmSync(dir, { recursive: true, force: true });
  });
});
