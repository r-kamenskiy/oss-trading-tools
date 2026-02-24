# @oss-schema/backtest

Reference backtester for OSS strategy documents. Implements the 6-phase tick cycle with a full OHLCV simulation engine, built-in indicators, expression evaluation, performance metrics, and report generation.

## Installation

```bash
npm install @oss-schema/backtest
```

## Usage

```ts
import { BacktestEngine, calculateMetrics, formatTextReport } from '@oss-schema/backtest';
import { parse } from 'yaml';
import { readFileSync } from 'node:fs';

const doc = parse(readFileSync('strategy.oss.yaml', 'utf-8'));
const engine = new BacktestEngine(doc, {
  initialCapital: 10000,
  fees: { maker: 0.001, taker: 0.001 },
});

const result = engine.run();
const metrics = calculateMetrics(result.trades, result.equity);

console.log(formatTextReport(result));
console.log('Sharpe:', metrics.sharpe);
console.log('Max Drawdown:', metrics.maxDrawdown);
```

## API Overview

### Engine

- **`BacktestEngine`** -- Main backtest runner. Accepts an OSS document and options, then simulates bar-by-bar execution through the 6-phase tick cycle.

### Metrics

- **`calculateMetrics(trades, equity)`** -- Compute all performance metrics from trade and equity data.
- **`sharpeRatio(returns)`** -- Annualized Sharpe ratio.
- **`maxDrawdown(equity)`** -- Maximum peak-to-trough drawdown.
- **`winRate(trades)`** -- Percentage of winning trades.
- **`profitFactor(trades)`** -- Ratio of gross profit to gross loss.

### Indicators

Built-in indicator functions: `sma`, `ema`, `rsi`, `macd`, `bbands`, `atr`, `volumeSma`, `obv`, `stochastic`, `adx`, `vwap`

### Expression Evaluator

- **`evaluateExpression(expr, context)`** -- Evaluate OSS expressions against bar data and indicator values.

### Data Loaders

- **`parseCsv(content)`** / **`parseJson(content)`** -- Parse market data from CSV or JSON strings.
- **`generateSampleData(options)`** -- Generate synthetic OHLCV data for testing.

### Report Formatters

- **`formatTextReport(result)`** -- Human-readable text report.
- **`formatJsonReport(result)`** -- Machine-readable JSON report.

### Types

`Bar`, `Position`, `Portfolio`, `Trade`, `EquityPoint`, `BacktestMetrics`, `BacktestResult`, `BacktestOptions`, `TickTrace`, `PendingOrder`, `EvalContext`

## Documentation

See the [OSS Specification](https://oss-spec.org) for the execution model and strategy semantics.

## License

Apache-2.0
