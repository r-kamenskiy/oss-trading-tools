/**
 * @module sensitivity
 * Sensitivity analysis — evaluates how changes in a single parameter
 * affect the objective function score.
 */

import type { ParamRange, Evaluator, SensitivityResult } from './types.js';
import { applyParams, roundParam } from './utils.js';

/**
 * Perform sensitivity analysis on a single parameter.
 *
 * Sweeps the parameter across its range (from min to max using the specified step),
 * evaluates the strategy at each point, and calculates a sensitivity metric
 * indicating how much the score varies with changes to this parameter.
 *
 * @param document - The OSS strategy document.
 * @param paramRange - The parameter range to sweep.
 * @param evaluator - Function that scores a parameter combination.
 * @param baseParams - Optional base parameter values for other parameters (defaults used otherwise).
 * @returns The sensitivity analysis result.
 */
export async function sensitivityAnalysis(
  document: Record<string, unknown>,
  paramRange: ParamRange,
  evaluator: Evaluator,
  baseParams?: Record<string, number>,
): Promise<SensitivityResult> {
  const step = paramRange.step ?? (paramRange.type === 'integer' ? 1 : 0.1);

  if (step <= 0) {
    throw new Error(`Step size must be positive, got ${step}`);
  }

  if (paramRange.min > paramRange.max) {
    throw new Error(`Min (${paramRange.min}) must be <= max (${paramRange.max})`);
  }

  const points: { value: number; score: number }[] = [];

  for (let v = paramRange.min; v <= paramRange.max + step * 1e-9; v += step) {
    const value = roundParam(v, paramRange);
    const params = { ...(baseParams ?? {}), [paramRange.name]: value };
    const doc = applyParams(document, params);
    const score = await evaluator(doc, params);
    points.push({ value, score });
  }

  if (points.length === 0) {
    throw new Error('No points were generated — check parameter range and step size');
  }

  // Find optimal value (highest score)
  let bestPoint = points[0]!;
  for (const point of points) {
    if (point.score > bestPoint.score) {
      bestPoint = point;
    }
  }

  // Calculate sensitivity as normalized variance of scores
  // sensitivity = 0 means the parameter has no effect on score
  // sensitivity = 1 means maximum variation
  const scores = points.map((p) => p.score);
  const mean = scores.reduce((sum, s) => sum + s, 0) / scores.length;

  let variance = 0;
  for (const s of scores) {
    variance += Math.pow(s - mean, 2);
  }
  variance /= scores.length;

  // Normalize: sensitivity = stddev / (max - min) if range > 0, else stddev / |mean|
  const stddev = Math.sqrt(variance);
  const scoreRange = Math.max(...scores) - Math.min(...scores);

  let sensitivity: number;
  if (scoreRange === 0) {
    sensitivity = 0;
  } else {
    // Coefficient of variation relative to the score range
    sensitivity = Math.min(1, stddev / scoreRange);
  }

  return {
    paramName: paramRange.name,
    points,
    optimalValue: bestPoint.value,
    sensitivity,
  };
}
