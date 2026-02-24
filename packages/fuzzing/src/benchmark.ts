import type { BenchmarkConfig, BenchmarkResult, BenchmarkSuite } from './types.js';

const DEFAULT_WARMUP = 10;
const DEFAULT_ITERATIONS = 1000;

/**
 * Calculate percentile from a sorted array of numbers.
 */
function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower] as number;
  const weight = index - lower;
  return (sorted[lower] as number) * (1 - weight) + (sorted[upper] as number) * weight;
}

/**
 * Calculate median from a sorted array.
 */
function median(sorted: number[]): number {
  return percentile(sorted, 50);
}

/**
 * Benchmarking harness for measuring performance of OSS tools.
 */
export class Benchmark {
  private benchmarkName: string;

  constructor(name: string) {
    this.benchmarkName = name;
  }

  /**
   * Run a synchronous benchmark.
   */
  run(fn: () => void, config?: BenchmarkConfig): BenchmarkResult {
    const iterations = config?.iterations ?? DEFAULT_ITERATIONS;
    const warmup = config?.warmup ?? DEFAULT_WARMUP;

    // Warmup phase
    for (let i = 0; i < warmup; i++) {
      fn();
    }

    // Measurement phase
    const timings: number[] = [];
    const totalStart = performance.now();

    for (let i = 0; i < iterations; i++) {
      const start = performance.now();
      fn();
      const end = performance.now();
      timings.push(end - start);
    }

    const totalEnd = performance.now();
    const totalMs = totalEnd - totalStart;

    return this.computeResult(this.benchmarkName, iterations, totalMs, timings);
  }

  /**
   * Run an asynchronous benchmark.
   */
  async runAsync(fn: () => Promise<void>, config?: BenchmarkConfig): Promise<BenchmarkResult> {
    const iterations = config?.iterations ?? DEFAULT_ITERATIONS;
    const warmup = config?.warmup ?? DEFAULT_WARMUP;

    // Warmup phase
    for (let i = 0; i < warmup; i++) {
      await fn();
    }

    // Measurement phase
    const timings: number[] = [];
    const totalStart = performance.now();

    for (let i = 0; i < iterations; i++) {
      const start = performance.now();
      await fn();
      const end = performance.now();
      timings.push(end - start);
    }

    const totalEnd = performance.now();
    const totalMs = totalEnd - totalStart;

    return this.computeResult(this.benchmarkName, iterations, totalMs, timings);
  }

  /**
   * Create a new benchmark suite builder.
   */
  static suite(name: string): BenchmarkSuiteBuilder {
    return new BenchmarkSuiteBuilder(name);
  }

  private computeResult(
    name: string,
    iterations: number,
    totalMs: number,
    timings: number[],
  ): BenchmarkResult {
    const sorted = [...timings].sort((a, b) => a - b);
    const meanMs = totalMs / iterations;

    return {
      name,
      iterations,
      totalMs,
      meanMs,
      medianMs: median(sorted),
      p95Ms: percentile(sorted, 95),
      p99Ms: percentile(sorted, 99),
      minMs: sorted[0] ?? 0,
      maxMs: sorted[sorted.length - 1] ?? 0,
      opsPerSecond: iterations / (totalMs / 1000),
    };
  }
}

/**
 * Builder for running a suite of benchmarks.
 */
export class BenchmarkSuiteBuilder {
  private suiteName: string;
  private benchmarks: {
    name: string;
    fn: (() => void) | (() => Promise<void>);
    isAsync: boolean;
  }[] = [];

  constructor(name: string) {
    this.suiteName = name;
  }

  /**
   * Add a synchronous benchmark to the suite.
   */
  add(name: string, fn: () => void): this {
    this.benchmarks.push({ name, fn, isAsync: false });
    return this;
  }

  /**
   * Add an asynchronous benchmark to the suite.
   */
  addAsync(name: string, fn: () => Promise<void>): this {
    this.benchmarks.push({ name, fn, isAsync: true });
    return this;
  }

  /**
   * Run all benchmarks in the suite synchronously.
   * Throws if any async benchmarks are present.
   */
  run(config?: BenchmarkConfig): BenchmarkSuite {
    const results: BenchmarkResult[] = [];

    for (const bench of this.benchmarks) {
      if (bench.isAsync) {
        throw new Error(`Benchmark "${bench.name}" is async. Use runAsync() instead.`);
      }
      const b = new Benchmark(bench.name);
      results.push(b.run(bench.fn as () => void, config));
    }

    return {
      name: this.suiteName,
      results,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Run all benchmarks in the suite, supporting async benchmarks.
   */
  async runAsync(config?: BenchmarkConfig): Promise<BenchmarkSuite> {
    const results: BenchmarkResult[] = [];

    for (const bench of this.benchmarks) {
      const b = new Benchmark(bench.name);
      if (bench.isAsync) {
        results.push(await b.runAsync(bench.fn as () => Promise<void>, config));
      } else {
        results.push(b.run(bench.fn as () => void, config));
      }
    }

    return {
      name: this.suiteName,
      results,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Format a benchmark suite as a readable ASCII table.
   */
  format(suite: BenchmarkSuite): string {
    const lines: string[] = [];
    lines.push(`Benchmark Suite: ${suite.name}`);
    lines.push(`Timestamp: ${suite.timestamp}`);
    lines.push('');

    // Column headers
    const header = [
      'Name'.padEnd(30),
      'Iterations'.padStart(12),
      'Mean (ms)'.padStart(12),
      'Median (ms)'.padStart(12),
      'P95 (ms)'.padStart(12),
      'P99 (ms)'.padStart(12),
      'Min (ms)'.padStart(12),
      'Max (ms)'.padStart(12),
      'Ops/sec'.padStart(14),
    ].join(' | ');

    const separator = '-'.repeat(header.length);

    lines.push(header);
    lines.push(separator);

    for (const r of suite.results) {
      const row = [
        r.name.padEnd(30),
        r.iterations.toString().padStart(12),
        r.meanMs.toFixed(4).padStart(12),
        r.medianMs.toFixed(4).padStart(12),
        r.p95Ms.toFixed(4).padStart(12),
        r.p99Ms.toFixed(4).padStart(12),
        r.minMs.toFixed(4).padStart(12),
        r.maxMs.toFixed(4).padStart(12),
        r.opsPerSecond.toFixed(0).padStart(14),
      ].join(' | ');
      lines.push(row);
    }

    lines.push(separator);
    return lines.join('\n');
  }
}
