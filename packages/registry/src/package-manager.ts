import YAML from 'yaml';
import type { OssPackage } from './types.js';

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function setRecordKey<V>(record: Record<string, V>, key: string, value: V): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * Create an OssPackage from an OSS strategy document.
 *
 * Extracts metadata from the document's `info` section and merges
 * with any explicitly provided metadata overrides.
 *
 * @param doc - A parsed OSS strategy document.
 * @param metadata - Optional overrides for extracted metadata.
 * @returns A fully populated OssPackage.
 */
export function createPackage(
  doc: Record<string, unknown>,
  metadata?: Partial<OssPackage>,
): OssPackage {
  const infoValue = hasOwn(doc, 'info') ? doc['info'] : undefined;
  const info = isRecord(infoValue) ? infoValue : {};

  return {
    name:
      asString(metadata?.name) ??
      asString(hasOwn(info, 'name') ? info['name'] : undefined) ??
      'unnamed-strategy',
    version:
      asString(metadata?.version) ??
      asString(hasOwn(info, 'version') ? info['version'] : undefined) ??
      '0.1.0',
    description:
      asString(metadata?.description) ??
      asString(hasOwn(info, 'description') ? info['description'] : undefined) ??
      '',
    author:
      asString(metadata?.author) ??
      asString(hasOwn(info, 'author') ? info['author'] : undefined) ??
      'unknown',
    license: asString(metadata?.license) ?? 'Apache-2.0',
    strategy: asString(metadata?.strategy) ?? 'strategy.oss.yaml',
    tests: asString(metadata?.tests),
    dependencies: metadata?.dependencies,
    metadata: isRecord(metadata?.metadata) ? metadata!.metadata : {},
  };
}

/**
 * Validation errors for package validation.
 */
interface PackageValidationResult {
  /** Whether the package is valid. */
  valid: boolean;
  /** Human-readable error messages. */
  errors: string[];
}

/** Simple semver pattern: MAJOR.MINOR.PATCH with optional pre-release. */
const SEMVER_RE = /^\d+\.\d+\.\d+(-[\w.]+)?$/;

/**
 * Validate an OssPackage for completeness and correctness.
 *
 * Checks:
 * - Required fields are present and non-empty.
 * - Version is valid semver.
 * - Strategy path ends with `.oss.yaml`.
 * - Dependencies (if any) have valid version ranges.
 *
 * @returns Validation result with errors array (empty if valid).
 */
export function validatePackage(pkg: OssPackage): PackageValidationResult {
  const errors: string[] = [];

  // Required string fields
  if (!pkg.name || typeof pkg.name !== 'string') {
    errors.push('Package name is required and must be a non-empty string');
  } else if (/\s/.test(pkg.name)) {
    errors.push('Package name must not contain whitespace');
  }

  if (!pkg.version || typeof pkg.version !== 'string') {
    errors.push('Package version is required and must be a non-empty string');
  } else if (!SEMVER_RE.test(pkg.version)) {
    errors.push(
      `Package version "${pkg.version}" is not valid semver (expected MAJOR.MINOR.PATCH)`,
    );
  }

  if (typeof pkg.description !== 'string') {
    errors.push('Package description must be a string');
  }

  if (!pkg.author || typeof pkg.author !== 'string') {
    errors.push('Package author is required and must be a non-empty string');
  }

  if (!pkg.license || typeof pkg.license !== 'string') {
    errors.push('Package license is required and must be a non-empty string');
  }

  if (!pkg.strategy || typeof pkg.strategy !== 'string') {
    errors.push('Package strategy path is required');
  } else if (!pkg.strategy.endsWith('.oss.yaml') && !pkg.strategy.endsWith('.oss.json')) {
    errors.push('Package strategy path must end with .oss.yaml or .oss.json');
  }

  // Optional tests path check
  if (pkg.tests !== undefined && typeof pkg.tests !== 'string') {
    errors.push('Package tests path must be a string if provided');
  }

  // Dependencies validation
  if (pkg.dependencies !== undefined) {
    if (
      typeof pkg.dependencies !== 'object' ||
      pkg.dependencies === null ||
      Array.isArray(pkg.dependencies)
    ) {
      errors.push('Package dependencies must be an object');
    } else {
      for (const [depName, depVersion] of Object.entries(pkg.dependencies)) {
        if (typeof depVersion !== 'string' || depVersion.length === 0) {
          errors.push(`Dependency "${depName}" must have a non-empty version range`);
        }
      }
    }
  }

  // Metadata must be an object
  if (typeof pkg.metadata !== 'object' || pkg.metadata === null || Array.isArray(pkg.metadata)) {
    errors.push('Package metadata must be a plain object');
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Serialize an OssPackage to a YAML string.
 *
 * The output is suitable for writing to an `oss-package.yaml` file.
 *
 * @returns YAML string representation.
 */
export function serializePackage(pkg: OssPackage): string {
  // Build a clean object (omit undefined optional fields)
  const obj: Record<string, unknown> = {
    name: pkg.name,
    version: pkg.version,
    description: pkg.description,
    author: pkg.author,
    license: pkg.license,
    strategy: pkg.strategy,
  };

  if (pkg.tests !== undefined) {
    obj['tests'] = pkg.tests;
  }
  if (pkg.dependencies !== undefined && Object.keys(pkg.dependencies).length > 0) {
    obj['dependencies'] = pkg.dependencies;
  }
  if (pkg.metadata !== undefined && Object.keys(pkg.metadata).length > 0) {
    obj['metadata'] = pkg.metadata;
  }

  return YAML.stringify(obj);
}

/**
 * Parse a YAML string into an OssPackage.
 *
 * @param yaml - The YAML source string.
 * @returns A parsed OssPackage.
 * @throws If the YAML is invalid or missing required fields.
 */
export function parsePackage(yaml: string): OssPackage {
  const parsed = YAML.parse(yaml) as unknown;

  if (!isRecord(parsed)) {
    throw new Error('Invalid package YAML: expected an object');
  }

  const name = asString(hasOwn(parsed, 'name') ? parsed['name'] : undefined);
  const version = asString(hasOwn(parsed, 'version') ? parsed['version'] : undefined);
  const description = asString(hasOwn(parsed, 'description') ? parsed['description'] : undefined);
  const author = asString(hasOwn(parsed, 'author') ? parsed['author'] : undefined);
  const license = asString(hasOwn(parsed, 'license') ? parsed['license'] : undefined);
  const strategy = asString(hasOwn(parsed, 'strategy') ? parsed['strategy'] : undefined);

  if (!name) {
    throw new Error('Invalid package: missing or invalid "name" field');
  }
  if (!version) {
    throw new Error('Invalid package: missing or invalid "version" field');
  }
  if (!author) {
    throw new Error('Invalid package: missing or invalid "author" field');
  }
  if (!license) {
    throw new Error('Invalid package: missing or invalid "license" field');
  }
  if (!strategy) {
    throw new Error('Invalid package: missing or invalid "strategy" field');
  }

  const dependenciesValue = hasOwn(parsed, 'dependencies') ? parsed['dependencies'] : undefined;
  const dependencies =
    isRecord(dependenciesValue) && Object.keys(dependenciesValue).length > 0
      ? Object.entries(dependenciesValue).reduce<Record<string, string>>(
          (acc, [depName, depVersion]) => {
            const value = typeof depVersion === 'string' ? depVersion : '';
            setRecordKey(acc, depName, value);
            return acc;
          },
          {},
        )
      : undefined;

  const metadataValue = hasOwn(parsed, 'metadata') ? parsed['metadata'] : undefined;
  const metadata = isRecord(metadataValue)
    ? Object.entries(metadataValue).reduce<Record<string, unknown>>((acc, [k, v]) => {
        setRecordKey(acc, k, v);
        return acc;
      }, {})
    : {};

  const testsValue = hasOwn(parsed, 'tests') ? parsed['tests'] : undefined;
  const tests = typeof testsValue === 'string' ? testsValue : undefined;

  return {
    name,
    version,
    description: description ?? '',
    author,
    license,
    strategy,
    tests,
    dependencies,
    metadata,
  };
}
