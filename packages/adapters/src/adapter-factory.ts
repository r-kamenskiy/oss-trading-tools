/**
 * @module adapter-factory
 * Factory functions for creating exchange adapters.
 */

import type { AdapterConfig, ExchangeAdapter, PaperAdapterConfig } from './types.js';
import { CcxtAdapter } from './ccxt-adapter.js';
import type { CcxtExchangeInstance } from './ccxt-adapter.js';
import { PaperAdapter } from './paper-adapter.js';

/**
 * Create an exchange adapter from a configuration object.
 *
 * For paper trading, the adapter is created directly. For real exchanges,
 * a CCXT exchange instance must be provided via the `ccxtExchange` option
 * in `config.options`, or use {@link createCcxtAdapter} directly.
 *
 * @param config - Adapter configuration
 * @returns An exchange adapter instance
 * @throws Error if exchange is not 'paper' and no CCXT instance is provided
 *
 * @example
 * ```ts
 * // Paper trading
 * const paper = createAdapter({ exchange: 'paper', options: { initialBalances: { USDT: 10000 } } });
 *
 * // With CCXT instance
 * import ccxt from 'ccxt';
 * const exchange = new ccxt.binance({ apiKey: '...', secret: '...' });
 * const adapter = createAdapter({ exchange: 'binance', options: { ccxtExchange: exchange } });
 * ```
 */
export function createAdapter(config: AdapterConfig): ExchangeAdapter {
  if (config.exchange === 'paper') {
    const paperConfig: PaperAdapterConfig = {
      type: config.type,
      initialBalances: config.options?.['initialBalances'] as Record<string, number> | undefined,
      slippage: config.options?.['slippage'] as number | undefined,
      latencyMs: config.options?.['latencyMs'] as number | undefined,
      commissionRate: config.options?.['commissionRate'] as number | undefined,
    };
    return new PaperAdapter(paperConfig);
  }

  // Check if a CCXT instance was provided
  const ccxtExchange = config.options?.['ccxtExchange'] as CcxtExchangeInstance | undefined;

  if (ccxtExchange) {
    return new CcxtAdapter(ccxtExchange, config.type);
  }

  throw new Error(
    `Cannot create adapter for exchange "${config.exchange}". ` +
      `Either use exchange: "paper" for paper trading, or provide a CCXT ` +
      `exchange instance via config.options.ccxtExchange. ` +
      `Example: createAdapter({ exchange: '${config.exchange}', options: { ccxtExchange: new ccxt.${config.exchange}({...}) } })`,
  );
}

/**
 * Create a CCXT adapter from an existing CCXT exchange instance.
 *
 * This is a convenience function for when you already have a configured
 * CCXT exchange object.
 *
 * @param ccxtExchange - A CCXT exchange instance
 * @param type - Trading mode ('spot', 'futures', or 'margin')
 * @returns A CCXT adapter instance
 *
 * @example
 * ```ts
 * import ccxt from 'ccxt';
 * const exchange = new ccxt.binance({ apiKey: '...', secret: '...' });
 * const adapter = createCcxtAdapter(exchange, 'spot');
 * ```
 */
export function createCcxtAdapter(
  ccxtExchange: CcxtExchangeInstance,
  type?: 'spot' | 'futures' | 'margin',
): CcxtAdapter {
  return new CcxtAdapter(ccxtExchange, type);
}

/**
 * Create a paper trading adapter.
 *
 * @param config - Paper adapter configuration
 * @returns A paper adapter instance
 */
export function createPaperAdapter(config: PaperAdapterConfig = {}): PaperAdapter {
  return new PaperAdapter(config);
}
