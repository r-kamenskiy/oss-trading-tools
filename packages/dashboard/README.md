# @oss-schema/dashboard

Backtest result dashboards and report generation for OSS. Computes performance metrics, generates ASCII chart visualizations, and produces self-contained Markdown and HTML reports from backtest results.

## Installation

```bash
npm install @oss-schema/dashboard
```

## Usage

```ts
import {
  calculateMetrics,
  calculateMonthlyReturns,
  generateMarkdownReport,
  generateHtmlReport,
  sparkline,
} from '@oss-schema/dashboard';

// Calculate performance metrics from trades and equity curve
const metrics = calculateMetrics(trades, equityCurve);
console.log('Sharpe:', metrics.sharpe);
console.log('Sortino:', metrics.sortino);
console.log('Max Drawdown:', metrics.maxDrawdown);

// Generate monthly return breakdown
const monthly = calculateMonthlyReturns(equityCurve);

// ASCII sparkline for quick terminal preview
console.log(sparkline(equityCurve.map(e => e.value)));

// Generate a full Markdown report
const md = generateMarkdownReport({ metrics, trades, equity: equityCurve });
writeFileSync('report.md', md);

// Generate a self-contained HTML report
const html = generateHtmlReport({ metrics, trades, equity: equityCurve });
writeFileSync('report.html', html);
```

## API Overview

### Metrics

- **`calculateMetrics(trades, equity)`** -- Full performance metrics suite from trade and equity data.
- **`calculateMonthlyReturns(equity)`** -- Monthly return breakdown with year/month granularity.
- **`calculateDrawdown(equity)`** -- Drawdown series with peak, trough, and recovery data.
- **`calculateSharpe(returns)`** -- Annualized Sharpe ratio.
- **`calculateSortino(returns)`** -- Annualized Sortino ratio (downside risk only).
- **`calculateCalmar(returns, maxDrawdown)`** -- Calmar ratio (return / max drawdown).

### ASCII Charts

- **`sparkline(values)`** -- Compact sparkline string for terminal output.
- **`barChart(data)`** -- Horizontal bar chart for comparing values.
- **`heatmapCell(value)`** -- Color-coded cell for monthly return heatmaps.

### Report Generators

- **`generateMarkdownReport(report)`** -- Markdown report with metrics summary, trade log, and equity chart.
- **`generateHtmlReport(report)`** -- Self-contained HTML page with embedded styles and charts.

### Types

`BacktestReport`, `PerformanceMetrics`, `Trade`, `EquityPoint`, `DrawdownPoint`, `MonthlyReturn`, `ReportOptions`

## Documentation

See the [OSS Specification](https://oss-spec.org) for backtest output conventions.

## License

Apache-2.0
