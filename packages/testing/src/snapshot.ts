/**
 * @module snapshot
 * Snapshot testing utilities for comparing execution traces.
 * Enables regression testing by saving and comparing trace outputs.
 * @packageDocumentation
 */

import { readFileSync, writeFileSync } from 'node:fs';
import type { TraceEntry } from './types.js';

/** Tolerance settings for fuzzy snapshot comparison. */
export interface SnapshotTolerance {
  /** Tolerance for price/cash comparisons (absolute) */
  priceTolerance: number;
  /** Tolerance for bar index comparisons (absolute) */
  barTolerance: number;
}

/** Result of comparing two snapshots. */
export interface SnapshotDiff {
  /** Whether the snapshots match within tolerance */
  match: boolean;
  /** List of differences found */
  differences: SnapshotDifference[];
}

/** A single difference between expected and actual snapshots. */
export interface SnapshotDifference {
  /** Bar index where the difference was found */
  bar: number;
  /** Field name that differs */
  field: string;
  /** Expected value */
  expected: unknown;
  /** Actual value */
  actual: unknown;
}

/**
 * Compare an actual execution trace against a saved snapshot.
 *
 * @param actual - Trace entries from the current run
 * @param expected - Trace entries from the saved snapshot
 * @param tolerance - Optional tolerance for fuzzy comparison
 * @returns SnapshotDiff with match status and list of differences
 *
 * @example
 * ```ts
 * const diff = compareSnapshot(currentTrace, savedTrace, {
 *   priceTolerance: 0.01,
 *   barTolerance: 0,
 * });
 * if (!diff.match) {
 *   console.log('Snapshot mismatch:', diff.differences);
 * }
 * ```
 */
export function compareSnapshot(
  actual: TraceEntry[],
  expected: TraceEntry[],
  tolerance?: SnapshotTolerance,
): SnapshotDiff {
  const differences: SnapshotDifference[] = [];
  const priceTol = tolerance?.priceTolerance ?? 0;
  const barTol = tolerance?.barTolerance ?? 0;

  // Check length mismatch
  if (actual.length !== expected.length) {
    differences.push({
      bar: -1,
      field: 'trace.length',
      expected: expected.length,
      actual: actual.length,
    });
    // Compare up to the shorter length
  }

  const minLen = Math.min(actual.length, expected.length);

  for (let i = 0; i < minLen; i++) {
    const act = actual[i]!;
    const exp = expected[i]!;

    // Bar index comparison (with tolerance)
    if (Math.abs(act.bar - exp.bar) > barTol) {
      differences.push({
        bar: exp.bar,
        field: 'bar',
        expected: exp.bar,
        actual: act.bar,
      });
    }

    // Timestamp
    if (act.timestamp !== exp.timestamp) {
      differences.push({
        bar: exp.bar,
        field: 'timestamp',
        expected: exp.timestamp,
        actual: act.timestamp,
      });
    }

    // Triggers fired
    if (!arraysEqual(act.triggersFired, exp.triggersFired)) {
      differences.push({
        bar: exp.bar,
        field: 'triggersFired',
        expected: exp.triggersFired,
        actual: act.triggersFired,
      });
    }

    // Actions taken
    if (!actionsEqual(act.actionsTaken, exp.actionsTaken)) {
      differences.push({
        bar: exp.bar,
        field: 'actionsTaken',
        expected: exp.actionsTaken,
        actual: act.actionsTaken,
      });
    }

    // State transition
    if (!stateTransitionsEqual(act.stateTransition, exp.stateTransition)) {
      differences.push({
        bar: exp.bar,
        field: 'stateTransition',
        expected: exp.stateTransition,
        actual: act.stateTransition,
      });
    }

    // Portfolio cash (with tolerance)
    if (Math.abs(act.portfolio.cash - exp.portfolio.cash) > priceTol) {
      differences.push({
        bar: exp.bar,
        field: 'portfolio.cash',
        expected: exp.portfolio.cash,
        actual: act.portfolio.cash,
      });
    }

    // Portfolio positions
    if (!positionsEqual(act.portfolio.positions, exp.portfolio.positions, priceTol)) {
      differences.push({
        bar: exp.bar,
        field: 'portfolio.positions',
        expected: exp.portfolio.positions,
        actual: act.portfolio.positions,
      });
    }

    // Conditions evaluated
    if (!conditionsEqual(act.conditionsEvaluated, exp.conditionsEvaluated)) {
      differences.push({
        bar: exp.bar,
        field: 'conditionsEvaluated',
        expected: exp.conditionsEvaluated,
        actual: act.conditionsEvaluated,
      });
    }
  }

  return {
    match: differences.length === 0,
    differences,
  };
}

/**
 * Save an execution trace as a JSON snapshot file.
 *
 * @param trace - Trace entries to save
 * @param filePath - Path to write the snapshot file
 */
export function saveSnapshot(trace: TraceEntry[], filePath: string): void {
  const content = JSON.stringify(trace, null, 2);
  writeFileSync(filePath, content, 'utf-8');
}

/**
 * Load a snapshot from a JSON file.
 *
 * @param filePath - Path to the snapshot file
 * @returns Parsed array of TraceEntry objects
 * @throws Error if the file cannot be read or parsed
 */
export function loadSnapshot(filePath: string): TraceEntry[] {
  const content = readFileSync(filePath, 'utf-8');
  const data = JSON.parse(content) as unknown;

  if (!Array.isArray(data)) {
    throw new Error(`Snapshot file "${filePath}" does not contain an array`);
  }

  return data as TraceEntry[];
}

// ─── Private comparison helpers ───

/**
 * Check if two string arrays are equal (order-sensitive).
 */
function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Check if two action arrays are equal.
 */
function actionsEqual(
  a: { ruleId: string; type: string; asset?: string }[],
  b: { ruleId: string; type: string; asset?: string }[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const aItem = a[i]!;
    const bItem = b[i]!;
    if (aItem.ruleId !== bItem.ruleId || aItem.type !== bItem.type) return false;
    if (aItem.asset !== bItem.asset) return false;
  }
  return true;
}

/**
 * Check if two state transitions are equal.
 */
function stateTransitionsEqual(
  a: { from: string; to: string } | undefined,
  b: { from: string; to: string } | undefined,
): boolean {
  if (a === undefined && b === undefined) return true;
  if (a === undefined || b === undefined) return false;
  return a.from === b.from && a.to === b.to;
}

/**
 * Check if two position maps are equal within tolerance.
 */
function positionsEqual(
  a: Record<string, number>,
  b: Record<string, number>,
  tolerance: number,
): boolean {
  const aKeys = Object.keys(a).sort();
  const bKeys = Object.keys(b).sort();

  if (aKeys.length !== bKeys.length) return false;

  for (let i = 0; i < aKeys.length; i++) {
    if (aKeys[i] !== bKeys[i]) return false;
    const aVal = a[aKeys[i]!]!;
    const bVal = b[bKeys[i]!]!;
    if (Math.abs(aVal - bVal) > tolerance) return false;
  }

  return true;
}

/**
 * Check if two condition evaluation arrays are equal.
 */
function conditionsEqual(
  a: { ruleId: string; result: boolean | null }[],
  b: { ruleId: string; result: boolean | null }[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const aItem = a[i]!;
    const bItem = b[i]!;
    if (aItem.ruleId !== bItem.ruleId || aItem.result !== bItem.result) return false;
  }
  return true;
}
