// --- Registry ---

/** A single entry in the strategy registry. */
export interface RegistryEntry {
  /** Strategy name (unique per version). */
  name: string;
  /** Semver version string. */
  version: string;
  /** Human-readable description. */
  description: string;
  /** Author name or identifier. */
  author: string;
  /** Searchable tags. */
  tags: string[];
  /** Target markets (e.g. ['crypto', 'forex']). */
  markets: string[];
  /** Strategy type (e.g. 'dca', 'grid', 'crossover'). */
  strategyType: string;
  /** Risk level classification. */
  riskLevel: string;
  /** Total download count. */
  downloads: number;
  /** Average rating (0-5). */
  rating: number;
  /** ISO 8601 creation timestamp. */
  createdAt: string;
  /** ISO 8601 last-updated timestamp. */
  updatedAt: string;
  /** SHA-256 canonical hash of the strategy document. */
  hash: string;
  /** The full OSS strategy document (optional). */
  document?: Record<string, unknown>;
}

/** Query parameters for searching the registry. */
export interface SearchQuery {
  /** Free-text search across name, description, tags. */
  text?: string;
  /** Filter by tags (AND logic). */
  tags?: string[];
  /** Filter by target markets (OR logic). */
  markets?: string[];
  /** Filter by strategy type. */
  strategyType?: string;
  /** Filter by risk level. */
  riskLevel?: string;
  /** Filter by author. */
  author?: string;
  /** Sort field. */
  sortBy?: 'name' | 'downloads' | 'rating' | 'updated';
  /** Maximum number of results. */
  limit?: number;
  /** Offset for pagination. */
  offset?: number;
}

/** Result of a registry search. */
export interface SearchResult {
  /** Matching entries. */
  entries: RegistryEntry[];
  /** Total number of matches (before pagination). */
  total: number;
  /** The query that produced these results. */
  query: SearchQuery;
}

// --- Component Library ---

/** A reusable strategy component (fragment). */
export interface Component {
  /** Unique component identifier. */
  id: string;
  /** Human-readable name. */
  name: string;
  /** Component type classification. */
  type: 'trigger' | 'condition' | 'action' | 'indicator' | 'risk_profile' | 'lifecycle';
  /** Description of the component. */
  description: string;
  /** Searchable tags. */
  tags: string[];
  /** The component's OSS fragment. */
  schema: Record<string, unknown>;
  /** Optional configurable parameters. */
  parameters?: Record<string, unknown>;
}

/** A versioned collection of components. */
export interface ComponentLibrary {
  /** All components in the library. */
  components: Component[];
  /** Library version. */
  version: string;
}

// --- Templates ---

/** A parameterizable strategy template. */
export interface Template {
  /** Unique template identifier. */
  id: string;
  /** Human-readable name. */
  name: string;
  /** Description of the template. */
  description: string;
  /** Category (e.g. 'dca', 'crossover', 'grid'). */
  category: string;
  /** Target markets. */
  markets: string[];
  /** The OSS template document (with placeholder parameters). */
  document: Record<string, unknown>;
  /** Parameters that can be customized when instantiating. */
  parameters: TemplateParameter[];
}

/** A single parameter for a template. */
export interface TemplateParameter {
  /** Parameter name (used as key in the params record). */
  name: string;
  /** Human-readable description. */
  description: string;
  /** Value type ('number', 'string', 'boolean', 'string[]'). */
  type: string;
  /** Default value. */
  default: unknown;
  /** Whether this parameter must be provided. */
  required: boolean;
}

// --- Package Format ---

/** OSS package metadata (oss-package.yaml). */
export interface OssPackage {
  /** Package name. */
  name: string;
  /** Package version (semver). */
  version: string;
  /** Human-readable description. */
  description: string;
  /** Author name or identifier. */
  author: string;
  /** SPDX license identifier. */
  license: string;
  /** Path to the main .oss.yaml strategy file. */
  strategy: string;
  /** Path to test file (optional). */
  tests?: string;
  /** Component dependencies (name -> version range). */
  dependencies?: Record<string, string>;
  /** Additional metadata. */
  metadata: Record<string, unknown>;
}
