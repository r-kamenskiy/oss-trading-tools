/**
 * Paper broker for simulated order execution.
 *
 * The PaperBroker manages portfolio state (cash, positions),
 * executes market/limit orders with commission and slippage,
 * and checks stop-loss / take-profit / trailing-stop on each tick.
 *
 * @module broker
 */

import type { Bar, PendingOrder, Position, PortfolioState, RuntimeEvent, Trade } from './types.js';

/** Broker configuration. */
export interface BrokerConfig {
  /** Initial capital in quote currency */
  initialCapital: number;
  /** Per-trade commission as a fraction (e.g. 0.001 = 0.1%) */
  commission: number;
  /** Slippage as a fraction (e.g. 0.0005 = 0.05%) */
  slippage: number;
}

/**
 * Simulated paper broker for the OSS reference runtime.
 *
 * Handles order execution, position management, and pending order tracking.
 *
 * @example
 * ```ts
 * const broker = new PaperBroker({ initialCapital: 10000, commission: 0.001, slippage: 0 });
 * broker.marketBuy('BTC/USDT', 0.1, bar, 'rule_1');
 * broker.tick(nextBar); // Checks pending stop/TP orders
 * ```
 */
export class PaperBroker {
  private readonly config: BrokerConfig;
  private cash: number;
  private readonly positions = new Map<string, Position>();
  private readonly pendingOrders: PendingOrder[] = [];
  private readonly trades: Trade[] = [];
  private readonly events: RuntimeEvent[] = [];
  private peakValue: number;
  private tradeCounter = 0;
  private orderCounter = 0;

  constructor(config: BrokerConfig) {
    this.config = config;
    this.cash = config.initialCapital;
    this.peakValue = config.initialCapital;
  }

  /**
   * Execute a market buy order.
   * @param asset - Asset identifier
   * @param size - Size in base units
   * @param bar - Current bar (used for execution price)
   * @param ruleId - Rule that triggered this order
   * @returns True if the order was filled
   */
  marketBuy(asset: string, size: number, bar: Bar, ruleId: string): boolean {
    if (size <= 0) return false;

    const executionPrice = bar.close * (1 + this.config.slippage);
    const cost = size * executionPrice;
    const commission = cost * this.config.commission;
    const totalCost = cost + commission;

    if (totalCost > this.cash) {
      // Adjust size to fit available cash
      const adjustedCost = this.cash / (1 + this.config.commission);
      const adjustedSize = adjustedCost / executionPrice;
      if (adjustedSize <= 0) return false;
      return this.openPosition(asset, 'long', adjustedSize, executionPrice, bar.timestamp, ruleId);
    }

    return this.openPosition(asset, 'long', size, executionPrice, bar.timestamp, ruleId);
  }

  /**
   * Execute a market sell (open short) order.
   * @param asset - Asset identifier
   * @param size - Size in base units
   * @param bar - Current bar
   * @param ruleId - Rule that triggered this order
   * @returns True if the order was filled
   */
  marketSell(asset: string, size: number, bar: Bar, ruleId: string): boolean {
    if (size <= 0) return false;

    const executionPrice = bar.close * (1 - this.config.slippage);
    return this.openPosition(asset, 'short', size, executionPrice, bar.timestamp, ruleId);
  }

  /**
   * Place a limit buy order. Fills immediately if price is within bar range;
   * otherwise stored as a pending order.
   * @param asset - Asset identifier
   * @param size - Size in base units
   * @param limitPrice - Limit price
   * @param bar - Current bar
   * @param ruleId - Rule that triggered this order
   * @returns True if the order was immediately filled
   */
  limitBuy(asset: string, size: number, limitPrice: number, bar: Bar, ruleId: string): boolean {
    if (size <= 0) return false;

    // Check if limit price is within the current bar's range
    if (limitPrice >= bar.low && limitPrice <= bar.high) {
      const commission = size * limitPrice * this.config.commission;
      const totalCost = size * limitPrice + commission;
      if (totalCost > this.cash) return false;

      return this.openPosition(asset, 'long', size, limitPrice, bar.timestamp, ruleId);
    }

    // Store as pending order
    this.orderCounter++;
    const orderId = `order_${this.orderCounter}`;
    this.pendingOrders.push({
      id: orderId,
      type: 'limit_buy',
      asset,
      price: limitPrice,
      size,
      ruleId,
      placedAt: bar.timestamp,
    });
    this.events.push({
      type: 'order_placed',
      timestamp: bar.timestamp,
      data: { orderId, orderType: 'limit_buy', asset, price: limitPrice, size },
    });
    return false;
  }

  /**
   * Place a limit sell order. Fills immediately if price is within bar range;
   * otherwise stored as a pending order.
   * @param asset - Asset identifier
   * @param size - Size in base units
   * @param limitPrice - Limit price
   * @param bar - Current bar
   * @param ruleId - Rule that triggered this order
   * @returns True if the order was immediately filled
   */
  limitSell(asset: string, size: number, limitPrice: number, bar: Bar, ruleId: string): boolean {
    if (size <= 0) return false;

    if (limitPrice >= bar.low && limitPrice <= bar.high) {
      return this.openPosition(asset, 'short', size, limitPrice, bar.timestamp, ruleId);
    }

    this.orderCounter++;
    const orderId = `order_${this.orderCounter}`;
    this.pendingOrders.push({
      id: orderId,
      type: 'limit_sell',
      asset,
      price: limitPrice,
      size,
      ruleId,
      placedAt: bar.timestamp,
    });
    this.events.push({
      type: 'order_placed',
      timestamp: bar.timestamp,
      data: {
        orderId,
        orderType: 'limit_sell',
        asset,
        price: limitPrice,
        size,
      },
    });
    return false;
  }

  /**
   * Close a position (fully) for the given asset.
   * @param asset - Asset identifier
   * @param bar - Current bar
   * @param reason - Reason for closing (rule ID, stop_loss, etc.)
   * @returns The resulting trade, or null if no position exists
   */
  closePosition(asset: string, bar: Bar, reason: string): Trade | null {
    const position = this.positions.get(asset);
    if (!position) return null;

    const exitPrice =
      position.direction === 'long'
        ? bar.close * (1 - this.config.slippage)
        : bar.close * (1 + this.config.slippage);

    return this.closePositionAtPrice(position, exitPrice, bar.timestamp, reason);
  }

  /**
   * Cancel a pending order by ID.
   * @param orderId - The order ID to cancel
   * @param timestamp - Current timestamp for the event
   * @returns True if the order was found and cancelled
   */
  cancelOrder(orderId: string, timestamp: number): boolean {
    const idx = this.pendingOrders.findIndex((o) => o.id === orderId);
    if (idx === -1) return false;
    this.pendingOrders.splice(idx, 1);
    this.events.push({
      type: 'order_cancelled',
      timestamp,
      data: { orderId },
    });
    return true;
  }

  /**
   * Cancel all pending orders.
   * @param timestamp - Current timestamp for the event
   */
  cancelAllOrders(timestamp: number): void {
    for (const order of this.pendingOrders) {
      this.events.push({
        type: 'order_cancelled',
        timestamp,
        data: { orderId: order.id },
      });
    }
    this.pendingOrders.length = 0;
  }

  /**
   * Set a stop-loss for a position.
   * @param asset - Asset identifier
   * @param price - Stop-loss price
   */
  setStopLoss(asset: string, price: number): void {
    const position = this.positions.get(asset);
    if (position) {
      position.stopLoss = price;
    }
  }

  /**
   * Set a take-profit for a position.
   * @param asset - Asset identifier
   * @param price - Take-profit price
   */
  setTakeProfit(asset: string, price: number): void {
    const position = this.positions.get(asset);
    if (position) {
      position.takeProfit = price;
    }
  }

  /**
   * Set a trailing stop for a position.
   * @param asset - Asset identifier
   * @param distance - Trail distance as a fraction (e.g. 0.02 = 2%)
   * @param currentPrice - Current price to initialize peak
   */
  setTrailingStop(asset: string, distance: number, currentPrice: number): void {
    const position = this.positions.get(asset);
    if (position) {
      position.trailingStop = { distance, peakPrice: currentPrice };
    }
  }

  /**
   * Process a tick: check pending orders, stop-loss, take-profit, trailing stop.
   * Should be called at the start of each bar (SNAPSHOT phase).
   * @param bar - Current bar
   * @returns Events generated during this tick
   */
  tick(bar: Bar): RuntimeEvent[] {
    const tickEvents: RuntimeEvent[] = [];

    // Check pending limit orders
    const filledOrders: number[] = [];
    for (let i = 0; i < this.pendingOrders.length; i++) {
      const order = this.pendingOrders[i]!;
      if (order.type === 'limit_buy') {
        if (order.price >= bar.low && order.price <= bar.high) {
          const size = order.size ?? 0;
          const commission = size * order.price * this.config.commission;
          const totalCost = size * order.price + commission;
          if (totalCost <= this.cash) {
            this.openPosition(order.asset, 'long', size, order.price, bar.timestamp, order.ruleId);
            filledOrders.push(i);
            tickEvents.push({
              type: 'order_filled',
              timestamp: bar.timestamp,
              data: { orderId: order.id, asset: order.asset, price: order.price },
            });
          }
        }
      } else if (order.type === 'limit_sell') {
        if (order.price >= bar.low && order.price <= bar.high) {
          const size = order.size ?? 0;
          this.openPosition(order.asset, 'short', size, order.price, bar.timestamp, order.ruleId);
          filledOrders.push(i);
          tickEvents.push({
            type: 'order_filled',
            timestamp: bar.timestamp,
            data: { orderId: order.id, asset: order.asset, price: order.price },
          });
        }
      }
    }

    // Remove filled orders (reverse order to maintain indices)
    for (let i = filledOrders.length - 1; i >= 0; i--) {
      this.pendingOrders.splice(filledOrders[i]!, 1);
    }

    // Check stop-loss, take-profit, trailing stop for each position
    for (const [_asset, position] of [...this.positions]) {
      // Update trailing stop peak
      if (position.trailingStop) {
        if (position.direction === 'long') {
          if (bar.high > position.trailingStop.peakPrice) {
            position.trailingStop.peakPrice = bar.high;
          }
        } else {
          if (bar.low < position.trailingStop.peakPrice) {
            position.trailingStop.peakPrice = bar.low;
          }
        }
      }

      // Check stop-loss
      if (position.stopLoss !== undefined) {
        if (position.direction === 'long' && bar.low <= position.stopLoss) {
          const trade = this.closePositionAtPrice(
            position,
            position.stopLoss,
            bar.timestamp,
            'stop_loss',
          );
          if (trade) {
            tickEvents.push({
              type: 'trade_close',
              timestamp: bar.timestamp,
              data: { trade, reason: 'stop_loss' },
            });
          }
          continue;
        }
        if (position.direction === 'short' && bar.high >= position.stopLoss) {
          const trade = this.closePositionAtPrice(
            position,
            position.stopLoss,
            bar.timestamp,
            'stop_loss',
          );
          if (trade) {
            tickEvents.push({
              type: 'trade_close',
              timestamp: bar.timestamp,
              data: { trade, reason: 'stop_loss' },
            });
          }
          continue;
        }
      }

      // Check take-profit
      if (position.takeProfit !== undefined) {
        if (position.direction === 'long' && bar.high >= position.takeProfit) {
          const trade = this.closePositionAtPrice(
            position,
            position.takeProfit,
            bar.timestamp,
            'take_profit',
          );
          if (trade) {
            tickEvents.push({
              type: 'trade_close',
              timestamp: bar.timestamp,
              data: { trade, reason: 'take_profit' },
            });
          }
          continue;
        }
        if (position.direction === 'short' && bar.low <= position.takeProfit) {
          const trade = this.closePositionAtPrice(
            position,
            position.takeProfit,
            bar.timestamp,
            'take_profit',
          );
          if (trade) {
            tickEvents.push({
              type: 'trade_close',
              timestamp: bar.timestamp,
              data: { trade, reason: 'take_profit' },
            });
          }
          continue;
        }
      }

      // Check trailing stop
      if (position.trailingStop) {
        const { distance, peakPrice } = position.trailingStop;
        if (position.direction === 'long') {
          const stopPrice = peakPrice * (1 - distance);
          if (bar.low <= stopPrice) {
            const trade = this.closePositionAtPrice(
              position,
              stopPrice,
              bar.timestamp,
              'trailing_stop',
            );
            if (trade) {
              tickEvents.push({
                type: 'trade_close',
                timestamp: bar.timestamp,
                data: { trade, reason: 'trailing_stop' },
              });
            }
            continue;
          }
        } else {
          const stopPrice = peakPrice * (1 + distance);
          if (bar.high >= stopPrice) {
            const trade = this.closePositionAtPrice(
              position,
              stopPrice,
              bar.timestamp,
              'trailing_stop',
            );
            if (trade) {
              tickEvents.push({
                type: 'trade_close',
                timestamp: bar.timestamp,
                data: { trade, reason: 'trailing_stop' },
              });
            }
            continue;
          }
        }
      }

      // Mark to market
      position.currentPrice = bar.close;
    }

    this.events.push(...tickEvents);
    return tickEvents;
  }

  /**
   * Get the current portfolio state.
   */
  getPortfolio(): PortfolioState {
    let positionValue = 0;
    for (const [, pos] of this.positions) {
      if (pos.direction === 'long') {
        positionValue += pos.size * pos.currentPrice;
      } else {
        positionValue += pos.size * pos.entryPrice + (pos.entryPrice - pos.currentPrice) * pos.size;
      }
    }

    const totalValue = this.cash + positionValue;
    if (totalValue > this.peakValue) {
      this.peakValue = totalValue;
    }

    const drawdown = this.peakValue > 0 ? (this.peakValue - totalValue) / this.peakValue : 0;

    return {
      cash: this.cash,
      positions: new Map(this.positions),
      totalValue,
      peakValue: this.peakValue,
      drawdown,
    };
  }

  /** Get all completed trades. */
  getTrades(): Trade[] {
    return [...this.trades];
  }

  /** Get all emitted events. */
  getEvents(): RuntimeEvent[] {
    return [...this.events];
  }

  /** Get all pending orders. */
  getPendingOrders(): PendingOrder[] {
    return [...this.pendingOrders];
  }

  /** Get the current cash balance. */
  getCash(): number {
    return this.cash;
  }

  /** Check if there is an open position for a given asset. */
  hasPosition(asset: string): boolean {
    return this.positions.has(asset);
  }

  /** Get the position for a given asset. */
  getPosition(asset: string): Position | undefined {
    return this.positions.get(asset);
  }

  // ===== Private Methods =====

  private openPosition(
    asset: string,
    direction: 'long' | 'short',
    size: number,
    executionPrice: number,
    timestamp: number,
    ruleId: string,
  ): boolean {
    const cost = size * executionPrice;
    const commission = cost * this.config.commission;

    const existing = this.positions.get(asset);
    if (existing && existing.direction === direction) {
      // Average into existing position
      const totalSize = existing.size + size;
      const totalCost = existing.entryPrice * existing.size + executionPrice * size;
      existing.entryPrice = totalCost / totalSize;
      existing.size = totalSize;
      this.cash -= cost + commission;
    } else if (existing && existing.direction !== direction) {
      // Close existing, then open opposite
      this.closePositionAtPrice(existing, executionPrice, timestamp, 'reversal');
      this.positions.set(asset, {
        asset,
        direction,
        size,
        entryPrice: executionPrice,
        entryTimestamp: timestamp,
        currentPrice: executionPrice,
      });
      this.cash -= cost + commission;
    } else {
      // New position
      this.positions.set(asset, {
        asset,
        direction,
        size,
        entryPrice: executionPrice,
        entryTimestamp: timestamp,
        currentPrice: executionPrice,
      });
      this.cash -= cost + commission;
    }

    this.events.push({
      type: 'trade_open',
      timestamp,
      data: { asset, direction, size, price: executionPrice, ruleId },
    });

    return true;
  }

  private closePositionAtPrice(
    position: Position,
    exitPrice: number,
    timestamp: number,
    reason: string,
  ): Trade | null {
    const { asset, direction, size, entryPrice, entryTimestamp } = position;

    let pnl: number;
    if (direction === 'long') {
      pnl = (exitPrice - entryPrice) * size;
    } else {
      pnl = (entryPrice - exitPrice) * size;
    }

    const exitCost = size * exitPrice;
    const commission = exitCost * this.config.commission;
    const entryCommission = size * entryPrice * this.config.commission;
    const totalCommission = commission + entryCommission;
    pnl -= commission;

    const pnlPercent = entryPrice !== 0 ? (pnl / (entryPrice * size)) * 100 : 0;

    this.tradeCounter++;
    const trade: Trade = {
      id: `trade_${this.tradeCounter}`,
      asset,
      direction,
      entryPrice,
      exitPrice,
      entryTime: entryTimestamp,
      exitTime: timestamp,
      size,
      pnl,
      pnlPercent,
      commission: totalCommission,
      reason,
    };

    this.trades.push(trade);

    // Return proceeds
    if (direction === 'long') {
      this.cash += exitPrice * size - commission;
    } else {
      this.cash += entryPrice * size + pnl;
    }

    this.positions.delete(asset);

    // Remove pending orders for this asset
    for (let i = this.pendingOrders.length - 1; i >= 0; i--) {
      if (this.pendingOrders[i]!.asset === asset) {
        this.pendingOrders.splice(i, 1);
      }
    }

    return trade;
  }
}
