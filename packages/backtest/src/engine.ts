import type {
  Bar,
  Position,
  Portfolio,
  Trade,
  EquityPoint,
  BacktestOptions,
  BacktestResult,
  TickTrace,
  PendingOrder,
} from './types.js';
import { evaluateExpression, type EvalContext } from './expression-eval.js';
import * as ind from './indicators.js';
import { calculateMetrics } from './metrics.js';

/** Default backtest options */
const DEFAULT_OPTIONS: Required<BacktestOptions> = {
  initialCapital: 10000,
  commission: 0.1,
  slippage: 0.05,
  recordTrace: false,
};

/** An action queued for execution during the RESOLVE/EXECUTE phases */
interface QueuedAction {
  ruleId: string;
  type: string;
  asset: string;
  params: Record<string, unknown>;
}

/**
 * Reference backtesting engine for OSS strategies.
 *
 * Implements the 6-phase tick cycle:
 * SNAPSHOT -> EVALUATE -> RESOLVE -> EXECUTE -> UPDATE -> EMIT
 *
 * @example
 * ```ts
 * const engine = new BacktestEngine(strategyDocument, { initialCapital: 10000 });
 * const result = engine.run(historicalBars);
 * console.log(result.metrics.totalReturn);
 * ```
 */
export class BacktestEngine {
  private readonly doc: Record<string, unknown>;
  private readonly options: Required<BacktestOptions>;
  private portfolio: Portfolio;
  private trades: Trade[] = [];
  private equityCurve: EquityPoint[] = [];
  private traceLog: TickTrace[] = [];
  private pendingOrders: PendingOrder[] = [];
  private stateVariables: Record<string, number | string | boolean> = Object.create(null);
  private tradeIdCounter = 0;
  private bars: Bar[] = [];
  private currentBarIndex = 0;
  private indicatorCache: Record<string, number | Record<string, number> | null> =
    Object.create(null);
  private previousIndicatorCache: Record<string, number | Record<string, number> | null> =
    Object.create(null);
  private barsWithPosition = 0;
  private tradingPaused = false;
  private tradingStopped = false;
  private entryBarMap = new Map<string, number>();

  /**
   * Create a new backtest engine.
   * @param document - The parsed OSS strategy document
   * @param options - Backtest configuration options
   */
  constructor(document: Record<string, unknown>, options?: BacktestOptions) {
    this.doc = document;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.portfolio = {
      cash: this.options.initialCapital,
      positions: new Map(),
      totalValue: this.options.initialCapital,
      peakValue: this.options.initialCapital,
      drawdown: 0,
      maxDrawdown: 0,
    };
  }

  /**
   * Run a backtest against historical bar data.
   * @param bars - Array of OHLCV bars in chronological order
   * @returns Backtest result with metrics, trades, and equity curve
   */
  run(bars: Bar[]): BacktestResult {
    if (bars.length === 0) {
      return this.buildResult(bars);
    }

    this.bars = bars;

    for (let i = 0; i < bars.length; i++) {
      if (this.tradingStopped) break;

      this.currentBarIndex = i;
      const bar = bars[i]!;

      // Reset daily pause at each bar (simplified: each bar = new period)
      // In a real implementation, would check date boundaries
      this.tradingPaused = false;

      this.phaseSnapshot(bar, i);
      const actions = this.phaseEvaluate(bar);
      const resolvedActions = this.phaseResolve(actions);
      this.phaseExecute(resolvedActions, bar, i);
      this.phaseUpdate(bar, i);
      this.phaseEmit(bar, i, actions, resolvedActions);
    }

    return this.buildResult(bars);
  }

  /**
   * Get the tick trace (if recordTrace was enabled in options).
   * @returns Array of tick trace entries
   */
  getTrace(): TickTrace[] {
    return this.traceLog;
  }

  /**
   * Phase 1: SNAPSHOT
   * Record current bar, calculate indicators, snapshot portfolio state.
   */
  private phaseSnapshot(bar: Bar, barIndex: number): void {
    // Calculate all declared indicators
    this.calculateIndicators(barIndex);

    // Check pending stop/take-profit orders against current bar
    this.checkPendingOrders(bar, barIndex);
  }

  /**
   * Phase 2: EVALUATE
   * Evaluate triggers and conditions for all rules, queue matching actions.
   */
  private phaseEvaluate(bar: Bar): QueuedAction[] {
    const actions: QueuedAction[] = [];
    const rules = this.getRules();

    for (const rule of rules) {
      const ruleId =
        ((rule as Record<string, unknown>).id as string | undefined) ??
        `rule_${rules.indexOf(rule)}`;
      const trigger = this.resolveRuleTrigger((rule as Record<string, unknown>).trigger);
      const condition = (rule as Record<string, unknown>).condition as
        | string
        | Record<string, unknown>
        | undefined;
      const ruleActions = this.collectRuleActions(rule as Record<string, unknown>);

      // Evaluate trigger
      const triggerFired = this.evaluateTrigger(trigger, bar);
      if (!triggerFired) continue;

      // Evaluate condition
      const conditionMet = this.evaluateCondition(condition, bar);
      if (conditionMet !== true) continue;

      // Queue actions
      for (const action of ruleActions) {
        const actionType = action.type as string;
        const actionAsset = (action.asset as string) ?? this.getDefaultAsset();
        actions.push({
          ruleId,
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
   * Deduplicate and resolve conflicting actions.
   */
  private phaseResolve(actions: QueuedAction[]): QueuedAction[] {
    if (actions.length <= 1) return actions;

    const resolved: QueuedAction[] = [];
    const buyAssets = new Set<string>();
    const sellAssets = new Set<string>();

    // First pass: identify conflicts
    for (const action of actions) {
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

    // Second pass: filter out conflicting pairs
    const conflictAssets = new Set([...buyAssets].filter((a) => sellAssets.has(a)));

    const seen = new Set<string>();
    for (const action of actions) {
      // Skip conflicting buy+sell on same asset
      if (
        conflictAssets.has(action.asset) &&
        (action.type === 'market_buy' ||
          action.type === 'market_sell' ||
          action.type === 'limit_buy' ||
          action.type === 'limit_sell')
      ) {
        continue;
      }

      // Deduplicate
      const key = `${action.type}_${action.asset}`;
      if (seen.has(key)) continue;
      seen.add(key);

      resolved.push(action);
    }

    return resolved;
  }

  /**
   * Phase 4: EXECUTE
   * Execute queued actions, update portfolio and positions.
   */
  private phaseExecute(actions: QueuedAction[], bar: Bar, barIndex: number): void {
    if (this.tradingPaused || this.tradingStopped) return;

    for (const action of actions) {
      this.executeAction(action, bar, barIndex);
    }
  }

  /**
   * Phase 5: UPDATE
   * Update portfolio value, mark-to-market positions, check risk limits.
   */
  private phaseUpdate(bar: Bar, _barIndex: number): void {
    // Mark-to-market all positions
    let positionValue = 0;
    for (const [, pos] of this.portfolio.positions) {
      pos.currentPrice = bar.close;
      if (pos.direction === 'long') {
        pos.unrealizedPnl = (bar.close - pos.entryPrice) * pos.size;
        pos.unrealizedPnlPercent =
          pos.entryPrice !== 0 ? ((bar.close - pos.entryPrice) / pos.entryPrice) * 100 : 0;
        positionValue += pos.size * bar.close;
      } else {
        pos.unrealizedPnl = (pos.entryPrice - bar.close) * pos.size;
        pos.unrealizedPnlPercent =
          pos.entryPrice !== 0 ? ((pos.entryPrice - bar.close) / pos.entryPrice) * 100 : 0;
        positionValue += pos.size * pos.entryPrice + pos.unrealizedPnl;
      }
    }

    // Update portfolio totals
    this.portfolio.totalValue = this.portfolio.cash + positionValue;

    // Track exposure
    if (this.portfolio.positions.size > 0) {
      this.barsWithPosition++;
    }

    // Update peak and drawdown
    if (this.portfolio.totalValue > this.portfolio.peakValue) {
      this.portfolio.peakValue = this.portfolio.totalValue;
    }

    if (this.portfolio.peakValue > 0) {
      this.portfolio.drawdown =
        ((this.portfolio.totalValue - this.portfolio.peakValue) / this.portfolio.peakValue) * 100;
    }

    if (this.portfolio.drawdown < this.portfolio.maxDrawdown) {
      this.portfolio.maxDrawdown = this.portfolio.drawdown;
    }

    // Check risk limits
    this.checkRiskLimits(bar);
  }

  /**
   * Phase 6: EMIT
   * Record equity curve point and tick trace.
   */
  private phaseEmit(
    bar: Bar,
    barIndex: number,
    _evaluatedActions: QueuedAction[],
    executedActions: QueuedAction[],
  ): void {
    // Equity curve
    let posValue = 0;
    for (const [, pos] of this.portfolio.positions) {
      if (pos.direction === 'long') {
        posValue += pos.size * pos.currentPrice;
      } else {
        posValue += pos.size * pos.entryPrice + pos.unrealizedPnl;
      }
    }

    this.equityCurve.push({
      timestamp: bar.timestamp,
      bar: barIndex,
      portfolioValue: this.portfolio.totalValue,
      cash: this.portfolio.cash,
      positionValue: posValue,
      drawdown: this.portfolio.drawdown,
    });

    // Tick trace
    if (this.options.recordTrace) {
      this.traceLog.push({
        tickId: barIndex,
        bar: barIndex,
        timestamp: bar.timestamp,
        phase: 'complete',
        triggersEvaluated: this.getRules().map(
          (r, i) => ((r as Record<string, unknown>).id as string | undefined) ?? `rule_${i}`,
        ),
        triggersFired: executedActions.map((a) => a.ruleId),
        rulesEvaluated: this.getRules().map(
          (r, i) => ((r as Record<string, unknown>).id as string | undefined) ?? `rule_${i}`,
        ),
        actionsTaken: executedActions.map((a) => ({
          ruleId: a.ruleId,
          type: a.type,
          asset: a.asset,
          amount: a.params.amount as number | undefined,
        })),
        portfolioValue: this.portfolio.totalValue,
      });
    }
  }

  /**
   * Execute a single action.
   */
  private executeAction(action: QueuedAction, bar: Bar, barIndex: number): void {
    const { type, asset, params, ruleId } = action;

    switch (type) {
      case 'market_buy':
        this.executeMarketBuy(asset, params, bar, barIndex, ruleId);
        break;
      case 'market_sell':
        this.executeMarketSell(asset, params, bar, barIndex, ruleId);
        break;
      case 'close_position':
        this.executeClosePosition(asset, bar, barIndex, ruleId);
        break;
      case 'stop_loss':
        this.addPendingOrder('stop_loss', asset, params, ruleId);
        break;
      case 'take_profit':
        this.addPendingOrder('take_profit', asset, params, ruleId);
        break;
      case 'trailing_stop':
        this.addTrailingStop(asset, params, bar, ruleId);
        break;
      case 'dca_entry':
        this.executeDcaEntry(asset, params, bar, barIndex, ruleId);
        break;
      case 'limit_buy':
        this.executeLimitOrder('limit_buy', asset, params, bar, barIndex, ruleId);
        break;
      case 'limit_sell':
        this.executeLimitOrder('limit_sell', asset, params, bar, barIndex, ruleId);
        break;
      case 'alert':
        // No execution effect; logged in trace
        break;
      case 'set_variable': {
        const varName = params.name as string | undefined;
        const varValue = params.value as number | string | boolean | undefined;
        if (varName !== undefined && varValue !== undefined) {
          this.stateVariables[varName] = varValue;
        }
        break;
      }
      case 'cancel_order':
      case 'cancel_all_orders':
        this.pendingOrders =
          type === 'cancel_all_orders'
            ? []
            : this.pendingOrders.filter(
                (o) => o.asset !== asset || o.type !== (params.order_type as string),
              );
        break;
      case 'modify_order':
        // Simplified: update price of matching pending order
        for (const order of this.pendingOrders) {
          if (order.asset === asset) {
            if (params.price !== undefined) {
              order.price = params.price as number;
            }
          }
        }
        break;
      case 'scale_in':
        // Same as market_buy for simplicity
        this.executeMarketBuy(asset, params, bar, barIndex, ruleId);
        break;
      case 'scale_out':
        // Partial close
        this.executePartialClose(asset, params, bar, barIndex, ruleId);
        break;
      case 'rebalance':
        // Simplified: close and re-enter
        this.executeClosePosition(asset, bar, barIndex, ruleId);
        this.executeMarketBuy(asset, params, bar, barIndex, ruleId);
        break;
      case 'transition':
        // Statechart transitions are not simulated in backtest
        break;
      default:
        // Unknown action type, skip
        break;
    }
  }

  /**
   * Execute a market buy order.
   */
  private executeMarketBuy(
    asset: string,
    params: Record<string, unknown>,
    bar: Bar,
    barIndex: number,
    _ruleId: string,
  ): void {
    // Check max open positions
    const maxPositions = this.getMaxOpenPositions();
    if (maxPositions !== null && this.portfolio.positions.size >= maxPositions) {
      return;
    }

    const size = this.calculateOrderSize(params, bar);
    if (size <= 0) return;

    // Apply slippage (buy at higher price)
    const executionPrice = bar.close * (1 + this.options.slippage / 100);
    const cost = size * executionPrice;
    const commission = cost * (this.options.commission / 100);
    const totalCost = cost + commission;

    if (totalCost > this.portfolio.cash) {
      // Reduce size to fit available cash
      const adjustedCost = this.portfolio.cash / (1 + this.options.commission / 100);
      const adjustedSize = adjustedCost / executionPrice;
      if (adjustedSize <= 0) return;
      return this.openOrAddPosition(asset, 'long', adjustedSize, executionPrice, bar, barIndex);
    }

    this.openOrAddPosition(asset, 'long', size, executionPrice, bar, barIndex);
  }

  /**
   * Execute a market sell order (open short).
   */
  private executeMarketSell(
    asset: string,
    params: Record<string, unknown>,
    bar: Bar,
    barIndex: number,
    _ruleId: string,
  ): void {
    const maxPositions = this.getMaxOpenPositions();
    if (maxPositions !== null && this.portfolio.positions.size >= maxPositions) {
      return;
    }

    const size = this.calculateOrderSize(params, bar);
    if (size <= 0) return;

    const executionPrice = bar.close * (1 - this.options.slippage / 100);

    this.openOrAddPosition(asset, 'short', size, executionPrice, bar, barIndex);
  }

  /**
   * Open a new position or add to an existing one.
   */
  private openOrAddPosition(
    asset: string,
    direction: 'long' | 'short',
    size: number,
    executionPrice: number,
    bar: Bar,
    barIndex: number,
  ): void {
    // Check per-trade max size
    const maxSize = this.getMaxTradeSize();
    const effectiveSize = maxSize !== null ? Math.min(size, maxSize) : size;
    if (effectiveSize <= 0) return;

    const cost = effectiveSize * executionPrice;
    const commission = cost * (this.options.commission / 100);

    const existing = this.portfolio.positions.get(asset);
    if (existing && existing.direction === direction) {
      // Average into existing position
      const totalSize = existing.size + effectiveSize;
      const totalCost = existing.entryPrice * existing.size + executionPrice * effectiveSize;
      existing.entryPrice = totalCost / totalSize;
      existing.size = totalSize;
      this.portfolio.cash -= cost + commission;
    } else if (existing && existing.direction !== direction) {
      // Close existing position first, then open new one
      this.closePosition(asset, bar, barIndex, 'reversal');
      this.portfolio.positions.set(asset, {
        asset,
        direction,
        size: effectiveSize,
        entryPrice: executionPrice,
        entryTimestamp: bar.timestamp,
        currentPrice: bar.close,
        unrealizedPnl: 0,
        unrealizedPnlPercent: 0,
      });
      this.entryBarMap.set(asset, barIndex);
      this.portfolio.cash -= cost + commission;
    } else {
      // New position
      this.portfolio.positions.set(asset, {
        asset,
        direction,
        size: effectiveSize,
        entryPrice: executionPrice,
        entryTimestamp: bar.timestamp,
        currentPrice: bar.close,
        unrealizedPnl: 0,
        unrealizedPnlPercent: 0,
      });
      this.entryBarMap.set(asset, barIndex);
      this.portfolio.cash -= cost + commission;
    }
  }

  /**
   * Execute close_position action.
   */
  private executeClosePosition(asset: string, bar: Bar, barIndex: number, ruleId: string): void {
    this.closePosition(asset, bar, barIndex, ruleId);
  }

  /**
   * Close a position and record the trade.
   */
  private closePosition(asset: string, bar: Bar, barIndex: number, ruleId: string): void {
    const position = this.portfolio.positions.get(asset);
    if (!position) return;

    const exitPrice =
      position.direction === 'long'
        ? bar.close * (1 - this.options.slippage / 100)
        : bar.close * (1 + this.options.slippage / 100);

    let pnl: number;
    if (position.direction === 'long') {
      pnl = (exitPrice - position.entryPrice) * position.size;
    } else {
      pnl = (position.entryPrice - exitPrice) * position.size;
    }

    const exitCost = position.size * exitPrice;
    const commission = exitCost * (this.options.commission / 100);
    pnl -= commission;

    const pnlPercent =
      position.entryPrice !== 0 ? (pnl / (position.entryPrice * position.size)) * 100 : 0;

    const entryBar = this.entryBarMap.get(asset) ?? 0;

    this.trades.push({
      id: ++this.tradeIdCounter,
      asset,
      direction: position.direction,
      entryPrice: position.entryPrice,
      entryTimestamp: position.entryTimestamp,
      exitPrice,
      exitTimestamp: bar.timestamp,
      size: position.size,
      pnl,
      pnlPercent,
      holdingBars: barIndex - entryBar,
      ruleId,
    });

    // Return proceeds to cash
    if (position.direction === 'long') {
      this.portfolio.cash += exitPrice * position.size - commission;
    } else {
      // For shorts, we get back the entry cost plus/minus PnL
      this.portfolio.cash += position.entryPrice * position.size + pnl;
    }

    this.portfolio.positions.delete(asset);
    this.entryBarMap.delete(asset);

    // Remove pending orders for this asset
    this.pendingOrders = this.pendingOrders.filter((o) => o.asset !== asset);
  }

  /**
   * Execute a partial close (scale_out).
   */
  private executePartialClose(
    asset: string,
    params: Record<string, unknown>,
    bar: Bar,
    barIndex: number,
    ruleId: string,
  ): void {
    const position = this.portfolio.positions.get(asset);
    if (!position) return;

    const percent = (params.percent as number | undefined) ?? 50;
    const closeSize = position.size * (percent / 100);

    const exitPrice =
      position.direction === 'long'
        ? bar.close * (1 - this.options.slippage / 100)
        : bar.close * (1 + this.options.slippage / 100);

    let pnl: number;
    if (position.direction === 'long') {
      pnl = (exitPrice - position.entryPrice) * closeSize;
    } else {
      pnl = (position.entryPrice - exitPrice) * closeSize;
    }

    const commission = closeSize * exitPrice * (this.options.commission / 100);
    pnl -= commission;

    const pnlPercent =
      position.entryPrice !== 0 ? (pnl / (position.entryPrice * closeSize)) * 100 : 0;

    const entryBar = this.entryBarMap.get(asset) ?? 0;

    this.trades.push({
      id: ++this.tradeIdCounter,
      asset,
      direction: position.direction,
      entryPrice: position.entryPrice,
      entryTimestamp: position.entryTimestamp,
      exitPrice,
      exitTimestamp: bar.timestamp,
      size: closeSize,
      pnl,
      pnlPercent,
      holdingBars: barIndex - entryBar,
      ruleId,
    });

    // Update position
    position.size -= closeSize;

    if (position.direction === 'long') {
      this.portfolio.cash += exitPrice * closeSize - commission;
    } else {
      this.portfolio.cash += position.entryPrice * closeSize + pnl;
    }

    // If position fully closed, remove it
    if (position.size <= 0.0001) {
      this.portfolio.positions.delete(asset);
      this.entryBarMap.delete(asset);
    }
  }

  /**
   * Add a pending stop-loss or take-profit order.
   */
  private addPendingOrder(
    type: 'stop_loss' | 'take_profit',
    asset: string,
    params: Record<string, unknown>,
    ruleId: string,
  ): void {
    const price = params.price as number | undefined;
    if (price === undefined) return;

    // Remove existing order of same type for this asset
    this.pendingOrders = this.pendingOrders.filter((o) => !(o.asset === asset && o.type === type));

    this.pendingOrders.push({ type, asset, price, ruleId });
  }

  /**
   * Add a trailing stop order.
   */
  private addTrailingStop(
    asset: string,
    params: Record<string, unknown>,
    bar: Bar,
    ruleId: string,
  ): void {
    const distance =
      (params.distance as number | undefined) ?? (params.trail_percent as number | undefined);
    if (distance === undefined) return;

    // Remove existing trailing stop for this asset
    this.pendingOrders = this.pendingOrders.filter(
      (o) => !(o.asset === asset && o.type === 'trailing_stop'),
    );

    this.pendingOrders.push({
      type: 'trailing_stop',
      asset,
      price: bar.close * (1 - distance / 100),
      trailDistance: distance,
      peakPrice: bar.close,
      ruleId,
    });
  }

  /**
   * Check and execute pending orders (stop-loss, take-profit, trailing stop).
   */
  private checkPendingOrders(bar: Bar, barIndex: number): void {
    const toExecute: PendingOrder[] = [];

    for (const order of this.pendingOrders) {
      const position = this.portfolio.positions.get(order.asset);
      if (!position) continue;

      if (order.type === 'stop_loss') {
        if (position.direction === 'long' && bar.low <= order.price) {
          toExecute.push(order);
        } else if (position.direction === 'short' && bar.high >= order.price) {
          toExecute.push(order);
        }
      } else if (order.type === 'take_profit') {
        if (position.direction === 'long' && bar.high >= order.price) {
          toExecute.push(order);
        } else if (position.direction === 'short' && bar.low <= order.price) {
          toExecute.push(order);
        }
      } else if (order.type === 'trailing_stop') {
        // Update trailing stop
        if (position.direction === 'long') {
          if (bar.high > (order.peakPrice ?? 0)) {
            order.peakPrice = bar.high;
            order.price = bar.high * (1 - (order.trailDistance ?? 0) / 100);
          }
          if (bar.low <= order.price) {
            toExecute.push(order);
          }
        } else {
          if (bar.low < (order.peakPrice ?? Infinity)) {
            order.peakPrice = bar.low;
            order.price = bar.low * (1 + (order.trailDistance ?? 0) / 100);
          }
          if (bar.high >= order.price) {
            toExecute.push(order);
          }
        }
      }
    }

    for (const order of toExecute) {
      this.closePosition(order.asset, bar, barIndex, order.ruleId);
    }
  }

  /**
   * Execute a limit order if the bar's range includes the limit price.
   */
  private executeLimitOrder(
    type: 'limit_buy' | 'limit_sell',
    asset: string,
    params: Record<string, unknown>,
    bar: Bar,
    barIndex: number,
    ruleId: string,
  ): void {
    const limitPrice = params.price as number | undefined;
    if (limitPrice === undefined) return;

    // Check if bar's range includes the limit price
    if (limitPrice >= bar.low && limitPrice <= bar.high) {
      if (type === 'limit_buy') {
        this.executeMarketBuy(
          asset,
          { ...params, _executionPrice: limitPrice },
          bar,
          barIndex,
          ruleId,
        );
      } else {
        this.executeMarketSell(
          asset,
          { ...params, _executionPrice: limitPrice },
          bar,
          barIndex,
          ruleId,
        );
      }
    } else {
      // Add as pending order for future bars
      this.pendingOrders.push({
        type,
        asset,
        price: limitPrice,
        ruleId,
      });
    }
  }

  /**
   * Execute a DCA entry (dollar-cost averaging into a position).
   */
  private executeDcaEntry(
    asset: string,
    params: Record<string, unknown>,
    bar: Bar,
    barIndex: number,
    _ruleId: string,
  ): void {
    this.executeMarketBuy(asset, params, bar, barIndex, _ruleId);
  }

  /**
   * Calculate order size based on amount specification.
   */
  private calculateOrderSize(params: Record<string, unknown>, bar: Bar): number {
    const amount = params.amount as Record<string, unknown> | undefined;
    if (!amount) {
      // Default: use 10% of portfolio
      return (this.portfolio.totalValue * 0.1) / bar.close;
    }

    const amountType = amount.type as string | undefined;
    const value = amount.value as number | undefined;

    switch (amountType) {
      case 'fixed_quote':
        return value !== undefined ? value / bar.close : 0;
      case 'fixed_base':
        return value ?? 0;
      case 'percent_of_portfolio':
        return value !== undefined ? (this.portfolio.totalValue * value) / 100 / bar.close : 0;
      case 'risk_based': {
        const riskPercent = amount.risk_percent as number | undefined;
        let stopDistance =
          (amount.stop_distance as number | undefined) ??
          (amount.stop_loss_distance as number | undefined);

        // Support stop_loss_distance: "auto" (approximate as 1% move)
        if (stopDistance === undefined) {
          const raw = amount.stop_loss_distance as string | undefined;
          if (raw === 'auto') {
            stopDistance = bar.close * 0.01;
          }
        }
        if (riskPercent !== undefined && stopDistance !== undefined && stopDistance > 0) {
          const riskAmount = (this.portfolio.totalValue * riskPercent) / 100;
          return riskAmount / stopDistance;
        }
        return 0;
      }
      case 'all_available': {
        const reserve = (amount.reserve as number | undefined) ?? 0;
        const available = Math.max(0, this.portfolio.cash - reserve);
        return available / bar.close;
      }
      default:
        // If amount is a plain number, treat as fixed_quote
        if (typeof params.amount === 'number') {
          return (params.amount as number) / bar.close;
        }
        return (this.portfolio.totalValue * 0.1) / bar.close;
    }
  }

  /**
   * Calculate all declared indicators for the current bar.
   */
  private calculateIndicators(barIndex: number): void {
    this.previousIndicatorCache = this.indicatorCache;
    this.indicatorCache = Object.create(null);

    const indicatorsRaw = this.doc.indicators;
    const indicators: { id: string | undefined; def: Record<string, unknown> }[] = [];

    if (Array.isArray(indicatorsRaw)) {
      for (const item of indicatorsRaw) {
        if (item && typeof item === 'object') {
          indicators.push({
            id: undefined,
            def: item as Record<string, unknown>,
          });
        }
      }
    } else if (
      indicatorsRaw &&
      typeof indicatorsRaw === 'object' &&
      !Array.isArray(indicatorsRaw)
    ) {
      for (const [id, value] of Object.entries(indicatorsRaw as Record<string, unknown>)) {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          indicators.push({ id, def: value as Record<string, unknown> });
        }
      }
    }

    const barsUpTo = this.bars.slice(0, barIndex + 1);
    const closes = barsUpTo.map((b) => b.close);

    for (const { id: idFromKey, def: indicator } of indicators) {
      const indId =
        idFromKey ??
        (indicator.id as string | undefined) ??
        (indicator.name as string | undefined) ??
        '';
      const indTypeRaw =
        (indicator.type as string | undefined) ??
        (indicator.indicator as string | undefined) ??
        (indicator.name as string | undefined) ??
        '';
      const indType = indTypeRaw.toLowerCase();

      const rawParams = indicator.params as Record<string, unknown> | undefined;
      const indParams: Record<string, number> = {};
      if (rawParams && typeof rawParams === 'object' && !Array.isArray(rawParams)) {
        for (const [key, value] of Object.entries(rawParams)) {
          if (typeof value === 'number') {
            indParams[key] = value;
          }
        }
      }

      const result = this.computeIndicator(indType, indParams, closes, barsUpTo);
      if (indId) {
        this.indicatorCache[indId] = result;
      }

      // Also store with type+params key for expression evaluator
      const paramValues = Object.values(indParams).join('_');
      if (paramValues) {
        this.indicatorCache[`${indType}_${paramValues}`] = result;
      }
      if (indType) {
        this.indicatorCache[indType] = result;
      }
    }
  }

  /**
   * Compute a single indicator value.
   */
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
          ? {
              value: result.value,
              signal: result.signal,
              histogram: result.histogram,
            }
          : null;
      }
      case 'bbands': {
        const result = ind.bbands(closes, params.period ?? 20, params.stddev ?? 2);
        return result
          ? {
              upper: result.upper,
              middle: result.middle,
              lower: result.lower,
            }
          : null;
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
          params.k_smooth ?? 1,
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

  /**
   * Evaluate a trigger definition.
   */
  private evaluateTrigger(trigger: Record<string, unknown> | undefined, bar: Bar): boolean {
    if (!trigger) return true; // No trigger = always fires

    // Resolve $ref triggers (e.g. { "$ref": "#/triggers/hourly" })
    const ref = trigger.$ref as string | undefined;
    if (typeof ref === 'string') {
      const resolved = this.resolveJsonPointer(ref);
      if (resolved && typeof resolved === 'object' && !Array.isArray(resolved)) {
        return this.evaluateTrigger(resolved as Record<string, unknown>, bar);
      }
      return false;
    }

    const type = trigger.type as string | undefined;

    switch (type) {
      case 'candle_close':
      case 'schedule':
        // Fires every bar (simplified)
        return true;
      case 'price': {
        const threshold =
          (trigger.threshold as number | undefined) ?? (trigger.value as number | undefined);
        const op = trigger.operator as string | undefined;
        if (threshold === undefined || !op) return false;

        if (op === 'crosses_above' || op === 'crosses_below') {
          const prevBar = this.bars[this.currentBarIndex - 1];
          if (!prevBar) return false;
          if (op === 'crosses_above') {
            return prevBar.close <= threshold && bar.close > threshold;
          }
          return prevBar.close >= threshold && bar.close < threshold;
        }

        return this.compareValues(bar.close, op, threshold);
      }
      case 'indicator': {
        const indRef = trigger.indicator as string | undefined;
        const threshold =
          (trigger.threshold as number | undefined) ?? (trigger.value as number | undefined);
        const op = trigger.operator as string | undefined;
        if (!indRef || threshold === undefined || !op) return false;

        // indicator can be "$indicators.rsi_14" or "rsi_14" or "macd.value"
        let indKey = indRef;
        if (indKey.startsWith('$indicators.')) {
          indKey = indKey.slice('$indicators.'.length);
        } else if (indKey.startsWith('indicators.')) {
          indKey = indKey.slice('indicators.'.length);
        }
        const [base, prop] = indKey.split('.', 2);
        if (!base) return false;

        const currentValue = this.indicatorCache[base];
        const previousValue = this.previousIndicatorCache[base];
        const getNumber = (
          v: number | Record<string, number> | null | undefined,
        ): number | null => {
          if (v === null || v === undefined) return null;
          if (typeof v === 'number') return v;
          if (prop && typeof v === 'object') {
            const pv = v[prop];
            return typeof pv === 'number' ? pv : null;
          }
          return null;
        };

        const currentNum = getNumber(currentValue);
        if (currentNum === null) return false;

        if (op === 'crosses_above' || op === 'crosses_below') {
          const prevNum = getNumber(previousValue);
          if (prevNum === null) return false;
          if (op === 'crosses_above') {
            return prevNum <= threshold && currentNum > threshold;
          }
          return prevNum >= threshold && currentNum < threshold;
        }

        return this.compareValues(currentNum, op, threshold);
      }
      case 'composite': {
        // Canonical form: { operator: "all_of" | "any_of", triggers: [...] }
        const operator = trigger.operator as string | undefined;
        const triggers = trigger.triggers as unknown[] | undefined;
        if (operator && Array.isArray(triggers)) {
          if (operator === 'all_of') {
            return triggers.every((t) => this.evaluateTrigger(this.resolveTriggerRef(t), bar));
          }
          if (operator === 'any_of') {
            return triggers.some((t) => this.evaluateTrigger(this.resolveTriggerRef(t), bar));
          }
        }

        // Legacy form: { all_of: [...]} / { any_of: [...] }
        const allOf = trigger.all_of as unknown[] | undefined;
        const anyOf = trigger.any_of as unknown[] | undefined;
        if (Array.isArray(allOf)) {
          return allOf.every((t) => this.evaluateTrigger(this.resolveTriggerRef(t), bar));
        }
        if (Array.isArray(anyOf)) {
          return anyOf.some((t) => this.evaluateTrigger(this.resolveTriggerRef(t), bar));
        }

        return false;
      }
      case 'event':
        // External events not simulated in backtest
        return false;
      case 'lifecycle':
        // Lifecycle transitions not simulated in backtest
        return false;
      default:
        // Unknown trigger type - default to not firing
        return false;
    }
  }

  /**
   * Evaluate a condition expression or object.
   */
  private evaluateCondition(
    condition: string | Record<string, unknown> | undefined,
    bar: Bar,
  ): boolean | null {
    if (condition === undefined || condition === null) return true;

    if (typeof condition === 'string') {
      return this.evalExpressionInContext(condition, bar);
    }

    if (typeof condition !== 'object' || Array.isArray(condition)) return null;
    const record = condition as Record<string, unknown>;

    if (Object.prototype.hasOwnProperty.call(record, 'all_of')) {
      const conditions = record['all_of'];
      if (!Array.isArray(conditions)) return null;

      let hasNull = false;
      for (const c of conditions) {
        const child =
          typeof c === 'string'
            ? c
            : c && typeof c === 'object' && !Array.isArray(c)
              ? (c as Record<string, unknown>)
              : undefined;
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
      const conditions = record['any_of'];
      if (!Array.isArray(conditions)) return null;

      let hasNull = false;
      for (const c of conditions) {
        const child =
          typeof c === 'string'
            ? c
            : c && typeof c === 'object' && !Array.isArray(c)
              ? (c as Record<string, unknown>)
              : undefined;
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
      const expr = record['expression'];
      if (typeof expr !== 'string') return null;
      return this.evalExpressionInContext(expr, bar);
    }

    return true;
  }

  /**
   * Evaluate an expression string in the current context.
   */
  private evalExpressionInContext(expr: string, bar: Bar): boolean | null {
    const position = this.portfolio.positions.values().next().value as Position | undefined;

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
            pnl_pct: position.unrealizedPnlPercent,
            entry_price: position.entryPrice,
          }
        : null,
      portfolio: { total_value: this.portfolio.totalValue },
      bars: this.bars,
      barIndex: this.currentBarIndex,
      variables: this.stateVariables,
    };

    const result = evaluateExpression(expr, ctx);
    if (typeof result === 'boolean') return result;
    if (typeof result === 'number') return result !== 0;
    return null;
  }

  /**
   * Compare two values using an operator string.
   */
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
        return left === right;
      case '!=':
      case 'neq':
        return left !== right;
      default:
        return false;
    }
  }

  private getNumberOrValue(value: unknown): number | undefined {
    if (typeof value === 'number') return value;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const v = (value as Record<string, unknown>)['value'];
      if (typeof v === 'number') return v;
    }
    return undefined;
  }

  /**
   * Check risk limits and enforce them.
   */
  private checkRiskLimits(bar: Bar): void {
    const risk = this.doc.risk as Record<string, unknown> | undefined;
    if (!risk) return;

    const drawdownConfig = risk.drawdown as Record<string, unknown> | undefined;
    if (!drawdownConfig) return;

    const maxTotal = this.getNumberOrValue(drawdownConfig['max_total']);
    const maxDaily = this.getNumberOrValue(drawdownConfig['max_daily']);

    if (maxTotal !== undefined && this.portfolio.drawdown <= -Math.abs(maxTotal)) {
      // Close all positions
      for (const [asset] of [...this.portfolio.positions]) {
        this.closePosition(asset, bar, this.currentBarIndex, 'risk_max_drawdown');
      }
      this.tradingStopped = true;
    }

    if (maxDaily !== undefined && this.portfolio.drawdown <= -Math.abs(maxDaily)) {
      this.tradingPaused = true;
    }
  }

  /**
   * Get the maximum allowed open positions from risk config.
   */
  private getMaxOpenPositions(): number | null {
    const risk = this.doc.risk as Record<string, unknown> | undefined;
    if (!risk) return null;
    const portfolio = risk.portfolio as Record<string, unknown> | undefined;
    if (!portfolio) return null;
    const maxPositions = this.getNumberOrValue(portfolio['max_open_positions']);
    return maxPositions ?? null;
  }

  /**
   * Get the maximum per-trade size from risk config.
   */
  private getMaxTradeSize(): number | null {
    const risk = this.doc.risk as Record<string, unknown> | undefined;
    if (!risk) return null;
    const perTrade = risk.per_trade as Record<string, unknown> | undefined;
    if (!perTrade) return null;
    const maxSize = this.getNumberOrValue(perTrade['max_size']);
    return maxSize ?? null;
  }

  /**
   * Get strategy parameters.
   */
  private getParameters(): Record<string, number | string | boolean> {
    const params = this.doc.parameters as Record<string, Record<string, unknown>> | undefined;
    if (!params) return Object.create(null);

    const result: Record<string, number | string | boolean> = Object.create(null);
    for (const [key, param] of Object.entries(params)) {
      const val = param.default ?? param.value;
      if (typeof val === 'number' || typeof val === 'string' || typeof val === 'boolean') {
        result[key] = val;
      }
    }
    return result;
  }

  /**
   * Get rules from the document.
   */
  private getRules(): Record<string, unknown>[] {
    return (this.doc.rules as Record<string, unknown>[] | undefined) ?? [];
  }

  private resolveJsonPointer(pointer: string): unknown {
    if (!pointer.startsWith('#/')) return undefined;

    const parts = pointer
      .slice(2)
      .split('/')
      .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));

    let current: unknown = this.doc;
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
        const record = current as Record<string, unknown>;
        if (!Object.prototype.hasOwnProperty.call(record, part)) return undefined;
        current = record[part];
        continue;
      }

      return undefined;
    }

    return current;
  }

  private resolveRuleTrigger(triggerRaw: unknown): Record<string, unknown> | undefined {
    if (triggerRaw === undefined || triggerRaw === null) return undefined;
    return this.resolveTriggerRef(triggerRaw);
  }

  private resolveTriggerRef(triggerRaw: unknown): Record<string, unknown> {
    if (typeof triggerRaw === 'string') {
      const t = this.getTriggerById(triggerRaw);
      if (t) return t;
      return { type: '__unresolved_trigger__', id: triggerRaw };
    }

    if (triggerRaw && typeof triggerRaw === 'object' && !Array.isArray(triggerRaw)) {
      const obj = triggerRaw as Record<string, unknown>;
      const ref = obj['$ref'];
      if (typeof ref === 'string') {
        const resolved = this.resolveJsonPointer(ref);
        if (resolved && typeof resolved === 'object' && !Array.isArray(resolved)) {
          return resolved as Record<string, unknown>;
        }
        return { type: '__unresolved_trigger__', $ref: ref };
      }
      return obj;
    }

    return { type: '__unresolved_trigger__' };
  }

  private getTriggerById(id: string): Record<string, unknown> | undefined {
    const raw = this.doc.triggers;
    if (!raw) return undefined;

    if (Array.isArray(raw)) {
      for (const entry of raw) {
        if (entry && typeof entry === 'object') {
          const obj = entry as Record<string, unknown>;
          if (obj['id'] === id) return obj;
        }
      }
      return undefined;
    }

    if (typeof raw === 'object') {
      const record = raw as Record<string, unknown>;
      if (!Object.prototype.hasOwnProperty.call(record, id)) return undefined;
      const val = record[id];
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        return val as Record<string, unknown>;
      }
    }

    return undefined;
  }

  private collectRuleActions(rule: Record<string, unknown>): Record<string, unknown>[] {
    const out: Record<string, unknown>[] = [];
    const list: unknown[] = [];

    const action = rule['action'];
    const actions = rule['actions'];

    // Legacy: actions: Action[] | Action
    if (Array.isArray(actions)) {
      list.push(...actions);
    } else if (actions && typeof actions === 'object' && !Array.isArray(actions)) {
      list.push(actions);
    }

    // Canonical: action: Action | Action[] | string | $ref
    if (Array.isArray(action)) {
      list.push(...action);
    } else if (action !== undefined && action !== null) {
      list.push(action);
    }

    for (const item of list) {
      const resolved = this.resolveActionRef(item);
      if (resolved) out.push(resolved);
    }

    return out;
  }

  private resolveActionRef(actionRaw: unknown): Record<string, unknown> | undefined {
    if (actionRaw === null || actionRaw === undefined) return undefined;

    // action: "<id>" resolves via components.actions.<id>
    if (typeof actionRaw === 'string') {
      const components = this.doc.components as Record<string, unknown> | undefined;
      const actions = components?.['actions'];
      if (actions && typeof actions === 'object' && !Array.isArray(actions)) {
        const record = actions as Record<string, unknown>;
        if (!Object.prototype.hasOwnProperty.call(record, actionRaw)) {
          return undefined;
        }
        const val = record[actionRaw];
        if (val && typeof val === 'object' && !Array.isArray(val)) {
          return val as Record<string, unknown>;
        }
      }
      return undefined;
    }

    if (typeof actionRaw === 'object' && !Array.isArray(actionRaw)) {
      const obj = actionRaw as Record<string, unknown>;
      const ref = obj['$ref'];
      if (typeof ref === 'string') {
        const resolved = this.resolveJsonPointer(ref);
        if (resolved && typeof resolved === 'object' && !Array.isArray(resolved)) {
          return resolved as Record<string, unknown>;
        }
        return undefined;
      }
      return obj;
    }

    return undefined;
  }

  /**
   * Get the default asset from the document.
   */
  private getDefaultAsset(): string {
    const assets = this.doc.assets as Record<string, unknown>[] | undefined;
    if (assets && assets.length > 0) {
      return (
        (assets[0]!.id as string | undefined) ??
        (assets[0]!.symbol as string | undefined) ??
        'default'
      );
    }
    return 'default';
  }

  /**
   * Build the final backtest result.
   */
  private buildResult(bars: Bar[]): BacktestResult {
    const strategyName =
      ((this.doc.info as Record<string, unknown> | undefined)?.name as string) ??
      'Unknown Strategy';

    const period =
      bars.length > 0
        ? {
            start: bars[0]!.timestamp,
            end: bars[bars.length - 1]!.timestamp,
          }
        : { start: '', end: '' };

    const metrics = calculateMetrics(this.trades, this.equityCurve, this.options.initialCapital);

    // Override exposure time with our tracked value
    if (bars.length > 0) {
      metrics.exposureTime = (this.barsWithPosition / bars.length) * 100;
    }

    return {
      strategy: strategyName,
      period,
      initialCapital: this.options.initialCapital,
      finalValue: this.portfolio.totalValue,
      metrics,
      equityCurve: this.equityCurve,
      trades: this.trades,
      totalBars: bars.length,
    };
  }
}
