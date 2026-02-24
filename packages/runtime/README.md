# @oss-schema/runtime

Reference runtime for executing Open Strategy Schema (OSS) strategy documents. Implements the 6-phase tick execution model with a built-in paper broker, indicator library, and expression evaluator.

## Installation

```bash
npm install @oss-schema/runtime
```

## Usage

```ts
import { Runtime, ArrayDataFeed } from '@oss-schema/runtime';
import { parse } from 'yaml';
import { readFileSync } from 'node:fs';

const doc = parse(readFileSync('strategy.oss.yaml', 'utf-8'));
const bars = [
  { timestamp: 1700000000000, open: 100, high: 105, low: 98, close: 103, volume: 1000 },
  { timestamp: 1700003600000, open: 103, high: 110, low: 101, close: 108, volume: 1200 },
];

const feed = new ArrayDataFeed(bars);
const runtime = new Runtime(doc, feed, { initialCapital: 10000 });
const result = runtime.run();

console.log(result.trades);
console.log(result.portfolioState);
```

## API Overview

### Classes

- **`Runtime`** -- Main execution engine. Accepts an OSS document, a data feed, and an optional config. Call `run()` to execute the strategy across all bars.
- **`ArrayDataFeed`** -- In-memory data feed from an array of `Bar` objects.
- **`PaperBroker`** -- Simulated broker for order execution, fill simulation, and position tracking.

### Indicators

Built-in indicator functions available for expression evaluation:

`sma`, `ema`, `rsi`, `macd`, `bbands`, `atr`, `volumeSma`, `obv`, `stochastic`, `adx`, `vwap`

### Expression Evaluator

- **`evaluateExpression(expr, context)`** -- Evaluates an OSS expression string against a given `EvalContext` containing bar data, indicator values, position state, and parameters.

### Types

`Bar`, `RuntimeConfig`, `Position`, `Trade`, `RuntimeEvent`, `PortfolioState`, `RuntimeState`, `DataFeed`, `RunResult`, `PendingOrder`, `BrokerConfig`, `EvalContext`

## Execution Model

The runtime processes each bar through a 6-phase tick cycle:

1. **Data** -- Fetch and align the current bar
2. **Indicators** -- Compute all declared indicator values
3. **Triggers** -- Evaluate which triggers fire on this tick
4. **Conditions** -- Evaluate rule conditions for fired triggers
5. **Actions** -- Execute actions for rules whose conditions are met
6. **Reconcile** -- Update portfolio state, check risk limits, process fills

## Documentation

See the [OSS Specification](https://oss-spec.org) for the full standard and runtime semantics.

## License

Apache-2.0
