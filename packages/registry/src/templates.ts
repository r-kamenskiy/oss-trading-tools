import type { Template } from './types.js';

/**
 * Built-in strategy templates.
 *
 * Each template is a parameterizable OSS strategy skeleton. Calling
 * {@link instantiateTemplate} with a template ID and a parameter map
 * produces a complete OSS document ready for validation and execution.
 */
export const BUILT_IN_TEMPLATES: Template[] = [
  // ---- 1. DCA ----
  {
    id: 'dca',
    name: 'Dollar-Cost Averaging',
    description:
      'Periodically buys a fixed amount of an asset regardless of price, reducing the impact of volatility.',
    category: 'dca',
    markets: ['crypto_pair', 'equity'],
    parameters: [
      {
        name: 'asset_pair',
        description: 'Trading pair (e.g. BTC/USDT)',
        type: 'string',
        default: 'BTC/USDT',
        required: true,
      },
      {
        name: 'amount',
        description: 'Fixed purchase amount per entry',
        type: 'number',
        default: 100,
        required: true,
      },
      {
        name: 'interval',
        description: 'Purchase interval cron expression',
        type: 'string',
        default: '0 0 * * 1',
        required: false,
      },
      {
        name: 'max_drawdown',
        description: 'Maximum drawdown percentage',
        type: 'number',
        default: 20,
        required: false,
      },
    ],
    document: {
      oss: '1.0.0',
      info: {
        name: 'DCA Strategy',
        version: '1.0.0',
        description: 'Simple dollar-cost averaging strategy',
        tags: ['dca', 'passive'],
      },
      assets: [{ symbol: '$asset_pair', type: 'crypto_pair' }],
      rules: [
        {
          name: 'dca_buy',
          trigger: { type: 'schedule', cron: '$interval' },
          actions: [
            {
              type: 'dca_entry',
              asset: '$asset_pair',
              amount: { type: 'fixed', value: '$amount' },
            },
          ],
        },
      ],
      risk: {
        max_drawdown: { type: 'percentage', value: '$max_drawdown' },
      },
    },
  },

  // ---- 2. MA Crossover ----
  {
    id: 'ma-crossover',
    name: 'Moving Average Crossover',
    description:
      'Buys when a fast moving average crosses above a slow moving average; sells on the opposite cross.',
    category: 'crossover',
    markets: ['crypto_pair', 'equity', 'forex_pair'],
    parameters: [
      {
        name: 'asset_pair',
        description: 'Trading pair',
        type: 'string',
        default: 'BTC/USDT',
        required: true,
      },
      {
        name: 'fast_period',
        description: 'Fast MA period',
        type: 'number',
        default: 20,
        required: true,
      },
      {
        name: 'slow_period',
        description: 'Slow MA period',
        type: 'number',
        default: 50,
        required: true,
      },
      {
        name: 'stop_loss',
        description: 'Stop-loss percentage',
        type: 'number',
        default: 3,
        required: false,
      },
    ],
    document: {
      oss: '1.0.0',
      info: {
        name: 'MA Crossover',
        version: '1.0.0',
        description: 'Moving average crossover strategy',
        tags: ['crossover', 'trend'],
      },
      assets: [{ symbol: '$asset_pair', type: 'crypto_pair' }],
      indicators: [
        { name: 'sma_fast', type: 'sma', params: { period: '$fast_period' }, source: 'close' },
        { name: 'sma_slow', type: 'sma', params: { period: '$slow_period' }, source: 'close' },
      ],
      rules: [
        {
          name: 'buy_signal',
          trigger: { type: 'indicator', condition: 'crosses_above(sma_fast, sma_slow)' },
          actions: [
            {
              type: 'market_buy',
              asset: '$asset_pair',
              amount: { type: 'percentage', value: 100 },
            },
          ],
        },
        {
          name: 'sell_signal',
          trigger: { type: 'indicator', condition: 'crosses_below(sma_fast, sma_slow)' },
          actions: [{ type: 'close_position', asset: '$asset_pair', percentage: 100 }],
        },
      ],
      risk: {
        stop_loss: { type: 'percentage', value: '$stop_loss' },
      },
    },
  },

  // ---- 3. RSI Mean Reversion ----
  {
    id: 'rsi-mean-reversion',
    name: 'RSI Mean Reversion',
    description:
      'Buys when RSI enters oversold territory and sells when it reaches overbought levels.',
    category: 'mean-reversion',
    markets: ['crypto_pair', 'equity', 'forex_pair'],
    parameters: [
      {
        name: 'asset_pair',
        description: 'Trading pair',
        type: 'string',
        default: 'ETH/USDT',
        required: true,
      },
      {
        name: 'rsi_period',
        description: 'RSI calculation period',
        type: 'number',
        default: 14,
        required: true,
      },
      {
        name: 'oversold',
        description: 'Oversold threshold',
        type: 'number',
        default: 30,
        required: false,
      },
      {
        name: 'overbought',
        description: 'Overbought threshold',
        type: 'number',
        default: 70,
        required: false,
      },
    ],
    document: {
      oss: '1.0.0',
      info: {
        name: 'RSI Mean Reversion',
        version: '1.0.0',
        description: 'Mean reversion strategy based on RSI',
        tags: ['rsi', 'mean-reversion'],
      },
      assets: [{ symbol: '$asset_pair', type: 'crypto_pair' }],
      indicators: [
        { name: 'rsi', type: 'rsi', params: { period: '$rsi_period' }, source: 'close' },
      ],
      rules: [
        {
          name: 'buy_oversold',
          trigger: { type: 'indicator', condition: 'rsi < $oversold' },
          actions: [
            { type: 'market_buy', asset: '$asset_pair', amount: { type: 'percentage', value: 50 } },
          ],
        },
        {
          name: 'sell_overbought',
          trigger: { type: 'indicator', condition: 'rsi > $overbought' },
          actions: [{ type: 'close_position', asset: '$asset_pair', percentage: 100 }],
        },
      ],
    },
  },

  // ---- 4. Grid Trading ----
  {
    id: 'grid',
    name: 'Grid Trading',
    description:
      'Places buy and sell orders at fixed price intervals, profiting from range-bound price action.',
    category: 'grid',
    markets: ['crypto_pair', 'forex_pair'],
    parameters: [
      {
        name: 'asset_pair',
        description: 'Trading pair',
        type: 'string',
        default: 'BTC/USDT',
        required: true,
      },
      {
        name: 'grid_levels',
        description: 'Number of grid levels',
        type: 'number',
        default: 10,
        required: true,
      },
      {
        name: 'grid_spacing',
        description: 'Percentage spacing between grid levels',
        type: 'number',
        default: 1,
        required: true,
      },
      {
        name: 'order_size',
        description: 'Size of each grid order',
        type: 'number',
        default: 50,
        required: false,
      },
    ],
    document: {
      oss: '1.0.0',
      info: {
        name: 'Grid Strategy',
        version: '1.0.0',
        description: 'Grid trading strategy for range-bound markets',
        tags: ['grid', 'range'],
      },
      assets: [{ symbol: '$asset_pair', type: 'crypto_pair' }],
      parameters: {
        grid_levels: {
          type: 'integer',
          default: '$grid_levels',
          description: 'Number of grid levels',
        },
        grid_spacing: {
          type: 'number',
          default: '$grid_spacing',
          description: 'Grid spacing in percent',
        },
      },
      rules: [
        {
          name: 'place_grid_buy',
          trigger: { type: 'price', asset: '$asset_pair', condition: 'price_drop_grid' },
          actions: [
            {
              type: 'limit_buy',
              asset: '$asset_pair',
              amount: { type: 'fixed', value: '$order_size' },
            },
          ],
        },
        {
          name: 'place_grid_sell',
          trigger: { type: 'price', asset: '$asset_pair', condition: 'price_rise_grid' },
          actions: [
            {
              type: 'limit_sell',
              asset: '$asset_pair',
              amount: { type: 'fixed', value: '$order_size' },
            },
          ],
        },
      ],
    },
  },

  // ---- 5. Portfolio Rebalance ----
  {
    id: 'rebalance',
    name: 'Portfolio Rebalance',
    description:
      'Periodically rebalances a multi-asset portfolio to maintain target allocation weights.',
    category: 'rebalance',
    markets: ['crypto_pair', 'equity'],
    parameters: [
      {
        name: 'assets',
        description: 'Comma-separated asset list',
        type: 'string',
        default: 'BTC/USDT,ETH/USDT',
        required: true,
      },
      {
        name: 'rebalance_interval',
        description: 'Rebalance interval cron',
        type: 'string',
        default: '0 0 * * 1',
        required: false,
      },
      {
        name: 'threshold',
        description: 'Drift threshold percentage before rebalancing',
        type: 'number',
        default: 5,
        required: false,
      },
    ],
    document: {
      oss: '1.0.0',
      info: {
        name: 'Portfolio Rebalance',
        version: '1.0.0',
        description: 'Periodic portfolio rebalancing strategy',
        tags: ['rebalance', 'portfolio'],
      },
      assets: [{ symbol: '$assets', type: 'crypto_pair' }],
      rules: [
        {
          name: 'rebalance',
          trigger: { type: 'schedule', cron: '$rebalance_interval' },
          condition: 'portfolio_drift > $threshold',
          actions: [{ type: 'rebalance', threshold: '$threshold' }],
        },
      ],
    },
  },

  // ---- 6. Trend Following ----
  {
    id: 'trend-following',
    name: 'Trend Following',
    description: 'Follows established trends using ADX for trend strength and EMA for direction.',
    category: 'trend',
    markets: ['crypto_pair', 'equity', 'futures'],
    parameters: [
      {
        name: 'asset_pair',
        description: 'Trading pair',
        type: 'string',
        default: 'BTC/USDT',
        required: true,
      },
      {
        name: 'ema_period',
        description: 'EMA period for trend direction',
        type: 'number',
        default: 21,
        required: true,
      },
      {
        name: 'adx_period',
        description: 'ADX period for trend strength',
        type: 'number',
        default: 14,
        required: false,
      },
      {
        name: 'adx_threshold',
        description: 'Minimum ADX value for trend confirmation',
        type: 'number',
        default: 25,
        required: false,
      },
    ],
    document: {
      oss: '1.0.0',
      info: {
        name: 'Trend Following',
        version: '1.0.0',
        description: 'ADX + EMA trend-following strategy',
        tags: ['trend', 'adx', 'ema'],
      },
      assets: [{ symbol: '$asset_pair', type: 'crypto_pair' }],
      indicators: [
        { name: 'ema', type: 'ema', params: { period: '$ema_period' }, source: 'close' },
        { name: 'adx', type: 'adx', params: { period: '$adx_period' } },
      ],
      rules: [
        {
          name: 'enter_long',
          trigger: { type: 'indicator', condition: 'close > ema and adx > $adx_threshold' },
          actions: [
            {
              type: 'market_buy',
              asset: '$asset_pair',
              amount: { type: 'percentage', value: 100 },
            },
          ],
        },
        {
          name: 'exit',
          trigger: { type: 'indicator', condition: 'close < ema or adx < $adx_threshold' },
          actions: [{ type: 'close_position', asset: '$asset_pair', percentage: 100 }],
        },
      ],
    },
  },

  // ---- 7. Scalping ----
  {
    id: 'scalping',
    name: 'Scalping',
    description:
      'High-frequency short-duration trades capturing small price movements using Bollinger Bands.',
    category: 'scalping',
    markets: ['crypto_pair', 'forex_pair'],
    parameters: [
      {
        name: 'asset_pair',
        description: 'Trading pair',
        type: 'string',
        default: 'BTC/USDT',
        required: true,
      },
      {
        name: 'bb_period',
        description: 'Bollinger Bands period',
        type: 'number',
        default: 20,
        required: true,
      },
      {
        name: 'bb_std',
        description: 'Bollinger Bands standard deviation multiplier',
        type: 'number',
        default: 2,
        required: false,
      },
      {
        name: 'take_profit',
        description: 'Take-profit percentage',
        type: 'number',
        default: 0.5,
        required: false,
      },
    ],
    document: {
      oss: '1.0.0',
      info: {
        name: 'Scalping Strategy',
        version: '1.0.0',
        description: 'Bollinger Bands scalping strategy',
        tags: ['scalping', 'bollinger', 'short-term'],
      },
      assets: [{ symbol: '$asset_pair', type: 'crypto_pair' }],
      indicators: [
        {
          name: 'bbands',
          type: 'bbands',
          params: { period: '$bb_period', std_dev: '$bb_std' },
          source: 'close',
        },
      ],
      rules: [
        {
          name: 'buy_lower_band',
          trigger: { type: 'indicator', condition: 'close <= bbands.lower' },
          actions: [
            {
              type: 'market_buy',
              asset: '$asset_pair',
              amount: { type: 'percentage', value: 100 },
            },
          ],
        },
        {
          name: 'sell_upper_band',
          trigger: { type: 'indicator', condition: 'close >= bbands.upper' },
          actions: [{ type: 'close_position', asset: '$asset_pair', percentage: 100 }],
        },
      ],
      risk: {
        take_profit: { type: 'percentage', value: '$take_profit' },
        max_daily_trades: 50,
      },
    },
  },

  // ---- 8. Swing Trading ----
  {
    id: 'swing-trading',
    name: 'Swing Trading',
    description: 'Medium-term strategy that captures price swings using MACD and RSI confirmation.',
    category: 'swing',
    markets: ['crypto_pair', 'equity', 'forex_pair'],
    parameters: [
      {
        name: 'asset_pair',
        description: 'Trading pair',
        type: 'string',
        default: 'BTC/USDT',
        required: true,
      },
      {
        name: 'macd_fast',
        description: 'MACD fast EMA period',
        type: 'number',
        default: 12,
        required: false,
      },
      {
        name: 'macd_slow',
        description: 'MACD slow EMA period',
        type: 'number',
        default: 26,
        required: false,
      },
      {
        name: 'macd_signal',
        description: 'MACD signal line period',
        type: 'number',
        default: 9,
        required: false,
      },
      {
        name: 'rsi_period',
        description: 'RSI confirmation period',
        type: 'number',
        default: 14,
        required: false,
      },
    ],
    document: {
      oss: '1.0.0',
      info: {
        name: 'Swing Trading',
        version: '1.0.0',
        description: 'MACD + RSI swing trading strategy',
        tags: ['swing', 'macd', 'rsi'],
      },
      assets: [{ symbol: '$asset_pair', type: 'crypto_pair' }],
      indicators: [
        {
          name: 'macd',
          type: 'macd',
          params: { fast: '$macd_fast', slow: '$macd_slow', signal: '$macd_signal' },
          source: 'close',
        },
        { name: 'rsi', type: 'rsi', params: { period: '$rsi_period' }, source: 'close' },
      ],
      rules: [
        {
          name: 'buy_swing',
          trigger: { type: 'indicator', condition: 'macd.histogram > 0 and rsi < 60' },
          actions: [
            {
              type: 'market_buy',
              asset: '$asset_pair',
              amount: { type: 'percentage', value: 100 },
            },
          ],
        },
        {
          name: 'sell_swing',
          trigger: { type: 'indicator', condition: 'macd.histogram < 0 and rsi > 40' },
          actions: [{ type: 'close_position', asset: '$asset_pair', percentage: 100 }],
        },
      ],
    },
  },

  // ---- 9. Momentum ----
  {
    id: 'momentum',
    name: 'Momentum',
    description:
      'Enters positions in the direction of strong price momentum using rate-of-change and volume confirmation.',
    category: 'momentum',
    markets: ['crypto_pair', 'equity', 'futures'],
    parameters: [
      {
        name: 'asset_pair',
        description: 'Trading pair',
        type: 'string',
        default: 'BTC/USDT',
        required: true,
      },
      {
        name: 'roc_period',
        description: 'Rate of change lookback period',
        type: 'number',
        default: 10,
        required: true,
      },
      {
        name: 'roc_threshold',
        description: 'Minimum rate of change for entry',
        type: 'number',
        default: 5,
        required: false,
      },
      {
        name: 'volume_multiplier',
        description: 'Minimum volume multiplier vs average',
        type: 'number',
        default: 1.5,
        required: false,
      },
    ],
    document: {
      oss: '1.0.0',
      info: {
        name: 'Momentum Strategy',
        version: '1.0.0',
        description: 'Momentum strategy with volume confirmation',
        tags: ['momentum', 'volume'],
      },
      assets: [{ symbol: '$asset_pair', type: 'crypto_pair' }],
      indicators: [
        { name: 'volume_sma', type: 'volume_sma', params: { period: 20 }, source: 'volume' },
      ],
      rules: [
        {
          name: 'momentum_entry',
          trigger: {
            type: 'composite',
            operator: 'AND',
            conditions: [
              { type: 'indicator', condition: 'roc($roc_period) > $roc_threshold' },
              { type: 'indicator', condition: 'volume > volume_sma * $volume_multiplier' },
            ],
          },
          actions: [
            {
              type: 'market_buy',
              asset: '$asset_pair',
              amount: { type: 'percentage', value: 100 },
            },
          ],
        },
        {
          name: 'momentum_exit',
          trigger: { type: 'indicator', condition: 'roc($roc_period) < 0' },
          actions: [{ type: 'close_position', asset: '$asset_pair', percentage: 100 }],
        },
      ],
    },
  },

  // ---- 10. Pairs Trading ----
  {
    id: 'pairs-trading',
    name: 'Pairs Trading',
    description:
      'Trades the spread between two correlated assets, going long the underperformer and short the outperformer.',
    category: 'pairs',
    markets: ['crypto_pair', 'equity'],
    parameters: [
      {
        name: 'asset_a',
        description: 'First asset in the pair',
        type: 'string',
        default: 'BTC/USDT',
        required: true,
      },
      {
        name: 'asset_b',
        description: 'Second asset in the pair',
        type: 'string',
        default: 'ETH/USDT',
        required: true,
      },
      {
        name: 'spread_threshold',
        description: 'Z-score threshold for entry',
        type: 'number',
        default: 2,
        required: true,
      },
      {
        name: 'lookback',
        description: 'Lookback period for spread calculation',
        type: 'number',
        default: 30,
        required: false,
      },
    ],
    document: {
      oss: '1.0.0',
      info: {
        name: 'Pairs Trading',
        version: '1.0.0',
        description: 'Statistical arbitrage pairs trading strategy',
        tags: ['pairs', 'arbitrage', 'mean-reversion'],
      },
      assets: [
        { symbol: '$asset_a', type: 'crypto_pair' },
        { symbol: '$asset_b', type: 'crypto_pair' },
      ],
      parameters: {
        spread_threshold: {
          type: 'number',
          default: '$spread_threshold',
          description: 'Z-score entry threshold',
        },
        lookback: { type: 'integer', default: '$lookback', description: 'Spread lookback period' },
      },
      rules: [
        {
          name: 'spread_diverge',
          trigger: { type: 'indicator', condition: 'spread_zscore > $spread_threshold' },
          actions: [
            { type: 'market_sell', asset: '$asset_a', amount: { type: 'percentage', value: 50 } },
            { type: 'market_buy', asset: '$asset_b', amount: { type: 'percentage', value: 50 } },
          ],
        },
        {
          name: 'spread_converge',
          trigger: { type: 'indicator', condition: 'abs(spread_zscore) < 0.5' },
          actions: [
            { type: 'close_position', asset: '$asset_a', percentage: 100 },
            { type: 'close_position', asset: '$asset_b', percentage: 100 },
          ],
        },
      ],
    },
  },
];

/**
 * Deep-clone a plain object (JSON-safe values only).
 */
function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

/**
 * Recursively replace string values starting with `$` whose
 * suffix matches a key in `params` with the corresponding value.
 */
function substituteParams(obj: unknown, params: Record<string, unknown>): unknown {
  if (typeof obj === 'string') {
    if (obj.startsWith('$')) {
      const key = obj.substring(1);
      if (Object.prototype.hasOwnProperty.call(params, key)) {
        return params[key];
      }
    }
    // Also handle embedded $param in longer strings
    let result = obj;
    for (const [key, value] of Object.entries(params)) {
      result = result.replaceAll(`$${key}`, String(value));
    }
    return result === obj ? obj : result;
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => substituteParams(item, params));
  }
  if (obj !== null && typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      Object.defineProperty(out, key, {
        value: substituteParams(value, params),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return out;
  }
  return obj;
}

/**
 * List all available templates, optionally filtered by category.
 *
 * @param category - If provided, only returns templates matching this category.
 * @returns Array of matching templates.
 */
export function listTemplates(category?: string): Template[] {
  if (!category) {
    return BUILT_IN_TEMPLATES;
  }
  const cat = category.toLowerCase();
  return BUILT_IN_TEMPLATES.filter((t) => t.category.toLowerCase() === cat);
}

/**
 * Get a template by its unique ID.
 *
 * @returns The template, or null if not found.
 */
export function getTemplate(id: string): Template | null {
  return BUILT_IN_TEMPLATES.find((t) => t.id === id) ?? null;
}

/**
 * Instantiate a template by substituting parameters into its document.
 *
 * Parameters not provided fall back to their defaults.
 *
 * @param id - Template ID.
 * @param params - Parameter values to substitute.
 * @returns A new OSS document with parameters resolved.
 * @throws If the template ID is not found.
 * @throws If a required parameter is missing and has no default.
 */
export function instantiateTemplate(
  id: string,
  params: Record<string, unknown>,
): Record<string, unknown> {
  const template = getTemplate(id);
  if (!template) {
    throw new Error(`Template "${id}" not found`);
  }

  // Build the full parameter map (user values + defaults)
  const resolved: Record<string, unknown> = {};
  for (const p of template.parameters) {
    if (Object.prototype.hasOwnProperty.call(params, p.name)) {
      Object.defineProperty(resolved, p.name, {
        value: params[p.name],
        enumerable: true,
        configurable: true,
        writable: true,
      });
    } else if (p.required && p.default === undefined) {
      throw new Error(`Required parameter "${p.name}" is missing for template "${id}"`);
    } else {
      Object.defineProperty(resolved, p.name, {
        value: p.default,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }

  // Deep-clone the template document and substitute
  const doc = deepClone(template.document);
  return substituteParams(doc, resolved) as Record<string, unknown>;
}
