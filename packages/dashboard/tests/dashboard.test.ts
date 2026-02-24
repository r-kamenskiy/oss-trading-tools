import { describe, it, expect } from 'vitest';
import {
  calculateMetrics,
  calculateMonthlyReturns,
  calculateDrawdown,
  calculateSharpe,
  calculateSortino,
  calculateCalmar,
  sparkline,
  barChart,
  heatmapCell,
  generateMarkdownReport,
  generateHtmlReport,
} from '../src/index.js';
import type {
  BacktestReport,
  Trade,
  EquityPoint,
  MonthlyReturn,
} from '../src/index.js';

// ---------------------------------------------------------------------------
// Test helpers — reusable fixtures
// ---------------------------------------------------------------------------

function makeTrade(overrides: Partial<Trade> & { id: number }): Trade {
  return {
    direction: 'long',
    entryTime: '2024-01-01T00:00:00Z',
    entryPrice: 100,
    exitTime: '2024-01-02T00:00:00Z',
    exitPrice: 110,
    size: 1,
    pnl: 10,
    pnlPercent: 10,
    fees: 0.5,
    exitReason: 'take_profit',
    ...overrides,
  };
}

function makeEquityCurve(values: number[], startDate: string = '2024-01-01'): EquityPoint[] {
  const start = new Date(startDate);
  return values.map((equity, i) => {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + i);
    return { timestamp: d.toISOString(), equity };
  });
}

function makeSampleReport(overrides?: Partial<BacktestReport>): BacktestReport {
  const trades: Trade[] = [
    makeTrade({ id: 1, pnl: 50, pnlPercent: 5, entryTime: '2024-01-10T00:00:00Z', exitTime: '2024-01-15T00:00:00Z' }),
    makeTrade({ id: 2, pnl: -20, pnlPercent: -2, direction: 'short', entryTime: '2024-02-01T00:00:00Z', exitTime: '2024-02-03T00:00:00Z' }),
    makeTrade({ id: 3, pnl: 30, pnlPercent: 3, entryTime: '2024-03-01T00:00:00Z', exitTime: '2024-03-10T00:00:00Z' }),
    makeTrade({ id: 4, pnl: -10, pnlPercent: -1, direction: 'short', entryTime: '2024-04-01T00:00:00Z', exitTime: '2024-04-05T00:00:00Z' }),
    makeTrade({ id: 5, pnl: 40, pnlPercent: 4, entryTime: '2024-05-01T00:00:00Z', exitTime: '2024-05-08T00:00:00Z' }),
  ];

  const equity = makeEquityCurve([
    10000, 10020, 10050, 10040, 10080, 10060, 10100, 10090, 10130, 10150,
    10120, 10170, 10200, 10180, 10220, 10250, 10230, 10270, 10300, 10290,
  ], '2024-01-01');

  const monthlyReturns: MonthlyReturn[] = [
    { year: 2024, month: 1, return: 2.5 },
    { year: 2024, month: 2, return: -1.0 },
    { year: 2024, month: 3, return: 3.0 },
    { year: 2024, month: 4, return: -0.5 },
    { year: 2024, month: 5, return: 4.0 },
  ];

  return {
    strategy: { name: 'Test Strategy', version: '1.0.0', hash: 'abc123' },
    period: { start: '2024-01-01', end: '2024-05-31', bars: 150 },
    performance: calculateMetrics(trades, equity, 10000),
    trades,
    equity,
    drawdown: calculateDrawdown(equity),
    monthlyReturns,
    ...overrides,
  };
}

// ===========================================================================
// Metrics calculation tests
// ===========================================================================

describe('calculateMetrics', () => {
  it('should return zeroed metrics for empty trades', () => {
    const result = calculateMetrics([], [], 10000);
    expect(result.totalReturn).toBe(0);
    expect(result.annualizedReturn).toBe(0);
    expect(result.sharpeRatio).toBe(0);
    expect(result.sortinoRatio).toBe(0);
    expect(result.maxDrawdown).toBe(0);
    expect(result.maxDrawdownDuration).toBe(0);
    expect(result.winRate).toBe(0);
    expect(result.profitFactor).toBe(0);
    expect(result.totalTrades).toBe(0);
    expect(result.avgWin).toBe(0);
    expect(result.avgLoss).toBe(0);
    expect(result.largestWin).toBe(0);
    expect(result.largestLoss).toBe(0);
    expect(result.avgHoldingPeriod).toBe(0);
    expect(result.calmarRatio).toBe(0);
    expect(result.expectancy).toBe(0);
  });

  it('should calculate total return correctly', () => {
    const trades = [makeTrade({ id: 1, pnl: 1000, pnlPercent: 10 })];
    const equity = makeEquityCurve([10000, 11000]);
    const result = calculateMetrics(trades, equity, 10000);
    expect(result.totalReturn).toBeCloseTo(10, 1);
  });

  it('should count total trades', () => {
    const trades = [
      makeTrade({ id: 1, pnl: 100 }),
      makeTrade({ id: 2, pnl: -50 }),
      makeTrade({ id: 3, pnl: 200 }),
    ];
    const equity = makeEquityCurve([10000, 10100, 10050, 10250]);
    const result = calculateMetrics(trades, equity, 10000);
    expect(result.totalTrades).toBe(3);
  });

  it('should calculate win rate correctly', () => {
    const trades = [
      makeTrade({ id: 1, pnl: 100 }),
      makeTrade({ id: 2, pnl: 200 }),
      makeTrade({ id: 3, pnl: -50 }),
      makeTrade({ id: 4, pnl: -30 }),
    ];
    const equity = makeEquityCurve([10000, 10100, 10300, 10250, 10220]);
    const result = calculateMetrics(trades, equity, 10000);
    expect(result.winRate).toBeCloseTo(50, 1);
  });

  it('should calculate profit factor correctly', () => {
    const trades = [
      makeTrade({ id: 1, pnl: 300 }),
      makeTrade({ id: 2, pnl: -100 }),
    ];
    const equity = makeEquityCurve([10000, 10300, 10200]);
    const result = calculateMetrics(trades, equity, 10000);
    expect(result.profitFactor).toBeCloseTo(3.0, 2);
  });

  it('should return Infinity profit factor when no losses', () => {
    const trades = [
      makeTrade({ id: 1, pnl: 100 }),
      makeTrade({ id: 2, pnl: 200 }),
    ];
    const equity = makeEquityCurve([10000, 10100, 10300]);
    const result = calculateMetrics(trades, equity, 10000);
    expect(result.profitFactor).toBe(Infinity);
  });

  it('should return 0 profit factor when no wins or losses', () => {
    const trades = [
      makeTrade({ id: 1, pnl: 0 }),
    ];
    const equity = makeEquityCurve([10000, 10000]);
    const result = calculateMetrics(trades, equity, 10000);
    expect(result.profitFactor).toBe(0);
  });

  it('should calculate avg win and avg loss', () => {
    const trades = [
      makeTrade({ id: 1, pnl: 100 }),
      makeTrade({ id: 2, pnl: 200 }),
      makeTrade({ id: 3, pnl: -50 }),
      makeTrade({ id: 4, pnl: -150 }),
    ];
    const equity = makeEquityCurve([10000, 10100, 10300, 10250, 10100]);
    const result = calculateMetrics(trades, equity, 10000);
    expect(result.avgWin).toBeCloseTo(150, 1);
    expect(result.avgLoss).toBeCloseTo(-100, 1);
  });

  it('should identify largest win and largest loss', () => {
    const trades = [
      makeTrade({ id: 1, pnl: 100 }),
      makeTrade({ id: 2, pnl: 500 }),
      makeTrade({ id: 3, pnl: -200 }),
      makeTrade({ id: 4, pnl: -50 }),
    ];
    const equity = makeEquityCurve([10000, 10100, 10600, 10400, 10350]);
    const result = calculateMetrics(trades, equity, 10000);
    expect(result.largestWin).toBe(500);
    expect(result.largestLoss).toBe(-200);
  });

  it('should calculate expectancy', () => {
    const trades = [
      makeTrade({ id: 1, pnl: 100 }),
      makeTrade({ id: 2, pnl: -50 }),
    ];
    const equity = makeEquityCurve([10000, 10100, 10050]);
    const result = calculateMetrics(trades, equity, 10000);
    expect(result.expectancy).toBeCloseTo(25, 1);
  });

  it('should handle single trade', () => {
    const trades = [makeTrade({ id: 1, pnl: 100, pnlPercent: 1 })];
    const equity = makeEquityCurve([10000, 10100]);
    const result = calculateMetrics(trades, equity, 10000);
    expect(result.totalTrades).toBe(1);
    expect(result.winRate).toBe(100);
    expect(result.avgWin).toBe(100);
    expect(result.avgLoss).toBe(0);
    expect(result.largestWin).toBe(100);
    expect(result.largestLoss).toBe(0);
  });

  it('should handle all winning trades', () => {
    const trades = [
      makeTrade({ id: 1, pnl: 100 }),
      makeTrade({ id: 2, pnl: 200 }),
      makeTrade({ id: 3, pnl: 300 }),
    ];
    const equity = makeEquityCurve([10000, 10100, 10300, 10600]);
    const result = calculateMetrics(trades, equity, 10000);
    expect(result.winRate).toBe(100);
    expect(result.avgLoss).toBe(0);
    expect(result.largestLoss).toBe(0);
    expect(result.profitFactor).toBe(Infinity);
  });

  it('should handle all losing trades', () => {
    const trades = [
      makeTrade({ id: 1, pnl: -100 }),
      makeTrade({ id: 2, pnl: -200 }),
    ];
    const equity = makeEquityCurve([10000, 9900, 9700]);
    const result = calculateMetrics(trades, equity, 10000);
    expect(result.winRate).toBe(0);
    expect(result.avgWin).toBe(0);
    expect(result.largestWin).toBe(0);
    expect(result.profitFactor).toBe(0);
  });

  it('should calculate average holding period', () => {
    const trades = [
      makeTrade({ id: 1, entryTime: '2024-01-01T00:00:00Z', exitTime: '2024-01-11T00:00:00Z', pnl: 100 }),
      makeTrade({ id: 2, entryTime: '2024-02-01T00:00:00Z', exitTime: '2024-02-06T00:00:00Z', pnl: 50 }),
    ];
    const equity = makeEquityCurve([10000, 10100, 10150]);
    const result = calculateMetrics(trades, equity, 10000);
    // Trade 1: 10 days, Trade 2: 5 days => avg = 7.5
    expect(result.avgHoldingPeriod).toBeCloseTo(7.5, 0);
  });
});

// ===========================================================================
// Sharpe ratio tests
// ===========================================================================

describe('calculateSharpe', () => {
  it('should return 0 for fewer than 2 data points', () => {
    expect(calculateSharpe([])).toBe(0);
    expect(calculateSharpe([0.01])).toBe(0);
  });

  it('should return 0 when all returns are identical', () => {
    expect(calculateSharpe([0.01, 0.01, 0.01, 0.01])).toBe(0);
  });

  it('should return positive Sharpe for consistently positive returns', () => {
    const returns = [0.01, 0.02, 0.015, 0.01, 0.02, 0.012, 0.018, 0.011, 0.014, 0.016];
    const result = calculateSharpe(returns);
    expect(result).toBeGreaterThan(0);
  });

  it('should return negative Sharpe for consistently negative returns', () => {
    const returns = [-0.01, -0.02, -0.015, -0.01, -0.02];
    const result = calculateSharpe(returns);
    expect(result).toBeLessThan(0);
  });

  it('should account for risk-free rate', () => {
    const returns = [0.01, 0.02, 0.015, 0.01, 0.02];
    const withoutRf = calculateSharpe(returns, 0);
    const withRf = calculateSharpe(returns, 0.005);
    expect(withRf).toBeLessThan(withoutRf);
  });
});

// ===========================================================================
// Sortino ratio tests
// ===========================================================================

describe('calculateSortino', () => {
  it('should return 0 for fewer than 2 data points', () => {
    expect(calculateSortino([])).toBe(0);
    expect(calculateSortino([0.01])).toBe(0);
  });

  it('should return Infinity when mean is positive and no downside', () => {
    const returns = [0.01, 0.02, 0.015, 0.01];
    const result = calculateSortino(returns);
    expect(result).toBe(Infinity);
  });

  it('should return positive Sortino for mixed returns with positive mean', () => {
    const returns = [0.02, -0.005, 0.03, -0.01, 0.025, 0.01, -0.005, 0.02];
    const result = calculateSortino(returns);
    expect(result).toBeGreaterThan(0);
  });

  it('should be >= Sharpe when there are negative returns', () => {
    // Sortino typically >= Sharpe because it only penalizes downside
    const returns = [0.02, -0.005, 0.03, -0.01, 0.025, 0.01, -0.005, 0.02];
    const sharpe = calculateSharpe(returns);
    const sortino = calculateSortino(returns);
    expect(sortino).toBeGreaterThanOrEqual(sharpe);
  });
});

// ===========================================================================
// Calmar ratio tests
// ===========================================================================

describe('calculateCalmar', () => {
  it('should return Infinity when no drawdown and positive return', () => {
    expect(calculateCalmar(10, 0)).toBe(Infinity);
  });

  it('should return 0 when no drawdown and zero return', () => {
    expect(calculateCalmar(0, 0)).toBe(0);
  });

  it('should calculate ratio correctly', () => {
    // 20% annualized return, -10% max drawdown => 2.0
    expect(calculateCalmar(20, -10)).toBeCloseTo(2.0, 2);
  });

  it('should handle large drawdowns', () => {
    expect(calculateCalmar(10, -50)).toBeCloseTo(0.2, 2);
  });
});

// ===========================================================================
// Drawdown calculation tests
// ===========================================================================

describe('calculateDrawdown', () => {
  it('should return empty array for empty equity', () => {
    expect(calculateDrawdown([])).toEqual([]);
  });

  it('should return all zeros for monotonically increasing equity', () => {
    const equity = makeEquityCurve([100, 200, 300, 400]);
    const dd = calculateDrawdown(equity);
    expect(dd).toHaveLength(4);
    expect(dd.every((d) => d.drawdown === 0)).toBe(true);
  });

  it('should detect drawdowns correctly', () => {
    const equity = makeEquityCurve([100, 120, 90, 110]);
    const dd = calculateDrawdown(equity);
    // After peak of 120, drops to 90 => (90-120)/120 = -25%
    expect(dd[2]!.drawdown).toBeCloseTo(-25, 1);
    // After 90, goes to 110 but peak is still 120 => (110-120)/120 = -8.33%
    expect(dd[3]!.drawdown).toBeCloseTo(-8.333, 1);
  });

  it('should handle single-point equity', () => {
    const equity = makeEquityCurve([100]);
    const dd = calculateDrawdown(equity);
    expect(dd).toHaveLength(1);
    expect(dd[0]!.drawdown).toBe(0);
  });

  it('should show 0 drawdown at new peaks', () => {
    const equity = makeEquityCurve([100, 90, 110, 105, 120]);
    const dd = calculateDrawdown(equity);
    expect(dd[2]!.drawdown).toBe(0); // 110 is new peak
    expect(dd[4]!.drawdown).toBe(0); // 120 is new peak
  });
});

// ===========================================================================
// Monthly returns tests
// ===========================================================================

describe('calculateMonthlyReturns', () => {
  it('should return empty array for fewer than 2 points', () => {
    expect(calculateMonthlyReturns([])).toEqual([]);
    expect(calculateMonthlyReturns(makeEquityCurve([100]))).toEqual([]);
  });

  it('should calculate monthly return for a single month', () => {
    // 30 days in January, going from 10000 to 11000
    const values: number[] = [];
    for (let i = 0; i <= 30; i++) {
      values.push(10000 + (1000 * i) / 30);
    }
    const equity = makeEquityCurve(values, '2024-01-01');
    const monthly = calculateMonthlyReturns(equity);
    expect(monthly.length).toBeGreaterThanOrEqual(1);
    const jan = monthly.find((m) => m.year === 2024 && m.month === 1);
    expect(jan).toBeDefined();
    expect(jan!.return).toBeGreaterThan(0);
  });

  it('should group returns by year and month', () => {
    // Equity spanning two months
    const equity: EquityPoint[] = [
      { timestamp: '2024-01-01T00:00:00Z', equity: 10000 },
      { timestamp: '2024-01-31T00:00:00Z', equity: 10500 },
      { timestamp: '2024-02-01T00:00:00Z', equity: 10500 },
      { timestamp: '2024-02-28T00:00:00Z', equity: 10200 },
    ];
    const monthly = calculateMonthlyReturns(equity);
    expect(monthly).toHaveLength(2);
    expect(monthly[0]!.year).toBe(2024);
    expect(monthly[0]!.month).toBe(1);
    expect(monthly[0]!.return).toBeCloseTo(5, 0);
    expect(monthly[1]!.month).toBe(2);
    expect(monthly[1]!.return).toBeLessThan(0);
  });

  it('should sort results chronologically', () => {
    const equity: EquityPoint[] = [
      { timestamp: '2023-11-01T00:00:00Z', equity: 10000 },
      { timestamp: '2023-11-30T00:00:00Z', equity: 10200 },
      { timestamp: '2023-12-01T00:00:00Z', equity: 10200 },
      { timestamp: '2023-12-31T00:00:00Z', equity: 10400 },
      { timestamp: '2024-01-01T00:00:00Z', equity: 10400 },
      { timestamp: '2024-01-31T00:00:00Z', equity: 10600 },
    ];
    const monthly = calculateMonthlyReturns(equity);
    expect(monthly).toHaveLength(3);
    expect(monthly[0]!.year).toBe(2023);
    expect(monthly[0]!.month).toBe(11);
    expect(monthly[2]!.year).toBe(2024);
    expect(monthly[2]!.month).toBe(1);
  });
});

// ===========================================================================
// ASCII charts tests
// ===========================================================================

describe('sparkline', () => {
  it('should return empty string for empty input', () => {
    expect(sparkline([])).toBe('');
  });

  it('should produce string of correct length', () => {
    const result = sparkline([1, 2, 3, 4, 5]);
    expect(result).toHaveLength(5);
  });

  it('should handle all identical values', () => {
    const result = sparkline([5, 5, 5, 5]);
    expect(result).toHaveLength(4);
    // All chars should be the same (middle block)
    expect(new Set(result.split('')).size).toBe(1);
  });

  it('should handle width parameter', () => {
    const result = sparkline([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5);
    expect(result).toHaveLength(5);
  });

  it('should not downsample when width >= values length', () => {
    const result = sparkline([1, 2, 3], 10);
    expect(result).toHaveLength(3);
  });

  it('should use lowest block for minimum and highest for maximum', () => {
    const result = sparkline([0, 100]);
    // First char should be lowest block, last should be highest
    expect(result[0]).toBe('\u2581');
    expect(result[1]).toBe('\u2588');
  });
});

describe('barChart', () => {
  it('should return empty string for empty input', () => {
    expect(barChart([], [])).toBe('');
  });

  it('should produce one line per label', () => {
    const result = barChart(['A', 'B', 'C'], [10, 20, 30]);
    const lines = result.split('\n');
    expect(lines).toHaveLength(3);
  });

  it('should align labels to equal width', () => {
    const result = barChart(['Short', 'Very Long Label'], [10, 20]);
    const lines = result.split('\n');
    // Both labels should be padded to same length
    const label1 = lines[0]!.split('|')[0]!;
    const label2 = lines[1]!.split('|')[0]!;
    expect(label1.length).toBe(label2.length);
  });

  it('should handle negative values', () => {
    const result = barChart(['Loss'], [-50]);
    expect(result).toContain('-');
  });

  it('should handle mixed positive and negative', () => {
    const result = barChart(['Win', 'Loss'], [100, -50]);
    const lines = result.split('\n');
    expect(lines[0]).toContain('+');
    expect(lines[1]).toContain('-');
  });
});

describe('heatmapCell', () => {
  it('should format positive values with green color code', () => {
    const result = heatmapCell(3.5);
    expect(result).toContain('+3.5');
    expect(result).toContain('\x1b[32m'); // green
  });

  it('should format strong positive values with bright green', () => {
    const result = heatmapCell(7.0);
    expect(result).toContain('+7.0');
    expect(result).toContain('\x1b[92m'); // bright green
  });

  it('should format negative values with red color code', () => {
    const result = heatmapCell(-2.5);
    expect(result).toContain('-2.5');
    expect(result).toContain('\x1b[31m'); // red
  });

  it('should format strong negative values with bright red', () => {
    const result = heatmapCell(-8.0);
    expect(result).toContain('-8.0');
    expect(result).toContain('\x1b[91m'); // bright red
  });

  it('should format zero with neutral color', () => {
    const result = heatmapCell(0);
    expect(result).toContain('+0.0');
    expect(result).toContain('\x1b[37m'); // white
  });

  it('should include reset escape code', () => {
    expect(heatmapCell(5)).toContain('\x1b[0m');
    expect(heatmapCell(-5)).toContain('\x1b[0m');
  });
});

// ===========================================================================
// Markdown report tests
// ===========================================================================

describe('generateMarkdownReport', () => {
  it('should include title as H1 heading', () => {
    const report = makeSampleReport();
    const md = generateMarkdownReport(report);
    expect(md).toContain('# Test Strategy');
  });

  it('should include custom title when provided', () => {
    const report = makeSampleReport();
    const md = generateMarkdownReport(report, { title: 'Custom Title' });
    expect(md).toContain('# Custom Title');
  });

  it('should include strategy information section', () => {
    const report = makeSampleReport();
    const md = generateMarkdownReport(report);
    expect(md).toContain('## Strategy');
    expect(md).toContain('Test Strategy');
    expect(md).toContain('1.0.0');
    expect(md).toContain('`abc123`');
  });

  it('should include period section', () => {
    const report = makeSampleReport();
    const md = generateMarkdownReport(report);
    expect(md).toContain('## Period');
    expect(md).toContain('2024-01-01');
    expect(md).toContain('2024-05-31');
  });

  it('should include performance summary table', () => {
    const report = makeSampleReport();
    const md = generateMarkdownReport(report);
    expect(md).toContain('## Performance Summary');
    expect(md).toContain('Total Return');
    expect(md).toContain('Sharpe Ratio');
    expect(md).toContain('Win Rate');
    expect(md).toContain('Profit Factor');
  });

  it('should include equity curve section by default', () => {
    const report = makeSampleReport();
    const md = generateMarkdownReport(report);
    expect(md).toContain('## Equity Curve');
    expect(md).toContain('```');
  });

  it('should omit equity curve when option is false', () => {
    const report = makeSampleReport();
    const md = generateMarkdownReport(report, { includeEquityCurve: false });
    expect(md).not.toContain('## Equity Curve');
  });

  it('should include monthly returns heatmap by default', () => {
    const report = makeSampleReport();
    const md = generateMarkdownReport(report);
    expect(md).toContain('## Monthly Returns');
    expect(md).toContain('Jan');
    expect(md).toContain('Dec');
    expect(md).toContain('2024');
  });

  it('should omit monthly heatmap when option is false', () => {
    const report = makeSampleReport();
    const md = generateMarkdownReport(report, { includeMonthlyHeatmap: false });
    expect(md).not.toContain('## Monthly Returns');
  });

  it('should not include trade list by default', () => {
    const report = makeSampleReport();
    const md = generateMarkdownReport(report);
    expect(md).not.toContain('## Trade List');
  });

  it('should include trade list when option is true', () => {
    const report = makeSampleReport();
    const md = generateMarkdownReport(report, { includeTradeList: true });
    expect(md).toContain('## Trade List');
    expect(md).toContain('take_profit');
    expect(md).toContain('long');
    expect(md).toContain('short');
  });

  it('should handle report with no hash', () => {
    const report = makeSampleReport();
    report.strategy.hash = undefined;
    const md = generateMarkdownReport(report);
    expect(md).not.toContain('Hash');
  });

  it('should produce valid Markdown table syntax', () => {
    const report = makeSampleReport();
    const md = generateMarkdownReport(report);
    // Check for Markdown table separators
    expect(md).toContain('| --- |');
  });

  it('should handle report with no equity curve gracefully', () => {
    const report = makeSampleReport({ equity: [] });
    const md = generateMarkdownReport(report);
    expect(md).not.toContain('## Equity Curve');
  });

  it('should handle report with no monthly returns gracefully', () => {
    const report = makeSampleReport({ monthlyReturns: [] });
    const md = generateMarkdownReport(report);
    expect(md).not.toContain('## Monthly Returns');
  });

  it('should show -- for missing months in heatmap', () => {
    const report = makeSampleReport();
    const md = generateMarkdownReport(report);
    // Only 5 months have data, rest should be --
    expect(md).toContain('--');
  });
});

// ===========================================================================
// HTML report tests
// ===========================================================================

describe('generateHtmlReport', () => {
  it('should produce a complete HTML document', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report);
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('<html');
    expect(html).toContain('</html>');
    expect(html).toContain('<head>');
    expect(html).toContain('<body>');
  });

  it('should include inline CSS styles', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report);
    expect(html).toContain('<style>');
    expect(html).toContain('</style>');
    expect(html).toContain('.container');
    expect(html).toContain('.metric-card');
  });

  it('should include title in <title> tag and H1', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report);
    expect(html).toContain('<title>Test Strategy');
    expect(html).toContain('<h1>Test Strategy');
  });

  it('should include custom title', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report, { title: 'My Report' });
    expect(html).toContain('<title>My Report</title>');
    expect(html).toContain('<h1>My Report</h1>');
  });

  it('should include strategy card', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report);
    expect(html).toContain('Test Strategy');
    expect(html).toContain('1.0.0');
    expect(html).toContain('abc123');
  });

  it('should include period card', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report);
    expect(html).toContain('2024-01-01');
    expect(html).toContain('2024-05-31');
  });

  it('should include metrics cards grid', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report);
    expect(html).toContain('metrics-grid');
    expect(html).toContain('metric-card');
    expect(html).toContain('Total Return');
    expect(html).toContain('Sharpe Ratio');
  });

  it('should include SVG equity curve by default', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report);
    expect(html).toContain('<svg');
    expect(html).toContain('</svg>');
    expect(html).toContain('equity-line');
    expect(html).toContain('equity-fill');
  });

  it('should omit equity curve when option is false', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report, { includeEquityCurve: false });
    expect(html).not.toContain('<svg');
  });

  it('should include monthly heatmap by default', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report);
    expect(html).toContain('heatmap-table');
    expect(html).toContain('Jan');
    expect(html).toContain('2024');
  });

  it('should omit monthly heatmap when option is false', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report, { includeMonthlyHeatmap: false });
    // CSS still contains the class name, so check for actual table element usage
    expect(html).not.toContain('<table class="heatmap-table">');
  });

  it('should not include trade table by default', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report);
    // CSS still contains the class name, so check for actual table element usage
    expect(html).not.toContain('<table class="trade-table">');
  });

  it('should include trade table when option is true', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report, { includeTradeList: true });
    expect(html).toContain('trade-table');
    expect(html).toContain('take_profit');
  });

  it('should escape HTML characters in strategy name', () => {
    const report = makeSampleReport();
    report.strategy.name = 'Test <script>alert("xss")</script>';
    const html = generateHtmlReport(report);
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
  });

  it('should color-code positive metrics as positive class', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report);
    expect(html).toContain('class="metric-value positive"');
  });

  it('should color-code negative metrics as negative class', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report);
    expect(html).toContain('class="metric-value negative"');
  });

  it('should include footer', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report);
    expect(html).toContain('<footer>');
    expect(html).toContain('@oss-schema/dashboard');
  });

  it('should handle no equity data', () => {
    const report = makeSampleReport({ equity: [] });
    const html = generateHtmlReport(report);
    expect(html).not.toContain('<svg');
    expect(html).toContain('<!DOCTYPE html>');
  });

  it('should handle no monthly returns', () => {
    const report = makeSampleReport({ monthlyReturns: [] });
    const html = generateHtmlReport(report);
    expect(html).not.toContain('<table class="heatmap-table">');
  });

  it('should use rgba colors for heatmap cells', () => {
    const report = makeSampleReport();
    const html = generateHtmlReport(report);
    expect(html).toContain('rgba(');
  });

  it('should handle report with no trades for trade list', () => {
    const report = makeSampleReport({ trades: [] });
    const html = generateHtmlReport(report, { includeTradeList: true });
    // Should not contain trade table element since trades is empty
    expect(html).not.toContain('<table class="trade-table">');
  });

  it('should handle report with no hash', () => {
    const report = makeSampleReport();
    report.strategy.hash = undefined;
    const html = generateHtmlReport(report);
    // Should not contain Hash row
    expect(html).not.toContain('Hash');
  });
});

// ===========================================================================
// Edge case tests
// ===========================================================================

describe('edge cases', () => {
  it('should handle report with zero initial capital in equity', () => {
    // This is an unusual case, but should not crash
    const equity = makeEquityCurve([0, 0, 0]);
    const dd = calculateDrawdown(equity);
    expect(dd).toHaveLength(3);
    dd.forEach((d) => expect(d.drawdown).toBe(0));
  });

  it('should handle Infinity profit factor in Markdown', () => {
    const trades = [makeTrade({ id: 1, pnl: 100, pnlPercent: 1 })];
    const equity = makeEquityCurve([10000, 10100]);
    const report = makeSampleReport({
      trades,
      performance: calculateMetrics(trades, equity, 10000),
    });
    const md = generateMarkdownReport(report);
    // Should contain the infinity symbol
    expect(md).toContain('\u221e');
  });

  it('should handle Infinity profit factor in HTML', () => {
    const trades = [makeTrade({ id: 1, pnl: 100, pnlPercent: 1 })];
    const equity = makeEquityCurve([10000, 10100]);
    const report = makeSampleReport({
      trades,
      performance: calculateMetrics(trades, equity, 10000),
    });
    const html = generateHtmlReport(report);
    expect(html).toContain('\u221e');
  });

  it('should handle very large equity values', () => {
    const equity = makeEquityCurve([1000000, 2000000, 3000000]);
    const report = makeSampleReport({ equity });
    const html = generateHtmlReport(report);
    expect(html).toContain('M'); // Should format as $X.XM
  });

  it('should handle negative equity in HTML chart', () => {
    const equity = makeEquityCurve([1000, 500, -100, 200]);
    const report = makeSampleReport({ equity });
    const html = generateHtmlReport(report);
    expect(html).toContain('<svg');
  });

  it('should generate both reports from same data without interference', () => {
    const report = makeSampleReport();
    const md = generateMarkdownReport(report);
    const html = generateHtmlReport(report);
    // Both should be non-empty and different formats
    expect(md.length).toBeGreaterThan(0);
    expect(html.length).toBeGreaterThan(0);
    expect(md).not.toContain('<!DOCTYPE');
    expect(html).toContain('<!DOCTYPE');
  });

  it('should handle multi-year monthly returns in heatmap', () => {
    const monthlyReturns: MonthlyReturn[] = [
      { year: 2023, month: 11, return: 2.0 },
      { year: 2023, month: 12, return: -1.0 },
      { year: 2024, month: 1, return: 3.0 },
      { year: 2024, month: 2, return: -0.5 },
    ];
    const report = makeSampleReport({ monthlyReturns });
    const md = generateMarkdownReport(report);
    expect(md).toContain('2023');
    expect(md).toContain('2024');
    const html = generateHtmlReport(report);
    expect(html).toContain('2023');
    expect(html).toContain('2024');
  });
});
