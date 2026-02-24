import { describe, it, expect } from 'vitest';
import {
  sma,
  ema,
  rsi,
  macd,
  bbands,
  atr,
  volumeSma,
  obv,
  stochastic,
  adx,
  vwap,
} from '../src/indicators.js';
import type { Bar } from '../src/types.js';

function makeBar(close: number, high?: number, low?: number, volume?: number): Bar {
  return {
    timestamp: '2024-01-01T00:00:00Z',
    open: close,
    high: high ?? close + 1,
    low: low ?? close - 1,
    close,
    volume: volume ?? 1000,
  };
}

function makeBars(closes: number[]): Bar[] {
  return closes.map((c, i) => ({
    timestamp: new Date(Date.now() + i * 3600000).toISOString(),
    open: c,
    high: c + 1,
    low: c - 1,
    close: c,
    volume: 1000,
  }));
}

describe('SMA', () => {
  it('calculates SMA of [1,2,3,4,5] with period 3', () => {
    const result = sma([1, 2, 3, 4, 5], 3);
    expect(result).toBe(4); // (3+4+5)/3
  });

  it('returns null for insufficient data', () => {
    expect(sma([1, 2], 3)).toBeNull();
  });

  it('returns null for period 0', () => {
    expect(sma([1, 2, 3], 0)).toBeNull();
  });

  it('handles single-element period', () => {
    expect(sma([10, 20, 30], 1)).toBe(30);
  });
});

describe('EMA', () => {
  it('calculates EMA correctly', () => {
    const values = [10, 11, 12, 13, 14, 15];
    const result = ema(values, 3);
    expect(result).not.toBeNull();
    expect(typeof result).toBe('number');
    // EMA should be close to recent values
    expect(result!).toBeGreaterThan(13);
    expect(result!).toBeLessThan(16);
  });

  it('returns null for insufficient data', () => {
    expect(ema([1, 2], 3)).toBeNull();
  });

  it('equals SMA when only period values available', () => {
    const values = [10, 20, 30];
    const emaResult = ema(values, 3);
    const smaResult = sma(values, 3);
    expect(emaResult).toBe(smaResult);
  });
});

describe('RSI', () => {
  it('returns value > 50 for trending up data', () => {
    const uptrend = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25];
    const result = rsi(uptrend, 14);
    expect(result).not.toBeNull();
    expect(result!).toBeGreaterThan(50);
  });

  it('returns value < 50 for trending down data', () => {
    const downtrend = [25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10];
    const result = rsi(downtrend, 14);
    expect(result).not.toBeNull();
    expect(result!).toBeLessThan(50);
  });

  it('returns 100 when all changes are positive', () => {
    // Continuously rising prices
    const values = Array.from({ length: 20 }, (_, i) => 100 + i * 10);
    const result = rsi(values, 14);
    expect(result).toBe(100);
  });

  it('returns null for insufficient data', () => {
    expect(rsi([1, 2, 3], 14)).toBeNull();
  });

  it('returns value between 0 and 100', () => {
    const mixed = [10, 12, 11, 13, 12, 14, 13, 15, 14, 16, 15, 17, 16, 18, 17, 19];
    const result = rsi(mixed, 14);
    expect(result).not.toBeNull();
    expect(result!).toBeGreaterThanOrEqual(0);
    expect(result!).toBeLessThanOrEqual(100);
  });
});

describe('MACD', () => {
  it('returns all three components', () => {
    // Need at least slowPeriod + signalPeriod - 1 = 26 + 9 - 1 = 34 values
    const values = Array.from({ length: 40 }, (_, i) => 100 + Math.sin(i * 0.3) * 10);
    const result = macd(values, 12, 26, 9);
    expect(result).not.toBeNull();
    expect(result).toHaveProperty('value');
    expect(result).toHaveProperty('signal');
    expect(result).toHaveProperty('histogram');
    expect(typeof result!.value).toBe('number');
    expect(typeof result!.signal).toBe('number');
    expect(typeof result!.histogram).toBe('number');
  });

  it('returns null for insufficient data', () => {
    const values = Array.from({ length: 20 }, (_, i) => 100 + i);
    expect(macd(values, 12, 26, 9)).toBeNull();
  });

  it('histogram equals value minus signal', () => {
    const values = Array.from({ length: 50 }, (_, i) => 100 + Math.sin(i * 0.2) * 15);
    const result = macd(values, 12, 26, 9);
    expect(result).not.toBeNull();
    expect(result!.histogram).toBeCloseTo(result!.value - result!.signal, 10);
  });
});

describe('Bollinger Bands', () => {
  it('returns upper > middle > lower', () => {
    const values = [20, 21, 22, 21, 20, 19, 20, 21, 22, 23, 22, 21, 20, 19, 18, 19, 20, 21, 22, 23];
    const result = bbands(values, 20, 2);
    expect(result).not.toBeNull();
    expect(result!.upper).toBeGreaterThan(result!.middle);
    expect(result!.middle).toBeGreaterThan(result!.lower);
  });

  it('middle equals SMA', () => {
    const values = [10, 11, 12, 13, 14];
    const result = bbands(values, 5, 2);
    const smaResult = sma(values, 5);
    expect(result).not.toBeNull();
    expect(result!.middle).toBe(smaResult!);
  });

  it('returns null for insufficient data', () => {
    expect(bbands([1, 2, 3], 5, 2)).toBeNull();
  });
});

describe('ATR', () => {
  it('returns a positive value', () => {
    const bars = makeBars([100, 102, 101, 103, 104, 102, 105, 103, 106, 104, 107, 105, 108, 106, 109, 107]);
    const result = atr(bars, 14);
    expect(result).not.toBeNull();
    expect(result!).toBeGreaterThan(0);
  });

  it('returns null for insufficient data', () => {
    const bars = makeBars([100, 101, 102]);
    expect(atr(bars, 14)).toBeNull();
  });
});

describe('Volume SMA', () => {
  it('calculates volume average correctly', () => {
    const bars: Bar[] = [
      makeBar(100, 101, 99, 1000),
      makeBar(101, 102, 100, 2000),
      makeBar(102, 103, 101, 3000),
    ];
    const result = volumeSma(bars, 3);
    expect(result).toBe(2000);
  });
});

describe('OBV', () => {
  it('increases on up days and decreases on down days', () => {
    const bars: Bar[] = [
      makeBar(100, 101, 99, 1000),
      makeBar(105, 106, 104, 2000), // up: +2000
      makeBar(103, 104, 102, 1500), // down: -1500
    ];
    const result = obv(bars);
    expect(result).toBe(500); // 2000 - 1500
  });

  it('returns null for single bar', () => {
    expect(obv([makeBar(100)])).toBeNull();
  });
});

describe('Stochastic', () => {
  it('returns k between 0 and 100', () => {
    const bars = makeBars([
      44, 44.34, 44.09, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84,
      46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.00, 46.03, 46.41, 46.22, 45.64,
    ]);
    const result = stochastic(bars, 14, 1, 3);
    expect(result).not.toBeNull();
    expect(result!.k).toBeGreaterThanOrEqual(0);
    expect(result!.k).toBeLessThanOrEqual(100);
    expect(result!.d).toBeGreaterThanOrEqual(0);
    expect(result!.d).toBeLessThanOrEqual(100);
  });

  it('returns null for insufficient data', () => {
    const bars = makeBars([100, 101, 102]);
    expect(stochastic(bars, 14, 1, 3)).toBeNull();
  });
});

describe('ADX', () => {
  it('returns a value between 0 and 100', () => {
    // Need 2*period+1 = 29 bars
    const bars = makeBars(
      Array.from({ length: 35 }, (_, i) => 100 + i * 2 + Math.sin(i) * 3),
    );
    const result = adx(bars, 14);
    expect(result).not.toBeNull();
    expect(result!).toBeGreaterThanOrEqual(0);
    expect(result!).toBeLessThanOrEqual(100);
  });

  it('returns null for insufficient data', () => {
    const bars = makeBars([100, 101, 102, 103, 104]);
    expect(adx(bars, 14)).toBeNull();
  });
});

describe('VWAP', () => {
  it('calculates correctly', () => {
    const bars: Bar[] = [
      { timestamp: '2024-01-01', open: 10, high: 12, low: 9, close: 11, volume: 100 },
      { timestamp: '2024-01-02', open: 11, high: 13, low: 10, close: 12, volume: 200 },
    ];
    // TP1 = (12+9+11)/3 = 10.6667, TP2 = (13+10+12)/3 = 11.6667
    // VWAP = (10.6667*100 + 11.6667*200) / (100+200) = (1066.67 + 2333.33) / 300 = 3400 / 300 = 11.333...
    const result = vwap(bars);
    expect(result).not.toBeNull();
    expect(result!).toBeCloseTo(11.333, 2);
  });

  it('returns null for empty bars', () => {
    expect(vwap([])).toBeNull();
  });
});
