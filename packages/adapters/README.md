# @oss-schema/adapters

Exchange adapter interface and implementations for the OSS runtime. Provides a unified API for connecting OSS strategies to live exchanges via CCXT, or running them against a simulated paper trading environment.

## Installation

```bash
npm install @oss-schema/adapters
```

## Usage

```ts
import { createPaperAdapter, createCcxtAdapter } from '@oss-schema/adapters';

// Paper trading (no real exchange needed)
const paper = createPaperAdapter({
  initialBalances: { USDT: 10000 },
  fees: { maker: 0.001, taker: 0.001 },
});

await paper.createOrder({ symbol: 'BTC/USDT', side: 'buy', type: 'market', amount: 0.1 });
const balance = await paper.fetchBalance();

// CCXT adapter (wrap any CCXT exchange instance)
import ccxt from 'ccxt';
const exchange = new ccxt.binance({ apiKey: '...', secret: '...' });
const adapter = createCcxtAdapter(exchange);
const ticker = await adapter.fetchTicker('BTC/USDT');
```

## API Overview

### Adapters

- **`CcxtAdapter`** -- Wraps a CCXT exchange instance. CCXT is injected, not bundled, so you supply your own `ccxt` dependency.
- **`PaperAdapter`** -- Simulated exchange for backtesting and paper trading. Tracks balances, orders, positions, and fills locally.

### Factory Functions

- **`createAdapter(config)`** -- Create an adapter from an `AdapterConfig` object (auto-selects CCXT or paper).
- **`createCcxtAdapter(exchange)`** -- Wrap a CCXT exchange instance.
- **`createPaperAdapter(config?)`** -- Create a paper trading adapter with optional initial balances and fee settings.

### Utilities

- **`normalizeSymbol(symbol)`** / **`parseSymbol(symbol)`** -- Normalize and parse trading pair symbols.
- **`normalizeTimeframe(tf)`** / **`parseTimeframe(tf)`** / **`timeframeToMs(tf)`** -- Timeframe conversion helpers.
- **`calculateOrderSize(amount, price, balance)`** -- Compute order size from an OSS `amount` specification.

### Types

`OHLCV`, `Ticker`, `OrderBook`, `Balance`, `Order`, `Position`, `TradeEvent`, `CreateOrderParams`, `ExchangeAdapter`, `AdapterConfig`, `PaperAdapterConfig`, `OssAmount`, `SymbolFormat`

## Documentation

See the [OSS Specification](https://oss-spec.org) for adapter integration details.

## License

Apache-2.0
