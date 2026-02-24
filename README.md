# OSS Trading Tools

Trading infrastructure tools built on [Open Strategy Schema](https://github.com/r-kamenskiy/open-strategy-schema) (OSS). These packages were extracted from the OSS monorepo to keep the core schema repository focused on the specification itself.

## Packages

| Package | Description |
|---------|-------------|
| `@oss-schema/backtest` | Reference backtester with OHLCV engine and performance metrics |
| `@oss-schema/runtime` | Reference runtime with 6-phase tick execution model |
| `@oss-schema/adapters` | Exchange adapters (CCXT, paper trading) |
| `@oss-schema/data` | Data sources (CSV, JSON, array), bar resampling |
| `@oss-schema/optimizer` | Grid search, random search, sensitivity analysis |
| `@oss-schema/dashboard` | Backtest metrics, Markdown/HTML reports, ASCII charts |
| `@oss-schema/testing` | Strategy test runner, assertions, snapshots |
| `@oss-schema/security` | Strategy signing (HMAC), audit trail, rate limiter, sandbox |
| `@oss-schema/registry` | Local registry, component library, templates |
| `@oss-schema/fuzzing` | Schema and expression fuzzers, benchmark suite |
| `@oss-schema/visualizer` | Rule flow and statechart diagrams (Mermaid), ASCII tables |

## Prerequisites

- Node.js >= 20
- pnpm >= 9

## Getting Started

```bash
pnpm install
pnpm build
pnpm test
```

## License

[Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0)
