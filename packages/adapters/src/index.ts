/**
 * @module @oss-schema/adapters
 *
 * Exchange adapter interface and implementations for OSS runtime.
 *
 * This package provides:
 * - A universal {@link ExchangeAdapter} interface for exchange integrations
 * - A {@link CcxtAdapter} that wraps CCXT exchange instances (injected, not bundled)
 * - A {@link PaperAdapter} for simulated paper trading and backtesting
 * - Factory functions for creating adapters from configuration
 * - Utility functions for symbol/timeframe normalization and order sizing
 *
 * @packageDocumentation
 */

// Types
export type {
  OHLCV,
  Ticker,
  OrderBook,
  Balance,
  Order,
  Position,
  TradeEvent,
  CreateOrderParams,
  ExchangeAdapter,
  AdapterConfig,
  PaperAdapterConfig,
  OssAmount,
} from './types.js';

// Adapters
export { CcxtAdapter } from './ccxt-adapter.js';
export type { CcxtExchangeInstance } from './ccxt-adapter.js';
export { PaperAdapter } from './paper-adapter.js';

// Factory
export { createAdapter, createCcxtAdapter, createPaperAdapter } from './adapter-factory.js';

// Utilities
export {
  normalizeSymbol,
  normalizeTimeframe,
  parseSymbol,
  parseTimeframe,
  timeframeToMs,
  calculateOrderSize,
} from './utils.js';
export type { SymbolFormat } from './utils.js';
