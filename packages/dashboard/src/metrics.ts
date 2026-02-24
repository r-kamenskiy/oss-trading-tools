/**
 * Performance metric calculation functions.
 *
 * @module metrics
 */

import type {
  Trade,
  EquityPoint,
  PerformanceMetrics,
  MonthlyReturn,
  DrawdownPoint,
} from './types.js';

/**
 * Calculate all performance metrics from trades and equity curve.
 *
 * @param trades - Array of completed trades
 * @param equity - Equity curve data points
 * @param initialCapital - Starting capital amount
 * @returns Complete performance metrics
 */
export function calculateMetrics(
  trades: Trade[],
  equity: EquityPoint[],
  initialCapital: number,
): PerformanceMetrics {
  if (trades.length === 0) {
    return {
      totalReturn: 0,
      annualizedReturn: 0,
      sharpeRatio: 0,
      sortinoRatio: 0,
      maxDrawdown: 0,
      maxDrawdownDuration: 0,
      winRate: 0,
      profitFactor: 0,
      totalTrades: 0,
      avgWin: 0,
      avgLoss: 0,
      largestWin: 0,
      largestLoss: 0,
      avgHoldingPeriod: 0,
      calmarRatio: 0,
      expectancy: 0,
    };
  }

  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl < 0);

  const grossProfit = wins.reduce((sum, t) => sum + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((sum, t) => sum + t.pnl, 0));

  const finalEquity = equity.length > 0 ? equity[equity.length - 1]!.equity : initialCapital;
  const totalReturn = ((finalEquity - initialCapital) / initialCapital) * 100;

  // Calculate annualized return
  const annualizedReturn = calculateAnnualizedReturn(equity, totalReturn);

  // Calculate daily returns from equity curve for Sharpe/Sortino
  const dailyReturns = calculateDailyReturns(equity);

  const sharpeRatio = calculateSharpe(dailyReturns);
  const sortinoRatio = calculateSortino(dailyReturns);

  // Drawdown calculation
  const drawdownSeries = calculateDrawdown(equity);
  const maxDrawdown =
    drawdownSeries.length > 0 ? Math.min(...drawdownSeries.map((d) => d.drawdown)) : 0;
  const maxDrawdownDuration = calculateMaxDrawdownDuration(drawdownSeries);

  const winRate = trades.length > 0 ? (wins.length / trades.length) * 100 : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;

  const avgWin = wins.length > 0 ? grossProfit / wins.length : 0;
  const avgLoss = losses.length > 0 ? -grossLoss / losses.length : 0;

  const largestWin = wins.length > 0 ? Math.max(...wins.map((t) => t.pnl)) : 0;
  const largestLoss = losses.length > 0 ? Math.min(...losses.map((t) => t.pnl)) : 0;

  const totalPnl = trades.reduce((sum, t) => sum + t.pnl, 0);
  const expectancy = totalPnl / trades.length;

  // Average holding period: approximate using entry/exit timestamps
  const avgHoldingPeriod = calculateAvgHoldingPeriod(trades);

  const calmarRatio = calculateCalmar(annualizedReturn, maxDrawdown);

  return {
    totalReturn,
    annualizedReturn,
    sharpeRatio,
    sortinoRatio,
    maxDrawdown,
    maxDrawdownDuration,
    winRate,
    profitFactor,
    totalTrades: trades.length,
    avgWin,
    avgLoss,
    largestWin,
    largestLoss,
    avgHoldingPeriod,
    calmarRatio,
    expectancy,
  };
}

/**
 * Calculate monthly returns from equity curve.
 *
 * @param equity - Equity curve data points
 * @returns Array of monthly return entries
 */
export function calculateMonthlyReturns(equity: EquityPoint[]): MonthlyReturn[] {
  if (equity.length < 2) {
    return [];
  }

  const monthlyMap = new Map<string, { startEquity: number; endEquity: number }>();

  for (const point of equity) {
    const date = new Date(point.timestamp);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const key = `${year}-${month}`;

    const existing = monthlyMap.get(key);
    if (!existing) {
      monthlyMap.set(key, {
        startEquity: point.equity,
        endEquity: point.equity,
      });
    } else {
      existing.endEquity = point.equity;
    }
  }

  const results: MonthlyReturn[] = [];
  for (const [key, data] of monthlyMap) {
    const [yearStr, monthStr] = key.split('-');
    const returnPct =
      data.startEquity !== 0 ? ((data.endEquity - data.startEquity) / data.startEquity) * 100 : 0;
    results.push({
      year: Number(yearStr),
      month: Number(monthStr),
      return: returnPct,
    });
  }

  results.sort((a, b) => a.year - b.year || a.month - b.month);
  return results;
}

/**
 * Calculate drawdown series from equity curve.
 *
 * @param equity - Equity curve data points
 * @returns Array of drawdown data points
 */
export function calculateDrawdown(equity: EquityPoint[]): DrawdownPoint[] {
  if (equity.length === 0) {
    return [];
  }

  let peak = equity[0]!.equity;
  const drawdowns: DrawdownPoint[] = [];

  for (const point of equity) {
    if (point.equity > peak) {
      peak = point.equity;
    }
    const drawdown = peak > 0 ? ((point.equity - peak) / peak) * 100 : 0;
    drawdowns.push({
      timestamp: point.timestamp,
      drawdown,
    });
  }

  return drawdowns;
}

/**
 * Calculate Sharpe ratio from a series of periodic returns.
 *
 * @param returns - Array of periodic return values (as decimals, e.g. 0.01 for 1%)
 * @param riskFreeRate - Risk-free rate per period (default 0)
 * @returns Sharpe ratio (annualized assuming 252 trading days)
 */
export function calculateSharpe(returns: number[], riskFreeRate = 0): number {
  if (returns.length < 2) {
    return 0;
  }

  const excessReturns = returns.map((r) => r - riskFreeRate);
  const mean = excessReturns.reduce((s, r) => s + r, 0) / excessReturns.length;
  const variance =
    excessReturns.reduce((s, r) => s + (r - mean) ** 2, 0) / (excessReturns.length - 1);
  const stdDev = Math.sqrt(variance);

  if (stdDev === 0) {
    return 0;
  }

  // Annualize: multiply by sqrt(252)
  return (mean / stdDev) * Math.sqrt(252);
}

/**
 * Calculate Sortino ratio from a series of periodic returns.
 *
 * @param returns - Array of periodic return values (as decimals)
 * @param riskFreeRate - Risk-free rate per period (default 0)
 * @returns Sortino ratio (annualized assuming 252 trading days)
 */
export function calculateSortino(returns: number[], riskFreeRate = 0): number {
  if (returns.length < 2) {
    return 0;
  }

  const excessReturns = returns.map((r) => r - riskFreeRate);
  const mean = excessReturns.reduce((s, r) => s + r, 0) / excessReturns.length;

  // Downside deviation: only negative returns
  const downsideReturns = excessReturns.filter((r) => r < 0);
  if (downsideReturns.length === 0) {
    return mean > 0 ? Infinity : 0;
  }

  const downsideVariance = downsideReturns.reduce((s, r) => s + r ** 2, 0) / excessReturns.length;
  const downsideDeviation = Math.sqrt(downsideVariance);

  if (downsideDeviation === 0) {
    return 0;
  }

  // Annualize
  return (mean / downsideDeviation) * Math.sqrt(252);
}

/**
 * Calculate Calmar ratio.
 *
 * @param annualizedReturn - Annualized return as a percentage
 * @param maxDrawdown - Maximum drawdown as a negative percentage
 * @returns Calmar ratio
 */
export function calculateCalmar(annualizedReturn: number, maxDrawdown: number): number {
  if (maxDrawdown === 0) {
    return annualizedReturn > 0 ? Infinity : 0;
  }
  // maxDrawdown is negative, so we use absolute value
  return annualizedReturn / Math.abs(maxDrawdown);
}

/**
 * Calculate daily returns from equity curve.
 */
function calculateDailyReturns(equity: EquityPoint[]): number[] {
  if (equity.length < 2) {
    return [];
  }

  const returns: number[] = [];
  for (let i = 1; i < equity.length; i++) {
    const prev = equity[i - 1]!.equity;
    const curr = equity[i]!.equity;
    if (prev !== 0) {
      returns.push((curr - prev) / prev);
    }
  }
  return returns;
}

/**
 * Calculate annualized return from equity curve.
 */
function calculateAnnualizedReturn(equity: EquityPoint[], totalReturn: number): number {
  if (equity.length < 2) {
    return 0;
  }

  const startDate = new Date(equity[0]!.timestamp);
  const endDate = new Date(equity[equity.length - 1]!.timestamp);
  const daysDiff = (endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24);

  if (daysDiff <= 0) {
    return 0;
  }

  const years = daysDiff / 365.25;
  if (years === 0) {
    return 0;
  }

  const totalReturnDecimal = totalReturn / 100;
  // Annualized return: (1 + total_return)^(1/years) - 1
  const annualized = (Math.pow(1 + totalReturnDecimal, 1 / years) - 1) * 100;
  return annualized;
}

/**
 * Calculate average holding period in bars (using date difference as proxy).
 */
function calculateAvgHoldingPeriod(trades: Trade[]): number {
  if (trades.length === 0) {
    return 0;
  }

  let totalBars = 0;
  for (const trade of trades) {
    const entryDate = new Date(trade.entryTime);
    const exitDate = new Date(trade.exitTime);
    // Use days as a proxy for bars
    const days = (exitDate.getTime() - entryDate.getTime()) / (1000 * 60 * 60 * 24);
    totalBars += Math.max(1, Math.round(days));
  }
  return totalBars / trades.length;
}

/**
 * Calculate the maximum drawdown duration in bars.
 */
function calculateMaxDrawdownDuration(drawdowns: DrawdownPoint[]): number {
  if (drawdowns.length === 0) {
    return 0;
  }

  let maxDuration = 0;
  let currentDuration = 0;

  for (const point of drawdowns) {
    if (point.drawdown < 0) {
      currentDuration++;
      if (currentDuration > maxDuration) {
        maxDuration = currentDuration;
      }
    } else {
      currentDuration = 0;
    }
  }

  return maxDuration;
}
