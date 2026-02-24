// Types
export type {
  Bar,
  Position,
  Portfolio,
  Trade,
  EquityPoint,
  BacktestMetrics,
  BacktestResult,
  BacktestOptions,
  TickTrace,
  PendingOrder,
} from './types.js';

// Engine
export { BacktestEngine } from './engine.js';

// Indicators
export {
  sma,
  ema,
  rsi,
  macd,
  bbands,
  atr,
  volumeSma,
  obv,
  stochastic,
  adx,
  vwap,
} from './indicators.js';

// Expression evaluator
export { evaluateExpression } from './expression-eval.js';
export type { EvalContext } from './expression-eval.js';

// Metrics
export { calculateMetrics, sharpeRatio, maxDrawdown, winRate, profitFactor } from './metrics.js';

// Data loaders
export { parseCsv, parseJson, generateSampleData } from './data.js';

// Report formatters
export { formatTextReport, formatJsonReport } from './report.js';
