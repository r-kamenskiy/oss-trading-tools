import type { Bar, CsvOptions, CsvColumnMap, DataFeed, DataSource, FetchParams } from './types.js';

/** Default column mapping for standard OHLCV CSV files. */
const DEFAULT_COLUMNS: Required<CsvColumnMap> = {
  timestamp: 0,
  open: 1,
  high: 2,
  low: 3,
  close: 4,
  volume: 5,
};

/** Default header names (case-insensitive matching). */
const HEADER_ALIASES: Record<string, keyof CsvColumnMap> = {
  timestamp: 'timestamp',
  time: 'timestamp',
  date: 'timestamp',
  datetime: 'timestamp',
  open: 'open',
  o: 'open',
  high: 'high',
  h: 'high',
  low: 'low',
  l: 'low',
  close: 'close',
  c: 'close',
  volume: 'volume',
  vol: 'volume',
  v: 'volume',
};

/**
 * Parse a timestamp string according to the specified date format.
 */
function parseTimestamp(value: string, format: CsvOptions['dateFormat']): number {
  const trimmed = value.trim();

  switch (format) {
    case 'unix_s':
      return Math.round(parseFloat(trimmed) * 1000);
    case 'unix_ms':
      return Math.round(parseFloat(trimmed));
    case 'iso8601':
      return new Date(trimmed).getTime();
    case 'yyyy-mm-dd':
      return new Date(trimmed + 'T00:00:00Z').getTime();
    default: {
      // Auto-detect: try numeric first
      const num = parseFloat(trimmed);
      if (!isNaN(num) && trimmed.match(/^\d+(\.\d+)?$/)) {
        // Heuristic: if the number is less than 1e12, it's likely seconds
        if (num < 1e12) {
          return Math.round(num * 1000);
        }
        return Math.round(num);
      }
      // Try ISO 8601 / date string
      const date = new Date(trimmed);
      if (!isNaN(date.getTime())) {
        return date.getTime();
      }
      throw new Error(`Cannot parse timestamp: "${trimmed}"`);
    }
  }
}

/**
 * Parse a CSV string into lines, handling quoted fields.
 */
function splitCsvLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

/**
 * Resolve column mapping from headers or use defaults/overrides.
 */
function resolveColumnMap(
  headers: string[] | null,
  userColumns?: CsvColumnMap,
): Required<CsvColumnMap> {
  // If user provided explicit column mapping, fill in defaults for missing
  if (userColumns) {
    const result: Record<string, number | string> = {};
    for (const field of ['timestamp', 'open', 'high', 'low', 'close', 'volume'] as const) {
      if (userColumns[field] !== undefined) {
        result[field] = userColumns[field]!;
      } else {
        result[field] = DEFAULT_COLUMNS[field];
      }
    }
    return result as unknown as Required<CsvColumnMap>;
  }

  // If headers are available, try to auto-detect columns
  if (headers) {
    const result: Record<string, number | string> = {};
    const lowerHeaders = headers.map((h) => h.trim().toLowerCase());

    for (const field of ['timestamp', 'open', 'high', 'low', 'close', 'volume'] as const) {
      // Direct match
      const directIdx = lowerHeaders.indexOf(field);
      if (directIdx >= 0) {
        result[field] = directIdx;
        continue;
      }
      // Alias match
      let found = false;
      for (const [alias, target] of Object.entries(HEADER_ALIASES)) {
        if (target === field) {
          const idx = lowerHeaders.indexOf(alias);
          if (idx >= 0) {
            result[field] = idx;
            found = true;
            break;
          }
        }
      }
      if (!found) {
        result[field] = DEFAULT_COLUMNS[field];
      }
    }
    return result as unknown as Required<CsvColumnMap>;
  }

  return { ...DEFAULT_COLUMNS };
}

/**
 * Get the value from a row using a column reference (index or header name).
 */
function getField(fields: string[], column: number | string, headers: string[] | null): string {
  if (typeof column === 'number') {
    return fields[column] ?? '';
  }
  if (headers) {
    const idx = headers.findIndex((h) => h.trim().toLowerCase() === column.toLowerCase());
    if (idx >= 0) {
      return fields[idx] ?? '';
    }
  }
  return '';
}

/**
 * Parse CSV text into an array of bars.
 */
export function parseCsv(data: string, options?: CsvOptions): Bar[] {
  const delimiter = options?.delimiter ?? ',';
  const hasHeader = options?.hasHeader ?? true;
  const skipRows = options?.skipRows ?? 0;
  const dateFormat = options?.dateFormat;

  const lines = data
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return [];
  }

  let dataStartIndex = 0;
  let headers: string[] | null = null;

  if (hasHeader && lines.length > 0) {
    headers = splitCsvLine(lines[0]!, delimiter);
    dataStartIndex = 1;
  }

  dataStartIndex += skipRows;

  const columnMap = resolveColumnMap(headers, options?.columns);
  const bars: Bar[] = [];

  for (let i = dataStartIndex; i < lines.length; i++) {
    const fields = splitCsvLine(lines[i]!, delimiter);
    if (fields.length < 2) {
      continue; // Skip malformed rows
    }

    try {
      const tsRaw = getField(fields, columnMap.timestamp, headers);
      const timestamp = parseTimestamp(tsRaw, dateFormat);

      if (isNaN(timestamp)) {
        continue; // Skip rows with invalid timestamps
      }

      const openStr = getField(fields, columnMap.open, headers);
      const highStr = getField(fields, columnMap.high, headers);
      const lowStr = getField(fields, columnMap.low, headers);
      const closeStr = getField(fields, columnMap.close, headers);
      const volumeStr = getField(fields, columnMap.volume, headers);

      const open = parseFloat(openStr);
      const high = parseFloat(highStr);
      const low = parseFloat(lowStr);
      const close = parseFloat(closeStr);
      const volume = volumeStr ? parseFloat(volumeStr) : 0;

      if (isNaN(open) || isNaN(high) || isNaN(low) || isNaN(close)) {
        continue; // Skip rows with invalid OHLC values
      }

      bars.push({
        timestamp,
        open,
        high,
        low,
        close,
        volume: isNaN(volume) ? 0 : volume,
      });
    } catch {
      // Skip malformed rows
      continue;
    }
  }

  // Sort by timestamp ascending
  bars.sort((a, b) => a.timestamp - b.timestamp);
  return bars;
}

/**
 * A DataFeed backed by parsed CSV bars.
 */
class CsvDataFeed implements DataFeed {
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
 * A DataSource that parses CSV text into OHLCV bars.
 *
 * @example
 * ```typescript
 * const csv = `timestamp,open,high,low,close,volume
 * 1000,100,110,90,105,1000
 * 2000,105,115,95,110,1200`;
 *
 * const source = new CsvDataSource(csv, { dateFormat: 'unix_ms' });
 * const feed = source.createFeed('BTC/USDT', '1m');
 * const bars = await feed.fetchBars({});
 * ```
 */
export class CsvDataSource implements DataSource {
  readonly name: string;
  readonly supportedTimeframes: string[];
  private readonly bars: Bar[];

  constructor(data: string, options?: CsvOptions) {
    this.name = 'csv';
    this.supportedTimeframes = ['raw'];
    this.bars = parseCsv(data, options);
  }

  createFeed(symbol: string, timeframe: string): DataFeed {
    return new CsvDataFeed(this.bars, symbol, timeframe);
  }
}
