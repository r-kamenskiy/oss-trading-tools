/**
 * @module analyzer
 * Strategy analysis — examines an OSS document structure and produces
 * a comprehensive analysis including complexity, risk score, and issues.
 */

import type { Complexity, StrategyAnalysis } from './types.js';

/**
 * Recursively search an object for action types.
 * Actions can appear in rules[].actions[].type, and potentially nested.
 */
function collectActionTypes(obj: unknown): Set<string> {
  const types = new Set<string>();

  if (Array.isArray(obj)) {
    for (const item of obj) {
      for (const t of collectActionTypes(item)) {
        types.add(t);
      }
    }
  } else if (obj !== null && typeof obj === 'object') {
    const record = obj as Record<string, unknown>;
    if (typeof record['type'] === 'string') {
      types.add(record['type']);
    }
    for (const value of Object.values(record)) {
      for (const t of collectActionTypes(value)) {
        types.add(t);
      }
    }
  }

  return types;
}

/**
 * Recursively search an object for trigger types.
 */
function collectTriggerTypes(obj: unknown): Set<string> {
  const types = new Set<string>();

  if (Array.isArray(obj)) {
    for (const item of obj) {
      for (const t of collectTriggerTypes(item)) {
        types.add(t);
      }
    }
  } else if (obj !== null && typeof obj === 'object') {
    const record = obj as Record<string, unknown>;
    if (typeof record['type'] === 'string') {
      types.add(record['type']);
    }
    // Check nested triggers in composite triggers
    if (Array.isArray(record['triggers'])) {
      for (const t of collectTriggerTypes(record['triggers'])) {
        types.add(t);
      }
    }
  }

  return types;
}

/**
 * Check if any action of a specific type exists in the rules.
 */
function hasActionType(rules: unknown[], actionType: string): boolean {
  for (const rule of rules) {
    const r = rule as Record<string, unknown>;
    const actions = r['actions'];
    if (Array.isArray(actions)) {
      for (const action of actions) {
        const a = action as Record<string, unknown>;
        if (a['type'] === actionType) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Determine complexity based on rule count, indicator count, and features.
 */
function classifyComplexity(
  ruleCount: number,
  indicatorCount: number,
  hasLifecycle: boolean,
  hasComposition: boolean,
): Complexity {
  let score = 0;

  // Rule count contribution
  if (ruleCount <= 2) score += 0;
  else if (ruleCount <= 5) score += 1;
  else score += 2;

  // Indicator count contribution
  if (indicatorCount <= 2) score += 0;
  else if (indicatorCount <= 5) score += 1;
  else score += 2;

  // Feature contributions
  if (hasLifecycle) score += 1;
  if (hasComposition) score += 1;

  if (score <= 1) return 'simple';
  if (score <= 3) return 'moderate';
  return 'complex';
}

/**
 * Calculate a risk score from 0 to 100 based on risk management features.
 * Higher score = riskier strategy.
 */
function calculateRiskScore(
  doc: Record<string, unknown>,
  hasStopLoss: boolean,
  hasTakeProfit: boolean,
  hasTrailingStop: boolean,
): number {
  let score = 0;

  // Missing stop-loss is the biggest risk factor
  if (!hasStopLoss) score += 30;

  // Missing take-profit
  if (!hasTakeProfit) score += 15;

  // No trailing stop (minor factor)
  if (!hasTrailingStop) score += 5;

  // Check for risk configuration
  const risk = doc['risk'] as Record<string, unknown> | undefined;
  if (!risk) {
    score += 20;
  } else {
    // Check for max_drawdown
    const maxDrawdown = risk['max_drawdown'] ?? risk['drawdown'];
    if (maxDrawdown === undefined) {
      score += 10;
    }

    // Check for high leverage
    const leverage = risk['max_leverage'] ?? risk['leverage'];
    if (typeof leverage === 'number' && leverage > 10) {
      score += 20;
    } else if (typeof leverage === 'number' && leverage > 5) {
      score += 10;
    }
  }

  return Math.min(100, score);
}

/**
 * Identify potential issues in the strategy.
 */
function findIssues(
  doc: Record<string, unknown>,
  analysis: {
    hasStopLoss: boolean;
    hasTakeProfit: boolean;
    ruleCount: number;
    indicatorCount: number;
    parameterCount: number;
    hasLifecycle: boolean;
  },
): string[] {
  const issues: string[] = [];

  // Check for missing description
  const info = doc['info'] as Record<string, unknown> | undefined;
  if (
    !info?.['description'] ||
    (typeof info['description'] === 'string' && info['description'].trim() === '')
  ) {
    issues.push('Strategy is missing a description');
  }

  // Check for missing stop-loss
  if (!analysis.hasStopLoss) {
    issues.push('No stop-loss action defined — high risk of large losses');
  }

  // Check for missing take-profit
  if (!analysis.hasTakeProfit) {
    issues.push('No take-profit action defined');
  }

  // Check for high complexity
  if (analysis.ruleCount > 10) {
    issues.push(`High rule count (${analysis.ruleCount}) may indicate over-fitting`);
  }

  // Check for many indicators
  if (analysis.indicatorCount > 8) {
    issues.push(
      `Large number of indicators (${analysis.indicatorCount}) may cause analysis paralysis`,
    );
  }

  // Check for no parameters (strategy is not tunable)
  if (analysis.parameterCount === 0 && analysis.indicatorCount > 0) {
    issues.push('No parameters defined — strategy cannot be optimized');
  }

  // Check for missing risk configuration
  const risk = doc['risk'] as Record<string, unknown> | undefined;
  if (!risk) {
    issues.push('No risk configuration defined');
  } else {
    const maxDrawdown = risk['max_drawdown'] ?? risk['drawdown'];
    if (maxDrawdown === undefined) {
      issues.push('No maximum drawdown limit defined');
    }
  }

  // Check for missing lifecycle in a complex strategy
  if (analysis.ruleCount > 5 && !analysis.hasLifecycle) {
    issues.push('Complex strategy without lifecycle management — consider adding a statechart');
  }

  return issues;
}

/**
 * Analyze an OSS strategy document and produce a comprehensive analysis.
 *
 * Examines the document structure to determine complexity, risk profile,
 * and potential issues. Does not evaluate or execute the strategy.
 *
 * @param document - The OSS strategy document to analyze.
 * @returns A complete strategy analysis.
 */
export function analyzeStrategy(document: Record<string, unknown>): StrategyAnalysis {
  // Count rules
  const rules = (document['rules'] as unknown[]) ?? [];
  const ruleCount = rules.length;

  // Count indicators
  const indicators = (document['indicators'] as unknown[]) ?? [];
  const indicatorCount = indicators.length;

  // Count parameters
  const parameters = (document['parameters'] as Record<string, unknown>) ?? {};
  const parameterCount = Object.keys(parameters).length;

  // Check for risk management actions
  const hasStopLoss = hasActionType(rules, 'stop_loss');
  const hasTakeProfit = hasActionType(rules, 'take_profit');
  const hasTrailingStop = hasActionType(rules, 'trailing_stop');

  // Check for lifecycle
  const hasLifecycle = document['lifecycle'] !== undefined && document['lifecycle'] !== null;

  // Check for composition
  const hasComposition = document['components'] !== undefined && document['components'] !== null;

  // Collect trigger types from rules
  const triggerTypeSet = new Set<string>();
  for (const rule of rules) {
    const r = rule as Record<string, unknown>;
    const trigger = r['trigger'];
    if (trigger !== undefined && trigger !== null) {
      for (const t of collectTriggerTypes(trigger)) {
        triggerTypeSet.add(t);
      }
    }
    const triggers = r['triggers'];
    if (triggers !== undefined && triggers !== null) {
      for (const t of collectTriggerTypes(triggers)) {
        triggerTypeSet.add(t);
      }
    }
  }

  // Collect action types from rules
  const actionTypeSet = new Set<string>();
  for (const rule of rules) {
    const r = rule as Record<string, unknown>;
    const actions = r['actions'];
    if (actions !== undefined && actions !== null) {
      for (const t of collectActionTypes(actions)) {
        actionTypeSet.add(t);
      }
    }
  }

  // Collect asset types
  const assetTypeSet = new Set<string>();
  const assets = (document['assets'] as unknown[]) ?? [];
  for (const asset of assets) {
    const a = asset as Record<string, unknown>;
    if (typeof a['type'] === 'string') {
      assetTypeSet.add(a['type']);
    }
  }

  // Classify complexity
  const complexity = classifyComplexity(ruleCount, indicatorCount, hasLifecycle, hasComposition);

  // Calculate risk score
  const riskScore = calculateRiskScore(document, hasStopLoss, hasTakeProfit, hasTrailingStop);

  // Find issues
  const issues = findIssues(document, {
    hasStopLoss,
    hasTakeProfit,
    ruleCount,
    indicatorCount,
    parameterCount,
    hasLifecycle,
  });

  return {
    complexity,
    ruleCount,
    indicatorCount,
    parameterCount,
    hasStopLoss,
    hasTakeProfit,
    hasTrailingStop,
    hasLifecycle,
    hasComposition,
    triggerTypes: [...triggerTypeSet].sort(),
    actionTypes: [...actionTypeSet].sort(),
    assetTypes: [...assetTypeSet].sort(),
    riskScore,
    issues,
  };
}
