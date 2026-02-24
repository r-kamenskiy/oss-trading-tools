import { describe, it, expect } from 'vitest';
import {
  SeededRng,
  SchemaFuzzer,
  ExpressionFuzzer,
  Benchmark,
  BenchmarkSuiteBuilder,
} from '../src/index.js';

// ─── SeededRng ───────────────────────────────────────────────────────────────

describe('SeededRng', () => {
  it('produces deterministic output with the same seed', () => {
    const rng1 = new SeededRng(42);
    const rng2 = new SeededRng(42);
    const values1 = Array.from({ length: 20 }, () => rng1.next());
    const values2 = Array.from({ length: 20 }, () => rng2.next());
    expect(values1).toEqual(values2);
  });

  it('produces different output with different seeds', () => {
    const rng1 = new SeededRng(1);
    const rng2 = new SeededRng(999);
    const values1 = Array.from({ length: 10 }, () => rng1.next());
    const values2 = Array.from({ length: 10 }, () => rng2.next());
    expect(values1).not.toEqual(values2);
  });

  it('next() returns values in [0, 1)', () => {
    const rng = new SeededRng(123);
    for (let i = 0; i < 1000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('nextInt returns values within the specified range (inclusive)', () => {
    const rng = new SeededRng(7);
    for (let i = 0; i < 500; i++) {
      const v = rng.nextInt(5, 15);
      expect(v).toBeGreaterThanOrEqual(5);
      expect(v).toBeLessThanOrEqual(15);
      expect(Number.isInteger(v)).toBe(true);
    }
  });

  it('nextFloat returns values within the specified range', () => {
    const rng = new SeededRng(88);
    for (let i = 0; i < 500; i++) {
      const v = rng.nextFloat(2.5, 7.5);
      expect(v).toBeGreaterThanOrEqual(2.5);
      expect(v).toBeLessThan(7.5);
    }
  });

  it('nextBool respects probability parameter', () => {
    const rng = new SeededRng(55);
    // With probability 1.0 all should be true
    for (let i = 0; i < 50; i++) {
      expect(rng.nextBool(1.0)).toBe(true);
    }
    // With probability 0.0 all should be false
    for (let i = 0; i < 50; i++) {
      expect(rng.nextBool(0.0)).toBe(false);
    }
  });

  it('nextBool with default probability produces roughly balanced results', () => {
    const rng = new SeededRng(101);
    let trueCount = 0;
    const total = 2000;
    for (let i = 0; i < total; i++) {
      if (rng.nextBool()) trueCount++;
    }
    // With default 0.5, expect roughly 50% true (allow 40%-60%)
    expect(trueCount / total).toBeGreaterThan(0.4);
    expect(trueCount / total).toBeLessThan(0.6);
  });

  it('pick selects an element from the array', () => {
    const rng = new SeededRng(33);
    const items = ['alpha', 'beta', 'gamma', 'delta'];
    for (let i = 0; i < 100; i++) {
      const picked = rng.pick(items);
      expect(items).toContain(picked);
    }
  });

  it('pick throws on empty array', () => {
    const rng = new SeededRng(1);
    expect(() => rng.pick([])).toThrow('Cannot pick from empty array');
  });

  it('pickMultiple returns the correct number of unique elements', () => {
    const rng = new SeededRng(77);
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const result = rng.pickMultiple(items, 4);
    expect(result).toHaveLength(4);
    // All elements should come from the source array
    for (const r of result) {
      expect(items).toContain(r);
    }
    // Elements should be unique
    const unique = new Set(result);
    expect(unique.size).toBe(4);
  });

  it('pickMultiple throws when requesting more than array length', () => {
    const rng = new SeededRng(2);
    expect(() => rng.pickMultiple([1, 2, 3], 5)).toThrow(
      'Cannot pick more elements than array length',
    );
  });

  it('shuffle returns all elements (no lost or duplicated)', () => {
    const rng = new SeededRng(999);
    const original = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const arr = [...original];
    const result = rng.shuffle(arr);
    // Returns the same reference
    expect(result).toBe(arr);
    // All elements present
    expect([...result].sort((a, b) => a - b)).toEqual(original);
  });

  it('shuffle is deterministic with the same seed', () => {
    const arr1 = [1, 2, 3, 4, 5, 6, 7, 8];
    const arr2 = [1, 2, 3, 4, 5, 6, 7, 8];
    new SeededRng(50).shuffle(arr1);
    new SeededRng(50).shuffle(arr2);
    expect(arr1).toEqual(arr2);
  });
});

// ─── SchemaFuzzer ────────────────────────────────────────────────────────────

describe('SchemaFuzzer', () => {
  it('generateDocument includes required top-level fields', () => {
    const fuzzer = new SchemaFuzzer({ seed: 42 });
    const doc = fuzzer.generateDocument();
    expect(doc).toHaveProperty('oss', '1.0.0');
    expect(doc).toHaveProperty('info');
    expect(doc).toHaveProperty('assets');
    expect(doc).toHaveProperty('rules');
  });

  it('generateDocument assets is a non-empty array', () => {
    const fuzzer = new SchemaFuzzer({ seed: 42 });
    const doc = fuzzer.generateDocument();
    expect(Array.isArray(doc.assets)).toBe(true);
    expect((doc.assets as unknown[]).length).toBeGreaterThanOrEqual(1);
  });

  it('generateDocument rules is a non-empty array', () => {
    const fuzzer = new SchemaFuzzer({ seed: 42 });
    const doc = fuzzer.generateDocument();
    expect(Array.isArray(doc.rules)).toBe(true);
    expect((doc.rules as unknown[]).length).toBeGreaterThanOrEqual(1);
  });

  it('generateInfo has name and version', () => {
    const fuzzer = new SchemaFuzzer({ seed: 10 });
    const info = fuzzer.generateInfo();
    expect(info).toHaveProperty('name');
    expect(info).toHaveProperty('version');
    expect(typeof info.name).toBe('string');
    expect(typeof info.version).toBe('string');
  });

  it('generateInfo version looks like semver', () => {
    const fuzzer = new SchemaFuzzer({ seed: 10 });
    const info = fuzzer.generateInfo();
    expect(info.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('generateAsset has id, type, and symbol', () => {
    const fuzzer = new SchemaFuzzer({ seed: 20 });
    const asset = fuzzer.generateAsset();
    expect(asset).toHaveProperty('id');
    expect(asset).toHaveProperty('type');
    expect(asset).toHaveProperty('symbol');
  });

  it('generateAsset type is one of the known asset types', () => {
    const validTypes = ['crypto_pair', 'equity', 'forex_pair', 'futures', 'index', 'commodity'];
    const fuzzer = new SchemaFuzzer({ seed: 30 });
    for (let i = 0; i < 50; i++) {
      const asset = fuzzer.generateAsset();
      expect(validTypes).toContain(asset.type);
    }
  });

  it('generateRule has id, trigger, and actions', () => {
    const fuzzer = new SchemaFuzzer({ seed: 40 });
    const rule = fuzzer.generateRule();
    expect(rule).toHaveProperty('id');
    expect(rule).toHaveProperty('trigger');
    expect(rule).toHaveProperty('actions');
    expect(Array.isArray(rule.actions)).toBe(true);
  });

  it('generateRule trigger has a type field', () => {
    const fuzzer = new SchemaFuzzer({ seed: 40 });
    const rule = fuzzer.generateRule();
    const trigger = rule.trigger as Record<string, unknown>;
    expect(trigger).toHaveProperty('type');
  });

  it('multiple documents differ with different seeds', () => {
    const fuzzer1 = new SchemaFuzzer({ seed: 1 });
    const fuzzer2 = new SchemaFuzzer({ seed: 9999 });
    const doc1 = fuzzer1.generateDocument();
    const doc2 = fuzzer2.generateDocument();
    expect(JSON.stringify(doc1)).not.toBe(JSON.stringify(doc2));
  });

  it('same seed produces identical documents', () => {
    const fuzzer1 = new SchemaFuzzer({ seed: 555 });
    const fuzzer2 = new SchemaFuzzer({ seed: 555 });
    const doc1 = fuzzer1.generateDocument();
    const doc2 = fuzzer2.generateDocument();
    expect(doc1).toEqual(doc2);
  });

  it('generateCondition produces a non-empty string', () => {
    const fuzzer = new SchemaFuzzer({ seed: 60 });
    const cond = fuzzer.generateCondition();
    expect(typeof cond).toBe('string');
    expect(cond.length).toBeGreaterThan(0);
  });

  it('generateCondition respects depth limit', () => {
    const fuzzer = new SchemaFuzzer({ seed: 70, maxDepth: 1 });
    // With maxDepth 1, depth 0 is allowed to branch but depth 1 returns simple.
    // Should not throw or hang.
    for (let i = 0; i < 50; i++) {
      const cond = fuzzer.generateCondition();
      expect(typeof cond).toBe('string');
      expect(cond.length).toBeGreaterThan(0);
    }
  });

  it('generateMalformed differs from normal document', () => {
    const fuzzer = new SchemaFuzzer({ seed: 80 });
    const normal = fuzzer.generateDocument();
    const malformed = fuzzer.generateMalformed();
    // Malformed often lacks required fields or has wrong types
    const normalStr = JSON.stringify(normal);
    const malformedStr = JSON.stringify(malformed);
    expect(malformedStr).not.toBe(normalStr);
  });

  it('generateMalformed covers various malformation strategies', () => {
    const seen = new Set<string>();
    // Use different seeds to hit different strategies
    for (let seed = 0; seed < 100; seed++) {
      const fuzzer = new SchemaFuzzer({ seed });
      const doc = fuzzer.generateMalformed();
      seen.add(JSON.stringify(Object.keys(doc).sort()));
    }
    // Should produce at least a few structurally different shapes
    expect(seen.size).toBeGreaterThan(2);
  });

  it('mutateDocument changes the document', () => {
    const fuzzer = new SchemaFuzzer({ seed: 90 });
    const original = fuzzer.generateDocument();
    const originalStr = JSON.stringify(original);
    // Mutate multiple times to increase chance of visible change
    let changed = false;
    for (let i = 0; i < 20; i++) {
      const mutated = fuzzer.mutateDocument(JSON.parse(originalStr) as Record<string, unknown>);
      if (JSON.stringify(mutated) !== originalStr) {
        changed = true;
        break;
      }
    }
    expect(changed).toBe(true);
  });

  it('mutateDocument does not modify the original object', () => {
    const fuzzer = new SchemaFuzzer({ seed: 91 });
    const original = fuzzer.generateDocument();
    const originalStr = JSON.stringify(original);
    fuzzer.mutateDocument(original);
    // The original should be unchanged because mutateDocument deep-copies
    expect(JSON.stringify(original)).toBe(originalStr);
  });

  it('fuzz campaign runs the specified number of iterations', () => {
    const fuzzer = new SchemaFuzzer({ seed: 100 });
    const result = fuzzer.fuzz(() => true, { iterations: 50 });
    expect(result.totalGenerated).toBe(50);
  });

  it('fuzz campaign counts valid and invalid correctly', () => {
    const fuzzer = new SchemaFuzzer({ seed: 101 });
    // Validator that always returns false (invalid)
    const result = fuzzer.fuzz(() => false, { iterations: 30 });
    expect(result.valid).toBe(0);
    expect(result.invalid).toBe(30);
    expect(result.totalGenerated).toBe(30);
  });

  it('fuzz campaign counts valid results correctly', () => {
    const fuzzer = new SchemaFuzzer({ seed: 102 });
    const result = fuzzer.fuzz(() => true, { iterations: 25 });
    expect(result.valid).toBe(25);
    expect(result.invalid).toBe(0);
  });

  it('fuzz campaign records crashes as errors', () => {
    const fuzzer = new SchemaFuzzer({ seed: 103 });
    const result = fuzzer.fuzz(
      () => {
        throw new Error('validator crashed');
      },
      { iterations: 10 },
    );
    expect(result.errors).toHaveLength(10);
    for (const err of result.errors) {
      expect(err.type).toBe('crash');
      expect(err.error).toBe('validator crashed');
      expect(err.input).toBeDefined();
    }
  });

  it('fuzz campaign measures duration', () => {
    const fuzzer = new SchemaFuzzer({ seed: 104 });
    const result = fuzzer.fuzz(() => true, { iterations: 10 });
    expect(result.duration).toBeGreaterThanOrEqual(0);
    expect(typeof result.duration).toBe('number');
  });

  it('generates indicators when configured', () => {
    // Run enough documents to hit the probability of including indicators
    const fuzzer = new SchemaFuzzer({ seed: 200, maxIndicators: 5 });
    let hasIndicators = false;
    for (let i = 0; i < 30; i++) {
      const doc = fuzzer.generateDocument();
      if (doc.indicators) {
        hasIndicators = true;
        expect(Array.isArray(doc.indicators)).toBe(true);
        break;
      }
    }
    expect(hasIndicators).toBe(true);
  });

  it('generates risk configuration probabilistically', () => {
    const fuzzer = new SchemaFuzzer({ seed: 210 });
    let hasRisk = false;
    for (let i = 0; i < 50; i++) {
      const doc = fuzzer.generateDocument();
      if (doc.risk) {
        hasRisk = true;
        expect(typeof doc.risk).toBe('object');
        break;
      }
    }
    expect(hasRisk).toBe(true);
  });

  it('generates lifecycle probabilistically', () => {
    const fuzzer = new SchemaFuzzer({ seed: 220 });
    let hasLifecycle = false;
    for (let i = 0; i < 50; i++) {
      const doc = fuzzer.generateDocument();
      if (doc.lifecycle) {
        hasLifecycle = true;
        const lc = doc.lifecycle as Record<string, unknown>;
        expect(lc).toHaveProperty('initial');
        expect(lc).toHaveProperty('states');
        expect(lc).toHaveProperty('transitions');
        break;
      }
    }
    expect(hasLifecycle).toBe(true);
  });
});

// ─── ExpressionFuzzer ────────────────────────────────────────────────────────

describe('ExpressionFuzzer', () => {
  it('generateExpression produces a non-empty string', () => {
    const fuzzer = new ExpressionFuzzer({ seed: 42 });
    const expr = fuzzer.generateExpression();
    expect(typeof expr).toBe('string');
    expect(expr.length).toBeGreaterThan(0);
  });

  it('generateExpression is deterministic with same seed', () => {
    const fuzzer1 = new ExpressionFuzzer({ seed: 42 });
    const fuzzer2 = new ExpressionFuzzer({ seed: 42 });
    expect(fuzzer1.generateExpression()).toBe(fuzzer2.generateExpression());
  });

  it('expressions contain valid characters (no control chars)', () => {
    const fuzzer = new ExpressionFuzzer({ seed: 55 });
    for (let i = 0; i < 100; i++) {
      const expr = fuzzer.generateExpression();
      // Should only contain printable ASCII characters
      // eslint-disable-next-line no-control-regex
      expect(expr).not.toMatch(/[\x00-\x08\x0B\x0C\x0E-\x1F]/);
    }
  });

  it('generateComparison produces a string with a comparison operator', () => {
    const fuzzer = new ExpressionFuzzer({ seed: 60 });
    const ops = ['>', '<', '>=', '<=', '=', '!='];
    for (let i = 0; i < 50; i++) {
      const expr = fuzzer.generateComparison();
      expect(typeof expr).toBe('string');
      expect(expr.length).toBeGreaterThan(0);
      const hasOp = ops.some((op) => expr.includes(op));
      expect(hasOp).toBe(true);
    }
  });

  it('generateArithmetic produces a string with an arithmetic operator', () => {
    const fuzzer = new ExpressionFuzzer({ seed: 70 });
    const ops = ['+', '-', '*', '/'];
    for (let i = 0; i < 50; i++) {
      const expr = fuzzer.generateArithmetic();
      expect(typeof expr).toBe('string');
      const hasOp = ops.some((op) => expr.includes(op));
      expect(hasOp).toBe(true);
    }
  });

  it('generateBoolean produces a string containing and/or', () => {
    const fuzzer = new ExpressionFuzzer({ seed: 80 });
    for (let i = 0; i < 50; i++) {
      const expr = fuzzer.generateBoolean();
      expect(typeof expr).toBe('string');
      const hasBoolOp = expr.includes(' and ') || expr.includes(' or ');
      expect(hasBoolOp).toBe(true);
    }
  });

  it('generateFunctionCall contains parentheses', () => {
    const fuzzer = new ExpressionFuzzer({ seed: 90 });
    for (let i = 0; i < 50; i++) {
      const expr = fuzzer.generateFunctionCall();
      expect(expr).toContain('(');
      expect(expr).toContain(')');
    }
  });

  it('generateFunctionCall includes known indicator names', () => {
    const indicators = [
      'sma', 'ema', 'rsi', 'macd', 'bbands', 'atr',
      'volume_sma', 'obv', 'stochastic', 'adx', 'vwap',
    ];
    const crossFns = ['crosses_above', 'crosses_below'];
    const allFns = [...indicators, ...crossFns];
    const fuzzer = new ExpressionFuzzer({ seed: 91 });
    for (let i = 0; i < 50; i++) {
      const expr = fuzzer.generateFunctionCall();
      const hasKnownFn = allFns.some((fn) => expr.includes(fn));
      expect(hasKnownFn).toBe(true);
    }
  });

  it('generateIfThenElse contains if, then, and else keywords', () => {
    const fuzzer = new ExpressionFuzzer({ seed: 100 });
    for (let i = 0; i < 30; i++) {
      const expr = fuzzer.generateIfThenElse();
      expect(expr).toContain('if ');
      expect(expr).toContain(' then ');
      expect(expr).toContain(' else ');
    }
  });

  it('generateMalformed produces intentionally bad expressions', () => {
    const fuzzer = new ExpressionFuzzer({ seed: 110 });
    const malformed = new Set<string>();
    for (let i = 0; i < 50; i++) {
      malformed.add(fuzzer.generateMalformed());
    }
    // Should have multiple distinct malformed variants
    expect(malformed.size).toBeGreaterThan(3);
  });

  it('generateMalformed is structurally different from valid expressions', () => {
    const fuzzer = new ExpressionFuzzer({ seed: 111 });
    // Collect some malformed expressions
    const malformed: string[] = [];
    for (let i = 0; i < 20; i++) {
      malformed.push(fuzzer.generateMalformed());
    }
    // At least some should be truly degenerate (empty, only operators, etc.)
    const hasEmpty = malformed.some((e) => e === '');
    const hasOnlyOps = malformed.some((e) => /^[><= ]+$/.test(e));
    expect(hasEmpty || hasOnlyOps).toBe(true);
  });

  it('depth control prevents excessive nesting', () => {
    const fuzzer = new ExpressionFuzzer({ seed: 120, maxDepth: 1 });
    // With maxDepth 1, should produce only simple atoms
    for (let i = 0; i < 50; i++) {
      const expr = fuzzer.generateExpression(1);
      expect(typeof expr).toBe('string');
      expect(expr.length).toBeGreaterThan(0);
    }
  });

  it('higher depth produces longer/more complex expressions on average', () => {
    const shallowFuzzer = new ExpressionFuzzer({ seed: 130, maxDepth: 1 });
    const deepFuzzer = new ExpressionFuzzer({ seed: 130, maxDepth: 6 });
    let shallowLen = 0;
    let deepLen = 0;
    const n = 100;
    for (let i = 0; i < n; i++) {
      shallowLen += shallowFuzzer.generateExpression(1).length;
      deepLen += deepFuzzer.generateExpression(6).length;
    }
    expect(deepLen / n).toBeGreaterThan(shallowLen / n);
  });

  it('fuzz campaign runs against a parser function', () => {
    const fuzzer = new ExpressionFuzzer({ seed: 140 });
    const result = fuzzer.fuzz(
      (expr) => {
        if (expr === '') throw new Error('empty');
        return expr;
      },
      { iterations: 50 },
    );
    expect(result.totalGenerated).toBe(50);
    expect(result.valid + result.invalid).toBe(50);
    expect(result.duration).toBeGreaterThanOrEqual(0);
  });

  it('fuzz campaign counts invalid (thrown) expressions', () => {
    const fuzzer = new ExpressionFuzzer({ seed: 141 });
    const result = fuzzer.fuzz(
      () => {
        throw new Error('always fails');
      },
      { iterations: 20 },
    );
    expect(result.invalid).toBe(20);
    expect(result.valid).toBe(0);
  });

  it('fuzz campaign with accepting parser counts all as valid', () => {
    const fuzzer = new ExpressionFuzzer({ seed: 142 });
    const result = fuzzer.fuzz(
      (expr) => ({ ast: expr }),
      { iterations: 20 },
    );
    expect(result.valid).toBe(20);
    expect(result.invalid).toBe(0);
  });
});

// ─── Benchmark ───────────────────────────────────────────────────────────────

describe('Benchmark', () => {
  it('run returns a BenchmarkResult with all required fields', () => {
    const bench = new Benchmark('test-sync');
    const result = bench.run(() => { /* no-op */ }, { iterations: 50, warmup: 5 });
    expect(result).toHaveProperty('name', 'test-sync');
    expect(result).toHaveProperty('iterations', 50);
    expect(result).toHaveProperty('totalMs');
    expect(result).toHaveProperty('meanMs');
    expect(result).toHaveProperty('medianMs');
    expect(result).toHaveProperty('p95Ms');
    expect(result).toHaveProperty('p99Ms');
    expect(result).toHaveProperty('minMs');
    expect(result).toHaveProperty('maxMs');
    expect(result).toHaveProperty('opsPerSecond');
  });

  it('mean is approximately total / iterations', () => {
    const bench = new Benchmark('mean-check');
    const result = bench.run(() => {
      // Tiny workload to have measurable time
      let x = 0;
      for (let i = 0; i < 100; i++) x += i;
      void x;
    }, { iterations: 100, warmup: 5 });
    const expectedMean = result.totalMs / result.iterations;
    expect(result.meanMs).toBeCloseTo(expectedMean, 4);
  });

  it('opsPerSecond is calculated correctly', () => {
    const bench = new Benchmark('ops-check');
    const result = bench.run(() => { /* no-op */ }, { iterations: 200, warmup: 5 });
    const expectedOps = result.iterations / (result.totalMs / 1000);
    expect(result.opsPerSecond).toBeCloseTo(expectedOps, 0);
  });

  it('min <= median <= max', () => {
    const bench = new Benchmark('order-check');
    const result = bench.run(() => {
      let x = 0;
      for (let i = 0; i < 50; i++) x += i;
      void x;
    }, { iterations: 100, warmup: 5 });
    expect(result.minMs).toBeLessThanOrEqual(result.medianMs);
    expect(result.medianMs).toBeLessThanOrEqual(result.maxMs);
  });

  it('p95 >= median and p99 >= p95', () => {
    const bench = new Benchmark('percentile-check');
    const result = bench.run(() => {
      let x = 0;
      for (let i = 0; i < 50; i++) x += i;
      void x;
    }, { iterations: 100, warmup: 5 });
    expect(result.p95Ms).toBeGreaterThanOrEqual(result.medianMs);
    expect(result.p99Ms).toBeGreaterThanOrEqual(result.p95Ms);
  });

  it('warmup iterations are excluded from the measurement', () => {
    let callCount = 0;
    const bench = new Benchmark('warmup-test');
    const result = bench.run(() => { callCount++; }, { iterations: 30, warmup: 10 });
    // Total calls = warmup + iterations = 40
    expect(callCount).toBe(40);
    // But result records only measured iterations
    expect(result.iterations).toBe(30);
  });

  it('runAsync returns a BenchmarkResult', async () => {
    const bench = new Benchmark('test-async');
    const result = await bench.runAsync(
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      },
      { iterations: 10, warmup: 2 },
    );
    expect(result).toHaveProperty('name', 'test-async');
    expect(result.iterations).toBe(10);
    expect(result.totalMs).toBeGreaterThan(0);
    expect(result.opsPerSecond).toBeGreaterThan(0);
  });

  it('async benchmark warmup is excluded', async () => {
    let callCount = 0;
    const bench = new Benchmark('async-warmup');
    const result = await bench.runAsync(
      async () => { callCount++; },
      { iterations: 15, warmup: 5 },
    );
    expect(callCount).toBe(20);
    expect(result.iterations).toBe(15);
  });

  it('totalMs is greater than zero for non-trivial work', () => {
    const bench = new Benchmark('nonzero-time');
    const result = bench.run(() => {
      let sum = 0;
      for (let i = 0; i < 1000; i++) sum += Math.sqrt(i);
      void sum;
    }, { iterations: 100, warmup: 5 });
    expect(result.totalMs).toBeGreaterThan(0);
  });

  it('all timing fields are non-negative', () => {
    const bench = new Benchmark('non-negative');
    const result = bench.run(() => { /* no-op */ }, { iterations: 50, warmup: 5 });
    expect(result.totalMs).toBeGreaterThanOrEqual(0);
    expect(result.meanMs).toBeGreaterThanOrEqual(0);
    expect(result.medianMs).toBeGreaterThanOrEqual(0);
    expect(result.p95Ms).toBeGreaterThanOrEqual(0);
    expect(result.p99Ms).toBeGreaterThanOrEqual(0);
    expect(result.minMs).toBeGreaterThanOrEqual(0);
    expect(result.maxMs).toBeGreaterThanOrEqual(0);
    expect(result.opsPerSecond).toBeGreaterThanOrEqual(0);
  });
});

// ─── BenchmarkSuiteBuilder ───────────────────────────────────────────────────

describe('BenchmarkSuiteBuilder', () => {
  it('suite runs multiple benchmarks', () => {
    const suite = Benchmark.suite('multi-suite')
      .add('bench-a', () => { let x = 0; for (let i = 0; i < 10; i++) x += i; void x; })
      .add('bench-b', () => { let x = 1; for (let i = 0; i < 10; i++) x *= 2; void x; })
      .run({ iterations: 20, warmup: 3 });

    expect(suite.name).toBe('multi-suite');
    expect(suite.results).toHaveLength(2);
    expect(suite.results[0]!.name).toBe('bench-a');
    expect(suite.results[1]!.name).toBe('bench-b');
    expect(suite.timestamp).toBeTruthy();
  });

  it('suite has a valid ISO 8601 timestamp', () => {
    const suite = Benchmark.suite('timestamp-suite')
      .add('noop', () => {})
      .run({ iterations: 5, warmup: 1 });

    const parsed = new Date(suite.timestamp);
    expect(parsed.getTime()).not.toBeNaN();
  });

  it('format produces a readable table string', () => {
    const builder = Benchmark.suite('format-suite')
      .add('operation-1', () => { /* no-op */ })
      .add('operation-2', () => { /* no-op */ });

    const suite = builder.run({ iterations: 10, warmup: 2 });
    const table = builder.format(suite);

    expect(typeof table).toBe('string');
    expect(table).toContain('Benchmark Suite: format-suite');
    expect(table).toContain('operation-1');
    expect(table).toContain('operation-2');
    expect(table).toContain('Iterations');
    expect(table).toContain('Mean (ms)');
    expect(table).toContain('Ops/sec');
  });

  it('suite throws if sync run encounters async benchmark', () => {
    const builder = Benchmark.suite('mixed-suite')
      .addAsync('async-bench', async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

    expect(() => builder.run({ iterations: 5 })).toThrow(
      /is async.*Use runAsync/,
    );
  });

  it('runAsync handles mixed sync and async benchmarks', async () => {
    const suite = await Benchmark.suite('async-mixed')
      .add('sync-bench', () => { /* no-op */ })
      .addAsync('async-bench', async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      })
      .runAsync({ iterations: 5, warmup: 1 });

    expect(suite.results).toHaveLength(2);
    expect(suite.results[0]!.name).toBe('sync-bench');
    expect(suite.results[1]!.name).toBe('async-bench');
  });
});

// ─── Integration ─────────────────────────────────────────────────────────────

describe('Integration', () => {
  it('schema fuzzer generates documents that can be JSON-serialized', () => {
    const fuzzer = new SchemaFuzzer({ seed: 300 });
    for (let i = 0; i < 20; i++) {
      const doc = fuzzer.generateDocument();
      const json = JSON.stringify(doc);
      const parsed = JSON.parse(json) as Record<string, unknown>;
      expect(parsed.oss).toBe('1.0.0');
      expect(parsed.info).toBeDefined();
    }
  });

  it('expression fuzzer generates expressions that are non-empty strings', () => {
    const fuzzer = new ExpressionFuzzer({ seed: 310 });
    for (let i = 0; i < 100; i++) {
      const expr = fuzzer.generateExpression();
      expect(typeof expr).toBe('string');
      expect(expr.length).toBeGreaterThan(0);
    }
  });

  it('same seed produces identical fuzz campaign results', () => {
    const fuzzer1 = new SchemaFuzzer({ seed: 500 });
    const fuzzer2 = new SchemaFuzzer({ seed: 500 });
    const docs1: string[] = [];
    const docs2: string[] = [];
    for (let i = 0; i < 10; i++) {
      docs1.push(JSON.stringify(fuzzer1.generateDocument()));
      docs2.push(JSON.stringify(fuzzer2.generateDocument()));
    }
    expect(docs1).toEqual(docs2);
  });

  it('benchmark measures real elapsed time', () => {
    const bench = new Benchmark('real-time');
    const startWall = performance.now();
    const result = bench.run(() => {
      // Burn some CPU
      let sum = 0;
      for (let i = 0; i < 5000; i++) sum += Math.sqrt(i);
      void sum;
    }, { iterations: 50, warmup: 5 });
    const elapsed = performance.now() - startWall;
    // The total measured time should be <= the wall time
    expect(result.totalMs).toBeLessThanOrEqual(elapsed + 1); // +1ms tolerance
    expect(result.totalMs).toBeGreaterThan(0);
  });

  it('fuzz campaign and benchmark can operate on the same fuzzer output', () => {
    const schemaFuzzer = new SchemaFuzzer({ seed: 600 });
    const bench = new Benchmark('fuzz-bench');

    // Run a mini benchmark of document generation
    const result = bench.run(() => {
      schemaFuzzer.generateDocument();
    }, { iterations: 20, warmup: 3 });

    expect(result.iterations).toBe(20);
    expect(result.totalMs).toBeGreaterThanOrEqual(0);
    expect(result.opsPerSecond).toBeGreaterThan(0);

    // Also run a fuzz campaign
    const fuzzResult = new SchemaFuzzer({ seed: 600 }).fuzz(
      (doc) => {
        const d = doc as Record<string, unknown>;
        return d.oss === '1.0.0';
      },
      { iterations: 20 },
    );
    expect(fuzzResult.totalGenerated).toBe(20);
    // Some will be valid (generated docs), some invalid (malformed/mutated)
    expect(fuzzResult.valid + fuzzResult.invalid + fuzzResult.errors.length).toBe(20);
  });
});
