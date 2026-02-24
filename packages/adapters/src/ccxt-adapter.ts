/**
 * @module ccxt-adapter
 * CCXT-based exchange adapter. The CCXT library is injected via
 * constructor (dependency injection) to avoid bundling the large
 * ccxt package as a direct dependency.
 */

import type {
  Balance,
  CreateOrderParams,
  ExchangeAdapter,
  OHLCV,
  Order,
  OrderBook,
  Position,
  Ticker,
} from './types.js';

/**
 * Minimal type definition for a CCXT exchange instance.
 * This allows type-safe usage without importing ccxt.
 */
export interface CcxtExchangeInstance {
  id: string;
  name?: string;
  loadMarkets?: () => Promise<unknown>;
  fetchTicker?: (symbol: string) => Promise<CcxtTicker>;
  fetchOrderBook?: (symbol: string, limit?: number) => Promise<CcxtOrderBook>;
  fetchOHLCV?: (
    symbol: string,
    timeframe?: string,
    since?: number,
    limit?: number,
  ) => Promise<CcxtOHLCVEntry[]>;
  fetchBalance?: () => Promise<CcxtBalance>;
  fetchPositions?: (symbols?: string[]) => Promise<CcxtPosition[]>;
  createOrder?: (
    symbol: string,
    type: string,
    side: string,
    amount: number,
    price?: number,
    params?: Record<string, unknown>,
  ) => Promise<CcxtOrder>;
  cancelOrder?: (id: string, symbol?: string) => Promise<CcxtOrder>;
  cancelAllOrders?: (symbol?: string) => Promise<CcxtOrder[]>;
  fetchOrder?: (id: string, symbol?: string) => Promise<CcxtOrder>;
  fetchOpenOrders?: (symbol?: string) => Promise<CcxtOrder[]>;
  close?: () => Promise<void>;
}

// --- CCXT Response Types ---

interface CcxtTicker {
  symbol?: string;
  bid?: number;
  ask?: number;
  last?: number;
  baseVolume?: number;
  quoteVolume?: number;
  timestamp?: number;
}

interface CcxtOrderBook {
  bids?: [number, number][];
  asks?: [number, number][];
  timestamp?: number;
  datetime?: string;
}

type CcxtOHLCVEntry = [number, number, number, number, number, number];

interface CcxtBalance {
  total?: Record<string, number>;
  free?: Record<string, number>;
  used?: Record<string, number>;
}

interface CcxtOrder {
  id?: string;
  clientOrderId?: string;
  symbol?: string;
  type?: string;
  side?: string;
  amount?: number;
  price?: number;
  stopPrice?: number;
  status?: string;
  filled?: number;
  remaining?: number;
  cost?: number;
  fee?: { currency?: string; cost?: number };
  timestamp?: number;
}

interface CcxtPosition {
  symbol?: string;
  side?: string;
  contracts?: number;
  contractSize?: number;
  entryPrice?: number;
  unrealizedPnl?: number;
  leverage?: number;
  liquidationPrice?: number;
  marginMode?: string;
}

/**
 * Exchange adapter backed by a CCXT exchange instance.
 *
 * The CCXT exchange object is injected via the constructor, allowing
 * users to configure and instantiate it however they prefer.
 *
 * @example
 * ```ts
 * import ccxt from 'ccxt';
 * import { CcxtAdapter } from '@oss-schema/adapters';
 *
 * const exchange = new ccxt.binance({ apiKey: '...', secret: '...' });
 * const adapter = new CcxtAdapter(exchange, 'spot');
 * await adapter.connect();
 * const ticker = await adapter.fetchTicker('BTC/USDT');
 * ```
 */
export class CcxtAdapter implements ExchangeAdapter {
  private exchange: CcxtExchangeInstance;
  readonly name: string;
  readonly type: 'spot' | 'futures' | 'margin';
  private connected = false;

  constructor(exchange: CcxtExchangeInstance, type?: 'spot' | 'futures' | 'margin') {
    this.exchange = exchange;
    this.name = exchange.id || 'unknown';
    this.type = type || 'spot';
  }

  async connect(): Promise<void> {
    if (this.exchange.loadMarkets) {
      await this.exchange.loadMarkets();
    }
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    if (this.exchange.close) {
      await this.exchange.close();
    }
    this.connected = false;
  }

  isConnected(): boolean {
    return this.connected;
  }

  async fetchTicker(symbol: string): Promise<Ticker> {
    this.ensureConnected();
    if (!this.exchange.fetchTicker) {
      throw new Error(`${this.name} does not support fetchTicker`);
    }
    const raw = await this.exchange.fetchTicker(symbol);
    return mapTicker(raw, symbol);
  }

  async fetchOrderBook(symbol: string, limit?: number): Promise<OrderBook> {
    this.ensureConnected();
    if (!this.exchange.fetchOrderBook) {
      throw new Error(`${this.name} does not support fetchOrderBook`);
    }
    const raw = await this.exchange.fetchOrderBook(symbol, limit);
    return {
      bids: raw.bids ?? [],
      asks: raw.asks ?? [],
      timestamp: raw.timestamp ?? Date.now(),
    };
  }

  async fetchOHLCV(
    symbol: string,
    timeframe: string,
    since?: number,
    limit?: number,
  ): Promise<OHLCV[]> {
    this.ensureConnected();
    if (!this.exchange.fetchOHLCV) {
      throw new Error(`${this.name} does not support fetchOHLCV`);
    }
    const raw = await this.exchange.fetchOHLCV(symbol, timeframe, since, limit);
    return raw.map(mapOHLCV);
  }

  async fetchBalance(): Promise<Balance[]> {
    this.ensureConnected();
    if (!this.exchange.fetchBalance) {
      throw new Error(`${this.name} does not support fetchBalance`);
    }
    const raw = await this.exchange.fetchBalance();
    return mapBalances(raw);
  }

  async fetchPositions(symbol?: string): Promise<Position[]> {
    this.ensureConnected();
    if (!this.exchange.fetchPositions) {
      throw new Error(`${this.name} does not support fetchPositions`);
    }
    const symbols = symbol ? [symbol] : undefined;
    const raw = await this.exchange.fetchPositions(symbols);
    return raw.map(mapPosition);
  }

  async createOrder(params: CreateOrderParams): Promise<Order> {
    this.ensureConnected();
    if (!this.exchange.createOrder) {
      throw new Error(`${this.name} does not support createOrder`);
    }

    const ccxtType = mapOrderTypeToCcxt(params.type);
    const ccxtParams: Record<string, unknown> = { ...params.params };

    if (params.stopPrice !== undefined) {
      ccxtParams['stopPrice'] = params.stopPrice;
    }

    const raw = await this.exchange.createOrder(
      params.symbol,
      ccxtType,
      params.side,
      params.amount,
      params.price,
      ccxtParams,
    );

    return mapOrder(raw);
  }

  async cancelOrder(orderId: string, symbol: string): Promise<Order> {
    this.ensureConnected();
    if (!this.exchange.cancelOrder) {
      throw new Error(`${this.name} does not support cancelOrder`);
    }
    const raw = await this.exchange.cancelOrder(orderId, symbol);
    return mapOrder(raw);
  }

  async cancelAllOrders(symbol?: string): Promise<Order[]> {
    this.ensureConnected();
    if (!this.exchange.cancelAllOrders) {
      throw new Error(`${this.name} does not support cancelAllOrders`);
    }
    const raw = await this.exchange.cancelAllOrders(symbol);
    return raw.map(mapOrder);
  }

  async fetchOrder(orderId: string, symbol: string): Promise<Order> {
    this.ensureConnected();
    if (!this.exchange.fetchOrder) {
      throw new Error(`${this.name} does not support fetchOrder`);
    }
    const raw = await this.exchange.fetchOrder(orderId, symbol);
    return mapOrder(raw);
  }

  async fetchOpenOrders(symbol?: string): Promise<Order[]> {
    this.ensureConnected();
    if (!this.exchange.fetchOpenOrders) {
      throw new Error(`${this.name} does not support fetchOpenOrders`);
    }
    const raw = await this.exchange.fetchOpenOrders(symbol);
    return raw.map(mapOrder);
  }

  private ensureConnected(): void {
    if (!this.connected) {
      throw new Error(`Adapter ${this.name} is not connected. Call connect() first.`);
    }
  }
}

// --- Mapping Functions ---

function mapTicker(raw: CcxtTicker, symbol: string): Ticker {
  return {
    symbol: raw.symbol ?? symbol,
    bid: raw.bid ?? 0,
    ask: raw.ask ?? 0,
    last: raw.last ?? 0,
    volume24h: raw.baseVolume ?? raw.quoteVolume ?? 0,
    timestamp: raw.timestamp ?? Date.now(),
  };
}

function mapOHLCV(entry: CcxtOHLCVEntry): OHLCV {
  return {
    timestamp: entry[0],
    open: entry[1],
    high: entry[2],
    low: entry[3],
    close: entry[4],
    volume: entry[5],
  };
}

function mapBalances(raw: CcxtBalance): Balance[] {
  const balances: Balance[] = [];
  const total = raw.total ?? {};
  const free = raw.free ?? {};
  const used = raw.used ?? {};

  for (const currency of Object.keys(total)) {
    const totalVal = total[currency] ?? 0;
    if (totalVal > 0) {
      balances.push({
        currency,
        free: free[currency] ?? 0,
        used: used[currency] ?? 0,
        total: totalVal,
      });
    }
  }

  return balances;
}

function mapOrder(raw: CcxtOrder): Order {
  return {
    id: raw.id ?? '',
    symbol: raw.symbol ?? '',
    type: mapOrderTypeFromCcxt(raw.type),
    side: (raw.side as 'buy' | 'sell') ?? 'buy',
    amount: raw.amount ?? 0,
    price: raw.price ?? undefined,
    stopPrice: raw.stopPrice ?? undefined,
    status: mapOrderStatus(raw.status),
    filled: raw.filled ?? 0,
    remaining: raw.remaining ?? 0,
    cost: raw.cost ?? 0,
    fee: raw.fee ? { currency: raw.fee.currency ?? '', cost: raw.fee.cost ?? 0 } : undefined,
    timestamp: raw.timestamp ?? Date.now(),
    clientOrderId: raw.clientOrderId ?? undefined,
  };
}

function mapPosition(raw: CcxtPosition): Position {
  const contractSize = raw.contractSize ?? 1;
  const contracts = raw.contracts ?? 0;

  return {
    symbol: raw.symbol ?? '',
    side: (raw.side as 'long' | 'short') ?? 'long',
    amount: contracts * contractSize,
    entryPrice: raw.entryPrice ?? 0,
    unrealizedPnl: raw.unrealizedPnl ?? 0,
    leverage: raw.leverage ?? 1,
    liquidationPrice: raw.liquidationPrice ?? undefined,
    marginType: raw.marginMode === 'isolated' ? 'isolated' : 'cross',
  };
}

function mapOrderTypeToCcxt(type: Order['type']): string {
  switch (type) {
    case 'market':
      return 'market';
    case 'limit':
      return 'limit';
    case 'stop':
      return 'stop';
    case 'stop_limit':
      return 'stopLimit';
    case 'trailing_stop':
      return 'trailingStop';
  }
}

function mapOrderTypeFromCcxt(type: string | undefined): Order['type'] {
  switch (type) {
    case 'market':
      return 'market';
    case 'limit':
      return 'limit';
    case 'stop':
      return 'stop';
    case 'stopLimit':
    case 'stop_limit':
      return 'stop_limit';
    case 'trailingStop':
    case 'trailing_stop':
      return 'trailing_stop';
    default:
      return 'market';
  }
}

function mapOrderStatus(status: string | undefined): Order['status'] {
  switch (status) {
    case 'open':
      return 'open';
    case 'closed':
      return 'closed';
    case 'canceled':
    case 'cancelled':
      return 'canceled';
    case 'expired':
      return 'expired';
    case 'rejected':
      return 'rejected';
    default:
      return 'open';
  }
}
