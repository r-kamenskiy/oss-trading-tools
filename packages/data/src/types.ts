/**
 * A single OHLCV bar representing price data for a time period.
 */
export interface Bar {
  /** Unix timestamp in milliseconds */
  timestamp: number;
  /** Opening price */
  open: number;
  /** Highest price */
  high: number;
  /** Lowest price */
  low: number;
  /** Closing price */
  close: number;
  /** Trading volume */
  volume: number;
}

/**
 * Parameters for fetching historical bars.
 */
export interface FetchParams {
  /** Start timestamp in Unix ms (inclusive) */
  since?: number;
  /** End timestamp in Unix ms (inclusive) */
  until?: number;
  /** Maximum number of bars to return */
  limit?: number;
}

/**
 * A data feed provides access to OHLCV bars for a specific symbol and timeframe.
 */
export interface DataFeed {
  /** The symbol this feed provides data for (e.g., 'BTC/USDT') */
  readonly symbol: string;
  /** The timeframe of this feed (e.g., '1m', '1h', '1d') */
  readonly timeframe: string;

  /** Fetch historical bars matching the given parameters. */
  fetchBars(params: FetchParams): Promise<Bar[]>;

  /** Subscribe to live bar updates. Returns an unsubscribe function. */
  subscribe?(callback: (bar: Bar) => void): () => void;

  /** Get the available data range, or null if unknown. */
  getAvailableRange?(): Promise<{ start: number; end: number } | null>;
}

/**
 * A data source can create feeds for different symbols and timeframes.
 */
export interface DataSource {
  /** Human-readable name for this data source */
  readonly name: string;
  /** Timeframes supported by this source */
  readonly supportedTimeframes: string[];

  /** Create a feed for the given symbol and timeframe. */
  createFeed(symbol: string, timeframe: string): DataFeed;

  /** List all available symbols (if supported). */
  listSymbols?(): Promise<string[]>;
}

/**
 * Options for parsing CSV data into bars.
 */
export interface CsvOptions {
  /** Column delimiter. Default: ',' */
  delimiter?: string;
  /** Whether the first row is a header. Default: true */
  hasHeader?: boolean;
  /** Column mapping (by index or header name) */
  columns?: CsvColumnMap;
  /** Date format for the timestamp column */
  dateFormat?: 'unix_s' | 'unix_ms' | 'iso8601' | 'yyyy-mm-dd';
  /** Number of rows to skip before data starts (after header if present) */
  skipRows?: number;
}

/**
 * Maps OHLCV fields to CSV column indices (0-based) or header names.
 */
export interface CsvColumnMap {
  timestamp?: number | string;
  open?: number | string;
  high?: number | string;
  low?: number | string;
  close?: number | string;
  volume?: number | string;
}

/**
 * Options for parsing JSON data into bars.
 */
export interface JsonOptions {
  /** Dot-separated path to the array of bars (e.g., 'data.candles') */
  path?: string;
  /** Field name mapping from source field names to Bar field names */
  mapping?: Record<string, string>;
}

/**
 * Standard timeframe strings supported by the resampler.
 */
export type Timeframe =
  | '1s'
  | '5s'
  | '15s'
  | '30s'
  | '1m'
  | '5m'
  | '15m'
  | '30m'
  | '1h'
  | '2h'
  | '4h'
  | '6h'
  | '8h'
  | '12h'
  | '1d'
  | '1w'
  | '1M';
