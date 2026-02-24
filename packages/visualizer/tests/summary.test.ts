import { describe, it, expect } from 'vitest';
import { generateSummary } from '../src/summary.js';

/** Complete strategy document (AAPL RSI Mean Reversion) */
const completeDoc = {
  info: {
    name: 'AAPL RSI Mean Reversion',
    version: '1.0.0',
    description: 'Buy when RSI oversold, sell when overbought with trend filter',
    author: 'demo_user',
    tags: ['mean-reversion', 'rsi', 'equities'],
  },
  assets: [
    { id: 'aapl', type: 'equity', symbol: 'AAPL' },
  ],
  triggers: {
    daily_close: {
      type: 'candle_close',
      data_source: 'aapl_daily',
    },
  },
  indicators: {
    rsi_14: { name: 'RSI', params: { period: 14, source: 'close' } },
    sma_200: { name: 'SMA', params: { period: 200, source: 'close' } },
  },
  rules: [
    {
      id: 'buy_oversold',
      trigger: 'daily_close',
      condition: {
        all_of: [
          { expression: 'rsi_14 < 30' },
          { expression: 'close > sma_200' },
        ],
      },
      action: {
        type: 'market_buy',
        asset: 'aapl',
        amount: { type: 'percent_of_portfolio', value: 5 },
      },
    },
    {
      id: 'sell_overbought',
      trigger: 'daily_close',
      condition: { expression: 'rsi_14 > 70' },
      action: {
        type: 'close_position',
        asset: 'aapl',
        percent: 100,
      },
    },
  ],
  risk: {
    per_trade: {
      max_size: { type: 'percent_of_equity', value: 5 },
      stop_loss: { variant: 'percent', percent: 5, from: 'entry_price' },
      take_profit: { variant: 'percent', percent: 10 },
    },
    portfolio: {
      max_open_positions: 1,
    },
  },
};

/** Minimal strategy document */
const minimalDoc = {
  info: {
    name: 'Minimal',
    version: '0.1.0',
  },
  assets: [{ id: 'btc', type: 'crypto_pair', base: 'BTC', quote: 'USDT' }],
  triggers: {},
  rules: [],
};

/** Strategy with lifecycle */
const lifecycleDoc = {
  info: {
    name: 'Lifecycle Strategy',
    version: '1.0.0',
    description: 'Three-phase strategy',
  },
  assets: [{ id: 'btc_usdt', type: 'crypto_pair', base: 'BTC', quote: 'USDT' }],
  triggers: {},
  rules: [
    {
      id: 'accumulate_buy',
      trigger: 'weekly_dca',
      condition: { expression: 'rsi_14 < 40' },
      action: { type: 'market_buy', asset: 'btc_usdt', amount: { type: 'fixed_quote', value: 200 } },
    },
  ],
  lifecycle: {
    initial: 'accumulate',
    states: {
      accumulate: { description: 'DCA buy' },
      hold: { description: 'Monitor' },
      distribute: { description: 'Scale out' },
    },
  },
  risk: {
    drawdown: {
      max_total: { type: 'percent', value: 30 },
    },
  },
};

describe('generateSummary', () => {
  it('generates complete strategy summary', () => {
    const summary = generateSummary(completeDoc);
    expect(summary).toContain('Strategy: AAPL RSI Mean Reversion');
    expect(summary).toContain('Version: 1.0.0');
    expect(summary).toContain('Description: Buy when RSI oversold');
    expect(summary).toContain('Author: demo_user');
    expect(summary).toContain('Tags: mean-reversion, rsi, equities');
    expect(summary).toContain('AAPL (equity)');
    expect(summary).toContain('daily_close (candle_close');
    expect(summary).toContain('RSI(14)');
    expect(summary).toContain('SMA(200)');
    expect(summary).toContain('2 total');
    expect(summary).toContain('1 entry');
    expect(summary).toContain('1 exit');
    expect(summary).toContain('Risk Management:');
    expect(summary).toContain('Stop-loss: 5% from entry_price');
    expect(summary).toContain('Take-profit: 10%');
    expect(summary).toContain('Max position size: 5% of equity');
    expect(summary).toContain('Max open positions: 1');
  });

  it('generates minimal strategy summary', () => {
    const summary = generateSummary(minimalDoc);
    expect(summary).toContain('Strategy: Minimal');
    expect(summary).toContain('Version: 0.1.0');
    expect(summary).toContain('BTC/USDT (crypto_pair)');
    // Should not include sections that don't exist
    expect(summary).not.toContain('Description:');
    expect(summary).not.toContain('Author:');
    expect(summary).not.toContain('Tags:');
    expect(summary).not.toContain('Risk Management:');
  });

  it('includes lifecycle information', () => {
    const summary = generateSummary(lifecycleDoc);
    expect(summary).toContain('Lifecycle: 3 states');
    expect(summary).toContain('initial: accumulate');
    expect(summary).toContain('accumulate');
    expect(summary).toContain('hold');
    expect(summary).toContain('distribute');
  });

  it('includes drawdown risk', () => {
    const summary = generateSummary(lifecycleDoc);
    expect(summary).toContain('Max drawdown: 30%');
  });

  it('classifies rules correctly (entry/exit)', () => {
    const summary = generateSummary(completeDoc);
    expect(summary).toContain('Entry (buy_oversold)');
    expect(summary).toContain('Exit (sell_overbought)');
  });

  it('formats conditions as readable text', () => {
    const summary = generateSummary(completeDoc);
    expect(summary).toContain('rsi_14 < 30 AND close > sma_200');
    expect(summary).toContain('rsi_14 > 70');
  });

  it('formats actions with amount details', () => {
    const summary = generateSummary(completeDoc);
    expect(summary).toContain('5% of portfolio');
    expect(summary).toContain('close_position');
    expect(summary).toContain('100%');
  });

  it('handles ATR stop loss', () => {
    const doc = {
      info: { name: 'ATR SL', version: '1.0.0' },
      assets: [],
      triggers: {},
      rules: [],
      risk: {
        per_trade: {
          stop_loss: { variant: 'atr', atr_period: 14, multiplier: 2.0 },
        },
      },
    };
    const summary = generateSummary(doc);
    expect(summary).toContain('Stop-loss: 2x ATR(14)');
  });
});
