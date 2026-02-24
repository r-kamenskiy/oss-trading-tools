import type { Bar, DataFeed, DataSource, FetchParams, JsonOptions } from './types.js';

/**
 * Resolve a dot-separated path into a nested object.
 * For example, 'data.candles' on { data: { candles: [...] } } returns the array.
 */
function resolvePath(obj: unknown, path: string): unknown {
  const parts = path.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (part.length === 0) {
      throw new Error(`Cannot resolve path "${path}": empty path segment`);
    }
    if (current === null || current === undefined || typeof current !== 'object') {
      throw new Error(`Cannot resolve path "${path}": intermediate value is not an object`);
    }
    const record = current as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(record, part)) {
      throw new Error(`Cannot resolve path "${path}": property "${part}" not found`);
    }
    current = record[part];
  }
  return current;
}

/**
 * Map a raw object to a Bar using the provided field mapping.
 *
 * The mapping is { sourceField: barField }, e.g. { t: 'timestamp', o: 'open' }.
 * If no mapping is provided, the object is expected to have standard Bar field names.
 */
function mapToBar(raw: Record<string, unknown>, mapping?: Record<string, string>): Bar {
  if (mapping) {
    // Build a reverse mapping: barField -> sourceField
    const reverseMap: Record<string, string> = {};
    for (const [sourceField, barField] of Object.entries(mapping)) {
      reverseMap[barField] = sourceField;
    }

    return {
      timestamp: toNumber(raw[reverseMap['timestamp'] ?? 'timestamp']),
      open: toNumber(raw[reverseMap['open'] ?? 'open']),
      high: toNumber(raw[reverseMap['high'] ?? 'high']),
      low: toNumber(raw[reverseMap['low'] ?? 'low']),
      close: toNumber(raw[reverseMap['close'] ?? 'close']),
      volume: toNumberOrDefault(raw[reverseMap['volume'] ?? 'volume'], 0),
    };
  }

  return {
    timestamp: toNumber(raw['timestamp']),
    open: toNumber(raw['open']),
    high: toNumber(raw['high']),
    low: toNumber(raw['low']),
    close: toNumber(raw['close']),
    volume: toNumberOrDefault(raw['volume'], 0),
  };
}

function toNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const n = parseFloat(value);
    if (!isNaN(n)) return n;
  }
  throw new Error(`Cannot convert "${value}" to number`);
}

function toNumberOrDefault(value: unknown, defaultValue: number): number {
  if (value === undefined || value === null) return defaultValue;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const n = parseFloat(value);
    return isNaN(n) ? defaultValue : n;
  }
  return defaultValue;
}

/**
 * Parse JSON data into an array of bars.
 */
export function parseJson(data: string | object[] | object, options?: JsonOptions): Bar[] {
  let parsed: unknown;

  if (typeof data === 'string') {
    try {
      parsed = JSON.parse(data);
    } catch (e) {
      throw new Error(`Invalid JSON: ${(e as Error).message}`);
    }
  } else {
    parsed = data;
  }

  // Resolve path if specified
  if (options?.path) {
    parsed = resolvePath(parsed, options.path);
  }

  if (!Array.isArray(parsed)) {
    throw new Error('Expected an array of bar objects');
  }

  const bars: Bar[] = [];
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) {
      continue; // Skip non-objects
    }
    try {
      bars.push(mapToBar(item as Record<string, unknown>, options?.mapping));
    } catch {
      // Skip items that fail to map
      continue;
    }
  }

  // Sort by timestamp ascending
  bars.sort((a, b) => a.timestamp - b.timestamp);
  return bars;
}

/**
 * A DataFeed backed by parsed JSON bars.
 */
class JsonDataFeed implements DataFeed {
  readonly symbol: string;
  readonly timeframe: string;
  private readonly bars: Bar[];

  constructor(bars: Bar[], symbol: string, timeframe: string) {
    this.bars = bars;
    this.symbol = symbol;
    this.timeframe = timeframe;
  }

  async fetchBars(params: FetchParams): Promise<Bar[]> {
    let result = this.bars;

    if (params.since !== undefined) {
      result = result.filter((b) => b.timestamp >= params.since!);
    }
    if (params.until !== undefined) {
      result = result.filter((b) => b.timestamp <= params.until!);
    }
    if (params.limit !== undefined && params.limit > 0) {
      result = result.slice(0, params.limit);
    }

    return result;
  }

  async getAvailableRange(): Promise<{ start: number; end: number } | null> {
    if (this.bars.length === 0) return null;
    return {
      start: this.bars[0]!.timestamp,
      end: this.bars[this.bars.length - 1]!.timestamp,
    };
  }
}

/**
 * A DataSource that parses JSON data into OHLCV bars.
 *
 * @example
 * ```typescript
 * const data = [
 *   { timestamp: 1000, open: 100, high: 110, low: 90, close: 105, volume: 1000 },
 *   { timestamp: 2000, open: 105, high: 115, low: 95, close: 110, volume: 1200 },
 * ];
 *
 * const source = new JsonDataSource(data);
 * const feed = source.createFeed('BTC/USDT', '1m');
 * const bars = await feed.fetchBars({});
 * ```
 */
export class JsonDataSource implements DataSource {
  readonly name: string;
  readonly supportedTimeframes: string[];
  private readonly bars: Bar[];

  constructor(data: string | object[] | object, options?: JsonOptions) {
    this.name = 'json';
    this.supportedTimeframes = ['raw'];
    this.bars = parseJson(data, options);
  }

  createFeed(symbol: string, timeframe: string): DataFeed {
    return new JsonDataFeed(this.bars, symbol, timeframe);
  }
}
