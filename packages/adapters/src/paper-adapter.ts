/**
 * @module paper-adapter
 * Paper trading (simulated) exchange adapter.
 *
 * Provides a fully in-memory exchange simulation for backtesting
 * and paper trading. Supports configurable slippage, latency,
 * and commission models.
 */

import type {
  Balance,
  CreateOrderParams,
  ExchangeAdapter,
  OHLCV,
  Order,
  OrderBook,
  PaperAdapterConfig,
  Position,
  Ticker,
} from './types.js';

/** Internal state for a simulated market. */
interface MarketState {
  ticker: Ticker;
  ohlcv: OHLCV[];
  orderBook: OrderBook;
}

/** Internal representation of a position. */
interface InternalPosition {
  symbol: string;
  side: 'long' | 'short';
  amount: number;
  entryPrice: number;
  costBasis: number;
}

/**
 * Paper trading adapter that simulates exchange operations in memory.
 *
 * Useful for backtesting strategies without connecting to a real exchange.
 * Orders are filled based on configured slippage and commission models.
 *
 * @example
 * ```ts
 * const adapter = new PaperAdapter({
 *   initialBalances: { USDT: 10000, BTC: 0 },
 *   slippage: 0.001,
 *   commissionRate: 0.001,
 * });
 * await adapter.connect();
 * await adapter.createOrder({
 *   symbol: 'BTC/USDT',
 *   type: 'market',
 *   side: 'buy',
 *   amount: 0.1,
 * });
 * ```
 */
export class PaperAdapter implements ExchangeAdapter {
  readonly name = 'paper';
  readonly type: 'spot' | 'futures' | 'margin';

  private connected = false;
  private balances = new Map<string, Balance>();
  private orders = new Map<string, Order>();
  private reservedFunds = new Map<string, { currency: string; amount: number }>();
  private stopLimitTriggered = new Set<string>();
  private positions = new Map<string, InternalPosition>();
  private markets = new Map<string, MarketState>();
  private nextOrderId = 1;
  private slippage: number;
  private latencyMs: number;
  private commissionRate: number;

  constructor(config: PaperAdapterConfig = {}) {
    this.type = config.type ?? 'spot';
    this.slippage = config.slippage ?? 0;
    this.latencyMs = config.latencyMs ?? 0;
    this.commissionRate = config.commissionRate ?? 0;

    // Initialize balances
    const initialBalances = config.initialBalances ?? {};
    for (const [currency, amount] of Object.entries(initialBalances)) {
      this.balances.set(currency, {
        currency,
        free: amount,
        used: 0,
        total: amount,
      });
    }
  }

  // --- Connection ---

  async connect(): Promise<void> {
    await this.simulateLatency();
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  isConnected(): boolean {
    return this.connected;
  }

  private ensureConnected(): void {
    if (!this.connected) {
      throw new Error('Adapter is not connected. Call connect() first.');
    }
  }

  // --- Market Data ---

  /**
   * Set ticker data for a symbol. Used to seed market data for simulation.
   */
  setTicker(symbol: string, ticker: Ticker): void {
    const market = this.getOrCreateMarket(symbol);
    market.ticker = ticker;
  }

  /**
   * Set OHLCV data for a symbol. Used to seed historical data for simulation.
   */
  setOHLCV(symbol: string, data: OHLCV[]): void {
    const market = this.getOrCreateMarket(symbol);
    market.ohlcv = data;
  }

  /**
   * Set order book data for a symbol.
   */
  setOrderBook(symbol: string, book: OrderBook): void {
    const market = this.getOrCreateMarket(symbol);
    market.orderBook = book;
  }

  /**
   * Update the current price for a symbol (updates ticker and checks pending orders).
   */
  updatePrice(symbol: string, price: number): void {
    const market = this.getOrCreateMarket(symbol);
    market.ticker = {
      ...market.ticker,
      symbol,
      last: price,
      bid: price * (1 - 0.0001),
      ask: price * (1 + 0.0001),
      timestamp: Date.now(),
    };

    // Check if any pending orders should be filled
    this.checkPendingOrders(symbol, price);
  }

  async fetchTicker(symbol: string): Promise<Ticker> {
    this.ensureConnected();
    await this.simulateLatency();
    const market = this.markets.get(symbol);
    if (!market) {
      throw new Error(`No market data for symbol: ${symbol}`);
    }
    return { ...market.ticker };
  }

  async fetchOrderBook(symbol: string, _limit?: number): Promise<OrderBook> {
    this.ensureConnected();
    await this.simulateLatency();
    const market = this.markets.get(symbol);
    if (!market) {
      throw new Error(`No market data for symbol: ${symbol}`);
    }
    return {
      bids: [...market.orderBook.bids],
      asks: [...market.orderBook.asks],
      timestamp: market.orderBook.timestamp,
    };
  }

  async fetchOHLCV(
    symbol: string,
    _timeframe: string,
    since?: number,
    limit?: number,
  ): Promise<OHLCV[]> {
    this.ensureConnected();
    await this.simulateLatency();
    const market = this.markets.get(symbol);
    if (!market) {
      throw new Error(`No market data for symbol: ${symbol}`);
    }

    let data = market.ohlcv;
    if (since !== undefined) {
      data = data.filter((candle) => candle.timestamp >= since);
    }
    if (limit !== undefined) {
      data = data.slice(-limit);
    }

    return data.map((d) => ({ ...d }));
  }

  // --- Account ---

  async fetchBalance(): Promise<Balance[]> {
    this.ensureConnected();
    await this.simulateLatency();
    return Array.from(this.balances.values()).map((b) => ({ ...b }));
  }

  async fetchPositions(symbol?: string): Promise<Position[]> {
    this.ensureConnected();
    await this.simulateLatency();

    const positions = Array.from(this.positions.values());
    const filtered = symbol ? positions.filter((p) => p.symbol === symbol) : positions;

    return filtered.map((p) => {
      const market = this.markets.get(p.symbol);
      const currentPrice = market?.ticker.last ?? p.entryPrice;
      const pnlMultiplier = p.side === 'long' ? 1 : -1;
      const unrealizedPnl = (currentPrice - p.entryPrice) * p.amount * pnlMultiplier;

      return {
        symbol: p.symbol,
        side: p.side,
        amount: p.amount,
        entryPrice: p.entryPrice,
        unrealizedPnl,
        leverage: 1,
      };
    });
  }

  // --- Orders ---

  async createOrder(params: CreateOrderParams): Promise<Order> {
    this.ensureConnected();
    await this.simulateLatency();

    if (params.type === 'limit' && params.price === undefined) {
      throw new Error('Limit orders require a price');
    }
    if (params.type === 'stop' && params.stopPrice === undefined) {
      throw new Error('Stop orders require a stopPrice');
    }
    if (
      params.type === 'stop_limit' &&
      (params.price === undefined || params.stopPrice === undefined)
    ) {
      throw new Error('Stop-limit orders require both price and stopPrice');
    }

    const orderId = String(this.nextOrderId++);
    const market = this.markets.get(params.symbol);
    const currentPrice = market?.ticker.last ?? 0;

    // Validate sufficient balance for the order
    this.validateBalance(params, currentPrice);

    const order: Order = {
      id: orderId,
      symbol: params.symbol,
      type: params.type,
      side: params.side,
      amount: params.amount,
      price: params.price,
      stopPrice: params.stopPrice,
      status: 'open',
      filled: 0,
      remaining: params.amount,
      cost: 0,
      timestamp: Date.now(),
    };

    // Market orders fill immediately
    if (params.type === 'market') {
      const fillPrice = this.applySlippage(currentPrice, params.side);
      this.fillOrder(order, fillPrice);
    } else if (params.type === 'limit') {
      // Check if limit order can fill immediately
      if (
        (params.side === 'buy' && params.price !== undefined && params.price >= currentPrice) ||
        (params.side === 'sell' && params.price !== undefined && params.price <= currentPrice)
      ) {
        const fillPrice = params.price;
        this.fillOrder(order, fillPrice);
      } else {
        // Reserve balance for pending order
        this.reserveBalance(order, currentPrice);
        this.orders.set(orderId, order);
      }
    } else if (params.type === 'stop' || params.type === 'stop_limit') {
      // Stop orders wait for trigger price
      this.reserveBalance(order, currentPrice);
      this.orders.set(orderId, order);
    } else {
      // Other types stay pending
      this.reserveBalance(order, currentPrice);
      this.orders.set(orderId, order);
    }

    // Store order if not already stored (market orders that filled)
    if (!this.orders.has(orderId)) {
      this.orders.set(orderId, order);
    }

    return { ...order };
  }

  async cancelOrder(orderId: string, _symbol: string): Promise<Order> {
    this.ensureConnected();
    await this.simulateLatency();

    const order = this.orders.get(orderId);
    if (!order) {
      throw new Error(`Order not found: ${orderId}`);
    }
    if (order.status !== 'open') {
      throw new Error(`Cannot cancel order with status: ${order.status}`);
    }

    order.status = 'canceled';
    this.stopLimitTriggered.delete(orderId);

    // Release reserved balance
    this.releaseReservedBalance(order);

    return { ...order };
  }

  async cancelAllOrders(symbol?: string): Promise<Order[]> {
    this.ensureConnected();
    await this.simulateLatency();

    const canceled: Order[] = [];
    for (const order of this.orders.values()) {
      if (order.status !== 'open') continue;
      if (symbol && order.symbol !== symbol) continue;

      order.status = 'canceled';
      this.stopLimitTriggered.delete(order.id);
      this.releaseReservedBalance(order);
      canceled.push({ ...order });
    }
    return canceled;
  }

  async fetchOrder(orderId: string, _symbol: string): Promise<Order> {
    this.ensureConnected();
    await this.simulateLatency();

    const order = this.orders.get(orderId);
    if (!order) {
      throw new Error(`Order not found: ${orderId}`);
    }
    return { ...order };
  }

  async fetchOpenOrders(symbol?: string): Promise<Order[]> {
    this.ensureConnected();
    await this.simulateLatency();

    const openOrders: Order[] = [];
    for (const order of this.orders.values()) {
      if (order.status !== 'open') continue;
      if (symbol && order.symbol !== symbol) continue;
      openOrders.push({ ...order });
    }
    return openOrders;
  }

  // --- Internal Helpers ---

  private getOrCreateMarket(symbol: string): MarketState {
    let market = this.markets.get(symbol);
    if (!market) {
      market = {
        ticker: {
          symbol,
          bid: 0,
          ask: 0,
          last: 0,
          volume24h: 0,
          timestamp: Date.now(),
        },
        ohlcv: [],
        orderBook: {
          bids: [],
          asks: [],
          timestamp: Date.now(),
        },
      };
      this.markets.set(symbol, market);
    }
    return market;
  }

  private applySlippage(price: number, side: 'buy' | 'sell'): number {
    if (this.slippage === 0) return price;
    return side === 'buy' ? price * (1 + this.slippage) : price * (1 - this.slippage);
  }

  private fillOrder(order: Order, fillPrice: number): void {
    this.stopLimitTriggered.delete(order.id);
    this.releaseReservedBalance(order);

    const cost = order.amount * fillPrice;
    const commission = cost * this.commissionRate;

    if (!this.hasSufficientBalanceForFill(order, fillPrice, commission)) {
      order.status = 'rejected';
      order.filled = 0;
      order.remaining = order.amount;
      order.cost = 0;
      order.fee = undefined;
      return;
    }

    order.status = 'closed';
    order.filled = order.amount;
    order.remaining = 0;
    order.cost = cost;
    order.price = fillPrice;
    order.fee = { currency: this.getQuoteCurrency(order.symbol), cost: commission };

    // Update balances
    this.updateBalancesFromFill(order, fillPrice, commission);

    // Update positions
    this.updatePositions(order, fillPrice);
  }

  private updateBalancesFromFill(order: Order, fillPrice: number, commission: number): void {
    const { base, quote } = this.parseSymbolParts(order.symbol);
    const cost = order.amount * fillPrice;

    if (order.side === 'buy') {
      // Deduct quote currency (cost + commission)
      this.adjustBalance(quote, -(cost + commission), 0);
      // Add base currency
      this.adjustBalance(base, order.amount, 0);
    } else {
      // Deduct base currency
      this.adjustBalance(base, -order.amount, 0);
      // Add quote currency (minus commission)
      this.adjustBalance(quote, cost - commission, 0);
    }
  }

  private updatePositions(order: Order, fillPrice: number): void {
    if (this.type !== 'futures' && this.type !== 'margin') return;

    const posKey = order.symbol;
    const existing = this.positions.get(posKey);

    if (order.side === 'buy') {
      if (existing && existing.side === 'short') {
        // Closing/reducing short position
        if (order.amount >= existing.amount) {
          const remaining = order.amount - existing.amount;
          this.positions.delete(posKey);
          if (remaining > 0) {
            this.positions.set(posKey, {
              symbol: order.symbol,
              side: 'long',
              amount: remaining,
              entryPrice: fillPrice,
              costBasis: remaining * fillPrice,
            });
          }
        } else {
          existing.amount -= order.amount;
          existing.costBasis = existing.amount * existing.entryPrice;
        }
      } else {
        // Opening/adding to long position
        const currentAmount = existing?.amount ?? 0;
        const currentCost = existing?.costBasis ?? 0;
        const newAmount = currentAmount + order.amount;
        const newCost = currentCost + order.amount * fillPrice;
        this.positions.set(posKey, {
          symbol: order.symbol,
          side: 'long',
          amount: newAmount,
          entryPrice: newCost / newAmount,
          costBasis: newCost,
        });
      }
    } else {
      if (existing && existing.side === 'long') {
        // Closing/reducing long position
        if (order.amount >= existing.amount) {
          const remaining = order.amount - existing.amount;
          this.positions.delete(posKey);
          if (remaining > 0) {
            this.positions.set(posKey, {
              symbol: order.symbol,
              side: 'short',
              amount: remaining,
              entryPrice: fillPrice,
              costBasis: remaining * fillPrice,
            });
          }
        } else {
          existing.amount -= order.amount;
          existing.costBasis = existing.amount * existing.entryPrice;
        }
      } else {
        // Opening/adding to short position
        const currentAmount = existing?.amount ?? 0;
        const currentCost = existing?.costBasis ?? 0;
        const newAmount = currentAmount + order.amount;
        const newCost = currentCost + order.amount * fillPrice;
        this.positions.set(posKey, {
          symbol: order.symbol,
          side: 'short',
          amount: newAmount,
          entryPrice: newCost / newAmount,
          costBasis: newCost,
        });
      }
    }
  }

  private validateBalance(params: CreateOrderParams, currentPrice: number): void {
    const { base, quote } = this.parseSymbolParts(params.symbol);
    const price =
      params.type === 'market'
        ? this.applySlippage(currentPrice, params.side)
        : (params.price ?? currentPrice);

    if (params.side === 'buy') {
      const requiredQuote = this.estimateRequiredQuote(params.amount, price);
      const quoteBalance = this.balances.get(quote);
      if (!quoteBalance || quoteBalance.free < requiredQuote) {
        throw new Error(
          `Insufficient ${quote} balance. Required: ${requiredQuote}, available: ${quoteBalance?.free ?? 0}`,
        );
      }
    } else {
      const baseBalance = this.balances.get(base);
      if (!baseBalance || baseBalance.free < params.amount) {
        throw new Error(
          `Insufficient ${base} balance. Required: ${params.amount}, available: ${baseBalance?.free ?? 0}`,
        );
      }
    }
  }

  private reserveBalance(order: Order, currentPrice: number): void {
    const { base, quote } = this.parseSymbolParts(order.symbol);
    const price = order.price ?? currentPrice;

    if (order.side === 'buy') {
      const reserveAmount = this.estimateRequiredQuote(order.amount, price);
      this.adjustBalance(quote, 0, reserveAmount);
      this.reservedFunds.set(order.id, { currency: quote, amount: reserveAmount });
    } else {
      this.adjustBalance(base, 0, order.amount);
      this.reservedFunds.set(order.id, { currency: base, amount: order.amount });
    }
  }

  private releaseReservedBalance(order: Order): void {
    const reserved = this.reservedFunds.get(order.id);
    if (!reserved) return;

    this.adjustBalance(reserved.currency, 0, -reserved.amount);
    this.reservedFunds.delete(order.id);
  }

  private adjustBalance(currency: string, freeDelta: number, usedDelta: number): void {
    const balance = this.balances.get(currency) ?? {
      currency,
      free: 0,
      used: 0,
      total: 0,
    };

    balance.free += freeDelta - usedDelta;
    balance.used += usedDelta;
    balance.total = balance.free + balance.used;

    this.balances.set(currency, balance);
  }

  private checkPendingOrders(symbol: string, currentPrice: number): void {
    for (const order of this.orders.values()) {
      if (order.status !== 'open' || order.symbol !== symbol) continue;

      if (order.type === 'limit') {
        if (order.side === 'buy' && order.price !== undefined && currentPrice <= order.price) {
          this.fillOrder(order, order.price);
        } else if (
          order.side === 'sell' &&
          order.price !== undefined &&
          currentPrice >= order.price
        ) {
          this.fillOrder(order, order.price);
        }
      } else if (order.type === 'stop') {
        if (
          order.side === 'sell' &&
          order.stopPrice !== undefined &&
          currentPrice <= order.stopPrice
        ) {
          const fillPrice = this.applySlippage(currentPrice, order.side);
          this.fillOrder(order, fillPrice);
        } else if (
          order.side === 'buy' &&
          order.stopPrice !== undefined &&
          currentPrice >= order.stopPrice
        ) {
          const fillPrice = this.applySlippage(currentPrice, order.side);
          this.fillOrder(order, fillPrice);
        }
      } else if (order.type === 'stop_limit') {
        if (order.stopPrice === undefined || order.price === undefined) continue;

        const triggered = this.stopLimitTriggered.has(order.id);
        if (!triggered) {
          if (
            (order.side === 'sell' && currentPrice <= order.stopPrice) ||
            (order.side === 'buy' && currentPrice >= order.stopPrice)
          ) {
            this.stopLimitTriggered.add(order.id);
          } else {
            continue;
          }
        }

        if (order.side === 'buy' && currentPrice <= order.price) {
          this.fillOrder(order, order.price);
        } else if (order.side === 'sell' && currentPrice >= order.price) {
          this.fillOrder(order, order.price);
        }
      }
    }
  }

  private parseSymbolParts(symbol: string): { base: string; quote: string } {
    if (symbol.includes('/')) {
      const parts = symbol.split('/');
      return { base: parts[0] ?? '', quote: parts[1] ?? '' };
    }
    if (symbol.includes('-')) {
      const parts = symbol.split('-');
      return { base: parts[0] ?? '', quote: parts[1] ?? '' };
    }
    // Fallback: assume last 4 chars are quote for common pairs
    if (symbol.length > 4) {
      return {
        base: symbol.slice(0, -4),
        quote: symbol.slice(-4),
      };
    }
    return { base: symbol, quote: 'USD' };
  }

  private getQuoteCurrency(symbol: string): string {
    return this.parseSymbolParts(symbol).quote;
  }

  private estimateRequiredQuote(amount: number, price: number): number {
    const cost = amount * price;
    const commission = cost * this.commissionRate;
    return cost + commission;
  }

  private hasSufficientBalanceForFill(
    order: Order,
    fillPrice: number,
    commission: number,
  ): boolean {
    const { base, quote } = this.parseSymbolParts(order.symbol);

    if (order.side === 'buy') {
      const quoteBalance = this.balances.get(quote);
      const required = order.amount * fillPrice + commission;
      return (quoteBalance?.free ?? 0) >= required;
    }

    const baseBalance = this.balances.get(base);
    return (baseBalance?.free ?? 0) >= order.amount;
  }

  private async simulateLatency(): Promise<void> {
    if (this.latencyMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.latencyMs));
    }
  }
}
