/**
 * Backtest result types and report configuration for the OSS dashboard package.
 *
 * @module types
 */

/** Complete backtest report containing all results and metadata. */
export interface BacktestReport {
  /** Strategy identification. */
  strategy: {
    name: string;
    version: string;
    hash?: string;
  };
  /** Backtest time period. */
  period: {
    start: string;
    end: string;
    bars: number;
  };
  /** Aggregated performance metrics. */
  performance: PerformanceMetrics;
  /** Individual trade records. */
  trades: Trade[];
  /** Equity curve data points. */
  equity: EquityPoint[];
  /** Drawdown series data points. */
  drawdown: DrawdownPoint[];
  /** Monthly return breakdown. */
  monthlyReturns: MonthlyReturn[];
}

/** Aggregated performance metrics for a backtest run. */
export interface PerformanceMetrics {
  /** Total return as a percentage. */
  totalReturn: number;
  /** Annualized return as a percentage. */
  annualizedReturn: number;
  /** Sharpe ratio (risk-adjusted return). */
  sharpeRatio: number;
  /** Sortino ratio (downside risk-adjusted return). */
  sortinoRatio: number;
  /** Maximum drawdown as a percentage (negative). */
  maxDrawdown: number;
  /** Maximum drawdown duration in bars. */
  maxDrawdownDuration: number;
  /** Win rate as a percentage. */
  winRate: number;
  /** Profit factor (gross profit / gross loss). */
  profitFactor: number;
  /** Total number of trades. */
  totalTrades: number;
  /** Average winning trade P&L. */
  avgWin: number;
  /** Average losing trade P&L. */
  avgLoss: number;
  /** Largest single winning trade. */
  largestWin: number;
  /** Largest single losing trade. */
  largestLoss: number;
  /** Average holding period in bars. */
  avgHoldingPeriod: number;
  /** Calmar ratio (annualized return / max drawdown). */
  calmarRatio: number;
  /** Expectancy per trade. */
  expectancy: number;
}

/** Individual trade record. */
export interface Trade {
  /** Trade sequence number. */
  id: number;
  /** Trade direction. */
  direction: 'long' | 'short';
  /** Entry timestamp (ISO 8601). */
  entryTime: string;
  /** Entry price. */
  entryPrice: number;
  /** Exit timestamp (ISO 8601). */
  exitTime: string;
  /** Exit price. */
  exitPrice: number;
  /** Position size. */
  size: number;
  /** Absolute P&L. */
  pnl: number;
  /** P&L as a percentage. */
  pnlPercent: number;
  /** Fees paid. */
  fees: number;
  /** Reason for exit. */
  exitReason: string;
}

/** Single data point on the equity curve. */
export interface EquityPoint {
  /** Timestamp (ISO 8601). */
  timestamp: string;
  /** Portfolio equity value. */
  equity: number;
  /** Benchmark value for comparison. */
  benchmark?: number;
}

/** Single data point on the drawdown curve. */
export interface DrawdownPoint {
  /** Timestamp (ISO 8601). */
  timestamp: string;
  /** Drawdown as a negative percentage from peak. */
  drawdown: number;
}

/** Monthly return entry. */
export interface MonthlyReturn {
  /** Calendar year. */
  year: number;
  /** Calendar month (1-12). */
  month: number;
  /** Return as a percentage. */
  return: number;
}

/** Options for report generation. */
export interface ReportOptions {
  /** Output format. */
  format: 'markdown' | 'html' | 'json';
  /** Whether to include the full trade list. */
  includeTradeList?: boolean;
  /** Whether to include the monthly returns heatmap. */
  includeMonthlyHeatmap?: boolean;
  /** Whether to include the equity curve visualization. */
  includeEquityCurve?: boolean;
  /** Custom report title. */
  title?: string;
}
