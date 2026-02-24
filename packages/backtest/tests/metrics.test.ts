import { describe, it, expect } from 'vitest';
import {
  calculateMetrics,
  sharpeRatio,
  maxDrawdown,
  winRate,
  profitFactor,
} from '../src/metrics.js';
import type { Trade, EquityPoint } from '../src/types.js';

function makeTrade(overrides: Partial<Trade>): Trade {
  return {
    id: 1,
    asset: 'BTC/USDT',
    direction: 'long',
    entryPrice: 100,
    entryTimestamp: '2024-01-01',
    exitPrice: 110,
    exitTimestamp: '2024-01-02',
    size: 1,
    pnl: 10,
    pnlPercent: 10,
    holdingBars: 1,
    ruleId: 'rule_0',
    ...overrides,
  };
}

function makeEquityPoint(bar: number, portfolioValue: number): EquityPoint {
  return {
    timestamp: `2024-01-${(bar + 1).toString().padStart(2, '0')}`,
    bar,
    portfolioValue,
    cash: portfolioValue,
    positionValue: 0,
    drawdown: 0,
  };
}

describe('winRate', () => {
  it('calculates correct win rate', () => {
    const trades = [
      makeTrade({ pnl: 10 }),
      makeTrade({ pnl: -5 }),
      makeTrade({ pnl: 20 }),
      makeTrade({ pnl: -3 }),
    ];
    expect(winRate(trades)).toBe(50);
  });

  it('returns 100% when all trades win', () => {
    const trades = [
      makeTrade({ pnl: 10 }),
      makeTrade({ pnl: 20 }),
    ];
    expect(winRate(trades)).toBe(100);
  });

  it('returns 0% when all trades lose', () => {
    const trades = [
      makeTrade({ pnl: -10 }),
      makeTrade({ pnl: -20 }),
    ];
    expect(winRate(trades)).toBe(0);
  });

  it('returns 0 for empty trades', () => {
    expect(winRate([])).toBe(0);
  });
});

describe('profitFactor', () => {
  it('calculates profit factor correctly', () => {
    const trades = [
      makeTrade({ pnl: 100 }),
      makeTrade({ pnl: -50 }),
    ];
    expect(profitFactor(trades)).toBe(2);
  });

  it('returns Infinity when no losses', () => {
    const trades = [makeTrade({ pnl: 100 })];
    expect(profitFactor(trades)).toBe(Infinity);
  });

  it('returns 0 for empty trades', () => {
    expect(profitFactor([])).toBe(0);
  });
});

describe('sharpeRatio', () => {
  it('returns 0 for constant returns (zero std dev)', () => {
    const returns = [0.01, 0.01, 0.01, 0.01, 0.01];
    expect(sharpeRatio(returns)).toBe(0);
  });

  it('returns 0 for empty returns', () => {
    expect(sharpeRatio([])).toBe(0);
  });

  it('returns positive value for positive mean returns with variance', () => {
    const returns = [0.01, 0.02, 0.015, 0.01, 0.025, 0.02, 0.01, 0.03];
    const result = sharpeRatio(returns);
    expect(result).toBeGreaterThan(0);
  });

  it('returns negative value for negative mean returns', () => {
    const returns = [-0.01, -0.02, -0.015, -0.01, -0.025, -0.02, -0.01, -0.03];
    const result = sharpeRatio(returns);
    expect(result).toBeLessThan(0);
  });
});

describe('maxDrawdown', () => {
  it('calculates max drawdown correctly', () => {
    const curve = [
      makeEquityPoint(0, 10000),
      makeEquityPoint(1, 11000),
      makeEquityPoint(2, 10000),
      makeEquityPoint(3, 9500),
      makeEquityPoint(4, 10500),
    ];
    const result = maxDrawdown(curve);
    // Peak was 11000, trough was 9500
    // DD = (9500-11000)/11000 * 100 = -13.636...%
    expect(result.value).toBeCloseTo(-13.636, 1);
    expect(result.duration).toBeGreaterThan(0);
  });

  it('returns 0 for monotonically increasing equity', () => {
    const curve = [
      makeEquityPoint(0, 10000),
      makeEquityPoint(1, 11000),
      makeEquityPoint(2, 12000),
    ];
    const result = maxDrawdown(curve);
    expect(result.value).toBe(0);
  });

  it('returns 0 for empty equity curve', () => {
    const result = maxDrawdown([]);
    expect(result.value).toBe(0);
    expect(result.duration).toBe(0);
  });
});

describe('calculateMetrics', () => {
  it('calculates correct total trades', () => {
    const trades = [
      makeTrade({ pnl: 10 }),
      makeTrade({ pnl: -5 }),
      makeTrade({ pnl: 20 }),
    ];
    const curve = [
      makeEquityPoint(0, 10000),
      makeEquityPoint(1, 10010),
      makeEquityPoint(2, 10005),
      makeEquityPoint(3, 10025),
    ];
    const metrics = calculateMetrics(trades, curve, 10000);
    expect(metrics.totalTrades).toBe(3);
  });

  it('calculates correct total return', () => {
    const curve = [
      makeEquityPoint(0, 10000),
      makeEquityPoint(1, 12500),
    ];
    const metrics = calculateMetrics([], curve, 10000);
    expect(metrics.totalReturn).toBe(25);
    expect(metrics.totalReturnAbsolute).toBe(2500);
  });

  it('calculates average trade statistics', () => {
    const trades = [
      makeTrade({ pnl: 20, pnlPercent: 20, holdingBars: 5 }),
      makeTrade({ pnl: -10, pnlPercent: -10, holdingBars: 3 }),
    ];
    const curve = [makeEquityPoint(0, 10000), makeEquityPoint(1, 10010)];
    const metrics = calculateMetrics(trades, curve, 10000);
    expect(metrics.avgTradeReturn).toBe(5); // (20 + -10) / 2
    expect(metrics.avgWin).toBe(20);
    expect(metrics.avgLoss).toBe(-10);
    expect(metrics.avgHoldingPeriod).toBe(4); // (5+3)/2
  });
});
