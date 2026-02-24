/**
 * @module spec-parser
 * Parses test specification YAML files and market data sources.
 * @packageDocumentation
 */

import { parse } from 'yaml';
import type { Bar, TestSpec, TestScenario, TestStep } from './types.js';

/**
 * Parse a test spec YAML string into a structured TestSpec object.
 *
 * @param content - Raw YAML string contents of a test spec file
 * @returns Parsed and validated TestSpec
 * @throws Error if the YAML is invalid or missing required fields
 *
 * @example
 * ```ts
 * const spec = parseTestSpec(`
 * version: "1.0"
 * strategy: "./my-strategy.oss.yaml"
 * scenarios:
 *   - name: "Basic test"
 *     data:
 *       - { timestamp: "2024-01-01T00:00:00Z", open: 100, high: 105, low: 95, close: 98, volume: 1000 }
 *     steps:
 *       - bar: 0
 *         expectAction: "market_buy"
 * `);
 * ```
 */
export function parseTestSpec(content: string): TestSpec {
  const doc = parse(content) as Record<string, unknown>;

  if (!doc || typeof doc !== 'object') {
    throw new Error('Invalid test spec: expected a YAML object');
  }

  const version = doc['version'];
  if (typeof version !== 'string') {
    throw new Error('Invalid test spec: "version" must be a string');
  }

  const strategy = doc['strategy'];
  if (typeof strategy !== 'string') {
    throw new Error('Invalid test spec: "strategy" must be a string');
  }

  const rawScenarios = doc['scenarios'];
  if (!Array.isArray(rawScenarios) || rawScenarios.length === 0) {
    throw new Error('Invalid test spec: "scenarios" must be a non-empty array');
  }

  const scenarios: TestScenario[] = rawScenarios.map((raw: unknown, i: number) =>
    parseScenario(raw, i),
  );

  return { version, strategy, scenarios };
}

/**
 * Parse a single scenario from raw YAML data.
 *
 * @param raw - Raw scenario object from YAML parsing
 * @param index - Scenario index for error messages
 * @returns Parsed TestScenario
 */
function parseScenario(raw: unknown, index: number): TestScenario {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Invalid scenario at index ${index}: expected an object`);
  }

  const obj = raw as Record<string, unknown>;

  const name = obj['name'];
  if (typeof name !== 'string') {
    throw new Error(`Invalid scenario at index ${index}: "name" must be a string`);
  }

  const description = typeof obj['description'] === 'string' ? obj['description'] : undefined;

  const data = obj['data'];
  if (data === undefined || data === null) {
    throw new Error(`Invalid scenario "${name}": "data" is required (Bar[] or CSV path string)`);
  }

  let parsedData: Bar[] | string;
  if (typeof data === 'string') {
    parsedData = data;
  } else if (Array.isArray(data)) {
    parsedData = data.map((bar: unknown, j: number) => parseBar(bar, name, j));
  } else {
    throw new Error(
      `Invalid scenario "${name}": "data" must be an array of bars or a CSV file path string`,
    );
  }

  const rawSteps = obj['steps'];
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
    throw new Error(`Invalid scenario "${name}": "steps" must be a non-empty array`);
  }

  const steps: TestStep[] = rawSteps.map((step: unknown, j: number) => parseStep(step, name, j));

  return { name, description, data: parsedData, steps };
}

/**
 * Parse a single bar object from raw YAML data.
 */
function parseBar(raw: unknown, scenarioName: string, index: number): Bar {
  if (!raw || typeof raw !== 'object') {
    throw new Error(
      `Invalid bar at index ${index} in scenario "${scenarioName}": expected an object`,
    );
  }

  const obj = raw as Record<string, unknown>;

  const timestamp = obj['timestamp'];
  if (typeof timestamp !== 'string') {
    throw new Error(
      `Invalid bar at index ${index} in scenario "${scenarioName}": "timestamp" must be a string`,
    );
  }

  const open = obj['open'];
  const high = obj['high'];
  const low = obj['low'];
  const close = obj['close'];
  const volume = obj['volume'];

  if (
    typeof open !== 'number' ||
    typeof high !== 'number' ||
    typeof low !== 'number' ||
    typeof close !== 'number' ||
    typeof volume !== 'number'
  ) {
    throw new Error(
      `Invalid bar at index ${index} in scenario "${scenarioName}": open, high, low, close, volume must all be numbers`,
    );
  }

  return { timestamp, open, high, low, close, volume };
}

/**
 * Parse a single test step from raw YAML data.
 */
function parseStep(raw: unknown, scenarioName: string, index: number): TestStep {
  if (!raw || typeof raw !== 'object') {
    throw new Error(
      `Invalid step at index ${index} in scenario "${scenarioName}": expected an object`,
    );
  }

  const obj = raw as Record<string, unknown>;

  const step: TestStep = {};

  if (typeof obj['bar'] === 'number') {
    step.bar = obj['bar'];
  }
  if (typeof obj['timestamp'] === 'string') {
    step.timestamp = obj['timestamp'];
  }
  if (typeof obj['expectAction'] === 'string') {
    step.expectAction = obj['expectAction'];
  }
  if (typeof obj['expectNoAction'] === 'string') {
    step.expectNoAction = obj['expectNoAction'];
  }
  if (typeof obj['expectState'] === 'string') {
    step.expectState = obj['expectState'];
  }
  if (typeof obj['expectPosition'] === 'boolean') {
    step.expectPosition = obj['expectPosition'];
  }
  if (
    obj['expectDirection'] === 'long' ||
    obj['expectDirection'] === 'short' ||
    obj['expectDirection'] === 'flat'
  ) {
    step.expectDirection = obj['expectDirection'];
  }
  if (obj['expectAmount'] && typeof obj['expectAmount'] === 'object') {
    const amt = obj['expectAmount'] as Record<string, unknown>;
    if (typeof amt['value'] === 'number' && typeof amt['tolerance'] === 'number') {
      step.expectAmount = { value: amt['value'], tolerance: amt['tolerance'] };
    }
  }
  if (typeof obj['assert'] === 'string') {
    step.assert = obj['assert'];
  }

  // At least one assertion or locator must be specified
  if (step.bar === undefined && step.timestamp === undefined) {
    throw new Error(
      `Invalid step at index ${index} in scenario "${scenarioName}": must specify "bar" or "timestamp"`,
    );
  }

  return step;
}

/**
 * Parse bar data from either inline Bar array or CSV string content.
 *
 * @param data - Inline Bar[] array or raw CSV string content
 * @returns Parsed array of Bar objects
 */
export function parseBarData(data: Bar[] | string): Bar[] {
  if (Array.isArray(data)) {
    return data;
  }
  return parseCsv(data);
}

/**
 * Parse a CSV string into an array of Bar objects.
 *
 * Expects a header row with columns: timestamp, open, high, low, close, volume.
 * Column order is determined by the header row, not by position.
 *
 * @param csv - Raw CSV string
 * @returns Parsed Bar array
 * @throws Error if the CSV is malformed or missing required columns
 *
 * @example
 * ```ts
 * const bars = parseCsv(`timestamp,open,high,low,close,volume
 * 2024-01-01T00:00:00Z,100,105,95,98,1000
 * 2024-01-02T00:00:00Z,98,102,90,92,1500`);
 * ```
 */
export function parseCsv(csv: string): Bar[] {
  const lines = csv
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    throw new Error('CSV must have a header row and at least one data row');
  }

  const headerLine = lines[0];
  if (!headerLine) {
    throw new Error('CSV header line is empty');
  }
  const headers = headerLine.split(',').map((h) => h.trim().toLowerCase());

  const requiredColumns = ['timestamp', 'open', 'high', 'low', 'close', 'volume'] as const;
  const columnIndices: Record<string, number> = {};

  for (const col of requiredColumns) {
    const idx = headers.indexOf(col);
    if (idx === -1) {
      throw new Error(`CSV is missing required column: "${col}"`);
    }
    columnIndices[col] = idx;
  }

  const bars: Bar[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;

    const values = line.split(',').map((v) => v.trim());

    const timestamp = values[columnIndices['timestamp']!];
    const open = parseFloat(values[columnIndices['open']!] ?? '');
    const high = parseFloat(values[columnIndices['high']!] ?? '');
    const low = parseFloat(values[columnIndices['low']!] ?? '');
    const close = parseFloat(values[columnIndices['close']!] ?? '');
    const volume = parseFloat(values[columnIndices['volume']!] ?? '');

    if (!timestamp) {
      throw new Error(`CSV row ${i}: missing timestamp`);
    }

    if ([open, high, low, close, volume].some((v) => isNaN(v))) {
      throw new Error(`CSV row ${i}: one or more numeric fields are not valid numbers`);
    }

    bars.push({ timestamp, open, high, low, close, volume });
  }

  return bars;
}
