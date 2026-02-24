/** Output format for diagrams */
export type DiagramFormat = 'mermaid' | 'dot' | 'svg';

/** Diagram generation options */
export interface DiagramOptions {
  /** Output format (default: 'mermaid') */
  format?: DiagramFormat;
  /** Direction: 'TB' (top-bottom), 'LR' (left-right) */
  direction?: 'TB' | 'LR';
  /** Include condition details in diagram nodes */
  showConditions?: boolean;
  /** Include action details in diagram nodes */
  showActions?: boolean;
  /** Theme: 'default', 'dark', 'minimal' */
  theme?: 'default' | 'dark' | 'minimal';
}

/** Generated diagram result */
export interface DiagramResult {
  /** The diagram source code (Mermaid, DOT, or SVG) */
  content: string;
  /** The format of the content */
  format: DiagramFormat;
  /** Human-readable title */
  title: string;
}

/** Default options applied when none are specified */
export const DEFAULT_OPTIONS: Required<DiagramOptions> = {
  format: 'mermaid',
  direction: 'TB',
  showConditions: true,
  showActions: true,
  theme: 'default',
};

/**
 * Merge user-provided options with defaults.
 * @param options - Partial options from the caller
 * @returns Fully resolved options
 */
export function resolveOptions(options?: DiagramOptions): Required<DiagramOptions> {
  return { ...DEFAULT_OPTIONS, ...options };
}
