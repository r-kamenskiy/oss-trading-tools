# @oss-schema/fuzzing

Fuzz testing and benchmarking tools for the OSS ecosystem. Provides seeded random generators, schema document fuzzers, expression fuzzers, and a benchmarking framework for measuring parser and validator performance under adversarial and high-volume inputs.

## Installation

```bash
npm install @oss-schema/fuzzing
```

## Usage

```ts
import {
  SchemaFuzzer,
  ExpressionFuzzer,
  SeededRng,
  Benchmark,
  BenchmarkSuiteBuilder,
} from '@oss-schema/fuzzing';

// Fuzz OSS schema documents
const schemaFuzzer = new SchemaFuzzer({ seed: 42, iterations: 1000 });
const results = schemaFuzzer.run((doc) => {
  // Pass each generated document to your validator
  return validator.validate(doc);
});
console.log('Errors found:', results.errors.length);

// Fuzz OSS expressions
const exprFuzzer = new ExpressionFuzzer({ seed: 123, iterations: 500 });
const exprResults = exprFuzzer.run((expr) => {
  return parser.parse(expr);
});

// Deterministic random number generation
const rng = new SeededRng(42);
console.log(rng.next());      // Always the same sequence
console.log(rng.nextInt(100)); // Random int 0-99

// Benchmarking
const suite = new BenchmarkSuiteBuilder('Validator Performance')
  .add('L1 validation', () => validator.validateL1(doc))
  .add('L2 validation', () => validator.validateL2(doc))
  .add('Expression parse', () => parser.parse('rsi_14 > 70 AND close > sma_200'))
  .build();

const benchResults = await suite.run();
benchResults.forEach(r => {
  console.log(`${r.name}: ${r.opsPerSec.toFixed(0)} ops/sec (${r.meanMs.toFixed(3)}ms)`);
});
```

## API Overview

### Fuzzers

- **`SchemaFuzzer`** -- Generates random and semi-valid OSS documents to test validators and parsers for crashes, hangs, and unexpected behavior. Supports configurable seed, iteration count, and mutation strategies.
- **`ExpressionFuzzer`** -- Generates random OSS expressions (valid and malformed) to stress-test the expression parser.

### Random Number Generation

- **`SeededRng`** -- Deterministic PRNG for reproducible fuzz runs. Supports `next()`, `nextInt()`, `nextFloat()`, `pick()`, and `shuffle()`.

### Benchmarking

- **`Benchmark`** -- Run a single benchmark with warmup, iterations, and statistical analysis.
- **`BenchmarkSuiteBuilder`** -- Fluent builder for constructing multi-benchmark suites.

### Types

`FuzzConfig`, `FuzzResult`, `FuzzError`, `BenchmarkConfig`, `BenchmarkResult`, `BenchmarkSuite`

## Documentation

See the [OSS Specification](https://oss-spec.org) for schema and expression syntax details.

## License

Apache-2.0
