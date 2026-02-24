import { hashDocument } from '@oss-schema/canonical';
import type { RegistryEntry, SearchQuery, SearchResult } from './types.js';

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((v): v is string => typeof v === 'string');
}

/**
 * Compute the SHA-256 hash of the canonical JSON form of a document.
 *
 * Uses {@link hashDocument} which canonicalizes the document (sorted keys,
 * stable formatting) before hashing.
 */
function computeHash(doc: Record<string, unknown>): string {
  return hashDocument(doc);
}

/**
 * Extract metadata fields from an OSS document.
 */
function extractMetadata(doc: Record<string, unknown>): Partial<RegistryEntry> {
  const infoValue = hasOwn(doc, 'info') ? doc['info'] : undefined;
  const info = isRecord(infoValue) ? infoValue : {};

  const assetsValue = hasOwn(doc, 'assets') ? doc['assets'] : undefined;
  const assets = Array.isArray(assetsValue) ? assetsValue : [];

  const markets: string[] = [];
  for (const asset of assets) {
    if (!isRecord(asset)) continue;

    const assetTypeValue = hasOwn(asset, 'type') ? asset['type'] : undefined;
    if (typeof assetTypeValue === 'string' && !markets.includes(assetTypeValue)) {
      markets.push(assetTypeValue);
    }
  }

  const tagsValue = hasOwn(info, 'tags') ? info['tags'] : undefined;
  const tags = asStringArray(tagsValue) ?? [];

  return {
    name: asString(hasOwn(info, 'name') ? info['name'] : undefined) ?? 'unnamed',
    version: asString(hasOwn(info, 'version') ? info['version'] : undefined) ?? '0.1.0',
    description: asString(hasOwn(info, 'description') ? info['description'] : undefined) ?? '',
    author: asString(hasOwn(info, 'author') ? info['author'] : undefined) ?? 'unknown',
    tags,
    markets,
  };
}

function parseSemver(version: string): {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
} | null {
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!match) return null;

  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

/**
 * Compare two semver strings. Returns negative if a < b, 0 if equal, positive if a > b.
 */
function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return a.localeCompare(b);

  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    if (ai === bi) continue;

    const aNum = /^\d+$/.test(ai) ? Number(ai) : null;
    const bNum = /^\d+$/.test(bi) ? Number(bi) : null;

    if (aNum !== null && bNum !== null) {
      return aNum - bNum;
    }
    if (aNum !== null) return -1;
    if (bNum !== null) return 1;
    return ai.localeCompare(bi);
  }

  return 0;
}

/**
 * A local (in-memory) strategy registry for development and testing.
 *
 * Stores strategies keyed by name, with multiple versions per name.
 * Supports CRUD, search, version management, and download tracking.
 */
export class LocalRegistry {
  private entries: Map<string, RegistryEntry[]>;

  constructor() {
    this.entries = new Map();
  }

  /**
   * Publish a strategy document to the registry.
   *
   * Extracts metadata from the document's `info` and `assets` sections,
   * merges with any explicitly provided metadata, and stores the entry.
   *
   * @param doc - The OSS strategy document.
   * @param metadata - Optional overrides for extracted metadata.
   * @returns The created registry entry.
   * @throws If a strategy with the same name and version already exists.
   */
  publish(doc: Record<string, unknown>, metadata?: Partial<RegistryEntry>): RegistryEntry {
    const extracted = extractMetadata(doc);
    const now = new Date().toISOString();
    const hash = computeHash(doc);

    const name = asString(metadata?.name) ?? extracted.name ?? 'unnamed';
    const version = asString(metadata?.version) ?? extracted.version ?? '0.1.0';
    const description = asString(metadata?.description) ?? extracted.description ?? '';
    const author = asString(metadata?.author) ?? extracted.author ?? 'unknown';
    const tags = asStringArray(metadata?.tags) ?? extracted.tags ?? [];
    const markets = asStringArray(metadata?.markets) ?? extracted.markets ?? [];
    const strategyType = asString(metadata?.strategyType) ?? 'custom';
    const riskLevel = asString(metadata?.riskLevel) ?? 'medium';
    const rating =
      typeof metadata?.rating === 'number' && Number.isFinite(metadata.rating)
        ? metadata.rating
        : 0;
    const createdAt = asString(metadata?.createdAt) ?? now;
    const updatedAt = asString(metadata?.updatedAt) ?? now;

    const entry: RegistryEntry = {
      name,
      version,
      description,
      author,
      tags,
      markets,
      strategyType,
      riskLevel,
      downloads: 0,
      rating,
      createdAt,
      updatedAt,
      hash,
      document: doc,
    };

    const versions = this.entries.get(entry.name) ?? [];

    // Check for duplicate version
    if (versions.some((v) => v.version === entry.version)) {
      throw new Error(`Version ${entry.version} of "${entry.name}" already exists`);
    }

    versions.push(entry);
    this.entries.set(entry.name, versions);

    return entry;
  }

  /**
   * Remove a specific version of a strategy from the registry.
   *
   * @returns true if the entry was found and removed, false otherwise.
   */
  unpublish(name: string, version: string): boolean {
    const versions = this.entries.get(name);
    if (!versions) return false;

    const idx = versions.findIndex((v) => v.version === version);
    if (idx === -1) return false;

    versions.splice(idx, 1);
    if (versions.length === 0) {
      this.entries.delete(name);
    }

    return true;
  }

  /**
   * Fetch a specific strategy entry.
   *
   * @param name - Strategy name.
   * @param version - Specific version. If omitted, returns the latest.
   * @returns The entry, or null if not found.
   */
  fetch(name: string, version?: string): RegistryEntry | null {
    const versions = this.entries.get(name);
    if (!versions || versions.length === 0) return null;

    if (version) {
      return versions.find((v) => v.version === version) ?? null;
    }

    return this.getLatest(name);
  }

  /**
   * Search the registry using a query.
   *
   * Text search matches against name, description, and tags.
   * Tags filter uses AND logic; markets filter uses OR logic.
   */
  search(query: SearchQuery): SearchResult {
    let results = this.getAllLatest();

    // Text search
    if (query.text) {
      const text = query.text.toLowerCase();
      results = results.filter(
        (e) =>
          e.name.toLowerCase().includes(text) ||
          e.description.toLowerCase().includes(text) ||
          e.tags.some((t) => t.toLowerCase().includes(text)),
      );
    }

    // Tag filter (AND: all tags must match)
    if (query.tags && query.tags.length > 0) {
      results = results.filter((e) =>
        query.tags!.every((tag) => e.tags.some((t) => t.toLowerCase() === tag.toLowerCase())),
      );
    }

    // Market filter (OR: any market matches)
    if (query.markets && query.markets.length > 0) {
      results = results.filter((e) =>
        query.markets!.some((m) => e.markets.some((em) => em.toLowerCase() === m.toLowerCase())),
      );
    }

    // Strategy type filter
    if (query.strategyType) {
      const st = query.strategyType.toLowerCase();
      results = results.filter((e) => e.strategyType.toLowerCase() === st);
    }

    // Risk level filter
    if (query.riskLevel) {
      const rl = query.riskLevel.toLowerCase();
      results = results.filter((e) => e.riskLevel.toLowerCase() === rl);
    }

    // Author filter
    if (query.author) {
      const author = query.author.toLowerCase();
      results = results.filter((e) => e.author.toLowerCase() === author);
    }

    // Sort
    const sortBy = query.sortBy ?? 'name';
    results.sort((a, b) => {
      switch (sortBy) {
        case 'name':
          return a.name.localeCompare(b.name);
        case 'downloads':
          return b.downloads - a.downloads;
        case 'rating':
          return b.rating - a.rating;
        case 'updated':
          return b.updatedAt.localeCompare(a.updatedAt);
        default:
          return 0;
      }
    });

    const total = results.length;

    // Pagination
    const offset = query.offset ?? 0;
    const limit = query.limit ?? results.length;
    results = results.slice(offset, offset + limit);

    return { entries: results, total, query };
  }

  /**
   * List all entries with optional pagination.
   */
  list(limit?: number, offset?: number): SearchResult {
    return this.search({ limit, offset });
  }

  /**
   * List all published versions of a strategy.
   *
   * @returns Sorted version strings (ascending semver), or empty array if not found.
   */
  listVersions(name: string): string[] {
    const versions = this.entries.get(name);
    if (!versions) return [];
    return versions.map((v) => v.version).sort(compareSemver);
  }

  /**
   * Get the latest version of a strategy.
   *
   * @returns The entry with the highest semver, or null if not found.
   */
  getLatest(name: string): RegistryEntry | null {
    const versions = this.entries.get(name);
    if (!versions || versions.length === 0) return null;

    return versions.reduce((latest, current) =>
      compareSemver(current.version, latest.version) > 0 ? current : latest,
    );
  }

  /**
   * Record a download for a specific version.
   *
   * @throws If the entry is not found.
   */
  recordDownload(name: string, version: string): void {
    const versions = this.entries.get(name);
    if (!versions) {
      throw new Error(`Strategy "${name}" not found`);
    }

    const entry = versions.find((v) => v.version === version);
    if (!entry) {
      throw new Error(`Version ${version} of "${name}" not found`);
    }

    entry.downloads += 1;
  }

  /**
   * Get aggregate statistics for the registry.
   */
  getStats(): {
    totalEntries: number;
    totalDownloads: number;
    uniqueAuthors: number;
  } {
    let totalEntries = 0;
    let totalDownloads = 0;
    const authors = new Set<string>();

    for (const versions of this.entries.values()) {
      for (const entry of versions) {
        totalEntries += 1;
        totalDownloads += entry.downloads;
        authors.add(entry.author);
      }
    }

    return {
      totalEntries,
      totalDownloads,
      uniqueAuthors: authors.size,
    };
  }

  /**
   * Get the latest version of each strategy.
   * Internal helper for search.
   */
  private getAllLatest(): RegistryEntry[] {
    const results: RegistryEntry[] = [];
    for (const name of this.entries.keys()) {
      const latest = this.getLatest(name);
      if (latest) results.push(latest);
    }
    return results;
  }
}
