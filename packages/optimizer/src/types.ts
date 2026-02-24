/**
 * @module types
 * Core type definitions for the OSS optimizer package.
 */

/** Range definition for a parameter to optimize over. */
export interface ParamRange {
  /** Parameter name (must match a key in the document's parameters section). */
  name: string;
  /** Minimum value (inclusive). */
  min: number;
  /** Maximum value (inclusive). */
  max: number;
  /** Step size for grid search. If omitted, defaults to 1 for integers, 0.1 for numbers. */
  step?: number;
  /** Parameter type — determines rounding behavior. */
  type: 'integer' | 'number';
}

/** Single evaluation result from an optimization run. */
export interface EvalResult {
  /** The parameter values that were evaluated. */
  params: Record<string, number>;
  /** Objective function value (higher = better). */
  score: number;
  /** Optional detailed metrics from the evaluation. */
  metrics?: Record<string, number>;
}

/** Result of an optimization run (grid search or random search). */
export interface OptimizationResult {
  /** The best evaluation result (highest score). */
  best: EvalResult;
  /** All evaluation results, sorted by score descending. */
  all: EvalResult[];
  /** Total number of evaluations performed. */
  totalEvaluations: number;
  /** The parameter ranges that were searched. */
  paramRanges: ParamRange[];
}

/**
 * Evaluator function — user provides this to score a parameter combination.
 * Receives the full OSS document and the parameter values to evaluate.
 * Must return a numeric score (higher = better). Can be async.
 */
export type Evaluator = (
  document: Record<string, unknown>,
  params: Record<string, number>,
) => number | Promise<number>;

/** Complexity classification for a strategy. */
export type Complexity = 'simple' | 'moderate' | 'complex';

/** Result of analyzing an OSS strategy document. */
export interface StrategyAnalysis {
  /** Overall complexity classification. */
  complexity: Complexity;
  /** Number of rules in the strategy. */
  ruleCount: number;
  /** Number of indicators defined. */
  indicatorCount: number;
  /** Number of parameters defined. */
  parameterCount: number;
  /** Whether the strategy includes a stop-loss action. */
  hasStopLoss: boolean;
  /** Whether the strategy includes a take-profit action. */
  hasTakeProfit: boolean;
  /** Whether the strategy includes a trailing stop action. */
  hasTrailingStop: boolean;
  /** Whether the strategy has a lifecycle (statechart). */
  hasLifecycle: boolean;
  /** Whether the strategy uses component composition. */
  hasComposition: boolean;
  /** Distinct trigger types used in the strategy. */
  triggerTypes: string[];
  /** Distinct action types used in the strategy. */
  actionTypes: string[];
  /** Distinct asset types used in the strategy. */
  assetTypes: string[];
  /** Risk score from 0 to 100, where higher = riskier. */
  riskScore: number;
  /** Potential issues found during analysis. */
  issues: string[];
}

/** Priority level for a recommendation. */
export type RecommendationPriority = 'high' | 'medium' | 'low';

/** Category of a recommendation. */
export type RecommendationType = 'parameter' | 'risk' | 'structure' | 'indicator';

/** A recommendation for improving a strategy. */
export interface Recommendation {
  /** Category of the recommendation. */
  type: RecommendationType;
  /** How important this recommendation is. */
  priority: RecommendationPriority;
  /** Short title for the recommendation. */
  title: string;
  /** Detailed description of the issue and why it matters. */
  description: string;
  /** Concrete suggestion for how to fix the issue. */
  suggestion?: string;
}

/** Result of a sensitivity analysis for a single parameter. */
export interface SensitivityResult {
  /** The parameter name that was analyzed. */
  paramName: string;
  /** Evaluated points: parameter value and corresponding score. */
  points: { value: number; score: number }[];
  /** The parameter value that produced the highest score. */
  optimalValue: number;
  /** Sensitivity metric from 0 to 1 — how much the score varies with this parameter. */
  sensitivity: number;
}

/** Options for grid search. */
export interface GridSearchOptions {
  /** Maximum number of evaluations. If the grid is larger, it will be truncated. */
  maxEvaluations?: number;
  /** Whether to run evaluations in parallel (default: false). */
  parallel?: boolean;
}

/** Options for random search. */
export interface RandomSearchOptions {
  /** Number of random parameter combinations to evaluate (required). */
  maxEvaluations: number;
  /** Seed for the PRNG, for reproducible results. */
  seed?: number;
}

/** Backtest result data that can be passed to recommendation generator. */
export interface BacktestResult {
  /** Total return as a fraction (e.g., 0.15 for 15%). */
  totalReturn?: number;
  /** Sharpe ratio. */
  sharpeRatio?: number;
  /** Maximum drawdown as a fraction (e.g., 0.25 for 25%). */
  maxDrawdown?: number;
  /** Win rate as a fraction (0 to 1). */
  winRate?: number;
  /** Total number of trades. */
  totalTrades?: number;
  /** Profit factor (gross profit / gross loss). */
  profitFactor?: number;
}
