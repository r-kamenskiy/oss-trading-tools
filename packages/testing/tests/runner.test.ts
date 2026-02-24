import { describe, it, expect } from 'vitest';
import { runTestSpec, runScenario } from '../src/runner.js';
import type { TestSpec, TestScenario, Bar } from '../src/types.js';

function makeBar(close: number, index: number): Bar {
  const date = new Date(2024, 0, index + 1);
  return {
    timestamp: date.toISOString(),
    open: close - 1,
    high: close + 2,
    low: close - 3,
    close,
    volume: 1000,
  };
}

function makeDocument(overrides?: Partial<Record<string, unknown>>): Record<string, unknown> {
  return {
    oss: '1.0.0',
    info: { name: 'test', version: '1.0.0' },
    assets: [{ id: 'BTC/USDT', type: 'crypto_pair', pair: 'BTC/USDT' }],
    rules: [],
    ...overrides,
  };
}

describe('runTestSpec', () => {
  it('should run all scenarios and report results', () => {
    const doc = makeDocument({
      rules: [
        {
          id: 'buy_rule',
          trigger: { id: 'trig', type: 'candle_close' },
          condition: 'true',
          actions: [{ type: 'market_buy', amount: 1 }],
        },
      ],
    });

    const spec: TestSpec = {
      version: '1.0',
      strategy: './test.oss.yaml',
      scenarios: [
        {
          name: 'Buy fires on first bar',
          data: [makeBar(100, 0)],
          steps: [
            { bar: 0, expectAction: 'market_buy' },
          ],
        },
        {
          name: 'Direction is long after buy',
          data: [makeBar(100, 0)],
          steps: [
            { bar: 0, expectDirection: 'long' },
          ],
        },
      ],
    };

    const result = runTestSpec(spec, doc);
    expect(result.strategy).toBe('./test.oss.yaml');
    expect(result.scenarios).toHaveLength(2);
    expect(result.totalPassed).toBe(2);
    expect(result.totalFailed).toBe(0);
    expect(result.duration).toBeGreaterThanOrEqual(0);
  });
});

describe('runScenario', () => {
  it('should pass when expectAction matches', () => {
    const doc = makeDocument({
      rules: [
        {
          id: 'buy_rule',
          trigger: { id: 'trig', type: 'candle_close' },
          condition: 'true',
          actions: [{ type: 'market_buy', amount: 1 }],
        },
      ],
    });

    const scenario: TestScenario = {
      name: 'Buy on every bar',
      data: [makeBar(100, 0)],
      steps: [
        { bar: 0, expectAction: 'market_buy' },
      ],
    };

    const result = runScenario(doc, scenario);
    expect(result.passed).toBe(true);
    expect(result.steps[0]!.passed).toBe(true);
  });

  it('should fail when expectAction does not match', () => {
    const doc = makeDocument({
      rules: [
        {
          id: 'buy_rule',
          trigger: { id: 'trig', type: 'candle_close' },
          condition: 'close > 200',
          actions: [{ type: 'market_buy', amount: 1 }],
        },
      ],
    });

    const scenario: TestScenario = {
      name: 'Expects buy but condition fails',
      data: [makeBar(100, 0)],
      steps: [
        { bar: 0, expectAction: 'market_buy' },
      ],
    };

    const result = runScenario(doc, scenario);
    expect(result.passed).toBe(false);
    expect(result.steps[0]!.passed).toBe(false);
    expect(result.steps[0]!.message).toContain('Expected action');
  });

  it('should pass when expectDirection matches', () => {
    const doc = makeDocument({
      rules: [
        {
          id: 'buy_rule',
          trigger: { id: 'trig', type: 'candle_close' },
          condition: 'true',
          actions: [{ type: 'market_buy', amount: 1 }],
        },
      ],
    });

    const scenario: TestScenario = {
      name: 'Long direction after buy',
      data: [makeBar(100, 0)],
      steps: [
        { bar: 0, expectDirection: 'long' },
      ],
    };

    const result = runScenario(doc, scenario);
    expect(result.passed).toBe(true);
  });

  it('should pass when expectNoAction is not fired', () => {
    const doc = makeDocument({
      rules: [
        {
          id: 'buy_rule',
          trigger: { id: 'trig', type: 'candle_close' },
          condition: 'close > 200',
          actions: [{ type: 'market_buy', amount: 1 }],
        },
      ],
    });

    const scenario: TestScenario = {
      name: 'No buy when condition fails',
      data: [makeBar(100, 0)],
      steps: [
        { bar: 0, expectNoAction: 'market_buy' },
      ],
    };

    const result = runScenario(doc, scenario);
    expect(result.passed).toBe(true);
  });

  it('should fail when expectNoAction is fired', () => {
    const doc = makeDocument({
      rules: [
        {
          id: 'buy_rule',
          trigger: { id: 'trig', type: 'candle_close' },
          condition: 'true',
          actions: [{ type: 'market_buy', amount: 1 }],
        },
      ],
    });

    const scenario: TestScenario = {
      name: 'Should fail - buy fires when told not to',
      data: [makeBar(100, 0)],
      steps: [
        { bar: 0, expectNoAction: 'market_buy' },
      ],
    };

    const result = runScenario(doc, scenario);
    expect(result.passed).toBe(false);
    expect(result.steps[0]!.message).toContain('Expected no');
  });

  it('should handle scenarios with multiple steps', () => {
    const doc = makeDocument({
      rules: [
        {
          id: 'buy_rule',
          trigger: { id: 'trig', type: 'candle_close' },
          condition: 'close < 110',
          actions: [{ type: 'market_buy', amount: 1 }],
        },
        {
          id: 'close_rule',
          trigger: { id: 'trig2', type: 'candle_close' },
          condition: 'close >= 110',
          actions: [{ type: 'close_position' }],
        },
      ],
    });

    const scenario: TestScenario = {
      name: 'Buy then close',
      data: [
        makeBar(100, 0),
        makeBar(120, 1),
      ],
      steps: [
        { bar: 0, expectAction: 'market_buy', expectDirection: 'long' },
        { bar: 1, expectAction: 'close_position', expectDirection: 'flat' },
      ],
    };

    const result = runScenario(doc, scenario);
    expect(result.passed).toBe(true);
    expect(result.steps).toHaveLength(2);
    expect(result.steps[0]!.passed).toBe(true);
    expect(result.steps[1]!.passed).toBe(true);
  });

  it('should handle error scenarios gracefully', () => {
    const doc = makeDocument();

    const scenario: TestScenario = {
      name: 'Empty data scenario',
      data: [],
      steps: [
        { bar: 0, expectAction: 'market_buy' },
      ],
    };

    const result = runScenario(doc, scenario);
    expect(result.passed).toBe(false);
    expect(result.error).toBeDefined();
  });

  it('should handle out-of-range bar index', () => {
    const doc = makeDocument();

    const scenario: TestScenario = {
      name: 'Out of range bar',
      data: [makeBar(100, 0)],
      steps: [
        { bar: 5, expectAction: 'market_buy' },
      ],
    };

    const result = runScenario(doc, scenario);
    expect(result.passed).toBe(false);
    expect(result.steps[0]!.passed).toBe(false);
    expect(result.steps[0]!.message).toContain('out of range');
  });
});
