# @oss-schema/testing

Strategy testing framework for OSS. Provides scenario-based testing, snapshot comparison, and multiple output formatters for validating that OSS strategies produce expected signals and trades under controlled market conditions.

## Installation

```bash
npm install @oss-schema/testing
```

## Usage

```ts
import { parseTestSpec, runTestSpec, formatText } from '@oss-schema/testing';
import { parse } from 'yaml';
import { readFileSync } from 'node:fs';

// Load a test specification
const specYaml = readFileSync('my-strategy.oss-test.yaml', 'utf-8');
const spec = parseTestSpec(specYaml);
const doc = parse(readFileSync(spec.strategy, 'utf-8'));

// Run all scenarios
const result = runTestSpec(spec, doc);
console.log(formatText(result));
// => PASS: 5/5 scenarios, 12/12 steps
```

## API Overview

### Spec Parser

- **`parseTestSpec(yaml)`** -- Parse an `.oss-test.yaml` test specification file into a structured `TestSpec`.
- **`parseBarData(data)`** -- Parse bar data from inline YAML or CSV references.
- **`parseCsv(content)`** -- Parse CSV bar data for test scenarios.

### Engine

- **`TestEngine`** -- Low-level engine for executing a strategy tick-by-tick with full control over input bars and assertions at each step.

### Runner

- **`runTestSpec(spec, doc, options?)`** -- Execute all scenarios in a test spec against a strategy document.
- **`runScenario(scenario, doc, options?)`** -- Execute a single test scenario.

### Snapshots

- **`compareSnapshot(actual, expected, tolerance?)`** -- Compare actual results against a saved snapshot with optional numeric tolerance.
- **`saveSnapshot(result, path)`** -- Persist a test result as a snapshot file.
- **`loadSnapshot(path)`** -- Load a previously saved snapshot.

### Formatters

- **`formatText(result)`** -- Human-readable text output with pass/fail indicators.
- **`formatJson(result)`** -- Machine-readable JSON output.
- **`formatTap(result)`** -- TAP (Test Anything Protocol) output for CI integration.

### Types

`Bar`, `TestScenario`, `TestStep`, `TestSpec`, `ScenarioResult`, `StepResult`, `StepActual`, `TestRunResult`, `TraceEntry`, `EngineOptions`, `TickResult`, `Portfolio`, `Position`, `RunOptions`, `SnapshotDiff`, `SnapshotDifference`, `SnapshotTolerance`

## Documentation

See the [OSS Specification](https://oss-spec.org) for strategy testing conventions.

## License

Apache-2.0
