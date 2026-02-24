/**
 * Lightweight expression evaluator for FEEL-subset expressions.
 *
 * Supports:
 * - Arithmetic: +, -, *, /
 * - Comparisons: <, >, <=, >=, =, !=
 * - Logical: and, or, not
 * - Function calls: rsi(14), sma(20), etc. (resolved from indicator cache)
 * - Lookback: close[1] (from bar history)
 * - Parameters: $parameters.name
 * - Literals: numbers, strings, booleans, null
 * - Three-valued logic: null propagation
 * - if/then/else
 * - crosses_above / crosses_below
 *
 * @module evaluator
 */

import type { Bar } from './types.js';

/** Context provided to the expression evaluator for each tick. */
export interface EvalContext {
  /** Current bar's closing price */
  close: number;
  /** Current bar's opening price */
  open: number;
  /** Current bar's high price */
  high: number;
  /** Current bar's low price */
  low: number;
  /** Current bar's volume */
  volume: number;
  /** Computed indicator values (name -> value or compound object) */
  indicators: Record<string, number | Record<string, number> | null>;
  /** Strategy parameters (name -> default value) */
  parameters: Record<string, number | string | boolean>;
  /** Current position info, or null if no position */
  position: {
    size: number;
    pnl_pct: number;
    entry_price: number;
  } | null;
  /** Portfolio summary */
  portfolio: { total_value: number };
  /** Historical bars for lookback access */
  bars: Bar[];
  /** Current bar index in the bars array */
  barIndex: number;
  /** State variables set by set_variable actions */
  variables?: Record<string, unknown>;
}

// ===== Tokenizer =====

type TokenType =
  | 'number'
  | 'string'
  | 'identifier'
  | 'operator'
  | 'paren'
  | 'bracket'
  | 'dot'
  | 'comma'
  | 'dollar';

interface Token {
  type: TokenType;
  value: string;
}

function getOwn<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const src = expr.trim();

  while (i < src.length) {
    if (/\s/.test(src[i]!)) {
      i++;
      continue;
    }

    // Number literal (including negative numbers at start or after operator/open-paren)
    if (
      /[0-9]/.test(src[i]!) ||
      (src[i] === '-' &&
        i + 1 < src.length &&
        /[0-9]/.test(src[i + 1]!) &&
        (tokens.length === 0 ||
          tokens[tokens.length - 1]!.type === 'operator' ||
          tokens[tokens.length - 1]!.value === '('))
    ) {
      let num = '';
      if (src[i] === '-') {
        num += '-';
        i++;
      }
      while (i < src.length && /[0-9.]/.test(src[i]!)) {
        num += src[i];
        i++;
      }
      tokens.push({ type: 'number', value: num });
      continue;
    }

    // String literal
    if (src[i] === '"' || src[i] === "'") {
      const quote = src[i]!;
      i++;
      let str = '';
      while (i < src.length && src[i] !== quote) {
        str += src[i];
        i++;
      }
      i++;
      tokens.push({ type: 'string', value: str });
      continue;
    }

    // Dollar sign ($parameters)
    if (src[i] === '$') {
      tokens.push({ type: 'dollar', value: '$' });
      i++;
      continue;
    }

    // Multi-char operators
    if (src.substring(i, i + 2) === '>=') {
      tokens.push({ type: 'operator', value: '>=' });
      i += 2;
      continue;
    }
    if (src.substring(i, i + 2) === '<=') {
      tokens.push({ type: 'operator', value: '<=' });
      i += 2;
      continue;
    }
    if (src.substring(i, i + 2) === '!=') {
      tokens.push({ type: 'operator', value: '!=' });
      i += 2;
      continue;
    }
    if (src.substring(i, i + 2) === '==') {
      tokens.push({ type: 'operator', value: '==' });
      i += 2;
      continue;
    }

    if ('><+-*/%='.includes(src[i]!)) {
      tokens.push({ type: 'operator', value: src[i]! });
      i++;
      continue;
    }

    // Parentheses
    if (src[i] === '(' || src[i] === ')') {
      tokens.push({ type: 'paren', value: src[i]! });
      i++;
      continue;
    }

    // Brackets
    if (src[i] === '[' || src[i] === ']') {
      tokens.push({ type: 'bracket', value: src[i]! });
      i++;
      continue;
    }

    // Dot
    if (src[i] === '.') {
      tokens.push({ type: 'dot', value: '.' });
      i++;
      continue;
    }

    // Comma
    if (src[i] === ',') {
      tokens.push({ type: 'comma', value: ',' });
      i++;
      continue;
    }

    // Identifier (keywords: and, or, not, true, false, null, if, then, else)
    if (/[a-zA-Z_]/.test(src[i]!)) {
      let id = '';
      while (i < src.length && /[a-zA-Z0-9_]/.test(src[i]!)) {
        id += src[i];
        i++;
      }
      tokens.push({ type: 'identifier', value: id });
      continue;
    }

    // Unknown character, skip
    i++;
  }

  return tokens;
}

// ===== Value Resolution =====

function resolveValue(
  tokens: Token[],
  pos: number,
  ctx: EvalContext,
): { value: number | boolean | string | null; consumed: number } {
  const token = tokens[pos];
  if (!token) {
    return { value: null, consumed: 0 };
  }

  // Number literal
  if (token.type === 'number') {
    return { value: parseFloat(token.value), consumed: 1 };
  }

  // String literal
  if (token.type === 'string') {
    return { value: token.value, consumed: 1 };
  }

  // Boolean / null literals
  if (token.type === 'identifier') {
    if (token.value === 'true') return { value: true, consumed: 1 };
    if (token.value === 'false') return { value: false, consumed: 1 };
    if (token.value === 'null') return { value: null, consumed: 1 };
  }

  // $parameters.xxx / $indicators.xxx
  if (token.type === 'dollar') {
    const next = tokens[pos + 1];
    const dotTok = tokens[pos + 2];
    const keyTok = tokens[pos + 3];
    if (
      next?.type === 'identifier' &&
      next.value === 'parameters' &&
      dotTok?.type === 'dot' &&
      keyTok?.type === 'identifier'
    ) {
      const val = getOwn(ctx.parameters, keyTok.value);
      return { value: val !== undefined ? val : null, consumed: 4 };
    }

    if (
      next?.type === 'identifier' &&
      next.value === 'indicators' &&
      dotTok?.type === 'dot' &&
      keyTok?.type === 'identifier'
    ) {
      const indValue = getOwn(ctx.indicators, keyTok.value);

      // Support $indicators.xxx.property for compound indicators (macd.signal, bbands.upper, etc.)
      if (tokens[pos + 4]?.type === 'dot' && tokens[pos + 5]?.type === 'identifier') {
        const prop = tokens[pos + 5]!.value;
        if (indValue && typeof indValue === 'object' && !Array.isArray(indValue)) {
          const val = getOwn(indValue as Record<string, number>, prop);
          return { value: val !== undefined ? val : null, consumed: 6 };
        }
        return { value: null, consumed: 6 };
      }

      if (typeof indValue === 'number') {
        return { value: indValue, consumed: 4 };
      }

      return { value: null, consumed: 4 };
    }

    return { value: null, consumed: 1 };
  }

  if (token.type === 'identifier') {
    // Function call: identifier(args)
    if (tokens[pos + 1]?.type === 'paren' && tokens[pos + 1]?.value === '(') {
      return resolveFunction(tokens, pos, ctx);
    }

    // OHLCV with lookback: close[1]
    if (
      ['close', 'open', 'high', 'low', 'volume'].includes(token.value) &&
      tokens[pos + 1]?.type === 'bracket' &&
      tokens[pos + 1]?.value === '['
    ) {
      const lookbackToken = tokens[pos + 2];
      if (lookbackToken?.type === 'number' && tokens[pos + 3]?.value === ']') {
        const lookback = parseInt(lookbackToken.value, 10);
        const barIdx = ctx.barIndex - lookback;
        if (barIdx < 0 || barIdx >= ctx.bars.length) {
          return { value: null, consumed: 4 };
        }
        const bar = ctx.bars[barIdx]!;
        const val = bar[token.value as keyof Bar] as number;
        return { value: val, consumed: 4 };
      }
    }

    // Plain OHLCV
    if (['close', 'open', 'high', 'low', 'volume'].includes(token.value)) {
      return {
        value: ctx[token.value as 'close' | 'open' | 'high' | 'low' | 'volume'],
        consumed: 1,
      };
    }

    // position.xxx
    // When no position exists, size returns 0 (not null) for ergonomic condition checking.
    // Other fields return null when no position exists.
    if (token.value === 'position' && tokens[pos + 1]?.type === 'dot') {
      const field = tokens[pos + 2]?.value;
      if (!ctx.position) {
        if (field === 'size') return { value: 0, consumed: 3 };
        return { value: null, consumed: 3 };
      }
      if (field === 'size') return { value: ctx.position.size, consumed: 3 };
      if (field === 'pnl_pct') return { value: ctx.position.pnl_pct, consumed: 3 };
      if (field === 'entry_price') return { value: ctx.position.entry_price, consumed: 3 };
      return { value: null, consumed: 3 };
    }

    // portfolio.xxx
    if (token.value === 'portfolio' && tokens[pos + 1]?.type === 'dot') {
      const field = tokens[pos + 2]?.value;
      if (field === 'total_value') return { value: ctx.portfolio.total_value, consumed: 3 };
      return { value: null, consumed: 3 };
    }

    // indicators.xxx or indicators.xxx.property
    if (token.value === 'indicators' && tokens[pos + 1]?.type === 'dot') {
      const indName = tokens[pos + 2]?.value;
      if (!indName) return { value: null, consumed: 2 };
      const indValue = getOwn(ctx.indicators, indName);
      if (indValue === undefined || indValue === null) {
        if (tokens[pos + 3]?.type === 'dot' && tokens[pos + 4]?.type === 'identifier') {
          return { value: null, consumed: 5 };
        }
        return { value: null, consumed: 3 };
      }
      if (tokens[pos + 3]?.type === 'dot' && tokens[pos + 4]?.type === 'identifier') {
        const prop = tokens[pos + 4]!.value;
        if (typeof indValue === 'object' && indValue !== null && !Array.isArray(indValue)) {
          const val = getOwn(indValue as Record<string, number>, prop);
          return { value: val !== undefined ? val : null, consumed: 5 };
        }
        return { value: null, consumed: 5 };
      }
      if (typeof indValue === 'number') {
        return { value: indValue, consumed: 3 };
      }
      return { value: null, consumed: 3 };
    }

    // State variable
    if (ctx.variables && Object.prototype.hasOwnProperty.call(ctx.variables, token.value)) {
      const val = ctx.variables[token.value];
      if (typeof val === 'number' || typeof val === 'boolean' || typeof val === 'string') {
        return { value: val, consumed: 1 };
      }
      return { value: null, consumed: 1 };
    }

    // Indicator shorthand (just the name)
    const shorthandIndValue = getOwn(ctx.indicators, token.value);
    if (shorthandIndValue !== undefined) {
      const indValue = shorthandIndValue;
      if (indValue === null || indValue === undefined) {
        return { value: null, consumed: 1 };
      }
      if (typeof indValue === 'number') {
        return { value: indValue, consumed: 1 };
      }
      // Object indicator with sub-property
      if (tokens[pos + 1]?.type === 'dot' && tokens[pos + 2]?.type === 'identifier') {
        const prop = tokens[pos + 2]!.value;
        if (typeof indValue !== 'object' || indValue === null || Array.isArray(indValue)) {
          return { value: null, consumed: 3 };
        }
        const val = getOwn(indValue as Record<string, number>, prop);
        return { value: val !== undefined ? val : null, consumed: 3 };
      }
      return { value: null, consumed: 1 };
    }

    return { value: null, consumed: 1 };
  }

  return { value: null, consumed: 1 };
}

function resolveFunction(
  tokens: Token[],
  pos: number,
  ctx: EvalContext,
): { value: number | boolean | null; consumed: number } {
  const funcName = tokens[pos]!.value;
  let depth = 0;
  let end = pos + 1;
  for (; end < tokens.length; end++) {
    if (tokens[end]!.value === '(') depth++;
    if (tokens[end]!.value === ')') {
      depth--;
      if (depth === 0) break;
    }
  }
  const consumed = end - pos + 1;

  const argTokens = tokens.slice(pos + 2, end);
  const args: number[] = [];
  for (const t of argTokens) {
    if (t.type === 'number') {
      args.push(parseFloat(t.value));
    }
  }

  // crosses_above / crosses_below
  if (funcName === 'crosses_above' || funcName === 'crosses_below') {
    return resolveCrossFunction(funcName, argTokens, ctx, consumed);
  }

  // Indicator function calls
  const indicatorKey = `${funcName}_${args.join('_')}`;
  const indicatorKeyValue = getOwn(ctx.indicators, indicatorKey);
  if (indicatorKeyValue !== undefined) {
    const val = indicatorKeyValue;
    if (val === null || val === undefined) return { value: null, consumed };
    if (typeof val === 'number') return { value: val, consumed };
    return { value: null, consumed };
  }

  const indicatorFuncValue = getOwn(ctx.indicators, funcName);
  if (indicatorFuncValue !== undefined) {
    const val = indicatorFuncValue;
    if (val === null || val === undefined) return { value: null, consumed };
    if (typeof val === 'number') return { value: val, consumed };
    return { value: null, consumed };
  }

  return { value: null, consumed };
}

function resolveCrossFunction(
  funcName: string,
  argTokens: Token[],
  ctx: EvalContext,
  consumed: number,
): { value: boolean | null; consumed: number } {
  const commaIdx = argTokens.findIndex((t) => t.type === 'comma');
  if (commaIdx === -1) {
    return { value: null, consumed };
  }

  const leftTokens = argTokens.slice(0, commaIdx);
  const rightTokens = argTokens.slice(commaIdx + 1);

  const leftResult = resolveValue(leftTokens, 0, ctx);
  const rightResult = resolveValue(rightTokens, 0, ctx);
  const currentLeft = leftResult.value;
  const currentRight = rightResult.value;

  if (
    currentLeft === null ||
    currentRight === null ||
    typeof currentLeft !== 'number' ||
    typeof currentRight !== 'number'
  ) {
    return { value: null, consumed };
  }

  if (ctx.barIndex < 1) {
    return { value: null, consumed };
  }

  const prevBar = ctx.bars[ctx.barIndex - 1];
  if (!prevBar) {
    return { value: null, consumed };
  }

  const prevCtx: EvalContext = {
    ...ctx,
    close: prevBar.close,
    open: prevBar.open,
    high: prevBar.high,
    low: prevBar.low,
    volume: prevBar.volume,
    barIndex: ctx.barIndex - 1,
  };

  const prevLeftResult = resolveValue(leftTokens, 0, prevCtx);
  const prevRightResult = resolveValue(rightTokens, 0, prevCtx);
  const prevLeft = prevLeftResult.value;
  const prevRight = prevRightResult.value;

  if (
    prevLeft === null ||
    prevRight === null ||
    typeof prevLeft !== 'number' ||
    typeof prevRight !== 'number'
  ) {
    return { value: null, consumed };
  }

  if (funcName === 'crosses_above') {
    return {
      value: prevLeft <= prevRight && currentLeft > currentRight,
      consumed,
    };
  }
  return {
    value: prevLeft >= prevRight && currentLeft < currentRight,
    consumed,
  };
}

// ===== Recursive Descent Evaluator =====

interface EvalResult {
  value: boolean | number | null;
  pos: number;
}

/**
 * Evaluate an OSS expression string against a context.
 *
 * Supports arithmetic, comparisons, AND/OR/NOT, function calls,
 * lookback [N], $parameters.*, crosses_above/crosses_below, if/then/else.
 *
 * Returns true/false/null (three-valued logic) for boolean expressions,
 * or a number for arithmetic expressions.
 *
 * @param expr - The expression string to evaluate
 * @param ctx - The evaluation context
 * @returns Expression result (boolean, number, or null)
 */
export function evaluateExpression(expr: string, ctx: EvalContext): boolean | number | null {
  if (!expr || expr.trim() === '') {
    return null;
  }

  const tokens = tokenize(expr);
  if (tokens.length === 0) {
    return null;
  }

  try {
    const result = evaluateTokens(tokens, 0, ctx);
    return result.value;
  } catch {
    return null;
  }
}

function evaluateTokens(tokens: Token[], startPos: number, ctx: EvalContext): EvalResult {
  if (tokens[startPos]?.type === 'identifier' && tokens[startPos]?.value === 'if') {
    return evaluateIfThenElse(tokens, startPos, ctx);
  }
  return evaluateOr(tokens, startPos, ctx);
}

function evaluateIfThenElse(tokens: Token[], startPos: number, ctx: EvalContext): EvalResult {
  const pos = startPos + 1;
  const thenIdx = findKeyword(tokens, pos, 'then');
  if (thenIdx === -1) {
    return evaluateOr(tokens, startPos, ctx);
  }

  const condTokens = tokens.slice(pos, thenIdx);
  const condResult = evaluateTokens(condTokens, 0, ctx);

  const elseIdx = findKeyword(tokens, thenIdx + 1, 'else');

  if (condResult.value === true) {
    if (elseIdx === -1) {
      const thenTokens = tokens.slice(thenIdx + 1);
      return evaluateTokens(thenTokens, 0, ctx);
    }
    const thenTokens = tokens.slice(thenIdx + 1, elseIdx);
    return evaluateTokens(thenTokens, 0, ctx);
  } else if (condResult.value === false) {
    if (elseIdx === -1) {
      return { value: null, pos: tokens.length };
    }
    const elseTokens = tokens.slice(elseIdx + 1);
    return evaluateTokens(elseTokens, 0, ctx);
  }
  return { value: null, pos: tokens.length };
}

function findKeyword(tokens: Token[], startPos: number, keyword: string): number {
  let depth = 0;
  for (let i = startPos; i < tokens.length; i++) {
    if (tokens[i]!.value === '(') depth++;
    if (tokens[i]!.value === ')') depth--;
    if (depth === 0 && tokens[i]!.type === 'identifier' && tokens[i]!.value === keyword) {
      return i;
    }
  }
  return -1;
}

function evaluateOr(tokens: Token[], startPos: number, ctx: EvalContext): EvalResult {
  let result = evaluateAnd(tokens, startPos, ctx);
  let pos = result.pos;

  while (
    pos < tokens.length &&
    tokens[pos]?.type === 'identifier' &&
    (tokens[pos]?.value === 'or' || tokens[pos]?.value === 'OR')
  ) {
    pos++;
    const right = evaluateAnd(tokens, pos, ctx);
    pos = right.pos;

    if (result.value === true || right.value === true) {
      result = { value: true, pos };
    } else if (result.value === null || right.value === null) {
      result = { value: null, pos };
    } else {
      result = { value: false, pos };
    }
  }

  return result;
}

function evaluateAnd(tokens: Token[], startPos: number, ctx: EvalContext): EvalResult {
  let result = evaluateNot(tokens, startPos, ctx);
  let pos = result.pos;

  while (
    pos < tokens.length &&
    tokens[pos]?.type === 'identifier' &&
    (tokens[pos]?.value === 'and' || tokens[pos]?.value === 'AND')
  ) {
    pos++;
    const right = evaluateNot(tokens, pos, ctx);
    pos = right.pos;

    if (result.value === false || right.value === false) {
      result = { value: false, pos };
    } else if (result.value === null || right.value === null) {
      result = { value: null, pos };
    } else {
      result = { value: true, pos };
    }
  }

  return result;
}

function evaluateNot(tokens: Token[], startPos: number, ctx: EvalContext): EvalResult {
  if (
    tokens[startPos]?.type === 'identifier' &&
    (tokens[startPos]?.value === 'not' || tokens[startPos]?.value === 'NOT')
  ) {
    const result = evaluateNot(tokens, startPos + 1, ctx);
    if (result.value === null) {
      return { value: null, pos: result.pos };
    }
    return { value: !result.value, pos: result.pos };
  }
  return evaluateComparison(tokens, startPos, ctx);
}

function evaluateComparison(tokens: Token[], startPos: number, ctx: EvalContext): EvalResult {
  const left = evaluateAddSub(tokens, startPos, ctx);
  let pos = left.pos;

  if (pos < tokens.length && tokens[pos]?.type === 'operator') {
    const op = tokens[pos]!.value;
    if (['>', '<', '>=', '<=', '==', '!=', '='].includes(op)) {
      pos++;
      const right = evaluateAddSub(tokens, pos, ctx);
      pos = right.pos;

      if (left.value === null || right.value === null) {
        return { value: null, pos };
      }

      const l = left.value as number;
      const r = right.value as number;

      switch (op) {
        case '>':
          return { value: l > r, pos };
        case '<':
          return { value: l < r, pos };
        case '>=':
          return { value: l >= r, pos };
        case '<=':
          return { value: l <= r, pos };
        case '==':
        case '=':
          return { value: l === r, pos };
        case '!=':
          return { value: l !== r, pos };
      }
    }
  }

  return left;
}

function evaluateAddSub(tokens: Token[], startPos: number, ctx: EvalContext): EvalResult {
  let result = evaluateMulDiv(tokens, startPos, ctx);
  let pos = result.pos;

  while (
    pos < tokens.length &&
    tokens[pos]?.type === 'operator' &&
    (tokens[pos]?.value === '+' || tokens[pos]?.value === '-')
  ) {
    const op = tokens[pos]!.value;
    pos++;
    const right = evaluateMulDiv(tokens, pos, ctx);
    pos = right.pos;

    if (result.value === null || right.value === null) {
      result = { value: null, pos };
    } else {
      const l = result.value as number;
      const r = right.value as number;
      result = { value: op === '+' ? l + r : l - r, pos };
    }
  }

  return result;
}

function evaluateMulDiv(tokens: Token[], startPos: number, ctx: EvalContext): EvalResult {
  let result = evaluateAtom(tokens, startPos, ctx);
  let pos = result.pos;

  while (
    pos < tokens.length &&
    tokens[pos]?.type === 'operator' &&
    (tokens[pos]?.value === '*' || tokens[pos]?.value === '/' || tokens[pos]?.value === '%')
  ) {
    const op = tokens[pos]!.value;
    pos++;
    const right = evaluateAtom(tokens, pos, ctx);
    pos = right.pos;

    if (result.value === null || right.value === null) {
      result = { value: null, pos };
    } else {
      const l = result.value as number;
      const r = right.value as number;
      if ((op === '/' || op === '%') && r === 0) {
        result = { value: null, pos };
      } else if (op === '*') {
        result = { value: l * r, pos };
      } else if (op === '/') {
        result = { value: l / r, pos };
      } else {
        result = { value: l % r, pos };
      }
    }
  }

  return result;
}

function evaluateAtom(tokens: Token[], startPos: number, ctx: EvalContext): EvalResult {
  if (startPos >= tokens.length) {
    return { value: null, pos: startPos };
  }

  const token = tokens[startPos]!;

  // Parenthesized expression
  if (token.type === 'paren' && token.value === '(') {
    let depth = 1;
    let end = startPos + 1;
    while (end < tokens.length && depth > 0) {
      if (tokens[end]!.value === '(') depth++;
      if (tokens[end]!.value === ')') depth--;
      end++;
    }
    const innerTokens = tokens.slice(startPos + 1, end - 1);
    const innerResult = evaluateTokens(innerTokens, 0, ctx);
    return { value: innerResult.value, pos: end };
  }

  // Resolve value
  const resolved = resolveValue(tokens, startPos, ctx);
  const val = resolved.value;
  const consumed = resolved.consumed;

  if (typeof val === 'boolean' || typeof val === 'number' || val === null) {
    return { value: val, pos: startPos + consumed };
  }

  // String values in boolean context -> null
  return { value: null, pos: startPos + consumed };
}
