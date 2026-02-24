/**
 * Decision tree diagram generator.
 *
 * Generates a flowchart showing the nested condition structure of rules,
 * visualizing `all_of` / `any_of` nesting as a tree.
 *
 * @module decision-tree
 */

import type { DiagramOptions, DiagramResult } from './types.js';
import { resolveOptions } from './types.js';
import { escapeMermaid, escapeDot, truncate, getString, getArray } from './utils.js';

/** A node in the decision tree */
interface DecisionNode {
  /** Unique ID for the node */
  id: string;
  /** Label to display */
  label: string;
  /** Type of node */
  type: 'expression' | 'all_of' | 'any_of' | 'action' | 'skip';
  /** Children for composite nodes */
  children: DecisionNode[];
}

/** Counter for generating unique node IDs */
let nodeCounter = 0;

/**
 * Reset the node counter. Used in tests.
 */
export function resetNodeCounter(): void {
  nodeCounter = 0;
}

/**
 * Generate a unique node ID.
 */
function nextId(prefix: string): string {
  return `${prefix}${nodeCounter++}`;
}

/**
 * Build a decision tree from a condition object.
 */
function buildTree(condition: unknown): DecisionNode {
  if (condition === null || condition === undefined) {
    return { id: nextId('N'), label: 'No condition', type: 'expression', children: [] };
  }

  if (typeof condition === 'string') {
    return { id: nextId('E'), label: condition, type: 'expression', children: [] };
  }

  if (typeof condition !== 'object') {
    return { id: nextId('E'), label: String(condition), type: 'expression', children: [] };
  }

  const cond = condition as Record<string, unknown>;

  // Simple expression
  if (typeof cond['expression'] === 'string') {
    return {
      id: nextId('E'),
      label: cond['expression'],
      type: 'expression',
      children: [],
    };
  }

  // all_of: all conditions must be true
  if (Array.isArray(cond['all_of'])) {
    const children = (cond['all_of'] as unknown[]).map((c) => buildTree(c));
    return {
      id: nextId('ALL'),
      label: 'All of:',
      type: 'all_of',
      children,
    };
  }

  // any_of: at least one condition must be true
  if (Array.isArray(cond['any_of'])) {
    const children = (cond['any_of'] as unknown[]).map((c) => buildTree(c));
    return {
      id: nextId('ANY'),
      label: 'Any of:',
      type: 'any_of',
      children,
    };
  }

  // Condition with a type field (e.g., portfolio_drift)
  if (typeof cond['type'] === 'string') {
    return {
      id: nextId('E'),
      label: `${cond['type']}(...)`,
      type: 'expression',
      children: [],
    };
  }

  return { id: nextId('N'), label: 'Unknown condition', type: 'expression', children: [] };
}

/**
 * Generate Mermaid flowchart lines from a decision tree.
 */
function treeToMermaid(
  node: DecisionNode,
  lines: string[],
  passId: string,
  failId: string,
  opts: Required<DiagramOptions>,
): void {
  if (node.type === 'expression') {
    const label = escapeMermaid(truncate(node.label, 60));
    lines.push(`    ${node.id}{${label}}`);
    lines.push(`    ${node.id} -->|true| ${passId}`);
    lines.push(`    ${node.id} -->|false| ${failId}`);
  } else if (node.type === 'all_of') {
    lines.push(`    ${node.id}{${escapeMermaid(node.label)}}`);
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      if (child === undefined) continue;
      lines.push(`    ${node.id} -->|Check ${i + 1}| ${child.id}`);
      treeToMermaid(child, lines, passId, failId, opts);
    }
  } else if (node.type === 'any_of') {
    lines.push(`    ${node.id}{${escapeMermaid(node.label)}}`);
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      if (child === undefined) continue;
      const optionLabel = String.fromCharCode(65 + i); // A, B, C, ...
      lines.push(`    ${node.id} -->|Option ${optionLabel}| ${child.id}`);
      treeToMermaid(child, lines, passId, failId, opts);
    }
  }
}

/**
 * Generate Mermaid for a single rule's decision tree.
 */
function generateRuleMermaid(
  _ruleId: string,
  condition: unknown,
  opts: Required<DiagramOptions>,
): string {
  nodeCounter = 0;
  const tree = buildTree(condition);
  const lines: string[] = [];
  lines.push(`flowchart ${opts.direction}`);

  const passId = 'PASS';
  const failId = 'FAIL';

  // Root node
  if (tree.type === 'expression' && tree.label === 'No condition') {
    lines.push(`    PASS[Execute action]`);
    return lines.join('\n');
  }

  treeToMermaid(tree, lines, passId, failId, opts);
  lines.push(`    ${passId}[Execute action]`);
  lines.push(`    ${failId}[Skip]`);

  return lines.join('\n');
}

/**
 * Generate DOT for a single rule's decision tree.
 */
function generateRuleDot(
  ruleId: string,
  condition: unknown,
  opts: Required<DiagramOptions>,
): string {
  nodeCounter = 0;
  const tree = buildTree(condition);
  const dir = opts.direction === 'LR' ? 'LR' : 'TB';
  const lines: string[] = [];
  lines.push(`digraph DecisionTree_${ruleId.replace(/[^a-zA-Z0-9]/g, '_')} {`);
  lines.push(`    rankdir=${dir};`);
  lines.push('    node [fontname="sans-serif", fontsize=10];');

  if (tree.type === 'expression' && tree.label === 'No condition') {
    lines.push('    PASS [label="Execute action", shape=box, style=filled, fillcolor="#d4edda"];');
    lines.push('}');
    return lines.join('\n');
  }

  treeToDot(tree, lines);

  lines.push('    PASS [label="Execute action", shape=box, style=filled, fillcolor="#d4edda"];');
  lines.push('    FAIL [label="Skip", shape=box, style=filled, fillcolor="#f8d7da"];');
  lines.push('}');
  return lines.join('\n');
}

/**
 * Generate DOT nodes/edges from a decision tree.
 */
function treeToDot(node: DecisionNode, lines: string[]): void {
  if (node.type === 'expression') {
    lines.push(`    ${node.id} [label="${escapeDot(truncate(node.label, 50))}", shape=diamond];`);
    lines.push(`    ${node.id} -> PASS [label="true"];`);
    lines.push(`    ${node.id} -> FAIL [label="false"];`);
  } else if (node.type === 'all_of' || node.type === 'any_of') {
    lines.push(`    ${node.id} [label="${escapeDot(node.label)}", shape=diamond];`);
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      if (child === undefined) continue;
      const edgeLabel =
        node.type === 'all_of' ? `Check ${i + 1}` : `Option ${String.fromCharCode(65 + i)}`;
      lines.push(`    ${node.id} -> ${child.id} [label="${edgeLabel}"];`);
      treeToDot(child, lines);
    }
  }
}

/**
 * Generate a decision tree diagram for a specific rule's conditions.
 *
 * Shows the `all_of` / `any_of` nesting as a tree with diamond decision nodes.
 *
 * @param document - The parsed OSS document as a plain object
 * @param ruleId - Specific rule ID to visualize, or undefined for all rules
 * @param options - Diagram generation options
 * @returns The generated diagram
 */
export function generateDecisionTree(
  document: Record<string, unknown>,
  ruleId?: string,
  options?: DiagramOptions,
): DiagramResult {
  const opts = resolveOptions(options);
  const rules = getArray(document, 'rules');
  const name = getString(document, 'info.name', 'Strategy');

  // Filter to specific rule if provided
  const targetRules = rules.filter((r) => {
    if (ruleId === undefined) return true;
    if (r !== null && typeof r === 'object') {
      return (r as Record<string, unknown>)['id'] === ruleId;
    }
    return false;
  });

  if (targetRules.length === 0) {
    return {
      content:
        opts.format === 'dot'
          ? 'digraph DecisionTree { EMPTY [label="No matching rules"]; }'
          : `flowchart ${opts.direction}\n    EMPTY[No matching rules]`,
      format: opts.format === 'dot' ? 'dot' : 'mermaid',
      title: `Decision Tree: ${name}`,
    };
  }

  // If a single rule, generate one tree
  if (targetRules.length === 1) {
    const rule = targetRules[0] as Record<string, unknown>;
    const rid = getString(rule, 'id', 'rule');
    const condition = rule['condition'];

    const content =
      opts.format === 'dot'
        ? generateRuleDot(rid, condition, opts)
        : generateRuleMermaid(rid, condition, opts);

    return {
      content,
      format: opts.format === 'dot' ? 'dot' : 'mermaid',
      title: `Decision Tree: ${name} / ${rid}`,
    };
  }

  // Multiple rules — generate combined diagram
  if (opts.format === 'dot') {
    const sections: string[] = [];
    for (const r of targetRules) {
      if (r === null || typeof r !== 'object') continue;
      const rule = r as Record<string, unknown>;
      const rid = getString(rule, 'id', 'rule');
      sections.push(generateRuleDot(rid, rule['condition'], opts));
    }
    return {
      content: sections.join('\n\n'),
      format: 'dot',
      title: `Decision Trees: ${name}`,
    };
  }

  // Mermaid: combine with subgraphs
  const lines: string[] = [];
  lines.push(`flowchart ${opts.direction}`);
  let globalNodeCounter = 0;

  for (const r of targetRules) {
    if (r === null || typeof r !== 'object') continue;
    const rule = r as Record<string, unknown>;
    const rid = getString(rule, 'id', 'rule');
    nodeCounter = globalNodeCounter;
    const tree = buildTree(rule['condition']);
    globalNodeCounter = nodeCounter;

    lines.push(`    subgraph ${rid.replace(/[^a-zA-Z0-9_]/g, '_')}["Rule: ${escapeMermaid(rid)}"]`);
    const passId = `PASS_${rid.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    const failId = `FAIL_${rid.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    treeToMermaid(tree, lines, passId, failId, opts);
    lines.push(`        ${passId}[Execute action]`);
    lines.push(`        ${failId}[Skip]`);
    lines.push('    end');
  }

  return {
    content: lines.join('\n'),
    format: 'mermaid',
    title: `Decision Trees: ${name}`,
  };
}
