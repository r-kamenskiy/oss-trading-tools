/**
 * Asset allocation diagram generator.
 *
 * For portfolio/rebalancing strategies, generates a pie chart showing
 * target allocations.
 *
 * @module allocation
 */

import type { DiagramOptions, DiagramResult } from './types.js';
import { resolveOptions } from './types.js';
import { getString, getArray, getRecord } from './utils.js';

/** A single allocation slice */
interface AllocationSlice {
  label: string;
  value: number;
}

/**
 * Extract allocation data from rebalance action targets.
 */
function extractFromRebalanceActions(doc: Record<string, unknown>): AllocationSlice[] {
  const rules = getArray(doc, 'rules');
  for (const r of rules) {
    if (r === null || typeof r !== 'object') continue;
    const rule = r as Record<string, unknown>;

    // Check single action
    const action = rule['action'];
    if (action !== null && action !== undefined && typeof action === 'object') {
      const slices = extractFromAction(action as Record<string, unknown>);
      if (slices.length > 0) return slices;
    }

    // Check actions array
    const actions = rule['actions'];
    if (Array.isArray(actions)) {
      for (const a of actions) {
        if (a !== null && typeof a === 'object') {
          const slices = extractFromAction(a as Record<string, unknown>);
          if (slices.length > 0) return slices;
        }
      }
    }
  }
  return [];
}

/**
 * Extract allocation slices from a single action.
 */
function extractFromAction(action: Record<string, unknown>): AllocationSlice[] {
  if (action['type'] !== 'rebalance') return [];

  const weights = getRecord(action, 'target_weights');
  const slices: AllocationSlice[] = [];
  for (const [label, value] of Object.entries(weights)) {
    if (typeof value === 'number') {
      slices.push({ label, value });
    }
  }
  return slices;
}

/**
 * Extract allocation data from percent_of_portfolio amounts across rules.
 */
function extractFromPortfolioPercents(doc: Record<string, unknown>): AllocationSlice[] {
  const rules = getArray(doc, 'rules');
  const sliceMap = new Map<string, number>();

  for (const r of rules) {
    if (r === null || typeof r !== 'object') continue;
    const rule = r as Record<string, unknown>;

    const actionList: Record<string, unknown>[] = [];
    if (
      rule['action'] !== null &&
      rule['action'] !== undefined &&
      typeof rule['action'] === 'object'
    ) {
      actionList.push(rule['action'] as Record<string, unknown>);
    }
    if (Array.isArray(rule['actions'])) {
      for (const a of rule['actions'] as unknown[]) {
        if (a !== null && typeof a === 'object') {
          actionList.push(a as Record<string, unknown>);
        }
      }
    }

    for (const action of actionList) {
      const amount = action['amount'];
      if (amount !== null && amount !== undefined && typeof amount === 'object') {
        const amt = amount as Record<string, unknown>;
        if (amt['type'] === 'percent_of_portfolio' && typeof amt['value'] === 'number') {
          const asset = typeof action['asset'] === 'string' ? action['asset'] : 'Unknown';
          const current = sliceMap.get(asset) ?? 0;
          sliceMap.set(asset, current + amt['value']);
        }
      }
    }
  }

  const slices: AllocationSlice[] = [];
  for (const [label, value] of sliceMap) {
    slices.push({ label, value });
  }
  return slices;
}

/**
 * Generate a Mermaid pie chart for allocations.
 */
function generateMermaidPie(title: string, slices: AllocationSlice[]): string {
  const lines: string[] = [];
  lines.push(`pie title ${title}`);
  for (const slice of slices) {
    lines.push(`    "${slice.label}" : ${slice.value}`);
  }
  return lines.join('\n');
}

/**
 * Generate a DOT representation of the allocation (as a record node).
 */
function generateDotAllocation(title: string, slices: AllocationSlice[]): string {
  const lines: string[] = [];
  lines.push('digraph Allocation {');
  lines.push('    node [fontname="sans-serif", fontsize=10];');
  lines.push(`    label="${title}";`);
  lines.push('    labelloc=t;');
  lines.push('');

  // Create a record-style node for the allocation
  const fields = slices.map((s, i) => `<f${i}> ${s.label}: ${s.value}%`).join(' | ');
  lines.push(`    allocation [label="${fields}", shape=record];`);
  lines.push('}');
  return lines.join('\n');
}

/**
 * Generate an asset allocation diagram.
 *
 * Shows target allocations as a pie chart (Mermaid pie) or record (DOT).
 * Returns null if the strategy has no rebalance rules or portfolio-percent amounts.
 *
 * @param document - The parsed OSS document as a plain object
 * @param options - Diagram generation options
 * @returns The generated diagram, or null if no allocation data found
 */
export function generateAllocation(
  document: Record<string, unknown>,
  options?: DiagramOptions,
): DiagramResult | null {
  const opts = resolveOptions(options);
  const name = getString(document, 'info.name', 'Strategy');

  // First, try to find rebalance action targets
  let slices = extractFromRebalanceActions(document);

  // Fallback: look for percent_of_portfolio across rules
  if (slices.length === 0) {
    slices = extractFromPortfolioPercents(document);
  }

  if (slices.length === 0) {
    return null;
  }

  const title = `Portfolio Allocation: ${name}`;
  let content: string;

  if (opts.format === 'dot') {
    content = generateDotAllocation(title, slices);
  } else {
    content = generateMermaidPie(title, slices);
  }

  return {
    content,
    format: opts.format === 'dot' ? 'dot' : 'mermaid',
    title,
  };
}
