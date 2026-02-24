/**
 * @module recommendations
 * Generate actionable recommendations for improving an OSS strategy,
 * based on structural analysis and optional backtest results.
 */

import type { BacktestResult, Recommendation } from './types.js';
import { analyzeStrategy } from './analyzer.js';

/** Priority sort order: high = 0, medium = 1, low = 2. */
const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

/** Type sort order: risk first, then structure, indicator, parameter. */
const TYPE_ORDER = { risk: 0, structure: 1, indicator: 2, parameter: 3 } as const;

/**
 * Generate recommendations based on structural analysis of the document.
 */
function structuralRecommendations(document: Record<string, unknown>): Recommendation[] {
  const analysis = analyzeStrategy(document);
  const recs: Recommendation[] = [];

  // Risk recommendations (high priority)
  if (!analysis.hasStopLoss) {
    recs.push({
      type: 'risk',
      priority: 'high',
      title: 'Add stop-loss protection',
      description:
        'The strategy has no stop-loss action. Without a stop-loss, a single adverse move can cause catastrophic losses.',
      suggestion: 'Add a stop_loss action with a 5% threshold to limit downside risk.',
    });
  }

  if (!analysis.hasTakeProfit) {
    recs.push({
      type: 'risk',
      priority: 'medium',
      title: 'Add take-profit targets',
      description:
        'The strategy has no take-profit action. Take-profit levels help lock in gains and reduce the impact of reversals.',
      suggestion: 'Add a take_profit action at key resistance levels or a fixed percentage gain.',
    });
  }

  // Check for risk config
  const risk = document['risk'] as Record<string, unknown> | undefined;
  if (!risk) {
    recs.push({
      type: 'risk',
      priority: 'high',
      title: 'Define risk configuration',
      description:
        'No risk configuration is defined. Risk limits are essential for responsible strategy operation.',
      suggestion:
        'Add a risk section with max_drawdown, max_position_size, and max_open_positions.',
    });
  } else {
    const maxDrawdown = risk['max_drawdown'] ?? risk['drawdown'];
    if (maxDrawdown === undefined) {
      recs.push({
        type: 'risk',
        priority: 'high',
        title: 'Set maximum drawdown limit',
        description:
          'No maximum drawdown limit is defined. Without this, the strategy may experience unbounded losses.',
        suggestion: 'Add max_drawdown: 0.20 to limit drawdown to 20% of capital.',
      });
    }
  }

  // Structure recommendations
  const info = document['info'] as Record<string, unknown> | undefined;
  if (
    !info?.['description'] ||
    (typeof info['description'] === 'string' && info['description'].trim() === '')
  ) {
    recs.push({
      type: 'structure',
      priority: 'low',
      title: 'Add a strategy description',
      description:
        'The strategy is missing a description. A good description helps others understand the strategy intent and methodology.',
      suggestion: 'Add a description field to the info section explaining the strategy logic.',
    });
  }

  if (analysis.complexity === 'complex' && analysis.ruleCount > 10) {
    recs.push({
      type: 'structure',
      priority: 'medium',
      title: 'Simplify strategy rules',
      description: `The strategy has ${analysis.ruleCount} rules, which may indicate over-complexity. Simpler strategies are generally more robust and easier to maintain.`,
      suggestion: 'Consider consolidating related rules or using component composition.',
    });
  }

  if (analysis.ruleCount > 5 && !analysis.hasLifecycle) {
    recs.push({
      type: 'structure',
      priority: 'medium',
      title: 'Add lifecycle management',
      description:
        'Complex strategies benefit from lifecycle management via statecharts. This helps manage state transitions and prevents conflicting signals.',
      suggestion: 'Add a lifecycle section with states for idle, positioned, and cooldown.',
    });
  }

  // Indicator recommendations
  if (analysis.indicatorCount === 1) {
    recs.push({
      type: 'indicator',
      priority: 'medium',
      title: 'Add confirmation indicator',
      description:
        'The strategy uses only one indicator. Single-indicator strategies are prone to false signals. A confirmation indicator can improve signal quality.',
      suggestion:
        'Add a complementary indicator (e.g., RSI for trend confirmation, volume for signal validation).',
    });
  }

  if (analysis.indicatorCount > 8) {
    recs.push({
      type: 'indicator',
      priority: 'low',
      title: 'Reduce indicator count',
      description: `The strategy uses ${analysis.indicatorCount} indicators. Many indicators can lead to analysis paralysis and conflicting signals.`,
      suggestion:
        'Remove redundant or highly correlated indicators. Focus on 3-5 complementary indicators.',
    });
  }

  // Parameter recommendations
  if (analysis.parameterCount === 0 && analysis.indicatorCount > 0) {
    recs.push({
      type: 'parameter',
      priority: 'medium',
      title: 'Add configurable parameters',
      description:
        'The strategy has no parameters. Parameterizing key values allows for optimization and adaptation to different market conditions.',
      suggestion:
        'Extract indicator periods, thresholds, and position sizes into named parameters.',
    });
  }

  return recs;
}

/**
 * Generate recommendations based on backtest results.
 */
function backtestRecommendations(backtestResult: BacktestResult): Recommendation[] {
  const recs: Recommendation[] = [];

  if (backtestResult.sharpeRatio !== undefined && backtestResult.sharpeRatio < 1.0) {
    recs.push({
      type: 'parameter',
      priority: 'high',
      title: 'Improve risk-adjusted returns',
      description: `Sharpe ratio of ${backtestResult.sharpeRatio.toFixed(2)} is below 1.0, indicating poor risk-adjusted performance. Consider tuning parameters to reduce volatility or increase returns.`,
      suggestion:
        'Run parameter optimization with grid search or random search to find better parameter combinations.',
    });
  }

  if (backtestResult.maxDrawdown !== undefined && backtestResult.maxDrawdown > 0.3) {
    recs.push({
      type: 'risk',
      priority: 'high',
      title: 'Reduce maximum drawdown',
      description: `Maximum drawdown of ${(backtestResult.maxDrawdown * 100).toFixed(1)}% exceeds 30%, which is dangerous for most traders. Tighter risk controls are needed.`,
      suggestion:
        'Add or tighten stop-loss levels and reduce position sizes. Consider adding a max_drawdown limit in the risk configuration.',
    });
  }

  if (backtestResult.winRate !== undefined && backtestResult.winRate < 0.3) {
    recs.push({
      type: 'indicator',
      priority: 'medium',
      title: 'Improve entry signal quality',
      description: `Win rate of ${(backtestResult.winRate * 100).toFixed(1)}% is very low. The entry conditions may be generating too many false signals.`,
      suggestion:
        'Add additional confirmation indicators or tighten entry conditions to reduce false signals.',
    });
  }

  if (backtestResult.totalTrades !== undefined && backtestResult.totalTrades < 10) {
    recs.push({
      type: 'structure',
      priority: 'low',
      title: 'Increase sample size',
      description: `Only ${backtestResult.totalTrades} trades were generated. This is too few for statistically significant results.`,
      suggestion:
        'Test over a longer time period or relax entry conditions to generate more trades.',
    });
  }

  if (backtestResult.profitFactor !== undefined && backtestResult.profitFactor < 1.0) {
    recs.push({
      type: 'parameter',
      priority: 'high',
      title: 'Strategy is unprofitable',
      description: `Profit factor of ${backtestResult.profitFactor.toFixed(2)} is below 1.0, meaning the strategy loses money overall.`,
      suggestion:
        'Review the core logic. Consider adjusting entry/exit conditions, stop-loss levels, or try different indicator parameters.',
    });
  }

  return recs;
}

/**
 * Generate actionable recommendations for improving an OSS strategy.
 *
 * Analyzes the strategy structure for common issues and, optionally, incorporates
 * backtest results to provide performance-based suggestions.
 *
 * Recommendations are sorted by priority (high first) and then by type
 * (risk > structure > indicator > parameter).
 *
 * @param document - The OSS strategy document to analyze.
 * @param backtestResult - Optional backtest results for performance-based recommendations.
 * @returns An array of prioritized recommendations.
 */
export function generateRecommendations(
  document: Record<string, unknown>,
  backtestResult?: BacktestResult,
): Recommendation[] {
  const recs: Recommendation[] = [];

  // Structural recommendations
  recs.push(...structuralRecommendations(document));

  // Backtest recommendations
  if (backtestResult) {
    recs.push(...backtestRecommendations(backtestResult));
  }

  // Sort: by priority first, then by type
  recs.sort((a, b) => {
    const priorityDiff = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
    if (priorityDiff !== 0) return priorityDiff;
    return TYPE_ORDER[a.type] - TYPE_ORDER[b.type];
  });

  return recs;
}
