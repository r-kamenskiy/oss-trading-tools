/**
 * @oss-schema/visualizer — Generate visual diagrams from OSS strategy documents.
 *
 * Provides generators for rule flow diagrams, statechart diagrams,
 * decision trees, asset allocation charts, and text summaries.
 *
 * @packageDocumentation
 */

// Types
export type { DiagramFormat, DiagramOptions, DiagramResult } from './types.js';
export { DEFAULT_OPTIONS, resolveOptions } from './types.js';

// Generators
export { generateRuleFlow } from './rule-flow.js';
export { generateStatechart } from './statechart.js';
export { generateDecisionTree } from './decision-tree.js';
export { generateAllocation } from './allocation.js';
export { generateSummary } from './summary.js';
