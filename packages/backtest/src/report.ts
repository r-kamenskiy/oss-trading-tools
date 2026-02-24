import type { BacktestResult } from './types.js';

/**
 * Format a backtest result as a human-readable text report.
 *
 * @param result - The backtest result to format
 * @returns Formatted text report string
 */
export function formatTextReport(result: BacktestResult): string {
  const { metrics } = result;
  const lines: string[] = [];

  const divider = '\u2550'.repeat(47);
  const subDivider = '\u2500'.repeat(47);

  lines.push(divider);
  lines.push(`  Backtest Report: ${result.strategy}`);
  lines.push(divider);
  lines.push('');
  lines.push(`Period:           ${result.period.start} -> ${result.period.end}`);
  lines.push(`Bars:             ${result.totalBars}`);
  lines.push(`Initial Capital:  ${formatCurrency(result.initialCapital)}`);
  lines.push(`Final Value:      ${formatCurrency(result.finalValue)}`);
  lines.push('');

  lines.push(`--- Performance ${subDivider.slice(16)}`);
  lines.push(`Total Return:     ${formatPercent(metrics.totalReturn)}`);
  lines.push(`Sharpe Ratio:     ${metrics.sharpeRatio.toFixed(2)}`);
  lines.push(`Max Drawdown:     ${formatPercent(metrics.maxDrawdown)}`);
  lines.push(`Win Rate:         ${metrics.winRate.toFixed(1)}%`);
  lines.push(`Profit Factor:    ${formatProfitFactor(metrics.profitFactor)}`);
  lines.push('');

  lines.push(`--- Trades ${subDivider.slice(11)}`);
  lines.push(`Total Trades:     ${metrics.totalTrades}`);
  lines.push(`Avg Return:       ${formatPercent(metrics.avgTradeReturn)}`);
  lines.push(`Avg Win:          ${formatPercent(metrics.avgWin)}`);
  lines.push(`Avg Loss:         ${formatPercent(metrics.avgLoss)}`);
  lines.push(`Largest Win:      ${formatPercent(metrics.largestWin)}`);
  lines.push(`Largest Loss:     ${formatPercent(metrics.largestLoss)}`);
  lines.push(`Avg Holding:      ${metrics.avgHoldingPeriod.toFixed(1)} bars`);
  lines.push(`Exposure Time:    ${metrics.exposureTime.toFixed(1)}%`);

  return lines.join('\n');
}

/**
 * Format a backtest result as a JSON string.
 *
 * @param result - The backtest result to format
 * @returns Pretty-printed JSON string
 */
export function formatJsonReport(result: BacktestResult): string {
  return JSON.stringify(result, null, 2);
}

/**
 * Format a number as currency (USD).
 */
function formatCurrency(value: number): string {
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Format a number as a percentage with sign.
 */
function formatPercent(value: number): string {
  const sign = value >= 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

/**
 * Format profit factor, handling Infinity.
 */
function formatProfitFactor(value: number): string {
  if (!isFinite(value)) return 'Inf';
  return value.toFixed(2);
}
