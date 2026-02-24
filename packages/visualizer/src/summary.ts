/**
 * Strategy summary generator.
 *
 * Produces a human-readable text summary of an OSS strategy document,
 * including metadata, assets, triggers, indicators, rules, and risk settings.
 *
 * @module summary
 */

import { getString, getArray, getRecord, getPath } from './utils.js';

/**
 * Format a condition into a readable string.
 */
function formatCondition(condition: unknown): string {
  if (condition === null || condition === undefined) return '(unconditional)';
  if (typeof condition === 'string') return condition;
  if (typeof condition !== 'object') return String(condition);

  const cond = condition as Record<string, unknown>;

  if (typeof cond['expression'] === 'string') {
    return cond['expression'];
  }
  if (Array.isArray(cond['all_of'])) {
    const parts = (cond['all_of'] as unknown[]).map((c) => {
      if (c !== null && typeof c === 'object' && 'expression' in (c as Record<string, unknown>)) {
        return (c as Record<string, unknown>)['expression'] as string;
      }
      return String(c);
    });
    return parts.join(' AND ');
  }
  if (Array.isArray(cond['any_of'])) {
    const parts = (cond['any_of'] as unknown[]).map((c) => {
      if (c !== null && typeof c === 'object' && 'expression' in (c as Record<string, unknown>)) {
        return (c as Record<string, unknown>)['expression'] as string;
      }
      return String(c);
    });
    return parts.join(' OR ');
  }
  if (typeof cond['type'] === 'string') {
    return `${cond['type']}(...)`;
  }
  return '(complex condition)';
}

/**
 * Format an action into a readable string.
 */
function formatAction(action: unknown): string {
  if (action === null || action === undefined) return '(no action)';
  if (typeof action !== 'object') return String(action);

  const act = action as Record<string, unknown>;
  const type = getString(act, 'type', 'unknown');
  const parts: string[] = [type];

  if (typeof act['asset'] === 'string') {
    parts.push(act['asset']);
  }

  if (act['amount'] && typeof act['amount'] === 'object') {
    const amt = act['amount'] as Record<string, unknown>;
    if (typeof amt['value'] === 'number' && typeof amt['type'] === 'string') {
      if (amt['type'] === 'percent_of_portfolio') {
        parts.push(`${amt['value']}% of portfolio`);
      } else if (amt['type'] === 'fixed_quote') {
        parts.push(`$${amt['value']} fixed`);
      } else if (amt['type'] === 'percent_of_position') {
        parts.push(`${amt['value']}% of position`);
      } else {
        parts.push(`${amt['value']} ${amt['type']}`);
      }
    }
  }

  if (typeof act['percent'] === 'number') {
    parts.push(`${act['percent']}%`);
  }

  return parts.join(' ');
}

/**
 * Classify a rule as entry, exit, or other based on its action type.
 */
function classifyRule(rule: Record<string, unknown>): 'entry' | 'exit' | 'management' | 'other' {
  const action = rule['action'];
  if (action === null || action === undefined || typeof action !== 'object') return 'other';
  const type = getString(action as Record<string, unknown>, 'type', '');

  if (
    type === 'market_buy' ||
    type === 'limit_buy' ||
    type === 'dca_entry' ||
    type === 'scale_in'
  ) {
    return 'entry';
  }
  if (type === 'market_sell' || type === 'close_position' || type === 'scale_out') {
    return 'exit';
  }
  if (
    type === 'stop_loss' ||
    type === 'take_profit' ||
    type === 'trailing_stop' ||
    type === 'rebalance'
  ) {
    return 'management';
  }
  return 'other';
}

/**
 * Generate a human-readable strategy summary.
 *
 * Extracts and formats key information from the OSS document including
 * metadata, assets, triggers, indicators, rules, and risk management.
 *
 * @param document - The parsed OSS document as a plain object
 * @returns A formatted text summary
 */
export function generateSummary(document: Record<string, unknown>): string {
  const lines: string[] = [];

  // Header
  const name = getString(document, 'info.name', 'Unnamed Strategy');
  const version = getString(document, 'info.version', '0.0.0');
  const description = getString(document, 'info.description', '');
  const author = getString(document, 'info.author', '');

  lines.push(`Strategy: ${name}`);
  lines.push(`Version: ${version}`);
  if (description) {
    lines.push(`Description: ${description}`);
  }
  if (author) {
    lines.push(`Author: ${author}`);
  }

  // Tags
  const tags = getArray(document, 'info.tags');
  if (tags.length > 0) {
    lines.push(`Tags: ${tags.join(', ')}`);
  }

  lines.push('');

  // Assets
  const assets = getArray(document, 'assets');
  if (assets.length > 0) {
    const assetDescs = assets.map((a) => {
      if (a === null || typeof a !== 'object') return 'unknown';
      const asset = a as Record<string, unknown>;
      const type = getString(asset, 'type', '');
      const symbol = getString(asset, 'symbol', '');
      const base = getString(asset, 'base', '');
      const quote = getString(asset, 'quote', '');
      if (base && quote) {
        return `${base}/${quote} (${type})`;
      }
      if (symbol) {
        return `${symbol} (${type})`;
      }
      return getString(asset, 'id', 'unknown');
    });
    lines.push(`Assets: ${assetDescs.join(', ')}`);
  }

  // Triggers
  const triggers = getRecord(document, 'triggers');
  const triggerEntries = Object.entries(triggers);
  if (triggerEntries.length > 0) {
    const triggerDescs = triggerEntries.map(([id, value]) => {
      if (value === null || typeof value !== 'object') return id;
      const t = value as Record<string, unknown>;
      const type = getString(t, 'type', 'unknown');
      if (type === 'schedule') {
        const sched = getRecord(t, 'schedule');
        const every = getString(sched, 'every', '');
        return every ? `${id} (${type}, every ${every})` : `${id} (${type})`;
      }
      if (type === 'candle_close') {
        const ds = getString(t, 'data_source', '');
        return ds ? `${id} (${type}, ${ds})` : `${id} (${type})`;
      }
      return `${id} (${type})`;
    });
    lines.push(`Triggers: ${triggerDescs.join(', ')}`);
  }

  // Indicators
  const indicators = getRecord(document, 'indicators');
  const indicatorEntries = Object.entries(indicators);
  if (indicatorEntries.length > 0) {
    const indicatorDescs = indicatorEntries.map(([id, value]) => {
      if (value === null || typeof value !== 'object') return id;
      const ind = value as Record<string, unknown>;
      const name = getString(ind, 'name', id);
      const params = getRecord(ind, 'params');
      const period = params['period'];
      if (typeof period === 'number') {
        return `${name}(${period})`;
      }
      return name;
    });
    lines.push(`Indicators: ${indicatorDescs.join(', ')}`);
  }

  // Rules summary
  const rules = getArray(document, 'rules');
  if (rules.length > 0) {
    let entryCount = 0;
    let exitCount = 0;
    let mgmtCount = 0;
    let otherCount = 0;

    for (const r of rules) {
      if (r === null || typeof r !== 'object') continue;
      const classification = classifyRule(r as Record<string, unknown>);
      if (classification === 'entry') entryCount++;
      else if (classification === 'exit') exitCount++;
      else if (classification === 'management') mgmtCount++;
      else otherCount++;
    }

    const parts: string[] = [`${rules.length} total`];
    if (entryCount > 0) parts.push(`${entryCount} entry`);
    if (exitCount > 0) parts.push(`${exitCount} exit`);
    if (mgmtCount > 0) parts.push(`${mgmtCount} management`);
    if (otherCount > 0) parts.push(`${otherCount} other`);

    lines.push(`Rules: ${parts.join(', ')}`);
  }

  lines.push('');

  // Rule details
  for (const r of rules) {
    if (r === null || typeof r !== 'object') continue;
    const rule = r as Record<string, unknown>;
    const id = getString(rule, 'id', 'unnamed');
    const classification = classifyRule(rule);
    const label =
      classification === 'entry'
        ? 'Entry'
        : classification === 'exit'
          ? 'Exit'
          : classification === 'management'
            ? 'Management'
            : 'Rule';

    const condStr = formatCondition(rule['condition']);
    const actionStr = formatAction(rule['action']);

    lines.push(`${label} (${id}): ${actionStr} when ${condStr}`);
  }

  // Risk management
  const risk = getRecord(document, 'risk');
  if (Object.keys(risk).length > 0) {
    lines.push('');
    lines.push('Risk Management:');

    // Per-trade
    const perTrade = getRecord(risk, 'per_trade');
    if (Object.keys(perTrade).length > 0) {
      const stopLoss = getRecord(perTrade, 'stop_loss');
      if (Object.keys(stopLoss).length > 0) {
        const variant = getString(stopLoss, 'variant', '');
        if (variant === 'percent') {
          const pct = getPath(stopLoss, 'percent');
          lines.push(`  Stop-loss: ${pct}% from ${getString(stopLoss, 'from', 'entry')}`);
        } else if (variant === 'atr') {
          const mult = getPath(stopLoss, 'multiplier');
          const period = getPath(stopLoss, 'atr_period');
          lines.push(`  Stop-loss: ${mult}x ATR(${period})`);
        } else if (variant) {
          lines.push(`  Stop-loss: ${variant}`);
        }
      }

      const takeProfit = getRecord(perTrade, 'take_profit');
      if (Object.keys(takeProfit).length > 0) {
        const variant = getString(takeProfit, 'variant', '');
        if (variant === 'percent') {
          const pct = getPath(takeProfit, 'percent');
          lines.push(`  Take-profit: ${pct}%`);
        } else if (variant) {
          lines.push(`  Take-profit: ${variant}`);
        }
      }

      const maxSize = getRecord(perTrade, 'max_size');
      if (Object.keys(maxSize).length > 0) {
        const type = getString(maxSize, 'type', '');
        const value = getPath(maxSize, 'value');
        if (type === 'percent_of_equity') {
          lines.push(`  Max position size: ${value}% of equity`);
        } else if (type && value !== undefined) {
          lines.push(`  Max position size: ${value} ${type}`);
        }
      }
    }

    // Drawdown
    const drawdown = getRecord(risk, 'drawdown');
    if (Object.keys(drawdown).length > 0) {
      const maxTotal = getRecord(drawdown, 'max_total');
      if (Object.keys(maxTotal).length > 0) {
        const value = getPath(maxTotal, 'value');
        lines.push(`  Max drawdown: ${value}%`);
      }
      const maxDaily = getRecord(drawdown, 'max_daily');
      if (Object.keys(maxDaily).length > 0) {
        const value = getPath(maxDaily, 'value');
        lines.push(`  Max daily drawdown: ${value}%`);
      }
    }

    // Portfolio
    const portfolio = getRecord(risk, 'portfolio');
    if (Object.keys(portfolio).length > 0) {
      const maxPositions = getPath(portfolio, 'max_open_positions');
      if (typeof maxPositions === 'number') {
        lines.push(`  Max open positions: ${maxPositions}`);
      }
    }
  }

  // Lifecycle
  if (document['lifecycle'] !== undefined && document['lifecycle'] !== null) {
    const lifecycle = document['lifecycle'] as Record<string, unknown>;
    const initial = getString(lifecycle, 'initial', '');
    const states = getRecord(lifecycle, 'states');
    const stateNames = Object.keys(states);
    if (stateNames.length > 0) {
      lines.push('');
      lines.push(`Lifecycle: ${stateNames.length} states (initial: ${initial})`);
      lines.push(`  States: ${stateNames.join(' -> ')}`);
    }
  }

  return lines.join('\n');
}
