/**
 * @module @oss-schema/testing
 * Strategy testing framework for OSS -- scenario testing, snapshot testing, and assertions.
 *
 * @example
 * ```ts
 * import { parseTestSpec, runTestSpec, formatText } from '@oss-schema/testing';
 * import { parse } from 'yaml';
 * import { readFileSync } from 'node:fs';
 *
 * // Load test spec and strategy
 * const specYaml = readFileSync('test.oss-test.yaml', 'utf-8');
 * const spec = parseTestSpec(specYaml);
 * const doc = parse(readFileSync(spec.strategy, 'utf-8'));
 *
 * // Run tests
 * const result = runTestSpec(spec, doc);
 * console.log(formatText(result));
 * ```
 *
 * @packageDocumentation
 */

// Types
export type {
  Bar,
  TestScenario,
  TestStep,
  TestSpec,
  ScenarioResult,
  StepResult,
  StepActual,
  TestRunResult,
  TraceEntry,
} from './types.js';

// Spec parser
export { parseTestSpec, parseBarData, parseCsv } from './spec-parser.js';

// Engine
export { TestEngine } from './engine.js';
export type { EngineOptions, TickResult, Portfolio, Position } from './engine.js';

// Runner
export { runTestSpec, runScenario } from './runner.js';
export type { RunOptions } from './runner.js';

// Snapshot
export { compareSnapshot, saveSnapshot, loadSnapshot } from './snapshot.js';
export type { SnapshotDiff, SnapshotDifference, SnapshotTolerance } from './snapshot.js';

// Formatters
export { formatText, formatJson, formatTap } from './formatters.js';
