import type { Bar, DataFeed, DataSource, FetchParams } from './types.js';

/**
 * A DataFeed backed by an in-memory array of bars.
 */
class ArrayDataFeed implements DataFeed {
  readonly symbol: string;
  readonly timeframe: string;
  private readonly bars: Bar[];

  constructor(bars: Bar[], symbol: string, timeframe: string) {
    // Store a sorted copy
    this.bars = [...bars].sort((a, b) => a.timestamp - b.timestamp);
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
 * A DataSource that wraps an existing array of bars.
 *
 * Useful for testing or when bar data is already available in memory.
 *
 * @example
 * ```typescript
 * const bars: Bar[] = [
 *   { timestamp: 1000, open: 100, high: 110, low: 90, close: 105, volume: 1000 },
 *   { timestamp: 2000, open: 105, high: 115, low: 95, close: 110, volume: 1200 },
 * ];
 *
 * const source = new ArrayDataSource(bars, 'BTC/USDT', '1m');
 * const feed = source.createFeed('BTC/USDT', '1m');
 * const result = await feed.fetchBars({ limit: 1 });
 * ```
 */
export class ArrayDataSource implements DataSource {
  readonly name: string;
  readonly supportedTimeframes: string[];
  private readonly bars: Bar[];
  private readonly defaultSymbol: string;
  private readonly defaultTimeframe: string;

  constructor(bars: Bar[], symbol?: string, timeframe?: string) {
    this.name = 'array';
    this.defaultSymbol = symbol ?? 'UNKNOWN';
    this.defaultTimeframe = timeframe ?? 'raw';
    this.supportedTimeframes = [this.defaultTimeframe];
    this.bars = [...bars].sort((a, b) => a.timestamp - b.timestamp);
  }

  createFeed(symbol: string, timeframe: string): DataFeed {
    return new ArrayDataFeed(
      this.bars,
      symbol || this.defaultSymbol,
      timeframe || this.defaultTimeframe,
    );
  }
}
