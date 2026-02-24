/**
 * Main runtime engine for executing OSS strategy documents.
 *
 * Implements the 6-phase execution model:
 * SNAPSHOT -> EVALUATE -> RESOLVE -> EXECUTE -> UPDATE -> EMIT
 *
 * @module engine
 */

import type {
  Bar,
  DataFeed,
  PortfolioState,
  RuntimeConfig,
  RuntimeEvent,
  RuntimeState,
  RunResult,
} from './types.js';
import { PaperBroker } from './broker.js';
import type { BrokerConfig } from './broker.js';
import { evaluateExpression, type EvalContext } from './evaluator.js';
import * as ind from './indicators.js';

/** Default runtime configuration. */
const DEFAULTS: Required<RuntimeConfig> = {
  mode: 'paper',
  initialCapital: 10000,
  commission: 0.001,
  slippage: 0,
  maxBarsPerRun: 100000,
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function asArray(value: unknown): unknown[] | undefined {
  if (Array.isArray(value)) return value;
  return undefined;
}

function asString(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  return undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && !Number.isNaN(value)) return value;
  return undefined;
}

/** An action queued for execution during the RESOLVE/EXECUTE phases. */
interface QueuedAction {
  ruleId: string;
  priority: number;
  type: string;
  asset: string;
  params: Record<string, unknown>;
}

/** Event listener function. */
type EventHandler = (event: RuntimeEvent) => void;

/**
 * Reference runtime engine for executing OSS strategy documents.
 *
 * @example
 * ```ts
 * import { Runtime, ArrayDataFeed } from '@oss-schema/runtime';
 * import YAML from 'yaml';
 *
 * const doc = YAML.parse(yamlString);
 * const config = { mode: 'paper', initialCapital: 10000 };
 * const runtime = new Runtime(doc, config);
 *
 * const feed = new ArrayDataFeed(bars);
 * const result = runtime.run(feed);
 * console.log(`Trades: ${result.trades.length}, Final value: ${result.finalPortfolio.totalValue}`);
 * ```
 */
export class Runtime {
  private readonly doc: Record<string, unknown>;
  private readonly config: Required<RuntimeConfig>;
  private readonly broker: PaperBroker;
  private readonly barHistory: Bar[] = [];
  private readonly allEvents: RuntimeEvent[] = [];
  private indicatorCache: Record<string, number | Record<string, number> | null> =
    Object.create(null);
  private previousIndicatorCache: Record<string, number | Record<string, number> | null> =
    Object.create(null);
  private stateVariables: Record<string, unknown> = Object.create(null);
  private lifecycleState: string | undefined;
  private tickCount = 0;
  private readonly eventHandlers = new Map<string, EventHandler[]>();

  /**
   * Create a new Runtime.
   * @param document - Parsed OSS strategy document (YAML/JSON object)
   * @param config - Runtime configuration
   */
  constructor(document: Record<string, unknown>, config: RuntimeConfig) {
    this.doc = document;
    this.config = { ...DEFAULTS, ...config };

    const brokerConfig: BrokerConfig = {
      initialCapital: this.config.initialCapital,
      commission: this.config.commission,
      slippage: this.config.slippage,
    };
    this.broker = new PaperBroker(brokerConfig);

    // Initialize lifecycle state if the document defines one
    const lifecycle = this.doc.lifecycle as Record<string, unknown> | undefined;
    if (lifecycle) {
      this.lifecycleState =
        (lifecycle.initial as string | undefined) ??
        (lifecycle.initial_state as string | undefined);
    }
  }

  /**
   * Run the full strategy against a data feed.
   * @param feed - Data feed providing OHLCV bars
   * @returns Complete run result with trades, events, and final state
   */
  run(feed: DataFeed): RunResult {
    let barsProcessed = 0;
    let bar = feed.nextBar();

    while (bar !== null) {
      if (barsProcessed >= this.config.maxBarsPerRun) {
        break;
      }

      this.tick(bar);
      barsProcessed++;
      bar = feed.nextBar();
    }

    return {
      trades: this.broker.getTrades(),
      events: [...this.allEvents],
      finalPortfolio: this.broker.getPortfolio(),
      finalState: this.getState(),
      barsProcessed,
    };
  }

  /**
   * Process a single tick/bar through the 6-phase execution model.
   * @param bar - The current OHLCV bar
   * @returns Events generated during this tick
   */
  tick(bar: Bar): RuntimeEvent[] {
    const tickEvents: RuntimeEvent[] = [];

    // Phase 1: SNAPSHOT
    this.barHistory.push(bar);
    this.calculateIndicators();
    const brokerEvents = this.broker.tick(bar);
    tickEvents.push(...brokerEvents);

    // Phase 2: EVALUATE
    const firedActions = this.phaseEvaluate(bar);

    // Phase 3: RESOLVE
    const resolvedActions = this.phaseResolve(firedActions);

    // Phase 4: EXECUTE
    const executeEvents = this.phaseExecute(resolvedActions, bar);
    tickEvents.push(...executeEvents);

    // Phase 5: UPDATE
    this.phaseUpdate(bar);

    // Phase 6: EMIT
    const emitEvent: RuntimeEvent = {
      type: 'tick',
      timestamp: bar.timestamp,
      data: {
        tickCount: this.tickCount,
        portfolio: this.broker.getPortfolio().totalValue,
        openPositions: this.broker.getPortfolio().positions.size,
      },
    };
    tickEvents.push(emitEvent);

    this.tickCount++;
    this.allEvents.push(...tickEvents);

    // Notify handlers
    for (const event of tickEvents) {
      this.emitEvent(event);
    }

    return tickEvents;
  }

  /**
   * Get the current portfolio state.
   */
  getPortfolio(): PortfolioState {
    return this.broker.getPortfolio();
  }

  /**
   * Get the current runtime state.
   */
  getState(): RuntimeState {
    return {
      variables: { ...this.stateVariables },
      lifecycleState: this.lifecycleState,
      tickCount: this.tickCount,
    };
  }

  /**
   * Subscribe to runtime events.
   * @param event - Event type (or '*' for all events)
   * @param handler - Callback function
   */
  on(event: string, handler: EventHandler): void {
    const handlers = this.eventHandlers.get(event) ?? [];
    handlers.push(handler);
    this.eventHandlers.set(event, handlers);
  }

  // ===== Private: Phase implementations =====

  /**
   * Phase 2: EVALUATE
   * Check each rule's trigger and condition; collect matching actions.
   */
  private phaseEvaluate(bar: Bar): QueuedAction[] {
    const actions: QueuedAction[] = [];
    const rules = this.getRules();

    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i]! as Record<string, unknown>;
      const ruleId = (rule.id as string | undefined) ?? `rule_${i}`;
      const priority = (rule.priority as number | undefined) ?? i;
      const triggerValue = rule['trigger'];
      const trigger = this.resolveTriggerLike(triggerValue);
      const condition = rule.condition as string | Record<string, unknown> | undefined;

      // If a trigger was provided but cannot be resolved (e.g. string ID not found),
      // skip the rule rather than treating it as unconditional.
      if (triggerValue !== undefined && triggerValue !== null && trigger === undefined) {
        continue;
      }

      // Evaluate trigger
      if (!this.evaluateTrigger(trigger, bar)) continue;

      // Evaluate condition
      const conditionResult = this.evaluateCondition(condition, bar);
      if (conditionResult !== true) continue;

      // Queue actions
      const ruleActions = this.collectRuleActions(rule);
      for (const action of ruleActions) {
        const actionType = asString(action['type']);
        if (!actionType) continue;
        const actionAsset = asString(action['asset']) ?? this.getDefaultAsset();
        actions.push({
          ruleId,
          priority,
          type: actionType,
          asset: actionAsset,
          params: action,
        });
      }
    }

    return actions;
  }

  /**
   * Phase 3: RESOLVE
   * Sort by priority, deduplicate, resolve conflicting buy/sell on same asset.
   */
  private phaseResolve(actions: QueuedAction[]): QueuedAction[] {
    if (actions.length <= 1) return actions;

    // Sort by priority (lower number = higher priority)
    const sorted = [...actions].sort((a, b) => a.priority - b.priority);

    const resolved: QueuedAction[] = [];
    const buyAssets = new Set<string>();
    const sellAssets = new Set<string>();

    for (const action of sorted) {
      if (
        action.type === 'market_buy' ||
        action.type === 'limit_buy' ||
        action.type === 'dca_entry'
      ) {
        buyAssets.add(action.asset);
      }
      if (action.type === 'market_sell' || action.type === 'limit_sell') {
        sellAssets.add(action.asset);
      }
    }

    const conflictAssets = new Set([...buyAssets].filter((a) => sellAssets.has(a)));

    const seen = new Set<string>();
    for (const action of sorted) {
      if (
        conflictAssets.has(action.asset) &&
        ['market_buy', 'market_sell', 'limit_buy', 'limit_sell'].includes(action.type)
      ) {
        continue;
      }

      const key = `${action.type}_${action.asset}`;
      if (seen.has(key)) continue;
      seen.add(key);

      resolved.push(action);
    }

    return resolved;
  }

  /**
   * Phase 4: EXECUTE
   * Execute each resolved action via the broker.
   */
  private phaseExecute(actions: QueuedAction[], bar: Bar): RuntimeEvent[] {
    const events: RuntimeEvent[] = [];

    for (const action of actions) {
      const newEvents = this.executeAction(action, bar);
      events.push(...newEvents);
    }

    return events;
  }

  /**
   * Phase 5: UPDATE
   * Update portfolio mark-to-market, check risk limits.
   */
  private phaseUpdate(bar: Bar): void {
    // Portfolio is updated by broker.tick() and getPortfolio()
    // Check risk limits
    const portfolio = this.broker.getPortfolio();
    const risk = this.doc.risk as Record<string, unknown> | undefined;
    if (risk) {
      const drawdownConfig = risk.drawdown as Record<string, unknown> | undefined;
      if (drawdownConfig) {
        const maxTotal = drawdownConfig.max_total as number | undefined;
        if (maxTotal !== undefined && portfolio.drawdown >= Math.abs(maxTotal)) {
          // Close all positions
          for (const [asset] of [...portfolio.positions]) {
            this.broker.closePosition(asset, bar, 'risk_max_drawdown');
          }
        }
      }
    }
  }

  /**
   * Execute a single action via the broker.
   */
  private executeAction(action: QueuedAction, bar: Bar): RuntimeEvent[] {
    const { type, asset, params, ruleId } = action;
    const events: RuntimeEvent[] = [];

    switch (type) {
      case 'market_buy': {
        const size = this.calculateOrderSize(params, bar);
        if (size > 0) {
          this.broker.marketBuy(asset, size, bar, ruleId);
        }
        break;
      }
      case 'market_sell': {
        const size = this.calculateOrderSize(params, bar);
        if (size > 0) {
          this.broker.marketSell(asset, size, bar, ruleId);
        }
        break;
      }
      case 'limit_buy': {
        const limitPrice = params.price as number | undefined;
        const size = this.calculateOrderSize(params, bar);
        if (limitPrice !== undefined && size > 0) {
          this.broker.limitBuy(asset, size, limitPrice, bar, ruleId);
        }
        break;
      }
      case 'limit_sell': {
        const limitPrice = params.price as number | undefined;
        const size = this.calculateOrderSize(params, bar);
        if (limitPrice !== undefined && size > 0) {
          this.broker.limitSell(asset, size, limitPrice, bar, ruleId);
        }
        break;
      }
      case 'close_position': {
        const trade = this.broker.closePosition(asset, bar, ruleId);
        if (trade) {
          events.push({
            type: 'trade_close',
            timestamp: bar.timestamp,
            data: { trade, reason: ruleId },
          });
        }
        break;
      }
      case 'stop_loss': {
        const slPrice = params.price as number | undefined;
        if (slPrice !== undefined) {
          this.broker.setStopLoss(asset, slPrice);
        }
        break;
      }
      case 'take_profit': {
        const tpPrice = params.price as number | undefined;
        if (tpPrice !== undefined) {
          this.broker.setTakeProfit(asset, tpPrice);
        }
        break;
      }
      case 'trailing_stop': {
        const distance =
          (params.distance as number | undefined) ?? (params.trail_percent as number | undefined);
        if (distance !== undefined) {
          // Convert percentage to fraction if needed
          const distFraction = distance > 1 ? distance / 100 : distance;
          this.broker.setTrailingStop(asset, distFraction, bar.close);
        }
        break;
      }
      case 'cancel_order': {
        const orderId = params.order_id as string | undefined;
        if (orderId) {
          this.broker.cancelOrder(orderId, bar.timestamp);
        }
        break;
      }
      case 'cancel_all_orders': {
        this.broker.cancelAllOrders(bar.timestamp);
        break;
      }
      case 'dca_entry': {
        const size = this.calculateOrderSize(params, bar);
        if (size > 0) {
          this.broker.marketBuy(asset, size, bar, ruleId);
        }
        break;
      }
      case 'scale_in': {
        const size = this.calculateOrderSize(params, bar);
        if (size > 0) {
          this.broker.marketBuy(asset, size, bar, ruleId);
        }
        break;
      }
      case 'scale_out': {
        // Partial close: close a percentage of current position
        const position = this.broker.getPosition(asset);
        if (position) {
          const percent = (params.percent as number | undefined) ?? 50;
          const closeSize = position.size * (percent / 100);
          // We close the full position then re-open the remainder
          // Simplified: just close proportionally
          const trade = this.broker.closePosition(asset, bar, ruleId);
          if (trade) {
            const remainingSize = position.size - closeSize;
            if (remainingSize > 0) {
              // Re-open the remaining portion at market
              if (position.direction === 'long') {
                this.broker.marketBuy(asset, remainingSize, bar, ruleId);
              } else {
                this.broker.marketSell(asset, remainingSize, bar, ruleId);
              }
            }
            events.push({
              type: 'trade_close',
              timestamp: bar.timestamp,
              data: { trade, reason: ruleId },
            });
          }
        }
        break;
      }
      case 'alert': {
        const message = (params.message as string | undefined) ?? 'Alert triggered';
        events.push({
          type: 'alert',
          timestamp: bar.timestamp,
          data: { message, ruleId, asset },
        });
        break;
      }
      case 'set_variable': {
        const varName = params.name as string | undefined;
        const varValue = params.value;
        if (varName !== undefined && varValue !== undefined) {
          this.stateVariables[varName] = varValue;
          events.push({
            type: 'state_change',
            timestamp: bar.timestamp,
            data: { variable: varName, value: varValue },
          });
        }
        break;
      }
      case 'transition': {
        const target = params.target as string | undefined;
        if (target) {
          const prevState = this.lifecycleState;
          this.lifecycleState = target;
          events.push({
            type: 'state_change',
            timestamp: bar.timestamp,
            data: {
              type: 'lifecycle',
              from: prevState,
              to: target,
            },
          });
        }
        break;
      }
      case 'modify_order': {
        // Simplified: no-op in reference runtime
        break;
      }
      case 'rebalance': {
        // Close and re-enter
        this.broker.closePosition(asset, bar, ruleId);
        const size = this.calculateOrderSize(params, bar);
        if (size > 0) {
          this.broker.marketBuy(asset, size, bar, ruleId);
        }
        break;
      }
      default:
        // Unknown action type, emit error
        events.push({
          type: 'error',
          timestamp: bar.timestamp,
          data: { message: `Unknown action type: ${type}`, ruleId },
        });
        break;
    }

    return events;
  }

  // ===== Indicator Calculation =====

  private calculateIndicators(): void {
    this.previousIndicatorCache = this.indicatorCache;
    this.indicatorCache = Object.create(null);

    const indicatorsValue = this.doc['indicators'];
    const indicatorArray = asArray(indicatorsValue) as Record<string, unknown>[] | undefined;
    const indicatorMap = asRecord(indicatorsValue);
    const indicators: Record<string, unknown>[] = indicatorArray ?? [];

    // Schema form: indicators is a map { [id]: { name, params, ... } }
    if (!indicatorArray && indicatorMap) {
      for (const [id, def] of Object.entries(indicatorMap)) {
        const rec = asRecord(def);
        if (!rec) continue;
        indicators.push({ id, ...rec });
      }
    }

    const closes = this.barHistory.map((b) => b.close);

    for (const indicator of indicators) {
      const indId =
        (indicator.id as string | undefined) ?? (indicator.name as string | undefined) ?? '';

      const name = asString(indicator['name']);
      const rawType = asString(indicator['type']) ?? asString(indicator['indicator']);
      const indType = !rawType || rawType === 'standard' ? (name?.toLowerCase() ?? '') : rawType;

      const rawParams = asRecord(indicator['params']) ?? {};
      const indParams: Record<string, number> = {};
      for (const [k, v] of Object.entries(rawParams)) {
        if (typeof v === 'number') {
          indParams[k] = v;
        }
      }

      const result = this.computeIndicator(indType, indParams, closes, this.barHistory);
      this.indicatorCache[indId] = result;

      const paramValues = Object.values(indParams).join('_');
      if (paramValues) {
        this.indicatorCache[`${indType}_${paramValues}`] = result;
      }
      this.indicatorCache[indType] = result;
    }
  }

  private computeIndicator(
    type: string,
    params: Record<string, number>,
    closes: number[],
    bars: Bar[],
  ): number | Record<string, number> | null {
    switch (type) {
      case 'sma':
        return ind.sma(closes, params.period ?? 20);
      case 'ema':
        return ind.ema(closes, params.period ?? 20);
      case 'rsi':
        return ind.rsi(closes, params.period ?? 14);
      case 'macd': {
        const result = ind.macd(
          closes,
          params.fast_period ?? params.fast ?? 12,
          params.slow_period ?? params.slow ?? 26,
          params.signal_period ?? params.signal ?? 9,
        );
        return result
          ? { value: result.value, signal: result.signal, histogram: result.histogram }
          : null;
      }
      case 'bbands': {
        const result = ind.bbands(closes, params.period ?? 20, params.stddev ?? 2);
        return result ? { upper: result.upper, middle: result.middle, lower: result.lower } : null;
      }
      case 'atr':
        return ind.atr(bars, params.period ?? 14);
      case 'volume_sma':
        return ind.volumeSma(bars, params.period ?? 20);
      case 'obv':
        return ind.obv(bars);
      case 'stochastic': {
        const result = ind.stochastic(
          bars,
          params.k_period ?? params.k ?? 14,
          params.d_period ?? params.d ?? 3,
        );
        return result ? { k: result.k, d: result.d } : null;
      }
      case 'adx':
        return ind.adx(bars, params.period ?? 14);
      case 'vwap':
        return ind.vwap(bars);
      default:
        return null;
    }
  }

  // ===== Trigger Evaluation =====

  private evaluateTrigger(triggerValue: unknown, bar: Bar): boolean {
    if (triggerValue === undefined || triggerValue === null) return true;

    const trigger = asRecord(triggerValue);
    if (!trigger) return false;

    const type = asString(trigger['type']);

    switch (type) {
      case 'candle_close':
      case 'schedule':
        return true;
      case 'price': {
        const op = asString(trigger['operator']);
        const thresholdValue = trigger['threshold'] ?? trigger['value'];
        const threshold =
          asNumber(thresholdValue) ??
          (typeof thresholdValue === 'string'
            ? this.evalNumberInContext(thresholdValue, bar)
            : undefined);
        if (threshold === undefined || !op) return false;

        if (op === 'crosses_above' || op === 'crosses_below') {
          const prevClose =
            this.barHistory.length >= 2
              ? this.barHistory[this.barHistory.length - 2]!.close
              : undefined;
          if (prevClose === undefined) return false;

          return op === 'crosses_above'
            ? prevClose < threshold && bar.close >= threshold
            : prevClose > threshold && bar.close <= threshold;
        }

        return this.compareValues(bar.close, op, threshold);
      }
      case 'indicator': {
        const rawIndId = asString(trigger['indicator']);
        const indId = rawIndId?.startsWith('$indicators.')
          ? rawIndId.slice('$indicators.'.length)
          : rawIndId?.startsWith('indicators.')
            ? rawIndId.slice('indicators.'.length)
            : rawIndId;
        const op = asString(trigger['operator']);
        const thresholdValue = trigger['threshold'] ?? trigger['value'];
        const threshold =
          asNumber(thresholdValue) ??
          (typeof thresholdValue === 'string'
            ? this.evalNumberInContext(thresholdValue, bar)
            : undefined);
        if (!indId || threshold === undefined || !op) return false;
        const value = this.indicatorCache[indId];
        if (value === null || value === undefined) return false;
        if (typeof value !== 'number') return false;

        if (op === 'crosses_above' || op === 'crosses_below') {
          const prevValue = this.previousIndicatorCache[indId];
          if (typeof prevValue !== 'number') return false;
          return op === 'crosses_above'
            ? prevValue < threshold && value >= threshold
            : prevValue > threshold && value <= threshold;
        }

        return this.compareValues(value, op, threshold);
      }
      case 'composite': {
        const allOf = asArray(trigger['all_of'])
          ?.map((t) => asRecord(t))
          .filter(Boolean) as Record<string, unknown>[] | undefined;
        const anyOf = asArray(trigger['any_of'])
          ?.map((t) => asRecord(t))
          .filter(Boolean) as Record<string, unknown>[] | undefined;
        if (allOf) {
          return allOf.every((t) => this.evaluateTrigger(t, bar));
        }
        if (anyOf) {
          return anyOf.some((t) => this.evaluateTrigger(t, bar));
        }

        // Schema form: { type: "composite", operator: "all_of" | "any_of", triggers: [...] }
        const operator = asString(trigger['operator']);
        const triggers = asArray(trigger['triggers']);
        if (operator && triggers) {
          const resolved = triggers
            .map((t) => this.resolveTriggerLike(t) ?? asRecord(t))
            .filter(Boolean) as Record<string, unknown>[];

          if (operator === 'all_of') {
            return resolved.every((t) => this.evaluateTrigger(t, bar));
          }
          if (operator === 'any_of') {
            return resolved.some((t) => this.evaluateTrigger(t, bar));
          }
        }

        return false;
      }
      case 'event':
        return false;
      case 'lifecycle':
        return false;
      default:
        return false;
    }
  }

  // ===== Condition Evaluation =====

  private evaluateCondition(
    condition: string | Record<string, unknown> | undefined,
    bar: Bar,
  ): boolean | null {
    if (condition === undefined || condition === null) return true;

    if (typeof condition === 'string') {
      return this.evalExpressionInContext(condition, bar);
    }

    const record = asRecord(condition);
    if (!record) return null;

    if (Object.prototype.hasOwnProperty.call(record, 'all_of')) {
      const conditions = asArray(record['all_of']);
      if (!conditions) return null;

      let hasNull = false;
      for (const c of conditions) {
        const child =
          typeof c === 'string' ? c : (asRecord(c) as Record<string, unknown> | undefined);
        if (child === undefined) {
          hasNull = true;
          continue;
        }
        const result = this.evaluateCondition(child, bar);
        if (result === false) return false;
        if (result === null) hasNull = true;
      }

      return hasNull ? null : true;
    }

    if (Object.prototype.hasOwnProperty.call(record, 'any_of')) {
      const conditions = asArray(record['any_of']);
      if (!conditions) return null;

      let hasNull = false;
      for (const c of conditions) {
        const child =
          typeof c === 'string' ? c : (asRecord(c) as Record<string, unknown> | undefined);
        if (child === undefined) {
          hasNull = true;
          continue;
        }
        const result = this.evaluateCondition(child, bar);
        if (result === true) return true;
        if (result === null) hasNull = true;
      }

      return hasNull ? null : false;
    }

    if (Object.prototype.hasOwnProperty.call(record, 'expression')) {
      const expr = asString(record['expression']);
      if (expr === undefined) return null;
      return this.evalExpressionInContext(expr, bar);
    }

    return true;
  }

  private evalExpressionInContext(expr: string, bar: Bar): boolean | null {
    const portfolio = this.broker.getPortfolio();
    const position = portfolio.positions.values().next().value as
      | { size: number; entryPrice: number; currentPrice: number; direction: string }
      | undefined;

    let pnlPct = 0;
    if (position) {
      if (position.direction === 'long') {
        pnlPct =
          position.entryPrice !== 0
            ? ((position.currentPrice - position.entryPrice) / position.entryPrice) * 100
            : 0;
      } else {
        pnlPct =
          position.entryPrice !== 0
            ? ((position.entryPrice - position.currentPrice) / position.entryPrice) * 100
            : 0;
      }
    }

    const ctx: EvalContext = {
      close: bar.close,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      volume: bar.volume,
      indicators: this.indicatorCache,
      parameters: this.getParameters(),
      position: position
        ? {
            size: position.size,
            pnl_pct: pnlPct,
            entry_price: position.entryPrice,
          }
        : null,
      portfolio: { total_value: portfolio.totalValue },
      bars: this.barHistory,
      barIndex: this.barHistory.length - 1,
      variables: this.stateVariables as Record<string, number | string | boolean>,
    };

    const result = evaluateExpression(expr, ctx);
    if (typeof result === 'boolean') return result;
    if (typeof result === 'number') return result !== 0;
    return null;
  }

  private evalNumberInContext(expr: string, bar: Bar): number | undefined {
    const portfolio = this.broker.getPortfolio();
    const position = portfolio.positions.values().next().value as
      | { size: number; entryPrice: number; currentPrice: number; direction: string }
      | undefined;

    let pnlPct = 0;
    if (position) {
      if (position.direction === 'long') {
        pnlPct =
          position.entryPrice !== 0
            ? ((position.currentPrice - position.entryPrice) / position.entryPrice) * 100
            : 0;
      } else {
        pnlPct =
          position.entryPrice !== 0
            ? ((position.entryPrice - position.currentPrice) / position.entryPrice) * 100
            : 0;
      }
    }

    const ctx: EvalContext = {
      close: bar.close,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      volume: bar.volume,
      indicators: this.indicatorCache,
      parameters: this.getParameters(),
      position: position
        ? {
            size: position.size,
            pnl_pct: pnlPct,
            entry_price: position.entryPrice,
          }
        : null,
      portfolio: { total_value: portfolio.totalValue },
      bars: this.barHistory,
      barIndex: this.barHistory.length - 1,
      variables: this.stateVariables as Record<string, number | string | boolean>,
    };

    const result = evaluateExpression(expr, ctx);
    if (typeof result === 'number') return result;
    return undefined;
  }

  // ===== Helpers =====

  private resolveDocRefValue(ref: string): unknown | undefined {
    if (!ref.startsWith('#/')) return undefined;

    const pointer = ref.slice(2); // Remove '#/'
    const segments = pointer.split('/');
    let current: unknown = this.doc;

    for (const segment of segments) {
      const decodedSegment = segment.replace(/~1/g, '/').replace(/~0/g, '~');
      if (current === null || current === undefined) return undefined;

      if (Array.isArray(current)) {
        const index = Number(decodedSegment);
        if (Number.isNaN(index) || index < 0 || index >= current.length) return undefined;
        current = current[index];
      } else if (typeof current === 'object') {
        const record = current as Record<string, unknown>;
        if (!Object.prototype.hasOwnProperty.call(record, decodedSegment)) return undefined;
        current = record[decodedSegment];
      } else {
        return undefined;
      }
    }

    return current;
  }

  private resolveActionLike(value: unknown): Record<string, unknown> | undefined {
    const actionOrRef = asRecord(value);
    if (!actionOrRef) return undefined;

    const ref = asString(actionOrRef['$ref']);
    const resolved = ref ? this.resolveDocRefValue(ref) : actionOrRef;
    return asRecord(resolved);
  }

  private resolveTriggerLike(value: unknown): Record<string, unknown> | undefined {
    if (typeof value === 'string') {
      const triggers = asRecord(this.doc['triggers']);
      if (triggers && Object.prototype.hasOwnProperty.call(triggers, value)) {
        return asRecord(triggers[value]);
      }
      return undefined;
    }

    const triggerOrRef = asRecord(value);
    if (!triggerOrRef) return undefined;

    const ref = asString(triggerOrRef['$ref']);
    const resolved = ref ? this.resolveDocRefValue(ref) : triggerOrRef;
    return asRecord(resolved);
  }

  private collectRuleActions(rule: Record<string, unknown>): Record<string, unknown>[] {
    const result: Record<string, unknown>[] = [];

    // Legacy field: plural `actions` array
    const legacyActions = asArray(rule['actions']);
    if (legacyActions) {
      for (const a of legacyActions) {
        const action = this.resolveActionLike(a);
        if (action) result.push(action);
      }
    }

    // Canonical schema field: `action` can be a single action, a $ref, or an array of actions/$ref
    const actionValue = rule['action'];
    const actionArray = asArray(actionValue);
    if (actionArray) {
      for (const a of actionArray) {
        const action = this.resolveActionLike(a);
        if (action) result.push(action);
      }
    } else if (actionValue !== undefined) {
      const action = this.resolveActionLike(actionValue);
      if (action) result.push(action);
    }

    return result;
  }

  private compareValues(left: number, op: string, right: number): boolean {
    switch (op) {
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
      case '=':
        return left === right;
      case '!=':
      case 'neq':
        return left !== right;
      default:
        return false;
    }
  }

  private calculateOrderSize(params: Record<string, unknown>, bar: Bar): number {
    const amount = params.amount as Record<string, unknown> | undefined;
    const portfolio = this.broker.getPortfolio();

    if (!amount) {
      return (portfolio.totalValue * 0.1) / bar.close;
    }

    const amountType = amount.type as string | undefined;
    const value = amount.value as number | undefined;

    switch (amountType) {
      case 'fixed_quote':
        return value !== undefined ? value / bar.close : 0;
      case 'fixed_base':
        return value ?? 0;
      case 'percent_of_portfolio':
        return value !== undefined ? (portfolio.totalValue * value) / 100 / bar.close : 0;
      case 'risk_based': {
        const riskPercent = amount.risk_percent as number | undefined;
        const stopDistance = amount.stop_distance as number | undefined;
        if (riskPercent !== undefined && stopDistance !== undefined && stopDistance > 0) {
          const riskAmount = (portfolio.totalValue * riskPercent) / 100;
          return riskAmount / stopDistance;
        }
        return 0;
      }
      case 'all_available': {
        const reserve = (amount.reserve as number | undefined) ?? 0;
        const available = Math.max(0, portfolio.cash - reserve);
        return available / bar.close;
      }
      default:
        if (typeof params.amount === 'number') {
          return (params.amount as number) / bar.close;
        }
        return (portfolio.totalValue * 0.1) / bar.close;
    }
  }

  private getParameters(): Record<string, number | string | boolean> {
    const params = this.doc.parameters as Record<string, Record<string, unknown>> | undefined;
    if (!params) return {};

    const result: Record<string, number | string | boolean> = {};
    for (const [key, param] of Object.entries(params)) {
      const val = param.default ?? param.value;
      if (typeof val === 'number' || typeof val === 'string' || typeof val === 'boolean') {
        result[key] = val;
      }
    }
    return result;
  }

  private getRules(): Record<string, unknown>[] {
    return (this.doc.rules as Record<string, unknown>[] | undefined) ?? [];
  }

  private getDefaultAsset(): string {
    const assets = this.doc.assets as Record<string, unknown>[] | undefined;
    if (assets && assets.length > 0) {
      const asset = assets[0]!;
      const id = asString(asset['id']);
      if (id) return id;
      const symbol = asString(asset['symbol']);
      if (symbol) return symbol;

      const type = asString(asset['type']);
      if (type === 'crypto_pair') {
        const base = asString(asset['base']);
        const quote = asString(asset['quote']);
        if (base && quote) return `${base}/${quote}`;
      }

      return 'default';
    }
    return 'default';
  }

  private emitEvent(event: RuntimeEvent): void {
    const handlers = this.eventHandlers.get(event.type) ?? [];
    for (const handler of handlers) {
      handler(event);
    }
    const allHandlers = this.eventHandlers.get('*') ?? [];
    for (const handler of allHandlers) {
      handler(event);
    }
  }
}
