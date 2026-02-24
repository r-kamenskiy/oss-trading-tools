/**
 * @module grid-search
 * Grid search optimization — exhaustively evaluates all parameter combinations
 * defined by the parameter ranges and step sizes.
 */

import type {
  ParamRange,
  Evaluator,
  EvalResult,
  OptimizationResult,
  GridSearchOptions,
} from './types.js';
import { applyParams, roundParam } from './utils.js';

/**
 * Generate all combinations of parameter values from the given ranges.
 * Each range produces a list of values from min to max with the given step.
 */
function generateGrid(ranges: ParamRange[]): Record<string, number>[] {
  if (ranges.length === 0) {
    return [{}];
  }

  const valueLists: { name: string; values: number[] }[] = [];

  for (const range of ranges) {
    const step = range.step ?? (range.type === 'integer' ? 1 : 0.1);
    if (step <= 0) {
      throw new Error(`Step size for parameter "${range.name}" must be positive, got ${step}`);
    }
    if (range.min > range.max) {
      throw new Error(
        `Min (${range.min}) must be <= max (${range.max}) for parameter "${range.name}"`,
      );
    }

    const values: number[] = [];
    for (let v = range.min; v <= range.max + step * 1e-9; v += step) {
      values.push(roundParam(v, range));
    }
    valueLists.push({ name: range.name, values });
  }

  // Cartesian product of all value lists
  let combos: Record<string, number>[] = [{}];

  for (const { name, values } of valueLists) {
    const newCombos: Record<string, number>[] = [];
    for (const combo of combos) {
      for (const val of values) {
        newCombos.push({ ...combo, [name]: val });
      }
    }
    combos = newCombos;
  }

  return combos;
}

/**
 * Perform a grid search over the specified parameter ranges.
 *
 * Generates all combinations of parameter values from the given ranges and step sizes,
 * evaluates each combination using the provided evaluator function, and returns the
 * results sorted by score (descending).
 *
 * @param document - The OSS strategy document.
 * @param paramRanges - Parameter ranges to search over.
 * @param evaluator - Function that scores a parameter combination.
 * @param options - Optional settings (maxEvaluations, parallel).
 * @returns The optimization result with best parameters and all evaluations.
 */
export async function gridSearch(
  document: Record<string, unknown>,
  paramRanges: ParamRange[],
  evaluator: Evaluator,
  options?: GridSearchOptions,
): Promise<OptimizationResult> {
  if (paramRanges.length === 0) {
    throw new Error('At least one parameter range is required');
  }

  let combos = generateGrid(paramRanges);

  // Apply maxEvaluations limit
  if (options?.maxEvaluations !== undefined && options.maxEvaluations > 0) {
    combos = combos.slice(0, options.maxEvaluations);
  }

  const results: EvalResult[] = [];

  if (options?.parallel) {
    // Run all evaluations in parallel
    const promises = combos.map(async (params) => {
      const doc = applyParams(document, params);
      const score = await evaluator(doc, params);
      return { params, score } as EvalResult;
    });
    const settled = await Promise.all(promises);
    results.push(...settled);
  } else {
    // Run evaluations sequentially
    for (const params of combos) {
      const doc = applyParams(document, params);
      const score = await evaluator(doc, params);
      results.push({ params, score });
    }
  }

  // Sort by score descending
  results.sort((a, b) => b.score - a.score);

  return {
    best: results[0]!,
    all: results,
    totalEvaluations: results.length,
    paramRanges,
  };
}
