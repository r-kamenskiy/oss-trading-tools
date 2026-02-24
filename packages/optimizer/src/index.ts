/**
 * @module @oss-schema/optimizer
 * Parameter optimization and strategy analysis for OSS documents.
 *
 * Provides grid search, random search, strategy analysis, recommendation
 * generation, and sensitivity analysis for Open Strategy Schema documents.
 *
 * @example
 * ```ts
 * import { gridSearch, analyzeStrategy, generateRecommendations } from '@oss-schema/optimizer';
 *
 * // Analyze a strategy
 * const analysis = analyzeStrategy(myDocument);
 *
 * // Generate recommendations
 * const recs = generateRecommendations(myDocument);
 *
 * // Optimize parameters
 * const result = await gridSearch(
 *   myDocument,
 *   [{ name: 'rsi_period', min: 10, max: 20, step: 2, type: 'integer' }],
 *   (doc, params) => evaluateStrategy(doc, params),
 * );
 * ```
 */

export { gridSearch } from './grid-search.js';
export { randomSearch } from './random-search.js';
export { analyzeStrategy } from './analyzer.js';
export { generateRecommendations } from './recommendations.js';
export { sensitivityAnalysis } from './sensitivity.js';

export type {
  ParamRange,
  EvalResult,
  OptimizationResult,
  Evaluator,
  Complexity,
  StrategyAnalysis,
  RecommendationPriority,
  RecommendationType,
  Recommendation,
  SensitivityResult,
  GridSearchOptions,
  RandomSearchOptions,
  BacktestResult,
} from './types.js';
