import type { Bar } from './types.js';

/**
 * Parse CSV data into an array of Bar objects.
 *
 * Supports formats:
 * - `timestamp,open,high,low,close,volume` (with or without header row)
 * - Automatically detects and skips header rows
 *
 * @param csv - Raw CSV string
 * @returns Array of parsed Bar objects
 */
export function parseCsv(csv: string): Bar[] {
  const lines = csv
    .trim()
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return [];

  const bars: Bar[] = [];
  let startIndex = 0;

  // Check if first line is a header
  const firstLine = lines[0]!;
  if (
    firstLine.toLowerCase().includes('timestamp') ||
    firstLine.toLowerCase().includes('date') ||
    firstLine.toLowerCase().includes('open')
  ) {
    startIndex = 1;
  }

  for (let i = startIndex; i < lines.length; i++) {
    const parts = lines[i]!.split(',').map((p) => p.trim());
    if (parts.length < 6) continue;

    const timestamp = parts[0]!;
    const open = parseFloat(parts[1]!);
    const high = parseFloat(parts[2]!);
    const low = parseFloat(parts[3]!);
    const close = parseFloat(parts[4]!);
    const volume = parseFloat(parts[5]!);

    if (isNaN(open) || isNaN(high) || isNaN(low) || isNaN(close) || isNaN(volume)) {
      continue;
    }

    bars.push({ timestamp, open, high, low, close, volume });
  }

  return bars;
}

/**
 * Parse JSON data into an array of Bar objects.
 *
 * Supports:
 * - Array of objects with `timestamp`, `open`, `high`, `low`, `close`, `volume` fields
 * - Object with `bars` or `data` array containing bar objects
 *
 * @param json - Raw JSON string
 * @returns Array of parsed Bar objects
 */
export function parseJson(json: string): Bar[] {
  const parsed: unknown = JSON.parse(json);

  let data: unknown[];

  if (Array.isArray(parsed)) {
    data = parsed;
  } else if (typeof parsed === 'object' && parsed !== null) {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.bars)) {
      data = obj.bars;
    } else if (Array.isArray(obj.data)) {
      data = obj.data;
    } else {
      return [];
    }
  } else {
    return [];
  }

  return data
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({
      timestamp: String(item.timestamp ?? item.date ?? item.time ?? ''),
      open: Number(item.open ?? item.o ?? 0),
      high: Number(item.high ?? item.h ?? 0),
      low: Number(item.low ?? item.l ?? 0),
      close: Number(item.close ?? item.c ?? 0),
      volume: Number(item.volume ?? item.vol ?? item.v ?? 0),
    }))
    .filter(
      (bar) =>
        !isNaN(bar.open) &&
        !isNaN(bar.high) &&
        !isNaN(bar.low) &&
        !isNaN(bar.close) &&
        !isNaN(bar.volume),
    );
}

/**
 * Generate sample OHLCV data for testing using a random walk with drift.
 *
 * @param options - Configuration for data generation
 * @param options.bars - Number of bars to generate
 * @param options.startPrice - Starting price
 * @param options.volatility - Volatility as a decimal (e.g., 0.02 for 2%)
 * @param options.startTimestamp - Starting timestamp (ISO 8601, defaults to '2024-01-01T00:00:00Z')
 * @param options.timeframeMinutes - Minutes between bars (defaults to 60)
 * @returns Array of generated Bar objects
 */
export function generateSampleData(options: {
  bars: number;
  startPrice: number;
  volatility: number;
  startTimestamp?: string;
  timeframeMinutes?: number;
}): Bar[] {
  const {
    bars: numBars,
    startPrice,
    volatility,
    startTimestamp = '2024-01-01T00:00:00Z',
    timeframeMinutes = 60,
  } = options;

  const result: Bar[] = [];
  let currentPrice = startPrice;
  let currentTime = new Date(startTimestamp).getTime();

  // Simple seeded PRNG (mulberry32)
  let seed = 42;
  function random(): number {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Box-Muller transform for normal distribution
  function normalRandom(): number {
    const u1 = random();
    const u2 = random();
    return Math.sqrt(-2 * Math.log(u1 || 0.0001)) * Math.cos(2 * Math.PI * u2);
  }

  for (let i = 0; i < numBars; i++) {
    // Generate price change using geometric brownian motion
    const drift = 0.0001; // slight upward drift
    const change = drift + volatility * normalRandom();
    const open = currentPrice;

    // Generate intra-bar variation
    const intraVolatility = volatility * 0.5;
    const highOffset = Math.abs(normalRandom() * intraVolatility);
    const lowOffset = Math.abs(normalRandom() * intraVolatility);

    currentPrice = open * (1 + change);
    const close = currentPrice;
    const high = Math.max(open, close) * (1 + highOffset);
    const low = Math.min(open, close) * (1 - lowOffset);

    // Generate volume (random, centered around 1000)
    const volume = Math.max(100, 1000 + normalRandom() * 500);

    result.push({
      timestamp: new Date(currentTime).toISOString(),
      open: roundPrice(open),
      high: roundPrice(high),
      low: roundPrice(low),
      close: roundPrice(close),
      volume: Math.round(volume),
    });

    currentTime += timeframeMinutes * 60 * 1000;
  }

  return result;
}

/**
 * Round a price to 2 decimal places.
 */
function roundPrice(price: number): number {
  return Math.round(price * 100) / 100;
}
