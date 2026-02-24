# @oss-schema/registry

Strategy registry for publishing, discovering, and managing OSS strategy documents. Includes a local registry implementation, a reusable component library with built-in indicators and conditions, a template system for scaffolding new strategies, and a package manager for bundling strategies with metadata.

## Installation

```bash
npm install @oss-schema/registry
```

## Usage

```ts
import {
  LocalRegistry,
  ComponentLibraryManager,
  listTemplates,
  instantiateTemplate,
  createPackage,
} from '@oss-schema/registry';

// Publish and search strategies in a local registry
const registry = new LocalRegistry('./my-registry');
await registry.publish({ name: 'rsi-mean-reversion', version: '1.0.0', document: doc });
const results = await registry.search({ tags: ['mean-reversion'], market: 'crypto' });

// Browse built-in reusable components
const lib = new ComponentLibraryManager();
const rsiIndicator = lib.getComponent('indicators', 'rsi-14');

// List available templates
const templates = listTemplates();
console.log(templates.map(t => t.name));

// Scaffold a new strategy from a template
const strategy = instantiateTemplate('dca-weekly', {
  asset_base: 'ETH',
  asset_quote: 'USDT',
  amount: 200,
});

// Package a strategy for distribution
const pkg = createPackage({
  name: 'my-strategy',
  version: '1.0.0',
  document: strategyDoc,
  description: 'A packaged strategy',
});
```

## API Overview

### Local Registry

- **`LocalRegistry`** -- File-system-based strategy registry. Supports publish, search, list, and retrieve operations.

### Component Library

- **`ComponentLibraryManager`** -- Manage reusable strategy components (indicators, conditions, actions).
- **`BUILT_IN_COMPONENTS`** -- Pre-defined components for common patterns.

### Templates

- **`listTemplates()`** -- List all available strategy templates.
- **`getTemplate(name)`** -- Retrieve a specific template by name.
- **`instantiateTemplate(name, params)`** -- Generate a complete OSS document from a template and parameters.
- **`BUILT_IN_TEMPLATES`** -- Built-in templates for common strategy types (DCA, trend following, mean reversion, grid, rebalance).

### Package Manager

- **`createPackage(opts)`** -- Bundle a strategy document with metadata into an `OssPackage`.
- **`validatePackage(pkg)`** -- Validate package structure and contents.
- **`serializePackage(pkg)`** / **`parsePackage(data)`** -- Serialize and deserialize strategy packages.

### Types

`RegistryEntry`, `SearchQuery`, `SearchResult`, `Component`, `ComponentLibrary`, `Template`, `TemplateParameter`, `OssPackage`

## Documentation

See the [OSS Specification](https://oss-spec.org) for registry and component conventions.

## License

Apache-2.0
