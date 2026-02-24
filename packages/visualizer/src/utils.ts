/**
 * Shared utility functions for diagram generators.
 * @module utils
 */

/**
 * Escape special Mermaid characters in a string.
 * Replaces `"`, `<`, `>` and other problematic chars.
 * @param text - Raw text to escape
 * @returns Escaped text safe for Mermaid labels
 */
export function escapeMermaid(text: string): string {
  return text.replace(/"/g, '#quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Escape special characters for Graphviz DOT labels.
 * @param text - Raw text to escape
 * @returns Escaped text safe for DOT labels
 */
export function escapeDot(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/</g, '\\<').replace(/>/g, '\\>');
}

/**
 * Truncate a string to a maximum length, appending '...' if truncated.
 * @param text - Text to truncate
 * @param maxLen - Maximum length (default 60)
 * @returns Truncated text
 */
export function truncate(text: string, maxLen = 60): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen - 3) + '...';
}

/**
 * Safely access a nested property on a record.
 * @param obj - The object to access
 * @param path - Dot-separated path (e.g. 'info.name')
 * @returns The value at the path, or undefined
 */
export function getPath(obj: Record<string, unknown>, path: string): unknown {
  let current: unknown = obj;
  for (const key of path.split('.')) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/**
 * Get string value at a path, or a default.
 * @param obj - The object to access
 * @param path - Dot-separated path
 * @param defaultValue - Default if not found or not a string
 * @returns The string value or default
 */
export function getString(obj: Record<string, unknown>, path: string, defaultValue = ''): string {
  const value = getPath(obj, path);
  return typeof value === 'string' ? value : defaultValue;
}

/**
 * Get a number value at a path, or a default.
 * @param obj - The object to access
 * @param path - Dot-separated path
 * @param defaultValue - Default if not found or not a number
 * @returns The number value or default
 */
export function getNumber(obj: Record<string, unknown>, path: string, defaultValue = 0): number {
  const value = getPath(obj, path);
  return typeof value === 'number' ? value : defaultValue;
}

/**
 * Get an array at a path, or an empty array.
 * @param obj - The object to access
 * @param path - Dot-separated path
 * @returns The array value or empty array
 */
export function getArray(obj: Record<string, unknown>, path: string): unknown[] {
  const value = getPath(obj, path);
  return Array.isArray(value) ? value : [];
}

/**
 * Get a record at a path, or an empty record.
 * @param obj - The object to access
 * @param path - Dot-separated path
 * @returns The record value or empty record
 */
export function getRecord(obj: Record<string, unknown>, path: string): Record<string, unknown> {
  const value = getPath(obj, path);
  if (value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

/**
 * Generate a unique node ID from a prefix and name.
 * Replaces non-alphanumeric characters with underscores.
 * @param prefix - Node prefix (e.g. 'T', 'R', 'C', 'A')
 * @param name - Name to use
 * @returns Safe node ID
 */
export function nodeId(prefix: string, name: string): string {
  return prefix + '_' + name.replace(/[^a-zA-Z0-9]/g, '_');
}
