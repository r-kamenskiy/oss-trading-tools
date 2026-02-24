# @oss-schema/visualizer

Visual diagram generators for OSS strategy documents. Produces rule flow diagrams, Harel statecharts, decision trees, asset allocation charts, and human-readable text summaries from any valid OSS document.

## Installation

```bash
npm install @oss-schema/visualizer
```

## Usage

```ts
import {
  generateRuleFlow,
  generateStatechart,
  generateDecisionTree,
  generateAllocation,
  generateSummary,
} from '@oss-schema/visualizer';
import { parse } from 'yaml';
import { readFileSync, writeFileSync } from 'node:fs';

const doc = parse(readFileSync('strategy.oss.yaml', 'utf-8'));

// Generate a Mermaid rule flow diagram
const ruleFlow = generateRuleFlow(doc, { format: 'mermaid' });
writeFileSync('rule-flow.mmd', ruleFlow.content);

// Generate a statechart (requires lifecycle section)
const statechart = generateStatechart(doc, { format: 'mermaid' });

// Generate a decision tree
const tree = generateDecisionTree(doc, { format: 'mermaid' });

// Generate an asset allocation chart
const allocation = generateAllocation(doc, { format: 'mermaid' });

// Generate a plain-text summary
const summary = generateSummary(doc);
console.log(summary.content);
```

## API Overview

### Generators

- **`generateRuleFlow(doc, options?)`** -- Visualize the trigger-condition-action flow of all rules. Shows how triggers connect to conditions and actions.
- **`generateStatechart(doc, options?)`** -- Render the lifecycle state machine as a Harel statechart. Requires the `lifecycle` section in the document.
- **`generateDecisionTree(doc, options?)`** -- Create a decision tree showing the branching logic of conditions across rules.
- **`generateAllocation(doc, options?)`** -- Pie or bar chart of target asset weights from rebalance actions.
- **`generateSummary(doc)`** -- Plain-text summary describing the strategy's assets, indicators, triggers, rules, and risk parameters.

### Configuration

- **`resolveOptions(options?)`** -- Merge user options with defaults.
- **`DEFAULT_OPTIONS`** -- Default diagram options (format, theme, direction).

### Output Formats

The `format` option in `DiagramOptions` controls the output:

| Format | Description |
|--------|-------------|
| `mermaid` | Mermaid diagram syntax (render in Markdown, GitHub, or Mermaid CLI) |
| `dot` | Graphviz DOT language |
| `text` | Plain-text ASCII representation |

### Types

`DiagramFormat`, `DiagramOptions`, `DiagramResult`

## Documentation

See the [OSS Specification](https://oss-spec.org) for strategy document structure and lifecycle semantics.

## License

Apache-2.0
