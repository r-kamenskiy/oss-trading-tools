/**
 * @oss-schema/dashboard — Backtest result dashboards and report generation.
 *
 * Provides metric calculation, ASCII chart helpers, and report generators
 * for Markdown and self-contained HTML output.
 *
 * @packageDocumentation
 */

// Types
export type {
  BacktestReport,
  PerformanceMetrics,
  Trade,
  EquityPoint,
  DrawdownPoint,
  MonthlyReturn,
  ReportOptions,
} from './types.js';

// Metrics
export {
  calculateMetrics,
  calculateMonthlyReturns,
  calculateDrawdown,
  calculateSharpe,
  calculateSortino,
  calculateCalmar,
} from './metrics.js';

// ASCII charts
export { sparkline, barChart, heatmapCell } from './ascii-charts.js';

// Report generators
export { generateMarkdownReport } from './report-markdown.js';
export { generateHtmlReport } from './report-html.js';
