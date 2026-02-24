/**
 * Core types for the OSS reference runtime.
 *
 * @module types
 */

/** OHLCV bar data representing a single candlestick/time period. */
export interface Bar {
  /** Unix timestamp in milliseconds */
  timestamp: number;
  /** Opening price */
  open: number;
  /** Highest price in the period */
  high: number;
  /** Lowest price in the period */
  low: number;
  /** Closing price */
  close: number;
  /** Trading volume */
  volume: number;
}

/** Runtime configuration options. */
export interface RuntimeConfig {
  /** Execution mode */
  mode: 'paper' | 'backtest';
  /** Initial capital in quote currency */
  initialCapital: number;
  /** Per-trade commission rate (e.g., 0.001 = 0.1%). Default: 0.001 */
  commission?: number;
  /** Slippage rate (e.g., 0.0005 = 0.05%). Default: 0 */
  slippage?: number;
  /** Maximum bars to process per run (safety limit). Default: 100000 */
  maxBarsPerRun?: number;
}

/** A position in the portfolio. */
export interface Position {
  /** Asset identifier */
  asset: string;
  /** Position direction */
  direction: 'long' | 'short';
  /** Position size in base units */
  size: number;
  /** Average entry price */
  entryPrice: number;
  /** Timestamp when position was opened */
  entryTimestamp: number;
  /** Current market price */
  currentPrice: number;
  /** Stop-loss price, if set */
  stopLoss?: number;
  /** Take-profit price, if set */
  takeProfit?: number;
  /** Trailing stop configuration, if set */
  trailingStop?: {
    /** Trail distance as a fraction (e.g. 0.02 = 2%) */
    distance: number;
    /** Peak price since position opened (used for trailing calculation) */
    peakPrice: number;
  };
}

/** A completed trade record. */
export interface Trade {
  /** Unique trade identifier */
  id: string;
  /** Asset traded */
  asset: string;
  /** Trade direction */
  direction: 'long' | 'short';
  /** Entry price */
  entryPrice: number;
  /** Exit price */
  exitPrice: number;
  /** Entry timestamp */
  entryTime: number;
  /** Exit timestamp */
  exitTime: number;
  /** Position size in base units */
  size: number;
  /** Realized profit/loss in quote currency */
  pnl: number;
  /** Realized profit/loss as a percentage */
  pnlPercent: number;
  /** Total commission paid for this trade (entry + exit) */
  commission: number;
  /** Reason for exit (rule ID, stop_loss, take_profit, trailing_stop, etc.) */
  reason: string;
}

/** Event emitted by the runtime during execution. */
export interface RuntimeEvent {
  /** Event type */
  type:
    | 'trade_open'
    | 'trade_close'
    | 'order_placed'
    | 'order_filled'
    | 'order_cancelled'
    | 'alert'
    | 'state_change'
    | 'error'
    | 'tick';
  /** Timestamp of the event */
  timestamp: number;
  /** Event-specific data */
  data: Record<string, unknown>;
}

/** Portfolio state at a given point in time. */
export interface PortfolioState {
  /** Available cash in quote currency */
  cash: number;
  /** Open positions indexed by asset */
  positions: Map<string, Position>;
  /** Total portfolio value (cash + positions mark-to-market) */
  totalValue: number;
  /** Peak portfolio value since inception */
  peakValue: number;
  /** Current drawdown as a fraction (e.g. 0.05 = 5%) */
  drawdown: number;
}

/** Runtime state (variables, lifecycle, tick counter). */
export interface RuntimeState {
  /** User-defined variables set by set_variable actions */
  variables: Record<string, unknown>;
  /** Current lifecycle state (if strategy uses a statechart) */
  lifecycleState?: string;
  /** Number of ticks/bars processed */
  tickCount: number;
}

/** Abstract data feed interface. */
export interface DataFeed {
  /** Consume and return the next bar, or null if exhausted. */
  nextBar(): Bar | null;
  /** Peek at the next bar without consuming it. */
  peek(): Bar | null;
  /** Reset the feed to the beginning. */
  reset(): void;
}

/** Result of a complete strategy run. */
export interface RunResult {
  /** All completed trades */
  trades: Trade[];
  /** All events emitted during the run */
  events: RuntimeEvent[];
  /** Final portfolio state */
  finalPortfolio: PortfolioState;
  /** Final runtime state */
  finalState: RuntimeState;
  /** Number of bars processed */
  barsProcessed: number;
}

/** A pending order waiting to be filled. */
export interface PendingOrder {
  /** Unique order ID */
  id: string;
  /** Order type */
  type: 'limit_buy' | 'limit_sell' | 'stop_loss' | 'take_profit';
  /** Asset */
  asset: string;
  /** Trigger price */
  price: number;
  /** Order size in base units (optional for stop/TP which close full position) */
  size?: number;
  /** Rule that created this order */
  ruleId: string;
  /** Timestamp when order was placed */
  placedAt: number;
}
