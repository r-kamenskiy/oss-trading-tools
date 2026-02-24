/**
 * @module formatters
 * Output formatters for test results (text, JSON, TAP).
 * @packageDocumentation
 */

import type { TestRunResult, StepResult } from './types.js';

/**
 * Format test results as human-readable text output.
 *
 * @param result - Test run result to format
 * @returns Multi-line string with formatted results
 *
 * @example
 * ```ts
 * const output = formatText(result);
 * console.log(output);
 * // Strategy: ./my-strategy.oss.yaml
 * // ================================
 * //
 * // [PASS] Entry when RSI oversold (12ms)
 * //   [PASS] bar 1: Expected action "market_buy" - OK
 * //   [PASS] bar 2: Expected no action "market_buy" - OK
 * //
 * // Results: 1 passed, 0 failed (15ms)
 * ```
 */
export function formatText(result: TestRunResult): string {
  const lines: string[] = [];

  lines.push(`Strategy: ${result.strategy}`);
  lines.push('='.repeat(40));
  lines.push('');

  for (const scenario of result.scenarios) {
    const icon = scenario.passed ? 'PASS' : 'FAIL';
    const durationStr = `${Math.round(scenario.duration)}ms`;

    if (scenario.error) {
      lines.push(`[${icon}] ${scenario.name} (${durationStr})`);
      lines.push(`  ERROR: ${scenario.error}`);
    } else {
      lines.push(`[${icon}] ${scenario.name} (${durationStr})`);
      for (const step of scenario.steps) {
        const stepIcon = step.passed ? 'PASS' : 'FAIL';
        const barStr =
          step.step.bar !== undefined ? `bar ${step.step.bar}` : (step.step.timestamp ?? '?');
        const desc = formatStepDescription(step);
        lines.push(`  [${stepIcon}] ${barStr}: ${desc} - ${step.message ?? ''}`);
      }
    }

    lines.push('');
  }

  lines.push(
    `Results: ${result.totalPassed} passed, ${result.totalFailed} failed (${Math.round(result.duration)}ms)`,
  );

  return lines.join('\n');
}

/**
 * Format test results as a JSON string.
 *
 * @param result - Test run result to format
 * @returns Formatted JSON string
 */
export function formatJson(result: TestRunResult): string {
  return JSON.stringify(result, null, 2);
}

/**
 * Format test results as TAP (Test Anything Protocol) output.
 *
 * TAP is a standard format understood by many test harnesses:
 * https://testanything.org/
 *
 * @param result - Test run result to format
 * @returns TAP-formatted string
 *
 * @example
 * ```ts
 * const tap = formatTap(result);
 * console.log(tap);
 * // TAP version 14
 * // 1..3
 * // ok 1 - Entry when RSI oversold > bar 1: Expected action "market_buy"
 * // ok 2 - Entry when RSI oversold > bar 2: Expected no action "market_buy"
 * // not ok 3 - Stop-loss test > bar 1: Expected action "stop_loss"
 * //   ---
 * //   message: Expected action "stop_loss" but got [none]
 * //   ...
 * ```
 */
export function formatTap(result: TestRunResult): string {
  const lines: string[] = [];

  // Count total steps across all scenarios
  let totalSteps = 0;
  for (const scenario of result.scenarios) {
    if (scenario.error) {
      totalSteps += 1; // Count the error itself as one test
    } else {
      totalSteps += scenario.steps.length;
    }
  }

  lines.push('TAP version 14');
  lines.push(`1..${totalSteps}`);

  let testNumber = 0;

  for (const scenario of result.scenarios) {
    if (scenario.error) {
      testNumber++;
      lines.push(`not ok ${testNumber} - ${scenario.name}`);
      lines.push('  ---');
      lines.push(`  message: ${scenario.error}`);
      lines.push('  ...');
      continue;
    }

    for (const step of scenario.steps) {
      testNumber++;
      const barStr =
        step.step.bar !== undefined ? `bar ${step.step.bar}` : (step.step.timestamp ?? '?');
      const desc = formatStepDescription(step);
      const prefix = step.passed ? 'ok' : 'not ok';

      lines.push(`${prefix} ${testNumber} - ${scenario.name} > ${barStr}: ${desc}`);

      if (!step.passed && step.message) {
        lines.push('  ---');
        lines.push(`  message: ${step.message}`);
        lines.push('  ...');
      }
    }
  }

  return lines.join('\n');
}

/**
 * Create a human-readable description of what a step asserts.
 */
function formatStepDescription(step: StepResult): string {
  const parts: string[] = [];

  if (step.step.expectAction !== undefined) {
    parts.push(`Expected action "${step.step.expectAction}"`);
  }
  if (step.step.expectNoAction !== undefined) {
    parts.push(`Expected no action "${step.step.expectNoAction}"`);
  }
  if (step.step.expectState !== undefined) {
    parts.push(`Expected state "${step.step.expectState}"`);
  }
  if (step.step.expectPosition !== undefined) {
    parts.push(step.step.expectPosition ? 'Expected position' : 'Expected no position');
  }
  if (step.step.expectDirection !== undefined) {
    parts.push(`Expected direction "${step.step.expectDirection}"`);
  }
  if (step.step.expectAmount !== undefined) {
    parts.push(
      `Expected amount ~${step.step.expectAmount.value} (tol: ${step.step.expectAmount.tolerance})`,
    );
  }
  if (step.step.assert !== undefined) {
    parts.push(`Assert: ${step.step.assert}`);
  }

  return parts.length > 0 ? parts.join(', ') : 'No assertions';
}
