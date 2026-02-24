/**
 * ASCII chart helpers for terminal and Markdown output.
 *
 * @module ascii-charts
 */

/** Unicode block characters for sparklines, ordered from lowest to highest. */
const SPARK_CHARS = [
  '\u2581',
  '\u2582',
  '\u2583',
  '\u2584',
  '\u2585',
  '\u2586',
  '\u2587',
  '\u2588',
];

/** Block character for bar charts. */
const BAR_CHAR = '\u2588';

/**
 * Generate a sparkline string from numeric values.
 *
 * @param values - Array of numeric values
 * @param width - Maximum width in characters (default: values.length)
 * @returns Unicode sparkline string
 */
export function sparkline(values: number[], width?: number): string {
  if (values.length === 0) {
    return '';
  }

  // Resample if width is specified and less than values length
  const data = width !== undefined && width < values.length ? resample(values, width) : values;

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min;

  if (range === 0) {
    // All values are the same
    return SPARK_CHARS[3]!.repeat(data.length);
  }

  return data
    .map((v) => {
      const normalized = (v - min) / range;
      const index = Math.min(
        Math.floor(normalized * (SPARK_CHARS.length - 1)),
        SPARK_CHARS.length - 1,
      );
      return SPARK_CHARS[index]!;
    })
    .join('');
}

/**
 * Generate an ASCII horizontal bar chart.
 *
 * @param labels - Labels for each bar
 * @param values - Numeric values for each bar
 * @param width - Maximum bar width in characters (default: 40)
 * @returns Multi-line bar chart string
 */
export function barChart(labels: string[], values: number[], width = 40): string {
  if (labels.length === 0 || values.length === 0) {
    return '';
  }

  const maxVal = Math.max(...values.map(Math.abs));
  const maxLabelLen = Math.max(...labels.map((l) => l.length));

  const lines: string[] = [];

  for (let i = 0; i < labels.length; i++) {
    const label = labels[i]!;
    const value = values[i]!;
    const paddedLabel = label.padEnd(maxLabelLen);
    const barLen = maxVal > 0 ? Math.round((Math.abs(value) / maxVal) * width) : 0;
    const bar = BAR_CHAR.repeat(Math.max(1, barLen));
    const sign = value < 0 ? '-' : '+';
    const formatted = formatNumber(value);
    lines.push(`${paddedLabel} | ${bar} ${sign}${formatted}`);
  }

  return lines.join('\n');
}

/**
 * Generate a colored heatmap cell representation for a return value.
 *
 * Returns a formatted string with color indication:
 * - Strong positive (>= 5%): bright green block
 * - Positive (> 0%): green block
 * - Zero: neutral block
 * - Negative (< 0%): red block
 * - Strong negative (<= -5%): bright red block
 *
 * @param value - Return value as a percentage
 * @returns Formatted string with value
 */
export function heatmapCell(value: number): string {
  const formatted = formatSignedNumber(value);

  if (value >= 5) {
    return `\x1b[92m${formatted}\x1b[0m`; // bright green
  } else if (value > 0) {
    return `\x1b[32m${formatted}\x1b[0m`; // green
  } else if (value === 0) {
    return `\x1b[37m${formatted}\x1b[0m`; // white/neutral
  } else if (value > -5) {
    return `\x1b[31m${formatted}\x1b[0m`; // red
  } else {
    return `\x1b[91m${formatted}\x1b[0m`; // bright red
  }
}

/**
 * Resample an array of values to a target length using linear interpolation.
 */
function resample(values: number[], targetLength: number): number[] {
  if (targetLength >= values.length) {
    return values;
  }

  const result: number[] = [];
  const step = (values.length - 1) / (targetLength - 1);

  for (let i = 0; i < targetLength; i++) {
    const srcIndex = i * step;
    const lower = Math.floor(srcIndex);
    const upper = Math.min(Math.ceil(srcIndex), values.length - 1);
    const fraction = srcIndex - lower;

    const lowerVal = values[lower]!;
    const upperVal = values[upper]!;
    result.push(lowerVal + (upperVal - lowerVal) * fraction);
  }

  return result;
}

/**
 * Format a number for display.
 */
function formatNumber(value: number): string {
  return Math.abs(value).toFixed(1);
}

/**
 * Format a number with sign.
 */
function formatSignedNumber(value: number): string {
  const sign = value >= 0 ? '+' : '';
  return `${sign}${value.toFixed(1)}`;
}
