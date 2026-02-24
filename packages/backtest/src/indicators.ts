import type { Bar } from './types.js';

/**
 * Calculate Simple Moving Average.
 * @param values - Array of numeric values
 * @param period - Lookback period
 * @returns SMA value or null if insufficient data
 */
export function sma(values: number[], period: number): number | null {
  if (values.length < period || period <= 0) {
    return null;
  }
  const slice = values.slice(values.length - period);
  const sum = slice.reduce((a, b) => a + b, 0);
  return sum / period;
}

/**
 * Calculate Exponential Moving Average.
 * Uses SMA of first `period` values as initial seed.
 * @param values - Array of numeric values
 * @param period - Lookback period
 * @returns EMA value or null if insufficient data
 */
export function ema(values: number[], period: number): number | null {
  if (values.length < period || period <= 0) {
    return null;
  }
  const k = 2 / (period + 1);
  // Initialize with SMA of first `period` values
  let emaValue = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  // Apply EMA formula for remaining values
  for (let i = period; i < values.length; i++) {
    emaValue = values[i]! * k + emaValue * (1 - k);
  }
  return emaValue;
}

/**
 * Calculate a full EMA series (used internally by MACD and others).
 * @param values - Array of numeric values
 * @param period - Lookback period
 * @returns Array of EMA values (shorter than input by period-1), or empty if insufficient data
 */
function emaSeries(values: number[], period: number): number[] {
  if (values.length < period || period <= 0) {
    return [];
  }
  const k = 2 / (period + 1);
  const result: number[] = [];
  let emaValue = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  result.push(emaValue);
  for (let i = period; i < values.length; i++) {
    emaValue = values[i]! * k + emaValue * (1 - k);
    result.push(emaValue);
  }
  return result;
}

/**
 * Calculate RSI (Relative Strength Index) using Wilder's smoothing method.
 * @param values - Array of closing prices
 * @param period - Lookback period (typically 14)
 * @returns RSI value (0-100) or null if insufficient data
 */
export function rsi(values: number[], period: number): number | null {
  if (values.length < period + 1 || period <= 0) {
    return null;
  }

  // Calculate price changes
  const changes: number[] = [];
  for (let i = 1; i < values.length; i++) {
    changes.push(values[i]! - values[i - 1]!);
  }

  // First average gain/loss using simple average
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 0; i < period; i++) {
    const change = changes[i]!;
    if (change > 0) {
      avgGain += change;
    } else {
      avgLoss += Math.abs(change);
    }
  }
  avgGain /= period;
  avgLoss /= period;

  // Wilder's smoothing for remaining values
  for (let i = period; i < changes.length; i++) {
    const change = changes[i]!;
    if (change > 0) {
      avgGain = (avgGain * (period - 1) + change) / period;
      avgLoss = (avgLoss * (period - 1)) / period;
    } else {
      avgGain = (avgGain * (period - 1)) / period;
      avgLoss = (avgLoss * (period - 1) + Math.abs(change)) / period;
    }
  }

  if (avgLoss === 0) {
    return 100;
  }

  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/**
 * Calculate MACD (Moving Average Convergence Divergence).
 * @param values - Array of closing prices
 * @param fastPeriod - Fast EMA period (typically 12)
 * @param slowPeriod - Slow EMA period (typically 26)
 * @param signalPeriod - Signal line EMA period (typically 9)
 * @returns MACD components or null if insufficient data
 */
export function macd(
  values: number[],
  fastPeriod: number,
  slowPeriod: number,
  signalPeriod: number,
): { value: number; signal: number; histogram: number } | null {
  if (values.length < slowPeriod + signalPeriod - 1) {
    return null;
  }

  const fastEma = emaSeries(values, fastPeriod);
  const slowEma = emaSeries(values, slowPeriod);

  // Align the two series: fast EMA starts at index (fastPeriod-1), slow at (slowPeriod-1)
  // We need to align them by trimming the fast series
  const offset = slowPeriod - fastPeriod;
  const alignedFast = fastEma.slice(offset);

  if (alignedFast.length !== slowEma.length || slowEma.length === 0) {
    return null;
  }

  // MACD line = fast EMA - slow EMA
  const macdLine: number[] = [];
  for (let i = 0; i < slowEma.length; i++) {
    macdLine.push(alignedFast[i]! - slowEma[i]!);
  }

  // Signal line = EMA of MACD line
  if (macdLine.length < signalPeriod) {
    return null;
  }

  const signalSeries = emaSeries(macdLine, signalPeriod);
  if (signalSeries.length === 0) {
    return null;
  }

  const macdValue = macdLine[macdLine.length - 1]!;
  const signalValue = signalSeries[signalSeries.length - 1]!;
  const histogram = macdValue - signalValue;

  return { value: macdValue, signal: signalValue, histogram };
}

/**
 * Calculate Bollinger Bands.
 * @param values - Array of closing prices
 * @param period - Lookback period (typically 20)
 * @param stddev - Number of standard deviations (typically 2)
 * @returns Bollinger Bands or null if insufficient data
 */
export function bbands(
  values: number[],
  period: number,
  stddev: number,
): { upper: number; middle: number; lower: number } | null {
  if (values.length < period || period <= 0) {
    return null;
  }

  const slice = values.slice(values.length - period);
  const middle = slice.reduce((a, b) => a + b, 0) / period;

  // Standard deviation
  const variance = slice.reduce((sum, val) => sum + (val - middle) ** 2, 0) / period;
  const sd = Math.sqrt(variance);

  return {
    upper: middle + stddev * sd,
    middle,
    lower: middle - stddev * sd,
  };
}

/**
 * Calculate ATR (Average True Range).
 * @param bars - Array of OHLCV bars
 * @param period - Lookback period (typically 14)
 * @returns ATR value or null if insufficient data
 */
export function atr(bars: Bar[], period: number): number | null {
  if (bars.length < period + 1 || period <= 0) {
    return null;
  }

  // Calculate true ranges
  const trueRanges: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const current = bars[i]!;
    const prev = bars[i - 1]!;
    const tr = Math.max(
      current.high - current.low,
      Math.abs(current.high - prev.close),
      Math.abs(current.low - prev.close),
    );
    trueRanges.push(tr);
  }

  // First ATR is simple average
  let atrValue = trueRanges.slice(0, period).reduce((a, b) => a + b, 0) / period;

  // Wilder's smoothing for remaining
  for (let i = period; i < trueRanges.length; i++) {
    atrValue = (atrValue * (period - 1) + trueRanges[i]!) / period;
  }

  return atrValue;
}

/**
 * Calculate Volume SMA.
 * @param bars - Array of OHLCV bars
 * @param period - Lookback period
 * @returns Volume SMA or null if insufficient data
 */
export function volumeSma(bars: Bar[], period: number): number | null {
  if (bars.length < period || period <= 0) {
    return null;
  }
  const volumes = bars.slice(bars.length - period).map((b) => b.volume);
  return volumes.reduce((a, b) => a + b, 0) / period;
}

/**
 * Calculate OBV (On-Balance Volume).
 * Returns the cumulative OBV at the last bar.
 * @param bars - Array of OHLCV bars
 * @returns OBV value or null if insufficient data
 */
export function obv(bars: Bar[]): number | null {
  if (bars.length < 2) {
    return null;
  }

  let obvValue = 0;
  for (let i = 1; i < bars.length; i++) {
    const current = bars[i]!;
    const prev = bars[i - 1]!;
    if (current.close > prev.close) {
      obvValue += current.volume;
    } else if (current.close < prev.close) {
      obvValue -= current.volume;
    }
    // If equal, OBV unchanged
  }

  return obvValue;
}

/**
 * Calculate Stochastic Oscillator.
 * @param bars - Array of OHLCV bars
 * @param kPeriod - %K period (typically 14)
 * @param kSmooth - %K smoothing period (typically 1)
 * @param dPeriod - %D period (typically 3)
 * @returns Stochastic %K and %D or null if insufficient data
 */
export function stochastic(
  bars: Bar[],
  kPeriod: number,
  kSmooth: number,
  dPeriod: number,
): { k: number; d: number } | null {
  const minBars = kPeriod + kSmooth + dPeriod - 2;
  if (bars.length < minBars || kPeriod <= 0) {
    return null;
  }

  // Calculate raw %K values
  const rawK: number[] = [];
  for (let i = kPeriod - 1; i < bars.length; i++) {
    const slice = bars.slice(i - kPeriod + 1, i + 1);
    const highestHigh = Math.max(...slice.map((b) => b.high));
    const lowestLow = Math.min(...slice.map((b) => b.low));
    const range = highestHigh - lowestLow;
    if (range === 0) {
      rawK.push(50); // Middle value when range is zero
    } else {
      rawK.push(((bars[i]!.close - lowestLow) / range) * 100);
    }
  }

  // Smooth %K (SMA of raw %K)
  const smoothedK: number[] = [];
  for (let i = kSmooth - 1; i < rawK.length; i++) {
    const slice = rawK.slice(i - kSmooth + 1, i + 1);
    smoothedK.push(slice.reduce((a, b) => a + b, 0) / kSmooth);
  }

  if (smoothedK.length < dPeriod) {
    return null;
  }

  // %D = SMA of smoothed %K
  const dSlice = smoothedK.slice(smoothedK.length - dPeriod);
  const d = dSlice.reduce((a, b) => a + b, 0) / dPeriod;
  const k = smoothedK[smoothedK.length - 1]!;

  return { k, d };
}

/**
 * Calculate ADX (Average Directional Index).
 * @param bars - Array of OHLCV bars
 * @param period - Lookback period (typically 14)
 * @returns ADX value or null if insufficient data
 */
export function adx(bars: Bar[], period: number): number | null {
  // Need at least 2*period + 1 bars for a meaningful ADX
  if (bars.length < 2 * period + 1 || period <= 0) {
    return null;
  }

  // Calculate +DM and -DM
  const plusDM: number[] = [];
  const minusDM: number[] = [];
  const trueRanges: number[] = [];

  for (let i = 1; i < bars.length; i++) {
    const current = bars[i]!;
    const prev = bars[i - 1]!;

    const upMove = current.high - prev.high;
    const downMove = prev.low - current.low;

    if (upMove > downMove && upMove > 0) {
      plusDM.push(upMove);
    } else {
      plusDM.push(0);
    }

    if (downMove > upMove && downMove > 0) {
      minusDM.push(downMove);
    } else {
      minusDM.push(0);
    }

    const tr = Math.max(
      current.high - current.low,
      Math.abs(current.high - prev.close),
      Math.abs(current.low - prev.close),
    );
    trueRanges.push(tr);
  }

  // Smooth with Wilder's method
  let smoothedPlusDM = plusDM.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothedMinusDM = minusDM.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothedTR = trueRanges.slice(0, period).reduce((a, b) => a + b, 0);

  const dxValues: number[] = [];

  // First DI values
  const plusDI = smoothedTR === 0 ? 0 : (smoothedPlusDM / smoothedTR) * 100;
  const minusDI = smoothedTR === 0 ? 0 : (smoothedMinusDM / smoothedTR) * 100;
  const diSum = plusDI + minusDI;
  if (diSum !== 0) {
    dxValues.push((Math.abs(plusDI - minusDI) / diSum) * 100);
  }

  // Continue for remaining values
  for (let i = period; i < trueRanges.length; i++) {
    smoothedPlusDM = smoothedPlusDM - smoothedPlusDM / period + plusDM[i]!;
    smoothedMinusDM = smoothedMinusDM - smoothedMinusDM / period + minusDM[i]!;
    smoothedTR = smoothedTR - smoothedTR / period + trueRanges[i]!;

    const pDI = smoothedTR === 0 ? 0 : (smoothedPlusDM / smoothedTR) * 100;
    const mDI = smoothedTR === 0 ? 0 : (smoothedMinusDM / smoothedTR) * 100;
    const sum = pDI + mDI;
    if (sum !== 0) {
      dxValues.push((Math.abs(pDI - mDI) / sum) * 100);
    } else {
      dxValues.push(0);
    }
  }

  if (dxValues.length < period) {
    return null;
  }

  // First ADX = SMA of first `period` DX values
  let adxValue = dxValues.slice(0, period).reduce((a, b) => a + b, 0) / period;

  // Wilder's smoothing for remaining
  for (let i = period; i < dxValues.length; i++) {
    adxValue = (adxValue * (period - 1) + dxValues[i]!) / period;
  }

  return adxValue;
}

/**
 * Calculate VWAP (Volume Weighted Average Price).
 * Cumulative calculation over all provided bars.
 * @param bars - Array of OHLCV bars
 * @returns VWAP value or null if insufficient data
 */
export function vwap(bars: Bar[]): number | null {
  if (bars.length === 0) {
    return null;
  }

  let cumulativeTPV = 0;
  let cumulativeVolume = 0;

  for (const bar of bars) {
    const typicalPrice = (bar.high + bar.low + bar.close) / 3;
    cumulativeTPV += typicalPrice * bar.volume;
    cumulativeVolume += bar.volume;
  }

  if (cumulativeVolume === 0) {
    return null;
  }

  return cumulativeTPV / cumulativeVolume;
}
