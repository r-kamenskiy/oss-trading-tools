/** OHLCV bar data */
export interface Bar {
  /** ISO 8601 timestamp */
  timestamp: string;
  /** Opening price */
  open: number;
  /** Highest price */
  high: number;
  /** Lowest price */
  low: number;
  /** Closing price */
  close: number;
  /** Trading volume */
  volume: number;
}

/** A position in the portfolio */
export interface Position {
  /** Asset identifier */
  asset: string;
  /** Position direction */
  direction: 'long' | 'short';
  /** Position size in base units */
  size: number;
  /** Average entry price */
  entryPrice: number;
  /** Timestamp when position was first opened */
  entryTimestamp: string;
  /** Current market price */
  currentPrice: number;
  /** Unrealized profit/loss in quote currency */
  unrealizedPnl: number;
  /** Unrealized profit/loss as percentage */
  unrealizedPnlPercent: number;
}

/** Portfolio state */
export interface Portfolio {
  /** Available cash */
  cash: number;
  /** Open positions indexed by asset */
  positions: Map<string, Position>;
  /** Total portfolio value (cash + positions) */
  totalValue: number;
  /** Peak portfolio value for drawdown calculation */
  peakValue: number;
  /** Current drawdown as percentage (negative) */
  drawdown: number;
  /** Maximum drawdown encountered (negative) */
  maxDrawdown: number;
}

/** A completed trade record */
export interface Trade {
  /** Unique trade identifier */
  id: number;
  /** Asset traded */
  asset: string;
  /** Trade direction */
  direction: 'long' | 'short';
  /** Entry price */
  entryPrice: number;
  /** Entry timestamp */
  entryTimestamp: string;
  /** Exit price */
  exitPrice: number;
  /** Exit timestamp */
  exitTimestamp: string;
  /** Position size */
  size: number;
  /** Realized profit/loss */
  pnl: number;
  /** Realized profit/loss as percentage */
  pnlPercent: number;
  /** Number of bars the position was held */
  holdingBars: number;
  /** Rule ID that triggered the trade */
  ruleId: string;
}

/** Equity curve point */
export interface EquityPoint {
  /** ISO 8601 timestamp */
  timestamp: string;
  /** Bar index */
  bar: number;
  /** Total portfolio value */
  portfolioValue: number;
  /** Cash component */
  cash: number;
  /** Position value component */
  positionValue: number;
  /** Current drawdown as percentage */
  drawdown: number;
}

/** Backtest performance metrics */
export interface BacktestMetrics {
  /** Total return as percentage */
  totalReturn: number;
  /** Total return in absolute terms */
  totalReturnAbsolute: number;
  /** Annualized Sharpe ratio (assuming 252 trading days) */
  sharpeRatio: number;
  /** Maximum drawdown as percentage (negative) */
  maxDrawdown: number;
  /** Maximum drawdown duration in bars */
  maxDrawdownDuration: number;
  /** Win rate as percentage */
  winRate: number;
  /** Profit factor (gross profit / gross loss) */
  profitFactor: number;
  /** Total number of completed trades */
  totalTrades: number;
  /** Average trade return as percentage */
  avgTradeReturn: number;
  /** Average winning trade return as percentage */
  avgWin: number;
  /** Average losing trade return as percentage */
  avgLoss: number;
  /** Largest single winning trade as percentage */
  largestWin: number;
  /** Largest single losing trade as percentage */
  largestLoss: number;
  /** Average holding period in bars */
  avgHoldingPeriod: number;
  /** Exposure time as percentage of total bars with open position */
  exposureTime: number;
}

/** Backtest result */
export interface BacktestResult {
  /** Strategy name */
  strategy: string;
  /** Backtest period */
  period: { start: string; end: string };
  /** Initial capital */
  initialCapital: number;
  /** Final portfolio value */
  finalValue: number;
  /** Performance metrics */
  metrics: BacktestMetrics;
  /** Equity curve data points */
  equityCurve: EquityPoint[];
  /** Completed trade records */
  trades: Trade[];
  /** Total number of bars processed */
  totalBars: number;
}

/** Backtest configuration options */
export interface BacktestOptions {
  /** Initial capital (default: 10000) */
  initialCapital?: number;
  /** Commission per trade as percentage (default: 0.1%) */
  commission?: number;
  /** Slippage as percentage (default: 0.05%) */
  slippage?: number;
  /** Record detailed tick trace (slower but useful for debugging) */
  recordTrace?: boolean;
}

/** Tick trace entry for debugging */
export interface TickTrace {
  /** Tick sequence number */
  tickId: number;
  /** Bar index */
  bar: number;
  /** ISO 8601 timestamp */
  timestamp: string;
  /** Current phase */
  phase: string;
  /** Triggers that were evaluated */
  triggersEvaluated: string[];
  /** Triggers that fired */
  triggersFired: string[];
  /** Rules that were evaluated */
  rulesEvaluated: string[];
  /** Actions that were executed */
  actionsTaken: { ruleId: string; type: string; asset?: string; amount?: number }[];
  /** Portfolio value after tick */
  portfolioValue: number;
}

/** Pending order (for limit orders and stop/take-profit) */
export interface PendingOrder {
  /** Order type */
  type: 'stop_loss' | 'take_profit' | 'trailing_stop' | 'limit_buy' | 'limit_sell';
  /** Asset */
  asset: string;
  /** Trigger price */
  price: number;
  /** Trail distance for trailing stops */
  trailDistance?: number;
  /** Peak price for trailing stop tracking */
  peakPrice?: number;
  /** Rule that created this order */
  ruleId: string;
  /** Size (optional, for partial fills) */
  size?: number;
}
