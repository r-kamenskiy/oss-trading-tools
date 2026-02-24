/**
 * @module random-search
 * Random search optimization — evaluates randomly sampled parameter combinations.
 * Uses a seeded PRNG for reproducibility.
 */

import type {
  ParamRange,
  Evaluator,
  EvalResult,
  OptimizationResult,
  RandomSearchOptions,
} from './types.js';
import { applyParams, roundParam, SeededRng } from './utils.js';

/**
 * Generate a random parameter combination within the given ranges.
 */
function sampleParams(ranges: ParamRange[], rng: SeededRng): Record<string, number> {
  const params: Record<string, number> = {};

  for (const range of ranges) {
    const raw = rng.nextInRange(range.min, range.max);
    params[range.name] = roundParam(raw, range);
  }

  return params;
}

/**
 * Perform a random search over the specified parameter ranges.
 *
 * Generates random parameter combinations using a seeded PRNG, evaluates each
 * combination using the provided evaluator function, and returns the results
 * sorted by score (descending).
 *
 * @param document - The OSS strategy document.
 * @param paramRanges - Parameter ranges to sample from.
 * @param evaluator - Function that scores a parameter combination.
 * @param options - Settings including maxEvaluations (required) and optional seed.
 * @returns The optimization result with best parameters and all evaluations.
 */
export async function randomSearch(
  document: Record<string, unknown>,
  paramRanges: ParamRange[],
  evaluator: Evaluator,
  options: RandomSearchOptions,
): Promise<OptimizationResult> {
  if (paramRanges.length === 0) {
    throw new Error('At least one parameter range is required');
  }

  if (options.maxEvaluations <= 0) {
    throw new Error('maxEvaluations must be positive');
  }

  const seed = options.seed ?? 42;
  const rng = new SeededRng(seed);

  const results: EvalResult[] = [];

  for (let i = 0; i < options.maxEvaluations; i++) {
    const params = sampleParams(paramRanges, rng);
    const doc = applyParams(document, params);
    const score = await evaluator(doc, params);
    results.push({ params, score });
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
