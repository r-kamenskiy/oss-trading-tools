import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { compareSnapshot, saveSnapshot, loadSnapshot } from '../src/snapshot.js';
import type { TraceEntry } from '../src/types.js';
import { existsSync, unlinkSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function makeTrace(bar: number, overrides?: Partial<TraceEntry>): TraceEntry {
  return {
    bar,
    timestamp: `2024-01-0${bar + 1}T00:00:00Z`,
    phase: 'emit',
    triggersEvaluated: ['trig1'],
    triggersFired: ['trig1'],
    conditionsEvaluated: [{ ruleId: 'rule1', result: true }],
    actionsTaken: [{ ruleId: 'rule1', type: 'alert' }],
    portfolio: { cash: 10000, positions: {} },
    ...overrides,
  };
}

describe('compareSnapshot', () => {
  it('should match identical traces', () => {
    const trace = [makeTrace(0), makeTrace(1)];
    const diff = compareSnapshot(trace, trace);
    expect(diff.match).toBe(true);
    expect(diff.differences).toHaveLength(0);
  });

  it('should detect length mismatch', () => {
    const actual = [makeTrace(0)];
    const expected = [makeTrace(0), makeTrace(1)];
    const diff = compareSnapshot(actual, expected);
    expect(diff.match).toBe(false);
    expect(diff.differences.some((d) => d.field === 'trace.length')).toBe(true);
  });

  it('should detect trigger differences', () => {
    const actual = [makeTrace(0, { triggersFired: ['trig1', 'trig2'] })];
    const expected = [makeTrace(0, { triggersFired: ['trig1'] })];
    const diff = compareSnapshot(actual, expected);
    expect(diff.match).toBe(false);
    expect(diff.differences.some((d) => d.field === 'triggersFired')).toBe(true);
  });

  it('should detect action differences', () => {
    const actual = [
      makeTrace(0, {
        actionsTaken: [{ ruleId: 'rule1', type: 'market_buy' }],
      }),
    ];
    const expected = [
      makeTrace(0, {
        actionsTaken: [{ ruleId: 'rule1', type: 'market_sell' }],
      }),
    ];
    const diff = compareSnapshot(actual, expected);
    expect(diff.match).toBe(false);
    expect(diff.differences.some((d) => d.field === 'actionsTaken')).toBe(true);
  });

  it('should detect portfolio cash differences', () => {
    const actual = [makeTrace(0, { portfolio: { cash: 9500, positions: {} } })];
    const expected = [
      makeTrace(0, { portfolio: { cash: 10000, positions: {} } }),
    ];
    const diff = compareSnapshot(actual, expected);
    expect(diff.match).toBe(false);
    expect(diff.differences.some((d) => d.field === 'portfolio.cash')).toBe(true);
  });

  it('should respect price tolerance', () => {
    const actual = [makeTrace(0, { portfolio: { cash: 9999.5, positions: {} } })];
    const expected = [
      makeTrace(0, { portfolio: { cash: 10000, positions: {} } }),
    ];

    // Without tolerance: should differ
    const diff1 = compareSnapshot(actual, expected);
    expect(diff1.match).toBe(false);

    // With tolerance: should match
    const diff2 = compareSnapshot(actual, expected, {
      priceTolerance: 1,
      barTolerance: 0,
    });
    expect(diff2.match).toBe(true);
  });

  it('should detect state transition differences', () => {
    const actual = [
      makeTrace(0, { stateTransition: { from: 'idle', to: 'active' } }),
    ];
    const expected = [
      makeTrace(0, { stateTransition: { from: 'idle', to: 'waiting' } }),
    ];
    const diff = compareSnapshot(actual, expected);
    expect(diff.match).toBe(false);
    expect(diff.differences.some((d) => d.field === 'stateTransition')).toBe(true);
  });

  it('should detect position differences', () => {
    const actual = [
      makeTrace(0, {
        portfolio: { cash: 10000, positions: { 'BTC/USDT': 1.0 } },
      }),
    ];
    const expected = [
      makeTrace(0, {
        portfolio: { cash: 10000, positions: { 'BTC/USDT': 2.0 } },
      }),
    ];
    const diff = compareSnapshot(actual, expected);
    expect(diff.match).toBe(false);
    expect(diff.differences.some((d) => d.field === 'portfolio.positions')).toBe(
      true,
    );
  });
});

describe('saveSnapshot / loadSnapshot', () => {
  const testDir = join(tmpdir(), 'oss-testing-test');
  const testFile = join(testDir, 'test-snapshot.json');

  beforeEach(() => {
    mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(testFile)) {
      unlinkSync(testFile);
    }
  });

  it('should save and load a snapshot', () => {
    const trace = [makeTrace(0), makeTrace(1)];
    saveSnapshot(trace, testFile);

    expect(existsSync(testFile)).toBe(true);

    const loaded = loadSnapshot(testFile);
    expect(loaded).toHaveLength(2);
    expect(loaded[0]!.bar).toBe(0);
    expect(loaded[1]!.bar).toBe(1);
  });

  it('should round-trip trace data correctly', () => {
    const trace = [
      makeTrace(0, {
        actionsTaken: [{ ruleId: 'r1', type: 'market_buy', asset: 'BTC/USDT' }],
        portfolio: { cash: 9500, positions: { 'BTC/USDT': 1 } },
      }),
    ];
    saveSnapshot(trace, testFile);

    const loaded = loadSnapshot(testFile);
    const diff = compareSnapshot(loaded, trace);
    expect(diff.match).toBe(true);
  });
});
