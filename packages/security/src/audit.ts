import type { AuditResult, AuditIssue, AuditSummary } from './types.js';

/** Severity-based score deductions. */
const DEDUCTIONS: Record<AuditIssue['severity'], number> = {
  critical: 25,
  high: 15,
  medium: 5,
  low: 2,
  info: 1,
};

/**
 * Audit an OSS strategy document for safety and quality issues.
 *
 * Returns a score (0-100), a list of issues, and a summary.
 */
export function auditStrategy(doc: Record<string, unknown>): AuditResult {
  const issues: AuditIssue[] = [];

  const rules = asArray(doc.rules);
  const indicators = asArray(doc.indicators);
  const parameters = asRecord(doc.parameters);
  const risk = asRecord(doc.risk);
  const lifecycle = asRecord(doc.lifecycle);

  // --- Safety checks ---
  const hasStopLoss = checkStopLoss(doc, rules, issues);
  const hasTakeProfit = checkTakeProfit(rules, issues);
  const hasMaxDrawdown = checkMaxDrawdown(risk, issues);
  checkPositionSizeBounds(risk, issues);
  const maxLeverage = checkLeverage(risk, issues);
  const hasTrailingStop = detectTrailingStop(rules);

  // --- Quality checks ---
  const expressionComplexity = checkExpressionComplexity(rules, issues);
  checkHardcodedValues(rules, issues);
  checkStatechartDeadlocks(lifecycle, issues);
  checkUnreachableStates(lifecycle, issues);
  checkRuleCount(rules, issues);
  checkUnusedIndicators(indicators, rules, issues);
  checkUnusedParameters(parameters, rules, indicators, issues);
  checkOverlappingConditions(rules, issues);

  // --- Calculate score ---
  let score = 100;
  for (const issue of issues) {
    score -= DEDUCTIONS[issue.severity];
  }
  score = Math.max(0, Math.min(100, score));

  // --- Risk level ---
  const riskLevel = computeRiskLevel(score, issues);

  // --- Estimated max loss ---
  const estimatedMaxLoss = estimateMaxLoss(risk, maxLeverage, hasStopLoss);

  const summary: AuditSummary = {
    hasStopLoss,
    hasTakeProfit,
    hasMaxDrawdown,
    hasTrailingStop,
    maxLeverage,
    riskLevel,
    expressionComplexity,
    ruleCount: rules.length,
    indicatorCount: indicators.length,
    estimatedMaxLoss,
  };

  return { score, issues, summary };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function containsParameterReference(text: string, paramName: string): boolean {
  const needle = `$parameters.${paramName}`;
  let index = text.indexOf(needle);
  while (index !== -1) {
    const next = text[index + needle.length];
    if (!next || !/[A-Za-z0-9_]/.test(next)) return true;
    index = text.indexOf(needle, index + needle.length);
  }
  return false;
}

function deepStringSearch(obj: unknown, predicate: (s: string) => boolean): boolean {
  if (typeof obj === 'string') return predicate(obj);
  if (Array.isArray(obj)) return obj.some((item) => deepStringSearch(item, predicate));
  if (obj !== null && typeof obj === 'object') {
    return Object.values(obj as Record<string, unknown>).some((v) =>
      deepStringSearch(v, predicate),
    );
  }
  return false;
}

function collectStrings(obj: unknown): string[] {
  const strings: string[] = [];
  function walk(v: unknown): void {
    if (typeof v === 'string') {
      strings.push(v);
    } else if (Array.isArray(v)) {
      v.forEach(walk);
    } else if (v !== null && typeof v === 'object') {
      Object.values(v as Record<string, unknown>).forEach(walk);
    }
  }
  walk(obj);
  return strings;
}

/** Estimate the "depth" of a FEEL-like expression by counting nested parens and operators. */
function expressionDepth(expr: string): number {
  let depth = 0;
  let maxDepth = 0;
  for (const ch of expr) {
    if (ch === '(') {
      depth++;
      if (depth > maxDepth) maxDepth = depth;
    } else if (ch === ')') {
      depth--;
    }
  }
  // Also count operators as contributing to complexity
  const operators = (expr.match(/(\band\b|\bor\b|&&|\|\||>=|<=|!=|==|>|<)/gi) || []).length;
  return maxDepth + Math.floor(operators / 2);
}

// ---------------------------------------------------------------------------
// Individual checks
// ---------------------------------------------------------------------------

function checkStopLoss(
  doc: Record<string, unknown>,
  rules: unknown[],
  issues: AuditIssue[],
): boolean {
  // Check in rules for stop_loss action type
  const hasInRules = deepStringSearch(rules, (s) => s === 'stop_loss');
  // Check in risk config
  const risk = asRecord(doc.risk);
  const hasInRisk =
    risk.stop_loss !== undefined ||
    risk.stopLoss !== undefined ||
    deepStringSearch(risk, (s) => s === 'stop_loss');

  const has = hasInRules || hasInRisk;
  if (!has) {
    issues.push({
      code: 'A100',
      severity: 'critical',
      message: 'No stop-loss defined',
      path: 'risk',
      recommendation: 'Add a stop_loss action or define stop_loss in risk configuration',
    });
  }
  return has;
}

function checkTakeProfit(rules: unknown[], issues: AuditIssue[]): boolean {
  const has = deepStringSearch(rules, (s) => s === 'take_profit');
  if (!has) {
    issues.push({
      code: 'A101',
      severity: 'medium',
      message: 'No take-profit defined',
      path: 'rules',
      recommendation: 'Consider adding take_profit actions to lock in gains',
    });
  }
  return has;
}

function checkMaxDrawdown(risk: Record<string, unknown>, issues: AuditIssue[]): boolean {
  const has =
    risk.max_drawdown !== undefined ||
    risk.maxDrawdown !== undefined ||
    deepStringSearch(risk, (s) => s.includes('max_drawdown') || s.includes('maxDrawdown'));

  if (!has) {
    issues.push({
      code: 'A102',
      severity: 'high',
      message: 'No max_drawdown limit defined',
      path: 'risk',
      recommendation: 'Define risk.max_drawdown to limit maximum portfolio drawdown',
    });
  }
  return has;
}

function checkPositionSizeBounds(risk: Record<string, unknown>, issues: AuditIssue[]): void {
  const posSize = risk.position_size ?? risk.positionSize ?? risk.position_sizing;
  if (posSize === undefined) {
    issues.push({
      code: 'A103',
      severity: 'high',
      message: 'No position size bounds defined',
      path: 'risk',
      recommendation:
        'Define position size limits in risk configuration to prevent oversized positions',
    });
  }
}

function checkLeverage(risk: Record<string, unknown>, issues: AuditIssue[]): number {
  const leverage = extractLeverage(risk);

  if (leverage > 10) {
    issues.push({
      code: 'A104',
      severity: 'critical',
      message: `Leverage of ${leverage}x exceeds safe threshold (>10x)`,
      path: 'risk.max_leverage',
      recommendation: 'Reduce leverage to 10x or below',
    });
  } else if (leverage > 5) {
    issues.push({
      code: 'A105',
      severity: 'high',
      message: `Leverage of ${leverage}x is high (>5x)`,
      path: 'risk.max_leverage',
      recommendation: 'Consider reducing leverage to 5x or below for safety',
    });
  }

  return leverage;
}

function extractLeverage(risk: Record<string, unknown>): number {
  const val = risk.max_leverage ?? risk.maxLeverage ?? risk.leverage;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const n = parseFloat(val);
    if (!isNaN(n)) return n;
  }
  return 1; // default: no leverage
}

function detectTrailingStop(rules: unknown[]): boolean {
  return deepStringSearch(rules, (s) => s === 'trailing_stop');
}

function checkExpressionComplexity(rules: unknown[], issues: AuditIssue[]): number {
  const expressions = collectStrings(rules).filter(
    (s) =>
      s.includes('(') ||
      s.includes('>') ||
      s.includes('<') ||
      s.includes('and') ||
      s.includes('or'),
  );

  if (expressions.length === 0) return 0;

  const depths = expressions.map(expressionDepth);
  const avg = depths.reduce((a, b) => a + b, 0) / depths.length;

  if (avg > 8) {
    issues.push({
      code: 'A200',
      severity: 'medium',
      message: `High expression complexity (average depth: ${avg.toFixed(1)})`,
      path: 'rules',
      recommendation: 'Simplify expressions or extract complex logic into separate indicators',
    });
  }

  return Math.round(avg * 10) / 10;
}

function checkHardcodedValues(rules: unknown[], issues: AuditIssue[]): void {
  const expressions = collectStrings(rules);
  // Look for hardcoded numeric thresholds that should be parameters
  const hardcoded = expressions.filter(
    (s) =>
      // Match patterns like "> 70", "< 30", ">= 80" etc. that look like thresholds
      /[><]=?\s*\d+(\.\d+)?/.test(s) && !s.startsWith('$parameters'),
  );

  if (hardcoded.length > 0) {
    issues.push({
      code: 'A201',
      severity: 'low',
      message: `Found ${hardcoded.length} expression(s) with hardcoded values`,
      path: 'rules',
      recommendation:
        'Use $parameters references instead of hardcoded values for better configurability',
    });
  }
}

function checkStatechartDeadlocks(lifecycle: Record<string, unknown>, issues: AuditIssue[]): void {
  if (Object.keys(lifecycle).length === 0) return;

  const states = asRecord(lifecycle.states);
  if (Object.keys(states).length === 0) return;

  // A deadlock is a non-final state with no transitions out
  for (const [name, state] of Object.entries(states)) {
    const stateObj = asRecord(state);
    const transitions = asArray(stateObj.transitions);
    const isFinal =
      stateObj.type === 'final' ||
      stateObj.final === true ||
      name === 'terminated' ||
      name === 'final';

    if (!isFinal && transitions.length === 0 && !stateObj.states) {
      issues.push({
        code: 'A202',
        severity: 'high',
        message: `Potential deadlock: state "${name}" has no outgoing transitions and is not final`,
        path: `lifecycle.states.${name}`,
        recommendation: 'Add transitions or mark as a final state',
      });
    }
  }
}

function checkUnreachableStates(lifecycle: Record<string, unknown>, issues: AuditIssue[]): void {
  if (Object.keys(lifecycle).length === 0) return;

  const states = asRecord(lifecycle.states);
  const stateNames = Object.keys(states);
  if (stateNames.length === 0) return;

  const initial = lifecycle.initial as string | undefined;
  const reachable = new Set<string>();
  if (initial) reachable.add(initial);

  // Collect all transition targets
  for (const state of Object.values(states)) {
    const stateObj = asRecord(state);
    const transitions = asArray(stateObj.transitions);
    for (const t of transitions) {
      const tObj = asRecord(t);
      if (typeof tObj.target === 'string') {
        reachable.add(tObj.target);
      }
    }
  }

  // Check for unreachable states (only if we have an initial state)
  if (initial) {
    for (const name of stateNames) {
      if (!reachable.has(name)) {
        issues.push({
          code: 'A203',
          severity: 'medium',
          message: `State "${name}" appears unreachable`,
          path: `lifecycle.states.${name}`,
          recommendation: 'Add a transition leading to this state or remove it if unused',
        });
      }
    }
  }
}

function checkRuleCount(rules: unknown[], issues: AuditIssue[]): void {
  if (rules.length > 20) {
    issues.push({
      code: 'A204',
      severity: 'info',
      message: `Strategy has ${rules.length} rules (>20)`,
      path: 'rules',
      recommendation: 'Consider splitting into multiple strategies or using composite rules',
    });
  }
}

function checkUnusedIndicators(
  indicators: unknown[],
  rules: unknown[],
  issues: AuditIssue[],
): void {
  const ruleStrings = collectStrings(rules);
  const ruleText = ruleStrings.join(' ');

  for (const ind of indicators) {
    const indObj = asRecord(ind);
    const name = indObj.name as string | undefined;
    const id = indObj.id as string | undefined;
    const identifier = name ?? id;

    if (identifier && !ruleText.includes(identifier)) {
      issues.push({
        code: 'A205',
        severity: 'low',
        message: `Indicator "${identifier}" appears unused in rules`,
        path: `indicators`,
        recommendation: 'Remove unused indicators or add rules that reference them',
      });
    }
  }
}

function checkUnusedParameters(
  parameters: Record<string, unknown>,
  rules: unknown[],
  indicators: unknown[],
  issues: AuditIssue[],
): void {
  const allStrings = [...collectStrings(rules), ...collectStrings(indicators)];
  const allText = allStrings.join(' ');

  for (const paramName of Object.keys(parameters)) {
    // Parameters are referenced as $parameters.paramName
    if (!containsParameterReference(allText, paramName)) {
      issues.push({
        code: 'A206',
        severity: 'low',
        message: `Parameter "${paramName}" appears unused`,
        path: `parameters.${paramName}`,
        recommendation: 'Remove unused parameters or add references to them',
      });
    }
  }
}

function checkOverlappingConditions(rules: unknown[], issues: AuditIssue[]): void {
  // Collect conditions from rules
  const conditions: string[] = [];
  for (const rule of rules) {
    const rObj = asRecord(rule);
    const trigger = asRecord(rObj.trigger);
    const condition = trigger.condition ?? trigger.when ?? rObj.condition ?? rObj.when;
    if (typeof condition === 'string') {
      conditions.push(condition);
    }
  }

  // Simple overlap detection: identical conditions
  const seen = new Map<string, number>();
  for (let i = 0; i < conditions.length; i++) {
    const normalized = conditions[i]!.trim().toLowerCase();
    if (seen.has(normalized)) {
      issues.push({
        code: 'A207',
        severity: 'medium',
        message: `Rules ${seen.get(normalized)! + 1} and ${i + 1} have identical conditions`,
        path: `rules[${i}]`,
        recommendation: 'Merge rules with identical conditions or differentiate their triggers',
      });
    } else {
      seen.set(normalized, i);
    }
  }
}

function computeRiskLevel(
  score: number,
  issues: AuditIssue[],
): 'low' | 'medium' | 'high' | 'critical' {
  const hasCritical = issues.some((i) => i.severity === 'critical');
  if (hasCritical || score < 30) return 'critical';
  if (score < 50) return 'high';
  if (score < 75) return 'medium';
  return 'low';
}

function estimateMaxLoss(
  risk: Record<string, unknown>,
  maxLeverage: number,
  hasStopLoss: boolean,
): string {
  const maxDrawdown = risk.max_drawdown ?? risk.maxDrawdown;
  if (typeof maxDrawdown === 'number') {
    const leveragedLoss = maxDrawdown * maxLeverage;
    return `Up to ${leveragedLoss}% of portfolio (${maxDrawdown}% drawdown x ${maxLeverage}x leverage)`;
  }
  if (typeof maxDrawdown === 'string') {
    return `Drawdown limit: ${maxDrawdown} (x ${maxLeverage}x leverage)`;
  }
  if (!hasStopLoss) {
    return `Unbounded — no stop-loss or max_drawdown defined (${maxLeverage}x leverage)`;
  }
  return `Limited by stop-loss (${maxLeverage}x leverage), but no explicit max_drawdown`;
}
