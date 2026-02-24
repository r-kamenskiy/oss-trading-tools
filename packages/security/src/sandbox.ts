import type { SandboxManifest, SandboxCapability, SandboxLimits } from './types.js';

const VALID_CAPABILITY_TYPES: SandboxCapability['type'][] = [
  'network',
  'filesystem',
  'crypto',
  'timer',
  'logging',
];

const DEFAULT_LIMITS: SandboxLimits = {
  maxMemoryMb: 128,
  maxCpuTimeMs: 5000,
  maxNetworkRequests: 10,
  maxFileOperations: 0,
};

const DEFAULT_CAPABILITIES: SandboxCapability[] = [
  { type: 'crypto', scope: 'read-only' },
  { type: 'timer', scope: 'limited' },
  { type: 'logging', scope: 'stdout' },
];

/**
 * Validate a sandbox manifest.
 * Returns { valid: true, errors: [] } or { valid: false, errors: [...] }.
 */
export function validateManifest(manifest: SandboxManifest): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  // Required fields
  if (!manifest.name || typeof manifest.name !== 'string') {
    errors.push('Missing or invalid "name" field');
  }

  if (!manifest.version || typeof manifest.version !== 'string') {
    errors.push('Missing or invalid "version" field');
  }

  // Capabilities
  if (!Array.isArray(manifest.capabilities)) {
    errors.push('"capabilities" must be an array');
  } else {
    for (let i = 0; i < manifest.capabilities.length; i++) {
      const cap = manifest.capabilities[i];
      if (!cap || typeof cap !== 'object') {
        errors.push(`capabilities[${i}] must be an object`);
        continue;
      }
      if (!VALID_CAPABILITY_TYPES.includes(cap.type)) {
        errors.push(
          `capabilities[${i}].type "${cap.type}" is not valid (must be one of: ${VALID_CAPABILITY_TYPES.join(', ')})`,
        );
      }
    }
  }

  // Limits
  if (!manifest.limits || typeof manifest.limits !== 'object') {
    errors.push('"limits" must be an object');
  } else {
    const limits = manifest.limits;

    if (typeof limits.maxMemoryMb !== 'number' || limits.maxMemoryMb <= 0) {
      errors.push('"limits.maxMemoryMb" must be a positive number');
    }

    if (typeof limits.maxCpuTimeMs !== 'number' || limits.maxCpuTimeMs <= 0) {
      errors.push('"limits.maxCpuTimeMs" must be a positive number');
    }

    if (typeof limits.maxNetworkRequests !== 'number' || limits.maxNetworkRequests < 0) {
      errors.push('"limits.maxNetworkRequests" must be a non-negative number');
    }

    if (typeof limits.maxFileOperations !== 'number' || limits.maxFileOperations < 0) {
      errors.push('"limits.maxFileOperations" must be a non-negative number');
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Create a default sandbox manifest with conservative limits.
 */
export function createDefaultManifest(name: string): SandboxManifest {
  return {
    name,
    version: '1.0.0',
    capabilities: DEFAULT_CAPABILITIES.map((c) => ({ ...c })),
    limits: { ...DEFAULT_LIMITS },
  };
}

/**
 * Check whether a manifest includes a given capability type.
 */
export function checkCapability(manifest: SandboxManifest, capType: string): boolean {
  return manifest.capabilities.some((c) => c.type === capType);
}

/**
 * Estimate resource usage for an OSS strategy document.
 *
 * Heuristics:
 * - Base memory: 16 MB
 * - Per indicator: +4 MB (data buffers)
 * - Per rule: +1 MB
 * - Base CPU: 100 ms
 * - Per indicator: +50 ms (computation)
 * - Per rule: +20 ms (evaluation)
 * - Per expression depth: +10 ms
 */
export function estimateResourceUsage(doc: Record<string, unknown>): {
  memoryMb: number;
  cpuTimeMs: number;
} {
  const indicators = Array.isArray(doc.indicators) ? doc.indicators : [];
  const rules = Array.isArray(doc.rules) ? doc.rules : [];

  const indicatorCount = indicators.length;
  const ruleCount = rules.length;

  // Estimate expression complexity
  let totalExpressionDepth = 0;
  const strings = collectAllStrings(rules);
  for (const s of strings) {
    if (s.includes('(') || s.includes('>') || s.includes('<')) {
      totalExpressionDepth += estimateDepth(s);
    }
  }

  const memoryMb = 16 + indicatorCount * 4 + ruleCount * 1;
  const cpuTimeMs = 100 + indicatorCount * 50 + ruleCount * 20 + totalExpressionDepth * 10;

  return { memoryMb, cpuTimeMs };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function collectAllStrings(obj: unknown): string[] {
  const result: string[] = [];
  function walk(v: unknown): void {
    if (typeof v === 'string') {
      result.push(v);
    } else if (Array.isArray(v)) {
      v.forEach(walk);
    } else if (v !== null && typeof v === 'object') {
      Object.values(v as Record<string, unknown>).forEach(walk);
    }
  }
  walk(obj);
  return result;
}

function estimateDepth(expr: string): number {
  let depth = 0;
  let max = 0;
  for (const ch of expr) {
    if (ch === '(') {
      depth++;
      if (depth > max) max = depth;
    } else if (ch === ')') {
      depth--;
    }
  }
  return max;
}
