import { describe, it, expect } from 'vitest';
import { parseCsv, parseJson, generateSampleData } from '../src/data.js';

describe('parseCsv', () => {
  it('parses CSV with header', () => {
    const csv = `timestamp,open,high,low,close,volume
2024-01-01T00:00:00Z,100,105,95,102,1000
2024-01-02T00:00:00Z,102,108,100,106,1500`;
    const bars = parseCsv(csv);
    expect(bars).toHaveLength(2);
    expect(bars[0]!.close).toBe(102);
    expect(bars[0]!.volume).toBe(1000);
    expect(bars[1]!.close).toBe(106);
  });

  it('parses CSV without header', () => {
    const csv = `2024-01-01T00:00:00Z,100,105,95,102,1000
2024-01-02T00:00:00Z,102,108,100,106,1500`;
    const bars = parseCsv(csv);
    expect(bars).toHaveLength(2);
  });

  it('returns empty array for empty input', () => {
    expect(parseCsv('')).toHaveLength(0);
  });

  it('skips malformed lines', () => {
    const csv = `timestamp,open,high,low,close,volume
2024-01-01,100,105,95,102,1000
bad,data
2024-01-02,102,108,100,106,1500`;
    const bars = parseCsv(csv);
    expect(bars).toHaveLength(2);
  });
});

describe('parseJson', () => {
  it('parses JSON array of bars', () => {
    const json = JSON.stringify([
      { timestamp: '2024-01-01', open: 100, high: 105, low: 95, close: 102, volume: 1000 },
      { timestamp: '2024-01-02', open: 102, high: 108, low: 100, close: 106, volume: 1500 },
    ]);
    const bars = parseJson(json);
    expect(bars).toHaveLength(2);
    expect(bars[0]!.close).toBe(102);
    expect(bars[1]!.volume).toBe(1500);
  });

  it('parses JSON object with bars field', () => {
    const json = JSON.stringify({
      bars: [
        { timestamp: '2024-01-01', open: 100, high: 105, low: 95, close: 102, volume: 1000 },
      ],
    });
    const bars = parseJson(json);
    expect(bars).toHaveLength(1);
  });

  it('parses JSON object with data field', () => {
    const json = JSON.stringify({
      data: [
        { timestamp: '2024-01-01', open: 100, high: 105, low: 95, close: 102, volume: 1000 },
      ],
    });
    const bars = parseJson(json);
    expect(bars).toHaveLength(1);
  });

  it('handles alternative field names (o, h, l, c, v)', () => {
    const json = JSON.stringify([
      { time: '2024-01-01', o: 100, h: 105, l: 95, c: 102, v: 1000 },
    ]);
    const bars = parseJson(json);
    expect(bars).toHaveLength(1);
    expect(bars[0]!.open).toBe(100);
    expect(bars[0]!.close).toBe(102);
  });
});

describe('generateSampleData', () => {
  it('generates correct number of bars', () => {
    const bars = generateSampleData({
      bars: 100,
      startPrice: 50000,
      volatility: 0.02,
    });
    expect(bars).toHaveLength(100);
  });

  it('starts at the specified price', () => {
    const bars = generateSampleData({
      bars: 10,
      startPrice: 100,
      volatility: 0.01,
    });
    expect(bars[0]!.open).toBe(100);
  });

  it('generates valid OHLCV data (high >= low)', () => {
    const bars = generateSampleData({
      bars: 50,
      startPrice: 1000,
      volatility: 0.03,
    });
    for (const bar of bars) {
      expect(bar.high).toBeGreaterThanOrEqual(bar.low);
      expect(bar.volume).toBeGreaterThan(0);
    }
  });

  it('uses specified start timestamp', () => {
    const bars = generateSampleData({
      bars: 5,
      startPrice: 100,
      volatility: 0.01,
      startTimestamp: '2025-06-01T00:00:00Z',
    });
    expect(bars[0]!.timestamp).toContain('2025-06-01');
  });

  it('generates deterministic data (seeded PRNG)', () => {
    const bars1 = generateSampleData({
      bars: 10,
      startPrice: 100,
      volatility: 0.02,
    });
    const bars2 = generateSampleData({
      bars: 10,
      startPrice: 100,
      volatility: 0.02,
    });
    expect(bars1[5]!.close).toBe(bars2[5]!.close);
  });
});
