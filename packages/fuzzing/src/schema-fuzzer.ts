import type { FuzzConfig, FuzzResult, FuzzError } from './types.js';
import { SeededRng } from './seeded-rng.js';

/** The 6 core asset types. */
const ASSET_TYPES = [
  'crypto_pair',
  'equity',
  'forex_pair',
  'futures',
  'index',
  'commodity',
] as const;

/** The 6 trigger types. */
const TRIGGER_TYPES = [
  'schedule',
  'price',
  'indicator',
  'event',
  'composite',
  'lifecycle',
] as const;

/** The 18 core action types. */
const ACTION_TYPES = [
  'market_buy',
  'market_sell',
  'limit_buy',
  'limit_sell',
  'stop_loss',
  'take_profit',
  'trailing_stop',
  'close_position',
  'cancel_order',
  'cancel_all_orders',
  'modify_order',
  'dca_entry',
  'rebalance',
  'scale_in',
  'scale_out',
  'alert',
  'set_variable',
  'transition',
] as const;

/** The 11 Tier 1 (core) indicators. */
const CORE_INDICATORS = [
  'sma',
  'ema',
  'rsi',
  'macd',
  'bbands',
  'atr',
  'volume_sma',
  'obv',
  'stochastic',
  'adx',
  'vwap',
] as const;

/** Common timeframes. */
const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1d', '1w'] as const;

/** Schedule cron patterns. */
const CRON_PATTERNS = ['*/5 * * * *', '0 * * * *', '0 0 * * *', '0 0 * * 1'] as const;

/** Price event types. */
const PRICE_CONDITIONS = ['crosses_above', 'crosses_below', 'greater_than', 'less_than'] as const;

/** Lifecycle states. */
const LIFECYCLE_STATES = ['idle', 'scanning', 'entry', 'in_position', 'exit', 'cooldown'] as const;

/** Random string values for names/descriptions. */
const STRATEGY_NAMES = [
  'Golden Cross',
  'Mean Reversion',
  'Momentum Surge',
  'Breakout Hunter',
  'RSI Divergence',
  'Trend Follower',
  'Scalper Pro',
  'DCA Bot',
  'Grid Trader',
  'Swing Strategy',
] as const;

const DESCRIPTIONS = [
  'A simple trend-following strategy',
  'Buys oversold conditions',
  'Sells overbought conditions',
  'Multi-timeframe analysis',
  'Volume-based entries',
] as const;

const AUTHORS = ['alice', 'bob', 'charlie', 'test-user', 'strategy-lab'] as const;

const TAGS = [
  'trend',
  'momentum',
  'mean-reversion',
  'scalping',
  'swing',
  'dca',
  'grid',
  'breakout',
  'crypto',
  'forex',
] as const;

const PAIR_NAMES: Record<string, readonly string[]> = {
  crypto_pair: ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT'],
  equity: ['AAPL', 'MSFT', 'GOOGL', 'TSLA'],
  forex_pair: ['EUR/USD', 'GBP/USD', 'USD/JPY', 'AUD/USD'],
  futures: ['ES', 'NQ', 'CL', 'GC'],
  index: ['SPX', 'NDX', 'DJI', 'VIX'],
  commodity: ['GOLD', 'SILVER', 'OIL', 'WHEAT'],
};

/**
 * Generates random OSS documents for fuzz testing.
 */
export class SchemaFuzzer {
  private rng: SeededRng;
  private config: Required<FuzzConfig>;

  constructor(config?: Partial<FuzzConfig>) {
    const seed = config?.seed ?? Date.now();
    this.rng = new SeededRng(seed);
    this.config = {
      seed,
      iterations: config?.iterations ?? 100,
      maxDepth: config?.maxDepth ?? 3,
      maxRules: config?.maxRules ?? 5,
      maxIndicators: config?.maxIndicators ?? 5,
    };
  }

  /**
   * Generate a random valid-looking OSS document.
   */
  generateDocument(): Record<string, unknown> {
    const numAssets = this.rng.nextInt(1, 3);
    const numRules = this.rng.nextInt(1, this.config.maxRules);
    const numIndicators = this.rng.nextInt(0, this.config.maxIndicators);

    const doc: Record<string, unknown> = {
      oss: '1.0.0',
      info: this.generateInfo(),
      assets: Array.from({ length: numAssets }, () => this.generateAsset()),
      rules: Array.from({ length: numRules }, () => this.generateRule()),
    };

    if (numIndicators > 0) {
      doc.indicators = Array.from({ length: numIndicators }, () => this.generateIndicator());
    }

    if (this.rng.nextBool(0.4)) {
      doc.risk = this.generateRisk();
    }

    if (this.rng.nextBool(0.3)) {
      doc.lifecycle = this.generateLifecycle();
    }

    if (this.rng.nextBool(0.3)) {
      const numParams = this.rng.nextInt(1, 3);
      const parameters: Record<string, unknown> = {};
      for (let i = 0; i < numParams; i++) {
        parameters[`param_${i}`] = this.generateParameter();
      }
      doc.parameters = parameters;
    }

    if (this.rng.nextBool(0.2)) {
      doc.data_sources = [
        {
          id: 'ds_1',
          type: 'ohlcv',
          timeframe: this.rng.pick(TIMEFRAMES),
        },
      ];
    }

    return doc;
  }

  /**
   * Generate a random info object.
   */
  generateInfo(): Record<string, unknown> {
    const info: Record<string, unknown> = {
      name: this.rng.pick(STRATEGY_NAMES),
      version: `${this.rng.nextInt(0, 3)}.${this.rng.nextInt(0, 9)}.${this.rng.nextInt(0, 9)}`,
    };

    if (this.rng.nextBool(0.7)) {
      info.description = this.rng.pick(DESCRIPTIONS);
    }
    if (this.rng.nextBool(0.5)) {
      info.author = this.rng.pick(AUTHORS);
    }
    if (this.rng.nextBool(0.5)) {
      info.tags = this.rng.pickMultiple([...TAGS], this.rng.nextInt(1, 3));
    }
    if (this.rng.nextBool(0.3)) {
      info.license = this.rng.pick(['MIT', 'Apache-2.0', 'UNLICENSED']);
    }

    return info;
  }

  /**
   * Generate a random asset.
   */
  generateAsset(): Record<string, unknown> {
    const assetType = this.rng.pick(ASSET_TYPES);
    const pairs = PAIR_NAMES[assetType] ?? ['UNKNOWN'];
    return {
      id: `asset_${this.rng.nextInt(1, 100)}`,
      type: assetType,
      symbol: this.rng.pick(pairs),
    };
  }

  /**
   * Generate a random rule.
   */
  generateRule(): Record<string, unknown> {
    const rule: Record<string, unknown> = {
      id: `rule_${this.rng.nextInt(1, 1000)}`,
      trigger: this.generateTrigger(),
      actions: [this.generateAction()],
    };

    if (this.rng.nextBool(0.6)) {
      rule.condition = this.generateCondition();
    }

    if (this.rng.nextBool(0.3)) {
      rule.description = this.rng.pick(DESCRIPTIONS);
    }

    return rule;
  }

  /**
   * Generate a random trigger.
   */
  generateTrigger(): Record<string, unknown> {
    const triggerType = this.rng.pick(TRIGGER_TYPES);
    const trigger: Record<string, unknown> = { type: triggerType };

    switch (triggerType) {
      case 'schedule':
        trigger.cron = this.rng.pick(CRON_PATTERNS);
        break;
      case 'price':
        trigger.condition = this.rng.pick(PRICE_CONDITIONS);
        trigger.value = this.rng.nextFloat(100, 50000);
        trigger.asset = `asset_${this.rng.nextInt(1, 5)}`;
        break;
      case 'indicator': {
        const ind = this.rng.pick(CORE_INDICATORS);
        trigger.indicator = ind;
        trigger.condition = this.rng.pick(PRICE_CONDITIONS);
        trigger.value = this.rng.nextFloat(10, 90);
        break;
      }
      case 'event':
        trigger.event = this.rng.pick([
          'order_filled',
          'position_opened',
          'position_closed',
          'stop_triggered',
        ]);
        break;
      case 'composite':
        trigger.operator = this.rng.pick(['and', 'or']);
        trigger.triggers = [
          { type: 'price', condition: 'greater_than', value: 100 },
          { type: 'indicator', indicator: 'rsi', condition: 'less_than', value: 30 },
        ];
        break;
      case 'lifecycle':
        trigger.state = this.rng.pick(LIFECYCLE_STATES);
        trigger.event = this.rng.pick(['enter', 'exit']);
        break;
    }

    return trigger;
  }

  /**
   * Generate a random action.
   */
  generateAction(): Record<string, unknown> {
    const actionType = this.rng.pick(ACTION_TYPES);
    const action: Record<string, unknown> = { type: actionType };

    switch (actionType) {
      case 'market_buy':
      case 'market_sell':
        action.amount = this.rng.nextFloat(0.01, 10);
        action.asset = `asset_${this.rng.nextInt(1, 5)}`;
        break;
      case 'limit_buy':
      case 'limit_sell':
        action.amount = this.rng.nextFloat(0.01, 10);
        action.price = this.rng.nextFloat(100, 50000);
        action.asset = `asset_${this.rng.nextInt(1, 5)}`;
        break;
      case 'stop_loss':
      case 'take_profit':
        action.percentage = this.rng.nextFloat(0.5, 10);
        break;
      case 'trailing_stop':
        action.trail_percentage = this.rng.nextFloat(0.5, 5);
        break;
      case 'close_position':
        action.asset = `asset_${this.rng.nextInt(1, 5)}`;
        break;
      case 'cancel_order':
        action.order_id = `order_${this.rng.nextInt(1, 100)}`;
        break;
      case 'alert':
        action.message = 'Fuzz alert triggered';
        action.channel = this.rng.pick(['email', 'telegram', 'webhook']);
        break;
      case 'set_variable':
        action.name = `var_${this.rng.nextInt(1, 10)}`;
        action.value = this.rng.nextFloat(0, 100);
        break;
      case 'transition':
        action.target = this.rng.pick(LIFECYCLE_STATES);
        break;
      case 'dca_entry':
        action.amount = this.rng.nextFloat(10, 1000);
        action.asset = `asset_${this.rng.nextInt(1, 5)}`;
        break;
      case 'scale_in':
      case 'scale_out':
        action.percentage = this.rng.nextFloat(10, 50);
        break;
      case 'rebalance':
        action.target_weights = { BTC: 60, ETH: 40 };
        break;
      default:
        break;
    }

    return action;
  }

  /**
   * Generate a random indicator definition.
   */
  generateIndicator(): Record<string, unknown> {
    const name = this.rng.pick(CORE_INDICATORS);
    const indicator: Record<string, unknown> = {
      id: `ind_${name}_${this.rng.nextInt(1, 100)}`,
      type: name,
    };

    switch (name) {
      case 'sma':
      case 'ema':
        indicator.period = this.rng.pick([9, 14, 20, 50, 100, 200]);
        indicator.source = this.rng.pick(['close', 'open', 'high', 'low']);
        break;
      case 'rsi':
        indicator.period = this.rng.pick([7, 14, 21]);
        break;
      case 'macd':
        indicator.fast_period = 12;
        indicator.slow_period = 26;
        indicator.signal_period = 9;
        break;
      case 'bbands':
        indicator.period = this.rng.pick([14, 20]);
        indicator.std_dev = this.rng.pick([1.5, 2, 2.5]);
        break;
      case 'atr':
        indicator.period = this.rng.pick([7, 14]);
        break;
      case 'stochastic':
        indicator.k_period = 14;
        indicator.d_period = 3;
        break;
      case 'adx':
        indicator.period = this.rng.pick([14, 25]);
        break;
      default:
        break;
    }

    if (this.rng.nextBool(0.5)) {
      indicator.timeframe = this.rng.pick(TIMEFRAMES);
    }

    return indicator;
  }

  /**
   * Generate a random FEEL-subset condition expression.
   */
  generateCondition(depth = 0): string {
    if (depth >= this.config.maxDepth) {
      return this.generateSimpleCondition();
    }

    const choice = this.rng.nextInt(0, 4);
    switch (choice) {
      case 0:
        return this.generateSimpleCondition();
      case 1:
        return `${this.generateCondition(depth + 1)} and ${this.generateCondition(depth + 1)}`;
      case 2:
        return `${this.generateCondition(depth + 1)} or ${this.generateCondition(depth + 1)}`;
      case 3:
        return `not(${this.generateCondition(depth + 1)})`;
      case 4:
        return `if ${this.generateCondition(depth + 1)} then ${this.generateSimpleCondition()} else ${this.generateSimpleCondition()}`;
      default:
        return this.generateSimpleCondition();
    }
  }

  /**
   * Generate a random risk configuration.
   */
  generateRisk(): Record<string, unknown> {
    const risk: Record<string, unknown> = {};

    if (this.rng.nextBool(0.8)) {
      risk.max_drawdown = this.rng.nextFloat(5, 30);
    }
    if (this.rng.nextBool(0.7)) {
      risk.max_position_size = this.rng.nextFloat(1, 50);
    }
    if (this.rng.nextBool(0.6)) {
      risk.max_open_positions = this.rng.nextInt(1, 10);
    }
    if (this.rng.nextBool(0.5)) {
      risk.daily_loss_limit = this.rng.nextFloat(1, 10);
    }
    if (this.rng.nextBool(0.4)) {
      risk.max_leverage = this.rng.nextFloat(1, 20);
    }

    return risk;
  }

  /**
   * Generate a random lifecycle (Harel statechart).
   */
  generateLifecycle(): Record<string, unknown> {
    const states = this.rng.pickMultiple(
      [...LIFECYCLE_STATES],
      this.rng.nextInt(2, LIFECYCLE_STATES.length),
    );
    const initial = states[0] as string;

    const transitions: Record<string, unknown>[] = [];
    for (let i = 0; i < states.length - 1; i++) {
      transitions.push({
        from: states[i],
        to: states[i + 1],
        trigger: `trigger_${i}`,
      });
    }
    // Add a transition back to initial to complete the cycle
    transitions.push({
      from: states[states.length - 1],
      to: initial,
      trigger: 'reset',
    });

    return {
      initial,
      states: states.map((s) => ({ id: s })),
      transitions,
    };
  }

  /**
   * Generate a random parameter definition.
   */
  generateParameter(): Record<string, unknown> {
    const paramType = this.rng.pick(['number', 'string', 'boolean']);
    const param: Record<string, unknown> = {
      type: paramType,
      description: `A ${paramType} parameter for fuzz testing`,
    };

    switch (paramType) {
      case 'number':
        param.default = this.rng.nextFloat(0, 100);
        if (this.rng.nextBool(0.5)) {
          param.min = 0;
          param.max = 100;
        }
        break;
      case 'string':
        param.default = this.rng.pick(['low', 'medium', 'high']);
        if (this.rng.nextBool(0.5)) {
          param.enum = ['low', 'medium', 'high'];
        }
        break;
      case 'boolean':
        param.default = this.rng.nextBool();
        break;
    }

    return param;
  }

  /**
   * Generate a deliberately malformed OSS document.
   */
  generateMalformed(): Record<string, unknown> {
    const strategy = this.rng.nextInt(0, 7);

    switch (strategy) {
      case 0:
        // Missing required fields
        return { oss: '1.0.0' };
      case 1:
        // Wrong types
        return {
          oss: 123,
          info: 'not an object',
          assets: 'not an array',
          rules: null,
        };
      case 2:
        // Empty arrays where non-empty required
        return {
          oss: '1.0.0',
          info: { name: 'test', version: '1.0.0' },
          assets: [],
          rules: [],
        };
      case 3:
        // Invalid version
        return {
          oss: 'not-semver',
          info: { name: '', version: '' },
          assets: [{}],
          rules: [{}],
        };
      case 4:
        // Deeply nested garbage
        return {
          oss: '1.0.0',
          info: { name: 'test', version: '1.0.0' },
          assets: [{ type: 'nonexistent_type', symbol: 42 }],
          rules: [{ trigger: { type: 'invalid' }, actions: [{ type: 'nope' }] }],
        };
      case 5:
        // Extra unknown top-level fields
        return {
          ...this.generateDocument(),
          unknown_field: 'should not be here',
          '': null,
          [Symbol.for('bad')]: undefined,
        };
      case 6:
        // Overflow numbers
        return {
          oss: '1.0.0',
          info: { name: 'test', version: '1.0.0' },
          assets: [
            {
              id: 'a1',
              type: 'crypto_pair',
              symbol: 'BTC/USDT',
            },
          ],
          rules: [
            {
              id: 'r1',
              trigger: { type: 'price', value: Number.MAX_SAFE_INTEGER },
              actions: [{ type: 'market_buy', amount: -Infinity }],
            },
          ],
        };
      case 7:
        // Very long strings
        return {
          oss: '1.0.0',
          info: {
            name: 'A'.repeat(10000),
            version: '1.0.0',
            description: 'B'.repeat(100000),
          },
          assets: [{ id: 'a1', type: 'crypto_pair', symbol: 'BTC/USDT' }],
          rules: [
            {
              id: 'r1',
              trigger: { type: 'schedule', cron: '* * * * *' },
              actions: [{ type: 'alert', message: 'C'.repeat(10000) }],
            },
          ],
        };
      default:
        return {};
    }
  }

  /**
   * Mutate an existing document to create a variant.
   */
  mutateDocument(doc: Record<string, unknown>): Record<string, unknown> {
    const copy = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
    const strategy = this.rng.nextInt(0, 6);

    const keys = Object.keys(copy);
    if (keys.length === 0) return copy;

    switch (strategy) {
      case 0: {
        // Delete random field
        const key = this.rng.pick(keys);
        const { [key]: _, ...rest } = copy;
        return rest;
        break;
      }
      case 1: {
        // Add random field with random value
        const randomValue = this.rng.pick([42, 'random_string', true, null, [], {}, -1]);
        copy[`mutated_${this.rng.nextInt(0, 999)}`] = randomValue;
        break;
      }
      case 2: {
        // Change field type
        const key = this.rng.pick(keys);
        const current = copy[key];
        if (typeof current === 'string') {
          copy[key] = 42;
        } else if (typeof current === 'number') {
          copy[key] = 'was_a_number';
        } else if (typeof current === 'boolean') {
          copy[key] = 'was_a_boolean';
        } else if (Array.isArray(current)) {
          copy[key] = 'was_an_array';
        } else if (current !== null && typeof current === 'object') {
          copy[key] = 'was_an_object';
        } else {
          copy[key] = { mutated: true };
        }
        break;
      }
      case 3: {
        // Set to null/undefined/empty
        const key = this.rng.pick(keys);
        const nullish = this.rng.pick([null, '', 0, false, [], {}]);
        copy[key] = nullish;
        break;
      }
      case 4: {
        // Overflow numbers
        const key = this.rng.pick(keys);
        copy[key] = this.rng.pick([
          Number.MAX_SAFE_INTEGER,
          Number.MIN_SAFE_INTEGER,
          Infinity,
          -Infinity,
          NaN,
        ]);
        break;
      }
      case 5: {
        // Very long string
        const key = this.rng.pick(keys);
        copy[key] = 'X'.repeat(this.rng.nextInt(1000, 10000));
        break;
      }
      case 6: {
        // Duplicate/swap array entries
        const arrayKeys = keys.filter((k) => Array.isArray(copy[k]));
        if (arrayKeys.length > 0) {
          const key = this.rng.pick(arrayKeys);
          const arr = copy[key] as unknown[];
          if (arr.length > 0) {
            arr.push(arr[0]);
          }
        }
        break;
      }
    }

    return copy;
  }

  /**
   * Run a full fuzz campaign against a validator function.
   *
   * @param validator A function that returns true if the input is valid, or throws on crash.
   * @param config Override campaign configuration.
   */
  fuzz(validator: (doc: unknown) => boolean, config?: FuzzConfig): FuzzResult {
    const iterations = config?.iterations ?? this.config.iterations;
    const errors: FuzzError[] = [];
    let valid = 0;
    let invalid = 0;

    const start = performance.now();

    for (let i = 0; i < iterations; i++) {
      let doc: Record<string, unknown>;

      // Mix of generation strategies
      const choice = this.rng.nextInt(0, 3);
      switch (choice) {
        case 0:
          doc = this.generateDocument();
          break;
        case 1:
          doc = this.generateMalformed();
          break;
        case 2:
          doc = this.mutateDocument(this.generateDocument());
          break;
        default:
          doc = this.generateDocument();
          break;
      }

      try {
        const result = validator(doc);
        if (result) {
          valid++;
        } else {
          invalid++;
        }
      } catch (err) {
        errors.push({
          iteration: i,
          input: doc,
          error: err instanceof Error ? err.message : String(err),
          type: 'crash',
        });
      }
    }

    const duration = performance.now() - start;

    return {
      totalGenerated: iterations,
      valid,
      invalid,
      errors,
      duration,
    };
  }

  // --- Private helpers ---

  private generateSimpleCondition(): string {
    const choice = this.rng.nextInt(0, 4);
    switch (choice) {
      case 0: {
        const ind = this.rng.pick(CORE_INDICATORS);
        const period = this.rng.pick([7, 14, 20, 50]);
        const op = this.rng.pick(['>', '<', '>=', '<=', '=']);
        const val = this.rng.nextFloat(10, 90);
        return `${ind}(${period}) ${op} ${val.toFixed(2)}`;
      }
      case 1:
        return `close ${this.rng.pick(['>', '<'])} ${this.rng.nextFloat(100, 50000).toFixed(2)}`;
      case 2: {
        const ind1 = this.rng.pick(CORE_INDICATORS);
        const ind2 = this.rng.pick(CORE_INDICATORS);
        const fn = this.rng.pick(['crosses_above', 'crosses_below']);
        return `${fn}(${ind1}(14), ${ind2}(50))`;
      }
      case 3:
        return `close[1] ${this.rng.pick(['>', '<'])} close[2]`;
      case 4:
        return `volume > ${this.rng.nextInt(1000, 100000)}`;
      default:
        return 'true';
    }
  }
}
