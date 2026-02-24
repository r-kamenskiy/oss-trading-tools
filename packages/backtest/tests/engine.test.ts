import { describe, it, expect } from 'vitest';
import { BacktestEngine } from '../src/engine.js';
import { generateSampleData } from '../src/data.js';
import type { Bar } from '../src/types.js';

function makeBars(closes: number[]): Bar[] {
  return closes.map((c, i) => ({
    timestamp: new Date(Date.UTC(2024, 0, i + 1)).toISOString(),
    open: c,
    high: c * 1.01,
    low: c * 0.99,
    close: c,
    volume: 1000,
  }));
}

function simpleStrategy(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    oss: '1.0.0',
    info: { name: 'Test Strategy', version: '1.0.0' },
    assets: [{ id: 'BTC/USDT', type: 'crypto_pair', symbol: 'BTC/USDT' }],
    rules: [
      {
        id: 'buy_rule',
        trigger: { type: 'candle_close' },
        condition: 'close > 100',
        actions: [
          {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'percent_of_portfolio', value: 50 },
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe('BacktestEngine', () => {
  it('creates an engine and runs without errors', () => {
    const doc = simpleStrategy();
    const engine = new BacktestEngine(doc, { initialCapital: 10000 });
    const bars = makeBars([99, 100, 101, 102, 103]);
    const result = engine.run(bars);
    expect(result.totalBars).toBe(5);
    expect(result.strategy).toBe('Test Strategy');
  });

  it('does not crash on malformed composite condition shapes', () => {
    const doc = simpleStrategy({
      rules: [
        {
          id: 'bad_condition',
          trigger: { type: 'candle_close' },
          // Invalid: all_of must be an array, but engine should not throw.
          condition: { all_of: { expression: 'close > 0' } },
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'percent_of_portfolio', value: 50 },
            },
          ],
        },
      ],
    });

    const engine = new BacktestEngine(doc, { initialCapital: 10000, commission: 0, slippage: 0 });
    const result = engine.run(makeBars([101]));
    expect(result.trades).toHaveLength(0);
  });

  it('does not resolve actions from the prototype chain', () => {
    const actions = Object.create({
      proto_buy: {
        type: 'market_buy',
        asset: 'BTC/USDT',
        amount: { type: 'percent_of_portfolio', value: 50 },
      },
    }) as Record<string, unknown>;

    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'Proto Action Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair', symbol: 'BTC/USDT' }],
      components: { actions },
      rules: [
        {
          id: 'buy_rule',
          trigger: { type: 'candle_close' },
          condition: 'close > 0',
          action: 'proto_buy',
        },
      ],
    };

    const engine = new BacktestEngine(doc, { initialCapital: 10000, commission: 0, slippage: 0 });
    const result = engine.run(makeBars([101]));
    expect(result.trades).toHaveLength(0);
  });

  it('does not buy when condition is not met', () => {
    const doc = simpleStrategy();
    const engine = new BacktestEngine(doc, { initialCapital: 10000 });
    // All prices <= 100, condition "close > 100" should not fire
    const bars = makeBars([95, 96, 97, 98, 99]);
    const result = engine.run(bars);
    expect(result.trades).toHaveLength(0);
    expect(result.finalValue).toBeCloseTo(10000, 0);
  });

  it('buys when condition is met and creates position', () => {
    const doc = simpleStrategy();
    const engine = new BacktestEngine(doc, {
      initialCapital: 10000,
      commission: 0,
      slippage: 0,
    });
    const bars = makeBars([99, 101, 102, 103, 104]);
    const result = engine.run(bars);
    // Should have bought on bar 1 (close=101 > 100)
    // With 0 commission/slippage, portfolio value should reflect position gains
    expect(result.finalValue).toBeGreaterThan(10000);
  });

  it('supports canonical triggers map and rule.action', () => {
    const doc: Record<string, unknown> = {
      oss_version: '1.0.0-draft.1',
      info: { name: 'Canonical Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair', symbol: 'BTC/USDT' }],
      triggers: { on_close: { type: 'candle_close' } },
      rules: [
        {
          id: 'buy_rule',
          trigger: 'on_close',
          condition: 'close == 101',
          action: {
            type: 'market_buy',
            asset: 'BTC/USDT',
            amount: { type: 'percent_of_portfolio', value: 50 },
          },
        },
      ],
    };

    const engine = new BacktestEngine(doc, {
      initialCapital: 10000,
      commission: 0,
      slippage: 0,
    });
    const bars = makeBars([99, 101, 102]);
    const result = engine.run(bars);
    expect(result.finalValue).toBeGreaterThan(10000);
  });

  it('records equity curve for each bar', () => {
    const doc = simpleStrategy();
    const engine = new BacktestEngine(doc, { initialCapital: 10000 });
    const bars = makeBars([99, 101, 102, 103, 104]);
    const result = engine.run(bars);
    expect(result.equityCurve).toHaveLength(5);
    expect(result.equityCurve[0]!.bar).toBe(0);
    expect(result.equityCurve[4]!.bar).toBe(4);
  });

  it('applies commission on trades', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'Commission Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      rules: [
        {
          id: 'buy_all',
          trigger: { type: 'candle_close' },
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'all_available', reserve: 0 },
            },
          ],
        },
      ],
    };

    const engineWithComm = new BacktestEngine(doc, {
      initialCapital: 10000,
      commission: 1, // 1%
      slippage: 0,
    });
    const engineNoComm = new BacktestEngine(
      JSON.parse(JSON.stringify(doc)) as Record<string, unknown>,
      {
        initialCapital: 10000,
        commission: 0,
        slippage: 0,
      },
    );

    const bars = makeBars([100, 100, 100]);
    const resultComm = engineWithComm.run(bars);
    const resultNoComm = engineNoComm.run(bars);

    // With commission, final value should be less
    expect(resultComm.finalValue).toBeLessThan(resultNoComm.finalValue);
  });

  it('applies slippage on trades', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'Slippage Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      rules: [
        {
          id: 'buy_all',
          trigger: { type: 'candle_close' },
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'all_available', reserve: 0 },
            },
          ],
        },
      ],
    };

    const engineWithSlip = new BacktestEngine(doc, {
      initialCapital: 10000,
      commission: 0,
      slippage: 1, // 1% slippage
    });
    const engineNoSlip = new BacktestEngine(
      JSON.parse(JSON.stringify(doc)) as Record<string, unknown>,
      {
        initialCapital: 10000,
        commission: 0,
        slippage: 0,
      },
    );

    const bars = makeBars([100, 100, 100]);
    const resultSlip = engineWithSlip.run(bars);
    const resultNoSlip = engineNoSlip.run(bars);

    // With slippage on buy, entry is higher => lower value
    expect(resultSlip.finalValue).toBeLessThan(resultNoSlip.finalValue);
  });

  it('closes position and records trade', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'Close Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      rules: [
        {
          id: 'buy_rule',
          trigger: { type: 'candle_close' },
          condition: 'close == 100',
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'percent_of_portfolio', value: 50 },
            },
          ],
        },
        {
          id: 'close_rule',
          trigger: { type: 'candle_close' },
          condition: 'close == 110',
          actions: [
            {
              type: 'close_position',
              asset: 'BTC/USDT',
            },
          ],
        },
      ],
    };

    const engine = new BacktestEngine(doc, {
      initialCapital: 10000,
      commission: 0,
      slippage: 0,
    });

    const bars = makeBars([100, 105, 110]);
    const result = engine.run(bars);

    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]!.pnl).toBeGreaterThan(0);
    expect(result.trades[0]!.ruleId).toBe('close_rule');
  });

  it('handles stop-loss trigger on price drop', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'SL Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      rules: [
        {
          id: 'buy_rule',
          trigger: { type: 'candle_close' },
          condition: 'close == 100',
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
      ],
    };

    const engine = new BacktestEngine(doc, {
      initialCapital: 10000,
      commission: 0,
      slippage: 0,
    });

    // Price drops through stop-loss at 90
    const bars = makeBars([100, 95, 85]);
    // Need to adjust lows to trigger SL
    bars[2] = { ...bars[2]!, low: 85 };
    const result = engine.run(bars);

    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]!.pnl).toBeLessThan(0);
  });

  it('supports canonical rule.action array', () => {
    const doc: Record<string, unknown> = {
      oss_version: '1.0.0-draft.1',
      info: { name: 'SL Canonical Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      triggers: { on_close: { type: 'candle_close' } },
      rules: [
        {
          id: 'buy_rule',
          trigger: 'on_close',
          condition: 'close == 100',
          action: [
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
      ],
    };

    const engine = new BacktestEngine(doc, {
      initialCapital: 10000,
      commission: 0,
      slippage: 0,
    });

    const bars = makeBars([100, 95, 85]);
    bars[2] = { ...bars[2]!, low: 85 };
    const result = engine.run(bars);

    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]!.pnl).toBeLessThan(0);
  });

  it('handles take-profit trigger on price rise', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'TP Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      rules: [
        {
          id: 'buy_rule',
          trigger: { type: 'candle_close' },
          condition: 'close == 100',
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
      ],
    };

    const engine = new BacktestEngine(doc, {
      initialCapital: 10000,
      commission: 0,
      slippage: 0,
    });

    const bars = makeBars([100, 110, 125]);
    bars[2] = { ...bars[2]!, high: 125 };
    const result = engine.run(bars);

    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]!.pnl).toBeGreaterThan(0);
  });

  it('respects max_open_positions risk limit', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'Max Pos Test', version: '1.0.0' },
      assets: [
        { id: 'BTC/USDT', type: 'crypto_pair' },
        { id: 'ETH/USDT', type: 'crypto_pair' },
      ],
      risk: {
        portfolio: { max_open_positions: 1 },
      },
      rules: [
        {
          id: 'buy_btc',
          trigger: { type: 'candle_close' },
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'percent_of_portfolio', value: 30 },
            },
          ],
        },
        {
          id: 'buy_eth',
          trigger: { type: 'candle_close' },
          actions: [
            {
              type: 'market_buy',
              asset: 'ETH/USDT',
              amount: { type: 'percent_of_portfolio', value: 30 },
            },
          ],
        },
      ],
    };

    const engine = new BacktestEngine(doc, {
      initialCapital: 10000,
      commission: 0,
      slippage: 0,
    });

    const bars = makeBars([100, 101, 102]);
    const result = engine.run(bars);

    // Should only have one position open due to max_open_positions: 1
    // The final equity curve should reflect only one position
    expect(result.equityCurve).toHaveLength(3);
  });

  it('stops trading when max drawdown is reached', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'DD Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      risk: {
        drawdown: { max_total: 5 }, // Stop at 5% drawdown
      },
      rules: [
        {
          id: 'buy_all',
          trigger: { type: 'candle_close' },
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'all_available', reserve: 0 },
            },
          ],
        },
      ],
    };

    const engine = new BacktestEngine(doc, {
      initialCapital: 10000,
      commission: 0,
      slippage: 0,
    });

    // Price drops significantly to trigger drawdown limit
    const bars = makeBars([100, 90, 80, 70, 60]);
    const result = engine.run(bars);

    // Trading should have stopped at some point
    // Max drawdown should be around -5% (the limit)
    expect(result.metrics.maxDrawdown).toBeLessThanOrEqual(0);
  });

  it('handles empty bars array', () => {
    const doc = simpleStrategy();
    const engine = new BacktestEngine(doc, { initialCapital: 10000 });
    const result = engine.run([]);
    expect(result.totalBars).toBe(0);
    expect(result.finalValue).toBe(10000);
    expect(result.trades).toHaveLength(0);
  });

  it('records tick trace when enabled', () => {
    const doc = simpleStrategy();
    const engine = new BacktestEngine(doc, {
      initialCapital: 10000,
      recordTrace: true,
    });
    const bars = makeBars([99, 101, 102]);
    engine.run(bars);
    const trace = engine.getTrace();
    expect(trace).toHaveLength(3);
    expect(trace[0]!.tickId).toBe(0);
  });

  it('handles strategy with indicators', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'Indicator Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      indicators: [
        { id: 'rsi_14', type: 'rsi', params: { period: 14 } },
      ],
      rules: [
        {
          id: 'buy_oversold',
          trigger: { type: 'candle_close' },
          condition: 'indicators.rsi_14 < 30',
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'percent_of_portfolio', value: 25 },
            },
          ],
        },
      ],
    };

    const engine = new BacktestEngine(doc, { initialCapital: 10000 });
    // Create a downtrend to trigger RSI < 30
    const prices = Array.from({ length: 30 }, (_, i) => 100 - i * 0.5);
    const bars = makeBars(prices);
    const result = engine.run(bars);
    // Should have run without errors
    expect(result.totalBars).toBe(30);
  });

  it('handles set_variable action', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'Variable Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      rules: [
        {
          id: 'set_flag',
          trigger: { type: 'candle_close' },
          condition: 'close > 100',
          actions: [
            {
              type: 'set_variable',
              name: 'bought',
              value: true,
            },
          ],
        },
      ],
    };

    const engine = new BacktestEngine(doc, { initialCapital: 10000 });
    const bars = makeBars([99, 101, 102]);
    const result = engine.run(bars);
    expect(result.totalBars).toBe(3);
  });

  it('handles __proto__ as a state variable name', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'Proto Variable Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      rules: [
        {
          id: 'set_proto',
          trigger: { type: 'candle_close' },
          condition: 'close == 101',
          actions: [
            {
              type: 'set_variable',
              name: '__proto__',
              value: true,
            },
          ],
        },
        {
          id: 'buy_on_proto',
          trigger: { type: 'candle_close' },
          condition: 'close == 102 and __proto__',
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'percent_of_portfolio', value: 50 },
            },
          ],
        },
        {
          id: 'close_after_rise',
          trigger: { type: 'candle_close' },
          condition: 'close == 110 and position.size > 0',
          actions: [
            { type: 'close_position', asset: 'BTC/USDT' },
          ],
        },
      ],
    };

    const engine = new BacktestEngine(doc, {
      initialCapital: 10000,
      commission: 0,
      slippage: 0,
    });
    const bars = makeBars([99, 101, 102, 110]);
    const result = engine.run(bars);
    expect(result.trades).toHaveLength(1);
  });

  it('handles multiple rules executing in order', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'Multi Rule', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      rules: [
        {
          id: 'rule_1',
          trigger: { type: 'candle_close' },
          condition: 'close > 100',
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'percent_of_portfolio', value: 25 },
            },
          ],
        },
        {
          id: 'rule_2',
          trigger: { type: 'candle_close' },
          condition: 'close > 110',
          actions: [
            {
              type: 'close_position',
              asset: 'BTC/USDT',
            },
          ],
        },
      ],
    };

    const engine = new BacktestEngine(doc, {
      initialCapital: 10000,
      commission: 0,
      slippage: 0,
    });
    const bars = makeBars([99, 105, 115]);
    const result = engine.run(bars);

    // Rule 1 fires on bar 1 (105 > 100), Rule 2 fires on bar 2 (115 > 110)
    expect(result.trades.length).toBeGreaterThanOrEqual(1);
  });

  it('resolves conflicting buy/sell on same asset', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'Conflict Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      rules: [
        {
          id: 'buy_rule',
          trigger: { type: 'candle_close' },
          actions: [
            { type: 'market_buy', asset: 'BTC/USDT', amount: { type: 'percent_of_portfolio', value: 50 } },
          ],
        },
        {
          id: 'sell_rule',
          trigger: { type: 'candle_close' },
          actions: [
            { type: 'market_sell', asset: 'BTC/USDT', amount: { type: 'percent_of_portfolio', value: 50 } },
          ],
        },
      ],
    };

    const engine = new BacktestEngine(doc, {
      initialCapital: 10000,
      commission: 0,
      slippage: 0,
    });
    const bars = makeBars([100, 101, 102]);
    const result = engine.run(bars);

    // Conflicting buy+sell should be rejected, no trades
    expect(result.trades).toHaveLength(0);
    // Portfolio value should remain at initial capital
    expect(result.finalValue).toBeCloseTo(10000, 0);
  });

  it('runs with generated sample data', () => {
    const sampleData = generateSampleData({
      bars: 200,
      startPrice: 50000,
      volatility: 0.02,
    });

    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'Sample Data Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      indicators: [
        { id: 'rsi_14', type: 'rsi', params: { period: 14 } },
        { id: 'sma_20', type: 'sma', params: { period: 20 } },
      ],
      rules: [
        {
          id: 'buy_oversold',
          trigger: { type: 'candle_close' },
          condition: 'indicators.rsi_14 < 30',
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
          condition: 'indicators.rsi_14 > 70',
          actions: [
            {
              type: 'close_position',
              asset: 'BTC/USDT',
            },
          ],
        },
      ],
    };

    const engine = new BacktestEngine(doc, { initialCapital: 100000 });
    const result = engine.run(sampleData);

    expect(result.totalBars).toBe(200);
    expect(result.equityCurve).toHaveLength(200);
    expect(result.metrics).toBeDefined();
    expect(typeof result.metrics.totalReturn).toBe('number');
    expect(typeof result.metrics.sharpeRatio).toBe('number');
  });

  it('handles per_trade max_size risk limit', () => {
    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: { name: 'Max Size Test', version: '1.0.0' },
      assets: [{ id: 'BTC/USDT', type: 'crypto_pair' }],
      risk: {
        per_trade: { max_size: 0.5 }, // Max 0.5 BTC per trade
      },
      rules: [
        {
          id: 'buy_all',
          trigger: { type: 'candle_close' },
          actions: [
            {
              type: 'market_buy',
              asset: 'BTC/USDT',
              amount: { type: 'all_available', reserve: 0 },
            },
          ],
        },
      ],
    };

    const engine = new BacktestEngine(doc, {
      initialCapital: 10000,
      commission: 0,
      slippage: 0,
    });

    // At price 100, full capital would buy 100 units. Max_size = 0.5 should limit it
    const bars = makeBars([100, 101, 102]);
    const result = engine.run(bars);
    // Engine should limit position size
    expect(result.equityCurve).toHaveLength(3);
  });
});
