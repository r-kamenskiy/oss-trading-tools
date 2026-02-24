import { describe, it, expect } from 'vitest';
import { parseTestSpec, parseCsv, parseBarData } from '../src/spec-parser.js';
import type { Bar } from '../src/types.js';

describe('parseTestSpec', () => {
  it('should parse a valid YAML test spec', () => {
    const yaml = `
version: "1.0"
strategy: "./my-strategy.oss.yaml"
scenarios:
  - name: "Basic test"
    data:
      - { timestamp: "2024-01-01T00:00:00Z", open: 100, high: 105, low: 95, close: 98, volume: 1000 }
      - { timestamp: "2024-01-02T00:00:00Z", open: 98, high: 102, low: 90, close: 92, volume: 1500 }
    steps:
      - bar: 0
        expectAction: "market_buy"
      - bar: 1
        expectNoAction: "market_buy"
`;
    const spec = parseTestSpec(yaml);

    expect(spec.version).toBe('1.0');
    expect(spec.strategy).toBe('./my-strategy.oss.yaml');
    expect(spec.scenarios).toHaveLength(1);
    expect(spec.scenarios[0]!.name).toBe('Basic test');

    const data = spec.scenarios[0]!.data as Bar[];
    expect(data).toHaveLength(2);
    expect(data[0]!.close).toBe(98);
    expect(data[1]!.close).toBe(92);

    expect(spec.scenarios[0]!.steps).toHaveLength(2);
    expect(spec.scenarios[0]!.steps[0]!.bar).toBe(0);
    expect(spec.scenarios[0]!.steps[0]!.expectAction).toBe('market_buy');
    expect(spec.scenarios[0]!.steps[1]!.bar).toBe(1);
    expect(spec.scenarios[0]!.steps[1]!.expectNoAction).toBe('market_buy');
  });

  it('should parse a spec with CSV file path as data', () => {
    const yaml = `
version: "1.0"
strategy: "./strategy.oss.yaml"
scenarios:
  - name: "CSV data test"
    data: "./data/test-data.csv"
    steps:
      - bar: 0
        expectAction: "market_buy"
`;
    const spec = parseTestSpec(yaml);
    expect(spec.scenarios[0]!.data).toBe('./data/test-data.csv');
  });

  it('should parse step with expectDirection', () => {
    const yaml = `
version: "1.0"
strategy: "./strategy.oss.yaml"
scenarios:
  - name: "Direction test"
    data:
      - { timestamp: "2024-01-01T00:00:00Z", open: 100, high: 105, low: 95, close: 98, volume: 1000 }
    steps:
      - bar: 0
        expectDirection: "long"
`;
    const spec = parseTestSpec(yaml);
    expect(spec.scenarios[0]!.steps[0]!.expectDirection).toBe('long');
  });

  it('should parse step with expectAmount', () => {
    const yaml = `
version: "1.0"
strategy: "./strategy.oss.yaml"
scenarios:
  - name: "Amount test"
    data:
      - { timestamp: "2024-01-01T00:00:00Z", open: 100, high: 105, low: 95, close: 98, volume: 1000 }
    steps:
      - bar: 0
        expectAmount:
          value: 1.5
          tolerance: 0.1
`;
    const spec = parseTestSpec(yaml);
    const step = spec.scenarios[0]!.steps[0]!;
    expect(step.expectAmount).toBeDefined();
    expect(step.expectAmount!.value).toBe(1.5);
    expect(step.expectAmount!.tolerance).toBe(0.1);
  });

  it('should throw on missing version', () => {
    const yaml = `
strategy: "./strategy.oss.yaml"
scenarios:
  - name: "test"
    data:
      - { timestamp: "2024-01-01T00:00:00Z", open: 1, high: 1, low: 1, close: 1, volume: 1 }
    steps:
      - bar: 0
`;
    expect(() => parseTestSpec(yaml)).toThrow('version');
  });

  it('should throw on missing strategy', () => {
    const yaml = `
version: "1.0"
scenarios:
  - name: "test"
    data:
      - { timestamp: "2024-01-01T00:00:00Z", open: 1, high: 1, low: 1, close: 1, volume: 1 }
    steps:
      - bar: 0
`;
    expect(() => parseTestSpec(yaml)).toThrow('strategy');
  });

  it('should throw on empty scenarios', () => {
    const yaml = `
version: "1.0"
strategy: "./strategy.oss.yaml"
scenarios: []
`;
    expect(() => parseTestSpec(yaml)).toThrow('scenarios');
  });

  it('should throw on missing scenario name', () => {
    const yaml = `
version: "1.0"
strategy: "./strategy.oss.yaml"
scenarios:
  - data:
      - { timestamp: "2024-01-01T00:00:00Z", open: 1, high: 1, low: 1, close: 1, volume: 1 }
    steps:
      - bar: 0
`;
    expect(() => parseTestSpec(yaml)).toThrow('name');
  });

  it('should throw on step without bar or timestamp', () => {
    const yaml = `
version: "1.0"
strategy: "./strategy.oss.yaml"
scenarios:
  - name: "test"
    data:
      - { timestamp: "2024-01-01T00:00:00Z", open: 1, high: 1, low: 1, close: 1, volume: 1 }
    steps:
      - expectAction: "market_buy"
`;
    expect(() => parseTestSpec(yaml)).toThrow('bar');
  });
});

describe('parseCsv', () => {
  it('should parse a valid CSV string', () => {
    const csv = `timestamp,open,high,low,close,volume
2024-01-01T00:00:00Z,100,105,95,98,1000
2024-01-02T00:00:00Z,98,102,90,92,1500`;

    const bars = parseCsv(csv);
    expect(bars).toHaveLength(2);
    expect(bars[0]!.timestamp).toBe('2024-01-01T00:00:00Z');
    expect(bars[0]!.open).toBe(100);
    expect(bars[0]!.close).toBe(98);
    expect(bars[1]!.close).toBe(92);
    expect(bars[1]!.volume).toBe(1500);
  });

  it('should handle columns in different order', () => {
    const csv = `close,volume,timestamp,open,high,low
98,1000,2024-01-01T00:00:00Z,100,105,95`;

    const bars = parseCsv(csv);
    expect(bars).toHaveLength(1);
    expect(bars[0]!.close).toBe(98);
    expect(bars[0]!.open).toBe(100);
    expect(bars[0]!.timestamp).toBe('2024-01-01T00:00:00Z');
  });

  it('should throw on missing required column', () => {
    const csv = `timestamp,open,high,low,close
2024-01-01T00:00:00Z,100,105,95,98`;

    expect(() => parseCsv(csv)).toThrow('volume');
  });

  it('should throw on CSV with only header', () => {
    const csv = `timestamp,open,high,low,close,volume`;
    expect(() => parseCsv(csv)).toThrow();
  });

  it('should throw on empty CSV', () => {
    expect(() => parseCsv('')).toThrow();
  });
});

describe('parseBarData', () => {
  it('should return inline Bar array directly', () => {
    const bars: Bar[] = [
      {
        timestamp: '2024-01-01T00:00:00Z',
        open: 100,
        high: 105,
        low: 95,
        close: 98,
        volume: 1000,
      },
    ];
    const result = parseBarData(bars);
    expect(result).toBe(bars);
  });

  it('should parse CSV string', () => {
    const csv = `timestamp,open,high,low,close,volume
2024-01-01T00:00:00Z,100,105,95,98,1000`;

    const result = parseBarData(csv);
    expect(result).toHaveLength(1);
    expect(result[0]!.close).toBe(98);
  });
});
