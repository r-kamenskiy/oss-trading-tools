/**
 * @module types
 * Core type definitions for the OSS strategy testing framework.
 * @packageDocumentation
 */

/** OHLCV bar data representing a single candlestick. */
export interface Bar {
  /** ISO 8601 timestamp for this bar */
  timestamp: string;
  /** Opening price */
  open: number;
  /** Highest price during the bar period */
  high: number;
  /** Lowest price during the bar period */
  low: number;
  /** Closing price */
  close: number;
  /** Volume traded during the bar period */
  volume: number;
}

/** A single test scenario with market data and assertion steps. */
export interface TestScenario {
  /** Human-readable scenario name */
  name: string;
  /** Optional description explaining the scenario purpose */
  description?: string;
  /** Inline bar data or path to a CSV file */
  data: Bar[] | string;
  /** Steps to verify in sequence */
  steps: TestStep[];
}

/** A single test step (assertion at a specific bar index or timestamp). */
export interface TestStep {
  /** Bar index to check at (0-based) */
  bar?: number;
  /** Timestamp to check at (alternative to bar index) */
  timestamp?: string;
  /** Expected action type that should fire (e.g., "market_buy") */
  expectAction?: string;
  /** Action type that should NOT fire */
  expectNoAction?: string;
  /** Expected lifecycle state name */
  expectState?: string;
  /** Assert that a position exists (true) or does not exist (false) */
  expectPosition?: boolean;
  /** Assert position direction */
  expectDirection?: 'long' | 'short' | 'flat';
  /** Assert approximate position amount within a tolerance */
  expectAmount?: { value: number; tolerance: number };
  /** Custom expression that must evaluate to true */
  assert?: string;
}

/** Test specification file format (parsed from YAML). */
export interface TestSpec {
  /** Test spec version (e.g., "1.0") */
  version: string;
  /** Path to the .oss.yaml strategy file */
  strategy: string;
  /** List of test scenarios to run */
  scenarios: TestScenario[];
}

/** Result of running a single test scenario. */
export interface ScenarioResult {
  /** Scenario name */
  name: string;
  /** Whether all steps passed */
  passed: boolean;
  /** Results for each step */
  steps: StepResult[];
  /** Duration in milliseconds */
  duration: number;
  /** Error message if the scenario failed to run */
  error?: string;
}

/** Result of a single test step assertion. */
export interface StepResult {
  /** The original step definition */
  step: TestStep;
  /** Whether this step passed */
  passed: boolean;
  /** What actually happened at this step */
  actual: StepActual;
  /** Human-readable message explaining pass/fail */
  message?: string;
}

/** Actual values observed at a test step. */
export interface StepActual {
  /** Bar index */
  bar: number;
  /** Timestamp of the bar */
  timestamp?: string;
  /** Action type that fired, if any */
  actionFired?: string;
  /** Current lifecycle state */
  state?: string;
  /** Current position info */
  position?: { direction: 'long' | 'short' | 'flat'; size: number };
}

/** Full test run result across all scenarios. */
export interface TestRunResult {
  /** Path to the strategy file */
  strategy: string;
  /** Results for each scenario */
  scenarios: ScenarioResult[];
  /** Total number of passed scenarios */
  totalPassed: number;
  /** Total number of failed scenarios */
  totalFailed: number;
  /** Total duration in milliseconds */
  duration: number;
}

/** Execution trace entry for snapshot testing. Records one tick. */
export interface TraceEntry {
  /** Bar index */
  bar: number;
  /** ISO 8601 timestamp */
  timestamp: string;
  /** Tick phase that was recorded */
  phase: 'snapshot' | 'evaluate' | 'resolve' | 'execute' | 'update' | 'emit';
  /** Trigger IDs that were evaluated */
  triggersEvaluated: string[];
  /** Trigger IDs that actually fired */
  triggersFired: string[];
  /** Conditions evaluated with their results */
  conditionsEvaluated: { ruleId: string; result: boolean | null }[];
  /** Actions executed */
  actionsTaken: { ruleId: string; type: string; asset?: string }[];
  /** State transition if one occurred */
  stateTransition?: { from: string; to: string };
  /** Portfolio state after this tick */
  portfolio: { cash: number; positions: Record<string, number> };
}
