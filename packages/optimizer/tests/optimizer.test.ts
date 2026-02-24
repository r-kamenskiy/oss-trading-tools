import { describe, it, expect } from 'vitest';
import {
  gridSearch,
  randomSearch,
  analyzeStrategy,
  generateRecommendations,
  sensitivityAnalysis,
} from '../src/index.js';
import type {
  ParamRange,
  Evaluator,
  GridSearchOptions,
  RandomSearchOptions,
  BacktestResult,
} from '../src/index.js';

// ────────────────────────────────────────────────────────────────
// Helper: minimal OSS document factory
// ────────────────────────────────────────────────────────────────

function makeDocument(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    oss: '1.0.0',
    info: {
      name: 'test-strategy',
      version: '1.0.0',
      description: 'A test strategy for unit tests.',
    },
    assets: [{ symbol: 'BTC/USDT', type: 'crypto_pair' }],
    parameters: {
      rsi_period: { type: 'integer', default: 14, min: 5, max: 30 },
      threshold: { type: 'number', default: 70, min: 50, max: 90 },
    },
    indicators: [{ name: 'rsi', type: 'rsi', params: { period: '$parameters.rsi_period' } }],
    rules: [
      {
        name: 'buy-rule',
        trigger: { type: 'indicator', indicator: 'rsi', condition: 'rsi < 30' },
        actions: [{ type: 'market_buy', amount: '100%' }],
      },
      {
        name: 'sell-rule',
        trigger: { type: 'indicator', indicator: 'rsi', condition: 'rsi > 70' },
        actions: [{ type: 'market_sell', amount: '100%' }],
      },
    ],
    ...overrides,
  };
}

function makeFullDocument(): Record<string, unknown> {
  return makeDocument({
    indicators: [
      { name: 'rsi', type: 'rsi', params: { period: 14 } },
      { name: 'sma', type: 'sma', params: { period: 20 } },
    ],
    rules: [
      {
        name: 'buy-rule',
        trigger: { type: 'indicator', indicator: 'rsi', condition: 'rsi < 30' },
        actions: [{ type: 'market_buy', amount: '100%' }],
      },
      {
        name: 'sell-rule',
        trigger: { type: 'indicator', indicator: 'rsi', condition: 'rsi > 70' },
        actions: [{ type: 'market_sell', amount: '100%' }],
      },
      {
        name: 'stop-loss-rule',
        trigger: { type: 'price', condition: 'close < entry * 0.95' },
        actions: [{ type: 'stop_loss', price: 'entry * 0.95' }],
      },
      {
        name: 'take-profit-rule',
        trigger: { type: 'price', condition: 'close > entry * 1.10' },
        actions: [{ type: 'take_profit', price: 'entry * 1.10' }],
      },
    ],
    risk: {
      max_drawdown: 0.2,
      max_position_size: 0.1,
    },
  });
}

// Simple evaluator: score is the sum of param values (deterministic)
const sumEvaluator: Evaluator = (_doc, params) => {
  return Object.values(params).reduce((sum, v) => sum + v, 0);
};

// Evaluator that returns negative distance from target (higher = closer)
function targetEvaluator(targets: Record<string, number>): Evaluator {
  return (_doc, params) => {
    let dist = 0;
    for (const [key, target] of Object.entries(targets)) {
      dist += Math.pow(params[key]! - target, 2);
    }
    return -dist;
  };
}

// ────────────────────────────────────────────────────────────────
// Grid Search Tests
// ────────────────────────────────────────────────────────────────

describe('gridSearch', () => {
  it('should optimize a single integer parameter', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 15, step: 1, type: 'integer' },
    ];

    const result = await gridSearch(doc, ranges, sumEvaluator);

    expect(result.best.params['rsi_period']).toBe(15);
    expect(result.best.score).toBe(15);
    expect(result.totalEvaluations).toBe(6); // 10,11,12,13,14,15
    expect(result.all).toHaveLength(6);
  });

  it('should optimize two parameters', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 12, step: 1, type: 'integer' },
      { name: 'threshold', min: 60, max: 70, step: 5, type: 'number' },
    ];

    const result = await gridSearch(doc, ranges, sumEvaluator);

    expect(result.best.params['rsi_period']).toBe(12);
    expect(result.best.params['threshold']).toBe(70);
    expect(result.best.score).toBe(82); // 12 + 70
    expect(result.totalEvaluations).toBe(9); // 3 * 3
  });

  it('should handle fractional step sizes', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'threshold', min: 0, max: 1, step: 0.25, type: 'number' },
    ];

    const result = await gridSearch(doc, ranges, sumEvaluator);

    expect(result.totalEvaluations).toBe(5); // 0, 0.25, 0.5, 0.75, 1.0
    expect(result.best.params['threshold']).toBe(1);
  });

  it('should respect maxEvaluations limit', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 1, max: 100, step: 1, type: 'integer' },
    ];
    const options: GridSearchOptions = { maxEvaluations: 10 };

    const result = await gridSearch(doc, ranges, sumEvaluator, options);

    expect(result.totalEvaluations).toBe(10);
    expect(result.all).toHaveLength(10);
  });

  it('should return results sorted by score descending', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 1, max: 5, step: 1, type: 'integer' },
    ];

    const result = await gridSearch(doc, ranges, sumEvaluator);

    for (let i = 1; i < result.all.length; i++) {
      expect(result.all[i - 1]!.score).toBeGreaterThanOrEqual(result.all[i]!.score);
    }
  });

  it('should find the correct best result with a target evaluator', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 20, step: 1, type: 'integer' },
    ];

    const result = await gridSearch(doc, ranges, targetEvaluator({ rsi_period: 14 }));

    expect(result.best.params['rsi_period']).toBe(14);
    expect(result.best.score).toBeCloseTo(0); // Distance 0 from target
  });

  it('should throw for empty parameter ranges', async () => {
    const doc = makeDocument();
    await expect(gridSearch(doc, [], sumEvaluator)).rejects.toThrow('At least one parameter range');
  });

  it('should throw for invalid step size', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'x', min: 0, max: 10, step: -1, type: 'integer' },
    ];

    await expect(gridSearch(doc, ranges, sumEvaluator)).rejects.toThrow('must be positive');
  });

  it('should throw for min > max', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'x', min: 10, max: 5, step: 1, type: 'integer' },
    ];

    await expect(gridSearch(doc, ranges, sumEvaluator)).rejects.toThrow('must be <=');
  });

  it('should handle a single-point range', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 14, max: 14, step: 1, type: 'integer' },
    ];

    const result = await gridSearch(doc, ranges, sumEvaluator);

    expect(result.totalEvaluations).toBe(1);
    expect(result.best.params['rsi_period']).toBe(14);
  });

  it('should apply parameters to the document', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 10, step: 1, type: 'integer' },
    ];

    let capturedParams: Record<string, unknown> | undefined;
    const capturingEvaluator: Evaluator = (d, params) => {
      const p = d['parameters'] as Record<string, Record<string, unknown>>;
      capturedParams = { rsi_default: p['rsi_period']?.['default'] };
      return params['rsi_period']!;
    };

    await gridSearch(doc, ranges, capturingEvaluator);

    expect(capturedParams).toBeDefined();
    expect(capturedParams!['rsi_default']).toBe(10);
  });

  it('should use default step sizes', async () => {
    const doc = makeDocument();
    const intRange: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 12, type: 'integer' },
    ];
    const numRange: ParamRange[] = [
      { name: 'threshold', min: 0, max: 0.3, type: 'number' },
    ];

    const intResult = await gridSearch(doc, intRange, sumEvaluator);
    expect(intResult.totalEvaluations).toBe(3); // step=1: 10,11,12

    const numResult = await gridSearch(doc, numRange, sumEvaluator);
    expect(numResult.totalEvaluations).toBe(4); // step=0.1: 0,0.1,0.2,0.3
  });

  it('should work with async evaluator', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 12, step: 1, type: 'integer' },
    ];
    const asyncEvaluator: Evaluator = async (_doc, params) => {
      return params['rsi_period']!;
    };

    const result = await gridSearch(doc, ranges, asyncEvaluator);

    expect(result.best.params['rsi_period']).toBe(12);
    expect(result.totalEvaluations).toBe(3);
  });

  it('should support parallel evaluation', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 14, step: 1, type: 'integer' },
    ];
    const options: GridSearchOptions = { parallel: true };

    const result = await gridSearch(doc, ranges, sumEvaluator, options);

    expect(result.best.params['rsi_period']).toBe(14);
    expect(result.totalEvaluations).toBe(5);
  });

  it('should preserve paramRanges in result', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 15, step: 1, type: 'integer' },
    ];

    const result = await gridSearch(doc, ranges, sumEvaluator);

    expect(result.paramRanges).toBe(ranges);
  });

  it('should not prototype-pollute via __proto__ param name', async () => {
    const prev = (Object.prototype as any)['default'];
    try {
      delete (Object.prototype as any)['default'];

      const doc = makeDocument();
      const ranges: ParamRange[] = [
        { name: '__proto__', min: 1, max: 1, step: 1, type: 'integer' },
      ];

      await gridSearch(doc, ranges, sumEvaluator);

      expect(({} as any)['default']).toBeUndefined();
    } finally {
      if (prev === undefined) delete (Object.prototype as any)['default'];
      else (Object.prototype as any)['default'] = prev;
    }
  });
});

// ────────────────────────────────────────────────────────────────
// Random Search Tests
// ────────────────────────────────────────────────────────────────

describe('randomSearch', () => {
  it('should perform a basic random search', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 20, type: 'integer' },
    ];
    const options: RandomSearchOptions = { maxEvaluations: 50, seed: 42 };

    const result = await randomSearch(doc, ranges, sumEvaluator, options);

    expect(result.totalEvaluations).toBe(50);
    expect(result.all).toHaveLength(50);
    expect(result.best.params['rsi_period']).toBeGreaterThanOrEqual(10);
    expect(result.best.params['rsi_period']).toBeLessThanOrEqual(20);
  });

  it('should produce reproducible results with same seed', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 20, type: 'integer' },
      { name: 'threshold', min: 50, max: 90, type: 'number' },
    ];
    const options: RandomSearchOptions = { maxEvaluations: 20, seed: 123 };

    const result1 = await randomSearch(doc, ranges, sumEvaluator, options);
    const result2 = await randomSearch(doc, ranges, sumEvaluator, options);

    // Same seed should produce identical results
    expect(result1.all.map((r) => r.params)).toEqual(result2.all.map((r) => r.params));
    expect(result1.best.score).toBe(result2.best.score);
  });

  it('should produce different results with different seeds', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 20, type: 'integer' },
    ];

    const result1 = await randomSearch(doc, ranges, sumEvaluator, {
      maxEvaluations: 20,
      seed: 1,
    });
    const result2 = await randomSearch(doc, ranges, sumEvaluator, {
      maxEvaluations: 20,
      seed: 999,
    });

    // Different seeds should produce different results (extremely unlikely to match)
    const params1 = result1.all.map((r) => r.params['rsi_period']);
    const params2 = result2.all.map((r) => r.params['rsi_period']);
    expect(params1).not.toEqual(params2);
  });

  it('should respect maxEvaluations', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 20, type: 'integer' },
    ];

    const result = await randomSearch(doc, ranges, sumEvaluator, {
      maxEvaluations: 5,
      seed: 42,
    });

    expect(result.totalEvaluations).toBe(5);
    expect(result.all).toHaveLength(5);
  });

  it('should return results sorted by score descending', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 1, max: 100, type: 'integer' },
    ];

    const result = await randomSearch(doc, ranges, sumEvaluator, {
      maxEvaluations: 30,
      seed: 42,
    });

    for (let i = 1; i < result.all.length; i++) {
      expect(result.all[i - 1]!.score).toBeGreaterThanOrEqual(result.all[i]!.score);
    }
  });

  it('should generate values within range bounds', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 20, type: 'integer' },
      { name: 'threshold', min: 50.0, max: 90.0, type: 'number' },
    ];

    const result = await randomSearch(doc, ranges, sumEvaluator, {
      maxEvaluations: 100,
      seed: 42,
    });

    for (const eval_ of result.all) {
      expect(eval_.params['rsi_period']).toBeGreaterThanOrEqual(10);
      expect(eval_.params['rsi_period']).toBeLessThanOrEqual(20);
      expect(eval_.params['threshold']).toBeGreaterThanOrEqual(50);
      expect(eval_.params['threshold']).toBeLessThanOrEqual(90);
    }
  });

  it('should generate integer values for integer type', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 20, type: 'integer' },
    ];

    const result = await randomSearch(doc, ranges, sumEvaluator, {
      maxEvaluations: 50,
      seed: 42,
    });

    for (const eval_ of result.all) {
      expect(Number.isInteger(eval_.params['rsi_period'])).toBe(true);
    }
  });

  it('should throw for empty parameter ranges', async () => {
    const doc = makeDocument();
    await expect(
      randomSearch(doc, [], sumEvaluator, { maxEvaluations: 10 }),
    ).rejects.toThrow('At least one parameter range');
  });

  it('should throw for non-positive maxEvaluations', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'x', min: 0, max: 10, type: 'integer' },
    ];

    await expect(
      randomSearch(doc, ranges, sumEvaluator, { maxEvaluations: 0 }),
    ).rejects.toThrow('maxEvaluations must be positive');
  });

  it('should use default seed when not specified', async () => {
    const doc = makeDocument();
    const ranges: ParamRange[] = [
      { name: 'rsi_period', min: 10, max: 20, type: 'integer' },
    ];

    // Without seed, should still produce deterministic results (default seed = 42)
    const result1 = await randomSearch(doc, ranges, sumEvaluator, { maxEvaluations: 10 });
    const result2 = await randomSearch(doc, ranges, sumEvaluator, { maxEvaluations: 10 });

    expect(result1.all.map((r) => r.params)).toEqual(result2.all.map((r) => r.params));
  });
});

// ────────────────────────────────────────────────────────────────
// Strategy Analyzer Tests
// ────────────────────────────────────────────────────────────────

describe('analyzeStrategy', () => {
  it('should analyze a simple strategy', () => {
    const doc = makeDocument();
    const analysis = analyzeStrategy(doc);

    expect(analysis.ruleCount).toBe(2);
    expect(analysis.indicatorCount).toBe(1);
    expect(analysis.parameterCount).toBe(2);
    expect(analysis.hasStopLoss).toBe(false);
    expect(analysis.hasTakeProfit).toBe(false);
    expect(analysis.hasTrailingStop).toBe(false);
    expect(analysis.hasLifecycle).toBe(false);
    expect(analysis.hasComposition).toBe(false);
    expect(analysis.complexity).toBe('simple');
  });

  it('should detect all action types', () => {
    const doc = makeDocument({
      rules: [
        {
          name: 'r1',
          trigger: { type: 'indicator' },
          actions: [{ type: 'market_buy' }, { type: 'stop_loss' }],
        },
        {
          name: 'r2',
          trigger: { type: 'price' },
          actions: [{ type: 'take_profit' }, { type: 'trailing_stop' }],
        },
      ],
    });

    const analysis = analyzeStrategy(doc);

    expect(analysis.hasStopLoss).toBe(true);
    expect(analysis.hasTakeProfit).toBe(true);
    expect(analysis.hasTrailingStop).toBe(true);
    expect(analysis.actionTypes).toContain('market_buy');
    expect(analysis.actionTypes).toContain('stop_loss');
    expect(analysis.actionTypes).toContain('take_profit');
    expect(analysis.actionTypes).toContain('trailing_stop');
  });

  it('should detect trigger types', () => {
    const doc = makeDocument({
      rules: [
        { name: 'r1', trigger: { type: 'indicator' }, actions: [] },
        { name: 'r2', trigger: { type: 'price' }, actions: [] },
        { name: 'r3', trigger: { type: 'schedule' }, actions: [] },
      ],
    });

    const analysis = analyzeStrategy(doc);

    expect(analysis.triggerTypes).toEqual(['indicator', 'price', 'schedule']);
  });

  it('should detect asset types', () => {
    const doc = makeDocument({
      assets: [
        { symbol: 'BTC/USDT', type: 'crypto_pair' },
        { symbol: 'AAPL', type: 'equity' },
        { symbol: 'EUR/USD', type: 'forex_pair' },
      ],
    });

    const analysis = analyzeStrategy(doc);

    expect(analysis.assetTypes).toEqual(['crypto_pair', 'equity', 'forex_pair']);
  });

  it('should classify complexity as moderate', () => {
    const doc = makeDocument({
      rules: Array.from({ length: 4 }, (_, i) => ({
        name: `rule-${i}`,
        trigger: { type: 'indicator' },
        actions: [{ type: 'market_buy' }],
      })),
      indicators: Array.from({ length: 4 }, (_, i) => ({
        name: `ind-${i}`,
        type: 'sma',
        params: {},
      })),
    });

    const analysis = analyzeStrategy(doc);

    expect(analysis.complexity).toBe('moderate');
  });

  it('should classify complexity as complex with lifecycle and many rules', () => {
    const doc = makeDocument({
      rules: Array.from({ length: 8 }, (_, i) => ({
        name: `rule-${i}`,
        trigger: { type: 'indicator' },
        actions: [{ type: 'market_buy' }],
      })),
      indicators: Array.from({ length: 7 }, (_, i) => ({
        name: `ind-${i}`,
        type: 'sma',
        params: {},
      })),
      lifecycle: { initial: 'idle', states: {} },
      components: { shared_rule: {} },
    });

    const analysis = analyzeStrategy(doc);

    expect(analysis.complexity).toBe('complex');
  });

  it('should detect lifecycle', () => {
    const doc = makeDocument({
      lifecycle: { initial: 'idle', states: { idle: {}, positioned: {} } },
    });

    const analysis = analyzeStrategy(doc);

    expect(analysis.hasLifecycle).toBe(true);
  });

  it('should detect composition', () => {
    const doc = makeDocument({
      components: { shared: { type: 'rule' } },
    });

    const analysis = analyzeStrategy(doc);

    expect(analysis.hasComposition).toBe(true);
  });

  it('should calculate high risk score for strategy with no protections', () => {
    const doc = makeDocument({
      rules: [
        {
          name: 'r1',
          trigger: { type: 'indicator' },
          actions: [{ type: 'market_buy' }],
        },
      ],
    });

    const analysis = analyzeStrategy(doc);

    // No stop-loss (+30), no take-profit (+15), no trailing (+5), no risk config (+20) = 70
    expect(analysis.riskScore).toBe(70);
  });

  it('should calculate low risk score for well-protected strategy', () => {
    const doc = makeFullDocument();
    const analysis = analyzeStrategy(doc);

    // Has stop-loss, take-profit, risk config with max_drawdown
    // Missing: trailing stop (+5)
    expect(analysis.riskScore).toBe(5);
  });

  it('should increase risk score for high leverage', () => {
    const doc = makeDocument({
      rules: [
        {
          name: 'r1',
          trigger: { type: 'indicator' },
          actions: [{ type: 'stop_loss' }, { type: 'take_profit' }, { type: 'trailing_stop' }],
        },
      ],
      risk: { max_drawdown: 0.2, max_leverage: 20 },
    });

    const analysis = analyzeStrategy(doc);

    expect(analysis.riskScore).toBe(20); // high leverage
  });

  it('should find issues: missing description', () => {
    const doc = makeDocument({
      info: { name: 'test', version: '1.0.0' },
    });

    const analysis = analyzeStrategy(doc);

    expect(analysis.issues).toContain('Strategy is missing a description');
  });

  it('should find issues: missing risk config', () => {
    const doc = makeDocument();
    const analysis = analyzeStrategy(doc);

    expect(analysis.issues).toContain('No risk configuration defined');
  });

  it('should find issues: no stop-loss', () => {
    const doc = makeDocument();
    const analysis = analyzeStrategy(doc);

    expect(analysis.issues).toContain('No stop-loss action defined — high risk of large losses');
  });

  it('should handle empty/minimal document', () => {
    const doc = { oss: '1.0.0', info: { name: 'min', version: '1.0.0', description: 'Minimal.' } };
    const analysis = analyzeStrategy(doc);

    expect(analysis.ruleCount).toBe(0);
    expect(analysis.indicatorCount).toBe(0);
    expect(analysis.parameterCount).toBe(0);
    expect(analysis.complexity).toBe('simple');
    expect(analysis.triggerTypes).toEqual([]);
    expect(analysis.actionTypes).toEqual([]);
    expect(analysis.assetTypes).toEqual([]);
  });

  it('should handle document with empty arrays', () => {
    const doc = makeDocument({
      rules: [],
      indicators: [],
      assets: [],
      parameters: {},
    });

    const analysis = analyzeStrategy(doc);

    expect(analysis.ruleCount).toBe(0);
    expect(analysis.indicatorCount).toBe(0);
    expect(analysis.parameterCount).toBe(0);
  });

  it('should find issue for no-param strategy with indicators', () => {
    const doc = makeDocument({
      parameters: {},
      indicators: [{ name: 'rsi', type: 'rsi', params: { period: 14 } }],
    });

    const analysis = analyzeStrategy(doc);

    expect(analysis.issues).toContain('No parameters defined — strategy cannot be optimized');
  });
});

// ────────────────────────────────────────────────────────────────
// Recommendations Tests
// ────────────────────────────────────────────────────────────────

describe('generateRecommendations', () => {
  it('should recommend stop-loss when missing', () => {
    const doc = makeDocument();
    const recs = generateRecommendations(doc);

    const stopLossRec = recs.find((r) => r.title.includes('stop-loss'));
    expect(stopLossRec).toBeDefined();
    expect(stopLossRec!.priority).toBe('high');
    expect(stopLossRec!.type).toBe('risk');
  });

  it('should recommend take-profit when missing', () => {
    const doc = makeDocument();
    const recs = generateRecommendations(doc);

    const tpRec = recs.find((r) => r.title.includes('take-profit'));
    expect(tpRec).toBeDefined();
    expect(tpRec!.priority).toBe('medium');
  });

  it('should recommend risk config when missing', () => {
    const doc = makeDocument();
    const recs = generateRecommendations(doc);

    const riskRec = recs.find((r) => r.title.includes('risk configuration'));
    expect(riskRec).toBeDefined();
    expect(riskRec!.priority).toBe('high');
  });

  it('should recommend description when missing', () => {
    const doc = makeDocument({
      info: { name: 'test', version: '1.0.0' },
    });

    const recs = generateRecommendations(doc);

    const descRec = recs.find((r) => r.title.includes('description'));
    expect(descRec).toBeDefined();
    expect(descRec!.priority).toBe('low');
  });

  it('should recommend confirmation indicator for single-indicator strategy', () => {
    const doc = makeDocument({
      indicators: [{ name: 'rsi', type: 'rsi', params: {} }],
    });

    const recs = generateRecommendations(doc);

    const indRec = recs.find((r) => r.title.includes('confirmation'));
    expect(indRec).toBeDefined();
    expect(indRec!.type).toBe('indicator');
  });

  it('should sort recommendations by priority then type', () => {
    const doc = makeDocument({
      info: { name: 'test', version: '1.0.0' },
      indicators: [{ name: 'rsi', type: 'rsi', params: {} }],
    });

    const recs = generateRecommendations(doc);

    // Verify high-priority recs come before medium, medium before low
    const priorities = recs.map((r) => r.priority);
    const order = { high: 0, medium: 1, low: 2 };
    for (let i = 1; i < priorities.length; i++) {
      expect(order[priorities[i - 1]!]).toBeLessThanOrEqual(order[priorities[i]!]);
    }
  });

  it('should produce few recommendations for a clean strategy', () => {
    const doc = makeFullDocument();
    const recs = generateRecommendations(doc);

    // Well-configured strategy should have minimal recommendations
    const highPriorityRecs = recs.filter((r) => r.priority === 'high');
    expect(highPriorityRecs.length).toBe(0);
  });

  it('should include backtest-based recommendation for low Sharpe ratio', () => {
    const doc = makeFullDocument();
    const backtest: BacktestResult = { sharpeRatio: 0.5 };

    const recs = generateRecommendations(doc, backtest);

    const sharpeRec = recs.find((r) => r.title.includes('risk-adjusted'));
    expect(sharpeRec).toBeDefined();
    expect(sharpeRec!.priority).toBe('high');
  });

  it('should include backtest-based recommendation for high drawdown', () => {
    const doc = makeFullDocument();
    const backtest: BacktestResult = { maxDrawdown: 0.45 };

    const recs = generateRecommendations(doc, backtest);

    const ddRec = recs.find((r) => r.title.includes('drawdown'));
    expect(ddRec).toBeDefined();
    expect(ddRec!.priority).toBe('high');
    expect(ddRec!.type).toBe('risk');
  });

  it('should include backtest-based recommendation for low win rate', () => {
    const doc = makeFullDocument();
    const backtest: BacktestResult = { winRate: 0.2 };

    const recs = generateRecommendations(doc, backtest);

    const wrRec = recs.find((r) => r.title.includes('entry signal'));
    expect(wrRec).toBeDefined();
  });

  it('should include backtest-based recommendation for too few trades', () => {
    const doc = makeFullDocument();
    const backtest: BacktestResult = { totalTrades: 5 };

    const recs = generateRecommendations(doc, backtest);

    const tradeRec = recs.find((r) => r.title.includes('sample size'));
    expect(tradeRec).toBeDefined();
  });

  it('should include backtest-based recommendation for unprofitable strategy', () => {
    const doc = makeFullDocument();
    const backtest: BacktestResult = { profitFactor: 0.7 };

    const recs = generateRecommendations(doc, backtest);

    const pfRec = recs.find((r) => r.title.includes('unprofitable'));
    expect(pfRec).toBeDefined();
    expect(pfRec!.priority).toBe('high');
  });

  it('should include suggestions in recommendations', () => {
    const doc = makeDocument();
    const recs = generateRecommendations(doc);

    // All important recommendations should have suggestions
    const highPriority = recs.filter((r) => r.priority === 'high');
    for (const rec of highPriority) {
      expect(rec.suggestion).toBeDefined();
      expect(rec.suggestion!.length).toBeGreaterThan(0);
    }
  });

  it('should recommend max_drawdown when risk config has no drawdown', () => {
    const doc = makeDocument({
      rules: [
        {
          name: 'r1',
          trigger: { type: 'indicator' },
          actions: [{ type: 'stop_loss' }, { type: 'take_profit' }],
        },
      ],
      risk: { max_position_size: 0.1 },
    });

    const recs = generateRecommendations(doc);

    const ddRec = recs.find((r) => r.title.includes('drawdown limit'));
    expect(ddRec).toBeDefined();
    expect(ddRec!.priority).toBe('high');
  });
});

// ────────────────────────────────────────────────────────────────
// Sensitivity Analysis Tests
// ────────────────────────────────────────────────────────────────

describe('sensitivityAnalysis', () => {
  it('should analyze a linear parameter sensitivity', async () => {
    const doc = makeDocument();
    const range: ParamRange = { name: 'rsi_period', min: 10, max: 20, step: 1, type: 'integer' };

    // Score equals the parameter value — perfect linear relationship
    const result = await sensitivityAnalysis(doc, range, sumEvaluator);

    expect(result.paramName).toBe('rsi_period');
    expect(result.optimalValue).toBe(20); // Highest value = highest score
    expect(result.points).toHaveLength(11); // 10 through 20
    expect(result.sensitivity).toBeGreaterThan(0);
  });

  it('should detect insensitive parameter', async () => {
    const doc = makeDocument();
    const range: ParamRange = { name: 'rsi_period', min: 10, max: 20, step: 1, type: 'integer' };

    // Score is constant regardless of parameter value
    const constEvaluator: Evaluator = () => 42;
    const result = await sensitivityAnalysis(doc, range, constEvaluator);

    expect(result.sensitivity).toBe(0);
  });

  it('should find optimal value for quadratic function', async () => {
    const doc = makeDocument();
    const range: ParamRange = { name: 'rsi_period', min: 10, max: 20, step: 1, type: 'integer' };

    // Score = -(x - 15)^2 — maximum at x=15
    const quadEvaluator: Evaluator = (_doc, params) => {
      const x = params['rsi_period']!;
      return -Math.pow(x - 15, 2);
    };

    const result = await sensitivityAnalysis(doc, range, quadEvaluator);

    expect(result.optimalValue).toBe(15);
    expect(result.sensitivity).toBeGreaterThan(0);
  });

  it('should include all sweep points in result', async () => {
    const doc = makeDocument();
    const range: ParamRange = { name: 'rsi_period', min: 10, max: 14, step: 2, type: 'integer' };

    const result = await sensitivityAnalysis(doc, range, sumEvaluator);

    expect(result.points).toHaveLength(3); // 10, 12, 14
    expect(result.points.map((p) => p.value)).toEqual([10, 12, 14]);
  });

  it('should use base params for other parameters', async () => {
    const doc = makeDocument();
    const range: ParamRange = { name: 'rsi_period', min: 10, max: 12, step: 1, type: 'integer' };
    const baseParams = { threshold: 100 };

    // Score = rsi_period + threshold
    const result = await sensitivityAnalysis(doc, range, sumEvaluator, baseParams);

    // Best score = 12 + 100 = 112
    expect(result.points[2]!.score).toBe(112);
  });

  it('should throw for invalid step', async () => {
    const doc = makeDocument();
    const range: ParamRange = { name: 'x', min: 0, max: 10, step: 0, type: 'integer' };

    await expect(sensitivityAnalysis(doc, range, sumEvaluator)).rejects.toThrow('must be positive');
  });

  it('should throw for min > max', async () => {
    const doc = makeDocument();
    const range: ParamRange = { name: 'x', min: 20, max: 10, step: 1, type: 'integer' };

    await expect(sensitivityAnalysis(doc, range, sumEvaluator)).rejects.toThrow('must be <=');
  });

  it('should handle single-point range', async () => {
    const doc = makeDocument();
    const range: ParamRange = { name: 'rsi_period', min: 14, max: 14, step: 1, type: 'integer' };

    const result = await sensitivityAnalysis(doc, range, sumEvaluator);

    expect(result.points).toHaveLength(1);
    expect(result.optimalValue).toBe(14);
    expect(result.sensitivity).toBe(0); // Only one point, no variation
  });

  it('should produce sensitivity between 0 and 1', async () => {
    const doc = makeDocument();
    const range: ParamRange = {
      name: 'rsi_period',
      min: 1,
      max: 100,
      step: 1,
      type: 'integer',
    };

    const result = await sensitivityAnalysis(doc, range, sumEvaluator);

    expect(result.sensitivity).toBeGreaterThanOrEqual(0);
    expect(result.sensitivity).toBeLessThanOrEqual(1);
  });
});
