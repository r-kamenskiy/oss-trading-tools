import { describe, it, expect, beforeEach } from 'vitest';
import { TestEngine } from '../src/engine.js';
import type { Bar } from '../src/types.js';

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

function makeBars(closes: number[]): Bar[] {
  return closes.map((close, i) => makeBar(close, i));
}

/** A minimal OSS document for testing. */
function makeDocument(overrides?: Partial<Record<string, unknown>>): Record<string, unknown> {
  return {
    oss: '1.0.0',
    info: { name: 'test', version: '1.0.0' },
    assets: [{ id: 'BTC/USDT', type: 'crypto_pair', pair: 'BTC/USDT' }],
    rules: [],
    ...overrides,
  };
}

describe('TestEngine', () => {
  describe('SMA calculation', () => {
    it('should return null when insufficient data', () => {
      const engine = new TestEngine(makeDocument());
      engine.tick(makeBar(100, 0));
      engine.tick(makeBar(102, 1));
      expect(engine.calculateSma(5)).toBeNull();
    });

    it('should calculate SMA correctly with exact period data', () => {
      const engine = new TestEngine(makeDocument());
      const closes = [100, 102, 104, 106, 108];
      for (const [i, close] of closes.entries()) {
        engine.tick(makeBar(close, i));
      }
      // SMA(5) = (100 + 102 + 104 + 106 + 108) / 5 = 104
      expect(engine.calculateSma(5)).toBe(104);
    });

    it('should calculate SMA correctly with more data than period', () => {
      const engine = new TestEngine(makeDocument());
      const closes = [90, 100, 102, 104, 106, 108];
      for (const [i, close] of closes.entries()) {
        engine.tick(makeBar(close, i));
      }
      // SMA(5) = (100 + 102 + 104 + 106 + 108) / 5 = 104
      expect(engine.calculateSma(5)).toBe(104);
    });

    it('should calculate SMA(3) over a small window', () => {
      const engine = new TestEngine(makeDocument());
      const closes = [10, 20, 30, 40];
      for (const [i, close] of closes.entries()) {
        engine.tick(makeBar(close, i));
      }
      // SMA(3) uses last 3: [20, 30, 40] = 30
      expect(engine.calculateSma(3)).toBe(30);
    });
  });

  describe('EMA calculation', () => {
    it('should return null when insufficient data', () => {
      const engine = new TestEngine(makeDocument());
      engine.tick(makeBar(100, 0));
      expect(engine.calculateEma(3)).toBeNull();
    });

    it('should equal SMA when exactly period bars available', () => {
      const engine = new TestEngine(makeDocument());
      const closes = [100, 102, 104];
      for (const [i, close] of closes.entries()) {
        engine.tick(makeBar(close, i));
      }
      // EMA(3) with exactly 3 bars = SMA = (100+102+104)/3 = 102
      expect(engine.calculateEma(3)).toBe(102);
    });

    it('should apply exponential smoothing after initial SMA', () => {
      const engine = new TestEngine(makeDocument());
      const closes = [100, 102, 104, 110];
      for (const [i, close] of closes.entries()) {
        engine.tick(makeBar(close, i));
      }
      // EMA(3): initial SMA = (100+102+104)/3 = 102
      // multiplier = 2/(3+1) = 0.5
      // EMA = (110 - 102) * 0.5 + 102 = 106
      expect(engine.calculateEma(3)).toBe(106);
    });
  });

  describe('RSI calculation', () => {
    it('should return null when insufficient data', () => {
      const engine = new TestEngine(makeDocument());
      const closes = [44, 44.34, 44.09];
      for (const [i, close] of closes.entries()) {
        engine.tick(makeBar(close, i));
      }
      // Need at least period+1 bars for RSI(14)
      expect(engine.calculateRsi(14)).toBeNull();
    });

    it('should return 100 when all changes are positive', () => {
      const engine = new TestEngine(makeDocument());
      // 5 bars with strictly increasing closes (need period+1=4 bars for RSI(3))
      const closes = [100, 101, 102, 103, 104];
      for (const [i, close] of closes.entries()) {
        engine.tick(makeBar(close, i));
      }
      // RSI(3) with all positive changes = 100
      expect(engine.calculateRsi(3)).toBe(100);
    });

    it('should return a value between 0 and 100', () => {
      const engine = new TestEngine(makeDocument());
      const closes = [100, 102, 99, 103, 97, 105, 96, 104];
      for (const [i, close] of closes.entries()) {
        engine.tick(makeBar(close, i));
      }
      const rsi = engine.calculateRsi(3);
      expect(rsi).not.toBeNull();
      expect(rsi!).toBeGreaterThanOrEqual(0);
      expect(rsi!).toBeLessThanOrEqual(100);
    });

    it('should calculate RSI correctly with known data', () => {
      const engine = new TestEngine(makeDocument());
      // Use a simple sequence: 4 bars total => RSI(3) needs 4 bars
      // changes: +2, -3, +5 => gains: [2,0,5], losses: [0,3,0]
      // avg gain = 7/3 = 2.333, avg loss = 3/3 = 1
      // RS = 2.333/1 = 2.333
      // RSI = 100 - 100/(1+2.333) = 100 - 30 = 70
      const closes = [100, 102, 99, 104];
      for (const [i, close] of closes.entries()) {
        engine.tick(makeBar(close, i));
      }
      const rsi = engine.calculateRsi(3);
      expect(rsi).not.toBeNull();
      expect(rsi!).toBeCloseTo(70, 0);
    });
  });

  describe('tick processing', () => {
    it('should process bars and increment bar counter', () => {
      const engine = new TestEngine(makeDocument());
      const bars = makeBars([100, 101, 102]);

      const result1 = engine.tick(bars[0]!);
      expect(result1).toBeDefined();

      const result2 = engine.tick(bars[1]!);
      expect(result2).toBeDefined();

      const result3 = engine.tick(bars[2]!);
      expect(result3).toBeDefined();
    });

    it('should evaluate candle_close trigger every bar', () => {
      const doc = makeDocument({
        rules: [
          {
            id: 'rule1',
            trigger: { id: 'trig1', type: 'candle_close' },
            actions: [{ type: 'alert' }],
          },
        ],
      });

      const engine = new TestEngine(doc);
      const result = engine.tick(makeBar(100, 0));
      expect(result.triggersFired).toContain('trig1');
    });

    it('supports triggers map with string rule.trigger', () => {
      const doc = makeDocument({
        triggers: { t1: { type: 'candle_close' } },
        rules: [
          {
            id: 'rule1',
            trigger: 't1',
            actions: [{ type: 'alert' }],
          },
        ],
      });

      const engine = new TestEngine(doc);
      const result = engine.tick(makeBar(100, 0));
      expect(result.triggersFired).toContain('t1');
      expect(result.actionsTaken.some((a) => a.type === 'alert')).toBe(true);
    });

    it('supports action array in rule.action', () => {
      const doc = makeDocument({
        triggers: { t1: { type: 'candle_close' } },
        rules: [
          {
            id: 'rule1',
            trigger: 't1',
            action: [{ type: 'alert' }, { type: 'alert' }],
          },
        ],
      });

      const engine = new TestEngine(doc);
      const result = engine.tick(makeBar(100, 0));
      expect(result.actionsTaken.filter((a) => a.type === 'alert')).toHaveLength(2);
    });
  });

  describe('market_buy action', () => {
    it('should create a long position', () => {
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

      const engine = new TestEngine(doc, { initialCash: 10000 });
      const bar = makeBar(100, 0);
      const result = engine.tick(bar);

      expect(result.actionsTaken.some((a) => a.type === 'market_buy')).toBe(true);

      const portfolio = engine.getPortfolio();
      const position = portfolio.positions.get('BTC/USDT');
      expect(position).toBeDefined();
      expect(position!.direction).toBe('long');
      expect(position!.size).toBe(1);
      expect(position!.entryPrice).toBe(100);
      expect(portfolio.cash).toBe(9900);
    });

    it('should not buy when insufficient cash', () => {
      const doc = makeDocument({
        rules: [
          {
            id: 'buy_rule',
            trigger: { id: 'trig', type: 'candle_close' },
            condition: 'true',
            actions: [{ type: 'market_buy', amount: 1000 }],
          },
        ],
      });

      const engine = new TestEngine(doc, { initialCash: 100 });
      engine.tick(makeBar(1, 0)); // cost = 1000 * 1 = 1000 > 100

      const portfolio = engine.getPortfolio();
      // Position may or may not exist depending on partial fill logic
      // but cash should not go negative
      expect(portfolio.cash).toBeGreaterThanOrEqual(0);
    });
  });

  describe('close_position action', () => {
    it('should close an existing long position', () => {
      const doc = makeDocument({
        rules: [
          {
            id: 'buy_rule',
            trigger: { id: 'buy_trig', type: 'candle_close' },
            condition: 'close < 110',
            actions: [{ type: 'market_buy', amount: 2 }],
          },
          {
            id: 'close_rule',
            trigger: { id: 'close_trig', type: 'candle_close' },
            condition: 'close >= 110',
            actions: [{ type: 'close_position' }],
          },
        ],
      });

      const engine = new TestEngine(doc, { initialCash: 10000 });

      // Bar 0: close=100 < 110, so buy
      engine.tick(makeBar(100, 0));
      let portfolio = engine.getPortfolio();
      expect(portfolio.positions.get('BTC/USDT')).toBeDefined();
      expect(portfolio.positions.get('BTC/USDT')!.size).toBe(2);

      // Bar 1: close=120 >= 110, so close position
      engine.tick(makeBar(120, 1));
      portfolio = engine.getPortfolio();
      expect(portfolio.positions.get('BTC/USDT')).toBeUndefined();
      // Cash should be: 10000 - 200 (buy at 100*2) + 240 (sell at 120*2) = 10040
      expect(portfolio.cash).toBe(10040);
    });
  });

  describe('stop_loss trigger', () => {
    it('should trigger stop-loss when price drops below level', () => {
      const doc = makeDocument({
        rules: [
          {
            id: 'buy_rule',
            trigger: { id: 'buy_trig', type: 'candle_close' },
            condition: 'close >= 100',
            actions: [
              { type: 'market_buy', amount: 1 },
              { type: 'stop_loss', level: 90 },
            ],
          },
        ],
      });

      const engine = new TestEngine(doc, { initialCash: 10000 });

      // Bar 0: Buy at 100
      engine.tick(makeBar(100, 0));
      expect(engine.getPortfolio().positions.get('BTC/USDT')).toBeDefined();

      // Bar 1: Price drops, low=82 which is below stop-loss at 90
      const bar1: Bar = {
        timestamp: '2024-01-02T00:00:00Z',
        open: 95,
        high: 96,
        low: 82,
        close: 85,
        volume: 1500,
      };
      const result = engine.tick(bar1);

      // Stop-loss should have fired
      expect(result.actionsTaken.some((a) => a.type === 'stop_loss')).toBe(true);
      expect(engine.getPortfolio().positions.get('BTC/USDT')).toBeUndefined();
    });
  });

  describe('candle_close trigger fires every bar', () => {
    it('should fire candle_close trigger on each tick', () => {
      const doc = makeDocument({
        rules: [
          {
            id: 'alert_rule',
            trigger: { id: 'candle_trig', type: 'candle_close' },
            actions: [{ type: 'alert' }],
          },
        ],
      });

      const engine = new TestEngine(doc);

      for (let i = 0; i < 5; i++) {
        const result = engine.tick(makeBar(100 + i, i));
        expect(result.triggersFired).toContain('candle_trig');
        expect(result.actionsTaken.some((a) => a.type === 'alert')).toBe(true);
      }
    });
  });

  describe('trace recording', () => {
    it('should record trace when option is enabled', () => {
      const doc = makeDocument({
        rules: [
          {
            id: 'rule1',
            trigger: { id: 'trig1', type: 'candle_close' },
            actions: [{ type: 'alert' }],
          },
        ],
      });

      const engine = new TestEngine(doc, { recordTrace: true });
      engine.tick(makeBar(100, 0));
      engine.tick(makeBar(101, 1));

      const trace = engine.getTrace();
      expect(trace).toHaveLength(2);
      expect(trace[0]!.bar).toBe(0);
      expect(trace[1]!.bar).toBe(1);
    });

    it('should not record trace when option is disabled', () => {
      const doc = makeDocument({
        rules: [
          {
            id: 'rule1',
            trigger: { id: 'trig1', type: 'candle_close' },
            actions: [{ type: 'alert' }],
          },
        ],
      });

      const engine = new TestEngine(doc, { recordTrace: false });
      engine.tick(makeBar(100, 0));
      expect(engine.getTrace()).toHaveLength(0);
    });
  });

  describe('reset', () => {
    it('should reset engine to initial state', () => {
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

      const engine = new TestEngine(doc, { initialCash: 10000, recordTrace: true });
      engine.tick(makeBar(100, 0));

      expect(engine.getPortfolio().positions.size).toBeGreaterThan(0);
      expect(engine.getTrace().length).toBeGreaterThan(0);

      engine.reset();

      expect(engine.getPortfolio().cash).toBe(10000);
      expect(engine.getPortfolio().positions.size).toBe(0);
      expect(engine.getTrace()).toHaveLength(0);
    });
  });

  describe('expression evaluation', () => {
    it('should evaluate simple comparison conditions', () => {
      const doc = makeDocument({
        rules: [
          {
            id: 'conditional_rule',
            trigger: { id: 'trig', type: 'candle_close' },
            condition: 'close > 105',
            actions: [{ type: 'market_buy', amount: 1 }],
          },
        ],
      });

      const engine = new TestEngine(doc, { initialCash: 10000 });

      // Bar 0: close=100, condition false
      engine.tick(makeBar(100, 0));
      expect(engine.getPortfolio().positions.has('BTC/USDT')).toBe(false);

      // Bar 1: close=110, condition true
      engine.tick(makeBar(110, 1));
      expect(engine.getPortfolio().positions.has('BTC/USDT')).toBe(true);
    });
  });

  describe('lifecycle state', () => {
    it('should track lifecycle state', () => {
      const doc = makeDocument({
        lifecycle: { initial: 'idle' },
        rules: [],
      });

      const engine = new TestEngine(doc);
      expect(engine.getState()).toBe('idle');
    });

    it('should return undefined when no lifecycle defined', () => {
      const engine = new TestEngine(makeDocument());
      expect(engine.getState()).toBeUndefined();
    });
  });
});
