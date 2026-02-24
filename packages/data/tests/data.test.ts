import { describe, it, expect } from 'vitest';
import {
  parseCsv,
  CsvDataSource,
  parseJson,
  JsonDataSource,
  ArrayDataSource,
  resampleBars,
  parseTimeframeMs,
  alignTimestamp,
  computeSma,
  computeEma,
  computeRsi,
} from '../src/index.js';
import type { Bar } from '../src/index.js';

// ─── Helpers ────────────────────────────────────────────────────────────────

function makeBars(count: number, startTs: number = 0, interval: number = 60000): Bar[] {
  const bars: Bar[] = [];
  for (let i = 0; i < count; i++) {
    const base = 100 + i;
    bars.push({
      timestamp: startTs + i * interval,
      open: base,
      high: base + 10,
      low: base - 5,
      close: base + 5,
      volume: 1000 + i * 100,
    });
  }
  return bars;
}

// ─── CSV Source ──────────────────────────────────────────────────────────────

describe('CSV Source', () => {
  it('should parse basic CSV with header', () => {
    const csv = `timestamp,open,high,low,close,volume
1000,100,110,90,105,5000
2000,105,115,95,110,6000
3000,110,120,100,115,7000`;

    const bars = parseCsv(csv, { dateFormat: 'unix_ms' });
    expect(bars).toHaveLength(3);
    expect(bars[0]).toEqual({
      timestamp: 1000,
      open: 100,
      high: 110,
      low: 90,
      close: 105,
      volume: 5000,
    });
  });

  it('should parse CSV without header using column indices', () => {
    const csv = `1000,100,110,90,105,5000
2000,105,115,95,110,6000`;

    const bars = parseCsv(csv, {
      hasHeader: false,
      dateFormat: 'unix_ms',
      columns: { timestamp: 0, open: 1, high: 2, low: 3, close: 4, volume: 5 },
    });
    expect(bars).toHaveLength(2);
    expect(bars[0].timestamp).toBe(1000);
    expect(bars[0].open).toBe(100);
  });

  it('should parse CSV with semicolon delimiter', () => {
    const csv = `timestamp;open;high;low;close;volume
1000;100;110;90;105;5000
2000;105;115;95;110;6000`;

    const bars = parseCsv(csv, { delimiter: ';', dateFormat: 'unix_ms' });
    expect(bars).toHaveLength(2);
    expect(bars[0].open).toBe(100);
  });

  it('should parse CSV with tab delimiter', () => {
    const csv = `timestamp\topen\thigh\tlow\tclose\tvolume
1000\t100\t110\t90\t105\t5000`;

    const bars = parseCsv(csv, { delimiter: '\t', dateFormat: 'unix_ms' });
    expect(bars).toHaveLength(1);
    expect(bars[0].close).toBe(105);
  });

  it('should parse Unix seconds date format', () => {
    const csv = `timestamp,open,high,low,close,volume
1609459200,100,110,90,105,5000`;

    const bars = parseCsv(csv, { dateFormat: 'unix_s' });
    expect(bars).toHaveLength(1);
    expect(bars[0].timestamp).toBe(1609459200000);
  });

  it('should parse Unix milliseconds date format', () => {
    const csv = `timestamp,open,high,low,close,volume
1609459200000,100,110,90,105,5000`;

    const bars = parseCsv(csv, { dateFormat: 'unix_ms' });
    expect(bars[0].timestamp).toBe(1609459200000);
  });

  it('should parse ISO 8601 date format', () => {
    const csv = `timestamp,open,high,low,close,volume
2021-01-01T00:00:00Z,100,110,90,105,5000`;

    const bars = parseCsv(csv, { dateFormat: 'iso8601' });
    expect(bars).toHaveLength(1);
    expect(bars[0].timestamp).toBe(new Date('2021-01-01T00:00:00Z').getTime());
  });

  it('should parse yyyy-mm-dd date format', () => {
    const csv = `date,open,high,low,close,volume
2021-01-01,100,110,90,105,5000
2021-01-02,105,115,95,110,6000`;

    const bars = parseCsv(csv, { dateFormat: 'yyyy-mm-dd' });
    expect(bars).toHaveLength(2);
    expect(bars[0].timestamp).toBe(new Date('2021-01-01T00:00:00Z').getTime());
  });

  it('should skip rows with skipRows option', () => {
    const csv = `timestamp,open,high,low,close,volume
metadata row to skip
another skip
1000,100,110,90,105,5000
2000,105,115,95,110,6000`;

    const bars = parseCsv(csv, { dateFormat: 'unix_ms', skipRows: 2 });
    expect(bars).toHaveLength(2);
    expect(bars[0].timestamp).toBe(1000);
  });

  it('should default missing volume to 0', () => {
    const csv = `timestamp,open,high,low,close
1000,100,110,90,105
2000,105,115,95,110`;

    const bars = parseCsv(csv, { dateFormat: 'unix_ms' });
    expect(bars).toHaveLength(2);
    expect(bars[0].volume).toBe(0);
  });

  it('should filter bars with since parameter', async () => {
    const csv = `timestamp,open,high,low,close,volume
1000,100,110,90,105,5000
2000,105,115,95,110,6000
3000,110,120,100,115,7000`;

    const source = new CsvDataSource(csv, { dateFormat: 'unix_ms' });
    const feed = source.createFeed('TEST', '1m');
    const bars = await feed.fetchBars({ since: 2000 });
    expect(bars).toHaveLength(2);
    expect(bars[0].timestamp).toBe(2000);
  });

  it('should filter bars with until parameter', async () => {
    const csv = `timestamp,open,high,low,close,volume
1000,100,110,90,105,5000
2000,105,115,95,110,6000
3000,110,120,100,115,7000`;

    const source = new CsvDataSource(csv, { dateFormat: 'unix_ms' });
    const feed = source.createFeed('TEST', '1m');
    const bars = await feed.fetchBars({ until: 2000 });
    expect(bars).toHaveLength(2);
    expect(bars[1].timestamp).toBe(2000);
  });

  it('should limit bars with limit parameter', async () => {
    const csv = `timestamp,open,high,low,close,volume
1000,100,110,90,105,5000
2000,105,115,95,110,6000
3000,110,120,100,115,7000`;

    const source = new CsvDataSource(csv, { dateFormat: 'unix_ms' });
    const feed = source.createFeed('TEST', '1m');
    const bars = await feed.fetchBars({ limit: 2 });
    expect(bars).toHaveLength(2);
    expect(bars[0].timestamp).toBe(1000);
    expect(bars[1].timestamp).toBe(2000);
  });

  it('should sort bars by timestamp', () => {
    const csv = `timestamp,open,high,low,close,volume
3000,110,120,100,115,7000
1000,100,110,90,105,5000
2000,105,115,95,110,6000`;

    const bars = parseCsv(csv, { dateFormat: 'unix_ms' });
    expect(bars[0].timestamp).toBe(1000);
    expect(bars[1].timestamp).toBe(2000);
    expect(bars[2].timestamp).toBe(3000);
  });

  it('should return empty array for empty CSV', () => {
    const bars = parseCsv('');
    expect(bars).toHaveLength(0);
  });

  it('should skip malformed rows', () => {
    const csv = `timestamp,open,high,low,close,volume
1000,100,110,90,105,5000
bad,data
2000,105,115,95,110,6000`;

    const bars = parseCsv(csv, { dateFormat: 'unix_ms' });
    expect(bars).toHaveLength(2);
  });

  it('should support custom column mapping by header name', () => {
    const csv = `time,o,h,l,c,vol
1000,100,110,90,105,5000
2000,105,115,95,110,6000`;

    const bars = parseCsv(csv, {
      dateFormat: 'unix_ms',
      columns: { timestamp: 'time', open: 'o', high: 'h', low: 'l', close: 'c', volume: 'vol' },
    });
    expect(bars).toHaveLength(2);
    expect(bars[0].open).toBe(100);
    expect(bars[0].volume).toBe(5000);
  });

  it('should auto-detect header aliases (time, vol)', () => {
    const csv = `time,open,high,low,close,vol
1000,100,110,90,105,5000`;

    const bars = parseCsv(csv, { dateFormat: 'unix_ms' });
    expect(bars).toHaveLength(1);
    expect(bars[0].timestamp).toBe(1000);
    expect(bars[0].volume).toBe(5000);
  });

  it('should handle header-only CSV', () => {
    const csv = `timestamp,open,high,low,close,volume`;
    const bars = parseCsv(csv);
    expect(bars).toHaveLength(0);
  });

  it('should provide available range from feed', async () => {
    const csv = `timestamp,open,high,low,close,volume
1000,100,110,90,105,5000
3000,110,120,100,115,7000`;

    const source = new CsvDataSource(csv, { dateFormat: 'unix_ms' });
    const feed = source.createFeed('TEST', '1m');
    const range = await feed.getAvailableRange!();
    expect(range).toEqual({ start: 1000, end: 3000 });
  });
});

// ─── JSON Source ─────────────────────────────────────────────────────────────

describe('JSON Source', () => {
  it('should parse array of bar objects', () => {
    const data = [
      { timestamp: 1000, open: 100, high: 110, low: 90, close: 105, volume: 5000 },
      { timestamp: 2000, open: 105, high: 115, low: 95, close: 110, volume: 6000 },
    ];

    const bars = parseJson(data);
    expect(bars).toHaveLength(2);
    expect(bars[0].timestamp).toBe(1000);
    expect(bars[1].close).toBe(110);
  });

  it('should parse string input', () => {
    const json = JSON.stringify([
      { timestamp: 1000, open: 100, high: 110, low: 90, close: 105, volume: 5000 },
    ]);

    const bars = parseJson(json);
    expect(bars).toHaveLength(1);
    expect(bars[0].open).toBe(100);
  });

  it('should resolve nested path (data.candles)', () => {
    const data = {
      status: 'ok',
      data: {
        candles: [
          { timestamp: 1000, open: 100, high: 110, low: 90, close: 105, volume: 5000 },
          { timestamp: 2000, open: 105, high: 115, low: 95, close: 110, volume: 6000 },
        ],
      },
    };

    const bars = parseJson(data, { path: 'data.candles' });
    expect(bars).toHaveLength(2);
    expect(bars[0].timestamp).toBe(1000);
  });

  it('should not resolve prototype-chain properties via path', () => {
    const proto = {
      candles: [
        { timestamp: 1000, open: 100, high: 110, low: 90, close: 105, volume: 5000 },
      ],
    };

    const data = {
      status: 'ok',
      data: Object.create(proto) as unknown,
    };

    expect(() => parseJson(data as object, { path: 'data.candles' })).toThrow(
      'property "candles" not found',
    );
  });

  it('should apply custom field mapping', () => {
    const data = [
      { t: 1000, o: 100, h: 110, l: 90, c: 105, v: 5000 },
      { t: 2000, o: 105, h: 115, l: 95, c: 110, v: 6000 },
    ];

    const bars = parseJson(data, {
      mapping: { t: 'timestamp', o: 'open', h: 'high', l: 'low', c: 'close', v: 'volume' },
    });
    expect(bars).toHaveLength(2);
    expect(bars[0].open).toBe(100);
    expect(bars[1].volume).toBe(6000);
  });

  it('should default missing volume to 0', () => {
    const data = [{ timestamp: 1000, open: 100, high: 110, low: 90, close: 105 }];

    const bars = parseJson(data);
    expect(bars).toHaveLength(1);
    expect(bars[0].volume).toBe(0);
  });

  it('should filter bars with fetch params', async () => {
    const data = [
      { timestamp: 1000, open: 100, high: 110, low: 90, close: 105, volume: 5000 },
      { timestamp: 2000, open: 105, high: 115, low: 95, close: 110, volume: 6000 },
      { timestamp: 3000, open: 110, high: 120, low: 100, close: 115, volume: 7000 },
    ];

    const source = new JsonDataSource(data);
    const feed = source.createFeed('TEST', '1m');
    const bars = await feed.fetchBars({ since: 1500, until: 2500 });
    expect(bars).toHaveLength(1);
    expect(bars[0].timestamp).toBe(2000);
  });

  it('should return empty array for empty input', () => {
    const bars = parseJson([]);
    expect(bars).toHaveLength(0);
  });

  it('should throw on invalid JSON string', () => {
    expect(() => parseJson('not json')).toThrow('Invalid JSON');
  });

  it('should throw when path does not resolve to an array', () => {
    const data = { result: 'not an array' };
    expect(() => parseJson(data, { path: 'result' })).toThrow('Expected an array');
  });

  it('should sort bars by timestamp', () => {
    const data = [
      { timestamp: 3000, open: 110, high: 120, low: 100, close: 115, volume: 7000 },
      { timestamp: 1000, open: 100, high: 110, low: 90, close: 105, volume: 5000 },
    ];

    const bars = parseJson(data);
    expect(bars[0].timestamp).toBe(1000);
    expect(bars[1].timestamp).toBe(3000);
  });

  it('should skip non-object items in array', () => {
    const data = [
      { timestamp: 1000, open: 100, high: 110, low: 90, close: 105, volume: 5000 },
      null,
      42,
      'string',
      { timestamp: 2000, open: 105, high: 115, low: 95, close: 110, volume: 6000 },
    ];

    const bars = parseJson(data as object[]);
    expect(bars).toHaveLength(2);
  });

  it('should provide available range from feed', async () => {
    const data = [
      { timestamp: 1000, open: 100, high: 110, low: 90, close: 105, volume: 5000 },
      { timestamp: 5000, open: 120, high: 130, low: 110, close: 125, volume: 8000 },
    ];

    const source = new JsonDataSource(data);
    const feed = source.createFeed('TEST', '1m');
    const range = await feed.getAvailableRange!();
    expect(range).toEqual({ start: 1000, end: 5000 });
  });

  it('should handle string values for numeric fields', () => {
    const data = [
      { timestamp: '1000', open: '100', high: '110', low: '90', close: '105', volume: '5000' },
    ];

    const bars = parseJson(data);
    expect(bars).toHaveLength(1);
    expect(bars[0].timestamp).toBe(1000);
    expect(bars[0].open).toBe(100);
  });

  it('should return null range for empty feed', async () => {
    const source = new JsonDataSource([]);
    const feed = source.createFeed('TEST', '1m');
    const range = await feed.getAvailableRange!();
    expect(range).toBeNull();
  });
});

// ─── Array Source ────────────────────────────────────────────────────────────

describe('Array Source', () => {
  it('should wrap a bar array and return all bars', async () => {
    const bars = makeBars(5);
    const source = new ArrayDataSource(bars, 'BTC/USDT', '1m');
    const feed = source.createFeed('BTC/USDT', '1m');
    const result = await feed.fetchBars({});
    expect(result).toHaveLength(5);
  });

  it('should filter by range', async () => {
    const bars = makeBars(5, 1000, 1000);
    const source = new ArrayDataSource(bars);
    const feed = source.createFeed('TEST', '1m');
    const result = await feed.fetchBars({ since: 2000, until: 4000 });
    expect(result).toHaveLength(3);
    expect(result[0].timestamp).toBe(2000);
    expect(result[2].timestamp).toBe(4000);
  });

  it('should apply limit', async () => {
    const bars = makeBars(10);
    const source = new ArrayDataSource(bars);
    const feed = source.createFeed('TEST', '1m');
    const result = await feed.fetchBars({ limit: 3 });
    expect(result).toHaveLength(3);
  });

  it('should handle empty array', async () => {
    const source = new ArrayDataSource([]);
    const feed = source.createFeed('TEST', '1m');
    const result = await feed.fetchBars({});
    expect(result).toHaveLength(0);
  });

  it('should expose symbol and timeframe metadata', () => {
    const source = new ArrayDataSource(makeBars(1), 'ETH/USDT', '5m');
    const feed = source.createFeed('ETH/USDT', '5m');
    expect(feed.symbol).toBe('ETH/USDT');
    expect(feed.timeframe).toBe('5m');
  });
});

// ─── Resampler ───────────────────────────────────────────────────────────────

describe('Resampler', () => {
  it('should resample 1m bars to 5m', () => {
    // 10 one-minute bars -> 2 five-minute bars
    const bars = makeBars(10, 0, 60000);
    const resampled = resampleBars(bars, '1m', '5m');
    expect(resampled).toHaveLength(2);
  });

  it('should resample 1m bars to 1h', () => {
    // 120 one-minute bars -> 2 one-hour bars
    const bars = makeBars(120, 0, 60000);
    const resampled = resampleBars(bars, '1m', '1h');
    expect(resampled).toHaveLength(2);
  });

  it('should resample 5m bars to 1d', () => {
    // 288 five-minute bars = 1 day
    const bars = makeBars(288, 0, 5 * 60000);
    const resampled = resampleBars(bars, '5m', '1d');
    expect(resampled).toHaveLength(1);
  });

  it('should use first open, max high, min low, last close, sum volume', () => {
    const bars: Bar[] = [
      { timestamp: 0, open: 100, high: 115, low: 95, close: 110, volume: 1000 },
      { timestamp: 60000, open: 110, high: 120, low: 100, close: 105, volume: 1500 },
      { timestamp: 120000, open: 105, high: 108, low: 90, close: 98, volume: 800 },
      { timestamp: 180000, open: 98, high: 112, low: 88, close: 107, volume: 1200 },
      { timestamp: 240000, open: 107, high: 125, low: 102, close: 120, volume: 2000 },
    ];

    const resampled = resampleBars(bars, '1m', '5m');
    expect(resampled).toHaveLength(1);
    expect(resampled[0].open).toBe(100); // First open
    expect(resampled[0].high).toBe(125); // Max high
    expect(resampled[0].low).toBe(88); // Min low
    expect(resampled[0].close).toBe(120); // Last close
    expect(resampled[0].volume).toBe(6500); // Sum volume
  });

  it('should align timestamps to period boundaries', () => {
    const bars = makeBars(10, 0, 60000);
    const resampled = resampleBars(bars, '1m', '5m');
    expect(resampled[0].timestamp).toBe(0);
    expect(resampled[1].timestamp).toBe(300000);
  });

  it('should handle partial periods at the end', () => {
    // 7 one-minute bars -> 1 full 5m bar + 1 partial (2 bars)
    const bars = makeBars(7, 0, 60000);
    const resampled = resampleBars(bars, '1m', '5m');
    expect(resampled).toHaveLength(2);
    // The second bar should aggregate 2 bars
  });

  it('should handle a single bar', () => {
    const bars: Bar[] = [
      { timestamp: 0, open: 100, high: 110, low: 90, close: 105, volume: 5000 },
    ];

    const resampled = resampleBars(bars, '1m', '5m');
    expect(resampled).toHaveLength(1);
    expect(resampled[0].open).toBe(100);
    expect(resampled[0].close).toBe(105);
  });

  it('should return empty array for empty input', () => {
    const resampled = resampleBars([], '1m', '5m');
    expect(resampled).toHaveLength(0);
  });

  it('should throw when trying to downsample', () => {
    const bars = makeBars(5, 0, 3600000); // 1h bars
    expect(() => resampleBars(bars, '1h', '1m')).toThrow('Cannot downsample');
  });

  describe('parseTimeframeMs', () => {
    it('should parse seconds', () => {
      expect(parseTimeframeMs('1s')).toBe(1000);
      expect(parseTimeframeMs('5s')).toBe(5000);
      expect(parseTimeframeMs('15s')).toBe(15000);
      expect(parseTimeframeMs('30s')).toBe(30000);
    });

    it('should parse minutes', () => {
      expect(parseTimeframeMs('1m')).toBe(60000);
      expect(parseTimeframeMs('5m')).toBe(300000);
      expect(parseTimeframeMs('15m')).toBe(900000);
      expect(parseTimeframeMs('30m')).toBe(1800000);
    });

    it('should parse hours', () => {
      expect(parseTimeframeMs('1h')).toBe(3600000);
      expect(parseTimeframeMs('2h')).toBe(7200000);
      expect(parseTimeframeMs('4h')).toBe(14400000);
      expect(parseTimeframeMs('6h')).toBe(21600000);
      expect(parseTimeframeMs('8h')).toBe(28800000);
      expect(parseTimeframeMs('12h')).toBe(43200000);
    });

    it('should parse days and weeks', () => {
      expect(parseTimeframeMs('1d')).toBe(86400000);
      expect(parseTimeframeMs('1w')).toBe(604800000);
    });

    it('should parse months (approximate)', () => {
      expect(parseTimeframeMs('1M')).toBe(30 * 86400000);
    });

    it('should throw for invalid timeframes', () => {
      expect(() => parseTimeframeMs('invalid')).toThrow('Invalid timeframe');
      expect(() => parseTimeframeMs('')).toThrow('Invalid timeframe');
      expect(() => parseTimeframeMs('1x')).toThrow('Invalid timeframe');
    });
  });

  describe('alignTimestamp', () => {
    it('should align to 5-minute boundaries', () => {
      expect(alignTimestamp(123000, 300000)).toBe(0);
      expect(alignTimestamp(300000, 300000)).toBe(300000);
      expect(alignTimestamp(599999, 300000)).toBe(300000);
      expect(alignTimestamp(600000, 300000)).toBe(600000);
    });

    it('should align to 1-hour boundaries', () => {
      expect(alignTimestamp(3600000, 3600000)).toBe(3600000);
      expect(alignTimestamp(3700000, 3600000)).toBe(3600000);
      expect(alignTimestamp(7199999, 3600000)).toBe(3600000);
    });

    it('should align to 1-day boundaries', () => {
      const dayMs = 86400000;
      expect(alignTimestamp(dayMs + 1000, dayMs)).toBe(dayMs);
      expect(alignTimestamp(dayMs * 2 - 1, dayMs)).toBe(dayMs);
    });
  });
});

// ─── Indicators ──────────────────────────────────────────────────────────────

describe('Indicators', () => {
  describe('SMA', () => {
    it('should compute basic SMA', () => {
      const bars: Bar[] = [
        { timestamp: 0, open: 0, high: 0, low: 0, close: 10, volume: 0 },
        { timestamp: 1, open: 0, high: 0, low: 0, close: 20, volume: 0 },
        { timestamp: 2, open: 0, high: 0, low: 0, close: 30, volume: 0 },
        { timestamp: 3, open: 0, high: 0, low: 0, close: 40, volume: 0 },
        { timestamp: 4, open: 0, high: 0, low: 0, close: 50, volume: 0 },
      ];

      const sma = computeSma(bars, 3);
      expect(sma[0]).toBeNull();
      expect(sma[1]).toBeNull();
      expect(sma[2]).toBe(20); // (10+20+30)/3
      expect(sma[3]).toBe(30); // (20+30+40)/3
      expect(sma[4]).toBe(40); // (30+40+50)/3
    });

    it('should return null for insufficient data', () => {
      const bars = makeBars(2);
      const sma = computeSma(bars, 5);
      expect(sma).toEqual([null, null]);
    });

    it('should support custom field (volume)', () => {
      const bars: Bar[] = [
        { timestamp: 0, open: 0, high: 0, low: 0, close: 0, volume: 100 },
        { timestamp: 1, open: 0, high: 0, low: 0, close: 0, volume: 200 },
        { timestamp: 2, open: 0, high: 0, low: 0, close: 0, volume: 300 },
      ];

      const sma = computeSma(bars, 3, 'volume');
      expect(sma[2]).toBe(200); // (100+200+300)/3
    });

    it('should return empty array for empty bars', () => {
      expect(computeSma([], 3)).toEqual([]);
    });
  });

  describe('EMA', () => {
    it('should compute basic EMA', () => {
      const bars: Bar[] = [
        { timestamp: 0, open: 0, high: 0, low: 0, close: 10, volume: 0 },
        { timestamp: 1, open: 0, high: 0, low: 0, close: 20, volume: 0 },
        { timestamp: 2, open: 0, high: 0, low: 0, close: 30, volume: 0 },
        { timestamp: 3, open: 0, high: 0, low: 0, close: 40, volume: 0 },
        { timestamp: 4, open: 0, high: 0, low: 0, close: 50, volume: 0 },
      ];

      const ema = computeEma(bars, 3);
      expect(ema[0]).toBeNull();
      expect(ema[1]).toBeNull();
      expect(ema[2]).toBe(20); // SMA(10,20,30) = 20
      // EMA[3] = (40 - 20) * 0.5 + 20 = 30
      expect(ema[3]).toBe(30);
      // EMA[4] = (50 - 30) * 0.5 + 30 = 40
      expect(ema[4]).toBe(40);
    });

    it('should use correct smoothing factor', () => {
      // For period 3: k = 2/(3+1) = 0.5
      const bars: Bar[] = [
        { timestamp: 0, open: 0, high: 0, low: 0, close: 22, volume: 0 },
        { timestamp: 1, open: 0, high: 0, low: 0, close: 22, volume: 0 },
        { timestamp: 2, open: 0, high: 0, low: 0, close: 22, volume: 0 },
        { timestamp: 3, open: 0, high: 0, low: 0, close: 26, volume: 0 },
      ];

      const ema = computeEma(bars, 3);
      // First EMA = SMA = (22+22+22)/3 = 22
      expect(ema[2]).toBe(22);
      // Second EMA = (26 - 22) * 0.5 + 22 = 24
      expect(ema[3]).toBe(24);
    });

    it('should return empty array for empty bars', () => {
      expect(computeEma([], 3)).toEqual([]);
    });

    it('should return all nulls for insufficient data', () => {
      const bars = makeBars(2);
      const ema = computeEma(bars, 5);
      expect(ema).toEqual([null, null]);
    });
  });

  describe('RSI', () => {
    it('should compute basic RSI', () => {
      // Create bars with known gains/losses
      const closes = [44, 44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84,
        46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.00, 46.03, 46.41, 46.22, 45.64];
      const bars: Bar[] = closes.map((c, i) => ({
        timestamp: i * 1000,
        open: c,
        high: c + 1,
        low: c - 1,
        close: c,
        volume: 0,
      }));

      const rsi = computeRsi(bars, 14);
      // First 14 values should be null
      for (let i = 0; i < 14; i++) {
        expect(rsi[i]).toBeNull();
      }
      // RSI at index 14 should be a number between 0 and 100
      expect(rsi[14]).toBeTypeOf('number');
      expect(rsi[14]!).toBeGreaterThanOrEqual(0);
      expect(rsi[14]!).toBeLessThanOrEqual(100);
    });

    it('should keep RSI within 0-100 bounds', () => {
      const bars = makeBars(30);
      const rsi = computeRsi(bars, 14);
      for (const value of rsi) {
        if (value !== null) {
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(100);
        }
      }
    });

    it('should return 100 when all gains, no losses', () => {
      // Monotonically increasing prices
      const bars: Bar[] = [];
      for (let i = 0; i < 20; i++) {
        bars.push({
          timestamp: i * 1000,
          open: 100 + i,
          high: 100 + i + 1,
          low: 100 + i - 0.5,
          close: 100 + i + 1,
          volume: 0,
        });
      }

      const rsi = computeRsi(bars, 14);
      // With only gains, RSI should be 100
      expect(rsi[14]).toBe(100);
    });

    it('should return empty array for empty bars', () => {
      expect(computeRsi([], 14)).toEqual([]);
    });

    it('should return all nulls if not enough bars', () => {
      const bars = makeBars(5);
      const rsi = computeRsi(bars, 14);
      expect(rsi.every((v) => v === null)).toBe(true);
    });
  });
});

// ─── Integration ─────────────────────────────────────────────────────────────

describe('Integration', () => {
  it('should pipeline: CSV -> resample -> compute indicators', () => {
    // Generate 60 one-minute bars as CSV
    const lines = ['timestamp,open,high,low,close,volume'];
    for (let i = 0; i < 60; i++) {
      const ts = i * 60000;
      const base = 100 + Math.sin(i / 10) * 10;
      lines.push(`${ts},${base},${base + 2},${base - 2},${base + 1},${1000 + i * 10}`);
    }
    const csv = lines.join('\n');

    // Parse CSV
    const bars = parseCsv(csv, { dateFormat: 'unix_ms' });
    expect(bars).toHaveLength(60);

    // Resample to 5m
    const resampled = resampleBars(bars, '1m', '5m');
    expect(resampled).toHaveLength(12);

    // Compute SMA on resampled
    const sma = computeSma(resampled, 3);
    expect(sma).toHaveLength(12);
    expect(sma[0]).toBeNull();
    expect(sma[1]).toBeNull();
    expect(sma[2]).toBeTypeOf('number');
  });

  it('should pipeline: JSON -> fetch range -> array source', async () => {
    const data = [];
    for (let i = 0; i < 100; i++) {
      data.push({
        timestamp: i * 1000,
        open: 100 + i,
        high: 110 + i,
        low: 90 + i,
        close: 105 + i,
        volume: 1000 + i,
      });
    }

    // Parse from JSON
    const jsonSource = new JsonDataSource(data);
    const jsonFeed = jsonSource.createFeed('BTC/USDT', '1m');

    // Fetch a range
    const rangeBars = await jsonFeed.fetchBars({ since: 20000, until: 50000 });
    expect(rangeBars.length).toBeGreaterThan(0);
    expect(rangeBars[0].timestamp).toBeGreaterThanOrEqual(20000);

    // Wrap in ArrayDataSource
    const arraySource = new ArrayDataSource(rangeBars, 'BTC/USDT', '1m');
    const arrayFeed = arraySource.createFeed('BTC/USDT', '1m');
    const result = await arrayFeed.fetchBars({});
    expect(result).toHaveLength(rangeBars.length);
  });

  it('should create multiple feeds from same source', async () => {
    const csv = `timestamp,open,high,low,close,volume
1000,100,110,90,105,5000
2000,105,115,95,110,6000
3000,110,120,100,115,7000`;

    const source = new CsvDataSource(csv, { dateFormat: 'unix_ms' });
    const feed1 = source.createFeed('BTC/USDT', '1m');
    const feed2 = source.createFeed('ETH/USDT', '5m');

    const bars1 = await feed1.fetchBars({});
    const bars2 = await feed2.fetchBars({});

    // Same data, different symbols/timeframes
    expect(bars1).toHaveLength(3);
    expect(bars2).toHaveLength(3);
    expect(feed1.symbol).toBe('BTC/USDT');
    expect(feed2.symbol).toBe('ETH/USDT');
    expect(feed1.timeframe).toBe('1m');
    expect(feed2.timeframe).toBe('5m');
  });

  it('should handle CSV with combined since, until, and limit', async () => {
    const lines = ['timestamp,open,high,low,close,volume'];
    for (let i = 0; i < 50; i++) {
      lines.push(`${i * 1000},${100 + i},${110 + i},${90 + i},${105 + i},${1000 + i}`);
    }
    const csv = lines.join('\n');

    const source = new CsvDataSource(csv, { dateFormat: 'unix_ms' });
    const feed = source.createFeed('TEST', '1m');
    const bars = await feed.fetchBars({ since: 10000, until: 40000, limit: 5 });
    expect(bars).toHaveLength(5);
    expect(bars[0].timestamp).toBe(10000);
  });

  it('should compute indicators on JSON-sourced data', () => {
    const data = [];
    for (let i = 0; i < 20; i++) {
      data.push({
        timestamp: i * 1000,
        open: 100 + i * 2,
        high: 110 + i * 2,
        low: 90 + i * 2,
        close: 105 + i * 2,
        volume: 1000,
      });
    }

    const bars = parseJson(data);
    const sma = computeSma(bars, 5);
    const ema = computeEma(bars, 5);
    const rsi = computeRsi(bars, 14);

    expect(sma).toHaveLength(20);
    expect(ema).toHaveLength(20);
    expect(rsi).toHaveLength(20);

    // SMA[4] should be average of first 5 closes
    const expectedSma4 = (105 + 107 + 109 + 111 + 113) / 5;
    expect(sma[4]).toBeCloseTo(expectedSma4, 10);
  });
});
