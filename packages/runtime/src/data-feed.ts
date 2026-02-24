/**
 * Data feed implementations for the OSS reference runtime.
 *
 * @module data-feed
 */

import type { Bar, DataFeed } from './types.js';

/**
 * A data feed backed by an in-memory array of OHLCV bars.
 *
 * Iterates through the bars sequentially, one at a time.
 *
 * @example
 * ```ts
 * const bars: Bar[] = [
 *   { timestamp: 1000, open: 100, high: 105, low: 95, close: 102, volume: 1000 },
 *   { timestamp: 2000, open: 102, high: 108, low: 100, close: 106, volume: 1200 },
 * ];
 * const feed = new ArrayDataFeed(bars);
 * let bar = feed.nextBar();
 * while (bar !== null) {
 *   console.log(bar.close);
 *   bar = feed.nextBar();
 * }
 * ```
 */
export class ArrayDataFeed implements DataFeed {
  private readonly bars: Bar[];
  private index: number;

  /**
   * Create a new ArrayDataFeed.
   * @param bars - Array of OHLCV bars in chronological order
   */
  constructor(bars: Bar[]) {
    this.bars = bars;
    this.index = 0;
  }

  /**
   * Consume and return the next bar.
   * @returns The next bar, or null if all bars have been consumed
   */
  nextBar(): Bar | null {
    if (this.index >= this.bars.length) {
      return null;
    }
    const bar = this.bars[this.index]!;
    this.index++;
    return bar;
  }

  /**
   * Peek at the next bar without consuming it.
   * @returns The next bar, or null if all bars have been consumed
   */
  peek(): Bar | null {
    if (this.index >= this.bars.length) {
      return null;
    }
    return this.bars[this.index]!;
  }

  /**
   * Reset the feed to the beginning.
   */
  reset(): void {
    this.index = 0;
  }

  /**
   * Get the total number of bars in this feed.
   */
  get length(): number {
    return this.bars.length;
  }
}
