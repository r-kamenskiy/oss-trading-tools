import { describe, it, expect } from 'vitest';
import { generateAllocation } from '../src/allocation.js';

/** Rebalance strategy with target weights */
const rebalanceDoc = {
  info: { name: 'Crypto Portfolio 60/30/10', version: '1.0.0' },
  assets: [
    { id: 'btc_usdt', type: 'crypto_pair', base: 'BTC', quote: 'USDT' },
    { id: 'eth_usdt', type: 'crypto_pair', base: 'ETH', quote: 'USDT' },
    { id: 'sol_usdt', type: 'crypto_pair', base: 'SOL', quote: 'USDT' },
  ],
  rules: [
    {
      id: 'rebalance_portfolio',
      trigger: 'drift_check',
      condition: null,
      action: {
        type: 'rebalance',
        target_weights: {
          BTC: 60,
          ETH: 30,
          SOL: 10,
        },
      },
    },
  ],
};

/** Non-rebalance strategy */
const noRebalanceDoc = {
  info: { name: 'Simple DCA', version: '1.0.0' },
  rules: [
    {
      id: 'buy',
      trigger: 'weekly',
      condition: null,
      action: { type: 'market_buy', asset: 'btc', amount: { type: 'fixed_quote', value: 100 } },
    },
  ],
};

/** Strategy with percent_of_portfolio amounts */
const portfolioPercentDoc = {
  info: { name: 'Portfolio Percent', version: '1.0.0' },
  rules: [
    {
      id: 'buy_btc',
      trigger: 't1',
      condition: null,
      action: { type: 'market_buy', asset: 'BTC', amount: { type: 'percent_of_portfolio', value: 50 } },
    },
    {
      id: 'buy_eth',
      trigger: 't1',
      condition: null,
      action: { type: 'market_buy', asset: 'ETH', amount: { type: 'percent_of_portfolio', value: 30 } },
    },
    {
      id: 'buy_sol',
      trigger: 't1',
      condition: null,
      action: { type: 'market_buy', asset: 'SOL', amount: { type: 'percent_of_portfolio', value: 20 } },
    },
  ],
};

describe('generateAllocation', () => {
  it('generates pie chart for rebalance strategy', () => {
    const result = generateAllocation(rebalanceDoc);
    expect(result).not.toBeNull();
    expect(result!.format).toBe('mermaid');
    expect(result!.content).toContain('pie title');
    expect(result!.content).toContain('"BTC" : 60');
    expect(result!.content).toContain('"ETH" : 30');
    expect(result!.content).toContain('"SOL" : 10');
  });

  it('returns null for non-rebalance strategy without portfolio percents', () => {
    const result = generateAllocation(noRebalanceDoc);
    expect(result).toBeNull();
  });

  it('falls back to percent_of_portfolio amounts', () => {
    const result = generateAllocation(portfolioPercentDoc);
    expect(result).not.toBeNull();
    expect(result!.content).toContain('"BTC" : 50');
    expect(result!.content).toContain('"ETH" : 30');
    expect(result!.content).toContain('"SOL" : 20');
  });

  it('generates DOT format for allocation', () => {
    const result = generateAllocation(rebalanceDoc, { format: 'dot' });
    expect(result).not.toBeNull();
    expect(result!.format).toBe('dot');
    expect(result!.content).toContain('digraph Allocation');
    expect(result!.content).toContain('BTC: 60%');
    expect(result!.content).toContain('ETH: 30%');
    expect(result!.content).toContain('SOL: 10%');
  });

  it('includes strategy name in title', () => {
    const result = generateAllocation(rebalanceDoc);
    expect(result).not.toBeNull();
    expect(result!.title).toContain('Crypto Portfolio 60/30/10');
  });
});
