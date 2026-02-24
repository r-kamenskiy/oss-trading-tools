// Types
export type {
  Bar,
  RuntimeConfig,
  Position,
  Trade,
  RuntimeEvent,
  PortfolioState,
  RuntimeState,
  DataFeed,
  RunResult,
  PendingOrder,
} from './types.js';

// Data feeds
export { ArrayDataFeed } from './data-feed.js';

// Broker
export { PaperBroker } from './broker.js';
export type { BrokerConfig } from './broker.js';

// Engine
export { Runtime } from './engine.js';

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
export { evaluateExpression } from './evaluator.js';
export type { EvalContext } from './evaluator.js';
