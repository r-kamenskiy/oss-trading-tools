# @oss-schema/data

Data abstraction layer for the OSS ecosystem. Provides pluggable data sources for OHLCV market data (CSV, JSON, in-memory arrays), bar resampling across timeframes, and basic indicator computation.

## Installation

```bash
npm install @oss-schema/data
```

## Usage

```ts
import { CsvDataSource, resampleBars, computeSma } from '@oss-schema/data';

// Load bars from a CSV file
const csv = new CsvDataSource({
  filePath: 'btc_1h.csv',
  columns: { timestamp: 'date', open: 'open', high: 'high', low: 'low', close: 'close', volume: 'vol' },
});
const bars = await csv.fetch({ symbol: 'BTC/USDT', timeframe: '1h' });

// Resample 1h bars to 4h
const bars4h = resampleBars(bars, '4h');

// Compute a 14-period SMA on close prices
const smaValues = computeSma(bars, 14, 'close');
```

## API Overview

### Data Sources

- **`CsvDataSource`** -- Load OHLCV bars from CSV files with configurable column mapping.
- **`JsonDataSource`** -- Load OHLCV bars from JSON files or objects.
- **`ArrayDataSource`** -- Wrap an in-memory array of `Bar` objects as a data source.

### Parsing Helpers

- **`parseCsv(content, options?)`** -- Parse CSV text into an array of `Bar` objects.
- **`parseJson(content, options?)`** -- Parse JSON text into an array of `Bar` objects.

### Resampling

- **`resampleBars(bars, targetTimeframe)`** -- Aggregate bars from a lower timeframe to a higher one (e.g., 1h to 4h).
- **`parseTimeframeMs(timeframe)`** -- Convert a timeframe string (e.g., `"1h"`, `"4h"`, `"1d"`) to milliseconds.
- **`alignTimestamp(timestamp, timeframeMs)`** -- Snap a timestamp to the nearest timeframe boundary.

### Indicators

- **`computeSma(bars, period, field?)`** -- Simple Moving Average over a bar field.
- **`computeEma(bars, period, field?)`** -- Exponential Moving Average over a bar field.
- **`computeRsi(bars, period, field?)`** -- Relative Strength Index over a bar field.

### Types

`Bar`, `FetchParams`, `DataFeed`, `DataSource`, `CsvOptions`, `CsvColumnMap`, `JsonOptions`, `Timeframe`, `BarField`

## Documentation

See the [OSS Specification](https://oss-spec.org) for data source configuration details.

## License

Apache-2.0
