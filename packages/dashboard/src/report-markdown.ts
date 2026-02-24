/**
 * Markdown report generation for backtest results.
 *
 * @module report-markdown
 */

import type { BacktestReport, ReportOptions, MonthlyReturn, Trade } from './types.js';

/** Month name abbreviations for heatmap headers. */
const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Generate a Markdown-formatted backtest report.
 *
 * @param report - Complete backtest report data
 * @param options - Optional report configuration
 * @returns Markdown string
 */
export function generateMarkdownReport(
  report: BacktestReport,
  options?: Partial<ReportOptions>,
): string {
  const opts: ReportOptions = {
    format: 'markdown',
    includeTradeList: false,
    includeMonthlyHeatmap: true,
    includeEquityCurve: true,
    title: `${report.strategy.name} — Backtest Report`,
    ...options,
  };

  const sections: string[] = [];

  // Title
  sections.push(`# ${opts.title}`);
  sections.push('');

  // Strategy info
  sections.push(buildStrategyInfoSection(report));

  // Period info
  sections.push(buildPeriodSection(report));

  // Summary metrics table
  sections.push(buildMetricsSection(report));

  // Equity curve sparkline
  if (opts.includeEquityCurve && report.equity.length > 0) {
    sections.push(buildEquityCurveSection(report));
  }

  // Monthly returns heatmap
  if (opts.includeMonthlyHeatmap && report.monthlyReturns.length > 0) {
    sections.push(buildMonthlyHeatmapSection(report.monthlyReturns));
  }

  // Trade list
  if (opts.includeTradeList && report.trades.length > 0) {
    sections.push(buildTradeListSection(report.trades));
  }

  return sections.join('\n');
}

/**
 * Build the strategy information section.
 */
function buildStrategyInfoSection(report: BacktestReport): string {
  const lines: string[] = [];
  lines.push('## Strategy');
  lines.push('');
  lines.push(`| Field | Value |`);
  lines.push(`| --- | --- |`);
  lines.push(`| Name | ${report.strategy.name} |`);
  lines.push(`| Version | ${report.strategy.version} |`);
  if (report.strategy.hash) {
    lines.push(`| Hash | \`${report.strategy.hash}\` |`);
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * Build the backtest period section.
 */
function buildPeriodSection(report: BacktestReport): string {
  const lines: string[] = [];
  lines.push('## Period');
  lines.push('');
  lines.push(`| Field | Value |`);
  lines.push(`| --- | --- |`);
  lines.push(`| Start | ${report.period.start} |`);
  lines.push(`| End | ${report.period.end} |`);
  lines.push(`| Bars | ${report.period.bars.toLocaleString()} |`);
  lines.push('');
  return lines.join('\n');
}

/**
 * Build the performance metrics table section.
 */
function buildMetricsSection(report: BacktestReport): string {
  const p = report.performance;
  const lines: string[] = [];
  lines.push('## Performance Summary');
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('| --- | --- |');
  lines.push(`| Total Return | ${formatPercent(p.totalReturn)} |`);
  lines.push(`| Annualized Return | ${formatPercent(p.annualizedReturn)} |`);
  lines.push(`| Sharpe Ratio | ${formatDecimal(p.sharpeRatio)} |`);
  lines.push(`| Sortino Ratio | ${formatDecimal(p.sortinoRatio)} |`);
  lines.push(`| Calmar Ratio | ${formatDecimal(p.calmarRatio)} |`);
  lines.push(`| Max Drawdown | ${formatPercent(p.maxDrawdown)} |`);
  lines.push(`| Max DD Duration | ${p.maxDrawdownDuration} bars |`);
  lines.push(`| Win Rate | ${formatPercent(p.winRate)} |`);
  lines.push(`| Profit Factor | ${formatDecimal(p.profitFactor)} |`);
  lines.push(`| Total Trades | ${p.totalTrades} |`);
  lines.push(`| Avg Win | ${formatCurrency(p.avgWin)} |`);
  lines.push(`| Avg Loss | ${formatCurrency(p.avgLoss)} |`);
  lines.push(`| Largest Win | ${formatCurrency(p.largestWin)} |`);
  lines.push(`| Largest Loss | ${formatCurrency(p.largestLoss)} |`);
  lines.push(`| Avg Holding Period | ${formatDecimal(p.avgHoldingPeriod)} bars |`);
  lines.push(`| Expectancy | ${formatCurrency(p.expectancy)} |`);
  lines.push('');
  return lines.join('\n');
}

/**
 * Build the equity curve section with a text-based sparkline.
 */
function buildEquityCurveSection(report: BacktestReport): string {
  const lines: string[] = [];
  lines.push('## Equity Curve');
  lines.push('');
  const equityValues = report.equity.map((e) => e.equity);
  const startVal = equityValues[0]!;
  const endVal = equityValues[equityValues.length - 1]!;
  lines.push(`Start: ${formatCurrency(startVal)} | End: ${formatCurrency(endVal)}`);
  lines.push('');
  // Build a simple text-based mini-chart using block characters
  const chart = buildTextChart(equityValues, 60, 10);
  lines.push('```');
  lines.push(chart);
  lines.push('```');
  lines.push('');
  return lines.join('\n');
}

/**
 * Build the monthly returns heatmap section.
 *
 * Produces an ASCII table with year rows and month columns.
 */
function buildMonthlyHeatmapSection(monthlyReturns: MonthlyReturn[]): string {
  const lines: string[] = [];
  lines.push('## Monthly Returns');
  lines.push('');

  // Group by year
  const yearMap = new Map<number, Map<number, number>>();
  for (const mr of monthlyReturns) {
    let monthMap = yearMap.get(mr.year);
    if (!monthMap) {
      monthMap = new Map<number, number>();
      yearMap.set(mr.year, monthMap);
    }
    monthMap.set(mr.month, mr.return);
  }

  const years = [...yearMap.keys()].sort((a, b) => a - b);

  // Header row
  const header = `| Year | ${MONTH_NAMES.join(' | ')} | Total |`;
  const separator = `| --- | ${MONTH_NAMES.map(() => '---').join(' | ')} | --- |`;
  lines.push(header);
  lines.push(separator);

  // Data rows
  for (const year of years) {
    const monthMap = yearMap.get(year)!;
    let yearTotal = 0;
    const cells: string[] = [];

    for (let m = 1; m <= 12; m++) {
      const val = monthMap.get(m);
      if (val !== undefined) {
        cells.push(formatSignedPercent(val));
        yearTotal += val;
      } else {
        cells.push('--');
      }
    }

    lines.push(`| ${year} | ${cells.join(' | ')} | ${formatSignedPercent(yearTotal)} |`);
  }

  lines.push('');
  return lines.join('\n');
}

/**
 * Build the trade list section.
 */
function buildTradeListSection(trades: Trade[]): string {
  const lines: string[] = [];
  lines.push('## Trade List');
  lines.push('');
  lines.push('| # | Dir | Entry Time | Entry | Exit Time | Exit | P&L | P&L% | Reason |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');

  for (const t of trades) {
    lines.push(
      `| ${t.id} | ${t.direction} | ${t.entryTime} | ${formatCurrency(t.entryPrice)} | ${t.exitTime} | ${formatCurrency(t.exitPrice)} | ${formatCurrency(t.pnl)} | ${formatPercent(t.pnlPercent)} | ${t.exitReason} |`,
    );
  }

  lines.push('');
  return lines.join('\n');
}

/**
 * Build a simple text-based chart (vertical bars using block characters).
 *
 * @param values - Numeric values to chart
 * @param width - Number of columns (values are resampled to fit)
 * @param height - Number of rows
 * @returns Multi-line string representing the chart
 */
function buildTextChart(values: number[], width: number, height: number): string {
  if (values.length === 0) {
    return '';
  }

  // Resample values to fit width
  const data = resampleValues(values, width);

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min;

  if (range === 0) {
    // Flat line in the middle
    const lines: string[] = [];
    for (let row = 0; row < height; row++) {
      if (row === Math.floor(height / 2)) {
        lines.push('\u2500'.repeat(data.length));
      } else {
        lines.push(' '.repeat(data.length));
      }
    }
    return lines.join('\n');
  }

  // Build character grid
  const grid: string[][] = [];
  for (let row = 0; row < height; row++) {
    grid.push(new Array<string>(data.length).fill(' '));
  }

  for (let col = 0; col < data.length; col++) {
    const normalized = (data[col]! - min) / range;
    const rowIndex = height - 1 - Math.round(normalized * (height - 1));
    grid[rowIndex]![col] = '\u2588';
  }

  return grid.map((row) => row.join('')).join('\n');
}

/**
 * Resample an array of values to a target length.
 */
function resampleValues(values: number[], targetLength: number): number[] {
  if (values.length <= targetLength) {
    return values;
  }

  const result: number[] = [];
  const step = (values.length - 1) / (targetLength - 1);

  for (let i = 0; i < targetLength; i++) {
    const srcIndex = i * step;
    const lower = Math.floor(srcIndex);
    const upper = Math.min(Math.ceil(srcIndex), values.length - 1);
    const fraction = srcIndex - lower;
    result.push(values[lower]! + (values[upper]! - values[lower]!) * fraction);
  }

  return result;
}

/**
 * Format a number as a percentage string.
 */
function formatPercent(value: number): string {
  return `${value.toFixed(2)}%`;
}

/**
 * Format a number as a signed percentage string.
 */
function formatSignedPercent(value: number): string {
  const sign = value >= 0 ? '+' : '';
  return `${sign}${value.toFixed(1)}%`;
}

/**
 * Format a number as a currency string.
 */
function formatCurrency(value: number): string {
  if (value >= 0) {
    return `$${value.toFixed(2)}`;
  }
  return `-$${Math.abs(value).toFixed(2)}`;
}

/**
 * Format a number to 2 decimal places.
 */
function formatDecimal(value: number): string {
  if (value === Infinity) {
    return '\u221e';
  }
  if (value === -Infinity) {
    return '-\u221e';
  }
  return value.toFixed(2);
}
