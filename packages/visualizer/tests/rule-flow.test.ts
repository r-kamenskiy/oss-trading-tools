import { describe, it, expect } from 'vitest';
import { generateRuleFlow } from '../src/rule-flow.js';

/** Simple 1-trigger, 1-rule strategy */
const simpleDoc = {
  info: { name: 'Simple DCA', version: '1.0.0' },
  assets: [{ id: 'btc_usdt', type: 'crypto_pair', base: 'BTC', quote: 'USDT' }],
  triggers: {
    weekly: {
      type: 'schedule',
      schedule: { type: 'interval', every: '1w' },
    },
  },
  rules: [
    {
      id: 'buy_btc',
      trigger: 'weekly',
      condition: null,
      action: {
        type: 'market_buy',
        asset: 'btc_usdt',
        amount: { type: 'fixed_quote', value: 100 },
      },
    },
  ],
};

/** Multi-trigger, multi-rule strategy */
const multiDoc = {
  info: { name: 'RSI Mean Reversion', version: '1.0.0' },
  assets: [{ id: 'aapl', type: 'equity', symbol: 'AAPL' }],
  triggers: {
    daily_close: {
      type: 'candle_close',
      data_source: 'aapl_daily',
    },
    weekly_check: {
      type: 'schedule',
      schedule: { type: 'interval', every: '1w' },
    },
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
    {
      id: 'weekly_report',
      trigger: 'weekly_check',
      condition: null,
      action: { type: 'alert', message: 'Weekly report' },
    },
  ],
};

describe('generateRuleFlow', () => {
  it('generates correct Mermaid for simple 1-trigger, 1-rule strategy', () => {
    const result = generateRuleFlow(simpleDoc);
    expect(result.format).toBe('mermaid');
    expect(result.title).toBe('Rule Flow: Simple DCA');
    expect(result.content).toContain('flowchart TB');
    expect(result.content).toContain('subgraph Triggers');
    expect(result.content).toContain('subgraph Rules');
    expect(result.content).toContain('T_weekly');
    expect(result.content).toContain('R_buy_btc');
    // No condition for this rule — direct trigger->rule->action
    expect(result.content).toContain('T_weekly --> R_buy_btc');
    expect(result.content).toContain('R_buy_btc --> A_buy_btc_0');
  });

  it('generates correct Mermaid for multi-trigger, multi-rule strategy', () => {
    const result = generateRuleFlow(multiDoc);
    expect(result.format).toBe('mermaid');
    expect(result.content).toContain('flowchart TB');
    expect(result.content).toContain('subgraph Triggers');
    expect(result.content).toContain('T_daily_close');
    expect(result.content).toContain('T_weekly_check');
    expect(result.content).toContain('R_buy_oversold');
    expect(result.content).toContain('R_sell_overbought');
    expect(result.content).toContain('R_weekly_report');
    // Condition edges
    expect(result.content).toContain('R_buy_oversold --> C_buy_oversold');
    expect(result.content).toContain('C_buy_oversold -->|true| A_buy_oversold_0');
    // Trigger edges
    expect(result.content).toContain('T_daily_close --> R_buy_oversold');
    expect(result.content).toContain('T_daily_close --> R_sell_overbought');
    expect(result.content).toContain('T_weekly_check --> R_weekly_report');
  });

  it('generates DOT format output', () => {
    const result = generateRuleFlow(simpleDoc, { format: 'dot' });
    expect(result.format).toBe('dot');
    expect(result.content).toContain('digraph RuleFlow');
    expect(result.content).toContain('rankdir=TB');
    expect(result.content).toContain('cluster_triggers');
    expect(result.content).toContain('cluster_rules');
    expect(result.content).toContain('T_weekly -> R_buy_btc');
  });

  it('handles rules without conditions — direct arrow to action', () => {
    const result = generateRuleFlow(simpleDoc);
    // No Conditions subgraph for rules without conditions
    expect(result.content).not.toContain('C_buy_btc');
    expect(result.content).toContain('R_buy_btc --> A_buy_btc_0');
  });

  it('handles rules with multiple actions (actions array)', () => {
    const doc = {
      info: { name: 'Multi Action', version: '1.0.0' },
      triggers: { t1: { type: 'schedule' } },
      rules: [
        {
          id: 'multi',
          trigger: 't1',
          condition: null,
          actions: [
            { type: 'market_buy', asset: 'btc' },
            { type: 'alert', message: 'bought' },
          ],
        },
      ],
    };
    const result = generateRuleFlow(doc);
    expect(result.content).toContain('A_multi_0');
    expect(result.content).toContain('A_multi_1');
    expect(result.content).toContain('R_multi --> A_multi_0');
    expect(result.content).toContain('R_multi --> A_multi_1');
  });

  it('handles rules with multiple actions (action array)', () => {
    const doc = {
      info: { name: 'Multi Action', version: '1.0.0' },
      triggers: { t1: { type: 'schedule' } },
      rules: [
        {
          id: 'multi',
          trigger: 't1',
          condition: null,
          action: [
            { type: 'market_buy', asset: 'btc' },
            { type: 'alert', message: 'bought' },
          ],
        },
      ],
    };
    const result = generateRuleFlow(doc);
    expect(result.content).toContain('A_multi_0');
    expect(result.content).toContain('A_multi_1');
    expect(result.content).toContain('R_multi --> A_multi_0');
    expect(result.content).toContain('R_multi --> A_multi_1');
  });

  it('respects direction option LR', () => {
    const result = generateRuleFlow(simpleDoc, { direction: 'LR' });
    expect(result.content).toContain('flowchart LR');
  });

  it('hides conditions when showConditions is false', () => {
    const result = generateRuleFlow(multiDoc, { showConditions: false });
    expect(result.content).not.toContain('subgraph Conditions');
    // Rules with conditions go directly to actions
    expect(result.content).toContain('R_buy_oversold --> A_buy_oversold_0');
  });

  it('hides actions when showActions is false', () => {
    const result = generateRuleFlow(multiDoc, { showActions: false });
    expect(result.content).not.toContain('subgraph Actions');
  });
});
