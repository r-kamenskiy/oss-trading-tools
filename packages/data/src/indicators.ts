import type { Bar } from './types.js';

/** Supported bar fields for indicator computation. */
export type BarField = 'close' | 'open' | 'high' | 'low' | 'volume';

/**
 * Extract a numeric series from bars for the given field.
 */
function extractSeries(bars: Bar[], field: BarField): number[] {
  return bars.map((b) => b[field]);
}

/**
 * Compute Simple Moving Average (SMA) over a bar array.
 *
 * Returns an array of the same length as the input bars. Values where there
 * is insufficient data (fewer than `period` bars) are `null`.
 *
 * @param bars - Input bar array
 * @param period - Number of bars in the moving average window
 * @param field - Which bar field to use (default: 'close')
 * @returns Array of SMA values (or null for insufficient data)
 */
export function computeSma(
  bars: Bar[],
  period: number,
  field: BarField = 'close',
): (number | null)[] {
  if (bars.length === 0) return [];
  if (period <= 0) {
    throw new Error('Period must be a positive integer');
  }

  const series = extractSeries(bars, field);
  const result: (number | null)[] = [];

  for (let i = 0; i < series.length; i++) {
    if (i < period - 1) {
      result.push(null);
    } else {
      let sum = 0;
      for (let j = i - period + 1; j <= i; j++) {
        sum += series[j];
      }
      result.push(sum / period);
    }
  }

  return result;
}

/**
 * Compute Exponential Moving Average (EMA) over a bar array.
 *
 * Uses the standard EMA formula with smoothing factor k = 2 / (period + 1).
 * The first EMA value is computed as the SMA of the first `period` values.
 * Values before the first complete window are `null`.
 *
 * @param bars - Input bar array
 * @param period - Number of bars for the EMA period
 * @param field - Which bar field to use (default: 'close')
 * @returns Array of EMA values (or null for insufficient data)
 */
export function computeEma(
  bars: Bar[],
  period: number,
  field: BarField = 'close',
): (number | null)[] {
  if (bars.length === 0) return [];
  if (period <= 0) {
    throw new Error('Period must be a positive integer');
  }

  const series = extractSeries(bars, field);
  const result: (number | null)[] = [];
  const k = 2 / (period + 1); // Smoothing factor

  let ema: number | null = null;

  for (let i = 0; i < series.length; i++) {
    if (i < period - 1) {
      result.push(null);
    } else if (i === period - 1) {
      // First EMA value = SMA of first `period` values
      let sum = 0;
      for (let j = 0; j < period; j++) {
        sum += series[j];
      }
      ema = sum / period;
      result.push(ema);
    } else {
      // EMA = (value - prevEMA) * k + prevEMA
      ema = (series[i] - ema!) * k + ema!;
      result.push(ema);
    }
  }

  return result;
}

/**
 * Compute Relative Strength Index (RSI) over a bar array.
 *
 * Uses the standard RSI formula:
 * - RSI = 100 - (100 / (1 + RS))
 * - RS = Average Gain / Average Loss
 * - First average: simple average of gains/losses over the period
 * - Subsequent averages: (prevAvg * (period - 1) + current) / period (smoothed/Wilder)
 *
 * Returns null for the first `period` bars (need `period` price changes).
 *
 * @param bars - Input bar array
 * @param period - RSI period (commonly 14)
 * @returns Array of RSI values (0-100) or null for insufficient data
 */
export function computeRsi(bars: Bar[], period: number): (number | null)[] {
  if (bars.length === 0) return [];
  if (period <= 0) {
    throw new Error('Period must be a positive integer');
  }

  const closes = extractSeries(bars, 'close');
  const result: (number | null)[] = [];

  // We need at least period + 1 values to compute the first RSI
  // (period price changes)
  if (closes.length <= period) {
    return closes.map(() => null);
  }

  // Calculate price changes
  const changes: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    changes.push(closes[i] - closes[i - 1]);
  }

  // First value is always null (no previous bar)
  result.push(null);

  // Need `period` changes for first RSI value
  let avgGain = 0;
  let avgLoss = 0;

  for (let i = 0; i < period; i++) {
    if (changes[i] > 0) {
      avgGain += changes[i];
    } else {
      avgLoss += Math.abs(changes[i]);
    }
  }

  avgGain /= period;
  avgLoss /= period;

  // Fill nulls for the first `period` bars (indices 1 to period-1)
  for (let i = 0; i < period - 1; i++) {
    result.push(null);
  }

  // First RSI value at index `period`
  if (avgLoss === 0) {
    result.push(100);
  } else {
    const rs = avgGain / avgLoss;
    result.push(100 - 100 / (1 + rs));
  }

  // Subsequent RSI values using Wilder's smoothing
  for (let i = period; i < changes.length; i++) {
    const gain = changes[i] > 0 ? changes[i] : 0;
    const loss = changes[i] < 0 ? Math.abs(changes[i]) : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    if (avgLoss === 0) {
      result.push(100);
    } else {
      const rs = avgGain / avgLoss;
      result.push(100 - 100 / (1 + rs));
    }
  }

  return result;
}
