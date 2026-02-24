/**
 * @module engine
 * Lightweight execution engine for deterministic strategy testing.
 * Implements a simplified version of the OSS 6-phase tick cycle.
 * @packageDocumentation
 */

import type { Bar, TraceEntry } from './types.js';

/** Options for configuring the test engine. */
export interface EngineOptions {
  /** Initial cash balance (default: 10000) */
  initialCash?: number;
  /** Whether to record execution trace for snapshot testing */
  recordTrace?: boolean;
}

/** Result from processing a single bar (tick). */
export interface TickResult {
  /** Trigger IDs that were evaluated */
  triggersEvaluated: string[];
  /** Trigger IDs that actually fired */
  triggersFired: string[];
  /** Actions that were executed */
  actionsTaken: { ruleId: string; type: string }[];
  /** State transition if one occurred */
  stateTransition?: { from: string; to: string };
}

/** Portfolio state representation. */
export interface Portfolio {
  /** Available cash */
  cash: number;
  /** Open positions */
  positions: Map<string, Position>;
  /** Total portfolio value (cash + positions) */
  totalValue: number;
}

/** A single open position. */
export interface Position {
  /** Asset identifier */
  asset: string;
  /** Position direction */
  direction: 'long' | 'short';
  /** Position size in units */
  size: number;
  /** Average entry price */
  entryPrice: number;
  /** Current market price */
  currentPrice: number;
  /** Unrealized profit/loss */
  pnl: number;
  /** Unrealized profit/loss as percentage */
  pnlPercent: number;
}

/** Parsed trigger from an OSS document. */
interface ParsedTrigger {
  id: string;
  type: string;
  config: Record<string, unknown>;
}

/** Parsed rule from an OSS document. */
interface ParsedRule {
  id: string;
  trigger: string;
  condition?: string;
  actions: ParsedAction[];
}

/** Parsed action from an OSS document. */
interface ParsedAction {
  type: string;
  asset?: string;
  amount?: number | string;
  percent?: number;
  price?: number | string;
  level?: number | string;
}

/**
 * Lightweight execution engine that processes an OSS document against bar data.
 * This is NOT a full backtester -- it is a deterministic test runner that
 * implements a simplified version of the 6-phase tick cycle.
 *
 * @example
 * ```ts
 * const engine = new TestEngine(ossDocument, { initialCash: 10000 });
 * const result = engine.tick(bar);
 * const portfolio = engine.getPortfolio();
 * ```
 */
export class TestEngine {
  private readonly document: Record<string, unknown>;
  private readonly initialCash: number;
  private readonly shouldRecordTrace: boolean;

  private cash: number;
  private positions = new Map<string, Position>();
  private closePrices: number[] = [];
  private barIndex = -1;
  private currentBar: Bar | undefined;
  private trace: TraceEntry[] = [];
  private currentState: string | undefined;

  private triggers: ParsedTrigger[] = [];
  private rules: ParsedRule[] = [];
  private primaryAsset = '';

  constructor(document: Record<string, unknown>, options?: EngineOptions) {
    this.document = document;
    this.initialCash = options?.initialCash ?? 10000;
    this.shouldRecordTrace = options?.recordTrace ?? false;
    this.cash = this.initialCash;

    this.parseDocument();
  }

  /**
   * Process a single bar through the 6-phase tick cycle.
   *
   * @param bar - OHLCV bar data to process
   * @returns TickResult with triggers, actions, and state transitions
   */
  tick(bar: Bar): TickResult {
    this.barIndex++;
    this.currentBar = bar;

    // Phase 1: SNAPSHOT
    this.closePrices.push(bar.close);
    this.updatePositionPrices(bar.close);

    // Phase 2: EVALUATE triggers
    const triggersEvaluated: string[] = [];
    const triggersFired: string[] = [];

    for (const trigger of this.triggers) {
      triggersEvaluated.push(trigger.id);
      if (this.evaluateTrigger(trigger, bar)) {
        triggersFired.push(trigger.id);
      }
    }

    // Phase 3: RESOLVE rules (evaluate conditions for fired triggers)
    const conditionsEvaluated: { ruleId: string; result: boolean | null }[] = [];
    const matchedRules: ParsedRule[] = [];

    for (const rule of this.rules) {
      if (triggersFired.includes(rule.trigger)) {
        const condResult = this.evaluateCondition(rule.condition);
        conditionsEvaluated.push({ ruleId: rule.id, result: condResult });
        if (condResult === true) {
          matchedRules.push(rule);
        }
      }
    }

    // Phase 4: EXECUTE actions
    const actionsTaken: { ruleId: string; type: string; asset?: string }[] = [];
    let stateTransition: { from: string; to: string } | undefined;

    for (const rule of matchedRules) {
      for (const action of rule.actions) {
        const result = this.executeAction(action, bar);
        if (result) {
          actionsTaken.push({ ruleId: rule.id, type: action.type, asset: action.asset });
          if (result.stateTransition) {
            stateTransition = result.stateTransition;
          }
        }
      }
    }

    // Check stop-loss and take-profit on all positions
    const slTpActions = this.checkStopLossAndTakeProfit(bar);
    for (const slTp of slTpActions) {
      actionsTaken.push(slTp);
    }

    // Phase 5: UPDATE (positions already updated in snapshot phase)

    // Phase 6: EMIT trace
    if (this.shouldRecordTrace) {
      const portfolioPositions: Record<string, number> = {};
      for (const [asset, pos] of this.positions) {
        portfolioPositions[asset] = pos.direction === 'long' ? pos.size : -pos.size;
      }

      this.trace.push({
        bar: this.barIndex,
        timestamp: bar.timestamp,
        phase: 'emit',
        triggersEvaluated,
        triggersFired,
        conditionsEvaluated,
        actionsTaken,
        stateTransition,
        portfolio: {
          cash: this.cash,
          positions: portfolioPositions,
        },
      });
    }

    return {
      triggersEvaluated,
      triggersFired,
      actionsTaken: actionsTaken.map((a) => ({ ruleId: a.ruleId, type: a.type })),
      stateTransition,
    };
  }

  /**
   * Get the current portfolio state.
   *
   * @returns Current Portfolio with cash, positions, and total value
   */
  getPortfolio(): Portfolio {
    let totalValue = this.cash;
    for (const pos of this.positions.values()) {
      if (pos.direction === 'long') {
        totalValue += pos.size * pos.currentPrice;
      } else {
        // Short P&L: (entryPrice - currentPrice) * size
        totalValue += pos.size * (2 * pos.entryPrice - pos.currentPrice);
      }
    }

    return {
      cash: this.cash,
      positions: new Map(this.positions),
      totalValue,
    };
  }

  /**
   * Get the current lifecycle state (for strategies with state machines).
   *
   * @returns Current state name, or undefined if no lifecycle is defined
   */
  getState(): string | undefined {
    return this.currentState;
  }

  /**
   * Get the full execution trace (requires recordTrace option).
   *
   * @returns Array of TraceEntry objects, one per tick
   */
  getTrace(): TraceEntry[] {
    return [...this.trace];
  }

  /**
   * Reset the engine to its initial state.
   */
  reset(): void {
    this.cash = this.initialCash;
    this.positions = new Map();
    this.closePrices = [];
    this.barIndex = -1;
    this.currentBar = undefined;
    this.trace = [];
    this.currentState = this.getInitialState();
  }

  // ─── Private methods ───

  /**
   * Parse the OSS document into internal trigger and rule representations.
   */
  private parseDocument(): void {
    this.triggers = [];
    this.rules = [];

    // Extract primary asset
    const assets = this.document['assets'] as Record<string, unknown>[] | undefined;
    if (assets && assets.length > 0) {
      const firstAsset = assets[0];
      this.primaryAsset =
        (firstAsset?.['id'] as string) ??
        (firstAsset?.['pair'] as string) ??
        (firstAsset?.['symbol'] as string) ??
        'default';
    }

    const triggerSet = new Set<string>();

    // Parse triggers section (canonical form: record keyed by ID)
    const triggersRaw = this.document['triggers'] as unknown;
    if (Array.isArray(triggersRaw)) {
      for (let i = 0; i < triggersRaw.length; i++) {
        const trigger = triggersRaw[i];
        if (!trigger || typeof trigger !== 'object') continue;
        const t = trigger as Record<string, unknown>;
        const id = (t['id'] as string) ?? `trigger_${i}`;
        const type = (t['type'] as string) ?? 'candle_close';
        if (!triggerSet.has(id)) {
          triggerSet.add(id);
          this.triggers.push({ id, type, config: t });
        }
      }
    } else if (triggersRaw && typeof triggersRaw === 'object') {
      for (const [id, value] of Object.entries(triggersRaw as Record<string, unknown>)) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
        const t = value as Record<string, unknown>;
        const type = (t['type'] as string) ?? 'candle_close';
        if (!triggerSet.has(id)) {
          triggerSet.add(id);
          this.triggers.push({ id, type, config: t });
        }
      }
    }

    // Parse rules
    const rules = this.document['rules'] as Record<string, unknown>[] | undefined;
    if (rules) {
      for (let i = 0; i < rules.length; i++) {
        const rule = rules[i];
        if (!rule) continue;

        const ruleId = (rule['id'] as string) ?? `rule_${i}`;

        // Parse trigger
        const trigger = rule['trigger'] as Record<string, unknown> | string | undefined;
        let triggerId: string;
        if (typeof trigger === 'string') {
          triggerId = trigger;
          // Ensure referenced trigger exists (fallback to candle_close if missing)
          if (!triggerSet.has(triggerId)) {
            triggerSet.add(triggerId);
            this.triggers.push({
              id: triggerId,
              type: 'candle_close',
              config: {},
            });
          }
        } else if (trigger && typeof trigger === 'object') {
          let resolvedTrigger = trigger;
          const ref = trigger['$ref'] as string | undefined;
          if (typeof ref === 'string') {
            const resolved = this.resolveJsonPointer(ref);
            if (resolved && typeof resolved === 'object' && !Array.isArray(resolved)) {
              resolvedTrigger = resolved as Record<string, unknown>;
            }
          }

          triggerId =
            (resolvedTrigger['id'] as string) ??
            (typeof ref === 'string' ? ref.split('/').pop() : undefined) ??
            `trigger_${i}`;
          const triggerType = (resolvedTrigger['type'] as string) ?? 'candle_close';
          if (!triggerSet.has(triggerId)) {
            triggerSet.add(triggerId);
            this.triggers.push({
              id: triggerId,
              type: triggerType,
              config: resolvedTrigger,
            });
          }
        } else {
          triggerId = `trigger_${i}`;
          if (!triggerSet.has(triggerId)) {
            triggerSet.add(triggerId);
            this.triggers.push({
              id: triggerId,
              type: 'candle_close',
              config: {},
            });
          }
        }

        // Parse condition
        const condition = rule['condition'] as string | undefined;

        // Parse actions
        const parsedActions: ParsedAction[] = [];

        const actionObjects = this.collectRuleActionObjects(rule);
        for (const action of actionObjects) {
          parsedActions.push({
            type: (action['type'] as string) ?? 'alert',
            asset: action['asset'] as string | undefined,
            amount: action['amount'] as number | string | undefined,
            percent: action['percent'] as number | undefined,
            price: action['price'] as number | string | undefined,
            level: action['level'] as number | string | undefined,
          });
        }

        this.rules.push({
          id: ruleId,
          trigger: triggerId,
          condition,
          actions: parsedActions,
        });
      }
    }

    // Set initial lifecycle state
    this.currentState = this.getInitialState();
  }

  private resolveJsonPointer(pointer: string): unknown {
    if (!pointer.startsWith('#/')) return undefined;

    const parts = pointer
      .slice(2)
      .split('/')
      .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));

    let current: unknown = this.document;
    for (const part of parts) {
      if (current === null || current === undefined) return undefined;

      if (Array.isArray(current)) {
        const idx = Number(part);
        if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) {
          return undefined;
        }
        current = current[idx];
        continue;
      }

      if (typeof current === 'object') {
        current = (current as Record<string, unknown>)[part];
        continue;
      }

      return undefined;
    }

    return current;
  }

  private collectRuleActionObjects(rule: Record<string, unknown>): Record<string, unknown>[] {
    const list: unknown[] = [];

    const action = rule['action'];
    const actions = rule['actions'];

    // Legacy: actions: Action[] | Action
    if (Array.isArray(actions)) {
      list.push(...actions);
    } else if (actions !== null && actions !== undefined) {
      list.push(actions);
    }

    // Canonical: action: Action | Action[] | string | $ref
    if (Array.isArray(action)) {
      list.push(...action);
    } else if (action !== null && action !== undefined) {
      list.push(action);
    }

    const out: Record<string, unknown>[] = [];
    for (const item of list) {
      out.push(...this.resolveActionEntries(item));
    }
    return out;
  }

  private resolveActionEntries(raw: unknown): Record<string, unknown>[] {
    if (raw === null || raw === undefined) return [];

    // action: "<id>" resolves via components.actions.<id>
    if (typeof raw === 'string') {
      const components = this.document['components'];
      if (components && typeof components === 'object' && !Array.isArray(components)) {
        const actions = (components as Record<string, unknown>)['actions'];
        if (actions && typeof actions === 'object' && !Array.isArray(actions)) {
          const val = (actions as Record<string, unknown>)[raw];
          if (val && typeof val === 'object' && !Array.isArray(val)) {
            return [val as Record<string, unknown>];
          }
        }
      }
      return [];
    }

    if (Array.isArray(raw)) {
      const out: Record<string, unknown>[] = [];
      for (const item of raw) {
        out.push(...this.resolveActionEntries(item));
      }
      return out;
    }

    if (typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      const ref = obj['$ref'];
      if (typeof ref === 'string') {
        const resolved = this.resolveJsonPointer(ref);
        return this.resolveActionEntries(resolved);
      }
      return [obj];
    }

    return [];
  }

  /**
   * Get the initial state from the lifecycle definition, if any.
   */
  private getInitialState(): string | undefined {
    const lifecycle = this.document['lifecycle'] as Record<string, unknown> | undefined;
    if (lifecycle) {
      return (lifecycle['initial'] as string) ?? undefined;
    }
    return undefined;
  }

  /**
   * Evaluate whether a trigger fires for the current bar.
   */
  private evaluateTrigger(trigger: ParsedTrigger, bar: Bar): boolean {
    switch (trigger.type) {
      case 'candle_close':
      case 'schedule':
        // Always fires on each bar
        return true;

      case 'price': {
        const threshold = trigger.config['value'] as number | undefined;
        const operator = (trigger.config['operator'] as string) ?? 'gte';
        if (threshold === undefined) return true;
        return this.compareValues(bar.close, operator, threshold);
      }

      case 'indicator': {
        // For indicator triggers, we just fire and let the condition handle specifics
        return true;
      }

      case 'event':
        // For test purposes, event triggers always fire
        return true;

      case 'composite': {
        // Simplified: fire if any sub-trigger would fire
        return true;
      }

      case 'lifecycle': {
        // Fire if we're in the expected state
        const requiredState = trigger.config['state'] as string | undefined;
        if (requiredState && this.currentState !== requiredState) {
          return false;
        }
        return true;
      }

      default:
        // Unknown trigger types fire by default (let conditions filter)
        return true;
    }
  }

  /**
   * Evaluate a condition expression.
   * Returns true, false, or null (null = insufficient data).
   */
  private evaluateCondition(condition: string | undefined): boolean | null {
    if (!condition) return true;

    try {
      return this.evaluateExpression(condition);
    } catch {
      // If we can't evaluate, return null (insufficient data)
      return null;
    }
  }

  /**
   * Evaluate a simple expression.
   * Supports: comparisons, indicator calls, basic arithmetic, AND/OR.
   */
  private evaluateExpression(expr: string): boolean | null {
    const trimmed = expr.trim();

    // Handle AND
    const andParts = this.splitLogical(trimmed, ' and ');
    if (andParts.length > 1) {
      let hasNull = false;
      for (const part of andParts) {
        const result = this.evaluateExpression(part);
        if (result === false) return false;
        if (result === null) hasNull = true;
      }
      return hasNull ? null : true;
    }

    // Handle OR
    const orParts = this.splitLogical(trimmed, ' or ');
    if (orParts.length > 1) {
      let hasNull = false;
      for (const part of orParts) {
        const result = this.evaluateExpression(part);
        if (result === true) return true;
        if (result === null) hasNull = true;
      }
      return hasNull ? null : false;
    }

    // Handle NOT
    if (trimmed.startsWith('not ')) {
      const inner = this.evaluateExpression(trimmed.slice(4));
      if (inner === null) return null;
      return !inner;
    }

    // Handle crosses_above / crosses_below
    const crossAboveMatch = trimmed.match(/crosses_above\(\s*(.+?)\s*,\s*(.+?)\s*\)/);
    if (crossAboveMatch) {
      const left = this.evaluateNumeric(crossAboveMatch[1]!);
      const right = this.evaluateNumeric(crossAboveMatch[2]!);
      const prevLeft = this.evaluateNumericPrev(crossAboveMatch[1]!);
      const prevRight = this.evaluateNumericPrev(crossAboveMatch[2]!);
      if (left === null || right === null || prevLeft === null || prevRight === null) return null;
      return prevLeft <= prevRight && left > right;
    }

    const crossBelowMatch = trimmed.match(/crosses_below\(\s*(.+?)\s*,\s*(.+?)\s*\)/);
    if (crossBelowMatch) {
      const left = this.evaluateNumeric(crossBelowMatch[1]!);
      const right = this.evaluateNumeric(crossBelowMatch[2]!);
      const prevLeft = this.evaluateNumericPrev(crossBelowMatch[1]!);
      const prevRight = this.evaluateNumericPrev(crossBelowMatch[2]!);
      if (left === null || right === null || prevLeft === null || prevRight === null) return null;
      return prevLeft >= prevRight && left < right;
    }

    // Handle comparisons: >, <, >=, <=, ==, !=
    const compMatch = trimmed.match(/^(.+?)\s*(>=|<=|!=|==|>|<)\s*(.+?)$/);
    if (compMatch) {
      const left = this.evaluateNumeric(compMatch[1]!);
      const right = this.evaluateNumeric(compMatch[3]!);
      if (left === null || right === null) return null;
      return this.compareValues(left, compMatch[2]!, right);
    }

    // Handle boolean-like strings
    if (trimmed === 'true') return true;
    if (trimmed === 'false') return false;

    // Can't evaluate
    return null;
  }

  /**
   * Split an expression by a logical operator, respecting parentheses.
   */
  private splitLogical(expr: string, operator: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let current = '';
    let i = 0;

    while (i < expr.length) {
      if (expr[i] === '(') {
        depth++;
        current += expr[i];
        i++;
      } else if (expr[i] === ')') {
        depth--;
        current += expr[i];
        i++;
      } else if (depth === 0 && expr.substring(i, i + operator.length).toLowerCase() === operator) {
        parts.push(current.trim());
        current = '';
        i += operator.length;
      } else {
        current += expr[i];
        i++;
      }
    }

    if (current.trim()) {
      parts.push(current.trim());
    }

    return parts;
  }

  /**
   * Evaluate a numeric expression (returns a number or null).
   */
  private evaluateNumeric(expr: string): number | null {
    const trimmed = expr.trim();

    // Strip outer parentheses
    if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
      return this.evaluateNumeric(trimmed.slice(1, -1));
    }

    // Plain number
    const num = parseFloat(trimmed);
    if (!isNaN(num) && /^-?\d+(\.\d+)?$/.test(trimmed)) {
      return num;
    }

    // close, open, high, low, volume
    if (trimmed === 'close' && this.currentBar) return this.currentBar.close;
    if (trimmed === 'open' && this.currentBar) return this.currentBar.open;
    if (trimmed === 'high' && this.currentBar) return this.currentBar.high;
    if (trimmed === 'low' && this.currentBar) return this.currentBar.low;
    if (trimmed === 'volume' && this.currentBar) return this.currentBar.volume;

    // close[N] lookback
    const lookbackMatch = trimmed.match(/^close\[(\d+)\]$/);
    if (lookbackMatch) {
      const offset = parseInt(lookbackMatch[1]!, 10);
      const idx = this.closePrices.length - 1 - offset;
      if (idx < 0) return null;
      return this.closePrices[idx] ?? null;
    }

    // SMA(N)
    const smaMatch = trimmed.match(/^sma\((\d+)\)$/i);
    if (smaMatch) {
      const period = parseInt(smaMatch[1]!, 10);
      return this.calculateSma(period);
    }

    // EMA(N)
    const emaMatch = trimmed.match(/^ema\((\d+)\)$/i);
    if (emaMatch) {
      const period = parseInt(emaMatch[1]!, 10);
      return this.calculateEma(period);
    }

    // RSI(N)
    const rsiMatch = trimmed.match(/^rsi\((\d+)\)$/i);
    if (rsiMatch) {
      const period = parseInt(rsiMatch[1]!, 10);
      return this.calculateRsi(period);
    }

    // Arithmetic: addition and subtraction at this level
    const addSubMatch = this.findOperator(trimmed, ['+', '-']);
    if (addSubMatch) {
      const left = this.evaluateNumeric(addSubMatch.left);
      const right = this.evaluateNumeric(addSubMatch.right);
      if (left === null || right === null) return null;
      return addSubMatch.op === '+' ? left + right : left - right;
    }

    // Arithmetic: multiplication and division
    const mulDivMatch = this.findOperator(trimmed, ['*', '/']);
    if (mulDivMatch) {
      const left = this.evaluateNumeric(mulDivMatch.left);
      const right = this.evaluateNumeric(mulDivMatch.right);
      if (left === null || right === null) return null;
      if (mulDivMatch.op === '/' && right === 0) return null;
      return mulDivMatch.op === '*' ? left * right : left / right;
    }

    return null;
  }

  /**
   * Evaluate a numeric expression using previous bar data (for crosses_above/below).
   */
  private evaluateNumericPrev(expr: string): number | null {
    const trimmed = expr.trim();

    // Plain number doesn't change
    const num = parseFloat(trimmed);
    if (!isNaN(num) && /^-?\d+(\.\d+)?$/.test(trimmed)) {
      return num;
    }

    // For close, use previous close
    if (trimmed === 'close') {
      if (this.closePrices.length < 2) return null;
      return this.closePrices[this.closePrices.length - 2] ?? null;
    }

    // SMA(N) with one fewer data point
    const smaMatch = trimmed.match(/^sma\((\d+)\)$/i);
    if (smaMatch) {
      const period = parseInt(smaMatch[1]!, 10);
      return this.calculateSmaPrev(period);
    }

    // EMA(N) with one fewer data point
    const emaMatch = trimmed.match(/^ema\((\d+)\)$/i);
    if (emaMatch) {
      const period = parseInt(emaMatch[1]!, 10);
      return this.calculateEmaPrev(period);
    }

    // RSI(N) with one fewer data point
    const rsiMatch = trimmed.match(/^rsi\((\d+)\)$/i);
    if (rsiMatch) {
      const period = parseInt(rsiMatch[1]!, 10);
      return this.calculateRsiPrev(period);
    }

    // For other expressions, try using the previous close price set
    return null;
  }

  /**
   * Find the rightmost binary arithmetic operator at depth 0.
   */
  private findOperator(
    expr: string,
    operators: string[],
  ): { left: string; op: string; right: string } | null {
    let depth = 0;
    // Search from right to left for left-to-right associativity
    for (let i = expr.length - 1; i >= 0; i--) {
      if (expr[i] === ')') depth++;
      else if (expr[i] === '(') depth--;
      else if (depth === 0 && operators.includes(expr[i]!)) {
        // Don't match negative number at start
        if (i === 0) continue;
        // Don't match if preceded by another operator
        const prevChar = expr[i - 1];
        if (
          prevChar === '*' ||
          prevChar === '/' ||
          prevChar === '+' ||
          prevChar === '-' ||
          prevChar === '(' ||
          prevChar === '>' ||
          prevChar === '<' ||
          prevChar === '=' ||
          prevChar === '!'
        )
          continue;
        return {
          left: expr.substring(0, i).trim(),
          op: expr[i]!,
          right: expr.substring(i + 1).trim(),
        };
      }
    }
    return null;
  }

  /**
   * Compare two numeric values using the given operator.
   */
  private compareValues(left: number, operator: string, right: number): boolean {
    switch (operator) {
      case '>':
      case 'gt':
        return left > right;
      case '<':
      case 'lt':
        return left < right;
      case '>=':
      case 'gte':
        return left >= right;
      case '<=':
      case 'lte':
        return left <= right;
      case '==':
      case 'eq':
        return left === right;
      case '!=':
      case 'neq':
        return left !== right;
      default:
        return false;
    }
  }

  /**
   * Execute an action and return info about what happened.
   */
  private executeAction(
    action: ParsedAction,
    bar: Bar,
  ): { stateTransition?: { from: string; to: string } } | null {
    const asset = action.asset ?? this.primaryAsset;

    switch (action.type) {
      case 'market_buy': {
        const amount = this.resolveAmount(action, bar.close);
        if (amount <= 0) return null;
        const cost = amount * bar.close;
        if (cost > this.cash) return null;

        const existing = this.positions.get(asset);
        if (existing && existing.direction === 'long') {
          // Add to position
          const totalSize = existing.size + amount;
          const avgPrice = (existing.entryPrice * existing.size + bar.close * amount) / totalSize;
          existing.size = totalSize;
          existing.entryPrice = avgPrice;
          existing.currentPrice = bar.close;
          existing.pnl = (bar.close - avgPrice) * totalSize;
          existing.pnlPercent = ((bar.close - avgPrice) / avgPrice) * 100;
        } else {
          // Open new long position
          this.positions.set(asset, {
            asset,
            direction: 'long',
            size: amount,
            entryPrice: bar.close,
            currentPrice: bar.close,
            pnl: 0,
            pnlPercent: 0,
          });
        }
        this.cash -= cost;
        return {};
      }

      case 'market_sell': {
        const amount = this.resolveAmount(action, bar.close);
        if (amount <= 0) return null;

        const existing = this.positions.get(asset);
        if (existing && existing.direction === 'long') {
          // Reduce or close long position
          const sellSize = Math.min(amount, existing.size);
          this.cash += sellSize * bar.close;
          existing.size -= sellSize;
          if (existing.size <= 0) {
            this.positions.delete(asset);
          }
        } else {
          // Open or increase short position
          if (existing && existing.direction === 'short') {
            existing.size += amount;
            existing.currentPrice = bar.close;
          } else {
            this.positions.set(asset, {
              asset,
              direction: 'short',
              size: amount,
              entryPrice: bar.close,
              currentPrice: bar.close,
              pnl: 0,
              pnlPercent: 0,
            });
          }
          this.cash += amount * bar.close;
        }
        return {};
      }

      case 'close_position': {
        const existing = this.positions.get(asset);
        if (!existing) return null;

        if (existing.direction === 'long') {
          this.cash += existing.size * bar.close;
        } else {
          // Close short: pay back at current price
          this.cash -= existing.size * bar.close;
          this.cash += existing.size * existing.entryPrice;
        }
        this.positions.delete(asset);
        return {};
      }

      case 'stop_loss':
      case 'take_profit':
        // These are passive orders, checked in checkStopLossAndTakeProfit
        return {};

      case 'transition': {
        const target = (action as unknown as Record<string, unknown>)['target'] as
          | string
          | undefined;
        if (target && this.currentState) {
          const from = this.currentState;
          this.currentState = target;
          return { stateTransition: { from, to: target } };
        }
        return {};
      }

      case 'alert':
      case 'set_variable':
        // These don't affect portfolio
        return {};

      default:
        return {};
    }
  }

  /**
   * Resolve the amount for a buy/sell action.
   */
  private resolveAmount(action: ParsedAction, price: number): number {
    if (typeof action.amount === 'number') {
      return action.amount;
    }
    if (action.percent !== undefined) {
      // Percent of available cash
      return (this.cash * (action.percent / 100)) / price;
    }
    // Default: use 10% of cash
    return (this.cash * 0.1) / price;
  }

  /**
   * Check stop-loss and take-profit levels for all positions.
   */
  private checkStopLossAndTakeProfit(bar: Bar): { ruleId: string; type: string }[] {
    const actions: { ruleId: string; type: string }[] = [];

    // Look through rules for stop_loss and take_profit actions that have levels
    for (const rule of this.rules) {
      for (const action of rule.actions) {
        if (action.type === 'stop_loss' && action.level !== undefined) {
          const level =
            typeof action.level === 'number'
              ? action.level
              : (this.evaluateNumeric(action.level) ?? 0);

          const asset = action.asset ?? this.primaryAsset;
          const pos = this.positions.get(asset);

          if (pos && pos.direction === 'long' && bar.low <= level) {
            // Stop-loss triggered
            this.cash += pos.size * level;
            this.positions.delete(asset);
            actions.push({ ruleId: rule.id, type: 'stop_loss' });
          } else if (pos && pos.direction === 'short' && bar.high >= level) {
            // Stop-loss triggered for short
            this.cash -= pos.size * level;
            this.cash += pos.size * pos.entryPrice;
            this.positions.delete(asset);
            actions.push({ ruleId: rule.id, type: 'stop_loss' });
          }
        }

        if (action.type === 'take_profit' && action.level !== undefined) {
          const level =
            typeof action.level === 'number'
              ? action.level
              : (this.evaluateNumeric(action.level) ?? 0);

          const asset = action.asset ?? this.primaryAsset;
          const pos = this.positions.get(asset);

          if (pos && pos.direction === 'long' && bar.high >= level) {
            // Take-profit triggered
            this.cash += pos.size * level;
            this.positions.delete(asset);
            actions.push({ ruleId: rule.id, type: 'take_profit' });
          } else if (pos && pos.direction === 'short' && bar.low <= level) {
            // Take-profit triggered for short
            this.cash -= pos.size * level;
            this.cash += pos.size * pos.entryPrice;
            this.positions.delete(asset);
            actions.push({ ruleId: rule.id, type: 'take_profit' });
          }
        }
      }
    }

    return actions;
  }

  /**
   * Update current prices on all positions.
   */
  private updatePositionPrices(price: number): void {
    for (const pos of this.positions.values()) {
      pos.currentPrice = price;
      if (pos.direction === 'long') {
        pos.pnl = (price - pos.entryPrice) * pos.size;
        pos.pnlPercent =
          pos.entryPrice !== 0 ? ((price - pos.entryPrice) / pos.entryPrice) * 100 : 0;
      } else {
        pos.pnl = (pos.entryPrice - price) * pos.size;
        pos.pnlPercent =
          pos.entryPrice !== 0 ? ((pos.entryPrice - price) / pos.entryPrice) * 100 : 0;
      }
    }
  }

  // ─── Built-in indicator calculations ───

  /**
   * Calculate Simple Moving Average.
   *
   * @param period - Number of bars to average
   * @returns SMA value or null if insufficient data
   */
  calculateSma(period: number): number | null {
    if (this.closePrices.length < period) return null;
    const slice = this.closePrices.slice(-period);
    const sum = slice.reduce((acc, v) => acc + v, 0);
    return sum / period;
  }

  /**
   * Calculate SMA using previous bar data (excludes current bar).
   */
  private calculateSmaPrev(period: number): number | null {
    if (this.closePrices.length < period + 1) return null;
    const slice = this.closePrices.slice(-(period + 1), -1);
    const sum = slice.reduce((acc, v) => acc + v, 0);
    return sum / period;
  }

  /**
   * Calculate Exponential Moving Average.
   *
   * @param period - EMA period
   * @returns EMA value or null if insufficient data
   */
  calculateEma(period: number): number | null {
    if (this.closePrices.length < period) return null;
    const multiplier = 2 / (period + 1);

    // Start with SMA of first `period` values
    const initialSlice = this.closePrices.slice(0, period);
    let ema = initialSlice.reduce((acc, v) => acc + v, 0) / period;

    // Apply EMA formula from period onwards
    for (let i = period; i < this.closePrices.length; i++) {
      ema = (this.closePrices[i]! - ema) * multiplier + ema;
    }

    return ema;
  }

  /**
   * Calculate EMA using previous bar data (excludes current bar).
   */
  private calculateEmaPrev(period: number): number | null {
    if (this.closePrices.length < period + 1) return null;
    const prices = this.closePrices.slice(0, -1);
    const multiplier = 2 / (period + 1);

    const initialSlice = prices.slice(0, period);
    let ema = initialSlice.reduce((acc, v) => acc + v, 0) / period;

    for (let i = period; i < prices.length; i++) {
      ema = (prices[i]! - ema) * multiplier + ema;
    }

    return ema;
  }

  /**
   * Calculate Relative Strength Index (simplified Wilder's method).
   *
   * @param period - RSI period (typically 14)
   * @returns RSI value (0-100) or null if insufficient data
   */
  calculateRsi(period: number): number | null {
    // Need at least period + 1 prices to compute period changes
    if (this.closePrices.length < period + 1) return null;

    return this.computeRsi(this.closePrices, period);
  }

  /**
   * Calculate RSI using previous bar data (excludes current bar).
   */
  private calculateRsiPrev(period: number): number | null {
    if (this.closePrices.length < period + 2) return null;
    const prices = this.closePrices.slice(0, -1);
    return this.computeRsi(prices, period);
  }

  /**
   * Internal RSI computation using Wilder's smoothing method.
   */
  private computeRsi(prices: number[], period: number): number | null {
    if (prices.length < period + 1) return null;

    // Calculate price changes
    const changes: number[] = [];
    for (let i = 1; i < prices.length; i++) {
      changes.push(prices[i]! - prices[i - 1]!);
    }

    // Initial average gain and loss (first `period` changes)
    let avgGain = 0;
    let avgLoss = 0;
    for (let i = 0; i < period; i++) {
      const change = changes[i]!;
      if (change > 0) avgGain += change;
      else avgLoss += Math.abs(change);
    }
    avgGain /= period;
    avgLoss /= period;

    // Apply Wilder's smoothing for remaining changes
    for (let i = period; i < changes.length; i++) {
      const change = changes[i]!;
      if (change > 0) {
        avgGain = (avgGain * (period - 1) + change) / period;
        avgLoss = (avgLoss * (period - 1)) / period;
      } else {
        avgGain = (avgGain * (period - 1)) / period;
        avgLoss = (avgLoss * (period - 1) + Math.abs(change)) / period;
      }
    }

    if (avgLoss === 0) return 100;
    const rs = avgGain / avgLoss;
    return 100 - 100 / (1 + rs);
  }
}
