/**
 * @module runner
 * Test runner that executes test specifications against OSS strategy documents.
 * @packageDocumentation
 */

import type {
  TestSpec,
  TestScenario,
  ScenarioResult,
  StepResult,
  StepActual,
  TestRunResult,
  TestStep,
  TraceEntry,
} from './types.js';
import { TestEngine } from './engine.js';
import { parseBarData } from './spec-parser.js';
import { compareSnapshot, saveSnapshot, loadSnapshot } from './snapshot.js';

/** Options for running test specs. */
export interface RunOptions {
  /** Record execution trace for snapshot testing */
  trace?: boolean;
  /** Path to snapshot file for comparison */
  snapshotFile?: string;
  /** Update the snapshot file with current trace */
  updateSnapshot?: boolean;
}

/**
 * Run all scenarios in a test spec against a loaded OSS document.
 *
 * @param spec - Parsed test specification
 * @param document - Loaded OSS strategy document
 * @param options - Run options (trace, snapshot)
 * @returns Full test run result
 *
 * @example
 * ```ts
 * const spec = parseTestSpec(yamlContent);
 * const doc = yaml.parse(strategyContent);
 * const result = runTestSpec(spec, doc);
 * console.log(`Passed: ${result.totalPassed}, Failed: ${result.totalFailed}`);
 * ```
 */
export function runTestSpec(
  spec: TestSpec,
  document: Record<string, unknown>,
  options?: RunOptions,
): TestRunResult {
  const startTime = performance.now();
  const scenarioResults: ScenarioResult[] = [];

  for (const scenario of spec.scenarios) {
    const result = runScenario(document, scenario, options);
    scenarioResults.push(result);
  }

  const totalPassed = scenarioResults.filter((s) => s.passed).length;
  const totalFailed = scenarioResults.filter((s) => !s.passed).length;

  return {
    strategy: spec.strategy,
    scenarios: scenarioResults,
    totalPassed,
    totalFailed,
    duration: performance.now() - startTime,
  };
}

/**
 * Run a single scenario against an OSS document.
 *
 * @param document - Loaded OSS strategy document
 * @param scenario - Test scenario to run
 * @param options - Run options
 * @returns Scenario result with pass/fail status and step details
 */
export function runScenario(
  document: Record<string, unknown>,
  scenario: TestScenario,
  options?: RunOptions,
): ScenarioResult {
  const startTime = performance.now();
  const stepResults: StepResult[] = [];

  try {
    // Parse bar data
    const bars = parseBarData(scenario.data);
    if (bars.length === 0) {
      return {
        name: scenario.name,
        passed: false,
        steps: [],
        duration: performance.now() - startTime,
        error: 'No bar data provided',
      };
    }

    // Create engine and process all bars
    const engine = new TestEngine(document, {
      initialCash: 10000,
      recordTrace: options?.trace ?? false,
    });

    // Build a map from bar index -> tick results and a map from bar index -> actions list
    const tickResults = new Map<
      number,
      {
        triggersEvaluated: string[];
        triggersFired: string[];
        actionsTaken: { ruleId: string; type: string }[];
        stateTransition?: { from: string; to: string };
      }
    >();

    // Track all actions fired per bar for assertion checking
    const allActionsByBar = new Map<number, string[]>();
    const stateByBar = new Map<number, string | undefined>();
    const positionsByBar = new Map<
      number,
      { direction: 'long' | 'short' | 'flat'; size: number } | undefined
    >();

    for (let i = 0; i < bars.length; i++) {
      const bar = bars[i]!;
      const result = engine.tick(bar);
      tickResults.set(i, result);

      // Collect action types
      const actionTypes = result.actionsTaken.map((a) => a.type);
      allActionsByBar.set(i, actionTypes);

      // Record state after this bar
      stateByBar.set(i, engine.getState());

      // Record position state
      const portfolio = engine.getPortfolio();
      const primaryAsset = getPrimaryAsset(document);
      const pos = portfolio.positions.get(primaryAsset);
      if (pos) {
        positionsByBar.set(i, {
          direction: pos.direction,
          size: pos.size,
        });
      } else {
        positionsByBar.set(i, { direction: 'flat', size: 0 });
      }
    }

    // Build timestamp -> bar index map
    const timestampToBar = new Map<string, number>();
    for (let i = 0; i < bars.length; i++) {
      timestampToBar.set(bars[i]!.timestamp, i);
    }

    // Evaluate each step
    for (const step of scenario.steps) {
      const barIndex = resolveBarIndex(step, timestampToBar);

      if (barIndex === undefined || barIndex < 0 || barIndex >= bars.length) {
        stepResults.push({
          step,
          passed: false,
          actual: { bar: barIndex ?? -1 },
          message: `Bar index ${barIndex ?? 'undefined'} is out of range (0-${bars.length - 1})`,
        });
        continue;
      }

      const actions = allActionsByBar.get(barIndex) ?? [];
      const state = stateByBar.get(barIndex);
      const position = positionsByBar.get(barIndex);
      const bar = bars[barIndex]!;

      const actual: StepActual = {
        bar: barIndex,
        timestamp: bar.timestamp,
        actionFired: actions.length > 0 ? actions.join(', ') : undefined,
        state,
        position,
      };

      const result = evaluateStep(step, actions, state, position, actual);
      stepResults.push(result);
    }

    // Handle snapshot comparison/update
    if (options?.trace) {
      const trace = engine.getTrace();
      handleSnapshot(trace, options);
    }

    const allPassed = stepResults.every((s) => s.passed);

    return {
      name: scenario.name,
      passed: allPassed,
      steps: stepResults,
      duration: performance.now() - startTime,
    };
  } catch (error) {
    return {
      name: scenario.name,
      passed: false,
      steps: stepResults,
      duration: performance.now() - startTime,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Resolve a step's bar index from either explicit bar number or timestamp.
 */
function resolveBarIndex(step: TestStep, timestampToBar: Map<string, number>): number | undefined {
  if (step.bar !== undefined) {
    return step.bar;
  }
  if (step.timestamp !== undefined) {
    return timestampToBar.get(step.timestamp);
  }
  return undefined;
}

/**
 * Evaluate all assertions in a test step.
 */
function evaluateStep(
  step: TestStep,
  actions: string[],
  state: string | undefined,
  position: { direction: 'long' | 'short' | 'flat'; size: number } | undefined,
  actual: StepActual,
): StepResult {
  const failures: string[] = [];

  // expectAction
  if (step.expectAction !== undefined) {
    if (!actions.includes(step.expectAction)) {
      failures.push(
        `Expected action "${step.expectAction}" but got [${actions.join(', ') || 'none'}]`,
      );
    }
  }

  // expectNoAction
  if (step.expectNoAction !== undefined) {
    if (actions.includes(step.expectNoAction)) {
      failures.push(`Expected no "${step.expectNoAction}" action but it was fired`);
    }
  }

  // expectState
  if (step.expectState !== undefined) {
    if (state !== step.expectState) {
      failures.push(`Expected state "${step.expectState}" but got "${state ?? 'undefined'}"`);
    }
  }

  // expectPosition
  if (step.expectPosition !== undefined) {
    const hasPosition = position !== undefined && position.direction !== 'flat';
    if (step.expectPosition && !hasPosition) {
      failures.push('Expected a position to exist but none was found');
    }
    if (!step.expectPosition && hasPosition) {
      failures.push(`Expected no position but found ${position?.direction} position`);
    }
  }

  // expectDirection
  if (step.expectDirection !== undefined) {
    const actualDirection = position?.direction ?? 'flat';
    if (actualDirection !== step.expectDirection) {
      failures.push(`Expected direction "${step.expectDirection}" but got "${actualDirection}"`);
    }
  }

  // expectAmount
  if (step.expectAmount !== undefined && position !== undefined) {
    const diff = Math.abs(position.size - step.expectAmount.value);
    if (diff > step.expectAmount.tolerance) {
      failures.push(
        `Expected amount ~${step.expectAmount.value} (tolerance ${step.expectAmount.tolerance}) but got ${position.size}`,
      );
    }
  }

  const passed = failures.length === 0;
  return {
    step,
    passed,
    actual,
    message: passed ? 'OK' : failures.join('; '),
  };
}

/**
 * Handle snapshot comparison or update.
 */
function handleSnapshot(trace: TraceEntry[], options: RunOptions): void {
  if (options.updateSnapshot && options.snapshotFile) {
    saveSnapshot(trace, options.snapshotFile);
  } else if (options.snapshotFile) {
    try {
      const expected = loadSnapshot(options.snapshotFile);
      compareSnapshot(trace, expected);
    } catch {
      // Snapshot file doesn't exist yet, ignore
    }
  }
}

/**
 * Get the primary asset identifier from an OSS document.
 */
function getPrimaryAsset(document: Record<string, unknown>): string {
  const assets = document['assets'] as Record<string, unknown>[] | undefined;
  if (assets && assets.length > 0) {
    const first = assets[0];
    return (
      (first?.['id'] as string) ??
      (first?.['pair'] as string) ??
      (first?.['symbol'] as string) ??
      'default'
    );
  }
  return 'default';
}
