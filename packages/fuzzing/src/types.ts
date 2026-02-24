/**
 * Configuration for a fuzz campaign.
 */
export interface FuzzConfig {
  /** Seed for deterministic random generation. */
  seed?: number;
  /** Number of fuzz iterations to run. */
  iterations: number;
  /** Maximum depth for nested structures. */
  maxDepth?: number;
  /** Maximum number of rules per document. */
  maxRules?: number;
  /** Maximum number of indicators per document. */
  maxIndicators?: number;
}

/**
 * Result of a fuzz campaign.
 */
export interface FuzzResult {
  /** Total number of inputs generated. */
  totalGenerated: number;
  /** Number of inputs that passed validation. */
  valid: number;
  /** Number of inputs that failed validation. */
  invalid: number;
  /** Errors encountered during fuzzing. */
  errors: FuzzError[];
  /** Total campaign duration in milliseconds. */
  duration: number;
}

/**
 * An error encountered during a fuzz campaign.
 */
export interface FuzzError {
  /** The iteration number that produced this error. */
  iteration: number;
  /** The input that caused the error. */
  input: unknown;
  /** Human-readable error message. */
  error: string;
  /** The type of error. */
  type: 'crash' | 'hang' | 'unexpected_valid' | 'unexpected_invalid';
}

/**
 * Configuration for a benchmark run.
 */
export interface BenchmarkConfig {
  /** Number of iterations to run. */
  iterations: number;
  /** Number of warmup iterations (default 10). */
  warmup?: number;
}

/**
 * Result of a single benchmark.
 */
export interface BenchmarkResult {
  /** Benchmark name. */
  name: string;
  /** Number of measured iterations (excluding warmup). */
  iterations: number;
  /** Total time in milliseconds. */
  totalMs: number;
  /** Mean time per iteration in milliseconds. */
  meanMs: number;
  /** Median time per iteration in milliseconds. */
  medianMs: number;
  /** 95th percentile time in milliseconds. */
  p95Ms: number;
  /** 99th percentile time in milliseconds. */
  p99Ms: number;
  /** Minimum time per iteration in milliseconds. */
  minMs: number;
  /** Maximum time per iteration in milliseconds. */
  maxMs: number;
  /** Operations per second. */
  opsPerSecond: number;
}

/**
 * A collection of benchmark results.
 */
export interface BenchmarkSuite {
  /** Suite name. */
  name: string;
  /** Individual benchmark results. */
  results: BenchmarkResult[];
  /** ISO 8601 timestamp of when the suite was run. */
  timestamp: string;
}
