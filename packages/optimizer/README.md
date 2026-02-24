# @oss-schema/optimizer

Parameter optimization and strategy analysis for OSS documents. Provides grid search, random search, sensitivity analysis, strategy complexity analysis, and automated recommendation generation.

## Installation

```bash
npm install @oss-schema/optimizer
```

## Usage

```ts
import {
  gridSearch,
  randomSearch,
  analyzeStrategy,
  generateRecommendations,
  sensitivityAnalysis,
} from '@oss-schema/optimizer';

// Analyze a strategy document
const analysis = analyzeStrategy(myDocument);
console.log('Complexity:', analysis.complexity);

// Generate improvement recommendations
const recs = generateRecommendations(myDocument);
recs.forEach(r => console.log(`[${r.priority}] ${r.type}: ${r.message}`));

// Grid search over parameter ranges
const result = await gridSearch(
  myDocument,
  [
    { name: 'rsi_period', min: 10, max: 20, step: 2, type: 'integer' },
    { name: 'sma_period', min: 50, max: 200, step: 50, type: 'integer' },
  ],
  async (doc, params) => {
    const backtest = runBacktest(doc, params);
    return { score: backtest.sharpe, metrics: backtest };
  },
);
console.log('Best params:', result.bestParams);

// Sensitivity analysis
const sensitivity = await sensitivityAnalysis(
  myDocument,
  [{ name: 'rsi_period', min: 5, max: 30, step: 1, type: 'integer' }],
  evaluator,
);
```

## API Overview

### Optimization

- **`gridSearch(doc, params, evaluator, options?)`** -- Exhaustive search over a parameter grid. Returns the best parameter combination and all evaluated results.
- **`randomSearch(doc, params, evaluator, options?)`** -- Random sampling from parameter ranges. Useful when the search space is too large for exhaustive grid search.

### Analysis

- **`analyzeStrategy(doc)`** -- Static analysis of a strategy document. Returns complexity score, rule count, indicator usage, and structural observations.
- **`generateRecommendations(doc)`** -- Generate prioritized improvement recommendations (risk management, indicator usage, parameter tuning).
- **`sensitivityAnalysis(doc, params, evaluator)`** -- Measure how sensitive a strategy's performance is to each parameter individually.

### Types

`ParamRange`, `EvalResult`, `OptimizationResult`, `Evaluator`, `Complexity`, `StrategyAnalysis`, `RecommendationPriority`, `RecommendationType`, `Recommendation`, `SensitivityResult`, `GridSearchOptions`, `RandomSearchOptions`, `BacktestResult`

## Documentation

See the [OSS Specification](https://oss-spec.org) for parameter definitions and strategy structure.

## License

Apache-2.0
