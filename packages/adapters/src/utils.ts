/**
 * @module utils
 * Helper utilities for symbol normalization, timeframe conversion,
 * and order size calculation.
 */

import type { Balance, OssAmount } from './types.js';

// --- Symbol Normalization ---

/**
 * Supported symbol formats:
 * - 'ccxt': BTC/USDT (slash-separated)
 * - 'oss': BTC/USDT (same as ccxt, this is the canonical OSS format)
 * - 'base-quote': BTC-USDT (hyphen-separated)
 * - 'concat': BTCUSDT (concatenated, common in exchange APIs)
 */
export type SymbolFormat = 'ccxt' | 'oss' | 'base-quote' | 'concat';

/** Well-known quote currencies for parsing concatenated symbols. */
const QUOTE_CURRENCIES = [
  'USDT',
  'USDC',
  'BUSD',
  'USD',
  'BTC',
  'ETH',
  'BNB',
  'EUR',
  'GBP',
  'JPY',
  'AUD',
  'DAI',
  'TUSD',
  'UST',
];

/**
 * Parse a symbol string into base and quote components.
 * Supports BTC/USDT, BTC-USDT, and BTCUSDT formats.
 */
export function parseSymbol(symbol: string): { base: string; quote: string } {
  // Slash-separated (ccxt / oss format)
  if (symbol.includes('/')) {
    const [base, quote] = symbol.split('/');
    if (!base || !quote) {
      throw new Error(`Invalid symbol format: ${symbol}`);
    }
    return { base, quote };
  }

  // Hyphen-separated (base-quote format)
  if (symbol.includes('-')) {
    const [base, quote] = symbol.split('-');
    if (!base || !quote) {
      throw new Error(`Invalid symbol format: ${symbol}`);
    }
    return { base, quote };
  }

  // Concatenated format — try known quote currencies (longest match first)
  const upper = symbol.toUpperCase();
  const sorted = [...QUOTE_CURRENCIES].sort((a, b) => b.length - a.length);
  for (const quote of sorted) {
    if (upper.endsWith(quote) && upper.length > quote.length) {
      return {
        base: upper.slice(0, upper.length - quote.length),
        quote,
      };
    }
  }

  throw new Error(
    `Cannot parse symbol: ${symbol}. Use slash (BTC/USDT), hyphen (BTC-USDT), or concatenated (BTCUSDT) format.`,
  );
}

/**
 * Convert a symbol between different formats.
 *
 * @param symbol - Input symbol in any supported format
 * @param format - Target format
 * @returns Symbol in the target format
 *
 * @example
 * ```ts
 * normalizeSymbol('BTCUSDT', 'ccxt')       // 'BTC/USDT'
 * normalizeSymbol('BTC/USDT', 'base-quote') // 'BTC-USDT'
 * normalizeSymbol('BTC-USDT', 'concat')     // 'BTCUSDT'
 * ```
 */
export function normalizeSymbol(symbol: string, format: SymbolFormat): string {
  const { base, quote } = parseSymbol(symbol);

  switch (format) {
    case 'ccxt':
    case 'oss':
      return `${base}/${quote}`;
    case 'base-quote':
      return `${base}-${quote}`;
    case 'concat':
      return `${base}${quote}`;
  }
}

// --- Timeframe Normalization ---

/** Map of timeframe string aliases to canonical minutes. */
const TIMEFRAME_MAP: Record<string, number> = {
  '1m': 1,
  '3m': 3,
  '5m': 5,
  '15m': 15,
  '30m': 30,
  '1h': 60,
  '2h': 120,
  '4h': 240,
  '6h': 360,
  '8h': 480,
  '12h': 720,
  '1d': 1440,
  '3d': 4320,
  '1w': 10080,
  '1M': 43200,
  // Uppercase aliases
  '1H': 60,
  '2H': 120,
  '4H': 240,
  '6H': 360,
  '8H': 480,
  '12H': 720,
  '1D': 1440,
  '3D': 4320,
  '1W': 10080,
};

/** Canonical timeframe representations in ascending order. */
const MINUTES_TO_TIMEFRAME: [number, string][] = [
  [1, '1m'],
  [3, '3m'],
  [5, '5m'],
  [15, '15m'],
  [30, '30m'],
  [60, '1h'],
  [120, '2h'],
  [240, '4h'],
  [360, '6h'],
  [480, '8h'],
  [720, '12h'],
  [1440, '1d'],
  [4320, '3d'],
  [10080, '1w'],
  [43200, '1M'],
];

/**
 * Parse a timeframe string into minutes.
 *
 * @param tf - Timeframe string (e.g. '1h', '4H', '1d') or minutes as string
 * @returns Duration in minutes
 */
export function parseTimeframe(tf: string): number {
  // Direct lookup
  const mapped = TIMEFRAME_MAP[tf];
  if (mapped !== undefined) {
    return mapped;
  }

  // Numeric string (minutes)
  const num = parseInt(tf, 10);
  if (!isNaN(num) && String(num) === tf && num > 0) {
    return num;
  }

  // Parse pattern like "2d", "30m", etc.
  const match = /^(\d+)([mhHdDwWM])$/.exec(tf);
  if (match) {
    const value = parseInt(match[1] ?? '0', 10);
    const unit = match[2] ?? '';
    switch (unit) {
      case 'm':
        return value;
      case 'h':
      case 'H':
        return value * 60;
      case 'd':
      case 'D':
        return value * 1440;
      case 'w':
      case 'W':
        return value * 10080;
      case 'M':
        return value * 43200;
    }
  }

  throw new Error(`Invalid timeframe: ${tf}`);
}

/**
 * Normalize a timeframe to its canonical string representation.
 *
 * @param tf - Input timeframe (e.g. '60', '1H', '4h')
 * @returns Canonical form (e.g. '1h', '4h', '1d')
 *
 * @example
 * ```ts
 * normalizeTimeframe('1H')  // '1h'
 * normalizeTimeframe('60')  // '1h'
 * normalizeTimeframe('1440') // '1d'
 * ```
 */
export function normalizeTimeframe(tf: string): string {
  const minutes = parseTimeframe(tf);

  // Find exact match
  for (const [m, label] of MINUTES_TO_TIMEFRAME) {
    if (m === minutes) {
      return label;
    }
  }

  // Construct from minutes
  if (minutes < 60) {
    return `${minutes}m`;
  }
  if (minutes < 1440 && minutes % 60 === 0) {
    return `${minutes / 60}h`;
  }
  if (minutes < 10080 && minutes % 1440 === 0) {
    return `${minutes / 1440}d`;
  }
  if (minutes % 10080 === 0) {
    return `${minutes / 10080}w`;
  }

  return `${minutes}m`;
}

/**
 * Convert a timeframe to milliseconds.
 */
export function timeframeToMs(tf: string): number {
  return parseTimeframe(tf) * 60 * 1000;
}

// --- Order Size Calculation ---

/**
 * Calculate the order size in base currency from an OSS amount specification.
 *
 * @param amount - OSS amount specification
 * @param balances - Current account balances
 * @param price - Current market price of the asset
 * @param quoteCurrency - Quote currency (e.g. 'USDT')
 * @returns Order size in base currency units
 *
 * @example
 * ```ts
 * // Buy $1000 worth of BTC at $50000
 * calculateOrderSize({ type: 'fixed_quote', value: 1000 }, balances, 50000, 'USDT')
 * // Returns 0.02
 *
 * // Buy 0.5 BTC
 * calculateOrderSize({ type: 'fixed_base', value: 0.5 }, balances, 50000, 'USDT')
 * // Returns 0.5
 * ```
 */
export function calculateOrderSize(
  amount: OssAmount,
  balances: Balance[],
  price: number,
  quoteCurrency = 'USDT',
): number {
  if (price <= 0) {
    throw new Error('Price must be positive');
  }

  switch (amount.type) {
    case 'fixed_quote': {
      // Fixed amount in quote currency -> convert to base
      return amount.value / price;
    }

    case 'fixed_base': {
      // Fixed amount in base currency
      return amount.value;
    }

    case 'percent_of_portfolio': {
      // Percentage of total portfolio value in quote currency
      const quoteBalance = balances.find((b) => b.currency === quoteCurrency);
      const totalQuote = quoteBalance?.total ?? 0;
      const quoteAmount = totalQuote * (amount.value / 100);
      return quoteAmount / price;
    }

    case 'all_available': {
      // Use all available (free) quote currency
      const quoteBalance = balances.find((b) => b.currency === quoteCurrency);
      const freeQuote = quoteBalance?.free ?? 0;
      return freeQuote / price;
    }

    case 'risk_based': {
      // Risk-based sizing: risk_percent of portfolio / stop_distance
      const quoteBalance = balances.find((b) => b.currency === quoteCurrency);
      const totalQuote = quoteBalance?.total ?? 0;
      const riskAmount = totalQuote * (amount.risk_percent / 100);
      if (amount.stop_distance <= 0) {
        throw new Error('Stop distance must be positive for risk-based sizing');
      }
      return riskAmount / amount.stop_distance;
    }
  }
}
