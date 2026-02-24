import type { Trade, EquityPoint, BacktestMetrics } from './types.js';

/**
 * Calculate all backtest metrics from trades and equity curve.
 *
 * @param trades - Array of completed trades
 * @param equityCurve - Array of equity curve data points
 * @param initialCapital - Starting capital
 * @returns Complete set of backtest performance metrics
 */
export function calculateMetrics(
  trades: Trade[],
  equityCurve: EquityPoint[],
  initialCapital: number,
): BacktestMetrics {
  const finalValue =
    equityCurve.length > 0 ? equityCurve[equityCurve.length - 1]!.portfolioValue : initialCapital;

  const totalReturnAbsolute = finalValue - initialCapital;
  const totalReturn = initialCapital !== 0 ? (totalReturnAbsolute / initialCapital) * 100 : 0;

  // Calculate returns series for Sharpe ratio
  const returns: number[] = [];
  for (let i = 1; i < equityCurve.length; i++) {
    const prev = equityCurve[i - 1]!.portfolioValue;
    const curr = equityCurve[i]!.portfolioValue;
    if (prev !== 0) {
      returns.push((curr - prev) / prev);
    } else {
      returns.push(0);
    }
  }

  const sr = sharpeRatio(returns);
  const dd = maxDrawdown(equityCurve);
  const wr = winRate(trades);
  const pf = profitFactor(trades);

  // Trade statistics
  const winningTrades = trades.filter((t) => t.pnl > 0);
  const losingTrades = trades.filter((t) => t.pnl <= 0);

  const avgTradeReturn =
    trades.length > 0 ? trades.reduce((sum, t) => sum + t.pnlPercent, 0) / trades.length : 0;

  const avgWin =
    winningTrades.length > 0
      ? winningTrades.reduce((sum, t) => sum + t.pnlPercent, 0) / winningTrades.length
      : 0;

  const avgLoss =
    losingTrades.length > 0
      ? losingTrades.reduce((sum, t) => sum + t.pnlPercent, 0) / losingTrades.length
      : 0;

  const largestWin =
    winningTrades.length > 0 ? Math.max(...winningTrades.map((t) => t.pnlPercent)) : 0;

  const largestLoss =
    losingTrades.length > 0 ? Math.min(...losingTrades.map((t) => t.pnlPercent)) : 0;

  const avgHoldingPeriod =
    trades.length > 0 ? trades.reduce((sum, t) => sum + t.holdingBars, 0) / trades.length : 0;

  // Exposure time: percentage of bars with open positions
  // This is calculated as a rough estimate from trade holding bars vs total bars
  const totalBars = equityCurve.length;
  const totalBarsInTrades = trades.reduce((sum, t) => sum + t.holdingBars, 0);
  const exposureTime = totalBars > 0 ? (totalBarsInTrades / totalBars) * 100 : 0;

  return {
    totalReturn,
    totalReturnAbsolute,
    sharpeRatio: sr,
    maxDrawdown: dd.value,
    maxDrawdownDuration: dd.duration,
    winRate: wr,
    profitFactor: pf,
    totalTrades: trades.length,
    avgTradeReturn,
    avgWin,
    avgLoss,
    largestWin,
    largestLoss,
    avgHoldingPeriod,
    exposureTime,
  };
}

/**
 * Calculate annualized Sharpe ratio from periodic returns.
 * Assumes 252 trading days per year.
 *
 * @param returns - Array of periodic returns (decimals, not percentages)
 * @returns Annualized Sharpe ratio (0 if standard deviation is 0)
 */
export function sharpeRatio(returns: number[]): number {
  if (returns.length === 0) return 0;

  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / returns.length;
  const stdDev = Math.sqrt(variance);

  if (stdDev === 0) return 0;

  // Annualize: multiply by sqrt(252)
  return (mean / stdDev) * Math.sqrt(252);
}

/**
 * Calculate maximum drawdown from equity curve.
 *
 * @param equityCurve - Array of equity curve data points
 * @returns Object with drawdown value (negative percentage) and duration (in bars)
 */
export function maxDrawdown(equityCurve: EquityPoint[]): { value: number; duration: number } {
  if (equityCurve.length === 0) {
    return { value: 0, duration: 0 };
  }

  let peak = equityCurve[0]!.portfolioValue;
  let maxDD = 0;
  let maxDuration = 0;
  let currentDuration = 0;

  for (const point of equityCurve) {
    if (point.portfolioValue > peak) {
      peak = point.portfolioValue;
      currentDuration = 0;
    } else {
      currentDuration++;
    }

    const dd = peak !== 0 ? ((point.portfolioValue - peak) / peak) * 100 : 0;

    if (dd < maxDD) {
      maxDD = dd;
    }
    if (currentDuration > maxDuration) {
      maxDuration = currentDuration;
    }
  }

  return { value: maxDD, duration: maxDuration };
}

/**
 * Calculate win rate from completed trades.
 *
 * @param trades - Array of completed trades
 * @returns Win rate as percentage (0-100)
 */
export function winRate(trades: Trade[]): number {
  if (trades.length === 0) return 0;

  const wins = trades.filter((t) => t.pnl > 0).length;
  return (wins / trades.length) * 100;
}

/**
 * Calculate profit factor (gross profit / gross loss).
 * Returns Infinity if there are no losses, 0 if there are no profits.
 *
 * @param trades - Array of completed trades
 * @returns Profit factor (gross profit divided by gross loss)
 */
export function profitFactor(trades: Trade[]): number {
  if (trades.length === 0) return 0;

  const grossProfit = trades.filter((t) => t.pnl > 0).reduce((sum, t) => sum + t.pnl, 0);
  const grossLoss = Math.abs(trades.filter((t) => t.pnl <= 0).reduce((sum, t) => sum + t.pnl, 0));

  if (grossLoss === 0) {
    return grossProfit > 0 ? Infinity : 0;
  }

  return grossProfit / grossLoss;
}
