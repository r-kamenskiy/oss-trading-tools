/**
 * Rule flow diagram generator.
 *
 * Produces a flowchart showing how triggers connect to conditions and actions
 * for each rule in an OSS document.
 *
 * @module rule-flow
 */

import type { DiagramOptions, DiagramResult } from './types.js';
import { resolveOptions } from './types.js';
import {
  escapeMermaid,
  escapeDot,
  truncate,
  getString,
  getArray,
  getRecord,
  nodeId,
} from './utils.js';

/** Internal representation of a parsed trigger */
interface ParsedTrigger {
  id: string;
  type: string;
  details: string;
}

/** Internal representation of a parsed rule */
interface ParsedRule {
  id: string;
  trigger: string;
  condition: string | null;
  actions: ParsedAction[];
}

/** Internal representation of a parsed action */
interface ParsedAction {
  type: string;
  details: string;
}

/**
 * Extract trigger descriptions from the triggers section.
 */
function parseTriggers(doc: Record<string, unknown>): ParsedTrigger[] {
  const triggers = getRecord(doc, 'triggers');
  const result: ParsedTrigger[] = [];
  for (const [id, value] of Object.entries(triggers)) {
    if (value === null || value === undefined || typeof value !== 'object') continue;
    const t = value as Record<string, unknown>;
    const type = getString(t, 'type', 'unknown');
    const details: string[] = [`type: ${type}`];
    if (typeof t['data_source'] === 'string') {
      details.push(`source: ${t['data_source']}`);
    }
    if (t['schedule'] && typeof t['schedule'] === 'object') {
      const sched = t['schedule'] as Record<string, unknown>;
      if (typeof sched['every'] === 'string') {
        details.push(`every: ${sched['every']}`);
      }
    }
    result.push({ id, type, details: details.join(', ') });
  }
  return result;
}

/**
 * Format a condition from a rule's condition field into a human-readable string.
 */
function formatCondition(condition: unknown): string | null {
  if (condition === null || condition === undefined) return null;
  if (typeof condition === 'string') return condition;
  if (typeof condition !== 'object') return null;

  const cond = condition as Record<string, unknown>;

  // Simple expression
  if (typeof cond['expression'] === 'string') {
    return cond['expression'];
  }

  // all_of
  if (Array.isArray(cond['all_of'])) {
    const parts = (cond['all_of'] as unknown[])
      .map((c) => {
        if (c !== null && typeof c === 'object' && 'expression' in (c as Record<string, unknown>)) {
          return (c as Record<string, unknown>)['expression'] as string;
        }
        return String(c);
      })
      .filter(Boolean);
    return parts.join(' AND ');
  }

  // any_of
  if (Array.isArray(cond['any_of'])) {
    const parts = (cond['any_of'] as unknown[])
      .map((c) => {
        if (c !== null && typeof c === 'object' && 'expression' in (c as Record<string, unknown>)) {
          return (c as Record<string, unknown>)['expression'] as string;
        }
        return String(c);
      })
      .filter(Boolean);
    return parts.join(' OR ');
  }

  // Condition with a type (e.g. portfolio_drift)
  if (typeof cond['type'] === 'string') {
    return `${cond['type']}(...)`;
  }

  return null;
}

/**
 * Parse actions from a rule. A rule can have a single action or an array of actions.
 */
function parseActions(rule: Record<string, unknown>): ParsedAction[] {
  const result: ParsedAction[] = [];

  const action = rule['action'];
  const actions = rule['actions'];

  const list: unknown[] = [];
  if (Array.isArray(actions)) {
    list.push(...actions);
  } else if (actions !== null && actions !== undefined) {
    list.push(actions);
  }
  if (Array.isArray(action)) {
    list.push(...action);
  } else if (action !== null && action !== undefined) {
    list.push(action);
  }

  for (const a of list) {
    if (a === null || a === undefined || typeof a !== 'object') continue;
    const act = a as Record<string, unknown>;
    const type = getString(act, 'type', 'unknown');
    const details: string[] = [type];

    if (typeof act['asset'] === 'string') {
      details.push(act['asset']);
    }
    if (act['amount'] && typeof act['amount'] === 'object') {
      const amt = act['amount'] as Record<string, unknown>;
      if (typeof amt['value'] === 'number' && typeof amt['type'] === 'string') {
        if (amt['type'] === 'percent_of_portfolio') {
          details.push(`${amt['value']}% portfolio`);
        } else if (amt['type'] === 'fixed_quote') {
          details.push(`$${amt['value']} fixed`);
        } else if (amt['type'] === 'percent_of_position') {
          details.push(`${amt['value']}% position`);
        } else {
          details.push(`${amt['value']} ${amt['type']}`);
        }
      }
    }
    if (typeof act['percent'] === 'number') {
      details.push(`${act['percent']}%`);
    }

    result.push({ type, details: details.join(' ') });
  }

  return result;
}

/**
 * Parse rules from the document.
 */
function parseRules(doc: Record<string, unknown>): ParsedRule[] {
  const rules = getArray(doc, 'rules');
  const result: ParsedRule[] = [];
  for (const r of rules) {
    if (r === null || typeof r !== 'object') continue;
    const rule = r as Record<string, unknown>;
    const id = getString(rule, 'id', `rule_${result.length}`);
    const trigger = getString(rule, 'trigger', '');
    const condition = formatCondition(rule['condition']);
    const actions = parseActions(rule);
    result.push({ id, trigger, condition, actions });
  }
  return result;
}

/**
 * Generate a Mermaid flowchart for the rule flow.
 */
function generateMermaid(
  triggers: ParsedTrigger[],
  rules: ParsedRule[],
  opts: Required<DiagramOptions>,
): string {
  const lines: string[] = [];
  lines.push(`flowchart ${opts.direction}`);

  // Triggers subgraph
  if (triggers.length > 0) {
    lines.push('    subgraph Triggers');
    for (const t of triggers) {
      const nid = nodeId('T', t.id);
      if (opts.showConditions) {
        lines.push(`        ${nid}[${escapeMermaid(t.id)}<br/>${escapeMermaid(t.details)}]`);
      } else {
        lines.push(`        ${nid}[${escapeMermaid(t.id)}]`);
      }
    }
    lines.push('    end');
  }

  // Rules subgraph
  lines.push('    subgraph Rules');
  for (const r of rules) {
    const nid = nodeId('R', r.id);
    lines.push(`        ${nid}{Rule: ${escapeMermaid(r.id)}}`);
  }
  lines.push('    end');

  // Conditions subgraph (only for rules that have conditions)
  const rulesWithConditions = rules.filter((r) => r.condition !== null);
  if (rulesWithConditions.length > 0 && opts.showConditions) {
    lines.push('    subgraph Conditions');
    for (const r of rulesWithConditions) {
      const cid = nodeId('C', r.id);
      lines.push(`        ${cid}[${escapeMermaid(truncate(r.condition ?? '', 80))}]`);
    }
    lines.push('    end');
  }

  // Actions subgraph
  if (opts.showActions) {
    lines.push('    subgraph Actions');
    for (const r of rules) {
      for (let ai = 0; ai < r.actions.length; ai++) {
        const a = r.actions[ai];
        if (a === undefined) continue;
        const aid = nodeId('A', `${r.id}_${ai}`);
        lines.push(`        ${aid}[${escapeMermaid(truncate(a.details, 60))}]`);
      }
    }
    lines.push('    end');
  }

  // Edges: trigger -> rule
  for (const r of rules) {
    if (r.trigger) {
      const tid = nodeId('T', r.trigger);
      const rid = nodeId('R', r.id);
      lines.push(`    ${tid} --> ${rid}`);
    }
  }

  // Edges: rule -> condition (or rule -> action if no condition)
  for (const r of rules) {
    const rid = nodeId('R', r.id);
    if (r.condition !== null && opts.showConditions) {
      const cid = nodeId('C', r.id);
      lines.push(`    ${rid} --> ${cid}`);
      // condition -> action(s)
      for (let ai = 0; ai < r.actions.length; ai++) {
        const aid = nodeId('A', `${r.id}_${ai}`);
        if (opts.showActions) {
          lines.push(`    ${cid} -->|true| ${aid}`);
        }
      }
    } else {
      // No condition — rule goes directly to action(s)
      for (let ai = 0; ai < r.actions.length; ai++) {
        const aid = nodeId('A', `${r.id}_${ai}`);
        if (opts.showActions) {
          lines.push(`    ${rid} --> ${aid}`);
        }
      }
    }
  }

  return lines.join('\n');
}

/**
 * Generate a Graphviz DOT representation of the rule flow.
 */
function generateDot(
  triggers: ParsedTrigger[],
  rules: ParsedRule[],
  opts: Required<DiagramOptions>,
): string {
  const dir = opts.direction === 'LR' ? 'LR' : 'TB';
  const lines: string[] = [];
  lines.push(`digraph RuleFlow {`);
  lines.push(`    rankdir=${dir};`);
  lines.push(`    node [fontname="sans-serif", fontsize=10];`);
  lines.push('');

  // Triggers
  lines.push('    subgraph cluster_triggers {');
  lines.push('        label="Triggers";');
  lines.push('        style=dashed;');
  for (const t of triggers) {
    const nid = nodeId('T', t.id);
    const label = opts.showConditions ? `${t.id}\\n${t.details}` : t.id;
    lines.push(`        ${nid} [label="${escapeDot(label)}", shape=box];`);
  }
  lines.push('    }');
  lines.push('');

  // Rules
  lines.push('    subgraph cluster_rules {');
  lines.push('        label="Rules";');
  lines.push('        style=dashed;');
  for (const r of rules) {
    const nid = nodeId('R', r.id);
    lines.push(`        ${nid} [label="${escapeDot(r.id)}", shape=diamond];`);
  }
  lines.push('    }');
  lines.push('');

  // Conditions
  const rulesWithConditions = rules.filter((r) => r.condition !== null);
  if (rulesWithConditions.length > 0 && opts.showConditions) {
    lines.push('    subgraph cluster_conditions {');
    lines.push('        label="Conditions";');
    lines.push('        style=dashed;');
    for (const r of rulesWithConditions) {
      const cid = nodeId('C', r.id);
      lines.push(
        `        ${cid} [label="${escapeDot(truncate(r.condition ?? '', 60))}", shape=ellipse];`,
      );
    }
    lines.push('    }');
    lines.push('');
  }

  // Actions
  if (opts.showActions) {
    lines.push('    subgraph cluster_actions {');
    lines.push('        label="Actions";');
    lines.push('        style=dashed;');
    for (const r of rules) {
      for (let ai = 0; ai < r.actions.length; ai++) {
        const a = r.actions[ai];
        if (a === undefined) continue;
        const aid = nodeId('A', `${r.id}_${ai}`);
        lines.push(
          `        ${aid} [label="${escapeDot(truncate(a.details, 50))}", shape=box, style=rounded];`,
        );
      }
    }
    lines.push('    }');
    lines.push('');
  }

  // Edges
  for (const r of rules) {
    const rid = nodeId('R', r.id);
    if (r.trigger) {
      const tid = nodeId('T', r.trigger);
      lines.push(`    ${tid} -> ${rid};`);
    }
    if (r.condition !== null && opts.showConditions) {
      const cid = nodeId('C', r.id);
      lines.push(`    ${rid} -> ${cid};`);
      for (let ai = 0; ai < r.actions.length; ai++) {
        const aid = nodeId('A', `${r.id}_${ai}`);
        if (opts.showActions) {
          lines.push(`    ${cid} -> ${aid} [label="true"];`);
        }
      }
    } else {
      for (let ai = 0; ai < r.actions.length; ai++) {
        const aid = nodeId('A', `${r.id}_${ai}`);
        if (opts.showActions) {
          lines.push(`    ${rid} -> ${aid};`);
        }
      }
    }
  }

  lines.push('}');
  return lines.join('\n');
}

/**
 * Generate a rule flow diagram from an OSS document.
 *
 * Shows: Trigger -> Condition -> Action flow for each rule.
 *
 * @param document - The parsed OSS document as a plain object
 * @param options - Diagram generation options
 * @returns The generated diagram
 */
export function generateRuleFlow(
  document: Record<string, unknown>,
  options?: DiagramOptions,
): DiagramResult {
  const opts = resolveOptions(options);
  const triggers = parseTriggers(document);
  const rules = parseRules(document);
  const name = getString(document, 'info.name', 'Strategy');

  let content: string;
  if (opts.format === 'dot') {
    content = generateDot(triggers, rules, opts);
  } else {
    content = generateMermaid(triggers, rules, opts);
  }

  return {
    content,
    format: opts.format === 'dot' ? 'dot' : 'mermaid',
    title: `Rule Flow: ${name}`,
  };
}
