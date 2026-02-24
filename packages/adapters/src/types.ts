/**
 * @module types
 * Core type definitions for the exchange adapter interface.
 *
 * These types define a universal exchange adapter abstraction that works
 * across spot, futures, and margin trading on any exchange.
 */

// --- Core Market Data Types ---

/** OHLCV candlestick data point. */
export interface OHLCV {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Real-time ticker information for a trading pair. */
export interface Ticker {
  symbol: string;
  bid: number;
  ask: number;
  last: number;
  volume24h: number;
  timestamp: number;
}

/** Order book snapshot with bid/ask levels. */
export interface OrderBook {
  /** Array of [price, amount] tuples, sorted by price descending. */
  bids: [number, number][];
  /** Array of [price, amount] tuples, sorted by price ascending. */
  asks: [number, number][];
  timestamp: number;
}

// --- Account Types ---

/** Balance for a single currency. */
export interface Balance {
  currency: string;
  free: number;
  used: number;
  total: number;
}

/** An order on the exchange. */
export interface Order {
  id: string;
  symbol: string;
  type: 'market' | 'limit' | 'stop' | 'stop_limit' | 'trailing_stop';
  side: 'buy' | 'sell';
  amount: number;
  price?: number;
  stopPrice?: number;
  status: 'open' | 'closed' | 'canceled' | 'expired' | 'rejected';
  filled: number;
  remaining: number;
  cost: number;
  fee?: { currency: string; cost: number };
  timestamp: number;
  clientOrderId?: string;
}

/** An open position (for futures/margin). */
export interface Position {
  symbol: string;
  side: 'long' | 'short';
  amount: number;
  entryPrice: number;
  unrealizedPnl: number;
  leverage: number;
  liquidationPrice?: number;
  marginType?: 'cross' | 'isolated';
}

/** A completed trade execution. */
export interface TradeEvent {
  id: string;
  orderId: string;
  symbol: string;
  side: 'buy' | 'sell';
  amount: number;
  price: number;
  cost: number;
  fee: { currency: string; cost: number };
  timestamp: number;
}

// --- Adapter Interface ---

/** Parameters for creating an order. */
export interface CreateOrderParams {
  symbol: string;
  type: Order['type'];
  side: Order['side'];
  amount: number;
  price?: number;
  stopPrice?: number;
  /** Exchange-specific parameters. */
  params?: Record<string, unknown>;
}

/**
 * Universal exchange adapter interface.
 *
 * All exchange integrations (CCXT, paper trading, etc.) implement this
 * interface to provide a consistent API for the OSS runtime.
 */
export interface ExchangeAdapter {
  /** Exchange identifier (e.g. 'binance', 'paper'). */
  readonly name: string;
  /** Trading mode. */
  readonly type: 'spot' | 'futures' | 'margin';

  // --- Connection ---
  /** Establish connection to the exchange. */
  connect(): Promise<void>;
  /** Disconnect from the exchange. */
  disconnect(): Promise<void>;
  /** Check if currently connected. */
  isConnected(): boolean;

  // --- Market Data ---
  /** Fetch current ticker for a symbol. */
  fetchTicker(symbol: string): Promise<Ticker>;
  /** Fetch order book for a symbol. */
  fetchOrderBook(symbol: string, limit?: number): Promise<OrderBook>;
  /** Fetch OHLCV candles for a symbol and timeframe. */
  fetchOHLCV(symbol: string, timeframe: string, since?: number, limit?: number): Promise<OHLCV[]>;

  // --- Account ---
  /** Fetch all currency balances. */
  fetchBalance(): Promise<Balance[]>;
  /** Fetch open positions. */
  fetchPositions(symbol?: string): Promise<Position[]>;

  // --- Orders ---
  /** Create a new order. */
  createOrder(params: CreateOrderParams): Promise<Order>;
  /** Cancel an order by ID. */
  cancelOrder(orderId: string, symbol: string): Promise<Order>;
  /** Cancel all open orders, optionally filtered by symbol. */
  cancelAllOrders(symbol?: string): Promise<Order[]>;
  /** Fetch a specific order by ID. */
  fetchOrder(orderId: string, symbol: string): Promise<Order>;
  /** Fetch all open orders, optionally filtered by symbol. */
  fetchOpenOrders(symbol?: string): Promise<Order[]>;

  // --- Subscriptions (optional) ---
  /** Subscribe to real-time ticker updates. Returns unsubscribe function. */
  subscribeTicker?(symbol: string, callback: (ticker: Ticker) => void): () => void;
  /** Subscribe to real-time order book updates. Returns unsubscribe function. */
  subscribeOrderBook?(symbol: string, callback: (book: OrderBook) => void): () => void;
  /** Subscribe to real-time trade events. Returns unsubscribe function. */
  subscribeTrades?(symbol: string, callback: (trade: TradeEvent) => void): () => void;
}

// --- Adapter Configuration ---

/** Configuration for creating an exchange adapter. */
export interface AdapterConfig {
  /** Exchange name (e.g. 'binance', 'bybit', 'okx', 'paper'). */
  exchange: string;
  /** Trading mode. Defaults to 'spot'. */
  type?: 'spot' | 'futures' | 'margin';
  /** API key for authentication. */
  apiKey?: string;
  /** API secret for authentication. */
  secret?: string;
  /** Passphrase (required by some exchanges like OKX). */
  passphrase?: string;
  /** Use testnet/sandbox mode. */
  testnet?: boolean;
  /** Additional exchange-specific options. */
  options?: Record<string, unknown>;
}

// --- Paper Adapter Configuration ---

/** Configuration for the paper trading adapter. */
export interface PaperAdapterConfig {
  /** Initial balances by currency. */
  initialBalances?: Record<string, number>;
  /** Slippage as a fraction (e.g. 0.001 = 0.1%). */
  slippage?: number;
  /** Simulated latency in milliseconds. */
  latencyMs?: number;
  /** Commission rate as a fraction (e.g. 0.001 = 0.1%). */
  commissionRate?: number;
  /** Trading mode. */
  type?: 'spot' | 'futures' | 'margin';
}

// --- OSS Amount Types for Order Sizing ---

/** OSS amount specification for order sizing. */
export type OssAmount =
  | { type: 'fixed_quote'; value: number }
  | { type: 'fixed_base'; value: number }
  | { type: 'percent_of_portfolio'; value: number }
  | { type: 'all_available' }
  | { type: 'risk_based'; risk_percent: number; stop_distance: number };
