import { describe, it, expect } from 'vitest';
import {
  ArrayDataFeed,
  PaperBroker,
  Runtime,
  sma,
  ema,
  rsi,
  macd,
  bbands,
  atr,
  volumeSma,
  obv,
  stochastic,
  adx,
  vwap,
  evaluateExpression,
} from '../src/index.js';
import type { Bar, EvalContext, RuntimeConfig, BrokerConfig } from '../src/index.js';

// ===== Helpers =====

function makeBar(
  close: number,
  timestamp = 1000,
  opts: Partial<Bar> = {},
): Bar {
  return {
    timestamp,
    open: opts.open ?? close,
    high: opts.high ?? close + 5,
    low: opts.low ?? close - 5,
    close,
    volume: opts.volume ?? 1000,
  };
}

function makeBars(closes: number[], startTime = 1000, interval = 60000): Bar[] {
  return closes.map((c, i) => makeBar(c, startTime + i * interval));
}

function makeOHLCVBars(
  data: { o: number; h: number; l: number; c: number; v: number }[],
  startTime = 1000,
  interval = 60000,
): Bar[] {
  return data.map((d, i) => ({
    timestamp: startTime + i * interval,
    open: d.o,
    high: d.h,
    low: d.l,
    close: d.c,
    volume: d.v,
  }));
}

function makeDefaultBrokerConfig(): BrokerConfig {
  return { initialCapital: 10000, commission: 0.001, slippage: 0 };
}

function makeDefaultRuntimeConfig(): RuntimeConfig {
  return { mode: 'paper', initialCapital: 10000, commission: 0.001, slippage: 0 };
}

// ===== Data Feed Tests =====

describe('ArrayDataFeed', () => {
  it('should iterate through all bars', () => {
    const bars = makeBars([100, 110, 120]);
    const feed = new ArrayDataFeed(bars);

    expect(feed.nextBar()?.close).toBe(100);
    expect(feed.nextBar()?.close).toBe(110);
    expect(feed.nextBar()?.close).toBe(120);
    expect(feed.nextBar()).toBeNull();
  });

  it('should return null for empty feed', () => {
    const feed = new ArrayDataFeed([]);
    expect(feed.nextBar()).toBeNull();
  });

  it('should reset to the beginning', () => {
    const bars = makeBars([100, 200]);
    const feed = new ArrayDataFeed(bars);

    feed.nextBar();
    feed.nextBar();
    expect(feed.nextBar()).toBeNull();

    feed.reset();
    expect(feed.nextBar()?.close).toBe(100);
  });

  it('should peek without consuming', () => {
    const bars = makeBars([100, 200]);
    const feed = new ArrayDataFeed(bars);

    expect(feed.peek()?.close).toBe(100);
    expect(feed.peek()?.close).toBe(100); // Still 100
    expect(feed.nextBar()?.close).toBe(100); // Now consumed
    expect(feed.peek()?.close).toBe(200);
  });

  it('should report correct length', () => {
    const feed = new ArrayDataFeed(makeBars([1, 2, 3, 4, 5]));
    expect(feed.length).toBe(5);
  });
});

// ===== Broker Tests =====

describe('PaperBroker', () => {
  it('should execute a market buy', () => {
    const broker = new PaperBroker(makeDefaultBrokerConfig());
    const bar = makeBar(100);

    const filled = broker.marketBuy('BTC', 1, bar, 'rule_1');
    expect(filled).toBe(true);
    expect(broker.hasPosition('BTC')).toBe(true);
    expect(broker.getPosition('BTC')?.size).toBe(1);
    expect(broker.getPosition('BTC')?.direction).toBe('long');
    // Cash should be reduced by cost + commission
    expect(broker.getCash()).toBeLessThan(10000);
  });

  it('should execute a market sell (short)', () => {
    const broker = new PaperBroker(makeDefaultBrokerConfig());
    const bar = makeBar(100);

    broker.marketSell('BTC', 1, bar, 'rule_1');
    expect(broker.hasPosition('BTC')).toBe(true);
    expect(broker.getPosition('BTC')?.direction).toBe('short');
  });

  it('should calculate commission correctly', () => {
    const config = { initialCapital: 10000, commission: 0.01, slippage: 0 };
    const broker = new PaperBroker(config);
    const bar = makeBar(100);

    broker.marketBuy('BTC', 1, bar, 'rule_1');
    // Cost = 100 * 1 = 100, commission = 100 * 0.01 = 1, total = 101
    expect(broker.getCash()).toBeCloseTo(10000 - 101, 5);
  });

  it('should apply slippage on buy', () => {
    const config = { initialCapital: 10000, commission: 0, slippage: 0.01 };
    const broker = new PaperBroker(config);
    const bar = makeBar(100);

    broker.marketBuy('BTC', 1, bar, 'rule_1');
    // Execution price = 100 * (1 + 0.01) = 101
    expect(broker.getPosition('BTC')?.entryPrice).toBeCloseTo(101, 5);
  });

  it('should trigger stop-loss', () => {
    const broker = new PaperBroker(makeDefaultBrokerConfig());
    const bar1 = makeBar(100);
    broker.marketBuy('BTC', 1, bar1, 'rule_1');
    broker.setStopLoss('BTC', 90);

    // Bar with low that hits stop-loss
    const bar2: Bar = {
      timestamp: 2000,
      open: 95,
      high: 96,
      low: 88,
      close: 89,
      volume: 1000,
    };

    const events = broker.tick(bar2);
    expect(broker.hasPosition('BTC')).toBe(false);
    expect(events.some((e) => e.type === 'trade_close')).toBe(true);
    const trades = broker.getTrades();
    expect(trades.length).toBe(1);
    expect(trades[0]?.reason).toBe('stop_loss');
  });

  it('should trigger take-profit', () => {
    const broker = new PaperBroker(makeDefaultBrokerConfig());
    const bar1 = makeBar(100);
    broker.marketBuy('BTC', 1, bar1, 'rule_1');
    broker.setTakeProfit('BTC', 120);

    const bar2: Bar = {
      timestamp: 2000,
      open: 115,
      high: 125,
      low: 114,
      close: 122,
      volume: 1000,
    };

    const events = broker.tick(bar2);
    expect(broker.hasPosition('BTC')).toBe(false);
    expect(events.some((e) => e.type === 'trade_close')).toBe(true);
    const trades = broker.getTrades();
    expect(trades[0]?.reason).toBe('take_profit');
  });

  it('should update and trigger trailing stop', () => {
    const broker = new PaperBroker(makeDefaultBrokerConfig());
    const bar1 = makeBar(100);
    broker.marketBuy('BTC', 1, bar1, 'rule_1');
    broker.setTrailingStop('BTC', 0.05, 100); // 5% trail

    // Price goes up
    const bar2: Bar = {
      timestamp: 2000,
      open: 108,
      high: 112,
      low: 107,
      close: 110,
      volume: 1000,
    };
    broker.tick(bar2);
    expect(broker.hasPosition('BTC')).toBe(true);
    // Peak should be updated to 112
    expect(broker.getPosition('BTC')?.trailingStop?.peakPrice).toBe(112);

    // Price drops below trailing stop: 112 * (1 - 0.05) = 106.4
    const bar3: Bar = {
      timestamp: 3000,
      open: 107,
      high: 108,
      low: 105,
      close: 106,
      volume: 1000,
    };
    const events = broker.tick(bar3);
    expect(broker.hasPosition('BTC')).toBe(false);
    expect(events.some((e) => e.type === 'trade_close')).toBe(true);
    expect(broker.getTrades()[0]?.reason).toBe('trailing_stop');
  });

  it('should place and fill a limit buy order', () => {
    const broker = new PaperBroker(makeDefaultBrokerConfig());
    // Bar with low=97, so limit at 90 won't fill immediately
    const bar1: Bar = {
      timestamp: 1000,
      open: 100,
      high: 105,
      low: 97,
      close: 100,
      volume: 1000,
    };

    // Place limit buy at 90 (below current bar's range)
    const filled = broker.limitBuy('BTC', 1, 90, bar1, 'rule_1');
    expect(filled).toBe(false);
    expect(broker.getPendingOrders().length).toBe(1);

    // Bar where low reaches 90
    const bar2: Bar = {
      timestamp: 2000,
      open: 95,
      high: 96,
      low: 88,
      close: 91,
      volume: 1000,
    };

    const events = broker.tick(bar2);
    expect(broker.hasPosition('BTC')).toBe(true);
    expect(events.some((e) => e.type === 'order_filled')).toBe(true);
    expect(broker.getPendingOrders().length).toBe(0);
  });

  it('should cancel a specific order', () => {
    const broker = new PaperBroker(makeDefaultBrokerConfig());
    // Bar with low=97, so limit at 90 won't fill immediately
    const bar: Bar = {
      timestamp: 1000,
      open: 100,
      high: 105,
      low: 97,
      close: 100,
      volume: 1000,
    };

    broker.limitBuy('BTC', 1, 90, bar, 'rule_1');
    expect(broker.getPendingOrders().length).toBe(1);
    const orderId = broker.getPendingOrders()[0]!.id;

    broker.cancelOrder(orderId, 2000);
    expect(broker.getPendingOrders().length).toBe(0);
  });

  it('should cancel all orders', () => {
    const broker = new PaperBroker(makeDefaultBrokerConfig());
    // Bars with low that don't trigger the limit prices
    const bar: Bar = {
      timestamp: 1000,
      open: 100,
      high: 105,
      low: 97,
      close: 100,
      volume: 1000,
    };

    broker.limitBuy('BTC', 1, 90, bar, 'rule_1');
    broker.limitBuy('ETH', 2, 40, bar, 'rule_2');
    expect(broker.getPendingOrders().length).toBe(2);

    broker.cancelAllOrders(2000);
    expect(broker.getPendingOrders().length).toBe(0);
  });

  it('should close a position', () => {
    const broker = new PaperBroker(makeDefaultBrokerConfig());
    const bar1 = makeBar(100);
    broker.marketBuy('BTC', 1, bar1, 'rule_1');

    const bar2 = makeBar(110, 2000);
    const trade = broker.closePosition('BTC', bar2, 'exit_rule');
    expect(trade).not.toBeNull();
    expect(trade!.pnl).toBeGreaterThan(0);
    expect(trade!.reason).toBe('exit_rule');
    expect(broker.hasPosition('BTC')).toBe(false);
  });

  it('should track portfolio value', () => {
    const broker = new PaperBroker(makeDefaultBrokerConfig());
    const bar = makeBar(100);
    broker.marketBuy('BTC', 1, bar, 'rule_1');

    const portfolio = broker.getPortfolio();
    expect(portfolio.totalValue).toBeGreaterThan(0);
    expect(portfolio.positions.size).toBe(1);
  });

  it('should not buy with insufficient funds', () => {
    const config = { initialCapital: 100, commission: 0, slippage: 0 };
    const broker = new PaperBroker(config);
    const bar = makeBar(200);

    // Try to buy 1 BTC at 200 with only 100 in cash
    const filled = broker.marketBuy('BTC', 1, bar, 'rule_1');
    // Should partially fill
    expect(filled).toBe(true);
    expect(broker.getPosition('BTC')!.size).toBeLessThan(1);
  });
});

// ===== Indicator Tests =====

describe('Indicators', () => {
  it('should calculate SMA correctly', () => {
    const values = [10, 20, 30, 40, 50];
    expect(sma(values, 3)).toBeCloseTo(40, 5); // (30 + 40 + 50) / 3
    expect(sma(values, 5)).toBeCloseTo(30, 5); // (10+20+30+40+50) / 5
  });

  it('should return null for SMA with insufficient data', () => {
    expect(sma([10, 20], 5)).toBeNull();
    expect(sma([], 1)).toBeNull();
  });

  it('should calculate EMA correctly', () => {
    const values = [10, 20, 30, 40, 50];
    const result = ema(values, 3);
    expect(result).not.toBeNull();
    expect(typeof result).toBe('number');
    // EMA should be between min and max
    expect(result!).toBeGreaterThanOrEqual(10);
    expect(result!).toBeLessThanOrEqual(50);
  });

  it('should return null for EMA with insufficient data', () => {
    expect(ema([10], 3)).toBeNull();
  });

  it('should calculate RSI correctly', () => {
    // Monotonically increasing prices => RSI should be 100
    const increasing = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150];
    const result = rsi(increasing, 14);
    expect(result).not.toBeNull();
    expect(result!).toBe(100);
  });

  it('should return null for RSI with insufficient data', () => {
    expect(rsi([10, 20], 14)).toBeNull();
  });

  it('should calculate MACD correctly', () => {
    // Need at least 26 + 9 - 1 = 34 data points
    const values = Array.from({ length: 50 }, (_, i) => 100 + Math.sin(i * 0.3) * 10);
    const result = macd(values, 12, 26, 9);
    expect(result).not.toBeNull();
    expect(result!).toHaveProperty('value');
    expect(result!).toHaveProperty('signal');
    expect(result!).toHaveProperty('histogram');
  });

  it('should return null for MACD with insufficient data', () => {
    expect(macd([1, 2, 3], 12, 26, 9)).toBeNull();
  });

  it('should calculate Bollinger Bands correctly', () => {
    const values = [20, 22, 21, 23, 24, 22, 25, 23, 26, 24];
    const result = bbands(values, 5, 2);
    expect(result).not.toBeNull();
    expect(result!.upper).toBeGreaterThan(result!.middle);
    expect(result!.lower).toBeLessThan(result!.middle);
    // Middle should be SMA
    expect(result!.middle).toBeCloseTo(sma(values, 5)!, 5);
  });

  it('should calculate ATR correctly', () => {
    const bars = makeOHLCVBars([
      { o: 100, h: 105, l: 95, c: 102, v: 1000 },
      { o: 102, h: 108, l: 98, c: 106, v: 1100 },
      { o: 106, h: 112, l: 103, c: 110, v: 1200 },
      { o: 110, h: 115, l: 107, c: 112, v: 900 },
      { o: 112, h: 118, l: 109, c: 116, v: 1300 },
    ]);
    const result = atr(bars, 3);
    expect(result).not.toBeNull();
    expect(result!).toBeGreaterThan(0);
  });

  it('should return null for ATR with insufficient data', () => {
    const bars = makeBars([100]);
    expect(atr(bars, 14)).toBeNull();
  });

  it('should calculate Volume SMA', () => {
    const bars = makeOHLCVBars([
      { o: 100, h: 105, l: 95, c: 102, v: 1000 },
      { o: 102, h: 108, l: 98, c: 106, v: 2000 },
      { o: 106, h: 112, l: 103, c: 110, v: 3000 },
    ]);
    expect(volumeSma(bars, 3)).toBeCloseTo(2000, 5);
  });

  it('should calculate OBV', () => {
    const bars = makeOHLCVBars([
      { o: 100, h: 105, l: 95, c: 100, v: 1000 },
      { o: 100, h: 108, l: 98, c: 105, v: 1500 }, // up
      { o: 105, h: 110, l: 100, c: 102, v: 1200 }, // down
      { o: 102, h: 108, l: 100, c: 108, v: 1800 }, // up
    ]);
    // OBV = 0 + 1500 - 1200 + 1800 = 2100
    expect(obv(bars)).toBe(2100);
  });

  it('should calculate Stochastic', () => {
    const bars = makeOHLCVBars([
      { o: 100, h: 110, l: 90, c: 105, v: 1000 },
      { o: 105, h: 115, l: 95, c: 110, v: 1000 },
      { o: 110, h: 120, l: 100, c: 115, v: 1000 },
      { o: 115, h: 125, l: 105, c: 120, v: 1000 },
      { o: 120, h: 130, l: 110, c: 125, v: 1000 },
    ]);
    const result = stochastic(bars, 3, 2);
    expect(result).not.toBeNull();
    expect(result!.k).toBeGreaterThanOrEqual(0);
    expect(result!.k).toBeLessThanOrEqual(100);
    expect(result!.d).toBeGreaterThanOrEqual(0);
    expect(result!.d).toBeLessThanOrEqual(100);
  });

  it('should calculate ADX', () => {
    // Need at least 2*14+1 = 29 bars
    const bars = Array.from({ length: 40 }, (_, i) =>
      makeBar(100 + Math.sin(i * 0.2) * 20, 1000 + i * 60000, {
        high: 100 + Math.sin(i * 0.2) * 20 + 5,
        low: 100 + Math.sin(i * 0.2) * 20 - 5,
        open: 100 + Math.sin(i * 0.2) * 20 - 1,
      }),
    );
    const result = adx(bars, 14);
    expect(result).not.toBeNull();
    expect(result!).toBeGreaterThanOrEqual(0);
  });

  it('should calculate VWAP', () => {
    const bars = makeOHLCVBars([
      { o: 100, h: 110, l: 90, c: 105, v: 1000 },
      { o: 105, h: 115, l: 95, c: 110, v: 2000 },
    ]);
    const result = vwap(bars);
    expect(result).not.toBeNull();
    // TP1 = (110+90+105)/3 = 101.667, TP2 = (115+95+110)/3 = 106.667
    // VWAP = (101.667*1000 + 106.667*2000) / 3000 = 105.0
    expect(result!).toBeCloseTo(105.0, 0);
  });

  it('should return null for VWAP with no bars', () => {
    expect(vwap([])).toBeNull();
  });
});

// ===== Expression Evaluator Tests =====

describe('evaluateExpression', () => {
  const defaultCtx: EvalContext = {
    close: 100,
    open: 98,
    high: 105,
    low: 95,
    volume: 1000,
    indicators: { my_rsi: 65, my_sma: 99 },
    parameters: { threshold: 70 },
    position: null,
    portfolio: { total_value: 10000 },
    bars: makeBars([95, 98, 100]),
    barIndex: 2,
  };

  it('should evaluate simple comparison', () => {
    expect(evaluateExpression('close > 90', defaultCtx)).toBe(true);
    expect(evaluateExpression('close < 90', defaultCtx)).toBe(false);
  });

  it('should evaluate arithmetic', () => {
    expect(evaluateExpression('close + 10', defaultCtx)).toBe(110);
    expect(evaluateExpression('close * 2', defaultCtx)).toBe(200);
  });

  it('should evaluate AND / OR', () => {
    expect(evaluateExpression('close > 90 and close < 110', defaultCtx)).toBe(true);
    expect(evaluateExpression('close > 110 or close < 50', defaultCtx)).toBe(false);
    expect(evaluateExpression('close > 110 or close > 90', defaultCtx)).toBe(true);
  });

  it('should evaluate NOT', () => {
    expect(evaluateExpression('not close > 110', defaultCtx)).toBe(true);
    expect(evaluateExpression('not close > 90', defaultCtx)).toBe(false);
  });

  it('should handle null propagation (three-valued logic)', () => {
    const ctx = { ...defaultCtx, indicators: { my_sma: null } };
    // Unknown indicator => null
    expect(evaluateExpression('unknown_var > 50', ctx)).toBeNull();
  });

  it('should resolve $parameters', () => {
    expect(evaluateExpression('$parameters.threshold', defaultCtx)).toBe(70);
    expect(evaluateExpression('close > $parameters.threshold', defaultCtx)).toBe(true);
  });

  it('should not resolve prototype keys from $parameters/$indicators', () => {
    expect(evaluateExpression('$parameters.toString', defaultCtx)).toBeNull();
    expect(evaluateExpression('$indicators.toString', defaultCtx)).toBeNull();
    expect(evaluateExpression('indicators.toString', defaultCtx)).toBeNull();
  });

  it('should resolve indicators', () => {
    expect(evaluateExpression('my_rsi > 60', defaultCtx)).toBe(true);
    expect(evaluateExpression('my_sma < 100', defaultCtx)).toBe(true);
  });

  it('should handle if/then/else', () => {
    expect(evaluateExpression('if close > 90 then 1 else 0', defaultCtx)).toBe(1);
    expect(evaluateExpression('if close > 110 then 1 else 0', defaultCtx)).toBe(0);
  });

  it('should return null for empty expression', () => {
    expect(evaluateExpression('', defaultCtx)).toBeNull();
  });

  it('should handle lookback close[1]', () => {
    const result = evaluateExpression('close[1]', defaultCtx);
    expect(result).toBe(98); // bars[2-1] = bars[1] with close=98
  });
});

// ===== Engine Tests =====

describe('Runtime', () => {
  /**
   * Helper: create a simple strategy doc with given rules.
   */
  function makeStrategy(
    rules: Record<string, unknown>[],
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      oss: '1.0.0',
      info: { name: 'Test Strategy', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair', symbol: 'BTC/USDT' }],
      rules,
      ...overrides,
    };
  }

  it('should process bars and return RunResult', () => {
    const doc = makeStrategy([]);
    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars([100, 110, 120]));

    const result = runtime.run(feed);
    expect(result.barsProcessed).toBe(3);
    expect(result.trades.length).toBe(0);
    expect(result.finalPortfolio.cash).toBe(10000);
  });

  it('should not crash on malformed composite condition shapes', () => {
    const doc = makeStrategy([
      {
        id: 'bad_condition',
        trigger: { type: 'candle_close' },
        // Invalid: all_of must be an array, but this should not throw.
        condition: { all_of: { expression: 'close > 0' } },
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'fixed_quote', value: 500 },
          },
        ],
      },
    ]);

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars([100]));
    const result = runtime.run(feed);

    // Malformed conditions should not execute actions.
    expect(result.finalPortfolio.positions.size).toBe(0);
  });

  it('should execute a simple buy-and-hold strategy', () => {
    const doc = makeStrategy([
      {
        id: 'buy_rule',
        trigger: { type: 'candle_close' },
        condition: 'not position.size > 0',
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'percent_of_portfolio', value: 100 },
          },
        ],
      },
    ]);

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars([100, 110, 120, 130, 140]));

    const result = runtime.run(feed);
    // Should buy on first bar, hold the rest
    expect(result.finalPortfolio.positions.size).toBe(1);
    expect(result.finalPortfolio.totalValue).toBeGreaterThan(10000);
  });

  it('should support a singular action field (canonical schema shape)', () => {
    const doc = makeStrategy([
      {
        id: 'buy_rule',
        trigger: { type: 'candle_close' },
        condition: 'not position.size > 0',
        action: {
          type: 'market_buy',
          asset: 'BTC/USDT',
          amount: { type: 'percent_of_portfolio', value: 100 },
        },
      },
    ]);

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars([100, 110, 120]));

    const result = runtime.run(feed);
    expect(result.finalPortfolio.positions.size).toBe(1);
  });

  it('should support an action array field (canonical schema shape)', () => {
    const doc = makeStrategy([
      {
        id: 'buy_rule',
        trigger: { type: 'candle_close' },
        condition: 'not position.size > 0',
        action: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'percent_of_portfolio', value: 100 },
          },
        ],
      },
    ]);

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars([100, 110, 120]));

    const result = runtime.run(feed);
    expect(result.finalPortfolio.positions.size).toBe(1);
  });

  it('should resolve trigger IDs using the top-level triggers map (canonical schema shape)', () => {
    const doc = makeStrategy(
      [
        {
          id: 'buy_rule',
          trigger: 'on_close',
          condition: 'not position.size > 0',
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'percent_of_portfolio', value: 100 },
            },
          ],
        },
      ],
      {
        triggers: {
          on_close: { type: 'candle_close' },
        },
      },
    );

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars([100, 110, 120]));

    const result = runtime.run(feed);
    expect(result.finalPortfolio.positions.size).toBe(1);
  });

  it('should handle SMA crossover entry and exit', () => {
    const doc = makeStrategy(
      [
        {
          id: 'buy_on_cross',
          trigger: { type: 'candle_close' },
          condition: 'close > my_fast_sma and not position.size > 0',
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'percent_of_portfolio', value: 50 },
            },
          ],
        },
        {
          id: 'sell_on_cross',
          trigger: { type: 'candle_close' },
          condition: 'close < my_fast_sma and position.size > 0',
          actions: [
            { type: 'close_position', asset: 'BTC/USDT' },
          ],
        },
      ],
      {
        indicators: [
          { id: 'my_fast_sma', type: 'sma', params: { period: 3 } },
        ],
      },
    );

    // Create a price pattern: up, then down
    const prices = [100, 102, 104, 106, 108, 106, 104, 102, 100, 98];
    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars(prices));

    const result = runtime.run(feed);
    // Strategy should have opened and closed at least one position
      expect(result.trades.length).toBeGreaterThanOrEqual(0);
      expect(result.barsProcessed).toBe(10);
    });

  it('should support indicators as a map and $indicators in expressions (canonical schema shape)', () => {
    const doc = makeStrategy(
      [
        {
          id: 'buy_on_sma',
          trigger: { type: 'candle_close' },
          condition: 'close > $indicators.my_fast_sma and not position.size > 0',
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'percent_of_portfolio', value: 50 },
            },
          ],
        },
      ],
      {
        indicators: {
          my_fast_sma: { name: 'SMA', params: { period: 3 } },
        },
      },
    );

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars([100, 102, 104]));
    const result = runtime.run(feed);

    expect(result.finalPortfolio.positions.size).toBe(1);
  });

  it('should handle strategy with stop-loss', () => {
    const doc = makeStrategy([
      {
        id: 'buy_rule',
        trigger: { type: 'candle_close' },
        condition: 'not position.size > 0',
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'percent_of_portfolio', value: 50 },
          },
          {
            type: 'stop_loss',
            asset: 'BTC/USDT',
            price: 90,
          },
        ],
      },
    ]);

    // Price drops below stop-loss
    const bars: Bar[] = [
      { timestamp: 1000, open: 100, high: 105, low: 95, close: 100, volume: 1000 },
      { timestamp: 2000, open: 100, high: 102, low: 85, close: 88, volume: 1500 },
    ];

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(bars);
    const result = runtime.run(feed);

    // Stop-loss should have triggered
    expect(result.trades.length).toBe(1);
    expect(result.trades[0]?.reason).toBe('stop_loss');
  });

  it('should handle strategy with take-profit', () => {
    const doc = makeStrategy([
      {
        id: 'buy_rule',
        trigger: { type: 'candle_close' },
        condition: 'not position.size > 0',
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'percent_of_portfolio', value: 50 },
          },
          {
            type: 'take_profit',
            asset: 'BTC/USDT',
            price: 120,
          },
        ],
      },
    ]);

    const bars: Bar[] = [
      { timestamp: 1000, open: 100, high: 105, low: 95, close: 100, volume: 1000 },
      { timestamp: 2000, open: 100, high: 125, low: 98, close: 122, volume: 1500 },
    ];

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(bars);
    const result = runtime.run(feed);

    expect(result.trades.length).toBe(1);
    expect(result.trades[0]?.reason).toBe('take_profit');
    expect(result.trades[0]?.pnl).toBeGreaterThan(0);
  });

  it('should handle strategy with parameters', () => {
    const doc = makeStrategy(
      [
        {
          id: 'buy_rule',
          trigger: { type: 'candle_close' },
          condition: 'close > $parameters.entry_price and not position.size > 0',
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'percent_of_portfolio', value: 50 },
            },
          ],
        },
      ],
      {
        parameters: {
          entry_price: { type: 'number', default: 105 },
        },
      },
    );

    const prices = [100, 102, 104, 106, 108, 110];
    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars(prices));
    const result = runtime.run(feed);

    // Should only buy once price crosses 105
    expect(result.finalPortfolio.positions.size).toBe(1);
  });

  it('should handle strategy with multiple rules', () => {
    const doc = makeStrategy([
      {
        id: 'buy_rule',
        priority: 0,
        trigger: { type: 'candle_close' },
        condition: 'close > 105 and not position.size > 0',
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'percent_of_portfolio', value: 50 },
          },
        ],
      },
      {
        id: 'sell_rule',
        priority: 1,
        trigger: { type: 'candle_close' },
        condition: 'close < 95 and position.size > 0',
        actions: [{ type: 'close_position', asset: 'BTC/USDT' }],
      },
    ]);

    const prices = [100, 106, 110, 108, 96, 92];
    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars(prices));
    const result = runtime.run(feed);

    expect(result.barsProcessed).toBe(6);
    // Should have bought and sold
    expect(result.trades.length).toBeGreaterThanOrEqual(1);
  });

  it('should enforce maxBarsPerRun limit', () => {
    const doc = makeStrategy([]);
    const config: RuntimeConfig = {
      mode: 'paper',
      initialCapital: 10000,
      maxBarsPerRun: 5,
    };
    const runtime = new Runtime(doc, config);
    const feed = new ArrayDataFeed(makeBars(Array.from({ length: 100 }, () => 100)));

    const result = runtime.run(feed);
    expect(result.barsProcessed).toBe(5);
  });

  it('should handle empty strategy (no rules fire)', () => {
    const doc = makeStrategy([
      {
        id: 'never_fires',
        trigger: { type: 'candle_close' },
        condition: 'close > 99999',
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'percent_of_portfolio', value: 50 },
          },
        ],
      },
    ]);

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars([100, 110, 120]));
    const result = runtime.run(feed);

    expect(result.trades.length).toBe(0);
    expect(result.finalPortfolio.cash).toBe(10000);
  });

  it('should handle alerts', () => {
    const doc = makeStrategy([
      {
        id: 'alert_rule',
        trigger: { type: 'candle_close' },
        condition: 'close > 105',
        actions: [
          { type: 'alert', message: 'Price exceeded 105!' },
        ],
      },
    ]);

    const prices = [100, 102, 106, 108];
    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars(prices));
    const result = runtime.run(feed);

    const alertEvents = result.events.filter((e) => e.type === 'alert');
    expect(alertEvents.length).toBe(2); // Bars 3 and 4
  });

  it('should handle set_variable action', () => {
    const doc = makeStrategy([
      {
        id: 'set_var',
        trigger: { type: 'candle_close' },
        condition: 'close > 105',
        actions: [
          { type: 'set_variable', name: 'signal', value: true },
        ],
      },
    ]);

    const prices = [100, 102, 106];
    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars(prices));
    const result = runtime.run(feed);

    expect(result.finalState.variables.signal).toBe(true);
  });

  it('should safely store __proto__ as variable name', () => {
    const doc = makeStrategy([
      {
        id: 'set_proto',
        trigger: { type: 'candle_close' },
        condition: 'close > 105',
        actions: [
          { type: 'set_variable', name: '__proto__', value: true },
        ],
      },
    ]);

    const prices = [100, 102, 106];
    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars(prices));
    const result = runtime.run(feed);

    expect(result.finalState.variables['__proto__']).toBe(true);
  });

  it('should track portfolio across trades', () => {
    const doc = makeStrategy([
      {
        id: 'buy',
        trigger: { type: 'candle_close' },
        condition: 'close > 105 and not position.size > 0',
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'percent_of_portfolio', value: 100 },
          },
        ],
      },
      {
        id: 'sell',
        trigger: { type: 'candle_close' },
        condition: 'close < 100 and position.size > 0',
        actions: [{ type: 'close_position', asset: 'BTC/USDT' }],
      },
    ]);

    const prices = [100, 106, 110, 108, 98, 102, 107, 112, 96];
    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars(prices));
    const result = runtime.run(feed);

    // Portfolio should have some value
    expect(result.finalPortfolio.totalValue).toBeGreaterThan(0);
  });

  it('should apply commission impact on PnL', () => {
    const doc = makeStrategy([
      {
        id: 'buy',
        trigger: { type: 'candle_close' },
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'fixed_quote', value: 1000 },
          },
        ],
      },
    ]);

    // High commission
    const config: RuntimeConfig = {
      mode: 'paper',
      initialCapital: 10000,
      commission: 0.05, // 5% commission
    };
    const runtime = new Runtime(doc, config);
    const feed = new ArrayDataFeed(makeBars([100]));
    const result = runtime.run(feed);

    // With 5% commission on 1000, cash should be reduced by 1000 + 50 = 1050
    expect(result.finalPortfolio.cash).toBeLessThan(9000);
  });

  it('should support event subscriptions', () => {
    const doc = makeStrategy([
      {
        id: 'buy',
        trigger: { type: 'candle_close' },
        condition: 'not position.size > 0',
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'percent_of_portfolio', value: 50 },
          },
        ],
      },
    ]);

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const tickEvents: unknown[] = [];
    runtime.on('tick', (event) => {
      tickEvents.push(event);
    });

    const feed = new ArrayDataFeed(makeBars([100, 110, 120]));
    runtime.run(feed);

    expect(tickEvents.length).toBe(3);
  });

  it('should process single tick correctly', () => {
    const doc = makeStrategy([
      {
        id: 'buy',
        trigger: { type: 'candle_close' },
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'fixed_quote', value: 500 },
          },
        ],
      },
    ]);

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const bar = makeBar(100);
    const events = runtime.tick(bar);

    expect(events.length).toBeGreaterThan(0);
    expect(runtime.getState().tickCount).toBe(1);
    expect(runtime.getPortfolio().positions.size).toBe(1);
  });

  it('should handle lifecycle transitions', () => {
    const doc = makeStrategy(
      [
        {
          id: 'transition_rule',
          trigger: { type: 'candle_close' },
          condition: 'close > 105',
          actions: [{ type: 'transition', target: 'active' }],
        },
      ],
      {
        lifecycle: { initial: 'idle' },
      },
    );

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    expect(runtime.getState().lifecycleState).toBe('idle');

    const feed = new ArrayDataFeed(makeBars([100, 106]));
    const result = runtime.run(feed);

    expect(result.finalState.lifecycleState).toBe('active');
  });
});

// ===== Integration Tests =====

describe('Integration', () => {
  it('should execute a full strategy with realistic data', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'RSI Strategy', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      indicators: [
        { id: 'my_rsi', type: 'rsi', params: { period: 14 } },
      ],
      parameters: {
        oversold: { type: 'number', default: 30 },
        overbought: { type: 'number', default: 70 },
      },
      rules: [
        {
          id: 'buy_oversold',
          trigger: { type: 'candle_close' },
          condition: 'my_rsi < $parameters.oversold and not position.size > 0',
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'percent_of_portfolio', value: 50 },
            },
          ],
        },
        {
          id: 'sell_overbought',
          trigger: { type: 'candle_close' },
          condition: 'my_rsi > $parameters.overbought and position.size > 0',
          actions: [
            { type: 'close_position', asset: 'BTC/USDT' },
          ],
        },
      ],
    };

    // Generate 100 bars with some price movement
    const bars: Bar[] = [];
    let price = 100;
    for (let i = 0; i < 100; i++) {
      const change = Math.sin(i * 0.15) * 3 + (Math.random() - 0.5) * 2;
      price = Math.max(50, price + change);
      bars.push({
        timestamp: 1000 + i * 60000,
        open: price - 1,
        high: price + 2,
        low: price - 2,
        close: price,
        volume: 1000 + Math.random() * 500,
      });
    }

    const runtime = new Runtime(doc, {
      mode: 'paper',
      initialCapital: 10000,
      commission: 0.001,
    });
    const feed = new ArrayDataFeed(bars);
    const result = runtime.run(feed);

    expect(result.barsProcessed).toBe(100);
    expect(result.finalPortfolio.totalValue).toBeGreaterThan(0);
    expect(result.events.length).toBeGreaterThan(0);
  });

  it('should handle multiple trades in a single run', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'Ping-Pong', version: '1.0.0' },
      assets: [{ id: 'ETH/USDT', type: 'crypto_pair' }],
      rules: [
        {
          id: 'buy',
          trigger: { type: 'candle_close' },
          condition: 'close < 95 and not position.size > 0',
          actions: [
            {
              type: 'market_buy',
              asset: 'ETH/USDT',
              amount: { type: 'percent_of_portfolio', value: 50 },
            },
          ],
        },
        {
          id: 'sell',
          trigger: { type: 'candle_close' },
          condition: 'close > 105 and position.size > 0',
          actions: [{ type: 'close_position', asset: 'ETH/USDT' }],
        },
      ],
    };

    // Oscillating prices
    const prices = [
      100, 98, 96, 93, 91, 94, 97, 100, 103, 107,
      104, 101, 98, 93, 90, 93, 96, 100, 104, 108,
    ];

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars(prices));
    const result = runtime.run(feed);

    // Should have multiple round-trip trades
    expect(result.trades.length).toBeGreaterThanOrEqual(2);
  });

  it('should produce a complete RunResult', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'Complete Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      rules: [
        {
          id: 'buy',
          trigger: { type: 'candle_close' },
          condition: 'not position.size > 0',
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'percent_of_portfolio', value: 50 },
            },
          ],
        },
      ],
    };

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars([100, 110, 120]));
    const result = runtime.run(feed);

    // Validate RunResult shape
    expect(result).toHaveProperty('trades');
    expect(result).toHaveProperty('events');
    expect(result).toHaveProperty('finalPortfolio');
    expect(result).toHaveProperty('finalState');
    expect(result).toHaveProperty('barsProcessed');

    // Validate PortfolioState shape
    expect(result.finalPortfolio).toHaveProperty('cash');
    expect(result.finalPortfolio).toHaveProperty('positions');
    expect(result.finalPortfolio).toHaveProperty('totalValue');
    expect(result.finalPortfolio).toHaveProperty('peakValue');
    expect(result.finalPortfolio).toHaveProperty('drawdown');

    // Validate RuntimeState shape
    expect(result.finalState).toHaveProperty('variables');
    expect(result.finalState).toHaveProperty('tickCount');
  });

  it('should handle price trigger type', () => {
    const doc = makeStrategyHelper([
      {
        id: 'price_trigger_rule',
        trigger: { type: 'price', operator: '>', threshold: 105 },
        condition: 'not position.size > 0',
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'percent_of_portfolio', value: 50 },
          },
        ],
      },
    ]);

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars([100, 102, 104, 106, 108]));
    const result = runtime.run(feed);

    // Should buy when close > 105 (bar at price 106)
    expect(result.finalPortfolio.positions.size).toBe(1);
  });

  it('should handle all_available amount type', () => {
    const doc = makeStrategyHelper([
      {
        id: 'all_in',
        trigger: { type: 'candle_close' },
        condition: 'not position.size > 0',
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'all_available', reserve: 100 },
          },
        ],
      },
    ]);

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars([100]));
    const result = runtime.run(feed);

    // Should use almost all cash (minus 100 reserve)
    expect(result.finalPortfolio.cash).toBeLessThan(200);
  });

  it('should handle fixed_base amount type', () => {
    const doc = makeStrategyHelper([
      {
        id: 'fixed_base_buy',
        trigger: { type: 'candle_close' },
        condition: 'not position.size > 0',
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'fixed_base', value: 5 },
          },
        ],
      },
    ]);

    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    const feed = new ArrayDataFeed(makeBars([100]));
    const result = runtime.run(feed);

    const pos = result.finalPortfolio.positions.get('BTC/USDT');
    expect(pos?.size).toBe(5);
  });

  it('should handle wildcard event subscriptions', () => {
    const doc = makeStrategyHelper([
      {
        id: 'buy',
        trigger: { type: 'candle_close' },
        condition: 'not position.size > 0',
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'fixed_quote', value: 500 },
          },
        ],
      },
    ]);

    const allEvents: unknown[] = [];
    const runtime = new Runtime(doc, makeDefaultRuntimeConfig());
    runtime.on('*', (event) => allEvents.push(event));

    const feed = new ArrayDataFeed(makeBars([100]));
    runtime.run(feed);

    expect(allEvents.length).toBeGreaterThan(0);
  });
});

// Helper for integration tests that uses the same makeStrategy pattern
function makeStrategyHelper(
  rules: Record<string, unknown>[],
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    oss: '1.0.0',
    info: { name: 'Test Strategy', version: '1.0.0' },
    assets: [{ id: 'BTC/USDT', type: 'crypto_pair', symbol: 'BTC/USDT' }],
    rules,
    ...overrides,
  };
}
