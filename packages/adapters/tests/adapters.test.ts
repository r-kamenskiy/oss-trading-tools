import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  PaperAdapter,
  CcxtAdapter,
  createAdapter,
  createCcxtAdapter,
  createPaperAdapter,
  normalizeSymbol,
  normalizeTimeframe,
  parseSymbol,
  parseTimeframe,
  timeframeToMs,
  calculateOrderSize,
} from '../src/index.js';
import type {
  Balance,
  OssAmount,
  Ticker,
  OHLCV,
  PaperAdapterConfig,
} from '../src/index.js';
import type { CcxtExchangeInstance } from '../src/ccxt-adapter.js';

// ================================================================
// Paper Adapter Tests (30+ tests)
// ================================================================

describe('PaperAdapter', () => {
  let adapter: PaperAdapter;

  beforeEach(() => {
    adapter = new PaperAdapter({
      initialBalances: { USDT: 10000, BTC: 1.0 },
      commissionRate: 0.001,
    });
  });

  describe('connection', () => {
    it('should not be connected initially', () => {
      expect(adapter.isConnected()).toBe(false);
    });

    it('should connect successfully', async () => {
      await adapter.connect();
      expect(adapter.isConnected()).toBe(true);
    });

    it('should disconnect successfully', async () => {
      await adapter.connect();
      await adapter.disconnect();
      expect(adapter.isConnected()).toBe(false);
    });

    it('should have name "paper"', () => {
      expect(adapter.name).toBe('paper');
    });

    it('should default to spot type', () => {
      expect(adapter.type).toBe('spot');
    });

    it('should respect configured type', () => {
      const futuresAdapter = new PaperAdapter({ type: 'futures' });
      expect(futuresAdapter.type).toBe('futures');
    });

    it('should throw when calling methods before connecting', async () => {
      await expect(adapter.fetchBalance()).rejects.toThrow('not connected');
    });
  });

  describe('balance', () => {
    beforeEach(async () => {
      await adapter.connect();
    });

    it('should return initial balances', async () => {
      const balances = await adapter.fetchBalance();
      expect(balances).toHaveLength(2);

      const usdt = balances.find((b) => b.currency === 'USDT');
      expect(usdt).toBeDefined();
      expect(usdt!.free).toBe(10000);
      expect(usdt!.total).toBe(10000);
      expect(usdt!.used).toBe(0);

      const btc = balances.find((b) => b.currency === 'BTC');
      expect(btc).toBeDefined();
      expect(btc!.free).toBe(1.0);
      expect(btc!.total).toBe(1.0);
    });

    it('should return empty array when no initial balances', async () => {
      const emptyAdapter = new PaperAdapter();
      await emptyAdapter.connect();
      const balances = await emptyAdapter.fetchBalance();
      expect(balances).toHaveLength(0);
    });
  });

  describe('market data', () => {
    beforeEach(async () => {
      await adapter.connect();
      adapter.setTicker('BTC/USDT', {
        symbol: 'BTC/USDT',
        bid: 49990,
        ask: 50010,
        last: 50000,
        volume24h: 1000,
        timestamp: Date.now(),
      });
    });

    it('should return seeded ticker data', async () => {
      const ticker = await adapter.fetchTicker('BTC/USDT');
      expect(ticker.symbol).toBe('BTC/USDT');
      expect(ticker.last).toBe(50000);
      expect(ticker.bid).toBe(49990);
      expect(ticker.ask).toBe(50010);
    });

    it('should throw for unknown symbol ticker', async () => {
      await expect(adapter.fetchTicker('ETH/USDT')).rejects.toThrow(
        'No market data',
      );
    });

    it('should return seeded OHLCV data', async () => {
      const candles: OHLCV[] = [
        { timestamp: 1000, open: 100, high: 110, low: 90, close: 105, volume: 50 },
        { timestamp: 2000, open: 105, high: 115, low: 95, close: 110, volume: 60 },
        { timestamp: 3000, open: 110, high: 120, low: 100, close: 115, volume: 70 },
      ];
      adapter.setOHLCV('BTC/USDT', candles);

      const result = await adapter.fetchOHLCV('BTC/USDT', '1h');
      expect(result).toHaveLength(3);
      expect(result[0]!.close).toBe(105);
    });

    it('should filter OHLCV by since parameter', async () => {
      const candles: OHLCV[] = [
        { timestamp: 1000, open: 100, high: 110, low: 90, close: 105, volume: 50 },
        { timestamp: 2000, open: 105, high: 115, low: 95, close: 110, volume: 60 },
        { timestamp: 3000, open: 110, high: 120, low: 100, close: 115, volume: 70 },
      ];
      adapter.setOHLCV('BTC/USDT', candles);

      const result = await adapter.fetchOHLCV('BTC/USDT', '1h', 2000);
      expect(result).toHaveLength(2);
      expect(result[0]!.timestamp).toBe(2000);
    });

    it('should limit OHLCV results', async () => {
      const candles: OHLCV[] = [
        { timestamp: 1000, open: 100, high: 110, low: 90, close: 105, volume: 50 },
        { timestamp: 2000, open: 105, high: 115, low: 95, close: 110, volume: 60 },
        { timestamp: 3000, open: 110, high: 120, low: 100, close: 115, volume: 70 },
      ];
      adapter.setOHLCV('BTC/USDT', candles);

      const result = await adapter.fetchOHLCV('BTC/USDT', '1h', undefined, 2);
      expect(result).toHaveLength(2);
      expect(result[0]!.timestamp).toBe(2000);
    });

    it('should return seeded order book', async () => {
      adapter.setOrderBook('BTC/USDT', {
        bids: [[49990, 1.5], [49980, 2.0]],
        asks: [[50010, 1.0], [50020, 3.0]],
        timestamp: Date.now(),
      });

      const book = await adapter.fetchOrderBook('BTC/USDT');
      expect(book.bids).toHaveLength(2);
      expect(book.asks).toHaveLength(2);
      expect(book.bids[0]![0]).toBe(49990);
    });
  });

  describe('market orders', () => {
    beforeEach(async () => {
      await adapter.connect();
      adapter.setTicker('BTC/USDT', {
        symbol: 'BTC/USDT',
        bid: 49990,
        ask: 50010,
        last: 50000,
        volume24h: 1000,
        timestamp: Date.now(),
      });
    });

    it('should execute market buy order immediately', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 0.1,
      });

      expect(order.status).toBe('closed');
      expect(order.filled).toBe(0.1);
      expect(order.remaining).toBe(0);
      expect(order.type).toBe('market');
      expect(order.side).toBe('buy');
    });

    it('should update balances after market buy', async () => {
      await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 0.1,
      });

      const balances = await adapter.fetchBalance();
      const btc = balances.find((b) => b.currency === 'BTC');
      const usdt = balances.find((b) => b.currency === 'USDT');

      expect(btc!.free).toBeCloseTo(1.1, 5);
      // USDT should decrease by cost + commission
      expect(usdt!.free).toBeLessThan(10000);
    });

    it('should execute market sell order immediately', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'sell',
        amount: 0.5,
      });

      expect(order.status).toBe('closed');
      expect(order.filled).toBe(0.5);
    });

    it('should update balances after market sell', async () => {
      await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'sell',
        amount: 0.5,
      });

      const balances = await adapter.fetchBalance();
      const btc = balances.find((b) => b.currency === 'BTC');
      const usdt = balances.find((b) => b.currency === 'USDT');

      expect(btc!.free).toBeCloseTo(0.5, 5);
      // USDT should increase (minus commission)
      expect(usdt!.free).toBeGreaterThan(10000);
    });

    it('should throw on insufficient balance for buy', async () => {
      await expect(
        adapter.createOrder({
          symbol: 'BTC/USDT',
          type: 'market',
          side: 'buy',
          amount: 1.0, // Would cost ~50000, but we only have 10000
        }),
      ).rejects.toThrow('Insufficient USDT');
    });

    it('should throw on insufficient balance for sell', async () => {
      await expect(
        adapter.createOrder({
          symbol: 'BTC/USDT',
          type: 'market',
          side: 'sell',
          amount: 2.0, // Only have 1.0 BTC
        }),
      ).rejects.toThrow('Insufficient BTC');
    });

    it('should deduct commission on buy', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 0.1,
      });

      expect(order.fee).toBeDefined();
      expect(order.fee!.cost).toBeGreaterThan(0);
      expect(order.fee!.currency).toBe('USDT');
    });

    it('should deduct commission on sell', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'sell',
        amount: 0.1,
      });

      expect(order.fee).toBeDefined();
      expect(order.fee!.cost).toBeGreaterThan(0);
    });
  });

  describe('limit orders', () => {
    beforeEach(async () => {
      await adapter.connect();
      adapter.setTicker('BTC/USDT', {
        symbol: 'BTC/USDT',
        bid: 49990,
        ask: 50010,
        last: 50000,
        volume24h: 1000,
        timestamp: Date.now(),
      });
    });

    it('should create pending limit buy below market', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'buy',
        amount: 0.1,
        price: 48000,
      });

      expect(order.status).toBe('open');
      expect(order.price).toBe(48000);
      expect(order.filled).toBe(0);
    });

    it('should fill limit buy when price drops to limit', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'buy',
        amount: 0.1,
        price: 48000,
      });

      expect(order.status).toBe('open');

      // Price drops to trigger limit
      adapter.updatePrice('BTC/USDT', 47500);

      const filled = await adapter.fetchOrder(order.id, 'BTC/USDT');
      expect(filled.status).toBe('closed');
      expect(filled.filled).toBe(0.1);
    });

    it('should create pending limit sell above market', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'sell',
        amount: 0.1,
        price: 52000,
      });

      expect(order.status).toBe('open');
    });

    it('should fill limit sell when price rises to limit', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'sell',
        amount: 0.1,
        price: 52000,
      });

      adapter.updatePrice('BTC/USDT', 53000);

      const filled = await adapter.fetchOrder(order.id, 'BTC/USDT');
      expect(filled.status).toBe('closed');
      expect(filled.filled).toBe(0.1);
    });

    it('should immediately fill limit buy at or above market price', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'buy',
        amount: 0.1,
        price: 51000, // Above current 50000
      });

      expect(order.status).toBe('closed');
      expect(order.filled).toBe(0.1);
    });

    it('should immediately fill limit sell at or below market price', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'sell',
        amount: 0.1,
        price: 49000, // Below current 50000
      });

      expect(order.status).toBe('closed');
    });
  });

  describe('stop orders', () => {
    beforeEach(async () => {
      await adapter.connect();
      adapter.setTicker('BTC/USDT', {
        symbol: 'BTC/USDT',
        bid: 49990,
        ask: 50010,
        last: 50000,
        volume24h: 1000,
        timestamp: Date.now(),
      });
    });

    it('should create pending stop sell order', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'stop',
        side: 'sell',
        amount: 0.1,
        stopPrice: 48000,
      });

      expect(order.status).toBe('open');
      expect(order.stopPrice).toBe(48000);
    });

    it('should trigger stop sell when price drops below stopPrice', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'stop',
        side: 'sell',
        amount: 0.1,
        stopPrice: 48000,
      });

      adapter.updatePrice('BTC/USDT', 47000);

      const filled = await adapter.fetchOrder(order.id, 'BTC/USDT');
      expect(filled.status).toBe('closed');
      expect(filled.filled).toBe(0.1);
    });

    it('should trigger stop buy when price rises above stopPrice', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'stop',
        side: 'buy',
        amount: 0.05,
        stopPrice: 52000,
      });

      adapter.updatePrice('BTC/USDT', 53000);

      const filled = await adapter.fetchOrder(order.id, 'BTC/USDT');
      expect(filled.status).toBe('closed');
    });

    it('should release reserved funds when canceling stop buy', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'stop',
        side: 'buy',
        amount: 0.05,
        stopPrice: 52000,
      });

      const beforeCancel = await adapter.fetchBalance();
      const usdtBefore = beforeCancel.find((b) => b.currency === 'USDT');
      expect(usdtBefore!.used).toBeGreaterThan(0);
      expect(usdtBefore!.free).toBeLessThan(10000);

      await adapter.cancelOrder(order.id, 'BTC/USDT');

      const afterCancel = await adapter.fetchBalance();
      const usdtAfter = afterCancel.find((b) => b.currency === 'USDT');
      expect(usdtAfter!.used).toBeCloseTo(0, 10);
      expect(usdtAfter!.free).toBeCloseTo(10000, 10);
    });

    it('should release reserved funds when stop buy fills', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'stop',
        side: 'buy',
        amount: 0.05,
        stopPrice: 52000,
      });

      adapter.updatePrice('BTC/USDT', 53000);

      const filled = await adapter.fetchOrder(order.id, 'BTC/USDT');
      expect(filled.status).toBe('closed');

      const balances = await adapter.fetchBalance();
      const usdt = balances.find((b) => b.currency === 'USDT');
      expect(usdt!.used).toBeCloseTo(0, 10);
    });

    it('should trigger stop_limit sell and fill when price meets limit', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'stop_limit',
        side: 'sell',
        amount: 0.1,
        price: 47500,
        stopPrice: 48000,
      });

      adapter.updatePrice('BTC/USDT', 47000);

      const stillOpen = await adapter.fetchOrder(order.id, 'BTC/USDT');
      expect(stillOpen.status).toBe('open');

      adapter.updatePrice('BTC/USDT', 47500);

      const filled = await adapter.fetchOrder(order.id, 'BTC/USDT');
      expect(filled.status).toBe('closed');

      const balances = await adapter.fetchBalance();
      const btc = balances.find((b) => b.currency === 'BTC');
      expect(btc!.used).toBeCloseTo(0, 10);
    });
  });

  describe('cancel orders', () => {
    beforeEach(async () => {
      await adapter.connect();
      adapter.setTicker('BTC/USDT', {
        symbol: 'BTC/USDT',
        bid: 49990,
        ask: 50010,
        last: 50000,
        volume24h: 1000,
        timestamp: Date.now(),
      });
    });

    it('should cancel a pending order', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'buy',
        amount: 0.1,
        price: 45000,
      });

      const canceled = await adapter.cancelOrder(order.id, 'BTC/USDT');
      expect(canceled.status).toBe('canceled');
    });

    it('should throw when canceling non-existent order', async () => {
      await expect(
        adapter.cancelOrder('non-existent', 'BTC/USDT'),
      ).rejects.toThrow('Order not found');
    });

    it('should throw when canceling already filled order', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 0.1,
      });

      await expect(
        adapter.cancelOrder(order.id, 'BTC/USDT'),
      ).rejects.toThrow('Cannot cancel');
    });

    it('should cancel all open orders', async () => {
      await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'buy',
        amount: 0.05,
        price: 45000,
      });
      await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'buy',
        amount: 0.05,
        price: 44000,
      });

      const canceled = await adapter.cancelAllOrders();
      expect(canceled).toHaveLength(2);

      const openOrders = await adapter.fetchOpenOrders();
      expect(openOrders).toHaveLength(0);
    });

    it('should cancel all orders for a specific symbol only', async () => {
      adapter.setTicker('ETH/USDT', {
        symbol: 'ETH/USDT',
        bid: 3000,
        ask: 3010,
        last: 3005,
        volume24h: 5000,
        timestamp: Date.now(),
      });

      await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'buy',
        amount: 0.05,
        price: 45000,
      });
      await adapter.createOrder({
        symbol: 'ETH/USDT',
        type: 'limit',
        side: 'buy',
        amount: 1.0,
        price: 2800,
      });

      const canceled = await adapter.cancelAllOrders('BTC/USDT');
      expect(canceled).toHaveLength(1);
      expect(canceled[0]!.symbol).toBe('BTC/USDT');

      const openOrders = await adapter.fetchOpenOrders();
      expect(openOrders).toHaveLength(1);
      expect(openOrders[0]!.symbol).toBe('ETH/USDT');
    });
  });

  describe('order queries', () => {
    beforeEach(async () => {
      await adapter.connect();
      adapter.setTicker('BTC/USDT', {
        symbol: 'BTC/USDT',
        bid: 49990,
        ask: 50010,
        last: 50000,
        volume24h: 1000,
        timestamp: Date.now(),
      });
    });

    it('should fetch open orders', async () => {
      await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'buy',
        amount: 0.05,
        price: 45000,
      });
      await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 0.01,
      });

      const openOrders = await adapter.fetchOpenOrders();
      expect(openOrders).toHaveLength(1);
      expect(openOrders[0]!.type).toBe('limit');
    });

    it('should fetch order by ID', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 0.1,
      });

      const fetched = await adapter.fetchOrder(order.id, 'BTC/USDT');
      expect(fetched.id).toBe(order.id);
      expect(fetched.status).toBe('closed');
    });

    it('should throw for non-existent order ID', async () => {
      await expect(
        adapter.fetchOrder('999', 'BTC/USDT'),
      ).rejects.toThrow('Order not found');
    });
  });

  describe('slippage simulation', () => {
    it('should apply slippage to market buy orders', async () => {
      const slippageAdapter = new PaperAdapter({
        initialBalances: { USDT: 100000, BTC: 1 },
        slippage: 0.01, // 1% slippage
      });
      await slippageAdapter.connect();
      slippageAdapter.setTicker('BTC/USDT', {
        symbol: 'BTC/USDT',
        bid: 50000,
        ask: 50000,
        last: 50000,
        volume24h: 1000,
        timestamp: Date.now(),
      });

      const order = await slippageAdapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 0.1,
      });

      // Price should be higher due to slippage for buy
      expect(order.price).toBeCloseTo(50500, 0); // 50000 * 1.01
    });

    it('should apply slippage to market sell orders', async () => {
      const slippageAdapter = new PaperAdapter({
        initialBalances: { USDT: 100000, BTC: 1 },
        slippage: 0.01,
      });
      await slippageAdapter.connect();
      slippageAdapter.setTicker('BTC/USDT', {
        symbol: 'BTC/USDT',
        bid: 50000,
        ask: 50000,
        last: 50000,
        volume24h: 1000,
        timestamp: Date.now(),
      });

      const order = await slippageAdapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'sell',
        amount: 0.1,
      });

      // Price should be lower due to slippage for sell
      expect(order.price).toBeCloseTo(49500, 0); // 50000 * 0.99
    });
  });

  describe('positions (futures mode)', () => {
    let futuresAdapter: PaperAdapter;

    beforeEach(async () => {
      futuresAdapter = new PaperAdapter({
        initialBalances: { USDT: 50000, BTC: 2.0 },
        type: 'futures',
      });
      await futuresAdapter.connect();
      futuresAdapter.setTicker('BTC/USDT', {
        symbol: 'BTC/USDT',
        bid: 49990,
        ask: 50010,
        last: 50000,
        volume24h: 1000,
        timestamp: Date.now(),
      });
    });

    it('should create long position on buy', async () => {
      await futuresAdapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 0.5,
      });

      const positions = await futuresAdapter.fetchPositions();
      expect(positions).toHaveLength(1);
      expect(positions[0]!.side).toBe('long');
      expect(positions[0]!.amount).toBe(0.5);
    });

    it('should create short position on sell', async () => {
      await futuresAdapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'sell',
        amount: 0.5,
      });

      const positions = await futuresAdapter.fetchPositions();
      expect(positions).toHaveLength(1);
      expect(positions[0]!.side).toBe('short');
      expect(positions[0]!.amount).toBe(0.5);
    });

    it('should calculate PnL for long position', async () => {
      await futuresAdapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 1.0,
      });

      // Price goes up
      futuresAdapter.updatePrice('BTC/USDT', 52000);

      const positions = await futuresAdapter.fetchPositions();
      expect(positions[0]!.unrealizedPnl).toBeGreaterThan(0);
    });

    it('should calculate PnL for short position', async () => {
      await futuresAdapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'sell',
        amount: 1.0,
      });

      // Price goes down = profit for short
      futuresAdapter.updatePrice('BTC/USDT', 48000);

      const positions = await futuresAdapter.fetchPositions();
      expect(positions[0]!.unrealizedPnl).toBeGreaterThan(0);
    });

    it('should filter positions by symbol', async () => {
      await futuresAdapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 0.5,
      });

      const btcPositions = await futuresAdapter.fetchPositions('BTC/USDT');
      expect(btcPositions).toHaveLength(1);

      const ethPositions = await futuresAdapter.fetchPositions('ETH/USDT');
      expect(ethPositions).toHaveLength(0);
    });
  });

  describe('multiple orders', () => {
    beforeEach(async () => {
      await adapter.connect();
      adapter.setTicker('BTC/USDT', {
        symbol: 'BTC/USDT',
        bid: 49990,
        ask: 50010,
        last: 50000,
        volume24h: 1000,
        timestamp: Date.now(),
      });
    });

    it('should handle multiple sequential orders', async () => {
      // Buy 0.1 BTC
      const buy1 = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 0.05,
      });
      expect(buy1.status).toBe('closed');

      // Buy another 0.05 BTC
      const buy2 = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 0.05,
      });
      expect(buy2.status).toBe('closed');

      // Check balance reflects both buys
      const balances = await adapter.fetchBalance();
      const btc = balances.find((b) => b.currency === 'BTC');
      expect(btc!.free).toBeCloseTo(1.1, 5);
    });

    it('should assign unique order IDs', async () => {
      const order1 = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 0.01,
      });
      const order2 = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 0.01,
      });

      expect(order1.id).not.toBe(order2.id);
    });
  });
});

// ================================================================
// CCXT Adapter Tests (20+ tests)
// ================================================================

describe('CcxtAdapter', () => {
  function createMockExchange(
    overrides: Partial<CcxtExchangeInstance> = {},
  ): CcxtExchangeInstance {
    return {
      id: 'binance',
      loadMarkets: vi.fn().mockResolvedValue({}),
      fetchTicker: vi.fn().mockResolvedValue({
        symbol: 'BTC/USDT',
        bid: 49990,
        ask: 50010,
        last: 50000,
        baseVolume: 1000,
        timestamp: 1700000000000,
      }),
      fetchOrderBook: vi.fn().mockResolvedValue({
        bids: [[49990, 1.5]],
        asks: [[50010, 2.0]],
        timestamp: 1700000000000,
      }),
      fetchOHLCV: vi.fn().mockResolvedValue([
        [1700000000000, 49000, 50000, 48500, 49800, 100],
        [1700003600000, 49800, 51000, 49500, 50500, 120],
      ]),
      fetchBalance: vi.fn().mockResolvedValue({
        total: { BTC: 1.5, USDT: 10000 },
        free: { BTC: 1.0, USDT: 8000 },
        used: { BTC: 0.5, USDT: 2000 },
      }),
      fetchPositions: vi.fn().mockResolvedValue([
        {
          symbol: 'BTC/USDT',
          side: 'long',
          contracts: 10,
          contractSize: 0.01,
          entryPrice: 49000,
          unrealizedPnl: 100,
          leverage: 5,
          liquidationPrice: 45000,
          marginMode: 'isolated',
        },
      ]),
      createOrder: vi.fn().mockResolvedValue({
        id: 'order-123',
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'buy',
        amount: 0.1,
        price: 49500,
        status: 'open',
        filled: 0,
        remaining: 0.1,
        cost: 0,
        timestamp: 1700000000000,
      }),
      cancelOrder: vi.fn().mockResolvedValue({
        id: 'order-123',
        symbol: 'BTC/USDT',
        status: 'canceled',
        filled: 0,
        remaining: 0.1,
        cost: 0,
        timestamp: 1700000000000,
      }),
      cancelAllOrders: vi.fn().mockResolvedValue([
        {
          id: 'order-1',
          symbol: 'BTC/USDT',
          status: 'canceled',
          filled: 0,
          remaining: 0.1,
          cost: 0,
          timestamp: 1700000000000,
        },
      ]),
      fetchOrder: vi.fn().mockResolvedValue({
        id: 'order-123',
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'buy',
        amount: 0.1,
        price: 49500,
        status: 'closed',
        filled: 0.1,
        remaining: 0,
        cost: 4950,
        fee: { currency: 'USDT', cost: 4.95 },
        timestamp: 1700000000000,
      }),
      fetchOpenOrders: vi.fn().mockResolvedValue([
        {
          id: 'order-456',
          symbol: 'BTC/USDT',
          type: 'limit',
          side: 'sell',
          amount: 0.5,
          price: 55000,
          status: 'open',
          filled: 0,
          remaining: 0.5,
          cost: 0,
          timestamp: 1700000000000,
        },
      ]),
      close: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    };
  }

  describe('constructor', () => {
    it('should set name from exchange id', () => {
      const mock = createMockExchange();
      const adapter = new CcxtAdapter(mock);
      expect(adapter.name).toBe('binance');
    });

    it('should default to spot type', () => {
      const mock = createMockExchange();
      const adapter = new CcxtAdapter(mock);
      expect(adapter.type).toBe('spot');
    });

    it('should accept custom type', () => {
      const mock = createMockExchange();
      const adapter = new CcxtAdapter(mock, 'futures');
      expect(adapter.type).toBe('futures');
    });

    it('should handle missing exchange id', () => {
      const mock = createMockExchange({ id: '' });
      const adapter = new CcxtAdapter(mock);
      expect(adapter.name).toBe('unknown');
    });
  });

  describe('connection', () => {
    it('should call loadMarkets on connect', async () => {
      const mock = createMockExchange();
      const adapter = new CcxtAdapter(mock);
      await adapter.connect();

      expect(mock.loadMarkets).toHaveBeenCalled();
      expect(adapter.isConnected()).toBe(true);
    });

    it('should call close on disconnect', async () => {
      const mock = createMockExchange();
      const adapter = new CcxtAdapter(mock);
      await adapter.connect();
      await adapter.disconnect();

      expect(mock.close).toHaveBeenCalled();
      expect(adapter.isConnected()).toBe(false);
    });

    it('should throw when calling methods before connecting', async () => {
      const mock = createMockExchange();
      const adapter = new CcxtAdapter(mock);

      await expect(adapter.fetchTicker('BTC/USDT')).rejects.toThrow(
        'not connected',
      );
    });
  });

  describe('market data', () => {
    let adapter: CcxtAdapter;
    let mock: CcxtExchangeInstance;

    beforeEach(async () => {
      mock = createMockExchange();
      adapter = new CcxtAdapter(mock);
      await adapter.connect();
    });

    it('should fetch ticker and map response', async () => {
      const ticker = await adapter.fetchTicker('BTC/USDT');

      expect(mock.fetchTicker).toHaveBeenCalledWith('BTC/USDT');
      expect(ticker.symbol).toBe('BTC/USDT');
      expect(ticker.last).toBe(50000);
      expect(ticker.bid).toBe(49990);
      expect(ticker.ask).toBe(50010);
      expect(ticker.volume24h).toBe(1000);
      expect(ticker.timestamp).toBe(1700000000000);
    });

    it('should fetch order book and map response', async () => {
      const book = await adapter.fetchOrderBook('BTC/USDT', 10);

      expect(mock.fetchOrderBook).toHaveBeenCalledWith('BTC/USDT', 10);
      expect(book.bids).toEqual([[49990, 1.5]]);
      expect(book.asks).toEqual([[50010, 2.0]]);
    });

    it('should fetch OHLCV and map response', async () => {
      const candles = await adapter.fetchOHLCV('BTC/USDT', '1h', 1700000000000, 100);

      expect(mock.fetchOHLCV).toHaveBeenCalledWith(
        'BTC/USDT',
        '1h',
        1700000000000,
        100,
      );
      expect(candles).toHaveLength(2);
      expect(candles[0]).toEqual({
        timestamp: 1700000000000,
        open: 49000,
        high: 50000,
        low: 48500,
        close: 49800,
        volume: 100,
      });
    });
  });

  describe('account', () => {
    let adapter: CcxtAdapter;
    let mock: CcxtExchangeInstance;

    beforeEach(async () => {
      mock = createMockExchange();
      adapter = new CcxtAdapter(mock);
      await adapter.connect();
    });

    it('should fetch balance and map response', async () => {
      const balances = await adapter.fetchBalance();

      expect(mock.fetchBalance).toHaveBeenCalled();
      expect(balances).toHaveLength(2);

      const btc = balances.find((b) => b.currency === 'BTC');
      expect(btc).toEqual({
        currency: 'BTC',
        free: 1.0,
        used: 0.5,
        total: 1.5,
      });
    });

    it('should fetch positions and map response', async () => {
      const positions = await adapter.fetchPositions('BTC/USDT');

      expect(mock.fetchPositions).toHaveBeenCalledWith(['BTC/USDT']);
      expect(positions).toHaveLength(1);
      expect(positions[0]).toEqual({
        symbol: 'BTC/USDT',
        side: 'long',
        amount: 0.1, // 10 contracts * 0.01 contractSize
        entryPrice: 49000,
        unrealizedPnl: 100,
        leverage: 5,
        liquidationPrice: 45000,
        marginType: 'isolated',
      });
    });
  });

  describe('orders', () => {
    let adapter: CcxtAdapter;
    let mock: CcxtExchangeInstance;

    beforeEach(async () => {
      mock = createMockExchange();
      adapter = new CcxtAdapter(mock);
      await adapter.connect();
    });

    it('should create order and map response', async () => {
      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'buy',
        amount: 0.1,
        price: 49500,
      });

      expect(mock.createOrder).toHaveBeenCalledWith(
        'BTC/USDT',
        'limit',
        'buy',
        0.1,
        49500,
        {},
      );
      expect(order.id).toBe('order-123');
      expect(order.status).toBe('open');
    });

    it('should pass stop price as param', async () => {
      await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'stop',
        side: 'sell',
        amount: 0.1,
        stopPrice: 48000,
      });

      expect(mock.createOrder).toHaveBeenCalledWith(
        'BTC/USDT',
        'stop',
        'sell',
        0.1,
        undefined,
        { stopPrice: 48000 },
      );
    });

    it('should cancel order', async () => {
      const canceled = await adapter.cancelOrder('order-123', 'BTC/USDT');

      expect(mock.cancelOrder).toHaveBeenCalledWith('order-123', 'BTC/USDT');
      expect(canceled.status).toBe('canceled');
    });

    it('should cancel all orders', async () => {
      const canceled = await adapter.cancelAllOrders('BTC/USDT');

      expect(mock.cancelAllOrders).toHaveBeenCalledWith('BTC/USDT');
      expect(canceled).toHaveLength(1);
    });

    it('should fetch order by ID', async () => {
      const order = await adapter.fetchOrder('order-123', 'BTC/USDT');

      expect(mock.fetchOrder).toHaveBeenCalledWith('order-123', 'BTC/USDT');
      expect(order.status).toBe('closed');
      expect(order.fee).toEqual({ currency: 'USDT', cost: 4.95 });
    });

    it('should fetch open orders', async () => {
      const orders = await adapter.fetchOpenOrders('BTC/USDT');

      expect(mock.fetchOpenOrders).toHaveBeenCalledWith('BTC/USDT');
      expect(orders).toHaveLength(1);
      expect(orders[0]!.id).toBe('order-456');
    });
  });

  describe('error handling', () => {
    it('should propagate network errors', async () => {
      const mock = createMockExchange({
        fetchTicker: vi.fn().mockRejectedValue(new Error('Network timeout')),
      });
      const adapter = new CcxtAdapter(mock);
      await adapter.connect();

      await expect(adapter.fetchTicker('BTC/USDT')).rejects.toThrow(
        'Network timeout',
      );
    });

    it('should throw when exchange does not support method', async () => {
      const mock = createMockExchange({
        fetchPositions: undefined,
      });
      const adapter = new CcxtAdapter(mock);
      await adapter.connect();

      await expect(adapter.fetchPositions()).rejects.toThrow(
        'does not support fetchPositions',
      );
    });

    it('should map order type correctly (stop_limit)', async () => {
      const mock = createMockExchange({
        createOrder: vi.fn().mockResolvedValue({
          id: 'sl-1',
          type: 'stopLimit',
          side: 'sell',
          status: 'open',
          filled: 0,
          remaining: 0.1,
          cost: 0,
          timestamp: Date.now(),
        }),
      });
      const adapter = new CcxtAdapter(mock);
      await adapter.connect();

      const order = await adapter.createOrder({
        symbol: 'BTC/USDT',
        type: 'stop_limit',
        side: 'sell',
        amount: 0.1,
        price: 47000,
        stopPrice: 48000,
      });

      expect(mock.createOrder).toHaveBeenCalledWith(
        'BTC/USDT',
        'stopLimit',
        'sell',
        0.1,
        47000,
        { stopPrice: 48000 },
      );
      expect(order.type).toBe('stop_limit');
    });
  });
});

// ================================================================
// Adapter Factory Tests (5+ tests)
// ================================================================

describe('Adapter Factory', () => {
  it('should create paper adapter via createAdapter', () => {
    const adapter = createAdapter({
      exchange: 'paper',
      options: { initialBalances: { USDT: 5000 } },
    });
    expect(adapter.name).toBe('paper');
    expect(adapter.type).toBe('spot');
  });

  it('should create paper adapter with type', () => {
    const adapter = createAdapter({
      exchange: 'paper',
      type: 'futures',
    });
    expect(adapter.type).toBe('futures');
  });

  it('should create CCXT adapter with injected exchange', () => {
    const mockExchange = { id: 'bybit' } as CcxtExchangeInstance;
    const adapter = createAdapter({
      exchange: 'bybit',
      type: 'futures',
      options: { ccxtExchange: mockExchange },
    });
    expect(adapter.name).toBe('bybit');
    expect(adapter.type).toBe('futures');
  });

  it('should throw for unknown exchange without ccxt instance', () => {
    expect(() =>
      createAdapter({ exchange: 'binance' }),
    ).toThrow('Cannot create adapter');
    expect(() =>
      createAdapter({ exchange: 'binance' }),
    ).toThrow('ccxt');
  });

  it('should create CCXT adapter via createCcxtAdapter', () => {
    const mockExchange = { id: 'okx' } as CcxtExchangeInstance;
    const adapter = createCcxtAdapter(mockExchange, 'margin');
    expect(adapter.name).toBe('okx');
    expect(adapter.type).toBe('margin');
  });

  it('should create paper adapter via createPaperAdapter', async () => {
    const adapter = createPaperAdapter({
      initialBalances: { USDT: 20000 },
      commissionRate: 0.0005,
    });
    expect(adapter.name).toBe('paper');
    await adapter.connect();
    const balances = await adapter.fetchBalance();
    const usdt = balances.find((b) => b.currency === 'USDT');
    expect(usdt!.total).toBe(20000);
  });
});

// ================================================================
// Utils Tests (15+ tests)
// ================================================================

describe('Utils', () => {
  describe('parseSymbol', () => {
    it('should parse slash-separated symbol', () => {
      expect(parseSymbol('BTC/USDT')).toEqual({ base: 'BTC', quote: 'USDT' });
    });

    it('should parse hyphen-separated symbol', () => {
      expect(parseSymbol('BTC-USDT')).toEqual({ base: 'BTC', quote: 'USDT' });
    });

    it('should parse concatenated symbol', () => {
      expect(parseSymbol('BTCUSDT')).toEqual({ base: 'BTC', quote: 'USDT' });
    });

    it('should parse ETH/BTC', () => {
      expect(parseSymbol('ETHBTC')).toEqual({ base: 'ETH', quote: 'BTC' });
    });

    it('should throw for invalid symbol', () => {
      expect(() => parseSymbol('X')).toThrow('Cannot parse');
    });
  });

  describe('normalizeSymbol', () => {
    it('should convert to ccxt format', () => {
      expect(normalizeSymbol('BTCUSDT', 'ccxt')).toBe('BTC/USDT');
    });

    it('should convert to oss format (same as ccxt)', () => {
      expect(normalizeSymbol('BTC-USDT', 'oss')).toBe('BTC/USDT');
    });

    it('should convert to base-quote format', () => {
      expect(normalizeSymbol('BTC/USDT', 'base-quote')).toBe('BTC-USDT');
    });

    it('should convert to concat format', () => {
      expect(normalizeSymbol('BTC/USDT', 'concat')).toBe('BTCUSDT');
    });

    it('should handle round-trip conversions', () => {
      const original = 'BTC/USDT';
      const concat = normalizeSymbol(original, 'concat');
      const backToSlash = normalizeSymbol(concat, 'ccxt');
      expect(backToSlash).toBe(original);
    });

    it('should handle USDC pairs', () => {
      expect(normalizeSymbol('ETHUSDC', 'ccxt')).toBe('ETH/USDC');
    });

    it('should handle USD pairs', () => {
      expect(normalizeSymbol('BTCUSD', 'ccxt')).toBe('BTC/USD');
    });
  });

  describe('normalizeTimeframe', () => {
    it('should normalize uppercase to lowercase', () => {
      expect(normalizeTimeframe('1H')).toBe('1h');
    });

    it('should normalize minutes to canonical form', () => {
      expect(normalizeTimeframe('60')).toBe('1h');
    });

    it('should normalize 1440 minutes to 1d', () => {
      expect(normalizeTimeframe('1440')).toBe('1d');
    });

    it('should keep canonical forms unchanged', () => {
      expect(normalizeTimeframe('1m')).toBe('1m');
      expect(normalizeTimeframe('5m')).toBe('5m');
      expect(normalizeTimeframe('4h')).toBe('4h');
      expect(normalizeTimeframe('1d')).toBe('1d');
      expect(normalizeTimeframe('1w')).toBe('1w');
    });

    it('should normalize 4H to 4h', () => {
      expect(normalizeTimeframe('4H')).toBe('4h');
    });

    it('should throw for invalid timeframe', () => {
      expect(() => normalizeTimeframe('invalid')).toThrow('Invalid timeframe');
    });
  });

  describe('timeframeToMs', () => {
    it('should convert 1m to milliseconds', () => {
      expect(timeframeToMs('1m')).toBe(60000);
    });

    it('should convert 1h to milliseconds', () => {
      expect(timeframeToMs('1h')).toBe(3600000);
    });

    it('should convert 1d to milliseconds', () => {
      expect(timeframeToMs('1d')).toBe(86400000);
    });
  });

  describe('calculateOrderSize', () => {
    const balances: Balance[] = [
      { currency: 'USDT', free: 8000, used: 2000, total: 10000 },
      { currency: 'BTC', free: 0.5, used: 0, total: 0.5 },
    ];
    const price = 50000;

    it('should calculate fixed_quote size', () => {
      const amount: OssAmount = { type: 'fixed_quote', value: 1000 };
      const size = calculateOrderSize(amount, balances, price, 'USDT');
      expect(size).toBeCloseTo(0.02, 10);
    });

    it('should calculate fixed_base size', () => {
      const amount: OssAmount = { type: 'fixed_base', value: 0.5 };
      const size = calculateOrderSize(amount, balances, price, 'USDT');
      expect(size).toBe(0.5);
    });

    it('should calculate percent_of_portfolio size', () => {
      const amount: OssAmount = { type: 'percent_of_portfolio', value: 10 };
      // 10% of 10000 USDT = 1000 USDT / 50000 = 0.02
      const size = calculateOrderSize(amount, balances, price, 'USDT');
      expect(size).toBeCloseTo(0.02, 10);
    });

    it('should calculate all_available size', () => {
      const amount: OssAmount = { type: 'all_available' };
      // free USDT = 8000 / 50000 = 0.16
      const size = calculateOrderSize(amount, balances, price, 'USDT');
      expect(size).toBeCloseTo(0.16, 10);
    });

    it('should calculate risk_based size', () => {
      const amount: OssAmount = {
        type: 'risk_based',
        risk_percent: 1,
        stop_distance: 500,
      };
      // 1% of 10000 = 100 USDT / 500 = 0.2 BTC
      const size = calculateOrderSize(amount, balances, price, 'USDT');
      expect(size).toBeCloseTo(0.2, 10);
    });

    it('should throw for zero price', () => {
      const amount: OssAmount = { type: 'fixed_quote', value: 1000 };
      expect(() => calculateOrderSize(amount, balances, 0, 'USDT')).toThrow(
        'Price must be positive',
      );
    });

    it('should throw for negative price', () => {
      const amount: OssAmount = { type: 'fixed_quote', value: 1000 };
      expect(() => calculateOrderSize(amount, balances, -1, 'USDT')).toThrow(
        'Price must be positive',
      );
    });

    it('should throw for zero stop distance in risk_based', () => {
      const amount: OssAmount = {
        type: 'risk_based',
        risk_percent: 1,
        stop_distance: 0,
      };
      expect(() => calculateOrderSize(amount, balances, price, 'USDT')).toThrow(
        'Stop distance must be positive',
      );
    });

    it('should return 0 for missing quote currency balance', () => {
      const amount: OssAmount = { type: 'all_available' };
      const size = calculateOrderSize(amount, balances, price, 'EUR');
      expect(size).toBe(0);
    });
  });
});
