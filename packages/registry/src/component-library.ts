import type { Component } from './types.js';

function setRecordKey<V>(record: Record<string, V>, key: string, value: V): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

/**
 * Built-in component library containing reusable OSS fragments.
 *
 * These components represent common patterns found across trading strategies
 * and can be applied to documents to quickly compose strategies.
 */
export const BUILT_IN_COMPONENTS: Component[] = [
  // --- Risk profiles ---
  {
    id: 'risk-conservative',
    name: 'Conservative Risk Profile',
    type: 'risk_profile',
    description:
      'Low-risk profile with tight stop-loss, small position sizes, and strict drawdown limits.',
    tags: ['risk', 'conservative', 'beginner'],
    schema: {
      risk: {
        max_position_size: { type: 'percentage', value: 2 },
        max_drawdown: { type: 'percentage', value: 5 },
        stop_loss: { type: 'percentage', value: 2 },
        max_open_positions: 3,
        max_daily_trades: 5,
        max_leverage: 1,
      },
    },
    parameters: {
      max_position_size: {
        type: 'number',
        default: 2,
        description: 'Max position size as percentage of portfolio',
      },
      max_drawdown: {
        type: 'number',
        default: 5,
        description: 'Max drawdown percentage before halting',
      },
    },
  },
  {
    id: 'risk-moderate',
    name: 'Moderate Risk Profile',
    type: 'risk_profile',
    description: 'Balanced risk profile suitable for intermediate traders.',
    tags: ['risk', 'moderate', 'balanced'],
    schema: {
      risk: {
        max_position_size: { type: 'percentage', value: 5 },
        max_drawdown: { type: 'percentage', value: 15 },
        stop_loss: { type: 'percentage', value: 5 },
        max_open_positions: 5,
        max_daily_trades: 10,
        max_leverage: 3,
      },
    },
    parameters: {
      max_position_size: {
        type: 'number',
        default: 5,
        description: 'Max position size as percentage of portfolio',
      },
      max_drawdown: {
        type: 'number',
        default: 15,
        description: 'Max drawdown percentage before halting',
      },
    },
  },
  {
    id: 'risk-aggressive',
    name: 'Aggressive Risk Profile',
    type: 'risk_profile',
    description: 'High-risk profile for experienced traders seeking maximum returns.',
    tags: ['risk', 'aggressive', 'advanced'],
    schema: {
      risk: {
        max_position_size: { type: 'percentage', value: 10 },
        max_drawdown: { type: 'percentage', value: 30 },
        stop_loss: { type: 'percentage', value: 10 },
        max_open_positions: 10,
        max_daily_trades: 50,
        max_leverage: 10,
      },
    },
    parameters: {
      max_position_size: {
        type: 'number',
        default: 10,
        description: 'Max position size as percentage of portfolio',
      },
      max_drawdown: {
        type: 'number',
        default: 30,
        description: 'Max drawdown percentage before halting',
      },
    },
  },

  // --- Common triggers ---
  {
    id: 'trigger-candle-close-1h',
    name: '1-Hour Candle Close Trigger',
    type: 'trigger',
    description: 'Fires on every 1-hour candle close.',
    tags: ['trigger', 'schedule', 'hourly'],
    schema: {
      trigger: {
        type: 'schedule',
        cron: '0 * * * *',
        description: 'Every 1-hour candle close',
      },
    },
  },
  {
    id: 'trigger-daily-rebalance',
    name: 'Daily Rebalance Trigger',
    type: 'trigger',
    description: 'Fires once daily at midnight UTC for portfolio rebalancing.',
    tags: ['trigger', 'schedule', 'daily', 'rebalance'],
    schema: {
      trigger: {
        type: 'schedule',
        cron: '0 0 * * *',
        description: 'Daily at midnight UTC',
      },
    },
  },

  // --- Common actions ---
  {
    id: 'action-close-all',
    name: 'Close All Positions',
    type: 'action',
    description: 'Closes all open positions at market price.',
    tags: ['action', 'close', 'emergency'],
    schema: {
      action: {
        type: 'close_position',
        asset: '$asset',
        percentage: 100,
      },
    },
    parameters: {
      asset: {
        type: 'string',
        default: '$asset',
        description: 'Asset reference to close',
      },
    },
  },
  {
    id: 'action-dca-entry-default',
    name: 'Default DCA Entry',
    type: 'action',
    description: 'Dollar-cost averaging entry with configurable amount and interval.',
    tags: ['action', 'dca', 'entry'],
    schema: {
      action: {
        type: 'dca_entry',
        asset: '$asset',
        amount: { type: 'fixed', value: 100 },
        interval: '1d',
      },
    },
    parameters: {
      amount: {
        type: 'number',
        default: 100,
        description: 'Fixed amount per DCA entry',
      },
      interval: {
        type: 'string',
        default: '1d',
        description: 'Interval between entries (e.g. 1d, 4h)',
      },
    },
  },

  // --- Common indicators / conditions ---
  {
    id: 'indicator-trend-sma-cross',
    name: 'SMA Crossover Indicator',
    type: 'indicator',
    description: 'Two simple moving averages for trend detection via crossover signals.',
    tags: ['indicator', 'sma', 'crossover', 'trend'],
    schema: {
      indicators: [
        { name: 'sma_fast', type: 'sma', params: { period: 20 }, source: 'close' },
        { name: 'sma_slow', type: 'sma', params: { period: 50 }, source: 'close' },
      ],
    },
    parameters: {
      fast_period: {
        type: 'number',
        default: 20,
        description: 'Fast SMA period',
      },
      slow_period: {
        type: 'number',
        default: 50,
        description: 'Slow SMA period',
      },
    },
  },
  {
    id: 'indicator-rsi-oversold',
    name: 'RSI Oversold Condition',
    type: 'condition',
    description: 'RSI indicator with an oversold threshold condition for mean-reversion entries.',
    tags: ['condition', 'rsi', 'oversold', 'mean-reversion'],
    schema: {
      indicators: [{ name: 'rsi_14', type: 'rsi', params: { period: 14 }, source: 'close' }],
      condition: 'rsi_14 < 30',
    },
    parameters: {
      period: {
        type: 'number',
        default: 14,
        description: 'RSI calculation period',
      },
      threshold: {
        type: 'number',
        default: 30,
        description: 'Oversold threshold',
      },
    },
  },

  // --- Lifecycle template ---
  {
    id: 'lifecycle-accumulate-hold-distribute',
    name: 'Accumulate-Hold-Distribute Lifecycle',
    type: 'lifecycle',
    description:
      'Three-phase lifecycle: accumulate positions, hold during trend, distribute on exit signals.',
    tags: ['lifecycle', 'statechart', 'three-phase'],
    schema: {
      lifecycle: {
        initial_state: 'accumulating',
        states: {
          accumulating: {
            description: 'Building position via DCA or limit orders',
            transitions: [
              {
                target: 'holding',
                trigger: { type: 'lifecycle', event: 'position_filled' },
              },
            ],
          },
          holding: {
            description: 'Holding position while trend continues',
            transitions: [
              {
                target: 'distributing',
                trigger: { type: 'lifecycle', event: 'exit_signal' },
              },
            ],
          },
          distributing: {
            description: 'Scaling out of position',
            transitions: [
              {
                target: 'accumulating',
                trigger: { type: 'lifecycle', event: 'fully_exited' },
              },
            ],
          },
        },
      },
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
 * Recursively apply parameter substitutions to an object.
 * Replaces string values that match `$paramName` with the param value.
 */
function applyParams(obj: unknown, params: Record<string, unknown>): unknown {
  if (typeof obj === 'string') {
    // Direct replacement for $-prefixed strings
    if (obj.startsWith('$')) {
      const key = obj.substring(1);
      if (Object.prototype.hasOwnProperty.call(params, key)) {
        return params[key];
      }
    }
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => applyParams(item, params));
  }
  if (obj !== null && typeof obj === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      setRecordKey(result, key, applyParams(value, params));
    }
    return result;
  }
  return obj;
}

/**
 * Manages a collection of reusable strategy components.
 *
 * Provides CRUD operations, search, and the ability to apply
 * components to OSS strategy documents.
 */
export class ComponentLibraryManager {
  private components: Map<string, Component>;

  /**
   * @param initial - Optional initial set of components (defaults to BUILT_IN_COMPONENTS).
   */
  constructor(initial?: Component[]) {
    this.components = new Map();
    const items = initial ?? BUILT_IN_COMPONENTS;
    for (const comp of items) {
      this.components.set(comp.id, comp);
    }
  }

  /**
   * Add a component to the library.
   *
   * @throws If a component with the same ID already exists.
   */
  add(component: Component): void {
    if (this.components.has(component.id)) {
      throw new Error(`Component "${component.id}" already exists`);
    }
    this.components.set(component.id, component);
  }

  /**
   * Remove a component by ID.
   *
   * @returns true if removed, false if not found.
   */
  remove(id: string): boolean {
    return this.components.delete(id);
  }

  /**
   * Get a component by ID.
   *
   * @returns The component, or null if not found.
   */
  get(id: string): Component | null {
    return this.components.get(id) ?? null;
  }

  /**
   * Search components by type, tags, or free text.
   */
  search(query: { type?: string; tags?: string[]; text?: string }): Component[] {
    let results = Array.from(this.components.values());

    if (query.type) {
      const t = query.type.toLowerCase();
      results = results.filter((c) => c.type.toLowerCase() === t);
    }

    if (query.tags && query.tags.length > 0) {
      results = results.filter((c) =>
        query.tags!.some((tag) => c.tags.some((ct) => ct.toLowerCase() === tag.toLowerCase())),
      );
    }

    if (query.text) {
      const text = query.text.toLowerCase();
      results = results.filter(
        (c) =>
          c.name.toLowerCase().includes(text) ||
          c.description.toLowerCase().includes(text) ||
          c.id.toLowerCase().includes(text),
      );
    }

    return results;
  }

  /**
   * List all components in the library.
   */
  list(): Component[] {
    return Array.from(this.components.values());
  }

  /**
   * Apply a component to a strategy document.
   *
   * Merges the component's schema fragment into the document,
   * optionally substituting parameters.
   *
   * @param doc - The OSS strategy document to modify.
   * @param componentId - The component to apply.
   * @param params - Optional parameter overrides.
   * @returns A new document with the component applied.
   * @throws If the component is not found.
   */
  applyComponent(
    doc: Record<string, unknown>,
    componentId: string,
    params?: Record<string, unknown>,
  ): Record<string, unknown> {
    const component = this.components.get(componentId);
    if (!component) {
      throw new Error(`Component "${componentId}" not found`);
    }

    let schema = deepClone(component.schema);

    // Apply parameter substitutions if provided
    if (params) {
      schema = applyParams(schema, params) as Record<string, unknown>;
    }

    // Merge the component schema into the document
    const result = deepClone(doc);

    for (const [key, value] of Object.entries(schema)) {
      if (key === 'indicators' && Array.isArray(value)) {
        // Merge indicators arrays
        const existing = (result[key] ?? []) as unknown[];
        setRecordKey(result, key, [...existing, ...value]);
      } else if (key === 'condition' && typeof value === 'string') {
        // Store condition as a top-level applied condition
        const existing = result['_applied_conditions'] as string[] | undefined;
        setRecordKey(result, '_applied_conditions', [...(existing ?? []), value]);
      } else {
        // Overwrite or set the key
        setRecordKey(result, key, value);
      }
    }

    return result;
  }
}
