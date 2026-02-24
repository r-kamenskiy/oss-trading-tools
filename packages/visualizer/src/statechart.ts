/**
 * Statechart diagram generator.
 *
 * Generates a state diagram from the lifecycle section of an OSS document,
 * showing states, transitions, guards, and entry/exit actions.
 *
 * @module statechart
 */

import type { DiagramOptions, DiagramResult } from './types.js';
import { resolveOptions } from './types.js';
import { escapeMermaid, escapeDot, getString, getRecord } from './utils.js';

/** Internal representation of a state */
interface ParsedState {
  id: string;
  description: string;
  isFinal: boolean;
  transitions: ParsedTransition[];
}

/** Internal representation of a transition */
interface ParsedTransition {
  event: string;
  target: string;
  guard: string | null;
}

/**
 * Parse the lifecycle section into states and transitions.
 *
 * The lifecycle format in OSS documents uses this structure:
 * ```yaml
 * lifecycle:
 *   initial: state_name
 *   states:
 *     state_name:
 *       description: "..."
 *       type: final  # optional
 *       on:
 *         EVENT_NAME: target_state
 * ```
 */
function parseLifecycle(lifecycle: Record<string, unknown>): {
  initial: string;
  states: ParsedState[];
} {
  const initial = getString(lifecycle, 'initial', '');
  const statesObj = getRecord(lifecycle, 'states');
  const states: ParsedState[] = [];

  for (const [id, value] of Object.entries(statesObj)) {
    if (value === null || value === undefined || typeof value !== 'object') continue;
    const stateData = value as Record<string, unknown>;
    const description = getString(stateData, 'description', '');
    const isFinal = stateData['type'] === 'final';
    const transitions: ParsedTransition[] = [];

    // Parse transitions from the 'on' map: { EVENT_NAME: target_state }
    const onMap = getRecord(stateData, 'on');
    for (const [event, target] of Object.entries(onMap)) {
      if (typeof target === 'string') {
        transitions.push({ event, target, guard: null });
      } else if (target !== null && typeof target === 'object') {
        // Complex transition format: { target: "...", guard: "..." }
        const tObj = target as Record<string, unknown>;
        transitions.push({
          event,
          target: getString(tObj, 'target', ''),
          guard: typeof tObj['guard'] === 'string' ? tObj['guard'] : null,
        });
      }
    }

    // Also check for 'transitions' array format
    if (Array.isArray(stateData['transitions'])) {
      for (const tr of stateData['transitions'] as unknown[]) {
        if (tr === null || typeof tr !== 'object') continue;
        const tObj = tr as Record<string, unknown>;
        transitions.push({
          event: getString(tObj, 'trigger', getString(tObj, 'event', '')),
          target: getString(tObj, 'target', ''),
          guard: typeof tObj['guard'] === 'string' ? tObj['guard'] : null,
        });
      }
    }

    states.push({ id, description, isFinal, transitions });
  }

  return { initial, states };
}

/**
 * Generate a Mermaid stateDiagram-v2 for the lifecycle.
 */
function generateMermaid(
  initial: string,
  states: ParsedState[],
  opts: Required<DiagramOptions>,
): string {
  const lines: string[] = [];
  const dir = opts.direction === 'LR' ? 'direction LR' : 'direction TB';
  lines.push('stateDiagram-v2');
  lines.push(`    ${dir}`);

  // Initial transition
  if (initial) {
    lines.push(`    [*] --> ${initial}`);
  }

  // State descriptions
  for (const state of states) {
    if (state.description && opts.showConditions) {
      lines.push(`    ${state.id} : ${escapeMermaid(state.description)}`);
    }
  }

  // Transitions
  for (const state of states) {
    for (const tr of state.transitions) {
      const target = tr.target === '_final' ? '[*]' : tr.target;
      let label = tr.event;
      if (tr.guard && opts.showConditions) {
        label += `<br/>[${escapeMermaid(tr.guard)}]`;
      }
      lines.push(`    ${state.id} --> ${target} : ${label}`);
    }
  }

  // Final states that have no outgoing transitions (mark with [*])
  for (const state of states) {
    if (state.isFinal && state.transitions.length === 0) {
      lines.push(`    ${state.id} --> [*]`);
    }
  }

  return lines.join('\n');
}

/**
 * Generate a Graphviz DOT representation of the statechart.
 */
function generateDot(
  initial: string,
  states: ParsedState[],
  opts: Required<DiagramOptions>,
): string {
  const dir = opts.direction === 'LR' ? 'LR' : 'TB';
  const lines: string[] = [];
  lines.push('digraph Statechart {');
  lines.push(`    rankdir=${dir};`);
  lines.push('    node [fontname="sans-serif", fontsize=10];');
  lines.push('');

  // Initial pseudo-state
  lines.push('    __start__ [shape=point, width=0.2];');
  if (initial) {
    lines.push(`    __start__ -> ${initial};`);
  }

  // Final pseudo-state
  lines.push('    __end__ [shape=doublecircle, width=0.3, label=""];');
  lines.push('');

  // States
  for (const state of states) {
    const shape = state.isFinal ? 'doublecircle' : 'roundedbox';
    const label =
      state.description && opts.showConditions
        ? `${state.id}\\n${escapeDot(state.description)}`
        : state.id;
    if (state.isFinal) {
      lines.push(`    ${state.id} [label="${escapeDot(label)}", shape=${shape}];`);
    } else {
      lines.push(`    ${state.id} [label="${escapeDot(label)}", shape=box, style=rounded];`);
    }
  }
  lines.push('');

  // Transitions
  for (const state of states) {
    for (const tr of state.transitions) {
      const target = tr.target === '_final' ? '__end__' : tr.target;
      let label = tr.event;
      if (tr.guard && opts.showConditions) {
        label += ` [${tr.guard}]`;
      }
      lines.push(`    ${state.id} -> ${target} [label="${escapeDot(label)}"];`);
    }
    // Final states
    if (state.isFinal && state.transitions.length === 0) {
      lines.push(`    ${state.id} -> __end__;`);
    }
  }

  lines.push('}');
  return lines.join('\n');
}

/**
 * Generate a statechart diagram from an OSS document's lifecycle section.
 *
 * Shows states, transitions, guards, and final states.
 *
 * @param document - The parsed OSS document as a plain object
 * @param options - Diagram generation options
 * @returns The generated diagram, or null if the document has no lifecycle section
 */
export function generateStatechart(
  document: Record<string, unknown>,
  options?: DiagramOptions,
): DiagramResult | null {
  const lifecycle = document['lifecycle'];
  if (
    lifecycle === null ||
    lifecycle === undefined ||
    typeof lifecycle !== 'object' ||
    Array.isArray(lifecycle)
  ) {
    return null;
  }

  const opts = resolveOptions(options);
  const { initial, states } = parseLifecycle(lifecycle as Record<string, unknown>);
  const name = getString(document, 'info.name', 'Strategy');

  if (states.length === 0) {
    return null;
  }

  let content: string;
  if (opts.format === 'dot') {
    content = generateDot(initial, states, opts);
  } else {
    content = generateMermaid(initial, states, opts);
  }

  return {
    content,
    format: opts.format === 'dot' ? 'dot' : 'mermaid',
    title: `Statechart: ${name}`,
  };
}
