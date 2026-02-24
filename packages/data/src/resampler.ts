import type { Bar } from './types.js';

/**
 * Timeframe unit multipliers in milliseconds.
 */
const UNIT_MS: Record<string, number> = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
  w: 7 * 24 * 60 * 60 * 1000,
  M: 30 * 24 * 60 * 60 * 1000, // Approximate month
};

/**
 * Parse a timeframe string (e.g., '1m', '4h', '1d') into milliseconds.
 *
 * @param tf - Timeframe string like '1m', '5m', '1h', '4h', '1d', '1w', '1M'
 * @returns Duration in milliseconds
 * @throws Error if the timeframe format is invalid
 */
export function parseTimeframeMs(tf: string): number {
  const match = tf.match(/^(\d+)([smhdwM])$/);
  if (!match) {
    throw new Error(`Invalid timeframe: "${tf}". Expected format like "1m", "4h", "1d".`);
  }

  const count = parseInt(match[1]!, 10);
  const unit = match[2]!;
  const unitMs = UNIT_MS[unit];

  if (!unitMs) {
    throw new Error(`Unknown timeframe unit: "${unit}"`);
  }

  return count * unitMs;
}

/**
 * Align a timestamp to the start of a period boundary.
 *
 * @param ts - Timestamp in Unix ms
 * @param timeframeMs - Timeframe duration in ms
 * @returns Aligned timestamp (floored to the period start)
 */
export function alignTimestamp(ts: number, timeframeMs: number): number {
  return Math.floor(ts / timeframeMs) * timeframeMs;
}

/**
 * Resample bars from a smaller timeframe to a larger timeframe.
 *
 * Aggregation rules:
 * - open = first bar's open
 * - high = max of all highs
 * - low = min of all lows
 * - close = last bar's close
 * - volume = sum of all volumes
 * - timestamp = aligned period start
 *
 * Only supports upsampling (e.g., 1m to 1h). If the target timeframe is
 * smaller than or equal to the source timeframe, an error is thrown.
 *
 * @param bars - Input bars (should be sorted by timestamp)
 * @param fromTimeframe - Source timeframe string (e.g., '1m')
 * @param toTimeframe - Target timeframe string (e.g., '1h')
 * @returns Resampled bars
 */
export function resampleBars(bars: Bar[], fromTimeframe: string, toTimeframe: string): Bar[] {
  if (bars.length === 0) {
    return [];
  }

  const fromMs = parseTimeframeMs(fromTimeframe);
  const toMs = parseTimeframeMs(toTimeframe);

  if (toMs <= fromMs) {
    throw new Error(
      `Cannot downsample from ${fromTimeframe} (${fromMs}ms) to ${toTimeframe} (${toMs}ms). ` +
        'Target timeframe must be larger than source timeframe.',
    );
  }

  // Sort input bars by timestamp
  const sorted = [...bars].sort((a, b) => a.timestamp - b.timestamp);

  const result: Bar[] = [];
  let currentPeriodStart = alignTimestamp(sorted[0]!.timestamp, toMs);
  let periodBars: Bar[] = [];

  for (const bar of sorted) {
    const barPeriod = alignTimestamp(bar.timestamp, toMs);

    if (barPeriod !== currentPeriodStart) {
      // Flush the accumulated period
      if (periodBars.length > 0) {
        result.push(aggregateBars(periodBars, currentPeriodStart));
      }
      currentPeriodStart = barPeriod;
      periodBars = [bar];
    } else {
      periodBars.push(bar);
    }
  }

  // Flush the last period
  if (periodBars.length > 0) {
    result.push(aggregateBars(periodBars, currentPeriodStart));
  }

  return result;
}

/**
 * Aggregate multiple bars into a single bar.
 */
function aggregateBars(bars: Bar[], timestamp: number): Bar {
  return {
    timestamp,
    open: bars[0]!.open,
    high: Math.max(...bars.map((b) => b.high)),
    low: Math.min(...bars.map((b) => b.low)),
    close: bars[bars.length - 1]!.close,
    volume: bars.reduce((sum, b) => sum + b.volume, 0),
  };
}
