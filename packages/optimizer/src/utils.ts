/**
 * @module utils
 * Shared utility functions for the optimizer package.
 */

import type { ParamRange } from './types.js';

/**
 * Round a parameter value according to its type.
 * Integer parameters are rounded to the nearest integer.
 * Number parameters are rounded to 10 decimal places to avoid floating-point drift.
 */
export function roundParam(value: number, range: ParamRange): number {
  if (range.type === 'integer') {
    return Math.round(value);
  }
  // Round to 10 decimal places to avoid floating-point accumulation errors
  return Math.round(value * 1e10) / 1e10;
}

/**
 * Deep clone a plain object (JSON-safe).
 */
export function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

/**
 * Apply parameter values to an OSS document by cloning it and replacing
 * the default values in the parameters section.
 *
 * @param document - The original OSS document.
 * @param params - The parameter values to apply.
 * @returns A new document with parameter defaults replaced.
 */
export function applyParams(
  document: Record<string, unknown>,
  params: Record<string, number>,
): Record<string, unknown> {
  const doc = deepClone(document);

  const parameters = doc['parameters'] as Record<string, Record<string, unknown>> | undefined;
  if (parameters) {
    for (const [name, value] of Object.entries(params)) {
      if (!Object.prototype.hasOwnProperty.call(parameters, name)) continue;

      const def = parameters[name];
      if (def && typeof def === 'object') {
        def['default'] = value;
      }
    }
  }

  return doc;
}

/**
 * A simple seeded pseudo-random number generator using the xorshift128 algorithm.
 * Provides deterministic results for a given seed.
 */
export class SeededRng {
  private state: [number, number, number, number];

  constructor(seed: number) {
    // Initialize state from seed using splitmix32-like expansion
    let s = seed | 0;
    this.state = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      s = (s + 0x9e3779b9) | 0;
      let t = s ^ (s >>> 16);
      t = Math.imul(t, 0x21f0aaad);
      t = t ^ (t >>> 15);
      t = Math.imul(t, 0x735a2d97);
      t = t ^ (t >>> 15);
      this.state[i] = t >>> 0;
    }
    // Ensure state is not all zeros
    if (this.state.every((v) => v === 0)) {
      this.state[0] = 1;
    }
  }

  /** Returns a random number in [0, 1). */
  next(): number {
    const s = this.state;
    const t = s[1]! << 9;

    let r = s[0]! * 5;
    r = ((r << 7) | (r >>> 25)) * 9;
    r = r >>> 0;

    s[2]! ^= s[0]!;
    s[3]! ^= s[1]!;
    s[1]! ^= s[2]!;
    s[0]! ^= s[3]!;

    s[2]! ^= t;
    s[3] = ((s[3]! << 11) | (s[3]! >>> 21)) >>> 0;

    // Ensure all values are unsigned 32-bit
    for (let i = 0; i < 4; i++) {
      s[i] = s[i]! >>> 0;
    }

    return (r >>> 0) / 4294967296;
  }

  /** Returns a random number in [min, max]. */
  nextInRange(min: number, max: number): number {
    return min + this.next() * (max - min);
  }
}
